const pool = require('../config/db');
const { getBrandingDelta } = require('./branding.service');
const creditService = require('./customerCredit.service');
const { getSalespersonByUserId } = require('../controllers/salespersons.controller');

const PAGE_LIMIT = 500;
const DEFAULT_LOOKBACK_MS = 24 * 60 * 60 * 1000;

function parseSince(raw) {
  if (!raw) return new Date(Date.now() - DEFAULT_LOOKBACK_MS);
  const d = new Date(raw);
  if (!Number.isFinite(d.getTime())) {
    throw new Error('Invalid since timestamp');
  }
  return d;
}

function maxIso(dates) {
  let max = null;
  for (const raw of dates) {
    if (!raw) continue;
    const d = new Date(raw);
    if (!Number.isFinite(d.getTime())) continue;
    if (!max || d > max) max = d;
  }
  return max ? max.toISOString() : null;
}

async function resolveRepScope(user) {
  const sp = await getSalespersonByUserId(user.id);
  if (!sp) {
    return {
      salespersonId: null,
      shopIds: [],
      categoryIds: [],
      routeIds: [],
    };
  }

  const { rows: shops } = await pool.query(
    `SELECT s.id, s.customer_id, c.category_id, s.route_id, s.is_active,
            s.updated_at AS shop_updated_at, c.updated_at AS customer_updated_at
     FROM shops s
     JOIN customers c ON c.id = s.customer_id
     JOIN sales_routes sr ON sr.id = s.route_id
     WHERE sr.assigned_salesperson_id = $1`,
    [sp.id]
  );

  const shopIds = shops.map((r) => r.id);
  const categoryIds = [...new Set(shops.map((r) => r.category_id).filter(Boolean))];
  const routeIds = [...new Set(shops.map((r) => r.route_id).filter(Boolean))];

  return {
    salespersonId: sp.id,
    shopIds,
    categoryIds,
    routeIds,
    shops,
  };
}

async function pullProductCategoryPrices(since, categoryIds) {
  if (!categoryIds.length) return [];
  const { rows } = await pool.query(
    `SELECT pcp.product_id, pcp.category_id, pcp.billing_price, pcp.updated_at
     FROM product_category_prices pcp
     WHERE pcp.category_id = ANY($1::int[])
       AND pcp.updated_at > $2
     ORDER BY pcp.updated_at ASC
     LIMIT $3`,
    [categoryIds, since, PAGE_LIMIT]
  );
  return rows.map((r) => ({
    productId: r.product_id,
    categoryId: r.category_id,
    billingPrice: Number(r.billing_price),
    updatedAt: r.updated_at,
  }));
}

async function pullProducts(since, salespersonId) {
  const { rows } = await pool.query(
    `SELECT DISTINCT p.id, p.default_selling_price, p.retail_price, p.case_size,
            p.is_active, p.updated_at
     FROM products p
     WHERE p.updated_at > $1
       AND (
         p.is_active = TRUE
         OR EXISTS (
           SELECT 1 FROM stock_batches sb
           WHERE sb.product_id = p.id
             AND sb.store_type = 'rep'
             AND sb.salesperson_id = $2
         )
       )
     ORDER BY p.updated_at ASC
     LIMIT $3`,
    [since, salespersonId, PAGE_LIMIT]
  );
  return rows.map((r) => ({
    id: r.id,
    defaultSellingPrice: Number(r.default_selling_price ?? 0),
    retailPrice: Number(r.retail_price ?? 0),
    caseSize: r.case_size,
    isActive: r.is_active !== false,
    updatedAt: r.updated_at,
  }));
}

async function pullCustomerCategories(since, categoryIds) {
  if (!categoryIds.length) return [];
  const { rows } = await pool.query(
    `SELECT id, name, default_discount_percent, credit_limit, is_active, updated_at
     FROM customer_categories
     WHERE id = ANY($1::int[]) AND updated_at > $2
     ORDER BY updated_at ASC
     LIMIT $3`,
    [categoryIds, since, PAGE_LIMIT]
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    default_discount_percent: Number(r.default_discount_percent ?? 0),
    credit_limit: Number(r.credit_limit ?? 0),
    is_active: r.is_active !== false,
    updated_at: r.updated_at,
  }));
}

async function pullRepStockBatches(since, salespersonId) {
  if (!salespersonId) return [];
  const { rows } = await pool.query(
    `SELECT sb.id, sb.product_id, sb.batch_no, sb.qty_available, sb.cost_price,
            sb.expiry_date, sb.salesperson_id, sb.updated_at, sb.created_at,
            p.name AS product_name, p.sku, p.category, p.unit, p.reorder_level, p.retail_price
     FROM stock_batches sb
     JOIN products p ON p.id = sb.product_id
     WHERE sb.store_type = 'rep'
       AND sb.salesperson_id = $1
       AND sb.updated_at > $2
     ORDER BY sb.updated_at ASC
     LIMIT $3`,
    [salespersonId, since, PAGE_LIMIT]
  );
  return rows.map((r) => ({
    id: r.id,
    product_id: r.product_id,
    product_name: r.product_name,
    sku: r.sku,
    category: r.category,
    unit: r.unit,
    reorder_level: r.reorder_level,
    retail_price: r.retail_price,
    batch_no: r.batch_no,
    store_type: 'rep',
    qty_available: Number(r.qty_available),
    cost_price: Number(r.cost_price),
    expiry_date: r.expiry_date,
    salesperson_id: r.salesperson_id,
    created_at: r.created_at,
    updated_at: r.updated_at,
    deleted: Number(r.qty_available) <= 0,
  }));
}

