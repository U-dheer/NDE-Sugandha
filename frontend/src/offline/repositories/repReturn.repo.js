import { repShopReturnsApi } from '../../services/day9';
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
 * Create rep shop return — API when online, outbox when offline.
 * @param {object} payload
 * @param {number} payload.shopId
 * @param {string} payload.repNotes
 * @param {object[]} payload.lines — { productId, qtyCases, qtyPieces, mrp }
 * @returns {Promise<{ mode: 'online'|'queued', repReturn?: object, queueItem?: object }>}
 */
export async function createRepReturn({ shopId, repNotes, lines }) {
  let payload = {
    shopId: normalizeShopIdForPayload(shopId),
    repNotes: String(repNotes ?? '').trim(),
    lines: (lines || [])
      .map((ln) => ({
        productId: normalizeProductId(ln.productId),
        qtyCases: Number(ln.qtyCases) || 0,
        qtyPieces: Number(ln.qtyPieces) || 0,
        mrp: Number(ln.mrp),
        condition: ['good', 'damage', 'expire'].includes(ln.condition) ? ln.condition : undefined,
      }))
      .filter((ln) => Number.isFinite(ln.productId) && ln.productId > 0),
  };

  if (canReachServer() && typeof payload.shopId === 'number') {
    try {
      const res = await repShopReturnsApi.create(payload);
      return { mode: 'online', repReturn: res.data?.return };
    } catch (err) {
      if (!isOfflineError(err)) throw err;
    }
  }

  const shopDep = await resolveTempShopDependencies(payload.shopId);
  payload = { ...payload, shopId: shopDep.shopId };

  const queueItem = await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.repReturn,
      payload,
      dependencies: shopDep.dependencies,
    })
  );

  return { mode: 'queued', queueItem };
}
