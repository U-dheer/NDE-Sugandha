import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import { customerApi } from '../services/day6';
import { dashboardApi } from '../services/day12';
import api from '../services/api';

function fmtMoney(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return 'Rs. ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const quickActions = [
  { to: '/reporting',              label: 'Reports',            desc: 'Sales & finance reports',        color: '#6A1B9A', bg: 'rgba(106,27,154,0.12)' },
  { to: '/distribution-expenses',  label: 'Distribution Exp.',  desc: 'Manage distribution costs',      color: '#C62828', bg: 'rgba(198,40,40,0.12)' },
  { to: '/invoices',               label: 'Invoices',           desc: 'View & manage invoices',         color: '#1565C0', bg: 'rgba(21,101,192,0.12)' },
  { to: '/shops',                  label: 'Outlets',            desc: 'Customer shop accounts',         color: '#00695C', bg: 'rgba(0,105,92,0.12)' },
  { to: '/purchase-orders',        label: 'Purchase Orders',    desc: 'Review approved POs',            color: '#E65100', bg: 'rgba(230,81,0,0.12)' },
  { to: '/stock-reports',          label: 'Stock Reports',      desc: 'Balance & aging reports',        color: '#2E7D32', bg: 'rgba(46,125,50,0.12)' },
];

function FinanceCard({ label, value, hint, tone }) {
  const toneMap = {
    accent:  'dashboard-kpi-card--accent',
    info:    'dashboard-kpi-card--info',
    warning: 'dashboard-kpi-card--warning',
    success: 'dashboard-kpi-card--success',
    danger:  'dashboard-kpi-card--danger',
    purple:  'dashboard-kpi-card--purple',
  };
  return (
    <article className={`dashboard-kpi-card ${toneMap[tone] || 'dashboard-kpi-card--info'}`}>
      <span className="dashboard-kpi-label">{label}</span>
      <strong className="dashboard-kpi-value">{value}</strong>
      <span className="dashboard-kpi-hint">{hint}</span>
    </article>
  );
}

