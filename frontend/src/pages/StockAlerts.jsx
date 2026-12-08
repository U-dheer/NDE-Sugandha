import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { stockApi } from '../services/day4';
import { fmtQty } from '../utils';

export default function StockAlerts() {
  const [lowStock, setLowStock]   = useState([]);
  const [expiry, setExpiry]       = useState([]);
  const [repLow, setRepLow]       = useState([]);
  const [repLowLoaded, setRepLowLoaded] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [loading, setLoading]     = useState(false);
  const [activeTab, setActiveTab] = useState('low-stock');

  const load = async (refresh = false) => {
    setLoading(true);
    try {
      const [lowRes, expRes] = await Promise.all([
        stockApi.lowStockAlerts({ refresh }),
        stockApi.expiryAlerts({ refresh }),
      ]);
      setLowStock(lowRes.data.lowStock || []);
      setExpiry(expRes.data.expiry || []);
      setUpdatedAt(lowRes.data.updatedAt || expRes.data.updatedAt || null);
    } finally { setLoading(false); }
  };

  const loadRepLow = async () => {
    try {
      const res = await stockApi.lowStockReport({ storeType: 'rep' });
      setRepLow(res.data?.report || []);
      setRepLowLoaded(true);
    } catch { setRepLowLoaded(true); }
  };

  useEffect(() => {
    load(false);
    const id = setInterval(() => load(true), 120000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (activeTab === 'rep-vans' && !repLowLoaded) loadRepLow();
  }, [activeTab, repLowLoaded]);

  const printRepLowStock = () => {
    const fmtQ = (n) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const esc = (s) => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const rows2 = repLow.map((r, i) => `<tr style="background:${i % 2 === 0 ? '#fff' : '#f9fafb'}">
      <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb">${esc(r.product_name)}</td>
      <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb">${esc(r.category || '—')}</td>
      <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb;text-align:center">${esc(r.unit)}</td>
      <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb;text-align:right;color:#d97706;font-weight:700">${fmtQ(r.total_qty_available)}</td>
      <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb;text-align:right;color:#64748b">${fmtQ(r.reorder_level)}</td>
      <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb;text-align:right;color:#dc2626;font-weight:700">-${fmtQ(r.shortage)}</td>
    </tr>`).join('');
    const now = new Date().toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', timeZone:'Asia/Colombo' });
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Rep Van Low Stock</title>
      <style>
        @page{size:A4;margin:15mm} *{box-sizing:border-box;margin:0;padding:0}
        body{font-family:Arial,sans-serif;color:#1e293b}
        @media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
      </style></head><body>
      <div style="border-bottom:3px solid #1e4d8c;padding-bottom:10px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-end">
        <div>
          <div style="font-size:20px;font-weight:800;color:#1e4d8c">Rep Van Low Stock Report</div>
          <div style="font-size:11px;color:#64748b;margin-top:2px">NDE — All Representative Vans</div>
        </div>
        <div style="text-align:right;font-size:11px;color:#64748b">Printed: ${now}</div>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:20px">
        <thead>
          <tr style="background:#1e4d8c">
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:left">PRODUCT</th>
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:left;width:120px">CATEGORY</th>
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:center;width:60px">UNIT</th>
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:right;width:100px">IN VANS</th>
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:right;width:100px">REORDER LVL</th>
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:right;width:90px">SHORTAGE</th>
          </tr>
        </thead>
        <tbody>${rows2}</tbody>
      </table>
      <div style="font-size:10px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:8px">${repLow.length} product(s) below reorder level across all rep vans</div>
    </body></html>`;
    const win = window.open('', '_blank', 'width=900,height=650');
    if (!win) return;
    win.document.write(html);
    win.document.close();
    win.addEventListener('load', () => { win.focus(); win.print(); });
  };

  const criticalExpiry = expiry.filter(e => e.severity === 'critical' || e.severity === 'expired');
  const warningExpiry  = expiry.filter(e => e.severity === 'warning');

  const STORE_LABEL = { raw_material: 'Raw Material', finished_goods: 'Finished Goods', marketing: 'Marketing', rep: 'Rep Stock' };
  const severityBadge = (s) => {
    if (s === 'expired')  return { cls: 'badge-danger',  label: 'Expired' };
    if (s === 'critical') return { cls: 'badge-danger',  label: 'Critical (≤7d)' };
    return                       { cls: 'badge-warning', label: 'Warning (≤30d)' };
  };

  return (
    <Layout title="Stock Alerts">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Stock Alerts</h2>
          <p>{updatedAt ? `Last updated ${new Date(updatedAt).toLocaleString()}` : 'Real-time stock monitoring'}</p>
        </div>
        <div className="page-header-actions">
          <button onClick={() => load(true)} disabled={loading} className="btn btn-ghost">
            {loading ? <><div className="spinner" />Refreshing…</> : (
              <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 11-2.12-9.36L23 10"/></svg>Refresh</>
            )}
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 14, marginBottom: 24 }}>
        {[
          { label: 'Low Stock',      value: lowStock.length,       color: lowStock.length > 0 ? 'var(--danger)'  : 'var(--success)' },
          { label: 'Expiry Alerts',  value: expiry.length,         color: expiry.length > 0   ? 'var(--warning)' : 'var(--success)' },
          { label: 'Critical',       value: criticalExpiry.length, color: criticalExpiry.length > 0 ? 'var(--danger)' : 'var(--success)' },
          { label: 'Rep Van Low',    value: repLowLoaded ? repLow.length : '—', color: repLow.length > 0 ? 'var(--warning)' : 'var(--success)' },
        ].map(s => (
          <div key={s.label} className="stat-card" style={{ padding: 16 }}>
            <div className="stat-info">
              <div className="stat-label">{s.label}</div>
              <div style={{ fontSize: 28, fontWeight: 800, color: s.color, letterSpacing: '-0.5px' }}>{s.value}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="tabs">
        <button className={`tab-btn${activeTab === 'low-stock' ? ' active' : ''}`} onClick={() => setActiveTab('low-stock')}>
          Low Stock {lowStock.length > 0 && <span className="badge badge-danger" style={{ marginLeft: 8 }}>{lowStock.length}</span>}
        </button>
        <button className={`tab-btn${activeTab === 'rep-vans' ? ' active' : ''}`} onClick={() => setActiveTab('rep-vans')}>
          Rep Vans {repLow.length > 0 && <span className="badge badge-warning" style={{ marginLeft: 8 }}>{repLow.length}</span>}
        </button>
        <button className={`tab-btn${activeTab === 'expiry' ? ' active' : ''}`} onClick={() => setActiveTab('expiry')}>
          Expiry Alerts {expiry.length > 0 && <span className="badge badge-warning" style={{ marginLeft: 8 }}>{expiry.length}</span>}
        </button>
      </div>

      {/* ── Low Stock ── */}
      {activeTab === 'low-stock' && (
        <>
          {/* Desktop */}
          <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Product</th><th>Category</th><th>Store</th><th style={{ textAlign: 'right' }}>Available</th><th style={{ textAlign: 'right' }}>Reorder Level</th><th>Shortage</th></tr></thead>
                <tbody>
                  {lowStock.length === 0 ? (
                    <tr><td colSpan={6} className="table-empty">
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" style={{ opacity: 0.3 }}><polyline points="20 6 9 17 4 12"/></svg>
                        All stock levels are above reorder points
                      </div>
                    </td></tr>
                  ) : lowStock.map((r, i) => (
                    <tr key={`${r.product_id}-${r.store_type}-${i}`}>
                      <td className="text-strong">{r.product_name}</td>
                      <td>{r.category || <span className="text-muted">—</span>}</td>
                      <td><span className="badge badge-neutral" style={{ textTransform: 'capitalize' }}>{STORE_LABEL[r.store_type] || r.store_type}</span></td>
                      <td style={{ textAlign: 'right' }}><span style={{ color: 'var(--danger)', fontWeight: 700 }}>{fmtQty(r.total_qty_available)}</span></td>
                      <td style={{ textAlign: 'right' }}>{fmtQty(r.reorder_level)}</td>
                      <td><span className="badge badge-danger">−{fmtQty(r.reorder_level - r.total_qty_available)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile */}
          <div className="show-mobile">
            {lowStock.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>All stock levels are above reorder points</div>
            ) : (
              <div className="supplier-cards">
                {lowStock.map((r, i) => (
                  <div key={`${r.product_id}-${r.store_type}-${i}`} className="supplier-card" style={{ borderLeft: '3px solid var(--danger)' }}>
                    <div className="supplier-card-header">
                      <span className="supplier-card-name">{r.product_name}</span>
                      <span className="badge badge-danger">−{fmtQty(r.reorder_level - r.total_qty_available)}</span>
                    </div>
                    {r.category && <div className="supplier-card-row"><span className="label">Category</span><span>{r.category}</span></div>}
                    <div className="supplier-card-row"><span className="label">Store</span><span>{STORE_LABEL[r.store_type] || r.store_type}</span></div>
                    <div className="supplier-card-row"><span className="label">Available</span><span style={{ fontWeight: 700, color: 'var(--danger)' }}>{fmtQty(r.total_qty_available)}</span></div>
                    <div className="supplier-card-row"><span className="label">Reorder at</span><span>{fmtQty(r.reorder_level)}</span></div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* ── Rep Van Low Stock ── */}
      {activeTab === 'rep-vans' && (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
            <p style={{ color: 'var(--text-3)', fontSize: 13 }}>
              Products below reorder level across all representative vans (combined total)
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={loadRepLow} disabled={loading} className="btn btn-ghost btn-sm">
                Refresh
              </button>
              {repLow.length > 0 && (
                <button onClick={printRepLowStock} className="btn btn-primary btn-sm">
                  Print Report
                </button>
              )}
            </div>
          </div>

          {/* Desktop */}
          <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead><tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th style={{ textAlign: 'center' }}>Unit</th>
                  <th style={{ textAlign: 'right' }}>In Vans</th>
                  <th style={{ textAlign: 'right' }}>Reorder Level</th>
                  <th>Shortage</th>
                </tr></thead>
                <tbody>
                  {!repLowLoaded ? (
                    <tr><td colSpan={6} className="table-empty"><div className="spinner" style={{ margin: '0 auto' }} /></td></tr>
                  ) : repLow.length === 0 ? (
                    <tr><td colSpan={6} className="table-empty">All rep van stock levels are above reorder points</td></tr>
                  ) : repLow.map((r, i) => (
                    <tr key={`${r.product_id}-${i}`}>
                      <td className="text-strong">{r.product_name}</td>
                      <td>{r.category || <span className="text-muted">—</span>}</td>
                      <td style={{ textAlign: 'center' }}>{r.unit}</td>
                      <td style={{ textAlign: 'right' }}><span style={{ color: 'var(--warning)', fontWeight: 700 }}>{fmtQty(r.total_qty_available)}</span></td>
                      <td style={{ textAlign: 'right' }}>{fmtQty(r.reorder_level)}</td>
                      <td><span className="badge badge-danger">−{fmtQty(r.shortage)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile */}
          <div className="show-mobile">
            {!repLowLoaded ? (
              <div className="card" style={{ textAlign: 'center', padding: 32 }}><div className="spinner" style={{ margin: '0 auto' }} /></div>
            ) : repLow.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>All rep van stock levels are above reorder points</div>
            ) : (
              <div className="supplier-cards">
                {repLow.map((r, i) => (
                  <div key={`${r.product_id}-${i}`} className="supplier-card" style={{ borderLeft: '3px solid var(--warning)' }}>
                    <div className="supplier-card-header">
                      <span className="supplier-card-name">{r.product_name}</span>
                      <span className="badge badge-danger">−{fmtQty(r.shortage)}</span>
                    </div>
                    {r.category && <div className="supplier-card-row"><span className="label">Category</span><span>{r.category}</span></div>}
                    <div className="supplier-card-row"><span className="label">Unit</span><span>{r.unit}</span></div>
                    <div className="supplier-card-row"><span className="label">In Vans</span><span style={{ fontWeight: 700, color: 'var(--warning)' }}>{fmtQty(r.total_qty_available)}</span></div>
                    <div className="supplier-card-row"><span className="label">Reorder at</span><span>{fmtQty(r.reorder_level)}</span></div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* ── Expiry Alerts ── */}
      {activeTab === 'expiry' && (
        <>
          {/* Desktop */}
          <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Product</th><th>Batch No</th><th>Store</th><th style={{ textAlign: 'right' }}>Qty</th><th>Expiry Date</th><th>Status</th></tr></thead>
                <tbody>
                  {expiry.length === 0 ? (
                    <tr><td colSpan={6} className="table-empty">
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" style={{ opacity: 0.3 }}><polyline points="20 6 9 17 4 12"/></svg>
                        No expiry alerts at this time
                      </div>
                    </td></tr>
                  ) : expiry.map(r => {
                    const sb = severityBadge(r.severity);
                    const isUrgent = r.severity === 'expired' || r.severity === 'critical';
                    return (
                      <tr key={r.stock_batch_id}>
                        <td className="text-strong">{r.product_name}</td>
                        <td className="mono">{r.batch_no}</td>
                        <td><span className="badge badge-neutral" style={{ textTransform: 'capitalize' }}>{STORE_LABEL[r.store_type] || r.store_type}</span></td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtQty(r.qty_available)}</td>
                        <td style={{ color: isUrgent ? 'var(--danger)' : 'var(--warning)', fontWeight: 600 }}>{String(r.expiry_date).slice(0, 10)}</td>
                        <td><span className={`badge ${sb.cls}`}>{sb.label}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile */}
          <div className="show-mobile">
            {expiry.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>No expiry alerts at this time</div>
            ) : (
              <div className="supplier-cards">
                {expiry.map(r => {
                  const sb = severityBadge(r.severity);
                  const isUrgent = r.severity === 'expired' || r.severity === 'critical';
                  return (
                    <div key={r.stock_batch_id} className="supplier-card" style={{ borderLeft: `3px solid ${isUrgent ? 'var(--danger)' : 'var(--warning)'}` }}>
                      <div className="supplier-card-header">
                        <span className="supplier-card-name">{r.product_name}</span>
                        <span className={`badge ${sb.cls}`}>{sb.label}</span>
                      </div>
                      <div className="supplier-card-row"><span className="label">Batch</span><span className="mono">{r.batch_no}</span></div>
                      <div className="supplier-card-row"><span className="label">Store</span><span>{STORE_LABEL[r.store_type] || r.store_type}</span></div>
                      <div className="supplier-card-row"><span className="label">Qty</span><span style={{ fontWeight: 600 }}>{fmtQty(r.qty_available)}</span></div>
                      <div className="supplier-card-row">
                        <span className="label">Expires</span>
                        <span style={{ color: isUrgent ? 'var(--danger)' : 'var(--warning)', fontWeight: 600 }}>{String(r.expiry_date).slice(0, 10)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </Layout>
  );
}
