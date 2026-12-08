import { ENTITY_TYPES, QUEUE_STATUS, repDb } from '../db';
import { setMeta, getMeta } from './meta.repo';
import { updateQueueItem } from './syncQueue.repo';

const TEMP_PREFIX = 'tmp-shop-';

/** @param {string|number|null|undefined} id */
export function isTempShopId(id) {
  const s = String(id ?? '').trim();
  if (!s) return false;
  if (s.startsWith(TEMP_PREFIX)) return true;
  const n = Number.parseInt(s, 10);
  return !Number.isFinite(n) || n < 1;
}

/** Normalize shop id for sync payloads — keep temp ids as strings. */
export function normalizeShopIdForPayload(shopId) {
  if (isTempShopId(shopId)) return String(shopId);
  const n = Number.parseInt(String(shopId), 10);
  return Number.isFinite(n) && n > 0 ? n : shopId;
}

/** Resolve temp id to server id after sync (if mapped). */
export async function resolveShopId(shopId) {
  if (!isTempShopId(shopId)) {
    const n = Number.parseInt(String(shopId), 10);
    return Number.isFinite(n) ? n : shopId;
  }
  const mapped = await getMeta(`tempShopMap:${shopId}`);
  if (mapped) {
    const n = Number.parseInt(String(mapped), 10);
    return Number.isFinite(n) ? n : mapped;
  }
  return shopId;
}

/** Find shop-create queue item for a temp shop id. */
export async function findShopCreateQueueByTempId(tempShopId) {
  const tid = String(tempShopId);
  const items = await repDb.sync_queue
    .where('entityType')
    .equals(ENTITY_TYPES.repShopCreate)
    .toArray();
  return (
    items.find(
      (i) =>
        String(i.entityId || '') === tid ||
        String(i.payload?.tempShopId || '') === tid
    ) || null
  );
}

/**
 * If shopId is a temp id, return dependency on its shop-create queue item.
 * @returns {Promise<{ shopId: string|number, dependencies: string[] }>}
 */
export async function resolveTempShopDependencies(shopId) {
  const normalized = normalizeShopIdForPayload(shopId);
  if (!isTempShopId(normalized)) {
    return { shopId: normalized, dependencies: [] };
  }
  const item = await findShopCreateQueueByTempId(normalized);
  if (!item) return { shopId: normalized, dependencies: [] };
  if (item.status === QUEUE_STATUS.synced) {
    const mapped = await resolveShopId(normalized);
    return { shopId: mapped, dependencies: [] };
  }
  return { shopId: normalized, dependencies: [item.id] };
}

/** Persist offline-created shop in local route list until server sync. */
export async function cacheQueuedShopLocally(payload, queueItemId, categoryName = null) {
  const tempId = payload.tempShopId;
  if (!tempId) return;

  await repDb.shops.put({
    id: tempId,
    route_id: payload.routeId,
    name: payload.name,
    owner_name: payload.ownerName || null,
    phone: payload.phone || null,
    email: payload.email || null,
    address: payload.address || null,
    category_id: payload.categoryId,
    category_name: categoryName || null,
    credit_limit: payload.creditLimit ?? 0,
    is_active: true,
    _queuedOffline: true,
    _queueItemId: queueItemId,
    _queueStatus: QUEUE_STATUS.pending,
  });
}

/** Sync queue status per temp shop id on a route (for list badges). */
export async function getQueuedShopStatusByRoute(routeId) {
  const rid = Number.parseInt(String(routeId), 10);
  const map = new Map();

  const items = await repDb.sync_queue
    .where('entityType')
    .equals(ENTITY_TYPES.repShopCreate)
    .toArray();

  for (const item of items) {
    const tempId = item.payload?.tempShopId || item.entityId;
    if (!tempId) continue;
    if (Number.isFinite(rid) && Number(item.payload?.routeId) !== rid) continue;
    const status =
      item.status === QUEUE_STATUS.pending && item.lastError && (item.attempts || 0) > 0
        ? QUEUE_STATUS.failed
        : item.status;
    map.set(String(tempId), status);
  }

  const localQueued = Number.isFinite(rid)
    ? await repDb.shops.where('route_id').equals(rid).toArray()
    : await repDb.shops.filter((s) => s._queuedOffline).toArray();

  for (const shop of localQueued) {
    if (!isTempShopId(shop.id)) continue;
    if (!map.has(String(shop.id))) {
      map.set(String(shop.id), shop._queueStatus || QUEUE_STATUS.pending);
    }
  }

  return map;
}

function patchPayloadShopId(payload, tempShopId, realShopId) {
  if (!payload || typeof payload !== 'object') return payload;
  const out = { ...payload };
  if (String(out.shopId) === String(tempShopId)) {
    out.shopId = realShopId;
  }
  return out;
}

/**
 * After rep_shop_create syncs — remap temp id in dependents + local cache.
 */
export async function remapTempShopAfterSync(tempShopId, realShopId, shopQueueItemId) {
  const temp = String(tempShopId);
  const real = Number(realShopId);
  if (!temp || !Number.isFinite(real)) return;

  await setMeta(`tempShopMap:${temp}`, String(real));

  const pending = await repDb.sync_queue
    .where('status')
    .anyOf(QUEUE_STATUS.pending, QUEUE_STATUS.syncing, QUEUE_STATUS.failed)
    .toArray();

  for (const item of pending) {
    const payload = patchPayloadShopId(item.payload, temp, real);
    const deps = (item.dependencies || []).filter((d) => d !== shopQueueItemId);
    const changed =
      JSON.stringify(payload) !== JSON.stringify(item.payload) ||
      deps.length !== (item.dependencies || []).length;
    if (changed) {
      await updateQueueItem(item.id, { payload, dependencies: deps });
    }
  }

  const tempRow = await repDb.shops.get(temp);
  if (tempRow) {
    await repDb.shops.delete(temp);
    await repDb.shops.put({
      ...tempRow,
      id: real,
      _queuedOffline: false,
      _queueItemId: null,
      _queueStatus: QUEUE_STATUS.synced,
    });
  }

  const draftKey = `invoiceDraft:${temp}`;
  const draftRow = await repDb.meta.get(draftKey);
  if (draftRow) {
    await repDb.meta.delete(draftKey);
    await repDb.meta.put({ key: `invoiceDraft:${real}`, value: draftRow.value });
  }
}

/** Keep offline-queued shops when refreshing route list from server. */
export async function readQueuedShopsForRoute(routeId) {
  const rid = Number.parseInt(String(routeId), 10);
  if (!Number.isFinite(rid)) return [];
  const rows = await repDb.shops.where('route_id').equals(rid).toArray();
  return rows.filter((s) => s._queuedOffline || isTempShopId(s.id));
}

/** Merge server shops with not-yet-synced local shops. */
export function mergeShopsWithQueued(serverShops, queuedShops) {
  const seen = new Set(serverShops.map((s) => s.id));
  const extras = queuedShops.filter((q) => !seen.has(q.id));
  return [...serverShops, ...extras];
}

/** Update local queued shop row queue status (for badges). */
export async function updateQueuedShopLocalStatus(tempShopId, status) {
  const row = await repDb.shops.get(String(tempShopId));
  if (!row) return;
  await repDb.shops.put({ ...row, _queueStatus: status });
}