export default function AccountantDashboard() {
  const { user } = useAuth();
  const [summary, setSummary] = useState(null);
  const [customers, setCustomers] = useState([]);
  const [openInvoices, setOpenInvoices] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.allSettled([
      dashboardApi.getSummary(),
      customerApi.list({ is_active: 'true' }),
      api.get('/invoices', { params: { status: 'open' } }),
    ]).then(([sumR, custR, invR]) => {
      if (sumR.status === 'fulfilled')  setSummary(sumR.value?.data?.summary ?? null);
      if (custR.status === 'fulfilled') setCustomers(custR.value?.data?.customers ?? []);
      if (invR.status === 'fulfilled')  setOpenInvoices(invR.value?.data?.invoices ?? []);
      setLoading(false);
    });
  }, []);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  const monthLabel = new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });

  const overdueCustomers = customers.filter(c => c.is_overdue);
  const outstandingAr    = Number(summary?.outstanding_ar ?? 0);

  const kpis = [
    { label: 'Sales (MTD)',       value: loading ? '…' : (summary?.sales_mtd != null ? fmtMoney(summary.sales_mtd) : '—'),   hint: 'Revenue this month',      tone: 'accent' },
    { label: 'Sales (WTD)',       value: loading ? '…' : (summary?.sales_wtd != null ? fmtMoney(summary.sales_wtd) : '—'),   hint: 'Revenue this week',       tone: 'info' },
    { label: 'Invoices (MTD)',    value: loading ? '…' : (summary?.invoices_mtd ?? '—'),                                      hint: 'Invoice count this month', tone: 'success' },
    { label: 'Outstanding AR',    value: loading ? '…' : fmtMoney(outstandingAr),                                             hint: 'Open customer balances',  tone: outstandingAr > 0 ? 'warning' : 'success' },
    { label: 'Overdue Customers', value: loading ? '…' : overdueCustomers.length,                                             hint: 'Past due date',           tone: overdueCustomers.length > 0 ? 'danger' : 'success' },
    { label: 'Active Customers',  value: loading ? '…' : customers.length,                                                    hint: 'Total active accounts',   tone: 'purple' },
  ];

  // Sort open invoices by balance_due descending
  const topOpenInvoices = [...openInvoices].sort((a, b) => Number(b.balance_due || 0) - Number(a.balance_due || 0)).slice(0, 8);

  return (
    <Layout title="Dashboard">

      {/* Hero */}
      <section className="dashboard-hero acc-hero">
        <div className="dashboard-hero-text">
          <div className="dashboard-hero-date">{today}</div>
          <h2>Welcome back, {user?.fullName?.split(' ')[0] || 'User'}</h2>
          <p>Accountant · Finance &amp; receivables control · {monthLabel}</p>
        </div>
        <div className="dashboard-hero-chip acc-hero-chip">
          <span>Finance</span>
          <strong>Accounts View</strong>
        </div>
      </section>

      {/* KPI grid */}
      <section className="dashboard-card" style={{ marginBottom: 18 }}>
        <div className="dashboard-card-head">
          <div><h3>Financial overview</h3><p>Monthly &amp; receivables summary</p></div>
        </div>
        <div className="dashboard-kpi-grid acc-kpi-grid">
          {kpis.map(k => <FinanceCard key={k.label} {...k} />)}
        </div>
      </section>

      {/* Quick Actions */}
      <div className="dashboard-card" style={{ marginBottom: 18 }}>
        <div className="dashboard-card-head">
          <div><h3>Quick actions</h3><p>Finance workflow shortcuts</p></div>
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

      {/* Lower grid */}
      <section className="dashboard-lower-grid">

        {/* Open Invoices with Highest Balance */}
        <article className="dashboard-card">
          <div className="dashboard-card-head">
            <div><h3>Highest open invoices</h3><p>Outstanding balances — sorted by amount</p></div>
            <Link to="/invoices" className="badge badge-accent" style={{ textDecoration: 'none', fontSize: '0.78rem' }}>View all</Link>
          </div>
          {loading && <div className="dashboard-empty">Loading…</div>}
          {!loading && topOpenInvoices.length === 0 && (
            <div className="dashboard-empty">No open invoices. All balances are settled.</div>
          )}
          {!loading && topOpenInvoices.map(inv => (
            <Link key={inv.id} to={`/invoices/${inv.id}`} className="dashboard-list-item" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div>
                <div className="dashboard-list-title">{inv.shop_name || inv.customer_name || '—'}</div>
                <div className="dashboard-list-sub">{inv.invoice_number} · {inv.invoice_date?.slice(0, 10)}</div>
              </div>
              <div className="dashboard-list-meta">
                <span className="badge badge-warning">open</span>
                <strong className="text-danger">Rs. {Number(inv.balance_due || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
              </div>
            </Link>
          ))}
        </article>

        {/* Overdue Customers */}
        <article className="dashboard-card">
          <div className="dashboard-card-head">
            <div><h3>Overdue customers</h3><p>Accounts past their due date</p></div>
            <span className="badge badge-danger">{overdueCustomers.length} overdue</span>
          </div>
          {loading && <div className="dashboard-empty">Loading…</div>}
          {!loading && overdueCustomers.length === 0 && (
            <div className="dashboard-empty">No overdue accounts. All customers are current.</div>
          )}
          {!loading && overdueCustomers.slice(0, 7).map(c => (
            <div key={c.id} className="dashboard-list-item">
              <div>
                <div className="dashboard-list-title">{c.name}</div>
                <div className="dashboard-list-sub">{c.category_name || 'General'} · {c.phone || '—'}</div>
              </div>
              <div className="dashboard-list-meta">
                <span className="badge badge-danger">overdue</span>
                <strong>Rs. {Number(c.credit_limit || 0).toLocaleString()}</strong>
              </div>
            </div>
          ))}
          {!loading && overdueCustomers.length > 7 && (
            <div style={{ padding: '8px 0', textAlign: 'center' }}>
              <Link to="/shops" style={{ fontSize: '0.8rem', color: 'var(--accent-text)' }}>
                +{overdueCustomers.length - 7} more overdue
              </Link>
            </div>
          )}
        </article>
      </section>
    </Layout>
  );
}
