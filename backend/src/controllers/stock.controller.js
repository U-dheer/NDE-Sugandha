const pool = require('../config/db');
const { insertOpeningStockBatches } = require('../services/openingStockBulk.service');
const { deductStockFIFO } = require('../services/stockFifo.service');
const { getAlertsSnapshot } = require('../services/stockAlerts.service');
const { buildExcel } = require('../utils/excelBuilder');


async function listStockBatches(req, res, next) {
  try {
    const { productId, category, storeType, expiryWithinDays, salespersonId } = req.query;
    const params = [];
    const where = ['sb.qty_available > 0'];

    if (productId) {
      params.push(Number(productId));
      where.push(`sb.product_id = $${params.length}`);
    }
    if (category) {
      params.push(category);
      where.push(`p.category = $${params.length}`);
    }
    if (storeType) {
      params.push(storeType);
      where.push(`sb.store_type = $${params.length}`);
    }

    // Reps always see only their own van stock
    const role = req.user.role;
    if (role === 'sales_rep' || role === 'agent') {
      const { rows: spRows } = await pool.query(
        `SELECT id FROM salespersons WHERE user_id = $1 AND is_active = TRUE LIMIT 1`,
        [req.user.id]
      );
      const spId = spRows[0]?.id ?? null;
      if (spId) {
        params.push(spId);
        where.push(`sb.salesperson_id = $${params.length}`);
      } else {
        return res.json({ success: true, batches: [] });
      }
    } else if (salespersonId) {
      params.push(Number(salespersonId));
      where.push(`sb.salesperson_id = $${params.length}`);
    }
    if (expiryWithinDays) {
      params.push(Number(expiryWithinDays));
      where.push(`sb.expiry_date IS NOT NULL AND sb.expiry_date <= CURRENT_DATE + ($${params.length} * INTERVAL '1 day')`);
    }

    const { rows } = await pool.query(
      `SELECT sb.id, sb.product_id, p.name AS product_name, p.sku, p.category, p.unit,
              p.reorder_level, p.retail_price,
              sb.batch_no, sb.store_type, sb.qty_available, sb.cost_price,
              sb.expiry_date, sb.salesperson_id, sb.created_at,
              u.full_name AS salesperson_name, sp.kind AS salesperson_kind
       FROM stock_batches sb
       JOIN products p ON p.id = sb.product_id
       LEFT JOIN salespersons sp ON sp.id = sb.salesperson_id
       LEFT JOIN users u ON u.id = sp.user_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.name ASC, sb.created_at ASC`,
      params
    );
    return res.json({ success: true, batches: rows });
  } catch (err) {
    next(err);
  }
}

