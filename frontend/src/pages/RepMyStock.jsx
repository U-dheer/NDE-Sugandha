import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { listRepStockBatches, listRepPreInvStockBatches } from '../offline/repositories/repStock.repo';
import { repShopReturnsApi } from '../services/day9';
import { fmtQty } from '../utils';
import RepBottomNav from '../components/RepBottomNav';
import OfflineEmptyState from '../components/OfflineEmptyState';
import { isOfflineError } from '../offline/offlineErrors';
import { useOffline } from '../context/OfflineContext';

const LK = 'Asia/Colombo';
function fmtDate(d) {
  if (!d) return null;
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: LK });
}
function fmtMoney(n) {
  return 'Rs ' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function isExpired(d)  { return d && new Date(d) < new Date(); }
function isSoon(d) {
  if (!d) return false;
  const diff = (new Date(d) - new Date()) / 86400000;
  return diff >= 0 && diff <= 30;
}

const STATUS_COLOR = {
  pending:  { bg: '#fef3c7', color: '#d97706', label: 'Pending' },
  approved: { bg: '#d1fae5', color: '#059669', label: 'Approved' },
  rejected: { bg: '#fee2e2', color: '#dc2626', label: 'Rejected' },
};

export default function RepMyStock() {
  const navigate = useNavigate();
  const { isOnline } = useOffline();
  const [activeTab, setActiveTab] = useState('stock');

  // Van stock state
  const [batches, setBatches] = useState([]);
  const [stockLoading, setStockLoading] = useState(true);
  const [stockOfflineEmpty, setStockOfflineEmpty] = useState(false);
  const [search, setSearch] = useState('');

  // Pre-invoice stock state
  const [preBatches, setPreBatches] = useState([]);
  const [preLoading, setPreLoading] = useState(false);
  const [preLoaded, setPreLoaded] = useState(false);
  const [preSearch, setPreSearch] = useState('');

  // Returns state
  const [returns, setReturns] = useState([]);
  const [retLoading, setRetLoading] = useState(false);
  const [retLoaded, setRetLoaded] = useState(false);

  useEffect(() => {
    setStockLoading(true);
    listRepStockBatches()
      .then(({ batches: list }) => {
        setBatches(list);
        setStockOfflineEmpty(!isOnline && list.length === 0);
      })
      .catch((err) => {
        setBatches([]);
        setStockOfflineEmpty(isOfflineError(err));
      })
      .finally(() => setStockLoading(false));
  }, [isOnline]);

  useEffect(() => {
    if (activeTab === 'pre-invoice' && !preLoaded && isOnline) {
      setPreLoading(true);
      listRepPreInvStockBatches()
        .then(({ batches: list }) => setPreBatches(list))
        .catch(() => setPreBatches([]))
        .finally(() => { setPreLoading(false); setPreLoaded(true); });
    }
  }, [activeTab, preLoaded, isOnline]);

  useEffect(() => {
    if (activeTab === 'returns' && !retLoaded) {
      setRetLoading(true);
      repShopReturnsApi.list({ limit: 100 })
        .then(r => setReturns(r.data?.returns || []))
        .catch(() => setReturns([]))
        .finally(() => { setRetLoading(false); setRetLoaded(true); });
    }
  }, [activeTab, retLoaded]);

  // Group van stock by product
  const grouped = {};
  for (const b of batches) {
    if (!grouped[b.product_id]) grouped[b.product_id] = { ...b, totalQty: 0, batches: [] };
    grouped[b.product_id].totalQty += Number(b.qty_available);
    grouped[b.product_id].batches.push(b);
  }
  const rows = Object.values(grouped)
    .filter(r => !search.trim() || r.product_name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.product_name.localeCompare(b.product_name));

  // Group pre-invoice stock by product
  const preGrouped = {};
  for (const b of preBatches) {
    if (!preGrouped[b.product_id]) preGrouped[b.product_id] = { ...b, totalQty: 0, batches: [] };
    preGrouped[b.product_id].totalQty += Number(b.qty_available);
    preGrouped[b.product_id].batches.push(b);
  }
  const preRows = Object.values(preGrouped)
    .filter(r => !preSearch.trim() || r.product_name.toLowerCase().includes(preSearch.toLowerCase()))
    .sort((a, b) => a.product_name.localeCompare(b.product_name));

  const totalProducts = rows.length;
  const totalUnits    = rows.reduce((s, r) => s + r.totalQty, 0);
  const expiryAlerts  = batches.filter(b => isExpired(b.expiry_date) || isSoon(b.expiry_date));
  const pendingReturns = returns.filter(r => r.status === 'pending').length;

  const lowStockRows = rows.filter(r => Number(r.reorder_level) > 0 && r.totalQty <= Number(r.reorder_level));

  const printLowStock = () => {
    const fmtQ = (n) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const esc = (s) => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const rows2 = lowStockRows.map((r, i) => {
      const shortage = Math.max(0, Number(r.reorder_level) - r.totalQty);
      const urgent = r.totalQty === 0;
      return `<tr style="background:${urgent ? '#fff5f5' : i % 2 === 0 ? '#fff' : '#f9fafb'}">
        <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb">${esc(r.product_name)}</td>
        <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb;text-align:center">${esc(r.unit)}</td>
        <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb;text-align:right;color:${urgent ? '#dc2626' : '#d97706'};font-weight:700">${fmtQ(r.totalQty)}</td>
        <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb;text-align:right;color:#64748b">${fmtQ(r.reorder_level)}</td>
        <td style="padding:7px 10px;font-size:12px;border-bottom:1px solid #e5e7eb;text-align:right;color:#dc2626;font-weight:700">-${fmtQ(shortage)}</td>
      </tr>`;
    }).join('');
    const now = new Date().toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', timeZone:'Asia/Colombo' });
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Van Low Stock</title>
      <style>
        @page{size:A4;margin:15mm} * {box-sizing:border-box;margin:0;padding:0}
        body{font-family:Arial,sans-serif;color:#1e293b}
        @media print{body{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
      </style></head><body>
      <div style="border-bottom:3px solid #7c3aed;padding-bottom:10px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-end">
        <div>
          <div style="font-size:20px;font-weight:800;color:#7c3aed">Van Low Stock Report</div>
          <div style="font-size:11px;color:#64748b;margin-top:2px">NDE — Field Sales</div>
        </div>
        <div style="text-align:right;font-size:11px;color:#64748b">Printed: ${now}</div>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:20px">
        <thead>
          <tr style="background:#7c3aed">
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:left">PRODUCT</th>
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:center;width:60px">UNIT</th>
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:right;width:100px">IN VAN</th>
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:right;width:100px">REORDER LVL</th>
            <th style="padding:8px 10px;font-size:11px;color:#fff;text-align:right;width:90px">SHORTAGE</th>
          </tr>
        </thead>
        <tbody>${rows2}</tbody>
      </table>
      <div style="font-size:10px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:8px">${lowStockRows.length} product(s) below reorder level</div>
    </body></html>`;
    const win = window.open('', '_blank', 'width=860,height=620');
    if (!win) return;
    win.document.write(html);
    win.document.close();
    win.addEventListener('load', () => { win.focus(); win.print(); });
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-base)', paddingBottom: 80 }}>
      {/* Header */}
      <div style={{ background: 'linear-gradient(135deg, #0f2744 0%, #1e4d8c 100%)', padding: '20px 20px 18px' }}>
        <button onClick={() => navigate('/rep/dashboard')}
          style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff', borderRadius: 8, padding: '6px 12px', fontSize: 12, cursor: 'pointer', marginBottom: 12 }}>
          ← Dashboard
        </button>
        <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11, letterSpacing: 2, textTransform: 'uppercase' }}>My Stock</div>
        <div style={{ color: '#fff', fontSize: 20, fontWeight: 800, marginTop: 4 }}>
          {activeTab === 'stock' ? 'Van Inventory' : activeTab === 'pre-invoice' ? 'Pre Invoice Stock' : activeTab === 'low-stock' ? 'Low Stock Alert' : 'Shop Returns'}
        </div>
        <div style={{ display: 'flex', gap: 16, marginTop: 12 }}>
          {activeTab === 'stock' ? (
            <>
              <StatChip value={totalProducts} label="Products" />
              <StatChip value={fmtQty(totalUnits)} label="Total Units" />
              {expiryAlerts.length > 0 && <StatChip value={expiryAlerts.length} label="Expiry Alerts" warn />}
            </>
          ) : activeTab === 'pre-invoice' ? (
            <>
              <StatChip value={preRows.length} label="Products" />
              <StatChip value={fmtQty(preRows.reduce((s, r) => s + r.totalQty, 0))} label="Total Units" />
            </>
          ) : activeTab === 'low-stock' ? (
            <>
              <StatChip value={lowStockRows.length} label="Low Stock" warn={lowStockRows.length > 0} />
              <StatChip value={lowStockRows.filter(r => r.totalQty === 0).length} label="Out of Stock" warn />
            </>
          ) : (
            <>
              <StatChip value={returns.length} label="Total Returns" />
              {pendingReturns > 0 && <StatChip value={pendingReturns} label="Pending" warn />}
            </>
          )}
        </div>
      </div>

      {/* Tab bar */}
      <div style={{ display: 'flex', borderBottom: '2px solid var(--border)', background: 'var(--bg-elevated)' }}>
        {[
          { key: 'stock', label: 'Van Stock' },
          { key: 'pre-invoice', label: 'Pre Invoice' },
          { key: 'low-stock', label: 'Low Stock' + (lowStockRows.length > 0 ? ` (${lowStockRows.length})` : '') },
          { key: 'returns', label: 'Returns' + (pendingReturns > 0 ? ` (${pendingReturns})` : '') },
        ].map(t => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            style={{
              flex: 1, padding: '12px 0', border: 'none', background: 'transparent',
              fontWeight: activeTab === t.key ? 800 : 500,
              fontSize: 13,
              color: activeTab === t.key ? '#7c3aed' : 'var(--text-3)',
              borderBottom: activeTab === t.key ? '2px solid #7c3aed' : '2px solid transparent',
              marginBottom: -2, cursor: 'pointer', transition: 'all 0.15s',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Van Stock Tab */}
      {activeTab === 'stock' && (
        <>
          <div style={{ padding: '14px 16px' }}>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search products…"
              style={{
                width: '100%', padding: '10px 14px', borderRadius: 12,
                border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
                color: 'var(--text-1)', fontSize: 14, outline: 'none',
              }}
            />
          </div>
          <div style={{ padding: '0 16px 24px' }}>
            {stockLoading && <div style={{ textAlign: 'center', padding: 32, color: 'var(--text-3)' }}>Loading stock…</div>}
            {!stockLoading && stockOfflineEmpty && (
              <OfflineEmptyState message="Van stock is not available offline. Log in while online to sync your stock." />
            )}
            {!stockLoading && !stockOfflineEmpty && rows.length === 0 && (
              <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
                <div style={{ fontSize: 32, marginBottom: 10 }}>📦</div>
                <div style={{ fontWeight: 700 }}>No stock in your van</div>
                <div style={{ fontSize: 12, marginTop: 6 }}>Loading sheets assign stock to your van</div>
              </div>
            )}
            {rows.map(r => {
              const hasExpiry = r.batches.some(b => b.expiry_date);
              const nearestExpiry = r.batches
                .filter(b => b.expiry_date)
                .sort((a, b) => new Date(a.expiry_date) - new Date(b.expiry_date))[0];
              const expired = nearestExpiry && isExpired(nearestExpiry.expiry_date);
              const soon    = nearestExpiry && !expired && isSoon(nearestExpiry.expiry_date);
              return (
                <div key={r.product_id} style={{
                  background: 'var(--bg-elevated)',
                  border: `1px solid ${expired ? '#fecaca' : soon ? '#fef3c7' : 'var(--border)'}`,
                  borderLeft: `4px solid ${expired ? '#ef4444' : soon ? '#f59e0b' : '#7c3aed'}`,
                  borderRadius: 12, padding: '14px 16px', marginBottom: 10,
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-1)' }}>{r.product_name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>
                        {r.category} · {r.batch_count || r.batches.length} batch{r.batches.length !== 1 ? 'es' : ''}
                      </div>
                      {Number(r.retail_price) > 0 && (
                        <div style={{ fontSize: 11, color: '#0369a1', fontWeight: 600, marginTop: 3 }}>
                          MRP {fmtMoney(r.retail_price)}
                        </div>
                      )}
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontWeight: 800, fontSize: 18, color: '#7c3aed' }}>{fmtQty(r.totalQty)}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{r.unit}</div>
                    </div>
                  </div>
                  {hasExpiry && nearestExpiry && (
                    <div style={{
                      marginTop: 8, padding: '4px 10px', borderRadius: 8, display: 'inline-flex', alignItems: 'center', gap: 6,
                      background: expired ? 'rgba(239,68,68,0.1)' : 'rgba(245,158,11,0.1)',
                      border: `1px solid ${expired ? '#fca5a5' : '#fde68a'}`,
                      fontSize: 11, fontWeight: 600,
                      color: expired ? '#dc2626' : '#d97706',
                    }}>
                      {expired ? '⚠ Expired' : '⏰ Expiry'} {fmtDate(nearestExpiry.expiry_date)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Pre Invoice Stock Tab */}
      {activeTab === 'pre-invoice' && (
        <>
          <div style={{ padding: '14px 16px' }}>
            <input
              value={preSearch}
              onChange={e => setPreSearch(e.target.value)}
              placeholder="Search products…"
              style={{
                width: '100%', padding: '10px 14px', borderRadius: 12,
                border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
                color: 'var(--text-1)', fontSize: 14, outline: 'none',
              }}
            />
          </div>
          <div style={{ padding: '0 16px 24px' }}>
            {preLoading && <div style={{ textAlign: 'center', padding: 32, color: 'var(--text-3)' }}>Loading pre-invoice stock…</div>}
            {!preLoading && !isOnline && (
              <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
                <div style={{ fontSize: 32, marginBottom: 10 }}>📡</div>
                <div style={{ fontWeight: 700 }}>Not available offline</div>
                <div style={{ fontSize: 12, marginTop: 6 }}>Pre-invoice stock requires an internet connection</div>
              </div>
            )}
            {!preLoading && isOnline && preLoaded && preRows.length === 0 && (
              <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
                <div style={{ fontSize: 32, marginBottom: 10 }}>📦</div>
                <div style={{ fontWeight: 700 }}>No pre-invoice stock</div>
                <div style={{ fontSize: 12, marginTop: 6 }}>Approve a Pre Invoice Sheet to add stock here</div>
              </div>
            )}
            {preRows.map(r => (
              <div key={r.product_id} style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                borderLeft: '4px solid #0ea5e9',
                borderRadius: 12, padding: '14px 16px', marginBottom: 10,
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-1)' }}>{r.product_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>
                      {r.category} · {r.batches.length} batch{r.batches.length !== 1 ? 'es' : ''}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 800, fontSize: 18, color: '#0ea5e9' }}>{fmtQty(r.totalQty)}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{r.unit}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Low Stock Tab */}
      {activeTab === 'low-stock' && (
        <div style={{ padding: '14px 16px 24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--text-3)' }}>
              {lowStockRows.length === 0
                ? 'All products are above reorder level'
                : `${lowStockRows.length} product${lowStockRows.length !== 1 ? 's' : ''} need restocking`}
            </div>
            {lowStockRows.length > 0 && (
              <button
                onClick={printLowStock}
                style={{
                  background: '#7c3aed', color: '#fff', border: 'none', borderRadius: 10,
                  padding: '8px 16px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                }}
              >
                Print Report
              </button>
            )}
          </div>
          {stockLoading && <div style={{ textAlign: 'center', padding: 32, color: 'var(--text-3)' }}>Loading stock…</div>}
          {!stockLoading && lowStockRows.length === 0 && (
            <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
              <div style={{ fontSize: 32, marginBottom: 10 }}>✓</div>
              <div style={{ fontWeight: 700, color: '#059669' }}>All stock levels OK</div>
              <div style={{ fontSize: 12, marginTop: 6 }}>No products are below reorder level</div>
            </div>
          )}
          {lowStockRows.map(r => {
            const shortage = Math.max(0, Number(r.reorder_level) - r.totalQty);
            const outOfStock = r.totalQty === 0;
            return (
              <div key={r.product_id} style={{
                background: 'var(--bg-elevated)',
                border: `1px solid ${outOfStock ? '#fecaca' : '#fde68a'}`,
                borderLeft: `4px solid ${outOfStock ? '#dc2626' : '#f59e0b'}`,
                borderRadius: 12, padding: '14px 16px', marginBottom: 10,
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-1)' }}>{r.product_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>{r.category} · {r.unit}</div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontWeight: 800, fontSize: 18, color: outOfStock ? '#dc2626' : '#d97706' }}>
                      {fmtQty(r.totalQty)}
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--text-3)' }}>in van</div>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
                  <div style={{
                    flex: 1, background: 'rgba(220,38,38,0.07)', borderRadius: 8,
                    padding: '6px 10px', fontSize: 11, textAlign: 'center',
                  }}>
                    <div style={{ fontWeight: 700, color: '#dc2626' }}>-{fmtQty(shortage)}</div>
                    <div style={{ color: 'var(--text-3)' }}>Shortage</div>
                  </div>
                  <div style={{
                    flex: 1, background: 'rgba(100,116,139,0.07)', borderRadius: 8,
                    padding: '6px 10px', fontSize: 11, textAlign: 'center',
                  }}>
                    <div style={{ fontWeight: 700, color: 'var(--text-2)' }}>{fmtQty(r.reorder_level)}</div>
                    <div style={{ color: 'var(--text-3)' }}>Reorder Level</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Returns Tab */}
      {activeTab === 'returns' && (
        <div style={{ padding: '14px 16px 24px' }}>
          {retLoading && <div style={{ textAlign: 'center', padding: 32, color: 'var(--text-3)' }}>Loading returns…</div>}
          {!retLoading && returns.length === 0 && (
            <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
              <div style={{ fontSize: 32, marginBottom: 10 }}>📋</div>
              <div style={{ fontWeight: 700 }}>No returns yet</div>
              <div style={{ fontSize: 12, marginTop: 6 }}>Returns submitted from shop visits will appear here</div>
            </div>
          )}
          {returns.map(r => {
            const sc = STATUS_COLOR[r.status] || { bg: '#f3f4f6', color: '#6b7280', label: r.status };
            const lines = Array.isArray(r.stock_lines) ? r.stock_lines : [];
            return (
              <div key={r.id} style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                borderLeft: `4px solid ${sc.color}`,
                borderRadius: 12, padding: '14px 16px', marginBottom: 10,
              }}>
                {/* Header row */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: lines.length ? 10 : 0 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 14, color: '#0f2744' }} className="mono">
                      {r.return_number || `RTN-${r.id}`}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {r.shop_name} · {fmtDate(r.created_at)}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 10 }}>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>{fmtMoney(r.total_amount)}</div>
                    <div style={{
                      marginTop: 4, display: 'inline-block', padding: '2px 10px',
                      borderRadius: 20, background: sc.bg, color: sc.color,
                      fontSize: 11, fontWeight: 700,
                    }}>
                      {sc.label}
                    </div>
                  </div>
                </div>

                {/* Stock lines */}
                {lines.length > 0 && (
                  <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                    <div style={{ fontSize: 9, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>
                      Returned Stock
                    </div>
                    {lines.map((ln, i) => (
                      <div key={i} style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        padding: '5px 0',
                        borderBottom: i < lines.length - 1 ? '1px dashed var(--border)' : 'none',
                      }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {ln.product_name}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>
                            MRP {fmtMoney(ln.mrp)}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 12 }}>
                          <div style={{ fontWeight: 800, fontSize: 14, color: '#7c3aed' }}>
                            {fmtQty(ln.qty_total)} <span style={{ fontSize: 10, fontWeight: 500 }}>pcs</span>
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                            {fmtMoney(ln.line_value)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <RepBottomNav active="stock" />
    </div>
  );
}

function StatChip({ value, label, warn }) {
  return (
    <div style={{
      background: warn ? 'rgba(239,68,68,0.18)' : 'rgba(255,255,255,0.1)',
      borderRadius: 10, padding: '8px 14px', textAlign: 'center',
      border: warn ? '1px solid rgba(239,68,68,0.35)' : 'none',
    }}>
      <div style={{ color: warn ? '#fca5a5' : '#f5a623', fontWeight: 800, fontSize: 20 }}>{value}</div>
      <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11 }}>{label}</div>
    </div>
  );
}
