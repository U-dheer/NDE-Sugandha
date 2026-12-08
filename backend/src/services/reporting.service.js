/**
 * Day 10 — Reporting queries (FR-RPT-*).
 */

const pool = require('../config/db');
const { getGraceDays } = require('./customerCredit.service');

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

async function getYieldThreshold(client = pool) {
  const { rows } = await client.query(
    `SELECT value FROM system_settings WHERE key = 'production_yield_alert_threshold_percent'`
  );
  const t = parseFloat(rows[0]?.value ?? '85');
  return Number.isFinite(t) && t > 0 ? t : 85;
}

function buildInvoiceFilters({ salespersonId, routeId, customerId }, startParamIndex) {
  let f = '';
  const params = [];
  let i = startParamIndex;
  if (salespersonId != null) {
    f += ` AND sr.assigned_salesperson_id = $${i++}`;
    params.push(salespersonId);
  }
  if (routeId != null) {
    f += ` AND sr.id = $${i++}`;
    params.push(routeId);
  }
  if (customerId != null) {
    f += ` AND ci.customer_id = $${i++}`;
    params.push(customerId);
  }
  return { filterSql: f, extraParams: params, nextIndex: i };
}

/**
 * Sales report with optional filters; groupBy: day | month | year
 */
async function salesReport({ startDate, endDate, groupBy, salespersonId, routeId, customerId, client = pool }) {
  const trunc = groupBy === 'year' ? 'year' : groupBy === 'month' ? 'month' : 'day';
  const { filterSql, extraParams } = buildInvoiceFilters({ salespersonId, routeId, customerId }, 4);

  const periodParams = [startDate, endDate, trunc, ...extraParams];
  const { rows: periods } = await client.query(
    `SELECT date_trunc($3::text, ci.invoice_date)::date AS period_start,
            COUNT(*)::int AS invoice_count,
            COALESCE(SUM(ci.total_amount), 0)::numeric AS total_revenue,
            COALESCE(SUM(CASE WHEN ci.payment_type = 'cash' THEN ci.total_amount ELSE 0 END), 0)::numeric AS cash_total,
            COALESCE(SUM(CASE WHEN ci.payment_type IN ('credit', 'partial') THEN ci.total_amount ELSE 0 END), 0)::numeric AS credit_total
     FROM customer_invoices ci
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     LEFT JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE ci.status != 'cancelled'
       AND ci.is_remark_invoice = FALSE
       AND ci.invoice_date >= $1::date AND ci.invoice_date <= $2::date
       ${filterSql}
     GROUP BY date_trunc($3::text, ci.invoice_date)
     ORDER BY period_start`,
    periodParams
  );

  const { filterSql: tpF, extraParams: tpExtra } = buildInvoiceFilters(
    { salespersonId, routeId, customerId },
    3
  );
  const topProductsParams = [startDate, endDate, ...tpExtra];

  const { rows: topProducts } = await client.query(
    `SELECT p.id AS product_id, p.name AS product_name,
            SUM(ili.qty)::numeric AS qty_sold,
            SUM(ili.line_total)::numeric AS revenue
     FROM invoice_line_items ili
     JOIN customer_invoices ci ON ci.id = ili.invoice_id
     JOIN products p ON p.id = ili.product_id
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     LEFT JOIN sales_routes sr2 ON sr2.id = sh.route_id
     WHERE ci.status != 'cancelled'
       AND ci.invoice_date >= $1::date AND ci.invoice_date <= $2::date
       ${tpF.replace(/sr\./g, 'sr2.')}
     GROUP BY p.id, p.name
     ORDER BY revenue DESC
     LIMIT 25`,
    topProductsParams
  );

  const { filterSql: discFilterSql, extraParams: discExtra } = buildInvoiceFilters(
    { salespersonId, routeId, customerId },
    3
  );
  const discParams = [startDate, endDate, ...discExtra];
  const { rows: discRows } = await client.query(
    `SELECT AVG(
         CASE WHEN (COALESCE(ili.unit_price, 0) * COALESCE(ili.qty, 0)) > 0
              THEN (
                (COALESCE(ili.category_discount_percent, 0) + COALESCE(ili.line_discount_percent, 0)) / 2.0
              )
              ELSE NULL END
       ) AS avg_discount_percent_proxy
     FROM invoice_line_items ili
     JOIN customer_invoices ci ON ci.id = ili.invoice_id
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     LEFT JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE ci.status != 'cancelled'
       AND ci.invoice_date >= $1::date AND ci.invoice_date <= $2::date
       ${discFilterSql}`,
    discParams
  );

  return {
    group_by: groupBy,
    periods: periods.map((r) => ({
      period_start: r.period_start,
      invoice_count: r.invoice_count,
      total_revenue: num(r.total_revenue),
      cash_total: num(r.cash_total),
      credit_total: num(r.credit_total),
    })),
    top_products: topProducts.map((r) => ({
      product_id: r.product_id,
      product_name: r.product_name,
      qty_sold: num(r.qty_sold),
      revenue: num(r.revenue),
    })),
    average_discount_percent_proxy: num(discRows[0]?.avg_discount_percent_proxy),
  };
}

