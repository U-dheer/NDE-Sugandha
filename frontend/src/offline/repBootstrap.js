/**
 * Phase 2 — download rep reference data when online (login + background refresh).
 */

import { getIsOnline } from './connectivity';
import { repDb, DATASET_KEYS } from './db';
import { salesRouteApi, shopApi } from '../services/day7';
import { stockApi } from '../services/day4';
import { customerCategoryApi } from '../services/day6';
import { cacheCustomerCategories } from './repositories/customerCategories.repo';
import { setMeta } from './repositories/meta.repo';
import { fetchAndStoreBranding } from './repositories/branding.repo';
import { replaceAllShops, replaceAllShopDetails } from './repositories/shops.repo';
import { replaceAllRepStockBatches } from './repositories/repStock.repo';

let _syncInProgress = false;

export function isRepPackageSyncing() {
  return _syncInProgress;
}

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

/** @param {object[]} routes */
async function syncShops(routes) {
  const allShops = [];
  for (const route of routes) {
    const res = await shopApi.list({
      routeId: route.id,
      is_active: 'true',
      limit: 500,
    });
    allShops.push(...(res.data?.shops ?? []));
  }
  await replaceAllShops(allShops);
  return allShops;
}

async function syncRepStock() {
  const res = await stockApi.listBatches({ storeType: 'rep' });
  const batches = res.data?.batches ?? [];
  await replaceAllRepStockBatches(batches);
  return batches.length;
}

async function syncCustomerCategories() {
  const res = await customerCategoryApi.list({ is_active: 'true' });
  const categories = res.data?.categories ?? [];
  await cacheCustomerCategories(categories);
  return categories.length;
}

/**
 * Download rep reference datasets (routes, shops, shop details, van stock).
 * @returns {Promise<{ routes: number, shops: number, shopDetails: number, repStock: number, categories: number } | null>}
 */
export async function syncRepPackage() {
  if (!canReachServer()) return null;
  if (_syncInProgress) return null;

  _syncInProgress = true;
  try {
    await repDb.open();
    const res = await salesRouteApi.list({ limit: 200 });
    const routes = res.data?.routes ?? [];
    await repDb.transaction('rw', repDb.routes, repDb.meta, async () => {
      await repDb.routes.clear();
      if (routes.length) await repDb.routes.bulkPut(routes);
      await setMeta(DATASET_KEYS.routes, new Date().toISOString());
    });

    // Categories first — needed for offline New Shop; must not wait on shop-details loop.
    const categoryCount = await syncCustomerCategories();

    let allShops = [];
    if (routes.length) {
      allShops = await syncShops(routes);
    } else {
      await replaceAllShops([]);
      await replaceAllShopDetails([]);
    }

    const shopDetailCount = allShops.length ? await replaceAllShopDetails(allShops) : 0;
    const repStockCount = await syncRepStock();

    try {
      await fetchAndStoreBranding();
      const { preloadReceiptBranding } = await import('../services/escpos');
      await preloadReceiptBranding();
    } catch {
      /* branding optional if API unreachable mid-sync */
    }

    const bootstrapAt = new Date().toISOString();
    await setMeta(DATASET_KEYS.lastPullCursor, bootstrapAt);

    return {
      routes: routes.length,
      shops: allShops.length,
      shopDetails: shopDetailCount,
      repStock: repStockCount,
      categories: categoryCount,
    };
  } finally {
    _syncInProgress = false;
  }
}

/** Fire-and-forget bootstrap for rep/agent roles. */
export function bootstrapRepDataIfOnline(role) {
  const isRep = role === 'sales_rep' || role === 'agent';
  if (!isRep || !canReachServer()) return;
  syncRepPackage().catch(() => {
    // Non-blocking — pages fall back to cache or API on demand
  });
}
