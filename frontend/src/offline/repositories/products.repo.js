import api from '../../services/api';
import { getIsOnline } from '../connectivity';
import { repDb, DATASET_KEYS } from '../db';
import { isOfflineError } from '../offlineErrors';
import { setMeta } from './meta.repo';

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

function scopeKey(preOrder) {
  return preOrder ? 'pre' : 'fg';
}

function rowId(shopId, preOrder, productId) {
  return `${shopId}_${scopeKey(preOrder)}_${productId}`;
}

async function readCachedProducts(shopId, preOrder) {
  const sid = Number.parseInt(String(shopId), 10);
  if (!Number.isFinite(sid)) return [];
  const scope = scopeKey(preOrder);
  const rows = await repDb.products.where('shop_id').equals(sid).toArray();
  return rows
    .filter((r) => r.cache_scope === scope)
    .map((r) => ({
      ...r,
      id: r.product_id ?? r.id,
    }));
}

async function writeProductsForShop(shopId, preOrder, products) {
  const sid = Number.parseInt(String(shopId), 10);
  if (!Number.isFinite(sid)) return;
  const scope = scopeKey(preOrder);

  await repDb.transaction('rw', repDb.products, async () => {
    const existing = await repDb.products.where('shop_id').equals(sid).toArray();
    const deleteIds = existing.filter((r) => r.cache_scope === scope).map((r) => r.id);
    if (deleteIds.length) await repDb.products.bulkDelete(deleteIds);
    if (products.length) {
      await repDb.products.bulkPut(
        products.map((p) => ({
          ...p,
          id: rowId(sid, preOrder, p.id),
          shop_id: sid,
          product_id: p.id,
          cache_scope: scope,
        }))
      );
    }
  });
}

/**
 * Rep product list for invoice / pre-order — API when online (and cache), Dexie when offline.
 * @param {string|number} shopId
 * @param {{ preOrder?: boolean }} [opts]
 */
export async function listRepProducts(shopId, { preOrder = false } = {}) {
  const params = {
    shopId,
    ...(preOrder ? { preOrder: 'true' } : {}),
  };

  if (canReachServer()) {
    try {
      const res = await api.get('/rep/products', { params });
      const products = res.data?.products ?? [];
      await writeProductsForShop(shopId, preOrder, products);
      return { products, fromCache: false, systemDiscountCap: res.data?.systemDiscountCap };
    } catch (err) {
      const cached = await readCachedProducts(shopId, preOrder);
      if (cached.length) {
        return { products: cached, fromCache: true, systemDiscountCap: null };
      }
      throw err;
    }
  }

  const cached = await readCachedProducts(shopId, preOrder);
  return { products: cached, fromCache: true, systemDiscountCap: null };
}

/** Remove cached product rows for given shop ids (after server price delta). */
export async function invalidateProductsForShops(shopIds) {
  const ids = [...new Set((shopIds || []).map((id) => Number.parseInt(String(id), 10)).filter(Number.isFinite))];
  if (!ids.length) return;
  await repDb.transaction('rw', repDb.products, async () => {
    for (const sid of ids) {
      const rows = await repDb.products.where('shop_id').equals(sid).toArray();
      if (rows.length) await repDb.products.bulkDelete(rows.map((r) => r.id));
    }
  });
}

/**
 * Re-fetch /rep/products for affected shops (bounded).
 * @param {number[]} shopIds
 * @param {number} [max=20]
 */
export async function refreshAffectedShopProducts(shopIds, max = 20) {
  const ids = [...new Set((shopIds || []).map((id) => Number.parseInt(String(id), 10)).filter(Number.isFinite))];
  const slice = ids.slice(0, max);
  let refreshed = 0;
  for (const shopId of slice) {
    try {
      await listRepProducts(shopId, { preOrder: false });
      await listRepProducts(shopId, { preOrder: true });
      refreshed += 1;
    } catch {
      // skip failed shop refresh
    }
  }
  if (refreshed > 0) {
    await setMeta(DATASET_KEYS.products, new Date().toISOString());
  }
  return refreshed;
}
