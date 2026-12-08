const pool = require('../config/db');

async function listReminders(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, title, reminder_date, is_done, created_at
       FROM rep_reminders
       WHERE user_id = $1
       ORDER BY is_done ASC, reminder_date ASC, created_at ASC`,
      [req.user.id]
    );
    return res.json({ success: true, reminders: rows });
  } catch (err) {
    next(err);
  }
}

async function createReminder(req, res, next) {
  try {
    const { title, reminderDate } = req.body;
    if (!title?.trim()) return res.status(400).json({ success: false, message: 'Title is required' });
    if (!reminderDate) return res.status(400).json({ success: false, message: 'Reminder date is required' });

    const { rows } = await pool.query(
      `INSERT INTO rep_reminders (user_id, title, reminder_date)
       VALUES ($1, $2, $3::date)
       RETURNING id, title, reminder_date, is_done, created_at`,
      [req.user.id, title.trim(), reminderDate]
    );
    return res.status(201).json({ success: true, reminder: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function updateReminder(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { isDone, title, reminderDate } = req.body;

    const { rows } = await pool.query(
      `UPDATE rep_reminders
       SET is_done       = COALESCE($3, is_done),
           title         = COALESCE($4, title),
           reminder_date = COALESCE($5::date, reminder_date),
           updated_at    = NOW()
       WHERE id = $1 AND user_id = $2
       RETURNING id, title, reminder_date, is_done, updated_at`,
      [id, req.user.id, isDone ?? null, title?.trim() || null, reminderDate || null]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Reminder not found' });
    return res.json({ success: true, reminder: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function deleteReminder(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rowCount } = await pool.query(
      `DELETE FROM rep_reminders WHERE id = $1 AND user_id = $2`,
      [id, req.user.id]
    );
    if (!rowCount) return res.status(404).json({ success: false, message: 'Reminder not found' });
    return res.json({ success: true, message: 'Reminder deleted' });
  } catch (err) {
    next(err);
  }
}

module.exports = { listReminders, createReminder, updateReminder, deleteReminder };
