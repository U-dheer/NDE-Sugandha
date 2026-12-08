const pool = require('../config/db');

function r2(x) { return Math.round(Number(x) * 100) / 100; }

// ─── Float Settings ───────────────────────────────────────────────────────────

// List all active reps with their float setting (creates missing settings as 0)
async function listFloatSettings(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT sp.id AS salesperson_id, sp.rep_number,
              u.full_name AS rep_name,
              COALESCE(fs.float_amount, 0) AS float_amount,
              fs.updated_at,
              uu.full_name AS updated_by_name
       FROM salespersons sp
       JOIN users u ON u.id = sp.user_id
       LEFT JOIN rep_float_settings fs ON fs.salesperson_id = sp.id
       LEFT JOIN users uu ON uu.id = fs.updated_by
       WHERE sp.is_active = TRUE
       ORDER BY u.full_name`
    );
    return res.json({ success: true, settings: rows });
  } catch (err) { next(err); }
}

// Update one rep's permanent float
async function updateFloatSetting(req, res, next) {
  try {
    const spId = parseInt(req.params.repId, 10);
    const { float_amount } = req.body;
    if (float_amount === undefined || isNaN(Number(float_amount))) {
      return res.status(400).json({ success: false, message: 'float_amount required' });
    }

    await pool.query(
      `INSERT INTO rep_float_settings (salesperson_id, float_amount, updated_by, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (salesperson_id) DO UPDATE
         SET float_amount = EXCLUDED.float_amount,
             updated_by   = EXCLUDED.updated_by,
             updated_at   = NOW()`,
      [spId, r2(float_amount), req.user.id]
    );
    return res.json({ success: true });
  } catch (err) { next(err); }
}

// Set ALL active reps to the same float amount
async function bulkSetFloat(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { float_amount } = req.body;
    if (float_amount === undefined || isNaN(Number(float_amount))) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'float_amount required' });
    }

    const { rows: reps } = await client.query(
      `SELECT id FROM salespersons WHERE is_active = TRUE`
    );

    for (const rep of reps) {
      await client.query(
        `INSERT INTO rep_float_settings (salesperson_id, float_amount, updated_by, updated_at)
         VALUES ($1, $2, $3, NOW())
         ON CONFLICT (salesperson_id) DO UPDATE
           SET float_amount = EXCLUDED.float_amount,
               updated_by   = EXCLUDED.updated_by,
               updated_at   = NOW()`,
        [rep.id, r2(float_amount), req.user.id]
      );
    }

    await client.query('COMMIT');
    return res.json({ success: true, updated: reps.length });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally { client.release(); }
}

// ─── Cash Advances ────────────────────────────────────────────────────────────

// Admin: list advances (filterable by rep, date range)
async function listAdvances(req, res, next) {
  try {
    const { rep_id, from, to } = req.query;
    const params = [];
    const where = [];

    if (rep_id) { params.push(parseInt(rep_id, 10)); where.push(`a.salesperson_id = $${params.length}`); }
    if (from)   { params.push(from); where.push(`a.advance_date >= $${params.length}`); }
    if (to)     { params.push(to);   where.push(`a.advance_date <= $${params.length}`); }

    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `SELECT a.id, a.advance_date, a.amount, a.notes,
              a.issued_at,
              sp.rep_number, u.full_name AS rep_name,
              iu.full_name AS issued_by_name
       FROM rep_cash_advances a
       JOIN salespersons sp ON sp.id = a.salesperson_id
       JOIN users u  ON u.id  = sp.user_id
       LEFT JOIN users iu ON iu.id = a.issued_by
       ${whereClause}
       ORDER BY a.advance_date DESC, a.issued_at DESC
       LIMIT 300`,
      params
    );

    return res.json({ success: true, advances: rows });
  } catch (err) { next(err); }
}

// Admin: issue advance to a single rep (upsert — override if already issued today)
async function issueAdvance(req, res, next) {
  try {
    const { salesperson_id, advance_date, amount, notes } = req.body;
    if (!salesperson_id || !advance_date || amount === undefined) {
      return res.status(400).json({ success: false, message: 'salesperson_id, advance_date, amount required' });
    }

    const { rows } = await pool.query(
      `INSERT INTO rep_cash_advances (salesperson_id, advance_date, amount, notes, issued_by, issued_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
       ON CONFLICT (salesperson_id, advance_date) DO UPDATE
         SET amount    = EXCLUDED.amount,
             notes     = EXCLUDED.notes,
             issued_by = EXCLUDED.issued_by,
             issued_at = NOW(),
             updated_at = NOW()
       RETURNING id`,
      [salesperson_id, advance_date, r2(amount), notes?.trim() || null, req.user.id]
    );

    return res.status(201).json({ success: true, advance_id: rows[0].id });
  } catch (err) { next(err); }
}

// Admin: issue advance to multiple reps at once
// Body: { advance_date, reps: [{salesperson_id, amount}] | 'all', amount_override? }
// If reps === 'all', uses each rep's permanent float setting
async function issueAdvanceBulk(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { advance_date, reps, amount_override } = req.body;
    if (!advance_date) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'advance_date required' });
    }

    let targets = [];

    if (reps === 'all') {
      // Use each rep's permanent float setting
      const { rows } = await client.query(
        `SELECT sp.id AS salesperson_id,
                COALESCE(fs.float_amount, 0) AS amount
         FROM salespersons sp
         LEFT JOIN rep_float_settings fs ON fs.salesperson_id = sp.id
         WHERE sp.is_active = TRUE`
      );
      targets = rows.map(r => ({
        salesperson_id: r.salesperson_id,
        amount: amount_override !== undefined ? r2(amount_override) : r2(r.amount),
      }));
    } else if (Array.isArray(reps)) {
      targets = reps.map(r => ({
        salesperson_id: r.salesperson_id,
        amount: r2(r.amount),
      }));
    } else {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'reps must be "all" or an array' });
    }

    let issued = 0;
    for (const t of targets) {
      if (!t.amount || t.amount <= 0) continue;
      await client.query(
        `INSERT INTO rep_cash_advances (salesperson_id, advance_date, amount, issued_by, issued_at, updated_at)
         VALUES ($1, $2, $3, $4, NOW(), NOW())
         ON CONFLICT (salesperson_id, advance_date) DO UPDATE
           SET amount     = EXCLUDED.amount,
               issued_by  = EXCLUDED.issued_by,
               issued_at  = NOW(),
               updated_at = NOW()`,
        [t.salesperson_id, advance_date, t.amount, req.user.id]
      );
      issued++;
    }

    await client.query('COMMIT');
    return res.json({ success: true, issued });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally { client.release(); }
}

// Rep: get own advances
async function getRepAdvances(req, res, next) {
  try {
    const { rows: spRows } = await pool.query(
      `SELECT id FROM salespersons WHERE user_id = $1 AND is_active = TRUE`,
      [req.user.id]
    );
    if (!spRows.length) return res.json({ success: true, advances: [], today: null });

    const spId = spRows[0].id;
    const LK = 'Asia/Colombo';
    const today = new Date().toLocaleDateString('en-CA', { timeZone: LK });

    const { rows } = await pool.query(
      `SELECT a.id, a.advance_date, a.amount, a.notes, a.issued_at,
              u.full_name AS issued_by_name
       FROM rep_cash_advances a
       LEFT JOIN users u ON u.id = a.issued_by
       WHERE a.salesperson_id = $1
       ORDER BY a.advance_date DESC
       LIMIT 30`,
      [spId]
    );

    const todayAdv = rows.find(r => String(r.advance_date).slice(0, 10) === today) || null;

    return res.json({ success: true, advances: rows, today: todayAdv });
  } catch (err) { next(err); }
}

module.exports = {
  listFloatSettings,
  updateFloatSetting,
  bulkSetFloat,
  listAdvances,
  issueAdvance,
  issueAdvanceBulk,
  getRepAdvances,
};
