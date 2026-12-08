import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { grnApi, rtsApi, supplierApi } from '../services/day3';
import { fmtQty, useFormDraft } from '../utils';

const blankItem = { stockBatchId: '', quantity: '', returnReason: '', _maxQty: '' };
const DRAFT_INIT_RTS = { supplierId: '', grnId: '', reason: '', items: [{ ...blankItem }] };

const STATUS_BADGE = {
  draft:    'badge-neutral',
  approved: 'badge-success',
};

const STATUS_OPTIONS = [
  { value: '',         label: 'All Statuses' },
  { value: 'draft',    label: 'Draft' },
  { value: 'approved', label: 'Approved' },
];

const IconView = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
  </svg>
);

export default function Rts() {
  const [list, setList]               = useState([]);
  const [suppliers, setSuppliers]     = useState([]);
  const [approvedGrn, setApprovedGrn] = useState([]);
  const [statusFilter, setStatus]     = useState('');
  const [page, setPage]               = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(8);
  const [listLoading, setListLoading] = useState(false);

  const [createOpen, setCreateOpen]   = useState(false);
  const [form, setForm, clearDraft]   = useFormDraft('rts-create', DRAFT_INIT_RTS);
  const [grnBatches, setGrnBatches]   = useState([]);
  const [batchesError, setBatchesError] = useState('');
  const [createError, setCreateError] = useState('');
  const [saving, setSaving]           = useState(false);

  const [detail, setDetail]           = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailOpen, setDetailOpen]   = useState(false);

  const loadList = async () => {
    setListLoading(true);
    try {
      const res = await rtsApi.list({ status: statusFilter || undefined });
      setList(res.data.returnsToSupplier || []);
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    Promise.all([
      supplierApi.list({ is_active: 'true' }),
      grnApi.list({ status: 'approved' }),
    ]).then(([s, g]) => {
      setSuppliers(s.data.suppliers || []);
      setApprovedGrn(g.data.grns || []);
    });
  }, []);

  useEffect(() => { setPage(1); loadList(); }, [statusFilter]);

  const openCreate = () => {
    if (form.grnId) {
      grnApi.stockBatches(form.grnId)
        .then(r => setGrnBatches(r.data.batches || []))
        .catch(() => setBatchesError('Failed to reload batches'));
    } else {
      setGrnBatches([]);
    }
    setBatchesError('');
    setCreateError('');
    setCreateOpen(true);
  };

  const openDetail = async (id) => {
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const res = await rtsApi.get(id);
      setDetail(res.data);
    } finally {
      setDetailLoading(false);
    }
  };

  const approve = async () => {
    if (!detail) return;
    await rtsApi.approve(detail.rts.id);
    await openDetail(detail.rts.id);
    await loadList();
  };

  const updateItem = (idx, field, value) =>
    setForm(p => ({ ...p, items: p.items.map((r, i) => i === idx ? { ...r, [field]: value } : r) }));

  const onGrnSelect = async (grnId) => {
    const grn = approvedGrn.find(g => String(g.id) === String(grnId));
    setForm(p => ({
      ...p,
      grnId,
      supplierId: grn ? String(grn.supplier_id) : p.supplierId,
      items: [{ ...blankItem }],
    }));
    setGrnBatches([]);
    setBatchesError('');
    if (!grnId) return;
    try {
      const res = await grnApi.stockBatches(grnId);
      setGrnBatches(res.data.batches || []);
    } catch (err) {
      setBatchesError(err.response?.data?.message || 'Failed to load stock batches — try rebuilding the server');
    }
  };

  const onBatchSelect = (idx, batchId) => {
    const batch = grnBatches.find(b => String(b.id) === String(batchId));
    setForm(p => ({
      ...p,
      items: p.items.map((r, i) => i !== idx ? r : {
        ...r,
        stockBatchId: batchId,
        _maxQty: batch ? batch.qty_available : '',
      }),
    }));
  };

  const createRts = async (e) => {
    e.preventDefault();
    setCreateError('');
    setSaving(true);
    try {
      await rtsApi.create({
        supplierId: Number(form.supplierId),
        grnId:      Number(form.grnId),
        reason:     form.reason,
        items:      form.items.map(i => ({
          stockBatchId: Number(i.stockBatchId),
          quantity:     Number(i.quantity),
          returnReason: i.returnReason,
        })),
      });
      clearDraft();
      setCreateOpen(false);
      await loadList();
    } catch (err) {
      setCreateError(err.response?.data?.message || 'Failed to create RTS');
    } finally {
      setSaving(false);
    }
  };

  const paged = list.slice((page - 1) * rowsPerPage, page * rowsPerPage);

  return (
    <Layout title="Return to Supplier">

      {/* ── Create RTS Drawer ── */}
      {createOpen && (
        <div className="overlay" onClick={e => { if (e.target === e.currentTarget) setCreateOpen(false); }}>
          <div className="drawer" style={{ width: '540px' }}>
            <div className="drawer-header">
              <span className="drawer-title">Create Return to Supplier</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setCreateOpen(false)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
            <form onSubmit={createRts} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">
                <div className="form-group">
                  <label className="form-label">Approved GRN *</label>
                  <select required value={form.grnId} onChange={e => onGrnSelect(e.target.value)} className="form-select">
                    <option value="">Select approved GRN</option>
                    {approvedGrn.map(g => <option key={g.id} value={g.id}>{g.grn_number} — {g.supplier_name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Supplier *</label>
                  <select required value={form.supplierId} onChange={e => setForm(p => ({ ...p, supplierId: e.target.value }))} className="form-select">
                    <option value="">Select supplier</option>
                    {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Return Summary *</label>
                  <textarea required value={form.reason}
                    onChange={e => setForm(p => ({ ...p, reason: e.target.value }))}
                    className="form-textarea" placeholder="Describe the overall return reason" rows={2} />
                </div>

                <div className="divider" />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
                  <span style={{ fontSize: '13px', fontWeight: '700', color: 'var(--text-1)' }}>Return Items</span>
                  <button type="button" className="btn btn-ghost btn-sm"
                    disabled={!form.grnId || grnBatches.length === 0}
                    onClick={() => setForm(p => ({ ...p, items: [...p.items, { ...blankItem }] }))}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                      <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                    </svg>
                    Add Item
                  </button>
                </div>

                {!form.grnId && (
                  <div style={{ padding: '12px', background: 'var(--bg-hover)', borderRadius: 'var(--r-md)', fontSize: '13px', color: 'var(--text-3)', textAlign: 'center', marginBottom: '8px' }}>
                    Select an approved GRN first to add items
                  </div>
                )}

                {form.grnId && batchesError && (
                  <div className="alert alert-error" style={{ marginBottom: '8px' }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}>
                      <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
                    </svg>
                    {batchesError}
                  </div>
                )}

                {form.grnId && !batchesError && grnBatches.length === 0 && (
                  <div style={{ padding: '12px', background: 'var(--bg-hover)', borderRadius: 'var(--r-md)', fontSize: '13px', color: 'var(--text-3)', textAlign: 'center', marginBottom: '8px' }}>
                    No available stock left in this GRN — all stock may have already been returned
                  </div>
                )}

                {form.grnId && grnBatches.length > 0 && form.items.map((item, idx) => (
                  <div key={idx} style={{ background: 'var(--bg-hover)', borderRadius: 'var(--r-md)', padding: '12px', marginBottom: '8px', border: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                      <span style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-3)' }}>Item {idx + 1}</span>
                      {form.items.length > 1 && (
                        <button type="button" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '12px', color: 'var(--danger,#ef4444)' }}
                          onClick={() => setForm(p => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))}>
                          Remove
                        </button>
                      )}
                    </div>
                    <div className="form-group" style={{ marginBottom: '8px' }}>
                      <label className="form-label">Product / Batch *</label>
                      <select required value={item.stockBatchId} onChange={e => onBatchSelect(idx, e.target.value)} className="form-select">
                        <option value="">Select product batch</option>
                        {grnBatches.map(b => (
                          <option key={b.id} value={b.id}>
                            {b.product_name}{b.batch_no ? ` — ${b.batch_no}` : ''} (available: {Number(b.qty_available).toFixed(2)} {b.unit || ''})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div className="form-group">
                        <label className="form-label">
                          Quantity *{item._maxQty ? <span style={{ color: 'var(--text-3)', fontWeight: 400 }}> (max {Number(item._maxQty).toFixed(2)})</span> : ''}
                        </label>
                        <input required type="number" min="0.001" step="any"
                          max={item._maxQty || undefined}
                          placeholder="0" value={item.quantity}
                          onChange={e => updateItem(idx, 'quantity', e.target.value)} className="form-input" />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Return Reason *</label>
                        <input required placeholder="e.g. Damaged, Expired" value={item.returnReason}
                          onChange={e => updateItem(idx, 'returnReason', e.target.value)} className="form-input" />
                      </div>
                    </div>
                  </div>
                ))}

                {createError && (
                  <div className="alert alert-error" style={{ marginTop: '8px' }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}>
                      <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
                    </svg>
                    {createError}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="submit" disabled={saving} className="btn btn-primary" style={{ flex: 1 }}>
                  {saving ? <><div className="spinner" />Creating…</> : 'Create RTS'}
                </button>
                <button type="button" onClick={() => setCreateOpen(false)} className="btn btn-ghost">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Detail Drawer ── */}
      {detailOpen && (
        <div className="overlay" onClick={e => { if (e.target === e.currentTarget) setDetailOpen(false); }}>
          <div className="drawer" style={{ width: '580px' }}>
            <div className="drawer-header">
              <span className="drawer-title mono">{detail?.rts?.rts_number || 'Loading…'}</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setDetailOpen(false)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
            <div style={{ flex: 1, overflow: 'auto' }}>
              {detailLoading ? (
                <div style={{ padding: '48px', textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                  <div className="spinner" /> Loading…
                </div>
              ) : detail && (
                <>
                  {/* RTS meta */}
                  <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>Supplier</div>
                        <div style={{ fontWeight: '600', color: 'var(--text-1)' }}>{detail.rts.supplier_name}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>Status</div>
                        <span className={`badge ${STATUS_BADGE[detail.rts.status] || 'badge-neutral'}`}>
                          {detail.rts.status}
                        </span>
                      </div>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>GRN Reference</div>
                        <div style={{ color: 'var(--text-2)', fontSize: '13px' }} className="mono">{detail.rts.grn_number}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>Created</div>
                        <div style={{ color: 'var(--text-2)', fontSize: '13px' }}>{new Date(detail.rts.created_at).toLocaleDateString('en-GB')}</div>
                      </div>
                    </div>
                    {detail.rts.reason && (
                      <div style={{ fontSize: '13px', color: 'var(--text-2)', fontStyle: 'italic', padding: '8px 12px', background: 'var(--surface-2)', borderRadius: 'var(--r-sm)', borderLeft: '3px solid var(--accent)' }}>
                        {detail.rts.reason}
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {detail.rts.status === 'draft' && (
                        <button onClick={approve} className="btn btn-primary btn-sm">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                            <polyline points="20 6 9 17 4 12"/>
                          </svg>
                          Approve RTS
                        </button>
                      )}
                      <a href={rtsApi.printUrl(detail.rts.id)} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                          <polyline points="6 9 6 2 18 2 18 9"/>
                          <path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/>
                          <rect x="6" y="14" width="12" height="8"/>
                        </svg>
                        Print
                      </a>
                    </div>
                  </div>

                  {/* Return items */}
                  <div style={{ padding: '16px 24px' }}>
                    <div style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '12px' }}>
                      Return Items ({detail.items.length})
                    </div>
                    <div className="table-wrap">
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Product</th>
                            <th>Batch No</th>
                            <th style={{ textAlign: 'right' }}>Qty</th>
                            <th>Return Reason</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.items.map(i => (
                            <tr key={i.id}>
                              <td className="text-strong">{i.product_name}</td>
                              <td className="mono">{i.batch_no || <span className="text-muted">—</span>}</td>
                              <td style={{ textAlign: 'right' }} className="mono">{fmtQty(i.quantity)}</td>
                              <td>{i.return_reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Return to Supplier</h2>
          <p>Process and track returns to suppliers</p>
        </div>
        <div className="page-header-actions">
          <button onClick={openCreate} className="btn btn-primary">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            New RTS
          </button>
        </div>
      </div>

      {/* ── Filter bar ── */}
      <div className="filter-bar">
        <select value={statusFilter} onChange={e => setStatus(e.target.value)} className="form-input" style={{ width: 'auto', minWidth: '150px' }}>
          {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span style={{ fontSize: '13px', color: 'var(--text-3)', marginLeft: '4px' }}>
          {listLoading ? 'Loading…' : `${list.length} return${list.length !== 1 ? 's' : ''}`}
        </span>
      </div>

      {/* ── Table ── */}
      {listLoading ? (
        <div style={{ padding: '48px', textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
          <div className="spinner" /> Loading returns…
        </div>
      ) : (
        <>
          {/* Desktop */}
          <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>RTS Number</th>
                    <th>GRN Ref</th>
                    <th>Supplier</th>
                    <th>Date</th>
                    <th style={{ textAlign: 'center' }}>Items</th>
                    <th style={{ textAlign: 'right' }}>Total Qty</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={8} className="table-empty">No returns found</td></tr>
                  ) : paged.map(r => (
                    <tr key={r.id}>
                      <td className="mono text-strong">{r.rts_number}</td>
                      <td className="mono">{r.grn_number}</td>
                      <td>{r.supplier_name}</td>
                      <td className="mono">{new Date(r.created_at).toLocaleDateString('en-GB')}</td>
                      <td style={{ textAlign: 'center' }}>
                        <span className="badge badge-neutral">{r.item_count ?? '—'}</span>
                      </td>
                      <td style={{ textAlign: 'right' }} className="mono">
                        {r.total_qty != null ? Number(r.total_qty).toFixed(2) : <span className="text-muted">—</span>}
                      </td>
                      <td>
                        <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`}>{r.status}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '4px' }}>
                          <button onClick={() => openDetail(r.id)} className="btn btn-ghost btn-icon btn-sm" title="View details">
                            <IconView />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination total={list.length} page={page} rowsPerPage={rowsPerPage} onPageChange={setPage} onRowsPerPageChange={setRowsPerPage} />
          </div>

          {/* Mobile cards */}
          <div className="show-mobile">
            {list.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: '32px' }}>No returns found</div>
            ) : (
              <div className="supplier-cards">
                {paged.map(r => (
                  <div key={r.id} className="supplier-card" onClick={() => openDetail(r.id)} style={{ cursor: 'pointer' }}>
                    <div className="supplier-card-header">
                      <span className="supplier-card-name mono">{r.rts_number}</span>
                      <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`}>{r.status}</span>
                    </div>
                    <div className="supplier-card-row"><span className="label">GRN</span><span className="mono">{r.grn_number}</span></div>
                    <div className="supplier-card-row"><span className="label">Supplier</span><span>{r.supplier_name}</span></div>
                    <div className="supplier-card-row"><span className="label">Date</span><span className="mono">{new Date(r.created_at).toLocaleDateString('en-GB')}</span></div>
                  </div>
                ))}
              </div>
            )}
            {list.length > 0 && (
              <div className="card" style={{ padding: 0, overflow: 'hidden', marginTop: '8px' }}>
                <TablePagination total={list.length} page={page} rowsPerPage={rowsPerPage} onPageChange={setPage} onRowsPerPageChange={setRowsPerPage} />
              </div>
            )}
          </div>
        </>
      )}
    </Layout>
  );
}
