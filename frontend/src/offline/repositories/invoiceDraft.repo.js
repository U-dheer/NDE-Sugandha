import { repDb } from '../db';
import { getMeta, setMeta } from './meta.repo';

const LEGACY_PREFIX = 'rep-invoice-draft-';

function draftKey(shopId) {
  return `invoiceDraft:${shopId}`;
}

/** Load invoice wizard draft from IndexedDB (migrates legacy sessionStorage once). */
export async function loadInvoiceDraft(shopId) {
  await repDb.open();
  const key = draftKey(shopId);
  let draft = await getMeta(key);

  if (!draft && typeof sessionStorage !== 'undefined') {
    const legacy = sessionStorage.getItem(`${LEGACY_PREFIX}${shopId}`);
    if (legacy) {
      try {
        draft = JSON.parse(legacy);
        await setMeta(key, draft);
        sessionStorage.removeItem(`${LEGACY_PREFIX}${shopId}`);
      } catch {
        draft = null;
      }
    }
  }

  return draft;
}

/** Persist invoice wizard draft to IndexedDB. */
export async function saveInvoiceDraft(shopId, draft) {
  await repDb.open();
  await setMeta(draftKey(shopId), draft);
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(`${LEGACY_PREFIX}${shopId}`);
    } catch {
      /* ignore */
    }
  }
}

/** Remove draft after successful submit. */
export async function clearInvoiceDraft(shopId) {
  await repDb.open();
  await repDb.meta.delete(draftKey(shopId));
  if (typeof sessionStorage !== 'undefined') {
    try {
      sessionStorage.removeItem(`${LEGACY_PREFIX}${shopId}`);
    } catch {
      /* ignore */
    }
  }
}
