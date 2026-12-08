import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { useToast } from '../components/Toast';
import { loadingSheetApi } from '../services/day7';
import { productsApi } from '../services/day3';
import { fmtQty } from '../utils';

export default function LoadingSheetEdit() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [sheet,   setSheet]   = useState(null);
  const [items,   setItems]   = useState([]); // [{ product_id, product_name, sku, qty, mktQty, editQty, _new }]
  const [vehicle, setVehicle] = useState('');
  const [notes,   setNotes]   = useState('');
  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);
  const [err,     setErr]     = useState('');

  const [allProducts,  setAllProducts]  = useState([]);
  const [marketingQty, setMarketingQty] = useState({});
  const [addProductId, setAddProductId] = useState('');
  const [addQty,        setAddQty]      = useState('');

  useEffect(() => {
    loadingSheetApi.get(id)
      .then(res => {
        const s = res.data.loadingSheet;
        const its = res.data.items || [];
        if (s.status !== 'draft') {
          toast('Only draft loading sheets can be edited', 'error');
          navigate(`/loading-sheets/${id}`);
          return;
        }
        setSheet(s);
        setVehicle(s.vehicle_number || '');
        setNotes(s.notes || '');
        setItems(its.map(i => ({ ...i, editQty: String(i.quantity_requested ?? '') })));
      })
      .catch(() => {
        setErr('Failed to load loading sheet');
      })
      .finally(() => setLoading(false));
  }, [id]); // eslint-disable-line

  useEffect(() => {
    Promise.all([
      productsApi.list({ is_active: 'true', isFinishedGood: 'true' }),
      loadingSheetApi.getMarketingStock(),
    ])
      .then(([pr, stk]) => {
        setAllProducts(pr.data.products || []);
        setMarketingQty(stk.data.stock || {});
      })
      .catch(() => { setAllProducts([]); });
  }, []);

  const setQty = (productId, val) => {
    setItems(prev => prev.map(i => i.product_id === productId ? { ...i, editQty: val } : i));
  };

  const removeItem = (productId) => {
    setItems(prev => prev.filter(i => i.product_id !== productId));
  };

  const availableToAdd = useMemo(() => {
    const onSheet = new Set(items.map(i => i.product_id));
    return allProducts.filter(p => !onSheet.has(p.id));
  }, [allProducts, items]);

  const addProduct = () => {
    const productId = parseInt(addProductId, 10);
    if (!productId) return;
    const p = allProducts.find(x => x.id === productId);
    if (!p) return;
    setItems(prev => [...prev, {
      product_id: p.id,
      product_name: p.name,
      sku: p.sku,
      marketing_qty_available: marketingQty[p.id] || 0,
      editQty: addQty,
      _new: true,
    }]);
    setAddProductId('');
    setAddQty('');
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setErr('');
    const payload = {
      vehicleNumber: vehicle.trim() || undefined,
      notes: notes.trim() || undefined,
      items: items.map(i => ({
        productId: i.product_id,
        quantityRequested: parseFloat(i.editQty) || 0,
      })).filter(i => i.quantityRequested > 0),
    };
    if (!payload.items.length) {
      setErr('At least one product must have a quantity > 0');
      return;
    }
    setSaving(true);
    try {
      await loadingSheetApi.update(id, payload);
      toast('Loading sheet updated', 'success');
      navigate(`/loading-sheets/${id}`);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Save failed');
    } finally { setSaving(false); }
  };

  if (loading) {
    return (
      <Layout title="Edit Loading Sheet">
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>
          <div className="spinner" style={{ margin: '0 auto 12px' }} /> Loading…
        </div>
      </Layout>
    );
  }

  if (err && !sheet) {
    return (
      <Layout title="Edit Loading Sheet">
        <div className="alert alert-error" style={{ marginBottom: 14 }}>{err}</div>
        <Link to="/loading-sheets" className="btn btn-ghost">← Back</Link>
      </Layout>
    );
  }

  return (
    <Layout title={`Edit ${sheet?.sheet_number || 'Loading Sheet'}`}>
      <div style={{ marginBottom: 12 }}>
        <Link to={`/loading-sheets/${id}`} style={{ fontSize: 13, color: 'var(--text-3)' }}>
          ← {sheet?.sheet_number}
        </Link>
      </div>

      <form onSubmit={handleSave}>
        {/* Header */}
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-title" style={{ marginBottom: 14 }}>Loading Details</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Salesperson</label>
              <input className="form-input" value={sheet?.salesperson_name || ''} disabled style={{ opacity: 0.7 }} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Vehicle Number</label>
              <input className="form-input" value={vehicle} onChange={e => setVehicle(e.target.value)} placeholder="e.g. WP CAB-1234" />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Notes</label>
              <input className="form-input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional notes" />
            </div>
          </div>
        </div>

        {/* Items table */}
        <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 14 }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
            <span className="card-title">Product Quantities</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>SKU</th>
                  <th style={{ textAlign: 'right' }}>Mkt. Stock</th>
                  <th style={{ textAlign: 'right' }}>Requested Qty</th>
                  <th style={{ width: 40 }} />
                </tr>
              </thead>
              <tbody>
                {items.length === 0 ? (
                  <tr><td colSpan={5} className="table-empty">No items</td></tr>
                ) : items.map(it => (
                  <tr key={it.product_id} style={it._new ? { background: 'var(--surface-2)' } : undefined}>
                    <td className="text-strong">
                      {it.product_name}
                      {it._new && <span className="badge badge-success" style={{ marginLeft: 8, fontSize: 10 }}>New</span>}
                    </td>
                    <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{it.sku}</td>
                    <td style={{ textAlign: 'right' }}>{fmtQty(it.marketing_qty_available)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        className="form-input"
                        style={{ width: 110, textAlign: 'right', display: 'inline-block' }}
                        value={it.editQty}
                        onChange={e => setQty(it.product_id, e.target.value)}
                      />
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <button type="button" className="btn btn-ghost btn-sm" title="Remove"
                        onClick={() => removeItem(it.product_id)}>
                        ✕
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Add product */}
          <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="form-group" style={{ marginBottom: 0, flex: '1 1 260px' }}>
              <label className="form-label">Add product</label>
              <select className="form-select" value={addProductId} onChange={e => setAddProductId(e.target.value)}>
                <option value="">— Select product —</option>
                {availableToAdd.map(p => (
                  <option key={p.id} value={p.id}>{p.sku} — {p.name}</option>
                ))}
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0, width: 140 }}>
              <label className="form-label">Quantity</label>
              <input type="number" min="0.001" step="0.001" className="form-input" value={addQty}
                onChange={e => setAddQty(e.target.value)} placeholder="Qty" />
            </div>
            <button type="button" className="btn btn-secondary" disabled={!addProductId || !addQty}
              onClick={addProduct}>
              + Add to sheet
            </button>
          </div>
        </div>

        {err && (
          <div className="alert alert-error" style={{ marginBottom: 14 }}>{err}</div>
        )}

        <div style={{ display: 'flex', gap: 10 }}>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? <><div className="spinner" />Saving…</> : 'Save Changes'}
          </button>
          <Link to={`/loading-sheets/${id}`} className="btn btn-ghost">Cancel</Link>
        </div>
      </form>
    </Layout>
  );
}
