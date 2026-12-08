/**
 * Phase 4 — pull server deltas after push / on reconnect.
 */

import api from '../services/api';
import { getAuth } from './authStore';
import { getIsOnline } from './connectivity';
import { DATASET_KEYS } from './db';
import { getDeviceId } from './deviceId';
import { isOfflineWarehouseEnabled, isWarehouseRole } from './featureFlags';
import { getMeta, setMeta } from './repositories/meta.repo';
import { countChanges, mergePullChanges } from './repositories/syncPull.repo';
import { refreshAffectedShopProducts } from './repositories/products.repo';
import { syncRepPackage } from './repBootstrap';
import { pullWarehouseServerChanges } from './syncPullWarehouse';

function canPull() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

/** Set pull cursor after full bootstrap so first pull only gets post-bootstrap deltas. */
export async function setPullCursorFromBootstrap(isoTimestamp = new Date().toISOString()) {
  await setMeta(DATASET_KEYS.lastPullCursor, isoTimestamp);
}

const MAX_PULL_PAGES = 20;

/**
 * @returns {Promise<{ priceChanges: number, stockChanges: number, shopChanges: number, requiresFullRefresh: boolean } | null>}
 */
export async function pullServerChanges() {
  if (!canPull()) return null;

  const auth = await getAuth();
  const role = auth?.user?.role;
  if (isOfflineWarehouseEnabled() && isWarehouseRole(role)) {
    const wh = await pullWarehouseServerChanges();
    if (wh && (wh.loadingSheetChanges || wh.unloadingChanges || wh.poChanges)) {
      window.dispatchEvent(new CustomEvent('vdrex:pullUpdated', { detail: wh }));
    }
    return wh;
  }

  const deviceId = await getDeviceId();
  let since = await getMeta(DATASET_KEYS.lastPullCursor);
  let hasMore = true;
  let requiresFullRefresh = false;
  let pages = 0;

  const totals = {
    priceChanges: 0,
    stockChanges: 0,
    shopChanges: 0,
    affectedShopIds: [],
  };

  while (hasMore && pages < MAX_PULL_PAGES) {
    pages += 1;
    const params = { deviceId };
    if (since) params.since = since;

    const response = await api.get('/sync/pull', { params });
    const data = response.data || {};
    const changes = data.changes || {};

    if (countChanges(changes) > 0 || data.branding) {
      const merged = await mergePullChanges(changes, data.branding);
      totals.priceChanges += merged.priceChanges;
      totals.stockChanges += merged.stockChanges;
      totals.shopChanges += merged.shopChanges;
      totals.affectedShopIds = [
        ...new Set([...totals.affectedShopIds, ...merged.affectedShopIds]),
      ];
    }

    if (data.requiresFullRefresh) requiresFullRefresh = true;
    if (data.cursor) since = data.cursor;
    hasMore = Boolean(data.hasMore);
    if (!hasMore) break;
  }

  if (since) {
    await setMeta(DATASET_KEYS.lastPullCursor, since);
  }
  await setMeta(DATASET_KEYS.lastPullAt, new Date().toISOString());

  if (requiresFullRefresh) {
    await syncRepPackage();
  } else if (totals.affectedShopIds.length > 0) {
    await refreshAffectedShopProducts(totals.affectedShopIds, 20);
  }

  return {
    priceChanges: totals.priceChanges,
    stockChanges: totals.stockChanges,
    shopChanges: totals.shopChanges,
    requiresFullRefresh,
  };
}
