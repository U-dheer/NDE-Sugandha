import { loadingSheetApi } from '../../services/day7';
import { getIsOnline } from '../connectivity';
import { isOfflineWarehouseEnabled } from '../featureFlags';
import { repDb, DATASET_KEYS } from '../db';
import { setMeta } from './meta.repo';

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

/**
 * @returns {Promise<{ loadingSheets: object[], fromCache: boolean }>}
 */
export async function listLoadingSheets() {
  if (!isOfflineWarehouseEnabled()) {
    const res = await loadingSheetApi.list({});
    return { loadingSheets: res.data?.loadingSheets ?? [], fromCache: false };
  }

  if (canReachServer()) {
    try {
      const res = await loadingSheetApi.list({});
      const loadingSheets = res.data?.loadingSheets ?? [];
      await repDb.transaction('rw', repDb.loading_sheets, async () => {
        await repDb.loading_sheets.clear();
        if (loadingSheets.length) await repDb.loading_sheets.bulkPut(loadingSheets);
      });
      await setMeta(DATASET_KEYS.loadingSheets, new Date().toISOString());
      return { loadingSheets, fromCache: false };
    } catch (err) {
      const cached = await repDb.loading_sheets.toArray();
      if (cached.length) return { loadingSheets: cached, fromCache: true };
      throw err;
    }
  }

  const cached = await repDb.loading_sheets.toArray();
  return { loadingSheets: cached, fromCache: true };
}

/**
 * @param {string|number} id
 * @returns {Promise<{ loadingSheet: object, items: object[], fromCache: boolean }>}
 */
export async function getLoadingSheet(id) {
  const sid = Number.parseInt(String(id), 10);
  if (!Number.isFinite(sid)) {
    throw new Error('Invalid loading sheet id');
  }

  if (!isOfflineWarehouseEnabled()) {
    const res = await loadingSheetApi.get(sid);
    return {
      loadingSheet: res.data?.loadingSheet,
      items: res.data?.items ?? [],
      fromCache: false,
    };
  }

  if (canReachServer()) {
    try {
      const res = await loadingSheetApi.get(sid);
      const loadingSheet = res.data?.loadingSheet;
      const items = res.data?.items ?? [];
      if (loadingSheet) {
        await repDb.loading_sheet_details.put({ sheet_id: sid, loadingSheet, items });
      }
      return { loadingSheet, items, fromCache: false };
    } catch (err) {
      const cached = await repDb.loading_sheet_details.get(sid);
      if (cached?.loadingSheet) {
        return {
          loadingSheet: cached.loadingSheet,
          items: cached.items || [],
          fromCache: true,
        };
      }
      throw err;
    }
  }

  const cached = await repDb.loading_sheet_details.get(sid);
  if (!cached?.loadingSheet) {
    const err = new Error('Loading sheet not available offline — refresh data when online');
    err.offline = true;
    throw err;
  }
  return {
    loadingSheet: cached.loadingSheet,
    items: cached.items || [],
    fromCache: true,
  };
}
