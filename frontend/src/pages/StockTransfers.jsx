import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { companyLogoPrintHtml } from '../components/CompanyLogo';
import { stockApi } from '../services/day4';
import { productionApi } from '../services/day5';
import { productsApi } from '../services/day3';
import { ensureBrandingForPrint } from '../services/brandingApi';
import { fmtQty, fmtDateTimeLK, useFormDraft } from '../utils';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';

const STATUS_BADGE = {
  draft:    'badge-warning',
  approved: 'badge-success',
  cancelled:'badge-neutral',
};

const STATUS_LABEL = {
  draft:    'Pending',
  approved: 'Approved',
  cancelled:'Cancelled',
};

const STORE_OPTIONS = [
  { value: 'raw_material',   label: 'Raw Material' },
  { value: 'finished_goods', label: 'Finished Goods' },
  { value: 'marketing',      label: 'Marketing' },
];

const fmtStore = (s) => s?.replace(/_/g, ' ') || '—';

/** Stable string key for product/batch IDs (avoids select value mismatch number vs string). */
function normalizeProductId(id) {
  if (id == null || id === '') return '';
  const n = Number(id);
  return Number.isFinite(n) && n > 0 ? String(n) : '';
}

const emptyItem = { productId: '', batchId: '', quantity: '' };
const defaultForm = { fromStore: 'finished_goods', toStore: 'marketing', notes: '', items: [{ ...emptyItem }] };
const DRAFT_INIT_STN = { ...defaultForm, items: [{ ...emptyItem }] };

async function printSTN(detail) {
  const brand = await ensureBrandingForPrint();
  const dateStr = fmtDateTimeLK(detail.stockTransfer.created_at);
  const fromStore = detail.stockTransfer.from_store?.replace(/_/g, ' ');
  const toStore   = detail.stockTransfer.to_store?.replace(/_/g, ' ');
  const statusLabel = STATUS_LABEL[detail.stockTransfer.status] || detail.stockTransfer.status;
  const rows = detail.items.map(i =>
    `<tr><td>${i.product_name}</td><td style="font-family:monospace">${i.batch_no}</td><td style="text-align:right;font-weight:700">${i.quantity}</td></tr>`
  ).join('');
  const html = `<!DOCTYPE html><html><head><title>STN ${detail.stockTransfer.transfer_number}</title>
  <style>body{font-family:sans-serif;font-size:13px;padding:24px;color:#0f172a}h2{margin:0 0 4px}p{margin:0 0 12px;color:#666}
  table{width:100%;border-collapse:collapse;margin-top:16px}th,td{padding:8px 10px;border:1px solid #ddd;text-align:left}
  th{background:#f5f5f5;font-weight:600}tfoot td{font-weight:700;background:#f5f5f5}
  .meta{display:flex;gap:32px;margin-bottom:16px;font-size:12px;color:#555}
  @media print{button{display:none}}</style></head>
  <body>
  <div style="display:flex;align-items:flex-start;gap:14px;margin-bottom:18px;padding-bottom:16px;border-bottom:2px solid #0f2744">
    ${companyLogoPrintHtml(48, brand)}
    <div>
      <div style="font-size:18px;font-weight:800;color:#0f2744">${brand.legalName || brand.displayName}</div>
      ${brand.tagline ? `<div style="font-size:11px;color:#64748b;margin-top:2px;letter-spacing:1px;text-transform:uppercase">${brand.tagline}</div>` : ''}
      ${brand.address?.formatted ? `<div style="font-size:11px;color:#64748b;margin-top:6px">${brand.address.formatted}</div>` : ''}
    </div>
  </div>
  <h2>Stock Transfer Note</h2>
  <p style="font-size:18px;font-weight:700;font-family:monospace">${detail.stockTransfer.transfer_number}</p>
  <div class="meta">
    <span>Date: <strong>${dateStr}</strong></span>
    <span>From: <strong style="text-transform:capitalize">${fromStore}</strong></span>
    <span>To: <strong style="text-transform:capitalize">${toStore}</strong></span>
    <span>Status: <strong>${statusLabel}</strong></span>
  </div>
  ${detail.stockTransfer.notes ? `<p>Notes: ${detail.stockTransfer.notes}</p>` : ''}
  <table><thead><tr><th>Product</th><th>Batch No</th><th style="text-align:right">Qty</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <div style="margin-top:40px;display:flex;gap:64px">
    <div style="border-top:1px solid #000;padding-top:6px;width:200px;text-align:center;font-size:12px">Prepared By</div>
    <div style="border-top:1px solid #000;padding-top:6px;width:200px;text-align:center;font-size:12px">Received By (Marketing)</div>
  </div>
  <script>window.onload=function(){window.print()}</script></body></html>`;
  const w = window.open('', '_blank');
  w.document.write(html);
  w.document.close();
}

