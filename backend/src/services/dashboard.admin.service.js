/**
 * Admin dashboard — extended KPIs, trends, regions, ops load, activity feed.
 */

const pool = require('../config/db');
const { getDashboardSummary } = require('./dashboard.service');

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function pctChange(current, prior) {
  const c = num(current);
  const p = num(prior);
  if (p === 0) return c > 0 ? 100 : 0;
  return Math.round(((c - p) / p) * 1000) / 10;
}

async function getSetting(key, client = pool) {
  const { rows } = await client.query(`SELECT value FROM system_settings WHERE key = $1`, [key]);
  return rows[0]?.value ?? null;
}

async function dailySalesSeries(days, client = pool) {
  const { rows } = await client.query(
    `SELECT d::date AS day,
            COALESCE(SUM(ci.total_amount), 0)::numeric AS total,
            COUNT(ci.id)::int AS invoice_count
     FROM generate_series(
       CURRENT_DATE - ($1::int - 1),
       CURRENT_DATE,
       '1 day'::interval
     ) AS d
     LEFT JOIN customer_invoices ci
       ON ci.invoice_date = d::date AND ci.status != 'cancelled'
     GROUP BY d::date
     ORDER BY d::date ASC`,
    [days]
  );
  return rows.map((r) => ({
    date: r.day,
    sales: num(r.total),
    invoices: parseInt(r.invoice_count, 10) || 0,
  }));
}

async function priorFinanceTotals(client = pool) {
  const { rows: dateRows } = await client.query(
    `SELECT CURRENT_DATE::text AS as_of,
            date_trunc('month', CURRENT_DATE)::date::text AS mtd_start,
            (CURRENT_DATE - (EXTRACT(ISODOW FROM CURRENT_DATE)::int - 1))::date::text AS wtd_start,
            (date_trunc('month', CURRENT_DATE) - INTERVAL '1 month')::date::text AS prior_mtd_start,
            (date_trunc('month', CURRENT_DATE) - INTERVAL '1 day')::date::text AS prior_mtd_end,
            (CURRENT_DATE - (EXTRACT(ISODOW FROM CURRENT_DATE)::int - 1) - INTERVAL '7 days')::date::text AS prior_wtd_start,
            (CURRENT_DATE - (EXTRACT(ISODOW FROM CURRENT_DATE)::int - 1) - INTERVAL '1 day')::date::text AS prior_wtd_end`
  );
  const d = dateRows[0];
  const asOf = d.as_of;

  const priorMtdDays = Math.max(
    1,
    Math.floor(
      (new Date(asOf) - new Date(d.mtd_start)) / 86400000
    ) + 1
  );
  const priorMtdAlignedEnd = new Date(d.prior_mtd_start);
  priorMtdAlignedEnd.setDate(priorMtdAlignedEnd.getDate() + priorMtdDays - 1);
  const priorMtdAlignedEndStr = priorMtdAlignedEnd.toISOString().slice(0, 10);

  const [priorMtd, priorWtd, priorAr] = await Promise.all([
    client.query(
      `SELECT COALESCE(SUM(total_amount), 0)::numeric AS total, COUNT(*)::int AS invoice_count
       FROM customer_invoices
       WHERE status != 'cancelled'
         AND invoice_date >= $1::date AND invoice_date <= $2::date`,
      [d.prior_mtd_start, priorMtdAlignedEndStr]
    ),
    client.query(
      `SELECT COALESCE(SUM(total_amount), 0)::numeric AS total
       FROM customer_invoices
       WHERE status != 'cancelled'
         AND invoice_date >= $1::date AND invoice_date <= $2::date`,
      [d.prior_wtd_start, d.prior_wtd_end]
    ),
    client.query(
      `SELECT COALESCE(SUM(ci.balance_due), 0)::numeric AS ar
       FROM customer_invoices ci
       WHERE ci.status IN ('open', 'partial') AND ci.balance_due > 0
         AND ci.invoice_date <= (CURRENT_DATE - INTERVAL '30 days')::date`
    ),
  ]);

  return {
    prior_sales_mtd: num(priorMtd.rows[0]?.total),
    prior_invoices_mtd: parseInt(priorMtd.rows[0]?.invoice_count, 10) || 0,
    prior_sales_wtd: num(priorWtd.rows[0]?.total),
    prior_outstanding_ar: num(priorAr.rows[0]?.ar),
  };
}

