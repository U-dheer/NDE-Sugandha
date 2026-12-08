/**
 * Rep KPI targets (admin-set) and achievement calculations.
 */

const pool = require('../config/db');

const PERIODS = ['daily', 'weekly', 'monthly'];

const KPI_DEFS = [
  {
    key: 'net_sales',
    label: 'Net Sales',
    valueType: 'amount',
    direction: 'higher',
    primary: true,
    hint: 'Invoice value minus returns in the period',
  },
  {
    key: 'visits',
    label: 'Visits',
    valueType: 'count',
    direction: 'higher',
    hint: 'Invoices + returns + payments + miss calls',
  },
  {
    key: 'shop_invoices',
    label: 'Shop Invoices',
    valueType: 'count',
    direction: 'higher',
    hint: 'Distinct shops invoiced in the period',
  },
  {
    key: 'outstanding_rate',
    label: 'Outstanding Rate',
    valueType: 'percent',
    direction: 'lower',
    hint: 'Outstanding AR as % of portfolio (max target)',
  },
  {
    key: 'due_over_28_days_pct',
    label: 'Due Over 28 Days %',
    valueType: 'percent',
    direction: 'lower',
    hint: 'Balance overdue 28+ days as % of total outstanding',
  },
  {
    key: 'cheque_return_value',
    label: 'Cheque Return Outstanding',
    valueType: 'amount',
    direction: 'lower',
    hint: 'Total value of bounced cheques (max target)',
  },
  {
    key: 'cheque_return_pct',
    label: 'Cheque Return %',
    valueType: 'percent',
    direction: 'lower',
    hint: 'Bounced cheque value as % of outstanding AR (max target)',
  },
  {
    key: 'high_value_invoices',
    label: 'High-Value Invoices',
    valueType: 'count',
    direction: 'higher',
    hint: 'Number of invoices above the high-value threshold (default LKR 2,500)',
  },
];

const KPI_KEYS = KPI_DEFS.map((d) => d.key);

