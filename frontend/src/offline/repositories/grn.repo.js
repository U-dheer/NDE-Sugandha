import { grnApi, poApi, productsApi } from '../../services/day3';
import { getIsOnline } from '../connectivity';
import { isOfflineWarehouseEnabled } from '../featureFlags';
import { repDb, ENTITY_TYPES } from '../db';
import { isOfflineError } from '../offlineErrors';
import { enqueueAndMaybeSync } from '../syncWorker';
import { enqueueMutation } from './syncQueue.repo';
import { setMeta } from './meta.repo';
import { DATASET_KEYS } from '../db';

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

export async function listApprovedPos() {
  if (!isOfflineWarehouseEnabled()) {
    const res = await poApi.list({ status: 'approved' });
    return { purchaseOrders: res.data?.purchaseOrders ?? [], fromCache: false };
  }

  if (canReachServer()) {
    try {
      const res = await poApi.list({ status: 'approved' });
      const purchaseOrders = res.data?.purchaseOrders ?? [];
      await repDb.transaction('rw', repDb.approved_pos, async () => {
        await repDb.approved_pos.clear();
        if (purchaseOrders.length) await repDb.approved_pos.bulkPut(purchaseOrders);
      });
      await setMeta(DATASET_KEYS.approvedPos, new Date().toISOString());
      return { purchaseOrders, fromCache: false };
    } catch (err) {
      const cached = await repDb.approved_pos.toArray();
      if (cached.length) return { purchaseOrders: cached, fromCache: true };
      throw err;
    }
  }

  const cached = await repDb.approved_pos.toArray();
  return { purchaseOrders: cached, fromCache: true };
}

export async function listGrnProducts() {
  if (!isOfflineWarehouseEnabled()) {
    const res = await productsApi.list({ isActive: 'true' });
    return { products: res.data?.products ?? [], fromCache: false };
  }

  if (canReachServer()) {
    try {
      const res = await productsApi.list({ isActive: 'true' });
      const products = res.data?.products ?? [];
      await repDb.transaction('rw', repDb.grn_products, async () => {
        await repDb.grn_products.clear();
        if (products.length) {
          await repDb.grn_products.bulkPut(products.map((p) => ({ ...p, id: p.id })));
        }
      });
      await setMeta(DATASET_KEYS.grnProducts, new Date().toISOString());
      return { products, fromCache: false };
    } catch (err) {
      const cached = await repDb.grn_products.toArray();
      if (cached.length) return { products: cached, fromCache: true };
      throw err;
    }
  }

  const cached = await repDb.grn_products.toArray();
  return { products: cached, fromCache: true };
}

export async function getPoLineItems(poId) {
  const pid = Number.parseInt(String(poId), 10);
  if (!Number.isFinite(pid)) return [];

  if (canReachServer()) {
    try {
      const res = await poApi.get(pid);
      const items = res.data?.items ?? [];
      await repDb.po_products.put({ po_id: pid, items });
      return items;
    } catch {
      const cached = await repDb.po_products.get(pid);
      return cached?.items ?? [];
    }
  }

  const cached = await repDb.po_products.get(pid);
  return cached?.items ?? [];
}

/**
 * @param {{ poId: number, receivedDate: string, notes?: string, items: object[] }} body
 */
export async function createGrnOffline(body) {
  if (!isOfflineWarehouseEnabled()) {
    await grnApi.create(body);
    return { queued: false };
  }

  if (canReachServer()) {
    try {
      await grnApi.create(body);
      return { queued: false };
    } catch (err) {
      if (!isOfflineError(err)) throw err;
    }
  }

  await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.grnCreate,
      entityId: `grn-${Date.now()}`,
      payload: body,
    })
  );
  return { queued: true };
}
