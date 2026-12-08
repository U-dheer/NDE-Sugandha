import api from '../services/api';
import { getIsOnline } from './connectivity';
import { getDeviceId } from './deviceId';
import { deleteChequeBlob, getBlobForQueueItem } from './repositories/blobs.repo';
import { patchDependentsWithChequePath } from './repositories/chequeQueue.repo';
import {
  remapTempShopAfterSync,
  updateQueuedShopLocalStatus,
} from './repositories/tempShop.repo';
import { remapTempUnloadingAfterSync } from './repositories/tempUnloading.repo';
import { pullServerChanges } from './syncPull';
import { repDb, QUEUE_STATUS, ENTITY_TYPES } from './db';
import {
  countFailedQueue,
  countPendingQueue,
  listReadyPending,
  repairInterruptedQueueItems,
  retryAllFailed,
  toPushMutation,
  updateQueueItem,
} from './repositories/syncQueue.repo';

let _syncInProgress = false;

const _listeners = new Set();

let _lastPending = 0;
let _lastFailed = 0;

function emitState() {
  const snapshot = {
    isSyncing: _syncInProgress,
    pendingQueueCount: _lastPending,
    failedQueueCount: _lastFailed,
  };
  _listeners.forEach((fn) => fn(snapshot));
}

export async function refreshQueueCounts() {
  await repairInterruptedQueueItems().catch(() => {});
  await syncQueuedShopBadgeStatuses().catch(() => {});
  _lastPending = await countPendingQueue();
  _lastFailed = await countFailedQueue();
  emitState();
  return { pendingQueueCount: _lastPending, failedQueueCount: _lastFailed };
}

export function subscribeSyncState(listener) {
  _listeners.add(listener);
  listener({
    isSyncing: _syncInProgress,
    pendingQueueCount: _lastPending,
    failedQueueCount: _lastFailed,
  });
  return () => _listeners.delete(listener);
}

export function isSyncInProgress() {
  return _syncInProgress;
}

function canPush() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

async function syncQueuedShopBadgeStatuses() {
  const shopItems = await repDb.sync_queue
    .where('entityType')
    .equals(ENTITY_TYPES.repShopCreate)
    .toArray();
  for (const item of shopItems) {
    const tempId = item.payload?.tempShopId || item.entityId;
    if (!tempId) continue;
    if ([QUEUE_STATUS.failed, QUEUE_STATUS.pending, QUEUE_STATUS.syncing].includes(item.status)) {
      const badgeStatus =
        item.status === QUEUE_STATUS.pending && item.lastError && (item.attempts || 0) > 0
          ? QUEUE_STATUS.failed
          : item.status;
      await updateQueuedShopLocalStatus(tempId, badgeStatus);
    }
  }
}

/** Upload pending cheque blobs before JSON sync push. */
async function uploadPendingChequeBlobs() {
  await repDb.open();
  const pending = await repDb.sync_queue
    .where('status')
    .equals(QUEUE_STATUS.pending)
    .toArray();
  const chequeItems = pending.filter((i) => i.entityType === ENTITY_TYPES.chequeUpload);
  if (!chequeItems.length) return false;

  let uploadedAny = false;
  for (const item of chequeItems) {
    const blobRec = await getBlobForQueueItem(item.id);
    if (!blobRec?.blob) {
      await updateQueueItem(item.id, {
        status: QUEUE_STATUS.failed,
        lastError: 'Cheque photo missing from device storage',
      });
      continue;
    }

    await updateQueueItem(item.id, {
      status: QUEUE_STATUS.syncing,
      attempts: (item.attempts || 0) + 1,
    });

    try {
      const fd = new FormData();
      const ext = (blobRec.mimeType || '').includes('png') ? 'png' : 'jpg';
      fd.append('image', blobRec.blob, `cheque.${ext}`);
      const response = await api.post('/rep/cheque-image', fd);
      const imagePath = response.data?.path;
      if (!imagePath) throw new Error('Upload failed — no path returned');

      await patchDependentsWithChequePath(item.id, imagePath);
      await updateQueueItem(item.id, {
        status: QUEUE_STATUS.synced,
        syncedAt: new Date().toISOString(),
        lastError: null,
      });
      await deleteChequeBlob(item.id);
      uploadedAny = true;
    } catch (err) {
      await updateQueueItem(item.id, {
        status: QUEUE_STATUS.pending,
        lastError: err.response?.data?.message || err.message || 'Cheque upload failed',
      });
    }
  }
  return uploadedAny;
}

/**
 * Push pending outbox items to POST /api/sync/push.
 * @returns {Promise<{ pushed: number, applied: number, failed: number } | null>}
 */