async function pullShopsWithCredit(since, shopIds) {
  if (!shopIds.length) return [];

  const { rows } = await pool.query(
    `SELECT s.id, s.name, s.owner_name, s.phone, s.email, s.address,
            s.shop_number, s.whatsapp_number, s.latitude, s.longitude,
            s.customer_id, s.route_id, s.next_visit_date, s.is_active,
            s.max_discount_percent, s.updated_at AS shop_updated_at,
            c.credit_limit, c.category_id, c.advance_balance, c.updated_at AS customer_updated_at,
            cc.name AS category_name, cc.default_discount_percent
     FROM shops s
     JOIN customers c ON c.id = s.customer_id
     JOIN customer_categories cc ON cc.id = c.category_id
     WHERE s.id = ANY($1::int[])
       AND (
         s.updated_at > $2
         OR c.updated_at > $2
         OR EXISTS (
           SELECT 1 FROM customer_invoices ci
           WHERE ci.shop_id = s.id AND ci.updated_at > $2
         )
       )
     ORDER BY GREATEST(s.updated_at, c.updated_at) ASC
     LIMIT $3`,
    [shopIds, since, PAGE_LIMIT]
  );

  const out = [];
  for (const row of rows) {
    const credit = await creditService.getCreditSummary(row.customer_id);
    out.push({
      id: row.id,
      name: row.name,
      owner_name: row.owner_name,
      phone: row.phone,
      email: row.email,
      address: row.address,
      shop_number: row.shop_number,
      whatsapp_number: row.whatsapp_number,
      latitude: row.latitude != null ? Number(row.latitude) : null,
      longitude: row.longitude != null ? Number(row.longitude) : null,
      customer_id: row.customer_id,
      route_id: row.route_id,
      next_visit_date: row.next_visit_date,
      is_active: row.is_active !== false,
      max_discount_percent: row.max_discount_percent,
      credit_limit: Number(row.credit_limit ?? 0),
      category_id: row.category_id,
      category_name: row.category_name,
      default_discount_percent: Number(row.default_discount_percent ?? 0),
      advance_balance: Number(row.advance_balance ?? 0),
      outstanding_balance: credit?.outstanding_balance ?? 0,
      available_credit: credit?.available_credit ?? 0,
      is_overdue: credit?.is_overdue ?? false,
      updatedAt: maxIso([row.shop_updated_at, row.customer_updated_at]),
    });
  }
  return out;
}

async function detectRequiresFullRefresh(since, scope) {
  if (!scope.salespersonId) return false;

  const deactivated = scope.shops?.some((s) => s.is_active === false);
  if (deactivated) return true;

  if (!scope.routeIds.length) return false;

  const { rows } = await pool.query(
    `SELECT 1 FROM sales_routes
     WHERE id = ANY($1::int[]) AND updated_at > $2
     LIMIT 1`,
    [scope.routeIds, since]
  );
  return rows.length > 0;
}

/**
 * @param {{ since?: string, user: object }} input
 */
async function pullChanges({ since: sinceRaw, user }) {
  const since = parseSince(sinceRaw);
  const scope = await resolveRepScope(user);

  if (!scope.salespersonId) {
    const branding = await getBrandingDelta(since);
    return {
      success: true,
      cursor: since.toISOString(),
      hasMore: false,
      requiresFullRefresh: false,
      changes: {
        productCategoryPrices: [],
        products: [],
        customerCategories: [],
        repStockBatches: [],
        shops: [],
      },
      branding: branding || undefined,
    };
  }

  const [
    productCategoryPrices,
    products,
    customerCategories,
    repStockBatches,
    shops,
    requiresFullRefresh,
    branding,
  ] = await Promise.all([
    pullProductCategoryPrices(since, scope.categoryIds),
    pullProducts(since, scope.salespersonId),
    pullCustomerCategories(since, scope.categoryIds),
    pullRepStockBatches(since, scope.salespersonId),
    pullShopsWithCredit(since, scope.shopIds),
    detectRequiresFullRefresh(since, scope),
    getBrandingDelta(since),
  ]);

  const allTimestamps = [
    ...productCategoryPrices.map((r) => r.updatedAt),
    ...products.map((r) => r.updatedAt),
    ...customerCategories.map((r) => r.updated_at),
    ...repStockBatches.map((r) => r.updated_at),
    ...shops.map((r) => r.updatedAt),
    branding?.updatedAt,
  ].filter(Boolean);

  const hasMore =
    productCategoryPrices.length >= PAGE_LIMIT
    || products.length >= PAGE_LIMIT
    || customerCategories.length >= PAGE_LIMIT
    || repStockBatches.length >= PAGE_LIMIT
    || shops.length >= PAGE_LIMIT;

  const cursor = maxIso(allTimestamps) || since.toISOString();

  return {
    success: true,
    cursor,
    hasMore,
    requiresFullRefresh,
    changes: {
      productCategoryPrices,
      products,
      customerCategories,
      repStockBatches,
      shops,
    },
    branding: branding || undefined,
  };
}

module.exports = {
  pullChanges,
  PAGE_LIMIT,
};
