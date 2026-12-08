const pool = require('../config/db');

async function getSalespersonByUserId(userId, client = pool) {
  const { rows } = await client.query(
    `SELECT sp.id, sp.user_id, sp.kind, sp.is_active, sp.rep_number, u.username, u.full_name, r.name AS role
     FROM salespersons sp
     JOIN users u ON u.id = sp.user_id
     JOIN roles r ON r.id = u.role_id
     WHERE sp.user_id = $1`,
    [userId]
  );
  return rows[0] || null;
}

async function listSalespersons(req, res, next) {
  try {
    const { kind, is_active } = req.query;
    const params = [];
    const where = [];
    if (kind === 'agent' || kind === 'sales_rep') {
      params.push(kind);
      where.push(`sp.kind = $${params.length}`);
    }
    if (is_active === 'true' || is_active === 'false') {
      params.push(is_active === 'true');
      where.push(`sp.is_active = $${params.length} AND u.is_active = $${params.length}`);
    }
    const sql = `
      SELECT sp.id, sp.user_id, sp.kind, sp.is_active, sp.rep_number, sp.created_at,
             u.username, u.full_name, u.email, r.name AS role
      FROM salespersons sp
      JOIN users u ON u.id = sp.user_id
      JOIN roles r ON r.id = u.role_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY u.full_name ASC
    `;
    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, salespersons: rows });
  } catch (err) {
    next(err);
  }
}

async function createSalesperson(req, res, next) {
  try {
    const { userId, kind } = req.body;

    const { rows: urows } = await pool.query(
      `SELECT u.id, r.name AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.id = $1 AND u.is_active = TRUE`,
      [userId]
    );
    if (urows.length === 0) {
      return res.status(422).json({ success: false, message: 'User not found or inactive' });
    }
    const role = urows[0].role;
    if (kind === 'sales_rep' && role !== 'sales_rep') {
      return res.status(422).json({ success: false, message: 'User role must be sales_rep for this kind' });
    }
    if (kind === 'agent' && role !== 'agent') {
      return res.status(422).json({ success: false, message: 'User role must be agent for this kind' });
    }

    const { rows } = await pool.query(
      `INSERT INTO salespersons (user_id, kind)
       VALUES ($1, $2)
       RETURNING id, user_id, kind, is_active, created_at`,
      [userId, kind]
    );
    return res.status(201).json({ success: true, message: 'Salesperson created', salesperson: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: 'This user is already linked to a salesperson record' });
    }
    next(err);
  }
}

