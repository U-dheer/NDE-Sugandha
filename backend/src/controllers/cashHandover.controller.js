const pool = require('../config/db');
const cashHandoverReport = require('../services/cashHandoverReport.service');
const { buildPdfTables, buildXlsxBuffer } = require('../services/reportExport.service');

function r2(x) { return Math.round(Number(x) * 100) / 100; }

function pickFormat(req) {
  const f = req.query.format;
  return f === 'pdf' || f === 'xlsx' ? f : 'json';
}

// ─── helpers ─────────────────────────────────────────────────────────────────

async function getSpId(userId) {
  const { rows } = await pool.query(
    `SELECT id FROM salespersons WHERE user_id = $1 AND is_active = TRUE`,
    [userId]
  );
  return rows[0]?.id ?? null;
}

// Collect today's EOD cash/cheque totals and pending cheques for a rep on a date
async function fetchSystemSnapshot(spId, date) {
  // Invoice cash & cheques for this rep on this date
  const { rows: invRows } = await pool.query(
    `SELECT
       COALESCE(SUM(CASE WHEN ci.payment_type IN ('cash','partial') THEN ci.amount_paid ELSE 0 END), 0)  AS inv_cash,
       COALESCE(SUM(CASE WHEN ci.payment_type = 'cheque'            THEN ci.amount_paid ELSE 0 END), 0)  AS inv_cheque
     FROM customer_invoices ci
     JOIN shops sh ON sh.id = ci.shop_id
     JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE sr.assigned_salesperson_id = $1
       AND DATE(ci.invoice_date AT TIME ZONE 'Asia/Colombo') = $2
       AND ci.status <> 'cancelled'`,
    [spId, date]
  );

  // Receipt cash & cheques for this rep on this date
  const { rows: rcptRows } = await pool.query(
    `SELECT
       COALESCE(SUM(cash_amount),   0) AS rcpt_cash,
       COALESCE(SUM(cheque_amount), 0) AS rcpt_cheque
     FROM rep_receipts
     WHERE salesperson_id = $1
       AND DATE(receipt_date AT TIME ZONE 'Asia/Colombo') = $2`,
    [spId, date]
  );

  // Cash/cheque collected at invoice creation and applied to OLD invoices
  // (stored in invoice_settlements with paying_invoice_id set, receipt_id NULL)
  const { rows: settleRows } = await pool.query(
    `SELECT
       COALESCE(SUM(CASE WHEN isl.payment_method = 'cash'   THEN isl.amount ELSE 0 END), 0) AS settle_cash,
       COALESCE(SUM(CASE WHEN isl.payment_method = 'cheque' THEN isl.amount ELSE 0 END), 0) AS settle_cheque
     FROM invoice_settlements isl
     JOIN customer_invoices ci ON ci.id = isl.paying_invoice_id
     JOIN shops sh ON sh.id = ci.shop_id
     JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE sr.assigned_salesperson_id = $1
       AND DATE(ci.invoice_date AT TIME ZONE 'Asia/Colombo') = $2
       AND isl.receipt_id IS NULL
       AND ci.status <> 'cancelled'`,
    [spId, date]
  );

  // Cheques collected by this rep on this date (from invoices)
  const { rows: cheques } = await pool.query(
    `SELECT pdc.id, pdc.cheque_number, pdc.bank, pdc.cheque_date, pdc.face_amount,
            ci.invoice_number
     FROM post_dated_cheques pdc
     JOIN customer_invoices ci ON ci.id = pdc.invoice_id
     JOIN shops sh ON sh.id = ci.shop_id
     JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE sr.assigned_salesperson_id = $1
       AND DATE(ci.invoice_date AT TIME ZONE 'Asia/Colombo') = $2
       AND pdc.status = 'pending'
     ORDER BY pdc.id`,
    [spId, date]
  );

  const invCash      = r2(invRows[0].inv_cash);
  const invCheque    = r2(invRows[0].inv_cheque);
  const rcptCash     = r2(rcptRows[0].rcpt_cash);
  const rcptCheque   = r2(rcptRows[0].rcpt_cheque);
  const settleCash   = r2(settleRows[0].settle_cash);
  const settleCheque = r2(settleRows[0].settle_cheque);

  return {
    invoice_cash_system:   r2(invCash + settleCash),
    receipt_cash_system:   rcptCash,
    invoice_cheque_system: r2(invCheque + settleCheque),
    receipt_cheque_system: rcptCheque,
    total_cash_system:     r2(invCash + settleCash + rcptCash),
    total_cheque_system:   r2(invCheque + settleCheque + rcptCheque),
    cheques,
  };
}

