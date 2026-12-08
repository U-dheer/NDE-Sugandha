import { useNavigate } from 'react-router-dom';
import { useOffline } from '../context/OfflineContext';

export default function OfflineBanner() {
  const navigate = useNavigate();
  const {
    isOnline,
    isChecking,
    justReconnected,
    isSyncing,
    pendingQueueCount,
    failedQueueCount,
  } = useOffline();

  const hasQueue = pendingQueueCount > 0 || failedQueueCount > 0;
  const canOpenSync = hasQueue || isSyncing || failedQueueCount > 0;

  if (isOnline && !justReconnected && !isSyncing && !hasQueue) return null;

  let bg = '#b45309';
  let text = 'You are offline — connect to sync when back online';
  let icon = '●';

  if (isSyncing) {
    bg = '#1d4ed8';
    text =
      pendingQueueCount > 0
        ? `Syncing… (${pendingQueueCount} pending)`
        : 'Syncing…';
    icon = '↻';
  } else if (justReconnected) {
    bg = '#15803d';
    text = hasQueue
      ? `Back online — syncing ${pendingQueueCount} item(s)…`
      : 'Back online';
    icon = '✓';
  } else if (!isOnline && hasQueue) {
    bg = '#b45309';
    text = `${pendingQueueCount} item(s) will sync when back online`;
    icon = '●';
  } else if (isOnline && hasQueue) {
    bg = failedQueueCount > 0 ? '#b45309' : '#1d4ed8';
    text =
      failedQueueCount > 0
        ? `${failedQueueCount} sync failed · ${pendingQueueCount} pending`
        : `${pendingQueueCount} item(s) waiting to sync`;
    icon = failedQueueCount > 0 ? '!' : '↻';
  } else if (isChecking && navigator.onLine) {
    bg = '#92400e';
    text = 'Checking connection…';
    icon = '…';
  }

  const openSync = () => {
    if (canOpenSync) navigate('/rep/sync');
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print"
      onClick={canOpenSync ? openSync : undefined}
      onKeyDown={
        canOpenSync
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openSync();
              }
            }
          : undefined
      }
      tabIndex={canOpenSync ? 0 : undefined}
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 9999,
        background: bg,
        color: '#fff',
        padding: '8px 14px',
        fontSize: 12,
        fontWeight: 600,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
        cursor: canOpenSync ? 'pointer' : 'default',
      }}
    >
      <span style={{ fontSize: 10, opacity: 0.9 }}>{icon}</span>
      <span>{text}</span>
      {canOpenSync && (
        <span style={{ fontSize: 10, opacity: 0.85, textDecoration: 'underline' }}>Details</span>
      )}
    </div>
  );
}
