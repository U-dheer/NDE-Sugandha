import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useToast } from '../components/Toast';
import { productsApi } from '../services/day3';
import { productionApi } from '../services/day5';
import { fmtQty, useFormDraft } from '../utils';

const emptyItem = { rawMaterialId: '', rawMaterialSearch: '', quantity: '', unit: '' };
const DRAFT_INIT_BOM = { fgId: '', fgDisplay: '', items: [{ ...emptyItem }] };

// ── Autocomplete (portal-based to escape drawer overflow) ────────────────────
function ProductSearch({ value, displayValue, placeholder, options, onSelect, onClear }) {
  const [search,  setSearch]  = useState(displayValue || '');
  const [open,    setOpen]    = useState(false);
  const [dropPos, setDropPos] = useState({ top: 0, left: 0, width: 0 });
  const inputRef = useRef(null);
  const wrapRef  = useRef(null);
  const dropRef  = useRef(null);

  useEffect(() => { setSearch(displayValue || ''); }, [displayValue]);

  useEffect(() => {
    const h = e => {
      const t = e.target;
      if (wrapRef.current?.contains(t) || dropRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const openDrop = () => {
    if (inputRef.current) {
      const r = inputRef.current.getBoundingClientRect();
      setDropPos({ top: r.bottom + 2, left: r.left, width: r.width });
    }
    setOpen(true);
  };

  const query    = search.trim().toLowerCase();
  const filtered = query
    ? options.filter(p => p.name.toLowerCase().includes(query) || (p.sku || '').toLowerCase().includes(query))
    : options;

  return (
    <div ref={wrapRef}>
      <input ref={inputRef} className="form-input" placeholder={placeholder} value={search} autoComplete="off"
        onChange={e => { setSearch(e.target.value); openDrop(); if (!e.target.value) onClear(); }}
        onFocus={openDrop} />
      {value && <div style={{ fontSize: 11, color: 'var(--success)', marginTop: 3 }}>✓ Selected</div>}
      {open && filtered.length > 0 && createPortal(
        <div ref={dropRef}
          onWheel={e => e.stopPropagation()}
          style={{ position: 'fixed', top: dropPos.top, left: dropPos.left, width: dropPos.width, zIndex: 9999, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--r-md)', boxShadow: 'var(--shadow-md)', maxHeight: 220, overflowY: 'auto', overscrollBehavior: 'contain' }}>
          {filtered.map(p => (
            <div key={p.id} onMouseDown={() => { onSelect(p); setSearch(p.name); setOpen(false); }}
              style={{ padding: '8px 12px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10, borderBottom: '1px solid var(--border)' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-3)'}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
              {p.image
                ? <img src={p.image} alt="" style={{ width: 28, height: 28, objectFit: 'cover', borderRadius: 'var(--r-sm)', flexShrink: 0 }} />
                : <div style={{ width: 28, height: 28, borderRadius: 'var(--r-sm)', background: 'var(--surface-3)', flexShrink: 0 }} />}
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{p.name}</div>
                <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{p.sku} · {p.unit}</div>
              </div>
            </div>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}

export default function Bom() {
  const toast = useToast();
  const [bomRows,   setBomRows]   = useState([]);
  const [products,  setProducts]  = useState([]);
  const [loading,   setLoading]   = useState(false);
  const [saving,    setSaving]    = useState(false);
  const [error,     setError]     = useState('');
  const [saveError, setSaveError] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [expanded,   setExpanded]   = useState(null); // key of expanded row

  // Form state
  const [bomForm, setBomForm, clearBomDraft] = useFormDraft('bom-create', DRAFT_INIT_BOM);
  const fgId       = bomForm.fgId;
  const fgDisplay  = bomForm.fgDisplay;
  const items      = bomForm.items;
  const setFgId      = (v) => setBomForm(f => ({ ...f, fgId: v }));
  const setFgDisplay = (v) => setBomForm(f => ({ ...f, fgDisplay: v }));
  const setItems     = (updater) => setBomForm(f => ({ ...f, items: typeof updater === 'function' ? updater(f.items) : updater }));

  // Pagination
  const [page,    setPage]    = useState(1);
  const [rpp,     setRpp]     = useState(10);

  // Search/filter
  const [search,  setSearch]  = useState('');
  const [sortDir, setSortDir] = useState('asc');

  const skuNum = (sku) => { const n = parseInt((sku || '').replace(/[^0-9]/g, ''), 10); return isNaN(n) ? Infinity : n; };
  const skuSort = (arr) => [...arr].sort((a, b) => { const d = skuNum(a.sku) - skuNum(b.sku); return sortDir === 'desc' ? -d : d; });

  const finishedGoods  = useMemo(() => skuSort(products.filter(p =>  p.is_finished_good)), [products, sortDir]);
  const rawMaterials   = useMemo(() => skuSort(products.filter(p => !p.is_finished_good)), [products, sortDir]);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [bomRes, prodRes] = await Promise.all([
        productionApi.listBom(),
        productsApi.list({ isActive: 'true' }),
      ]);
      setBomRows(bomRes.data.bom || []);
      setProducts(prodRes.data.products || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load BOM');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  // Group flat rows into BOM versions
  const grouped = useMemo(() => {
    const map = new Map();
    for (const row of bomRows) {
      const key = `${row.finished_product_id}-${row.version}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          finished_product_id:   row.finished_product_id,
          finishedProductName:   row.finished_product_name,
          finishedProductImage:  row.finished_product_image || null,
          version:               row.version,
          isActive:              row.is_active,
          createdAt:             row.created_at,
          ingredients:           [],
        });
      }
      map.get(key).ingredients.push(row);
    }
    return Array.from(map.values()).sort((a, b) =>
      a.finishedProductName.localeCompare(b.finishedProductName) || b.version - a.version
    );
  }, [bomRows]);

  const filtered = grouped.filter(g =>
    g.finishedProductName.toLowerCase().includes(search.toLowerCase())
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  // ── Form helpers ─────────────────────────────────────────────────────────────
  const addLine    = () => setItems(p => [...p, { ...emptyItem }]);
  const removeLine = (idx) => setItems(p => p.filter((_, i) => i !== idx));
  const updateLine = (idx, field, value) =>
    setItems(p => p.map((r, i) => i === idx ? { ...r, [field]: value } : r));

  const openDrawer = () => {
    setSaveError('');
    setDrawerOpen(true);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!fgId) { setSaveError('Please select a finished product'); return; }
    const invalid = items.some(it => !it.rawMaterialId || !it.quantity || !it.unit);
    if (invalid) { setSaveError('Please select each raw material from the dropdown and fill qty/unit'); return; }
    setSaving(true); setSaveError('');
    try {
      await productionApi.createBomVersion({
        finishedProductId: Number(fgId),
        items: items.map(it => ({
          rawMaterialId: Number(it.rawMaterialId),
          quantity: Number(it.quantity),
          unit: it.unit,
        })),
      });
      toast('BOM version created', 'success');
      clearBomDraft();
      setDrawerOpen(false);
      await load();
    } catch (err) {
      setSaveError(err.response?.data?.message || 'Failed to create BOM version');
    } finally { setSaving(false); }
  };

  const unitCost = (ingredients) =>
    ingredients.reduce((s, r) => s + Number(r.cost_contribution || 0), 0);

  return (
    <Layout title="Bill of Materials">

      {/* ── Drawer ── */}
      {drawerOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setDrawerOpen(false)}>
          <div className="drawer" style={{ width: 580 }}>
            <div className="drawer-header">
              <span className="drawer-title">Create BOM Version</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setDrawerOpen(false)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <form onSubmit={submit} style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
              <div className="drawer-body" style={{ overflow: 'visible' }}>

                {/* Finished Product */}
                <div className="form-group" style={{ marginBottom: 20 }}>
                  <label className="form-label">Finished Product *</label>
                  <ProductSearch
                    value={fgId}
                    displayValue={fgDisplay}
                    placeholder="Search finished goods…"
                    options={finishedGoods}
                    onSelect={p => { setFgId(p.id); setFgDisplay(p.name); }}
                    onClear={() => { setFgId(''); setFgDisplay(''); }}
                  />
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                    A new version number is assigned automatically
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Ingredients</span>
                  <select className="form-select" value={sortDir} onChange={e => setSortDir(e.target.value)} style={{ height: 28, fontSize: 11, padding: '0 6px', width: 'auto' }}>
                    <option value="asc">SKU: First to Last</option>
                    <option value="desc">SKU: Last to First</option>
                  </select>
                </div>

                {items.map((item, idx) => (
                  <div key={idx} style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 'var(--r-md)', padding: 12, marginBottom: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-3)' }}>Ingredient {idx + 1}</span>
                      {items.length > 1 && (
                        <button type="button" onClick={() => removeLine(idx)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, padding: '2px 6px' }}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
                          Remove
                        </button>
                      )}
                    </div>
                    <div className="form-group" style={{ marginBottom: 8 }}>
                      <label className="form-label">Raw Material *</label>
                      <ProductSearch
                        value={item.rawMaterialId}
                        displayValue={item.rawMaterialSearch}
                        placeholder="Search raw materials…"
                        options={rawMaterials}
                        onSelect={p => setItems(prev => prev.map((r, i) => i === idx ? { ...r, rawMaterialId: p.id, rawMaterialSearch: p.name, unit: r.unit || p.unit || '' } : r))}
                        onClear={() => setItems(prev => prev.map((r, i) => i === idx ? { ...r, rawMaterialId: '', rawMaterialSearch: '' } : r))}
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div className="form-group">
                        <label className="form-label">Quantity *</label>
                        <input type="number" min="0.001" step="0.001" className="form-input" placeholder="0.00"
                          value={item.quantity} onChange={e => updateLine(idx, 'quantity', e.target.value)} required />
                      </div>
                      <div className="form-group">
                        <label className="form-label">Unit *</label>
                        <input className="form-input" placeholder="kg, g, L…"
                          value={item.unit} onChange={e => updateLine(idx, 'unit', e.target.value)} required />
                      </div>
                    </div>
                  </div>
                ))}

                <button type="button" className="btn btn-ghost btn-sm" onClick={addLine} style={{ marginTop: 4 }}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                  Add Ingredient
                </button>

                {saveError && (
                  <div className="alert alert-error" style={{ marginTop: 14 }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {saveError}
                  </div>
                )}
              </div>

              <div className="drawer-footer">
                <button className="btn btn-primary" disabled={saving} type="submit" style={{ flex: 1 }}>
                  {saving ? <><div className="spinner" />Saving…</> : 'Create BOM Version'}
                </button>
                <button className="btn btn-ghost" type="button" onClick={() => setDrawerOpen(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Bill of Materials</h2>
          <p>Versioned ingredient definitions for finished products</p>
        </div>
        <div className="page-header-actions">
          <button className="btn btn-primary" onClick={openDrawer}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            New BOM Version
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* Search bar */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ position: 'relative', maxWidth: 340 }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input className="form-input" placeholder="Search by product name…" value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
            style={{ paddingLeft: 32 }} />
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
                    <th style={{ width: 52 }}>Image</th>
                    <th>Finished Product</th>
                    <th>Version</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Ingredients</th>
                    <th style={{ textAlign: 'right' }}>Est. Unit Cost</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={7} className="table-empty">
                      {search ? 'No BOM matches your search' : 'No BOM defined yet — click New BOM Version to start'}
                    </td></tr>
                  ) : paged.map(g => (
                    <>
                      <tr key={g.key} style={{ cursor: 'pointer' }} onClick={() => setExpanded(expanded === g.key ? null : g.key)}>
                        <td>
                          {g.finishedProductImage
                            ? <img src={g.finishedProductImage} alt={g.finishedProductName} style={{ width: 36, height: 36, objectFit: 'cover', borderRadius: 'var(--r-sm)', border: '1px solid var(--border)' }} />
                            : <div style={{ width: 36, height: 36, borderRadius: 'var(--r-sm)', background: 'var(--surface-3)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.3"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                              </div>
                          }
                        </td>
                        <td className="text-strong">{g.finishedProductName}</td>
                        <td><span className="badge badge-neutral mono">v{g.version}</span></td>
                        <td><span className={`badge ${g.isActive ? 'badge-success' : 'badge-neutral'}`}>{g.isActive ? 'Active' : 'Old'}</span></td>
                        <td style={{ textAlign: 'right' }}>{g.ingredients.length}</td>
                        <td style={{ textAlign: 'right' }} className="mono">
                          Rs. {unitCost(g.ingredients).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                        </td>
                        <td style={{ textAlign: 'right', width: 40 }}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                            style={{ transition: 'transform 0.2s', transform: expanded === g.key ? 'rotate(180deg)' : 'rotate(0deg)', opacity: 0.5 }}>
                            <polyline points="6 9 12 15 18 9"/>
                          </svg>
                        </td>
                      </tr>
                      {expanded === g.key && (
                        <tr key={`${g.key}-exp`}>
                          <td colSpan={7} style={{ padding: 0, background: 'var(--surface-2)' }}>
                            <div style={{ padding: '12px 16px 16px' }}>
                              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>
                                Ingredients — {g.finishedProductName} v{g.version}
                              </div>
                              <table className="table" style={{ background: 'transparent' }}>
                                <thead>
                                  <tr>
                                    <th>Raw Material</th>
                                    <th>SKU</th>
                                    <th style={{ textAlign: 'right' }}>Qty / Unit</th>
                                    <th style={{ textAlign: 'right' }}>Latest Cost</th>
                                    <th style={{ textAlign: 'right' }}>Cost Contribution</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {g.ingredients.map(r => (
                                    <tr key={r.id}>
                                      <td className="text-strong">{r.raw_material_name}</td>
                                      <td className="mono" style={{ fontSize: 12 }}>{r.raw_material_sku}</td>
                                      <td style={{ textAlign: 'right' }}>{fmtQty(r.quantity)} {r.unit}</td>
                                      <td style={{ textAlign: 'right' }} className="mono">
                                        {Number(r.latest_cost_price) > 0 ? `Rs. ${Number(r.latest_cost_price).toFixed(2)}` : <span className="text-muted">—</span>}
                                      </td>
                                      <td style={{ textAlign: 'right' }} className="mono">
                                        Rs. {Number(r.cost_contribution || 0).toFixed(2)}
                                      </td>
                                    </tr>
                                  ))}
                                  <tr style={{ background: 'var(--surface-3)' }}>
                                    <td colSpan={4} style={{ fontWeight: 700, fontSize: 12, color: 'var(--text-2)' }}>Est. Unit Cost</td>
                                    <td style={{ textAlign: 'right', fontWeight: 800, color: 'var(--accent)' }} className="mono">
                                      Rs. {unitCost(g.ingredients).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                                    </td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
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
            {search ? 'No BOM matches your search' : 'No BOM defined yet'}
          </div>
        ) : (
          <div className="supplier-cards">
            {paged.map(g => (
              <div key={g.key} className="supplier-card" style={{ borderLeft: `3px solid ${g.isActive ? 'var(--success)' : 'var(--border)'}` }}>
                <div className="supplier-card-header">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {g.finishedProductImage
                      ? <img src={g.finishedProductImage} alt={g.finishedProductName} style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 'var(--r-sm)', border: '1px solid var(--border)', flexShrink: 0 }} />
                      : <div style={{ width: 40, height: 40, borderRadius: 'var(--r-sm)', background: 'var(--surface-3)', flexShrink: 0 }} />}
                    <span className="supplier-card-name">{g.finishedProductName}</span>
                  </div>
                  <span className={`badge ${g.isActive ? 'badge-success' : 'badge-neutral'}`}>{g.isActive ? 'Active' : 'Old'}</span>
                </div>
                <div className="supplier-card-row">
                  <span className="label">Version</span>
                  <span className="badge badge-neutral mono">v{g.version}</span>
                </div>
                <div className="supplier-card-row">
                  <span className="label">Ingredients</span>
                  <span>{g.ingredients.length} items</span>
                </div>
                <div className="supplier-card-row">
                  <span className="label">Est. Unit Cost</span>
                  <span className="mono" style={{ fontWeight: 700, color: 'var(--accent)' }}>
                    Rs. {unitCost(g.ingredients).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {/* Expandable ingredients */}
                <button type="button" onClick={() => setExpanded(expanded === g.key ? null : g.key)}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-3)', marginTop: 6, padding: 0 }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                    style={{ transition: 'transform 0.2s', transform: expanded === g.key ? 'rotate(180deg)' : 'rotate(0deg)' }}>
                    <polyline points="6 9 12 15 18 9"/>
                  </svg>
                  {expanded === g.key ? 'Hide' : 'Show'} ingredients
                </button>

                {expanded === g.key && (
                  <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                    {g.ingredients.map(r => (
                      <div key={r.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                        <div>
                          <div style={{ fontWeight: 600, color: 'var(--text-1)' }}>{r.raw_material_name}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{r.raw_material_sku}</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 600 }}>{fmtQty(r.quantity)} {r.unit}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-3)' }} className="mono">
                            Rs. {Number(r.cost_contribution || 0).toFixed(2)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {filtered.length > 0 && (
          <div className="card" style={{ padding: 0, overflow: 'hidden', marginTop: 8 }}>
            <TablePagination total={filtered.length} page={page} rowsPerPage={rpp}
              onPageChange={setPage} onRowsPerPageChange={r => { setRpp(r); setPage(1); }} />
          </div>
        )}
      </div>
    </Layout>
  );
}
