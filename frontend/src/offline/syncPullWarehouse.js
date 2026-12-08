/**
 * Phase 5 — warehouse pull after push / reconnect.
 */

import api from '../services/api';
import { getIsOnline } from './connectivity';
import { DATASET_KEYS } from './db';
import { getDeviceId } from './deviceId';
import { isOfflineWarehouseEnabled } from './featureFlags';
import { getMeta, setMeta } from './repositories/meta.repo';
import {
  countWarehouseChanges,
  mergeWarehousePullChanges,
} from './repositories/syncPullWarehouse.repo';
import { syncWarehousePackage } from './warehouseBootstrap';

const MAX_PULL_PAGES = 20;

function canPull() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

/**
 * @returns {Promise<{ loadingSheetChanges: number, unloadingChanges: number, poChanges: number, requiresFullRefresh: boolean } | null>}
 */
export async function pullWarehouseServerChanges() {
  if (!isOfflineWarehouseEnabled() || !canPull()) return null;

  const deviceId = await getDeviceId();
  let since = await getMeta(DATASET_KEYS.warehousePullCursor);
  let hasMore = true;
  let pages = 0;
  let requiresFullRefresh = false;

  const totals = {
    loadingSheetChanges: 0,
    unloadingChanges: 0,
    poChanges: 0,
  };

  while (hasMore && pages < MAX_PULL_PAGES) {
    pages += 1;
    const params = { deviceId };
    if (since) params.since = since;

    const response = await api.get('/sync/pull', { params });
    const data = response.data || {};
    const changes = data.changes || {};

    if (countWarehouseChanges(changes) > 0) {
      const merged = await mergeWarehousePullChanges(changes);
      totals.loadingSheetChanges += merged.loadingSheetChanges;
      totals.unloadingChanges += merged.unloadingChanges;
      totals.poChanges += merged.poChanges;
    }

    if (data.requiresFullRefresh) requiresFullRefresh = true;
    if (data.cursor) since = data.cursor;
    hasMore = Boolean(data.hasMore);
    if (!hasMore) break;
  }

  if (since) {
    await setMeta(DATASET_KEYS.warehousePullCursor, since);
  }
  await setMeta(DATASET_KEYS.lastPullAt, new Date().toISOString());

  if (requiresFullRefresh) {
    await syncWarehousePackage();
  }

  return {
    ...totals,
    requiresFullRefresh,
  };
}
