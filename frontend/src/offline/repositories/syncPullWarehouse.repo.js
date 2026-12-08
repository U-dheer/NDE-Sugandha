import { repDb, DATASET_KEYS } from '../db';
import { setMeta } from './meta.repo';

function countWarehouseChanges(changes) {
  return (
    (changes.loadingSheets?.length || 0)
    + (changes.loadingSheetDetails?.length || 0)
    + (changes.unloadings?.length || 0)
    + (changes.purchaseOrders?.length || 0)
  );
}

export async function mergeWarehousePullChanges(changes) {
  if (!changes) {
    return { loadingSheetChanges: 0, unloadingChanges: 0, poChanges: 0 };
  }

  await repDb.transaction('rw', repDb.loading_sheets, repDb.loading_sheet_details, async () => {
    if (changes.loadingSheets?.length) {
      await repDb.loading_sheets.bulkPut(changes.loadingSheets);
    }
    for (const detail of changes.loadingSheetDetails || []) {
      if (detail?.sheetId && detail.loadingSheet) {
        await repDb.loading_sheet_details.put({
          sheet_id: detail.sheetId,
          loadingSheet: detail.loadingSheet,
          items: detail.items || [],
        });
      }
    }
  });

  if (changes.unloadings?.length) {
    await repDb.unloadings.bulkPut(changes.unloadings);
  }

  if (changes.purchaseOrders?.length) {
    await repDb.approved_pos.bulkPut(changes.purchaseOrders);
  }

  const loadingSheetChanges =
    (changes.loadingSheets?.length || 0) + (changes.loadingSheetDetails?.length || 0);
  const unloadingChanges = changes.unloadings?.length || 0;
  const poChanges = changes.purchaseOrders?.length || 0;

  if (loadingSheetChanges > 0) {
    await setMeta(DATASET_KEYS.loadingSheets, new Date().toISOString());
  }
  if (unloadingChanges > 0) {
    await setMeta(DATASET_KEYS.unloadings, new Date().toISOString());
  }
  if (poChanges > 0) {
    await setMeta(DATASET_KEYS.approvedPos, new Date().toISOString());
  }

  return { loadingSheetChanges, unloadingChanges, poChanges };
}

export { countWarehouseChanges };
