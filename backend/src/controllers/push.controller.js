const pool = require('../config/db');
const { VAPID_PUBLIC } = require('../services/pushNotification.service');

async function getVapidPublicKey(req, res) {
  if (!VAPID_PUBLIC) {
    return res.status(503).json({ success: false, message: 'Push notifications not configured' });
  }
  return res.json({ success: true, publicKey: VAPID_PUBLIC });
}

async function subscribe(req, res, next) {
  try {
    const { endpoint, keys } = req.body;
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return res.status(400).json({ success: false, message: 'Invalid subscription' });
    }
    await pool.query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, endpoint) DO UPDATE SET p256dh = $3, auth = $4`,
      [req.user.id, endpoint, keys.p256dh, keys.auth]
    );
    return res.json({ success: true });
  } catch (err) { next(err); }
}

async function unsubscribe(req, res, next) {
  try {
    const { endpoint } = req.body;
    await pool.query(
      `DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2`,
      [req.user.id, endpoint]
    );
    return res.json({ success: true });
  } catch (err) { next(err); }
}

async function getStatus(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE user_id = $1`,
      [req.user.id]
    );
    return res.json({ success: true, subscribed: rows[0].count > 0 });
  } catch (err) { next(err); }
}

module.exports = { getVapidPublicKey, subscribe, unsubscribe, getStatus };
