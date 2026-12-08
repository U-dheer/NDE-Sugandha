import { unloadingApi, salespersonApi } from '../../services/day7';
import { getIsOnline, isAppOffline } from '../connectivity';
import { isOfflineError } from '../offlineErrors';
import { isOfflineWarehouseEnabled } from '../featureFlags';
import { repDb, ENTITY_TYPES, DATASET_KEYS } from '../db';
import { setMeta } from './meta.repo';
import { enqueueAndMaybeSync } from '../syncWorker';
import { enqueueMutation } from './syncQueue.repo';
import {
  isTempUnloadingId,
  newTempUnloadingId,
  resolveUnloadingId,
} from './tempUnloading.repo';
import { cacheRepStockSnapshot } from '../warehouseBootstrap';

function canReachServer() {
  if (isAppOffline()) return false;
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

async function readUnloadingsCache() {
  let cached = [];
  try {
    await repDb.open();
    cached = await repDb.unloadings.toArray();
  } catch {
    cached = [];
  }
  const pending = await listPendingUnloadings();
  return mergeUnloadings(cached, pending);
}

function sortUnloadingsDesc(rows) {
  return [...rows].sort((a, b) => {
    const ta = new Date(a.created_at || 0).getTime();
    const tb = new Date(b.created_at || 0).getTime();
    return tb - ta;
  });
}

async function listPendingUnloadings() {
  // status is not indexed on unloadings_local — use filter(), not where()
  const locals = await repDb.unloadings_local
    .filter((r) => r.status === 'pending_sync')
    .toArray();
  if (!locals.length) return [];

  const salespersons = await repDb.salespersons.toArray();
  const spMap = new Map(salespersons.map((s) => [Number(s.id), s.full_name]));

  return locals.map((l) => ({
    id: l.id,
    unloading_number: 'Pending sync',
    loading_sheet_id: null,
    direct_salesperson_id: l.salesperson_id,
    status: 'draft',
    has_discrepancy: false,
    approved_at: null,
    created_at: l.created_at || new Date().toISOString(),
    sheet_number: null,
    effective_salesperson_id: l.salesperson_id,
    salesperson_name: spMap.get(Number(l.salesperson_id)) || '—',
    pendingSync: true,
  }));
}

function mergeUnloadings(cached, pending) {
  const byId = new Map();
  for (const row of cached) {
    byId.set(String(row.id), row);
  }
  for (const row of pending) {
    byId.set(String(row.id), row);
  }
  return sortUnloadingsDesc([...byId.values()]);
}

/**
 * @returns {Promise<{ unloadings: object[], fromCache: boolean }>}
 */
export async function listUnloadings() {
  if (!isOfflineWarehouseEnabled()) {
    const res = await unloadingApi.list({});
    return { unloadings: res.data?.unloadings ?? [], fromCache: false };
  }

  if (!canReachServer()) {
    return { unloadings: await readUnloadingsCache(), fromCache: true };
  }

  try {
    const res = await unloadingApi.list({});
    const unloadings = res.data?.unloadings ?? [];
    await repDb.open();
    await repDb.transaction('rw', repDb.unloadings, async () => {
      await repDb.unloadings.clear();
      if (unloadings.length) await repDb.unloadings.bulkPut(unloadings);
    });
    await setMeta(DATASET_KEYS.unloadings, new Date().toISOString());
    const pending = await listPendingUnloadings();
    return { unloadings: mergeUnloadings(unloadings, pending), fromCache: false };
  } catch (err) {
    if (isOfflineError(err) || isAppOffline()) {
      return { unloadings: await readUnloadingsCache(), fromCache: true };
    }
    const merged = await readUnloadingsCache();
    if (merged.length) return { unloadings: merged, fromCache: true };
    throw err;
  }
}

export async function listSalespersons() {
  if (!isOfflineWarehouseEnabled()) {
    const res = await salespersonApi.list({ is_active: 'true' });
    return { salespersons: res.data?.salespersons ?? [], fromCache: false };
  }

  if (canReachServer()) {
    try {
      const res = await salespersonApi.list({ is_active: 'true' });
      const salespersons = res.data?.salespersons ?? [];
      if (salespersons.length) await repDb.salespersons.bulkPut(salespersons);
      return { salespersons, fromCache: false };
    } catch (err) {
      const cached = await repDb.salespersons.toArray();
      if (cached.length) return { salespersons: cached, fromCache: true };
      throw err;
    }
  }

  const cached = await repDb.salespersons.toArray();
  return { salespersons: cached, fromCache: true };
}

/**
 * Rep stock rows for unloading form (aggregated by product).
 * @param {string|number} salespersonId
 */
export async function listRepStockForUnloading(salespersonId) {
  const spId = Number.parseInt(String(salespersonId), 10);
  if (!Number.isFinite(spId)) return { products: [], fromCache: false };

  if (canReachServer()) {
    const products = await cacheRepStockSnapshot(spId);
    return {
      products: (products || []).map((p) => ({ ...p, count: '' })),
      fromCache: false,
    };
  }

  const snap = await repDb.rep_stock_snapshot.get(`sp_${spId}`);
  const products = (snap?.products || []).map((p) => ({ ...p, count: '' }));
  return { products, fromCache: true };
}

/**
 * @param {{ salespersonId: number, notes?: string, items: Array<{ productId: number, qtyReturned: number }> }} input
 */
export async function createUnloadingOffline(input) {
  const apiPayload = {
    salespersonId: input.salespersonId,
    notes: input.notes,
    items: input.items,
  };

  if (!isOfflineWarehouseEnabled()) {
    const res = await unloadingApi.create(apiPayload);
    return { unloading: res.data?.unloading, queued: false };
  }

  if (canReachServer()) {
    try {
      const res = await unloadingApi.create(apiPayload);
      return { unloading: res.data?.unloading, queued: false };
    } catch (err) {
      if (!isOfflineError(err)) throw err;
    }
  }

  const tempId = newTempUnloadingId();
  const item = await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.unloadingCreate,
      entityId: tempId,
      payload: {
        tempUnloadingId: tempId,
        salespersonId: input.salespersonId,
        notes: input.notes || null,
        items: input.items,
      },
    })
  );

  await repDb.unloadings_local.put({
    id: tempId,
    server_id: null,
    salesperson_id: input.salespersonId,
    status: 'pending_sync',
    queue_item_id: item.id,
    created_at: new Date().toISOString(),
    notes: input.notes || null,
    items: input.items,
  });

  return {
    unloading: { id: tempId, status: 'draft', pendingSync: true },
    queued: true,
    queueItemId: item.id,
  };
}

