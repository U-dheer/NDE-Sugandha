const pool = require('../config/db');
const { getSalespersonByUserId } = require('./salespersons.controller');

async function listRoutes(req, res, next) {
  try {
    const { region, salespersonId } = req.query;
    const params = [];
    const where = [];
    if (region?.trim()) {
      params.push(`%${region.trim()}%`);
      where.push(`sr.region ILIKE $${params.length}`);
    }
    if (salespersonId) {
      params.push(parseInt(salespersonId, 10));
      if (Number.isFinite(params[params.length - 1])) {
        where.push(`sr.assigned_salesperson_id = $${params.length}`);
      }
    }
    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      const sp = await getSalespersonByUserId(req.user.id);
      if (!sp) {
        return res.json({ success: true, routes: [] });
      }
      params.push(sp.id);
      where.push(`sr.assigned_salesperson_id = $${params.length}`);
    }
    const sql = `
      SELECT sr.id, sr.name, sr.region, sr.assigned_salesperson_id, sr.created_at,
             u.full_name AS rep_name, u.username AS rep_username, sp.kind AS rep_kind
      FROM sales_routes sr
      JOIN salespersons sp ON sp.id = sr.assigned_salesperson_id
      JOIN users u ON u.id = sp.user_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY sr.region NULLS LAST, sr.name ASC
    `;
    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, routes: rows });
  } catch (err) {
    next(err);
  }
}

async function createRoute(req, res, next) {
  try {
    const { name, region, assignedSalespersonId } = req.body;

    const { rows: sp } = await pool.query(
      `SELECT id, kind FROM salespersons WHERE id = $1 AND is_active = TRUE`,
      [assignedSalespersonId]
    );
    if (sp.length === 0) {
      return res.status(422).json({ success: false, message: 'Salesperson not found' });
    }
    if (sp[0].kind !== 'sales_rep') {
      return res.status(422).json({ success: false, message: 'Only a sales rep can be assigned to a route' });
    }

    const { rows } = await pool.query(
      `INSERT INTO sales_routes (name, region, assigned_salesperson_id)
       VALUES ($1, $2, $3)
       RETURNING id, name, region, assigned_salesperson_id, created_at`,
      [name.trim(), region?.trim() || null, assignedSalespersonId]
    );
    return res.status(201).json({ success: true, route: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function updateRoute(req, res, next) {
  try {
    const { name, region, assignedSalespersonId } = req.body;
    if (assignedSalespersonId != null) {
      const { rows: sp } = await pool.query(
        `SELECT kind FROM salespersons WHERE id = $1 AND is_active = TRUE`,
        [assignedSalespersonId]
      );
      if (sp.length === 0) {
        return res.status(422).json({ success: false, message: 'Salesperson not found' });
      }
      if (sp[0].kind !== 'sales_rep') {
        return res.status(422).json({ success: false, message: 'Only a sales rep can be assigned to a route' });
      }
    }

    const { rows } = await pool.query(
      `UPDATE sales_routes
       SET name = COALESCE($2, name),
           region = COALESCE($3, region),
           assigned_salesperson_id = COALESCE($4, assigned_salesperson_id),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, region, assigned_salesperson_id, updated_at`,
      [
        req.params.id,
        name?.trim() || null,
        region !== undefined ? region : null,
        assignedSalespersonId !== undefined ? assignedSalespersonId : null,
      ]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Route not found' });
    }
    return res.json({ success: true, route: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function deleteRoute(req, res, next) {
  try {
    const { rows } = await pool.query(
      `DELETE FROM sales_routes
       WHERE id = $1
       RETURNING id, name, region, assigned_salesperson_id`,
      [req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Route not found' });
    }
    return res.json({ success: true, message: 'Route deleted', route: rows[0] });
  } catch (err) {
    if (err.code === '23503') {
      return res.status(409).json({
        success: false,
        message: 'Cannot delete this route because it is used by shops or transactions',
      });
    }
    next(err);
  }
}

module.exports = { listRoutes, createRoute, updateRoute, deleteRoute };
