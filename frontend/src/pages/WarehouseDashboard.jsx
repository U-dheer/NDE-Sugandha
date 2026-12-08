import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import { poApi, grnApi } from '../services/day3';
import { stockApi } from '../services/day4';
import { dashboardApi } from '../services/day12';
import { fmtQty } from '../utils';

const quickActions = [
  { to: '/grn',                  label: 'Receive GRN',        desc: 'Record goods received',         color: '#1565C0', bg: 'rgba(21,101,192,0.12)' },
  { to: '/purchase-orders',      label: 'Purchase Orders',    desc: 'View approved POs',              color: '#6A1B9A', bg: 'rgba(106,27,154,0.12)' },
  { to: '/stock-adjustments',    label: 'Stock Adjustments',  desc: 'Correct stock quantities',       color: '#2E7D32', bg: 'rgba(46,125,50,0.12)' },
  { to: '/stock-alerts',         label: 'Stock Alerts',       desc: 'Low stock & expiry alerts',      color: '#C62828', bg: 'rgba(198,40,40,0.12)' },
  { to: '/production-orders',    label: 'Production',         desc: 'Manage production runs',         color: '#E65100', bg: 'rgba(230,81,0,0.12)' },
  { to: '/stock-transfers',      label: 'Stock Transfers',    desc: 'Transfer between stores',        color: '#00695C', bg: 'rgba(0,105,92,0.12)' },
];

function StatCard({ label, value, hint, tone }) {
  const colors = {
    danger:  { bg: '#C62828', text: '#fff' },
    warning: { bg: '#E65100', text: '#fff' },
    info:    { bg: '#1565C0', text: '#fff' },
    success: { bg: '#2E7D32', text: '#fff' },
    purple:  { bg: '#6A1B9A', text: '#fff' },
  };
  const c = colors[tone] || colors.info;
  return (
    <div className="wh-stat-card" style={{ background: c.bg, color: c.text }}>
      <span className="wh-stat-label">{label}</span>
      <strong className="wh-stat-value">{value}</strong>
      <span className="wh-stat-hint">{hint}</span>
    </div>
  );
}

