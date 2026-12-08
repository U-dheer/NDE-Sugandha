const webPush = require('web-push');
const pool    = require('../config/db');

const VAPID_PUBLIC  = process.env.VAPID_PUBLIC_KEY;
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY;
const VAPID_EMAIL   = process.env.VAPID_EMAIL || 'mailto:niollapvtltd@hotmail.com';

if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webPush.setVapidDetails(VAPID_EMAIL, VAPID_PUBLIC, VAPID_PRIVATE);
}

async function sendPush(subscription, payload) {
  try {
    await webPush.sendNotification(subscription, JSON.stringify(payload));
  } catch (err) {
    if (err.statusCode === 410 || err.statusCode === 404) {
      // Subscription expired — remove it
      await pool.query(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [subscription.endpoint]).catch(() => {});
    }
  }
}

async function sendToUser(userId, payload) {
  const { rows } = await pool.query(
    `SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1`,
    [userId]
  );
  await Promise.all(rows.map(r => sendPush({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, payload)));
}

// Runs every minute — checks reminders due now and sends push
async function checkAndSendReminderPushes() {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return;
  try {
    const { rows } = await pool.query(
      `SELECT rr.id, rr.user_id, rr.title, rr.reminder_date
       FROM rep_reminders rr
       WHERE rr.is_done = FALSE
         AND rr.reminder_date = CURRENT_DATE
         AND rr.push_sent = FALSE
         AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = rr.user_id)`
    );
    for (const r of rows) {
      await sendToUser(r.user_id, {
        title: '⏰ Reminder Due',
        body:  r.title,
        url:   '/rep/dashboard',
        tag:   `reminder-${r.id}`,
      });
      await pool.query(`UPDATE rep_reminders SET push_sent = TRUE WHERE id = $1`, [r.id]);
    }
  } catch { /* silent — scheduler must not crash */ }
}

function startReminderScheduler() {
  if (!VAPID_PUBLIC || !VAPID_PRIVATE) return;
  setInterval(checkAndSendReminderPushes, 60_000);
  checkAndSendReminderPushes(); // run once on startup
}

module.exports = { sendToUser, startReminderScheduler, VAPID_PUBLIC };
