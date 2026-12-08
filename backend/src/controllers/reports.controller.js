const reportingService = require('../services/reporting.service');
const { buildPdfTable, buildPdfTables, buildXlsxBuffer } = require('../services/reportExport.service');
const repMonthlySummaryService = require('../services/repMonthlySummary.service');
const { getSalespersonIdByUserId } = require('../services/invoiceGeneration.service');
const pool = require('../config/db');
const { getBranding } = require('../services/branding.service');

function pickFormat(req) {
  const f = (req.query.format || 'json').toLowerCase();
  return f === 'pdf' || f === 'xlsx' ? f : 'json';
}

async function scopeSalespersonId(req) {
  if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
    return getSalespersonIdByUserId(req.user.id);
  }
  const q = req.query.salespersonId != null ? parseInt(req.query.salespersonId, 10) : null;
  return Number.isFinite(q) && q > 0 ? q : null;
}

function formatReportDate(val) {
  if (val == null || val === '') return '—';
  let iso;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    iso = val.toISOString().slice(0, 10);
  } else {
    const s = String(val);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) iso = s.slice(0, 10);
    else {
      const d = new Date(s);
      if (Number.isNaN(d.getTime())) return s;
      iso = d.toISOString().slice(0, 10);
    }
  }
  const [y, m, d] = iso.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[m - 1]} ${y}`;
}

function formatSalesReportPeriod(val, groupBy) {
  if (val == null || val === '') return '—';
  const iso = val instanceof Date ? val.toISOString().slice(0, 10) : String(val).slice(0, 10);
  const [y, m, d] = iso.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (groupBy === 'year') return String(y);
  if (groupBy === 'month') return `${months[m - 1]} ${y}`;
  return `${String(d).padStart(2, '0')} ${months[m - 1]} ${y}`;
}

function formatReportQty(val) {
  if (val == null || val === '') return '—';
  const n = Number(val);
  if (!Number.isFinite(n)) return String(val);
  if (Number.isInteger(n)) return String(n);
  const s = n.toFixed(6).replace(/\.?0+$/, '');
  return s || String(n);
}

function mapLoadingsToRepExportRows(rows) {
  return rows.map(r => ({
    ...r,
    date: formatReportDate(r.date),
    quantity_requested: formatReportQty(r.quantity_requested),
    quantity_loaded: formatReportQty(r.quantity_loaded),
  }));
}

/** GET /reports/sales?startDate&endDate&groupBy=day|month|year&routeId&customerId&salespersonId&format */
async function getSalesReport(req, res, next) {
  try {
    const { startDate, endDate, groupBy = 'day' } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate and endDate are required (YYYY-MM-DD)' });
    }
    const routeId = req.query.routeId != null ? parseInt(req.query.routeId, 10) : null;
    const customerId = req.query.customerId != null ? parseInt(req.query.customerId, 10) : null;
    const salespersonId = await scopeSalespersonId(req);

    const data = await reportingService.salesReport({
      startDate,
      endDate,
      groupBy,
      salespersonId,
      routeId: Number.isFinite(routeId) && routeId > 0 ? routeId : null,
      customerId: Number.isFinite(customerId) && customerId > 0 ? customerId : null,
    });

    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: data });

    const flat = data.periods.map((p) => ({
      period: formatSalesReportPeriod(p.period_start, groupBy),
      invoice_count: p.invoice_count,
      total_revenue: p.total_revenue,
      cash_total: p.cash_total,
      credit_total: p.credit_total,
    }));
    const cols = [
      { key: 'period', label: 'Period' },
      { key: 'invoice_count', label: 'Invoices' },
      { key: 'total_revenue', label: 'Revenue' },
      { key: 'cash_total', label: 'Cash' },
      { key: 'credit_total', label: 'Credit/Partial' },
    ];
    const topCols = [
      { key: 'product_name', label: 'Product' },
      { key: 'qty_sold', label: 'Qty' },
      { key: 'revenue', label: 'Revenue' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTables(`Sales report (${groupBy})`, [
        { subtitle: 'By Period', columns: cols, rows: flat },
        { subtitle: 'Top Products', columns: topCols, rows: data.top_products },
      ]);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="sales-report.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([
      { name: 'Summary', columns: cols, rows: flat },
      { name: 'Top products', columns: topCols, rows: data.top_products },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="sales-report.xlsx"');
    return res.send(buf);
  } catch (err) {
    next(err);
  }
}

async function getRepPerformance(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate and endDate are required' });
    }
    let filter = null;
    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      filter = await getSalespersonIdByUserId(req.user.id);
    } else if (req.query.salespersonId != null) {
      const s = parseInt(req.query.salespersonId, 10);
      if (Number.isFinite(s) && s > 0) filter = s;
    }
    const rows = await reportingService.repPerformanceReport({
      startDate,
      endDate,
      salespersonIdFilter: filter,
    });
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });

    const cols = [
      { key: 'salesperson_name', label: 'Rep' },
      { key: 'total_sales', label: 'Sales' },
      { key: 'invoice_count', label: 'Invoices' },
      { key: 'shops_visited_distinct', label: 'Shops visited' },
      { key: 'shops_on_portfolio', label: 'Shops on route' },
      { key: 'visit_compliance_percent', label: 'Visit %' },
      { key: 'portfolio_outstanding', label: 'Outstanding' },
      { key: 'returns_initiated', label: 'Returns' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Rep performance', cols, rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="rep-performance.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Rep performance', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="rep-performance.xlsx"');
    return res.send(buf);
  } catch (err) {
    next(err);
  }
}

async function getInventoryStatus(req, res, next) {
  try {
    const storeType = req.query.storeType || null;
    const data = await reportingService.inventoryStatusReport({ storeType });
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: data });

    const bcols = [
      { key: 'product_name', label: 'Product' },
      { key: 'batch_no', label: 'Batch' },
      { key: 'store_type', label: 'Store' },
      { key: 'qty_available', label: 'Qty' },
      { key: 'expiry_date', label: 'Expiry' },
      { key: 'expiry_band', label: 'Expiry band' },
      { key: 'slow_moving_60d', label: 'Slow 60d' },
    ];
    const rcols = [
      { key: 'product_name', label: 'Product' },
      { key: 'reorder_level', label: 'Reorder level' },
      { key: 'total_qty_all_stores', label: 'Total qty' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Inventory batches', bcols, data.batches.slice(0, 200));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="inventory-status.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([
      { name: 'Batches', columns: bcols, rows: data.batches },
      { name: 'Below reorder', columns: rcols, rows: data.products_below_reorder },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="inventory-status.xlsx"');
    return res.send(buf);
  } catch (err) {
    next(err);
  }
}

async function getCreditPdc(req, res, next) {
  try {
    let sp = null;
    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      sp = await getSalespersonIdByUserId(req.user.id);
    } else if (req.query.salespersonId != null) {
      const s = parseInt(req.query.salespersonId, 10);
      if (Number.isFinite(s) && s > 0) sp = s;
    }
    const routeId = req.query.routeId != null ? parseInt(req.query.routeId, 10) : null;
    const shopId  = req.query.shopId  != null ? parseInt(req.query.shopId,  10) : null;
    const data = await reportingService.creditPdcReport({
      salespersonId: sp,
      routeId: Number.isFinite(routeId) && routeId > 0 ? routeId : null,
      shopId:  Number.isFinite(shopId)  && shopId  > 0 ? shopId  : null,
    });
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: data });

    const ccols = [
      { key: 'customer_name', label: 'Customer' },
      { key: 'credit_limit', label: 'Limit' },
      { key: 'outstanding', label: 'Outstanding' },
      { key: 'pending_pdc', label: 'Pending PDC' },
      { key: 'available_credit', label: 'Available' },
      { key: 'is_overdue', label: 'Overdue' },
    ];
    const flatCustomers = data.customers.map((c) => ({
      ...c,
      is_overdue: c.is_overdue ? 'Yes' : 'No',
      pending_pdc: c.pending_pdc,
    }));
    const pcols = [
      { key: 'shop_name', label: 'Shop' },
      { key: 'cheque_number', label: 'Cheque' },
      { key: 'face_amount', label: 'Amount' },
      { key: 'cheque_date', label: 'Cheque date' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Credit & PDC', ccols, flatCustomers);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="credit-pdc.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([
      { name: 'Customers', columns: ccols, rows: flatCustomers },
      { name: 'Pending PDCs', columns: pcols, rows: data.pending_pdcs.map((p) => ({
        ...p,
        shop_name: p.shop_name || p.customer_name || '',
      })) },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="credit-pdc.xlsx"');
    return res.send(buf);
  } catch (err) {
    next(err);
  }
}

async function getProductionEfficiency(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate and endDate are required' });
    }
    const data = await reportingService.productionEfficiencyReport({ startDate, endDate });
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: data });

    const ocols = [
      { key: 'order_number', label: 'Order' },
      { key: 'product_name', label: 'Product' },
      { key: 'planned_quantity', label: 'Planned' },
      { key: 'actual_quantity', label: 'Actual' },
      { key: 'yield_percentage', label: 'Yield %' },
      { key: 'wastage', label: 'Wastage' },
      { key: 'completed_date', label: 'Completed' },
      { key: 'yield_below_threshold', label: 'Below threshold' },
    ];
    const orows = data.orders.map((o) => ({
      ...o,
      yield_below_threshold: o.yield_below_threshold ? 'Yes' : 'No',
    }));
    const tcols = [
      { key: 'product_name', label: 'Product' },
      { key: 'month_start', label: 'Month' },
      { key: 'avg_yield', label: 'Avg yield' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Production efficiency', ocols, orows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="production.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([
      { name: 'Orders', columns: ocols, rows: orows },
      { name: 'Yield trend', columns: tcols, rows: data.yield_trend_by_product_month },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="production.xlsx"');
    return res.send(buf);
  } catch (err) {
    next(err);
  }
}

async function getExpenseAggregate(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate and endDate are required' });
    }
    const data = await require('../services/distributionExpense.service').expenseAggregateReport({
      startDate,
      endDate,
    });
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: data });

    const cols = [
      { key: 'salesperson_name', label: 'Rep' },
      { key: 'total_amount', label: 'Total' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Distribution expenses by rep', cols, data.by_rep);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="distribution-expenses.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([
      { name: 'By rep', columns: cols, rows: data.by_rep },
      {
        name: 'By route',
        columns: [
          { key: 'route_name', label: 'Route' },
          { key: 'total_amount', label: 'Total' },
        ],
        rows: data.by_route,
      },
      {
        name: 'By type',
        columns: [
          { key: 'expense_type', label: 'Type' },
          { key: 'total_amount', label: 'Total' },
        ],
        rows: data.by_expense_type,
      },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="distribution-expenses.xlsx"');
    return res.send(buf);
  } catch (err) {
    next(err);
  }
}

// ── Physical Stock Report controllers ────────────────────────────────────────

async function getLoadingsToRep(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) return res.status(400).json({ success: false, message: 'startDate and endDate required' });
    const salespersonId = await scopeSalespersonId(req);
    const rows = await reportingService.loadingsToRepReport({ startDate, endDate, salespersonId });
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });
    const cols = [
      { key: 'date',               label: 'Date' },
      { key: 'sheet_number',       label: 'Loading Sheet' },
      { key: 'rep_name',           label: 'Rep' },
      { key: 'product_name',       label: 'Product' },
      { key: 'sku',                label: 'SKU' },
      { key: 'quantity_requested', label: 'Requested' },
      { key: 'quantity_loaded',    label: 'Loaded' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Loadings to Rep', cols, mapLoadingsToRepExportRows(rows));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="loadings-to-rep.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Loadings to Rep', columns: cols, rows: mapLoadingsToRepExportRows(rows) }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="loadings-to-rep.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

async function getLoadingMatrix(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) return res.status(400).json({ success: false, message: 'startDate and endDate required' });
    const salespersonId = await scopeSalespersonId(req);
    const data = await reportingService.loadingMatrixReport({ startDate, endDate, salespersonId });
    return res.json({ success: true, report: data });
  } catch (err) { next(err); }
}

async function getUnloadingsReport(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) return res.status(400).json({ success: false, message: 'startDate and endDate required' });
    const salespersonId = await scopeSalespersonId(req);
    const rows = await reportingService.unloadingsReport({ startDate, endDate, salespersonId });
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });
    const cols = [
      { key: 'date',             label: 'Date' },
      { key: 'unloading_number', label: 'Unloading #' },
      { key: 'rep_name',         label: 'Rep' },
      { key: 'sheet_number',     label: 'Loading Sheet' },
      { key: 'product_name',     label: 'Product' },
      { key: 'sku',              label: 'SKU' },
      { key: 'qty_returned',     label: 'Qty Returned' },
      { key: 'has_discrepancy',  label: 'Discrepancy' },
    ];
    const flat = rows.map(r => ({ ...r, has_discrepancy: r.has_discrepancy ? 'Yes' : 'No', sheet_number: r.sheet_number || 'Direct Stock' }));
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Unloadings', cols, flat);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="unloadings.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Unloadings', columns: cols, rows: flat }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="unloadings.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

async function getDailySales(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) return res.status(400).json({ success: false, message: 'startDate and endDate required' });
    const salespersonId = await scopeSalespersonId(req);
    const data = await reportingService.dailySalesReport({ startDate, endDate, salespersonId });
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: data });
    const salesCols = [
      { key: 'sale_date',      label: 'Date' },
      { key: 'product_name',   label: 'Product' },
      { key: 'sku',            label: 'SKU' },
      { key: 'qty_sold',       label: 'Qty Sold' },
      { key: 'revenue',        label: 'Revenue (Rs.)' },
      { key: 'invoice_count',  label: 'Invoices' },
    ];
    const stockCols = [
      { key: 'product_name',   label: 'Product' },
      { key: 'sku',            label: 'SKU' },
      { key: 'available_qty',  label: 'Available Stock' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Daily Sales', salesCols, data.daily);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="daily-sales.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([
      { name: 'Daily Sales', columns: salesCols, rows: data.daily },
      { name: 'Available Stock', columns: stockCols, rows: data.marketingStock },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="daily-sales.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

async function getStockBalance(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) return res.status(400).json({ success: false, message: 'startDate and endDate required' });
    const data = await reportingService.stockBalanceReport({ startDate, endDate });
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: data });
    const stockCols = [
      { key: 'product_name', label: 'Product' }, { key: 'sku', label: 'SKU' },
      { key: 'unit', label: 'Unit' }, { key: 'current_qty', label: 'Current Qty' },
      { key: 'stock_value', label: 'Value (Rs.)' },
    ];
    const loadCols  = [{ key: 'product_name', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'qty_loaded', label: 'Qty Loaded' }];
    const unlCols   = [{ key: 'product_name', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'qty_returned', label: 'Qty Returned' }];
    const saleCols  = [{ key: 'product_name', label: 'Product' }, { key: 'sku', label: 'SKU' }, { key: 'qty_sold', label: 'Qty Sold' }, { key: 'revenue', label: 'Revenue (Rs.)' }];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Stock Balance (Marketing)', stockCols, data.currentStock);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="stock-balance.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([
      { name: 'Current Stock', columns: stockCols, rows: data.currentStock },
      { name: 'Loadings', columns: loadCols, rows: data.loadings },
      { name: 'Unloadings', columns: unlCols, rows: data.unloadings },
      { name: 'Sales', columns: saleCols, rows: data.sales },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="stock-balance.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

async function getSalesReturns(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) return res.status(400).json({ success: false, message: 'startDate and endDate required' });
    const salespersonId = await scopeSalespersonId(req);
    const rawRows = await reportingService.salesReturnReport({ startDate, endDate, salespersonId });
    const rows = rawRows.map((r) => ({
      ...r,
      display_return_no: r.return_number || `#${r.return_id}`,
      value: Number(r.value),
      adjustment_total: Number(r.adjustment_total),
      net_value: Number(r.value) + Number(r.adjustment_total),
    }));
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });
    const cols = [
      { key: 'date',             label: 'Date' },
      { key: 'display_return_no', label: 'Return #' },
      { key: 'rep_name',         label: 'Rep' },
      { key: 'shop_name',        label: 'Shop' },
      { key: 'product_name',     label: 'Product' },
      { key: 'sku',              label: 'SKU' },
      { key: 'qty',              label: 'Qty Returned' },
      { key: 'value',            label: 'Value (Rs)' },
      { key: 'adjustment_total', label: 'Adjustment (Rs)' },
      { key: 'net_value',        label: 'Net Value (Rs)' },
      { key: 'status',           label: 'Status' },
      { key: 'reason',           label: 'Reason' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Sales Returns', cols, rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="sales-returns.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Sales Returns', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="sales-returns.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

async function getReceiptsReport(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) return res.status(400).json({ success: false, message: 'startDate and endDate required' });
    const salespersonId = await scopeSalespersonId(req);
    const rawRows = await reportingService.receiptsReport({ startDate, endDate, salespersonId });
    const rows = rawRows.map((r) => ({
      ...r,
      cash_amount: Number(r.cash_amount),
      cheque_amount: Number(r.cheque_amount),
      return_amount: Number(r.return_amount),
      total_applied: Number(r.total_applied),
      change_amount: Number(r.change_amount),
      adjustment_total: Number(r.adjustment_total),
      net_applied: Number(r.total_applied) + Number(r.adjustment_total),
    }));
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });
    const cols = [
      { key: 'date',             label: 'Date' },
      { key: 'receipt_number',   label: 'Receipt #' },
      { key: 'rep_name',         label: 'Rep' },
      { key: 'shop_name',        label: 'Shop' },
      { key: 'cash_amount',      label: 'Cash (Rs)' },
      { key: 'cheque_amount',    label: 'Cheque (Rs)' },
      { key: 'return_amount',    label: 'Return (Rs)' },
      { key: 'total_applied',    label: 'Total Applied (Rs)' },
      { key: 'adjustment_total', label: 'Adjustment (Rs)' },
      { key: 'net_applied',      label: 'Net Applied (Rs)' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Receipts', cols, rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="receipts.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Receipts', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="receipts.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

async function getStnTransferMatrix(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate and endDate required' });
    }

    const { rows } = await pool.query(
      `SELECT
         st.id            AS transfer_id,
         st.transfer_number,
         st.created_at::date AS transfer_date,
         p.id             AS product_id,
         p.sku,
         p.name           AS product_name,
         SUM(sti.quantity)::numeric AS qty
       FROM stock_transfers st
       JOIN stock_transfer_items sti ON sti.transfer_id = st.id
       JOIN products p ON p.id = sti.product_id
       WHERE st.status = 'approved'
         AND st.from_store = 'finished_goods'
         AND st.to_store   = 'marketing'
         AND st.created_at::date BETWEEN $1 AND $2
       GROUP BY st.id, st.transfer_number, st.created_at::date,
                p.id, p.sku, p.name
       ORDER BY st.created_at::date ASC, st.transfer_number ASC, p.name ASC`,
      [startDate, endDate]
    );

    const fmt = pickFormat(req);

    if (fmt !== 'json') {
      const flatRows = rows.map(r => ({
        date:            String(r.transfer_date).slice(0, 10),
        transfer_number: r.transfer_number,
        sku:             r.sku,
        product_name:    r.product_name,
        qty:             Number(r.qty),
      }));
      const cols = [
        { key: 'date',            label: 'Date' },
        { key: 'transfer_number', label: 'STN #' },
        { key: 'sku',             label: 'SKU' },
        { key: 'product_name',    label: 'Product' },
        { key: 'qty',             label: 'Qty' },
      ];
      if (fmt === 'xlsx') {
        const buf = buildXlsxBuffer([{ name: 'STN Transfers', columns: cols, rows: flatRows }]);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="stn-transfers.xlsx"');
        return res.send(buf);
      }
      const buf = await buildPdfTable('STN Transfer Report', cols, flatRows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="stn-transfers.pdf"');
      return res.send(buf);
    }

    // Build grid for frontend
    const productMap = {};
    const colKeys = new Set();
    const colSet  = [];
    const cells   = {};

    for (const row of rows) {
      const dateStr = String(row.transfer_date).slice(0, 10);
      const colKey  = `${dateStr}__${row.transfer_number}`;

      if (!productMap[row.product_id]) {
        productMap[row.product_id] = { id: row.product_id, sku: row.sku, name: row.product_name };
      }
      if (!colKeys.has(colKey)) {
        colKeys.add(colKey);
        colSet.push({ date: dateStr, stn: row.transfer_number, key: colKey });
      }
      const cellKey = `${row.product_id}__${colKey}`;
      cells[cellKey] = (cells[cellKey] || 0) + Number(row.qty);
    }

    const products = Object.values(productMap).sort((a, b) => a.name.localeCompare(b.name));

    return res.json({ success: true, report: { columns: colSet, products, cells } });
  } catch (err) { next(err); }
}

/** GET /reports/shops/route-wise?startDate&endDate */
async function getShopsRouteWise(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate and endDate are required' });
    }
    const { rows } = await pool.query(
      `SELECT
         sr.id   AS route_id,
         sr.name AS route_name,
         sr.region,
         u.full_name AS rep_name,
         COUNT(DISTINCT s.id)                                                              AS total_shops,
         COUNT(DISTINCT s.id) FILTER (WHERE s.is_active)                                  AS active_shops,
         COALESCE(SUM(ci.total_amount) FILTER (WHERE ci.status != 'cancelled'), 0)        AS period_sales,
         COALESCE(SUM(ci.balance_due)  FILTER (WHERE ci.status IN ('open','partial')), 0) AS current_outstanding,
         COUNT(ci.id) FILTER (WHERE ci.status IN ('open','partial'))                      AS open_invoices,
         COUNT(ci.id) FILTER (WHERE ci.status != 'cancelled')                             AS period_invoices
       FROM sales_routes sr
       LEFT JOIN salespersons sp ON sp.id = sr.assigned_salesperson_id
       LEFT JOIN users u ON u.id = sp.user_id
       LEFT JOIN shops s ON s.route_id = sr.id
       LEFT JOIN customer_invoices ci ON ci.shop_id = s.id
         AND ci.invoice_date BETWEEN $1 AND $2
         AND ci.is_remark_invoice = FALSE
       GROUP BY sr.id, sr.name, sr.region, u.full_name
       ORDER BY sr.name`,
      [startDate, endDate]
    );
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });

    const cols = [
      { key: 'route_name', label: 'Route' }, { key: 'region', label: 'Region' },
      { key: 'rep_name', label: 'Rep' }, { key: 'total_shops', label: 'Shops' },
      { key: 'active_shops', label: 'Active' }, { key: 'period_invoices', label: 'Invoices' },
      { key: 'period_sales', label: 'Period Sales' }, { key: 'current_outstanding', label: 'Outstanding' },
      { key: 'open_invoices', label: 'Open Inv.' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Shops — Route Wise', cols, rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="shops-route-wise.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Route Wise', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="shops-route-wise.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

/** GET /reports/shops/category-wise?startDate&endDate */
async function getShopsCategoryWise(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate and endDate are required' });
    }
    const { rows } = await pool.query(
      `SELECT
         cc.id   AS category_id,
         cc.name AS category_name,
         cc.default_discount_percent                                                        AS discount_pct,
         COUNT(DISTINCT s.id)                                                              AS total_shops,
         COUNT(DISTINCT s.id) FILTER (WHERE s.is_active)                                  AS active_shops,
         COALESCE(SUM(ci.total_amount) FILTER (WHERE ci.status != 'cancelled'), 0)        AS period_sales,
         COALESCE(SUM(ci.balance_due)  FILTER (WHERE ci.status IN ('open','partial')), 0) AS current_outstanding,
         COUNT(ci.id) FILTER (WHERE ci.status IN ('open','partial'))                      AS open_invoices,
         COUNT(ci.id) FILTER (WHERE ci.status != 'cancelled')                             AS period_invoices
       FROM customer_categories cc
       LEFT JOIN customers c  ON c.category_id = cc.id
       LEFT JOIN shops s      ON s.customer_id = c.id
       LEFT JOIN customer_invoices ci ON ci.shop_id = s.id
         AND ci.invoice_date BETWEEN $1 AND $2
         AND ci.is_remark_invoice = FALSE
       GROUP BY cc.id, cc.name, cc.default_discount_percent
       ORDER BY cc.name`,
      [startDate, endDate]
    );
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });

    const cols = [
      { key: 'category_name', label: 'Category' }, { key: 'discount_pct', label: 'Disc %' },
      { key: 'total_shops', label: 'Shops' }, { key: 'active_shops', label: 'Active' },
      { key: 'period_invoices', label: 'Invoices' }, { key: 'period_sales', label: 'Period Sales' },
      { key: 'current_outstanding', label: 'Outstanding' }, { key: 'open_invoices', label: 'Open Inv.' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Shops — Category Wise', cols, rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="shops-category-wise.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Category Wise', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="shops-category-wise.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

/** GET /reports/shops/shop-wise?startDate&endDate */
async function getShopsShopWise(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate and endDate are required' });
    }
    const { rows } = await pool.query(
      `SELECT
         s.id          AS shop_id,
         s.name        AS shop_name,
         s.phone,
         sr.name       AS route_name,
         sr.region,
         cc.name       AS category_name,
         u.full_name   AS rep_name,
         -- What the shop owed before the period started
         COALESCE(SUM(ci.balance_due)   FILTER (WHERE ci.invoice_date < $1
                                                  AND ci.status IN ('open','partial')), 0) AS opening_balance,
         -- Invoices raised within the period
         COUNT(ci.id)  FILTER (WHERE ci.invoice_date BETWEEN $1 AND $2
                                 AND ci.status != 'cancelled')                             AS period_invoice_count,
         COALESCE(SUM(ci.total_amount)  FILTER (WHERE ci.invoice_date BETWEEN $1 AND $2
                                                  AND ci.status != 'cancelled'), 0)        AS period_invoices,
         -- Cash + cheque received during the period for any of this shop's invoices
         COALESCE((
           SELECT SUM(isl.amount)
           FROM invoice_settlements isl
           JOIN customer_invoices ci2 ON ci2.id = isl.invoice_id
           WHERE ci2.shop_id = s.id
             AND isl.settled_date::date BETWEEN $1 AND $2
             AND isl.payment_method IN ('cash', 'cheque')
         ), 0)                                                                              AS period_payments,
         -- Return/credit note amounts applied during the period (via credit_note_settlements — has full history)
         COALESCE((
           SELECT SUM(cns.amount_applied)
           FROM credit_note_settlements cns
           JOIN credit_notes cn ON cn.id = cns.credit_note_id
           JOIN customer_invoices ci2 ON ci2.id = cns.target_invoice_id
           WHERE ci2.shop_id = s.id
             AND cn.created_at::date BETWEEN $1 AND $2
             AND cn.status = 'issued'
         ), 0)                                                                              AS rtn_amount,
         -- Due = opening + period invoices - cash/cheque received - returns/credits
         COALESCE(SUM(ci.balance_due)   FILTER (WHERE ci.invoice_date < $1
                                                  AND ci.status IN ('open','partial')), 0)
         + COALESCE(SUM(ci.total_amount) FILTER (WHERE ci.invoice_date BETWEEN $1 AND $2
                                                   AND ci.status != 'cancelled'), 0)
         - COALESCE((
             SELECT SUM(isl2.amount)
             FROM invoice_settlements isl2
             JOIN customer_invoices ci3 ON ci3.id = isl2.invoice_id
             WHERE ci3.shop_id = s.id AND isl2.settled_date::date BETWEEN $1 AND $2
               AND isl2.payment_method IN ('cash', 'cheque')
           ), 0)
         - COALESCE((
             SELECT SUM(cns2.amount_applied)
             FROM credit_note_settlements cns2
             JOIN credit_notes cn2 ON cn2.id = cns2.credit_note_id
             JOIN customer_invoices ci4 ON ci4.id = cns2.target_invoice_id
             WHERE ci4.shop_id = s.id AND cn2.created_at::date BETWEEN $1 AND $2
               AND cn2.status = 'issued'
           ), 0)                                                                            AS due_amount,
         -- Actual current outstanding across all time
         COALESCE(SUM(ci.balance_due)   FILTER (WHERE ci.status IN ('open','partial')), 0) AS current_outstanding
       FROM shops s
       LEFT JOIN customers             c  ON c.id  = s.customer_id
       LEFT JOIN customer_categories   cc ON cc.id = c.category_id
       LEFT JOIN sales_routes          sr ON sr.id = s.route_id
       LEFT JOIN salespersons          sp ON sp.id = sr.assigned_salesperson_id
       LEFT JOIN users                 u  ON u.id  = sp.user_id
       LEFT JOIN customer_invoices     ci ON ci.shop_id = s.id AND ci.is_remark_invoice = FALSE
       GROUP BY s.id, s.name, s.phone, sr.name, sr.region, cc.name, u.full_name
       HAVING
         COALESCE(SUM(ci.balance_due)   FILTER (WHERE ci.invoice_date < $1 AND ci.status IN ('open','partial')), 0) > 0
         OR COUNT(ci.id) FILTER (WHERE ci.invoice_date BETWEEN $1 AND $2 AND ci.status != 'cancelled') > 0
       ORDER BY s.name`,
      [startDate, endDate]
    );
    const { rows: newShopsRows } = await pool.query(
      `SELECT COUNT(*) AS count FROM shops WHERE created_at::date BETWEEN $1 AND $2`,
      [startDate, endDate]
    );
    const newShopsCount = parseInt(newShopsRows[0]?.count || 0, 10);

    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows, newShopsCount });

    const cols = [
      { key: 'shop_id',             label: '#'                  },
      { key: 'shop_name',           label: 'Shop'               },
      { key: 'rep_name',            label: 'Rep'                },
      { key: 'opening_balance',     label: 'Opening Balance'    },
      { key: 'period_invoice_count',label: 'Inv Count'          },
      { key: 'period_invoices',     label: 'Period Invoices'    },
      { key: 'period_payments',     label: 'Money Received'     },
      { key: 'rtn_amount',          label: 'Rtn Amount'         },
      { key: 'due_amount',          label: 'Due Amount'         },
    ];
    const totalsRow = {
      _isTotal: true,
      shop_id: '',
      shop_name: `TOTAL  (${rows.length} shops)`,
      rep_name: '',
      opening_balance: rows.reduce((s, r) => s + Number(r.opening_balance || 0), 0).toFixed(2),
      period_invoice_count: rows.reduce((s, r) => s + Number(r.period_invoice_count || 0), 0),
      period_invoices: rows.reduce((s, r) => s + Number(r.period_invoices || 0), 0).toFixed(2),
      period_payments: rows.reduce((s, r) => s + Number(r.period_payments || 0), 0).toFixed(2),
      rtn_amount: rows.reduce((s, r) => s + Number(r.rtn_amount || 0), 0).toFixed(2),
      due_amount: rows.reduce((s, r) => s + Number(r.due_amount || 0), 0).toFixed(2),
    };
    const exportRows = [...rows, totalsRow];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable(`Shops — Shop Wise | Period: ${startDate} to ${endDate}`, cols, exportRows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="shops-shop-wise.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Shop Wise', columns: cols, rows: exportRows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="shops-shop-wise.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

/** GET /reports/aging/rep-wise */
async function getAgingRepWise(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT
         sp.id        AS salesperson_id,
         u.full_name  AS rep_name,
         sp.kind,
         COUNT(DISTINCT s.id)                                                                        AS shops_count,
         COALESCE(SUM(ci.balance_due) FILTER (WHERE ci.status IN ('open','partial')), 0)            AS total_outstanding,
         COALESCE(SUM(ci.balance_due) FILTER (WHERE ci.status IN ('open','partial')
                                              AND CURRENT_DATE > ci.due_date), 0)                   AS overdue_amount,
         COUNT(ci.id) FILTER (WHERE ci.status IN ('open','partial'))                                AS open_invoices,
         COUNT(ci.id) FILTER (WHERE ci.status IN ('open','partial') AND CURRENT_DATE > ci.due_date) AS overdue_invoices
       FROM salespersons sp
       JOIN users u ON u.id = sp.user_id
       LEFT JOIN sales_routes sr ON sr.assigned_salesperson_id = sp.id
       LEFT JOIN shops s ON s.route_id = sr.id
       LEFT JOIN customer_invoices ci ON ci.shop_id = s.id AND ci.is_remark_invoice = FALSE
       WHERE sp.is_active = TRUE
       GROUP BY sp.id, u.full_name, sp.kind
       ORDER BY total_outstanding DESC`
    );
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });

    const cols = [
      { key: 'rep_name', label: 'Rep' }, { key: 'kind', label: 'Type' },
      { key: 'shops_count', label: 'Shops' }, { key: 'open_invoices', label: 'Open Inv.' },
      { key: 'total_outstanding', label: 'Total Outstanding' },
      { key: 'overdue_invoices', label: 'Overdue Inv.' }, { key: 'overdue_amount', label: 'Overdue Amount' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Aging — Rep Wise', cols, rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="aging-rep-wise.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Rep Aging', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="aging-rep-wise.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

/** GET /reports/aging/route-wise */
async function getAgingRouteWise(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT
         sr.id        AS route_id,
         sr.name      AS route_name,
         sr.region,
         u.full_name  AS rep_name,
         COUNT(DISTINCT s.id)                                                                        AS shops_count,
         COALESCE(SUM(ci.balance_due) FILTER (WHERE ci.status IN ('open','partial')), 0)            AS total_outstanding,
         COALESCE(SUM(ci.balance_due) FILTER (WHERE ci.status IN ('open','partial')
                                              AND CURRENT_DATE > ci.due_date), 0)                   AS overdue_amount,
         COUNT(ci.id) FILTER (WHERE ci.status IN ('open','partial'))                                AS open_invoices,
         COUNT(ci.id) FILTER (WHERE ci.status IN ('open','partial') AND CURRENT_DATE > ci.due_date) AS overdue_invoices
       FROM sales_routes sr
       LEFT JOIN salespersons sp ON sp.id = sr.assigned_salesperson_id
       LEFT JOIN users u ON u.id = sp.user_id
       LEFT JOIN shops s ON s.route_id = sr.id
       LEFT JOIN customer_invoices ci ON ci.shop_id = s.id AND ci.is_remark_invoice = FALSE
       GROUP BY sr.id, sr.name, sr.region, u.full_name
       ORDER BY total_outstanding DESC`
    );
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });

    const cols = [
      { key: 'route_name', label: 'Route' }, { key: 'region', label: 'Region' },
      { key: 'rep_name', label: 'Rep' }, { key: 'shops_count', label: 'Shops' },
      { key: 'open_invoices', label: 'Open Inv.' },
      { key: 'total_outstanding', label: 'Total Outstanding' },
      { key: 'overdue_invoices', label: 'Overdue Inv.' }, { key: 'overdue_amount', label: 'Overdue Amount' },
    ];
    if (fmt === 'pdf') {
      const buf = await buildPdfTable('Aging — Route Wise', cols, rows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="aging-route-wise.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Route Aging', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="aging-route-wise.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

/** GET /reports/aging/shop-wise?bucket=all|0_14|15_28|29_45|46_plus */
async function getAgingShopWise(req, res, next) {
  try {
    const spId    = await scopeSalespersonId(req);
    const bucket  = (req.query.bucket || 'all').toLowerCase();
    const routeId = req.query.routeId != null ? parseInt(req.query.routeId, 10) : null;
    const shopId  = req.query.shopId  != null ? parseInt(req.query.shopId,  10) : null;

    let bucketFilter = '';
    if      (bucket === '0_14')    bucketFilter = ' AND (CURRENT_DATE - ci.invoice_date::date) BETWEEN 0 AND 14';
    else if (bucket === '15_28')   bucketFilter = ' AND (CURRENT_DATE - ci.invoice_date::date) BETWEEN 15 AND 28';
    else if (bucket === '29_45')   bucketFilter = ' AND (CURRENT_DATE - ci.invoice_date::date) BETWEEN 29 AND 45';
    else if (bucket === '46_plus') bucketFilter = ' AND (CURRENT_DATE - ci.invoice_date::date) >= 46';

    const params = [];
    let repFilter = '';
    if (spId) {
      params.push(spId);
      repFilter += ` AND sr.assigned_salesperson_id = $${params.length}`;
    }
    if (Number.isFinite(routeId) && routeId > 0) {
      params.push(routeId);
      repFilter += ` AND sr.id = $${params.length}`;
    }
    if (Number.isFinite(shopId) && shopId > 0) {
      params.push(shopId);
      repFilter += ` AND s.id = $${params.length}`;
    }

    const { rows } = await pool.query(
      `SELECT
         COALESCE(u.full_name, '—')            AS rep_name,
         COALESCE(sr.name, '—')                AS route_name,
         COALESCE(sr.region, '—')              AS region,
         s.id                                  AS shop_id,
         s.name                                AS shop_name,
         ci.invoice_number,
         ci.invoice_date::date::text           AS invoice_date,
         ci.due_date::date::text               AS due_date,
         ci.total_amount,
         ci.amount_paid,
         ci.balance_due,
         ci.status,
         (CURRENT_DATE - ci.invoice_date::date)::int AS days_old
       FROM customer_invoices ci
       JOIN shops s ON s.id = ci.shop_id
       LEFT JOIN sales_routes sr ON sr.id = s.route_id
       LEFT JOIN salespersons sp ON sp.id = sr.assigned_salesperson_id
       LEFT JOIN users u ON u.id = sp.user_id
       WHERE ci.status IN ('open', 'partial') AND ci.is_remark_invoice = FALSE${bucketFilter}${repFilter}
       ORDER BY ci.invoice_date ASC, rep_name, route_name, s.name`,
      params
    );

    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });

    const cols = [
      { key: 'rep_name', label: 'Rep' }, { key: 'route_name', label: 'Route' },
      { key: 'region', label: 'Region' }, { key: 'shop_name', label: 'Shop' },
      { key: 'invoice_number', label: 'Invoice' },
      { key: 'invoice_date', label: 'Invoice Date' }, { key: 'due_date', label: 'Due Date' },
      { key: 'days_old', label: 'Days Old' },
      { key: 'total_amount', label: 'Invoice Total' }, { key: 'balance_due', label: 'Balance Due' },
    ];
    const buf = buildXlsxBuffer([{ name: 'Shop Aging', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="aging-shop-wise.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

// ── Field Reports ────────────────────────────────────────────────────────────

/** GET /reports/field/dcr?date=YYYY-MM-DD&salespersonId= */
async function getFieldDcr(req, res, next) {
  try {
    const { date } = req.query;
    if (!date) return res.status(400).json({ success: false, message: 'date required (YYYY-MM-DD)' });

    const salespersonId = await scopeSalespersonId(req);
    const fmt = pickFormat(req);

    // ── Rep & Route info ──
    let repName = null, routeName = null;
    if (salespersonId != null) {
      const { rows: spRows } = await pool.query(
        `SELECT COALESCE(u.full_name, u.username) AS rep_name, sr.name AS route_name
           FROM salespersons sp
           JOIN users u ON u.id = sp.user_id
           LEFT JOIN sales_routes sr ON sr.assigned_salesperson_id = sp.id
          WHERE sp.id = $1 LIMIT 1`,
        [salespersonId]
      );
      repName    = spRows[0]?.rep_name   ?? null;
      routeName  = spRows[0]?.route_name ?? null;
    }

    // ── Invoice list ──
    const p1 = [date];
    const sp1 = salespersonId != null ? `AND sr.assigned_salesperson_id = $${p1.push(salespersonId)}` : '';
    const { rows: invoices } = await pool.query(
      `SELECT ci.id, ci.invoice_number, ci.total_amount, ci.amount_paid, ci.balance_due,
              ci.status, ci.payment_type, ci.created_at,
              s.id AS shop_id, s.name AS shop_name,
              COALESCE((SELECT SUM(isl.amount) FROM invoice_settlements isl
                         WHERE isl.invoice_id = ci.id
                           AND isl.payment_method IN ('cash','cheque')), 0) AS cash_paid,
              COALESCE((SELECT SUM(isl.amount) FROM invoice_settlements isl
                         WHERE isl.invoice_id = ci.id
                           AND isl.payment_method IN ('return','credit')), 0) AS return_credit
         FROM customer_invoices ci
         JOIN shops s ON s.id = ci.shop_id
         JOIN sales_routes sr ON sr.id = s.route_id
        WHERE ci.invoice_date = $1::date AND ci.status != 'cancelled'
              AND ci.is_remark_invoice = FALSE
              ${sp1}
        ORDER BY ci.created_at`, p1);

    // ── Product × Invoice grid (columns = bills, rows = products) ──
    const p2 = [date];
    const sp2 = salespersonId != null ? `AND sr.assigned_salesperson_id = $${p2.push(salespersonId)}` : '';
    const { rows: gridRows } = await pool.query(
      `SELECT p.id AS product_id, p.name AS product_name, p.sku,
              ci.id AS invoice_id, ci.invoice_number, ci.created_at,
              s.id AS shop_id, s.name AS shop_name,
              SUM(ili.qty)::numeric AS qty,
              SUM(ili.line_total)::numeric AS line_total
         FROM invoice_line_items ili
         JOIN customer_invoices ci ON ci.id = ili.invoice_id
         JOIN products p ON p.id = ili.product_id
         JOIN shops s ON s.id = ci.shop_id
         JOIN sales_routes sr ON sr.id = s.route_id
        WHERE ci.invoice_date = $1::date AND ci.status != 'cancelled'
              ${sp2}
        GROUP BY p.id, p.name, p.sku, ci.id, ci.invoice_number, ci.created_at, s.id, s.name
        ORDER BY ci.created_at, p.name`, p2);

    // ── Cheques collected today (from invoices) ──
    const p3 = [date];
    const sp3 = salespersonId != null ? `AND sr.assigned_salesperson_id = $${p3.push(salespersonId)}` : '';
    const { rows: cheques } = await pool.query(
      `SELECT pdc.cheque_number, pdc.bank, pdc.cheque_date, pdc.face_amount,
              ci.invoice_number, s.name AS shop_name
         FROM post_dated_cheques pdc
         JOIN customer_invoices ci ON ci.id = pdc.invoice_id
         JOIN shops s ON s.id = ci.shop_id
         JOIN sales_routes sr ON sr.id = s.route_id
        WHERE pdc.created_at::date = $1::date
              ${sp3}
        ORDER BY pdc.id`, p3);

    // ── Cheques from receipts-only (no invoice_id) ──
    const p3b = [date];
    const sp3b = salespersonId != null ? `AND rr.salesperson_id = $${p3b.push(salespersonId)}` : '';
    const { rows: receiptCheques } = await pool.query(
      `SELECT pdc.cheque_number, pdc.bank, pdc.cheque_date, pdc.face_amount,
              rr.receipt_number, sh.name AS shop_name
         FROM post_dated_cheques pdc
         JOIN rep_receipts rr ON rr.id = pdc.receipt_id
         JOIN shops sh ON sh.id = rr.shop_id
        WHERE pdc.invoice_id IS NULL AND pdc.receipt_id IS NOT NULL
          AND pdc.created_at::date = $1::date
          AND rr.cancelled_at IS NULL
              ${sp3b}
        ORDER BY pdc.id`, p3b);

    // ── Returns (customer_returns + rep_pos_returns) ──
    const p4 = [date];
    const sp4cr  = salespersonId != null ? `AND cr.salesperson_id  = $${p4.push(salespersonId)}` : '';
    const sp4rpr = salespersonId != null ? `AND rpr.salesperson_id = $${p4.push(salespersonId)}` : '';
    const { rows: returns } = await pool.query(
      `(SELECT cr.id AS return_id, 'CR-' || cr.id AS return_number,
               cr.created_at, s.name AS shop_name,
               p.name AS product_name, crl.qty, crl.reason,
               (crl.qty * ili.unit_price)::numeric AS value,
               COALESCE((SELECT SUM(adjustment_amount) FROM rep_record_adjustments
                          WHERE entity_type = 'return' AND entity_id = cr.id), 0)::numeric AS adjustment_total
          FROM customer_returns cr
          JOIN customer_return_lines crl ON crl.return_id = cr.id
          JOIN invoice_line_fifo_allocations ilfa ON ilfa.id = crl.invoice_line_fifo_allocation_id
          JOIN invoice_line_items ili ON ili.id = ilfa.invoice_line_item_id
          JOIN products p ON p.id = ili.product_id
          LEFT JOIN shops s ON s.id = cr.shop_id
         WHERE cr.created_at::date = $1 ${sp4cr})
       UNION ALL
       (SELECT rpr.id AS return_id, rpr.return_number,
               rpr.created_at, sh.name AS shop_name,
               p.name AS product_name, l.qty_total AS qty, l.reason,
               l.line_value AS value,
               0::numeric AS adjustment_total
          FROM rep_pos_returns rpr
          JOIN rep_pos_return_lines l ON l.rep_pos_return_id = rpr.id
          JOIN products p ON p.id = l.product_id
          JOIN shops sh ON sh.id = rpr.shop_id
         WHERE rpr.created_at::date = $1
           AND rpr.voided_at IS NULL ${sp4rpr})
       ORDER BY return_id, product_name`, p4);

    // ── Receipts (settlement-only) ──
    const p5 = [date];
    const sp5 = salespersonId != null ? `AND rr.salesperson_id = $${p5.push(salespersonId)}` : '';
    const { rows: receipts } = await pool.query(
      `SELECT rr.id, rr.receipt_number, rr.cash_amount, rr.return_amount, rr.cheque_amount,
              rr.total_applied, rr.change_amount, rr.created_at,
              sh.name AS shop_name,
              COALESCE((SELECT SUM(adjustment_amount) FROM rep_record_adjustments
                         WHERE entity_type = 'receipt' AND entity_id = rr.id), 0)::numeric AS adjustment_total
         FROM rep_receipts rr
         JOIN shops sh ON sh.id = rr.shop_id
        WHERE rr.receipt_date = $1::date
              ${sp5}
        ORDER BY rr.id`, p5);

    // ── Settlement cash collected at invoice creation, applied to old invoices ──
    const p5b = [date];
    const sp5b = salespersonId != null ? `AND sr.assigned_salesperson_id = $${p5b.push(salespersonId)}` : '';
    const { rows: settleRows } = await pool.query(
      `SELECT
         COALESCE(SUM(CASE WHEN isl.payment_method = 'cash'   THEN isl.amount ELSE 0 END), 0) AS settle_cash,
         COALESCE(SUM(CASE WHEN isl.payment_method = 'cheque' THEN isl.amount ELSE 0 END), 0) AS settle_cheque
       FROM invoice_settlements isl
       JOIN customer_invoices ci ON ci.id = isl.paying_invoice_id
       JOIN shops sh ON sh.id = ci.shop_id
       JOIN sales_routes sr ON sr.id = sh.route_id
       WHERE ci.invoice_date = $1::date
         AND isl.receipt_id IS NULL
         AND ci.is_remark_invoice = FALSE
         AND ci.status <> 'cancelled'
         ${sp5b}`,
      p5b
    );

    // ── Lost calls ──
    const p6 = [date];
    let lcCond = `al.created_at::date = $1::date AND al.action = 'lost_call'`;
    if (salespersonId != null) {
      p6.push(salespersonId);
      lcCond += ` AND al.user_id = (SELECT user_id FROM salespersons WHERE id = $${p6.length})`;
    }
    const { rows: lostCalls } = await pool.query(
      `SELECT al.entity_id AS shop_id, sh.name AS shop_name, al.details, al.created_at
         FROM activity_log al
         LEFT JOIN shops sh ON sh.id = al.entity_id
        WHERE ${lcCond}
        ORDER BY al.created_at`, p6);

    // Build grid structure — one column per invoice (bill)
    const productsMap = {};
    const cells = {};
    for (const row of gridRows) {
      if (!productsMap[row.product_id]) {
        productsMap[row.product_id] = { id: row.product_id, name: row.product_name, sku: row.sku };
      }
      cells[`${row.product_id}__${row.invoice_id}`] = {
        qty: Number(row.qty),
        line_total: Number(row.line_total),
      };
    }
    const products = Object.values(productsMap).sort((a, b) => a.name.localeCompare(b.name));
    const columns = invoices.map((inv) => ({
      id: inv.id,
      invoice_number: inv.invoice_number,
      shop_name: inv.shop_name,
      bill_amount: Math.round(Number(inv.total_amount || 0) * 100) / 100,
    }));

    const totalSale          = invoices.reduce((s, i) => s + Number(i.total_amount), 0);
    const totalInvCash       = invoices.filter(i => i.payment_type === 'cash').reduce((s, i) => s + Number(i.amount_paid), 0);
    const totalInvCheque     = cheques.reduce((s, c) => s + Number(c.face_amount), 0);
    const totalReceiptCash   = receipts.reduce((s, r) => s + Number(r.cash_amount), 0);
    const totalReceiptCheque = receiptCheques.reduce((s, c) => s + Number(c.face_amount), 0);
    const totalSettleCash    = Math.round(Number(settleRows[0].settle_cash)   * 100) / 100;
    const totalSettleCheque  = Math.round(Number(settleRows[0].settle_cheque) * 100) / 100;
    const totalCash          = Math.round((totalInvCash + totalReceiptCash + totalSettleCash)     * 100) / 100;
    const totalCheque        = Math.round((totalInvCheque + totalReceiptCheque + totalSettleCheque) * 100) / 100;
    // Credit = today's sales not collected as cash/cheque
    const totalCredit        = Math.round((totalSale - totalCash) * 100) / 100;

    if (fmt === 'json') {
      return res.json({
        success: true,
        report: {
          date,
          repName,
          routeName,
          summary: { totalSale, totalCash, totalCredit, totalCheque, totalInvCash, totalInvCheque, totalReceiptCash, totalReceiptCheque, totalSettleCash, totalSettleCheque },
          grid: { products, columns, cells },
          invoices,
          cheques,
          receiptCheques,
          receipts,
          returns,
          lostCalls,
        },
      });
    }

    // Excel: 4 sheets
    const gridCols = [
      { key: 'sno', label: 'S/No' },
      { key: 'product_name', label: 'Item Name' },
      { key: 'sku', label: 'SKU' },
      ...columns.map(col => ({ key: `inv_${col.id}`, label: String(col.invoice_number || '') })),
      { key: 'row_total', label: 'Total Qty' },
    ];

    const gridFlatRows = products.map((p, idx) => {
      const row = { sno: idx + 1, product_name: p.name, sku: p.sku || '' };
      let rowTotal = 0;
      columns.forEach((col) => {
        const qty = cells[`${p.id}__${col.id}`]?.qty || 0;
        row[`inv_${col.id}`] = qty || '';
        rowTotal += qty;
      });
      row.row_total = rowTotal || '';
      return row;
    });

    const billAmountRow = { sno: '', product_name: 'Bill Amount', sku: '' };
    let grandSale = 0;
    columns.forEach((col) => {
      billAmountRow[`inv_${col.id}`] = col.bill_amount > 0 ? col.bill_amount : '';
      grandSale += col.bill_amount;
    });
    billAmountRow.row_total = Math.round(grandSale * 100) / 100;

    const cumulativeRow = { sno: '', product_name: 'Cumulative Value', sku: '' };
    let running = 0;
    columns.forEach((col) => {
      running += col.bill_amount;
      cumulativeRow[`inv_${col.id}`] = running > 0 ? Math.round(running * 100) / 100 : '';
    });
    cumulativeRow.row_total = Math.round(grandSale * 100) / 100;

    const gridExportRows = [...gridFlatRows, billAmountRow, cumulativeRow];
    const invCols = [
      { key: 'invoice_number', label: 'Invoice No.' },
      { key: 'shop_name',      label: 'Shop' },
      { key: 'total_amount',   label: 'Total' },
      { key: 'amount_paid',    label: 'Paid' },
      { key: 'balance_due',    label: 'Balance' },
      { key: 'payment_type',   label: 'Payment Type' },
      { key: 'status',         label: 'Status' },
    ];
    // Normalise invoices: coerce numeric strings, strip Date objects not in columns
    const invRows = invoices.map(i => ({
      invoice_number: i.invoice_number,
      shop_name:      i.shop_name,
      total_amount:   Number(i.total_amount),
      amount_paid:    Number(i.amount_paid),
      balance_due:    Number(i.balance_due),
      payment_type:   i.payment_type,
      status:         i.status,
    }));
    const chqCols = [
      { key: 'invoice_number', label: 'Bill/Receipt No' },
      { key: 'shop_name',      label: 'Shop' },
      { key: 'cheque_number',  label: 'Cheque No.' },
      { key: 'bank',           label: 'Bank' },
      { key: 'cheque_date',    label: 'Cheque Date' },
      { key: 'face_amount',    label: 'Amount' },
    ];
    // Normalise cheques: invoice-linked + receipt-linked, both into the same shape
    const chqRows = [
      ...cheques.map(c => ({
        invoice_number: c.invoice_number,
        shop_name:      c.shop_name,
        cheque_number:  c.cheque_number,
        bank:           c.bank || '',
        cheque_date:    c.cheque_date ? String(c.cheque_date).slice(0, 10) : '',
        face_amount:    Number(c.face_amount),
      })),
      ...receiptCheques.map(c => ({
        invoice_number: c.receipt_number,
        shop_name:      c.shop_name,
        cheque_number:  c.cheque_number,
        bank:           c.bank || '',
        cheque_date:    c.cheque_date ? String(c.cheque_date).slice(0, 10) : '',
        face_amount:    Number(c.face_amount),
      })),
    ];
    const retCols = [
      { key: 'shop_name',        label: 'Shop' },
      { key: 'product_name',     label: 'Product' },
      { key: 'qty',              label: 'Qty' },
      { key: 'value',            label: 'Value (Rs)' },
      { key: 'adjustment_total', label: 'Adjustment (Rs)' },
      { key: 'reason',           label: 'Reason' },
    ];
    const retRows = returns.map(r => ({
      shop_name:        r.shop_name || '',
      product_name:     r.product_name,
      qty:              Number(r.qty),
      value:            Number(r.value),
      adjustment_total: Number(r.adjustment_total),
      reason:           r.reason,
    }));
    const rcptCols = [
      { key: 'receipt_number',   label: 'Receipt #' },
      { key: 'shop_name',        label: 'Shop' },
      { key: 'cash_amount',      label: 'Cash (Rs)' },
      { key: 'cheque_amount',    label: 'Cheque (Rs)' },
      { key: 'return_amount',    label: 'Return (Rs)' },
      { key: 'total_applied',    label: 'Total Applied (Rs)' },
      { key: 'adjustment_total', label: 'Adjustment (Rs)' },
    ];
    const rcptRows = receipts.map(r => ({
      receipt_number:    r.receipt_number,
      shop_name:         r.shop_name || '',
      cash_amount:       Number(r.cash_amount),
      cheque_amount:     Number(r.cheque_amount),
      return_amount:     Number(r.return_amount),
      total_applied:     Number(r.total_applied),
      adjustment_total:  Number(r.adjustment_total),
    }));

    if (fmt === 'pdf') {
      const r2f = (n) => (Math.round(n * 100) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      const invTotalRow = invRows.length ? {
        invoice_number: 'TOTAL', shop_name: '', payment_type: '', status: '', _isTotal: true,
        total_amount: r2f(invRows.reduce((s, r) => s + r.total_amount, 0)),
        amount_paid:  r2f(invRows.reduce((s, r) => s + r.amount_paid,  0)),
        balance_due:  r2f(invRows.reduce((s, r) => s + r.balance_due,  0)),
      } : null;

      const rcptTotalRow = rcptRows.length ? {
        receipt_number: 'TOTAL', shop_name: '', _isTotal: true,
        cash_amount:      r2f(rcptRows.reduce((s, r) => s + r.cash_amount,      0)),
        cheque_amount:    r2f(rcptRows.reduce((s, r) => s + r.cheque_amount,    0)),
        return_amount:    r2f(rcptRows.reduce((s, r) => s + r.return_amount,    0)),
        total_applied:    r2f(rcptRows.reduce((s, r) => s + r.total_applied,    0)),
        adjustment_total: r2f(rcptRows.reduce((s, r) => s + r.adjustment_total, 0)),
      } : null;

      const chqTotalRow = chqRows.length ? {
        invoice_number: 'TOTAL', shop_name: '', cheque_number: '', bank: '', cheque_date: '', _isTotal: true,
        face_amount: r2f(chqRows.reduce((s, r) => s + r.face_amount, 0)),
      } : null;

      const retTotalRow = retRows.length ? {
        shop_name: 'TOTAL', product_name: '', reason: '', _isTotal: true,
        qty:              r2f(retRows.reduce((s, r) => s + r.qty,              0)),
        value:            r2f(retRows.reduce((s, r) => s + r.value,            0)),
        adjustment_total: r2f(retRows.reduce((s, r) => s + r.adjustment_total, 0)),
      } : null;

      const withTotal = (rows, totalRow) => totalRow ? [...rows.map(r => ({ ...r,
        total_amount: r.total_amount != null ? r2f(r.total_amount) : undefined,
        amount_paid:  r.amount_paid  != null ? r2f(r.amount_paid)  : undefined,
        balance_due:  r.balance_due  != null ? r2f(r.balance_due)  : undefined,
        cash_amount:  r.cash_amount  != null ? r2f(r.cash_amount)  : undefined,
        cheque_amount:r.cheque_amount!= null ? r2f(r.cheque_amount): undefined,
        return_amount:r.return_amount!= null ? r2f(r.return_amount): undefined,
        total_applied:r.total_applied!= null ? r2f(r.total_applied): undefined,
        adjustment_total: r.adjustment_total != null ? r2f(r.adjustment_total) : undefined,
        face_amount:  r.face_amount  != null ? r2f(r.face_amount)  : undefined,
        qty:          r.qty          != null ? r2f(r.qty)          : undefined,
        value:        r.value        != null ? r2f(r.value)        : undefined,
      })), totalRow] : rows;

      const summaryHtml = `
<div style="margin-top:28px;page-break-inside:avoid;">
  <div class="rpt-section-title">Day Summary</div>
  <div style="display:inline-block;border:2px solid #000;min-width:360px;border-radius:4px;overflow:hidden;">
    <div style="background:#1e3a5f;color:#fff;padding:10px 18px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:0.6px;">
      DAY SUMMARY
    </div>
    <table style="width:100%;border-collapse:collapse;">
      <tr style="border-bottom:1px solid #ddd;">
        <td style="padding:10px 18px;font-size:12px;color:#333;font-weight:600;width:55%;">Total Sale</td>
        <td style="padding:10px 18px;font-size:13px;font-weight:800;color:#1e3a5f;text-align:right;">Rs ${r2f(totalSale)}</td>
      </tr>
      <tr style="border-bottom:1px solid #ddd;background:#f0f7f0;">
        <td style="padding:10px 18px;font-size:12px;color:#333;font-weight:600;">Total Cash</td>
        <td style="padding:10px 18px;font-size:13px;font-weight:800;color:#15803d;text-align:right;">Rs ${r2f(totalCash)}</td>
      </tr>
      <tr>
        <td style="padding:10px 18px;font-size:12px;color:#333;font-weight:600;">Total Cheques</td>
        <td style="padding:10px 18px;font-size:13px;font-weight:800;color:#6d28d9;text-align:right;">Rs ${r2f(totalCheque)}</td>
      </tr>
    </table>
  </div>
</div>`;

      const buf = await buildPdfTables(`Daily Call Report — ${date}`, [
        { subtitle: 'Invoices', columns: invCols,  rows: withTotal(invRows,  invTotalRow)  },
        { subtitle: 'Receipts', columns: rcptCols, rows: withTotal(rcptRows, rcptTotalRow) },
        { subtitle: 'Cheques',  columns: chqCols,  rows: withTotal(chqRows,  chqTotalRow)  },
        { subtitle: 'Returns',  columns: retCols,  rows: withTotal(retRows,  retTotalRow)  },
      ], { suffixHtml: summaryHtml });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="dcr-${date}.pdf"`);
      return res.send(buf);
    }

    const buf = buildXlsxBuffer([
      { name: 'Sales Grid',      columns: gridCols, rows: gridExportRows },
      { name: 'Invoice Summary', columns: invCols,  rows: invRows },
      { name: 'Receipts',        columns: rcptCols, rows: rcptRows },
      { name: 'Cheques',         columns: chqCols,  rows: chqRows },
      { name: 'Returns',         columns: retCols,  rows: retRows },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="dcr-${date}.xlsx"`);
    return res.send(buf);
  } catch (err) { next(err); }
}

/** GET /reports/field/monthly-invoices?startDate=&endDate=&salespersonId= */
async function getFieldMonthlyInvoices(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) return res.status(400).json({ success: false, message: 'startDate and endDate required' });

    const salespersonId = await scopeSalespersonId(req);
    const p = [startDate, endDate];
    const sp = salespersonId != null ? `AND sr.assigned_salesperson_id = $${p.push(salespersonId)}` : '';

    const { rows } = await pool.query(
      `SELECT ci.invoice_number,
              s.name AS shop_name,
              ci.invoice_date,
              ci.total_amount AS bill_amount,
              ci.status,
              ci.amount_paid AS received,
              ci.payment_type,
              ci.balance_due,
              COALESCE(ret.return_value, 0)::numeric AS return_value
         FROM customer_invoices ci
         JOIN shops s ON s.id = ci.shop_id
         JOIN sales_routes sr ON sr.id = s.route_id
         LEFT JOIN (
           SELECT cr.shop_id, SUM(crl.qty * ili.unit_price)::numeric AS return_value
             FROM customer_returns cr
             JOIN customer_return_lines crl ON crl.return_id = cr.id
             JOIN invoice_line_fifo_allocations ilfa ON ilfa.id = crl.invoice_line_fifo_allocation_id
             JOIN invoice_line_items ili ON ili.id = ilfa.invoice_line_item_id
            GROUP BY cr.shop_id
         ) ret ON ret.shop_id = s.id
        WHERE ci.invoice_date BETWEEN $1 AND $2
          AND ci.status != 'cancelled'
          AND ci.is_remark_invoice = FALSE
              ${sp}
        ORDER BY ci.invoice_date, ci.invoice_number`, p);

    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });

    const flat = rows.map(r => ({ ...r, invoice_date: String(r.invoice_date).slice(0, 10) }));
    const cols = [
      { key: 'invoice_number', label: 'Invoice No.' },
      { key: 'shop_name',      label: 'Shop' },
      { key: 'invoice_date',   label: 'Inv. Date' },
      { key: 'bill_amount',    label: 'Bill Amount' },
      { key: 'status',         label: 'Status' },
      { key: 'received',       label: 'Received' },
      { key: 'return_value',   label: 'Return Value' },
      { key: 'balance_due',    label: 'Balance Due' },
    ];
    if (fmt === 'pdf') {
      const branding = await getBranding();
      const buf = await buildPdfTable(`${branding.displayName} — Monthly Invoice List`, cols, flat);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="monthly-invoices.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Monthly Invoices', columns: cols, rows: flat }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="monthly-invoices.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

/** GET /reports/field/debtor-wise?salespersonId= */
async function getFieldDebtorWise(req, res, next) {
  try {
    const salespersonId = await scopeSalespersonId(req);
    const routeId = req.query.routeId != null ? parseInt(req.query.routeId, 10) : null;
    const shopId  = req.query.shopId  != null ? parseInt(req.query.shopId,  10) : null;
    const p = [];
    const filters = [];
    if (salespersonId != null) filters.push(`sr.assigned_salesperson_id = $${p.push(salespersonId)}`);
    if (Number.isFinite(routeId) && routeId > 0) filters.push(`sr.id = $${p.push(routeId)}`);
    if (Number.isFinite(shopId)  && shopId  > 0) filters.push(`s.id = $${p.push(shopId)}`);
    const filterSql = filters.length > 0 ? ' AND ' + filters.join(' AND ') : '';

    const { rows } = await pool.query(
      `SELECT s.id AS shop_id, s.name AS shop_name,
              ci.invoice_number, ci.invoice_date, ci.due_date,
              ci.total_amount, ci.amount_paid, ci.balance_due, ci.status,
              (ci.due_date IS NOT NULL AND ci.due_date < CURRENT_DATE) AS is_overdue,
              GREATEST(0, CURRENT_DATE - COALESCE(ci.due_date, CURRENT_DATE))::int AS days_overdue
         FROM customers c
         JOIN shops s ON s.customer_id = c.id
         JOIN sales_routes sr ON sr.id = s.route_id
         JOIN customer_invoices ci ON ci.shop_id = s.id
        WHERE ci.status IN ('open', 'partial') AND ci.balance_due > 0
              ${filterSql}
        ORDER BY s.name, ci.due_date ASC NULLS LAST, ci.invoice_date`, p);

    const fmt = pickFormat(req);

    if (fmt === 'json') {
      // Group by shop for frontend display
      const map = {};
      for (const row of rows) {
        if (!map[row.shop_id]) {
          map[row.shop_id] = {
            shop_id: row.shop_id,
            shop_name: row.shop_name,
            total_outstanding: 0,
            overdue_count: 0,
            invoices: [],
          };
        }
        const c = map[row.shop_id];
        c.total_outstanding = Math.round((c.total_outstanding + Number(row.balance_due)) * 100) / 100;
        if (row.is_overdue) c.overdue_count++;
        c.invoices.push({
          invoice_number: row.invoice_number,
          invoice_date:   String(row.invoice_date).slice(0, 10),
          due_date:       row.due_date ? String(row.due_date).slice(0, 10) : null,
          total_amount:   Number(row.total_amount),
          amount_paid:    Number(row.amount_paid),
          balance_due:    Number(row.balance_due),
          status:         row.status,
          is_overdue:     row.is_overdue,
          days_overdue:   Number(row.days_overdue),
        });
      }
      return res.json({ success: true, report: Object.values(map).sort((a, b) => b.total_outstanding - a.total_outstanding) });
    }

    const flat = rows.map(r => ({
      shop_name:       r.shop_name,
      invoice_number:  r.invoice_number,
      invoice_date:    String(r.invoice_date).slice(0, 10),
      due_date:        r.due_date ? String(r.due_date).slice(0, 10) : '—',
      total_amount:    Number(r.total_amount),
      amount_paid:     Number(r.amount_paid),
      balance_due:     Number(r.balance_due),
      status:          r.status,
      is_overdue:      r.is_overdue ? 'Yes' : 'No',
      days_overdue:    Number(r.days_overdue),
    }));
    const cols = [
      { key: 'shop_name',      label: 'Shop' },
      { key: 'invoice_number', label: 'Invoice No.' },
      { key: 'invoice_date',   label: 'Inv. Date' },
      { key: 'due_date',       label: 'Due Date' },
      { key: 'total_amount',   label: 'Total' },
      { key: 'amount_paid',    label: 'Paid' },
      { key: 'balance_due',    label: 'Balance Due' },
      { key: 'status',         label: 'Status' },
      { key: 'is_overdue',     label: 'Overdue' },
      { key: 'days_overdue',   label: 'Days Overdue' },
    ];
    if (fmt === 'pdf') {
      const branding = await getBranding();
      const buf = await buildPdfTable(`${branding.displayName} — Debtor Wise Outstanding`, cols, flat);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="debtor-wise.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Debtor Wise', columns: cols, rows: flat }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="debtor-wise.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

/** GET /reports/field/pre-orders?startDate&endDate&salespersonId */
async function getFieldPreOrders(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) return res.status(400).json({ success: false, message: 'startDate and endDate required' });

    const salespersonId = await scopeSalespersonId(req);
    const p = [startDate, endDate];
    const sp = salespersonId != null ? `AND sr.salesperson_id = $${p.push(salespersonId)}` : '';

    const { rows } = await pool.query(
      `SELECT sr.id,
              'PR-' || to_char(sr.created_at, 'YYYY') || '-' || LPAD(sr.id::text, 5, '0') AS preorder_number,
              sh.name AS shop_name,
              sr.status,
              COALESCE(
                (SELECT SUM(sri.quantity * sri.unit_price)
                 FROM sales_reference_items sri WHERE sri.sales_reference_id = sr.id),
                0
              )::numeric AS order_total,
              (SELECT COUNT(*) FROM sales_reference_items sri WHERE sri.sales_reference_id = sr.id)::int AS item_count,
              sr.created_at::date AS created_date,
              sr.visit_date
         FROM sales_references sr
         JOIN shops sh ON sh.id = sr.shop_id
        WHERE sr.created_at::date BETWEEN $1 AND $2
              ${sp}
        ORDER BY sr.created_at DESC`,
      p
    );

    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: rows });

    const flat = rows.map(r => ({
      preorder_number: r.preorder_number,
      shop_name:       r.shop_name,
      created_date:    String(r.created_date).slice(0, 10),
      status:          r.status,
      item_count:      Number(r.item_count),
      order_total:     Number(r.order_total),
      visit_date:      r.visit_date ? String(r.visit_date).slice(0, 10) : '',
    }));
    const cols = [
      { key: 'preorder_number', label: 'Pre-Order #' },
      { key: 'shop_name',       label: 'Shop' },
      { key: 'created_date',    label: 'Date' },
      { key: 'status',          label: 'Status' },
      { key: 'item_count',      label: 'Items' },
      { key: 'order_total',     label: 'Total (Rs.)' },
      { key: 'visit_date',      label: 'Expected Visit' },
    ];
    if (fmt === 'pdf') {
      const branding = await getBranding();
      const buf = await buildPdfTable(`${branding.displayName} — Pre-Orders Report`, cols, flat);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="pre-orders.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Pre-Orders', columns: cols, rows: flat }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="pre-orders.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

/** GET /reports/rep/monthly-summary?startDate=&endDate=&salespersonId= */
async function getRepMonthlySummary(req, res, next) {
  try {
    const { startDate, endDate } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate and endDate are required' });
    }
    const spId = await scopeSalespersonId(req);
    if (!spId) {
      return res.status(400).json({ success: false, message: 'salespersonId is required' });
    }

    const data = await repMonthlySummaryService.repMonthlySummary({
      startDate,
      endDate,
      salespersonId: spId,
    });
    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: data });

    const title = repMonthlySummaryService.reportTitle(data);
    const summaryRows = repMonthlySummaryService.mapSummaryExportRows(data);
    const invoiceRows = repMonthlySummaryService.mapInvoiceExportRows(data.invoices);
    const returnRows = repMonthlySummaryService.mapReturnExportRows(data.returns);
    const outstandingRows = repMonthlySummaryService.mapOutstandingExportRows(data.outstanding_shops);
    const handoverRows = repMonthlySummaryService.mapHandoverExportRows(data.handovers);

    if (fmt === 'pdf') {
      const buf = await buildPdfTables(title, [
        { subtitle: 'Summary', columns: repMonthlySummaryService.SUMMARY_EXPORT_COLUMNS, rows: summaryRows },
        { subtitle: 'Sales Invoices', columns: repMonthlySummaryService.INVOICE_COLUMNS, rows: invoiceRows },
        { subtitle: 'Sales Returns', columns: repMonthlySummaryService.RETURN_COLUMNS, rows: returnRows },
        { subtitle: 'Outstanding by Shop', columns: repMonthlySummaryService.OUTSTANDING_COLUMNS, rows: outstandingRows },
        { subtitle: 'Cash Handover & Settlement', columns: repMonthlySummaryService.HANDOVER_COLUMNS, rows: handoverRows },
      ]);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="rep-monthly-summary.pdf"');
      return res.send(buf);
    }

    const buf = buildXlsxBuffer([
      { name: 'Summary', columns: repMonthlySummaryService.SUMMARY_EXPORT_COLUMNS, rows: summaryRows },
      { name: 'Invoices', columns: repMonthlySummaryService.INVOICE_COLUMNS, rows: invoiceRows },
      { name: 'Returns', columns: repMonthlySummaryService.RETURN_COLUMNS, rows: returnRows },
      { name: 'Outstanding', columns: repMonthlySummaryService.OUTSTANDING_COLUMNS, rows: outstandingRows },
      { name: 'Handovers', columns: repMonthlySummaryService.HANDOVER_COLUMNS, rows: handoverRows },
    ]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="rep-monthly-summary.xlsx"');
    return res.send(buf);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
}

async function getSalesQtyMatrix(req, res, next) {
  try {
    const { startDate, endDate, groupBy = 'month' } = req.query;
    if (!startDate || !endDate) {
      return res.status(400).json({ success: false, message: 'startDate and endDate required' });
    }
    const salespersonId = await scopeSalespersonId(req);
    const data = await reportingService.salesQtyMatrix({ startDate, endDate, salespersonId, groupBy });

    const fmt = pickFormat(req);
    if (fmt === 'json') return res.json({ success: true, report: data });

    // Flatten matrix: Product | SKU | period1 | period2 | ... | Total
    const periods = data.periods || [];
    const cols = [
      { key: 'product_name', label: 'Product' },
      { key: 'sku', label: 'SKU' },
      ...periods.map((pk) => ({ key: pk, label: pk })),
      { key: 'total', label: 'Total' },
    ];
    const rows = (data.products || []).map((prod) => {
      const row = { product_name: prod.product_name, sku: prod.sku || '' };
      let total = 0;
      for (const pk of periods) {
        const qty = data.cells[`${prod.product_id}_${pk}`] || 0;
        row[pk] = qty || '';
        total += qty;
      }
      row.total = total || '';
      return row;
    });
    // column totals row
    const totalsRow = { product_name: 'TOTAL', sku: '' };
    for (const pk of periods) {
      totalsRow[pk] = (data.products || []).reduce((s, p) => s + (data.cells[`${p.product_id}_${pk}`] || 0), 0) || '';
    }
    totalsRow.total = (data.products || []).reduce((s, p) =>
      s + periods.reduce((ps, pk) => ps + (data.cells[`${p.product_id}_${pk}`] || 0), 0), 0) || '';
    rows.push(totalsRow);

    const label = `${groupBy === 'day' ? 'Daily' : 'Monthly'} Sales Qty Matrix`;
    if (fmt === 'pdf') {
      const buf = await buildPdfTables(label, [{ subtitle: `${startDate} to ${endDate}`, columns: cols, rows }]);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="sales-qty-matrix.pdf"');
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Qty Matrix', columns: cols, rows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="sales-qty-matrix.xlsx"');
    return res.send(buf);
  } catch (err) { next(err); }
}

/** GET /reports/debtor-details-monthly?yearMonth=YYYY-MM&salespersonId=&routeId=&format= */
async function getDebtorDetailsMonthly(req, res, next) {
  try {
    const { yearMonth } = req.query;
    if (!yearMonth || !/^\d{4}-\d{2}$/.test(yearMonth)) {
      return res.status(400).json({ success: false, message: 'yearMonth is required (format: YYYY-MM)' });
    }
    const salespersonId = req.query.salespersonId ? parseInt(req.query.salespersonId, 10) : null;
    const routeId       = req.query.routeId       ? parseInt(req.query.routeId,       10) : null;

    const p = [yearMonth + '-01'];
    const routeFilters = [];
    if (Number.isFinite(salespersonId) && salespersonId > 0) routeFilters.push(`sr.assigned_salesperson_id = $${p.push(salespersonId)}`);
    if (Number.isFinite(routeId)       && routeId       > 0) routeFilters.push(`sr.id = $${p.push(routeId)}`);
    const routeFilterSql = routeFilters.length ? ' AND ' + routeFilters.join(' AND ') : '';

    const { rows } = await pool.query(`
      WITH mp AS (
        SELECT
          DATE_TRUNC('month', $1::date)::date AS month_start,
          (DATE_TRUNC('month', $1::date) + INTERVAL '1 month')::date AS month_end
      ),
      in_scope AS (
        SELECT DISTINCT ci.customer_id
        FROM customer_invoices ci
        JOIN shops s ON s.id = ci.shop_id
        JOIN sales_routes sr ON sr.id = s.route_id
        WHERE ci.status != 'cancelled'
          AND ci.invoice_date < (SELECT month_end FROM mp)
          ${routeFilterSql}
      ),
      pre_inv AS (
        SELECT ci.customer_id, SUM(ci.total_amount) AS total
        FROM customer_invoices ci
        CROSS JOIN mp
        WHERE ci.status != 'cancelled'
          AND ci.invoice_date < mp.month_start
          AND ci.customer_id IN (SELECT customer_id FROM in_scope)
        GROUP BY ci.customer_id
      ),
      pre_rcv AS (
        SELECT ci.customer_id, SUM(s.amount) AS total
        FROM invoice_settlements s
        JOIN customer_invoices ci ON ci.id = s.invoice_id
        CROSS JOIN mp
        WHERE s.settled_date < mp.month_start
          AND ci.customer_id IN (SELECT customer_id FROM in_scope)
        GROUP BY ci.customer_id
      ),
      mon_inv AS (
        SELECT ci.customer_id, SUM(ci.total_amount) AS total
        FROM customer_invoices ci
        CROSS JOIN mp
        WHERE ci.status != 'cancelled'
          AND ci.invoice_date >= mp.month_start
          AND ci.invoice_date < mp.month_end
          AND ci.customer_id IN (SELECT customer_id FROM in_scope)
        GROUP BY ci.customer_id
      ),
      mon_rcv AS (
        SELECT ci.customer_id, SUM(s.amount) AS total
        FROM invoice_settlements s
        JOIN customer_invoices ci ON ci.id = s.invoice_id
        CROSS JOIN mp
        WHERE s.settled_date >= mp.month_start
          AND s.settled_date < mp.month_end
          AND ci.customer_id IN (SELECT customer_id FROM in_scope)
        GROUP BY ci.customer_id
      ),
      first_inv AS (
        SELECT ci.customer_id, MIN(ci.invoice_date) AS first_date
        FROM customer_invoices ci
        WHERE ci.status != 'cancelled'
          AND ci.customer_id IN (SELECT customer_id FROM in_scope)
        GROUP BY ci.customer_id
      )
      SELECT
        c.id   AS customer_id,
        c.name AS customer_name,
        ROUND((COALESCE(pi.total, 0) - COALESCE(pr.total, 0))::numeric, 2)                                            AS outstanding_prev,
        ROUND(COALESCE(mi.total, 0)::numeric, 2)                                                                      AS invoice_amount,
        ROUND(COALESCE(mr.total, 0)::numeric, 2)                                                                      AS received_amount,
        ROUND((COALESCE(pi.total,0) - COALESCE(pr.total,0) + COALESCE(mi.total,0) - COALESCE(mr.total,0))::numeric,2) AS due_amount,
        COALESCE(fi.first_date >= mp.month_start, FALSE) AS is_new_shop
      FROM customers c
      CROSS JOIN mp
      JOIN in_scope sc ON sc.customer_id = c.id
      LEFT JOIN pre_inv pi ON pi.customer_id = c.id
      LEFT JOIN pre_rcv pr ON pr.customer_id = c.id
      LEFT JOIN mon_inv mi ON mi.customer_id = c.id
      LEFT JOIN mon_rcv mr ON mr.customer_id = c.id
      LEFT JOIN first_inv fi ON fi.customer_id = c.id
      ORDER BY c.name
    `, p);

    const fmt = pickFormat(req);

    // Totals
    let totOutPrev = 0, totInv = 0, totRcv = 0, totDue = 0, newShopCount = 0;
    for (const r of rows) {
      totOutPrev += Number(r.outstanding_prev);
      totInv     += Number(r.invoice_amount);
      totRcv     += Number(r.received_amount);
      totDue     += Number(r.due_amount);
      if (r.is_new_shop) newShopCount++;
    }
    const rnd = (n) => Math.round(n * 100) / 100;

    if (fmt === 'json') {
      return res.json({
        success: true,
        yearMonth,
        report: rows.map(r => ({
          customer_id:      r.customer_id,
          customer_name:    r.customer_name,
          outstanding_prev: Number(r.outstanding_prev),
          invoice_amount:   Number(r.invoice_amount),
          received_amount:  Number(r.received_amount),
          due_amount:       Number(r.due_amount),
          is_new_shop:      r.is_new_shop,
        })),
        totals: {
          outstanding_prev: rnd(totOutPrev),
          invoice_amount:   rnd(totInv),
          received_amount:  rnd(totRcv),
          due_amount:       rnd(totDue),
          new_shop_count:   newShopCount,
        },
      });
    }

    const [yr, mn] = yearMonth.split('-').map(Number);
    const prevEnd  = new Date(yr, mn - 1, 0); // last day of previous month
    const prevEndLabel = prevEnd.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\//g, '.');
    const monthName    = new Date(yr, mn - 1, 1).toLocaleString('en-GB', { month: 'long' });

    const exportRows = rows.map(r => ({
      customer_name:    r.customer_name,
      outstanding_prev: Number(r.outstanding_prev),
      invoice_amount:   Number(r.invoice_amount),
      received_amount:  Number(r.received_amount),
      due_amount:       Number(r.due_amount),
      remark:           r.is_new_shop ? 'New Shop' : '',
    }));
    exportRows.push({
      customer_name: 'Grand Total',
      outstanding_prev: rnd(totOutPrev),
      invoice_amount:   rnd(totInv),
      received_amount:  rnd(totRcv),
      due_amount:       rnd(totDue),
      remark: '',
    });
    exportRows.push({
      customer_name: `New Shops: ${newShopCount}`, outstanding_prev: '', invoice_amount: '', received_amount: '', due_amount: '', remark: '',
    });

    const cols = [
      { key: 'customer_name',    label: 'Customer' },
      { key: 'outstanding_prev', label: `Outstanding as @ ${prevEndLabel}` },
      { key: 'invoice_amount',   label: `${monthName} Invoice Amount` },
      { key: 'received_amount',  label: `Amount in ${monthName}` },
      { key: 'due_amount',       label: 'Due Amount' },
      { key: 'remark',           label: 'Remark' },
    ];

    if (fmt === 'pdf') {
      const buf = await buildPdfTable(`Debtor Details - Debtor Wise\nAs @ ${prevEndLabel}`, cols, exportRows);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="debtor-details-${yearMonth}.pdf"`);
      return res.send(buf);
    }
    const buf = buildXlsxBuffer([{ name: 'Debtor Details', columns: cols, rows: exportRows }]);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="debtor-details-${yearMonth}.xlsx"`);
    return res.send(buf);
  } catch (err) { next(err); }
}

module.exports = {
  getSalesQtyMatrix,
  getSalesReport,
  getRepPerformance,
  getInventoryStatus,
  getCreditPdc,
  getProductionEfficiency,
  getExpenseAggregate,
  getLoadingsToRep,
  getLoadingMatrix,
  getUnloadingsReport,
  getDailySales,
  getStockBalance,
  getSalesReturns,
  getReceiptsReport,
  getStnTransferMatrix,
  getShopsRouteWise,
  getShopsCategoryWise,
  getShopsShopWise,
  getAgingRepWise,
  getAgingRouteWise,
  getAgingShopWise,
  getFieldDcr,
  getFieldMonthlyInvoices,
  getFieldDebtorWise,
  getFieldPreOrders,
  getRepMonthlySummary,
  getDebtorDetailsMonthly,
};