async function repPerformanceReport({ startDate, endDate, salespersonIdFilter, client = pool }) {
  const p = [startDate, endDate];
  let spCond = '';
  if (salespersonIdFilter != null) {
    spCond = ' AND sp.id = $3';
    p.push(salespersonIdFilter);
  }

  const { rows } = await client.query(
    `WITH sales_agg AS (
       SELECT sr.salesperson_id AS sp_id,
              COALESCE(SUM(ci.total_amount), 0)::numeric AS total_sales,
              COUNT(*)::int AS invoice_count
       FROM customer_invoices ci
       JOIN sales_references sr ON sr.id = ci.sales_reference_id
       WHERE ci.status != 'cancelled'
         AND ci.is_remark_invoice = FALSE
         AND ci.invoice_date >= $1::date AND ci.invoice_date <= $2::date
       GROUP BY sr.salesperson_id
     ),
     visits AS (
       SELECT sr.salesperson_id AS sp_id,
              COUNT(DISTINCT sr.shop_id)::int AS shops_visited_distinct
       FROM sales_references sr
       WHERE sr.status = 'submitted'
         AND sr.visit_date >= $1::date AND sr.visit_date <= $2::date
       GROUP BY sr.salesperson_id
     ),
     returns_c AS (
       SELECT cr.salesperson_id AS sp_id,
              COUNT(*)::int AS returns_initiated
       FROM customer_returns cr
       WHERE cr.created_at::date >= $1::date AND cr.created_at::date <= $2::date
       GROUP BY cr.salesperson_id
     ),
     shop_counts AS (
       SELECT sr.assigned_salesperson_id AS sp_id,
              COUNT(DISTINCT sh.id)::int AS shops_on_portfolio
       FROM shops sh
       JOIN sales_routes sr ON sr.id = sh.route_id AND sh.is_active = TRUE
       GROUP BY sr.assigned_salesperson_id
     ),
     outstanding AS (
       SELECT sr2.assigned_salesperson_id AS sp_id,
              COALESCE(SUM(ci.balance_due), 0)::numeric AS portfolio_outstanding
       FROM customer_invoices ci
       JOIN shops sh ON sh.id = ci.shop_id
       JOIN sales_routes sr2 ON sr2.id = sh.route_id
       WHERE ci.status IN ('open', 'partial') AND ci.balance_due > 0 AND ci.is_remark_invoice = FALSE
       GROUP BY sr2.assigned_salesperson_id
     )
     SELECT sp.id AS salesperson_id,
            u.full_name AS salesperson_name,
            COALESCE(sa.total_sales, 0)::numeric AS total_sales,
            COALESCE(sa.invoice_count, 0) AS invoice_count,
            COALESCE(v.shops_visited_distinct, 0) AS shops_visited_distinct,
            COALESCE(sc.shops_on_portfolio, 0) AS shops_on_portfolio,
            CASE WHEN COALESCE(sc.shops_on_portfolio, 0) > 0
                 THEN ROUND(100.0 * COALESCE(v.shops_visited_distinct, 0) / sc.shops_on_portfolio::numeric, 2)
                 ELSE NULL END AS visit_compliance_percent,
            COALESCE(o.portfolio_outstanding, 0)::numeric AS portfolio_outstanding,
            COALESCE(rc.returns_initiated, 0) AS returns_initiated
     FROM salespersons sp
     JOIN users u ON u.id = sp.user_id
     LEFT JOIN sales_agg sa ON sa.sp_id = sp.id
     LEFT JOIN visits v ON v.sp_id = sp.id
     LEFT JOIN shop_counts sc ON sc.sp_id = sp.id
     LEFT JOIN outstanding o ON o.sp_id = sp.id
     LEFT JOIN returns_c rc ON rc.sp_id = sp.id
     WHERE sp.is_active = TRUE ${spCond}
     ORDER BY u.full_name`,
    p
  );

  return rows.map((r) => ({
    salesperson_id: r.salesperson_id,
    salesperson_name: r.salesperson_name,
    total_sales: num(r.total_sales),
    invoice_count: r.invoice_count,
    shops_visited_distinct: r.shops_visited_distinct,
    shops_on_portfolio: r.shops_on_portfolio,
    visit_compliance_percent: r.visit_compliance_percent != null ? num(r.visit_compliance_percent) : null,
    portfolio_outstanding: num(r.portfolio_outstanding),
    returns_initiated: r.returns_initiated,
  }));
}

