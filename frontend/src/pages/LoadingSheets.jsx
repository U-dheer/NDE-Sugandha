import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { loadingSheetApi } from '../services/day7';
import { listLoadingSheets } from '../offline/repositories/loadingSheets.repo';
import { RepSyncStaleBanner, RepSyncRefreshButton } from '../components/RepSyncStatusBar';
import { useWarehouseSyncRefresh } from '../offline/useWarehouseSyncRefresh';
import { useOffline } from '../context/OfflineContext';
import { isOfflineWarehouseEnabled } from '../offline/featureFlags';

const STATUS_BADGE = {
  draft:     'badge-warning',
  approved:  'badge-success',
  cancelled: 'badge-neutral',
};

export default function LoadingSheets() {
  const { user } = useAuth();
  const isRep = user?.role === 'sales_rep' || user?.role === 'agent';
  const { isOnline } = useOffline();
  const whSync = useWarehouseSyncRefresh();
  const toast = useToast();
  const confirm = useConfirm();
  const [rows,    setRows]    = useState([]);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const [search,  setSearch]  = useState('');
  const [status,  setStatus]  = useState('');
  const [page,    setPage]    = useState(1);
  const [rpp,     setRpp]     = useState(10);

  const load = async () => {
    setLoading(true); setError('');
    try {
      if (!isRep && isOfflineWarehouseEnabled()) {
        const { loadingSheets, fromCache } = await listLoadingSheets();
        setRows(loadingSheets);
        if (fromCache && !isOnline) {
          setError('');
        }
      } else {
        const res = await loadingSheetApi.list({});
        setRows(res.data.loadingSheets || []);
      }
    } catch (e) {
      setError(e.response?.data?.message || e.message || 'Failed to load');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const onDelete = async (id) => {
    const ok = await confirm({ title: 'Delete Loading Sheet', message: 'Permanently delete this loading sheet? This cannot be undone.', confirmLabel: 'Delete', variant: 'danger' });
    if (!ok) return;
    setError('');
    try {
      await loadingSheetApi.remove(id);
      toast('Loading sheet deleted', 'success');
      await load();
    } catch (e) {
      setError(e.response?.data?.message || 'Delete failed');
    }
  };

  const filtered = useMemo(() =>
    rows
      .filter(r => !status || r.status === status)
      .filter(r =>
        `${r.sheet_number} ${r.salesperson_name} ${r.salesperson_kind}`.toLowerCase().includes(search.toLowerCase())
      ),
    [rows, search, status]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  return (
    <Layout title={isRep ? 'My loadings' : 'Loading Sheets'}>

      {!isRep && isOfflineWarehouseEnabled() && (
        <>
          <RepSyncStaleBanner
            syncStatus={whSync.syncStatus}
            refreshing={whSync.refreshing}
            onRefresh={() => whSync.refresh()}
          />
          <RepSyncRefreshButton
            syncStatus={whSync.syncStatus}
            refreshing={whSync.refreshing}
            onRefresh={() => whSync.refresh()}
          />
        </>
      )}

      {!isRep && (
        <>
          <div className="page-header">
            <div className="page-header-left">
              <h2>Loading Sheets</h2>
              <p>Daily loading records for sales routes</p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Link to="/loading-sheets/new" className="btn btn-primary">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                New Loading Sheet
              </Link>
              <Link to="/loading-sheets/new-pre" className="btn btn-secondary">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                New Pre Invoice Sheet
              </Link>
            </div>
          </div>

          <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ position: 'relative', flex: '1 1 220px' }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                  style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                <input className="form-input" placeholder="Search sheet #, salesperson…" value={search}
                  onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
              </div>
              <select className="form-select" style={{ flex: '0 0 160px' }} value={status}
                onChange={e => { setStatus(e.target.value); setPage(1); }}>
                <option value="">All statuses</option>
                <option value="draft">Draft</option>
                <option value="approved">Approved</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </div>
          </div>
        </>
      )}

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── Desktop table ── */}
      <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <div className="spinner" /> Loading…
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Sheet #</th>
                    <th>Salesperson</th>
                    <th>Kind</th>
                    <th>Stock</th>
                    <th>Status</th>
                    <th>Date</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={7} className="table-empty">
                      {search || status ? 'No loading sheets match your filters' : 'No loading sheets yet'}
                    </td></tr>
                  ) : paged.map(r => (
                    <tr key={r.id}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td><Link to={`/loading-sheets/${r.id}`} className="mono text-strong" style={{ color: 'var(--accent-text)' }}>{r.sheet_number}</Link></td>
                      <td>{r.salesperson_name}</td>
                      <td style={{ textTransform: 'capitalize' }}>{r.salesperson_kind?.replace('_', ' ')}</td>
                      <td><span className={`badge ${r.kind === 'pre_invoice' ? 'badge-warning' : 'badge-neutral'}`}>{r.kind === 'pre_invoice' ? 'Pre Invoice' : 'Van'}</span></td>
                      <td><span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span></td>
                      <td className="mono" style={{ fontSize: 12 }}>{r.created_at?.slice(0, 10)}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <Link to={`/loading-sheets/${r.id}`} className="btn btn-ghost btn-sm">View</Link>
                        {!isRep && (r.status === 'draft' || r.status === 'cancelled') && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => onDelete(r.id)}
                            title="Delete loading sheet"
                            aria-label="Delete loading sheet"
                            style={{ marginLeft: 6 }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="3 6 5 6 21 6"/>
                              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                              <path d="M10 11v6M14 11v6"/>
                              <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                            </svg>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination total={filtered.length} page={page} rowsPerPage={rpp}
              onPageChange={setPage} onRowsPerPageChange={r => { setRpp(r); setPage(1); }} />
          </>
        )}
      </div>

      {/* ── Mobile cards ── */}
      <div className="show-mobile">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {loading ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <div className="spinner" /> Loading…
            </div>
          ) : paged.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>
              {search || status ? 'No loading sheets match your filters' : 'No loading sheets yet'}
            </div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(r => (
                  <div key={r.id} className="supplier-card"
                    style={{ borderLeft: `3px solid ${r.status === 'approved' ? 'var(--success)' : r.status === 'cancelled' ? 'var(--text-3)' : 'var(--warning)'}` }}>
                    <div className="supplier-card-header">
                      <Link to={`/loading-sheets/${r.id}`} className="supplier-card-name mono" style={{ textDecoration: 'none', color: 'inherit' }}>{r.sheet_number}</Link>
                      <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span>
                    </div>
                    <div className="supplier-card-row"><span className="label">Salesperson</span><span>{r.salesperson_name}</span></div>
                    <div className="supplier-card-row"><span className="label">Kind</span><span style={{ textTransform: 'capitalize' }}>{r.salesperson_kind?.replace('_', ' ')}</span></div>
                    <div className="supplier-card-row"><span className="label">Stock</span><span className={`badge ${r.kind === 'pre_invoice' ? 'badge-warning' : 'badge-neutral'}`}>{r.kind === 'pre_invoice' ? 'Pre Invoice' : 'Van'}</span></div>
                    <div className="supplier-card-row"><span className="label">Date</span><span className="mono" style={{ fontSize: 12 }}>{r.created_at?.slice(0, 10)}</span></div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <Link to={`/loading-sheets/${r.id}`} className="btn btn-ghost btn-sm">View</Link>
                      {!isRep && r.status === 'draft' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onDelete(r.id)}
                          title="Delete loading sheet"
                          aria-label="Delete loading sheet"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                            <path d="M10 11v6M14 11v6"/>
                            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                          </svg>
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {filtered.length > rpp && (
                <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                  <TablePagination total={filtered.length} page={page} rowsPerPage={rpp}
                    onPageChange={setPage} onRowsPerPageChange={r => { setRpp(r); setPage(1); }} />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}
