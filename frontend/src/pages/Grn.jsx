import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useToast } from '../components/Toast';
import { grnApi, poApi, productsApi } from '../services/day3';
import { createGrnOffline, listApprovedPos, listGrnProducts } from '../offline/repositories/grn.repo';
import { useOffline } from '../context/OfflineContext';
import { isOfflineWarehouseEnabled } from '../offline/featureFlags';
import { useFormDraft } from '../utils';

const blankItem = { productId: '', batchNo: '', qtyReceived: '', qtyDamaged: '', costPrice: '', expiryDate: '' };
const DRAFT_INIT_GRN = { poId: '', receivedDate: '', notes: '', items: [{ ...blankItem }] };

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

export default function Grn() {
  const toast = useToast();
  const { isOnline } = useOffline();
  const [list, setList]               = useState([]);
  const [approvedPos, setApprovedPos] = useState([]);
  const [products, setProducts]       = useState([]);
  const [statusFilter, setStatus]     = useState('');
  const [page, setPage]               = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(8);
  const [listLoading, setListLoading] = useState(false);

  const [createOpen, setCreateOpen]   = useState(false);
  const [form, setForm, clearDraft]   = useFormDraft('grn-create', DRAFT_INIT_GRN);
  const [createError, setCreateError] = useState('');
  const [saving, setSaving]           = useState(false);
  const [sortDir, setSortDir]         = useState('asc');

  const skuNum = (sku) => { const n = parseInt((sku || '').replace(/[^0-9]/g, ''), 10); return isNaN(n) ? Infinity : n; };
  const sortedProducts = [...products].sort((a, b) => { const d = skuNum(a.sku) - skuNum(b.sku); return sortDir === 'desc' ? -d : d; });

  const [detail, setDetail]           = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailOpen, setDetailOpen]   = useState(false);

  const loadList = async () => {
    setListLoading(true);
    try {
      const res = await grnApi.list({ status: statusFilter || undefined });
      setList(res.data.grns || []);
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    const loadRefs = async () => {
      try {
        if (isOfflineWarehouseEnabled()) {
          const [poR, prodR] = await Promise.all([listApprovedPos(), listGrnProducts()]);
          setApprovedPos(poR.purchaseOrders || []);
          setProducts(prodR.products || []);
        } else {
          const [poRes, prodRes] = await Promise.all([
            poApi.list({ status: 'approved' }),
            productsApi.list(),
          ]);
          setApprovedPos(poRes.data.purchaseOrders || []);
          setProducts(prodRes.data.products || []);
        }
      } catch {
        setApprovedPos([]);
        setProducts([]);
      }
    };
    loadRefs();
  }, []);

  useEffect(() => { setPage(1); loadList(); }, [statusFilter]);

  const openCreate = () => {
    setCreateError('');
    setCreateOpen(true);
  };

  const openDetail = async (id) => {
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const res = await grnApi.get(id);
      setDetail(res.data);
    } finally {
      setDetailLoading(false);
    }
  };

  const approve = async () => {
    if (!detail) return;
    await grnApi.approve(detail.grn.id);
    await openDetail(detail.grn.id);
    await loadList();
  };

  const updateItem = (idx, field, value) =>
    setForm(p => ({ ...p, items: p.items.map((r, i) => i === idx ? { ...r, [field]: value } : r) }));

  const onProductSelect = (idx, productId) => {
    const product = products.find(p => String(p.id) === String(productId));
    setForm(p => ({
      ...p,
      items: p.items.map((r, i) => i !== idx ? r : {
        ...r,
        productId,
        costPrice: product?.product_cost != null ? String(product.product_cost) : r.costPrice,
      }),
    }));
  };

  const createGrn = async (e) => {
    e.preventDefault();
    setCreateError('');
    setSaving(true);
    try {
      const body = {
        poId:         Number(form.poId),
        receivedDate: form.receivedDate,
        notes:        form.notes,
        items:        form.items.map(i => ({
          productId:   Number(i.productId),
          batchNo:     i.batchNo || null,
          qtyReceived: Number(i.qtyReceived),
          qtyDamaged:  Number(i.qtyDamaged || 0),
          costPrice:   Number(i.costPrice),
          expiryDate:  i.expiryDate || null,
        })),
      };
      const { queued } = await createGrnOffline(body);
      toast(
        queued ? 'GRN saved offline — will sync when back online' : 'GRN created successfully',
        'success'
      );
      clearDraft();
      setCreateOpen(false);
      await loadList();
    } catch (err) {
      setCreateError(err.response?.data?.message || 'Failed to create GRN');
    } finally {
      setSaving(false);
    }
  };

  const paged = list.slice((page - 1) * rowsPerPage, page * rowsPerPage);

  return (
    <Layout title="Goods Received Notes">

      {/* ── Create GRN Drawer ── */}
      {createOpen && (
        <div className="overlay">
          <div className="drawer" style={{ width: '560px' }}>
            <div className="drawer-header">
              <span className="drawer-title">Create GRN</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { clearDraft(); setCreateOpen(false); }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
            <form onSubmit={createGrn} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">
                <div className="form-group">
                  <label className="form-label">Approved PO *</label>
                  <select required value={form.poId} onChange={e => setForm(p => ({ ...p, poId: e.target.value }))} className="form-select">
                    <option value="">Select approved PO</option>
                    {approvedPos.map(po => <option key={po.id} value={po.id}>{po.po_number} — {po.supplier_name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Received Date *</label>
                  <input required type="date" value={form.receivedDate}
                    onChange={e => setForm(p => ({ ...p, receivedDate: e.target.value }))} className="form-input" />
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <textarea value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))}
                    className="form-textarea" placeholder="Optional notes" rows={2} />
                </div>

                <div className="divider" />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: '13px', fontWeight: '700', color: 'var(--text-1)' }}>Received Items</span>
                    <select className="form-select" value={sortDir} onChange={e => setSortDir(e.target.value)} style={{ height: 30, fontSize: 11, padding: '0 6px' }}>
                      <option value="asc">SKU: First to Last</option>
                      <option value="desc">SKU: Last to First</option>
                    </select>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm"
                    onClick={() => setForm(p => ({ ...p, items: [...p.items, { ...blankItem }] }))}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                      <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
                    </svg>
                    Add Item
                  </button>
                </div>

                {form.items.map((item, idx) => (
                  <div key={idx} style={{ background: 'var(--bg-hover)', borderRadius: 'var(--r-md)', padding: '12px', marginBottom: '8px', border: '1px solid var(--border)' }}>
                    <div className="form-group" style={{ marginBottom: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <label className="form-label">Product *</label>
                        {form.items.length > 1 && (
                          <button type="button" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '12px', color: 'var(--danger,#ef4444)' }}
                            onClick={() => setForm(p => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))}>
                            Remove
                          </button>
                        )}
                      </div>
                      <select required value={item.productId} onChange={e => onProductSelect(idx, e.target.value)} className="form-select">
                        <option value="">Select product</option>
                        {sortedProducts.map(p => <option key={p.id} value={p.id}>{p.name}{p.sku ? ` — ${p.sku}` : ''}</option>)}
                      </select>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div className="form-group">
                        <label className="form-label">Batch No</label>
                        <input type="text" placeholder="e.g. BATCH-001" value={item.batchNo}
                          onChange={e => updateItem(idx, 'batchNo', e.target.value)} className="form-input" />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Cost Price (Rs.) *</label>
                        <input required type="number" min="0" step="0.01" placeholder="0.00" value={item.costPrice}
                          onChange={e => updateItem(idx, 'costPrice', e.target.value)} className="form-input" />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Qty Received *</label>
                        <input required type="number" min="0.001" step="any" placeholder="0" value={item.qtyReceived}
                          onChange={e => updateItem(idx, 'qtyReceived', e.target.value)} className="form-input" />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Qty Damaged</label>
                        <input type="number" min="0" step="any" placeholder="0" value={item.qtyDamaged}
                          onChange={e => updateItem(idx, 'qtyDamaged', e.target.value)} className="form-input" />
                      </div>
                      <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                        <label className="form-label">Expiry Date</label>
                        <input type="date" value={item.expiryDate}
                          onChange={e => updateItem(idx, 'expiryDate', e.target.value)} className="form-input" />
                      </div>
                    </div>
                    {item.qtyReceived && item.costPrice && (
                      <div style={{ fontSize: '12px', color: 'var(--accent)', fontWeight: '600', textAlign: 'right', marginTop: '4px' }}>
                        Line total: Rs. {(Number(item.qtyReceived) * Number(item.costPrice)).toFixed(2)}
                      </div>
                    )}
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
                  {saving ? <><div className="spinner" />Creating…</> : 'Create GRN'}
                </button>
                <button type="button" onClick={() => { clearDraft(); setCreateOpen(false); }} className="btn btn-ghost">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Detail Drawer ── */}
      {detailOpen && (
        <div className="overlay" onClick={e => { if (e.target === e.currentTarget) setDetailOpen(false); }}>
          <div className="drawer" style={{ width: '620px' }}>
            <div className="drawer-header">
              <span className="drawer-title mono">{detail?.grn?.grn_number || 'Loading…'}</span>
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
                  {/* GRN meta */}
                  <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>Supplier</div>
                        <div style={{ fontWeight: '600', color: 'var(--text-1)' }}>{detail.grn.supplier_name}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>Status</div>
                        <span className={`badge ${STATUS_BADGE[detail.grn.status] || 'badge-neutral'}`}>
                          {detail.grn.status}
                        </span>
                      </div>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>PO Number</div>
                        <div style={{ color: 'var(--text-2)', fontSize: '13px' }} className="mono">{detail.grn.po_number}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>Received Date</div>
                        <div style={{ color: 'var(--text-2)', fontSize: '13px' }}>
                          {detail.grn.received_date ? new Date(detail.grn.received_date).toLocaleDateString('en-GB') : '—'}
                        </div>
                      </div>
                    </div>
                    {detail.grn.notes && (
                      <div style={{ fontSize: '13px', color: 'var(--text-2)', fontStyle: 'italic', padding: '8px 12px', background: 'var(--surface-2)', borderRadius: 'var(--r-sm)', borderLeft: '3px solid var(--accent)' }}>
                        {detail.grn.notes}
                      </div>
                    )}
                    {detail.grn.status === 'draft' && (
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button onClick={approve} className="btn btn-primary btn-sm">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                            <polyline points="20 6 9 17 4 12"/>
                          </svg>
                          Approve GRN
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Line items */}
                  <div style={{ padding: '16px 24px', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '12px' }}>
                      Received Items ({detail.items.length})
                    </div>
                    <div className="table-wrap">
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Product</th>
                            <th>Batch</th>
                            <th style={{ textAlign: 'right' }}>Received</th>
                            <th style={{ textAlign: 'right' }}>Damaged</th>
                            <th style={{ textAlign: 'right' }}>Usable</th>
                            <th style={{ textAlign: 'right' }}>Cost</th>
                            <th>Expiry</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.items.map(i => (
                            <tr key={i.id}>
                              <td className="text-strong">{i.product_name}</td>
                              <td className="mono">{i.batch_no || <span className="text-muted">—</span>}</td>
                              <td style={{ textAlign: 'right' }} className="mono">{i.qty_received}</td>
                              <td style={{ textAlign: 'right' }} className="mono">
                                {Number(i.qty_damaged) > 0 ? <span style={{ color: 'var(--danger,#ef4444)' }}>{i.qty_damaged}</span> : 0}
                              </td>
                              <td style={{ textAlign: 'right' }} className="mono">
                                <span style={{ color: 'var(--success,#22c55e)', fontWeight: '600' }}>{i.qty_usable}</span>
                              </td>
                              <td style={{ textAlign: 'right' }} className="mono">Rs. {Number(i.cost_price).toFixed(2)}</td>
                              <td className="mono">{i.expiry_date ? String(i.expiry_date).slice(0, 10) : <span className="text-muted">—</span>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Short received */}
                  {detail.shortReceived && detail.shortReceived.some(s => Number(s.short_received) > 0) && (
                    <div style={{ padding: '16px 24px' }}>
                      <div style={{ fontSize: '12px', fontWeight: '700', color: 'var(--danger,#ef4444)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '12px' }}>
                        Short Received
                      </div>
                      <div className="table-wrap">
                        <table className="table">
                          <thead>
                            <tr>
                              <th>Product</th>
                              <th style={{ textAlign: 'right' }}>PO Qty</th>
                              <th style={{ textAlign: 'right' }}>Received</th>
                              <th style={{ textAlign: 'right' }}>Short</th>
                            </tr>
                          </thead>
                          <tbody>
                            {detail.shortReceived.filter(s => Number(s.short_received) > 0).map(s => (
                              <tr key={s.product_id}>
                                <td className="text-strong">{s.product_name}</td>
                                <td style={{ textAlign: 'right' }} className="mono">{s.po_qty}</td>
                                <td style={{ textAlign: 'right' }} className="mono">{s.total_received}</td>
                                <td style={{ textAlign: 'right' }} className="mono">
                                  <span style={{ color: 'var(--danger,#ef4444)', fontWeight: '600' }}>{s.short_received}</span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Goods Received Notes</h2>
          <p>Record incoming stock from approved purchase orders</p>
        </div>
        <div className="page-header-actions">
          <button onClick={openCreate} className="btn btn-primary">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            New GRN
          </button>
        </div>
      </div>

      {/* ── Filter bar ── */}
      <div className="filter-bar">
        <select value={statusFilter} onChange={e => setStatus(e.target.value)} className="form-input" style={{ width: 'auto', minWidth: '150px' }}>
          {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span style={{ fontSize: '13px', color: 'var(--text-3)', marginLeft: '4px' }}>
          {listLoading ? 'Loading…' : `${list.length} GRN${list.length !== 1 ? 's' : ''}`}
        </span>
      </div>

      {/* ── Table ── */}
      {listLoading ? (
        <div style={{ padding: '48px', textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
          <div className="spinner" /> Loading GRNs…
        </div>
      ) : (
        <>
          {/* Desktop */}
          <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>GRN Number</th>
                    <th>PO Number</th>
                    <th>Supplier</th>
                    <th>Received Date</th>
                    <th style={{ textAlign: 'center' }}>Items</th>
                    <th style={{ textAlign: 'right' }}>Total Qty</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={8} className="table-empty">No GRNs found</td></tr>
                  ) : paged.map(g => (
                    <tr key={g.id}>
                      <td className="mono text-strong">{g.grn_number}</td>
                      <td className="mono">{g.po_number}</td>
                      <td>{g.supplier_name}</td>
                      <td className="mono">{g.received_date ? new Date(g.received_date).toLocaleDateString('en-GB') : '—'}</td>
                      <td style={{ textAlign: 'center' }}>
                        <span className="badge badge-neutral">{g.item_count ?? '—'}</span>
                      </td>
                      <td style={{ textAlign: 'right' }} className="mono">
                        {g.total_qty != null ? Number(g.total_qty).toFixed(2) : <span className="text-muted">—</span>}
                      </td>
                      <td>
                        <span className={`badge ${STATUS_BADGE[g.status] || 'badge-neutral'}`}>{g.status}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '4px' }}>
                          <button onClick={() => openDetail(g.id)} className="btn btn-ghost btn-icon btn-sm" title="View details">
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
              <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: '32px' }}>No GRNs found</div>
            ) : (
              <div className="supplier-cards">
                {paged.map(g => (
                  <div key={g.id} className="supplier-card" onClick={() => openDetail(g.id)} style={{ cursor: 'pointer' }}>
                    <div className="supplier-card-header">
                      <span className="supplier-card-name mono">{g.grn_number}</span>
                      <span className={`badge ${STATUS_BADGE[g.status] || 'badge-neutral'}`}>{g.status}</span>
                    </div>
                    <div className="supplier-card-row"><span className="label">PO</span><span className="mono">{g.po_number}</span></div>
                    <div className="supplier-card-row"><span className="label">Supplier</span><span>{g.supplier_name}</span></div>
                    <div className="supplier-card-row"><span className="label">Received</span><span className="mono">{g.received_date ? new Date(g.received_date).toLocaleDateString('en-GB') : '—'}</span></div>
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
