import { useCallback, useEffect, useState } from 'react';
import { isOfflineWarehouseEnabled } from './featureFlags';
import { syncWarehousePackage, isWarehousePackageSyncing } from './warehouseBootstrap';
import { getWarehousePackageSyncStatus } from './repositories/meta.repo';

export function useWarehouseSyncRefresh() {
  const [syncStatus, setSyncStatus] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!isOfflineWarehouseEnabled()) {
      setSyncStatus(null);
      return;
    }
    try {
      setSyncStatus(await getWarehousePackageSyncStatus());
    } catch {
      setSyncStatus(null);
    }
  }, []);

  useEffect(() => {
    loadStatus();
    const interval = setInterval(loadStatus, 60_000);
    return () => clearInterval(interval);
  }, [loadStatus]);

  useEffect(() => {
    const poll = setInterval(() => {
      if (!isWarehousePackageSyncing() && !refreshing) loadStatus();
    }, 2000);
    return () => clearInterval(poll);
  }, [refreshing, loadStatus]);

  const refresh = useCallback(async () => {
    if (!isOfflineWarehouseEnabled() || refreshing || isWarehousePackageSyncing()) return null;
    setRefreshing(true);
    try {
      return await syncWarehousePackage();
    } finally {
      setRefreshing(false);
      await loadStatus();
    }
  }, [refreshing, loadStatus]);

  return {
    syncStatus,
    refreshing: refreshing || isWarehousePackageSyncing(),
    refresh,
    reloadStatus: loadStatus,
  };
}
