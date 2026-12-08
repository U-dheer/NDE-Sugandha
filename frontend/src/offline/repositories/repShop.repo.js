import { shopApi } from '../../services/day7';
import { isAppOffline } from '../connectivity';
import { ENTITY_TYPES } from '../db';
import { isOfflineError } from '../offlineErrors';
import { enqueueMutation } from './syncQueue.repo';
import { enqueueAndMaybeSync } from '../syncWorker';
import { cacheQueuedShopLocally } from './tempShop.repo';

function buildPayload(body) {
  return {
    tempShopId: body.tempShopId,
    name: String(body.name || '').trim(),
    ownerName: body.ownerName?.trim() || undefined,
    phone: body.phone?.trim() || undefined,
    email: body.email?.trim() || undefined,
    address: body.address?.trim() || undefined,
    categoryId: Number(body.categoryId),
    creditLimit: Number(body.creditLimit) || 0,
    routeId: Number(body.routeId),
    latitude: body.latitude ?? undefined,
    longitude: body.longitude ?? undefined,
  };
}

/**
 * Create shop — API when online, outbox when offline.
 */
export async function submitRepShopCreate(body) {
  const payload = buildPayload(body);
  if (!payload.name) throw new Error('Shop name is required');
  if (!Number.isFinite(payload.categoryId) || payload.categoryId < 1) throw new Error('Category is required');
  if (!Number.isFinite(payload.routeId) || payload.routeId < 1) throw new Error('Route is required');

  if (!isAppOffline()) {
    try {
      const res = await shopApi.create(payload);
      return { mode: 'online', shop: res.data?.shop };
    } catch (err) {
      // Capture exact transport error details for field debugging.
      console.error('[repShopCreate] online submit failed', {
        code: err?.code || null,
        message: err?.message || null,
        status: err?.response?.status || null,
        serverMessage: err?.response?.data?.message || null,
      });
      // DevTools "Offline" and flaky transitions can surface as mixed axios errors.
      // If app is currently offline-ish, always fall back to queue.
      if (!isOfflineError(err) && !isAppOffline()) throw err;
    }
  }

  const queueItem = await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.repShopCreate,
      entityId: payload.tempShopId || null,
      payload,
    })
  );

  await cacheQueuedShopLocally(
    payload,
    queueItem.id,
    body.categoryName || null
  );

  return { mode: 'queued', queueItem, tempShopId: payload.tempShopId };
}
