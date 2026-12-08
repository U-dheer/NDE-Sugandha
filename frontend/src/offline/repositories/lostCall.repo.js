import { shopApi } from '../../services/day7';
import { getIsOnline } from '../connectivity';
import { ENTITY_TYPES } from '../db';
import { isOfflineError } from '../offlineErrors';
import { enqueueMutation } from './syncQueue.repo';
import { enqueueAndMaybeSync } from '../syncWorker';
import { normalizeShopIdForPayload, resolveTempShopDependencies } from './tempShop.repo';

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

/**
 * Record lost call — API when online, outbox when offline (or network fail).
 * @returns {Promise<{ mode: 'online' | 'queued' }>}
 */
export async function recordLostCall(shopId, notes) {
  const trimmed = notes?.trim() || null;
  let payload = { shopId: normalizeShopIdForPayload(shopId), notes: trimmed };
  let dependencies = [];

  if (canReachServer() && typeof payload.shopId === 'number') {
    try {
      await shopApi.lostCall(shopId, trimmed);
      return { mode: 'online' };
    } catch (err) {
      if (!isOfflineError(err)) throw err;
    }
  }

  const shopDep = await resolveTempShopDependencies(payload.shopId);
  payload = { ...payload, shopId: shopDep.shopId };
  dependencies = shopDep.dependencies;

  await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.lostCall,
      payload,
      dependencies,
    })
  );

  return { mode: 'queued' };
}
