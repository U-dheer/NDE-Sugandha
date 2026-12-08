import { useNavigate } from 'react-router-dom';
import { useOffline } from '../context/OfflineContext';

/** Compact badge — tap to open sync status. */
export default function SyncQueueBadge({ style = {} }) {
  const navigate = useNavigate();
  const { pendingQueueCount, failedQueueCount, isSyncing } = useOffline();

  const total = pendingQueueCount + failedQueueCount;
  if (total === 0 && !isSyncing) return null;

  const hasFailed = failedQueueCount > 0;
  const bg = hasFailed ? '#dc2626' : isSyncing ? '#1d4ed8' : '#b45309';
  const label = isSyncing
    ? 'Syncing…'
    : hasFailed
      ? `${failedQueueCount} failed`
      : `${pendingQueueCount} pending`;

  return (
    <button
      type="button"
      onClick={() => navigate('/rep/sync')}
      title="View sync queue"
      style={{
        background: bg,
        border: 'none',
        color: '#fff',
        borderRadius: 8,
        padding: '5px 10px',
        fontSize: 10,
        fontWeight: 700,
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        marginTop: 4,
        ...style,
      }}
    >
      <span style={{ fontSize: 9 }}>{isSyncing ? '↻' : hasFailed ? '!' : '●'}</span>
      {label}
    </button>
  );
}