async function inventoryStatusReport({ storeType, client = pool }) {
  const p = [];
  let stF = '';
  if (storeType) {
    stF = ' WHERE sb.store_type = $1';
    p.push(storeType);
  }

  const { rows: batches } = await client.query(
    `SELECT sb.id AS stock_batch_id,
            sb.product_id,
            p.name AS product_name,
            sb.batch_no,
            sb.store_type,
            sb.qty_available,
            sb.cost_price,
            sb.expiry_date,
            sb.updated_at,
            p.reorder_level,
            p.unit,
            CASE
              WHEN sb.expiry_date IS NULL THEN 'unknown'
              WHEN sb.expiry_date <= CURRENT_DATE + INTERVAL '7 days' THEN 'red'
              WHEN sb.expiry_date <= CURRENT_DATE + INTERVAL '30 days' THEN 'amber'
              ELSE 'ok'
            END AS expiry_band,
            CASE
              WHEN sb.updated_at < NOW() - INTERVAL '60 days' AND sb.qty_available > 0 THEN TRUE
              ELSE FALSE
            END AS slow_moving_60d
     FROM stock_batches sb
     JOIN products p ON p.id = sb.product_id
     ${stF}
     ORDER BY p.name, sb.store_type, sb.expiry_date NULLS LAST`,
    p
  );

  const { rows: reorderRows } = await client.query(
    `SELECT p.id AS product_id,
            p.name AS product_name,
            p.reorder_level,
            COALESCE(SUM(sb.qty_available), 0)::numeric AS total_qty_all_stores
     FROM products p
     LEFT JOIN stock_batches sb ON sb.product_id = p.id
     WHERE p.is_active = TRUE
     GROUP BY p.id, p.name, p.reorder_level
     HAVING COALESCE(SUM(sb.qty_available), 0) <= p.reorder_level
     ORDER BY p.name`
  );

  return {
    batches: batches.map((r) => ({
      stock_batch_id: r.stock_batch_id,
      product_id: r.product_id,
      product_name: r.product_name,
      batch_no: r.batch_no,
      store_type: r.store_type,
      qty_available: num(r.qty_available),
      cost_price: num(r.cost_price),
      expiry_date: r.expiry_date,
      expiry_band: r.expiry_band,
      slow_moving_60d: r.slow_moving_60d,
      reorder_level: num(r.reorder_level),
      unit: r.unit,
      updated_at: r.updated_at,
    })),
    products_below_reorder: reorderRows.map((r) => ({
      product_id: r.product_id,
      product_name: r.product_name,
      reorder_level: num(r.reorder_level),
      total_qty_all_stores: num(r.total_qty_all_stores),
    })),
  };
}

