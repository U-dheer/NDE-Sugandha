import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useToast } from '../components/Toast';
import { salesReturnUnloadingApi } from '../services/day7';
import { salespersonApi } from '../services/day7';
import { productsApi } from '../services/day3';

const STATUS_BADGE = {
  draft:     'badge-warning',
  approved:  'badge-success',
  cancelled: 'badge-neutral',
};

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function SalesReturnUnloadings() {
  const navigate = useNavigate();
  const toast    = useToast();

  const [srus,     setSrus]    = useState([]);
  const [loading,  setLoading] = useState(true);
  const [filter,   setFilter]  = useState('');    // status filter
  const [search,   setSearch]  = useState('');
  const [page,     setPage]    = useState(1);
  const [rpp,      setRpp]     = useState(10);

  // Create modal state
  const [showCreate, setShowCreate]   = useState(false);
  const [salespersons, setSps]        = useState([]);
  const [products, setProducts]       = useState([]);
  const [cForm, setCForm]             = useState({ salespersonId: '', notes: '', items: [] });
  const [saving, setSaving]           = useState(false);
  const [saveErr, setSaveErr]         = useState('');

  const load = () => {
    setLoading(true);
    salesReturnUnloadingApi.list(filter ? { status: filter } : {})
      .then(r => setSrus(r.data?.srus || []))
      .catch(() => toast('Failed to load SRUs', 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [filter]);

  const openCreate = async () => {
    setSaveErr('');
    if (!salespersons.length) {
      const [spR, prR] = await Promise.all([
        salespersonApi.list({ is_active: 'true' }),
        productsApi.list({ isFinishedGood: 'true', is_active: 'true' }),
      ]);
      setSps(spR.data?.salespersons || []);
      setProducts(prR.data?.products || []);
    }
    setCForm({ salespersonId: '', notes: '', items: [{ productId: '', qtyReturned: '', reason: '' }] });
    setShowCreate(true);
  };

  const addItem = () => setCForm(f => ({ ...f, items: [...f.items, { productId: '', qtyReturned: '', reason: '' }] }));
  const removeItem = (i) => setCForm(f => ({ ...f, items: f.items.filter((_, idx) => idx !== i) }));
  const setItem = (i, k, v) => setCForm(f => ({
    ...f,
    items: f.items.map((it, idx) => idx === i ? { ...it, [k]: v } : it),
  }));

  const onCreateSubmit = async (e) => {
    e.preventDefault();
    setSaveErr('');
    const validItems = cForm.items
      .filter(it => it.productId && Number(it.qtyReturned) > 0)
      .map(it => ({ productId: parseInt(it.productId, 10), qtyReturned: Number(it.qtyReturned), reason: it.reason || null }));
    if (!cForm.salespersonId) { setSaveErr('Select a salesperson'); return; }
    if (!validItems.length)   { setSaveErr('Add at least one valid item'); return; }

    setSaving(true);
    try {
      const res = await salesReturnUnloadingApi.create({
        salespersonId: parseInt(cForm.salespersonId, 10),
        notes: cForm.notes || null,
        items: validItems,
      });
      toast(`${res.data.sru.sru_number} created`, 'success');
      setShowCreate(false);
      load();
    } catch (err) {
      setSaveErr(err.response?.data?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const displayed = useMemo(() =>
    srus.filter(r =>
      !search.trim() ||
      r.sru_number?.toLowerCase().includes(search.toLowerCase()) ||
      r.salesperson_name?.toLowerCase().includes(search.toLowerCase())
    ), [srus, search]);
  const paged = displayed.slice((page - 1) * rpp, page * rpp);

  return (
    <Layout title="Sales Return Unloadings">

      {/* Create modal */}
      {showCreate && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setShowCreate(false)}>
          <div className="drawer" style={{ maxWidth: 540 }}>
            <div className="drawer-header">
              <span className="drawer-title">New Sales Return Unloading</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setShowCreate(false)}>✕</button>
            </div>
            <form onSubmit={onCreateSubmit} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body" style={{ overflowY: 'auto' }}>
                <div className="form-group">
                  <label className="form-label">Salesperson *</label>
                  <select className="form-select" required value={cForm.salespersonId} onChange={e => setCForm(f => ({ ...f, salespersonId: e.target.value }))}>
                    <option value="">— Select rep —</option>
                    {salespersons.map(sp => (
                      <option key={sp.id} value={sp.id}>{sp.full_name || sp.username}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Notes</label>
                  <textarea className="form-textarea" rows={2} value={cForm.notes}
                    onChange={e => setCForm(f => ({ ...f, notes: e.target.value }))} placeholder="Reason for return, batch info…" />
                </div>

                <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '12px 0 8px' }}>
                  Return Items
                </div>

                {cForm.items.map((item, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'flex-start' }}>
                    <select
                      className="form-select"
                      style={{ flex: 2 }}
                      value={item.productId}
                      onChange={e => setItem(idx, 'productId', e.target.value)}
                    >
                      <option value="">— Product —</option>
                      {products.map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                    </select>
                    <input
                      type="number"
                      min="0.001"
                      step="0.001"
                      className="form-input"
                      style={{ flex: 1 }}
                      placeholder="Qty"
                      value={item.qtyReturned}
                      onChange={e => setItem(idx, 'qtyReturned', e.target.value)}
                    />
                    <input
                      className="form-input"
                      style={{ flex: 1.5 }}
                      placeholder="Reason"
                      value={item.reason}
                      onChange={e => setItem(idx, 'reason', e.target.value)}
                    />
                    {cForm.items.length > 1 && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeItem(idx)} style={{ flexShrink: 0 }}>✕</button>
                    )}
                  </div>
                ))}
                <button type="button" className="btn btn-ghost btn-sm" onClick={addItem} style={{ marginTop: 4 }}>
                  + Add item
                </button>

                {saveErr && <div className="alert alert-error" style={{ marginTop: 12 }}>{saveErr}</div>}
              </div>
              <div className="drawer-footer">
                <button type="submit" className="btn btn-primary" disabled={saving} style={{ flex: 1 }}>
                  {saving ? <><div className="spinner" />Saving…</> : 'Create SRU'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setShowCreate(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Page header */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Sales Return Unloadings</h2>
          <p>Physical goods returned from shops — approved SRUs are added to Finished Goods stock</p>
        </div>
        <button className="btn btn-primary" onClick={openCreate}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
          </svg>
          New SRU
        </button>
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input className="form-input" placeholder="Search SRU # or rep…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          <select className="form-select" style={{ flex: '0 0 160px' }} value={filter}
            onChange={e => { setFilter(e.target.value); setPage(1); }}>
            <option value="">All Status</option>
            <option value="draft">Draft</option>
            <option value="approved">Approved</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      {/* Desktop table */}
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
                    <th>SRU #</th>
                    <th>Salesperson</th>
                    <th>Items</th>
                    <th>Status</th>
                    <th>Date</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={6} className="table-empty">
                      {search || filter ? 'No SRUs match your filters' : 'No sales return unloadings yet'}
                    </td></tr>
                  ) : paged.map(r => (
                    <tr key={r.id}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td className="mono text-strong">{r.sru_number}</td>
                      <td>{r.salesperson_name}</td>
                      <td>{r.item_count}</td>
                      <td><span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`}>{r.status}</span></td>
                      <td className="mono" style={{ fontSize: 12 }}>{fmtDate(r.created_at)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/sales-return-unloadings/${r.id}`)}>View</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination total={displayed.length} page={page} rowsPerPage={rpp}
              onPageChange={setPage} onRowsPerPageChange={r => { setRpp(r); setPage(1); }} />
          </>
        )}
      </div>

      {/* Mobile cards */}
      <div className="show-mobile">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {loading ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <div className="spinner" /> Loading…
            </div>
          ) : paged.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>
              {search || filter ? 'No SRUs match your filters' : 'No sales return unloadings yet'}
            </div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(r => (
                  <div key={r.id} className="supplier-card"
                    style={{ borderLeft: `3px solid ${r.status === 'approved' ? 'var(--success)' : r.status === 'cancelled' ? 'var(--text-3)' : 'var(--warning)'}` }}>
                    <div className="supplier-card-header">
                      <span className="supplier-card-name mono">{r.sru_number}</span>
                      <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`}>{r.status}</span>
                    </div>
                    <div className="supplier-card-row"><span className="label">Salesperson</span><span>{r.salesperson_name}</span></div>
                    <div className="supplier-card-row"><span className="label">Items</span><span>{r.item_count}</span></div>
                    <div className="supplier-card-row"><span className="label">Date</span><span className="mono" style={{ fontSize: 12 }}>{fmtDate(r.created_at)}</span></div>
                    <div style={{ marginTop: 8 }}>
                      <button className="btn btn-ghost btn-sm" onClick={() => navigate(`/sales-return-unloadings/${r.id}`)}>View</button>
                    </div>
                  </div>
                ))}
              </div>
              {displayed.length > rpp && (
                <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                  <TablePagination total={displayed.length} page={page} rowsPerPage={rpp}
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
