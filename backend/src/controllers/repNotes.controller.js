const pool = require('../config/db');

async function listNotes(req, res, next) {
  try {
    const { type } = req.query;
    const params = [req.user.id];
    let where = 'user_id = $1';
    if (type === 'personal' || type === 'admin' || type === 'shop') {
      params.push(type);
      where += ` AND type = $${params.length}`;
    }
    const { rows } = await pool.query(
      `SELECT rn.id, rn.type, rn.content, rn.shop_id, rn.is_read, rn.created_at,
              sh.name AS shop_name, sh.shop_number
       FROM rep_notes rn
       LEFT JOIN shops sh ON sh.id = rn.shop_id
       WHERE ${where}
       ORDER BY rn.created_at DESC
       LIMIT 100`,
      params
    );
    return res.json({ success: true, notes: rows });
  } catch (err) {
    next(err);
  }
}

async function createNote(req, res, next) {
  try {
    const { type, content, shopId } = req.body;
    if (!['personal', 'admin', 'shop'].includes(type)) {
      return res.status(400).json({ success: false, message: 'Invalid type' });
    }
    if (type === 'shop' && !shopId) {
      return res.status(400).json({ success: false, message: 'Shop is required for shop notes' });
    }
    const sid = shopId ? parseInt(shopId, 10) : null;
    const { rows } = await pool.query(
      `INSERT INTO rep_notes (user_id, type, content, shop_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, type, content, shop_id, is_read, created_at`,
      [req.user.id, type, String(content).trim(), sid]
    );
    return res.status(201).json({ success: true, note: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function deleteNote(req, res, next) {
  try {
    const { rows } = await pool.query(
      `DELETE FROM rep_notes WHERE id = $1 AND user_id = $2 RETURNING id`,
      [req.params.id, req.user.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Note not found' });
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

// Admin: list all messages sent to admin from reps
async function listAdminNotes(req, res, next) {
  try {
    const params = [];
    let where = `rn.type = 'admin'`;
    if (req.query.userId != null) {
      const uid = parseInt(String(req.query.userId), 10);
      if (Number.isFinite(uid)) {
        params.push(uid);
        where += ` AND rn.user_id = $${params.length}`;
      }
    }
    const { rows } = await pool.query(
      `SELECT rn.id, rn.content, rn.is_read, rn.created_at,
              u.full_name AS rep_name, u.username AS rep_username,
              sp.rep_number, rn.user_id
       FROM rep_notes rn
       JOIN users u ON u.id = rn.user_id
       LEFT JOIN salespersons sp ON sp.user_id = rn.user_id
       WHERE ${where}
       ORDER BY rn.is_read ASC, rn.created_at DESC
       LIMIT 200`,
      params
    );
    return res.json({ success: true, notes: rows });
  } catch (err) {
    next(err);
  }
}

async function markAdminNoteRead(req, res, next) {
  try {
    await pool.query(
      `UPDATE rep_notes SET is_read = TRUE WHERE id = $1 AND type = 'admin'`,
      [req.params.id]
    );
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

module.exports = { listNotes, createNote, deleteNote, listAdminNotes, markAdminNoteRead };