async function creditPdcReport({ salespersonId, routeId, shopId, client = pool }) {
  const grace = await getGraceDays(client);
  const p = [grace];
  const conds = [];
  if (salespersonId != null) {
    conds.push(`EXISTS (
      SELECT 1 FROM shops sh2
      JOIN sales_routes sr2 ON sr2.id = sh2.route_id AND sr2.assigned_salesperson_id = $${p.push(salespersonId)}
      WHERE sh2.customer_id = c.id AND sh2.is_active = TRUE
    )`);
  }
  if (routeId != null) {
    conds.push(`EXISTS (
      SELECT 1 FROM shops sh2
      WHERE sh2.customer_id = c.id AND sh2.route_id = $${p.push(routeId)} AND sh2.is_active = TRUE
    )`);
  }
  if (shopId != null) {
    conds.push(`EXISTS (
      SELECT 1 FROM shops sh2
      WHERE sh2.customer_id = c.id AND sh2.id = $${p.push(shopId)}
    )`);
  }
  const routeF = conds.length > 0 ? ' AND ' + conds.join(' AND ') : '';

  const { rows: customers } = await client.query(
    `SELECT c.id AS customer_id,
            c.name AS customer_name,
            c.credit_limit::numeric,
            (SELECT STRING_AGG(sh2.name, ' / ' ORDER BY sh2.name) FROM shops sh2
             WHERE sh2.customer_id = c.id AND sh2.is_active = TRUE) AS shop_names,
            (SELECT COUNT(*) FROM shops sh2 WHERE sh2.customer_id = c.id AND sh2.is_active = TRUE) AS shop_count,
            (SELECT COALESCE(SUM(ci.balance_due), 0) FROM customer_invoices ci
             WHERE ci.customer_id = c.id AND ci.status IN ('open', 'partial') AND ci.balance_due > 0) AS outstanding,
            (SELECT COALESCE(SUM(pdc.face_amount), 0) FROM post_dated_cheques pdc
             WHERE pdc.customer_id = c.id AND pdc.status = 'pending') AS pending_pdc,
            (SELECT COALESCE(SUM(ci.balance_due), 0) FROM customer_invoices ci
             WHERE ci.customer_id = c.id
               AND ci.status IN ('open', 'partial')
               AND ci.balance_due > 0
               AND CURRENT_DATE > ci.due_date + ($1::int * INTERVAL '1 day')) AS overdue_amount
     FROM customers c
     WHERE c.is_active = TRUE ${routeF}
     ORDER BY c.name`,
    p
  );

  const ids = customers.map((c) => c.customer_id);
  let pdcs = [];
  if (ids.length) {
    const { rows: pdcRows } = await client.query(
      `SELECT pdc.*,
              c.name AS customer_name,
              sh.name AS shop_name
       FROM post_dated_cheques pdc
       JOIN customers c ON c.id = pdc.customer_id
       LEFT JOIN customer_invoices ci ON ci.id = pdc.invoice_id
       LEFT JOIN shops sh ON sh.id = ci.shop_id
       WHERE pdc.status = 'pending'
         AND pdc.customer_id = ANY($1::int[])
       ORDER BY pdc.cheque_date, COALESCE(sh.name, c.name)`,
      [ids]
    );
    pdcs = pdcRows;
  }

  return {
    grace_days: grace,
    customers: customers.map((r) => {
      const limit = num(r.credit_limit);
      const out = num(r.outstanding);
      const pdc = num(r.pending_pdc);
      return {
        customer_id: r.customer_id,
        customer_name: r.customer_name,
        shop_names: r.shop_names || '',
        shop_count: Number(r.shop_count || 1),
        credit_limit: limit,
        outstanding: out,
        pending_pdc: pdc,
        available_credit: limit - out - pdc,
        overdue_amount: num(r.overdue_amount),
        is_overdue: num(r.overdue_amount) > 0,
      };
    }),
    pending_pdcs: pdcs.map((r) => ({
      id: r.id,
      customer_id: r.customer_id,
      customer_name: r.customer_name,
      shop_name: r.shop_name || null,
      cheque_number: r.cheque_number,
      bank: r.bank,
      face_amount: num(r.face_amount),
      cheque_date: r.cheque_date,
    })),
  };
}

async function productionEfficiencyReport({ startDate, endDate, client = pool }) {
  const threshold = await getYieldThreshold(client);
  const { rows: orders } = await client.query(
    `SELECT po.id,
            po.order_number,
            po.finished_product_id,
            p.name AS product_name,
            po.planned_quantity,
            po.actual_quantity,
            po.yield_percentage,
            po.wastage,
            po.planned_date,
            po.completed_date,
            po.status
     FROM production_orders po
     JOIN products p ON p.id = po.finished_product_id
     WHERE po.status = 'complete'
       AND po.completed_date >= $1::date AND po.completed_date <= $2::date
     ORDER BY po.completed_date DESC, po.id DESC`,
    [startDate, endDate]
  );

  const { rows: trend } = await client.query(
    `SELECT po.finished_product_id,
            p.name AS product_name,
            date_trunc('month', po.completed_date)::date AS month_start,
            AVG(po.yield_percentage)::numeric AS avg_yield,
            SUM(po.wastage)::numeric AS total_wastage_units
     FROM production_orders po
     JOIN products p ON p.id = po.finished_product_id
     WHERE po.status = 'complete'
       AND po.completed_date >= $1::date AND po.completed_date <= $2::date
       AND po.yield_percentage IS NOT NULL
     GROUP BY po.finished_product_id, p.name, date_trunc('month', po.completed_date)
     ORDER BY p.name, month_start`,
    [startDate, endDate]
  );

  return {
    yield_alert_threshold_percent: threshold,
    orders: orders.map((r) => ({
      ...r,
      planned_quantity: num(r.planned_quantity),
      actual_quantity: r.actual_quantity != null ? num(r.actual_quantity) : null,
      yield_percentage: r.yield_percentage != null ? num(r.yield_percentage) : null,
      wastage: r.wastage != null ? num(r.wastage) : null,
      yield_below_threshold:
        r.yield_percentage != null && num(r.yield_percentage) < threshold,
    })),
    yield_trend_by_product_month: trend.map((r) => ({
      finished_product_id: r.finished_product_id,
      product_name: r.product_name,
      month_start: r.month_start,
      avg_yield: num(r.avg_yield),
      total_wastage_units: num(r.total_wastage_units),
    })),
  };
}

