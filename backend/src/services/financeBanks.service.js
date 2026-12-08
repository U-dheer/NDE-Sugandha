const pool = require('../config/db');

async function listBanks({ activeOnly = true } = {}) {
  const w = activeOnly ? 'WHERE is_active = TRUE' : '';
  const { rows } = await pool.query(
    `SELECT id, name, account_number, branch, is_active, created_at, updated_at
     FROM finance_banks ${w}
     ORDER BY name ASC`
  );
  return rows;
}

async function createBank({ name, accountNumber, branch }) {
  const { rows } = await pool.query(
    `INSERT INTO finance_banks (name, account_number, branch)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [name.trim(), accountNumber?.trim() || null, branch?.trim() || null]
  );
  return rows[0];
}

async function updateBank(id, { name, accountNumber, branch, isActive }) {
  const { rows } = await pool.query(
    `UPDATE finance_banks
     SET name = COALESCE($2, name),
         account_number = COALESCE($3, account_number),
         branch = COALESCE($4, branch),
         is_active = COALESCE($5, is_active),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, name?.trim(), accountNumber?.trim(), branch?.trim(), isActive]
  );
  if (!rows.length) {
    const e = new Error('Bank not found');
    e.statusCode = 404;
    throw e;
  }
  return rows[0];
}

module.exports = { listBanks, createBank, updateBank };
