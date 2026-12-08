const pool = require('../config/db');
const { deductStockFIFO } = require('../services/stockFifo.service');
const { nextStnNumber } = require('../services/stnNumber.service');

const ORDER_NEXT_STATUS = {
  draft: ['approved', 'cancelled'],
  approved: ['in_progress', 'cancelled'],
  in_progress: ['cancelled'],
  complete: [],
  cancelled: [],
};

async function getBomIngredients(client, finishedProductId, version = null) {
  let targetVersion = version;
  if (!targetVersion) {
    const verRes = await client.query(
      `SELECT MAX(version) AS version
       FROM bom
       WHERE finished_product_id = $1 AND is_active = TRUE`,
      [finishedProductId]
    );
    targetVersion = Number(verRes.rows[0]?.version || 0);
  }
  if (!targetVersion) return { version: null, items: [] };

  const rowsRes = await client.query(
    `SELECT b.id, b.finished_product_id, b.raw_material_id, b.quantity, b.unit, b.version,
            p.name AS raw_material_name, p.sku AS raw_material_sku
     FROM bom b
     JOIN products p ON p.id = b.raw_material_id
     WHERE b.finished_product_id = $1 AND b.version = $2
     ORDER BY p.name ASC`,
    [finishedProductId, targetVersion]
  );
  return { version: targetVersion, items: rowsRes.rows };
}

async function computeRequirements(client, finishedProductId, plannedQuantity, version = null) {
  const bom = await getBomIngredients(client, finishedProductId, version);
  const qty = Number(plannedQuantity);
  const requirements = [];

  for (const item of bom.items) {
    const requiredQty = Number(item.quantity) * qty;
    const stockRes = await client.query(
      `SELECT COALESCE(SUM(qty_available), 0) AS available_qty
       FROM stock_batches
       WHERE product_id = $1
         AND store_type = 'raw_material'
         AND qty_available > 0`,
      [item.raw_material_id]
    );
    const availableQty = Number(stockRes.rows[0]?.available_qty || 0);
    const shortage = Math.max(requiredQty - availableQty, 0);
    requirements.push({
      rawMaterialId: item.raw_material_id,
      rawMaterialName: item.raw_material_name,
      rawMaterialSku: item.raw_material_sku,
      unit: item.unit,
      qtyPerUnit: Number(item.quantity),
      requiredQty,
      availableQty,
      shortage,
    });
  }

  return { bomVersion: bom.version, requirements };
}

