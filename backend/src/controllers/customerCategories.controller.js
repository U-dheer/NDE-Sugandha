const pool = require('../config/db');

async function listCategories(req, res, next) {
  try {
    const { is_active } = req.query;
    const params = [];
    const where = [];
    if (is_active === 'true' || is_active === 'false') {
      params.push(is_active === 'true');
      where.push(`is_active = $${params.length}`);
    }
    const sql = `
      SELECT id, name, default_discount_percent, credit_limit, is_active, created_at, updated_at
      FROM customer_categories
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY name ASC
    `;
    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, categories: rows });
  } catch (err) {
    next(err);
  }
}

async function getCategory(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, default_discount_percent, credit_limit, is_active, created_at, updated_at
       FROM customer_categories WHERE id = $1`,
      [req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }
    return res.json({ success: true, category: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function createCategory(req, res, next) {
  try {
    const { name, defaultDiscountPercent, creditLimit } = req.body;
    const { rows } = await pool.query(
      `INSERT INTO customer_categories (name, default_discount_percent, credit_limit)
       VALUES ($1, COALESCE($2, 0), COALESCE($3, 0))
       RETURNING id, name, default_discount_percent, credit_limit, is_active, created_at, updated_at`,
      [name.trim(), defaultDiscountPercent, creditLimit]
    );
    return res.status(201).json({ success: true, message: 'Category created', category: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: 'Category name already exists' });
    }
    next(err);
  }
}

async function updateCategory(req, res, next) {
  try {
    const { name, defaultDiscountPercent, creditLimit, isActive } = req.body;

    // Block re-activation — deactivation is one-way
    if (isActive === true) {
      const { rows: cur } = await pool.query(
        `SELECT is_active FROM customer_categories WHERE id = $1`, [req.params.id]
      );
      if (cur.length && cur[0].is_active === false) {
        return res.status(400).json({ success: false, message: 'Cannot reactivate a deactivated category' });
      }
    }

    const { rows } = await pool.query(
      `UPDATE customer_categories
       SET name = COALESCE($2, name),
           default_discount_percent = COALESCE($3, default_discount_percent),
           credit_limit = COALESCE($4, credit_limit),
           is_active = COALESCE($5, is_active),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, default_discount_percent, credit_limit, is_active, created_at, updated_at`,
      [
        req.params.id,
        name !== undefined ? (name && String(name).trim()) || null : null,
        defaultDiscountPercent !== undefined ? defaultDiscountPercent : null,
        creditLimit !== undefined ? creditLimit : null,
        isActive !== undefined ? isActive : null,
      ]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }
    return res.json({ success: true, message: 'Category updated', category: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: 'Category name already exists' });
    }
    next(err);
  }
}

async function deleteCategory(req, res, next) {
  try {
    // Block deactivation if any shops are linked to this category (via customers)
    const { rows: shopCheck } = await pool.query(
      `SELECT COUNT(*) AS cnt
         FROM shops s
         JOIN customers c ON c.id = s.customer_id
        WHERE c.category_id = $1 AND s.is_active = TRUE`,
      [req.params.id]
    );
    if (Number(shopCheck[0].cnt) > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot deactivate: ${shopCheck[0].cnt} active shop(s) are assigned to this category. Remove all shops first.`,
      });
    }

    const { rows } = await pool.query(
      `UPDATE customer_categories
       SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, default_discount_percent, credit_limit, is_active, created_at, updated_at`,
      [req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }
    return res.json({ success: true, message: 'Category deactivated', category: rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listCategories,
  getCategory,
  createCategory,
  updateCategory,
  deleteCategory,
};
