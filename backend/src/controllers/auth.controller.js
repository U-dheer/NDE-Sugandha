/**
 * Auth controller
 * POST /api/auth/login    — validate credentials, issue tokens
 * POST /api/auth/refresh  — exchange refresh token for new access token
 * POST /api/auth/logout   — revoke refresh token
 * GET  /api/auth/me       — return current user info (protected)
 */

const bcrypt = require('bcrypt');
const crypto = require('crypto');
const pool   = require('../config/db');
const { signAccessToken, signRefreshToken, verifyRefreshToken } = require('../utils/jwt');
const { computeAlertsSnapshot } = require('../services/stockAlerts.service');
const { getEffectivePermissions } = require('../utils/permissions');

/** SHA-256 hash of a token string — stored in DB instead of plaintext */
function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

/** HMAC-SHA256 of a passcode using the server secret — allows unique-index lookup */
function hashPasscode(passcode) {
  const secret = process.env.PASSCODE_HMAC_SECRET || '';
  return crypto.createHmac('sha256', secret).update(passcode).digest('hex');
}

// ── login ────────────────────────────────────────────────────────────────────

async function login(req, res, next) {
  try {
    const { username, password } = req.body;

    const { rows } = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name,
              u.password_hash, u.is_active,
              r.name AS role
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.username = $1`,
      [username]
    );

    const user = rows[0];

    // Use the same generic message for both "not found" and "wrong password"
    // to prevent user enumeration
    if (!user || !user.is_active) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    // Record last login
    await pool.query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);
    computeAlertsSnapshot(pool).catch(() => {});

    const payload      = { id: user.id, username: user.username, role: user.role };
    const accessToken  = signAccessToken(payload);
    const refreshToken = signRefreshToken({ id: user.id });

    // Persist hashed refresh token (7-day expiry)
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await pool.query(
      'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
      [user.id, hashToken(refreshToken), expiresAt]
    );

    return res.json({
      success: true,
      accessToken,
      refreshToken,
      user: {
        id:       user.id,
        username: user.username,
        email:    user.email,
        fullName: user.full_name,
        role:     user.role,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ── refresh ──────────────────────────────────────────────────────────────────

async function refresh(req, res, next) {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(401).json({ success: false, message: 'Refresh token required' });
    }

    let decoded;
    try {
      decoded = verifyRefreshToken(refreshToken);
    } catch {
      return res.status(401).json({ success: false, message: 'Invalid or expired refresh token' });
    }

    // Verify token exists in DB and has not expired
    const { rows } = await pool.query(
      `SELECT id FROM refresh_tokens
       WHERE user_id = $1 AND token_hash = $2 AND expires_at > NOW()`,
      [decoded.id, hashToken(refreshToken)]
    );

    if (rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Refresh token not recognised' });
    }

    // Get latest user data (role may have changed since token was issued)
    const { rows: userRows } = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, r.name AS role
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.id = $1 AND u.is_active = TRUE`,
      [decoded.id]
    );

    if (userRows.length === 0) {
      return res.status(401).json({ success: false, message: 'User not found or inactive' });
    }

    const user          = userRows[0];
    const newAccessToken = signAccessToken({
      id:       user.id,
      username: user.username,
      role:     user.role,
    });

    return res.json({ success: true, accessToken: newAccessToken });
  } catch (err) {
    next(err);
  }
}

// ── logout ───────────────────────────────────────────────────────────────────

async function logout(req, res, next) {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) {
      await pool.query(
        'DELETE FROM refresh_tokens WHERE token_hash = $1',
        [hashToken(refreshToken)]
      );
    }
    return res.json({ success: true, message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
}

// ── me ───────────────────────────────────────────────────────────────────────

async function me(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.last_login, r.name AS role,
              (SELECT sp.id FROM salespersons sp
               WHERE sp.user_id = u.id AND sp.is_active = TRUE
               ORDER BY sp.id LIMIT 1) AS salesperson_id
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.id = $1`,
      [req.user.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const u = rows[0];
    const permissions = await getEffectivePermissions(pool, u.id, u.role);

    return res.json({
      success: true,
      user: {
        id:          u.id,
        username:    u.username,
        email:       u.email,
        fullName:    u.full_name,
        role:        u.role,
        lastLogin:   u.last_login,
        permissions,
        salespersonId: u.salesperson_id != null ? Number(u.salesperson_id) : null,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ── loginWithPasscode ─────────────────────────────────────────────────────────

async function loginWithPasscode(req, res, next) {
  try {
    const { passcode } = req.body;

    const hmac = hashPasscode(passcode);

    const { rows } = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.is_active,
              r.name AS role
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.passcode_hmac = $1 AND u.is_active = TRUE`,
      [hmac]
    );

    if (rows.length === 0) {
      return res.status(401).json({ success: false, message: 'Invalid passcode' });
    }

    const user = rows[0];

    await pool.query('UPDATE users SET last_login = NOW() WHERE id = $1', [user.id]);
    computeAlertsSnapshot(pool).catch(() => {});

    const payload      = { id: user.id, username: user.username, role: user.role };
    const accessToken  = signAccessToken(payload);
    const refreshToken = signRefreshToken({ id: user.id });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await pool.query(
      'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
      [user.id, hashToken(refreshToken), expiresAt]
    );

    return res.json({
      success: true,
      accessToken,
      refreshToken,
      user: {
        id:       user.id,
        username: user.username,
        email:    user.email,
        fullName: user.full_name,
        role:     user.role,
      },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { login, loginWithPasscode, refresh, logout, me };
