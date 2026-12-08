import { ENTITY_TYPES } from './db';

/** Human-readable labels for sync_queue entityType values. */
export const ENTITY_LABELS = {
  [ENTITY_TYPES.lostCall]: 'Lost call',
  [ENTITY_TYPES.repInvoice]: 'Sales invoice',
  [ENTITY_TYPES.salesReference]: 'Pre-order',
  [ENTITY_TYPES.repReturn]: 'Return',
  [ENTITY_TYPES.chequeUpload]: 'Cheque photo',
  [ENTITY_TYPES.receiptsSettlement]: 'Receipts / cash',
  [ENTITY_TYPES.invoiceCollect]: 'Invoice collection',
  [ENTITY_TYPES.repShopCreate]: 'New shop',
  [ENTITY_TYPES.unloadingCreate]: 'Unloading',
  [ENTITY_TYPES.unloadingUpdateItems]: 'Unloading update',
  [ENTITY_TYPES.grnCreate]: 'GRN',
};

export function labelForEntityType(entityType) {
  return ENTITY_LABELS[entityType] || entityType?.replace(/_/g, ' ') || 'Unknown';
}

export const STATUS_LABELS = {
  pending: 'Pending',
  syncing: 'Syncing',
  synced: 'Synced',
  failed: 'Failed',
  conflict: 'Needs attention',
};

export const STATUS_COLORS = {
  pending: '#b45309',
  syncing: '#1d4ed8',
  synced: '#15803d',
  failed: '#dc2626',
  conflict: '#7c2d12',
};
