/**
 * Day 12 — Role-scoped dashboard KPI snapshot (single round-trip for Home).
 */

const pool = require('../config/db');
const { unreadCount } = require('./notification.service');
const { getSalespersonIdByUserId } = require('./invoiceGeneration.service');

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

async function sumSalesInRange(startDate, endDate, salespersonId, client = pool) {
  let idx = 3;
  let scopeSql = '';
  const params = [startDate, endDate];
  if (salespersonId != null) {
    scopeSql = ` AND sr.assigned_salesperson_id = $${idx++}`;
    params.push(salespersonId);
  }
  const { rows } = await client.query(
    `SELECT COALESCE(SUM(ci.total_amount), 0)::numeric AS total,
            COUNT(*)::int AS invoice_count
     FROM customer_invoices ci
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     LEFT JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE ci.status != 'cancelled'
       AND ci.invoice_date >= $1::date
       AND ci.invoice_date <= $2::date
       ${scopeSql}`,
    params
  );
  return {
    total: num(rows[0]?.total),
    invoice_count: parseInt(rows[0]?.invoice_count, 10) || 0,
  };
}

async function sumOutstandingAr(salespersonId, client = pool) {
  const params = [];
  let scopeSql = '';
  if (salespersonId != null) {
    scopeSql = ` AND EXISTS (
      SELECT 1 FROM shops sh
      JOIN sales_routes sr ON sr.id = sh.route_id AND sr.assigned_salesperson_id = $1
      WHERE sh.customer_id = ci.customer_id AND sh.is_active IS NOT FALSE
    )`;
    params.push(salespersonId);
  }
  const { rows } = await client.query(
    `SELECT COALESCE(SUM(ci.balance_due), 0)::numeric AS ar
     FROM customer_invoices ci
     WHERE ci.status IN ('open', 'partial')
       AND ci.balance_due > 0
       ${scopeSql}`,
    params
  );
  return num(rows[0]?.ar);
}

async function countLowStockProducts(client = pool) {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS c
     FROM (
       SELECT p.id
       FROM products p
       LEFT JOIN stock_batches sb ON sb.product_id = p.id
       WHERE p.is_active = TRUE
       GROUP BY p.id, p.reorder_level
       HAVING COALESCE(SUM(sb.qty_available), 0) <= p.reorder_level
     ) t`
  );
  return rows[0]?.c ?? 0;
}

async function countExpiryBatchesWithin30Days(client = pool) {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS c
     FROM stock_batches sb
     WHERE sb.qty_available > 0
       AND sb.expiry_date IS NOT NULL
       AND sb.expiry_date <= CURRENT_DATE + INTERVAL '30 days'`
  );
  return rows[0]?.c ?? 0;
}

async function countDraftGrns(client = pool) {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS c FROM grn WHERE status = 'draft'`
  );
  return rows[0]?.c ?? 0;
}

async function countApprovedOpenPos(client = pool) {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS c FROM purchase_orders WHERE status = 'approved'`
  );
  return rows[0]?.c ?? 0;
}

/**
 * @param {number} userId
 * @param {string} role
 */
async function getDashboardSummary(userId, role) {
  const { rows: dateRows } = await pool.query(
    `SELECT CURRENT_DATE::text AS as_of,
            date_trunc('month', CURRENT_DATE)::date::text AS mtd_start,
            (CURRENT_DATE - (EXTRACT(ISODOW FROM CURRENT_DATE)::int - 1))::date::text AS wtd_start`
  );
  const asOf = dateRows[0]?.as_of || new Date().toISOString().slice(0, 10);
  const mtdStart = dateRows[0]?.mtd_start;
  const wtdStart = dateRows[0]?.wtd_start;

  /** @type {number|null} */
  let financeSp = null;
  if (role === 'sales_rep' || role === 'agent') {
    financeSp = await getSalespersonIdByUserId(userId);
  }

  const [unread, lowStock, expiryBatches] = await Promise.all([
    unreadCount(userId),
    countLowStockProducts(),
    countExpiryBatchesWithin30Days(),
  ]);

  const result = {
    as_of: asOf,
    role,
    unread_notifications: unread,
    low_stock_product_count: lowStock,
    expiry_batch_count: expiryBatches,
    sales_mtd: null,
    sales_wtd: null,
    invoices_mtd: null,
    outstanding_ar: null,
    draft_grn_count: null,
    approved_open_po_count: null,
  };

  const canFinance = ['admin', 'super_admin', 'accountant', 'sales_rep', 'agent'].includes(role);
  if (canFinance) {
    const spFilter = role === 'admin' || role === 'super_admin' || role === 'accountant' ? null : financeSp;
    if (spFilter === null && (role === 'sales_rep' || role === 'agent')) {
      result.sales_mtd = 0;
      result.sales_wtd = 0;
      result.invoices_mtd = 0;
      result.outstanding_ar = 0;
    } else {
      const [mtd, wtd, ar] = await Promise.all([
        sumSalesInRange(mtdStart, asOf, spFilter),
        sumSalesInRange(wtdStart, asOf, spFilter),
        sumOutstandingAr(spFilter),
      ]);
      result.sales_mtd = mtd.total;
      result.invoices_mtd = mtd.invoice_count;
      result.sales_wtd = wtd.total;
      result.outstanding_ar = ar;
    }
  }

  if (role === 'admin' || role === 'warehouse') {
    const [grns, pos] = await Promise.all([countDraftGrns(), countApprovedOpenPos()]);
    result.draft_grn_count = grns;
    result.approved_open_po_count = pos;
  }

  return result;
}

module.exports = {
  getDashboardSummary,
};
