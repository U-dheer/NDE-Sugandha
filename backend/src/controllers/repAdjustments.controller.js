const pool = require('../config/db');

const ENTITY_TYPES = ['receipt', 'return'];

async function createAdjustment(req, res, next) {
  try {
    const { entityType, entityId, adjustmentAmount, reason } = req.body;

    if (!ENTITY_TYPES.includes(entityType)) {
      return res.status(400).json({ success: false, message: 'entityType must be "receipt" or "return"' });
    }
    const id = parseInt(entityId, 10);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ success: false, message: 'entityId is required' });
    }
    const amount = Number(adjustmentAmount);
    if (!Number.isFinite(amount) || amount === 0) {
      return res.status(400).json({ success: false, message: 'adjustmentAmount must be a non-zero number' });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ success: false, message: 'reason is required' });
    }

    const { rows } = await pool.query(
      `INSERT INTO rep_record_adjustments (entity_type, entity_id, adjustment_amount, reason, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, entity_type, entity_id, adjustment_amount, reason, created_by, created_at`,
      [entityType, id, amount, String(reason).trim(), req.user.id]
    );

    return res.status(201).json({ success: true, adjustment: rows[0] });
  } catch (err) { next(err); }
}

async function listAdjustments(req, res, next) {
  try {
    const { entityType, entityId } = req.query;
    if (!ENTITY_TYPES.includes(entityType)) {
      return res.status(400).json({ success: false, message: 'entityType must be "receipt" or "return"' });
    }
    const id = parseInt(entityId, 10);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ success: false, message: 'entityId is required' });
    }

    const { rows } = await pool.query(
      `SELECT ra.id, ra.entity_type, ra.entity_id, ra.adjustment_amount, ra.reason, ra.created_at,
              COALESCE(u.full_name, u.username) AS created_by_name
         FROM rep_record_adjustments ra
         JOIN users u ON u.id = ra.created_by
        WHERE ra.entity_type = $1 AND ra.entity_id = $2
        ORDER BY ra.created_at DESC`,
      [entityType, id]
    );

    return res.json({ success: true, adjustments: rows });
  } catch (err) { next(err); }
}

module.exports = { createAdjustment, listAdjustments };