// ── Physical Stock Reports (Reports 1-5) ─────────────────────────────────────

async function loadingsToRepReport({ startDate, endDate, salespersonId, client = pool }) {
  const p = [startDate, endDate];
  const spClause = salespersonId != null ? `AND ls.salesperson_id = $${p.push(salespersonId)}` : '';
  const { rows } = await client.query(
    `SELECT ls.sheet_number, to_char(ls.approved_at::date, 'YYYY-MM-DD') AS date,
            u.full_name AS rep_name, sp.kind AS rep_kind,
            p.name AS product_name, p.sku, p.unit,
            lsi.quantity_requested, COALESCE(lsi.quantity_loaded, 0)::numeric AS quantity_loaded
     FROM loading_sheets ls
     JOIN salespersons sp ON sp.id = ls.salesperson_id
     JOIN users u ON u.id = sp.user_id
     JOIN loading_sheet_items lsi ON lsi.loading_sheet_id = ls.id
     JOIN products p ON p.id = lsi.product_id
     WHERE ls.status = 'approved'
       AND ls.approved_at::date BETWEEN $1 AND $2
       ${spClause}
     ORDER BY ls.approved_at DESC, ls.sheet_number, p.name`,
    p
  );
  return rows;
}

async function unloadingsReport({ startDate, endDate, salespersonId, client = pool }) {
  const p = [startDate, endDate];
  let spClause = '';
  if (salespersonId != null) {
    spClause = `AND (
      (u.loading_sheet_id IS NULL AND u.salesperson_id = $${p.push(salespersonId)})
      OR (u.loading_sheet_id IS NOT NULL AND ls.salesperson_id = $${p.length})
    )`;
  }
  const { rows } = await client.query(
    `SELECT u.unloading_number, u.approved_at::date AS date, u.has_discrepancy,
            CASE WHEN u.loading_sheet_id IS NULL THEN u_dir.full_name ELSE u_ls.full_name END AS rep_name,
            ls.sheet_number,
            p.name AS product_name, p.sku, p.unit,
            ui.qty_returned
     FROM unloadings u
     LEFT JOIN loading_sheets ls ON ls.id = u.loading_sheet_id
     LEFT JOIN salespersons sp_ls ON sp_ls.id = ls.salesperson_id
     LEFT JOIN users u_ls ON u_ls.id = sp_ls.user_id
     LEFT JOIN salespersons sp_dir ON sp_dir.id = u.salesperson_id
     LEFT JOIN users u_dir ON u_dir.id = sp_dir.user_id
     JOIN unloading_items ui ON ui.unloading_id = u.id
     JOIN products p ON p.id = ui.product_id
     WHERE u.status = 'approved'
       AND u.approved_at::date BETWEEN $1 AND $2
       ${spClause}
     ORDER BY u.approved_at DESC, u.unloading_number, p.name`,
    p
  );
  return rows;
}