// ─── REP: preview system values for a date ───────────────────────────────────

async function getHandoverPreview(req, res, next) {
  try {
    const spId = await getSpId(req.user.id);
    if (!spId) return res.status(400).json({ success: false, message: 'Salesperson profile not found' });

    const date = req.query.date;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ success: false, message: 'date param required (YYYY-MM-DD)' });
    }

    // Check if a handover already exists for this date
    const { rows: existing } = await pool.query(
      `SELECT id, status FROM rep_cash_handovers WHERE salesperson_id = $1 AND handover_date = $2`,
      [spId, date]
    );

    const snapshot = await fetchSystemSnapshot(spId, date);

    return res.json({
      success: true,
      existing: existing[0] ?? null,
      ...snapshot,
    });
  } catch (err) { next(err); }
}

// ─── REP: list own handovers ──────────────────────────────────────────────────

async function listRepHandovers(req, res, next) {
  try {
    const spId = await getSpId(req.user.id);
    if (!spId) return res.status(400).json({ success: false, message: 'Salesperson profile not found' });

    const { rows } = await pool.query(
      `SELECT h.id, h.handover_date, h.status, h.is_manual,
              h.total_cash_system, h.total_cash_actual, h.total_cheque_system, h.variance,
              h.rep_message, h.rejection_reason,
              h.submitted_at,
              (SELECT COUNT(*) FROM handover_cheques hc WHERE hc.handover_id = h.id AND hc.included = TRUE) AS cheque_count
       FROM rep_cash_handovers h
       WHERE h.salesperson_id = $1
       ORDER BY h.handover_date DESC
       LIMIT 60`,
      [spId]
    );

    return res.json({ success: true, handovers: rows });
  } catch (err) { next(err); }
}

// ─── REP: submit handover ─────────────────────────────────────────────────────

