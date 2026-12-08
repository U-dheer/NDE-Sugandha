import { useCallback, useEffect, useState } from 'react';
import { syncRepPackage, isRepPackageSyncing } from './repBootstrap';
import { getRepPackageSyncStatus } from './repositories/meta.repo';

export function useRepSyncRefresh() {
  const [syncStatus, setSyncStatus] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      setSyncStatus(await getRepPackageSyncStatus());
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
      if (!isRepPackageSyncing() && !refreshing) loadStatus();
    }, 2000);
    return () => clearInterval(poll);
  }, [refreshing, loadStatus]);

  const refresh = useCallback(async () => {
    if (refreshing || isRepPackageSyncing()) return null;
    setRefreshing(true);
    try {
      return await syncRepPackage();
    } finally {
      setRefreshing(false);
      await loadStatus();
    }
  }, [refreshing, loadStatus]);

  return {
    syncStatus,
    refreshing: refreshing || isRepPackageSyncing(),
    refresh,
    reloadStatus: loadStatus,
  };
}
