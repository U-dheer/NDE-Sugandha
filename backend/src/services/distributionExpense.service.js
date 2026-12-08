/**
 * Day 10 — Distribution expenses CRUD + aggregates.
 */

const pool = require('../config/db');

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

async function assertRouteForSalesperson({ routeId, salespersonId, client = pool }) {
  const { rows } = await client.query(
    `SELECT id FROM sales_routes WHERE id = $1 AND assigned_salesperson_id = $2`,
    [routeId, salespersonId]
  );
  return rows.length > 0;
}

async function listExpenses({ startDate, endDate, salespersonId, routeId, status, client = pool }) {
  const p = [];
  let w = ' WHERE 1=1 ';
  let i = 1;
  if (startDate) {
    w += ` AND de.expense_date >= $${i++}::date`;
    p.push(startDate);
  }
  if (endDate) {
    w += ` AND de.expense_date <= $${i++}::date`;
    p.push(endDate);
  }
  if (salespersonId != null) {
    w += ` AND de.salesperson_id = $${i++}`;
    p.push(salespersonId);
  }
  if (routeId != null) {
    w += ` AND de.route_id = $${i++}`;
    p.push(routeId);
  }
  if (status) {
    w += ` AND de.status = $${i++}`;
    p.push(status);
  }

  const { rows } = await client.query(
    `SELECT de.*,
            u.full_name AS created_by_name,
            ru.full_name AS reviewed_by_name,
            sr.name AS route_name,
            spu.full_name AS salesperson_name
     FROM distribution_expenses de
     JOIN users u ON u.id = de.created_by_user_id
     LEFT JOIN users ru ON ru.id = de.reviewed_by_user_id
     JOIN sales_routes sr ON sr.id = de.route_id
     JOIN salespersons sp ON sp.id = de.salesperson_id
     JOIN users spu ON spu.id = sp.user_id
     ${w}
     ORDER BY de.expense_date DESC, de.id DESC
     LIMIT 2000`,
    p
  );
  return rows;
}

async function createExpense({
  client,
  salespersonId,
  routeId,
  expenseDate,
  expenseType,
  amount,
  notes,
  userId,
  status = 'pending',
}) {
  const ok = await assertRouteForSalesperson({ routeId, salespersonId, client });
  if (!ok) {
    const err = new Error('Route does not belong to this salesperson');
    err.statusCode = 400;
    throw err;
  }
  const { rows } = await client.query(
    `INSERT INTO distribution_expenses (
       salesperson_id, route_id, expense_date, expense_type, amount, notes,
       status, created_by_user_id
     ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8)
     RETURNING *`,
    [salespersonId, routeId, expenseDate, expenseType, round2(amount), notes || null, status, userId]
  );
  return rows[0];
}

async function reviewExpense({ client, id, reviewerUserId, status, rejectionReason }) {
  const { rows } = await client.query(`SELECT * FROM distribution_expenses WHERE id = $1 FOR UPDATE`, [id]);
  if (!rows.length) {
    const err = new Error('Expense not found');
    err.statusCode = 404;
    throw err;
  }
  const row = rows[0];
  if (row.status !== 'pending') {
    const err = new Error('Only pending expenses can be reviewed');
    err.statusCode = 400;
    throw err;
  }
  if (!['approved', 'rejected'].includes(status)) {
    const err = new Error('status must be approved or rejected');
    err.statusCode = 400;
    throw err;
  }
  if (status === 'rejected' && !(rejectionReason || '').trim()) {
    const err = new Error('rejectionReason required when rejecting');
    err.statusCode = 400;
    throw err;
  }

  await client.query(
    `UPDATE distribution_expenses
     SET status = $2,
         rejection_reason = $3,
         reviewed_by_user_id = $4,
         reviewed_at = NOW(),
         updated_at = NOW()
     WHERE id = $1`,
    [id, status, status === 'rejected' ? rejectionReason.trim() : null, reviewerUserId]
  );
  const { rows: out } = await client.query(`SELECT * FROM distribution_expenses WHERE id = $1`, [id]);
  return out[0];
}

async function expenseAggregateReport({ startDate, endDate, client = pool }) {
  const { rows: byRep } = await client.query(
    `SELECT de.salesperson_id,
            u.full_name AS salesperson_name,
            SUM(de.amount)::numeric AS total_amount
     FROM distribution_expenses de
     JOIN salespersons sp ON sp.id = de.salesperson_id
     JOIN users u ON u.id = sp.user_id
     WHERE de.status = 'approved'
       AND de.expense_date >= $1::date AND de.expense_date <= $2::date
     GROUP BY de.salesperson_id, u.full_name
     ORDER BY total_amount DESC`,
    [startDate, endDate]
  );

  const { rows: byRoute } = await client.query(
    `SELECT de.route_id,
            sr.name AS route_name,
            SUM(de.amount)::numeric AS total_amount
     FROM distribution_expenses de
     JOIN sales_routes sr ON sr.id = de.route_id
     WHERE de.status = 'approved'
       AND de.expense_date >= $1::date AND de.expense_date <= $2::date
     GROUP BY de.route_id, sr.name
     ORDER BY total_amount DESC`,
    [startDate, endDate]
  );

  const { rows: byType } = await client.query(
    `SELECT de.expense_type,
            SUM(de.amount)::numeric AS total_amount
     FROM distribution_expenses de
     WHERE de.status = 'approved'
       AND de.expense_date >= $1::date AND de.expense_date <= $2::date
     GROUP BY de.expense_type
     ORDER BY total_amount DESC`,
    [startDate, endDate]
  );

  const { rows: salesTot } = await client.query(
    `SELECT COALESCE(SUM(ci.total_amount), 0)::numeric AS revenue
     FROM customer_invoices ci
     WHERE ci.status != 'cancelled'
       AND ci.invoice_date >= $1::date AND ci.invoice_date <= $2::date`,
    [startDate, endDate]
  );
  const revenue = parseFloat(salesTot[0]?.revenue ?? 0) || 0;
  const expTotal = byRep.reduce((s, r) => s + parseFloat(r.total_amount), 0);
  const cost_per_sale_ratio = revenue > 0 ? round2((expTotal / revenue) * 100) : null;

  return {
    by_rep: byRep.map((r) => ({
      salesperson_id: r.salesperson_id,
      salesperson_name: r.salesperson_name,
      total_amount: round2(parseFloat(r.total_amount)),
    })),
    by_route: byRoute.map((r) => ({
      route_id: r.route_id,
      route_name: r.route_name,
      total_amount: round2(parseFloat(r.total_amount)),
    })),
    by_expense_type: byType.map((r) => ({
      expense_type: r.expense_type,
      total_amount: round2(parseFloat(r.total_amount)),
    })),
    period_invoice_revenue: round2(revenue),
    total_approved_expenses: round2(expTotal),
    expense_to_revenue_percent: cost_per_sale_ratio,
  };
}

module.exports = {
  listExpenses,
  createExpense,
  reviewExpense,
  expenseAggregateReport,
  assertRouteForSalesperson,
};
