const { toIsoDateOnly } = require('./openingStockBulk.service');

/**
 * Create draft GRN (same rules as HTTP create).
 * @param {import('pg').PoolClient} client
 */
async function createGrnDraftTx(client, { poId, receivedDate, notes, items }, createdByUserId) {
  const po = Number(poId);
  if (!Number.isFinite(po) || po < 1) {
    const e = new Error('poId is required');
    e.statusCode = 400;
    throw e;
  }
  if (!Array.isArray(items) || items.length === 0) {
    const e = new Error('At least one GRN line item is required');
    e.statusCode = 400;
    throw e;
  }

  const poRes = await client.query('SELECT id, status FROM purchase_orders WHERE id = $1', [po]);
  if (poRes.rows.length === 0) {
    const e = new Error('Purchase order not found');
    e.statusCode = 404;
    throw e;
  }
  if (poRes.rows[0].status !== 'approved') {
    const e = new Error('GRN can only be created for approved purchase orders');
    e.statusCode = 400;
    throw e;
  }

  const grnNumber = `GRN-${Date.now()}`;
  const grnRes = await client.query(
    `INSERT INTO grn (grn_number, po_id, status, received_date, notes, created_by)
     VALUES ($1, $2, 'draft', $3, $4, $5)
     RETURNING id, grn_number, po_id, status, received_date, created_at`,
    [grnNumber, po, receivedDate, notes || null, createdByUserId]
  );
  const grn = grnRes.rows[0];

  for (const item of items) {
    await client.query(
      `INSERT INTO grn_items (grn_id, product_id, batch_no, qty_received, qty_damaged, cost_price, expiry_date)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        grn.id,
        item.productId,
        item.batchNo || null,
        item.qtyReceived,
        item.qtyDamaged || 0,
        item.costPrice,
        toIsoDateOnly(item.expiryDate),
      ]
    );
  }

  await client.query(
    `INSERT INTO grn_status_history (grn_id, from_status, to_status, changed_by)
     VALUES ($1, $2, $3, $4)`,
    [grn.id, null, 'draft', createdByUserId]
  );

  return grn;
}

module.exports = { createGrnDraftTx };
