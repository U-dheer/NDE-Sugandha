const pool = require('../config/db');
const { invalidateSettingsCache } = require('../middleware/authenticate');

async function getSettings(req, res, next) {
  try {
    const [{ rows: settingRows }, { rows: userRows }] = await Promise.all([
      pool.query(`SELECT key, value FROM system_settings ORDER BY key`),
      pool.query(
        `SELECT u.id, u.username, u.full_name, u.is_locked, u.is_active, r.name AS role
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE r.name IN ('sales_rep', 'agent')
         ORDER BY u.full_name ASC`
      ),
    ]);

    const settings = {};
    for (const r of settingRows) settings[r.key] = r.value;

    return res.json({ success: true, settings, users: userRows });
  } catch (err) {
    next(err);
  }
}

async function patchSettings(req, res, next) {
  try {
    const { time_lock_enabled, access_start, access_end } = req.body;
    const updates = {};
    if (time_lock_enabled !== undefined) updates['time_lock_enabled'] = String(time_lock_enabled);
    if (access_start      !== undefined) updates['access_start']      = access_start;
    if (access_end        !== undefined) updates['access_end']        = access_end;

    for (const [key, value] of Object.entries(updates)) {
      await pool.query(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()`,
        [key, value]
      );
    }

    invalidateSettingsCache();
    return res.json({ success: true, message: 'Settings updated' });
  } catch (err) {
    next(err);
  }
}

async function setUserLock(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { locked } = req.body;

    if (id === req.user.id) {
      return res.status(400).json({ success: false, message: 'You cannot lock your own account' });
    }

    const { rows } = await pool.query(
      `UPDATE users SET is_locked = $2, updated_at = NOW()
       WHERE id = $1
       RETURNING id, username, full_name, is_locked`,
      [id, Boolean(locked)]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // Revoke refresh tokens on lock so the rep is fully signed out immediately
    if (locked) {
      await pool.query(`DELETE FROM refresh_tokens WHERE user_id = $1`, [id]);
    }

    return res.json({
      success: true,
      message: locked ? 'User locked' : 'User unlocked',
      user: rows[0],
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getSettings, patchSettings, setUserLock };