async function regionSummary(client = pool) {
  const { rows } = await client.query(
    `SELECT COALESCE(NULLIF(TRIM(sr.region), ''), 'Unassigned') AS region,
            COUNT(DISTINCT s.id) FILTER (WHERE s.is_active IS NOT FALSE)::int AS shop_count,
            COUNT(DISTINCT s.id) FILTER (
              WHERE s.is_active IS NOT FALSE
                AND s.next_visit_date IS NOT NULL
                AND s.next_visit_date < CURRENT_DATE
            )::int AS overdue_visits,
            COALESCE(SUM(ci.total_amount) FILTER (
              WHERE ci.status != 'cancelled'
                AND ci.invoice_date >= date_trunc('month', CURRENT_DATE)::date
            ), 0)::numeric AS sales_mtd
     FROM sales_routes sr
     LEFT JOIN shops s ON s.route_id = sr.id
     LEFT JOIN customer_invoices ci ON ci.shop_id = s.id
     GROUP BY COALESCE(NULLIF(TRIM(sr.region), ''), 'Unassigned')
     ORDER BY sales_mtd DESC, shop_count DESC
     LIMIT 12`
  );
  return rows.map((r) => ({
    region: r.region,
    shop_count: r.shop_count ?? 0,
    overdue_visits: r.overdue_visits ?? 0,
    sales_mtd: num(r.sales_mtd),
  }));
}

async function opsLoad(client = pool) {
  const [stock, proc, routes, invoices] = await Promise.all([
    client.query(
      `SELECT
         COUNT(*) FILTER (WHERE ok)::int AS above_reorder,
         COUNT(*)::int AS total_products
       FROM (
         SELECT p.id,
                COALESCE(SUM(sb.qty_available), 0) > p.reorder_level AS ok
         FROM products p
         LEFT JOIN stock_batches sb ON sb.product_id = p.id
         WHERE p.is_active = TRUE
         GROUP BY p.id, p.reorder_level
       ) t`
    ),
    client.query(
      `SELECT
         (SELECT COUNT(*)::int FROM purchase_orders WHERE status = 'approved') AS approved_pos,
         (SELECT COUNT(*)::int FROM grn WHERE status = 'draft') AS draft_grns`
    ),
    client.query(
      `SELECT
         COUNT(*) FILTER (
           WHERE s.is_active IS NOT FALSE AND s.next_visit_date = CURRENT_DATE
         )::int AS due_today,
         COUNT(*) FILTER (
           WHERE s.is_active IS NOT FALSE
             AND s.next_visit_date IS NOT NULL
             AND s.next_visit_date < CURRENT_DATE
         )::int AS overdue,
         COUNT(*) FILTER (WHERE s.is_active IS NOT FALSE)::int AS active_shops
       FROM shops s`
    ),
    client.query(
      `SELECT
         COUNT(*) FILTER (WHERE ci.invoice_date = CURRENT_DATE)::int AS today_count,
         COUNT(*) FILTER (
           WHERE ci.invoice_date >= CURRENT_DATE - INTERVAL '6 days'
         )::int AS week_count
       FROM customer_invoices ci
       WHERE ci.status != 'cancelled'`
    ),
  ]);

  const totalProducts = parseInt(stock.rows[0]?.total_products, 10) || 0;
  const aboveReorder = parseInt(stock.rows[0]?.above_reorder, 10) || 0;
  const approvedPos = parseInt(proc.rows[0]?.approved_pos, 10) || 0;
  const draftGrns = parseInt(proc.rows[0]?.draft_grns, 10) || 0;
  const dueToday = parseInt(routes.rows[0]?.due_today, 10) || 0;
  const overdue = parseInt(routes.rows[0]?.overdue, 10) || 0;
  const activeShops = parseInt(routes.rows[0]?.active_shops, 10) || 0;
  const todayInvoices = parseInt(invoices.rows[0]?.today_count, 10) || 0;
  const weekInvoices = parseInt(invoices.rows[0]?.week_count, 10) || 0;
  const avgDaily = weekInvoices / 7;

  const warehouseUtil = totalProducts > 0 ? Math.round((aboveReorder / totalProducts) * 100) : 100;
  const procurementLoad = approvedPos + draftGrns > 0
    ? Math.round((draftGrns / (approvedPos + draftGrns)) * 100)
    : 0;
  const routeActivity = activeShops > 0
    ? Math.round(((activeShops - overdue) / activeShops) * 100)
    : 100;
  const invoiceThroughput = avgDaily > 0
    ? Math.min(100, Math.round((todayInvoices / avgDaily) * 100))
    : todayInvoices > 0 ? 100 : 0;

  return {
    warehouse_utilization: warehouseUtil,
    procurement_pipeline: procurementLoad,
    route_activity: routeActivity,
    invoice_throughput: invoiceThroughput,
    meta: {
      above_reorder: aboveReorder,
      total_products: totalProducts,
      approved_pos: approvedPos,
      draft_grns: draftGrns,
      due_today: dueToday,
      overdue_visits: overdue,
      today_invoices: todayInvoices,
      avg_daily_invoices: Math.round(avgDaily * 10) / 10,
    },
  };
}

