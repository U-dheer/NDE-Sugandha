/**
 * Phase 5 — warehouse reference data bootstrap (loading sheets, POs, salespersons).
 */

import { getIsOnline } from './connectivity';
import { isOfflineWarehouseEnabled } from './featureFlags';
import { repDb, DATASET_KEYS } from './db';
import { loadingSheetApi, salespersonApi, unloadingApi } from '../services/day7';
import { poApi, productsApi } from '../services/day3';
import { stockApi } from '../services/day4';
import { setMeta } from './repositories/meta.repo';

const BOOTSTRAP_SHEET_DAYS = 60;
const MAX_SHEETS = 120;

let _syncInProgress = false;

export function isWarehousePackageSyncing() {
  return _syncInProgress;
}

function canReachServer() {
  return getIsOnline() && (typeof navigator === 'undefined' || navigator.onLine);
}

function sheetWithinWindow(createdAt) {
  if (!createdAt) return true;
  const cutoff = Date.now() - BOOTSTRAP_SHEET_DAYS * 24 * 60 * 60 * 1000;
  return new Date(createdAt).getTime() >= cutoff;
}

/**
 * @returns {Promise<object|null>}
 */
export async function syncWarehousePackage() {
  if (!isOfflineWarehouseEnabled() || !canReachServer()) return null;
  if (_syncInProgress) return null;

  _syncInProgress = true;
  const bootstrapAt = new Date().toISOString();

  try {
    await repDb.open();

    const [listRes, unlRes, spRes, poRes, prodRes] = await Promise.all([
      loadingSheetApi.list({}),
      unloadingApi.list({}),
      salespersonApi.list({ is_active: 'true' }),
      poApi.list({ status: 'approved' }),
      productsApi.list({ isActive: 'true' }),
    ]);

    const sheets = (listRes.data?.loadingSheets || [])
      .filter((s) => sheetWithinWindow(s.created_at))
      .slice(0, MAX_SHEETS);

    const unloadings = unlRes.data?.unloadings || [];

    await repDb.transaction('rw', repDb.loading_sheets, repDb.loading_sheet_details, repDb.unloadings, async () => {
      await repDb.loading_sheets.clear();
      await repDb.loading_sheet_details.clear();
      if (sheets.length) await repDb.loading_sheets.bulkPut(sheets);
      await repDb.unloadings.clear();
      if (unloadings.length) await repDb.unloadings.bulkPut(unloadings);
    });

    let detailCount = 0;
    for (const sheet of sheets) {
      try {
        const detailRes = await loadingSheetApi.get(sheet.id);
        const loadingSheet = detailRes.data?.loadingSheet;
        const items = detailRes.data?.items || [];
        if (loadingSheet) {
          await repDb.loading_sheet_details.put({
            sheet_id: sheet.id,
            loadingSheet,
            items,
          });
          detailCount += 1;
        }
      } catch {
        // skip failed detail
      }
    }

    const salespersons = spRes.data?.salespersons || [];
    const approvedPos = poRes.data?.purchaseOrders || [];
    const products = prodRes.data?.products || [];

    let repStockSnapshots = 0;
    for (const sp of salespersons) {
      try {
        // eslint-disable-next-line no-await-in-loop
        const rows = await cacheRepStockSnapshot(sp.id);
        if (rows?.length) repStockSnapshots += 1;
      } catch {
        // skip
      }
    }

    await repDb.transaction('rw', repDb.salespersons, repDb.approved_pos, repDb.grn_products, async () => {
      await repDb.salespersons.clear();
      if (salespersons.length) await repDb.salespersons.bulkPut(salespersons);
      await repDb.approved_pos.clear();
      if (approvedPos.length) await repDb.approved_pos.bulkPut(approvedPos);
      await repDb.grn_products.clear();
      if (products.length) {
        await repDb.grn_products.bulkPut(
          products.map((p) => ({ ...p, id: p.id }))
        );
      }
    });

    const poLines = [];
    for (const po of approvedPos.slice(0, 80)) {
      try {
        const poDetail = await poApi.get(po.id);
        poLines.push({
          po_id: po.id,
          items: poDetail.data?.items || [],
        });
      } catch {
        // skip
      }
    }
    await repDb.transaction('rw', repDb.po_products, async () => {
      await repDb.po_products.clear();
      if (poLines.length) await repDb.po_products.bulkPut(poLines);
    });

    const now = new Date().toISOString();
    await setMeta(DATASET_KEYS.loadingSheets, now);
    await setMeta(DATASET_KEYS.unloadings, now);
    await setMeta(DATASET_KEYS.salespersons, now);
    await setMeta(DATASET_KEYS.approvedPos, now);
    await setMeta(DATASET_KEYS.grnProducts, now);
    await setMeta(DATASET_KEYS.repStockSnapshots, now);
    await setMeta(DATASET_KEYS.warehousePullCursor, bootstrapAt);

    return {
      loadingSheets: sheets.length,
      loadingSheetDetails: detailCount,
      unloadings: unloadings.length,
      salespersons: salespersons.length,
      repStockSnapshots,
      approvedPos: approvedPos.length,
      products: products.length,
    };
  } finally {
    _syncInProgress = false;
  }
}

/** Cache rep stock aggregates for one salesperson (unloading form). */
export async function cacheRepStockSnapshot(salespersonId) {
  if (!canReachServer()) return null;
  const spId = Number.parseInt(String(salespersonId), 10);
  if (!Number.isFinite(spId)) return null;

  const res = await stockApi.listBatches({ storeType: 'rep', salespersonId: spId });
  const batches = res.data?.batches || [];
  const map = new Map();
  for (const b of batches) {
    if (!map.has(b.product_id)) {
      map.set(b.product_id, {
        product_id: b.product_id,
        product_name: b.product_name,
        sku: b.sku,
        unit: b.unit,
        total_qty: 0,
      });
    }
    map.get(b.product_id).total_qty += Number(b.qty_available);
  }
  const products = [...map.values()];
  const row = { id: `sp_${spId}`, salesperson_id: spId, products, cached_at: new Date().toISOString() };
  await repDb.rep_stock_snapshot.put(row);
  return products;
}

export function bootstrapWarehouseDataIfOnline(role) {
  if (!isOfflineWarehouseEnabled()) return;
  if (role !== 'warehouse' && role !== 'admin') return;
  if (!canReachServer()) return;
  syncWarehousePackage().catch(() => {});
}
