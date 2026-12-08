const pool = require('../config/db');
const { toIsoDateOnly } = require('../services/openingStockBulk.service');

async function listGrn(req, res, next) {
  try {
    const { status, supplierId } = req.query;
    const params = [];
    const where = [];

    if (status) {
      params.push(status);
      where.push(`g.status = $${params.length}`);
    }
    if (supplierId) {
      params.push(Number(supplierId));
      where.push(`po.supplier_id = $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT g.id, g.grn_number, g.po_id, g.status, g.received_date, g.created_at,
              po.po_number, po.supplier_id, s.name AS supplier_name,
              COUNT(gi.id)::int AS item_count,
              SUM(gi.qty_received) AS total_qty
       FROM grn g
       JOIN purchase_orders po ON po.id = g.po_id
       JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN grn_items gi ON gi.grn_id = g.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       GROUP BY g.id, po.po_number, po.supplier_id, s.name
       ORDER BY g.created_at DESC`,
      params
    );

    return res.json({ success: true, grns: rows });
  } catch (err) {
    next(err);
  }
}

async function getGrn(req, res, next) {
  try {
    const headerRes = await pool.query(
      `SELECT g.*, po.po_number, po.supplier_id, s.name AS supplier_name
       FROM grn g
       JOIN purchase_orders po ON po.id = g.po_id
       JOIN suppliers s ON s.id = po.supplier_id
       WHERE g.id = $1`,
      [req.params.id]
    );

    if (headerRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'GRN not found' });
    }

    const itemsRes = await pool.query(
      `SELECT gi.id, gi.product_id, p.name AS product_name, p.unit, gi.batch_no,
              gi.qty_received, gi.qty_damaged, gi.cost_price, gi.expiry_date,
              GREATEST(gi.qty_received - gi.qty_damaged, 0) AS qty_usable
       FROM grn_items gi
       JOIN products p ON p.id = gi.product_id
       WHERE gi.grn_id = $1
       ORDER BY gi.id ASC`,
      [req.params.id]
    );

    const shortRes = await pool.query(
      `SELECT poi.product_id, p.name AS product_name, poi.quantity AS po_qty,
              COALESCE(SUM(gi.qty_received), 0) AS total_received,
              GREATEST(poi.quantity - COALESCE(SUM(gi.qty_received), 0), 0) AS short_received
       FROM purchase_order_items poi
       JOIN products p ON p.id = poi.product_id
       JOIN grn g ON g.po_id = poi.po_id
       LEFT JOIN grn_items gi ON gi.grn_id = g.id AND gi.product_id = poi.product_id
       WHERE g.id = $1
       GROUP BY poi.product_id, p.name, poi.quantity
       ORDER BY p.name`,
      [req.params.id]
    );

    const historyRes = await pool.query(
      `SELECT from_status, to_status, changed_by, changed_at
       FROM grn_status_history
       WHERE grn_id = $1
       ORDER BY changed_at DESC`,
      [req.params.id]
    );

    return res.json({
      success: true,
      grn: headerRes.rows[0],
      items: itemsRes.rows,
      shortReceived: shortRes.rows,
      history: historyRes.rows,
    });
  } catch (err) {
    next(err);
  }
}

async function createGrn(req, res, next) {
  const client = await pool.connect();
  try {
    const { poId, receivedDate, notes, items } = req.body;
    await client.query('BEGIN');

    const poRes = await client.query('SELECT id, status FROM purchase_orders WHERE id = $1', [poId]);
    if (poRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Purchase order not found' });
    }
    if (poRes.rows[0].status !== 'approved') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'GRN can only be created for approved purchase orders' });
    }

    const grnNumber = `GRN-${Date.now()}`;
    const grnRes = await client.query(
      `INSERT INTO grn (grn_number, po_id, status, received_date, notes, created_by)
       VALUES ($1, $2, 'draft', $3, $4, $5)
       RETURNING id, grn_number, po_id, status, received_date, created_at`,
      [grnNumber, poId, receivedDate, notes || null, req.user.id]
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
      [grn.id, null, 'draft', req.user.id]
    );

    await client.query('COMMIT');
    return res.status(201).json({ success: true, message: 'GRN created', grn });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function approveGrn(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const grnRes = await client.query('SELECT id, status FROM grn WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (grnRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'GRN not found' });
    }
    if (grnRes.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft GRN can be approved' });
    }

    const itemsRes = await client.query(
      `SELECT id, product_id, batch_no, qty_received, qty_damaged, cost_price, expiry_date
       FROM grn_items
       WHERE grn_id = $1
       ORDER BY id ASC`,
      [req.params.id]
    );

    for (const item of itemsRes.rows) {
      if (Number(item.qty_damaged) > Number(item.qty_received)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Damaged quantity cannot exceed received quantity' });
      }

      const usableQty = Number(item.qty_received) - Number(item.qty_damaged);
      if (usableQty <= 0) continue;

      const batchNo = item.batch_no || `AUTO-${item.id}`;
      await client.query(
        `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price, expiry_date, grn_item_id)
         VALUES ($1, $2, 'raw_material', $3, $4, $5, $6)`,
        [item.product_id, batchNo, usableQty, item.cost_price, item.expiry_date, item.id]
      );
    }

    await client.query(
      `UPDATE grn
       SET status = 'approved', approved_by = $2, approved_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [req.params.id, req.user.id]
    );

    await client.query(
      `INSERT INTO grn_status_history (grn_id, from_status, to_status, changed_by)
       VALUES ($1, $2, $3, $4)`,
      [req.params.id, 'draft', 'approved', req.user.id]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: 'GRN approved and stock updated' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function getGrnStockBatches(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT sb.id, sb.batch_no, sb.qty_available, sb.cost_price, sb.expiry_date,
              sb.product_id, p.name AS product_name, p.unit
       FROM stock_batches sb
       JOIN grn_items gi ON gi.id = sb.grn_item_id
       JOIN products p ON p.id = sb.product_id
       WHERE gi.grn_id = $1 AND sb.qty_available > 0
       ORDER BY p.name ASC`,
      [req.params.id]
    );
    return res.json({ success: true, batches: rows });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listGrn,
  getGrn,
  createGrn,
  approveGrn,
  getGrnStockBatches,
};
