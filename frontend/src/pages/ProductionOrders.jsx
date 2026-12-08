import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useToast } from '../components/Toast';
import { productsApi } from '../services/day3';
import { productionApi } from '../services/day5';
import { fmtQty, useFormDraft } from '../utils';

const newOutput = { packSize: '', quantity: '' };

const DRAFT_INIT_PROD_ORDER = { finishedProductId: '', fgDisplay: '', plannedQuantity: '', plannedDate: '' };

const STATUS_BADGE = {
  draft:       'badge-neutral',
  approved:    'badge-warning',
  in_progress: 'badge-info',
  complete:    'badge-success',
  cancelled:   'badge-danger',
};

const STATUS_LABEL = {
  draft:       'Draft',
  approved:    'Approved',
  in_progress: 'In Progress',
  complete:    'Complete',
  cancelled:   'Cancelled',
};


export default function ProductionOrders() {
  const toast = useToast();
  const [orders,        setOrders]        = useState([]);
  const [finishedGoods, setFinishedGoods] = useState([]);
  const [loading,       setLoading]       = useState(false);
  const [error,         setError]         = useState('');

  // Create drawer
  const [createOpen,   setCreateOpen]   = useState(false);
  const [saving,       setSaving]       = useState(false);
  const [saveError,    setSaveError]    = useState('');
  const [form, setForm, clearDraft]    = useFormDraft('prod-order-create', DRAFT_INIT_PROD_ORDER);
  const fgDisplay    = form.fgDisplay;
  const setFgDisplay = (v) => setForm(f => ({ ...f, fgDisplay: v }));
  const [sortDir,      setSortDir]      = useState('asc');

  const skuNum = (sku) => { const n = parseInt((sku || '').replace(/[^0-9]/g, ''), 10); return isNaN(n) ? Infinity : n; };
  const sortedGoods = [...finishedGoods].sort((a, b) => { const d = skuNum(a.sku) - skuNum(b.sku); return sortDir === 'desc' ? -d : d; });

  // Detail drawer
  const [detailOpen,    setDetailOpen]    = useState(false);
  const [detail,        setDetail]        = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTab,     setDetailTab]     = useState('requirements');
  const [actionLoading, setActionLoading] = useState(false);
  const [outputRows,    setOutputRows]    = useState([{ ...newOutput }]);

  // List filters + pagination
  const [search,       setSearch]       = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page,         setPage]         = useState(1);
  const [rpp,          setRpp]          = useState(10);

  const loadList = async () => {
    setLoading(true); setError('');
    try {
      const [ordersRes, productsRes] = await Promise.all([
        productionApi.listOrders(),
        productsApi.list({ isActive: 'true', isFinishedGood: 'true' }),
      ]);
      setOrders(ordersRes.data.productionOrders || []);
      setFinishedGoods(productsRes.data.products || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load production orders');
    } finally { setLoading(false); }
  };

  const loadDetail = async (id) => {
    setDetailLoading(true); setDetailOpen(true); setDetailTab('requirements');
    try {
      const res = await productionApi.getOrder(id);
      setDetail(res.data);
      const current = (res.data.output || []).map(r => ({ packSize: r.pack_size, quantity: r.quantity }));
      setOutputRows(current.length ? current : [{ ...newOutput }]);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load order details');
    } finally { setDetailLoading(false); }
  };

  useEffect(() => { loadList(); }, []);

  // ── Create order ─────────────────────────────────────────────────────────────
  const openCreate = () => {
    setSaveError(''); setCreateOpen(true);
  };

  const createOrder = async (e) => {
    e.preventDefault();
    if (!form.finishedProductId) { setSaveError('Please select a finished product'); return; }
    setSaving(true); setSaveError('');
    try {
      await productionApi.createOrder({
        finishedProductId: Number(form.finishedProductId),
        plannedQuantity:   Number(form.plannedQuantity),
        plannedDate:       form.plannedDate || null,
      });
      toast('Production order created', 'success');
      clearDraft();
      setCreateOpen(false);
      await loadList();
    } catch (err) {
      setSaveError(err.response?.data?.message || 'Failed to create production order');
    } finally { setSaving(false); }
  };

  // ── Status transitions ────────────────────────────────────────────────────────
  const transition = async (toStatus) => {
    setActionLoading(true); setError('');
    try {
      await productionApi.transitionOrder(detail.productionOrder.id, toStatus);
      const statusLabels = { approved: 'Approved', in_progress: 'Marked in progress', complete: 'Completed', cancelled: 'Cancelled' };
      toast(`Production order ${statusLabels[toStatus] || toStatus}`, toStatus === 'cancelled' ? 'warning' : 'success');
      await loadList();
      await loadDetail(detail.productionOrder.id);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update status');
    } finally { setActionLoading(false); }
  };

  // ── Output ───────────────────────────────────────────────────────────────────
  const saveOutput = async () => {
    const cleaned = outputRows
      .map(r => ({ packSize: String(r.packSize || '').trim(), quantity: Number(r.quantity || 0) }))
      .filter(r => r.packSize && r.quantity >= 0);
    if (!cleaned.length) { setError('Add at least one valid output row'); return; }
    setActionLoading(true); setError('');
    try {
      await productionApi.saveOutput(detail.productionOrder.id, { output: cleaned });
      toast('Output saved', 'success');
      await loadList();
      await loadDetail(detail.productionOrder.id);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save output');
    } finally { setActionLoading(false); }
  };

  const completeOrder = async () => {
    setActionLoading(true); setError('');
    try {
      await productionApi.completeOrder(detail.productionOrder.id);
      await loadList();
      await loadDetail(detail.productionOrder.id);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to complete order');
    } finally { setActionLoading(false); }
  };

  // ── Filtered + paged list ─────────────────────────────────────────────────────
  const filtered = useMemo(() => orders
    .filter(o => statusFilter === 'all' || o.status === statusFilter)
    .filter(o => `${o.order_number} ${o.finished_product_name}`.toLowerCase().includes(search.toLowerCase())),
    [orders, search, statusFilter]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  const po = detail?.productionOrder;
  const canEdit = po && ['approved', 'in_progress'].includes(po.status);

  return (
    <Layout title="Production Orders">

      {/* ── Create Order Drawer ── */}
      {createOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setCreateOpen(false)}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">Create Production Order</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setCreateOpen(false)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <form onSubmit={createOrder} style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div className="drawer-body" style={{ overflow: 'visible' }}>
                <div className="form-group">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <label className="form-label" style={{ marginBottom: 0 }}>Finished Product *</label>
                    <select className="form-select" value={sortDir} onChange={e => setSortDir(e.target.value)} style={{ height: 28, fontSize: 11, padding: '0 6px', width: 'auto' }}>
                      <option value="asc">SKU: First to Last</option>
                      <option value="desc">SKU: Last to First</option>
                    </select>
                  </div>
                  <select className="form-select" required value={form.finishedProductId}
                    onChange={e => {
                      const p = finishedGoods.find(x => String(x.id) === e.target.value);
                      setForm(f => ({ ...f, finishedProductId: e.target.value }));
                      setFgDisplay(p?.name || '');
                    }}>
                    <option value="">— Select finished product —</option>
                    {sortedGoods.map(p => (
                      <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>
                    ))}
                  </select>
                  {finishedGoods.length === 0 && (
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>No finished goods found — mark products as finished goods first</div>
                  )}
                </div>
                <div className="form-group">
                  <label className="form-label">Planned Quantity *</label>
                  <input type="number" min="0.001" step="0.001" className="form-input" placeholder="0"
                    value={form.plannedQuantity} onChange={e => setForm(f => ({ ...f, plannedQuantity: e.target.value }))} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Planned Date</label>
                  <input type="date" className="form-input" value={form.plannedDate}
                    onChange={e => setForm(f => ({ ...f, plannedDate: e.target.value }))} />
                </div>
                {saveError && (
                  <div className="alert alert-error">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {saveError}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="submit" className="btn btn-primary" disabled={saving} style={{ flex: 1 }}>
                  {saving ? <><div className="spinner" />Creating…</> : 'Create Order'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Detail Drawer ── */}
      {detailOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setDetailOpen(false)}>
          <div className="drawer" style={{ width: 680 }}>
            <div className="drawer-header">
              <div>
                <span className="drawer-title mono">{po?.order_number || '…'}</span>
                {po && <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{po.finished_product_name} · BOM v{po.bom_version}</div>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {po && <span className={`badge ${STATUS_BADGE[po.status]}`} style={{ textTransform: 'capitalize' }}>{STATUS_LABEL[po.status]}</span>}
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setDetailOpen(false)}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>
            </div>

            {detailLoading ? (
              <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, color: 'var(--text-3)' }}>
                <div className="spinner" /> Loading…
              </div>
            ) : po ? (
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

                {/* Action buttons */}
                <div style={{ padding: '10px 20px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginRight: 4 }}>
                    Planned: <strong>{fmtQty(po.planned_quantity)}</strong>
                    {po.planned_date && <> · Date: <strong>{new Date(po.planned_date).toLocaleDateString()}</strong></>}
                    {po.actual_quantity && <> · Actual: <strong>{fmtQty(po.actual_quantity)}</strong> · Yield: <strong>{po.yield_percentage}%</strong></>}
                  </div>
                  <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                    {po.status === 'draft' && (
                      <button className="btn btn-primary btn-sm" disabled={actionLoading} onClick={() => transition('approved')}>
                        {actionLoading ? <><div className="spinner" />…</> : 'Approve'}
                      </button>
                    )}
                    {po.status === 'approved' && (
                      <button className="btn btn-secondary btn-sm" disabled={actionLoading} onClick={() => transition('in_progress')}>
                        {actionLoading ? <><div className="spinner" />…</> : 'Start Production'}
                      </button>
                    )}
                    {po.status === 'in_progress' && (
                      <button className="btn btn-primary btn-sm" disabled={actionLoading} onClick={completeOrder}>
                        {actionLoading ? <><div className="spinner" />…</> : 'Complete Order'}
                      </button>
                    )}
                    {['draft', 'approved', 'in_progress'].includes(po.status) && (
                      <button className="btn btn-ghost btn-sm" disabled={actionLoading}
                        style={{ color: 'var(--danger)', border: '1px solid var(--danger)' }}
                        onClick={() => transition('cancelled')}>Cancel</button>
                    )}
                  </div>
                </div>

                {/* Tabs */}
                <div className="tabs" style={{ padding: '0 20px', borderBottom: '1px solid var(--border)' }}>
                  <button className={`tab-btn${detailTab === 'requirements' ? ' active' : ''}`} onClick={() => setDetailTab('requirements')}>
                    Material Requirements
                    {detail.requirements?.some(r => Number(r.shortage) > 0) && (
                      <span className="badge badge-danger" style={{ marginLeft: 6 }}>{detail.requirements.filter(r => Number(r.shortage) > 0).length}</span>
                    )}
                  </button>
                  <button className={`tab-btn${detailTab === 'output' ? ' active' : ''}`} onClick={() => setDetailTab('output')}>
                    Production Output
                  </button>
                </div>

                {/* Tab content */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>

                  {/* Requirements tab */}
                  {detailTab === 'requirements' && (
                    <>
                      {po.status === 'draft' && (
                        <div className="alert" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', marginBottom: 14, fontSize: 12 }}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0, opacity: 0.6 }}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                          Review material availability below, then Approve to proceed to production.
                        </div>
                      )}
                      <div className="table-wrap">
                        <table className="table">
                          <thead>
                            <tr>
                              <th>Raw Material</th>
                              <th>SKU</th>
                              <th style={{ textAlign: 'right' }}>Required</th>
                              <th style={{ textAlign: 'right' }}>Available</th>
                              <th style={{ textAlign: 'right' }}>Shortage</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.requirements?.length === 0 ? (
                              <tr><td colSpan={5} className="table-empty">No BOM defined for this product</td></tr>
                            ) : detail.requirements?.map(r => (
                              <tr key={r.rawMaterialId}>
                                <td className="text-strong">{r.rawMaterialName}</td>
                                <td className="mono" style={{ fontSize: 12 }}>{r.rawMaterialSku || '—'}</td>
                                <td style={{ textAlign: 'right' }}>{fmtQty(r.requiredQty)} {r.unit}</td>
                                <td style={{ textAlign: 'right' }}>{fmtQty(r.availableQty)} {r.unit}</td>
                                <td style={{ textAlign: 'right', fontWeight: 700, color: Number(r.shortage) > 0 ? 'var(--danger)' : 'var(--success)' }}>
                                  {Number(r.shortage) > 0 ? `−${fmtQty(r.shortage)} ${r.unit}` : '✓ OK'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}

                  {/* Output tab */}
                  {detailTab === 'output' && (
                    <>
                      {!canEdit && po.status !== 'complete' && (
                        <div className="alert" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', marginBottom: 14, fontSize: 12 }}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0, opacity: 0.6 }}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                          Output can be entered once the order is Approved or In Progress.
                        </div>
                      )}
                      {po.status === 'complete' && (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 16 }}>
                          {[
                            { label: 'Actual Qty',  value: po.actual_quantity ?? '—' },
                            { label: 'Yield',        value: po.yield_percentage ? `${po.yield_percentage}%` : '—' },
                            { label: 'Wastage',      value: po.wastage ?? '—' },
                          ].map(s => (
                            <div key={s.label} className="stat-card" style={{ padding: 12 }}>
                              <div className="stat-label">{s.label}</div>
                              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-1)' }}>{s.value}</div>
                            </div>
                          ))}
                        </div>
                      )}
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Pack Size</th>
                            <th style={{ textAlign: 'right' }}>Quantity</th>
                            {canEdit && <th style={{ width: 60 }} />}
                          </tr>
                        </thead>
                        <tbody>
                          {outputRows.map((r, idx) => (
                            <tr key={idx}>
                              <td>
                                <input className="form-input" placeholder="e.g. 50g pack" disabled={!canEdit}
                                  value={r.packSize}
                                  onChange={e => setOutputRows(prev => prev.map((x, i) => i === idx ? { ...x, packSize: e.target.value } : x))} />
                              </td>
                              <td>
                                <input type="number" min="0" step="0.001" className="form-input" disabled={!canEdit}
                                  value={r.quantity}
                                  onChange={e => setOutputRows(prev => prev.map((x, i) => i === idx ? { ...x, quantity: e.target.value } : x))} />
                              </td>
                              {canEdit && (
                                <td style={{ textAlign: 'right' }}>
                                  {outputRows.length > 1 && (
                                    <button type="button" className="btn btn-ghost btn-sm"
                                      style={{ color: 'var(--danger)' }}
                                      onClick={() => setOutputRows(prev => prev.filter((_, i) => i !== idx))}>
                                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
                                    </button>
                                  )}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {canEdit && (
                        <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                          <button type="button" className="btn btn-ghost btn-sm"
                            onClick={() => setOutputRows(prev => [...prev, { ...newOutput }])}>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                            Add Row
                          </button>
                          <button type="button" className="btn btn-primary btn-sm" disabled={actionLoading} onClick={saveOutput}>
                            {actionLoading ? <><div className="spinner" />Saving…</> : 'Save Output'}
                          </button>
                          {po.status === 'in_progress' && (
                            <button type="button" className="btn btn-secondary btn-sm" disabled={actionLoading} onClick={completeOrder}>
                              {actionLoading ? <><div className="spinner" />…</> : 'Save & Complete'}
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Production Orders</h2>
          <p>Plan manufacturing runs, issue materials, and create finished goods stock</p>
        </div>
        <div className="page-header-actions">
          <button className="btn btn-primary" onClick={openCreate}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            New Order
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* Search + filter */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input className="form-input" placeholder="Search order # or product…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          <select className="form-select" style={{ flex: '0 0 160px' }} value={statusFilter}
            onChange={e => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="approved">Approved</option>
            <option value="in_progress">In Progress</option>
            <option value="complete">Complete</option>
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
                    <th>Order #</th>
                    <th>Finished Product</th>
                    <th style={{ textAlign: 'right' }}>Planned Qty</th>
                    <th>Planned Date</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Yield %</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={7} className="table-empty">
                      {search || statusFilter !== 'all' ? 'No orders match your filters' : 'No production orders yet'}
                    </td></tr>
                  ) : paged.map(o => (
                    <tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => loadDetail(o.id)}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'}
                      onMouseLeave={e => e.currentTarget.style.background = ''}>
                      <td className="mono text-strong">{o.order_number}</td>
                      <td>{o.finished_product_name}</td>
                      <td style={{ textAlign: 'right' }}>{fmtQty(o.planned_quantity)}</td>
                      <td>{o.planned_date ? new Date(o.planned_date).toLocaleDateString() : <span className="text-muted">—</span>}</td>
                      <td><span className={`badge ${STATUS_BADGE[o.status]}`} style={{ textTransform: 'capitalize' }}>{STATUS_LABEL[o.status]}</span></td>
                      <td style={{ textAlign: 'right' }}>{o.yield_percentage ?? <span className="text-muted">—</span>}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn btn-ghost btn-sm" onClick={e => { e.stopPropagation(); loadDetail(o.id); }}>View</button>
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
        {loading ? (
          <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
            <div className="spinner" /> Loading…
          </div>
        ) : paged.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>
            {search || statusFilter !== 'all' ? 'No orders match your filters' : 'No production orders yet'}
          </div>
        ) : (
          <>
            <div className="supplier-cards">
              {paged.map(o => (
                <div key={o.id} className="supplier-card"
                  style={{ borderLeft: `3px solid var(--${o.status === 'complete' ? 'success' : o.status === 'cancelled' ? 'danger' : o.status === 'in_progress' ? 'accent' : 'border'})`, cursor: 'pointer' }}
                  onClick={() => loadDetail(o.id)}>
                  <div className="supplier-card-header">
                    <span className="supplier-card-name mono">{o.order_number}</span>
                    <span className={`badge ${STATUS_BADGE[o.status]}`} style={{ textTransform: 'capitalize' }}>{STATUS_LABEL[o.status]}</span>
                  </div>
                  <div className="supplier-card-row"><span className="label">Product</span><span>{o.finished_product_name}</span></div>
                  <div className="supplier-card-row">
                    <span className="label">Planned Qty</span>
                    <span style={{ fontWeight: 600 }}>{fmtQty(o.planned_quantity)}</span>
                  </div>
                  {o.planned_date && (
                    <div className="supplier-card-row">
                      <span className="label">Planned Date</span>
                      <span>{new Date(o.planned_date).toLocaleDateString()}</span>
                    </div>
                  )}
                  {o.yield_percentage && (
                    <div className="supplier-card-row">
                      <span className="label">Yield</span>
                      <span style={{ fontWeight: 600, color: 'var(--success)' }}>{o.yield_percentage}%</span>
                    </div>
                  )}
                </div>
              ))}
            </div>
            {filtered.length > rpp && (
              <div className="card" style={{ padding: 0, overflow: 'hidden', marginTop: 8 }}>
                <TablePagination total={filtered.length} page={page} rowsPerPage={rpp}
                  onPageChange={setPage} onRowsPerPageChange={r => { setRpp(r); setPage(1); }} />
              </div>
            )}
          </>
        )}
      </div>
    </Layout>
  );
}
