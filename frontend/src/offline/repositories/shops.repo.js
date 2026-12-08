import { shopApi } from '../../services/day7';
import api from '../../services/api';
import { getIsOnline } from '../connectivity';
import { repDb, DATASET_KEYS } from '../db';
import { setMeta } from './meta.repo';
import {
  isTempShopId,
  mergeShopsWithQueued,
  readQueuedShopsForRoute,
  resolveShopId,
} from './tempShop.repo';

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

function toRouteId(routeId) {
  return Number.parseInt(String(routeId), 10);
}

async function readCachedShopsByRoute(routeId) {
  const rid = toRouteId(routeId);
  if (!Number.isFinite(rid)) return [];
  return repDb.shops.where('route_id').equals(rid).toArray();
}

async function writeShopsForRoute(routeId, shops) {
  const rid = toRouteId(routeId);
  if (!Number.isFinite(rid)) return;

  const queuedRows = await readQueuedShopsForRoute(routeId);
  const merged = mergeShopsWithQueued(shops, queuedRows);

  await repDb.transaction('rw', repDb.shops, repDb.meta, async () => {
    await repDb.shops.where('route_id').equals(rid).delete();
    if (merged.length) {
      await repDb.shops.bulkPut(
        merged.map((s) => ({ ...s, route_id: s.route_id ?? rid }))
      );
    }
    await setMeta(DATASET_KEYS.shops, new Date().toISOString());
  });
}

/**
 * List shops for a route — API when online (and cache), Dexie when offline.
 * @param {string|number} routeId
 * @returns {Promise<{ shops: object[], fromCache: boolean }>}
 */
export async function listShopsByRoute(routeId) {
  const params = { routeId, is_active: 'true', limit: 500 };

  if (canReachServer()) {
    try {
      const res = await shopApi.list(params);
      const shops = res.data?.shops ?? [];
      await writeShopsForRoute(routeId, shops);
      return { shops, fromCache: false };
    } catch (err) {
      const cached = await readCachedShopsByRoute(routeId);
      if (cached.length) return { shops: cached, fromCache: true };
      throw err;
    }
  }

  const cached = await readCachedShopsByRoute(routeId);
  const queuedRows = await readQueuedShopsForRoute(routeId);
  const merged = mergeShopsWithQueued(cached, queuedRows);
  return { shops: merged, fromCache: true };
}

function toShopId(shopId) {
  return Number.parseInt(String(shopId), 10);
}

async function writeShopDetail(shopId, shop, credit, graceDays, advanceBalance = null) {
  const sid = toShopId(shopId);
  if (!Number.isFinite(sid)) return;

  await repDb.transaction('rw', repDb.shop_details, repDb.meta, async () => {
    const prev = await repDb.shop_details.get(sid);
    await repDb.shop_details.put({
      shop_id: sid,
      shop,
      credit,
      graceDays,
      advance_balance: advanceBalance != null
        ? Number(advanceBalance)
        : (prev?.advance_balance ?? null),
    });
    await setMeta(DATASET_KEYS.shopDetails, new Date().toISOString());
  });
}

/**
 * Shop card + credit — API when online (and cache), Dexie when offline.
 * @returns {Promise<{ shop: object|null, credit: object|null, graceDays: number|null, fromCache: boolean }>}
 */
export async function getShopDetail(shopId) {
  const resolvedId = await resolveShopId(shopId);
  const sid = toShopId(resolvedId);
  const lookupId = Number.isFinite(sid) ? sid : String(shopId);

  if (canReachServer() && Number.isFinite(sid)) {
    try {
      const [res, advRes] = await Promise.all([
        shopApi.get(resolvedId),
        api.get(`/rep/shops/${resolvedId}/advance`).catch(() => ({ data: {} })),
      ]);
      const shop = res.data?.shop ?? null;
      const credit = res.data?.credit ?? null;
      const graceDays = res.data?.graceDays ?? null;
      const advanceBalance = Number(advRes.data?.advance_balance ?? 0);
      if (Number.isFinite(sid)) {
        await writeShopDetail(resolvedId, shop, credit, graceDays, advanceBalance);
      }
      return {
        shop,
        credit,
        graceDays,
        advanceBalance,
        fromCache: false,
      };
    } catch (err) {
      if (Number.isFinite(sid)) {
        const cached = await repDb.shop_details.get(sid);
        if (cached) {
          return {
            shop: cached.shop,
            credit: cached.credit,
            graceDays: cached.graceDays,
            advanceBalance: Number(cached.advance_balance ?? 0),
            fromCache: true,
          };
        }
      }
      throw err;
    }
  }

  if (!Number.isFinite(sid)) {
    const listRow = await repDb.shops.get(String(lookupId));
    if (listRow) {
      return {
        shop: listRow,
        credit: null,
        graceDays: null,
        advanceBalance: 0,
        fromCache: true,
      };
    }
    return { shop: null, credit: null, graceDays: null, advanceBalance: 0, fromCache: true };
  }

  const cached = await repDb.shop_details.get(sid);
  if (!cached) {
    const listRow = await repDb.shops.get(sid);
    if (listRow) {
      return {
        shop: listRow,
        credit: null,
        graceDays: null,
        advanceBalance: 0,
        fromCache: true,
      };
    }
    return { shop: null, credit: null, graceDays: null, advanceBalance: 0, fromCache: true };
  }

  return {
    shop: cached.shop,
    credit: cached.credit,
    graceDays: cached.graceDays,
    advanceBalance: Number(cached.advance_balance ?? 0),
    fromCache: true,
  };
}

/** Bootstrap: fetch full shop + credit for each shop. */
export async function replaceAllShopDetails(shops) {
  const details = [];
  for (const row of shops) {
    try {
      const [res, advRes] = await Promise.all([
        shopApi.get(row.id),
        api.get(`/rep/shops/${row.id}/advance`).catch(() => ({ data: {} })),
      ]);
      details.push({
        shop_id: row.id,
        shop: res.data?.shop ?? null,
        credit: res.data?.credit ?? null,
        graceDays: res.data?.graceDays ?? null,
        advance_balance: Number(advRes.data?.advance_balance ?? 0),
      });
    } catch {
      // keep list-row fallback only
    }
  }

  await repDb.transaction('rw', repDb.shop_details, repDb.meta, async () => {
    await repDb.shop_details.clear();
    if (details.length) await repDb.shop_details.bulkPut(details);
    await setMeta(DATASET_KEYS.shopDetails, new Date().toISOString());
  });

  return details.length;
}

/** Replace all cached shops (bootstrap — one row per assigned route). */
export async function replaceAllShops(shops) {
  const queued = await repDb.shops.filter((s) => s._queuedOffline || isTempShopId(s.id)).toArray();
  const serverIds = new Set(shops.map((s) => s.id));
  const extras = queued.filter((q) => !serverIds.has(q.id));

  await repDb.transaction('rw', repDb.shops, repDb.meta, async () => {
    await repDb.shops.clear();
    const merged = [...shops, ...extras];
    if (merged.length) await repDb.shops.bulkPut(merged);
    await setMeta(DATASET_KEYS.shops, new Date().toISOString());
  });
}
