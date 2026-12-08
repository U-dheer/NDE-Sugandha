import { useEffect, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import Layout from '../components/Layout';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import TablePagination from '../components/TablePagination';
import { productsApi, productCategoriesApi } from '../services/day3';
import { customerCategoryApi } from '../services/day6';
import { useFormDraft } from '../utils';

const emptyForm = {
  name: '', sku: '', barcode: '',
  productCost: '', retailPrice: '', wholesalePrice: '', discount: '',
  stock: '', lowStockAlert: '', reorderLevel: '',
  category: '', unit: '', units: '',
  brandCode: '', supplierCode: '',
  manufactureDate: '', expiryDate: '', slowMovementFlagDate: '',
  image: '', isFinishedGood: false,
};

const UNITS_OF_MEASUREMENT = ['kg', 'g', 'L', 'ml', 'pcs', 'box', 'pack', 'bottle', 'bag', 'dozen'];

function generateBarcode(sku) {
  const digits = (sku.replace(/\D/g, '') + Date.now().toString()).slice(0, 11).padStart(11, '0');
  let sum = 0;
  for (let i = 0; i < 11; i++) sum += parseInt(digits[i]) * (i % 2 === 0 ? 1 : 3);
  const check = (10 - (sum % 10)) % 10;
  return digits + check;
}

function generateSKU() {
  return 'PRD' + Date.now().toString().slice(-6);
}

const IconEdit = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
  </svg>
);
const IconActivate = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
    <polyline points="22 4 12 14.01 9 11.01"/>
  </svg>
);
const IconDeactivate = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/>
  </svg>
);
const IconDelete = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
    <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
  </svg>
);

const SectionLabel = ({ children }) => (
  <div style={{ fontSize: '12px', fontWeight: '700', color: 'var(--accent)', letterSpacing: '0.07em', textTransform: 'uppercase', marginTop: '18px', marginBottom: '10px', paddingBottom: '6px', borderBottom: '1px solid var(--border)' }}>
    {children}
  </div>
);

const Row2 = ({ children }) => (
  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>{children}</div>
);

const Row3 = ({ children }) => (
  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>{children}</div>
);

