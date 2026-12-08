/**
 * Loading sheet approval: FIFO deducts from marketing, creates rep stock batches.
 * Unloading approval: deducts from rep stock, returns to marketing store with SR# serial.
 */

const { deductStockFIFO } = require('./stockFifo.service');

const MARKETING = 'marketing';
const FINISHED_GOODS = 'finished_goods';
const REP = 'rep';
const REP_PRE = 'rep_pre';

/**
 * Product's current weighted-average cost in the marketing store.
 * Used as a reference cost for pre-invoice stock (which is added directly
 * and does NOT deduct marketing). Returns 0 when there is no marketing stock.
 */
async function getMarketingAvgCost(client, productId) {
  const { rows } = await client.query(
    `SELECT COALESCE(SUM(qty_available * cost_price) / NULLIF(SUM(qty_available), 0), 0)::numeric AS wavg
     FROM stock_batches
     WHERE product_id = $1 AND store_type = $2 AND qty_available > 0`,
    [productId, MARKETING]
  );
  const w = parseFloat(rows[0]?.wavg ?? 0);
  return Number.isFinite(w) && w >= 0 ? w : 0;
}

async function generateSRNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `INSERT INTO sales_return_sequences (year, last_number) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_number = sales_return_sequences.last_number + 1
     RETURNING last_number`,
    [year]
  );
  const n = rows[0].last_number;
  return `SR-${year}-${String(n).padStart(5, '0')}`;
}

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

function weightedAvgCost(deductions) {
  const totalQty = deductions.reduce((s, d) => s + d.deductedQty, 0);
  if (totalQty <= 0) return 0;
  const totalCost = deductions.reduce((s, d) => s + d.deductedQty * d.costPrice, 0);
  return round2(totalCost / totalQty);
}

/**
 * Approve loading sheet:
 * 1. FIFO-deduct from marketing store.
 * 2. Create equivalent rep-store batches for the salesperson.
 * 3. Record loading_sheet_allocations.
 */
