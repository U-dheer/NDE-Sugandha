const pool = require('../config/db');

async function logActivity({ userId, action, entityType, entityId, details }, client = pool) {
  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, action, entityType, entityId ?? null, details ?? null]
  );
}

module.exports = { logActivity };
