const pool = require('../config/db');

const PAGE_LIMIT = 500;
const DEFAULT_LOOKBACK_MS = 24 * 60 * 60 * 1000;

function parseSince(raw) {
  if (!raw) return new Date(Date.now() - DEFAULT_LOOKBACK_MS);
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime())) {
    throw new Error('Invalid since timestamp');
  }
  return d;
}

function maxIso(dates) {
  let max = null;
  for (const raw of dates) {
    if (!raw) continue;
    const d = new Date(raw);
    if (!Number.isFinite(d.getTime())) continue;
    if (!max || d > max) max = d;
  }
  return max ? max.toISOString() : null;
}

async function marketingQtyByProduct(productIds) {
  if (!productIds.length) return new Map();
  const { rows } = await pool.query(
    `SELECT product_id, COALESCE(SUM(qty_available), 0)::numeric AS qty
     FROM stock_batches
     WHERE store_type = 'marketing' AND product_id = ANY($1::int[])
     GROUP BY product_id`,
    [productIds]
  );
  return new Map(rows.map((r) => [r.product_id, parseFloat(r.qty)]));
}

async function pullLoadingSheets(since) {
  const { rows } = await pool.query(
    `SELECT ls.id, ls.sheet_number, ls.salesperson_id, ls.status, ls.notes, ls.vehicle_number,
            ls.created_by, ls.approved_by, ls.approved_at, ls.created_at, ls.updated_at,
            u.full_name AS salesperson_name, sp.kind AS salesperson_kind
     FROM loading_sheets ls
     JOIN salespersons sp ON sp.id = ls.salesperson_id
     JOIN users u ON u.id = sp.user_id
     WHERE COALESCE(ls.updated_at, ls.created_at) > $1
        OR (ls.approved_at IS NOT NULL AND ls.approved_at > $1)
     ORDER BY COALESCE(ls.updated_at, ls.created_at) ASC
     LIMIT $2`,
    [since, PAGE_LIMIT]
  );
  return rows;
}

async function buildLoadingSheetDetail(sheetId) {
  const { rows: sheets } = await pool.query(
    `SELECT ls.id, ls.sheet_number, ls.salesperson_id, ls.status, ls.notes, ls.vehicle_number,
            ls.created_by, ls.approved_by, ls.approved_at, ls.created_at, ls.updated_at,
            u.full_name AS salesperson_name, sp.kind AS salesperson_kind
     FROM loading_sheets ls
     JOIN salespersons sp ON sp.id = ls.salesperson_id
     JOIN users u ON u.id = sp.user_id
     WHERE ls.id = $1`,
    [sheetId]
  );
  if (!sheets.length) return null;

  const { rows: items } = await pool.query(
    `SELECT lsi.id, lsi.product_id, lsi.quantity_requested, lsi.quantity_loaded,
            p.name AS product_name, p.sku
     FROM loading_sheet_items lsi
     JOIN products p ON p.id = lsi.product_id
     WHERE lsi.loading_sheet_id = $1
     ORDER BY lsi.id ASC`,
    [sheetId]
  );

  const productIds = [...new Set(items.map((i) => i.product_id))];
  const stockMap = await marketingQtyByProduct(productIds);
  const sheet = sheets[0];
  const itemsWithStock = items.map((i) => ({
    ...i,
    marketing_qty_available: stockMap.get(i.product_id) ?? 0,
    shortfall:
      sheet.status === 'draft'
      && Number(i.quantity_requested) > (stockMap.get(i.product_id) ?? 0),
  }));

  return {
    sheetId,
    loadingSheet: sheet,
    items: itemsWithStock,
    updatedAt: maxIso([sheet.updated_at, sheet.approved_at, sheet.created_at]),
  };
}

async function pullUnloadings(since) {
  const { rows } = await pool.query(
    `SELECT u.id, u.unloading_number, u.loading_sheet_id, u.salesperson_id AS direct_salesperson_id,
            u.status, u.has_discrepancy, u.approved_at, u.created_at, u.updated_at,
            ls.sheet_number,
            CASE WHEN u.loading_sheet_id IS NULL THEN u.salesperson_id ELSE ls.salesperson_id END AS effective_salesperson_id,
            CASE WHEN u.loading_sheet_id IS NULL THEN u_dir.full_name ELSE u_ls.full_name END AS salesperson_name
     FROM unloadings u
     LEFT JOIN loading_sheets ls ON ls.id = u.loading_sheet_id
     LEFT JOIN salespersons sp_ls ON sp_ls.id = ls.salesperson_id
     LEFT JOIN users u_ls ON u_ls.id = sp_ls.user_id
     LEFT JOIN salespersons sp_dir ON sp_dir.id = u.salesperson_id
     LEFT JOIN users u_dir ON u_dir.id = sp_dir.user_id
     WHERE COALESCE(u.updated_at, u.created_at) > $1
     ORDER BY COALESCE(u.updated_at, u.created_at) ASC
     LIMIT $2`,
    [since, PAGE_LIMIT]
  );
  return rows;
}

async function pullApprovedPurchaseOrders(since) {
  const { rows } = await pool.query(
    `SELECT po.id, po.po_number, po.status, po.supplier_id, po.updated_at, po.created_at,
            s.name AS supplier_name
     FROM purchase_orders po
     JOIN suppliers s ON s.id = po.supplier_id
     WHERE po.status = 'approved'
       AND COALESCE(po.updated_at, po.created_at) > $1
     ORDER BY COALESCE(po.updated_at, po.created_at) ASC
     LIMIT $2`,
    [since, PAGE_LIMIT]
  );
  return rows;
}

/**
 * @param {{ since?: string }} input
 */
async function pullWarehouseChanges({ since: sinceRaw }) {
  const since = parseSince(sinceRaw);

  const loadingSheets = await pullLoadingSheets(since);
  const loadingSheetDetails = [];
  for (const row of loadingSheets) {
    // eslint-disable-next-line no-await-in-loop
    const detail = await buildLoadingSheetDetail(row.id);
    if (detail) loadingSheetDetails.push(detail);
  }

  const unloadings = await pullUnloadings(since);
  const purchaseOrders = await pullApprovedPurchaseOrders(since);

  const allTimestamps = [
    ...loadingSheets.map((r) => r.updated_at || r.approved_at || r.created_at),
    ...loadingSheetDetails.map((d) => d.updatedAt),
    ...unloadings.map((r) => r.updated_at || r.created_at),
    ...purchaseOrders.map((r) => r.updated_at || r.created_at),
  ];

  const hasMore =
    loadingSheets.length >= PAGE_LIMIT
    || unloadings.length >= PAGE_LIMIT
    || purchaseOrders.length >= PAGE_LIMIT;

  const cursor = maxIso(allTimestamps) || since.toISOString();

  return {
    success: true,
    cursor,
    hasMore,
    requiresFullRefresh: false,
    changes: {
      loadingSheets,
      loadingSheetDetails,
      unloadings,
      purchaseOrders,
    },
  };
}

module.exports = {
  pullWarehouseChanges,
  PAGE_LIMIT,
};
