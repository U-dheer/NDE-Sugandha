const pool = require('../config/db');

async function listProductCategories(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, description, is_active, created_at, updated_at
       FROM product_categories ORDER BY name ASC`
    );
    return res.json({ success: true, categories: rows });
  } catch (err) { next(err); }
}

async function createProductCategory(req, res, next) {
  try {
    const { name, description } = req.body;
    const { rows } = await pool.query(
      `INSERT INTO product_categories (name, description)
       VALUES ($1, $2)
       RETURNING id, name, description, is_active, created_at`,
      [name.trim(), description || null]
    );
    return res.status(201).json({ success: true, message: 'Category created', category: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: 'Category name already exists' });
    }
    next(err);
  }
}

async function updateProductCategory(req, res, next) {
  try {
    const { name, description, isActive } = req.body;
    const { rows } = await pool.query(
      `UPDATE product_categories
       SET name=$2, description=$3, is_active=COALESCE($4, is_active), updated_at=NOW()
       WHERE id=$1
       RETURNING id, name, description, is_active, updated_at`,
      [req.params.id, name.trim(), description || null, isActive]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Category not found' });
    return res.json({ success: true, message: 'Category updated', category: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: 'Category name already exists' });
    }
    next(err);
  }
}

async function deleteProductCategory(req, res, next) {
  try {
    const { rows: linked } = await pool.query(
      `SELECT COUNT(*) FROM products WHERE category = (SELECT name FROM product_categories WHERE id=$1)`,
      [req.params.id]
    );
    if (parseInt(linked[0].count) > 0) {
      return res.status(409).json({ success: false, message: 'Cannot delete — products are using this category.' });
    }
    const { rows } = await pool.query(
      `DELETE FROM product_categories WHERE id=$1 RETURNING id, name`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Category not found' });
    return res.json({ success: true, message: 'Category deleted' });
  } catch (err) { next(err); }
}

module.exports = { listProductCategories, createProductCategory, updateProductCategory, deleteProductCategory };