async function estimateUnitCost(client, finishedProductId, bomVersion, plannedQty) {
  const bom = await getBomIngredients(client, finishedProductId, bomVersion);
  if (!bom.version || Number(plannedQty) <= 0) return 0;

  let totalCost = 0;
  for (const item of bom.items) {
    const latestCostRes = await client.query(
      `SELECT cost_price
       FROM stock_batches
       WHERE product_id = $1
         AND store_type = 'raw_material'
         AND qty_available > 0
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [item.raw_material_id]
    );
    const latestCost = Number(latestCostRes.rows[0]?.cost_price || 0);
    totalCost += latestCost * Number(item.quantity) * Number(plannedQty);
  }
  return totalCost / Number(plannedQty);
}

async function listBom(req, res, next) {
  try {
    const { finishedProductId } = req.query;
    const params = [];
    const where = [];

    if (finishedProductId) {
      params.push(Number(finishedProductId));
      where.push(`b.finished_product_id = $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT b.id, b.finished_product_id, fp.name AS finished_product_name,
              fp.image AS finished_product_image,
              b.raw_material_id, rm.name AS raw_material_name, rm.sku AS raw_material_sku,
              b.quantity, b.unit, b.version, b.is_active, b.created_at,
              COALESCE(lsb.cost_price, 0) AS latest_cost_price,
              (b.quantity * COALESCE(lsb.cost_price, 0)) AS cost_contribution
       FROM bom b
       JOIN products fp ON fp.id = b.finished_product_id
       JOIN products rm ON rm.id = b.raw_material_id
       LEFT JOIN LATERAL (
         SELECT sb.cost_price
         FROM stock_batches sb
         WHERE sb.product_id = b.raw_material_id
           AND sb.store_type = 'raw_material'
           AND sb.qty_available > 0
         ORDER BY sb.created_at DESC, sb.id DESC
         LIMIT 1
       ) lsb ON TRUE
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY fp.name ASC, b.version DESC, rm.name ASC`,
      params
    );

    return res.json({ success: true, bom: rows });
  } catch (err) {
    next(err);
  }
}

async function createBomVersion(req, res, next) {
  const client = await pool.connect();
  try {
    const { finishedProductId, items } = req.body;
    await client.query('BEGIN');

    const fgCheck = await client.query(
      `SELECT id, name, is_finished_good
       FROM products
       WHERE id = $1`,
      [finishedProductId]
    );
    if (fgCheck.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Finished product not found' });
    }
    if (!fgCheck.rows[0].is_finished_good) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Selected product is not marked as a finished good' });
    }

    const maxRes = await client.query(
      `SELECT COALESCE(MAX(version), 0) AS max_version
       FROM bom
       WHERE finished_product_id = $1`,
      [finishedProductId]
    );
    const nextVersion = Number(maxRes.rows[0].max_version || 0) + 1;

    await client.query(
      `UPDATE bom
       SET is_active = FALSE
       WHERE finished_product_id = $1`,
      [finishedProductId]
    );

    for (const item of items) {
      await client.query(
        `INSERT INTO bom (finished_product_id, raw_material_id, quantity, unit, version, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)`,
        [finishedProductId, item.rawMaterialId, item.quantity, item.unit, nextVersion]
      );
    }

    await client.query('COMMIT');
    return res.status(201).json({
      success: true,
      message: 'BOM version created',
      finishedProductId: Number(finishedProductId),
      version: nextVersion,
      itemCount: items.length,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function listProductionOrders(req, res, next) {
  try {
    const { status, finishedProductId } = req.query;
    const params = [];
    const where = [];
    if (status) {
      params.push(status);
      where.push(`po.status = $${params.length}`);
    }
    if (finishedProductId) {
      params.push(Number(finishedProductId));
      where.push(`po.finished_product_id = $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT po.id, po.order_number, po.finished_product_id, p.name AS finished_product_name,
              po.planned_quantity, po.actual_quantity, po.status, po.bom_version, po.yield_percentage,
              po.wastage, po.planned_date, po.completed_date, po.created_at
       FROM production_orders po
       JOIN products p ON p.id = po.finished_product_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY po.created_at DESC`,
      params
    );

    return res.json({ success: true, productionOrders: rows });
  } catch (err) {
    next(err);
  }
}

async function getProductionOrder(req, res, next) {
  const client = await pool.connect();
  try {
    const orderRes = await client.query(
      `SELECT po.*, p.name AS finished_product_name, p.sku AS finished_product_sku, p.unit AS finished_product_unit
       FROM production_orders po
       JOIN products p ON p.id = po.finished_product_id
       WHERE po.id = $1`,
      [req.params.id]
    );
    if (orderRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Production order not found' });
    }
    const order = orderRes.rows[0];
    const reqSnapshot = await computeRequirements(
      client,
      order.finished_product_id,
      order.planned_quantity,
      order.bom_version
    );

    const outputRes = await client.query(
      `SELECT id, pack_size, quantity, created_at
       FROM production_output
       WHERE production_order_id = $1
       ORDER BY id ASC`,
      [order.id]
    );

    const minsRes = await client.query(
      `SELECT id, min_number, status, approved_at, created_at
       FROM material_issue_notes
       WHERE production_order_id = $1
       ORDER BY created_at DESC`,
      [order.id]
    );

    return res.json({
      success: true,
      productionOrder: order,
      requirements: reqSnapshot.requirements,
      output: outputRes.rows,
      mins: minsRes.rows,
    });
  } catch (err) {
    next(err);
  } finally {
    client.release();
  }
}

async function createProductionOrder(req, res, next) {
  const client = await pool.connect();
  try {
    const { finishedProductId, plannedQuantity, plannedDate } = req.body;
    await client.query('BEGIN');

    if (!req.user?.id) {
      await client.query('ROLLBACK');
      return res.status(401).json({ success: false, message: 'Authentication required' });
    }

    const fgRes = await client.query(
      `SELECT id, name, is_finished_good
       FROM products
       WHERE id = $1`,
      [finishedProductId]
    );
    if (fgRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Finished product not found' });
    }
    if (!fgRes.rows[0].is_finished_good) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Selected product is not marked as a finished good' });
    }

    const orderNumber = `PROD-${Date.now()}`;
    const snapshot = await computeRequirements(client, finishedProductId, plannedQuantity, null);
    if (!snapshot.bomVersion) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'No active BOM found for finished product' });
    }

    const insertRes = await client.query(
      `INSERT INTO production_orders (order_number, finished_product_id, planned_quantity, status, bom_version, planned_date, created_by)
       VALUES ($1, $2, $3, 'draft', $4, $5, $6)
       RETURNING id, order_number, finished_product_id, planned_quantity, status, bom_version, planned_date, created_at`,
      [orderNumber, finishedProductId, plannedQuantity, snapshot.bomVersion, plannedDate || null, req.user.id]
    );

    await client.query('COMMIT');
    return res.status(201).json({
      success: true,
      message: 'Production order created',
      productionOrder: insertRes.rows[0],
      requirements: snapshot.requirements,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err?.code === '23503') {
      return res.status(400).json({ success: false, message: 'Invalid reference data while creating production order' });
    }
    if (err?.code === '22P02') {
      return res.status(400).json({ success: false, message: 'Invalid input value for production order' });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function transitionProductionOrder(req, res, next) {
  const client = await pool.connect();
  try {
    const { toStatus } = req.body;
    await client.query('BEGIN');

    const currentRes = await client.query(
      `SELECT id, status
       FROM production_orders
       WHERE id = $1
       FOR UPDATE`,
      [req.params.id]
    );
    if (currentRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Production order not found' });
    }

    const fromStatus = currentRes.rows[0].status;
    if (!ORDER_NEXT_STATUS[fromStatus]?.includes(toStatus)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: `Invalid status transition: ${fromStatus} -> ${toStatus}` });
    }

    const updateRes = await client.query(
      `UPDATE production_orders
       SET status = $2::varchar,
           approved_by = CASE WHEN $2::varchar = 'approved' THEN $3 ELSE approved_by END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, order_number, status, updated_at`,
      [req.params.id, toStatus, req.user.id]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: 'Production order status updated', productionOrder: updateRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function listMins(req, res, next) {
  try {
    const { status, productionOrderId } = req.query;
    const params = [];
    const where = [];
    if (status) {
      params.push(status);
      where.push(`m.status = $${params.length}`);
    }
    if (productionOrderId) {
      params.push(Number(productionOrderId));
      where.push(`m.production_order_id = $${params.length}`);
    }
    const { rows } = await pool.query(
      `SELECT m.id, m.min_number, m.production_order_id, m.status, m.approved_at, m.created_at,
              po.order_number, p.name AS finished_product_name
       FROM material_issue_notes m
       JOIN production_orders po ON po.id = m.production_order_id
       JOIN products p ON p.id = po.finished_product_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY m.created_at DESC`,
      params
    );
    return res.json({ success: true, mins: rows });
  } catch (err) {
    next(err);
  }
}

async function getMin(req, res, next) {
  try {
    const minRes = await pool.query(
      `SELECT m.*, po.order_number, po.finished_product_id, p.name AS finished_product_name
       FROM material_issue_notes m
       JOIN production_orders po ON po.id = m.production_order_id
       JOIN products p ON p.id = po.finished_product_id
       WHERE m.id = $1`,
      [req.params.id]
    );
    if (minRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'MIN not found' });
    }
    const itemsRes = await pool.query(
      `SELECT mi.id, mi.min_id, mi.product_id, p.name AS product_name, sb.batch_no, mi.quantity
       FROM min_items mi
       JOIN products p ON p.id = mi.product_id
       JOIN stock_batches sb ON sb.id = mi.batch_id
       WHERE mi.min_id = $1
       ORDER BY mi.id ASC`,
      [req.params.id]
    );
    return res.json({ success: true, min: minRes.rows[0], items: itemsRes.rows });
  } catch (err) {
    next(err);
  }
}

async function createMin(req, res, next) {
  const client = await pool.connect();
  try {
    const { productionOrderId } = req.body;
    await client.query('BEGIN');

    const orderRes = await client.query(
      `SELECT id, status
       FROM production_orders
       WHERE id = $1
       FOR UPDATE`,
      [productionOrderId]
    );
    if (orderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Production order not found' });
    }
    if (!['approved', 'in_progress'].includes(orderRes.rows[0].status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'MIN can only be created for approved or in-progress orders' });
    }

    const existingApproved = await client.query(
      `SELECT id
       FROM material_issue_notes
       WHERE production_order_id = $1 AND status = 'approved'
       LIMIT 1`,
      [productionOrderId]
    );
    if (existingApproved.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'An approved MIN already exists for this production order' });
    }

    const minNumber = `MIN-${Date.now()}`;
    const minRes = await client.query(
      `INSERT INTO material_issue_notes (min_number, production_order_id, status, created_by)
       VALUES ($1, $2, 'draft', $3)
       RETURNING id, min_number, production_order_id, status, created_at`,
      [minNumber, productionOrderId, req.user.id]
    );

    await client.query('COMMIT');
    return res.status(201).json({ success: true, message: 'MIN created', min: minRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function approveMin(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const minRes = await client.query(
      `SELECT id, status, production_order_id
       FROM material_issue_notes
       WHERE id = $1
       FOR UPDATE`,
      [req.params.id]
    );
    if (minRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'MIN not found' });
    }
    if (minRes.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft MIN can be approved' });
    }

    const orderRes = await client.query(
      `SELECT id, finished_product_id, planned_quantity, bom_version
       FROM production_orders
       WHERE id = $1
       FOR UPDATE`,
      [minRes.rows[0].production_order_id]
    );
    if (orderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Production order not found' });
    }
    const order = orderRes.rows[0];
    const reqSnapshot = await computeRequirements(client, order.finished_product_id, order.planned_quantity, order.bom_version);

    const insertedItems = [];
    for (const item of reqSnapshot.requirements) {
      if (item.requiredQty <= 0) continue;
      const deduction = await deductStockFIFO({
        productId: item.rawMaterialId,
        qtyNeeded: item.requiredQty,
        storeType: 'raw_material',
        client,
      });
      for (const d of deduction.deductions) {
        const insertItem = await client.query(
          `INSERT INTO min_items (min_id, product_id, batch_id, quantity)
           VALUES ($1, $2, $3, $4)
           RETURNING id, min_id, product_id, batch_id, quantity`,
          [req.params.id, item.rawMaterialId, d.batchId, d.deductedQty]
        );
        insertedItems.push(insertItem.rows[0]);
      }
    }

    await client.query(
      `UPDATE material_issue_notes
       SET status = 'approved',
           approved_by = $2,
           approved_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [req.params.id, req.user.id]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: 'MIN approved and raw materials deducted', items: insertedItems });
  } catch (err) {
    await client.query('ROLLBACK');
    if (typeof err.shortage === 'number') {
      return res.status(400).json({
        success: false,
        message: err.message,
        shortage: err.shortage,
        partialDeductions: err.deductions || [],
      });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function saveProductionOutput(req, res, next) {
  const client = await pool.connect();
  try {
    const { output } = req.body;
    await client.query('BEGIN');
    const orderRes = await client.query(
      `SELECT id, planned_quantity, status
       FROM production_orders
       WHERE id = $1
       FOR UPDATE`,
      [req.params.id]
    );
    if (orderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Production order not found' });
    }
    if (!['approved', 'in_progress'].includes(orderRes.rows[0].status)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Output can only be entered for approved or in-progress orders' });
    }

    await client.query('DELETE FROM production_output WHERE production_order_id = $1', [req.params.id]);
    for (const row of output) {
      await client.query(
        `INSERT INTO production_output (production_order_id, pack_size, quantity)
         VALUES ($1, $2, $3)`,
        [req.params.id, row.packSize, row.quantity]
      );
    }

    const totalActual = output.reduce((sum, row) => sum + Number(row.quantity), 0);
    const planned = Number(orderRes.rows[0].planned_quantity);
    const yieldPct = planned > 0 ? (totalActual / planned) * 100 : 0;
    const wastage = Math.max(planned - totalActual, 0);

    const updateRes = await client.query(
      `UPDATE production_orders
       SET actual_quantity = $2,
           yield_percentage = $3,
           wastage = $4,
           status = CASE WHEN status = 'approved' THEN 'in_progress' ELSE status END,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, order_number, actual_quantity, yield_percentage, wastage, status`,
      [req.params.id, totalActual, yieldPct.toFixed(2), wastage]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: 'Production output saved', productionOrder: updateRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function completeProductionOrder(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const orderRes = await client.query(
      `SELECT id, order_number, finished_product_id, planned_quantity, bom_version, status
       FROM production_orders
       WHERE id = $1
       FOR UPDATE`,
      [req.params.id]
    );
    if (orderRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Production order not found' });
    }
    const order = orderRes.rows[0];
    if (order.status !== 'in_progress') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only in-progress production orders can be completed' });
    }

    const outputRes = await client.query(
      `SELECT pack_size, quantity
       FROM production_output
       WHERE production_order_id = $1
       ORDER BY id ASC`,
      [req.params.id]
    );
    if (outputRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Cannot complete order without output entries' });
    }

    const unitCost = await estimateUnitCost(
      client,
      order.finished_product_id,
      order.bom_version,
      Number(order.planned_quantity)
    );

    for (const row of outputRes.rows) {
      if (Number(row.quantity) <= 0) continue;
      const batchNo = `FG-${order.order_number}-${String(row.pack_size).replace(/\s+/g, '')}-${Date.now()}`;
      await client.query(
        `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price, expiry_date)
         VALUES ($1, $2, 'finished_goods', $3, $4, NULL)`,
        [order.finished_product_id, batchNo, row.quantity, unitCost]
      );
    }

    const updateRes = await client.query(
      `UPDATE production_orders
       SET status = 'complete',
           completed_date = CURRENT_DATE,
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, order_number, status, completed_date`,
      [req.params.id]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: 'Production order completed and FG stock updated', productionOrder: updateRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function listStockTransfers(req, res, next) {
  try {
    const { status } = req.query;
    const params = [];
    const where = [];
    if (status) {
      params.push(status);
      where.push(`st.status = $${params.length}`);
    }
    const { rows } = await pool.query(
      `SELECT st.id, st.transfer_number, st.from_store, st.to_store, st.status, st.notes, st.created_at
       FROM stock_transfers st
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY st.created_at DESC`,
      params
    );
    return res.json({ success: true, stockTransfers: rows });
  } catch (err) {
    next(err);
  }
}

async function getStockTransfer(req, res, next) {
  try {
    const transferRes = await pool.query(
      `SELECT st.*
       FROM stock_transfers st
       WHERE st.id = $1`,
      [req.params.id]
    );
    if (transferRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Stock transfer not found' });
    }
    const itemsRes = await pool.query(
      `SELECT sti.id, sti.product_id, p.name AS product_name, sti.batch_id, sb.batch_no, sti.quantity
       FROM stock_transfer_items sti
       JOIN products p ON p.id = sti.product_id
       JOIN stock_batches sb ON sb.id = sti.batch_id
       WHERE sti.transfer_id = $1
       ORDER BY sti.id ASC`,
      [req.params.id]
    );
    return res.json({ success: true, stockTransfer: transferRes.rows[0], items: itemsRes.rows });
  } catch (err) {
    next(err);
  }
}

async function validateAndInsertTransferItems(client, transferId, items, fromStore) {
  for (const item of items) {
    const batchCheck = await client.query(
      `SELECT id, product_id, qty_available, store_type
       FROM stock_batches
       WHERE id = $1
       FOR UPDATE`,
      [item.batchId]
    );
    if (batchCheck.rows.length === 0) {
      const e = new Error(`Batch ${item.batchId} not found`);
      e.statusCode = 400;
      throw e;
    }
    const batch = batchCheck.rows[0];
    if (batch.store_type !== fromStore) {
      const e = new Error(`Batch ${item.batchId} is not in ${fromStore.replace(/_/g, ' ')} store`);
      e.statusCode = 400;
      throw e;
    }
    if (Number(batch.product_id) !== Number(item.productId)) {
      const e = new Error(`Batch ${item.batchId} product mismatch`);
      e.statusCode = 400;
      throw e;
    }
    if (Number(batch.qty_available) < Number(item.quantity)) {
      const e = new Error(`Insufficient qty in batch ${item.batchId}`);
      e.statusCode = 400;
      throw e;
    }

    await client.query(
      `INSERT INTO stock_transfer_items (transfer_id, product_id, batch_id, quantity)
       VALUES ($1, $2, $3, $4)`,
      [transferId, item.productId, item.batchId, item.quantity]
    );
  }
}

async function createStockTransfer(req, res, next) {
  const client = await pool.connect();
  try {
    const { notes, items, fromStore, toStore } = req.body;
    if (fromStore === toStore) {
      return res.status(400).json({ success: false, message: 'From store and to store cannot be the same' });
    }
    await client.query('BEGIN');
    const transferNumber = await nextStnNumber(client);

    const transferRes = await client.query(
      `INSERT INTO stock_transfers (transfer_number, from_store, to_store, status, notes, created_by)
       VALUES ($1, $2, $3, 'draft', $4, $5)
       RETURNING id, transfer_number, status, from_store, to_store, created_at`,
      [transferNumber, fromStore, toStore, notes || null, req.user.id]
    );
    const transfer = transferRes.rows[0];

    await validateAndInsertTransferItems(client, transfer.id, items, fromStore);

    await client.query('COMMIT');
    return res.status(201).json({ success: true, message: 'Stock transfer note created', stockTransfer: transfer });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function updateStockTransfer(req, res, next) {
  const client = await pool.connect();
  try {
    const id = parseInt(req.params.id, 10);
    const { notes, items, fromStore, toStore } = req.body;
    if (fromStore === toStore) {
      return res.status(400).json({ success: false, message: 'From store and to store cannot be the same' });
    }

    await client.query('BEGIN');
    const transferRes = await client.query(
      `SELECT id, status, transfer_number FROM stock_transfers WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (!transferRes.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Stock transfer not found' });
    }
    if (transferRes.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only pending stock transfers can be edited' });
    }

    await client.query(
      `UPDATE stock_transfers
       SET from_store = $2, to_store = $3, notes = $4, updated_at = NOW()
       WHERE id = $1`,
      [id, fromStore, toStore, notes || null]
    );
    await client.query(`DELETE FROM stock_transfer_items WHERE transfer_id = $1`, [id]);
    await validateAndInsertTransferItems(client, id, items, fromStore);

    await client.query('COMMIT');

    const { rows } = await pool.query(
      `SELECT id, transfer_number, from_store, to_store, status, notes, created_at
       FROM stock_transfers WHERE id = $1`,
      [id]
    );
    return res.json({ success: true, message: 'Stock transfer updated', stockTransfer: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function approveStockTransfer(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const transferRes = await client.query(
      `SELECT id, status, to_store
       FROM stock_transfers
       WHERE id = $1
       FOR UPDATE`,
      [req.params.id]
    );
    if (transferRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Stock transfer not found' });
    }
    if (transferRes.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft stock transfers can be approved' });
    }

    const itemsRes = await client.query(
      `SELECT id, product_id, batch_id, quantity
       FROM stock_transfer_items
       WHERE transfer_id = $1
       ORDER BY id ASC`,
      [req.params.id]
    );
    if (itemsRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Transfer has no items' });
    }

    for (const item of itemsRes.rows) {
      const sourceBatchRes = await client.query(
        `SELECT id, batch_no, qty_available, cost_price
         FROM stock_batches
         WHERE id = $1
         FOR UPDATE`,
        [item.batch_id]
      );
      if (sourceBatchRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: `Source batch ${item.batch_id} not found` });
      }
      const src = sourceBatchRes.rows[0];
      if (Number(src.qty_available) < Number(item.quantity)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: `Insufficient stock in batch ${src.batch_no}` });
      }

      await client.query(
        `UPDATE stock_batches
         SET qty_available = qty_available - $2,
             updated_at = NOW()
         WHERE id = $1`,
        [item.batch_id, item.quantity]
      );

      const toStore = transferRes.rows[0].to_store;
      const storeAbbr = { raw_material: 'RM', finished_goods: 'FG', marketing: 'MKT' };
      const pfx = storeAbbr[toStore] || 'XFER';
      await client.query(
        `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price, expiry_date)
         VALUES ($1, $2, $3, $4, $5, NULL)`,
        [item.product_id, `${pfx}-${src.batch_no}-${Date.now()}`, toStore, item.quantity, src.cost_price]
      );
    }

    await client.query(
      `UPDATE stock_transfers
       SET status = 'approved',
           approved_by = $2,
           approved_at = NOW(),
           updated_at = NOW()
       WHERE id = $1`,
      [req.params.id, req.user.id]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: 'Stock transfer approved and moved to marketing store' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

module.exports = {
  listBom,
  createBomVersion,
  listProductionOrders,
  getProductionOrder,
  createProductionOrder,
  transitionProductionOrder,
  listMins,
  getMin,
  createMin,
  approveMin,
  saveProductionOutput,
  completeProductionOrder,
  listStockTransfers,
  getStockTransfer,
  createStockTransfer,
  updateStockTransfer,
  approveStockTransfer,
};