async function createManualBatch(req, res, next) {
  try {
    const { productId, batchNo, storeType, qtyAvailable, costPrice, expiryDate, salespersonId } = req.body;
    const pRes = await pool.query('SELECT id FROM products WHERE id = $1', [productId]);
    if (pRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }
    const batchNumber = batchNo?.trim() || `OB-${Date.now()}`;
    const spId = salespersonId ? Number(salespersonId) : null;
    const { rows } = await pool.query(
      `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price, expiry_date, salesperson_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, product_id, batch_no, store_type, qty_available, cost_price, expiry_date, salesperson_id, created_at`,
      [productId, batchNumber, storeType, qtyAvailable, costPrice, expiryDate || null, spId]
    );
    return res.status(201).json({ success: true, message: 'Stock batch created', batch: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function createManualBatchBulk(req, res, next) {
  const client = await pool.connect();
  try {
    const { storeType, notes, jobNo, items } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'items array is required and must not be empty' });
    }

    await client.query('BEGIN');
    let created;
    try {
      created = await insertOpeningStockBatches(client, { storeType, items });
    } catch (e) {
      await client.query('ROLLBACK');
      if (e.statusCode === 404) {
        return res.status(404).json({ success: false, message: e.message });
      }
      throw e;
    }

    await client.query(
      `INSERT INTO activity_log (action, entity_type, entity_id, user_id, details)
       VALUES ('opening_stock_bulk', 'stock_batch', $1, $2, $3)`,
      [created[0]?.id, req.user.id, JSON.stringify({ storeType, notes: notes || null, jobNo: jobNo || null, count: created.length })]
    );

    await client.query('COMMIT');
    return res.status(201).json({ success: true, message: `${created.length} stock batch${created.length !== 1 ? 'es' : ''} created`, batches: created });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function deductFifo(req, res, next) {
  const client = await pool.connect();
  try {
    const { productId, qtyNeeded, storeType } = req.body;
    await client.query('BEGIN');
    const result = await deductStockFIFO({ productId, qtyNeeded, storeType, client });
    await client.query('COMMIT');
    return res.json({ success: true, message: 'FIFO deduction completed', result });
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

async function createStockAdjustment(req, res, next) {
  const client = await pool.connect();
  try {
    const { productId, batchId, adjustmentType, quantity, reason } = req.body;
    await client.query('BEGIN');

    if (batchId) {
      const batchRes = await client.query(
        `SELECT id, qty_available
         FROM stock_batches
         WHERE id = $1
         FOR UPDATE`,
        [batchId]
      );
      if (batchRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Stock batch not found' });
      }

      if (adjustmentType === 'correction') {
        await client.query(
          `UPDATE stock_batches
           SET qty_available = qty_available + $2,
               updated_at = NOW()
           WHERE id = $1`,
          [batchId, quantity]
        );
      } else {
        if (Number(batchRes.rows[0].qty_available) < Number(quantity)) {
          await client.query('ROLLBACK');
          return res.status(400).json({ success: false, message: 'Adjustment quantity exceeds available stock' });
        }
        await client.query(
          `UPDATE stock_batches
           SET qty_available = qty_available - $2,
               updated_at = NOW()
           WHERE id = $1`,
          [batchId, quantity]
        );
      }
    }

    const insertRes = await client.query(
      `INSERT INTO stock_adjustments (product_id, batch_id, adjustment_type, quantity, reason, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, product_id, batch_id, adjustment_type, quantity, reason, created_by, created_at`,
      [productId, batchId || null, adjustmentType, quantity, reason.trim(), req.user.id]
    );

    await client.query('COMMIT');
    return res.status(201).json({
      success: true,
      message: 'Stock adjustment recorded',
      adjustment: insertRes.rows[0],
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function listStockAdjustments(req, res, next) {
  try {
    const { productId, adjustmentType } = req.query;
    const params = [];
    const where = [];
    if (productId) {
      params.push(Number(productId));
      where.push(`sa.product_id = $${params.length}`);
    }
    if (adjustmentType) {
      params.push(adjustmentType);
      where.push(`sa.adjustment_type = $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT sa.id, sa.product_id, p.name AS product_name, sa.batch_id, sb.batch_no,
              sb.store_type, sb.salesperson_id,
              u.full_name AS salesperson_name,
              sa.adjustment_type, sa.quantity, sa.reason, sa.created_by, sa.created_at
       FROM stock_adjustments sa
       JOIN products p ON p.id = sa.product_id
       LEFT JOIN stock_batches sb ON sb.id = sa.batch_id
       LEFT JOIN salespersons sp ON sp.id = sb.salesperson_id
       LEFT JOIN users u ON u.id = sp.user_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY sa.created_at DESC`,
      params
    );
    return res.json({ success: true, adjustments: rows });
  } catch (err) {
    next(err);
  }
}

async function getLowStockAlerts(req, res, next) {
  try {
    const snapshot = await getAlertsSnapshot(req.query.refresh === 'true');
    return res.json({ success: true, updatedAt: snapshot.updatedAt, lowStock: snapshot.lowStock });
  } catch (err) {
    next(err);
  }
}

async function getExpiryAlerts(req, res, next) {
  try {
    const snapshot = await getAlertsSnapshot(req.query.refresh === 'true');
    return res.json({ success: true, updatedAt: snapshot.updatedAt, expiry: snapshot.expiry });
  } catch (err) {
    next(err);
  }
}

async function reportBalance(req, res, next) {
  try {
    const { category, storeType, startDate, endDate } = req.query;
    const params = [];
    const where = ['sb.qty_available > 0'];
    if (category) {
      params.push(category);
      where.push(`p.category = $${params.length}`);
    }
    if (storeType) {
      params.push(storeType);
      where.push(`sb.store_type = $${params.length}`);
    }
    if (startDate) {
      params.push(startDate);
      where.push(`sb.created_at::date >= $${params.length}`);
    }
    if (endDate) {
      params.push(endDate);
      where.push(`sb.created_at::date <= $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT p.id AS product_id, p.name AS product_name, p.category, p.unit,
              p.image, sb.store_type, sb.id AS stock_batch_id, sb.batch_no,
              sb.qty_available, sb.cost_price,
              ROUND((sb.qty_available * sb.cost_price)::numeric, 2) AS batch_value,
              sb.expiry_date, sb.created_at
       FROM stock_batches sb
       JOIN products p ON p.id = sb.product_id
       WHERE ${where.join(' AND ')}
       ORDER BY p.name ASC, sb.store_type ASC, sb.created_at ASC`,
      params
    );
    return res.json({ success: true, report: rows });
  } catch (err) {
    next(err);
  }
}

async function reportAging(req, res, next) {
  try {
    const { category, storeType, startDate, endDate } = req.query;
    const params = [];
    const where = ['sb.qty_available > 0'];
    if (category) {
      params.push(category);
      where.push(`p.category = $${params.length}`);
    }
    if (storeType) {
      params.push(storeType);
      where.push(`sb.store_type = $${params.length}`);
    }
    if (startDate) {
      params.push(startDate);
      where.push(`sb.created_at::date >= $${params.length}`);
    }
    if (endDate) {
      params.push(endDate);
      where.push(`sb.created_at::date <= $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT p.id AS product_id, p.name AS product_name, p.category, p.unit,
              p.image, sb.id AS stock_batch_id, sb.batch_no, sb.store_type,
              sb.qty_available, sb.cost_price,
              ROUND((sb.qty_available * sb.cost_price)::numeric, 2) AS batch_value,
              sb.created_at::date AS batch_date, sb.expiry_date,
              (CURRENT_DATE - sb.created_at::date) AS age_days
       FROM stock_batches sb
       JOIN products p ON p.id = sb.product_id
       WHERE ${where.join(' AND ')}
       ORDER BY age_days DESC, p.name ASC`,
      params
    );
    return res.json({ success: true, report: rows });
  } catch (err) {
    next(err);
  }
}

async function exportBalanceXlsx(req, res, next) {
  try {
    const fakeRes = { json(payload) { this.payload = payload; } };
    await reportBalance(req, fakeRes, next);
    if (!fakeRes.payload?.report) return;

    const buf = await buildExcel({
      reportTitle: 'Stock Balance Report',
      sheetName:   'Balance',
      columns:     ['Product Name', 'Category', 'Unit', 'Store Type', 'Batch No', 'Qty Available', 'Cost Price (Rs.)', 'Batch Value (Rs.)', 'Expiry Date', 'Batch Created'],
      keys:        ['product_name', 'category', 'unit', 'store_type', 'batch_no', 'qty_available', 'cost_price', 'batch_value', 'expiry_date', 'created_at'],
      rows:        fakeRes.payload.report,
      numberCols:  ['qty_available', 'cost_price', 'batch_value'],
      dateCols:    ['expiry_date', 'created_at'],
      colWidths:   { 0: 28, 1: 16, 2: 8, 3: 16, 4: 14, 5: 14, 6: 16, 7: 18, 8: 14, 9: 18 },
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="stock-balance-report.xlsx"');
    return res.status(200).send(buf);
  } catch (err) {
    next(err);
  }
}

async function exportAgingXlsx(req, res, next) {
  try {
    const fakeRes = { json(payload) { this.payload = payload; } };
    await reportAging(req, fakeRes, next);
    if (!fakeRes.payload?.report) return;

    const buf = await buildExcel({
      reportTitle: 'Stock Aging Report',
      sheetName:   'Aging',
      columns:     ['Product Name', 'Category', 'Unit', 'Store Type', 'Batch No', 'Age (Days)', 'Qty Available', 'Cost Price (Rs.)', 'Batch Value (Rs.)', 'Expiry Date', 'Batch Date'],
      keys:        ['product_name', 'category', 'unit', 'store_type', 'batch_no', 'age_days', 'qty_available', 'cost_price', 'batch_value', 'expiry_date', 'batch_date'],
      rows:        fakeRes.payload.report,
      numberCols:  ['age_days', 'qty_available', 'cost_price', 'batch_value'],
      dateCols:    ['expiry_date', 'batch_date'],
      colWidths:   { 0: 28, 1: 16, 2: 8, 3: 16, 4: 14, 5: 12, 6: 14, 7: 16, 8: 18, 9: 14, 10: 14 },
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="stock-aging-report.xlsx"');
    return res.status(200).send(buf);
  } catch (err) {
    next(err);
  }
}

async function reportLowStock(req, res, next) {
  try {
    const { storeType = 'marketing', category } = req.query;
    const params = [storeType];
    let categoryClause = '';
    if (category) {
      params.push(category);
      categoryClause = `AND p.category = $${params.length}`;
    }
    const { rows } = await pool.query(
      `SELECT p.id AS product_id, p.name AS product_name, p.category, p.unit, p.reorder_level,
              COALESCE(SUM(sb.qty_available), 0) AS total_qty_available,
              (p.reorder_level - COALESCE(SUM(sb.qty_available), 0)) AS shortage
       FROM products p
       LEFT JOIN stock_batches sb
         ON sb.product_id = p.id
        AND sb.store_type = $1
        AND sb.qty_available > 0
       WHERE p.is_active = TRUE AND p.reorder_level > 0
       ${categoryClause}
       GROUP BY p.id, p.name, p.category, p.unit, p.reorder_level
       HAVING COALESCE(SUM(sb.qty_available), 0) < p.reorder_level
       ORDER BY (p.reorder_level - COALESCE(SUM(sb.qty_available), 0)) DESC, p.name ASC`,
      params
    );
    return res.json({ success: true, storeType, report: rows });
  } catch (err) {
    next(err);
  }
}

async function exportLowStockXlsx(req, res, next) {
  try {
    const fakeRes = { json(payload) { this.payload = payload; } };
    await reportLowStock(req, fakeRes, next);
    if (!fakeRes.payload?.report) return;

    const storeLabel = (req.query.storeType || 'marketing').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const buf = await buildExcel({
      reportTitle: `Low Stock Report — ${storeLabel}`,
      sheetName:   'Low Stock',
      columns:     ['Product Name', 'Category', 'Unit', 'Qty Available', 'Reorder Level', 'Shortage'],
      keys:        ['product_name', 'category', 'unit', 'total_qty_available', 'reorder_level', 'shortage'],
      rows:        fakeRes.payload.report,
      numberCols:  ['total_qty_available', 'reorder_level', 'shortage'],
      colWidths:   { 0: 30, 1: 18, 2: 8, 3: 16, 4: 16, 5: 14 },
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="low-stock-report.xlsx"');
    return res.status(200).send(buf);
  } catch (err) {
    next(err);
  }
}

async function deleteBatch(req, res, next) {
  const client = await pool.connect();
  try {
    const batchId = parseInt(req.params.id, 10);
    const { reason } = req.body;
    if (!reason?.trim() || reason.trim().length < 3) {
      return res.status(400).json({ success: false, message: 'A reason of at least 3 characters is required' });
    }

    await client.query('BEGIN');

    const batchRes = await client.query(
      `SELECT id, product_id, batch_no, store_type, qty_available
       FROM stock_batches WHERE id = $1 FOR UPDATE`,
      [batchId]
    );
    if (batchRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Stock batch not found' });
    }
    const batch = batchRes.rows[0];

    if (Number(batch.qty_available) <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Batch is already empty — nothing to delete' });
    }

    // Block if referenced by a pending (draft) STN
    const draftSti = await client.query(
      `SELECT sti.id FROM stock_transfer_items sti
       JOIN stock_transfers st ON st.id = sti.transfer_id
       WHERE sti.batch_id = $1 AND st.status = 'draft' LIMIT 1`,
      [batchId]
    );
    if (draftSti.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Batch is referenced in a pending Stock Transfer Note — cancel or approve that STN first' });
    }

    const adjQty = Number(batch.qty_available);

    // Log audit record BEFORE zeroing (batch row persists, FK stays valid)
    await client.query(
      `INSERT INTO stock_adjustments (product_id, batch_id, adjustment_type, quantity, reason, created_by)
       VALUES ($1, $2, 'loss', $3, $4, $5)`,
      [batch.product_id, batchId, adjQty, `[ADMIN DELETE] ${reason.trim()}`, req.user.id]
    );

    // Zero out the batch — disappears from all qty_available > 0 views
    await client.query(
      `UPDATE stock_batches SET qty_available = 0, updated_at = NOW() WHERE id = $1`,
      [batchId]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: `Batch ${batch.batch_no} deleted and audit log recorded` });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function deleteGroupBatches(req, res, next) {
  const client = await pool.connect();
  try {
    const { batchIds, reason } = req.body;
    if (!reason?.trim() || reason.trim().length < 3) {
      return res.status(400).json({ success: false, message: 'A reason of at least 3 characters is required' });
    }
    if (!Array.isArray(batchIds) || batchIds.length === 0) {
      return res.status(400).json({ success: false, message: 'batchIds array is required' });
    }

    await client.query('BEGIN');

    const { rows: batches } = await client.query(
      `SELECT id, product_id, batch_no, store_type, qty_available
         FROM stock_batches WHERE id = ANY($1::int[]) AND qty_available > 0 FOR UPDATE`,
      [batchIds]
    );
    if (batches.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'No non-empty batches found' });
    }

    // Block if any batch is referenced by a pending STN
    const { rows: stnCheck } = await client.query(
      `SELECT sti.batch_id FROM stock_transfer_items sti
         JOIN stock_transfers st ON st.id = sti.transfer_id
        WHERE sti.batch_id = ANY($1::int[]) AND st.status = 'draft' LIMIT 1`,
      [batches.map(b => b.id)]
    );
    if (stnCheck.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'One or more batches are referenced in a pending Stock Transfer — cancel or approve that STN first' });
    }

    for (const batch of batches) {
      const adjQty = Number(batch.qty_available);
      await client.query(
        `INSERT INTO stock_adjustments (product_id, batch_id, adjustment_type, quantity, reason, created_by)
         VALUES ($1, $2, 'loss', $3, $4, $5)`,
        [batch.product_id, batch.id, adjQty, `[ADMIN DELETE] ${reason.trim()}`, req.user.id]
      );
      await client.query(
        `UPDATE stock_batches SET qty_available = 0, updated_at = NOW() WHERE id = $1`,
        [batch.id]
      );
    }

    await client.query('COMMIT');
    return res.json({ success: true, message: `${batches.length} batch(es) deleted and audit log recorded` });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function updateCostPrice(req, res, next) {
  try {
    const { batchIds, costPrice } = req.body;
    if (!Array.isArray(batchIds) || batchIds.length === 0) {
      return res.status(400).json({ success: false, message: 'batchIds array is required' });
    }
    const cost = parseFloat(costPrice);
    if (!Number.isFinite(cost) || cost < 0) {
      return res.status(400).json({ success: false, message: 'costPrice must be >= 0' });
    }
    const ids = batchIds.map(Number).filter(Number.isFinite);
    const { rowCount } = await pool.query(
      `UPDATE stock_batches SET cost_price = $1, updated_at = NOW() WHERE id = ANY($2::int[])`,
      [cost, ids]
    );
    return res.json({ success: true, updated: rowCount });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listStockBatches,
  createManualBatch,
  createManualBatchBulk,
  deductFifo,
  createStockAdjustment,
  listStockAdjustments,
  getLowStockAlerts,
  getExpiryAlerts,
  reportBalance,
  reportAging,
  exportBalanceXlsx,
  exportAgingXlsx,
  reportLowStock,
  exportLowStockXlsx,
  deleteBatch,
  deleteGroupBatches,
  updateCostPrice,
};
