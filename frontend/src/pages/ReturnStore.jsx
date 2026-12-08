import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import { repShopReturnsApi } from '../services/day9';
import { salespersonApi } from '../services/day7';

const LK = 'Asia/Colombo';

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: LK });
}

const COND = {
  good:   { label: 'Good',   color: '#059669', bg: '#d1fae5' },
  damage: { label: 'Damage', color: '#d97706', bg: '#fef3c7' },
  expire: { label: 'Expire', color: '#dc2626', bg: '#fee2e2' },
};

export default function ReturnStore() {
  const [items,        setItems]       = useState([]);
  const [salespersons, setSalespersons] = useState([]);
  const [loading,      setLoading]     = useState(true);
  const [pdfLoading,   setPdfLoading]  = useState(null); // return_number being generated
  const [error,        setError]       = useState('');

  const [filterCond,  setFilterCond]  = useState('');
  const [filterSpId,  setFilterSpId]  = useState('');
  const [filterStart, setFilterStart] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [filterEnd, setFilterEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [search,    setSearch]    = useState('');

  const load = () => {
    setLoading(true);
    setError('');
    const params = {};
    if (filterSpId)    params.salespersonId = filterSpId;
    if (filterStart)   params.startDate     = filterStart;
    if (filterEnd)     params.endDate       = filterEnd;
    repShopReturnsApi.getReturnStock(params)
      .then(r => setItems(r.data?.items || []))
      .catch(ex => setError(ex.response?.data?.message || 'Failed to load return stock'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    salespersonApi.list()
      .then(r => setSalespersons(r.data?.salespersons || r.data || []))
      .catch(() => {});
  }, []);

  // Reload when server-side filters change
  useEffect(() => { load(); }, [filterSpId, filterStart, filterEnd]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    let list = items;
    if (filterCond) list = list.filter(i => i.condition === filterCond);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(i =>
        (i.return_number || '').toLowerCase().includes(q) ||
        (i.shop_name    || '').toLowerCase().includes(q) ||
        (i.rep_name     || '').toLowerCase().includes(q) ||
        (i.product_name || '').toLowerCase().includes(q) ||
        (i.sku          || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [items, filterCond, search]);

  // Group filtered items by return_number for Disposition PDF button
  const returnIds = useMemo(() => {
    const seen = new Map();
    filtered.forEach(i => {
      if (i.rep_pos_return_id && !seen.has(i.return_number)) {
        seen.set(i.return_number, i.rep_pos_return_id);
      }
    });
    return seen; // Map<return_number, returnId>
  }, [filtered]);

  async function downloadDispositionPdf(returnNumber, returnId) {
    setPdfLoading(returnNumber);
    try {
      const res = await repShopReturnsApi.getDispositionPdfBlob(returnId);
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `disposition-${returnNumber}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (ex) {
      alert(ex.response?.data?.message || 'Failed to generate PDF');
    } finally {
      setPdfLoading(null);
    }
  }

  const condCounts = useMemo(() => {
    const c = { good: 0, damage: 0, expire: 0 };
    filtered.forEach(i => { if (c[i.condition] !== undefined) c[i.condition]++; });
    return c;
  }, [filtered]);

  function printReport() {
    const rowsHtml = filtered.map(item => {
      const cond = COND[item.condition] || { label: item.condition || '—' };
      return `<tr>
        <td>${fmtDate(item.return_date)}</td>
        <td>${item.return_number || `Batch #${item.batch_id}`}</td>
        <td>${item.shop_name || '—'}</td>
        <td>${item.rep_name || '—'}</td>
        <td>${item.product_name || '—'}</td>
        <td>${item.sku || '—'}</td>
        <td style="text-align:right;font-weight:700">${Number(item.qty_available)}</td>
        <td>${cond.label}</td>
        <td>${item.handover_status === 'handovered' ? 'Done' : 'Pending'}</td>
      </tr>`;
    }).join('');
    const w = window.open('', '_blank', 'width=1100,height=750');
    w.document.write(`<!DOCTYPE html><html><head>
      <title>Return Store Report</title>
      <style>
        body{font-family:Arial,sans-serif;font-size:12px;color:#111;margin:20px}
        h2{font-size:16px;margin-bottom:4px}
        p{font-size:11px;color:#555;margin:2px 0 12px}
        table{width:100%;border-collapse:collapse}
        th,td{border:1px solid #ccc;padding:5px 8px;text-align:left}
        th{background:#f1f5f9;font-weight:700;font-size:11px}
        tfoot td{font-weight:700;background:#f8fafc}
        @media print{@page{size:A4 landscape;margin:10mm}}
      </style>
    </head><body>
      <h2>Return Store Report</h2>
      <p>Period: ${filterStart} to ${filterEnd} &nbsp;|&nbsp; Generated: ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}</p>
      <table>
        <thead><tr>
          <th>Date</th><th>Return #</th><th>Shop</th><th>Salesperson</th>
          <th>Product</th><th>SKU</th><th>Qty</th><th>Condition</th><th>Handover</th>
        </tr></thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot><tr>
          <td colspan="6" style="text-align:right">Total Items</td>
          <td style="text-align:right">${filtered.reduce((s, i) => s + Number(i.qty_available || 0), 0)}</td>
          <td colspan="2"></td>
        </tr></tfoot>
      </table>
    </body></html>`);
    w.document.close();
    setTimeout(() => w.print(), 400);
  }

  return (
    <Layout title="Return Store">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 className="page-title">Return Store</h1>
          <p className="page-subtitle">Items currently in return stock awaiting disposition</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn btn-outline btn-sm" onClick={printReport}>Print / PDF</button>
          <button className="btn btn-outline btn-sm" onClick={load} disabled={loading}>
            {loading ? '…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Condition summary cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 20 }}>
        {['good', 'damage', 'expire'].map(c => (
          <div
            key={c}
            className="card"
            onClick={() => setFilterCond(prev => prev === c ? '' : c)}
            style={{
              padding: '14px 18px', textAlign: 'center', cursor: 'pointer',
              border: filterCond === c ? `2px solid ${COND[c].color}` : '2px solid transparent',
              background: filterCond === c ? COND[c].bg : undefined,
            }}
          >
            <div style={{ fontSize: 24, fontWeight: 800, color: COND[c].color }}>{condCounts[c]}</div>
            <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 2 }}>{COND[c].label}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
          <div>
            <label className="form-label">From Date</label>
            <input className="form-control" type="date" value={filterStart} onChange={e => setFilterStart(e.target.value)} />
          </div>
          <div>
            <label className="form-label">To Date</label>
            <input className="form-control" type="date" value={filterEnd} onChange={e => setFilterEnd(e.target.value)} />
          </div>
          <div>
            <label className="form-label">Search</label>
            <input
              className="form-control"
              placeholder="Return #, shop, rep, product…"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <div>
            <label className="form-label">Condition</label>
            <select className="form-control" value={filterCond} onChange={e => setFilterCond(e.target.value)}>
              <option value="">All Conditions</option>
              <option value="good">Good</option>
              <option value="damage">Damage</option>
              <option value="expire">Expire</option>
            </select>
          </div>
          <div>
            <label className="form-label">Salesperson</label>
            <select className="form-control" value={filterSpId} onChange={e => setFilterSpId(e.target.value)}>
              <option value="">All Reps</option>
              {salespersons.map(sp => (
                <option key={sp.id} value={sp.id}>
                  {sp.full_name || sp.username || `SP#${sp.id}`}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 12 }}>{error}</div>}

      {/* Table */}
      <div className="card" style={{ overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>
            <div className="spinner" style={{ margin: '0 auto 12px' }} />
            Loading…
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Date Received</th>
                  <th>Return #</th>
                  <th>Shop</th>
                  <th>Salesperson</th>
                  <th>Product</th>
                  <th>SKU</th>
                  <th style={{ textAlign: 'right' }}>Qty</th>
                  <th>Condition</th>
                  <th>Handover</th>
                  <th>Disposition PDF</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={10} style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-3)' }}>
                      No items in return store
                    </td>
                  </tr>
                )}
                {filtered.map((item) => {
                  const cond = COND[item.condition] || { label: item.condition || '—', color: '#64748b', bg: '#f1f5f9' };
                  const returnId = item.rep_pos_return_id;
                  const isThisPdfLoading = pdfLoading === item.return_number;
                  return (
                    <tr key={item.batch_id}>
                      <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmtDate(item.return_date)}</td>
                      <td>
                        <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>
                          {item.return_number || `Batch #${item.batch_id}`}
                        </span>
                      </td>
                      <td style={{ fontSize: 12 }}>{item.shop_name || '—'}</td>
                      <td style={{ fontSize: 12 }}>{item.rep_name || '—'}</td>
                      <td style={{ fontSize: 12, fontWeight: 600 }}>{item.product_name}</td>
                      <td style={{ fontSize: 11, fontFamily: 'monospace', color: 'var(--text-2)' }}>{item.sku}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700, fontFamily: 'monospace' }}>
                        {Number(item.qty_available)}
                      </td>
                      <td>
                        <span style={{
                          display: 'inline-block', fontSize: 11, fontWeight: 700,
                          padding: '2px 8px', borderRadius: 5,
                          background: cond.bg, color: cond.color,
                        }}>
                          {cond.label}
                        </span>
                      </td>
                      <td>
                        <span style={{
                          fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6,
                          background: item.handover_status === 'handovered' ? '#d1fae5' : '#fef3c7',
                          color: item.handover_status === 'handovered' ? '#059669' : '#d97706',
                        }}>
                          {item.handover_status === 'handovered' ? '✓ Done' : '⏳ Pending'}
                        </span>
                      </td>
                      <td>
                        {returnId ? (
                          <button
                            className="btn btn-outline btn-sm"
                            style={{ fontSize: 11 }}
                            disabled={isThisPdfLoading}
                            onClick={() => downloadDispositionPdf(item.return_number, returnId)}
                          >
                            {isThisPdfLoading ? '…' : '↓ Disposition PDF'}
                          </button>
                        ) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!loading && (
        <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)', textAlign: 'right' }}>
          {filtered.length} item{filtered.length !== 1 ? 's' : ''} in return store
        </div>
      )}
    </Layout>
  );
}
