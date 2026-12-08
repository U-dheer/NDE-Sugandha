import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { repShopReturnsApi } from '../services/day9';
import { salespersonApi, shopApi } from '../services/day7';

const LK = 'Asia/Colombo';

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: LK });
}

function fmtMoney(n) {
  if (n == null || isNaN(Number(n))) return '—';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function round2(x) { return Math.round(Number(x) * 100) / 100; }

function lineValue(qty, mrp, discountPct) {
  const d = Number(discountPct) || 0;
  return round2(Number(qty) * Number(mrp) * (1 - Math.min(100, Math.max(0, d)) / 100));
}

const STATUS_BADGE = {
  pending:  { cls: 'badge-warning', label: 'Pending' },
  approved: { cls: 'badge-success', label: 'Approved' },
  rejected: { cls: 'badge-neutral', label: 'Rejected' },
};

const COND_COLORS = {
  good:   { color: '#059669', bg: '#d1fae5', label: 'Good' },
  damage: { color: '#d97706', bg: '#fef3c7', label: 'Damage' },
  expire: { color: '#dc2626', bg: '#fee2e2', label: 'Expire' },
};

// ─── Create Panel ───────────────────────────────────────────────────────────

function CreatePanel({ salespersons, allShops, onClose, onCreated }) {
  const [selSpId,    setSelSpId]    = useState('');
  const [selShopId,  setSelShopId]  = useState('');
  const [catalog,    setCatalog]    = useState([]);
  const [catLoading, setCatLoading] = useState(false);
  const [catErr,     setCatErr]     = useState('');
  const [discountPct, setDiscountPct] = useState(0);

  const [search,    setSearch]    = useState('');
  const [selProd,   setSelProd]   = useState(null);
  const [mrp,       setMrp]       = useState('');
  const [qtyCases,  setQtyCases]  = useState('');
  const [qtyPcs,    setQtyPcs]    = useState('');
  const [condition, setCondition] = useState('good');
  const [cart,      setCart]      = useState([]);
  const [repNotes,  setRepNotes]  = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitErr,  setSubmitErr]  = useState('');
  const [done,       setDone]       = useState(null);

  // Shops for selected salesperson — filter by sp assignment if possible, else show all
  const shopsForSp = allShops;

  useEffect(() => {
    if (!selShopId) { setCatalog([]); return; }
    setCatLoading(true);
    setCatErr('');
    repShopReturnsApi.catalog(selShopId)
      .then(r => {
        setCatalog(r.data?.products || []);
        setDiscountPct(Number(r.data?.category_discount_percent || 0));
      })
      .catch(ex => setCatErr(ex.response?.data?.message || 'Failed to load products'))
      .finally(() => setCatLoading(false));
  }, [selShopId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return catalog.slice(0, 80);
    return catalog.filter(p => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q));
  }, [catalog, search]);

  function pickProd(p) {
    setSelProd(p);
    setMrp(p.mrp > 0 ? String(p.mrp) : '');
    setQtyCases('');
    setQtyPcs('');
    setCondition('good');
  }

  function addToCart() {
    if (!selProd) return;
    const cs = Math.max(1, Number(selProd.case_size || 1));
    const qty = round2((Number(qtyCases) || 0) * cs + (Number(qtyPcs) || 0));
    if (qty <= 0) return;
    const m = Number(mrp);
    if (!Number.isFinite(m) || m < 0) return;
    setCart(c => [...c, {
      key: `${selProd.id}-${Date.now()}`,
      productId: selProd.id,
      productName: selProd.name,
      sku: selProd.sku,
      caseSize: cs,
      qtyCases: Number(qtyCases) || 0,
      qtyPieces: Number(qtyPcs) || 0,
      qty,
      mrp: m,
      lineTotal: lineValue(qty, m, discountPct),
      condition,
    }]);
    setSelProd(null); setMrp(''); setQtyCases(''); setQtyPcs('');
  }

  const cartTotal = useMemo(() => round2(cart.reduce((s, l) => s + l.lineTotal, 0)), [cart]);

  async function handleSubmit() {
    if (!selSpId)      { setSubmitErr('Select a salesperson'); return; }
    if (!selShopId)    { setSubmitErr('Select a shop'); return; }
    if (!cart.length)  { setSubmitErr('Add at least one product'); return; }
    if (!repNotes.trim()) { setSubmitErr('Enter a return reason'); return; }
    setSubmitting(true);
    setSubmitErr('');
    try {
      const res = await repShopReturnsApi.create({
        shopId: parseInt(selShopId, 10),
        salespersonId: parseInt(selSpId, 10),
        repNotes: repNotes.trim(),
        lines: cart.map(l => ({
          productId: l.productId,
          qtyCases: l.qtyCases,
          qtyPieces: l.qtyPieces,
          mrp: l.mrp,
          condition: l.condition,
        })),
      });
      setDone(res.data?.return);
      onCreated();
    } catch (ex) {
      setSubmitErr(ex.response?.data?.message || 'Failed to create return');
    } finally {
      setSubmitting(false);
    }
  }

  if (done) {
    return (
      <div style={{ padding: 32, textAlign: 'center' }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>✓</div>
        <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 6, color: 'var(--success)' }}>Return Created</div>
        <div style={{ color: 'var(--text-2)', marginBottom: 4 }}>{done.return_number}</div>
        <div style={{ color: 'var(--text-2)', marginBottom: 24 }}>Total: {fmtMoney(done.total_amount)}</div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          <button className="btn btn-outline" onClick={() => { setDone(null); setCart([]); setSelSpId(''); setSelShopId(''); setRepNotes(''); }}>New Return</button>
          <button className="btn btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Salesperson + Shop */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
        <div>
          <label className="form-label">Salesperson *</label>
          <select className="form-control" value={selSpId} onChange={e => { setSelSpId(e.target.value); setSelShopId(''); setCart([]); setCatalog([]); }}>
            <option value="">— Select Rep —</option>
            {salespersons.map(sp => (
              <option key={sp.id} value={sp.id}>{sp.full_name || sp.username || `SP#${sp.id}`}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="form-label">Shop *</label>
          <select className="form-control" value={selShopId} onChange={e => { setSelShopId(e.target.value); setCart([]); setCatalog([]); }} disabled={!selSpId}>
            <option value="">— Select Shop —</option>
            {shopsForSp.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      </div>

      {/* Product picker */}
      {selShopId && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ padding: '10px 14px', background: 'var(--bg-body)', borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: 13 }}>
            Add Products
          </div>
          <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {catErr && <div className="alert alert-error">{catErr}</div>}
            {catLoading ? <div style={{ color: 'var(--text-3)', fontSize: 13 }}>Loading products…</div> : (
              <>
                <input
                  className="form-control"
                  placeholder="Search product or SKU…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  style={{ fontSize: 13 }}
                />
                {!selProd && (
                  <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    {filtered.length === 0 && (
                      <div style={{ padding: '12px 14px', color: 'var(--text-3)', fontSize: 13 }}>No products found</div>
                    )}
                    {filtered.map(p => (
                      <div
                        key={p.id}
                        style={{ padding: '8px 14px', cursor: 'pointer', borderBottom: '1px solid var(--border)', fontSize: 13 }}
                        className="hover-row"
                        onClick={() => pickProd(p)}
                      >
                        <span style={{ fontWeight: 700 }}>{p.name}</span>
                        <span style={{ color: 'var(--text-3)', marginLeft: 8, fontSize: 11 }}>{p.sku}</span>
                        <span style={{ float: 'right', color: 'var(--text-2)', fontSize: 12 }}>Rs {Number(p.mrp || 0).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}

                {selProd && (
                  <div style={{ background: 'var(--bg-body)', borderRadius: 8, padding: 12, border: '1px solid var(--border)' }}>
                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>{selProd.name} <span style={{ fontWeight: 400, fontSize: 11, color: 'var(--text-3)' }}>{selProd.sku}</span></div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 8 }}>
                      <div>
                        <label className="form-label" style={{ fontSize: 11 }}>Cases</label>
                        <input className="form-control" type="number" min="0" value={qtyCases} onChange={e => setQtyCases(e.target.value)} placeholder="0" style={{ fontSize: 13 }} />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: 11 }}>Pieces</label>
                        <input className="form-control" type="number" min="0" value={qtyPcs} onChange={e => setQtyPcs(e.target.value)} placeholder="0" style={{ fontSize: 13 }} />
                      </div>
                      <div>
                        <label className="form-label" style={{ fontSize: 11 }}>MRP</label>
                        <input className="form-control" type="number" min="0" value={mrp} onChange={e => setMrp(e.target.value)} style={{ fontSize: 13 }} />
                      </div>
                    </div>
                    {/* Condition */}
                    <div style={{ marginBottom: 10 }}>
                      <label className="form-label" style={{ fontSize: 11 }}>Condition</label>
                      <div style={{ display: 'flex', gap: 8 }}>
                        {['good', 'damage', 'expire'].map(c => {
                          const col = COND_COLORS[c];
                          const active = condition === c;
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setCondition(c)}
                              style={{
                                padding: '4px 14px', borderRadius: 8, fontSize: 12, fontWeight: 700, border: '2px solid',
                                borderColor: active ? col.color : 'var(--border)',
                                background: active ? col.bg : 'transparent',
                                color: active ? col.color : 'var(--text-2)',
                                cursor: 'pointer',
                              }}
                            >
                              {col.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button className="btn btn-primary" style={{ fontSize: 13 }} onClick={addToCart}>Add</button>
                      <button className="btn btn-outline" style={{ fontSize: 13 }} onClick={() => setSelProd(null)}>Cancel</button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Cart */}
      {cart.length > 0 && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ padding: '10px 14px', background: 'var(--bg-body)', borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: 13, display: 'flex', justifyContent: 'space-between' }}>
            <span>Cart ({cart.length})</span>
            <span style={{ color: 'var(--text-2)' }}>Total: {fmtMoney(cartTotal)}</span>
          </div>
          {cart.map(line => {
            const cond = COND_COLORS[line.condition] || {};
            return (
              <div key={line.key} style={{ padding: '8px 14px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
                <div>
                  <span style={{ fontWeight: 700 }}>{line.productName}</span>
                  <span style={{ marginLeft: 8, padding: '1px 8px', borderRadius: 6, fontSize: 11, fontWeight: 700, background: cond.bg, color: cond.color }}>
                    {cond.label}
                  </span>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>
                    {line.qtyCases > 0 ? `${line.qtyCases}cs` : ''}{line.qtyCases > 0 && line.qtyPieces > 0 ? ' + ' : ''}{line.qtyPieces > 0 ? `${line.qtyPieces}pcs` : ''} × Rs {line.mrp.toFixed(2)} = {fmtMoney(line.lineTotal)}
                  </div>
                </div>
                <button className="btn-icon" style={{ color: 'var(--danger)', fontSize: 16 }} onClick={() => setCart(c => c.filter(x => x.key !== line.key))}>×</button>
              </div>
            );
          })}
        </div>
      )}

      {/* Notes */}
      {selShopId && (
        <div>
          <label className="form-label">Return Reason *</label>
          <textarea className="form-control" rows={2} value={repNotes} onChange={e => setRepNotes(e.target.value)} placeholder="Reason for return…" style={{ resize: 'vertical' }} />
        </div>
      )}

      {submitErr && <div className="alert alert-error">{submitErr}</div>}

      <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
        <button className="btn btn-outline" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={handleSubmit} disabled={submitting}>
          {submitting ? 'Creating…' : 'Create Return'}
        </button>
      </div>
    </div>
  );
}

// ─── Main Page ───────────────────────────────────────────────────────────────

const PAGE_SIZE = 20;

export default function AdminRepReturns() {
  const navigate = useNavigate();
  const [rows,        setRows]        = useState([]);
  const [loading,     setLoading]     = useState(false);
  const [error,       setError]       = useState('');
  const [pdfLoading,  setPdfLoading]  = useState(null);

  const [salespersons, setSalespersons] = useState([]);
  const [allShops,     setAllShops]     = useState([]);

  // Filters
  const [filterSpId,    setFilterSpId]    = useState('');
  const [filterShopId,  setFilterShopId]  = useState('');
  const [filterStatus,  setFilterStatus]  = useState('');
  const [filterStart,   setFilterStart]   = useState('');
  const [filterEnd,     setFilterEnd]     = useState('');
  const [filterPeriod,  setFilterPeriod]  = useState('this_month');
  const [search,        setSearch]        = useState('');
  const [page,          setPage]          = useState(1);

  const [showCreate, setShowCreate] = useState(false);

  function applyPeriod(period) {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    if (period === 'today') {
      const d = now.toISOString().slice(0, 10);
      setFilterStart(d); setFilterEnd(d);
    } else if (period === 'this_week') {
      const day = now.getDay();
      const mon = new Date(now);
      mon.setDate(now.getDate() - (day === 0 ? 6 : day - 1));
      setFilterStart(mon.toISOString().slice(0, 10));
      setFilterEnd(now.toISOString().slice(0, 10));
    } else if (period === 'this_month') {
      const last = new Date(y, m + 1, 0).toISOString().slice(0, 10);
      setFilterStart(`${y}-${String(m + 1).padStart(2, '0')}-01`);
      setFilterEnd(last);
    } else if (period === 'last_month') {
      const start = new Date(y, m - 1, 1);
      const end = new Date(y, m, 0);
      setFilterStart(start.toISOString().slice(0, 10));
      setFilterEnd(end.toISOString().slice(0, 10));
    }
  }

  useEffect(() => { applyPeriod('this_month'); }, []);

  useEffect(() => {
    salespersonApi.list({ is_active: 'true' })
      .then(r => setSalespersons(r.data?.salespersons || []))
      .catch(() => {});
    shopApi.list({ is_active: 'true', limit: 500 })
      .then(r => setAllShops(r.data?.shops || []))
      .catch(() => {});
  }, []);

  function refresh() {
    setLoading(true);
    setError('');
    const params = { limit: 500 };
    if (filterSpId)   params.salespersonId = filterSpId;
    if (filterShopId) params.shopId        = filterShopId;
    if (filterStatus) params.status        = filterStatus;
    if (filterStart)  params.startDate     = filterStart;
    if (filterEnd)    params.endDate       = filterEnd;
    repShopReturnsApi.list(params)
      .then(r => setRows(r.data?.returns || []))
      .catch(ex => setError(ex.response?.data?.message || 'Failed to load'))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterSpId, filterShopId, filterStatus, filterStart, filterEnd]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(r =>
      r.return_number?.toLowerCase().includes(q) ||
      r.shop_name?.toLowerCase().includes(q) ||
      r.rep_name?.toLowerCase().includes(q) ||
      (r.products_summary || '').toLowerCase().includes(q)
    );
  }, [rows, search]);

  // Summary counts
  const counts = useMemo(() => ({
    total:    rows.length,
    pending:  rows.filter(r => r.status === 'pending').length,
    approved: rows.filter(r => r.status === 'approved').length,
    rejected: rows.filter(r => r.status === 'rejected').length,
  }), [rows]);

  const totalAmount = useMemo(() =>
    filtered.reduce((s, r) => s + Number(r.total_amount || 0), 0),
    [filtered]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = useMemo(() =>
    filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filtered, page]
  );

  useEffect(() => setPage(1), [filterSpId, filterShopId, filterStatus, filterPeriod, filterStart, filterEnd, search]);

  async function downloadDispositionPdf(returnId, returnNumber) {
    setPdfLoading(returnId);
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

  function printReport() {
    const totalAmt = filtered.reduce((s, r) => s + Number(r.total_amount || 0), 0);
    const PERIOD_LABELS = { today: 'Today', this_week: 'This Week', this_month: 'This Month', last_month: 'Last Month', custom: `${filterStart} to ${filterEnd}` };
    const rowsHtml = filtered.map(r => {
      const sb = STATUS_BADGE[r.status] || { label: r.status };
      return `<tr>
        <td>${r.return_number || ''}</td>
        <td>${fmtDate(r.created_at)}</td>
        <td>${r.rep_name || '—'}</td>
        <td>${r.shop_name || '—'}</td>
        <td>${r.products_summary || '—'}</td>
        <td style="text-align:right;font-weight:700">${fmtMoney(r.total_amount)}</td>
        <td>${sb.label}</td>
      </tr>`;
    }).join('');
    const w = window.open('', '_blank', 'width=1100,height=750');
    w.document.write(`<!DOCTYPE html><html><head>
      <title>Rep Shop Returns Report</title>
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
      <h2>Rep Shop Returns Report</h2>
      <p>Period: ${PERIOD_LABELS[filterPeriod] || ''} &nbsp;|&nbsp; Generated: ${new Date().toLocaleString('en-GB', { timeZone: 'Asia/Colombo' })}</p>
      <table>
        <thead><tr><th>Return #</th><th>Date</th><th>Salesperson</th><th>Shop</th><th>Products</th><th>Amount</th><th>Status</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot><tr>
          <td colspan="5" style="text-align:right">Total (${filtered.length} returns)</td>
          <td style="text-align:right">${fmtMoney(totalAmt)}</td>
          <td></td>
        </tr></tfoot>
      </table>
    </body></html>`);
    w.document.close();
    setTimeout(() => w.print(), 400);
  }

  return (
    <Layout title="Rep Returns">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 className="page-title">Rep Shop Returns</h1>
          <p className="page-subtitle">All rep returns across all shops and salespersons</p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn btn-outline" onClick={printReport}>Print Report</button>
          <button className="btn btn-outline" onClick={() => navigate('/return-store')}>Return Store</button>
          <button className="btn btn-primary" onClick={() => setShowCreate(true)}>+ New Return</button>
        </div>
      </div>

      {/* Summary cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 12, marginBottom: 20 }}>
        {[
          { label: 'Total', value: counts.total, color: 'var(--primary)', big: true },
          { label: 'Pending', value: counts.pending, color: '#d97706', big: true },
          { label: 'Approved', value: counts.approved, color: '#059669', big: true },
          { label: 'Rejected', value: counts.rejected, color: '#94a3b8', big: true },
          { label: 'Total Amount', value: fmtMoney(totalAmount), color: '#1d4ed8', big: false },
        ].map(card => (
          <div key={card.label} className="card" style={{ padding: '14px 18px', textAlign: 'center' }}>
            <div style={{ fontSize: card.big ? 24 : 16, fontWeight: 800, color: card.color }}>{card.value}</div>
            <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 2 }}>{card.label}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: 16, marginBottom: 16 }}>
        {/* Period selector */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)', marginRight: 4 }}>Period:</span>
          {[
            { key: 'today',      label: 'Today' },
            { key: 'this_week',  label: 'This Week' },
            { key: 'this_month', label: 'This Month' },
            { key: 'last_month', label: 'Last Month' },
            { key: 'custom',     label: 'Custom' },
          ].map(p => (
            <button
              key={p.key}
              type="button"
              onClick={() => { setFilterPeriod(p.key); if (p.key !== 'custom') applyPeriod(p.key); }}
              style={{
                padding: '4px 14px', borderRadius: 20, fontSize: 12, fontWeight: 600, border: '2px solid', cursor: 'pointer',
                borderColor: filterPeriod === p.key ? 'var(--primary)' : 'var(--border)',
                background:  filterPeriod === p.key ? 'var(--primary)' : 'transparent',
                color:       filterPeriod === p.key ? '#fff' : 'var(--text-2)',
              }}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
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
          <div>
            <label className="form-label">Shop</label>
            <select className="form-control" value={filterShopId} onChange={e => setFilterShopId(e.target.value)}>
              <option value="">All Shops</option>
              {allShops.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="form-label">Status</label>
            <select className="form-control" value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
              <option value="">All Status</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>
          <div>
            <label className="form-label">From Date</label>
            <input
              className="form-control" type="date" value={filterStart}
              disabled={filterPeriod !== 'custom'}
              onChange={e => { setFilterStart(e.target.value); setFilterPeriod('custom'); }}
            />
          </div>
          <div>
            <label className="form-label">To Date</label>
            <input
              className="form-control" type="date" value={filterEnd}
              disabled={filterPeriod !== 'custom'}
              onChange={e => { setFilterEnd(e.target.value); setFilterPeriod('custom'); }}
            />
          </div>
          <div>
            <label className="form-label">Search</label>
            <input className="form-control" placeholder="Return#, shop, rep, product…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
        </div>
        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'flex-end' }}>
          <button className="btn btn-outline btn-sm" onClick={refresh}>Refresh</button>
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
                  <th>Return #</th>
                  <th>Date</th>
                  <th>Salesperson</th>
                  <th>Shop</th>
                  <th>Products</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Status</th>
                  <th>Handover</th>
                  <th>Process</th>
                  <th>Conditions</th>
                  <th>Disposition PDF</th>
                </tr>
              </thead>
              <tbody>
                {paged.length === 0 && (
                  <tr>
                    <td colSpan={11} style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-3)' }}>
                      No returns found for the selected filters
                    </td>
                  </tr>
                )}
                {paged.map(row => {
                  const sb = STATUS_BADGE[row.status] || { cls: 'badge-neutral', label: row.status };
                  const conditions = (row.stock_lines || [])
                    .map(l => l.condition)
                    .filter(Boolean)
                    .filter((v, i, a) => a.indexOf(v) === i);
                  return (
                    <tr key={row.id}>
                      <td><span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>{row.return_number}</span></td>
                      <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmtDate(row.created_at)}</td>
                      <td style={{ fontSize: 12 }}>{row.rep_name || '—'}</td>
                      <td style={{ fontSize: 12 }}>{row.shop_name}</td>
                      <td style={{ fontSize: 11, color: 'var(--text-2)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {row.products_summary || '—'}
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, fontSize: 13, fontFamily: 'monospace' }}>
                        {fmtMoney(row.total_amount)}
                      </td>
                      <td><span className={`badge ${sb.cls}`}>{sb.label}</span></td>
                      <td>
                        <span style={{
                          fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6,
                          background: row.handover_status === 'handovered' ? '#d1fae5' : '#fef3c7',
                          color: row.handover_status === 'handovered' ? '#059669' : '#d97706',
                        }}>
                          {row.handover_status === 'handovered' ? '✓ Done' : '⏳ Pending'}
                        </span>
                      </td>
                      <td>
                        <span style={{
                          fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6,
                          background: row.processing_status === 'processed' ? '#d1fae5' : '#f1f5f9',
                          color: row.processing_status === 'processed' ? '#059669' : '#64748b',
                        }}>
                          {row.processing_status === 'processed' ? '✓ Processed' : 'Unprocessed'}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {conditions.length === 0 && <span style={{ fontSize: 11, color: 'var(--text-3)' }}>—</span>}
                          {conditions.map(c => {
                            const col = COND_COLORS[c] || {};
                            return (
                              <span key={c} style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 5, background: col.bg, color: col.color }}>
                                {col.label}
                              </span>
                            );
                          })}
                        </div>
                      </td>
                      <td>
                        {row.status === 'approved' ? (
                          <button
                            className="btn btn-outline btn-sm"
                            style={{ fontSize: 11 }}
                            disabled={pdfLoading === row.id}
                            onClick={() => downloadDispositionPdf(row.id, row.return_number)}
                          >
                            {pdfLoading === row.id ? '…' : '↓ Disposition PDF'}
                          </button>
                        ) : <span style={{ fontSize: 11, color: 'var(--text-3)' }}>—</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {!loading && filtered.length > 0 && (
                <tfoot>
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'right', fontWeight: 700, fontSize: 12, color: 'var(--text-2)' }}>
                      Grand Total ({filtered.length} returns)
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 800, fontSize: 13, fontFamily: 'monospace', color: 'var(--primary)' }}>
                      {fmtMoney(totalAmount)}
                    </td>
                    <td colSpan={5} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>

      {/* Pagination + totals */}
      {!loading && (
        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
            {filtered.length === 0
              ? 'No returns found'
              : `Showing ${(page - 1) * PAGE_SIZE + 1}–${(page - 1) * PAGE_SIZE + paged.length} of ${filtered.length} returns`}
            {filtered.length !== rows.length && ` (filtered from ${rows.length})`}
          </div>
          {totalPages > 1 && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <button
                className="btn btn-outline btn-sm"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
              >
                ← Prev
              </button>
              <span style={{ fontSize: 12, color: 'var(--text-2)', minWidth: 90, textAlign: 'center' }}>
                Page {page} of {totalPages}
              </span>
              <button
                className="btn btn-outline btn-sm"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
              >
                Next →
              </button>
            </div>
          )}
        </div>
      )}

      {/* Create panel modal */}
      {showCreate && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', justifyContent: 'flex-end' }}
          onClick={e => { if (e.target === e.currentTarget) setShowCreate(false); }}
        >
          <div style={{
            width: '100%', maxWidth: 640, background: 'var(--bg-elevated)', height: '100%',
            overflowY: 'auto', boxShadow: '-4px 0 24px rgba(0,0,0,0.15)', display: 'flex', flexDirection: 'column',
          }}>
            <div style={{ padding: '18px 22px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'sticky', top: 0, background: 'var(--bg-elevated)', zIndex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: 17 }}>New Rep Return</div>
              <button className="btn-icon" style={{ fontSize: 22, lineHeight: 1 }} onClick={() => setShowCreate(false)}>×</button>
            </div>
            <div style={{ padding: '20px 22px', flex: 1 }}>
              <CreatePanel
                salespersons={salespersons}
                allShops={allShops}
                onClose={() => setShowCreate(false)}
                onCreated={() => { refresh(); }}
              />
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
