const pool = require('../config/db');
const creditService = require('../services/customerCredit.service');
const { logActivity } = require('../utils/activityLog');

async function listCustomers(req, res, next) {
  try {
    const { search = '', categoryId, is_active, overdue } = req.query;
    const grace = await creditService.getGraceDays();
    const params = [grace];
    const where = [];

    if (search.trim()) {
      params.push(`%${search.trim()}%`);
      where.push(`(c.name ILIKE $${params.length} OR c.phone ILIKE $${params.length})`);
    }

    if (categoryId) {
      const cid = parseInt(categoryId, 10);
      if (Number.isFinite(cid)) {
        params.push(cid);
        where.push(`c.category_id = $${params.length}`);
      }
    }

    if (is_active === 'true' || is_active === 'false') {
      params.push(is_active === 'true');
      where.push(`c.is_active = $${params.length}`);
    }

    if (req.query.salespersonId) {
      const spId = parseInt(req.query.salespersonId, 10);
      if (Number.isFinite(spId)) {
        params.push(spId);
        where.push(`EXISTS (
          SELECT 1 FROM shops sh
          JOIN sales_routes sr ON sr.id = sh.route_id
          WHERE sh.customer_id = c.id AND sr.assigned_salesperson_id = $${params.length}
        )`);
      }
    }

    if (req.query.routeId) {
      const routeId = parseInt(req.query.routeId, 10);
      if (Number.isFinite(routeId)) {
        params.push(routeId);
        where.push(`EXISTS (
          SELECT 1 FROM shops sh WHERE sh.customer_id = c.id AND sh.route_id = $${params.length}
        )`);
      }
    }

    const overdueSubquery = `EXISTS (
        SELECT 1 FROM customer_invoices ci
        WHERE ci.customer_id = c.id
          AND ci.status = 'open'
          AND ci.balance_due > 0
          AND CURRENT_DATE > ci.due_date + ($1::int * INTERVAL '1 day')
      )`;

    if (overdue === 'true') {
      where.push(overdueSubquery);
    }
    if (overdue === 'false') {
      where.push(`NOT (${overdueSubquery})`);
    }

    const sql = `
      SELECT c.id, c.name, c.address, c.phone, c.email, c.category_id, c.credit_limit, c.is_active,
             c.created_at, c.updated_at,
             cc.name AS category_name, cc.default_discount_percent,
             EXISTS (
               SELECT 1 FROM customer_invoices ci
               WHERE ci.customer_id = c.id
                 AND ci.status = 'open'
                 AND ci.balance_due > 0
                 AND CURRENT_DATE > ci.due_date + ($1::int * INTERVAL '1 day')
             ) AS is_overdue
      FROM customers c
      JOIN customer_categories cc ON cc.id = c.category_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY c.name ASC
    `;

    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, customers: rows });
  } catch (err) {
    next(err);
  }
}

