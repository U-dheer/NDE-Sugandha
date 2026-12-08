import { useCallback, useEffect, useRef, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useToast } from '../components/Toast';
import { stockApi } from '../services/day4';
import { productsApi } from '../services/day3';
import { salespersonApi } from '../services/day7';
import { fmtDateTimeLK, fmtQty, useFormDraft } from '../utils';

const STORE_TYPES = [
  { value: '',               label: 'All Stores' },
  { value: 'raw_material',   label: 'Raw Material' },
  { value: 'finished_goods', label: 'Finished Goods' },
  { value: 'marketing',      label: 'Marketing' },
  { value: 'rep',            label: 'Rep / Van' },
  { value: 'rep_pre',        label: 'Rep / Pre Invoice' },
];

function storeLabel(storeType, salespersonName) {
  if (storeType === 'rep') {
    return salespersonName ? `Rep van · ${salespersonName}` : 'Rep van';
  }
  if (storeType === 'rep_pre') {
    return salespersonName ? `Rep pre-inv · ${salespersonName}` : 'Rep pre-inv';
  }
  return storeType?.replace(/_/g, ' ') || '—';
}

function formatBatchOption(b) {
  const store = storeLabel(b.store_type, b.salesperson_name);
  const unit = b.unit ? ` ${b.unit}` : '';
  return `${b.batch_no} · ${store} · Qty: ${fmtQty(b.qty_available)}${unit}`;
}

const initialForm = { productId: '', batchId: '', adjustmentType: 'loss', quantity: '', reason: '' };
const DRAFT_INIT_SA = { form: initialForm, productSearch: '', batchStoreType: '', batchRepId: '' };

const TYPE_BADGE = {
  loss:       { cls: 'badge-danger',  label: 'Loss' },
  damage:     { cls: 'badge-warning', label: 'Damage' },
  correction: { cls: 'badge-success', label: 'Correction' },
};