export default function Products() {
  const confirm = useConfirm();
  const toast   = useToast();
  const [products, setProducts]           = useState([]);
  const [categories, setCategories]       = useState([]);
  const [customerCategories, setCustomerCategories] = useState([]);
  const [billingPrices, setBillingPrices] = useState({});
  const [freeIssues, setFreeIssues]       = useState({}); // { [categoryId]: { tier1Qty, tier1Free, tier2Qty, tier2Free } }
  const [query, setQuery]                 = useState('');
  const [statusFilter, setStatus]         = useState('active');
  const [sortDir, setSortDir]             = useState('asc');
  const [page, setPage]                   = useState(1);
  const [rowsPerPage, setRowsPerPage]     = useState(8);
  const [loading, setLoading]             = useState(false);
  const [error, setError]                 = useState('');
  const [saveError, setSaveError]         = useState('');
  const [cForm, setCForm, clearCForm]     = useFormDraft('product-create', emptyForm);
  const [eForm, setEForm]                 = useState(emptyForm);
  const [editId, setEditId]               = useState(null);
  const form    = editId ? eForm : cForm;
  const setForm = editId ? setEForm : setCForm;
  const [drawerOpen, setDrawerOpen]       = useState(false);
  const [saving, setSaving]               = useState(false);
  const imageInputRef                     = useRef(null);

  const load = async (resetPage = false) => {
    if (resetPage) setPage(1);
    setLoading(true);
    setError('');
    try {
      const params = { search: query, sortDir };
      if (statusFilter !== 'all') params.isActive = statusFilter === 'active' ? 'true' : 'false';
      const res = await productsApi.list(params);
      setProducts(res.data.products || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load products');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    productCategoriesApi.list().then(r => setCategories(r.data.categories || []));
    customerCategoryApi.list().then(r => setCustomerCategories(r.data.categories || []));
  }, [statusFilter, sortDir]);

  const openCreate = () => {
    setEditId(null);
    if (!cForm.name) setCForm(f => ({ ...f, sku: f.sku || generateSKU() }));
    setSaveError('');
    setDrawerOpen(true);
  };

  const openEdit = async (p) => {
    setEditId(p.id);
    setEForm({
      name:                 p.name || '',
      sku:                  p.sku || '',
      barcode:              p.barcode || '',
      productCost:          p.product_cost ?? '',
      retailPrice:          p.retail_price ?? '',
      wholesalePrice:       p.wholesale_price ?? '',
      discount:             p.discount ?? '',
      stock:                p.stock ?? '',
      lowStockAlert:        p.low_stock_alert ?? '',
      reorderLevel:         p.reorder_level ?? '',
      category:             p.category || '',
      unit:                 p.unit || '',
      units:                p.units || '',
      brandCode:            p.brand_code || '',
      supplierCode:         p.supplier_code || '',
      manufactureDate:      p.manufacture_date ? p.manufacture_date.slice(0, 10) : '',
      expiryDate:           p.expiry_date ? p.expiry_date.slice(0, 10) : '',
      slowMovementFlagDate: p.slow_movement_flag_date ? p.slow_movement_flag_date.slice(0, 10) : '',
      image:                p.image || '',
      isFinishedGood:       p.is_finished_good || false,
    });
    setBillingPrices({});
    setFreeIssues({});
    setSaveError('');
    setDrawerOpen(true);
    try {
      const [pricesRes, fiRes] = await Promise.all([
        productsApi.getPrices(p.id),
        productsApi.getFreeIssues(p.id),
      ]);
      const priceMap = {};
      (pricesRes.data.prices || []).forEach(row => { priceMap[row.category_id] = row.billing_price; });
      setBillingPrices(priceMap);
      const fiMap = {};
      (fiRes.data.freeIssues || []).forEach(row => {
        fiMap[row.category_id] = {
          tier1Qty:  row.tier1_qty  ?? '',
          tier1Free: row.tier1_free ?? '',
          tier2Qty:  row.tier2_qty  ?? '',
          tier2Free: row.tier2_free ?? '',
        };
      });
      setFreeIssues(fiMap);
    } catch { /* ignore */ }
  };

  const closeDrawer = () => { setDrawerOpen(false); setSaveError(''); setBillingPrices({}); setFreeIssues({}); };

  const set = (field, value) => setForm(p => ({ ...p, [field]: value }));

  const onImageChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => set('image', ev.target.result);
    reader.readAsDataURL(file);
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaveError('');
    try {
      const payload = {
        ...form,
        productCost:   form.productCost   !== '' ? Number(form.productCost)   : null,
        retailPrice:   form.retailPrice   !== '' ? Number(form.retailPrice)   : null,
        wholesalePrice: form.wholesalePrice !== '' ? Number(form.wholesalePrice) : null,
        discount:      form.discount      !== '' ? Number(form.discount)      : 0,
        stock:         form.stock         !== '' ? Number(form.stock)         : 0,
        lowStockAlert: form.lowStockAlert !== '' ? Number(form.lowStockAlert) : 0,
        reorderLevel:  form.reorderLevel  !== '' ? Number(form.reorderLevel)  : 0,
        manufactureDate:      form.manufactureDate      || null,
        expiryDate:           form.expiryDate           || null,
        slowMovementFlagDate: form.slowMovementFlagDate || null,
        image:         form.image || null,
      };
      let savedId = editId;
      if (editId) {
        await productsApi.update(editId, payload);
        toast('Product updated', 'success');
      } else {
        const res = await productsApi.create(payload);
        savedId = res.data.product.id;
        toast('Product created successfully', 'success');
        clearCForm();
      }
      // Save billing prices separately — failure here does not block the product save
      const priceRows = Object.entries(billingPrices)
        .filter(([, v]) => v !== '' && v !== null && v !== undefined)
        .map(([categoryId, billingPrice]) => ({ categoryId: Number(categoryId), billingPrice: Number(billingPrice) || 0 }));
      if (priceRows.length > 0 && savedId) {
        try {
          await productsApi.updatePrices(savedId, priceRows);
        } catch {
          toast('Product saved but billing prices could not be saved — try editing the product again', 'warning');
        }
      }
      // Save free issues (all active categories, even if empty — backend deletes empty rows)
      const fiRows = customerCategories.filter(c => c.is_active).map(cat => ({
        categoryId: cat.id,
        tier1Qty:  freeIssues[cat.id]?.tier1Qty  ?? '',
        tier1Free: freeIssues[cat.id]?.tier1Free ?? '',
        tier2Qty:  freeIssues[cat.id]?.tier2Qty  ?? '',
        tier2Free: freeIssues[cat.id]?.tier2Free ?? '',
      }));
      if (savedId) {
        try {
          await productsApi.updateFreeIssues(savedId, fiRows);
        } catch {
          toast('Product saved but free issues could not be saved — try editing the product again', 'warning');
        }
      }
      closeDrawer();
      await load();
    } catch (err) {
      setSaveError(err.response?.data?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const onToggleStatus = async (p) => {
    const action = p.is_active ? 'Deactivate' : 'Activate';
    const ok = await confirm({
      title:        `${action} Product`,
      message:      `"${p.name}" will be marked ${p.is_active ? 'inactive' : 'active'}.`,
      confirmLabel: action,
      variant:      p.is_active ? 'danger' : 'default',
    });
    if (!ok) return;
    try {
      if (p.is_active) {
        await productsApi.deactivate(p.id);
        toast(`"${p.name}" deactivated`, 'warning');
      } else {
        await productsApi.reactivate(p.id);
        toast(`"${p.name}" activated`, 'success');
      }
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Status change failed');
    }
  };

  const onDelete = async (id, name) => {
    const ok = await confirm({
      title:        'Delete Product',
      message:      `"${name}" will be permanently deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      variant:      'danger',
    });
    if (!ok) return;
    try {
      await productsApi.delete(id);
      toast('Product deleted', 'success');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Delete failed');
    }
  };

  const exportLabel = statusFilter === 'active' ? 'Active' : statusFilter === 'inactive' ? 'Inactive' : 'All';

  const exportToExcel = () => {
    const rows = products.map(p => ({
      'Product Name': p.name,
      'SKU': p.sku,
      'Barcode': p.barcode || '',
      'Category': p.category || '',
      'Retail Price (Rs.)': p.retail_price != null ? Number(p.retail_price) : '',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 30 }, { wch: 12 }, { wch: 18 }, { wch: 16 }, { wch: 18 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Products');
    XLSX.writeFile(wb, `products_${exportLabel.toLowerCase()}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const exportToPdf = () => {
    const date = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const rows = products.map((p, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${p.name.replace(/</g, '&lt;')}</td>
        <td class="mono">${p.sku}</td>
        <td class="mono">${p.barcode || '—'}</td>
        <td>${(p.category || '—').replace(/</g, '&lt;')}</td>
        <td class="right">Rs. ${p.retail_price != null ? Number(p.retail_price).toFixed(2) : '—'}</td>
      </tr>`).join('');
    const win = window.open('', '_blank', 'width=960,height=760');
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"/>
      <title>Product List — ${exportLabel}</title>
      <style>
        *{margin:0;padding:0;box-sizing:border-box}
        body{font-family:Arial,sans-serif;font-size:11px;color:#111;padding:24px}
        h1{font-size:18px;font-weight:800;margin-bottom:2px}
        .sub{font-size:11px;color:#555;margin-bottom:16px}
        table{width:100%;border-collapse:collapse;border:1.5px solid #000}
        thead tr{background:#111;color:#fff}
        th{padding:7px 9px;font-size:10px;font-weight:700;text-transform:uppercase;text-align:left;border:none}
        th.right{text-align:right}
        tbody tr{border-bottom:1px solid #ddd}
        tbody tr:nth-child(even){background:#f7f7f7}
        td{padding:6px 9px;border-right:1px solid #e5e5e5}
        td:last-child{border-right:none}
        .mono{font-family:monospace;font-size:10.5px}
        .right{text-align:right}
        @media print{*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
      </style></head><body>
      <h1>NDE — Product List (${exportLabel})</h1>
      <div class="sub">Generated: ${date} &nbsp;·&nbsp; ${products.length} product${products.length !== 1 ? 's' : ''}</div>
      <table>
        <thead><tr>
          <th>#</th><th>Product Name</th><th>SKU</th><th>Barcode</th><th>Category</th><th class="right">Retail Price</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
      </body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); win.close(); }, 400);
  };

  return (
    <Layout title="Products">
      {/* Drawer */}
      {drawerOpen && (
        <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) closeDrawer(); }}>
          <div className="drawer" style={{ width: 'min(1080px, 97vw)' }}>
            <div className="drawer-header">
              <span className="drawer-title">{editId ? 'Edit Product' : 'Add New Product'}</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={closeDrawer}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
            <form onSubmit={onSubmit} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">

                {/* Basic Information */}
                <SectionLabel>Basic Information</SectionLabel>
                <Row2>
                  <div className="form-group">
                    <label className="form-label">Product Name *</label>
                    <input required value={form.name} onChange={e => set('name', e.target.value)} className="form-input" placeholder="Product name" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">SKU *</label>
                    <input required value={form.sku} onChange={e => set('sku', e.target.value)} className="form-input" placeholder="SKU code" />
                  </div>
                </Row2>
                <div className="form-group">
                  <label className="form-label">Barcode *</label>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input value={form.barcode} onChange={e => set('barcode', e.target.value)} className="form-input" placeholder="Enter or generate barcode" style={{ flex: 1 }} />
                    <button type="button" className="btn btn-secondary"
                      onClick={() => set('barcode', generateBarcode(form.sku || form.name || 'PRD'))}>
                      Generate Barcode
                    </button>
                  </div>
                </div>

                {/* Pricing & Inventory */}
                <SectionLabel>Pricing &amp; Inventory</SectionLabel>
                <Row3>
                  <div className="form-group">
                    <label className="form-label">Product Cost</label>
                    <input type="number" min="0" step="0.01" value={form.productCost} onChange={e => set('productCost', e.target.value)} className="form-input" placeholder="0.00" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Retail Price *</label>
                    <input required type="number" min="0" step="0.01" value={form.retailPrice} onChange={e => set('retailPrice', e.target.value)} className="form-input" placeholder="0.00" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Wholesale Price</label>
                    <input type="number" min="0" step="0.01" value={form.wholesalePrice} onChange={e => set('wholesalePrice', e.target.value)} className="form-input" placeholder="0.00" />
                  </div>
                </Row3>
                <Row3>
                  <div className="form-group">
                    <label className="form-label">Stock *</label>
                    <input required type="number" min="0" step="0.001" value={form.stock} onChange={e => set('stock', e.target.value)} className="form-input" placeholder="0" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Low Stock Alert</label>
                    <input type="number" min="0" step="0.001" value={form.lowStockAlert} onChange={e => set('lowStockAlert', e.target.value)} className="form-input" placeholder="Threshold" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Product Discount (% of MRP)</label>
                    <input type="number" min="0" max="100" step="0.01" value={form.discount} onChange={e => set('discount', e.target.value)} className="form-input" placeholder="0" />
                  </div>
                </Row3>
                <Row2>
                  <div className="form-group">
                    <label className="form-label">Min Stock / Re-Order Level</label>
                    <input type="number" min="0" step="0.001" value={form.reorderLevel} onChange={e => set('reorderLevel', e.target.value)} className="form-input" placeholder="0 — triggers Low Stock alert" />
                  </div>
                </Row2>

                {/* Product Details */}
                <SectionLabel>Product Details</SectionLabel>
                <Row3>
                  <div className="form-group">
                    <label className="form-label">Category</label>
                    <select value={form.category} onChange={e => set('category', e.target.value)} className="form-select">
                      <option value="">None</option>
                      {categories.filter(c => c.is_active).map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Unit of Measurement</label>
                    <select value={form.unit} onChange={e => set('unit', e.target.value)} className="form-select">
                      <option value="">None</option>
                      {UNITS_OF_MEASUREMENT.map(u => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label">Units</label>
                    <input value={form.units} onChange={e => set('units', e.target.value)} className="form-input" placeholder="e.g. 12 per box" />
                  </div>
                </Row3>
                <Row2>
                  <div className="form-group">
                    <label className="form-label">Brand Code</label>
                    <input value={form.brandCode} onChange={e => set('brandCode', e.target.value)} className="form-input" placeholder="Brand code" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Supplier Code</label>
                    <input value={form.supplierCode} onChange={e => set('supplierCode', e.target.value)} className="form-input" placeholder="Supplier code" />
                  </div>
                </Row2>
                <div className="form-group" style={{ marginTop: '4px' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', color: 'var(--text-2)' }}>
                    <input type="checkbox" checked={form.isFinishedGood} onChange={e => set('isFinishedGood', e.target.checked)} />
                    Finished Good (manufactured product)
                  </label>
                </div>

                {/* Dates */}
                <SectionLabel>Dates</SectionLabel>
                <Row3>
                  <div className="form-group">
                    <label className="form-label">Manufacture Date (MFD)</label>
                    <input type="date" value={form.manufactureDate} onChange={e => set('manufactureDate', e.target.value)} className="form-input" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Expiry Date (EXP)</label>
                    <input type="date" value={form.expiryDate} onChange={e => set('expiryDate', e.target.value)} className="form-input" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Slow Movement Flag Date</label>
                    <input type="date" value={form.slowMovementFlagDate} onChange={e => set('slowMovementFlagDate', e.target.value)} className="form-input" />
                  </div>
                </Row3>

                {/* Media */}
                <SectionLabel>Media</SectionLabel>
                <div className="form-group">
                  <label className="form-label">Product Image</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    {form.image && (
                      <img src={form.image} alt="preview" style={{ width: '56px', height: '56px', objectFit: 'cover', borderRadius: 'var(--r-md)', border: '1px solid var(--border)' }} />
                    )}
                    <div>
                      <input ref={imageInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onImageChange} />
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => imageInputRef.current.click()}>
                        Choose File
                      </button>
                      {form.image && (
                        <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: '8px' }} onClick={() => set('image', '')}>
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Billing Prices per Customer Category */}
                <SectionLabel>Billing Prices (Rs per Customer Category)</SectionLabel>
                {customerCategories.filter(c => c.is_active).length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-3)' }}>No customer categories found.</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: '10px' }}>
                    {customerCategories.filter(c => c.is_active).map(cat => (
                      <div className="form-group" key={cat.id} style={{ marginBottom: 0 }}>
                        <label className="form-label" style={{ fontSize: 11 }}>{cat.name}</label>
                        <div style={{ position: 'relative' }}>
                          <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 12, color: 'var(--text-3)', pointerEvents: 'none' }}>Rs</span>
                          <input
                            type="number" min="0" step="0.01"
                            className="form-input"
                            style={{ paddingLeft: 32 }}
                            placeholder="0.00"
                            value={billingPrices[cat.id] ?? ''}
                            onChange={e => setBillingPrices(prev => ({ ...prev, [cat.id]: e.target.value }))}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Free Issues & Product Line Discount */}
                <SectionLabel>Free Issues &amp; Product Line Discount</SectionLabel>
                {customerCategories.filter(c => c.is_active).length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-3)' }}>No customer categories found.</div>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ borderCollapse: 'collapse', width: '100%', fontSize: 12 }}>
                      <thead>
                        <tr style={{ background: 'var(--surface-2)' }}>
                          <th style={{ padding: '6px 8px', textAlign: 'left', fontWeight: 700, whiteSpace: 'nowrap' }}>Category</th>
                          <th style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 600, color: 'var(--text-2)' }}>Tier 1 Qty</th>
                          <th style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 600, color: 'var(--text-2)' }}>Tier 1 Free</th>
                          <th style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 600, color: 'var(--text-2)' }}>Tier 2 Qty</th>
                          <th style={{ padding: '6px 8px', textAlign: 'center', fontWeight: 600, color: 'var(--text-2)' }}>Tier 2 Free</th>
                        </tr>
                      </thead>
                      <tbody>
                        {customerCategories.filter(c => c.is_active).map(cat => {
                          const fi = freeIssues[cat.id] || {};
                          const setFi = (field, val) => setFreeIssues(prev => ({
                            ...prev,
                            [cat.id]: { ...fi, [field]: val },
                          }));
                          return (
                            <tr key={cat.id} style={{ borderBottom: '1px solid var(--border)' }}>
                              <td style={{ padding: '6px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}>{cat.name}</td>
                              {[['tier1Qty','tier1Free'],['tier2Qty','tier2Free']].map(([qKey, fKey]) => (
                                <>
                                  <td key={qKey} style={{ padding: '4px 6px' }}>
                                    <input
                                      type="number" min="0" step="1"
                                      className="form-input"
                                      style={{ width: 72, textAlign: 'center', padding: '4px 6px' }}
                                      placeholder="—"
                                      value={fi[qKey] ?? ''}
                                      onChange={e => setFi(qKey, e.target.value)}
                                    />
                                  </td>
                                  <td key={fKey} style={{ padding: '4px 6px' }}>
                                    <input
                                      type="number" min="0" step="1"
                                      className="form-input"
                                      style={{ width: 72, textAlign: 'center', padding: '4px 6px' }}
                                      placeholder="—"
                                      value={fi[fKey] ?? ''}
                                      onChange={e => setFi(fKey, e.target.value)}
                                    />
                                  </td>
                                </>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 6 }}>
                      Greedy rounds: highest tier checked first. Leave blank to disable free issue for a category.
                    </div>
                  </div>
                )}

                {saveError && (
                  <div className="alert alert-error" style={{ marginTop: '12px' }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}>
                      <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
                    </svg>
                    {saveError}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="submit" disabled={saving} className="btn btn-primary" style={{ flex: 1 }}>
                  {saving ? <><div className="spinner" />{editId ? 'Updating…' : 'Saving…'}</> : (editId ? 'Update Product' : 'Save Product')}
                </button>
                <button type="button" onClick={closeDrawer} className="btn btn-ghost">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Page header */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Products</h2>
          <p>Manage product catalogue, pricing and inventory</p>
        </div>
        <div className="page-header-actions">
          <button onClick={openCreate} className="btn btn-primary">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            Add Product
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <div className="search-input-wrap">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => e.key === 'Enter' && load()}
            placeholder="Search by name, SKU, barcode…" className="form-input" />
        </div>
        <button onClick={() => load(true)} className="btn btn-secondary">Search</button>
        <select value={statusFilter} onChange={e => setStatus(e.target.value)} className="form-input" style={{ width: 'auto', minWidth: '140px' }}>
          <option value="all">All Products</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
        <select value={sortDir} onChange={e => { setSortDir(e.target.value); setPage(1); }} className="form-input" style={{ width: 'auto', minWidth: '160px' }}>
          <option value="asc">SKU: First to Last</option>
          <option value="desc">SKU: Last to First</option>
        </select>
        <button onClick={exportToExcel} disabled={loading || products.length === 0} className="btn btn-secondary"
          style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/>
            <line x1="8" y1="17" x2="16" y2="17"/><polyline points="10 9 8 9 8 11"/>
          </svg>
          Excel
        </button>
        <button onClick={exportToPdf} disabled={loading || products.length === 0} className="btn btn-secondary"
          style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#dc2626', borderColor: '#fca5a5', whiteSpace: 'nowrap' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/>
            <line x1="9" y1="15" x2="15" y2="15"/>
          </svg>
          PDF
        </button>
      </div>

      {error && (
        <div className="alert alert-error" style={{ marginBottom: '16px' }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/>
          </svg>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: '48px', textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
          <div className="spinner" /> Loading products…
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Image</th>
                    <th>Product Name</th>
                    <th>SKU</th>
                    <th>Barcode</th>
                    <th>Category</th>
                    <th>Retail Price</th>
                    <th>Wholesale</th>
                    <th>Stock</th>
                    <th>Finished Good</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {products.length === 0 ? (
                    <tr><td colSpan={11} className="table-empty">No products found{query ? ` for "${query}"` : ''}</td></tr>
                  ) : products.slice((page - 1) * rowsPerPage, page * rowsPerPage).map(p => (
                    <tr key={p.id}>
                      <td>
                        {p.image
                          ? <img src={p.image} alt={p.name} style={{ width: '36px', height: '36px', objectFit: 'cover', borderRadius: 'var(--r-sm)', border: '1px solid var(--border)' }} />
                          : <div style={{ width: '36px', height: '36px', borderRadius: 'var(--r-sm)', background: 'var(--surface-3)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.3"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                            </div>
                        }
                      </td>
                      <td className="text-strong">{p.name}</td>
                      <td className="mono">{p.sku}</td>
                      <td className="mono" style={{ fontSize: '12px' }}>{p.barcode || <span className="text-muted">—</span>}</td>
                      <td>{p.category || <span className="text-muted">—</span>}</td>
                      <td className="mono">{p.retail_price != null ? `Rs. ${Number(p.retail_price).toFixed(2)}` : <span className="text-muted">—</span>}</td>
                      <td className="mono">{p.wholesale_price != null ? `Rs. ${Number(p.wholesale_price).toFixed(2)}` : <span className="text-muted">—</span>}</td>
                      <td className="mono">{p.stock != null ? `${p.stock} ${p.unit}` : <span className="text-muted">—</span>}</td>
                      <td>
                        <span className={`badge ${p.is_finished_good ? 'badge-info' : 'badge-neutral'}`}>
                          {p.is_finished_good ? 'Yes' : 'No'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${p.is_active ? 'badge-success' : 'badge-neutral'}`}>
                          {p.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px' }}>
                          <button onClick={() => openEdit(p)} className="btn btn-ghost btn-icon btn-sm" title="Edit"><IconEdit /></button>
                          {p.is_active
                            ? <button onClick={() => onToggleStatus(p)} className="btn btn-ghost btn-icon btn-sm" title="Deactivate" style={{ color: 'var(--warning, #f59e0b)' }}><IconDeactivate /></button>
                            : <button onClick={() => onToggleStatus(p)} className="btn btn-ghost btn-icon btn-sm" title="Activate" style={{ color: 'var(--success, #10b981)' }}><IconActivate /></button>
                          }
                          <button onClick={() => onDelete(p.id, p.name)} className="btn btn-ghost btn-icon btn-sm" title="Delete" style={{ color: 'var(--danger, #ef4444)' }}><IconDelete /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              total={products.length}
              page={page}
              rowsPerPage={rowsPerPage}
              onPageChange={setPage}
              onRowsPerPageChange={setRowsPerPage}
            />
          </div>

          {/* Mobile cards */}
          <div className="show-mobile">
            {products.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: '32px' }}>
                No products found{query ? ` for "${query}"` : ''}
              </div>
            ) : (
              <div className="supplier-cards">
                {products.slice((page - 1) * rowsPerPage, page * rowsPerPage).map(p => (
                  <div key={p.id} className="supplier-card">
                    <div className="supplier-card-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        {p.image
                          ? <img src={p.image} alt={p.name} style={{ width: '40px', height: '40px', objectFit: 'cover', borderRadius: 'var(--r-sm)', border: '1px solid var(--border)', flexShrink: 0 }} />
                          : <div style={{ width: '40px', height: '40px', borderRadius: 'var(--r-sm)', background: 'var(--surface-3)', flexShrink: 0 }} />
                        }
                        <span className="supplier-card-name">{p.name}</span>
                      </div>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <button onClick={() => openEdit(p)} className="btn btn-ghost btn-icon btn-sm" title="Edit"><IconEdit /></button>
                        {p.is_active
                          ? <button onClick={() => onToggleStatus(p)} className="btn btn-ghost btn-icon btn-sm" title="Deactivate" style={{ color: 'var(--warning,#f59e0b)' }}><IconDeactivate /></button>
                          : <button onClick={() => onToggleStatus(p)} className="btn btn-ghost btn-icon btn-sm" title="Activate" style={{ color: 'var(--success,#10b981)' }}><IconActivate /></button>
                        }
                        <button onClick={() => onDelete(p.id, p.name)} className="btn btn-ghost btn-icon btn-sm" title="Delete" style={{ color: 'var(--danger,#ef4444)' }}><IconDelete /></button>
                      </div>
                    </div>
                    <div className="supplier-card-row"><span className="label">SKU</span><span className="mono">{p.sku}</span></div>
                    {p.barcode && <div className="supplier-card-row"><span className="label">Barcode</span><span className="mono">{p.barcode}</span></div>}
                    {p.category && <div className="supplier-card-row"><span className="label">Category</span><span>{p.category}</span></div>}
                    {p.retail_price != null && <div className="supplier-card-row"><span className="label">Retail Price</span><span className="mono">Rs. {Number(p.retail_price).toFixed(2)}</span></div>}
                    {p.stock != null && <div className="supplier-card-row"><span className="label">Stock</span><span className="mono">{p.stock} {p.unit}</span></div>}
                    <div className="supplier-card-row">
                      <span className="label">Status</span>
                      <span className={`badge ${p.is_active ? 'badge-success' : 'badge-neutral'}`}>{p.is_active ? 'Active' : 'Inactive'}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {products.length > 0 && (
              <div className="card" style={{ padding: 0, overflow: 'hidden', marginTop: '8px' }}>
                <TablePagination
                  total={products.length}
                  page={page}
                  rowsPerPage={rowsPerPage}
                  onPageChange={setPage}
                  onRowsPerPageChange={setRowsPerPage}
                />
              </div>
            )}
          </div>
        </>
      )}
    </Layout>
  );
}
