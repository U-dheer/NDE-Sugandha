/** Normalize DB/JS date values to PostgreSQL DATE string (YYYY-MM-DD). */
function toIsoDateOnly(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

/**
 * Insert manual stock_batches for opening stock. Caller owns the transaction on `client`.
 * @param {import('pg').PoolClient} client
 * @param {{ storeType: string, items: Array<{ productId: number, batchNo?: string|null, qtyAvailable: number, costPrice: number, expiryDate?: string|null }> }} params
 * @returns {Promise<object[]>} Created batch rows (id, product_id, batch_no, store_type, qty_available, cost_price, expiry_date)
 */
async function insertOpeningStockBatches(client, { storeType, items }) {
  const created = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const { productId, batchNo, qtyAvailable, costPrice, expiryDate } = item;
    const pRes = await client.query('SELECT id FROM products WHERE id = $1', [productId]);
    if (pRes.rows.length === 0) {
      const err = new Error(`Product ID ${productId} not found`);
      err.statusCode = 404;
      throw err;
    }
    const batchNumber = batchNo?.trim() || `OB-${Date.now()}-${productId}-${i}`;
    const { rows } = await client.query(
      `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price, expiry_date)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, product_id, batch_no, store_type, qty_available, cost_price, expiry_date`,
      [productId, batchNumber, storeType, qtyAvailable, costPrice, toIsoDateOnly(expiryDate)]
    );
    created.push(rows[0]);
  }
  return created;
}

module.exports = { insertOpeningStockBatches, toIsoDateOnly };