async function buildPendingUnloadingDetail(tempId) {
  const local = await repDb.unloadings_local.get(String(tempId));
  if (!local) {
    const err = new Error('Pending unloading not found in offline storage');
    err.offline = true;
    throw err;
  }

  let payloadItems = local.items || [];
  if (local.queue_item_id) {
    const queueItem = await repDb.sync_queue.get(local.queue_item_id);
    if (queueItem?.payload?.items?.length) {
      payloadItems = queueItem.payload.items;
    }
  }

  const spId = Number(local.salesperson_id);
  const snap = await repDb.rep_stock_snapshot.get(`sp_${spId}`);
  const snapMap = new Map((snap?.products || []).map((p) => [Number(p.product_id), p]));
  const sp = await repDb.salespersons.get(spId);

  const items = payloadItems.map((it, idx) => {
    const pid = Number(it.productId);
    const p = snapMap.get(pid) || {};
    return {
      id: `pending-${tempId}-${pid}-${idx}`,
      product_id: pid,
      product_name: p.product_name || `Product #${pid}`,
      sku: p.sku || '—',
      rep_stock_available: Number(p.total_qty ?? 0),
      qty_returned: it.qtyReturned,
    };
  });

  return {
    unloading: {
      id: String(tempId),
      unloading_number: 'Pending sync',
      status: 'draft',
      pendingSync: true,
      salesperson_name: sp?.full_name || '—',
      salesperson_kind: sp?.kind || 'sales_rep',
      loading_sheet_id: null,
      sheet_number: null,
      notes: local.notes || null,
      created_at: local.created_at || new Date().toISOString(),
      can_edit_draft: false,
    },
    items,
    fromCache: true,
  };
}

/**
 * @param {string|number} unloadingId
 * @returns {Promise<{ unloading: object, items: object[], fromCache: boolean }>}
 */
export async function getUnloadingDetail(unloadingId) {
  const rawId = String(unloadingId);

  if (isTempUnloadingId(rawId)) {
    return buildPendingUnloadingDetail(rawId);
  }

  if (!isOfflineWarehouseEnabled()) {
    const res = await unloadingApi.get(unloadingId);
    return {
      unloading: res.data?.unloading,
      items: res.data?.items || [],
      fromCache: false,
    };
  }

  if (canReachServer()) {
    try {
      const res = await unloadingApi.get(unloadingId);
      return {
        unloading: res.data?.unloading,
        items: res.data?.items || [],
        fromCache: false,
      };
    } catch (err) {
      if (!isOfflineError(err) && !isAppOffline()) throw err;
    }
  }

  const err = new Error(
    'Unloading detail is not available offline — open this record while online, or wait until Pending sync completes'
  );
  err.offline = true;
  throw err;
}

/**
 * @param {string|number} unloadingId
 * @param {Array<{ productId: number, qtyReturned: number }>} items
 */
export async function updateUnloadingItemsOffline(unloadingId, items) {
  const resolved = await resolveUnloadingId(unloadingId);
  if (isTempUnloadingId(resolved) || isTempUnloadingId(unloadingId)) {
    throw new Error('Unloading is still syncing — try again when online');
  }

  if (!isOfflineWarehouseEnabled()) {
    await unloadingApi.updateItems(resolved, items);
    return { queued: false };
  }

  if (canReachServer()) {
    try {
      await unloadingApi.updateItems(resolved, items);
      return { queued: false };
    } catch (err) {
      if (!isOfflineError(err)) throw err;
    }
  }

  await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.unloadingUpdateItems,
      entityId: String(resolved),
      payload: { unloadingId: Number(resolved), items },
    })
  );
  return { queued: true };
}
