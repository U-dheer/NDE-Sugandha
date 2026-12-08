import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useOffline } from '../context/OfflineContext';
import { useToast } from '../components/Toast';
import { listQueueItems, retryQueueItem } from '../offline/repositories/syncQueue.repo';
import { QUEUE_STATUS } from '../offline/db';
import { labelForEntityType, STATUS_COLORS, STATUS_LABELS } from '../offline/queueLabels';
import { subscribeSyncState, retryFailedAndPush } from '../offline/syncWorker';
import { useBranding } from '../context/BrandingContext';

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'Pending' },
  { key: 'failed', label: 'Failed' },
  { key: 'synced', label: 'Synced' },
];

function formatWhen(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Colombo',
  });
}

function summaryLine(item) {
  const p = item.payload || {};
  if (p.shopName) return p.shopName;
  if (p.shopId) return `Shop #${p.shopId}`;
  if (p.tempShopId) return `New shop (${String(p.tempShopId).slice(0, 8)}…)`;
  if (p.routeId) return `Route #${p.routeId}`;
  if (item.entityId) return String(item.entityId).slice(0, 12);
  return null;
}

export default function RepSyncStatus() {
  const navigate = useNavigate();
  const { branding } = useBranding();
  const showToast = useToast();
  const { isOnline, isSyncing, pendingQueueCount, failedQueueCount, triggerSync } = useOffline();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('active');
  const [busy, setBusy] = useState(false);

  const loadItems = useCallback(async () => {
    const list = await listQueueItems();
    setItems(list.reverse());
    setLoading(false);
  }, []);

  useEffect(() => {
    loadItems().catch(() => setLoading(false));
    return subscribeSyncState(() => {
      loadItems().catch(() => {});
    });
  }, [loadItems]);

  const counts = useMemo(() => {
    const pending = items.filter((i) =>
      [QUEUE_STATUS.pending, QUEUE_STATUS.syncing].includes(i.status)
    ).length;
    const failed = items.filter((i) => i.status === QUEUE_STATUS.failed).length;
    const synced = items.filter((i) => i.status === QUEUE_STATUS.synced).length;
    return { pending, failed, synced, total: items.length };
  }, [items]);

  const filtered = useMemo(() => {
    if (filter === 'all') return items;
    if (filter === 'active') {
      return items.filter((i) =>
        [QUEUE_STATUS.pending, QUEUE_STATUS.syncing].includes(i.status)
      );
    }
    if (filter === 'failed') {
      return items.filter((i) => i.status === QUEUE_STATUS.failed);
    }
    if (filter === 'synced') {
      return items.filter((i) => i.status === QUEUE_STATUS.synced);
    }
    return items;
  }, [items, filter]);

  async function handlePushNow() {
    if (!isOnline) {
      showToast('Connect to the internet to sync', 'error');
      return;
    }
    setBusy(true);
    try {
      const result = await triggerSync();
      await loadItems();
      if (!result) {
        showToast(isSyncing ? 'Sync already in progress' : 'Nothing to push', 'info');
      } else {
        const { applied = 0, failed = 0 } = result;
        showToast(
          failed > 0
            ? `Synced ${applied}, ${failed} failed — check errors below`
            : applied > 0
              ? `${applied} item(s) synced`
              : 'Queue up to date',
          failed > 0 ? 'error' : 'success'
        );
      }
    } catch {
      showToast('Sync failed — try again', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryAllFailed() {
    if (!counts.failed) return;
    setBusy(true);
    try {
      await retryFailedAndPush();
      await loadItems();
      showToast('Failed items queued for retry', 'success');
    } catch {
      showToast('Could not retry failed items', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryOne(id) {
    setBusy(true);
    try {
      const ok = await retryQueueItem(id);
      if (!ok) {
        showToast('Item cannot be retried', 'error');
        return;
      }
      await loadItems();
      if (isOnline) await triggerSync();
      showToast('Retrying…', 'success');
    } catch {
      showToast('Retry failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', paddingBottom: 24 }}>
      <div
        style={{
          background: 'linear-gradient(135deg, #0f2744 0%, #1a3a6b 60%, #1e4d8c 100%)',
          padding: '10px 14px 12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <button
            type="button"
            onClick={() => navigate('/rep/dashboard')}
            style={{
              background: 'rgba(255,255,255,0.12)',
              border: 'none',
              color: '#fff',
              borderRadius: 7,
              padding: '4px 10px',
              fontSize: 11,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            ← Dashboard
          </button>
          {!isOnline && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                color: '#fde68a',
                background: 'rgba(0,0,0,0.2)',
                padding: '3px 8px',
                borderRadius: 6,
              }}
            >
              Offline
            </span>
          )}
        </div>
        <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, letterSpacing: 1.5, textTransform: 'uppercase' }}>
          {branding.shortName} · Field Sales
        </div>
        <div style={{ color: '#fff', fontSize: 17, fontWeight: 800, lineHeight: 1.1 }}>Sync status</div>
        <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11, marginTop: 4 }}>
          {isSyncing
            ? 'Uploading queued changes…'
            : pendingQueueCount > 0 || failedQueueCount > 0
              ? `${pendingQueueCount} pending · ${failedQueueCount} failed`
              : 'All changes synced'}
        </div>
      </div>

      {/* Summary + actions */}
      <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
          {[
            { label: 'Pending', value: counts.pending, color: '#b45309' },
            { label: 'Failed', value: counts.failed, color: '#dc2626' },
            { label: 'Synced', value: counts.synced, color: '#15803d' },
          ].map((c) => (
            <div
              key={c.label}
              style={{
                background: '#fff',
                borderRadius: 8,
                padding: '8px 6px',
                textAlign: 'center',
                borderTop: `2px solid ${c.color}`,
                boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
              }}
            >
              <div style={{ fontSize: 18, fontWeight: 800, color: c.color }}>{c.value}</div>
              <div style={{ fontSize: 9, color: '#64748b', fontWeight: 600, textTransform: 'uppercase' }}>
                {c.label}
              </div>
            </div>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            disabled={busy || !isOnline || (pendingQueueCount === 0 && failedQueueCount === 0)}
            onClick={handlePushNow}
            style={actionBtnStyle('#1e4d8c', busy)}
          >
            {isSyncing ? 'Syncing…' : 'Push now'}
          </button>
          <button
            type="button"
            disabled={busy || counts.failed === 0}
            onClick={handleRetryAllFailed}
            style={actionBtnStyle('#b45309', busy)}
          >
            Retry failed
          </button>
        </div>
      </div>

      {/* Filters */}
      <div
        style={{
          padding: '0 12px 8px',
          display: 'flex',
          gap: 6,
          overflowX: 'auto',
        }}
      >
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              style={{
                flexShrink: 0,
                padding: '6px 12px',
                borderRadius: 20,
                border: active ? 'none' : '1px solid #cbd5e1',
                background: active ? '#1e4d8c' : '#fff',
                color: active ? '#fff' : '#475569',
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* List */}
      <div style={{ padding: '0 12px' }}>
        {loading ? (
          <p style={{ textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>Loading queue…</p>
        ) : filtered.length === 0 ? (
          <div
            style={{
              background: '#fff',
              borderRadius: 10,
              padding: 24,
              textAlign: 'center',
              color: '#64748b',
              fontSize: 13,
            }}
          >
            {filter === 'synced'
              ? 'No synced items in local history.'
              : filter === 'failed'
                ? 'No failed items — good!'
                : 'Nothing waiting to sync.'}
          </div>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            {filtered.map((item) => {
              const sub = summaryLine(item);
              const statusColor = STATUS_COLORS[item.status] || '#64748b';
              return (
                <li
                  key={item.id}
                  style={{
                    background: '#fff',
                    borderRadius: 10,
                    padding: '10px 12px',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                    borderLeft: `3px solid ${statusColor}`,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>
                        {labelForEntityType(item.entityType)}
                      </div>
                      {sub && (
                        <div style={{ fontSize: 11, color: '#64748b', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {sub}
                        </div>
                      )}
                      <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 4 }}>
                        Queued {formatWhen(item.createdAt)}
                        {item.syncedAt && (
                          <span> · Synced {formatWhen(item.syncedAt)}</span>
                        )}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 9,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        color: statusColor,
                        background: `${statusColor}18`,
                        padding: '3px 8px',
                        borderRadius: 6,
                        flexShrink: 0,
                      }}
                    >
                      {STATUS_LABELS[item.status] || item.status}
                    </span>
                  </div>
                  {item.lastError && (
                    <div
                      style={{
                        marginTop: 8,
                        fontSize: 11,
                        color: '#b91c1c',
                        background: '#fef2f2',
                        padding: '6px 8px',
                        borderRadius: 6,
                        lineHeight: 1.35,
                      }}
                    >
                      {item.lastError}
                    </div>
                  )}
                  {(item.status === QUEUE_STATUS.failed ||
                    (item.status === QUEUE_STATUS.pending &&
                      item.lastError &&
                      (item.attempts || 0) > 0)) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRetryOne(item.id)}
                      style={{
                        marginTop: 8,
                        background: 'none',
                        border: '1px solid #cbd5e1',
                        borderRadius: 6,
                        padding: '4px 10px',
                        fontSize: 11,
                        fontWeight: 600,
                        color: '#1e4d8c',
                        cursor: busy ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Retry this item
                    </button>
                  )}
                  {(item.attempts || 0) > 0 && item.status !== QUEUE_STATUS.synced && (
                    <div style={{ fontSize: 9, color: '#94a3b8', marginTop: 4 }}>
                      Attempts: {item.attempts}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function actionBtnStyle(bg, busy) {
  return {
    flex: 1,
    background: bg,
    border: 'none',
    color: '#fff',
    borderRadius: 8,
    padding: '10px 12px',
    fontSize: 12,
    fontWeight: 700,
    cursor: busy ? 'wait' : 'pointer',
    opacity: busy ? 0.7 : 1,
  };
}
