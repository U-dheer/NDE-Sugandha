import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { openingStockDocApi } from '../services/day4';
import { productsApi } from '../services/day3';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import CompanyLogo from '../components/CompanyLogo';
import { fmtQty } from '../utils';

const emptyLineItem = { productId: '', productName: '', productSku: '', batchNo: '', qtyAvailable: '', costPrice: '', expiryDate: '' };
const emptyBulkForm = { storeType: 'raw_material', notes: '', jobNo: '' };

const STATUS_LABEL = {
  draft: 'Draft',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  cancelled: 'Cancelled',
};

function skuNum(sku) {
  const n = parseInt((sku || '').replace(/[^0-9]/g, ''), 10);
  return isNaN(n) ? Infinity : n;
}

export default function OpeningStockDocumentPage() {
  const { branding } = useBranding();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const location = useLocation();
  const routeParams = useParams();
  const isNew = /\/opening-stock\/new$/.test(location.pathname);
  const docId = isNew ? null : Number(routeParams.id);

  const [loadingDoc, setLoadingDoc] = useState(!isNew);
  const [status, setStatus] = useState('draft');
  const [bulkForm, setBulkForm] = useState(emptyBulkForm);
  const [lineItem, setLineItem] = useState(emptyLineItem);
  const [stagedItems, setStagedItems] = useState([]);
  const [saving, setSaving] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedCount, setSavedCount] = useState(null); // null = not yet saved this session
  const [lineError, setLineError] = useState('');
  const [products, setProducts] = useState([]);
  const [productSearch, setProductSearch] = useState('');
  const [showDrop, setShowDrop] = useState(false);
  const [sortDir, setSortDir] = useState('asc');
  const [editingIdx, setEditingIdx] = useState(null);
  const [editForm, setEditForm] = useState({});
  const dropRef = useRef(null);

  const linesLocked = status === 'pending_approval' || status === 'approved' || status === 'cancelled';

  const canApproveOpenStock = user?.role === 'admin'
    || (user?.permissions || []).includes('opening_stock.approve');

  useEffect(() => {
    productsApi.list({ isActive: 'true' }).then(r => setProducts(r.data.products || []));
  }, []);

  useEffect(() => {
    const h = e => { if (dropRef.current && !dropRef.current.contains(e.target)) setShowDrop(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  useEffect(() => {
    if (isNew || !docId) return;
    (async () => {
      setLoadingDoc(true);
      try {
        const res = await openingStockDocApi.get(docId);
        const d = res.data.document;
        setStatus(d.status);
        setBulkForm({
          storeType: d.store_type,
          notes: d.notes || '',
          jobNo: d.job_no || '',
        });
        const items = (res.data.items || []).map(it => ({
          productId: String(it.product_id),
          productName: it.product_name,
          productSku: it.product_sku,
          batchNo: it.batch_no || '',
          qtyAvailable: String(it.qty_available),
          costPrice: String(it.cost_price),
          expiryDate: it.expiry_date ? String(it.expiry_date).slice(0, 10) : '',
        }));
        setStagedItems(items);
        setSavedCount(items.length);
      } catch (e) {
        toast(e.response?.data?.message || 'Failed to load document', 'error');
        navigate('/opening-stock');
      } finally {
        setLoadingDoc(false);
      }
    })();
  }, [docId, isNew, navigate, toast]);

  const dropProducts = [...products]
    .sort((a, b) => { const d = skuNum(a.sku) - skuNum(b.sku); return sortDir === 'desc' ? -d : d; })
    .filter(p => p.name.toLowerCase().includes(productSearch.toLowerCase()) || p.sku.toLowerCase().includes(productSearch.toLowerCase()))
    .slice(0, 8);

  const selectProduct = p => {
    setLineItem(li => ({ ...li, productId: p.id, productName: p.name, productSku: p.sku }));
    setProductSearch(p.name);
    setShowDrop(false);
    setLineError('');
  };

  const setBf = (k, v) => setBulkForm(f => ({ ...f, [k]: v }));
  const setLi = (k, v) => setLineItem(li => ({ ...li, [k]: v }));

  const addToList = () => {
    if (linesLocked) return;
    if (!lineItem.productId) { setLineError('Select a product first'); return; }
    if (!lineItem.qtyAvailable || Number(lineItem.qtyAvailable) <= 0) { setLineError('Qty must be greater than 0'); return; }
    if (lineItem.costPrice === '' || Number(lineItem.costPrice) < 0) { setLineError('Enter a valid cost price'); return; }
    if (stagedItems.some(i => i.productId === lineItem.productId)) { setLineError('Product already in list — remove it first to re-add'); return; }
    setStagedItems(prev => [{ ...lineItem }, ...prev]);
    setLineItem(emptyLineItem);
    setProductSearch('');
    setLineError('');
  };

  const removeStaged = idx => {
    if (linesLocked) return;
    setStagedItems(prev => prev.filter((_, i) => i !== idx));
  };

  const startEdit = (idx) => {
    const item = stagedItems[idx];
    setEditingIdx(idx);
    setEditForm({
      qtyAvailable: item.qtyAvailable,
      costPrice: item.costPrice,
      batchNo: item.batchNo,
      expiryDate: item.expiryDate,
    });
  };

  const saveEdit = (idx) => {
    if (!editForm.qtyAvailable || Number(editForm.qtyAvailable) <= 0) return;
    if (editForm.costPrice === '' || Number(editForm.costPrice) < 0) return;
    setStagedItems(prev => prev.map((item, i) =>
      i === idx ? { ...item, ...editForm } : item
    ));
    setEditingIdx(null);
    setEditForm({});
  };

  const cancelEdit = () => { setEditingIdx(null); setEditForm({}); };

  const itemsPayload = () => stagedItems.map(i => ({
    productId: Number(i.productId),
    batchNo: i.batchNo?.trim() || null,
    qtyAvailable: Number(i.qtyAvailable),
    costPrice: Number(i.costPrice),
    expiryDate: i.expiryDate || null,
  }));

  const saveDraft = async () => {
    setSaving(true); setSaveError('');
    try {
      const body = {
        storeType: bulkForm.storeType,
        notes: bulkForm.notes || null,
        jobNo: bulkForm.jobNo || null,
        items: itemsPayload(),
      };
      if (isNew) {
        const res = await openingStockDocApi.create(body);
        toast('Draft saved', 'success');
        navigate(`/opening-stock/${res.data.document.id}`, { replace: true });
        setStatus('draft');
        setSavedCount(body.items.length);
        return;
      }
      const res = await openingStockDocApi.update(docId, body);
      setStatus(res.data.document.status);
      setSavedCount(body.items.length);
      toast('Draft saved', 'success');
    } catch (e) {
      setSaveError(e.response?.data?.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const submitForApproval = async () => {
    if (!docId) { setSaveError('Save the draft first before submitting.'); return; }
    if (stagedItems.length === 0) { setSaveError('Add at least one product before submitting.'); return; }

    const ok = await confirm({
      title: 'Submit for approval?',
      message: 'Your current items will be saved and locked. You will not be able to edit them until the document is cancelled or approved.',
      confirmLabel: 'Submit',
      variant: 'warning',
    });
    if (!ok) return;

    setActionLoading(true); setSaveError('');
    try {
      // Always save current items first — submit only changes status, it does not save items
      await openingStockDocApi.update(docId, {
        storeType: bulkForm.storeType,
        notes: bulkForm.notes || null,
        jobNo: bulkForm.jobNo || null,
        items: itemsPayload(),
      });
      const res = await openingStockDocApi.submit(docId);
      setStatus(res.data.document.status);
      toast('Submitted for approval', 'success');
    } catch (e) {
      setSaveError(e.response?.data?.message || 'Submit failed');
    } finally {
      setActionLoading(false);
    }
  };

  const approveDoc = async () => {
    if (!docId) return;
    const ok = await confirm({
      title: 'Approve opening stock?',
      message: 'This will create stock batches immediately.',
      confirmLabel: 'Approve',
      variant: 'primary',
    });
    if (!ok) return;
    setActionLoading(true); setSaveError('');
    try {
      await openingStockDocApi.approve(docId);
      setStatus('approved');
      toast('Approved — stock batches created', 'success');
    } catch (e) {
      setSaveError(e.response?.data?.message || 'Approve failed');
    } finally {
      setActionLoading(false);
    }
  };

  const cancelDoc = async () => {
    if (!docId) return;
    const ok = await confirm({
      title: status === 'draft' ? 'Cancel this draft?' : 'Reject this request?',
      message: 'The document will be marked cancelled.',
      confirmLabel: 'Cancel document',
    });
    if (!ok) return;
    setActionLoading(true); setSaveError('');
    try {
      const res = await openingStockDocApi.cancel(docId);
      setStatus(res.data.document.status);
      toast('Document cancelled', 'success');
    } catch (e) {
      setSaveError(e.response?.data?.message || 'Cancel failed');
    } finally {
      setActionLoading(false);
    }
  };

  if (loadingDoc) {
    return (
      <Layout title="Opening Stock">
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}><div className="spinner" style={{ margin: '0 auto' }} /> Loading…</div>
      </Layout>
    );
  }

  return (
    <Layout title={isNew ? 'New opening stock' : `Opening stock #${docId}`}>
      <div style={{ marginBottom: 16 }}>
        <Link to="/opening-stock" className="btn btn-ghost btn-sm">← Back to list</Link>
        {!isNew && (status === 'pending_approval' || status === 'approved') && (
          <Link to={`/opening-stock/${docId}/print`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm" style={{ marginLeft: 8 }}>Print view</Link>
        )}
      </div>

      <div style={{
        background: 'var(--bg-elevated)', border: '1px solid var(--border)',
        borderRadius: 16, maxWidth: 900, margin: '0 auto', overflow: 'hidden', boxShadow: 'var(--shadow-lg)',
      }}>
        <div style={{
          background: 'linear-gradient(135deg, #0f2744 0%, #1e4d8c 100%)',
          padding: '18px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <CompanyLogo size={40} />
            <div>
            <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11, letterSpacing: 2, textTransform: 'uppercase', marginBottom: 3 }}>{branding.tagline || branding.legalName}</div>
            <div style={{ color: '#fff', fontWeight: 800, fontSize: 17 }}>Opening Stock</div>
            {!isNew && (
              <div style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 6 }}>Status: {STATUS_LABEL[status] || status}</div>
            )}
            </div>
          </div>
        </div>

        <div style={{ padding: '20px 24px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 20 }}>
            <div style={{ background: 'var(--bg-base)', border: '1px solid var(--border)', borderRadius: 12, padding: '16px 18px' }}>
              <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12, color: 'var(--text-2)', textTransform: 'uppercase', letterSpacing: 0.5 }}>Store Type *</div>
              <div style={{ display: 'flex', gap: 10 }}>
                {[
                  { value: 'raw_material', label: 'Raw Material', color: '#0f2744' },
                  { value: 'finished_goods', label: 'Finished Goods', color: '#16a34a' },
                ].map(({ value, label, color }) => (
                  <button key={value} type="button" disabled={linesLocked} onClick={() => setBf('storeType', value)}
                    style={{
                      flex: 1, padding: '10px 12px', borderRadius: 10, border: `2px solid ${bulkForm.storeType === value ? color : 'var(--border)'}`,
                      background: bulkForm.storeType === value ? `${color}18` : 'var(--bg-elevated)',
                      color: bulkForm.storeType === value ? color : 'var(--text-2)',
                      fontWeight: bulkForm.storeType === value ? 800 : 500,
                      fontSize: 13, cursor: linesLocked ? 'not-allowed' : 'pointer', opacity: linesLocked ? 0.6 : 1,
                    }}>
                    {label}
                  </button>
                ))}
              </div>
              <div style={{ marginTop: 10, fontSize: 11, color: 'var(--text-3)', lineHeight: 1.5 }}>
                Marketing stock is added only via STN (Stock Transfer).
              </div>
            </div>

            <div style={{ background: 'var(--bg-base)', border: '1px solid var(--border)', borderRadius: 12, padding: '16px 18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <div style={{ fontSize: 12 }}>
                  <span style={{ color: 'var(--text-3)' }}>By: </span>
                  <strong>{user?.fullName || user?.full_name || user?.username || '—'}</strong>
                </div>
                <div style={{ fontSize: 12 }}>
                  <span style={{ color: 'var(--text-3)' }}>Date: </span>
                  <strong>{new Date().toLocaleDateString('en-GB')}</strong>
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 10 }}>
                <label className="form-label">Notes</label>
                <input className="form-input" disabled={linesLocked} placeholder="e.g. Opening stock entry Jan 2026" value={bulkForm.notes} onChange={e => setBf('notes', e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">OS / Job no.</label>
                <input className="form-input" disabled={linesLocked} placeholder="e.g. JOB-001" value={bulkForm.jobNo} onChange={e => setBf('jobNo', e.target.value)} />
              </div>
            </div>
          </div>

          <div style={{ background: 'var(--bg-base)', border: '1.5px dashed var(--border)', borderRadius: 12, padding: '16px 18px', marginBottom: 20, opacity: linesLocked ? 0.65 : 1 }}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 14, color: 'var(--text-2)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Add Product to List
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10, marginBottom: 10 }}>
              <div className="form-group" ref={dropRef} style={{ position: 'relative', marginBottom: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <label className="form-label" style={{ marginBottom: 0 }}>Product *</label>
                  <select className="form-select" value={sortDir} disabled={linesLocked} onChange={e => setSortDir(e.target.value)} style={{ height: 26, fontSize: 10, padding: '0 4px', width: 'auto' }}>
                    <option value="asc">SKU: First to Last</option>
                    <option value="desc">SKU: Last to First</option>
                  </select>
                </div>
                <input className="form-input" disabled={linesLocked} placeholder="Search by name or SKU…" value={productSearch} autoComplete="off"
                  onChange={e => { setProductSearch(e.target.value); setShowDrop(true); setLi('productId', ''); setLi('productName', ''); setLi('productSku', ''); }}
                  onFocus={() => !linesLocked && setShowDrop(true)} />
                {lineItem.productId && <div style={{ fontSize: 11, color: 'var(--success)', marginTop: 3 }}>✓ {lineItem.productName}</div>}
                {showDrop && !linesLocked && dropProducts.length > 0 && (
                  <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 300, background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 'var(--r-md)', boxShadow: 'var(--shadow-md)', maxHeight: 200, overflowY: 'auto', marginTop: 2 }}>
                    {dropProducts.map(p => (
                      <div key={p.id} onMouseDown={() => selectProduct(p)}
                        style={{ padding: '7px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--border)' }}
                        onMouseEnter={e => { e.currentTarget.style.background = 'var(--bg-hover)'; }}
                        onMouseLeave={e => { e.currentTarget.style.background = ''; }}>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>{p.name}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{p.sku} · {p.unit}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Qty *</label>
                <input type="number" min="0.001" step="0.001" disabled={linesLocked} className="form-input" placeholder="0" value={lineItem.qtyAvailable} onChange={e => setLi('qtyAvailable', e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Cost Price *</label>
                <input type="number" min="0" step="0.01" disabled={linesLocked} className="form-input" placeholder="0.00" value={lineItem.costPrice} onChange={e => setLi('costPrice', e.target.value)} />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 10, alignItems: 'flex-end' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Batch No <span style={{ color: 'var(--text-3)', fontWeight: 400 }}>(optional)</span></label>
                <input className="form-input" disabled={linesLocked} placeholder="Auto-generated if blank" value={lineItem.batchNo} onChange={e => setLi('batchNo', e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Expiry Date <span style={{ color: 'var(--text-3)', fontWeight: 400 }}>(optional)</span></label>
                <input type="date" className="form-input" disabled={linesLocked} value={lineItem.expiryDate} onChange={e => setLi('expiryDate', e.target.value)} />
              </div>
              <button type="button" disabled={linesLocked} onClick={addToList}
                style={{
                  padding: '9px 20px', borderRadius: 8, border: 'none', cursor: linesLocked ? 'not-allowed' : 'pointer',
                  background: linesLocked ? 'var(--border)' : '#16a34a', color: '#fff', fontWeight: 700, fontSize: 13,
                  display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
                }}>
                + Add to List
              </button>
            </div>
            {lineError && (
              <div style={{ marginTop: 8, fontSize: 12, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 6 }}>{lineError}</div>
            )}
          </div>

          <div>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10, color: 'var(--text-2)', textTransform: 'uppercase', letterSpacing: 0.5, display: 'flex', alignItems: 'center', gap: 8 }}>
              Line items
              {stagedItems.length > 0 && (
                <span style={{ background: '#1e4d8c', color: '#fff', fontSize: 11, fontWeight: 800, padding: '1px 8px', borderRadius: 20 }}>{stagedItems.length}</span>
              )}
              {!linesLocked && savedCount !== null && stagedItems.length !== savedCount && (
                <span style={{ background: '#fef3c7', color: '#92400e', fontSize: 11, fontWeight: 700, padding: '1px 8px', borderRadius: 20, border: '1px solid #fcd34d' }}>
                  Unsaved changes
                </span>
              )}
            </div>

            {stagedItems.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '28px 0', color: 'var(--text-3)', fontSize: 13, border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg-base)' }}>
                No products added yet.
              </div>
            ) : (
              <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-base)' }}>
                      <th style={mthStyle}>#</th>
                      <th style={mthStyle}>Product</th>
                      <th style={mthStyle}>SKU</th>
                      <th style={{ ...mthStyle, textAlign: 'right' }}>Qty</th>
                      <th style={{ ...mthStyle, textAlign: 'right' }}>Cost Price</th>
                      <th style={mthStyle}>Batch No</th>
                      <th style={mthStyle}>Expiry</th>
                      {!linesLocked && <th style={{ ...mthStyle, width: 40 }} />}
                    </tr>
                  </thead>
                  <tbody>
                    {stagedItems.map((item, idx) => {
                      const isEditing = editingIdx === idx;
                      return (
                        <tr key={idx} style={{ background: isEditing ? 'var(--accent-soft, #eff6ff)' : idx % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)', borderTop: '1px solid var(--border)' }}>
                          <td style={{ padding: '8px 10px', color: 'var(--text-3)', fontSize: 11 }}>{idx + 1}</td>
                          <td style={{ padding: '8px 10px', fontWeight: 600 }}>{item.productName}</td>
                          <td style={{ padding: '8px 10px', fontFamily: 'monospace', fontSize: 11, color: 'var(--text-3)' }}>{item.productSku}</td>

                          {/* Qty */}
                          <td style={{ padding: '6px 10px', textAlign: 'right' }}>
                            {isEditing ? (
                              <input type="number" min="0.001" step="0.001" value={editForm.qtyAvailable}
                                onChange={e => setEditForm(f => ({ ...f, qtyAvailable: e.target.value }))}
                                style={{ width: 72, padding: '3px 6px', borderRadius: 6, border: '1.5px solid var(--accent, #1e4d8c)', fontSize: 12, textAlign: 'right' }} />
                            ) : (
                              <span style={{ fontWeight: 700, color: '#16a34a' }}>{fmtQty(Number(item.qtyAvailable))}</span>
                            )}
                          </td>

                          {/* Cost Price */}
                          <td style={{ padding: '6px 10px', textAlign: 'right' }}>
                            {isEditing ? (
                              <input type="number" min="0" step="0.01" value={editForm.costPrice}
                                onChange={e => setEditForm(f => ({ ...f, costPrice: e.target.value }))}
                                style={{ width: 80, padding: '3px 6px', borderRadius: 6, border: '1.5px solid var(--accent, #1e4d8c)', fontSize: 12, textAlign: 'right' }} />
                            ) : (
                              <span>Rs. {Number(item.costPrice).toFixed(2)}</span>
                            )}
                          </td>

                          {/* Batch No */}
                          <td style={{ padding: '6px 10px', fontSize: 11, color: 'var(--text-3)', fontFamily: 'monospace' }}>
                            {isEditing ? (
                              <input value={editForm.batchNo} placeholder="Auto"
                                onChange={e => setEditForm(f => ({ ...f, batchNo: e.target.value }))}
                                style={{ width: 90, padding: '3px 6px', borderRadius: 6, border: '1.5px solid var(--accent, #1e4d8c)', fontSize: 12 }} />
                            ) : (
                              item.batchNo || <span style={{ color: 'var(--text-4,#ccc)' }}>Auto</span>
                            )}
                          </td>

                          {/* Expiry */}
                          <td style={{ padding: '6px 10px', fontSize: 11, color: 'var(--text-3)' }}>
                            {isEditing ? (
                              <input type="date" value={editForm.expiryDate}
                                onChange={e => setEditForm(f => ({ ...f, expiryDate: e.target.value }))}
                                style={{ padding: '3px 6px', borderRadius: 6, border: '1.5px solid var(--accent, #1e4d8c)', fontSize: 12 }} />
                            ) : (
                              item.expiryDate || '—'
                            )}
                          </td>

                          {/* Actions */}
                          {!linesLocked && (
                            <td style={{ padding: '6px 6px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                              {isEditing ? (
                                <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
                                  <button type="button" onClick={() => saveEdit(idx)}
                                    style={{ background: '#16a34a', border: 'none', borderRadius: 5, cursor: 'pointer', color: '#fff', padding: '3px 8px', fontSize: 11, fontWeight: 700 }}
                                    title="Save changes">✓</button>
                                  <button type="button" onClick={cancelEdit}
                                    style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 5, cursor: 'pointer', color: 'var(--text-2)', padding: '3px 8px', fontSize: 11 }}
                                    title="Cancel edit">✕</button>
                                </div>
                              ) : (
                                <div style={{ display: 'flex', gap: 4, justifyContent: 'center' }}>
                                  <button type="button" onClick={() => startEdit(idx)}
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#1e4d8c', opacity: 0.8, padding: 4 }}
                                    title="Edit line" aria-label="Edit line">
                                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                                  </button>
                                  <button type="button" onClick={() => removeStaged(idx)}
                                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', opacity: 0.7, padding: 4 }}
                                    title="Remove line" aria-label="Remove line">
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
                                  </button>
                                </div>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {saveError && (
            <div className="alert alert-error" style={{ marginTop: 14 }}>{saveError}</div>
          )}

          {status === 'pending_approval' && (
            <div className="alert alert-warning" style={{ marginTop: 14 }}>
              This document is waiting for approval. Line items cannot be changed. Use Approve to post stock, or Cancel to reject.
            </div>
          )}
        </div>

        <div style={{
          padding: '14px 24px', borderTop: '1px solid var(--border)',
          display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', background: 'var(--bg-base)',
        }}>
          {status === 'draft' && (
            <>
              <button type="button" className="btn btn-primary" disabled={saving} onClick={saveDraft}>
                {saving ? 'Saving…' : 'Save draft'}
              </button>
              <button type="button" className="btn btn-secondary" disabled={actionLoading || !docId || stagedItems.length === 0} onClick={submitForApproval}>
                Submit for approval
              </button>
              {!isNew && (
                <button type="button" className="btn btn-ghost" disabled={actionLoading} onClick={cancelDoc}>Cancel document</button>
              )}
            </>
          )}
          {status === 'pending_approval' && canApproveOpenStock && (
            <>
              <button type="button" className="btn btn-primary" disabled={actionLoading} onClick={approveDoc}>Approve</button>
              <button type="button" className="btn btn-danger" disabled={actionLoading} onClick={cancelDoc}>Cancel</button>
            </>
          )}
          {status === 'pending_approval' && !canApproveOpenStock && (
            <Link to="/opening-stock" className="btn btn-ghost">Back to list</Link>
          )}
          {(status === 'approved' || status === 'cancelled') && (
            <Link to="/opening-stock" className="btn btn-ghost">Back to list</Link>
          )}
        </div>
      </div>
    </Layout>
  );
}

const mthStyle = {
  padding: '8px 10px',
  textAlign: 'left',
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.4,
  color: 'var(--text-3)',
  borderBottom: '1px solid var(--border)',
};
