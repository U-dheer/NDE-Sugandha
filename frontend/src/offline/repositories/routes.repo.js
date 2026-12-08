import { salesRouteApi } from '../../services/day7';
import { getIsOnline } from '../connectivity';
import { repDb, DATASET_KEYS } from '../db';
import { setMeta } from './meta.repo';

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

async function readCachedRoutes() {
  return repDb.routes.orderBy('name').toArray();
}

async function writeRoutes(routes) {
  await repDb.transaction('rw', repDb.routes, repDb.meta, async () => {
    await repDb.routes.clear();
    if (routes.length) await repDb.routes.bulkPut(routes);
    await setMeta(DATASET_KEYS.routes, new Date().toISOString());
  });
}

/**
 * List assigned sales routes — API when online (and cache), Dexie when offline.
 * @returns {Promise<{ routes: object[], fromCache: boolean }>}
 */
export async function listRoutes() {
  if (canReachServer()) {
    try {
      const res = await salesRouteApi.list({ limit: 200 });
      const routes = res.data?.routes ?? [];
      await writeRoutes(routes);
      return { routes, fromCache: false };
    } catch (err) {
      const cached = await readCachedRoutes();
      if (cached.length) return { routes: cached, fromCache: true };
      throw err;
    }
  }

  const cached = await readCachedRoutes();
  return { routes: cached, fromCache: true };
}
