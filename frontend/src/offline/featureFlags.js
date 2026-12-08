/** Phase 5 — warehouse offline (opt-in via VITE_OFFLINE_WAREHOUSE_ENABLED=true). */
export function isOfflineWarehouseEnabled() {
  const v = import.meta.env.VITE_OFFLINE_WAREHOUSE_ENABLED;
  if (v === 'false' || v === '0') return false;
  if (v === 'true' || v === '1') return true;
  return true;
}

export function isWarehouseRole(role) {
  return role === 'warehouse';
}
