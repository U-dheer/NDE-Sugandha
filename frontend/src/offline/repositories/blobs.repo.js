import { repDb } from '../db';

function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `blob-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Store cheque image blob (draft or queue-linked). */
export async function saveChequeBlob({ blob, mimeType, ownerKey = null }) {
  await repDb.open();
  const id = newId();
  await repDb.blobs.add({
    id,
    queueItemId: ownerKey,
    blob,
    mimeType: mimeType || blob.type || 'image/jpeg',
  });
  return id;
}

/** @returns {Promise<{ id, queueItemId, blob, mimeType } | undefined>} */
export async function getChequeBlob(blobId) {
  await repDb.open();
  return repDb.blobs.get(blobId);
}

export async function deleteChequeBlob(blobId) {
  await repDb.open();
  await repDb.blobs.delete(blobId);
}

/** Get blob stored for a sync_queue cheque_upload item. */
export async function getBlobForQueueItem(queueItemId) {
  await repDb.open();
  const byId = await repDb.blobs.get(queueItemId);
  if (byId) return byId;
  return repDb.blobs.where('queueItemId').equals(queueItemId).first();
}
