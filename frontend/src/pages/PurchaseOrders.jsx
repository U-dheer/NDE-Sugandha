import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { poApi, supplierApi, productsApi } from '../services/day3';
import { fmtQty, useFormDraft } from '../utils';
import { downloadBlob } from './financeShared';

const newItem = { productId: '', quantity: '', estimatedUnitCost: '', _unit: '', _stock: '', _sku: '' };
const DRAFT_INIT_PO = { supplierId: '', notes: '', items: [{ ...newItem }] };

const STATUS_BADGE = {
  draft:      'badge-neutral',
  submitted:  'badge-info',
  approved:   'badge-success',
  cancelled:  'badge-danger',
};

const STATUS_OPTIONS = [
  { value: '',           label: 'All Statuses' },
  { value: 'draft',      label: 'Draft' },
  { value: 'submitted',  label: 'Submitted' },
  { value: 'approved',   label: 'Approved' },
  { value: 'cancelled',  label: 'Cancelled' },
];

const IconDelete = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
    <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
  </svg>
);
const IconView = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
  </svg>
);

export default function PurchaseOrders() {
  const toast = useToast();
  const [list, setList]             = useState([]);
  const [suppliers, setSuppliers]   = useState([]);
  const [products, setProducts]     = useState([]);
  const [statusFilter, setStatus]   = useState('');
  const [page, setPage]             = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(8);
  const [listLoading, setListLoading] = useState(false);
  const confirm = useConfirm();

  // Create drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm, clearDraft] = useFormDraft('po-create', DRAFT_INIT_PO);
  const [createError, setCreateError] = useState('');
  const [saving, setSaving]         = useState(false);
  const [sortDir, setSortDir]       = useState('asc');

  const skuNum = (sku) => { const n = parseInt((sku || '').replace(/[^0-9]/g, ''), 10); return isNaN(n) ? Infinity : n; };
  const sortedProducts = [...products].sort((a, b) => { const d = skuNum(a.sku) - skuNum(b.sku); return sortDir === 'desc' ? -d : d; });

  // Detail drawer
  const [detail, setDetail]         = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [printingPdf, setPrintingPdf] = useState(false);
  const [printError, setPrintError] = useState('');

  const loadList = async () => {
    setListLoading(true);
    try {
      const res = await poApi.list({ status: statusFilter || undefined });
      setList(res.data.purchaseOrders || []);
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    supplierApi.list({ is_active: 'true' }).then(r => setSuppliers(r.data.suppliers || []));
    productsApi.list().then(r => setProducts(r.data.products || []));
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
      const res = await poApi.get(id);
      setDetail(res.data);
    } finally {
      setDetailLoading(false);
    }
  };

  const transition = async (toStatus) => {
    if (!detail) return;
    await poApi.transition(detail.purchaseOrder.id, toStatus);
    await openDetail(detail.purchaseOrder.id);
    await loadList();
  };

  const onPrintPo = async () => {
    if (!detail) return;
    setPrintingPdf(true);
    setPrintError('');
    try {
      const res = await poApi.getPdfBlob(detail.purchaseOrder.id);
      downloadBlob(res.data, `${detail.purchaseOrder.po_number}.pdf`);
    } catch (ex) {
      setPrintError(ex.response?.data?.message || 'PDF generation failed');
    } finally {
      setPrintingPdf(false);
    }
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
        estimatedUnitCost: product?.product_cost != null ? String(product.product_cost) : r.estimatedUnitCost,
        _unit:  product?.unit  || '',
        _stock: product?.stock != null ? `${product.stock} ${product.unit || ''}`.trim() : '',
        _sku:   product?.sku   || '',
      }),
    }));
  };

  const createPo = async (e) => {
    e.preventDefault();
    setCreateError('');
    setSaving(true);
    try {
      await poApi.create({
        supplierId: Number(form.supplierId),
        notes: form.notes,
        items: form.items.map(i => ({
          productId:         Number(i.productId),
          quantity:          Number(i.quantity),
          estimatedUnitCost: i.estimatedUnitCost ? Number(i.estimatedUnitCost) : null,
        })),
      });
      toast('Purchase order created', 'success');
      clearDraft();
      setCreateOpen(false);
      await loadList();
    } catch (err) {
      setCreateError(err.response?.data?.message || 'Failed to create PO');
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async (id, poNumber, status) => {
    if (!['draft', 'cancelled'].includes(status)) {
      alert('Only draft or cancelled orders can be deleted.');
      return;
    }
    const ok = await confirm({
      title:        'Delete Purchase Order',
      message:      `"${poNumber}" will be permanently deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      variant:      'danger',
    });
    if (!ok) return;
    try {
      await poApi.delete(id);
      toast('Purchase order deleted', 'success');
      await loadList();
    } catch (err) {
      alert(err.response?.data?.message || 'Delete failed');
    }
  };

  const poTotal = (items = []) =>
    items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.estimated_unit_cost) || 0), 0);

  const paged = list.slice((page - 1) * rowsPerPage, page * rowsPerPage);

  return (
    <Layout title="Purchase Orders">

      {/* ── Create PO Drawer ── */}
      {createOpen && (
        <div className="overlay">
          <div className="drawer" style={{ width: '540px' }}>
            <div className="drawer-header">
              <span className="drawer-title">Create Purchase Order</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { clearDraft(); setCreateOpen(false); }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
            <form onSubmit={createPo} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">
                <div className="form-group">
                  <label className="form-label">Supplier *</label>
                  <select required value={form.supplierId} onChange={e => setForm(p => ({ ...p, supplierId: e.target.value }))} className="form-select">
                    <option value="">Select supplier</option>
                    {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <textarea value={form.notes} onChange={e => setForm(p => ({ ...p, notes: e.target.value }))} className="form-textarea" placeholder="Optional notes" rows={2} />
                </div>

                <div className="divider" />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ fontSize: '13px', fontWeight: '700', color: 'var(--text-1)' }}>Line Items</span>
                    <select className="form-select" value={sortDir} onChange={e => setSortDir(e.target.value)} style={{ height: 30, fontSize: 11, padding: '0 6px' }}>
                      <option value="asc">SKU: First to Last</option>
                      <option value="desc">SKU: Last to First</option>
                    </select>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm"
                    onClick={() => setForm(p => ({ ...p, items: [...p.items, { ...newItem }] }))}>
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
                    {item._stock && (
                      <div style={{ fontSize: '12px', color: 'var(--text-3)', marginBottom: '8px' }}>
                        Current stock: <strong style={{ color: 'var(--text-2)' }}>{item._stock}</strong>
                      </div>
                    )}
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                      <div className="form-group">
                        <label className="form-label">Qty{item._unit ? ` (${item._unit})` : ''} *</label>
                        <input required type="number" min="0.001" step="any" placeholder="0"
                          value={item.quantity} onChange={e => updateItem(idx, 'quantity', e.target.value)} className="form-input" />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Unit Cost (Rs.)</label>
                        <input type="number" min="0" step="0.01" placeholder="0.00"
                          value={item.estimatedUnitCost} onChange={e => updateItem(idx, 'estimatedUnitCost', e.target.value)} className="form-input" />
                      </div>
                    </div>
                    {item.quantity && item.estimatedUnitCost && (
                      <div style={{ fontSize: '12px', color: 'var(--accent)', fontWeight: '600', textAlign: 'right', marginTop: '4px' }}>
                        Line total: Rs. {(Number(item.quantity) * Number(item.estimatedUnitCost)).toFixed(2)}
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
                  {saving ? <><div className="spinner" />Creating…</> : 'Create PO'}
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
          <div className="drawer" style={{ width: '580px' }}>
            <div className="drawer-header">
              <span className="drawer-title mono">{detail?.purchaseOrder?.po_number || 'Loading…'}</span>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {detail?.purchaseOrder && (
                  <button className="btn btn-ghost btn-sm" disabled={printingPdf} onClick={onPrintPo} title="Download PDF">
                    {printingPdf ? <><div className="spinner" style={{ width: 12, height: 12, borderWidth: 2 }} /> PDF…</> : '↓ PDF'}
                  </button>
                )}
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { setDetailOpen(false); setPrintError(''); }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                  </svg>
                </button>
              </div>
            </div>
            {printError && (
              <div className="alert alert-error" style={{ margin: '8px 16px 0', fontSize: 13 }}>{printError}</div>
            )}
            <div style={{ flex: 1, overflow: 'auto' }}>
              {detailLoading ? (
                <div style={{ padding: '48px', textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
                  <div className="spinner" /> Loading…
                </div>
              ) : detail && (
                <>
                  {/* PO meta */}
                  <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>Supplier</div>
                        <div style={{ fontWeight: '600', color: 'var(--text-1)' }}>{detail.purchaseOrder.supplier_name}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>Status</div>
                        <span className={`badge ${STATUS_BADGE[detail.purchaseOrder.status] || 'badge-neutral'}`}>
                          {detail.purchaseOrder.status}
                        </span>
                      </div>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>Created</div>
                        <div style={{ color: 'var(--text-2)', fontSize: '13px' }}>{new Date(detail.purchaseOrder.created_at).toLocaleDateString('en-GB')}</div>
                      </div>
                      <div>
                        <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '3px' }}>Total Value</div>
                        <div style={{ fontWeight: '700', color: 'var(--accent)', fontSize: '15px' }}>
                          Rs. {poTotal(detail.items).toFixed(2)}
                        </div>
                      </div>
                    </div>
                    {detail.purchaseOrder.notes && (
                      <div style={{ fontSize: '13px', color: 'var(--text-2)', fontStyle: 'italic', padding: '8px 12px', background: 'var(--surface-2)', borderRadius: 'var(--r-sm)', borderLeft: '3px solid var(--accent)' }}>
                        {detail.purchaseOrder.notes}
                      </div>
                    )}
                    {/* Workflow actions */}
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      {detail.purchaseOrder.status === 'draft' && (
                        <button onClick={() => transition('submitted')} className="btn btn-secondary btn-sm">Submit for Approval</button>
                      )}
                      {detail.purchaseOrder.status === 'submitted' && (
                        <button onClick={() => transition('approved')} className="btn btn-primary btn-sm">Approve PO</button>
                      )}
                      {['draft', 'submitted'].includes(detail.purchaseOrder.status) && (
                        <button onClick={() => transition('cancelled')} className="btn btn-danger btn-sm">Cancel PO</button>
                      )}
                    </div>
                  </div>

                  {/* Line items */}
                  <div style={{ padding: '16px 24px' }}>
                    <div style={{ fontSize: '12px', fontWeight: '700', color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '12px' }}>
                      Line Items ({detail.items.length})
                    </div>
                    <div className="table-wrap">
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Product</th>
                            <th style={{ textAlign: 'right' }}>Qty</th>
                            <th style={{ textAlign: 'right' }}>Unit Cost</th>
                            <th style={{ textAlign: 'right' }}>Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.items.map(i => (
                            <tr key={i.id}>
                              <td className="text-strong">{i.product_name}</td>
                              <td style={{ textAlign: 'right' }} className="mono">{fmtQty(i.quantity)}</td>
                              <td style={{ textAlign: 'right' }} className="mono">
                                {i.estimated_unit_cost != null ? `Rs. ${Number(i.estimated_unit_cost).toFixed(2)}` : <span className="text-muted">—</span>}
                              </td>
                              <td style={{ textAlign: 'right' }} className="mono">
                                {i.estimated_unit_cost != null
                                  ? `Rs. ${(Number(i.quantity) * Number(i.estimated_unit_cost)).toFixed(2)}`
                                  : <span className="text-muted">—</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr>
                            <td colSpan={3} style={{ textAlign: 'right', fontWeight: '700', color: 'var(--text-2)', fontSize: '13px' }}>Grand Total</td>
                            <td style={{ textAlign: 'right', fontWeight: '700', color: 'var(--accent)', fontSize: '14px' }} className="mono">
                              Rs. {poTotal(detail.items).toFixed(2)}
                            </td>
                          </tr>
                        </tfoot>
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
          <h2>Purchase Orders</h2>
          <p>Create and manage procurement orders</p>
        </div>
        <div className="page-header-actions">
          <button onClick={openCreate} className="btn btn-primary">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            New PO
          </button>
        </div>
      </div>

      {/* ── Filter bar ── */}
      <div className="filter-bar">
        <select value={statusFilter} onChange={e => setStatus(e.target.value)} className="form-input" style={{ width: 'auto', minWidth: '150px' }}>
          {STATUS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span style={{ fontSize: '13px', color: 'var(--text-3)', marginLeft: '4px' }}>
          {listLoading ? 'Loading…' : `${list.length} order${list.length !== 1 ? 's' : ''}`}
        </span>
      </div>

      {/* ── Table ── */}
      {listLoading ? (
        <div style={{ padding: '48px', textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
          <div className="spinner" /> Loading orders…
        </div>
      ) : (
        <>
          {/* Desktop */}
          <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>PO Number</th>
                    <th>Supplier</th>
                    <th>Date</th>
                    <th style={{ textAlign: 'center' }}>Items</th>
                    <th style={{ textAlign: 'right' }}>Est. Total</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={7} className="table-empty">No purchase orders found</td></tr>
                  ) : paged.map(po => (
                    <tr key={po.id}>
                      <td className="mono text-strong">{po.po_number}</td>
                      <td>{po.supplier_name}</td>
                      <td className="mono">{new Date(po.created_at).toLocaleDateString('en-GB')}</td>
                      <td style={{ textAlign: 'center' }}>
                        <span className="badge badge-neutral">{po.item_count ?? '—'}</span>
                      </td>
                      <td style={{ textAlign: 'right' }} className="mono">
                        {po.total_value != null ? `Rs. ${Number(po.total_value).toFixed(2)}` : <span className="text-muted">—</span>}
                      </td>
                      <td>
                        <span className={`badge ${STATUS_BADGE[po.status] || 'badge-neutral'}`}>{po.status}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '4px' }}>
                          <button onClick={() => openDetail(po.id)} className="btn btn-ghost btn-icon btn-sm" title="View details">
                            <IconView />
                          </button>
                          {['draft', 'cancelled'].includes(po.status) && (
                            <button onClick={() => onDelete(po.id, po.po_number, po.status)} className="btn btn-ghost btn-icon btn-sm" title="Delete" style={{ color: 'var(--danger,#ef4444)' }}>
                              <IconDelete />
                            </button>
                          )}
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
              <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: '32px' }}>No purchase orders found</div>
            ) : (
              <div className="supplier-cards">
                {paged.map(po => (
                  <div key={po.id} className="supplier-card" onClick={() => openDetail(po.id)} style={{ cursor: 'pointer' }}>
                    <div className="supplier-card-header">
                      <span className="supplier-card-name mono">{po.po_number}</span>
                      <span className={`badge ${STATUS_BADGE[po.status] || 'badge-neutral'}`}>{po.status}</span>
                    </div>
                    <div className="supplier-card-row"><span className="label">Supplier</span><span>{po.supplier_name}</span></div>
                    <div className="supplier-card-row"><span className="label">Date</span><span className="mono">{new Date(po.created_at).toLocaleDateString('en-GB')}</span></div>
                    {po.total_value != null && (
                      <div className="supplier-card-row"><span className="label">Est. Total</span><span className="mono" style={{ color: 'var(--accent)', fontWeight: '600' }}>Rs. {Number(po.total_value).toFixed(2)}</span></div>
                    )}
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