function num(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function r2(x) {
  return Math.round(num(x) * 100) / 100;
}

function getKpiDef(key) {
  return KPI_DEFS.find((d) => d.key === key) || null;
}

function periodRange(period, asOfDate) {
  const asOf = asOfDate || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
  if (period === 'daily') {
    return { start: asOf, end: asOf, label: asOf };
  }
  if (period === 'weekly') {
    return {
      start: null,
      end: asOf,
      label: `week to ${asOf}`,
      useSqlWeek: true,
    };
  }
  return {
    start: null,
    end: asOf,
    label: `month to ${asOf}`,
    useSqlMonth: true,
  };
}

function achievementPercent(actual, target, direction) {
  const a = num(actual);
  const t = num(target);
  if (t <= 0) return a > 0 ? 100 : 0;
  if (direction === 'lower') {
    if (a <= 0) return 100;
    return Math.min(100, Math.round((t / a) * 100));
  }
  return Math.min(100, Math.round((a / t) * 100));
}

async function resolveSalespersonId({ salespersonId, userId }) {
  if (salespersonId) return salespersonId;
  if (!userId) return null;
  const { rows } = await pool.query(
    `SELECT id FROM salespersons WHERE user_id = $1 AND is_active = TRUE LIMIT 1`,
    [userId]
  );
  return rows[0]?.id ?? null;
}

async function getTargetsForSalesperson(salespersonId) {
  const { rows } = await pool.query(
    `SELECT period, kpi_key, target_value, updated_at
     FROM rep_kpi_targets
     WHERE salesperson_id = $1
     ORDER BY period, kpi_key`,
    [salespersonId]
  );
  const byPeriod = { daily: {}, weekly: {}, monthly: {} };
  for (const row of rows) {
    if (byPeriod[row.period]) {
      byPeriod[row.period][row.kpi_key] = num(row.target_value);
    }
  }
  return byPeriod;
}

async function saveTargetsForSalesperson(salespersonId, period, targets, userId) {
  if (!PERIODS.includes(period)) {
    const err = new Error('Invalid period');
    err.statusCode = 400;
    throw err;
  }
  if (!Array.isArray(targets)) {
    const err = new Error('targets must be an array');
    err.statusCode = 400;
    throw err;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const row of targets) {
      const key = row.kpiKey || row.kpi_key;
      if (!KPI_KEYS.includes(key)) continue;
      const value = num(row.targetValue ?? row.target_value);
      await client.query(
        `INSERT INTO rep_kpi_targets (salesperson_id, period, kpi_key, target_value, updated_by, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW())
         ON CONFLICT (salesperson_id, period, kpi_key)
         DO UPDATE SET target_value = EXCLUDED.target_value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        [salespersonId, period, key, value, userId]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  return getTargetsForSalesperson(salespersonId);
}

async function computeAchievements(salespersonId, period, asOfDate) {
  const range = periodRange(period, asOfDate);
  const p = [salespersonId];

  let dateFilterInv = '';
  let dateFilterRet = '';
  let dateFilterReceipt = '';
  let dateFilterLost = '';
  let dateFilterSales = '';

  if (period === 'daily') {
    p.push(range.end);
    dateFilterInv = ` AND ci.invoice_date::date = $2::date`;
    dateFilterRet = ` AND cr.created_at::date = $2::date`;
    dateFilterReceipt = ` AND rr.receipt_date = $2::date`;
    dateFilterLost = ` AND al.created_at::date = $2::date`;
    dateFilterSales = ` AND ci.invoice_date::date = $2::date`;
  } else if (period === 'weekly') {
    p.push(range.end);
    dateFilterInv = ` AND ci.invoice_date::date >= (date_trunc('week', $2::date))::date AND ci.invoice_date::date <= $2::date`;
    dateFilterRet = ` AND cr.created_at::date >= (date_trunc('week', $2::date))::date AND cr.created_at::date <= $2::date`;
    dateFilterReceipt = ` AND rr.receipt_date >= (date_trunc('week', $2::date))::date AND rr.receipt_date <= $2::date`;
    dateFilterLost = ` AND al.created_at::date >= (date_trunc('week', $2::date))::date AND al.created_at::date <= $2::date`;
    dateFilterSales = ` AND ci.invoice_date::date >= (date_trunc('week', $2::date))::date AND ci.invoice_date::date <= $2::date`;
  } else {
    p.push(range.end);
    dateFilterInv = ` AND ci.invoice_date::date >= date_trunc('month', $2::date)::date AND ci.invoice_date::date <= $2::date`;
    dateFilterRet = ` AND cr.created_at::date >= date_trunc('month', $2::date)::date AND cr.created_at::date <= $2::date`;
    dateFilterReceipt = ` AND rr.receipt_date >= date_trunc('month', $2::date)::date AND rr.receipt_date <= $2::date`;
    dateFilterLost = ` AND al.created_at::date >= date_trunc('month', $2::date)::date AND al.created_at::date <= $2::date`;
    dateFilterSales = ` AND ci.invoice_date::date >= date_trunc('month', $2::date)::date AND ci.invoice_date::date <= $2::date`;
  }

  const { rows: spRows } = await pool.query(
    `SELECT sp.id, sp.user_id FROM salespersons sp WHERE sp.id = $1`,
    [salespersonId]
  );
  const userId = spRows[0]?.user_id;

  const visitsSql = userId
    ? `SELECT
         (SELECT COUNT(*)::int FROM customer_invoices ci
          JOIN shops sh ON sh.id = ci.shop_id
          JOIN sales_routes sr ON sr.id = sh.route_id
          WHERE sr.assigned_salesperson_id = $1 AND ci.status != 'cancelled' ${dateFilterInv})
       + (SELECT COUNT(*)::int FROM customer_returns cr
          WHERE cr.salesperson_id = $1 ${dateFilterRet})
       + (SELECT COUNT(*)::int FROM rep_receipts rr
          WHERE rr.salesperson_id = $1 ${dateFilterReceipt})
       + (SELECT COUNT(*)::int FROM activity_log al
          WHERE al.user_id = $3 AND al.action = 'lost_call' ${dateFilterLost})
       AS visit_count`
    : `SELECT
         (SELECT COUNT(*)::int FROM customer_invoices ci
          JOIN shops sh ON sh.id = ci.shop_id
          JOIN sales_routes sr ON sr.id = sh.route_id
          WHERE sr.assigned_salesperson_id = $1 AND ci.status != 'cancelled' ${dateFilterInv})
       + (SELECT COUNT(*)::int FROM customer_returns cr
          WHERE cr.salesperson_id = $1 ${dateFilterRet})
       + (SELECT COUNT(*)::int FROM rep_receipts rr
          WHERE rr.salesperson_id = $1 ${dateFilterReceipt})
       AS visit_count`;

  const visitsParams = userId ? [...p, userId] : p;

  const [
    salesRes,
    visitsRes,
    shopInvRes,
    outstandingRes,
    due28Res,
    chequeRes,
    highValRes,
  ] = await Promise.all([
    pool.query(
      `SELECT
         COALESCE(SUM(ci.total_amount), 0)::numeric
         - COALESCE((
             SELECT SUM(crl.line_value)
             FROM customer_returns cr
             JOIN customer_return_lines crl ON crl.return_id = cr.id
             WHERE cr.salesperson_id = $1
               ${dateFilterRet}
           ), 0)::numeric AS total
       FROM customer_invoices ci
       JOIN shops sh ON sh.id = ci.shop_id
       JOIN sales_routes sr ON sr.id = sh.route_id
       WHERE sr.assigned_salesperson_id = $1
         AND ci.status != 'cancelled'
         ${dateFilterSales}`,
      p
    ),
    pool.query(visitsSql, visitsParams),
    pool.query(
      `SELECT COUNT(DISTINCT ci.shop_id)::int AS shop_count
       FROM customer_invoices ci
       JOIN shops sh ON sh.id = ci.shop_id
       JOIN sales_routes sr ON sr.id = sh.route_id
       WHERE sr.assigned_salesperson_id = $1
         AND ci.status != 'cancelled'
         AND ci.shop_id IS NOT NULL
         ${dateFilterInv}`,
      p
    ),
    pool.query(
      `SELECT COALESCE(SUM(ci.balance_due), 0)::numeric AS outstanding,
              COALESCE(SUM(ci.total_amount) FILTER (WHERE ci.status != 'cancelled'), 0)::numeric AS lifetime_sales
       FROM customer_invoices ci
       JOIN shops sh ON sh.id = ci.shop_id
       JOIN sales_routes sr ON sr.id = sh.route_id
       WHERE sr.assigned_salesperson_id = $1
         AND ci.status IN ('open', 'partial')
         AND ci.balance_due > 0`,
      [salespersonId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(ci.balance_due), 0)::numeric AS total_outstanding,
              COALESCE(SUM(ci.balance_due) FILTER (
                WHERE ci.due_date IS NOT NULL AND ci.due_date <= CURRENT_DATE - INTERVAL '28 days'
              ), 0)::numeric AS over_28
       FROM customer_invoices ci
       JOIN shops sh ON sh.id = ci.shop_id
       JOIN sales_routes sr ON sr.id = sh.route_id
       WHERE sr.assigned_salesperson_id = $1
         AND ci.status IN ('open', 'partial')
         AND ci.balance_due > 0`,
      [salespersonId]
    ),
    pool.query(
      `SELECT COALESCE(SUM(pdc.face_amount), 0)::numeric AS bounced_value
       FROM post_dated_cheques pdc
       JOIN customers c ON c.id = pdc.customer_id
       JOIN shops sh ON sh.customer_id = c.id AND sh.is_active IS NOT FALSE
       JOIN sales_routes sr ON sr.id = sh.route_id
       WHERE sr.assigned_salesperson_id = $1
         AND pdc.status = 'bounced'`,
      [salespersonId]
    ),
    pool.query(
      `SELECT COUNT(*)::int AS high_val_count
       FROM customer_invoices ci
       JOIN shops sh ON sh.id = ci.shop_id
       JOIN sales_routes sr ON sr.id = sh.route_id
       WHERE sr.assigned_salesperson_id = $1
         AND ci.status != 'cancelled'
         AND ci.total_amount >= 2500
         ${dateFilterInv}`,
      p
    ),
  ]);

  const netSales = r2(salesRes.rows[0]?.total);
  const visits = parseInt(visitsRes.rows[0]?.visit_count, 10) || 0;
  const shopInvoices = shopInvRes.rows[0]?.shop_count ?? 0;
  const outstanding = r2(outstandingRes.rows[0]?.outstanding);
  const lifetimeSales = r2(outstandingRes.rows[0]?.lifetime_sales);
  const totalOutstanding = r2(due28Res.rows[0]?.total_outstanding);
  const over28 = r2(due28Res.rows[0]?.over_28);
  const bouncedValue = r2(chequeRes.rows[0]?.bounced_value);
  const highValueInvoices = parseInt(highValRes.rows[0]?.high_val_count, 10) || 0;

  const outstandingRate = lifetimeSales + outstanding > 0
    ? r2((outstanding / (lifetimeSales + outstanding)) * 100)
    : 0;
  const dueOver28Pct = totalOutstanding > 0 ? r2((over28 / totalOutstanding) * 100) : 0;
  const chequeReturnPct = outstanding > 0 ? r2((bouncedValue / outstanding) * 100) : 0;

  const actuals = {
    net_sales: netSales,
    visits,
    shop_invoices: shopInvoices,
    outstanding_rate: outstandingRate,
    due_over_28_days_pct: dueOver28Pct,
    cheque_return_value: bouncedValue,
    cheque_return_pct: chequeReturnPct,
    high_value_invoices: highValueInvoices,
  };

  return { period, asOf: range.end, actuals };
}

