const pool = require('../config/db');
const { fmtLkDateTime, LK_TS_DATE } = require('../utils/lkTime');

const PDC_SELECT = `
  SELECT pdc.id, pdc.cheque_number, pdc.bank, pdc.face_amount, pdc.cheque_date, pdc.status,
         pdc.invoice_id, pdc.customer_id, pdc.created_at, pdc.cleared_at, pdc.bounced_at,
         pdc.cheque_image_path, pdc.bank_deposit_id,
         c.name AS customer_name,
         ci.invoice_number,
         sh.name AS shop_name,
         u.full_name AS rep_name,
         sp.id AS salesperson_id,
         hc.handover_id,
         rh.status AS handover_status,
         rh.handover_date,
         bd.deposit_number,
         cu.full_name AS cleared_by_name,
         bu.full_name AS bounced_by_name
  FROM post_dated_cheques pdc
  JOIN customers c ON c.id = pdc.customer_id
  LEFT JOIN customer_invoices ci ON ci.id = pdc.invoice_id
  LEFT JOIN shops sh ON sh.id = ci.shop_id
  LEFT JOIN sales_routes sr ON sr.id = sh.route_id
  LEFT JOIN salespersons sp ON sp.id = sr.assigned_salesperson_id
  LEFT JOIN users u ON u.id = sp.user_id
  LEFT JOIN bank_deposits bd ON bd.id = pdc.bank_deposit_id
  LEFT JOIN users cu ON cu.id = pdc.cleared_by
  LEFT JOIN users bu ON bu.id = pdc.bounced_by
  LEFT JOIN LATERAL (
    SELECT handover_id FROM handover_cheques
    WHERE cheque_id = pdc.id AND included = TRUE
    ORDER BY id DESC LIMIT 1
  ) hc ON TRUE
  LEFT JOIN rep_cash_handovers rh ON rh.id = hc.handover_id
`;

function buildChequeFilters(query) {
  const { status, bank, from, to, repId, search, scheduleFrom, scheduleTo } = query;
  const p = [];
  const w = [];

  if (status) {
    p.push(status);
    w.push(`pdc.status = $${p.length}`);
  }
  if (bank?.trim()) {
    p.push(`%${bank.trim()}%`);
    w.push(`pdc.bank ILIKE $${p.length}`);
  }
  if (from) {
    p.push(from);
    w.push(`pdc.cheque_date >= $${p.length}::date`);
  }
  if (to) {
    p.push(to);
    w.push(`pdc.cheque_date <= $${p.length}::date`);
  }
  if (scheduleFrom) {
    p.push(scheduleFrom);
    w.push(`pdc.cheque_date >= $${p.length}::date`);
  }
  if (scheduleTo) {
    p.push(scheduleTo);
    w.push(`pdc.cheque_date <= $${p.length}::date`);
  }
  if (repId) {
    p.push(parseInt(repId, 10));
    w.push(`sp.id = $${p.length}`);
  }
  if (search?.trim()) {
    p.push(`%${search.trim()}%`);
    w.push(`(pdc.cheque_number ILIKE $${p.length} OR c.name ILIKE $${p.length} OR sh.name ILIKE $${p.length} OR ci.invoice_number ILIKE $${p.length})`);
  }

  const where = w.length ? `WHERE ${w.join(' AND ')}` : '';
  return { where, params: p };
}

async function listCheques(query) {
  const { where, params } = buildChequeFilters(query);
  const { rows } = await pool.query(
    `${PDC_SELECT} ${where} ORDER BY pdc.cheque_date DESC, pdc.id DESC LIMIT 2000`,
    params
  );
  return rows.map(normalizeChequeRow);
}

async function getChequeDetail(id) {
  const { rows } = await pool.query(`${PDC_SELECT} WHERE pdc.id = $1`, [id]);
  if (!rows.length) {
    const e = new Error('Cheque not found');
    e.statusCode = 404;
    throw e;
  }
  const cheque = normalizeChequeRow(rows[0]);
  const warnings = [];
  if (cheque.handover_id && cheque.handover_status !== 'approved') {
    warnings.push('Cheque is linked to a handover that is not yet approved.');
  }
  return { cheque, warnings };
}

function mapExportRows(rows) {
  return rows.map((r) => ({
    cheque_date: r.cheque_date || '',
    cheque_number: r.cheque_number,
    bank: r.bank,
    shop_name: r.shop_name || r.customer_name || '',
    rep_name: r.rep_name || '',
    invoice_number: r.invoice_number || '',
    face_amount: Number(r.face_amount),
    status: r.status,
    handover_status: r.handover_status || '',
    handover_date: r.handover_date || '',
    deposit_number: r.deposit_number || '',
    cleared_at: fmtLkDateTime(r.cleared_at),
    bounced_at: fmtLkDateTime(r.bounced_at),
  }));
}

const EXPORT_COLUMNS = [
  { key: 'cheque_date', label: 'Cheque Date' },
  { key: 'cheque_number', label: 'Cheque #' },
  { key: 'bank', label: 'Bank' },
  { key: 'customer_name', label: 'Customer' },
  { key: 'shop_name', label: 'Shop' },
  { key: 'rep_name', label: 'Rep' },
  { key: 'invoice_number', label: 'Invoice' },
  { key: 'face_amount', label: 'Amount' },
  { key: 'status', label: 'Status' },
  { key: 'handover_status', label: 'Handover' },
  { key: 'handover_date', label: 'Handover Date' },
  { key: 'deposit_number', label: 'Deposit Slip' },
  { key: 'cleared_at', label: 'Cleared' },
  { key: 'bounced_at', label: 'Returned' },
];

