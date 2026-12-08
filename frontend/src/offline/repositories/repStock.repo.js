import { stockApi } from '../../services/day4';
import { getIsOnline } from '../connectivity';
import { repDb, DATASET_KEYS } from '../db';
import { setMeta } from './meta.repo';

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

async function readCachedBatches() {
  return repDb.rep_stock_batches.toArray();
}

async function writeBatches(batches) {
  await repDb.transaction('rw', repDb.rep_stock_batches, repDb.meta, async () => {
    await repDb.rep_stock_batches.clear();
    if (batches.length) await repDb.rep_stock_batches.bulkPut(batches);
    await setMeta(DATASET_KEYS.repStock, new Date().toISOString());
  });
}

/**
 * Rep van stock batches — API when online (and cache), Dexie when offline.
 * @returns {Promise<{ batches: object[], fromCache: boolean }>}
 */
export async function listRepStockBatches() {
  if (canReachServer()) {
    try {
      const res = await stockApi.listBatches({ storeType: 'rep' });
      const batches = res.data?.batches ?? [];
      await writeBatches(batches);
      return { batches, fromCache: false };
    } catch (err) {
      const cached = await readCachedBatches();
      if (cached.length) return { batches: cached, fromCache: true };
      throw err;
    }
  }

  const cached = await readCachedBatches();
  return { batches: cached, fromCache: true };
}

/** Replace all cached rep stock (bootstrap). */
export async function replaceAllRepStockBatches(batches) {
  await writeBatches(batches);
}

/**
 * Rep pre-invoice stock batches (rep_pre store) — online-only, no offline cache.
 * @returns {Promise<{ batches: object[] }>}
 */
export async function listRepPreInvStockBatches() {
  const res = await stockApi.listBatches({ storeType: 'rep_pre' });
  return { batches: res.data?.batches ?? [] };
}