export default function StockTransfers() {
  const { user }        = useAuth();
  const confirm         = useConfirm();
  const canCreate       = user?.role === 'admin' || (user?.permissions || []).includes('stock_transfers.create');
  const canApprove      = user?.role === 'admin' || (user?.permissions || []).includes('stock_transfers.approve');

  const [transfers,     setTransfers]     = useState([]);
  const [loading,       setLoading]       = useState(false);
  const [error,         setError]         = useState('');

  // Create / edit drawer
  const [createOpen,    setCreateOpen]    = useState(false);
  const [editingId,     setEditingId]     = useState(null);
  const [editingNumber, setEditingNumber] = useState('');
  const [form,          setForm, clearDraft] = useFormDraft('stn-create', DRAFT_INIT_STN);
  const [sourceBatches, setSourceBatches] = useState([]);
  const [allProducts,   setAllProducts]   = useState([]);
  const [batchLoading,  setBatchLoading]  = useState(false);
  const [saving,        setSaving]        = useState(false);
  const [saveError,     setSaveError]     = useState('');

  // Detail drawer
  const [detailOpen,  setDetailOpen]  = useState(false);
  const [detail,      setDetail]      = useState(null);
  const [detailLoad,  setDetailLoad]  = useState(false);
  const [approving,   setApproving]   = useState(false);

  // Search + pagination
  const [search,       setSearch]       = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page,         setPage]         = useState(1);
  const [rpp,          setRpp]          = useState(10);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const res = await productionApi.listTransfers();
      setTransfers(res.data.stockTransfers || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load stock transfers');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const loadSourceBatches = async (storeType) => {
    setBatchLoading(true);
    try {
      const res = await stockApi.listBatches({ storeType });
      setSourceBatches(res.data.batches || []);
    } catch { setSourceBatches([]); }
    finally { setBatchLoading(false); }
  };

  const openDetail = async (id) => {
    setDetailOpen(true); setDetailLoad(true); setDetail(null);
    try {
      const res = await productionApi.getTransfer(id);
      setDetail(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load transfer detail');
    } finally { setDetailLoad(false); }
  };

  const updateLine    = (idx, field, value) =>
    setForm(p => ({ ...p, items: p.items.map((x, i) => i === idx ? { ...x, [field]: value } : x) }));
  const addLine       = () => setForm(p => ({ ...p, items: [...p.items, { ...emptyItem }] }));
  const removeLine    = (idx) => setForm(p => ({ ...p, items: p.items.filter((_, i) => i !== idx) }));

  const openCreate = () => {
    setSaveError('');
    setEditingId(null);
    setEditingNumber('');
    setCreateOpen(true);
    loadSourceBatches(form.fromStore || 'finished_goods');
    productsApi.list({ isActive: 'true' }).then(r => setAllProducts(r.data.products || [])).catch(() => {});
  };

  // Products that actually have stock in the from-store (derived from loaded batches)
  const availableProducts = useMemo(() => {
    const idsWithStock = new Set(
      sourceBatches
        .filter(b => Number(b.qty_available) > 0)
        .map(b => normalizeProductId(b.product_id))
        .filter(Boolean)
    );
    return allProducts.filter(p => idsWithStock.has(normalizeProductId(p.id)));
  }, [allProducts, sourceBatches]);

  /** Product IDs already on other lines (for "✓ In list" — same product, different batch). */
  const productIdsOnOtherLines = useMemo(() => {
    const byLine = form.items.map((item, idx) => {
      const ids = new Set();
      form.items.forEach((other, i) => {
        if (i === idx) return;
        const pid = normalizeProductId(other.productId);
        if (pid) ids.add(pid);
      });
      return ids;
    });
    return byLine;
  }, [form.items]);

  const closeCreateDrawer = () => {
    if (!editingId) clearDraft();
    setEditingId(null);
    setEditingNumber('');
    setCreateOpen(false);
  };

  const openEdit = (transferDetail) => {
    const st = transferDetail.stockTransfer;
    setSaveError('');
    setEditingId(st.id);
    setEditingNumber(st.transfer_number);
    setForm({
      fromStore: st.from_store,
      toStore: st.to_store,
      notes: st.notes || '',
      items: transferDetail.items.length
        ? transferDetail.items.map(i => ({
          productId: normalizeProductId(i.product_id),
          batchId: String(i.batch_id),
          quantity: String(i.quantity),
        }))
        : [{ ...emptyItem }],
    });
    setCreateOpen(true);
    setDetailOpen(false);
    loadSourceBatches(st.from_store);
    productsApi.list({ isActive: 'true' }).then(r => setAllProducts(r.data.products || [])).catch(() => {});
  };

  const updateFromStore = (val) => {
    setForm(p => ({ ...p, fromStore: val, items: [{ ...emptyItem }] }));
    loadSourceBatches(val);
  };

  const buildPayload = () => ({
    fromStore: form.fromStore,
    toStore:   form.toStore,
    notes:     form.notes || null,
    items:     form.items.map(i => ({
      productId: Number(i.productId),
      batchId:   Number(i.batchId),
      quantity:  Number(i.quantity),
    })),
  });

  const saveTransfer = async (e) => {
    e.preventDefault();
    if (form.fromStore === form.toStore) {
      setSaveError('From store and to store cannot be the same');
      return;
    }
    const invalid = form.items.some(i => !i.productId || !i.batchId || !i.quantity);
    if (invalid) { setSaveError('Please select a product, batch, and quantity for every line'); return; }
    const batchIds = form.items.map(i => Number(i.batchId));
    if (new Set(batchIds).size !== batchIds.length) {
      setSaveError('The same batch appears more than once — each batch can only be transferred once per STN');
      return;
    }

    const isEdit = Boolean(editingId);
    const ok = await confirm({
      title: isEdit ? 'Update Transfer List?' : 'Save Transfer List?',
      message: isEdit
        ? 'Update this pending STN with the products listed below?'
        : 'Save this list as a pending STN? You can edit and add more products while it is still Pending.',
      confirmLabel: isEdit ? 'Update' : 'Save',
      variant: 'primary',
    });
    if (!ok) return;

    setSaving(true); setSaveError('');
    try {
      const payload = buildPayload();
      if (isEdit) {
        await productionApi.updateTransfer(editingId, payload);
      } else {
        await productionApi.createTransfer(payload);
        clearDraft();
      }
      closeCreateDrawer();
      await load();
    } catch (err) {
      setSaveError(err.response?.data?.message || `Failed to ${isEdit ? 'update' : 'create'} stock transfer`);
    } finally { setSaving(false); }
  };

  const approve = async () => {
    if (!detail) return;
    setApproving(true);
    try {
      await productionApi.approveTransfer(detail.stockTransfer.id);
      await load();
      const res = await productionApi.getTransfer(detail.stockTransfer.id);
      setDetail(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to approve transfer');
    } finally { setApproving(false); }
  };

  const filtered = useMemo(() => transfers
    .filter(t => statusFilter === 'all' || t.status === statusFilter)
    .filter(t => t.transfer_number.toLowerCase().includes(search.toLowerCase())),
    [transfers, search, statusFilter]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  return (
    <Layout title="Stock Transfer Notes">

      {/* ── Create Drawer (full screen) ── */}
      {createOpen && (
        <div className="overlay">
          <div className="drawer" style={{ width: 'min(1100px, 97vw)' }}>
            <div className="drawer-header">
              <div>
                <span className="drawer-title">
                  {editingId
                    ? `Edit ${editingNumber} — ${fmtStore(form.fromStore)} → ${fmtStore(form.toStore)}`
                    : `New Stock Transfer — ${fmtStore(form.fromStore)} → ${fmtStore(form.toStore)}`}
                </span>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                  {editingId
                    ? 'Add or change products — saved when you click Update Transfer List'
                    : 'Add all products to one list — saved under a single STN number'}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={closeCreateDrawer}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <form onSubmit={saveTransfer} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">

                {/* Store selectors + Notes */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 10, marginBottom: 14 }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">From Store *</label>
                    <select className="form-select" value={form.fromStore}
                      onChange={e => updateFromStore(e.target.value)}>
                      {STORE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">To Store *</label>
                    <select className="form-select" value={form.toStore}
                      onChange={e => setForm(p => ({ ...p, toStore: e.target.value }))}>
                      {STORE_OPTIONS.filter(o => o.value !== form.fromStore).map(o => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Notes</label>
                    <input className="form-input" value={form.notes}
                      onChange={e => setForm(p => ({ ...p, notes: e.target.value }))}
                      placeholder="Optional notes for this transfer…" />
                  </div>
                </div>

                {/* Transfer product list */}
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>
                  Transfer List &nbsp;<span style={{ fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>— all items below go into one STN</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 8 }}>
                  Product dropdown: <span style={{ color: 'var(--accent-text)', fontWeight: 600 }}>✓ In list</span> = already added below (same product, different batch allowed)
                </div>

                {/* Table header */}
                <div style={{ display: 'grid', gridTemplateColumns: '2fr 2fr 1fr 36px', gap: 8, padding: '6px 10px', background: 'var(--surface-2)', borderRadius: 'var(--r-sm)', marginBottom: 6, fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  <span>Product</span>
                  <span>Batch ({fmtStore(form.fromStore)})</span>
                  <span>Qty to Transfer</span>
                  <span />
                </div>

                {form.items.map((item, idx) => {
                  // Batch IDs already used in OTHER lines — prevent duplicate batch selection
                  const usedBatchIds = new Set(
                    form.items.filter((_, i) => i !== idx).map(x => Number(x.batchId)).filter(Boolean)
                  );
                  const productBatches = sourceBatches.filter(b =>
                    Number(b.qty_available) > 0 &&
                    (!normalizeProductId(item.productId) || normalizeProductId(b.product_id) === normalizeProductId(item.productId)) &&
                    !usedBatchIds.has(Number(b.id))
                  );
                  const selectedBatch = sourceBatches.find(b => Number(b.id) === Number(item.batchId));
                  return (
                    <div key={idx} style={{
                      display: 'grid', gridTemplateColumns: '2fr 2fr 1fr 36px', gap: 8, alignItems: 'start', marginBottom: 6,
                      padding: normalizeProductId(item.productId) ? '6px 8px' : 0,
                      borderRadius: 'var(--r-sm)',
                      background: normalizeProductId(item.productId) ? 'var(--accent-dim)' : 'transparent',
                      border: normalizeProductId(item.productId) ? '1px solid var(--accent-glow)' : '1px solid transparent',
                    }}>
                      {/* Product picker — only products with stock */}
                      <div>
                        <select className="form-select" value={normalizeProductId(item.productId)}
                          onChange={e => {
                            setForm(p => ({ ...p, items: p.items.map((x, i) => i === idx
                              ? { ...x, productId: normalizeProductId(e.target.value), batchId: '', quantity: '' }
                              : x
                            )}));
                          }}>
                          <option value="">— Select product —</option>
                          {(batchLoading ? [] : availableProducts).map(p => {
                            const pid = normalizeProductId(p.id);
                            const inOtherLine = productIdsOnOtherLines[idx]?.has(pid);
                            return (
                              <option key={p.id} value={pid}>
                                {p.name} ({p.sku}){inOtherLine ? ' ✓ In list' : ''}
                              </option>
                            );
                          })}
                          {batchLoading && <option disabled>Loading…</option>}
                        </select>
                        {normalizeProductId(item.productId) && productIdsOnOtherLines[idx]?.has(normalizeProductId(item.productId)) && (
                          <div style={{ fontSize: 11, color: 'var(--accent-text)', marginTop: 3, fontWeight: 600 }}>
                            ✓ Same product on another line — pick a different batch
                          </div>
                        )}
                      </div>

                      {/* Batch picker — filtered by product, qty > 0, not used in other lines */}
                      <div>
                        <select className="form-select" value={item.batchId ? String(item.batchId) : ''} required
                          disabled={!normalizeProductId(item.productId)}
                          onChange={e => {
                            const batch = sourceBatches.find(b => Number(b.id) === Number(e.target.value));
                            setForm(p => ({ ...p, items: p.items.map((x, i) => i === idx
                              ? {
                                ...x,
                                batchId: e.target.value,
                                productId: normalizeProductId(batch?.product_id ?? x.productId),
                              }
                              : x
                            )}));
                          }}>
                          <option value="">— Select batch —</option>
                          {batchLoading
                            ? <option disabled>Loading…</option>
                            : productBatches.map(b => (
                              <option key={b.id} value={b.id}>
                                {b.batch_no} — Qty: {fmtQty(b.qty_available)} {b.unit}
                              </option>
                            ))
                          }
                        </select>
                        {selectedBatch && (
                          <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>
                            Available: <strong>{fmtQty(selectedBatch.qty_available)} {selectedBatch.unit}</strong>
                          </div>
                        )}
                      </div>

                      {/* Qty */}
                      <div>
                        <input type="number" min="0.01" step="0.01" className="form-input" placeholder="0"
                          value={item.quantity} onChange={e => updateLine(idx, 'quantity', e.target.value)} required />
                        {selectedBatch && Number(item.quantity) > Number(selectedBatch.qty_available) && (
                          <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 3 }}>Exceeds available</div>
                        )}
                      </div>

                      {/* Remove */}
                      <div style={{ paddingTop: 4 }}>
                        {form.items.length > 1 && (
                          <button type="button" onClick={() => removeLine(idx)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', padding: 4, borderRadius: 4 }}
                            title="Remove line">
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                <button type="button" className="btn btn-ghost btn-sm" onClick={addLine} style={{ marginTop: 6 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                  Add Product to List
                </button>

                {saveError && (
                  <div className="alert alert-error" style={{ marginTop: 14 }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {saveError}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="submit" className="btn btn-primary" disabled={saving} style={{ flex: 1 }}>
                  {saving
                    ? <><div className="spinner" />Saving…</>
                    : editingId ? 'Update Transfer List' : 'Save Transfer List'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={closeCreateDrawer}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Detail Drawer ── */}
      {detailOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setDetailOpen(false)}>
          <div className="drawer" style={{ width: 'min(860px, 97vw)' }}>
            <div className="drawer-header">
              <div>
                <span className="drawer-title mono">{detail?.stockTransfer.transfer_number || '…'}</span>
                {detail && <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2, textTransform: 'capitalize' }}>
                  {fmtStore(detail.stockTransfer.from_store)} → {fmtStore(detail.stockTransfer.to_store)}
                </div>}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {detail && <span className={`badge ${STATUS_BADGE[detail.stockTransfer.status] || 'badge-neutral'}`}>{STATUS_LABEL[detail.stockTransfer.status] || detail.stockTransfer.status}</span>}
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setDetailOpen(false)}>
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
                    Created: <span className="mono">{fmtDateTimeLK(detail.stockTransfer.created_at)}</span>
                  </div>
                  {detail.stockTransfer.notes && (
                    <div style={{ fontSize: 12, color: 'var(--text-2)', fontStyle: 'italic' }}>{detail.stockTransfer.notes}</div>
                  )}
                  <div style={{ display: 'flex', gap: 8, marginLeft: 'auto', alignItems: 'center' }}>
                    {detail.stockTransfer.status === 'draft' && canCreate && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => openEdit(detail)}>
                        Edit List
                      </button>
                    )}
                    {detail.stockTransfer.status === 'draft' && (
                      <button className="btn btn-ghost btn-sm" onClick={() => printSTN(detail)}
                        title="Print this STN for Marketing">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                        Print
                      </button>
                    )}
                    {detail.stockTransfer.status === 'draft' && canApprove && (
                      <button className="btn btn-primary btn-sm" onClick={approve} disabled={approving}>
                        {approving ? <><div className="spinner" />Approving…</> : 'Approve / Receive'}
                      </button>
                    )}
                  </div>
                </div>
                <div style={{ flex: 1, overflowY: 'auto' }}>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Product</th>
                          <th>Batch No</th>
                          <th style={{ textAlign: 'right' }}>Qty Transferred</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.items.length === 0 ? (
                          <tr><td colSpan={3} className="table-empty">No items in this transfer</td></tr>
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
          <h2>Stock Transfer Notes</h2>
          <p>Move stock between any store types — including store corrections</p>
        </div>
        <div className="page-header-actions">
          {canCreate && (
            <button className="btn btn-primary" onClick={openCreate}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              New STN
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── Search + filter ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input className="form-input" placeholder="Search transfer #…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          <select className="form-select" style={{ flex: '0 0 160px' }} value={statusFilter}
            onChange={e => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="all">All statuses</option>
            <option value="draft">Pending</option>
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
                    <th>Transfer #</th>
                    <th>Route</th>
                    <th>Status</th>
                    <th>Notes</th>
                    <th>Date</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={6} className="table-empty">
                      {search || statusFilter !== 'all' ? 'No transfers match your filters' : 'No stock transfers yet'}
                    </td></tr>
                  ) : paged.map(t => (
                    <tr key={t.id} style={{ cursor: 'pointer' }} onClick={() => openDetail(t.id)}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td className="mono text-strong">{t.transfer_number}</td>
                      <td style={{ fontSize: 12, textTransform: 'capitalize' }}>
                        {fmtStore(t.from_store)} → {fmtStore(t.to_store)}
                      </td>
                      <td><span className={`badge ${STATUS_BADGE[t.status] || 'badge-neutral'}`}>{STATUS_LABEL[t.status] || t.status}</span></td>
                      <td style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, color: 'var(--text-3)' }}>
                        {t.notes || <span className="text-muted">—</span>}
                      </td>
                      <td className="mono" style={{ fontSize: 12 }}>{fmtDateTimeLK(t.created_at)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn btn-ghost btn-sm" onClick={e => { e.stopPropagation(); openDetail(t.id); }}>View</button>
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
            {search || statusFilter !== 'all' ? 'No transfers match your filters' : 'No stock transfers yet'}
          </div>
        ) : (
          <>
            <div className="supplier-cards">
              {paged.map(t => (
                <div key={t.id} className="supplier-card" onClick={() => openDetail(t.id)}
                  style={{ borderLeft: `3px solid ${t.status === 'approved' ? 'var(--success)' : 'var(--warning)'}`, cursor: 'pointer' }}>
                  <div className="supplier-card-header">
                    <span className="supplier-card-name mono">{t.transfer_number}</span>
                    <span className={`badge ${STATUS_BADGE[t.status] || 'badge-neutral'}`}>{STATUS_LABEL[t.status] || t.status}</span>
                  </div>
                  <div className="supplier-card-row">
                    <span className="label">Route</span>
                    <span style={{ textTransform: 'capitalize' }}>{fmtStore(t.from_store)} → {fmtStore(t.to_store)}</span>
                  </div>
                  {t.notes && <div className="supplier-card-row"><span className="label">Notes</span><span style={{ flex: 1 }}>{t.notes}</span></div>}
                  <div className="supplier-card-row"><span className="label">Date</span><span className="mono" style={{ fontSize: 12 }}>{fmtDateTimeLK(t.created_at)}</span></div>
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