async function submitHandover(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const spId = await getSpId(req.user.id);
    if (!spId) { await client.query('ROLLBACK'); return res.status(400).json({ success: false, message: 'Salesperson profile not found' }); }

    const {
      handover_date,
      invoice_cash_actual,
      receipt_cash_actual,
      rep_message,
      is_manual = false,
      cheque_ids = [],  // array of cheque IDs rep is physically handing over
    } = req.body;

    if (!handover_date) { await client.query('ROLLBACK'); return res.status(400).json({ success: false, message: 'handover_date required' }); }

    // Get system snapshot
    const snap = await fetchSystemSnapshot(spId, handover_date);

    const invCashActual  = r2(invoice_cash_actual ?? snap.invoice_cash_system);
    const rcptCashActual = r2(receipt_cash_actual ?? snap.receipt_cash_system);
    const totalActual    = r2(invCashActual + rcptCashActual);
    const variance       = r2(totalActual - snap.total_cash_system);

    // Upsert — allow resubmission after rejection (reset)
    const { rows } = await client.query(
      `INSERT INTO rep_cash_handovers (
         salesperson_id, handover_date,
         invoice_cash_system, receipt_cash_system,
         invoice_cheque_system, receipt_cheque_system,
         total_cash_system, total_cheque_system,
         invoice_cash_actual, receipt_cash_actual,
         total_cash_actual, variance,
         status, is_manual, rep_message,
         rejection_reason,
         submitted_by, submitted_at, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'open',$13,$14,NULL,$15,NOW(),NOW())
       ON CONFLICT (salesperson_id, handover_date) DO UPDATE SET
         invoice_cash_system   = EXCLUDED.invoice_cash_system,
         receipt_cash_system   = EXCLUDED.receipt_cash_system,
         invoice_cheque_system = EXCLUDED.invoice_cheque_system,
         receipt_cheque_system = EXCLUDED.receipt_cheque_system,
         total_cash_system     = EXCLUDED.total_cash_system,
         total_cheque_system   = EXCLUDED.total_cheque_system,
         invoice_cash_actual   = EXCLUDED.invoice_cash_actual,
         receipt_cash_actual   = EXCLUDED.receipt_cash_actual,
         total_cash_actual     = EXCLUDED.total_cash_actual,
         variance              = EXCLUDED.variance,
         status                = 'open',
         is_manual             = EXCLUDED.is_manual,
         rep_message           = EXCLUDED.rep_message,
         rejection_reason      = NULL,
         submitted_by          = EXCLUDED.submitted_by,
         submitted_at          = NOW(),
         updated_at            = NOW()
       RETURNING id`,
      [
        spId, handover_date,
        snap.invoice_cash_system, snap.receipt_cash_system,
        snap.invoice_cheque_system, snap.receipt_cheque_system,
        snap.total_cash_system, snap.total_cheque_system,
        invCashActual, rcptCashActual,
        totalActual, variance,
        is_manual, rep_message || null,
        req.user.id,
      ]
    );

    const handoverId = rows[0].id;

    // Replace cheque associations
    await client.query(`DELETE FROM handover_cheques WHERE handover_id = $1`, [handoverId]);
    for (const cid of cheque_ids) {
      await client.query(
        `INSERT INTO handover_cheques (handover_id, cheque_id, included) VALUES ($1,$2,TRUE)
         ON CONFLICT DO NOTHING`,
        [handoverId, cid]
      );
    }

    await client.query('COMMIT');
    return res.status(201).json({ success: true, handover_id: handoverId, variance });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally { client.release(); }
}

// ─── REP: reset a rejected handover (clears rejection so rep can resubmit) ───

