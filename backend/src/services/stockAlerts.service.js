const pool = require('../config/db');

const CACHE_TTL_MS = 60 * 1000;
const INTERVAL_MS = 5 * 60 * 1000;

const cache = {
  lowStock: [],
  expiry: [],
  updatedAt: null,
};

async function queryLowStock(client = pool) {
  const { rows } = await client.query(
    `SELECT p.id AS product_id, p.name AS product_name, p.category, p.unit, p.reorder_level,
            sb.store_type,
            COALESCE(SUM(sb.qty_available), 0) AS total_qty_available
     FROM products p
     JOIN stock_batches sb ON sb.product_id = p.id AND sb.qty_available > 0
     WHERE p.is_active = TRUE AND p.reorder_level > 0
       AND sb.store_type IN ('raw_material', 'finished_goods', 'marketing')
     GROUP BY p.id, p.name, p.category, p.unit, p.reorder_level, sb.store_type
     HAVING COALESCE(SUM(sb.qty_available), 0) < p.reorder_level
     ORDER BY (p.reorder_level - COALESCE(SUM(sb.qty_available), 0)) DESC, p.name ASC`
  );
  return rows;
}

async function queryExpiryAlerts(client = pool) {
  const { rows } = await client.query(
    `SELECT sb.id AS stock_batch_id, sb.product_id, p.name AS product_name, p.category,
            sb.batch_no, sb.store_type, sb.qty_available, sb.expiry_date,
            (sb.expiry_date - CURRENT_DATE) AS days_to_expiry
     FROM stock_batches sb
     JOIN products p ON p.id = sb.product_id
     WHERE sb.qty_available > 0
       AND sb.expiry_date IS NOT NULL
       AND sb.expiry_date <= CURRENT_DATE + INTERVAL '30 days'
     ORDER BY sb.expiry_date ASC, p.name ASC`
  );

  return rows.map((r) => {
    const days = Number(r.days_to_expiry);
    let severity = 'warning';
    if (days <= 0)  severity = 'expired';
    else if (days <= 7) severity = 'critical';
    return { ...r, severity };
  });
}

async function computeAlertsSnapshot(client = pool) {
  const [lowStock, expiry] = await Promise.all([
    queryLowStock(client),
    queryExpiryAlerts(client),
  ]);

  cache.lowStock = lowStock;
  cache.expiry = expiry;
  cache.updatedAt = new Date().toISOString();

  return { ...cache };
}

async function getAlertsSnapshot(forceRefresh = false) {
  const now = Date.now();
  const stale = !cache.updatedAt || (now - new Date(cache.updatedAt).getTime() > CACHE_TTL_MS);
  if (forceRefresh || stale) {
    return computeAlertsSnapshot(pool);
  }
  return { ...cache };
}

function startStockAlertScheduler() {
  computeAlertsSnapshot(pool).catch((err) => {
    console.error('Initial stock alert snapshot failed:', err.message);
  });

  setInterval(() => {
    computeAlertsSnapshot(pool).catch((err) => {
      console.error('Stock alert scheduler error:', err.message);
    });
  }, INTERVAL_MS);
}

module.exports = {
  getAlertsSnapshot,
  computeAlertsSnapshot,
  startStockAlertScheduler,
};
