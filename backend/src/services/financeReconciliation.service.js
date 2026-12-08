const pool = require('../config/db');

function r2(x) {
  return Math.round(Number(x) * 100) / 100;
}

async function getReconciliation(query) {
  const p = [];
  const w = [];

  if (query.from) {
    p.push(query.from);
    w.push(`pdc.cheque_date >= $${p.length}::date`);
  }
  if (query.to) {
    p.push(query.to);
    w.push(`pdc.cheque_date <= $${p.length}::date`);
  }
  if (query.bank?.trim()) {
    p.push(`%${query.bank.trim()}%`);
    w.push(`pdc.bank ILIKE $${p.length}`);
  }
  if (query.repId) {
    p.push(parseInt(query.repId, 10));
    w.push(`sp.id = $${p.length}`);
  }

  const where = w.length ? `AND ${w.join(' AND ')}` : '';

  const { rows } = await pool.query(
    `SELECT pdc.id, pdc.cheque_number, pdc.bank, pdc.cheque_date, pdc.face_amount, pdc.status,
            pdc.cleared_at, pdc.bank_deposit_id,
            c.name AS customer_name,
            sh.name AS shop_name,
            bd.deposit_number,
            rh.status AS handover_status
     FROM post_dated_cheques pdc
     JOIN customers c ON c.id = pdc.customer_id
     LEFT JOIN customer_invoices ci ON ci.id = pdc.invoice_id
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     LEFT JOIN sales_routes sr ON sr.id = sh.route_id
     LEFT JOIN salespersons sp ON sp.id = sr.assigned_salesperson_id
     LEFT JOIN bank_deposits bd ON bd.id = pdc.bank_deposit_id
     LEFT JOIN LATERAL (
       SELECT handover_id FROM handover_cheques
       WHERE cheque_id = pdc.id AND included = TRUE
       ORDER BY id DESC LIMIT 1
     ) hc ON TRUE
     LEFT JOIN rep_cash_handovers rh ON rh.id = hc.handover_id
     WHERE pdc.status IN ('pending', 'cleared', 'bounced') ${where}
     ORDER BY pdc.cheque_date DESC, pdc.id DESC
     LIMIT 3000`,
    p
  );

  const items = rows.map((r) => ({
    ...r,
    face_amount: r2(r.face_amount),
    cheque_date: r.cheque_date ? String(r.cheque_date).slice(0, 10) : null,
    reconciliation: r.status === 'pending' ? 'scheduled'
      : r.status === 'cleared' && r.bank_deposit_id ? 'deposited'
      : r.status === 'cleared' ? 'cleared_no_slip'
      : r.status,
  }));

  const summary = {
    scheduled: { count: 0, total: 0 },
    clearedNoSlip: { count: 0, total: 0 },
    deposited: { count: 0, total: 0 },
    bounced: { count: 0, total: 0 },
  };

  for (const it of items) {
    const amt = Number(it.face_amount);
    if (it.status === 'pending') {
      summary.scheduled.count += 1;
      summary.scheduled.total = r2(summary.scheduled.total + amt);
    } else if (it.status === 'bounced') {
      summary.bounced.count += 1;
      summary.bounced.total = r2(summary.bounced.total + amt);
    } else if (it.bank_deposit_id) {
      summary.deposited.count += 1;
      summary.deposited.total = r2(summary.deposited.total + amt);
    } else {
      summary.clearedNoSlip.count += 1;
      summary.clearedNoSlip.total = r2(summary.clearedNoSlip.total + amt);
    }
  }

  return { summary, items };
}

module.exports = { getReconciliation };