async function dailySalesReport({ startDate, endDate, salespersonId, client = pool }) {
  const p = [startDate, endDate];
  const spClause = salespersonId != null
    ? `AND sr.assigned_salesperson_id = $${p.push(salespersonId)}`
    : '';

  const { rows: daily } = await client.query(
    `SELECT ci.invoice_date::date AS sale_date,
            COUNT(DISTINCT ci.id)::int AS invoice_count,
            COALESCE(SUM(ci.total_amount), 0)::numeric AS total_revenue,
            p.name AS product_name, p.sku, p.unit,
            SUM(ili.qty)::numeric AS qty_sold,
            SUM(ili.line_total)::numeric AS revenue
     FROM customer_invoices ci
     JOIN invoice_line_items ili ON ili.invoice_id = ci.id
     JOIN products p ON p.id = ili.product_id
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     LEFT JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE ci.status != 'cancelled'
       AND ci.invoice_date >= $1::date AND ci.invoice_date <= $2::date
       ${spClause}
     GROUP BY ci.invoice_date::date, p.id, p.name, p.sku, p.unit
     ORDER BY sale_date DESC, p.name`,
    p
  );

  const { rows: marketingStock } = await client.query(
    `SELECT p.name AS product_name, p.sku, p.unit,
            SUM(sb.qty_available)::numeric AS available_qty
     FROM stock_batches sb
     JOIN products p ON p.id = sb.product_id
     WHERE sb.store_type = 'marketing' AND sb.qty_available > 0
     GROUP BY p.id, p.name, p.sku, p.unit
     ORDER BY p.name`
  );

  return { daily, marketingStock };
}

async function stockBalanceReport({ startDate, endDate, client = pool }) {
  const p = [startDate, endDate];

  const { rows: currentStock } = await client.query(
    `SELECT p.name AS product_name, p.sku, p.unit,
            SUM(sb.qty_available)::numeric AS current_qty,
            ROUND(SUM(sb.qty_available * sb.cost_price)::numeric, 2) AS stock_value
     FROM stock_batches sb
     JOIN products p ON p.id = sb.product_id
     WHERE sb.store_type = 'marketing' AND sb.qty_available > 0
     GROUP BY p.id, p.name, p.sku, p.unit
     ORDER BY p.name`
  );

  const { rows: loadings } = await client.query(
    `SELECT p.name AS product_name, p.sku,
            SUM(lsi.quantity_loaded)::numeric AS qty_loaded
     FROM loading_sheets ls
     JOIN loading_sheet_items lsi ON lsi.loading_sheet_id = ls.id
     JOIN products p ON p.id = lsi.product_id
     WHERE ls.status = 'approved'
       AND ls.approved_at::date BETWEEN $1 AND $2
     GROUP BY p.id, p.name, p.sku
     ORDER BY p.name`,
    p
  );

  const { rows: unloadings } = await client.query(
    `SELECT p.name AS product_name, p.sku,
            SUM(ui.qty_returned)::numeric AS qty_returned
     FROM unloadings u
     JOIN unloading_items ui ON ui.unloading_id = u.id
     JOIN products p ON p.id = ui.product_id
     WHERE u.status = 'approved'
       AND u.approved_at::date BETWEEN $1 AND $2
     GROUP BY p.id, p.name, p.sku
     ORDER BY p.name`,
    p
  );

  const { rows: sales } = await client.query(
    `SELECT p.name AS product_name, p.sku,
            SUM(ili.qty)::numeric AS qty_sold,
            SUM(ili.line_total)::numeric AS revenue
     FROM customer_invoices ci
     JOIN invoice_line_items ili ON ili.invoice_id = ci.id
     JOIN products p ON p.id = ili.product_id
     WHERE ci.status != 'cancelled'
       AND ci.invoice_date >= $1::date AND ci.invoice_date <= $2::date
     GROUP BY p.id, p.name, p.sku
     ORDER BY p.name`,
    p
  );

  return { currentStock, loadings, unloadings, sales };
}

function toIsoDateKey(val) {
  if (val == null) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const s = String(val);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toISOString().slice(0, 10);
}

function loadingSheetSeq(sheetNumber) {
  const m = String(sheetNumber || '').match(/-(\d+)$/);
  return m ? parseInt(m[1], 10) : 0;
}

function compareLoadingSheets(a, b) {
  const seq = loadingSheetSeq(a.sheet_number) - loadingSheetSeq(b.sheet_number);
  if (seq !== 0) return seq;
  return a.id - b.id;
}

