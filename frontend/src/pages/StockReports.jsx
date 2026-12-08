import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { stockApi } from '../services/day4';
import { fmtQty } from '../utils';

const STORE_TYPES = [
  { value: '',               label: 'All Stores' },
  { value: 'raw_material',   label: 'Raw Material' },
  { value: 'finished_goods', label: 'Finished Goods' },
  { value: 'marketing',      label: 'Marketing' },
];

const AGE_CONFIG = [
  { max: 30,       label: 'Fresh',  badge: 'badge-success' },
  { max: 90,       label: 'Normal', badge: 'badge-info' },
  { max: 180,      label: 'Aging',  badge: 'badge-warning' },
  { max: Infinity, label: 'Old',    badge: 'badge-danger' },
];

function ageConfig(days) {
  return AGE_CONFIG.find(c => days <= c.max) || AGE_CONFIG[AGE_CONFIG.length - 1];
}

const PlaceholderImg = ({ size = 36 }) => (
  <div style={{ width: size, height: size, borderRadius: 'var(--r-sm)', background: 'var(--surface-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.3">
      <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
    </svg>
  </div>
);

function StatCard({ label, value, sub, color }) {
  return (
    <div className="stat-card" style={{ padding: '16px' }}>
      <div className="stat-info">
        <div className="stat-label">{label}</div>
        <div style={{ fontSize: '22px', fontWeight: '800', color: color || 'var(--text-1)', letterSpacing: '-0.5px' }}>{value}</div>
        {sub && <div style={{ fontSize: '11px', color: 'var(--text-3)', marginTop: '2px' }}>{sub}</div>}
      </div>
    </div>
  );
}

async function downloadXlsx(url, filename) {
  const token = sessionStorage.getItem('token');
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error('Download failed');
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function StockReports() {
  const [category,  setCategory]  = useState('');
  const [storeType, setStoreType] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate,   setEndDate]   = useState('');

  const [balance,  setBalance]  = useState([]);
  const [aging,    setAging]    = useState([]);
  const [lowStock, setLowStock] = useState([]);
  const [lowStockStoreType, setLowStockStoreType] = useState('marketing');
  const [activeTab, setActiveTab] = useState('balance');

  const [loadingBalance,  setLoadingBalance]  = useState(false);
  const [loadingAging,    setLoadingAging]    = useState(false);
  const [loadingLowStock, setLoadingLowStock] = useState(false);
  const [balanceLoaded,   setBalanceLoaded]   = useState(false);
  const [agingLoaded,     setAgingLoaded]     = useState(false);
  const [lowStockLoaded,  setLowStockLoaded]  = useState(false);
  const [dlBalance,       setDlBalance]       = useState(false);
  const [dlAging,         setDlAging]         = useState(false);
  const [dlLowStock,      setDlLowStock]      = useState(false);
  const [lsPage,          setLsPage]          = useState(1);
  const [lsRpp,           setLsRpp]           = useState(8);

  const [balPage, setBalPage] = useState(1);
  const [balRpp,  setBalRpp]  = useState(8);
  const [agePage, setAgePage] = useState(1);
  const [ageRpp,  setAgeRpp]  = useState(8);

  const params = {
    ...(category  ? { category }  : {}),
    ...(storeType ? { storeType } : {}),
    ...(startDate ? { startDate } : {}),
    ...(endDate   ? { endDate }   : {}),
  };

  const loadBalance = async () => {
    setLoadingBalance(true);
    try {
      const res = await stockApi.balanceReport(params);
      setBalance(res.data.report || []);
      setBalPage(1);
      setBalanceLoaded(true);
      setActiveTab('balance');
    } finally { setLoadingBalance(false); }
  };

  const loadAging = async () => {
    setLoadingAging(true);
    try {
      const res = await stockApi.agingReport(params);
      setAging(res.data.report || []);
      setAgePage(1);
      setAgingLoaded(true);
      setActiveTab('aging');
    } finally { setLoadingAging(false); }
  };

  const loadLowStock = async () => {
    setLoadingLowStock(true);
    try {
      const res = await stockApi.lowStockReport({ storeType: lowStockStoreType, ...(category ? { category } : {}) });
      setLowStock(res.data.report || []);
      setLsPage(1);
      setLowStockLoaded(true);
      setActiveTab('low-stock');
    } finally { setLoadingLowStock(false); }
  };

  useEffect(() => { loadBalance(); }, []);

  const balTotal    = balance.length;
  const balProducts = new Set(balance.map(r => r.product_id)).size;
  const balTotalQty = balance.reduce((s, r) => s + Number(r.qty_available), 0);
  const balTotalVal = balance.reduce((s, r) => s + Number(r.batch_value || 0), 0);

  const ageOld      = aging.filter(r => r.age_days > 180).length;
  const ageAging    = aging.filter(r => r.age_days > 90 && r.age_days <= 180).length;
  const ageFresh    = aging.filter(r => r.age_days <= 30).length;
  const ageTotalVal = aging.reduce((s, r) => s + Number(r.batch_value || 0), 0);

  const balPaged = balance.slice((balPage - 1) * balRpp, balPage * balRpp);
  const agePaged = aging.slice((agePage - 1) * ageRpp,  agePage * ageRpp);
  const lsPaged  = lowStock.slice((lsPage - 1) * lsRpp, lsPage * lsRpp);
  const lsTotalShortage = lowStock.reduce((s, r) => s + Number(r.shortage || 0), 0);

  const isExpired      = (d) => d && new Date(d) < new Date();
  const isExpiringSoon = (d) => {
    if (!d) return false;
    const diff = (new Date(d) - new Date()) / 86400000;
    return diff >= 0 && diff <= 30;
  };

  const ExpiryCell = ({ date }) => {
    if (!date) return <span className="text-muted">—</span>;
    const expired = isExpired(date);
    const soon    = isExpiringSoon(date);
    return (
      <span style={{ color: expired ? 'var(--danger)' : soon ? 'var(--warning)' : 'var(--text-2)' }}>
        {String(date).slice(0, 10)}
        {expired && <span className="badge badge-danger" style={{ marginLeft: 6 }}>Expired</span>}
        {!expired && soon && <span className="badge badge-warning" style={{ marginLeft: 6 }}>Soon</span>}
      </span>
    );
  };

  return (
    <Layout title="Stock Reports">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Stock Reports</h2>
          <p>Balance and aging analysis across inventory</p>
        </div>
      </div>

      {/* Filters */}
      <div className="card" style={{ marginBottom: 18 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 14 }}>
          Report Filters
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 16 }}>
          <div className="form-group">
            <label className="form-label">Category</label>
            <input className="form-input" placeholder="e.g. Spices" value={category} onChange={e => setCategory(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label">Store Type</label>
            <select className="form-select" value={storeType} onChange={e => setStoreType(e.target.value)}>
              {STORE_TYPES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Batch Created From</label>
            <input type="date" className="form-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label">Batch Created To</label>
            <input type="date" className="form-input" value={endDate} onChange={e => setEndDate(e.target.value)} />
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <button onClick={loadBalance} disabled={loadingBalance} className="btn btn-primary">
            {loadingBalance ? <><div className="spinner" />Loading…</> : (
              <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>Load Balance</>
            )}
          </button>
          <button onClick={loadAging} disabled={loadingAging} className="btn btn-secondary">
            {loadingAging ? <><div className="spinner" />Loading…</> : (
              <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>Load Aging</>
            )}
          </button>
          <div style={{ height: 20, width: 1, background: 'var(--border)', margin: '0 4px' }} />
          <button disabled={!balanceLoaded || dlBalance} className="btn btn-ghost btn-sm" style={{ opacity: balanceLoaded ? 1 : 0.4 }}
            onClick={async () => { setDlBalance(true); try { await downloadXlsx(stockApi.balanceXlsxUrl(params), 'stock-balance.xlsx'); } catch { alert('Download failed'); } finally { setDlBalance(false); } }}>
            {dlBalance ? <><div className="spinner" />Downloading…</> : (
              <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>Balance (.xlsx)</>
            )}
          </button>
          <button disabled={!agingLoaded || dlAging} className="btn btn-ghost btn-sm" style={{ opacity: agingLoaded ? 1 : 0.4 }}
            onClick={async () => { setDlAging(true); try { await downloadXlsx(stockApi.agingXlsxUrl(params), 'stock-aging.xlsx'); } catch { alert('Download failed'); } finally { setDlAging(false); } }}>
            {dlAging ? <><div className="spinner" />Downloading…</> : (
              <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>Aging (.xlsx)</>
            )}
          </button>
        </div>

        {/* Low Stock section */}
        <div style={{ borderTop: '1px solid var(--border)', marginTop: 16, paddingTop: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)', letterSpacing: '0.06em', textTransform: 'uppercase', marginBottom: 12 }}>
            Low Stock / Re-Order Report
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Store Type</label>
              <select className="form-select" style={{ minWidth: 160 }} value={lowStockStoreType} onChange={e => setLowStockStoreType(e.target.value)}>
                <option value="marketing">Marketing</option>
                <option value="raw_material">Raw Material</option>
                <option value="finished_goods">Finished Goods</option>
                <option value="rep">Rep Stock</option>
              </select>
            </div>
            <button onClick={loadLowStock} disabled={loadingLowStock} className="btn btn-danger">
              {loadingLowStock ? <><div className="spinner" />Loading…</> : (
                <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>Load Low Stock</>
              )}
            </button>
            <button disabled={!lowStockLoaded || dlLowStock} className="btn btn-ghost btn-sm" style={{ opacity: lowStockLoaded ? 1 : 0.4 }}
              onClick={async () => { setDlLowStock(true); try { await downloadXlsx(stockApi.lowStockXlsxUrl({ storeType: lowStockStoreType, ...(category ? { category } : {}) }), 'low-stock-report.xlsx'); } catch { alert('Download failed'); } finally { setDlLowStock(false); } }}>
              {dlLowStock ? <><div className="spinner" />Downloading…</> : (
                <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>Low Stock (.xlsx)</>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs">
        <button className={`tab-btn${activeTab === 'balance' ? ' active' : ''}`} onClick={() => setActiveTab('balance')}>
          Balance Report {balance.length > 0 && <span className="badge badge-accent" style={{ marginLeft: 8 }}>{balance.length}</span>}
        </button>
        <button className={`tab-btn${activeTab === 'aging' ? ' active' : ''}`} onClick={() => setActiveTab('aging')}>
          Aging Report {aging.length > 0 && <span className="badge badge-accent" style={{ marginLeft: 8 }}>{aging.length}</span>}
        </button>
        <button className={`tab-btn${activeTab === 'low-stock' ? ' active' : ''}`} onClick={() => setActiveTab('low-stock')}>
          Low Stock {lowStock.length > 0 && <span className="badge badge-danger" style={{ marginLeft: 8 }}>{lowStock.length}</span>}
        </button>
      </div>

      {/* ── Balance Report ── */}
      {activeTab === 'balance' && (
        <>
          {balance.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, margin: '18px 0' }}>
              <StatCard label="Total Batches"    value={balTotal} />
              <StatCard label="Unique Products"  value={balProducts} />
              <StatCard label="Total Stock Qty"  value={balTotalQty.toFixed(2)} />
              <StatCard label="Total Stock Value" value={`Rs. ${balTotalVal.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`} color="var(--accent)" />
            </div>
          )}

          {loadingBalance ? (
            <div className="card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <div className="spinner" /> Loading balance report…
            </div>
          ) : (
            <>
              {/* Desktop */}
              <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: 52 }}>Image</th>
                        <th>Product</th>
                        <th>Category</th>
                        <th>Batch No</th>
                        <th>Store Type</th>
                        <th style={{ textAlign: 'right' }}>Qty Available</th>
                        <th style={{ textAlign: 'right' }}>Cost Price</th>
                        <th style={{ textAlign: 'right' }}>Batch Value</th>
                        <th>Expiry Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {balPaged.length === 0 ? (
                        <tr><td colSpan={9} className="table-empty">No stock found — adjust filters and click Load Balance</td></tr>
                      ) : balPaged.map(r => (
                        <tr key={r.stock_batch_id}>
                          <td>{r.image ? <img src={r.image} alt={r.product_name} style={{ width: 36, height: 36, objectFit: 'cover', borderRadius: 'var(--r-sm)', border: '1px solid var(--border)' }} /> : <PlaceholderImg />}</td>
                          <td className="text-strong">{r.product_name}</td>
                          <td>{r.category || <span className="text-muted">—</span>}</td>
                          <td className="mono">{r.batch_no || <span className="text-muted">—</span>}</td>
                          <td><span className="badge badge-neutral" style={{ textTransform: 'capitalize' }}>{r.store_type?.replace(/_/g, ' ')}</span></td>
                          <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtQty(r.qty_available)} {r.unit}</td>
                          <td style={{ textAlign: 'right' }} className="mono">Rs. {Number(r.cost_price).toFixed(2)}</td>
                          <td style={{ textAlign: 'right' }} className="mono">Rs. {Number(r.batch_value || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                          <td><ExpiryCell date={r.expiry_date} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination total={balance.length} page={balPage} rowsPerPage={balRpp} onPageChange={setBalPage} onRowsPerPageChange={rpp => { setBalRpp(rpp); setBalPage(1); }} />
              </div>

              {/* Mobile */}
              <div className="show-mobile">
                {balPaged.length === 0 ? (
                  <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>No stock found — adjust filters and click Load Balance</div>
                ) : (
                  <div className="supplier-cards">
                    {balPaged.map(r => (
                      <div key={r.stock_batch_id} className="supplier-card">
                        <div className="supplier-card-header">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            {r.image ? <img src={r.image} alt={r.product_name} style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 'var(--r-sm)', border: '1px solid var(--border)', flexShrink: 0 }} /> : <PlaceholderImg size={40} />}
                            <span className="supplier-card-name">{r.product_name}</span>
                          </div>
                          <span className="badge badge-neutral" style={{ textTransform: 'capitalize' }}>{r.store_type?.replace(/_/g, ' ')}</span>
                        </div>
                        {r.category && <div className="supplier-card-row"><span className="label">Category</span><span>{r.category}</span></div>}
                        <div className="supplier-card-row"><span className="label">Batch No</span><span className="mono">{r.batch_no || '—'}</span></div>
                        <div className="supplier-card-row">
                          <span className="label">Qty Available</span>
                          <span style={{ fontWeight: 700 }}>{fmtQty(r.qty_available)} {r.unit}</span>
                        </div>
                        <div className="supplier-card-row">
                          <span className="label">Cost Price</span>
                          <span className="mono">Rs. {Number(r.cost_price).toFixed(2)}</span>
                        </div>
                        <div className="supplier-card-row">
                          <span className="label">Batch Value</span>
                          <span className="mono" style={{ fontWeight: 700, color: 'var(--accent)' }}>Rs. {Number(r.batch_value || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</span>
                        </div>
                        {r.expiry_date && (
                          <div className="supplier-card-row">
                            <span className="label">Expiry</span>
                            <ExpiryCell date={r.expiry_date} />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {balance.length > 0 && (
                  <div className="card" style={{ padding: 0, overflow: 'hidden', marginTop: 8 }}>
                    <TablePagination total={balance.length} page={balPage} rowsPerPage={balRpp} onPageChange={setBalPage} onRowsPerPageChange={rpp => { setBalRpp(rpp); setBalPage(1); }} />
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}

      {/* ── Aging Report ── */}
      {activeTab === 'aging' && (
        <>
          {aging.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, margin: '18px 0' }}>
              <StatCard label="Fresh (≤30 days)"    value={ageFresh}  color="var(--success)" />
              <StatCard label="Aging (91–180 days)"  value={ageAging}  color="var(--warning)" />
              <StatCard label="Old (180+ days)"      value={ageOld}    color="var(--danger)"  />
              <StatCard label="Total Stock Value"    value={`Rs. ${ageTotalVal.toLocaleString('en-LK', { minimumFractionDigits: 2 })}`} color="var(--accent)" />
            </div>
          )}

          {loadingAging ? (
            <div className="card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <div className="spinner" /> Loading aging report…
            </div>
          ) : (
            <>
              {/* Desktop */}
              <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ width: 52 }}>Image</th>
                        <th>Product</th>
                        <th>Batch No</th>
                        <th>Store Type</th>
                        <th style={{ textAlign: 'right' }}>Age (days)</th>
                        <th style={{ textAlign: 'right' }}>Qty Available</th>
                        <th style={{ textAlign: 'right' }}>Batch Value</th>
                        <th>Expiry Date</th>
                        <th>Age Group</th>
                      </tr>
                    </thead>
                    <tbody>
                      {agePaged.length === 0 ? (
                        <tr><td colSpan={9} className="table-empty">No data — adjust filters and click Load Aging</td></tr>
                      ) : agePaged.map(r => {
                        const cfg = ageConfig(Number(r.age_days));
                        return (
                          <tr key={r.stock_batch_id}>
                            <td>{r.image ? <img src={r.image} alt={r.product_name} style={{ width: 36, height: 36, objectFit: 'cover', borderRadius: 'var(--r-sm)', border: '1px solid var(--border)' }} /> : <PlaceholderImg />}</td>
                            <td className="text-strong">{r.product_name}</td>
                            <td className="mono">{r.batch_no || <span className="text-muted">—</span>}</td>
                            <td><span className="badge badge-neutral" style={{ textTransform: 'capitalize' }}>{r.store_type?.replace(/_/g, ' ')}</span></td>
                            <td style={{ textAlign: 'right' }}>
                              <span style={{ fontWeight: 700, color: Number(r.age_days) > 180 ? 'var(--danger)' : Number(r.age_days) > 90 ? 'var(--warning)' : 'var(--text-2)' }}>{r.age_days}</span>
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtQty(r.qty_available)} {r.unit}</td>
                            <td style={{ textAlign: 'right' }} className="mono">Rs. {Number(r.batch_value || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                            <td><ExpiryCell date={r.expiry_date} /></td>
                            <td><span className={`badge ${cfg.badge}`}>{cfg.label}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <TablePagination total={aging.length} page={agePage} rowsPerPage={ageRpp} onPageChange={setAgePage} onRowsPerPageChange={rpp => { setAgeRpp(rpp); setAgePage(1); }} />
              </div>

              {/* Mobile */}
              <div className="show-mobile">
                {agePaged.length === 0 ? (
                  <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>No data — adjust filters and click Load Aging</div>
                ) : (
                  <div className="supplier-cards">
                    {agePaged.map(r => {
                      const cfg = ageConfig(Number(r.age_days));
                      const ageDaysColor = Number(r.age_days) > 180 ? 'var(--danger)' : Number(r.age_days) > 90 ? 'var(--warning)' : 'var(--text-2)';
                      return (
                        <div key={r.stock_batch_id} className="supplier-card" style={{ borderLeft: `3px solid ${Number(r.age_days) > 180 ? 'var(--danger)' : Number(r.age_days) > 90 ? 'var(--warning)' : 'var(--success)'}` }}>
                          <div className="supplier-card-header">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              {r.image ? <img src={r.image} alt={r.product_name} style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 'var(--r-sm)', border: '1px solid var(--border)', flexShrink: 0 }} /> : <PlaceholderImg size={40} />}
                              <span className="supplier-card-name">{r.product_name}</span>
                            </div>
                            <span className={`badge ${cfg.badge}`}>{cfg.label}</span>
                          </div>
                          <div className="supplier-card-row"><span className="label">Batch No</span><span className="mono">{r.batch_no || '—'}</span></div>
                          <div className="supplier-card-row">
                            <span className="label">Store Type</span>
                            <span className="badge badge-neutral" style={{ textTransform: 'capitalize' }}>{r.store_type?.replace(/_/g, ' ')}</span>
                          </div>
                          <div className="supplier-card-row">
                            <span className="label">Age</span>
                            <span style={{ fontWeight: 700, color: ageDaysColor }}>{r.age_days} days</span>
                          </div>
                          <div className="supplier-card-row">
                            <span className="label">Qty Available</span>
                            <span style={{ fontWeight: 600 }}>{fmtQty(r.qty_available)} {r.unit}</span>
                          </div>
                          <div className="supplier-card-row">
                            <span className="label">Batch Value</span>
                            <span className="mono" style={{ fontWeight: 700, color: 'var(--accent)' }}>Rs. {Number(r.batch_value || 0).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</span>
                          </div>
                          {r.expiry_date && (
                            <div className="supplier-card-row">
                              <span className="label">Expiry</span>
                              <ExpiryCell date={r.expiry_date} />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                {aging.length > 0 && (
                  <div className="card" style={{ padding: 0, overflow: 'hidden', marginTop: 8 }}>
                    <TablePagination total={aging.length} page={agePage} rowsPerPage={ageRpp} onPageChange={setAgePage} onRowsPerPageChange={rpp => { setAgeRpp(rpp); setAgePage(1); }} />
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
      {/* ── Low Stock Report ── */}
      {activeTab === 'low-stock' && (
        <>
          {lowStock.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, margin: '18px 0' }}>
              <StatCard label="Below Reorder Level" value={lowStock.length} color="var(--danger)" />
              <StatCard label="Total Shortage"       value={lsTotalShortage.toFixed(2)} color="var(--warning)" />
              <StatCard label="Store Type"           value={(lowStockStoreType || 'marketing').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())} />
            </div>
          )}

          {loadingLowStock ? (
            <div className="card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <div className="spinner" /> Loading low stock report…
            </div>
          ) : (
            <>
              {/* Desktop */}
              <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Category</th>
                        <th>Unit</th>
                        <th style={{ textAlign: 'right' }}>Qty Available</th>
                        <th style={{ textAlign: 'right' }}>Re-Order Level</th>
                        <th style={{ textAlign: 'right' }}>Shortage</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lsPaged.length === 0 ? (
                        <tr><td colSpan={6} className="table-empty">
                          {lowStockLoaded ? 'All products are above reorder levels — no action needed' : 'Select a store type and click Load Low Stock'}
                        </td></tr>
                      ) : lsPaged.map(r => (
                        <tr key={r.product_id}>
                          <td className="text-strong">{r.product_name}</td>
                          <td style={{ fontSize: 12 }}>{r.category || <span className="text-muted">—</span>}</td>
                          <td style={{ fontSize: 12 }}>{r.unit || <span className="text-muted">—</span>}</td>
                          <td style={{ textAlign: 'right' }}>
                            <span style={{ fontWeight: 700, color: 'var(--danger)' }}>{Number(r.total_qty_available).toFixed(2)}</span>
                          </td>
                          <td style={{ textAlign: 'right', color: 'var(--text-2)' }}>{Number(r.reorder_level).toFixed(2)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <span className="badge badge-danger">−{Number(r.shortage).toFixed(2)}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination total={lowStock.length} page={lsPage} rowsPerPage={lsRpp} onPageChange={setLsPage} onRowsPerPageChange={rpp => { setLsRpp(rpp); setLsPage(1); }} />
              </div>

              {/* Mobile */}
              <div className="show-mobile">
                {lsPaged.length === 0 ? (
                  <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>
                    {lowStockLoaded ? 'All products are above reorder levels' : 'Select a store type and click Load Low Stock'}
                  </div>
                ) : (
                  <div className="supplier-cards">
                    {lsPaged.map(r => (
                      <div key={r.product_id} className="supplier-card" style={{ borderLeft: '3px solid var(--danger)' }}>
                        <div className="supplier-card-header">
                          <span className="supplier-card-name">{r.product_name}</span>
                          <span className="badge badge-danger">−{Number(r.shortage).toFixed(2)}</span>
                        </div>
                        {r.category && <div className="supplier-card-row"><span className="label">Category</span><span>{r.category}</span></div>}
                        <div className="supplier-card-row"><span className="label">Available</span><span style={{ fontWeight: 700, color: 'var(--danger)' }}>{Number(r.total_qty_available).toFixed(2)} {r.unit}</span></div>
                        <div className="supplier-card-row"><span className="label">Re-Order Level</span><span>{Number(r.reorder_level).toFixed(2)} {r.unit}</span></div>
                      </div>
                    ))}
                  </div>
                )}
                {lowStock.length > 0 && (
                  <div className="card" style={{ padding: 0, overflow: 'hidden', marginTop: 8 }}>
                    <TablePagination total={lowStock.length} page={lsPage} rowsPerPage={lsRpp} onPageChange={setLsPage} onRowsPerPageChange={rpp => { setLsRpp(rpp); setLsPage(1); }} />
                  </div>
                )}
              </div>
            </>
          )}
        </>
      )}
    </Layout>
  );
}
