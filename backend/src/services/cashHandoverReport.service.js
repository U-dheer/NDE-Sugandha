const pool = require('../config/db');

const STATUS_LABELS = { open: 'Pending', approved: 'Approved', rejected: 'Rejected' };

function buildHandoverWhere(query) {
  const { status, rep_id, from, to } = query;
  const params = [];
  const where = [];

  if (status) { params.push(status); where.push(`h.status = $${params.length}`); }
  if (rep_id) { params.push(parseInt(rep_id, 10)); where.push(`h.salesperson_id = $${params.length}`); }
  if (from) { params.push(from); where.push(`h.handover_date >= $${params.length}`); }
  if (to) { params.push(to); where.push(`h.handover_date <= $${params.length}`); }

  return {
    params,
    whereClause: where.length ? `WHERE ${where.join(' AND ')}` : '',
  };
}

async function fetchBreakdown(query) {
  const { params, whereClause } = buildHandoverWhere(query);
  const { rows } = await pool.query(
    `SELECT
       sp.id AS salesperson_id, sp.rep_number,
       u.full_name AS rep_name,
       COUNT(h.id)                                          AS handover_count,
       SUM(h.invoice_cash_system)                          AS inv_cash_system,
       SUM(h.receipt_cash_system)                          AS rcpt_cash_system,
       SUM(h.total_cash_system)                            AS total_cash_system,
       SUM(h.total_cash_actual)                            AS total_cash_actual,
       SUM(h.total_cheque_system)                          AS total_cheque_system,
       SUM(h.variance)                                     AS total_variance,
       COUNT(CASE WHEN h.variance < -0.01 THEN 1 END)      AS shortage_count,
       COALESCE(SUM(CASE WHEN h.variance < -0.01 THEN ABS(h.variance) ELSE 0 END), 0)
                                                           AS total_shortage,
       COALESCE(SUM(h.temp_adj_amount), 0)                 AS total_temp_adj,
       COUNT(CASE WHEN h.status = 'approved' THEN 1 END)   AS approved_count,
       COUNT(CASE WHEN h.status = 'open'     THEN 1 END)   AS pending_count,
       COUNT(CASE WHEN h.status = 'rejected' THEN 1 END)   AS rejected_count
     FROM rep_cash_handovers h
     JOIN salespersons sp ON sp.id = h.salesperson_id
     JOIN users u ON u.id = sp.user_id
     ${whereClause}
     GROUP BY sp.id, sp.rep_number, u.full_name
     ORDER BY u.full_name`,
    params
  );
  return rows;
}

async function fetchHandoverRows(query) {
  const { params, whereClause } = buildHandoverWhere(query);
  const { rows } = await pool.query(
    `SELECT h.id, h.handover_date, h.status, h.is_manual,
            h.total_cash_system, h.total_cash_actual, h.total_cheque_system, h.variance,
            h.invoice_cash_system, h.receipt_cash_system,
            h.invoice_cash_actual, h.receipt_cash_actual,
            h.temp_adj_amount, h.temp_adj_notes,
            h.submitted_at, h.reviewed_at,
            sp.rep_number, u.full_name AS rep_name,
            (SELECT COUNT(*) FROM handover_cheques hc WHERE hc.handover_id = h.id AND hc.included) AS cheque_count
     FROM rep_cash_handovers h
     JOIN salespersons sp ON sp.id = h.salesperson_id
     JOIN users u ON u.id = sp.user_id
     ${whereClause}
     ORDER BY u.full_name, h.handover_date DESC, h.submitted_at DESC
     LIMIT 2000`,
    params
  );
  return rows;
}

function fmtNum(n) {
  return Number(n || 0).toFixed(2);
}

function fmtDate(d) {
  if (!d) return '';
  return String(d).slice(0, 10);
}

function fmtDateTime(d) {
  if (!d) return '';
  return new Date(d).toISOString().replace('T', ' ').slice(0, 16);
}

const SUMMARY_COLUMNS = [
  { key: 'rep_name', label: 'Rep' },
  { key: 'rep_number', label: 'Rep #' },
  { key: 'handover_count', label: 'Handovers' },
  { key: 'total_cash_system', label: 'Cash (System)' },
  { key: 'total_cash_actual', label: 'Cash (Actual)' },
  { key: 'total_variance', label: 'Variance' },
  { key: 'shortage_count', label: 'Shortage Days' },
  { key: 'total_shortage', label: 'Cash Shortage' },
  { key: 'total_temp_adj', label: 'Temp Adj.' },
  { key: 'total_cheque_system', label: 'Cheques' },
  { key: 'approved_count', label: 'Approved' },
  { key: 'pending_count', label: 'Pending' },
  { key: 'rejected_count', label: 'Rejected' },
];

const DETAIL_COLUMNS = [
  { key: 'handover_date', label: 'Date' },
  { key: 'rep_name', label: 'Rep' },
  { key: 'rep_number', label: 'Rep #' },
  { key: 'total_cash_system', label: 'Cash (System)' },
  { key: 'total_cash_actual', label: 'Cash (Actual)' },
  { key: 'variance', label: 'Variance' },
  { key: 'cash_shortage', label: 'Cash Shortage' },
  { key: 'total_cheque_system', label: 'Cheques' },
  { key: 'cheque_count', label: 'Cheque Count' },
  { key: 'status', label: 'Status' },
  { key: 'temp_adj_amount', label: 'Temp Adj.' },
  { key: 'submitted_at', label: 'Submitted' },
];

function mapSummaryExportRows(rows) {
  return rows.map((r) => ({
    rep_name: r.rep_name || '',
    rep_number: r.rep_number || '',
    handover_count: r.handover_count,
    total_cash_system: fmtNum(r.total_cash_system),
    total_cash_actual: fmtNum(r.total_cash_actual),
    total_variance: fmtNum(r.total_variance),
    shortage_count: r.shortage_count,
    total_shortage: fmtNum(r.total_shortage),
    total_temp_adj: fmtNum(r.total_temp_adj),
    total_cheque_system: fmtNum(r.total_cheque_system),
    approved_count: r.approved_count,
    pending_count: r.pending_count,
    rejected_count: r.rejected_count,
  }));
}

function mapDetailExportRows(rows) {
  return rows.map((r) => {
    const variance = Number(r.variance || 0);
    return {
      handover_date: fmtDate(r.handover_date),
      rep_name: r.rep_name || '',
      rep_number: r.rep_number || '',
      total_cash_system: fmtNum(r.total_cash_system),
      total_cash_actual: fmtNum(r.total_cash_actual),
      variance: fmtNum(r.variance),
      cash_shortage: variance < -0.01 ? fmtNum(Math.abs(variance)) : '',
      total_cheque_system: fmtNum(r.total_cheque_system),
      cheque_count: r.cheque_count,
      status: STATUS_LABELS[r.status] || r.status || '',
      temp_adj_amount: r.temp_adj_amount ? fmtNum(r.temp_adj_amount) : '',
      submitted_at: fmtDateTime(r.submitted_at),
    };
  });
}

function reportTitle(query) {
  const parts = ['Rep-wise Cash & Cheque Handover Report'];
  if (query.from && query.to) parts.push(`${query.from} to ${query.to}`);
  else if (query.from) parts.push(`from ${query.from}`);
  else if (query.to) parts.push(`to ${query.to}`);
  return parts.join(' · ');
}

module.exports = {
  fetchBreakdown,
  fetchHandoverRows,
  SUMMARY_COLUMNS,
  DETAIL_COLUMNS,
  mapSummaryExportRows,
  mapDetailExportRows,
  reportTitle,
};