async function getCustomer(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT c.id, c.name, c.address, c.phone, c.category_id, c.credit_limit, c.is_active,
              c.created_at, c.updated_at,
              cc.name AS category_name, cc.default_discount_percent
       FROM customers c
       JOIN customer_categories cc ON cc.id = c.category_id
       WHERE c.id = $1`,
      [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }
    const customer = rows[0];
    const creditSummary = await creditService.getCreditSummary(id);
    return res.json({ success: true, customer, credit: creditSummary });
  } catch (err) {
    next(err);
  }
}

async function getCreditSummary(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const summary = await creditService.getCreditSummary(id);
    if (!summary) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }
    return res.json({ success: true, credit: summary });
  } catch (err) {
    next(err);
  }
}

async function createCustomer(req, res, next) {
  try {
    const { name, address, phone, email, categoryId, creditLimit } = req.body;
    const { rows } = await pool.query(
      `INSERT INTO customers (name, address, phone, email, category_id, credit_limit)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, 0))
       RETURNING id, name, address, phone, email, category_id, credit_limit, is_active, created_at, updated_at`,
      [name.trim(), address || null, phone || null, email || null, categoryId, creditLimit]
    );
    return res.status(201).json({ success: true, message: 'Customer created', customer: rows[0] });
  } catch (err) {
    if (err.code === '23503') {
      return res.status(422).json({ success: false, message: 'Invalid category' });
    }
    next(err);
  }
}

async function updateCustomer(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows: existing } = await pool.query(
      `SELECT credit_limit FROM customers WHERE id = $1`,
      [id]
    );
    if (existing.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }

    const oldLimit = parseFloat(existing[0].credit_limit);
    const { name, address, phone, email, categoryId, creditLimit, isActive } = req.body;

    if (creditLimit !== undefined && creditLimit !== null) {
      const newLimit = parseFloat(creditLimit);
      if (newLimit > oldLimit && req.user.role !== 'admin') {
        return res.status(403).json({
          success: false,
          message: 'Only an administrator can increase the credit limit',
        });
      }
    }

    const { rows } = await pool.query(
      `UPDATE customers
       SET name = COALESCE($2, name),
           address = COALESCE($3, address),
           phone = COALESCE($4, phone),
           email = COALESCE($5, email),
           category_id = COALESCE($6, category_id),
           credit_limit = COALESCE($7, credit_limit),
           is_active = COALESCE($8, is_active),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, address, phone, email, category_id, credit_limit, is_active, created_at, updated_at`,
      [
        id,
        name !== undefined ? (name && String(name).trim()) || null : null,
        address !== undefined ? address : null,
        phone !== undefined ? phone : null,
        email !== undefined ? email || null : null,
        categoryId !== undefined ? categoryId : null,
        creditLimit !== undefined ? creditLimit : null,
        isActive !== undefined ? isActive : null,
      ]
    );

    return res.json({ success: true, message: 'Customer updated', customer: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function deactivateCustomer(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `UPDATE customers SET is_active = FALSE, updated_at = NOW() WHERE id = $1
       RETURNING id, name, is_active`,
      [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }
    return res.json({ success: true, message: 'Customer deactivated', customer: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function grantCreditOverride(req, res, next) {
  const client = await pool.connect();
  let result = null;
  try {
    const customerId = parseInt(req.params.id, 10);
    const { reason } = req.body;

    const { rows: cust } = await client.query(`SELECT id FROM customers WHERE id = $1`, [customerId]);
    if (cust.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }

    const today = new Date();
    const y = today.getFullYear();
    const m = String(today.getMonth() + 1).padStart(2, '0');
    const d = String(today.getDate()).padStart(2, '0');
    const validOn = `${y}-${m}-${d}`;

    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO credit_overrides (customer_id, admin_user_id, reason, valid_on)
       VALUES ($1, $2, $3, $4::date)
       ON CONFLICT (customer_id, valid_on) DO UPDATE
       SET reason = EXCLUDED.reason, admin_user_id = EXCLUDED.admin_user_id, created_at = NOW()
       RETURNING id, customer_id, admin_user_id, reason, valid_on, created_at`,
      [customerId, req.user.id, reason.trim(), validOn]
    );

    await logActivity(
      {
        userId: req.user.id,
        action: 'credit_override_granted',
        entityType: 'customer',
        entityId: customerId,
        details: { reason: reason.trim(), valid_on: validOn, override_id: rows[0].id },
      },
      client
    );

    await client.query('COMMIT');
    result = rows[0];
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
    client.release();
    return next(err);
  }
  client.release();
  return res.status(201).json({
    success: true,
    message: 'Credit override granted for today',
    override: result,
  });
}

async function listCustomerActivity(req, res, next) {
  try {
    const customerId = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT id, user_id, action, entity_type, entity_id, details, created_at
       FROM activity_log
       WHERE entity_type = 'customer' AND entity_id = $1
       ORDER BY created_at DESC
       LIMIT 100`,
      [customerId]
    );
    return res.json({ success: true, activity: rows });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listCustomers,
  getCustomer,
  getCreditSummary,
  createCustomer,
  updateCustomer,
  deactivateCustomer,
  grantCreditOverride,
  listCustomerActivity,
};