async function updateSalesperson(req, res, next) {
  try {
    const { isActive } = req.body;
    // billing_store: default rep billing pool ('van' | 'pre'). Only accept valid values;
    // anything else leaves the current value unchanged.
    const billingStore =
      req.body.billingStore === 'van' || req.body.billingStore === 'pre'
        ? req.body.billingStore
        : null;
    const { rows } = await pool.query(
      `UPDATE salespersons
         SET is_active = COALESCE($2, is_active),
             billing_store = COALESCE($3, billing_store),
             updated_at = NOW()
       WHERE id = $1
       RETURNING id, user_id, kind, is_active, billing_store, updated_at`,
      [req.params.id, isActive, billingStore]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    return res.json({ success: true, salesperson: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function fetchSalespersonRow(id) {
  const { rows } = await pool.query(
    `SELECT sp.id, sp.user_id, sp.kind, sp.is_active, sp.rep_number,
            COALESCE(sp.billing_store, 'van') AS billing_store,
            sp.created_at, sp.updated_at,
            u.username, u.full_name, u.email, u.is_active AS user_is_active, r.name AS role
     FROM salespersons sp
     JOIN users u ON u.id = sp.user_id
     JOIN roles r ON r.id = u.role_id
     WHERE sp.id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function getSalesperson(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, message: 'Invalid id' });
    }
    const row = await fetchSalespersonRow(id);
    if (!row) {
      return res.status(404).json({ success: false, message: 'Salesperson not found' });
    }
    return res.json({ success: true, salesperson: row });
  } catch (err) {
    next(err);
  }
}

async function getSalespersonProfile(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, message: 'Invalid id' });
    }
    const sp = await fetchSalespersonRow(id);
    if (!sp) {
      return res.status(404).json({ success: false, message: 'Salesperson not found' });
    }

    const today = new Date().toISOString().slice(0, 10);
    const isSalesRep = sp.kind === 'sales_rep';

    const [
      routesRes,
      shopsRes,
      vanStockRes,
      arRes,
      todayInvRes,
      handoverRes,
      returnsRes,
      preOrdersRes,
      messagesRes,
      loadingRes,
      advancesRes,
      expensesRes,
    ] = await Promise.all([
      pool.query(
        `SELECT id, name, region, created_at,
                (SELECT COUNT(*)::int FROM shops sh WHERE sh.route_id = sr.id AND sh.is_active = TRUE) AS shop_count
         FROM sales_routes sr
         WHERE sr.assigned_salesperson_id = $1
         ORDER BY sr.name ASC`,
        [id]
      ),
      pool.query(
        `SELECT COUNT(*)::int AS cnt FROM shops sh
         JOIN sales_routes sr ON sr.id = sh.route_id
         WHERE sr.assigned_salesperson_id = $1 AND sh.is_active = TRUE`,
        [id]
      ),
      pool.query(
        `SELECT COUNT(DISTINCT sb.product_id)::int AS sku_count,
                COALESCE(SUM(sb.qty_available), 0)::numeric AS total_qty
         FROM stock_batches sb
         WHERE sb.store_type = 'rep' AND sb.salesperson_id = $1 AND sb.qty_available > 0`,
        [id]
      ),
      isSalesRep
        ? pool.query(
            `SELECT COALESCE(SUM(ci.balance_due), 0)::numeric AS open_ar,
                    COUNT(*)::int AS open_invoice_count
             FROM customer_invoices ci
             JOIN shops sh ON sh.id = ci.shop_id
             JOIN sales_routes sr ON sr.id = sh.route_id
             WHERE sr.assigned_salesperson_id = $1
               AND ci.status IN ('open', 'partial')
               AND ci.balance_due > 0`,
            [id]
          )
        : Promise.resolve({ rows: [{ open_ar: 0, open_invoice_count: 0 }] }),
      pool.query(
        `SELECT COUNT(*)::int AS invoice_count,
                COALESCE(SUM(ci.total_amount), 0)::numeric AS total_invoiced,
                COALESCE(SUM(ci.amount_paid), 0)::numeric AS total_collected
         FROM customer_invoices ci
         JOIN shops sh ON sh.id = ci.shop_id
         JOIN sales_routes sr ON sr.id = sh.route_id
         WHERE sr.assigned_salesperson_id = $1
           AND ci.invoice_date::date = $2::date
           AND ci.status != 'cancelled'`,
        [id, today]
      ),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'open')::int AS pending,
                COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected
         FROM rep_cash_handovers WHERE salesperson_id = $1`,
        [id]
      ),
      pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM customer_returns WHERE salesperson_id = $1 AND status = 'pending') +
           (SELECT COUNT(*)::int FROM rep_pos_returns WHERE salesperson_id = $1 AND status = 'pending' AND voided_at IS NULL)
           AS pending_count`,
        [id]
      ),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE status IN ('draft', 'open'))::int AS open_count,
                COUNT(*) FILTER (WHERE status = 'submitted')::int AS submitted_count
         FROM sales_references WHERE salesperson_id = $1`,
        [id]
      ),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE rn.is_read = FALSE)::int AS unread
         FROM rep_notes rn
         WHERE rn.user_id = $1 AND rn.type = 'admin'`,
        [sp.user_id]
      ),
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE status = 'draft')::int AS draft,
                COUNT(*) FILTER (WHERE status = 'approved')::int AS approved
         FROM loading_sheets WHERE salesperson_id = $1`,
        [id]
      ),
      pool.query(
        `SELECT COALESCE(SUM(amount), 0)::numeric AS month_total
         FROM rep_cash_advances
         WHERE salesperson_id = $1
           AND advance_date >= date_trunc('month', CURRENT_DATE)::date`,
        [id]
      ),
      pool.query(
        `SELECT COALESCE(SUM(amount), 0)::numeric AS month_total,
                COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_count
         FROM distribution_expenses WHERE salesperson_id = $1
           AND expense_date >= date_trunc('month', CURRENT_DATE)::date`,
        [id]
      ),
    ]);

    const recentInvoices = isSalesRep
      ? (await pool.query(
          `SELECT ci.id, ci.invoice_number, ci.total_amount, ci.status, ci.invoice_date,
                  sh.name AS shop_name
           FROM customer_invoices ci
           JOIN shops sh ON sh.id = ci.shop_id
           JOIN sales_routes sr ON sr.id = sh.route_id
           WHERE sr.assigned_salesperson_id = $1 AND ci.status != 'cancelled'
           ORDER BY ci.invoice_date DESC, ci.id DESC LIMIT 5`,
          [id]
        )).rows
      : [];

    const recentPreOrders = (await pool.query(
      `SELECT sr.id, sr.status, sr.created_at, sh.name AS shop_name,
              ('PR-' || to_char(sr.created_at, 'YYYY') || '-' || LPAD(sr.id::text, 5, '0')) AS preorder_number
       FROM sales_references sr
       JOIN shops sh ON sh.id = sr.shop_id
       WHERE sr.salesperson_id = $1
       ORDER BY sr.created_at DESC LIMIT 5`,
      [id]
    )).rows;

    return res.json({
      success: true,
      salesperson: sp,
      kpis: {
        routeCount: routesRes.rows.length,
        shopCount: shopsRes.rows[0]?.cnt ?? 0,
        vanSkuCount: vanStockRes.rows[0]?.sku_count ?? 0,
        vanTotalQty: Number(vanStockRes.rows[0]?.total_qty ?? 0),
        openAr: Number(arRes.rows[0]?.open_ar ?? 0),
        openInvoiceCount: arRes.rows[0]?.open_invoice_count ?? 0,
        todayInvoiceCount: todayInvRes.rows[0]?.invoice_count ?? 0,
        todayInvoiced: Number(todayInvRes.rows[0]?.total_invoiced ?? 0),
        todayCollected: Number(todayInvRes.rows[0]?.total_collected ?? 0),
        pendingHandovers: handoverRes.rows[0]?.pending ?? 0,
        rejectedHandovers: handoverRes.rows[0]?.rejected ?? 0,
        pendingReturns: returnsRes.rows[0]?.pending_count ?? 0,
        openPreOrders: preOrdersRes.rows[0]?.open_count ?? 0,
        submittedPreOrders: preOrdersRes.rows[0]?.submitted_count ?? 0,
        unreadMessages: messagesRes.rows[0]?.unread ?? 0,
        draftLoadingSheets: loadingRes.rows[0]?.draft ?? 0,
        approvedLoadingSheets: loadingRes.rows[0]?.approved ?? 0,
        monthAdvanceTotal: Number(advancesRes.rows[0]?.month_total ?? 0),
        monthExpenseTotal: Number(expensesRes.rows[0]?.month_total ?? 0),
        pendingExpenses: expensesRes.rows[0]?.pending_count ?? 0,
      },
      routes: routesRes.rows,
      recentInvoices,
      recentPreOrders,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listSalespersons,
  createSalesperson,
  updateSalesperson,
  getSalespersonByUserId,
  getSalesperson,
  getSalespersonProfile,
};