export async function pushPendingMutations() {
  if (!canPush() || _syncInProgress) return null;

  _syncInProgress = true;
  emitState();

  let pushed = 0;
  let applied = 0;
  let failed = 0;

  try {
    await repDb.open();
    await repairInterruptedQueueItems();
    const deviceId = await getDeviceId();

    for (;;) {
      await uploadPendingChequeBlobs();

      const batch = await listReadyPending(10);
      const pushBatch = batch.filter((i) => i.entityType !== ENTITY_TYPES.chequeUpload);
      if (!pushBatch.length) break;

      const mutations = pushBatch.map(toPushMutation);
      for (const item of pushBatch) {
        await updateQueueItem(item.id, {
          status: QUEUE_STATUS.syncing,
          attempts: (item.attempts || 0) + 1,
        });
        if (item.entityType === ENTITY_TYPES.repShopCreate) {
          const tempShopId = item.payload?.tempShopId || item.entityId;
          if (tempShopId) {
            await updateQueuedShopLocalStatus(tempShopId, QUEUE_STATUS.syncing);
          }
        }
      }

      let response;
      try {
        response = await api.post('/sync/push', { deviceId, mutations });
      } catch (err) {
        const message = err.response?.data?.message || err.message || 'Network error';
        for (const item of pushBatch) {
          await updateQueueItem(item.id, {
            status: QUEUE_STATUS.failed,
            lastError: message,
          });
          if (item.entityType === ENTITY_TYPES.repShopCreate) {
            const tempShopId = item.payload?.tempShopId || item.entityId;
            if (tempShopId) {
              await updateQueuedShopLocalStatus(tempShopId, QUEUE_STATUS.failed);
            }
          }
        }
        failed += pushBatch.length;
        break;
      }

      const results = response.data?.results || [];
      pushed += pushBatch.length;

      for (const item of pushBatch) {
        const result = results.find((r) => r.clientMutationId === item.id);
        if (!result) {
          await updateQueueItem(item.id, {
            status: QUEUE_STATUS.pending,
            lastError: 'No result from server',
          });
          continue;
        }

        if (result.status === 'applied') {
          applied += 1;
          await updateQueueItem(item.id, {
            status: QUEUE_STATUS.synced,
            syncedAt: new Date().toISOString(),
            lastError: null,
          });

          if (item.entityType === ENTITY_TYPES.repShopCreate) {
            const tempShopId =
              result.serverIds?.tempShopId ||
              item.payload?.tempShopId ||
              item.entityId;
            const realShopId = result.serverIds?.shopId;
            if (tempShopId && realShopId) {
              await remapTempShopAfterSync(tempShopId, realShopId, item.id);
            }
          }

          if (item.entityType === ENTITY_TYPES.unloadingCreate) {
            const tempId =
              result.serverIds?.tempUnloadingId ||
              item.payload?.tempUnloadingId ||
              item.entityId;
            const realId = result.serverIds?.unloadingId;
            if (tempId && realId) {
              await remapTempUnloadingAfterSync(tempId, realId);
              await repDb.unloadings_local.put({
                id: String(tempId),
                server_id: Number(realId),
                salesperson_id: item.payload?.salespersonId,
                status: 'synced',
                queue_item_id: item.id,
              });
            }
          }
        } else {
          failed += 1;
          await updateQueueItem(item.id, {
            status: QUEUE_STATUS.failed,
            lastError: result.message || result.errorCode || 'Rejected by server',
          });

          if (item.entityType === ENTITY_TYPES.repShopCreate) {
            const tempShopId = item.payload?.tempShopId || item.entityId;
            if (tempShopId) {
              await updateQueuedShopLocalStatus(tempShopId, QUEUE_STATUS.failed);
            }
          }
        }
      }
    }

    let pull = null;
    try {
      pull = await pullServerChanges();
      if (
        pull
        && (pull.priceChanges || pull.stockChanges || pull.shopChanges
          || pull.loadingSheetChanges || pull.unloadingChanges || pull.poChanges)
      ) {
        window.dispatchEvent(new CustomEvent('vdrex:pullUpdated', { detail: pull }));
      }
    } catch {
      // Pull failure is non-fatal — push results still stand
    }

    return { pushed, applied, failed, pull };
  } finally {
    _syncInProgress = false;
    await refreshQueueCounts();
  }
}

/** Mark failed items pending, refresh counts, then push if online. */
export async function retryFailedAndPush() {
  const retried = await retryAllFailed();
  await refreshQueueCounts();
  if (canPush() && retried > 0) {
    return pushPendingMutations();
  }
  return retried > 0 ? { pushed: 0, applied: 0, failed: 0, retried } : null;
}

/** Enqueue + try immediate push when online. */
export async function enqueueAndMaybeSync(enqueueFn) {
  const item = await enqueueFn();
  await refreshQueueCounts();
  if (canPush()) {
    pushPendingMutations().catch(() => {});
  }
  return item;
}
