import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useToast } from '../components/Toast';
import {
  createUnloadingOffline,
  listRepStockForUnloading,
  listSalespersons,
} from '../offline/repositories/unloading.repo';
import { isOfflineWarehouseEnabled } from '../offline/featureFlags';
import { useOffline } from '../context/OfflineContext';
import { useFormDraft } from '../utils';

const DRAFT_INIT_UN = { salespersonId: '', notes: '' };

function statusDiff(count, inStock) {
  const diff = Number(count || 0) - Number(inStock || 0);
  if (!count && count !== 0) return null;
  return diff;
}

function StatusBadge({ count, inStock }) {
  const diff = statusDiff(count, inStock);
  if (diff === null) return <span style={{ color: 'var(--text-3)' }}>—</span>;
  if (diff === 0) return <span style={{ color: 'var(--success)', fontWeight: 700 }}>0</span>;
  if (diff < 0) return <span style={{ color: 'var(--danger)', fontWeight: 700 }}>{diff}</span>;
  return <span style={{ color: 'var(--warning)', fontWeight: 700 }}>+{diff}</span>;
}

export default function UnloadingNew() {
  const navigate = useNavigate();
  const toast = useToast();
  const { isOnline } = useOffline();

  const [salespersons,  setSalespersons]  = useState([]);
  const [repStock,      setRepStock]      = useState([]);
  const [stockLoading,  setStockLoading]  = useState(false);
  const [stockNotice,   setStockNotice]   = useState('');
  const [stockError,    setStockError]    = useState('');
  const [saving,        setSaving]        = useState(false);
  const [err,           setErr]           = useState('');

  const [draft, setDraft, clearDraft] = useFormDraft('unloading-new', DRAFT_INIT_UN);
  const { salespersonId, notes } = draft;
  const setSalespersonId = (v) => setDraft(d => ({ ...d, salespersonId: v }));
  const setNotes         = (v) => setDraft(d => ({ ...d, notes: v }));

  useEffect(() => {
    listSalespersons()
      .then(({ salespersons: list }) => setSalespersons(list))
      .catch(() => setSalespersons([]));
    if (draft.salespersonId) loadRepStock(draft.salespersonId);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const loadRepStock = async (spId) => {
    if (!spId) { setRepStock([]); return; }
    setStockLoading(true);
    setStockNotice('');
    setStockError('');
    try {
      const { products, fromCache } = await listRepStockForUnloading(spId);
      setRepStock(products.map((p) => ({ ...p, count: p.count ?? '' })));
      if (fromCache && isOfflineWarehouseEnabled() && products.length > 0) {
        setStockNotice('Showing rep stock from last sync — counts may be outdated');
      }
      if (fromCache && products.length === 0) {
        setStockError(
          'No rep stock in offline cache. While online: approve a loading sheet for this rep, open New Unloading once (to refresh cache), then try offline again.'
        );
      }
    } catch {
      setStockError('Failed to load rep stock');
    } finally { setStockLoading(false); }
  };

  const onRepChange = (e) => {
    const v = e.target.value;
    setSalespersonId(v);
    setRepStock([]); setErr('');
    loadRepStock(v);
  };

  const setCount = (productId, val) =>
    setRepStock(rows => rows.map(r => r.product_id === productId ? { ...r, count: val } : r));

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!salespersonId) { setErr('Please select a salesperson'); return; }
    if (repStock.length === 0) { setErr('No stock available for this rep'); return; }
    setErr(''); setSaving(true);
    try {
      const items = repStock
        .filter(r => r.count !== '' && parseFloat(r.count) >= 0)
        .map(r => ({ productId: r.product_id, qtyReturned: parseFloat(r.count) || 0 }));
      if (!items.length) {
        setErr('Enter at least one product count before saving');
        setSaving(false);
        return;
      }
      const { unloading, queued } = await createUnloadingOffline({
        salespersonId: parseInt(salespersonId, 10),
        notes: notes || undefined,
        items,
      });
      clearDraft();
      if (queued) {
        toast('Saved offline — will sync when back online', 'success');
        navigate('/unloadings');
      } else {
        navigate(`/unloadings/${unloading.id}`);
        toast('Draft saved. You can open it anytime to edit counts until it is approved.', 'success');
      }
    } catch (ex) {
      setErr(ex.response?.data?.message || ex.message || 'Create failed');
    } finally { setSaving(false); }
  };

  const selectedRep = salespersons.find(s => String(s.id) === String(salespersonId));
  const hasAnyCount = repStock.some(r => r.count !== '');

  return (
    <Layout title="New Unloading">
      <div style={{ marginBottom: 12 }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate('/unloadings')}>← Unloadings</button>
      </div>

      <form onSubmit={onSubmit}>
        {/* Rep + Notes */}
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 14 }}>
            Sales Rep
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Salesperson *</label>
              <select className="form-select" value={salespersonId} onChange={onRepChange} required>
                <option value="">— Select rep —</option>
                {salespersons.map(sp => (
                  <option key={sp.id} value={sp.id}>
                    {sp.full_name} ({(sp.kind || '').replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Notes</label>
              <input className="form-input" placeholder="Optional notes…" value={notes} onChange={e => setNotes(e.target.value)} />
            </div>
          </div>
        </div>

        {/* Stock count table */}
        {salespersonId && (
          <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 16 }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span className="card-title">By System Stock</span>
                {selectedRep && (
                  <span style={{ marginLeft: 10, fontSize: 12, color: 'var(--text-3)' }}>— {selectedRep.full_name}</span>
                )}
              </div>
              {repStock.length > 0 && (
                <span style={{ fontSize: 11, color: 'var(--text-3)', background: 'var(--surface-2)', padding: '3px 10px', borderRadius: 20 }}>
                  {repStock.length} product{repStock.length !== 1 ? 's' : ''}
                </span>
              )}
            </div>

            {stockNotice && (
              <div style={{ padding: '12px 16px 0' }}>
                <div className="alert alert-warning" style={{ marginBottom: 0 }}>{stockNotice}</div>
              </div>
            )}
            {stockError && (
              <div style={{ padding: stockNotice ? '12px 16px' : '20px 16px' }}>
                <div className="alert alert-error" style={{ marginBottom: 0 }}>{stockError}</div>
              </div>
            )}
            {stockLoading ? (
              <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <div className="spinner" /> Loading stock…
              </div>
            ) : repStock.length === 0 && !stockError ? (
              <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)' }}>This rep has no stock on hand</div>
            ) : repStock.length > 0 ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>SKU</th>
                      <th style={{ textAlign: 'right' }}>In Stock</th>
                      <th style={{ textAlign: 'right' }}>
                        Count
                        <span style={{ display: 'block', fontSize: 10, fontWeight: 400, color: 'var(--text-3)', marginTop: 1 }}>physical count</span>
                      </th>
                      <th style={{ textAlign: 'right' }}>
                        Status
                        <span style={{ display: 'block', fontSize: 10, fontWeight: 400, color: 'var(--text-3)', marginTop: 1 }}>auto</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {repStock.map(r => {
                      const countVal = parseFloat(r.count);
                      const overLimit = r.count !== '' && countVal > r.total_qty + 1e-9;
                      return (
                        <tr key={r.product_id}>
                          <td className="text-strong">{r.product_name}</td>
                          <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.sku}</td>
                          <td style={{ textAlign: 'right', fontWeight: 600, color: 'var(--text-2)' }}>
                            {r.total_qty} <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{r.unit}</span>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <input
                              type="number" min="0" step="0.001"
                              className="form-input"
                              style={{ width: 110, textAlign: 'right', borderColor: overLimit ? 'var(--danger)' : undefined }}
                              placeholder="—"
                              value={r.count}
                              onChange={e => setCount(r.product_id, e.target.value)}
                            />
                          </td>
                          <td style={{ textAlign: 'right', minWidth: 60 }}>
                            <StatusBadge count={r.count !== '' ? countVal : null} inStock={r.total_qty} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        )}

        {err && (
          <div className="alert alert-error" style={{ marginBottom: 14 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
            {err}
          </div>
        )}

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="submit" className="btn btn-warning"
            disabled={saving || !salespersonId || repStock.length === 0}
            style={{ background: 'var(--warning)', color: '#000', fontWeight: 700, minWidth: 160 }}>
            {saving ? <><div className="spinner" />Saving…</> : 'Save as Draft'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/unloadings')}>Cancel</button>
        </div>
      </form>
    </Layout>
  );
}