async function getRepKpiDashboard({ salespersonId, userId, period, asOfDate }) {
  const spId = await resolveSalespersonId({ salespersonId, userId });
  if (!spId) {
    return { hasSalesperson: false, kpis: [], primary: null, targets: {} };
  }

  const [targets, achievement] = await Promise.all([
    getTargetsForSalesperson(spId),
    computeAchievements(spId, period, asOfDate),
  ]);

  const periodTargets = targets[period] || {};
  const kpis = KPI_DEFS.map((def) => {
    const actual = achievement.actuals[def.key] ?? 0;
    const target = periodTargets[def.key] ?? 0;
    return {
      key: def.key,
      label: def.label,
      valueType: def.valueType,
      direction: def.direction,
      hint: def.hint,
      actual,
      target,
      achievementPercent: achievementPercent(actual, target, def.direction),
    };
  });

  const primaryDef = KPI_DEFS.find((d) => d.primary) || KPI_DEFS[0];
  const primaryActual = achievement.actuals[primaryDef.key] ?? 0;
  const primaryTarget = periodTargets[primaryDef.key] ?? 0;

  return {
    hasSalesperson: true,
    salespersonId: spId,
    period,
    asOf: achievement.asOf,
    targets: periodTargets,
    kpis,
    primary: {
      key: primaryDef.key,
      label: primaryDef.label,
      valueType: primaryDef.valueType,
      direction: primaryDef.direction,
      actual: primaryActual,
      target: primaryTarget,
      achievementPercent: achievementPercent(primaryActual, primaryTarget, primaryDef.direction),
    },
  };
}

