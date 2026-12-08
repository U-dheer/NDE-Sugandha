const pool = require('../config/db');
const cashHandoverReport = require('./cashHandoverReport.service');

function r2(x) {
  return Math.round(Number(x) * 100) / 100;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

async function getRepInfo(salespersonId, client = pool) {
  const { rows } = await client.query(
    `SELECT sp.id, sp.rep_number, sp.kind, u.full_name AS rep_name, u.username
     FROM salespersons sp
     JOIN users u ON u.id = sp.user_id
     WHERE sp.id = $1 AND sp.is_active = TRUE`,
    [salespersonId]
  );
  return rows[0] || null;
}

async function repMonthlySummary({ startDate, endDate, salespersonId, client = pool }) {
  const rep = await getRepInfo(salespersonId, client);
  if (!rep) {
    const e = new Error('Sales rep not found');
    e.statusCode = 404;
    throw e;
  }

  const p = [salespersonId, startDate, endDate];

  const { rows: salesRows } = await client.query(
    `SELECT COUNT(*)::int AS invoice_count,
            COALESCE(SUM(ci.total_amount), 0)::numeric AS total_sales,
            COALESCE(SUM(ci.amount_paid), 0)::numeric AS invoice_collected,
            COALESCE(SUM(ci.balance_due), 0)::numeric AS invoice_balance,
            COALESCE(SUM(CASE WHEN ci.payment_type = 'cash' THEN ci.total_amount ELSE 0 END), 0)::numeric AS cash_sales,
            COALESCE(SUM(CASE WHEN ci.payment_type = 'cheque' THEN ci.total_amount ELSE 0 END), 0)::numeric AS cheque_sales,
            COALESCE(SUM(CASE WHEN ci.payment_type IN ('credit', 'partial') THEN ci.total_amount ELSE 0 END), 0)::numeric AS credit_sales,
            COALESCE(SUM(CASE WHEN ci.payment_type = 'partial' THEN ci.amount_paid ELSE 0 END), 0)::numeric AS partial_collected
     FROM customer_invoices ci
     JOIN shops sh ON sh.id = ci.shop_id
     JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE sr.assigned_salesperson_id = $1
       AND ci.status != 'cancelled'
       AND ci.invoice_date >= $2::date AND ci.invoice_date <= $3::date`,
    p
  );
  const sales = salesRows[0];

  const { rows: receiptRows } = await client.query(
    `SELECT COUNT(*)::int AS receipt_count,
            COALESCE(SUM(cash_amount), 0)::numeric AS receipt_cash,
            COALESCE(SUM(cheque_amount), 0)::numeric AS receipt_cheque,
            COALESCE(SUM(total_applied), 0)::numeric AS receipt_applied
     FROM rep_receipts
     WHERE salesperson_id = $1
       AND receipt_date >= $2::date AND receipt_date <= $3::date`,
    p
  );
  const receipts = receiptRows[0];

  const { rows: outRows } = await client.query(
    `SELECT COUNT(*)::int AS open_invoice_count,
            COALESCE(SUM(ci.balance_due), 0)::numeric AS portfolio_outstanding,
            COUNT(DISTINCT sh.id)::int AS shops_with_balance
     FROM customer_invoices ci
     JOIN shops sh ON sh.id = ci.shop_id
     JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE sr.assigned_salesperson_id = $1
       AND ci.status IN ('open', 'partial')
       AND ci.balance_due > 0`,
    [salespersonId]
  );
  const outstanding = outRows[0];

  const { rows: returnAgg } = await client.query(
    `SELECT COUNT(DISTINCT cr.id)::int AS return_count,
            COALESCE(SUM(crl.line_value), 0)::numeric AS return_value
     FROM customer_returns cr
     JOIN customer_return_lines crl ON crl.return_id = cr.id
     WHERE cr.salesperson_id = $1
       AND cr.created_at::date >= $2::date AND cr.created_at::date <= $3::date`,
    p
  );
  const returns = returnAgg[0];

  const handoverQuery = { from: startDate, to: endDate, rep_id: String(salespersonId) };
  const [handoverBreakdown, handoverRows] = await Promise.all([
    cashHandoverReport.fetchBreakdown(handoverQuery),
    cashHandoverReport.fetchHandoverRows(handoverQuery),
  ]);
  const handover = handoverBreakdown[0] || {};

  const invoiceCollected = num(sales.invoice_collected);
  const receiptApplied = num(receipts.receipt_applied);
  const receiptCash = num(receipts.receipt_cash);
  const receiptCheque = num(receipts.receipt_cheque);
  const totalCollected = r2(invoiceCollected + receiptApplied);

  const summary = {
    invoice_count: sales.invoice_count,
    total_sales: r2(sales.total_sales),
    cash_sales: r2(sales.cash_sales),
    credit_sales: r2(sales.credit_sales),
    cheque_sales: r2(sales.cheque_sales),
    invoice_collected: r2(invoiceCollected),
    receipt_count: receipts.receipt_count,
    receipt_cash: r2(receiptCash),
    receipt_cheque: r2(receiptCheque),
    receipt_applied: r2(receiptApplied),
    total_collected: totalCollected,
    portfolio_outstanding: r2(outstanding.portfolio_outstanding),
    open_invoice_count: outstanding.open_invoice_count,
    shops_with_balance: outstanding.shops_with_balance,
    return_count: returns.return_count,
    return_value: r2(returns.return_value),
    handover_count: Number(handover.handover_count || 0),
    cash_system: r2(handover.total_cash_system),
    cash_actual: r2(handover.total_cash_actual),
    cash_variance: r2(handover.total_variance),
    cash_shortage: r2(handover.total_shortage),
    shortage_days: Number(handover.shortage_count || 0),
    cheque_handover: r2(handover.total_cheque_system),
    handovers_approved: Number(handover.approved_count || 0),
    handovers_pending: Number(handover.pending_count || 0),
    handovers_rejected: Number(handover.rejected_count || 0),
  };

  const { rows: invoices } = await client.query(
    `SELECT ci.invoice_number, sh.name AS shop_name, ci.invoice_date,
            ci.total_amount AS bill_amount, ci.amount_paid AS received,
            ci.balance_due, ci.status, ci.payment_type
     FROM customer_invoices ci
     JOIN shops sh ON sh.id = ci.shop_id
     JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE sr.assigned_salesperson_id = $1
       AND ci.status != 'cancelled'
       AND ci.invoice_date >= $2::date AND ci.invoice_date <= $3::date
     ORDER BY ci.invoice_date, ci.invoice_number
     LIMIT 500`,
    p
  );

  const { rows: returnLines } = await client.query(
    `SELECT cr.id AS return_id, cr.created_at::date AS return_date, cr.status,
            sh.name AS shop_name, inv.invoice_number,
            COALESCE(SUM(crl.line_value), 0)::numeric AS return_value
     FROM customer_returns cr
     LEFT JOIN shops sh ON sh.id = cr.shop_id
     JOIN customer_invoices inv ON inv.id = cr.invoice_id
     JOIN customer_return_lines crl ON crl.return_id = cr.id
     WHERE cr.salesperson_id = $1
       AND cr.created_at::date >= $2::date AND cr.created_at::date <= $3::date
     GROUP BY cr.id, cr.created_at, cr.status, sh.name, inv.invoice_number
     ORDER BY cr.created_at DESC
     LIMIT 200`,
    p
  );

  const { rows: outstandingShops } = await client.query(
    `SELECT sh.name AS shop_name, sh.shop_number,
            COUNT(ci.id)::int AS open_invoices,
            COALESCE(SUM(ci.balance_due), 0)::numeric AS balance_due
     FROM customer_invoices ci
     JOIN shops sh ON sh.id = ci.shop_id
     JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE sr.assigned_salesperson_id = $1
       AND ci.status IN ('open', 'partial')
       AND ci.balance_due > 0
     GROUP BY sh.id, sh.name, sh.shop_number
     ORDER BY balance_due DESC
     LIMIT 100`,
    [salespersonId]
  );

  return {
    rep: {
      id: rep.id,
      rep_name: rep.rep_name,
      rep_number: rep.rep_number,
      kind: rep.kind,
    },
    period: { startDate, endDate },
    summary,
    invoices: invoices.map((r) => ({
      ...r,
      bill_amount: r2(r.bill_amount),
      received: r2(r.received),
      balance_due: r2(r.balance_due),
      invoice_date: String(r.invoice_date).slice(0, 10),
    })),
    returns: returnLines.map((r) => ({
      ...r,
      return_value: r2(r.return_value),
      return_date: String(r.return_date).slice(0, 10),
    })),
    outstanding_shops: outstandingShops.map((r) => ({
      ...r,
      balance_due: r2(r.balance_due),
    })),
    handovers: handoverRows.map((h) => ({
      handover_date: String(h.handover_date).slice(0, 10),
      status: h.status,
      cash_system: r2(h.total_cash_system),
      cash_actual: r2(h.total_cash_actual),
      variance: r2(h.variance),
      cash_shortage: h.variance < -0.01 ? r2(Math.abs(h.variance)) : 0,
      cheques: r2(h.total_cheque_system),
      cheque_count: Number(h.cheque_count || 0),
    })),
  };
}

const SUMMARY_EXPORT_COLUMNS = [
  { key: 'metric', label: 'Metric' },
  { key: 'value', label: 'Value' },
];

function mapSummaryExportRows(data) {
  const s = data.summary;
  const rep = data.rep;
  return [
    { metric: 'Rep', value: `${rep.rep_name}${rep.rep_number ? ` (#${rep.rep_number})` : ''}` },
    { metric: 'Period', value: `${data.period.startDate} to ${data.period.endDate}` },
    { metric: 'Total Sales', value: s.total_sales.toFixed(2) },
    { metric: 'Invoices', value: String(s.invoice_count) },
    { metric: 'Cash Sales', value: s.cash_sales.toFixed(2) },
    { metric: 'Credit Sales', value: s.credit_sales.toFixed(2) },
    { metric: 'Total Collected', value: s.total_collected.toFixed(2) },
    { metric: 'Invoice Collected', value: s.invoice_collected.toFixed(2) },
    { metric: 'Receipt Cash', value: s.receipt_cash.toFixed(2) },
    { metric: 'Receipt Cheque', value: s.receipt_cheque.toFixed(2) },
    { metric: 'Portfolio Outstanding', value: s.portfolio_outstanding.toFixed(2) },
    { metric: 'Open Invoices', value: String(s.open_invoice_count) },
    { metric: 'Sales Returns', value: `${s.return_count} (Rs ${s.return_value.toFixed(2)})` },
    { metric: 'Handovers', value: String(s.handover_count) },
    { metric: 'Cash (System)', value: s.cash_system.toFixed(2) },
    { metric: 'Cash (Actual)', value: s.cash_actual.toFixed(2) },
    { metric: 'Cash Variance', value: s.cash_variance.toFixed(2) },
    { metric: 'Cash Shortage', value: s.cash_shortage.toFixed(2) },
    { metric: 'Shortage Days', value: String(s.shortage_days) },
    { metric: 'Cheques Handed Over', value: s.cheque_handover.toFixed(2) },
  ];
}

const INVOICE_COLUMNS = [
  { key: 'invoice_number', label: 'Invoice #' },
  { key: 'shop_name', label: 'Shop' },
  { key: 'invoice_date', label: 'Date' },
  { key: 'bill_amount', label: 'Bill' },
  { key: 'received', label: 'Received' },
  { key: 'balance_due', label: 'Balance' },
  { key: 'status', label: 'Status' },
];

const RETURN_COLUMNS = [
  { key: 'return_date', label: 'Date' },
  { key: 'return_id', label: 'Return #' },
  { key: 'shop_name', label: 'Shop' },
  { key: 'invoice_number', label: 'Invoice' },
  { key: 'return_value', label: 'Value' },
  { key: 'status', label: 'Status' },
];

const OUTSTANDING_COLUMNS = [
  { key: 'shop_name', label: 'Shop' },
  { key: 'shop_number', label: 'Shop #' },
  { key: 'open_invoices', label: 'Open Inv.' },
  { key: 'balance_due', label: 'Balance Due' },
];

const HANDOVER_COLUMNS = [
  { key: 'handover_date', label: 'Date' },
  { key: 'cash_system', label: 'Cash (System)' },
  { key: 'cash_actual', label: 'Cash (Actual)' },
  { key: 'variance', label: 'Variance' },
  { key: 'cash_shortage', label: 'Shortage' },
  { key: 'cheques', label: 'Cheques' },
  { key: 'status', label: 'Status' },
];

function mapInvoiceExportRows(rows) {
  return rows.map((r) => ({
    ...r,
    bill_amount: Number(r.bill_amount).toFixed(2),
    received: Number(r.received).toFixed(2),
    balance_due: Number(r.balance_due).toFixed(2),
  }));
}

function mapReturnExportRows(rows) {
  return rows.map((r) => ({
    ...r,
    return_value: Number(r.return_value).toFixed(2),
    shop_name: r.shop_name || '—',
  }));
}

function mapOutstandingExportRows(rows) {
  return rows.map((r) => ({
    ...r,
    balance_due: Number(r.balance_due).toFixed(2),
    shop_number: r.shop_number || '—',
  }));
}

function mapHandoverExportRows(rows) {
  return rows.map((r) => ({
    ...r,
    cash_system: Number(r.cash_system).toFixed(2),
    cash_actual: Number(r.cash_actual).toFixed(2),
    variance: Number(r.variance).toFixed(2),
    cash_shortage: Number(r.cash_shortage).toFixed(2),
    cheques: Number(r.cheques).toFixed(2),
    status: r.status === 'open' ? 'Pending' : r.status,
  }));
}

function reportTitle(data) {
  const rep = data.rep;
  return `Rep Monthly Summary — ${rep.rep_name}${rep.rep_number ? ` (#${rep.rep_number})` : ''}`;
}

module.exports = {
  repMonthlySummary,
  SUMMARY_EXPORT_COLUMNS,
  INVOICE_COLUMNS,
  RETURN_COLUMNS,
  OUTSTANDING_COLUMNS,
  HANDOVER_COLUMNS,
  mapSummaryExportRows,
  mapInvoiceExportRows,
  mapReturnExportRows,
  mapOutstandingExportRows,
  mapHandoverExportRows,
  reportTitle,
};
