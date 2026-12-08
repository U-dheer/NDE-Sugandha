import { repDb, QUEUE_STATUS, MUTATION_TYPES } from '../db';

function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `q-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * @typedef {object} QueueItem
 * @property {string} id
 * @property {string} entityType
 * @property {string} [entityId]
 * @property {object} payload
 * @property {string[]} [dependencies]
 * @property {string} status
 * @property {number} attempts
 * @property {string} [lastError]
 * @property {string} createdAt
 * @property {string} [syncedAt]
 */

/** @returns {Promise<number>} */
export async function countPendingQueue() {
  return repDb.sync_queue
    .where('status')
    .anyOf(QUEUE_STATUS.pending, QUEUE_STATUS.syncing)
    .count();
}

/** @returns {Promise<number>} */
export async function countFailedQueue() {
  return repDb.sync_queue.where('status').equals(QUEUE_STATUS.failed).count();
}

/** @returns {Promise<QueueItem[]>} */
export async function listQueueItems({ status } = {}) {
  if (status) {
    return repDb.sync_queue.where('status').equals(status).sortBy('createdAt');
  }
  return repDb.sync_queue.orderBy('createdAt').toArray();
}

/**
 * @param {object} params
 * @param {string} params.entityType
 * @param {object} params.payload
 * @param {string} [params.entityId]
 * @param {string[]} [params.dependencies]
 * @returns {Promise<QueueItem>}
 */
export async function enqueueMutation({
  entityType,
  payload,
  entityId = null,
  dependencies = [],
}) {
  const item = {
    id: newId(),
    entityType,
    entityId,
    payload,
    dependencies,
    status: QUEUE_STATUS.pending,
    attempts: 0,
    lastError: null,
    createdAt: new Date().toISOString(),
    syncedAt: null,
  };
  await repDb.sync_queue.add(item);
  return item;
}

/** Pending items whose dependencies are all synced (or none). */
export async function listReadyPending(limit = 10) {
  const pending = await repDb.sync_queue
    .where('status')
    .equals(QUEUE_STATUS.pending)
    .sortBy('createdAt');

  const syncedIds = new Set(
    (await repDb.sync_queue.where('status').equals(QUEUE_STATUS.synced).toArray()).map((r) => r.id)
  );

  const ready = pending.filter((item) => {
    const deps = item.dependencies || [];
    return deps.every((depId) => syncedIds.has(depId));
  });

  return ready.slice(0, limit);
}

/** @param {string} id @param {Partial<QueueItem>} patch */
export async function updateQueueItem(id, patch) {
  await repDb.sync_queue.update(id, patch);
}

/** Reset all failed items to pending so they can be pushed again. @returns {Promise<number>} */
export async function retryAllFailed() {
  const failed = await repDb.sync_queue.where('status').equals(QUEUE_STATUS.failed).toArray();
  for (const item of failed) {
    await repDb.sync_queue.update(item.id, {
      status: QUEUE_STATUS.pending,
      lastError: null,
    });
  }
  return failed.length;
}

/** Reset one failed (or stuck syncing) item to pending. @returns {Promise<boolean>} */
export async function retryQueueItem(id) {
  const item = await repDb.sync_queue.get(id);
  if (!item) return false;
  const retriable =
    item.status === QUEUE_STATUS.failed ||
    item.status === QUEUE_STATUS.syncing ||
    (item.status === QUEUE_STATUS.pending && item.lastError && (item.attempts || 0) > 0);
  if (!retriable) return false;
  await repDb.sync_queue.update(id, {
    status: QUEUE_STATUS.pending,
    lastError: null,
  });
  return true;
}

/**
 * Fix queue rows stuck after interrupted sync or older clients that kept errors on pending.
 * @returns {Promise<number>} number of items repaired
 */
export async function repairInterruptedQueueItems() {
  let repaired = 0;

  const syncing = await repDb.sync_queue.where('status').equals(QUEUE_STATUS.syncing).toArray();
  for (const item of syncing) {
    await repDb.sync_queue.update(item.id, {
      status: item.lastError ? QUEUE_STATUS.failed : QUEUE_STATUS.pending,
    });
    repaired += 1;
  }

  const pending = await repDb.sync_queue.where('status').equals(QUEUE_STATUS.pending).toArray();
  for (const item of pending) {
    if (item.lastError && (item.attempts || 0) > 0) {
      await repDb.sync_queue.update(item.id, { status: QUEUE_STATUS.failed });
      repaired += 1;
    }
  }

  return repaired;
}

/** @param {QueueItem} item */
export function toPushMutation(item) {
  const type = MUTATION_TYPES[item.entityType];
  if (!type) {
    throw new Error(`Unknown entityType: ${item.entityType}`);
  }
  return {
    clientMutationId: item.id,
    type,
    createdAt: item.createdAt,
    payload: item.payload,
  };
}
