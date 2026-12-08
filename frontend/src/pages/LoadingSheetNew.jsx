import { useEffect, useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useToast } from '../components/Toast';
import { loadingSheetApi, salespersonApi } from '../services/day7';
import { productsApi } from '../services/day3';
import { useFormDraft } from '../utils';

const DRAFT_INIT_LSN = { salespersonId: '', vehicleNumber: '', notes: '', checked: {}, quantities: {} };

// mode='van'  → normal loading sheet (deducts marketing on approval)
// mode='pre'  → pre-invoice sheet: stock added directly to the rep's pre-sales pool,
//               no vehicle number, only "ON" (ticked) products are included.
export default function LoadingSheetNew({ mode = 'van' }) {
  const isPre    = mode === 'pre';
  const navigate = useNavigate();
  const toast    = useToast();
  const [people,       setPeople]       = useState([]);
  const [products,     setProducts]     = useState([]);
  const [marketingQty, setMarketingQty] = useState({});
  const [inStockOnly,  setInStockOnly]  = useState(false);
  const [search,       setSearch]       = useState('');
  const [sortDir,      setSortDir]      = useState('asc');

  const [draft, setDraft, clearDraft] = useFormDraft(isPre ? 'pre-invoice-sheet-new' : 'loading-sheet-new', DRAFT_INIT_LSN);
  const { salespersonId, vehicleNumber, notes, checked, quantities } = draft;
  const setSalespersonId = (v) => setDraft(d => ({ ...d, salespersonId: v }));
  const setVehicleNumber = (v) => setDraft(d => ({ ...d, vehicleNumber: v }));
  const setNotes         = (v) => setDraft(d => ({ ...d, notes: v }));
  const setChecked       = (updater) => setDraft(d => ({ ...d, checked: typeof updater === 'function' ? updater(d.checked) : updater }));
  const setQuantities    = (updater) => setDraft(d => ({ ...d, quantities: typeof updater === 'function' ? updater(d.quantities) : updater }));
  const [err,          setErr]          = useState('');
  const [saving,       setSaving]       = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [p, pr, stk] = await Promise.all([
          salespersonApi.list({ is_active: 'true' }),
          productsApi.list({ is_active: 'true', isFinishedGood: 'true' }),
          loadingSheetApi.getMarketingStock(),
        ]);
        setPeople(p.data.salespersons || []);
        setProducts(pr.data.products || []);
        setMarketingQty(stk.data.stock || {});
      } catch {
        setPeople([]); setProducts([]);
      }
    })();
  }, []);

  const toggleCheck = (id) => {
    setChecked(prev => ({ ...prev, [id]: !prev[id] }));
    if (!quantities[id]) setQuantities(prev => ({ ...prev, [id]: '' }));
  };

  const setQty = (id, val) => setQuantities(prev => ({ ...prev, [id]: val }));

  const skuNum = (sku) => { const n = parseInt((sku || '').replace(/[^0-9]/g, ''), 10); return isNaN(n) ? Infinity : n; };

  const filteredProducts = useMemo(() => {
    const filtered = products.filter(p => {
      if (inStockOnly && !(Number(marketingQty[p.id]) > 0)) return false;
      return `${p.sku} ${p.name}`.toLowerCase().includes(search.toLowerCase());
    });
    return [...filtered].sort((a, b) => {
      const diff = skuNum(a.sku) - skuNum(b.sku);
      return sortDir === 'desc' ? -diff : diff;
    });
  }, [products, search, sortDir, inStockOnly, marketingQty]);

  const selectedCount = Object.values(checked).filter(Boolean).length;

  const onSubmit = async (e) => {
    e.preventDefault();
    setErr('');
    const items = products
      .filter(p => checked[p.id])
      .map(p => ({ productId: p.id, quantityRequested: parseFloat(quantities[p.id] || 0) }))
      .filter(i => i.quantityRequested > 0);

    if (!salespersonId) { setErr('Select a salesperson'); return; }
    if (!items.length)  { setErr('Tick at least one product with a quantity > 0'); return; }

    setSaving(true);
    try {
      const res = await loadingSheetApi.create({
        salespersonId: parseInt(salespersonId, 10),
        vehicleNumber: isPre ? undefined : (vehicleNumber.trim() || undefined),
        notes: notes.trim() || undefined,
        kind: isPre ? 'pre_invoice' : undefined,
        items,
      });
      toast(isPre ? 'Pre invoice sheet created' : 'Loading sheet created', 'success');
      clearDraft();
      navigate(`/loading-sheets/${res.data.loadingSheet.id}`);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Save failed');
    } finally { setSaving(false); }
  };

  return (
    <Layout title={isPre ? 'New Pre Invoice Sheet' : 'New Loading Sheet'}>
      <div style={{ marginBottom: 12 }}>
        <Link to="/loading-sheets" style={{ fontSize: 13, color: 'var(--text-3)' }}>← Loading Sheets</Link>
      </div>

      <form onSubmit={onSubmit}>
        {/* ── Header card ── */}
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-title" style={{ marginBottom: 14 }}>Loading Details</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Salesperson *</label>
              <select className="form-select" required value={salespersonId} onChange={e => setSalespersonId(e.target.value)}>
                <option value="">— Select —</option>
                {people.map(p => (
                  <option key={p.id} value={p.id}>{p.full_name} ({p.kind.replace('_', ' ')})</option>
                ))}
              </select>
            </div>
            {!isPre && (
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Vehicle Number</label>
                <input className="form-input" value={vehicleNumber} onChange={e => setVehicleNumber(e.target.value)} placeholder="e.g. WP CAB-1234" />
              </div>
            )}
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Notes</label>
              <input className="form-input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Run notes (optional)" />
            </div>
          </div>
        </div>

        {/* ── Product checklist ── */}
        <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 14 }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <span className="card-title">{isPre ? 'Products (added directly — not from Marketing)' : 'Products (Marketing Store)'}</span>
              {selectedCount > 0 && (
                <span className="badge badge-success" style={{ marginLeft: 10 }}>{selectedCount} selected</span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', width: '100%', maxWidth: 600, justifyContent: 'flex-end' }}>
              {!isPre && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: inStockOnly ? 'var(--success)' : 'var(--text-2)', cursor: 'pointer', userSelect: 'none', flexShrink: 0 }}>
                  <input type="checkbox" checked={inStockOnly} onChange={e => setInStockOnly(e.target.checked)} style={{ accentColor: 'var(--success)' }} />
                  In Stock
                </label>
              )}
              <select className="form-select" value={sortDir} onChange={e => setSortDir(e.target.value)}
                style={{ height: 34, fontSize: 12, padding: '0 8px', flex: '1 1 160px', minWidth: 150 }}>
                <option value="asc">SKU: First to Last</option>
                <option value="desc">SKU: Last to First</option>
              </select>
              <div style={{ position: 'relative', flex: '2 1 220px', minWidth: 160, maxWidth: '100%' }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                  style={{ position: 'absolute', left: 9, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                <input className="form-input" placeholder="Search SKU or name…" value={search}
                  onChange={e => setSearch(e.target.value)} style={{ paddingLeft: 30, height: 34 }} />
              </div>
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 44 }}>
                    <input type="checkbox"
                      checked={filteredProducts.length > 0 && filteredProducts.every(p => checked[p.id])}
                      onChange={e => {
                        const next = {};
                        filteredProducts.forEach(p => { next[p.id] = e.target.checked; });
                        setChecked(prev => ({ ...prev, ...next }));
                      }} />
                  </th>
                  <th style={{ width: 90 }}>SKU</th>
                  <th>Product Name</th>
                  <th style={{ width: 100, textAlign: 'right', color: 'var(--success)' }}>Available</th>
                  <th style={{ width: 160, textAlign: 'right' }}>Quantity</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.length === 0 ? (
                  <tr><td colSpan={5} className="table-empty">
                    {search ? 'No products match your search' : inStockOnly ? 'No products with stock available' : 'No finished goods products found'}
                  </td></tr>
                ) : filteredProducts.map((p) => {
                  const avail = Number(marketingQty[p.id]) || 0;
                  return (
                    <tr key={p.id}
                      style={{ background: checked[p.id] ? 'var(--surface-2)' : undefined, cursor: 'pointer' }}
                      onClick={() => toggleCheck(p.id)}>
                      <td onClick={e => e.stopPropagation()}>
                        <input type="checkbox" checked={!!checked[p.id]} onChange={() => toggleCheck(p.id)} />
                      </td>
                      <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{p.sku}</td>
                      <td className="text-strong">{p.name}</td>
                      <td style={{ textAlign: 'right', fontWeight: 600, color: avail > 0 ? 'var(--success)' : 'var(--text-3)', fontSize: 13 }}>
                        {avail > 0 ? avail.toLocaleString(undefined, { maximumFractionDigits: 1 }) : '—'}
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={e => e.stopPropagation()}>
                        {isPre ? (
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end' }}>
                            {checked[p.id] && (
                              <input
                                type="number" min="0.001" step="0.001"
                                className="form-input"
                                style={{ width: 110, textAlign: 'right' }}
                                placeholder="Qty"
                                value={quantities[p.id] || ''}
                                onChange={e => setQty(p.id, e.target.value)}
                                onClick={e => e.stopPropagation()}
                              />
                            )}
                            <button type="button"
                              onClick={e => { e.stopPropagation(); toggleCheck(p.id); }}
                              title={checked[p.id] ? 'Billable — click to turn OFF' : 'Not billable — click to turn ON'}
                              style={{ border: 'none', cursor: 'pointer', borderRadius: 999, padding: '4px 14px', fontSize: 12, fontWeight: 700, color: '#fff', background: checked[p.id] ? 'var(--success)' : 'var(--text-3)', minWidth: 52 }}>
                              {checked[p.id] ? 'On' : 'Off'}
                            </button>
                          </div>
                        ) : checked[p.id] ? (
                          <input
                            type="number" min="0.001" step="0.001"
                            className="form-input"
                            style={{ width: 120, textAlign: 'right' }}
                            placeholder="Qty"
                            value={quantities[p.id] || ''}
                            onChange={e => setQty(p.id, e.target.value)}
                            onClick={e => e.stopPropagation()}
                          />
                        ) : (
                          <span style={{ color: 'var(--text-3)', fontSize: 12 }}>—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {err && (
          <div className="alert alert-error" style={{ marginBottom: 12 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
            {err}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10 }}>
          <button type="submit" className="btn btn-primary" disabled={saving || selectedCount === 0}>
            {saving ? <><div className="spinner" />Creating…</> : `${isPre ? 'Create Pre Invoice Draft' : 'Create Draft'} (${selectedCount} product${selectedCount !== 1 ? 's' : ''})`}
          </button>
          <Link to="/loading-sheets" className="btn btn-ghost">Cancel</Link>
        </div>
      </form>
    </Layout>
  );
}
