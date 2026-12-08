/**

 * Phase 2–3 — Dexie schema (rep reference data + sync outbox).

 * Separate from vdrex_offline (auth in authStore.js).

 *

 * Bump version + add upgrade() when changing stores — never bump without upgrade handler.

 */



import Dexie from 'dexie';



export const repDb = new Dexie('vdrex_rep');



repDb.version(1).stores({

  meta: 'key',

  routes: 'id, name',

  shops: 'id, route_id, name',

  products: 'id, shop_id, product_id',

  rep_stock_batches: 'id, product_id',

  customer_categories: 'id',

});



repDb.version(2).stores({

  meta: 'key',

  routes: 'id, name',

  shops: 'id, route_id, name',

  products: 'id, shop_id, product_id',

  rep_stock_batches: 'id, product_id',

  customer_categories: 'id',

  shop_details: 'shop_id',

});



repDb.version(3).stores({

  meta: 'key',

  routes: 'id, name',

  shops: 'id, route_id, name',

  products: 'id, shop_id, product_id',

  rep_stock_batches: 'id, product_id',

  customer_categories: 'id',

  shop_details: 'shop_id',

  sync_queue: 'id, status, entityType, createdAt',

  blobs: 'id, queueItemId',

});

repDb.version(4).stores({

  meta: 'key',

  routes: 'id, name',

  shops: 'id, route_id, name',

  products: 'id, shop_id, product_id',

  rep_stock_batches: 'id, product_id',

  customer_categories: 'id',

  shop_details: 'shop_id',

  sync_queue: 'id, status, entityType, createdAt',

  blobs: 'id, queueItemId',

  loading_sheets: 'id, status, created_at',

  loading_sheet_details: 'sheet_id',

  salespersons: 'id',

  rep_stock_snapshot: 'id, salesperson_id',

  approved_pos: 'id',

  po_products: 'po_id',

  unloadings_local: 'id, server_id',

  grn_products: 'id',

});

repDb.version(5).stores({
  meta: 'key',
  routes: 'id, name',
  shops: 'id, route_id, name',
  products: 'id, shop_id, product_id',
  rep_stock_batches: 'id, product_id',
  customer_categories: 'id',
  shop_details: 'shop_id',
  sync_queue: 'id, status, entityType, createdAt',
  blobs: 'id, queueItemId',
  loading_sheets: 'id, status, created_at',
  loading_sheet_details: 'sheet_id',
  salespersons: 'id',
  rep_stock_snapshot: 'id, salesperson_id',
  approved_pos: 'id',
  po_products: 'po_id',
  unloadings: 'id, status, created_at',
  unloadings_local: 'id, server_id',
  grn_products: 'id',
});

repDb.version(6).stores({
  meta: 'key',
  routes: 'id, name',
  shops: 'id, route_id, name',
  products: 'id, shop_id, product_id',
  rep_stock_batches: 'id, product_id',
  customer_categories: 'id',
  shop_details: 'shop_id',
  sync_queue: 'id, status, entityType, createdAt',
  blobs: 'id, queueItemId',
  loading_sheets: 'id, status, created_at',
  loading_sheet_details: 'sheet_id',
  salespersons: 'id',
  rep_stock_snapshot: 'id, salesperson_id',
  approved_pos: 'id',
  po_products: 'po_id',
  unloadings: 'id, status, created_at',
  unloadings_local: 'id, server_id',
  grn_products: 'id',
  branding: 'key',
});



/** @typedef {'pending'|'syncing'|'synced'|'failed'|'conflict'} QueueStatus */



export const QUEUE_STATUS = {

  pending: 'pending',

  syncing: 'syncing',

  synced: 'synced',

  failed: 'failed',

  conflict: 'conflict',

};



export const ENTITY_TYPES = {

  lostCall: 'lost_call',

  repInvoice: 'rep_invoice',

  salesReference: 'sales_reference',

  repReturn: 'rep_return',

  chequeUpload: 'cheque_upload',

  receiptsSettlement: 'receipts_settlement',

  invoiceCollect: 'invoice_collect',

  repShopCreate: 'rep_shop_create',

  unloadingCreate: 'unloading_create',

  unloadingUpdateItems: 'unloading_update_items',

  grnCreate: 'grn_create',

};



/** Maps local entityType → API mutation type for POST /api/sync/push */

export const MUTATION_TYPES = {

  [ENTITY_TYPES.lostCall]: 'lost_call_create',

  [ENTITY_TYPES.repInvoice]: 'rep_invoice_create',

  [ENTITY_TYPES.salesReference]: 'sales_reference_create',

  [ENTITY_TYPES.repReturn]: 'rep_return_create',

  [ENTITY_TYPES.chequeUpload]: 'cheque_upload',

  [ENTITY_TYPES.receiptsSettlement]: 'receipts_settlement_create',

  [ENTITY_TYPES.invoiceCollect]: 'invoice_collect_create',

  [ENTITY_TYPES.repShopCreate]: 'rep_shop_create',

  [ENTITY_TYPES.unloadingCreate]: 'unloading_create',

  [ENTITY_TYPES.unloadingUpdateItems]: 'unloading_update_items',

  [ENTITY_TYPES.grnCreate]: 'grn_create',

};



export const DATASET_KEYS = {

  routes: 'lastSyncedAt:routes',

  shops: 'lastSyncedAt:shops',

  products: 'lastSyncedAt:products',

  repStock: 'lastSyncedAt:rep_stock',

  customerCategories: 'lastSyncedAt:customer_categories',

  shopDetails: 'lastSyncedAt:shop_details',

  deviceId: 'deviceId',

  lastPullCursor: 'lastPullCursor',

  lastPullAt: 'lastPullAt',

  branding: 'lastSyncedAt:branding',

  loadingSheets: 'lastSyncedAt:loading_sheets',

  unloadings: 'lastSyncedAt:unloadings',

  salespersons: 'lastSyncedAt:salespersons',

  repStockSnapshots: 'lastSyncedAt:rep_stock_snapshots',

  approvedPos: 'lastSyncedAt:approved_pos',

  grnProducts: 'lastSyncedAt:grn_products',

  warehousePullCursor: 'lastPullCursor:warehouse',

};



/** @returns {Promise<boolean>} */

export async function isRepDbReady() {

  try {

    await repDb.open();

    return true;

  } catch {

    return false;

  }

}


