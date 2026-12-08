import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useToast } from '../components/Toast';
import { stockApi } from '../services/day4';
import { salespersonApi } from '../services/day7';
import { useAuth } from '../context/AuthContext';
import { companyLogoPrintHtml } from '../components/CompanyLogo';
import { fmtQty } from '../utils';

const BASE_STORE_TYPES = [
  { value: '',               label: 'All Stores' },
  { value: 'raw_material',   label: 'Raw Material' },
  { value: 'finished_goods', label: 'Finished Goods' },
  { value: 'marketing',      label: 'Marketing' },
  { value: 'rep',            label: 'Rep Van Stock' },
  { value: 'rep_pre',        label: 'Rep Pre-Invoice Stock' },
];

// Store types that are owned by a specific rep (salesperson filter applies).
const REP_OWNED_STORES = ['rep', 'rep_pre'];

const STORE_BADGE = {
  raw_material:   'badge-neutral',
  finished_goods: 'badge-info',
  marketing:      'badge-success',
  rep:            'badge-warning',
  rep_pre:        'badge-info',
};

function PlaceholderImg({ size = 36 }) {
  return (
    <div style={{ width: size, height: size, borderRadius: 'var(--r-sm)', background: 'var(--surface-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.3">
        <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
      </svg>
    </div>
  );
}

function storeBadgeLabel(row) {
  if (row.store_type === 'rep') {
    return row.salesperson_name ? `Rep: ${row.salesperson_name.split(' ')[0]}` : 'Rep Stock';
  }
  if (row.store_type === 'rep_pre') {
    return row.salesperson_name ? `Pre: ${row.salesperson_name.split(' ')[0]}` : 'Pre-Invoice Stock';
  }
  return row.store_type?.replace(/_/g, ' ') || '—';
}


function groupRows(rows) {
  const map = new Map();
  for (const r of rows) {
    const key = `${r.product_id}|${r.store_type}|${r.salesperson_id ?? ''}`;
    if (!map.has(key)) {
      map.set(key, { ...r, qty_available: 0, expiry_date: null, _batches: [], _totalValue: 0 });
    }
    const g = map.get(key);
    const qty = Number(r.qty_available);
    g.qty_available += qty;
    g._totalValue += qty * Number(r.cost_price);
    g._batches.push(r);
    if (r.expiry_date && (!g.expiry_date || new Date(r.expiry_date) < new Date(g.expiry_date))) {
      g.expiry_date = r.expiry_date;
    }
  }
  return [...map.values()].map(g => ({
    ...g,
    cost_price: g.qty_available > 0 ? g._totalValue / g.qty_available : 0,
    batch_count: g._batches.length,
  }));
}

export default function InventoryStock() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canOpeningStock = user?.role === 'admin' || user?.role === 'warehouse';
  const toast   = useToast();

  const [allRows,         setAllRows]         = useState([]);
  const [salespersons,    setSalespersons]     = useState([]);
  const [loading,         setLoading]         = useState(false);
  const [error,           setError]           = useState('');
  const [storeType,       setStoreType]       = useState('');
  const [salespersonId,   setSalespersonId]   = useState('');
  const [expiryWithinDays,setExpiryWithinDays]= useState('');
  const [search,          setSearch]          = useState('');
  const [page,            setPage]            = useState(1);
  const [rowsPerPage,     setRowsPerPage]     = useState(8);

  const [printing,      setPrinting]      = useState(false);

  // Delete batch state (admin only)
  const [deleteTarget,  setDeleteTarget]  = useState(null);
  const [deleteReason,  setDeleteReason]  = useState('');
  const [deleting,      setDeleting]      = useState(false);
  const [deleteError,   setDeleteError]   = useState('');

  // Edit cost price state (admin only)
  const [costTarget,    setCostTarget]    = useState(null);
  const [newCostPrice,  setNewCostPrice]  = useState('');
  const [costSaving,    setCostSaving]    = useState(false);
  const [costError,     setCostError]     = useState('');

  const load = async () => {
    setLoading(true); setError('');
    try {
      const params = {};
      if (storeType)        params.storeType = storeType;
      if (salespersonId && REP_OWNED_STORES.includes(storeType)) params.salespersonId = salespersonId;
      if (expiryWithinDays) params.expiryWithinDays = expiryWithinDays;
      const res = await stockApi.listBatches(params);
      setAllRows(res.data.batches || []);
      setPage(1);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load stock batches');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    salespersonApi.list({ is_active: 'true' }).then(r => setSalespersons(r.data.salespersons || []));
  }, []);

  const groupedRows = groupRows(allRows).filter(r => storeType !== '' || r.store_type !== 'marketing');
  const filteredRows = groupedRows.filter(r => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return r.product_name?.toLowerCase().includes(q)
      || r.category?.toLowerCase().includes(q)
      || r.salesperson_name?.toLowerCase().includes(q);
  });
  const paged = filteredRows.slice((page - 1) * rowsPerPage, page * rowsPerPage);

  const confirmCostEdit = async () => {
    if (!costTarget) return;
    const cost = parseFloat(newCostPrice);
    if (!Number.isFinite(cost) || cost < 0) { setCostError('Enter a valid cost price (≥ 0)'); return; }
    setCostSaving(true); setCostError('');
    try {
      const ids = costTarget._batches.map(b => b.id);
      await stockApi.updateCostPrice(ids, cost);
      toast(`Cost price updated for ${costTarget.product_name}`, 'success');
      setCostTarget(null); setNewCostPrice('');
      await load();
    } catch (err) {
      setCostError(err.response?.data?.message || 'Failed to update');
    } finally { setCostSaving(false); }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    if (!deleteReason.trim()) { setDeleteError('Reason is required'); return; }
    setDeleting(true); setDeleteError('');
    try {
      const ids = deleteTarget._batches.map(b => b.id);
      if (ids.length === 1) {
        await stockApi.deleteBatch(ids[0], deleteReason.trim());
      } else {
        await stockApi.bulkDeleteBatches(ids, deleteReason.trim());
      }
      toast(`${ids.length === 1 ? 'Batch' : `${ids.length} batches`} deleted`, 'success');
      setDeleteTarget(null); setDeleteReason('');
      await load();
    } catch (err) {
      setDeleteError(err.response?.data?.message || 'Failed to delete');
    } finally { setDeleting(false); }
  };

  const handlePrint = async () => {
    setPrinting(true);
    try {
      // Use all currently-loaded rows (respects active store type filter) — fetch fresh to bypass pagination
      const params = {};
      if (storeType)      params.storeType      = storeType;
      if (salespersonId && REP_OWNED_STORES.includes(storeType)) params.salespersonId = salespersonId;
      if (expiryWithinDays) params.expiryWithinDays = expiryWithinDays;
      const res = await stockApi.listBatches(params);
      const allFresh = res.data.batches || [];

      // Apply same marketing exclusion as main table when "All Stores" is selected
      const filtered = allFresh.filter(r => storeType !== '' || r.store_type !== 'marketing');
      const grouped = groupRows(filtered).sort((a, b) => {
        const storeOrder = { raw_material: 0, finished_goods: 1, marketing: 2, rep: 3, rep_pre: 4 };
        const sd = (storeOrder[a.store_type] ?? 9) - (storeOrder[b.store_type] ?? 9);
        if (sd !== 0) return sd;
        return (a.product_name || '').localeCompare(b.product_name || '');
      });

      const totalValue = grouped.reduce((s, r) => s + Number(r.qty_available) * Number(r.cost_price), 0);
      const printDate = new Date().toLocaleString('en-LK');

      const storeLabel = storeType
        ? BASE_STORE_TYPES.find(s => s.value === storeType)?.label || storeType
        : 'All Stores';

      const STORE_COLORS = {
        raw_material:   { bg: '#dbeafe', color: '#1e40af', label: 'Raw Material' },
        finished_goods: { bg: '#d1fae5', color: '#065f46', label: 'Finished Goods' },
        marketing:      { bg: '#ede9fe', color: '#5b21b6', label: 'Marketing' },
        rep:            { bg: '#fef3c7', color: '#92400e', label: 'Rep Van Stock' },
        rep_pre:        { bg: '#e0f2fe', color: '#075985', label: 'Rep Pre-Invoice' },
      };

      const rows = grouped.map((r, i) => {
        const val = (Number(r.qty_available) * Number(r.cost_price)).toLocaleString('en-LK', { minimumFractionDigits: 2 });
        const qty = fmtQty(r.qty_available);
        const expiry = r.expiry_date ? String(r.expiry_date).slice(0, 10) : '—';
        const bg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
        const sc = STORE_COLORS[r.store_type] || { bg: '#f1f5f9', color: '#475569', label: r.store_type };
        const storeBadge = `<span style="background:${sc.bg};color:${sc.color};padding:2px 8px;border-radius:10px;font-size:10px;font-weight:700">${sc.label}</span>`;
        const repName = REP_OWNED_STORES.includes(r.store_type) && r.salesperson_name ? r.salesperson_name : '—';
        return `<tr style="background:${bg}">
          <td style="border:1px solid #e2e8f0;padding:5px 8px;color:#64748b">${i + 1}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 8px;font-weight:600">${r.product_name}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 8px;color:#475569">${r.category || '—'}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 8px">${storeBadge}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 8px;color:#475569">${repName}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 8px;text-align:right;font-weight:700;color:#16a34a">${qty} ${r.unit || ''}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 8px;text-align:right;color:#475569">Rs. ${Number(r.cost_price).toFixed(2)}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 8px;text-align:right;font-weight:700">Rs. ${val}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 8px;color:#475569">${expiry}</td>
        </tr>`;
      }).join('');

      const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Inventory Report</title>
        <style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:Arial,sans-serif;font-size:12px;color:#0f172a;padding:24px}
        table{width:100%;border-collapse:collapse;margin-top:14px}
        th{background:#0f172a;color:#f8fafc;border:1px solid #1e293b;padding:7px 8px;text-align:left;font-size:11px;font-weight:700;white-space:nowrap}
        @media print{.no-print{display:none!important}body{padding:12px}}</style>
        </head><body>
        <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px;padding-bottom:14px;border-bottom:2px solid #0f172a">
          <div>
            ${companyLogoPrintHtml(36)}
            <div style="font-size:14px;font-weight:700;margin-top:3px;color:#1e40af">Inventory Report — ${storeLabel}</div>
            <div style="font-size:11px;color:#64748b;margin-top:5px">Printed: ${printDate} &nbsp;|&nbsp; Total Products: ${grouped.length}</div>
          </div>
          <button class="no-print" onclick="window.print()" style="background:#0f172a;color:#f8fafc;border:none;padding:9px 20px;border-radius:6px;font-size:12px;cursor:pointer;font-weight:700">Print / Save PDF</button>
        </div>
        <table><thead><tr>
          <th style="width:30px">#</th>
          <th>Product</th><th>Category</th><th>Store</th><th>Rep / Owner</th>
          <th style="text-align:right">Qty Available</th>
          <th style="text-align:right">Cost Price</th>
          <th style="text-align:right">Total Value</th>
          <th>Expiry</th>
        </tr></thead><tbody>${rows}</tbody></table>
        <div style="margin-top:16px;display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:12px">
          <span>Total Unique Products: <strong style="color:#0f172a">${grouped.length}</strong></span>
          <span style="font-size:13px;font-weight:800;color:#0f172a">Total Value: Rs. ${totalValue.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</span>
        </div>
        </body></html>`;

      const w = window.open('', '_blank', 'width=1100,height=750');
      w.document.write(html);
      w.document.close();
      w.focus();
    } catch {
      toast('Failed to load print data', 'error');
    } finally {
      setPrinting(false);
    }
  };

  const isExpired      = d => d && new Date(d) < new Date();
  const isExpiringSoon = d => { if (!d) return false; const diff = (new Date(d) - new Date()) / 86400000; return diff >= 0 && diff <= 30; };

  const ExpiryCell = ({ date }) => {
    if (!date) return <span className="text-muted">—</span>;
    const expired = isExpired(date); const soon = isExpiringSoon(date);
    return (
      <span style={{ color: expired ? 'var(--danger)' : soon ? 'var(--warning)' : 'var(--text-2)' }}>
        {String(date).slice(0, 10)}
        {expired && <span className="badge badge-danger" style={{ marginLeft: 6 }}>Expired</span>}
        {!expired && soon && <span className="badge badge-warning" style={{ marginLeft: 6 }}>Soon</span>}
      </span>
    );
  };

  return (
    <Layout title="Inventory Stock">

      {/* ── Delete Batch Modal (admin only) ── */}
      {deleteTarget && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && !deleting && setDeleteTarget(null)}>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 'var(--r-lg)', padding: 28, width: 440, maxWidth: '90vw', boxShadow: 'var(--shadow-xl)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(239,68,68,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--danger)" strokeWidth="2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>
                  {deleteTarget.batch_count === 1 ? 'Delete Stock Batch' : `Delete All ${deleteTarget.batch_count} Batches`}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                  {deleteTarget.product_name}
                  {deleteTarget.batch_count === 1 && <> — <span className="mono">{deleteTarget._batches[0].batch_no}</span></>}
                </div>
              </div>
            </div>
            <div style={{ background: 'var(--surface-2)', borderRadius: 'var(--r-md)', padding: '10px 14px', marginBottom: 16, fontSize: 12, color: 'var(--text-2)' }}>
              This will zero out <strong>{fmtQty(deleteTarget.qty_available)} {deleteTarget.unit}</strong> across <strong>{deleteTarget.batch_count} batch{deleteTarget.batch_count !== 1 ? 'es' : ''}</strong> from <strong style={{ textTransform: 'capitalize' }}>{deleteTarget.store_type?.replace(/_/g, ' ')}</strong> store and log an audit record. The action cannot be undone.
            </div>
            <div className="form-group" style={{ marginBottom: 16 }}>
              <label className="form-label">Reason *</label>
              <textarea className="form-textarea" rows={2} placeholder="e.g. Wrong store entry — batch voided"
                value={deleteReason} onChange={e => { setDeleteReason(e.target.value); setDeleteError(''); }} />
            </div>
            {deleteError && (
              <div className="alert alert-error" style={{ marginBottom: 12 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                {deleteError}
              </div>
            )}
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-danger" style={{ flex: 1 }} onClick={confirmDelete} disabled={deleting}>
                {deleting ? <><div className="spinner" />Deleting…</> : 'Delete Batch'}
              </button>
              <button className="btn btn-ghost" onClick={() => { setDeleteTarget(null); setDeleteReason(''); setDeleteError(''); }} disabled={deleting}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Edit Cost Price Modal (admin only) ── */}
      {costTarget && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && !costSaving && setCostTarget(null)}>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 'var(--r-lg)', padding: 28, width: 400, maxWidth: '90vw', boxShadow: 'var(--shadow-xl)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(245,166,35,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f5a623" strokeWidth="2" strokeLinecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>Edit Cost Price</div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                  {costTarget.product_name} · {costTarget.batch_count} batch{costTarget.batch_count !== 1 ? 'es' : ''}
                </div>
              </div>
            </div>
            <div style={{ background: 'var(--surface-2)', borderRadius: 'var(--r-md)', padding: '10px 14px', marginBottom: 16, fontSize: 12, color: 'var(--text-2)' }}>
              Current: <strong>Rs. {Number(costTarget.cost_price).toFixed(2)}</strong> per unit &nbsp;·&nbsp;
              Qty: <strong>{fmtQty(costTarget.qty_available)} {costTarget.unit}</strong>
            </div>
            <div className="form-group" style={{ marginBottom: 16 }}>
              <label className="form-label">New Cost Price (Rs) *</label>
              <input
                className="form-input"
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={newCostPrice}
                onChange={e => { setNewCostPrice(e.target.value); setCostError(''); }}
                autoFocus
              />
              {newCostPrice && Number.isFinite(parseFloat(newCostPrice)) && (
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                  Total value will be: Rs. {(parseFloat(newCostPrice) * Number(costTarget.qty_available)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              )}
            </div>
            {costError && (
              <div className="alert alert-error" style={{ marginBottom: 12 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                {costError}
              </div>
            )}
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={confirmCostEdit} disabled={costSaving}>
                {costSaving ? <><div className="spinner" />Saving…</> : 'Update Cost Price'}
              </button>
              <button className="btn btn-ghost" onClick={() => { setCostTarget(null); setNewCostPrice(''); setCostError(''); }} disabled={costSaving}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Stock Batches</h2>
          <p>FIFO inventory across all store types including rep/agent vehicle stock</p>
        </div>
        <div className="page-header-actions">
          <button onClick={handlePrint} disabled={printing} className="btn btn-ghost btn-sm">
            {printing ? <><div className="spinner" />Loading…</> : (
              <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>Print Report</>
            )}
          </button>
          {canOpeningStock && (
            <Link to="/opening-stock" className="btn btn-primary">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Opening Stock
            </Link>
          )}
        </div>
      </div>

      {/* ── Filters ── */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div className="page-filter-grid" style={{ marginBottom: 14 }}>
          <div className="form-group">
            <label className="form-label">Search</label>
            <div className="search-input-wrap">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <input className="form-input" placeholder="Product, batch or rep…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label">Store Type</label>
            <select className="form-select" value={storeType} onChange={e => { setStoreType(e.target.value); setSalespersonId(''); }}>
              {BASE_STORE_TYPES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          {REP_OWNED_STORES.includes(storeType) && (
            <div className="form-group">
              <label className="form-label">Salesperson</label>
              <select className="form-select" value={salespersonId} onChange={e => setSalespersonId(e.target.value)}>
                <option value="">All Reps</option>
                {salespersons.map(sp => (
                  <option key={sp.id} value={sp.id}>{sp.full_name} ({sp.kind.replace('_', ' ')})</option>
                ))}
              </select>
            </div>
          )}
          <div className="form-group">
            <label className="form-label">Expiry Within (days)</label>
            <input className="form-input" placeholder="e.g. 30" value={expiryWithinDays} onChange={e => setExpiryWithinDays(e.target.value)} />
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button onClick={load} className="btn btn-primary">Apply Filters</button>
          <button onClick={() => { setStoreType(''); setSalespersonId(''); setExpiryWithinDays(''); setSearch(''); setPage(1); }} className="btn btn-ghost btn-sm">Reset</button>
          {error && <span style={{ fontSize: 13, color: 'var(--danger)' }}>{error}</span>}
        </div>
      </div>

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <div className="spinner" /> Loading batches…
        </div>
      ) : (
        <>
          {/* ── Desktop table ── */}
          <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Product</th>
                    <th>Category</th>
                    <th>Batches</th>
                    <th>Store Type</th>
                    <th>Rep / Owner</th>
                    <th style={{ textAlign: 'right' }}>Qty Available</th>
                    <th style={{ textAlign: 'right' }}>Cost Price</th>
                    <th>Expiry Date</th>
                    {isAdmin && <th style={{ width: 80 }} />}
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={isAdmin ? 10 : 9} className="table-empty">
                      {allRows.length === 0 ? 'No stock batches — use Opening Stock (draft → approve) or approve a GRN' : 'No results match your search'}
                    </td></tr>
                  ) : paged.map(r => (
                    <tr key={`${r.product_id}-${r.store_type}-${r.salesperson_id ?? ''}`}>
                      <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.sku || '—'}</td>
                      <td className="text-strong">{r.product_name}</td>
                      <td style={{ fontSize: 12 }}>{r.category || <span className="text-muted">—</span>}</td>
                      <td className="mono" style={{ fontSize: 12 }}>{r.batch_count}</td>
                      <td>
                        <span className={`badge ${STORE_BADGE[r.store_type] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>
                          {storeBadgeLabel(r)}
                        </span>
                      </td>
                      <td style={{ fontSize: 12 }}>
                        {r.salesperson_name
                          ? <span>{r.salesperson_name}<br/><span style={{ color: 'var(--text-3)', fontSize: 11 }}>{r.salesperson_kind?.replace('_', ' ')}</span></span>
                          : <span className="text-muted">—</span>}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <span style={{ fontWeight: 700, color: r.reorder_level > 0 && r.qty_available < r.reorder_level ? 'var(--danger)' : 'var(--success)' }}>
                          {fmtQty(r.qty_available)} {r.unit}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }} className="mono">Rs. {Number(r.cost_price).toFixed(2)}</td>
                      <td><ExpiryCell date={r.expiry_date} /></td>
                      {isAdmin && (
                        <td>
                          <div style={{ display: 'flex', gap: 2, justifyContent: 'flex-end', alignItems: 'center' }}>
                            <button className="btn btn-ghost btn-icon btn-sm"
                              title="Edit cost price"
                              onClick={() => { setCostTarget(r); setNewCostPrice(Number(r.cost_price).toFixed(2)); setCostError(''); }}
                              style={{ color: '#f5a623', opacity: 0.8 }}
                              onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                              onMouseLeave={e => e.currentTarget.style.opacity = '0.8'}>
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                            </button>
                            <button className="btn btn-ghost btn-icon btn-sm"
                              title={r.batch_count === 1 ? 'Delete batch' : `Delete all ${r.batch_count} batches`}
                              onClick={() => { setDeleteTarget(r); setDeleteReason(''); setDeleteError(''); }}
                              style={{ color: 'var(--danger)', opacity: 0.7 }}
                              onMouseEnter={e => e.currentTarget.style.opacity = '1'}
                              onMouseLeave={e => e.currentTarget.style.opacity = '0.7'}>
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination total={filteredRows.length} page={page} rowsPerPage={rowsPerPage}
              onPageChange={setPage} onRowsPerPageChange={rpp => { setRowsPerPage(rpp); setPage(1); }} />
          </div>

          {/* ── Mobile cards ── */}
          <div className="show-mobile">
            {paged.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>
                {allRows.length === 0 ? 'No stock batches found' : 'No results match your search'}
              </div>
            ) : (
              <div className="supplier-cards">
                {paged.map(r => (
                  <div key={`${r.product_id}-${r.store_type}-${r.salesperson_id ?? ''}`} className="supplier-card">
                    <div className="supplier-card-header">
                      <div>
                        <div className="supplier-card-name">{r.product_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                          {r.sku && <span className="mono">{r.sku}</span>}
                          {r.sku && r.category && ' · '}
                          {r.category}
                        </div>
                      </div>
                      <span className={`badge ${STORE_BADGE[r.store_type] || 'badge-neutral'}`} style={{ textTransform: 'capitalize', flexShrink: 0 }}>
                        {storeBadgeLabel(r)}
                      </span>
                    </div>
                    <div className="supplier-card-row"><span className="label">Batches</span><span className="mono">{r.batch_count}</span></div>
                    {r.salesperson_name && (
                      <div className="supplier-card-row"><span className="label">Rep</span><span>{r.salesperson_name}</span></div>
                    )}
                    <div className="supplier-card-row">
                      <span className="label">Qty Available</span>
                      <span style={{ fontWeight: 700, color: r.reorder_level > 0 && r.qty_available < r.reorder_level ? 'var(--danger)' : 'var(--success)' }}>{fmtQty(r.qty_available)} {r.unit}</span>
                    </div>
                    <div className="supplier-card-row"><span className="label">Cost Price</span><span className="mono">Rs. {Number(r.cost_price).toFixed(2)}</span></div>
                    <div className="supplier-card-row"><span className="label">Expiry</span><ExpiryCell date={r.expiry_date} /></div>
                  </div>
                ))}
              </div>
            )}
            {filteredRows.length > 0 && (
              <div className="card" style={{ padding: 0, overflow: 'hidden', marginTop: 8 }}>
                <TablePagination total={filteredRows.length} page={page} rowsPerPage={rowsPerPage}
                  onPageChange={setPage} onRowsPerPageChange={rpp => { setRowsPerPage(rpp); setPage(1); }} />
              </div>
            )}
          </div>
        </>
      )}
    </Layout>
  );
}
