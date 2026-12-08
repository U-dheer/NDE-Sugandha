/**
 * Day 11 — Role-scoped notifications with dedupe_key (one unread per key per user).
 */

const pool = require('../config/db');

function fmtDate(d) {
  if (!d) return '—';
  const dt = d instanceof Date ? d : new Date(d);
  const day = String(dt.getUTCDate()).padStart(2, '0');
  const mon = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const yr  = dt.getUTCFullYear();
  return `${day}/${mon}/${yr}`;
}
const { getGraceDays } = require('./customerCredit.service');

async function getSalespersonIdForUser(userId, client = pool) {
  const { rows } = await client.query(
    `SELECT id FROM salespersons WHERE user_id = $1 AND is_active IS NOT FALSE LIMIT 1`,
    [userId]
  );
  return rows[0]?.id ?? null;
}

async function insertIfNoUnread(client, { userId, type, title, body, payload, dedupeKey }) {
  const { rows: ex } = await client.query(
    `SELECT id FROM user_notifications
     WHERE user_id = $1 AND dedupe_key = $2 AND read_at IS NULL
     LIMIT 1`,
    [userId, dedupeKey]
  );
  if (ex.length) return;
  await client.query(
    `INSERT INTO user_notifications (user_id, type, title, body, payload_json, dedupe_key)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [userId, type, title, body, payload ? JSON.stringify(payload) : null, dedupeKey]
  );
}

/**
 * Regenerates notification rows for this user (idempotent for unread dedupe).
 */
async function syncNotificationsForUser(userId, role, client = pool) {
  const grace = await getGraceDays(client);
  const spId = await getSalespersonIdForUser(userId, client);

  const run = async (c) => {
    if (role === 'admin' || role === 'warehouse') {
      const { rows: low } = await c.query(
        `SELECT p.id AS product_id, p.name AS product_name, p.reorder_level,
                COALESCE(SUM(sb.qty_available), 0)::numeric AS total_qty
         FROM products p
         LEFT JOIN stock_batches sb ON sb.product_id = p.id
         WHERE p.is_active = TRUE
         GROUP BY p.id, p.name, p.reorder_level
         HAVING COALESCE(SUM(sb.qty_available), 0) <= p.reorder_level`
      );
      for (const r of low) {
        await insertIfNoUnread(c, {
          userId,
          type: 'low_stock',
          title: `Low stock: ${r.product_name}`,
          body: `Total qty ${Number(r.total_qty).toFixed(3)} is at or below reorder level ${Number(r.reorder_level).toFixed(3)}.`,
          payload: { productId: r.product_id, kind: 'low_stock' },
          dedupeKey: `low_stock:${r.product_id}`,
        });
      }

      const { rows: exp } = await c.query(
        `SELECT sb.id AS batch_id, sb.batch_no, sb.expiry_date, sb.store_type,
                p.id AS product_id, p.name AS product_name
         FROM stock_batches sb
         JOIN products p ON p.id = sb.product_id
         WHERE sb.qty_available > 0
           AND sb.expiry_date IS NOT NULL
           AND sb.expiry_date <= CURRENT_DATE + INTERVAL '30 days'`
      );
      for (const r of exp) {
        await insertIfNoUnread(c, {
          userId,
          type: 'expiry_batch',
          title: `Expiring stock: ${r.product_name}`,
          body: `Batch ${r.batch_no} (${r.store_type}) expires ${r.expiry_date}.`,
          payload: { batchId: r.batch_id, productId: r.product_id, kind: 'expiry_batch' },
          dedupeKey: `expiry_batch:${r.batch_id}`,
        });
      }
    }

    if (role === 'admin' || role === 'super_admin' || role === 'accountant' || role === 'sales_rep' || role === 'agent') {
      let overdueSql = `
        SELECT ci.id, ci.invoice_number, ci.balance_due, ci.due_date, c.name AS customer_name
        FROM customer_invoices ci
        JOIN customers c ON c.id = ci.customer_id
        WHERE ci.status IN ('open', 'partial')
          AND ci.balance_due > 0
          AND CURRENT_DATE > ci.due_date + ($1::int * INTERVAL '1 day')
      `;
      const params = [grace];
      if ((role === 'sales_rep' || role === 'agent') && spId) {
        overdueSql += `
          AND EXISTS (
            SELECT 1 FROM shops sh
            JOIN sales_routes sr ON sr.id = sh.route_id AND sr.assigned_salesperson_id = $2
            WHERE sh.customer_id = ci.customer_id AND sh.is_active IS NOT FALSE
          )`;
        params.push(spId);
      } else if (role === 'sales_rep' || role === 'agent') {
        overdueSql += ` AND FALSE`;
      }
      const { rows: overdue } = await c.query(overdueSql, params);
      for (const r of overdue) {
        await insertIfNoUnread(c, {
          userId,
          type: 'overdue_invoice',
          title: `Overdue invoice ${r.invoice_number}`,
          body: `${r.customer_name}: balance Rs. ${Number(r.balance_due).toFixed(2)} (due ${fmtDate(r.due_date)}).`,
          payload: { invoiceId: r.id, kind: 'overdue_invoice' },
          dedupeKey: `overdue_invoice:${r.id}`,
        });
      }
    }

    if ((role === 'sales_rep' || role === 'agent') && spId) {
      const { rows: visits } = await c.query(
        `SELECT sh.id, sh.name, sh.next_visit_date
         FROM shops sh
         JOIN sales_routes sr ON sr.id = sh.route_id AND sr.assigned_salesperson_id = $1
         WHERE sh.is_active IS NOT FALSE
           AND sh.next_visit_date IS NOT NULL
           AND sh.next_visit_date >= CURRENT_DATE
           AND sh.next_visit_date <= CURRENT_DATE + INTERVAL '2 days'`,
        [spId]
      );
      for (const r of visits) {
        await insertIfNoUnread(c, {
          userId,
          type: 'visit_reminder',
          title: `Visit: ${r.name}`,
          body: `Next visit scheduled for ${fmtDate(r.next_visit_date)}.`,
          payload: { shopId: r.id, kind: 'visit_reminder' },
          dedupeKey: `visit_reminder:${r.id}`,
        });
      }
    }
  };

  if (client !== pool) {
    await run(client);
  } else {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await run(c);
      await c.query('COMMIT');
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }
}

async function listNotifications(userId, { limit = 50, offset = 0, unreadOnly = false }) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const params = [userId, lim, off];
  let where = 'user_id = $1';
  if (unreadOnly) {
    where += ' AND read_at IS NULL';
  }
  const { rows } = await pool.query(
    `SELECT id, type, title, body, payload_json, read_at, created_at, dedupe_key
     FROM user_notifications
     WHERE ${where}
     ORDER BY created_at DESC
     LIMIT $2 OFFSET $3`,
    params
  );
  return rows;
}

async function unreadCount(userId) {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS c FROM user_notifications WHERE user_id = $1 AND read_at IS NULL`,
    [userId]
  );
  return rows[0]?.c ?? 0;
}

async function markRead(userId, notificationId) {
  const { rows } = await pool.query(
    `UPDATE user_notifications
     SET read_at = NOW()
     WHERE id = $1 AND user_id = $2 AND read_at IS NULL
     RETURNING id`,
    [notificationId, userId]
  );
  return rows.length > 0;
}

async function markAllRead(userId) {
  await pool.query(
    `UPDATE user_notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL`,
    [userId]
  );
}

module.exports = {
  syncNotificationsForUser,
  listNotifications,
  unreadCount,
  markRead,
  markAllRead,
};
