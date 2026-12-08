import { repDb, DATASET_KEYS } from '../db';

/** Phase 2 datasets included in rep package sync. */
export const REP_PACKAGE_DATASET_KEYS = [
  DATASET_KEYS.routes,
  DATASET_KEYS.shops,
  DATASET_KEYS.shopDetails,
  DATASET_KEYS.repStock,
  DATASET_KEYS.customerCategories,
];

export const WAREHOUSE_PACKAGE_DATASET_KEYS = [
  DATASET_KEYS.loadingSheets,
  DATASET_KEYS.unloadings,
  DATASET_KEYS.salespersons,
  DATASET_KEYS.repStockSnapshots,
  DATASET_KEYS.approvedPos,
  DATASET_KEYS.grnProducts,
];

/** @param {string} key */
export async function getMeta(key) {
  const row = await repDb.meta.get(key);
  return row?.value ?? null;
}

/** @param {string} key @param {unknown} value */
export async function setMeta(key, value) {
  await repDb.meta.put({ key, value });
}

/** @param {string} key @param {number} maxAgeMs */
export async function isMetaStale(key, maxAgeMs) {
  const raw = await getMeta(key);
  if (!raw || typeof raw !== 'string') return true;
  const ts = new Date(raw).getTime();
  if (!Number.isFinite(ts)) return true;
  return Date.now() - ts > maxAgeMs;
}

export const STALE_MS_24H = 24 * 60 * 60 * 1000;

/** @param {string|null|undefined} isoString */
export function formatSyncAge(isoString) {
  if (!isoString) return 'never';
  const ms = Date.now() - new Date(isoString).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'recently';
  if (ms < 60_000) return 'just now';
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(ms / 3_600_000);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(ms / 86_400_000);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

/**
 * Overall rep package sync freshness (oldest dataset wins).
 * @param {number} [maxAgeMs]
 */
export async function getRepPackageSyncStatus(maxAgeMs = STALE_MS_24H) {
  const entries = await Promise.all(
    REP_PACKAGE_DATASET_KEYS.map(async (key) => {
      const syncedAt = await getMeta(key);
      const stale = await isMetaStale(key, maxAgeMs);
      return { key, syncedAt, stale };
    })
  );

  const timestamps = entries
    .map((e) => (e.syncedAt ? new Date(e.syncedAt).getTime() : null))
    .filter((ts) => Number.isFinite(ts));

  const oldestAt = timestamps.length ? Math.min(...timestamps) : null;
  const neverSynced = timestamps.length === 0;
  const isStale = neverSynced || entries.some((e) => e.stale);

  return {
    entries,
    oldestSyncedAt: oldestAt ? new Date(oldestAt).toISOString() : null,
    neverSynced,
    isStale,
  };
}

/**
 * Warehouse package sync freshness.
 * @param {number} [maxAgeMs]
 */
export async function getWarehousePackageSyncStatus(maxAgeMs = STALE_MS_24H) {
  const entries = await Promise.all(
    WAREHOUSE_PACKAGE_DATASET_KEYS.map(async (key) => {
      const syncedAt = await getMeta(key);
      const stale = await isMetaStale(key, maxAgeMs);
      return { key, syncedAt, stale };
    })
  );

  const timestamps = entries
    .map((e) => (e.syncedAt ? new Date(e.syncedAt).getTime() : null))
    .filter((ts) => Number.isFinite(ts));

  const oldestAt = timestamps.length ? Math.min(...timestamps) : null;
  const neverSynced = timestamps.length === 0;
  const isStale = neverSynced || entries.some((e) => e.stale);

  return {
    entries,
    oldestSyncedAt: oldestAt ? new Date(oldestAt).toISOString() : null,
    neverSynced,
    isStale,
  };
}