async function loadingMatrixReport({ startDate, endDate, salespersonId, client = pool }) {
  const p = [startDate, endDate];
  const spClause = salespersonId != null ? `AND ls.salesperson_id = $${p.push(salespersonId)}` : '';

  const { rows } = await client.query(
    `SELECT
       ls.id                                        AS sheet_id,
       ls.sheet_number,
       to_char(ls.approved_at::date, 'YYYY-MM-DD') AS sheet_date,
       sp.id                                        AS salesperson_id,
       u.full_name                                  AS rep_name,
       sp.kind                                      AS rep_kind,
       p.id                                         AS product_id,
       p.name                                       AS product_name,
       p.sku,
       COALESCE(lsi.quantity_loaded, 0)::numeric    AS quantity_loaded
     FROM loading_sheets ls
     JOIN salespersons sp ON sp.id = ls.salesperson_id
     JOIN users u ON u.id = sp.user_id
     JOIN loading_sheet_items lsi ON lsi.loading_sheet_id = ls.id
     JOIN products p ON p.id = lsi.product_id
     WHERE ls.status = 'approved'
       AND ls.approved_at::date BETWEEN $1 AND $2
       ${spClause}
     ORDER BY ls.approved_at::date, ls.id, p.name`,
    p
  );

  const productsMap = new Map();
  const sheetsMap   = new Map();
  const dateOrder   = new Map(); // date → [sheet_id, ...]
  const cells       = {};        // `${product_id}_${sheet_id}` → qty

  for (const row of rows) {
    if (!productsMap.has(row.product_id)) {
      productsMap.set(row.product_id, {
        product_id:   row.product_id,
        sku:          row.sku,
        product_name: row.product_name,
      });
    }
    if (!sheetsMap.has(row.sheet_id)) {
      sheetsMap.set(row.sheet_id, {
        id:             row.sheet_id,
        sheet_number:   row.sheet_number,
        sheet_date:     toIsoDateKey(row.sheet_date),
        salesperson_id: row.salesperson_id,
        rep_name:       row.rep_name,
        rep_kind:       row.rep_kind,
      });
    }
    const dateStr = toIsoDateKey(row.sheet_date);
    if (!dateOrder.has(dateStr)) dateOrder.set(dateStr, []);
    const arr = dateOrder.get(dateStr);
    if (!arr.includes(row.sheet_id)) arr.push(row.sheet_id);
    cells[`${row.product_id}_${row.sheet_id}`] = Number(row.quantity_loaded);
  }

  const date_columns = Array.from(dateOrder.keys())
    .sort()
    .map(date => ({
      date,
      sheets: (dateOrder.get(date) || [])
        .map(sid => sheetsMap.get(sid))
        .filter(Boolean)
        .sort(compareLoadingSheets),
    }));

  return {
    products: Array.from(productsMap.values()),
    date_columns,
    cells,
  };
}

async function salesReturnReport({ startDate, endDate, salespersonId, client = pool }) {
  const p = [startDate, endDate];
  const spIdx  = salespersonId != null ? p.push(salespersonId) : null;
  const spCl1  = spIdx ? `AND cr.salesperson_id  = $${spIdx}` : '';
  const spCl2  = spIdx ? `AND rpr.salesperson_id = $${spIdx}` : '';
  const { rows } = await client.query(
    `(SELECT cr.id AS return_id,
             NULL::text AS return_number,
             cr.created_at::date AS date, cr.status, crl.reason,
             COALESCE(sh.name, c.name) AS shop_name,
             COALESCE(u.full_name, '—') AS rep_name,
             p.name AS product_name, p.sku, p.unit,
             crl.qty,
             (crl.qty * ili.unit_price)::numeric AS value,
             COALESCE(adj.adjustment_total, 0)::numeric AS adjustment_total
      FROM customer_returns cr
      JOIN customers c ON c.id = cr.customer_id
      LEFT JOIN shops sh ON sh.id = cr.shop_id
      LEFT JOIN salespersons sp ON sp.id = cr.salesperson_id
      LEFT JOIN users u ON u.id = sp.user_id
      JOIN customer_return_lines crl ON crl.return_id = cr.id
      JOIN invoice_line_fifo_allocations ilfa ON ilfa.id = crl.invoice_line_fifo_allocation_id
      JOIN invoice_line_items ili ON ili.id = ilfa.invoice_line_item_id
      JOIN products p ON p.id = ili.product_id
      LEFT JOIN (
        SELECT entity_id, SUM(adjustment_amount) AS adjustment_total
          FROM rep_record_adjustments WHERE entity_type = 'return' GROUP BY entity_id
      ) adj ON adj.entity_id = cr.id
      WHERE cr.created_at::date BETWEEN $1 AND $2 ${spCl1})
     UNION ALL
     (SELECT rpr.id AS return_id,
             rpr.return_number,
             rpr.created_at::date AS date, rpr.status, l.reason,
             sh.name AS shop_name,
             COALESCE(u2.full_name, '—') AS rep_name,
             p2.name AS product_name, p2.sku, p2.unit,
             l.qty_total AS qty,
             l.line_value AS value,
             0::numeric AS adjustment_total
      FROM rep_pos_returns rpr
      JOIN shops sh ON sh.id = rpr.shop_id
      LEFT JOIN salespersons sp2 ON sp2.id = rpr.salesperson_id
      LEFT JOIN users u2 ON u2.id = sp2.user_id
      JOIN rep_pos_return_lines l ON l.rep_pos_return_id = rpr.id
      JOIN products p2 ON p2.id = l.product_id
      WHERE rpr.created_at::date BETWEEN $1 AND $2
        AND rpr.voided_at IS NULL ${spCl2})
     ORDER BY date DESC, product_name`,
    p
  );
  return rows;
}

