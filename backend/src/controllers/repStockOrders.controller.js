const pool = require('../config/db');

const LK = 'Asia/Colombo';
function todayLK() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: LK }); // YYYY-MM-DD
}
function tomorrowLK() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString('sv-SE', { timeZone: LK });
}

// GET /api/rep-stock-orders/marketing-stock
// Returns current marketing store qty keyed by product_id (reps need this to see availability)
async function getMarketingStock(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT product_id, COALESCE(SUM(qty_available), 0)::numeric AS qty
         FROM stock_batches
        WHERE store_type = 'marketing' AND qty_available > 0
        GROUP BY product_id`
    );
    const stock = {};
    rows.forEach(r => { stock[r.product_id] = parseFloat(r.qty); });
    return res.json({ success: true, stock });
  } catch (err) { next(err); }
}

// GET /api/rep-stock-orders
// Rep: own orders only. Admin/accountant: all (optional ?userId=, ?date=, ?status=)
async function listOrders(req, res, next) {
  try {
    const { user } = req;
    const isRep = user.role === 'sales_rep' || user.role === 'agent';

    const params = [];
    const conds  = [];

    if (isRep) {
      params.push(user.id);
      conds.push(`rso.rep_user_id = $${params.length}`);
    } else {
      if (req.query.userId) {
        params.push(parseInt(req.query.userId, 10));
        conds.push(`rso.rep_user_id = $${params.length}`);
      }
    }

    if (req.query.date) {
      params.push(req.query.date);
      conds.push(`rso.request_date = $${params.length}::date`);
    }

    if (req.query.status) {
      params.push(req.query.status);
      conds.push(`rso.status = $${params.length}`);
    }

    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `SELECT rso.id, rso.rep_user_id, rso.request_date, rso.delivery_date,
              rso.notes, rso.status, rso.created_at,
              u.full_name AS rep_name, u.username AS rep_username,
              sp.rep_number,
              (
                SELECT json_agg(json_build_object(
                  'id', rsoi.id,
                  'product_id', rsoi.product_id,
                  'product_name', p.name,
                  'sku', p.sku,
                  'quantity', rsoi.quantity
                ) ORDER BY p.name)
                FROM rep_stock_order_items rsoi
                JOIN products p ON p.id = rsoi.product_id
                WHERE rsoi.order_id = rso.id
              ) AS items
         FROM rep_stock_orders rso
         JOIN users u ON u.id = rso.rep_user_id
         LEFT JOIN salespersons sp ON sp.user_id = rso.rep_user_id
         ${where}
         ORDER BY rso.request_date DESC, rso.created_at DESC
         LIMIT 200`,
      params
    );

    return res.json({ success: true, orders: rows });
  } catch (err) { next(err); }
}

// GET /api/rep-stock-orders/:id
async function getOrder(req, res, next) {
  try {
    const { user } = req;
    const id = parseInt(req.params.id, 10);

    const { rows } = await pool.query(
      `SELECT rso.id, rso.rep_user_id, rso.request_date, rso.delivery_date,
              rso.notes, rso.status, rso.created_at,
              u.full_name AS rep_name, u.username AS rep_username,
              sp.rep_number
         FROM rep_stock_orders rso
         JOIN users u ON u.id = rso.rep_user_id
         LEFT JOIN salespersons sp ON sp.user_id = rso.rep_user_id
        WHERE rso.id = $1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Order not found' });

    const order = rows[0];
    const isRep = user.role === 'sales_rep' || user.role === 'agent';
    if (isRep && order.rep_user_id !== user.id) {
      return res.status(403).json({ success: false, message: 'Forbidden' });
    }

    const { rows: items } = await pool.query(
      `SELECT rsoi.id, rsoi.product_id, rsoi.quantity,
              p.name AS product_name, p.sku
         FROM rep_stock_order_items rsoi
         JOIN products p ON p.id = rsoi.product_id
        WHERE rsoi.order_id = $1
        ORDER BY p.name`,
      [id]
    );
    order.items = items;

    return res.json({ success: true, order });
  } catch (err) { next(err); }
}

// POST /api/rep-stock-orders
// Creates (or replaces) the rep's order for today.
// Body: { items: [{ productId, quantity }], notes?, deliveryDate? }
async function createOrder(req, res, next) {
  const client = await pool.connect();
  try {
    const { user } = req;
    const { items, notes, deliveryDate } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one item is required' });
    }
    const validItems = items
      .map(i => ({ productId: parseInt(i.productId, 10), quantity: parseFloat(i.quantity) }))
      .filter(i => Number.isFinite(i.productId) && i.quantity > 0);

    if (!validItems.length) {
      return res.status(400).json({ success: false, message: 'All items must have quantity > 0' });
    }

    const today    = todayLK();
    const tomorrow = deliveryDate || tomorrowLK();

    await client.query('BEGIN');

    // Delete existing pending order for today (upsert behaviour)
    await client.query(
      `DELETE FROM rep_stock_orders
        WHERE rep_user_id = $1 AND request_date = $2::date AND status = 'pending'`,
      [user.id, today]
    );

    const { rows: [order] } = await client.query(
      `INSERT INTO rep_stock_orders (rep_user_id, request_date, delivery_date, notes)
       VALUES ($1, $2::date, $3::date, $4)
       RETURNING id, rep_user_id, request_date, delivery_date, notes, status, created_at`,
      [user.id, today, tomorrow, notes?.trim() || null]
    );

    for (const item of validItems) {
      await client.query(
        `INSERT INTO rep_stock_order_items (order_id, product_id, quantity)
         VALUES ($1, $2, $3)`,
        [order.id, item.productId, item.quantity]
      );
    }

    await client.query('COMMIT');

    // Fetch items back for response
    const { rows: itemRows } = await pool.query(
      `SELECT rsoi.id, rsoi.product_id, rsoi.quantity,
              p.name AS product_name, p.sku
         FROM rep_stock_order_items rsoi
         JOIN products p ON p.id = rsoi.product_id
        WHERE rsoi.order_id = $1
        ORDER BY p.name`,
      [order.id]
    );
    order.items = itemRows;

    return res.status(201).json({ success: true, order });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

// PATCH /api/rep-stock-orders/:id/status
// Admin/warehouse: update status (acknowledged / loaded)
async function updateOrderStatus(req, res, next) {
  try {
    const id     = parseInt(req.params.id, 10);
    const status = req.body.status;
    if (!['acknowledged', 'loaded', 'pending'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status' });
    }
    const { rows } = await pool.query(
      `UPDATE rep_stock_orders SET status = $1, updated_at = NOW()
        WHERE id = $2 RETURNING id, status`,
      [status, id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Order not found' });
    return res.json({ success: true, order: rows[0] });
  } catch (err) { next(err); }
}

module.exports = { getMarketingStock, listOrders, getOrder, createOrder, updateOrderStatus };
