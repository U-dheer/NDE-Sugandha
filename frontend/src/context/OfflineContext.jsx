import { createContext, useContext, useEffect, useRef, useState } from 'react';
import {
  getIsOnline,
  subscribeConnectivity,
  subscribeChecking,
} from '../offline/connectivity';
import {
  pushPendingMutations,
  refreshQueueCounts,
  subscribeSyncState,
} from '../offline/syncWorker';

const OfflineContext = createContext(null);

export function OfflineProvider({ children }) {
  const [isOnline, setIsOnline] = useState(getIsOnline);
  const [isChecking, setIsChecking] = useState(false);
  const [justReconnected, setJustReconnected] = useState(false);
  const [syncState, setSyncState] = useState({
    isSyncing: false,
    pendingQueueCount: 0,
    failedQueueCount: 0,
  });
  const wasOfflineRef = useRef(!getIsOnline());

  useEffect(() => {
    refreshQueueCounts().catch(() => {});
    return subscribeSyncState(setSyncState);
  }, []);

  useEffect(() => {
    const unsubOnline = subscribeConnectivity((online) => {
      if (online && wasOfflineRef.current) {
        setJustReconnected(true);
        setTimeout(() => setJustReconnected(false), 4000);
        pushPendingMutations().catch(() => {});
      }
      wasOfflineRef.current = !online;
      setIsOnline(online);
    });

    const unsubChecking = subscribeChecking(setIsChecking);

    return () => {
      unsubOnline();
      unsubChecking();
    };
  }, []);

  return (
    <OfflineContext.Provider
      value={{
        isOnline,
        isChecking,
        justReconnected,
        pendingQueueCount: syncState.pendingQueueCount,
        failedQueueCount: syncState.failedQueueCount,
        isSyncing: syncState.isSyncing,
        triggerSync: () => pushPendingMutations(),
      }}
    >
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline() {
  const ctx = useContext(OfflineContext);
  if (!ctx) throw new Error('useOffline must be used within <OfflineProvider>');
  return ctx;
}