async function getDailyAchievementMatrix(salespersonId, month) {
  const targets = await getTargetsForSalesperson(salespersonId);
  const dailyTargets = targets.daily || {};

  const { rows: spRows } = await pool.query(
    `SELECT user_id FROM salespersons WHERE id = $1`,
    [salespersonId]
  );
  const userId = spRows[0]?.user_id;

  const [invRes, visitsRes] = await Promise.all([
    pool.query(
      `WITH daily_inv AS (
         SELECT ci.invoice_date::date AS day,
                SUM(ci.total_amount) AS inv_total,
                COUNT(DISTINCT ci.shop_id)::int AS shop_invoices,
                COUNT(*) FILTER (WHERE ci.total_amount >= 2500)::int AS high_value_invoices
           FROM customer_invoices ci
           JOIN shops sh ON sh.id = ci.shop_id
           JOIN sales_routes sr ON sr.id = sh.route_id
          WHERE sr.assigned_salesperson_id = $1
            AND ci.status != 'cancelled'
            AND to_char(ci.invoice_date, 'YYYY-MM') = $2
          GROUP BY ci.invoice_date::date
       ),
       daily_ret AS (
         SELECT cr.created_at::date AS day, COALESCE(SUM(crl.line_value), 0) AS return_total
           FROM customer_returns cr
           JOIN customer_return_lines crl ON crl.return_id = cr.id
          WHERE cr.salesperson_id = $1
            AND to_char(cr.created_at, 'YYYY-MM') = $2
          GROUP BY cr.created_at::date
       )
       SELECT di.day,
              (COALESCE(di.inv_total, 0) - COALESCE(dr.return_total, 0))::numeric AS net_sales,
              di.shop_invoices,
              di.high_value_invoices
         FROM daily_inv di
         LEFT JOIN daily_ret dr ON dr.day = di.day
        ORDER BY di.day`,
      [salespersonId, month]
    ),
    pool.query(
      userId
        ? `SELECT day, SUM(cnt)::int AS visits FROM (
             SELECT ci.invoice_date::date AS day, COUNT(*) AS cnt
               FROM customer_invoices ci JOIN shops sh ON sh.id=ci.shop_id JOIN sales_routes sr ON sr.id=sh.route_id
              WHERE sr.assigned_salesperson_id=$1 AND ci.status!='cancelled' AND to_char(ci.invoice_date,'YYYY-MM')=$2
              GROUP BY ci.invoice_date::date
             UNION ALL
             SELECT cr.created_at::date, COUNT(*) FROM customer_returns cr
              WHERE cr.salesperson_id=$1 AND to_char(cr.created_at,'YYYY-MM')=$2
              GROUP BY cr.created_at::date
             UNION ALL
             SELECT rr.receipt_date, COUNT(*) FROM rep_receipts rr
              WHERE rr.salesperson_id=$1 AND to_char(rr.receipt_date,'YYYY-MM')=$2
              GROUP BY rr.receipt_date
             UNION ALL
             SELECT al.created_at::date, COUNT(*) FROM activity_log al
              WHERE al.user_id=$3 AND al.action='lost_call' AND to_char(al.created_at,'YYYY-MM')=$2
              GROUP BY al.created_at::date
           ) sub GROUP BY day ORDER BY day`
        : `SELECT day, SUM(cnt)::int AS visits FROM (
             SELECT ci.invoice_date::date AS day, COUNT(*) AS cnt
               FROM customer_invoices ci JOIN shops sh ON sh.id=ci.shop_id JOIN sales_routes sr ON sr.id=sh.route_id
              WHERE sr.assigned_salesperson_id=$1 AND ci.status!='cancelled' AND to_char(ci.invoice_date,'YYYY-MM')=$2
              GROUP BY ci.invoice_date::date
             UNION ALL
             SELECT cr.created_at::date, COUNT(*) FROM customer_returns cr
              WHERE cr.salesperson_id=$1 AND to_char(cr.created_at,'YYYY-MM')=$2
              GROUP BY cr.created_at::date
             UNION ALL
             SELECT rr.receipt_date, COUNT(*) FROM rep_receipts rr
              WHERE rr.salesperson_id=$1 AND to_char(rr.receipt_date,'YYYY-MM')=$2
              GROUP BY rr.receipt_date
           ) sub GROUP BY day ORDER BY day`,
      userId ? [salespersonId, month, userId] : [salespersonId, month]
    ),
  ]);

  const byDate = {};
  for (const row of invRes.rows) {
    const d = String(row.day).slice(0, 10);
    byDate[d] = { date: d, net_sales: Number(row.net_sales), shop_invoices: row.shop_invoices, high_value_invoices: row.high_value_invoices, visits: 0 };
  }
  for (const row of visitsRes.rows) {
    const d = String(row.day).slice(0, 10);
    if (byDate[d]) byDate[d].visits = row.visits;
    else byDate[d] = { date: d, net_sales: 0, shop_invoices: 0, high_value_invoices: 0, visits: row.visits };
  }

  const [year, mon] = month.split('-').map(Number);
  const daysInMonth = new Date(year, mon, 0).getDate();
  const days = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${year}-${String(mon).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    days.push(byDate[dateStr] || { date: dateStr, net_sales: 0, shop_invoices: 0, high_value_invoices: 0, visits: 0 });
  }

  return {
    salespersonId,
    month,
    dailyTargets: {
      net_sales: num(dailyTargets.net_sales),
      visits: num(dailyTargets.visits),
      shop_invoices: num(dailyTargets.shop_invoices),
      high_value_invoices: num(dailyTargets.high_value_invoices),
    },
    days,
  };
}

module.exports = {
  KPI_DEFS,
  KPI_KEYS,
  PERIODS,
  getKpiDef,
  getTargetsForSalesperson,
  saveTargetsForSalesperson,
  computeAchievements,
  getRepKpiDashboard,
  achievementPercent,
  getDailyAchievementMatrix,
};