async function receiptsReport({ startDate, endDate, salespersonId, client = pool }) {
  const p = [startDate, endDate];
  const spClause = salespersonId != null ? `AND rr.salesperson_id = $${p.push(salespersonId)}` : '';
  const { rows } = await client.query(
    `SELECT rr.id AS receipt_id, rr.receipt_number, rr.receipt_date AS date,
            COALESCE(u.full_name, '—') AS rep_name,
            sh.name AS shop_name,
            rr.cash_amount, rr.cheque_amount, rr.return_amount,
            rr.total_applied, rr.change_amount,
            COALESCE(adj.adjustment_total, 0)::numeric AS adjustment_total
       FROM rep_receipts rr
       JOIN shops sh ON sh.id = rr.shop_id
       LEFT JOIN salespersons sp ON sp.id = rr.salesperson_id
       LEFT JOIN users u ON u.id = sp.user_id
       LEFT JOIN (
         SELECT entity_id, SUM(adjustment_amount) AS adjustment_total
           FROM rep_record_adjustments
          WHERE entity_type = 'receipt'
          GROUP BY entity_id
       ) adj ON adj.entity_id = rr.id
      WHERE rr.receipt_date BETWEEN $1 AND $2
        ${spClause}
      ORDER BY rr.receipt_date DESC, rr.id DESC`,
    p
  );
  return rows;
}

module.exports = {
  salesReport,
  repPerformanceReport,
  inventoryStatusReport,
  creditPdcReport,
  productionEfficiencyReport,
  getYieldThreshold,
  loadingsToRepReport,
  loadingMatrixReport,
  unloadingsReport,
  dailySalesReport,
  stockBalanceReport,
  salesReturnReport,
  receiptsReport,
  salesQtyMatrix,
};

async function salesQtyMatrix({ startDate, endDate, salespersonId, groupBy = 'month', client = pool }) {
  const trunc = groupBy === 'day' ? 'day' : 'month';
  const keyFmt = groupBy === 'day'
    ? `to_char(date_trunc('day',  ci.invoice_date), 'YYYY-MM-DD')`
    : `to_char(date_trunc('month', ci.invoice_date), 'YYYY-MM')`;

  const p = [startDate, endDate];
  const spClause = salespersonId != null
    ? `AND sr.assigned_salesperson_id = $${p.push(salespersonId)}`
    : '';

  const { rows } = await client.query(
    `SELECT
       p.id                                   AS product_id,
       p.name                                 AS product_name,
       p.sku,
       ${keyFmt}                              AS period_key,
       COALESCE(SUM(ili.qty), 0)::numeric     AS qty_sold
     FROM invoice_line_items ili
     JOIN customer_invoices ci ON ci.id = ili.invoice_id
     JOIN products p ON p.id = ili.product_id
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     LEFT JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE ci.status != 'cancelled'
       AND ci.invoice_date >= $1::date AND ci.invoice_date <= $2::date
       ${spClause}
     GROUP BY p.id, p.name, p.sku, period_key
     ORDER BY p.name, period_key`,
    p
  );

  const productsMap = new Map();
  const periodsSet  = new Set();
  const cells       = {};

  for (const row of rows) {
    if (!productsMap.has(row.product_id)) {
      productsMap.set(row.product_id, {
        product_id:   row.product_id,
        sku:          row.sku,
        product_name: row.product_name,
      });
    }
    periodsSet.add(row.period_key);
    cells[`${row.product_id}_${row.period_key}`] = Number(row.qty_sold);
  }

  return {
    products: Array.from(productsMap.values()),
    periods:  Array.from(periodsSet).sort(),
    groupBy,
    cells,
  };
}
