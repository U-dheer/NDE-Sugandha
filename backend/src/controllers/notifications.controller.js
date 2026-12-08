const {
  syncNotificationsForUser,
  listNotifications,
  unreadCount,
  markRead,
  markAllRead,
} = require('../services/notification.service');

async function list(req, res, next) {
  try {
    await syncNotificationsForUser(req.user.id, req.user.role);
    const limit = parseInt(req.query.limit, 10) || 50;
    const offset = parseInt(req.query.offset, 10) || 0;
    const unreadOnly = req.query.unread === 'true' || req.query.unread === '1';
    const rows = await listNotifications(req.user.id, { limit, offset, unreadOnly });
    return res.json({ success: true, notifications: rows });
  } catch (err) {
    next(err);
  }
}

async function countUnread(req, res, next) {
  try {
    await syncNotificationsForUser(req.user.id, req.user.role);
    const c = await unreadCount(req.user.id);
    return res.json({ success: true, unreadCount: c });
  } catch (err) {
    next(err);
  }
}

async function patchRead(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const ok = await markRead(req.user.id, id);
    if (!ok) {
      return res.status(404).json({ success: false, message: 'Notification not found or already read' });
    }
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

async function readAll(req, res, next) {
  try {
    await markAllRead(req.user.id);
    return res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  list,
  countUnread,
  patchRead,
  readAll,
};