export default function StockAdjustments() {
  const toast = useToast();
  const [_draft, _setDraft, clearDraft] = useFormDraft('stock-adjustments', DRAFT_INIT_SA);
  const form = _draft.form;
  const productSearch = _draft.productSearch;
  const batchStoreType = _draft.batchStoreType ?? '';
  const batchRepId = _draft.batchRepId ?? '';
  const setForm = (updater) => _setDraft(d => ({ ...d, form: typeof updater === 'function' ? updater(d.form) : updater }));
  const setProductSearch = (v) => _setDraft(d => ({ ...d, productSearch: v }));
  const setBatchStoreType = (v) => _setDraft(d => ({ ...d, batchStoreType: v, batchRepId: (v === 'rep' || v === 'rep_pre') ? d.batchRepId : '' }));
  const setBatchRepId = (v) => _setDraft(d => ({ ...d, batchRepId: v }));
  const [rows, setRows]       = useState([]);
  const [error, setError]     = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving]   = useState(false);
  const [page, setPage]       = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(8);
  const [reasonModal, setReasonModal] = useState(null);
  const [salespersons, setSalespersons] = useState([]);

  // History filters
  const [histSearch,   setHistSearch]   = useState('');
  const [histType,     setHistType]     = useState('');
  const [histStore,    setHistStore]    = useState('');
  const [histDateFrom, setHistDateFrom] = useState('');
  const [histDateTo,   setHistDateTo]   = useState('');
  const [products, setProducts]           = useState([]);
  const [showDrop, setShowDrop]           = useState(false);
  const [sortDir, setSortDir]             = useState('asc');

  const skuNum = (sku) => { const n = parseInt((sku || '').replace(/[^0-9]/g, ''), 10); return isNaN(n) ? Infinity : n; };
  const [batches, setBatches]             = useState([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const dropRef = useRef(null);

  const loadHistory = async () => {
    setLoading(true);
    try { const res = await stockApi.listAdjustments(); setRows(res.data.adjustments || []); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    loadHistory();
    productsApi.list({ isActive: 'true' }).then(r => setProducts(r.data.products || []));
    salespersonApi.list({ is_active: 'true' }).then(r => setSalespersons(r.data.salespersons || []));
  }, []);

  const loadBatchesForProduct = useCallback(async (productId, storeType, repId) => {
    if (!productId) {
      setBatches([]);
      return;
    }
    setLoadingBatches(true);
    try {
      const params = { productId };
      if (storeType) params.storeType = storeType;
      if ((storeType === 'rep' || storeType === 'rep_pre') && repId) params.salespersonId = repId;
      const res = await stockApi.listBatches(params);
      setBatches(res.data.batches || []);
    } finally {
      setLoadingBatches(false);
    }
  }, []);

  useEffect(() => {
    if (!form.productId) return;
    setForm(f => ({ ...f, batchId: '' }));
    loadBatchesForProduct(form.productId, batchStoreType, batchRepId);
  }, [form.productId, batchStoreType, batchRepId, loadBatchesForProduct]);

  useEffect(() => {
    const h = (e) => { if (dropRef.current && !dropRef.current.contains(e.target)) setShowDrop(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const dropProducts = [...products]
    .sort((a, b) => { const d = skuNum(a.sku) - skuNum(b.sku); return sortDir === 'desc' ? -d : d; })
    .filter(p =>
      p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
      p.sku.toLowerCase().includes(productSearch.toLowerCase())
    ).slice(0, 8);

  const selectProduct = (p) => {
    setForm(f => ({ ...f, productId: p.id, batchId: '' }));
    setProductSearch(p.name);
    setShowDrop(false);
  };

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const isRepPreAutoCreate = batchStoreType === 'rep_pre' && !!batchRepId && batches.length === 0 && form.adjustmentType === 'correction';

  const submit = async (e) => {
    e.preventDefault();
    if (!form.productId) { setError('Please select a product'); return; }
    if (!form.batchId && !isRepPreAutoCreate) { setError('Please select a batch'); return; }
    setSaving(true); setError(''); setSuccess('');
    try {
      let batchId = Number(form.batchId);
      if (isRepPreAutoCreate) {
        const batchRes = await stockApi.createManualBatch({ productId: Number(form.productId), storeType: 'rep_pre', salespersonId: Number(batchRepId), qtyAvailable: 0, costPrice: 0 });
        batchId = batchRes.data.batch.id;
      }
      await stockApi.createAdjustment({ productId: Number(form.productId), batchId, adjustmentType: form.adjustmentType, quantity: Number(form.quantity), reason: form.reason });
      clearDraft(); setBatches([]);
      setSuccess('Adjustment recorded successfully.');
      toast('Stock adjustment recorded', 'success');
      await loadHistory();
    } catch (err) { setError(err.response?.data?.message || 'Failed to create adjustment');
    } finally { setSaving(false); }
  };

  const filteredRows = rows.filter(r => {
    if (histType && r.adjustment_type !== histType) return false;
    if (histStore && r.store_type !== histStore) return false;
    if (histSearch.trim()) {
      const q = histSearch.toLowerCase();
      if (!r.product_name?.toLowerCase().includes(q) && !r.reason?.toLowerCase().includes(q) && !r.batch_no?.toLowerCase().includes(q)) return false;
    }
    if (histDateFrom) {
      const rowDate = String(r.created_at).slice(0, 10);
      if (rowDate < histDateFrom) return false;
    }
    if (histDateTo) {
      const rowDate = String(r.created_at).slice(0, 10);
      if (rowDate > histDateTo) return false;
    }
    return true;
  });
  const paged = filteredRows.slice((page - 1) * rowsPerPage, page * rowsPerPage);

  const formPanel = (
    <div className="card">
      <div className="card-header"><h3 className="card-title">Record Adjustment</h3></div>
      <div className="alert alert-info" style={{ marginBottom: 14, fontSize: 12, lineHeight: 1.5 }}>
        Adjust quantity on one batch (loss, damage, or count correction). Works for raw material, finished goods, marketing, rep van, and rep pre-invoice stock.
        To move stock between warehouse and van, use <strong>Loading Sheets</strong> and <strong>Unloadings</strong> — not this screen.
      </div>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Product autocomplete */}
        <div className="form-group" ref={dropRef} style={{ position: 'relative' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
            <label className="form-label" style={{ marginBottom: 0 }}>Product *</label>
            <select className="form-select" value={sortDir} onChange={e => setSortDir(e.target.value)} style={{ height: 28, fontSize: 11, padding: '0 6px', width: 'auto' }}>
              <option value="asc">SKU: First to Last</option>
              <option value="desc">SKU: Last to First</option>
            </select>
          </div>
          <input className="form-input" placeholder="Search by name or SKU…" value={productSearch} autoComplete="off"
            onChange={e => { setProductSearch(e.target.value); setShowDrop(true); set('productId', ''); set('batchId', ''); setBatches([]); }}
            onFocus={() => setShowDrop(true)} />
          {form.productId && <div style={{ fontSize: 11, color: 'var(--success)', marginTop: 4 }}>✓ Product selected</div>}
          {showDrop && dropProducts.length > 0 && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 200, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--r-md)', boxShadow: 'var(--shadow-md)', maxHeight: 220, overflowY: 'auto', marginTop: 2 }}>
              {dropProducts.map(p => (
                <div key={p.id} onMouseDown={() => selectProduct(p)}
                  style={{ padding: '8px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, borderBottom: '1px solid var(--border)', background: 'var(--bg-card)' }}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'var(--bg-card)'}>
                  {p.image ? <img src={p.image} alt="" style={{ width: 28, height: 28, objectFit: 'cover', borderRadius: 'var(--r-sm)', flexShrink: 0 }} /> : <div style={{ width: 28, height: 28, borderRadius: 'var(--r-sm)', background: 'var(--surface-3)', flexShrink: 0 }} />}
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{p.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{p.sku} · {p.unit}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Store filter */}
        <div className="form-group">
          <label className="form-label">Store</label>
          <select
            className="form-select"
            value={batchStoreType}
            onChange={e => setBatchStoreType(e.target.value)}
          >
            {STORE_TYPES.map(s => (
              <option key={s.value || 'all'} value={s.value}>{s.label}</option>
            ))}
          </select>
        </div>

        {(batchStoreType === 'rep' || batchStoreType === 'rep_pre') && (
          <div className="form-group">
            <label className="form-label">Sales rep / agent</label>
            <select
              className="form-select"
              value={batchRepId}
              onChange={e => setBatchRepId(e.target.value)}
            >
              <option value="">All reps with stock</option>
              {salespersons.map(sp => (
                <option key={sp.id} value={sp.id}>{sp.full_name || sp.name || `Rep #${sp.id}`}</option>
              ))}
            </select>
          </div>
        )}

        {/* Batch */}
        <div className="form-group">
          <label className="form-label">Batch *</label>
          {loadingBatches
            ? <div style={{ fontSize: 13, color: 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 6, padding: '8px 0' }}><div className="spinner" /> Loading batches…</div>
            : isRepPreAutoCreate
              ? <div style={{ fontSize: 12, color: 'var(--success)', background: 'var(--success-bg,#f0fdf4)', border: '1px solid var(--success-border,#bbf7d0)', borderRadius: 'var(--r-md)', padding: '8px 12px', lineHeight: 1.5 }}>
                  A new pre-invoice batch will be created automatically when you submit.
                </div>
              : <select className="form-select" value={form.batchId} onChange={e => set('batchId', e.target.value)} disabled={batches.length === 0}>
                  <option value="">{!form.productId ? '— Select a product first —' : batches.length === 0 ? '— No batches with stock for this filter —' : '— Select batch —'}</option>
                  {batches.map(b => <option key={b.id} value={b.id}>{formatBatchOption(b)}</option>)}
                </select>
          }
        </div>

        <div className="form-group">
          <label className="form-label">Adjustment Type *</label>
          <select className="form-select" value={form.adjustmentType} onChange={e => set('adjustmentType', e.target.value)}>
            <option value="loss">Loss — spillage, missing stock</option>
            <option value="damage">Damage — physically damaged goods</option>
            <option value="correction">Correction (+) — add qty to batch</option>
          </select>
          <div style={{ fontSize: 11, marginTop: 4, color: form.adjustmentType === 'correction' ? 'var(--success)' : 'var(--danger)' }}>
            {form.adjustmentType === 'correction' ? 'Quantity will be added to the batch' : 'Quantity will be deducted from the batch'}
          </div>
        </div>

        <div className="form-group">
          <label className="form-label">Quantity *</label>
          <input required type="number" min="0.01" step="0.01" placeholder="0" value={form.quantity} onChange={e => set('quantity', e.target.value)} className="form-input" />
        </div>

        <div className="form-group">
          <label className="form-label">Reason *</label>
          <textarea required placeholder="Describe the reason for this adjustment" value={form.reason} onChange={e => set('reason', e.target.value)} className="form-textarea" style={{ minHeight: 70 }} />
        </div>

        {error   && <div className="alert alert-error"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>{error}</div>}
        {success && <div className="alert alert-success"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={{ flexShrink: 0 }}><polyline points="20 6 9 17 4 12"/></svg>{success}</div>}

        <button type="submit" disabled={saving} className="btn btn-primary">
          {saving ? <><div className="spinner" />Recording…</> : 'Record Adjustment'}
        </button>
      </form>
    </div>
  );

  return (
    <Layout title="Stock Adjustments">

      {/* ── Reason Detail Modal ── */}
      {reasonModal && (
        <div className="overlay" onClick={() => setReasonModal(null)}>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 'var(--r-lg)', padding: 24, width: 480, maxWidth: '90vw', boxShadow: 'var(--shadow-xl)' }}
               onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{reasonModal.product}</div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                  {reasonModal.type} · {reasonModal.date}
                </div>
              </div>
              <button onClick={() => setReasonModal(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', padding: 4 }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div style={{ background: 'var(--bg-base)', borderRadius: 'var(--r-md)', padding: '12px 16px', fontSize: 13, color: 'var(--text-1)', lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {reasonModal.reason}
            </div>
          </div>
        </div>
      )}

      <div className="page-header">
        <div className="page-header-left">
          <h2>Stock Adjustments</h2>
          <p>Record inventory losses, damages, and count corrections on any store type</p>
        </div>
      </div>

      {/* ── Desktop: side-by-side ── */}
      <div className="hide-mobile" style={{ display: 'grid', gridTemplateColumns: '400px 1fr', gap: 18, alignItems: 'start' }}>
        {formPanel}

        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {/* Header */}
          <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span className="card-title">Adjustment History</span>
            <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
              {filteredRows.length !== rows.length ? `${filteredRows.length} of ${rows.length}` : `${rows.length}`} record{rows.length !== 1 ? 's' : ''}
            </span>
          </div>

          {/* Filters */}
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'grid', gridTemplateColumns: '1fr auto auto auto auto', gap: 8, alignItems: 'end', background: 'var(--bg-base)' }}>
            <div className="search-input-wrap">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input className="form-input" placeholder="Search product, batch, reason…" value={histSearch}
                onChange={e => { setHistSearch(e.target.value); setPage(1); }} />
            </div>
            <select className="form-select" value={histStore} style={{ minWidth: 130 }}
              onChange={e => { setHistStore(e.target.value); setPage(1); }}>
              <option value="">All Stores</option>
              {STORE_TYPES.filter(s => s.value).map(s => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            <select className="form-select" value={histType} style={{ minWidth: 120 }}
              onChange={e => { setHistType(e.target.value); setPage(1); }}>
              <option value="">All Types</option>
              <option value="loss">Loss</option>
              <option value="damage">Damage</option>
              <option value="correction">Correction</option>
            </select>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <input type="date" className="form-input" style={{ width: 130 }} value={histDateFrom}
                onChange={e => { setHistDateFrom(e.target.value); setPage(1); }} title="From date" />
              <span style={{ color: 'var(--text-3)', fontSize: 12 }}>–</span>
              <input type="date" className="form-input" style={{ width: 130 }} value={histDateTo}
                onChange={e => { setHistDateTo(e.target.value); setPage(1); }} title="To date" />
            </div>
            {(histSearch || histType || histStore || histDateFrom || histDateTo) && (
              <button className="btn btn-ghost btn-sm" onClick={() => { setHistSearch(''); setHistType(''); setHistStore(''); setHistDateFrom(''); setHistDateTo(''); setPage(1); }}>
                Clear
              </button>
            )}
          </div>

          {loading ? (
            <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}><div className="spinner" /> Loading…</div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Product</th><th>Store</th><th>Batch</th><th>Type</th><th style={{ textAlign: 'right' }}>Qty</th><th>Reason</th><th>Date</th></tr></thead>
                  <tbody>
                    {paged.length === 0
                      ? <tr><td colSpan={7} className="table-empty">{rows.length === 0 ? 'No adjustments recorded yet' : 'No records match your filters'}</td></tr>
                      : paged.map(r => {
                          const badge = TYPE_BADGE[r.adjustment_type] || { cls: 'badge-neutral', label: r.adjustment_type };
                          return (
                            <tr key={r.id}>
                              <td className="text-strong">{r.product_name}</td>
                              <td style={{ fontSize: 12 }}>{storeLabel(r.store_type, r.salesperson_name)}</td>
                              <td className="mono">{r.batch_no || <span className="text-muted">—</span>}</td>
                              <td><span className={`badge ${badge.cls}`}>{badge.label}</span></td>
                              <td style={{ textAlign: 'right' }}>
                                <span style={{ fontWeight: 700, color: r.adjustment_type === 'correction' ? 'var(--success)' : 'var(--danger)' }}>
                                  {r.adjustment_type === 'correction' ? '+' : '−'}{fmtQty(r.quantity)}
                                </span>
                              </td>
                              <td style={{ maxWidth: 180 }}>
                                <span
                                  title={r.reason}
                                  onClick={() => setReasonModal({ reason: r.reason, product: r.product_name, type: badge.label, date: fmtDateTimeLK(r.created_at) })}
                                  style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: r.reason?.length > 40 ? 'pointer' : 'default', color: r.reason?.length > 40 ? 'var(--accent)' : 'inherit' }}
                                >
                                  {r.reason}
                                </span>
                              </td>
                              <td style={{ fontSize: 12 }} className="mono">{fmtDateTimeLK(r.created_at)}</td>
                            </tr>
                          );
                        })}
                  </tbody>
                </table>
              </div>
              <TablePagination total={filteredRows.length} page={page} rowsPerPage={rowsPerPage} onPageChange={setPage} onRowsPerPageChange={rpp => { setRowsPerPage(rpp); setPage(1); }} />
            </>
          )}
        </div>
      </div>

      {/* ── Mobile: stacked ── */}
      <div className="show-mobile">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {formPanel}

        <div>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-2)', marginBottom: 8 }}>
            Adjustment History <span style={{ fontWeight: 400, color: 'var(--text-3)' }}>({filteredRows.length}{filteredRows.length !== rows.length ? ` of ${rows.length}` : ''})</span>
          </div>
          {/* Mobile filters */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
            <div className="search-input-wrap">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input className="form-input" placeholder="Search product, batch, reason…" value={histSearch}
                onChange={e => { setHistSearch(e.target.value); setPage(1); }} />
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <select className="form-select" style={{ flex: 1, minWidth: 120 }} value={histStore} onChange={e => { setHistStore(e.target.value); setPage(1); }}>
                <option value="">All Stores</option>
                {STORE_TYPES.filter(s => s.value).map(s => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
              <select className="form-select" style={{ flex: 1, minWidth: 120 }} value={histType} onChange={e => { setHistType(e.target.value); setPage(1); }}>
                <option value="">All Types</option>
                <option value="loss">Loss</option>
                <option value="damage">Damage</option>
                <option value="correction">Correction</option>
              </select>
              {(histSearch || histType || histStore || histDateFrom || histDateTo) && (
                <button className="btn btn-ghost btn-sm" onClick={() => { setHistSearch(''); setHistType(''); setHistStore(''); setHistDateFrom(''); setHistDateTo(''); setPage(1); }}>Clear</button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="date" className="form-input" style={{ flex: 1 }} value={histDateFrom} onChange={e => { setHistDateFrom(e.target.value); setPage(1); }} />
              <span style={{ color: 'var(--text-3)', fontSize: 12 }}>–</span>
              <input type="date" className="form-input" style={{ flex: 1 }} value={histDateTo} onChange={e => { setHistDateTo(e.target.value); setPage(1); }} />
            </div>
          </div>
          {loading ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}><div className="spinner" /> Loading…</div>
          ) : paged.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 24 }}>{rows.length === 0 ? 'No adjustments recorded yet' : 'No records match your filters'}</div>
          ) : (
            <div className="supplier-cards">
              {paged.map(r => {
                const badge = TYPE_BADGE[r.adjustment_type] || { cls: 'badge-neutral', label: r.adjustment_type };
                return (
                  <div key={r.id} className="supplier-card">
                    <div className="supplier-card-header">
                      <span className="supplier-card-name">{r.product_name}</span>
                      <span className={`badge ${badge.cls}`}>{badge.label}</span>
                    </div>
                    {r.batch_no && <div className="supplier-card-row"><span className="label">Batch</span><span className="mono">{r.batch_no}</span></div>}
                    {(r.store_type || r.salesperson_name) && (
                      <div className="supplier-card-row"><span className="label">Store</span><span>{storeLabel(r.store_type, r.salesperson_name)}</span></div>
                    )}
                    <div className="supplier-card-row">
                      <span className="label">Quantity</span>
                      <span style={{ fontWeight: 700, color: r.adjustment_type === 'correction' ? 'var(--success)' : 'var(--danger)' }}>
                        {r.adjustment_type === 'correction' ? '+' : '−'}{fmtQty(r.quantity)}
                      </span>
                    </div>
                    <div className="supplier-card-row"><span className="label">Reason</span><span style={{ flex: 1 }}>{r.reason}</span></div>
                    <div className="supplier-card-row"><span className="label">Date</span><span className="mono" style={{ fontSize: 12 }}>{fmtDateTimeLK(r.created_at)}</span></div>
                  </div>
                );
              })}
            </div>
          )}
          {filteredRows.length > 0 && (
            <div className="card" style={{ padding: 0, overflow: 'hidden', marginTop: 8 }}>
              <TablePagination total={filteredRows.length} page={page} rowsPerPage={rowsPerPage} onPageChange={setPage} onRowsPerPageChange={rpp => { setRowsPerPage(rpp); setPage(1); }} />
            </div>
          )}
        </div>
      </div>
      </div>
    </Layout>
  );
}
