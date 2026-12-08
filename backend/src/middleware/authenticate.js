const { verifyAccessToken } = require('../utils/jwt');
const pool = require('../config/db');

// Cache system_settings to avoid a DB hit on every request
let _settingsCache   = null;
let _settingsCacheAt = 0;
const SETTINGS_CACHE_TTL = 30 * 1000; // 30 s

function invalidateSettingsCache() {
  _settingsCache   = null;
  _settingsCacheAt = 0;
}

async function getSystemSettings() {
  const now = Date.now();
  if (_settingsCache && now - _settingsCacheAt < SETTINGS_CACHE_TTL) {
    return _settingsCache;
  }
  const { rows } = await pool.query(`SELECT key, value FROM system_settings`);
  const s = {};
  for (const r of rows) s[r.key] = r.value;
  _settingsCache   = s;
  _settingsCacheAt = now;
  return s;
}

function timeToMins(t) {
  const [h, m] = (t || '00:00').split(':').map(Number);
  return h * 60 + (m || 0);
}

async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ success: false, message: 'Authentication required' });
  }

  const token = authHeader.slice(7);

  let decoded;
  try {
    decoded = verifyAccessToken(token);
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }

  // Per-request DB check: is_locked + is_active
  try {
    const { rows } = await pool.query(
      `SELECT u.is_locked, u.is_active, r.name AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1`,
      [decoded.id]
    );

    if (!rows.length || !rows[0].is_active) {
      return res.status(401).json({ success: false, message: 'Account not found or inactive' });
    }

    const { is_locked, role } = rows[0];

    if (is_locked) {
      return res.status(423).json({
        success: false,
        code: 'ACCOUNT_LOCKED',
        message: 'Your account has been locked by admin. Contact your manager.',
      });
    }

    // Time-window restriction — only for field reps
    if (role === 'sales_rep' || role === 'agent') {
      const settings = await getSystemSettings();

      if (settings.time_lock_enabled === 'true') {
        const now = new Date(
          new Date().toLocaleString('en-US', { timeZone: 'Asia/Colombo' })
        );
        const currentMins = now.getHours() * 60 + now.getMinutes();
        const startMins   = timeToMins(settings.access_start || '08:00');
        const endMins     = timeToMins(settings.access_end   || '18:00');

        // startMins < endMins → daytime window  (e.g. 08:00–18:00)
        // startMins > endMins → overnight window (e.g. 20:00–06:00)
        const allowed =
          startMins < endMins
            ? currentMins >= startMins && currentMins < endMins
            : currentMins >= startMins || currentMins < endMins;

        if (!allowed) {
          return res.status(423).json({
            success: false,
            code: 'TIME_RESTRICTED',
            message: `System is closed. Available from ${settings.access_start} to ${settings.access_end}.`,
            access_start: settings.access_start,
            access_end:   settings.access_end,
          });
        }
      }
    }
  } catch (err) {
    // DB failure → log but allow through so a DB hiccup doesn't lock everyone out
    console.error('[authenticate] DB check error:', err.message);
  }

  req.user = { id: decoded.id, username: decoded.username, role: decoded.role };
  next();
}

module.exports = authenticate;
module.exports.invalidateSettingsCache = invalidateSettingsCache;
