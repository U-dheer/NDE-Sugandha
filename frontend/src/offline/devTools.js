/**
 * Localhost-only helpers for testing offline sync (console).
 * Usage: vdrexDev.simulateStaleSync() then reload /rep/dashboard
 */

import { repDb, DATASET_KEYS, ENTITY_TYPES, QUEUE_STATUS } from './db';
import { enqueueMutation, listQueueItems } from './repositories/syncQueue.repo';
import { enqueueAndMaybeSync, pushPendingMutations } from './syncWorker';
import { getRepPackageSyncStatus, setMeta } from './repositories/meta.repo';
import { syncRepPackage } from './repBootstrap';

const PACKAGE_KEYS = [
  DATASET_KEYS.routes,
  DATASET_KEYS.shops,
  DATASET_KEYS.shopDetails,
  DATASET_KEYS.repStock,
];

function staleIso(daysAgo = 2) {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
}

export async function simulateStaleSync(daysAgo = 2) {
  await repDb.open();
  const iso = staleIso(daysAgo);
  await repDb.transaction('rw', repDb.meta, async () => {
    for (const key of PACKAGE_KEYS) {
      await setMeta(key, iso);
    }
  });
  console.info(`[vdrexDev] Set all sync timestamps to ${iso} (${daysAgo} days ago). Reload /rep/dashboard.`);
  return iso;
}

export async function showSyncStatus() {
  const status = await getRepPackageSyncStatus();
  console.table(
    status.entries.map((e) => ({
      key: e.key,
      syncedAt: e.syncedAt,
      stale: e.stale,
    }))
  );
  console.info('[vdrexDev] isStale:', status.isStale, '| oldest:', status.oldestSyncedAt);
  return status;
}

export async function refreshNow() {
  const result = await syncRepPackage();
  console.info('[vdrexDev] refresh result:', result);
  return result;
}

export async function enqueueTestLostCall(shopId = 1, notes = 'Test offline lost call') {
  await repDb.open();
  const item = await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.lostCall,
      payload: { shopId: Number(shopId), notes },
    })
  );
  console.info('[vdrexDev] Queued lost call:', item.id);
  return item;
}

export async function enqueueTestReturn(shopId = 1) {
  await repDb.open();
  const item = await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.repReturn,
      payload: {
        shopId: Number(shopId),
        repNotes: 'Test offline return',
        lines: [{ productId: 1, qtyCases: 0, qtyPieces: 1, mrp: 100 }],
      },
    })
  );
  console.info('[vdrexDev] Queued test return:', item.id);
  return item;
}

export async function showQueue() {
  await repDb.open();
  const items = await listQueueItems();
  console.table(items.map((i) => ({
    id: i.id,
    entityType: i.entityType,
    status: i.status,
    attempts: i.attempts,
    lastError: i.lastError,
    createdAt: i.createdAt,
  })));
  return items;
}

export async function pushQueue() {
  const result = await pushPendingMutations();
  console.info('[vdrexDev] push result:', result);
  await showQueue();
  return result;
}

/** Fix legacy queue payloads that stored Dexie composite product ids (e.g. "1_pre_5"). */
export async function repairQueueProductIds() {
  await repDb.open();
  const items = await listQueueItems();
  let fixed = 0;
  for (const item of items) {
    if (item.entityType !== ENTITY_TYPES.salesReference || !Array.isArray(item.payload?.items)) continue;
    const itemsFixed = item.payload.items.map((it) => {
      const raw = it.productId;
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) return it;
      const match = String(raw ?? '').match(/_(\d+)$/);
      if (!match) return it;
      return { ...it, productId: Number(match[1]) };
    });
    const changed = JSON.stringify(itemsFixed) !== JSON.stringify(item.payload.items);
    if (changed) {
      await repDb.sync_queue.update(item.id, {
        payload: { ...item.payload, items: itemsFixed },
        lastError: null,
        status: QUEUE_STATUS.pending,
      });
      fixed += 1;
    }
  }
  console.info(`[vdrexDev] Repaired productId on ${fixed} queue item(s). Run pushQueue().`);
  return fixed;
}

export function installOfflineDevTools() {
  if (typeof window === 'undefined') return;
  if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') return;

  window.vdrexDev = {
    simulateStaleSync,
    showSyncStatus,
    refreshNow,
    enqueueTestLostCall,
    enqueueTestReturn,
    showQueue,
    pushQueue,
    repairQueueProductIds,
    help: () => {
      console.info(`
vdrexDev commands (localhost only):
  vdrexDev.simulateStaleSync(2)       — backdate reference sync, reload dashboard
  vdrexDev.showSyncStatus()           — print lastSyncedAt timestamps
  vdrexDev.refreshNow()               — download routes/shops/stock
  vdrexDev.enqueueTestLostCall(1)     — queue test lost call (shop id 1)
  vdrexDev.enqueueTestReturn(1)       — queue test return (shop id 1, product 1)
  vdrexDev.showQueue()                — print sync_queue
  vdrexDev.pushQueue()                — push pending mutations now
  vdrexDev.repairQueueProductIds()    — fix composite product ids in queue
      `.trim());
    },
  };

  console.info('[vdrexDev] Offline test helpers ready — run vdrexDev.help()');
}
