import { formatSyncAge } from '../offline/repositories/meta.repo';
import { useOffline } from '../context/OfflineContext';
import { useToast } from './Toast';

export function RepSyncStaleBanner({ syncStatus, refreshing, onRefresh }) {
  const { isOnline } = useOffline();

  if (!syncStatus || refreshing) {
    if (refreshing) {
      return (
        <div style={barStyle('#1e4d8c')}>
          <span style={{ fontSize: 11, opacity: 0.9 }}>↻</span>
          <span>Refreshing reference data…</span>
        </div>
      );
    }
    return null;
  }

  if (!syncStatus.isStale) return null;

  const ageLabel = syncStatus.neverSynced
    ? 'not downloaded yet'
    : `last synced ${formatSyncAge(syncStatus.oldestSyncedAt)}`;

  return (
    <div style={barStyle('#b45309')}>
      <span style={{ flex: 1, lineHeight: 1.35 }}>
        {isOnline
          ? `Reference data ${ageLabel} — may be outdated for offline use`
          : `Reference data ${ageLabel} — connect to refresh`}
      </span>
      {isOnline && (
        <button type="button" onClick={onRefresh} style={btnStyle}>
          Refresh data
        </button>
      )}
    </div>
  );
}

export function RepSyncRefreshButton({ syncStatus, refreshing, onRefresh }) {
  const { isOnline } = useOffline();

  if (!isOnline || !syncStatus || syncStatus.isStale || refreshing) return null;

  return (
    <button
      type="button"
      onClick={onRefresh}
      title="Refresh routes, shops, and stock for offline use"
      style={{
        background: 'rgba(255,255,255,0.12)',
        border: '1px solid rgba(255,255,255,0.2)',
        color: 'rgba(255,255,255,0.85)',
        borderRadius: 8,
        padding: '4px 10px',
        fontSize: 10,
        fontWeight: 600,
        cursor: 'pointer',
        marginTop: 4,
      }}
    >
      ↻ Refresh data
    </button>
  );
}

function barStyle(bg) {
  return {
    background: bg,
    color: '#fff',
    padding: '8px 12px',
    fontSize: 11,
    fontWeight: 600,
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
  };
}

const btnStyle = {
  background: 'rgba(255,255,255,0.2)',
  border: '1px solid rgba(255,255,255,0.35)',
  color: '#fff',
  borderRadius: 6,
  padding: '4px 10px',
  fontSize: 11,
  fontWeight: 700,
  cursor: 'pointer',
  flexShrink: 0,
};
