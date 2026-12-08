import api from '../../services/api';
import { isAppOffline } from '../connectivity';
import { repDb } from '../db';
import { getMeta, setMeta } from './meta.repo';
import { listRepProducts } from './products.repo';

function catalogMetaKey(shopId) {
  return `returnCatalog:${shopId}`;
}

function rowId(shopId, productId) {
  return `${shopId}_ret_${productId}`;
}

function parseMeta(raw) {
  if (!raw) return null;
  if (raw.value && typeof raw.value === 'object') return raw.value;
  if (raw.shopName != null || raw.categoryName != null) return raw;
  return null;
}

async function readCachedCatalog(shopId) {
  const sid = Number.parseInt(String(shopId), 10);
  if (!Number.isFinite(sid)) return null;

  await repDb.open();
  const metaRaw = await repDb.meta.get(catalogMetaKey(sid));
  const meta = parseMeta(metaRaw) ?? (await getMeta(catalogMetaKey(sid)));
  const rows = await repDb.products.where('shop_id').equals(sid).toArray();
  const products = rows
    .filter((r) => r.cache_scope === 'ret')
    .map((r) => ({
      id: r.product_id ?? r.id,
      name: r.name,
      sku: r.sku,
      mrp: r.mrp,
      case_size: r.case_size,
    }));

  if (!meta && !products.length) return null;

  return {
    shopName: meta?.shopName ?? '',
    categoryName: meta?.categoryName ?? '',
    category_discount_percent: Number(meta?.category_discount_percent ?? 0),
    products,
  };
}

/** Fallback when return catalog was never cached — reuse invoice/pre-order FG list. */
async function readFallbackFgProducts(shopId, meta) {
  try {
    const { products } = await listRepProducts(shopId, { preOrder: false });
    if (!products.length) return null;
    return {
      shopName: meta?.shopName ?? '',
      categoryName: meta?.categoryName ?? '',
      category_discount_percent: Number(meta?.category_discount_percent ?? 0),
      products: products.map((p) => ({
        id: p.product_id ?? p.id,
        name: p.name,
        sku: p.sku,
        mrp: Number(p.retail_price ?? p.default_selling_price ?? p.billing_price ?? 0),
        case_size: p.case_size ?? 1,
      })),
      fromCache: true,
      usedFgFallback: true,
    };
  } catch {
    return null;
  }
}

async function resolveFromCache(shopId) {
  const cached = await readCachedCatalog(shopId);
  if (cached?.products?.length) {
    return { ...cached, fromCache: true };
  }
  const fallback = await readFallbackFgProducts(shopId, cached);
  if (fallback) return fallback;
  return {
    shopName: cached?.shopName ?? '',
    categoryName: cached?.categoryName ?? '',
    category_discount_percent: cached?.category_discount_percent ?? 0,
    products: [],
    fromCache: true,
    cacheMiss: true,
  };
}

async function writeCatalog(shopId, data) {
  const sid = Number.parseInt(String(shopId), 10);
  if (!Number.isFinite(sid)) return;
  const products = data?.products ?? [];

  await repDb.open();
  await repDb.transaction('rw', repDb.products, repDb.meta, async () => {
    const existing = await repDb.products.where('shop_id').equals(sid).toArray();
    const deleteIds = existing.filter((r) => r.cache_scope === 'ret').map((r) => r.id);
    if (deleteIds.length) await repDb.products.bulkDelete(deleteIds);

    if (products.length) {
      await repDb.products.bulkPut(
        products.map((p) => ({
          ...p,
          id: rowId(sid, p.id),
          shop_id: sid,
          product_id: p.id,
          cache_scope: 'ret',
          mrp: p.mrp,
          case_size: p.case_size,
        }))
      );
    }

    await setMeta(catalogMetaKey(sid), {
      shopName: data.shopName ?? '',
      categoryName: data.categoryName ?? '',
      category_discount_percent: Number(data.category_discount_percent ?? 0),
      syncedAt: new Date().toISOString(),
    });
  });
}

/**
 * Return product catalog for a shop — API when online (and cache), Dexie when offline.
 * Never throws; returns empty products with cacheMiss when nothing is cached.
 * @param {string|number} shopId
 */
export async function loadReturnCatalog(shopId) {
  await repDb.open();

  if (isAppOffline()) {
    return resolveFromCache(shopId);
  }

  try {
    const res = await api.get('/rep/shop-returns/catalog', { params: { shopId } });
    const data = res.data ?? {};
    await writeCatalog(shopId, data);
    return {
      shopName: data.shopName ?? '',
      categoryName: data.categoryName ?? '',
      category_discount_percent: Number(data.category_discount_percent ?? 0),
      products: data.products ?? [],
      fromCache: false,
    };
  } catch {
    return resolveFromCache(shopId);
  }
}
