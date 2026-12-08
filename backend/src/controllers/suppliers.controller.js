const pool = require('../config/db');

async function listSuppliers(req, res, next) {
  try {
    const { search = '', is_active } = req.query;
    const params = [];
    const where = [];

    if (search.trim()) {
      params.push(`%${search.trim()}%`);
      where.push(`(name ILIKE $${params.length} OR contact_person ILIKE $${params.length} OR phone ILIKE $${params.length})`);
    }

    if (is_active === 'true' || is_active === 'false') {
      params.push(is_active === 'true');
      where.push(`is_active = $${params.length}`);
    }

    const sql = `
      SELECT id, name, contact_person, phone, address, payment_terms, is_active, created_at, updated_at
      FROM suppliers
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY name ASC
    `;

    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, suppliers: rows });
  } catch (err) {
    next(err);
  }
}

async function getSupplier(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, contact_person, phone, address, payment_terms, is_active, created_at, updated_at
       FROM suppliers WHERE id = $1`,
      [req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }

    return res.json({ success: true, supplier: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function createSupplier(req, res, next) {
  try {
    const { name, contactPerson, phone, address, paymentTerms } = req.body;

    const { rows } = await pool.query(
      `INSERT INTO suppliers (name, contact_person, phone, address, payment_terms)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, contact_person, phone, address, payment_terms, is_active, created_at, updated_at`,
      [name.trim(), contactPerson || null, phone || null, address || null, paymentTerms || null]
    );

    return res.status(201).json({ success: true, message: 'Supplier created', supplier: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function updateSupplier(req, res, next) {
  try {
    const { name, contactPerson, phone, address, paymentTerms, isActive } = req.body;

    const { rows } = await pool.query(
      `UPDATE suppliers
       SET name = $2,
           contact_person = $3,
           phone = $4,
           address = $5,
           payment_terms = $6,
           is_active = COALESCE($7, is_active),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, contact_person, phone, address, payment_terms, is_active, created_at, updated_at`,
      [req.params.id, name.trim(), contactPerson || null, phone || null, address || null, paymentTerms || null, isActive]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }

    return res.json({ success: true, message: 'Supplier updated', supplier: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function deactivateSupplier(req, res, next) {
  try {
    const { rows } = await pool.query(
      `UPDATE suppliers
       SET is_active = FALSE, updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, is_active, updated_at`,
      [req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }

    return res.json({ success: true, message: 'Supplier deactivated', supplier: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function reactivateSupplier(req, res, next) {
  try {
    const { rows } = await pool.query(
      `UPDATE suppliers
       SET is_active = TRUE, updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, is_active, updated_at`,
      [req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }

    return res.json({ success: true, message: 'Supplier reactivated', supplier: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function deleteSupplier(req, res, next) {
  try {
    const { rows: linked } = await pool.query(
      `SELECT COUNT(*) FROM purchase_orders WHERE supplier_id = $1`,
      [req.params.id]
    );
    if (parseInt(linked[0].count) > 0) {
      return res.status(409).json({
        success: false,
        message: 'Cannot delete — this supplier has linked purchase orders. Deactivate instead.',
      });
    }

    const { rows } = await pool.query(
      `DELETE FROM suppliers WHERE id = $1 RETURNING id, name`,
      [req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Supplier not found' });
    }

    return res.json({ success: true, message: 'Supplier deleted', supplier: rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listSuppliers,
  getSupplier,
  createSupplier,
  updateSupplier,
  deactivateSupplier,
  reactivateSupplier,
  deleteSupplier,
};
