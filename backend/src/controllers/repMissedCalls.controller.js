const pool = require('../config/db');

async function getSalespersonId(userId) {
  const { rows } = await pool.query(
    `SELECT id FROM salespersons WHERE user_id = $1 AND is_active = TRUE LIMIT 1`,
    [userId]
  );
  return rows[0]?.id ?? null;
}

async function listMissedCalls(req, res, next) {
  try {
    const spId = await getSalespersonId(req.user.id);
    if (!spId) return res.status(403).json({ success: false, message: 'No salesperson profile' });

    const { resolved } = req.query;
    const params = [spId];
    let where = `WHERE mc.salesperson_id = $1`;
    if (resolved === 'true')  { where += ` AND mc.is_resolved = TRUE`; }
    if (resolved === 'false') { where += ` AND mc.is_resolved = FALSE`; }

    const { rows } = await pool.query(
      `SELECT mc.id, mc.shop_id, mc.shop_name, mc.called_at, mc.notes,
              mc.is_resolved, mc.resolved_at, mc.created_at
         FROM rep_missed_calls mc
        ${where}
        ORDER BY mc.is_resolved ASC, mc.called_at DESC`,
      params
    );
    return res.json({ success: true, missedCalls: rows });
  } catch (err) { next(err); }
}

async function createMissedCall(req, res, next) {
  try {
    const spId = await getSalespersonId(req.user.id);
    if (!spId) return res.status(403).json({ success: false, message: 'No salesperson profile' });

    const { shopId, shopName, notes, calledAt } = req.body;
    if (!shopName?.trim()) return res.status(400).json({ success: false, message: 'Shop name is required' });

    const { rows } = await pool.query(
      `INSERT INTO rep_missed_calls (salesperson_id, shop_id, shop_name, notes, called_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, shop_id, shop_name, called_at, notes, is_resolved, resolved_at, created_at`,
      [spId, shopId || null, shopName.trim(), notes?.trim() || null, calledAt || new Date()]
    );
    return res.status(201).json({ success: true, missedCall: rows[0] });
  } catch (err) { next(err); }
}

async function resolveMissedCall(req, res, next) {
  try {
    const spId = await getSalespersonId(req.user.id);
    if (!spId) return res.status(403).json({ success: false, message: 'No salesperson profile' });

    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `UPDATE rep_missed_calls
          SET is_resolved = TRUE, resolved_at = NOW()
        WHERE id = $1 AND salesperson_id = $2
        RETURNING id, is_resolved, resolved_at`,
      [id, spId]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Missed call not found' });
    return res.json({ success: true, missedCall: rows[0] });
  } catch (err) { next(err); }
}

async function deleteMissedCall(req, res, next) {
  try {
    const spId = await getSalespersonId(req.user.id);
    if (!spId) return res.status(403).json({ success: false, message: 'No salesperson profile' });

    const id = parseInt(req.params.id, 10);
    const { rowCount } = await pool.query(
      `DELETE FROM rep_missed_calls WHERE id = $1 AND salesperson_id = $2`,
      [id, spId]
    );
    if (!rowCount) return res.status(404).json({ success: false, message: 'Missed call not found' });
    return res.json({ success: true, message: 'Deleted' });
  } catch (err) { next(err); }
}

async function adminListMissedCalls(req, res, next) {
  try {
    const { salespersonId, resolved, dateFrom, dateTo } = req.query;
    const params = [];
    const conditions = [];

    if (salespersonId) {
      params.push(Number(salespersonId));
      conditions.push(`mc.salesperson_id = $${params.length}`);
    }
    if (resolved === 'true')  conditions.push(`mc.is_resolved = TRUE`);
    if (resolved === 'false') conditions.push(`mc.is_resolved = FALSE`);
    if (dateFrom) {
      params.push(dateFrom);
      conditions.push(`mc.called_at::date >= $${params.length}::date`);
    }
    if (dateTo) {
      params.push(dateTo);
      conditions.push(`mc.called_at::date <= $${params.length}::date`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `SELECT mc.id, mc.shop_id, mc.shop_name, mc.called_at, mc.notes,
              mc.is_resolved, mc.resolved_at, mc.created_at,
              u.full_name AS rep_name, sp.id AS salesperson_id
         FROM rep_missed_calls mc
         JOIN salespersons sp ON sp.id = mc.salesperson_id
         JOIN users u ON u.id = sp.user_id
        ${where}
        ORDER BY mc.is_resolved ASC, mc.called_at DESC`,
      params
    );
    return res.json({ success: true, missedCalls: rows });
  } catch (err) { next(err); }
}

async function adminResolveMissedCall(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `UPDATE rep_missed_calls
          SET is_resolved = TRUE, resolved_at = NOW()
        WHERE id = $1
        RETURNING id, is_resolved, resolved_at`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Missed call not found' });
    return res.json({ success: true, missedCall: rows[0] });
  } catch (err) { next(err); }
}

module.exports = {
  listMissedCalls,
  createMissedCall,
  resolveMissedCall,
  deleteMissedCall,
  adminListMissedCalls,
  adminResolveMissedCall,
};