async function resetHandover(req, res, next) {
  try {
    const spId = await getSpId(req.user.id);
    if (!spId) return res.status(400).json({ success: false, message: 'Salesperson profile not found' });

    const { id } = req.params;
    const { rows } = await pool.query(
      `UPDATE rep_cash_handovers
         SET status = 'open',
             rejection_reason = NULL,
             submitted_at = NULL,
             reviewed_at = NULL,
             reviewed_by = NULL,
             updated_at = NOW()
       WHERE id = $1 AND salesperson_id = $2 AND status = 'rejected'
       RETURNING id, handover_date`,
      [id, spId]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Handover not found or not in rejected state' });
    return res.json({ success: true, handover_date: rows[0].handover_date });
  } catch (err) { next(err); }
}

// ─── REP: system days with collection activity (By System tab) ─────────────────

async function listHandoverDays(req, res, next) {
  try {
    const spId = await getSpId(req.user.id);
    if (!spId) return res.status(400).json({ success: false, message: 'Salesperson profile not found' });

    const { rows } = await pool.query(
      `WITH        inv AS (
         SELECT DATE(ci.invoice_date AT TIME ZONE 'Asia/Colombo') AS d,
                COALESCE(SUM(CASE WHEN ci.payment_type IN ('cash','partial') THEN ci.amount_paid ELSE 0 END), 0) AS inv_cash,
                COUNT(DISTINCT pdc.id) FILTER (WHERE pdc.status = 'pending') AS inv_cheque_cnt
           FROM customer_invoices ci
           JOIN shops sh ON sh.id = ci.shop_id
           JOIN sales_routes sr ON sr.id = sh.route_id
           LEFT JOIN post_dated_cheques pdc ON pdc.invoice_id = ci.id
          WHERE sr.assigned_salesperson_id = $1
            AND ci.status <> 'cancelled'
            AND DATE(ci.invoice_date AT TIME ZONE 'Asia/Colombo') >= (CURRENT_DATE - INTERVAL '60 days')
          GROUP BY 1
       ),
       rcpt AS (
         SELECT DATE(receipt_date AT TIME ZONE 'Asia/Colombo') AS d,
                COALESCE(SUM(cash_amount), 0) AS rcpt_cash,
                COALESCE(SUM(cheque_amount), 0) AS rcpt_cheque
           FROM rep_receipts
          WHERE salesperson_id = $1
            AND DATE(receipt_date AT TIME ZONE 'Asia/Colombo') >= (CURRENT_DATE - INTERVAL '60 days')
          GROUP BY 1
       ),
       all_days AS (
         SELECT d FROM inv
         UNION
         SELECT d FROM rcpt
       ),
       merged AS (
         SELECT ad.d AS handover_date,
                COALESCE(i.inv_cash, 0) + COALESCE(r.rcpt_cash, 0) AS cash_system,
                COALESCE(i.inv_cheque_cnt, 0)::int AS cheque_count
           FROM all_days ad
           LEFT JOIN inv i ON i.d = ad.d
           LEFT JOIN rcpt r ON r.d = ad.d
          WHERE COALESCE(i.inv_cash, 0) + COALESCE(r.rcpt_cash, 0) + COALESCE(i.inv_cheque_cnt, 0) > 0
       )
       SELECT m.handover_date,
              m.cash_system,
              m.cheque_count,
              h.id AS handover_id,
              h.status AS handover_status,
              h.is_manual,
              h.submitted_at,
              CASE
                WHEN h.id IS NULL THEN 'open'
                WHEN h.status = 'approved' THEN 'complete'
                WHEN h.status = 'rejected' THEN 'incomplete'
                WHEN h.status = 'open' AND h.submitted_at IS NOT NULL THEN 'pending'
                ELSE 'open'
              END AS display_status
         FROM merged m
         LEFT JOIN rep_cash_handovers h
           ON h.salesperson_id = $1
          AND h.handover_date = m.handover_date
          AND h.is_manual = FALSE
        ORDER BY m.handover_date DESC
        LIMIT 60`,
      [spId]
    );

    const days = rows.map((row) => ({
      ...row,
      handover_date: row.handover_date instanceof Date
        ? row.handover_date.toISOString().slice(0, 10)
        : String(row.handover_date).slice(0, 10),
      cash_system: r2(row.cash_system),
    }));

    return res.json({ success: true, days });
  } catch (err) { next(err); }
}

// ─── REP: own handover detail (read-only view) ────────────────────────────────

async function getRepHandoverDetail(req, res, next) {
  try {
    const spId = await getSpId(req.user.id);
    if (!spId) return res.status(400).json({ success: false, message: 'Salesperson profile not found' });

    const { id } = req.params;
    const { rows } = await pool.query(
      `SELECT h.*,
              (SELECT COUNT(*) FROM handover_cheques hc WHERE hc.handover_id = h.id AND hc.included = TRUE) AS cheque_count
         FROM rep_cash_handovers h
        WHERE h.id = $1 AND h.salesperson_id = $2`,
      [id, spId]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Not found' });

    const { rows: cheques } = await pool.query(
      `SELECT hc.included, pdc.id AS cheque_id,
              pdc.cheque_number, pdc.bank, pdc.cheque_date, pdc.face_amount,
              ci.invoice_number
         FROM handover_cheques hc
         JOIN post_dated_cheques pdc ON pdc.id = hc.cheque_id
         LEFT JOIN customer_invoices ci ON ci.id = pdc.invoice_id
        WHERE hc.handover_id = $1
        ORDER BY pdc.cheque_date`,
      [id]
    );

    return res.json({ success: true, handover: rows[0], cheques });
  } catch (err) { next(err); }
}

// ─── ADMIN/ACCOUNTANT: list all handovers ────────────────────────────────────

async function listAllHandovers(req, res, next) {
  try {
    const { status, rep_id, from, to } = req.query;
    const params = [];
    const where = [];

    if (status) { params.push(status); where.push(`h.status = $${params.length}`); }
    if (rep_id) { params.push(parseInt(rep_id, 10)); where.push(`h.salesperson_id = $${params.length}`); }
    if (from)   { params.push(from); where.push(`h.handover_date >= $${params.length}`); }
    if (to)     { params.push(to);   where.push(`h.handover_date <= $${params.length}`); }

    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `SELECT h.id, h.handover_date, h.status, h.is_manual,
              h.total_cash_system, h.total_cash_actual, h.total_cheque_system, h.variance,
              h.invoice_cash_system, h.receipt_cash_system,
              h.invoice_cash_actual, h.receipt_cash_actual,
              h.rep_message, h.rejection_reason,
              h.temp_adj_amount, h.temp_adj_notes,
              h.submitted_at, h.reviewed_at,
              sp.rep_number, u.full_name AS rep_name,
              (SELECT COUNT(*) FROM handover_cheques hc WHERE hc.handover_id = h.id AND hc.included) AS cheque_count,
              rv.full_name AS reviewed_by_name
       FROM rep_cash_handovers h
       JOIN salespersons sp ON sp.id = h.salesperson_id
       JOIN users u  ON u.id  = sp.user_id
       LEFT JOIN users rv ON rv.id = h.reviewed_by
       ${whereClause}
       ORDER BY h.handover_date DESC, h.submitted_at DESC
       LIMIT 200`,
      params
    );

    return res.json({ success: true, handovers: rows });
  } catch (err) { next(err); }
}

// ─── ADMIN/ACCOUNTANT: get single handover with cheque details ───────────────

async function getHandoverDetail(req, res, next) {
  try {
    const { id } = req.params;

    const { rows } = await pool.query(
      `SELECT h.*,
              sp.rep_number, u.full_name AS rep_name,
              rv.full_name AS reviewed_by_name,
              ta.full_name AS temp_adj_by_name
       FROM rep_cash_handovers h
       JOIN salespersons sp ON sp.id = h.salesperson_id
       JOIN users u  ON u.id  = sp.user_id
       LEFT JOIN users rv ON rv.id = h.reviewed_by
       LEFT JOIN users ta ON ta.id = h.temp_adj_by
       WHERE h.id = $1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Not found' });

    const { rows: cheques } = await pool.query(
      `SELECT hc.included, pdc.id AS cheque_id,
              pdc.cheque_number, pdc.bank, pdc.cheque_date, pdc.face_amount, pdc.status AS cheque_status,
              ci.invoice_number
       FROM handover_cheques hc
       JOIN post_dated_cheques pdc ON pdc.id = hc.cheque_id
       LEFT JOIN customer_invoices ci ON ci.id = pdc.invoice_id
       WHERE hc.handover_id = $1
       ORDER BY pdc.cheque_date`,
      [id]
    );

    return res.json({ success: true, handover: rows[0], cheques });
  } catch (err) { next(err); }
}

// ─── ADMIN/ACCOUNTANT: approve ────────────────────────────────────────────────

async function approveHandover(req, res, next) {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(
      `UPDATE rep_cash_handovers
         SET status = 'approved', reviewed_by = $1, reviewed_at = NOW(), updated_at = NOW()
       WHERE id = $2 AND status = 'open'
       RETURNING id`,
      [req.user.id, id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Handover not found or not in open state' });
    return res.json({ success: true });
  } catch (err) { next(err); }
}

// ─── ADMIN/ACCOUNTANT: reject ─────────────────────────────────────────────────

async function rejectHandover(req, res, next) {
  try {
    const { id } = req.params;
    const { reason } = req.body;
    if (!reason?.trim()) return res.status(400).json({ success: false, message: 'Rejection reason required' });

    const { rows } = await pool.query(
      `UPDATE rep_cash_handovers
         SET status = 'rejected', rejection_reason = $1,
             reviewed_by = $2, reviewed_at = NOW(), updated_at = NOW()
       WHERE id = $3 AND status = 'open'
       RETURNING id`,
      [reason.trim(), req.user.id, id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Handover not found or not in open state' });
    return res.json({ success: true });
  } catch (err) { next(err); }
}

// ─── ADMIN/ACCOUNTANT: temp adjustment for shortage ──────────────────────────

async function createTempAdjustment(req, res, next) {
  try {
    const { id } = req.params;
    const { amount, notes } = req.body;
    if (!amount || isNaN(Number(amount))) return res.status(400).json({ success: false, message: 'amount required' });

    const { rows } = await pool.query(
      `UPDATE rep_cash_handovers
         SET temp_adj_amount = $1, temp_adj_notes = $2,
             temp_adj_by = $3, temp_adj_at = NOW(), updated_at = NOW()
       WHERE id = $4
       RETURNING id`,
      [r2(amount), notes?.trim() || null, req.user.id, id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Handover not found' });
    return res.json({ success: true });
  } catch (err) { next(err); }
}

// ─── ADMIN/ACCOUNTANT: days with cash activity but no handover submitted yet ──

async function listOutstandingHandovers(req, res, next) {
  try {
    const { rep_id, from, to } = req.query;
    const params = [];
    let repFilter = '';
    let dateFilter = '';
    if (rep_id) { params.push(parseInt(rep_id, 10)); repFilter = `AND m.sp_id = $${params.length}`; }
    if (from)   { params.push(from); dateFilter += ` AND m.handover_date >= $${params.length}`; }
    if (to)     { params.push(to);   dateFilter += ` AND m.handover_date <= $${params.length}`; }

    const { rows } = await pool.query(
      `WITH        inv AS (
         SELECT sr.assigned_salesperson_id AS sp_id,
                DATE(ci.invoice_date AT TIME ZONE 'Asia/Colombo') AS d,
                COALESCE(SUM(CASE WHEN ci.payment_type IN ('cash','partial') THEN ci.amount_paid ELSE 0 END), 0) AS inv_cash,
                COUNT(DISTINCT pdc.id) FILTER (WHERE pdc.status = 'pending') AS inv_cheque_cnt
           FROM customer_invoices ci
           JOIN shops sh ON sh.id = ci.shop_id
           JOIN sales_routes sr ON sr.id = sh.route_id
           LEFT JOIN post_dated_cheques pdc ON pdc.invoice_id = ci.id
          WHERE ci.status <> 'cancelled'
            AND sr.assigned_salesperson_id IS NOT NULL
            AND DATE(ci.invoice_date AT TIME ZONE 'Asia/Colombo') >= (CURRENT_DATE - INTERVAL '60 days')
          GROUP BY 1, 2
       ),
       rcpt AS (
         SELECT salesperson_id AS sp_id,
                DATE(receipt_date AT TIME ZONE 'Asia/Colombo') AS d,
                COALESCE(SUM(cash_amount), 0) AS rcpt_cash,
                COALESCE(SUM(cheque_amount), 0) AS rcpt_cheque
           FROM rep_receipts
          WHERE DATE(receipt_date AT TIME ZONE 'Asia/Colombo') >= (CURRENT_DATE - INTERVAL '60 days')
          GROUP BY 1, 2
       ),
       all_days AS (
         SELECT sp_id, d FROM inv
         UNION
         SELECT sp_id, d FROM rcpt
       ),
       merged AS (
         SELECT ad.sp_id, ad.d AS handover_date,
                COALESCE(i.inv_cash, 0) + COALESCE(r.rcpt_cash, 0) AS cash_system,
                COALESCE(i.inv_cheque_cnt, 0)::int AS cheque_count
           FROM all_days ad
           LEFT JOIN inv i ON i.sp_id = ad.sp_id AND i.d = ad.d
           LEFT JOIN rcpt r ON r.sp_id = ad.sp_id AND r.d = ad.d
          WHERE COALESCE(i.inv_cash, 0) + COALESCE(r.rcpt_cash, 0) + COALESCE(i.inv_cheque_cnt, 0) > 0
       )
       SELECT m.sp_id AS salesperson_id, sp.rep_number, u.full_name AS rep_name,
              m.handover_date, m.cash_system, m.cheque_count
         FROM merged m
         JOIN salespersons sp ON sp.id = m.sp_id
         JOIN users u ON u.id = sp.user_id
         LEFT JOIN rep_cash_handovers h
           ON h.salesperson_id = m.sp_id
          AND h.handover_date = m.handover_date
          AND h.is_manual = FALSE
        WHERE h.id IS NULL
          ${repFilter}
          ${dateFilter}
        ORDER BY m.handover_date DESC, u.full_name
        LIMIT 300`,
      params
    );

    const days = rows.map((row) => ({
      ...row,
      handover_date: row.handover_date instanceof Date
        ? row.handover_date.toISOString().slice(0, 10)
        : String(row.handover_date).slice(0, 10),
      cash_system: r2(row.cash_system),
    }));

    return res.json({ success: true, days });
  } catch (err) { next(err); }
}

// ─── REPORTING: rep-wise collection breakdown ─────────────────────────────────

async function getCollectionBreakdown(req, res, next) {
  try {
    const rows = await cashHandoverReport.fetchBreakdown(req.query);
    return res.json({ success: true, breakdown: rows });
  } catch (err) { next(err); }
}

// ─── REPORTING: full rep-wise report (summary + daily detail, exportable) ─────

async function getHandoverReport(req, res, next) {
  try {
    const [breakdown, handovers] = await Promise.all([
      cashHandoverReport.fetchBreakdown(req.query),
      cashHandoverReport.fetchHandoverRows(req.query),
    ]);
    const fmt = pickFormat(req);
    if (fmt === 'json') {
      return res.json({ success: true, breakdown, handovers });
    }

    const title = cashHandoverReport.reportTitle(req.query);
    const summaryRows = cashHandoverReport.mapSummaryExportRows(breakdown);
    const detailRows = cashHandoverReport.mapDetailExportRows(handovers);

    if (fmt === 'pdf') {
      const buf = await buildPdfTables(title, [
        { subtitle: 'Rep-wise Summary', columns: cashHandoverReport.SUMMARY_COLUMNS, rows: summaryRows },
        { subtitle: 'Daily Handover Detail', columns: cashHandoverReport.DETAIL_COLUMNS, rows: detailRows },
      ]);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="rep-cash-handover-report.pdf"');
      return res.send(buf);
    }

    const buf = buildXlsxBuffer([
      { name: 'Rep Summary', columns: cashHandoverReport.SUMMARY_COLUMNS, rows: summaryRows },
      { name: 'Daily Detail', columns: cashHandoverReport.DETAIL_COLUMNS, rows: detailRows },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="rep-cash-handover-report.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

module.exports = {
  getHandoverPreview,
  listRepHandovers,
  listHandoverDays,
  getRepHandoverDetail,
  submitHandover,
  resetHandover,
  listAllHandovers,
  listOutstandingHandovers,
  getHandoverDetail,
  approveHandover,
  rejectHandover,
  createTempAdjustment,
  getCollectionBreakdown,
  getHandoverReport,
};
