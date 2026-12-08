import { ENTITY_TYPES, QUEUE_STATUS, repDb } from '../db';
import { deleteChequeBlob, getChequeBlob } from './blobs.repo';
import { enqueueMutation, updateQueueItem } from './syncQueue.repo';

/**
 * Move draft cheque blob into a cheque_upload queue item.
 * @returns {Promise<string>} queue item id (dependency for parent mutation)
 */
export async function promoteChequeBlobToQueue(chequeBlobId) {
  const rec = await getChequeBlob(chequeBlobId);
  if (!rec?.blob) {
    throw new Error('Cheque photo not found — go back to the payment step');
  }

  const chequeItem = await enqueueMutation({
    entityType: ENTITY_TYPES.chequeUpload,
    payload: { mimeType: rec.mimeType },
  });

  await deleteChequeBlob(chequeBlobId);
  await repDb.blobs.put({
    id: chequeItem.id,
    queueItemId: chequeItem.id,
    blob: rec.blob,
    mimeType: rec.mimeType,
  });

  return chequeItem.id;
}

/**
 * Resolve cheque blob ref from draft payment and return dependency ids.
 * @param {object} payments
 * @returns {Promise<{ payments: object, dependencies: string[] }>}
 */
export async function resolveChequeDependencies(payments) {
  const p = { ...payments };
  const deps = [];
  const cheque = p.cheque;
  if (!cheque?.chequeBlobId) {
    return { payments: p, dependencies: deps };
  }

  const queueId = await promoteChequeBlobToQueue(cheque.chequeBlobId);
  deps.push(queueId);
  const { chequeBlobId, ...chequeRest } = cheque;
  p.cheque = { ...chequeRest };
  return { payments: p, dependencies: deps };
}

/** Patch pending queue items that depend on a synced cheque upload. */
export async function patchDependentsWithChequePath(chequeQueueId, imagePath) {
  await repDb.open();
  const pending = await repDb.sync_queue
    .where('status')
    .anyOf(QUEUE_STATUS.pending, QUEUE_STATUS.syncing)
    .toArray();

  for (const item of pending) {
    if (!(item.dependencies || []).includes(chequeQueueId)) continue;

    const payload = { ...item.payload };

    if (payload.payments?.cheque) {
      payload.payments = {
        ...payload.payments,
        cheque: { ...payload.payments.cheque, imagePath },
      };
    }
    if (payload.mode === 'cheque' || payload.chequeImagePath !== undefined) {
      payload.chequeImagePath = imagePath;
    }

    await updateQueueItem(item.id, { payload });
  }
}
