import { repDb, DATASET_KEYS } from '../db';
import { setMeta } from './meta.repo';
import { refreshAffectedShopProducts, invalidateProductsForShops } from './products.repo';
import { mergeBrandingPull } from './branding.repo';

function countChanges(changes) {
  return (
    (changes.productCategoryPrices?.length || 0)
    + (changes.products?.length || 0)
    + (changes.customerCategories?.length || 0)
    + (changes.repStockBatches?.length || 0)
    + (changes.shops?.length || 0)
  );
}

async function mergeRepStockBatches(rows) {
  if (!rows?.length) return 0;
  await repDb.transaction('rw', repDb.rep_stock_batches, repDb.meta, async () => {
    for (const batch of rows) {
      if (batch.deleted) {
        await repDb.rep_stock_batches.delete(batch.id);
      } else {
        await repDb.rep_stock_batches.put(batch);
      }
    }
    await setMeta(DATASET_KEYS.repStock, new Date().toISOString());
  });
  return rows.length;
}

async function mergeCustomerCategories(rows) {
  if (!rows?.length) return { count: 0, categoryIds: [] };
  const categoryIds = rows.map((r) => r.id);
  await repDb.transaction('rw', repDb.customer_categories, repDb.meta, async () => {
    await repDb.customer_categories.bulkPut(rows);
    await setMeta(DATASET_KEYS.customerCategories, new Date().toISOString());
  });
  return { count: rows.length, categoryIds };
}

async function mergeShops(rows) {
  if (!rows?.length) return 0;
  await repDb.transaction('rw', repDb.shops, repDb.shop_details, repDb.meta, async () => {
    for (const row of rows) {
      const existing = await repDb.shops.get(row.id);
      const shopListRow = {
        ...(existing || {}),
        id: row.id,
        name: row.name,
        owner_name: row.owner_name,
        phone: row.phone,
        email: row.email,
        address: row.address,
        route_id: row.route_id,
        customer_id: row.customer_id,
        next_visit_date: row.next_visit_date,
        is_active: row.is_active,
        max_discount_percent: row.max_discount_percent,
        credit_limit: row.credit_limit,
        category_id: row.category_id,
        category_name: row.category_name,
        default_discount_percent: row.default_discount_percent,
      };
      await repDb.shops.put(shopListRow);

      const prevDetail = await repDb.shop_details.get(row.id);
      const credit = {
        credit_limit: row.credit_limit,
        outstanding_balance: row.outstanding_balance,
        available_credit: row.available_credit,
        is_overdue: row.is_overdue,
        category_discount_percent: row.default_discount_percent,
      };
      await repDb.shop_details.put({
        shop_id: row.id,
        shop: {
          ...(prevDetail?.shop || {}),
          ...shopListRow,
        },
        credit,
        graceDays: prevDetail?.graceDays ?? null,
        advance_balance: row.advance_balance,
      });
    }
    await setMeta(DATASET_KEYS.shops, new Date().toISOString());
    await setMeta(DATASET_KEYS.shopDetails, new Date().toISOString());
  });
  return rows.length;
}

async function mergeProductBasePrices(rows) {
  if (!rows?.length) return { count: 0, productIds: [], deactivatedProductIds: [] };
  const productIds = [];
  const deactivatedProductIds = [];

  await repDb.transaction('rw', repDb.products, async () => {
    for (const p of rows) {
      productIds.push(p.id);
      if (p.isActive === false) {
        deactivatedProductIds.push(p.id);
        const cached = await repDb.products.where('product_id').equals(p.id).toArray();
        if (cached.length) await repDb.products.bulkDelete(cached.map((r) => r.id));
        continue;
      }
      const cached = await repDb.products.where('product_id').equals(p.id).toArray();
      for (const row of cached) {
        await repDb.products.put({
          ...row,
          default_selling_price: p.defaultSellingPrice,
          retail_price: p.retailPrice,
          case_size: p.caseSize,
        });
      }
    }
  });

  return { count: rows.length, productIds, deactivatedProductIds };
}

async function shopsForCategories(categoryIds) {
  if (!categoryIds.length) return [];
  const shops = await repDb.shops.toArray();
  return shops
    .filter((s) => categoryIds.includes(Number(s.category_id)))
    .map((s) => s.id)
    .filter((id) => Number.isFinite(Number(id)));
}

/**
 * Apply one pull response changes object to Dexie.
 * @returns {Promise<{ priceChanges: number, stockChanges: number, shopChanges: number, affectedShopIds: number[] }>}
 */
export async function mergePullChanges(changes) {
  if (!changes) {
    return { priceChanges: 0, stockChanges: 0, shopChanges: 0, affectedShopIds: [] };
  }

  const stockChanges = await mergeRepStockBatches(changes.repStockBatches);
  const shopChanges = await mergeShops(changes.shops);

  const catMerge = await mergeCustomerCategories(changes.customerCategories);
  const productMerge = await mergeProductBasePrices(changes.products);

  const affectedCategoryIds = new Set([
    ...catMerge.categoryIds,
    ...(changes.productCategoryPrices || []).map((r) => r.categoryId),
  ]);

  const categoryShopIds = await shopsForCategories([...affectedCategoryIds]);
  const pullShopIds = (changes.shops || []).map((s) => s.id);
  const affectedShopIds = [...new Set([...categoryShopIds, ...pullShopIds])];

  if (changes.productCategoryPrices?.length || productMerge.productIds.length) {
    await invalidateProductsForShops(affectedShopIds);
  }

  const priceChanges =
    (changes.productCategoryPrices?.length || 0)
    + productMerge.count
    + catMerge.count;

  return {
    priceChanges,
    stockChanges,
    shopChanges,
    affectedShopIds,
  };
}

export { countChanges };