async function activityFeed(client = pool) {
  const [visits, stock, grns, invoices] = await Promise.all([
    client.query(
      `SELECT s.name, s.next_visit_date AS at, sr.name AS route_name, sr.region AS route_region
       FROM shops s
       JOIN sales_routes sr ON sr.id = s.route_id
       WHERE s.is_active = TRUE
         AND s.next_visit_date IS NOT NULL
         AND s.next_visit_date < CURRENT_DATE
       ORDER BY s.next_visit_date DESC
       LIMIT 4`
    ),
    client.query(
      `SELECT p.name AS product_name, p.reorder_level,
              COALESCE(SUM(sb.qty_available), 0)::numeric AS qty
       FROM products p
       LEFT JOIN stock_batches sb ON sb.product_id = p.id
       WHERE p.is_active = TRUE
       GROUP BY p.id, p.name, p.reorder_level
       HAVING COALESCE(SUM(sb.qty_available), 0) <= p.reorder_level
       ORDER BY (p.reorder_level - COALESCE(SUM(sb.qty_available), 0)) DESC
       LIMIT 3`
    ),
    client.query(
      `SELECT g.grn_number, g.created_at AS at
       FROM grn g
       WHERE g.status = 'draft'
       ORDER BY g.created_at DESC
       LIMIT 3`
    ),
    client.query(
      `SELECT ci.invoice_number, ci.total_amount, ci.invoice_date AS at, ci.created_at
       FROM customer_invoices ci
       WHERE ci.status != 'cancelled'
       ORDER BY ci.created_at DESC
       LIMIT 3`
    ),
  ]);

  const items = [];

  visits.rows.forEach((r) => {
    items.push({
      type: 'visit_overdue',
      title: `Overdue visit: ${r.name}`,
      subtitle: `${r.route_name}${r.route_region ? ` · ${r.route_region}` : ''}`,
      at: r.at,
      tone: 'warning',
    });
  });

  stock.rows.forEach((r) => {
    items.push({
      type: 'low_stock',
      title: `Low stock: ${r.product_name}`,
      subtitle: `${num(r.qty)} on hand · reorder ${num(r.reorder_level)}`,
      at: new Date().toISOString(),
      tone: 'danger',
    });
  });

  grns.rows.forEach((r) => {
    items.push({
      type: 'grn_draft',
      title: `Draft GRN ${r.grn_number}`,
      subtitle: 'Awaiting approval',
      at: r.at,
      tone: 'info',
    });
  });

  invoices.rows.forEach((r) => {
    items.push({
      type: 'invoice',
      title: `Invoice ${r.invoice_number}`,
      subtitle: `Rs ${num(r.total_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
      at: r.created_at || r.at,
      tone: 'success',
    });
  });

  items.sort((a, b) => new Date(b.at) - new Date(a.at));
  return items.slice(0, 10);
}

async function getAdminDashboard(userId, role) {
  const [summary, prior, trend7d, regions, ops, activity, targetRaw] = await Promise.all([
    getDashboardSummary(userId, role),
    priorFinanceTotals(),
    dailySalesSeries(7),
    regionSummary(),
    opsLoad(),
    activityFeed(),
    getSetting('monthly_sales_target'),
  ]);

  const targetConfigured = num(targetRaw);
  const salesTarget = targetConfigured > 0
    ? targetConfigured
    : (summary.sales_mtd != null && num(summary.sales_mtd) > 0
      ? Math.ceil(num(summary.sales_mtd) * 1.2)
      : 100000);

  const salesTrend = trend7d.map((d) => d.sales);
  const invoiceTrend = trend7d.map((d) => d.invoices);

  return {
    ...summary,
    sales_target: salesTarget,
    sales_target_configured: targetConfigured > 0,
    prior_sales_mtd: prior.prior_sales_mtd,
    prior_sales_wtd: prior.prior_sales_wtd,
    prior_invoices_mtd: prior.prior_invoices_mtd,
    prior_outstanding_ar: prior.prior_outstanding_ar,
    deltas: {
      sales_mtd: pctChange(summary.sales_mtd, prior.prior_sales_mtd),
      sales_wtd: pctChange(summary.sales_wtd, prior.prior_sales_wtd),
      invoices_mtd: pctChange(summary.invoices_mtd, prior.prior_invoices_mtd),
      outstanding_ar: pctChange(summary.outstanding_ar, prior.prior_outstanding_ar),
    },
    trends: {
      sales_7d: salesTrend,
      invoices_7d: invoiceTrend,
    },
    region_summary: regions,
    ops_load: ops,
    activity,
  };
}

module.exports = {
  getAdminDashboard,
};