async function approveLoadingSheet(client, loadingSheetId, approvedByUserId) {
  const { rows: sheets } = await client.query(
    `SELECT id, status, salesperson_id, COALESCE(kind, 'van') AS kind
     FROM loading_sheets WHERE id = $1 FOR UPDATE`,
    [loadingSheetId]
  );
  if (sheets.length === 0) {
    const e = new Error('Loading sheet not found'); e.statusCode = 404; throw e;
  }
  if (sheets[0].status !== 'draft') {
    const e = new Error('Only draft loading sheets can be approved'); e.statusCode = 400; throw e;
  }

  const repSalespersonId = sheets[0].salesperson_id;
  const isPreInvoice = sheets[0].kind === 'pre_invoice';

  const { rows: items } = await client.query(
    `SELECT id, product_id, quantity_requested
     FROM loading_sheet_items
     WHERE loading_sheet_id = $1
     ORDER BY id ASC`,
    [loadingSheetId]
  );
  if (items.length === 0) {
    const e = new Error('Loading sheet has no line items'); e.statusCode = 400; throw e;
  }

  const allAllocations = [];

  for (const item of items) {
    const qty = Number(item.quantity_requested);

    // Pre-invoice sheet: stock is added DIRECTLY into the rep's pre-sales pool.
    // It does NOT deduct the marketing store. Cost = current marketing weighted-avg
    // (reference only). No loading_sheet_allocations are recorded (nothing consumed).
    if (isPreInvoice) {
      const avgCost = await getMarketingAvgCost(client, item.product_id);
      await client.query(
        `UPDATE loading_sheet_items SET quantity_loaded = $2 WHERE id = $1`,
        [item.id, qty]
      );
      const preBatchNo = `PRE-LS${loadingSheetId}-P${item.product_id}`;
      await client.query(
        `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price, salesperson_id)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [item.product_id, preBatchNo, REP_PRE, qty, avgCost, repSalespersonId]
      );
      continue;
    }

    // 1. Deduct from marketing (FIFO)
    const result = await deductStockFIFO({
      productId: item.product_id,
      qtyNeeded: qty,
      storeType: MARKETING,
      client,
    });

    await client.query(
      `UPDATE loading_sheet_items SET quantity_loaded = $2 WHERE id = $1`,
      [item.id, qty]
    );

    // Record allocations (for traceability and return cost calculation)
    for (const d of result.deductions) {
      await client.query(
        `INSERT INTO loading_sheet_allocations (loading_sheet_item_id, stock_batch_id, qty)
         VALUES ($1, $2, $3)`,
        [item.id, d.batchId, d.deductedQty]
      );
      allAllocations.push({ itemId: item.id, batchId: d.batchId, qty: d.deductedQty });
    }

    // 2. Create rep-store batch at weighted average cost
    const avgCost = weightedAvgCost(result.deductions);
    const repBatchNo = `REP-LS${loadingSheetId}-P${item.product_id}`;
    await client.query(
      `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price, salesperson_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [item.product_id, repBatchNo, REP, qty, avgCost, repSalespersonId]
    );
  }

  await client.query(
    `UPDATE loading_sheets
     SET status = 'approved', approved_by = $2, approved_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [loadingSheetId, approvedByUserId]
  );

  return {
    loadingSheetId,
    kind: sheets[0].kind,
    itemsApproved: items.length,
    allocations: allAllocations.length,
  };
}

/**
 * Weighted average cost from loading_sheet_allocations (used as fallback for returns).
 */
async function getReturnCostPerUnit(client, loadingSheetId, productId) {
  const { rows } = await client.query(
    `SELECT COALESCE(SUM(lsa.qty * sb.cost_price) / NULLIF(SUM(lsa.qty), 0), 0)::numeric AS wavg
     FROM loading_sheet_allocations lsa
     JOIN loading_sheet_items lsi ON lsi.id = lsa.loading_sheet_item_id
     JOIN stock_batches sb ON sb.id = lsa.stock_batch_id
     WHERE lsi.loading_sheet_id = $1 AND lsi.product_id = $2`,
    [loadingSheetId, productId]
  );
  const w = parseFloat(rows[0]?.wavg ?? 0);
  return Number.isFinite(w) && w >= 0 ? w : 0;
}

/**
 * Approve unloading:
 * 1. Deduct returned quantities from rep-store (FIFO for that salesperson).
 * 2. Restore to marketing store with SR serial number per batch.
 * Falls back to old method if no rep stock (backward compat with data before Change 1).
 */
async function approveUnloading(client, unloadingId, approvedByUserId) {
  const { rows: unl } = await client.query(
    `SELECT u.id, u.loading_sheet_id, u.salesperson_id AS direct_salesperson_id,
            u.status, ls.status AS sheet_status, ls.salesperson_id AS sheet_salesperson_id
     FROM unloadings u
     LEFT JOIN loading_sheets ls ON ls.id = u.loading_sheet_id
     WHERE u.id = $1
     FOR UPDATE OF u`,
    [unloadingId]
  );

  if (unl.length === 0) {
    const e = new Error('Unloading not found'); e.statusCode = 404; throw e;
  }
  if (unl[0].status !== 'draft') {
    const e = new Error('Only draft unloadings can be approved'); e.statusCode = 400; throw e;
  }

  const isDirect       = unl[0].loading_sheet_id == null;
  const loadingSheetId = unl[0].loading_sheet_id;
  const repSalespersonId = isDirect ? unl[0].direct_salesperson_id : unl[0].sheet_salesperson_id;

  if (!isDirect && unl[0].sheet_status !== 'approved') {
    const e = new Error('Loading sheet must be approved before unloading'); e.statusCode = 400; throw e;
  }

  const { rows: uItems } = await client.query(
    `SELECT product_id, qty_returned FROM unloading_items WHERE unloading_id = $1`,
    [unloadingId]
  );

  // For loading-sheet unloadings: validate returned qty doesn't exceed loaded qty
  let loadedByProduct = new Map();
  if (!isDirect) {
    const { rows: loadedRows } = await client.query(
      `SELECT product_id, COALESCE(quantity_loaded, 0)::numeric AS qty_loaded
       FROM loading_sheet_items WHERE loading_sheet_id = $1`,
      [loadingSheetId]
    );
    loadedByProduct = new Map(loadedRows.map(r => [r.product_id, Number(r.qty_loaded)]));

    for (const row of uItems) {
      const loaded = loadedByProduct.get(row.product_id);
      if (loaded == null || loaded <= 0) {
        const e = new Error(`Product ${row.product_id} was not on the loading sheet`);
        e.statusCode = 400; throw e;
      }
      const ret = Number(row.qty_returned);
      if (ret > loaded + 1e-9) {
        const e = new Error(`Returned qty exceeds loaded qty for product ${row.product_id}`);
        e.statusCode = 400; throw e;
      }
    }
  }

  for (const row of uItems) {
    const ret = Number(row.qty_returned);
    if (ret <= 0) continue;

    const { rows: p } = await client.query(`SELECT sku FROM products WHERE id = $1`, [row.product_id]);
    const sku = p[0]?.sku || 'PROD';

    let cost = 0;

    try {
      const fifo = await deductStockFIFO({
        productId: row.product_id,
        qtyNeeded: ret,
        storeType: REP,
        salespersonId: repSalespersonId,
        client,
      });
      cost = weightedAvgCost(fifo.deductions);
    } catch {
      // Fallback for loading-sheet unloadings: use weighted avg from allocations
      if (!isDirect) {
        cost = await getReturnCostPerUnit(client, loadingSheetId, row.product_id);
      }
    }

    const srNumber = await generateSRNumber(client);
    await client.query(
      `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price, expiry_date)
       VALUES ($1, $2, $3, $4, $5, NULL)`,
      [row.product_id, srNumber, MARKETING, ret, cost || 0]
    );
  }

  const hasDiscrepancy = isDirect ? false : uItems.some(r => {
    const loaded = loadedByProduct.get(r.product_id) ?? 0;
    return Math.abs(loaded - Number(r.qty_returned)) > 1e-9;
  });

  await client.query(
    `UPDATE unloadings
     SET status = 'approved', has_discrepancy = $3, approved_by = $2, approved_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [unloadingId, approvedByUserId, hasDiscrepancy]
  );

  return {
    unloadingId,
    productsReturned: uItems.filter(r => Number(r.qty_returned) > 0).length,
    hasDiscrepancy,
  };
}

module.exports = { approveLoadingSheet, approveUnloading, getReturnCostPerUnit };
