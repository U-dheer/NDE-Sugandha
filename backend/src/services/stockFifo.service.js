/**
 * FIFO stock deduction.
 * When storeType = 'rep', pass salespersonId to filter by that rep's batches only.
 */
async function deductStockFIFO({ productId, qtyNeeded, storeType = 'raw_material', salespersonId = null, client }) {
  const needed = Number(qtyNeeded);
  if (!Number.isFinite(needed) || needed <= 0) {
    throw new Error('qtyNeeded must be greater than zero');
  }

  const params = [productId, storeType];
  let spCondition = '';
  if (salespersonId != null) {
    params.push(salespersonId);
    spCondition = `AND salesperson_id = $${params.length}`;
  }

  const batchesRes = await client.query(
    `SELECT id, qty_available, cost_price
     FROM stock_batches
     WHERE product_id = $1
       AND store_type = $2
       ${spCondition}
       AND qty_available > 0
     ORDER BY created_at ASC, id ASC
     FOR UPDATE`,
    params
  );

  let remaining = needed;
  const deductions = [];

  for (const batch of batchesRes.rows) {
    if (remaining <= 0) break;
    const available = Number(batch.qty_available);
    const useQty = Math.min(available, remaining);
    if (useQty <= 0) continue;

    await client.query(
      `UPDATE stock_batches
       SET qty_available = qty_available - $2,
           updated_at = NOW()
       WHERE id = $1`,
      [batch.id, useQty]
    );

    deductions.push({
      batchId: batch.id,
      deductedQty: useQty,
      previousQty: available,
      remainingQty: available - useQty,
      costPrice: Number(batch.cost_price),
    });
    remaining -= useQty;
  }

  if (remaining > 0) {
    const shortage = Number(remaining.toFixed(3));
    const err = new Error(`Insufficient stock for product ${productId} (short by ${shortage})`);
    err.statusCode = 400;
    err.shortage = shortage;
    err.deductions = deductions;
    throw err;
  }

  return {
    requestedQty: needed,
    deductedQty: needed,
    deductions,
  };
}

module.exports = { deductStockFIFO };