export default function WarehouseDashboard() {
  const { user } = useAuth();
  const [summary, setSummary] = useState(null);
  const [lowStockItems, setLowStockItems] = useState([]);
  const [expiryItems, setExpiryItems] = useState([]);
  const [pendingGrns, setPendingGrns] = useState([]);
  const [openPos, setOpenPos] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.allSettled([
      dashboardApi.getSummary(),
      stockApi.lowStockAlerts({}),
      stockApi.expiryAlerts({}),
      grnApi.list({ status: 'draft' }),
      poApi.list({ status: 'approved' }),
    ]).then(([sumR, lowR, expR, grnR, poR]) => {
      if (sumR.status === 'fulfilled') setSummary(sumR.value?.data?.summary ?? null);
      if (lowR.status === 'fulfilled') setLowStockItems(lowR.value?.data?.lowStock ?? []);
      if (expR.status === 'fulfilled') setExpiryItems(expR.value?.data?.expiry ?? []);
      if (grnR.status === 'fulfilled') setPendingGrns(grnR.value?.data?.grns ?? []);
      if (poR.status === 'fulfilled')  setOpenPos(poR.value?.data?.purchaseOrders ?? []);
      setLoading(false);
    });
  }, []);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  const stats = [
    { label: 'Low Stock Products', value: loading ? '…' : (summary?.low_stock_product_count ?? lowStockItems.length), hint: 'Below reorder level', tone: (summary?.low_stock_product_count ?? lowStockItems.length) > 0 ? 'danger' : 'success' },
    { label: 'Expiry Alerts',      value: loading ? '…' : (summary?.expiry_batch_count ?? expiryItems.length),          hint: 'Expiring within 30 days', tone: (summary?.expiry_batch_count ?? expiryItems.length) > 0 ? 'warning' : 'success' },
    { label: 'Draft GRNs',         value: loading ? '…' : (summary?.draft_grn_count ?? pendingGrns.length),             hint: 'Awaiting approval', tone: (summary?.draft_grn_count ?? pendingGrns.length) > 0 ? 'warning' : 'success' },
    { label: 'Approved POs',       value: loading ? '…' : (summary?.approved_open_po_count ?? openPos.length),          hint: 'Ready to receive', tone: 'info' },
  ];

  return (
    <Layout title="Dashboard">

      {/* Hero */}
      <section className="dashboard-hero wh-hero">
        <div className="dashboard-hero-text">
          <div className="dashboard-hero-date">{today}</div>
          <h2>Welcome back, {user?.fullName?.split(' ')[0] || 'User'}</h2>
          <p>Warehouse Staff · Stock &amp; procurement control</p>
        </div>
        <div className="dashboard-hero-chip wh-hero-chip">
          <span>Warehouse</span>
          <strong>Operations Hub</strong>
        </div>
      </section>

      {/* Stat cards */}
      <div className="wh-stat-grid">
        {stats.map(s => <StatCard key={s.label} {...s} />)}
      </div>

      {/* Quick Actions */}
      <div className="dashboard-card" style={{ marginBottom: 18 }}>
        <div className="dashboard-card-head">
          <div><h3>Quick actions</h3><p>Daily warehouse workflow shortcuts</p></div>
        </div>
        <div className="dashboard-actions-grid">
          {quickActions.map(a => (
            <Link key={a.to} to={a.to} className="dashboard-action-tile">
              <div className="dashboard-action-icon" style={{ color: a.color, background: a.bg }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>
                </svg>
              </div>
              <div>
                <div className="dashboard-action-title">{a.label}</div>
                <div className="dashboard-action-desc">{a.desc}</div>
              </div>
            </Link>
          ))}
        </div>
      </div>

      {/* Two-column lower grid */}
      <section className="dashboard-lower-grid">

        {/* Low Stock Items */}
        <article className="dashboard-card">
          <div className="dashboard-card-head">
            <div><h3>Low stock items</h3><p>Products below their reorder level</p></div>
            <Link to="/stock-alerts" className="badge badge-danger" style={{ textDecoration: 'none', fontSize: '0.78rem' }}>View all</Link>
          </div>
          {lowStockItems.length === 0 && !loading && (
            <div className="dashboard-empty">All products are above reorder level.</div>
          )}
          {loading && <div className="dashboard-empty">Loading…</div>}
          {!loading && lowStockItems.slice(0, 7).map(p => {
            const qty     = Number(p.total_qty_available || 0);
            const reorder = Number(p.reorder_level || 0);
            const deficit = Math.max(0, reorder - qty);
            return (
              <div key={p.product_id} className="dashboard-list-item">
                <div>
                  <div className="dashboard-list-title">{p.product_name}</div>
                  <div className="dashboard-list-sub">{p.category || 'General'} · {p.unit || 'unit'}</div>
                </div>
                <div className="dashboard-list-meta">
                  <span>{qty} / {reorder}</span>
                  <strong className="text-danger">–{deficit}</strong>
                </div>
              </div>
            );
          })}
        </article>

        {/* Expiry Alerts */}
        <article className="dashboard-card">
          <div className="dashboard-card-head">
            <div><h3>Expiry alerts</h3><p>Batches expiring within 30 days</p></div>
            <Link to="/stock-alerts" className="badge badge-warning" style={{ textDecoration: 'none', fontSize: '0.78rem' }}>View all</Link>
          </div>
          {expiryItems.length === 0 && !loading && (
            <div className="dashboard-empty">No batches expiring soon.</div>
          )}
          {loading && <div className="dashboard-empty">Loading…</div>}
          {!loading && expiryItems.slice(0, 7).map(b => {
            const daysLeft = Math.max(0, Math.floor((new Date(b.expiry_date) - new Date()) / 86400000));
            return (
              <div key={b.id} className="dashboard-list-item">
                <div>
                  <div className="dashboard-list-title">{b.product_name}</div>
                  <div className="dashboard-list-sub">Batch {b.batch_no} · Qty {fmtQty(b.qty_available)}</div>
                </div>
                <div className="dashboard-list-meta">
                  <span>{b.expiry_date?.slice(0, 10)}</span>
                  <strong className={daysLeft <= 7 ? 'text-danger' : 'text-warning'}>{daysLeft}d left</strong>
                </div>
              </div>
            );
          })}
        </article>

      </section>

      {/* Pending GRNs */}
      {pendingGrns.length > 0 && (
        <div className="dashboard-card" style={{ marginTop: 16 }}>
          <div className="dashboard-card-head">
            <div><h3>Draft GRNs</h3><p>Goods receipts awaiting approval</p></div>
            <Link to="/grn" className="badge badge-accent" style={{ textDecoration: 'none', fontSize: '0.78rem' }}>Open GRN</Link>
          </div>
          <div className="dashboard-list">
            {pendingGrns.slice(0, 5).map(g => (
              <div key={g.id} className="dashboard-list-item">
                <div>
                  <div className="dashboard-list-title">{g.grn_number || `GRN #${g.id}`}</div>
                  <div className="dashboard-list-sub">{g.supplier_name || '—'} · {g.created_at?.slice(0, 10)}</div>
                </div>
                <div className="dashboard-list-meta">
                  <span className="badge badge-warning">draft</span>
                  <Link to={`/grn`} style={{ fontSize: '0.78rem', color: 'var(--accent-text)' }}>Review</Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Layout>
  );
}
