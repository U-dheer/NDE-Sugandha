const pool = require('../config/db');

async function generateUnloadingNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `SELECT COALESCE(MAX(
       CASE WHEN unloading_number ~ ('^UNL-' || $1::text || '-[0-9]{1,6}$')
            THEN CAST(SPLIT_PART(unloading_number, '-', 3) AS INTEGER)
            ELSE 0 END
     ), 0) + 1 AS next_seq
     FROM unloadings
     WHERE EXTRACT(YEAR FROM created_at) = $1::int`,
    [year]
  );
  const seq = rows[0]?.next_seq ?? 1;
  return `UNL-${year}-${seq}`;
}

/**
 * Direct rep unloading draft (no loading sheet).
 * @param {import('pg').PoolClient} client
 * @param {{ salespersonId: number, notes?: string, items: Array<{ productId: number, qtyReturned: number }> }} input
 * @param {number} createdByUserId
 */
async function createDirectUnloadingTx(client, { salespersonId, notes, items }, createdByUserId) {
  const spId = Number(salespersonId);
  if (!Number.isFinite(spId) || spId < 1) {
    const e = new Error('salespersonId is required');
    e.statusCode = 400;
    throw e;
  }

  const { rows: repStock } = await client.query(
    `SELECT sb.product_id, SUM(sb.qty_available)::numeric AS total_qty
     FROM stock_batches sb
     WHERE sb.store_type = 'rep' AND sb.salesperson_id = $1 AND sb.qty_available > 0
     GROUP BY sb.product_id`,
    [spId]
  );
  if (repStock.length === 0) {
    const e = new Error('This rep has no stock to unload');
    e.statusCode = 400;
    throw e;
  }

  const num = await generateUnloadingNumber(client);
  const { rows: ins } = await client.query(
    `INSERT INTO unloadings (unloading_number, salesperson_id, status, notes, created_by)
     VALUES ($1, $2, 'draft', $3, $4)
     RETURNING id, unloading_number, salesperson_id, status, created_at`,
    [num, spId, notes || null, createdByUserId]
  );
  const uid = ins[0].id;
  const byProduct = new Map((items || []).map((x) => [Number(x.productId), Number(x.qtyReturned)]));
  for (const stock of repStock) {
    const ret = byProduct.has(stock.product_id)
      ? Number(byProduct.get(stock.product_id))
      : Number(stock.total_qty);
    await client.query(
      `INSERT INTO unloading_items (unloading_id, product_id, qty_returned) VALUES ($1, $2, $3)`,
      [uid, stock.product_id, ret]
    );
  }
  return ins[0];
}

/**
 * @param {import('pg').PoolClient} client
 * @param {number} unloadingId
 * @param {Array<{ productId: number, qtyReturned: number }>} items
 */
async function updateUnloadingItemsTx(client, unloadingId, items) {
  const { rows } = await client.query(
    `SELECT id, status FROM unloadings WHERE id = $1 FOR UPDATE`,
    [unloadingId]
  );
  if (!rows.length) {
    const e = new Error('Unloading not found');
    e.statusCode = 404;
    throw e;
  }
  if (rows[0].status !== 'draft') {
    const e = new Error('Only draft unloadings can be edited');
    e.statusCode = 400;
    throw e;
  }
  for (const line of items || []) {
    await client.query(
      `UPDATE unloading_items SET qty_returned = $3
       WHERE unloading_id = $1 AND product_id = $2`,
      [unloadingId, line.productId, line.qtyReturned]
    );
  }
}

module.exports = {
  createDirectUnloadingTx,
  updateUnloadingItemsTx,
};
