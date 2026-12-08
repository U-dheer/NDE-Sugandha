const bcrypt = require('bcrypt');
const crypto = require('crypto');
const pool   = require('../config/db');
const { ALL_MODULES, ROLE_DEFAULTS, getEffectivePermissions } = require('../utils/permissions');

const SALT_ROUNDS = 12;

function hashPasscode(passcode) {
  const secret = process.env.PASSCODE_HMAC_SECRET || '';
  return crypto.createHmac('sha256', secret).update(passcode).digest('hex');
}

async function listUsers(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.is_active,
              u.last_login, u.created_at,
              r.name AS role, r.id AS role_id,
              (u.passcode_hmac IS NOT NULL) AS has_passcode
       FROM users u
       JOIN roles r ON r.id = u.role_id
       ORDER BY u.created_at ASC`
    );
    return res.json({ success: true, users: rows });
  } catch (err) {
    next(err);
  }
}

async function getUser(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT u.id, u.username, u.email, u.full_name, u.is_active,
              u.last_login, u.created_at,
              r.name AS role, r.id AS role_id
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1`,
      [req.params.id]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    return res.json({ success: true, user: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function listRoles(req, res, next) {
  try {
    const { rows } = await pool.query(`SELECT id, name, description FROM roles ORDER BY id ASC`);
    return res.json({ success: true, roles: rows });
  } catch (err) {
    next(err);
  }
}

async function createUser(req, res, next) {
  const client = await pool.connect();
  try {
    const { username, email, fullName, password, roleId } = req.body;
    const hash = await bcrypt.hash(password, SALT_ROUNDS);

    await client.query('BEGIN');

    const { rows } = await client.query(
      `INSERT INTO users (username, email, full_name, password_hash, role_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, username, email, full_name, is_active, created_at`,
      [username.trim(), email.trim().toLowerCase(), fullName.trim(), hash, roleId]
    );
    const newUser = rows[0];

    const { rows: roleRows } = await client.query(`SELECT name FROM roles WHERE id = $1`, [roleId]);
    const roleName = roleRows[0]?.name;

    if (roleName === 'sales_rep' || roleName === 'agent') {
      await client.query(
        `INSERT INTO salespersons (user_id, kind) VALUES ($1, $2)`,
        [newUser.id, roleName]
      );
    }

    await client.query('COMMIT');
    return res.status(201).json({
      success: true,
      message: 'User created',
      user: { ...newUser, role: roleName },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23505') {
      const field = err.constraint?.includes('email') ? 'email' : 'username';
      return res.status(409).json({ success: false, message: `That ${field} is already taken` });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function updateUser(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);

    // Prevent admin from deactivating or demoting themselves
    if (id === req.user.id) {
      const { roleId, isActive } = req.body;
      if (isActive === false) {
        return res.status(400).json({ success: false, message: 'You cannot deactivate your own account' });
      }
      if (roleId !== undefined) {
        const { rows: rr } = await pool.query(`SELECT name FROM roles WHERE id = $1`, [roleId]);
        if (rr[0]?.name !== 'admin') {
          return res.status(400).json({ success: false, message: 'You cannot change your own role away from admin' });
        }
      }
    }

    const { fullName, email, username, roleId, isActive } = req.body;

    const { rows } = await pool.query(
      `UPDATE users
       SET full_name  = COALESCE($2, full_name),
           email      = COALESCE($3, email),
           username   = COALESCE($4, username),
           role_id    = COALESCE($5, role_id),
           is_active  = COALESCE($6, is_active),
           updated_at = NOW()
       WHERE id = $1
       RETURNING id, username, email, full_name, is_active, updated_at`,
      [
        id,
        fullName  !== undefined ? fullName.trim()                : null,
        email     !== undefined ? email.trim().toLowerCase()     : null,
        username  !== undefined ? username.trim().toLowerCase()  : null,
        roleId    !== undefined ? roleId                         : null,
        isActive  !== undefined ? isActive                       : null,
      ]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const { rows: roleRows } = await pool.query(
      `SELECT r.name FROM roles r JOIN users u ON u.role_id = r.id WHERE u.id = $1`,
      [id]
    );
    const newRoleName = roleRows[0]?.name;

    // Sync salesperson record whenever role changes
    if (roleId !== undefined) {
      if (newRoleName === 'sales_rep' || newRoleName === 'agent') {
        await pool.query(
          `INSERT INTO salespersons (user_id, kind)
           VALUES ($1, $2)
           ON CONFLICT (user_id) DO UPDATE SET kind = $2, is_active = TRUE, updated_at = NOW()`,
          [id, newRoleName]
        );
      } else {
        await pool.query(
          `UPDATE salespersons SET is_active = FALSE, updated_at = NOW() WHERE user_id = $1`,
          [id]
        );
      }
    }

    return res.json({ success: true, message: 'User updated', user: { ...rows[0], role: newRoleName } });
  } catch (err) {
    if (err.code === '23505') {
      const field = err.constraint?.includes('email') ? 'email' : 'username';
      return res.status(409).json({ success: false, message: `That ${field} is already taken` });
    }
    next(err);
  }
}

async function resetPassword(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { newPassword } = req.body;

    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({ success: false, message: 'Password must be at least 8 characters' });
    }

    const hash = await bcrypt.hash(newPassword, SALT_ROUNDS);

    const { rows } = await pool.query(
      `UPDATE users SET password_hash = $2, updated_at = NOW()
       WHERE id = $1 RETURNING id`,
      [id, hash]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // Revoke all refresh tokens for that user so they must re-login
    await pool.query(`DELETE FROM refresh_tokens WHERE user_id = $1`, [id]);

    return res.json({ success: true, message: 'Password reset. User must log in again.' });
  } catch (err) {
    next(err);
  }
}

async function getUserPermissions(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);

    const { rows: userRows } = await pool.query(
      `SELECT u.id, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
      [id]
    );
    if (!userRows.length) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const role = userRows[0].role;
    const roleDefaults = ROLE_DEFAULTS[role] || [];

    const { rows: overrideRows } = await pool.query(
      `SELECT module, allowed FROM user_permissions WHERE user_id = $1`,
      [id]
    );
    const overrides = {};
    for (const row of overrideRows) {
      overrides[row.module] = row.allowed;
    }

    const effective = await getEffectivePermissions(pool, id, role);

    return res.json({
      success: true,
      allModules: ALL_MODULES,
      roleDefaults,
      overrides,
      effective,
    });
  } catch (err) {
    next(err);
  }
}

async function updateUserPermissions(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { overrides } = req.body; // { module: true/false }

    if (typeof overrides !== 'object' || Array.isArray(overrides)) {
      return res.status(422).json({ success: false, message: 'overrides must be an object' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Remove all existing overrides for this user
      await client.query(`DELETE FROM user_permissions WHERE user_id = $1`, [id]);

      // Insert new overrides
      for (const [module, allowed] of Object.entries(overrides)) {
        if (ALL_MODULES.includes(module)) {
          await client.query(
            `INSERT INTO user_permissions (user_id, module, allowed) VALUES ($1, $2, $3)`,
            [id, module, allowed]
          );
        }
      }

      await client.query('COMMIT');

      const { rows: userRows } = await pool.query(
        `SELECT r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1`,
        [id]
      );
      const effective = await getEffectivePermissions(pool, id, userRows[0].role);

      return res.json({ success: true, message: 'Permissions updated', effective });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    next(err);
  }
}

async function deleteUser(req, res, next) {
  const id = parseInt(req.params.id, 10);

  if (id === req.user.id) {
    return res.status(400).json({ success: false, message: 'You cannot delete your own account' });
  }

  const client = await pool.connect();
  try {
    const { rows: userRows } = await client.query(`SELECT id FROM users WHERE id = $1`, [id]);
    if (!userRows.length) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // Block deletion if user has any authored or rep-linked loading sheets
    const { rows: check } = await client.query(
      `SELECT
        (SELECT COUNT(*) FROM loading_sheets WHERE created_by = $1 OR approved_by = $1)::int AS ls_authored,
        (SELECT COUNT(*) FROM loading_sheets ls
           JOIN salespersons sp ON sp.id = ls.salesperson_id
           WHERE sp.user_id = $1)::int AS ls_rep`,
      [id]
    );
    if (check[0].ls_authored > 0 || check[0].ls_rep > 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete — this user has loading sheets linked to their account. Deactivate instead.',
      });
    }

    await client.query('BEGIN');
    await client.query(`DELETE FROM refresh_tokens WHERE user_id = $1`, [id]);
    await client.query(`DELETE FROM user_permissions WHERE user_id = $1`, [id]);
    await client.query(`DELETE FROM salespersons WHERE user_id = $1`, [id]);
    await client.query(`DELETE FROM users WHERE id = $1`, [id]);
    await client.query('COMMIT');
    return res.json({ success: true, message: 'User deleted' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.code === '23503') {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete — this user has records linked to their account. Deactivate instead.',
      });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function setPasscode(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { passcode } = req.body;

    if (!passcode || !/^\d{6}$/.test(passcode)) {
      return res.status(400).json({ success: false, message: 'Passcode must be exactly 6 digits' });
    }

    const hmac = hashPasscode(passcode);

    let rows;
    try {
      ({ rows } = await pool.query(
        `UPDATE users SET passcode_hmac = $2, updated_at = NOW() WHERE id = $1 RETURNING id`,
        [id, hmac]
      ));
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ success: false, message: 'That passcode is already assigned to another user' });
      }
      throw err;
    }

    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    return res.json({ success: true, message: 'Passcode set successfully' });
  } catch (err) {
    next(err);
  }
}

async function removePasscode(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);

    const { rows } = await pool.query(
      `UPDATE users SET passcode_hmac = NULL, updated_at = NOW() WHERE id = $1 RETURNING id`,
      [id]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    return res.json({ success: true, message: 'Passcode removed' });
  } catch (err) {
    next(err);
  }
}

module.exports = { listUsers, getUser, listRoles, createUser, updateUser, resetPassword, getUserPermissions, updateUserPermissions, deleteUser, setPasscode, removePasscode };