async function getBankingSchedule(query) {
  const p = ['pending'];
  let extra = '';
  if (query.from) {
    p.push(query.from);
    extra += ` AND pdc.cheque_date >= $${p.length}::date`;
  }
  if (query.to) {
    p.push(query.to);
    extra += ` AND pdc.cheque_date <= $${p.length}::date`;
  }
  if (query.repId) {
    p.push(parseInt(query.repId, 10));
    extra += ` AND sp.id = $${p.length}`;
  }

  const { rows } = await pool.query(
    `${PDC_SELECT}
     WHERE pdc.status = $1 ${extra}
     ORDER BY pdc.cheque_date ASC, pdc.bank ASC, pdc.id ASC`,
    p
  );
  const cheques = rows.map(normalizeChequeRow);

  const byDate = {};
  for (const ch of cheques) {
    const d = ch.cheque_date || 'unknown';
    if (!byDate[d]) byDate[d] = { date: d, cheques: [], total: 0, byBank: {} };
    byDate[d].cheques.push(ch);
    byDate[d].total = Math.round((byDate[d].total + Number(ch.face_amount)) * 100) / 100;
    const bk = ch.bank || 'Unknown';
    if (!byDate[d].byBank[bk]) byDate[d].byBank[bk] = { bank: bk, count: 0, total: 0 };
    byDate[d].byBank[bk].count += 1;
    byDate[d].byBank[bk].total = Math.round((byDate[d].byBank[bk].total + Number(ch.face_amount)) * 100) / 100;
  }

  return {
    cheques,
    schedule: Object.values(byDate)
      .map((g) => ({
        ...g,
        byBank: Object.values(g.byBank).sort((a, b) => a.bank.localeCompare(b.bank)),
      }))
      .sort((a, b) => String(a.date).localeCompare(String(b.date))),
  };
}

async function listReturnCheques(query) {
  const p = ['bounced'];
  let extra = '';
  if (query.from) {
    p.push(query.from);
    extra += ` AND ${LK_TS_DATE('pdc.bounced_at')} >= $${p.length}::date`;
  }
  if (query.to) {
    p.push(query.to);
    extra += ` AND ${LK_TS_DATE('pdc.bounced_at')} <= $${p.length}::date`;
  }

  const { rows } = await pool.query(
    `${PDC_SELECT}
     WHERE pdc.status = $1 ${extra}
     ORDER BY pdc.bounced_at DESC NULLS LAST, pdc.id DESC`,
    p
  );
  return rows.map(normalizeChequeRow);
}

async function listReturnSettlements(query) {
  const p = [];
  const w = [];

  if (query.from) {
    p.push(query.from);
    w.push(`${LK_TS_DATE('cns.created_at')} >= $${p.length}::date`);
  }
  if (query.to) {
    p.push(query.to);
    w.push(`${LK_TS_DATE('cns.created_at')} <= $${p.length}::date`);
  }
  if (query.customerId) {
    p.push(parseInt(query.customerId, 10));
    w.push(`cn.customer_id = $${p.length}`);
  }
  if (query.search?.trim()) {
    p.push(`%${query.search.trim()}%`);
    w.push(`(cn.document_number ILIKE $${p.length} OR ci.invoice_number ILIKE $${p.length} OR c.name ILIKE $${p.length} OR sh.name ILIKE $${p.length})`);
  }

  const where = w.length ? `WHERE ${w.join(' AND ')}` : '';

  const { rows } = await pool.query(
    `SELECT cns.id, cns.amount_applied, cns.created_at,
            cn.id AS credit_note_id, cn.document_number AS credit_note_number, cn.total_amount AS credit_note_total,
            ci.id AS invoice_id, ci.invoice_number, ci.invoice_date,
            c.id AS customer_id, c.name AS customer_name,
            sh.name AS shop_name,
            u.full_name AS rep_name
     FROM credit_note_settlements cns
     JOIN credit_notes cn ON cn.id = cns.credit_note_id
     JOIN customer_invoices ci ON ci.id = cns.target_invoice_id
     JOIN customers c ON c.id = cn.customer_id
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     LEFT JOIN sales_routes sr ON sr.id = sh.route_id
     LEFT JOIN salespersons sp ON sp.id = sr.assigned_salesperson_id
     LEFT JOIN users u ON u.id = sp.user_id
     ${where}
     ORDER BY cns.created_at DESC, cns.id DESC
     LIMIT 2000`,
    p
  );
  return rows;
}

function normalizeChequeRow(r) {
  return {
    ...r,
    face_amount: Number(r.face_amount),
    cheque_date: r.cheque_date ? String(r.cheque_date).slice(0, 10) : null,
    handover_date: r.handover_date ? String(r.handover_date).slice(0, 10) : null,
  };
}

/** Handover warnings for pending cheques not yet in an approved handover */
async function handoverWarningsForIds(ids) {
  const intIds = ids.map((x) => parseInt(x, 10)).filter((x) => x > 0);
  if (!intIds.length) return [];

  const { rows } = await pool.query(
    `SELECT DISTINCT pdc.id
     FROM post_dated_cheques pdc
     JOIN LATERAL (
       SELECT handover_id FROM handover_cheques
       WHERE cheque_id = pdc.id AND included = TRUE
       ORDER BY id DESC LIMIT 1
     ) hc ON TRUE
     JOIN rep_cash_handovers rh ON rh.id = hc.handover_id
     WHERE pdc.id = ANY($1::int[])
       AND pdc.status = 'pending'
       AND rh.status IS DISTINCT FROM 'approved'`,
    [intIds]
  );

  if (!rows.length) return [];
  return ['One or more cheques are linked to a handover that is not yet approved.'];
}

module.exports = {
  listCheques,
  getChequeDetail,
  getBankingSchedule,
  listReturnCheques,
  listReturnSettlements,
  mapExportRows,
  EXPORT_COLUMNS,
  handoverWarningsForIds,
};
