/**
 * Customer credit calculations (FR-CUST-03).
 * Available credit = credit_limit - outstanding - pending PDC (never stored).
 */

const pool = require('../config/db');

const SETTINGS_KEY_GRACE = 'invoice_overdue_grace_days';

async function getGraceDays(client = pool) {
  const { rows } = await client.query(
    `SELECT value FROM system_settings WHERE key = $1`,
    [SETTINGS_KEY_GRACE]
  );
  const n = parseInt(rows[0]?.value ?? '0', 10);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

async function getOutstanding(customerId, client = pool) {
  const { rows } = await client.query(
    `SELECT COALESCE(SUM(balance_due), 0)::numeric AS total
     FROM customer_invoices
     WHERE customer_id = $1 AND status IN ('open', 'partial') AND balance_due > 0`,
    [customerId]
  );
  return parseFloat(rows[0].total);
}

async function getPendingPdcTotal(customerId, client = pool) {
  const { rows } = await client.query(
    `SELECT COALESCE(SUM(face_amount), 0)::numeric AS total
     FROM post_dated_cheques
     WHERE customer_id = $1 AND status = 'pending'`,
    [customerId]
  );
  return parseFloat(rows[0].total);
}

async function getCreditLimit(customerId, client = pool) {
  const { rows } = await client.query(
    `SELECT credit_limit FROM customers WHERE id = $1`,
    [customerId]
  );
  if (rows.length === 0) return null;
  return parseFloat(rows[0].credit_limit);
}

async function getPreOrderCreditHold(customerId, client = pool) {
  const { rows } = await client.query(
    `SELECT COALESCE(SUM(sr.credit_reserved_amount), 0)::numeric AS total
     FROM sales_references sr
     JOIN shops sh ON sh.id = sr.shop_id
     WHERE sh.customer_id = $1 AND sr.status = 'open'`,
    [customerId]
  );
  return parseFloat(rows[0].total);
}

async function getAvailableCredit(customerId, client = pool) {
  const limit = await getCreditLimit(customerId, client);
  if (limit === null) return null;
  const outstanding = await getOutstanding(customerId, client);
  const pdc = await getPendingPdcTotal(customerId, client);
  const preHold = await getPreOrderCreditHold(customerId, client);
  return limit - outstanding - pdc - preHold;
}

/**
 * Overdue: any open invoice with balance where CURRENT_DATE > due_date + grace_days.
 */
async function isCustomerOverdue(customerId, client = pool) {
  const grace = await getGraceDays(client);
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1 FROM customer_invoices ci
       WHERE ci.customer_id = $1
         AND ci.status IN ('open', 'partial')
         AND ci.balance_due > 0
         AND CURRENT_DATE > ci.due_date + ($2::int * INTERVAL '1 day')
     ) AS overdue`,
    [customerId, grace]
  );
  return rows[0].overdue === true;
}

async function getActiveCreditOverride(customerId, onDate = new Date(), client = pool) {
  const d = onDate instanceof Date ? onDate : new Date(onDate);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const dateStr = `${y}-${m}-${day}`;

  const { rows } = await client.query(
    `SELECT id, customer_id, admin_user_id, reason, valid_on, created_at
     FROM credit_overrides
     WHERE customer_id = $1 AND valid_on = $2::date`,
    [customerId, dateStr]
  );
  return rows[0] || null;
}

async function getCreditSummary(customerId, client = pool) {
  const { rows: custRows } = await client.query(
    `SELECT c.id, c.credit_limit, c.category_id,
            cc.default_discount_percent AS category_discount_percent
     FROM customers c
     JOIN customer_categories cc ON cc.id = c.category_id
     WHERE c.id = $1`,
    [customerId]
  );
  if (custRows.length === 0) return null;

  const c = custRows[0];
  const outstanding = await getOutstanding(customerId, client);
  const pendingPdc = await getPendingPdcTotal(customerId, client);
  const preHold = await getPreOrderCreditHold(customerId, client);
  const limit = parseFloat(c.credit_limit);
  const available = limit - outstanding - pendingPdc - preHold;
  const overdue = await isCustomerOverdue(customerId, client);
  const override = await getActiveCreditOverride(customerId, new Date(), client);

  return {
    credit_limit: limit,
    outstanding_balance: outstanding,
    pending_pdc_total: pendingPdc,
    pre_order_credit_hold: preHold,
    available_credit: available,
    is_overdue: overdue,
    has_active_override_today: !!override,
    category_discount_percent: parseFloat(c.category_discount_percent),
    credit_override: override || null,
  };
}

module.exports = {
  getGraceDays,
  getOutstanding,
  getPendingPdcTotal,
  getCreditLimit,
  getPreOrderCreditHold,
  getAvailableCredit,
  isCustomerOverdue,
  getActiveCreditOverride,
  getCreditSummary,
  SETTINGS_KEY_GRACE,
};
