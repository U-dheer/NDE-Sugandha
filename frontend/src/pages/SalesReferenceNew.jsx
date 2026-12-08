import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useToast } from '../components/Toast';
import { shopApi, salespersonApi } from '../services/day7';
import { productsApi } from '../services/day3';
import { salesReferenceApi } from '../services/day8';
import { useAuth } from '../context/AuthContext';
import { useFormDraft } from '../utils';

const DRAFT_INIT_SRN = {
  salespersonId: '', shopId: '', visitDate: '', nextVisitDate: '', notes: '',
  lines: [{ productId: '', quantity: '', unitPrice: '' }],
};

export default function SalesReferenceNew() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast    = useToast();
  const [shops,    setShops]    = useState([]);
  const [products, setProducts] = useState([]);
  const [people,   setPeople]   = useState([]);
  const [sortDir,  setSortDir]  = useState('asc');

  const [draft, setDraft, clearDraft] = useFormDraft('sales-ref-new', DRAFT_INIT_SRN);
  const { salespersonId, shopId, visitDate, nextVisitDate, notes, lines } = draft;
  const setSalespersonId = (v) => setDraft(d => ({ ...d, salespersonId: v }));
  const setShopId        = (v) => setDraft(d => ({ ...d, shopId: v }));
  const setVisitDate     = (v) => setDraft(d => ({ ...d, visitDate: v }));
  const setNextVisitDate = (v) => setDraft(d => ({ ...d, nextVisitDate: v }));
  const setNotes         = (v) => setDraft(d => ({ ...d, notes: v }));
  const setLines         = (updater) => setDraft(d => ({ ...d, lines: typeof updater === 'function' ? updater(d.lines) : updater }));
  const [err,            setErr]            = useState('');
  const [saving,         setSaving]         = useState(false);

  const skuNum = (sku) => { const n = parseInt((sku || '').replace(/[^0-9]/g, ''), 10); return isNaN(n) ? Infinity : n; };
  const sortedProducts = [...products].sort((a, b) => { const d = skuNum(a.sku) - skuNum(b.sku); return sortDir === 'desc' ? -d : d; });

  const adminLike = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant';

  useEffect(() => {
    (async () => {
      try {
        const [sh, pr] = await Promise.all([
          shopApi.list({ is_active: 'true' }),
          productsApi.list({ is_active: 'true', isFinishedGood: 'true' }),
        ]);
        setShops(sh.data.shops || []);
        setProducts(pr.data.products || []);
        if (adminLike) {
          const p = await salespersonApi.list({ is_active: 'true' });
          setPeople(p.data.salespersons || []);
        }
      } catch { setShops([]); setProducts([]); }
    })();
  }, [adminLike]);

  const addLine  = () => setLines(l => [...l, { productId: '', quantity: '', unitPrice: '' }]);
  const removeLine = (i) => setLines(l => l.filter((_, j) => j !== i));
  const setLine  = (i, field, val) => setLines(rows => rows.map((row, j) => j === i ? { ...row, [field]: val } : row));

  const onSave = async (e) => {
    e.preventDefault();
    setErr(''); setSaving(true);
    try {
      const items = lines
        .filter(l => l.productId && l.quantity)
        .map(l => {
          const o = { productId: parseInt(l.productId, 10), quantity: parseFloat(l.quantity) };
          if (l.unitPrice) o.unitPrice = parseFloat(l.unitPrice);
          return o;
        });
      if (!items.length) { setErr('Add at least one product line with a quantity.'); setSaving(false); return; }
      const payload = { shopId: parseInt(shopId, 10), visitDate, nextVisitDate, notes: notes || undefined, items };
      if (adminLike && salespersonId) payload.salespersonId = parseInt(salespersonId, 10);
      const res = await salesReferenceApi.create(payload);
      toast('Billing reference created', 'success');
      clearDraft();
      navigate(`/sales-references/${res.data.sales_reference.id}`);
    } catch (ex) {
      setErr(ex.response?.data?.message || ex.response?.data?.errors?.[0]?.message || 'Save failed');
    } finally { setSaving(false); }
  };

  return (
    <Layout title="New Billing Reference">
      <div style={{ marginBottom: 12 }}>
        <Link to="/sales-references" style={{ fontSize: 13, color: 'var(--text-3)' }}>← Billing References</Link>
      </div>

      <form onSubmit={onSave}>
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-title" style={{ marginBottom: 14 }}>Visit Details</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
            {adminLike && (
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Salesperson *</label>
                <select className="form-select" required={adminLike} value={salespersonId} onChange={e => setSalespersonId(e.target.value)}>
                  <option value="">— Select salesperson —</option>
                  {people.map(p => <option key={p.id} value={p.id}>{p.full_name} ({p.kind.replace('_', ' ')})</option>)}
                </select>
              </div>
            )}
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Shop *</label>
              <select className="form-select" required value={shopId} onChange={e => setShopId(e.target.value)}>
                <option value="">— Select shop —</option>
                {shops.map(s => <option key={s.id} value={s.id}>{s.name}{s.owner_name ? ` (${s.owner_name})` : ''}</option>)}
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Visit Date *</label>
              <input type="date" className="form-input" required value={visitDate} onChange={e => setVisitDate(e.target.value)} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Next Visit Date *</label>
              <input type="date" className="form-input" required value={nextVisitDate} onChange={e => setNextVisitDate(e.target.value)} />
            </div>
            <div className="form-group" style={{ marginBottom: 0, gridColumn: 'span 2' }}>
              <label className="form-label">Notes</label>
              <input className="form-input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional visit notes…" />
            </div>
          </div>
        </div>

        {/* ── Product lines ── */}
        <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 14 }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span className="card-title">Products Sold</span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select className="form-select" value={sortDir} onChange={e => setSortDir(e.target.value)} style={{ height: 32, fontSize: 12, padding: '0 8px' }}>
                <option value="asc">SKU: First to Last</option>
                <option value="desc">SKU: Last to First</option>
              </select>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={addLine}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Add Line
            </button>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th style={{ width: 110 }}>Qty</th>
                  <th style={{ width: 130 }}>Unit Price</th>
                  <th style={{ width: 44 }} />
                </tr>
              </thead>
              <tbody>
                {lines.map((line, i) => (
                  <tr key={i}>
                    <td>
                      <select className="form-select" value={line.productId} onChange={e => setLine(i, 'productId', e.target.value)}>
                        <option value="">— Select product —</option>
                        {sortedProducts.map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                      </select>
                    </td>
                    <td>
                      <input type="number" min="0.001" step="0.001" className="form-input" placeholder="Qty" value={line.quantity} onChange={e => setLine(i, 'quantity', e.target.value)} />
                    </td>
                    <td>
                      <input type="number" min="0" step="0.01" className="form-input" placeholder="Default" value={line.unitPrice} onChange={e => setLine(i, 'unitPrice', e.target.value)} />
                    </td>
                    <td>
                      {lines.length > 1 && (
                        <button type="button" className="btn btn-ghost btn-icon btn-sm" style={{ color: 'var(--danger)' }} onClick={() => removeLine(i)}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {err && (
          <div className="alert alert-error" style={{ marginBottom: 14 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
            {err}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10 }}>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <><div className="spinner" />Saving…</> : 'Save Draft'}
          </button>
          <Link to="/sales-references" className="btn btn-ghost">Cancel</Link>
        </div>
        <p style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}>
          Saving creates a draft. You can review and submit to generate the invoice on the next screen.
        </p>
      </form>
    </Layout>
  );
}
