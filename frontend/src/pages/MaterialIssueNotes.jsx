import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { productionApi } from '../services/day5';
import { fmtDateTimeLK, fmtQty, useFormDraft } from '../utils';

const DRAFT_INIT_MIN = { orderId: '' };

const STATUS_BADGE = {
  draft:    'badge-warning',
  approved: 'badge-success',
  cancelled:'badge-neutral',
};

export default function MaterialIssueNotes() {
  const [mins,        setMins]        = useState([]);
  const [orders,      setOrders]      = useState([]);
  const [loading,     setLoading]     = useState(false);
  const [error,       setError]       = useState('');

  // Create form
  const [minDraft, setMinDraft, clearMinDraft] = useFormDraft('min-create', DRAFT_INIT_MIN);
  const formOrderId = minDraft.orderId;
  const setFormOrderId = (v) => setMinDraft(f => ({ ...f, orderId: v }));
  const [creating,    setCreating]    = useState(false);
  const [createError, setCreateError] = useState('');

  // Detail drawer
  const [drawerOpen,  setDrawerOpen]  = useState(false);
  const [detail,      setDetail]      = useState(null);
  const [detailLoad,  setDetailLoad]  = useState(false);
  const [approving,   setApproving]   = useState(false);

  // Search + pagination
  const [search,      setSearch]      = useState('');
  const [statusFilter,setStatusFilter]= useState('all');
  const [page,        setPage]        = useState(1);
  const [rpp,         setRpp]         = useState(10);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [minsRes, ordersRes] = await Promise.all([
        productionApi.listMins(),
        productionApi.listOrders({ status: 'approved' }),
      ]);
      setMins(minsRes.data.mins || []);
      setOrders(ordersRes.data.productionOrders || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load MINs');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const openDetail = async (id) => {
    setDrawerOpen(true); setDetailLoad(true); setDetail(null);
    try {
      const res = await productionApi.getMin(id);
      setDetail(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load MIN detail');
    } finally { setDetailLoad(false); }
  };

  const createMin = async (e) => {
    e.preventDefault();
    if (!formOrderId) { setCreateError('Please select a production order'); return; }
    setCreating(true); setCreateError('');
    try {
      await productionApi.createMin({ productionOrderId: Number(formOrderId) });
      clearMinDraft();
      await load();
    } catch (err) {
      setCreateError(err.response?.data?.message || 'Failed to create MIN');
    } finally { setCreating(false); }
  };

  const approveMin = async () => {
    if (!detail) return;
    setApproving(true);
    try {
      await productionApi.approveMin(detail.min.id);
      await load();
      const res = await productionApi.getMin(detail.min.id);
      setDetail(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to approve MIN');
    } finally { setApproving(false); }
  };

  const filtered = useMemo(() => mins
    .filter(m => statusFilter === 'all' || m.status === statusFilter)
    .filter(m => `${m.min_number} ${m.order_number} ${m.finished_product_name}`.toLowerCase().includes(search.toLowerCase())),
    [mins, search, statusFilter]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  return (
    <Layout title="Material Issue Notes">

      {/* ── Detail Drawer ── */}
      {drawerOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setDrawerOpen(false)}>
          <div className="drawer" style={{ width: 560 }}>
            <div className="drawer-header">
              <div>
                <span className="drawer-title mono">{detail?.min.min_number || '…'}</span>
                {detail && <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{detail.min.order_number} — {detail.min.finished_product_name}</div>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {detail && <span className={`badge ${STATUS_BADGE[detail.min.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{detail.min.status}</span>}
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setDrawerOpen(false)}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>
            </div>

            {detailLoad ? (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, color: 'var(--text-3)' }}>
                <div className="spinner" /> Loading…
              </div>
            ) : detail ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                <div style={{ padding: '10px 20px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                    Created: <span className="mono">{fmtDateTimeLK(detail.min.created_at)}</span>
                  </div>
                  {detail.min.status === 'draft' && (
                    <div style={{ fontSize: 12, color: 'var(--warning)' }}>⚠ Approve to trigger FIFO deduction</div>
                  )}
                  {detail.min.status === 'draft' && (
                    <button className="btn btn-primary btn-sm" style={{ marginLeft: 'auto' }} onClick={approveMin} disabled={approving}>
                      {approving ? <><div className="spinner" />Approving…</> : 'Approve MIN'}
                    </button>
                  )}
                </div>
                <div style={{ flex: 1, overflowY: 'auto' }}>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Raw Material</th>
                          <th>Batch No</th>
                          <th style={{ textAlign: 'right' }}>Deducted Qty</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.items.length === 0 ? (
                          <tr><td colSpan={3} className="table-empty">No deduction lines — approve this MIN to generate FIFO issue records</td></tr>
                        ) : detail.items.map(i => (
                          <tr key={i.id}>
                            <td className="text-strong">{i.product_name}</td>
                            <td className="mono">{i.batch_no}</td>
                            <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtQty(i.quantity)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Material Issue Notes</h2>
          <p>Issue raw materials to production using FIFO deduction</p>
        </div>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── Create MIN bar ── */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-section-label">Create MIN</div>
        <form onSubmit={createMin} className="card-form-row">
          <div className="form-group" style={{ flex: '1 1 280px', marginBottom: 0 }}>
            <label className="form-label">Approved Production Order *</label>
            <select className="form-select" value={formOrderId} onChange={e => setFormOrderId(e.target.value)}>
              <option value="">— Select order —</option>
              {orders.map(o => (
                <option key={o.id} value={o.id}>{o.order_number} — {o.finished_product_name}</option>
              ))}
            </select>
            {orders.length === 0 && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>No approved production orders available</div>}
          </div>
          <button type="submit" className="btn btn-primary" disabled={creating || !formOrderId}>
            {creating ? <><div className="spinner" />Creating…</> : (
              <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>Create MIN</>
            )}
          </button>
        </form>
        {createError && (
          <div className="alert alert-error" style={{ marginTop: 10 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
            {createError}
          </div>
        )}
      </div>

      {/* ── Search + filter ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div className="page-filter-row">
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input className="form-input" placeholder="Search MIN #, order # or product…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          <select className="form-select" style={{ flex: '0 0 160px' }} value={statusFilter}
            onChange={e => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="approved">Approved</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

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
                    <th>MIN #</th>
                    <th>Production Order</th>
                    <th>Finished Product</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={6} className="table-empty">
                      {search || statusFilter !== 'all' ? 'No MINs match your filters' : 'No MINs created yet'}
                    </td></tr>
                  ) : paged.map(m => (
                    <tr key={m.id} style={{ cursor: 'pointer' }} onClick={() => openDetail(m.id)}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td className="mono text-strong">{m.min_number}</td>
                      <td className="mono">{m.order_number}</td>
                      <td>{m.finished_product_name}</td>
                      <td><span className={`badge ${STATUS_BADGE[m.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{m.status}</span></td>
                      <td className="mono" style={{ fontSize: 12 }}>{fmtDateTimeLK(m.created_at)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn btn-ghost btn-sm" onClick={e => { e.stopPropagation(); openDetail(m.id); }}>View</button>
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
            {search || statusFilter !== 'all' ? 'No MINs match your filters' : 'No MINs created yet'}
          </div>
        ) : (
          <>
            <div className="supplier-cards">
              {paged.map(m => (
                <div key={m.id} className="supplier-card" onClick={() => openDetail(m.id)}
                  style={{ borderLeft: `3px solid ${m.status === 'approved' ? 'var(--success)' : 'var(--warning)'}`, cursor: 'pointer' }}>
                  <div className="supplier-card-header">
                    <span className="supplier-card-name mono">{m.min_number}</span>
                    <span className={`badge ${STATUS_BADGE[m.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{m.status}</span>
                  </div>
                  <div className="supplier-card-row"><span className="label">Order</span><span className="mono">{m.order_number}</span></div>
                  <div className="supplier-card-row"><span className="label">Product</span><span>{m.finished_product_name}</span></div>
                  <div className="supplier-card-row"><span className="label">Date</span><span className="mono" style={{ fontSize: 12 }}>{fmtDateTimeLK(m.created_at)}</span></div>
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
