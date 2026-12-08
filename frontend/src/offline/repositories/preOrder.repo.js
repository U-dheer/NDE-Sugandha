import { salesReferenceApi } from '../../services/day8';
import { getIsOnline } from '../connectivity';
import { ENTITY_TYPES } from '../db';
import { isOfflineError } from '../offlineErrors';
import { enqueueMutation } from './syncQueue.repo';
import { enqueueAndMaybeSync } from '../syncWorker';
import { normalizeShopIdForPayload, resolveTempShopDependencies } from './tempShop.repo';

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

function normalizeProductId(raw) {
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  const match = String(raw ?? '').match(/_(\d+)$/);
  return match ? Number(match[1]) : NaN;
}

/**
 * Create draft pre-order — API when online, outbox when offline.
 * @param {object} payload
 * @param {number} payload.shopId
 * @param {string} payload.visitDate
 * @param {string} payload.nextVisitDate
 * @param {string} [payload.notes]
 * @param {object[]} payload.items
 * @returns {Promise<{ mode: 'online'|'queued', salesReference?: object, queueItem?: object }>}
 */
export async function createPreOrder({ shopId, visitDate, nextVisitDate, notes, items }) {
  let payload = {
    shopId: normalizeShopIdForPayload(shopId),
    visitDate,
    nextVisitDate,
    notes: notes ?? null,
    items: (items || [])
      .map((i) => ({
        productId: normalizeProductId(i.productId),
        quantity: Number(i.quantity),
        unitPrice: Number(i.unitPrice),
        ...(i.extraDiscountPercent != null ? { extraDiscountPercent: i.extraDiscountPercent } : {}),
      }))
      .filter((i) => Number.isFinite(i.productId) && i.productId > 0 && i.quantity > 0),
  };

  if (canReachServer() && typeof payload.shopId === 'number') {
    try {
      const res = await salesReferenceApi.create(payload);
      return { mode: 'online', salesReference: res.data?.sales_reference };
    } catch (err) {
      if (!isOfflineError(err)) throw err;
    }
  }

  const shopDep = await resolveTempShopDependencies(payload.shopId);
  payload = { ...payload, shopId: shopDep.shopId };

  const queueItem = await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.salesReference,
      payload,
      dependencies: shopDep.dependencies,
    })
  );

  return { mode: 'queued', queueItem };
}
