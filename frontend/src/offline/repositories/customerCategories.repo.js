import { customerCategoryApi } from '../../services/day6';
import { getIsOnline } from '../connectivity';
import { repDb, DATASET_KEYS } from '../db';
import { setMeta } from './meta.repo';

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

/** Write categories to Dexie + update lastSyncedAt. */
export async function cacheCustomerCategories(categories) {
  await repDb.open();
  await repDb.transaction('rw', repDb.customer_categories, repDb.meta, async () => {
    await repDb.customer_categories.clear();
    if (categories.length) await repDb.customer_categories.bulkPut(categories);
    await setMeta(DATASET_KEYS.customerCategories, new Date().toISOString());
  });
}

/** Read cached active categories (offline New Shop). */
export async function listCachedCustomerCategories() {
  await repDb.open();
  const cats = await repDb.customer_categories.toArray();
  return cats.filter((c) => c.is_active !== false);
}

/** Fetch from API when online and persist to Dexie. */
export async function syncCustomerCategoriesFromApi() {
  if (!canReachServer()) return null;
  const res = await customerCategoryApi.list({ is_active: 'true' });
  const categories = res.data?.categories ?? [];
  await cacheCustomerCategories(categories);
  return categories;
}
