import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import { supplierApi, poApi, grnApi } from '../services/day3';
import { stockApi } from '../services/day4';
import { customerApi } from '../services/day6';
import { shopApi } from '../services/day7';
import { dashboardApi } from '../services/day12';
import { salesReferenceApi } from '../services/day8';
import SalesRepDashboard   from './SalesRepDashboard';
import AdminDashboard      from './AdminDashboard';
import WarehouseDashboard  from './WarehouseDashboard';
import AccountantDashboard from './AccountantDashboard';

const ROLE_LABELS = {
  admin: 'Administrator',
  warehouse: 'Warehouse Staff',
  sales_rep: 'Sales Representative',
  agent: 'Sales Agent',
  accountant: 'Accountant',
};

const quickActions = [
  { to: '/invoices', label: 'Sales Invoice', desc: 'Create and review invoices', color: 'var(--accent-text)', bg: 'var(--accent-dim)' },
  { to: '/returns', label: 'Returns', desc: 'Process customer returns', color: 'var(--danger)', bg: 'var(--danger-bg)' },
  { to: '/sales-references', label: 'Sales Reference', desc: 'Manage route visits', color: 'var(--info)', bg: 'var(--info-bg)' },
  { to: '/shops', label: 'Outlets', desc: 'Track shops and routes', color: 'var(--purple)', bg: 'var(--purple-bg)' },
  { to: '/loading-sheets', label: 'Loading Sheets', desc: 'Prepare daily vehicle loads', color: 'var(--success)', bg: 'var(--success-bg)' },
  { to: '/stock-alerts', label: 'Stock Alerts', desc: 'Low stock and expiry issues', color: 'var(--warning)', bg: 'var(--warning-bg)' },
];

function fmtMoney(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function toneClass(tone) {
  const mapper = {
    accent: 'dashboard-kpi-card--accent',
    info: 'dashboard-kpi-card--info',
    warning: 'dashboard-kpi-card--warning',
    success: 'dashboard-kpi-card--success',
    danger: 'dashboard-kpi-card--danger',
  };
  return mapper[tone] || 'dashboard-kpi-card--info';
}

function AgentDashboard() {
  const { user } = useAuth();
  const [openCount, setOpenCount] = useState(null);

  useEffect(() => {
    salesReferenceApi
      .list({ status: 'open' })
      .then((r) => setOpenCount((r.data?.sales_references || []).length))
      .catch(() => setOpenCount(0));
  }, []);

  return (
    <Layout title="Dashboard">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Welcome, {user?.full_name || user?.username}</h2>
          <p>Review sales rep pre-orders and bill confirmed orders. You cannot cancel pre-orders — sales reps handle that in the field.</p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16 }}>
        <Link
          to="/order-management"
          className="stat-card"
          style={{ padding: 20, textDecoration: 'none', color: 'inherit', border: '2px solid var(--accent)' }}
        >
          <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>Confirmed pre-orders waiting to bill</div>
          <div style={{ fontSize: 32, fontWeight: 800, color: 'var(--accent-text)' }}>
            {openCount == null ? '…' : openCount}
          </div>
          <div style={{ marginTop: 12, fontWeight: 700, color: 'var(--accent-text)' }}>Open Order Management →</div>
        </Link>

        <Link to="/invoices" className="stat-card" style={{ padding: 20, textDecoration: 'none', color: 'inherit' }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Invoices</div>
          <div style={{ fontSize: 13, color: 'var(--text-2)' }}>View invoices created from pre-orders</div>
        </Link>
      </div>
    </Layout>
  );
}

export default function Home() {
  const { user } = useAuth();

  if (user?.role === 'sales_rep')  return <SalesRepDashboard />;
  if (user?.role === 'agent')      return <AgentDashboard />;
  if (user?.role === 'warehouse')                             return <WarehouseDashboard />;
  if (user?.role === 'accountant')                            return <AccountantDashboard />;
  if (user?.role === 'admin')                                 return <AdminDashboard />;

  const canSeePendingVisits = ['admin', 'warehouse', 'accountant'].includes(user?.role);
  const [period, setPeriod] = useState('daily');
  const [stats, setStats] = useState({
    suppliers: null,
    openPos: null,
    pendingGrns: null,
    lowStockAlerts: null,
    expiryAlerts: null,
    activeCustomers: null,
    overdueCustomers: null,
    pendingShopVisits: null,
    pendingVisitShops: [],
    lowStockItems: [],
  });
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    const load = async () => {
      try {
        const promises = [
          dashboardApi.getSummary().catch(() => null),
          supplierApi.list({ is_active: 'true' }),
          poApi.list({ status: 'approved' }),
          grnApi.list({ status: 'draft' }),
          stockApi.lowStockAlerts({}),
          stockApi.expiryAlerts({}),
          customerApi.list({ is_active: 'true' }),
        ];
        if (canSeePendingVisits) {
          promises.push(shopApi.pendingVisits());
        }

        const results = await Promise.allSettled(promises);
        const [dashRes, suppRes, poRes, grnRes, lowRes, expRes, custRes] = results;
        const pendRes = canSeePendingVisits ? results[7] : null;

        const s = dashRes?.status === 'fulfilled' ? dashRes.value?.data?.summary : null;
        setSummary(s ?? null);

        const custList = custRes.status === 'fulfilled' ? (custRes.value.data.customers || []) : [];
        const pendingCount =
          pendRes?.status === 'fulfilled'
            ? (pendRes.value.data.shops?.length ?? 0)
            : canSeePendingVisits
              ? '—'
              : null;
        const lowStockItems = lowRes.status === 'fulfilled' ? (lowRes.value.data.lowStock || []) : [];

        setStats({
          suppliers: suppRes.status === 'fulfilled' ? (suppRes.value.data.suppliers?.length ?? 0) : '—',
          openPos:
            s?.approved_open_po_count != null && ['admin', 'warehouse'].includes(user?.role)
              ? s.approved_open_po_count
              : poRes.status === 'fulfilled'
                ? (poRes.value.data.purchaseOrders?.length ?? 0)
                : '—',
          pendingGrns:
            s?.draft_grn_count != null && ['admin', 'warehouse'].includes(user?.role)
              ? s.draft_grn_count
              : grnRes.status === 'fulfilled'
                ? (grnRes.value.data.grns?.length ?? 0)
                : '—',
          lowStockAlerts:
            s?.low_stock_product_count != null
              ? s.low_stock_product_count
              : lowRes.status === 'fulfilled'
                ? (lowRes.value.data.lowStock?.length ?? 0)
                : '—',
          expiryAlerts:
            s?.expiry_batch_count != null
              ? s.expiry_batch_count
              : expRes.status === 'fulfilled'
                ? (expRes.value.data.expiry?.length ?? 0)
                : '—',
          activeCustomers: custRes.status === 'fulfilled' ? custList.length : '—',
          overdueCustomers: custRes.status === 'fulfilled' ? custList.filter((c) => c.is_overdue).length : '—',
          pendingShopVisits: pendingCount,
          pendingVisitShops: pendRes?.status === 'fulfilled' ? (pendRes.value.data.shops || []) : [],
          lowStockItems,
        });
      } catch {
        // silently keep nulls
      }
    };
    load();
  }, [canSeePendingVisits, user?.role]);

  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  const kpis = useMemo(() => {
    if (period === 'monthly') {
      return [
        {
          label: 'Sales (MTD)',
          value: summary?.sales_mtd != null ? fmtMoney(summary.sales_mtd) : '—',
          hint: 'Invoice revenue this month',
          tone: 'accent',
        },
        {
          label: 'Sales (WTD)',
          value: summary?.sales_wtd != null ? fmtMoney(summary.sales_wtd) : '—',
          hint: 'Week to date performance',
          tone: 'info',
        },
        {
          label: 'Invoices (MTD)',
          value: summary?.invoices_mtd ?? '—',
          hint: 'Invoice count this month',
          tone: 'success',
        },
        {
          label: 'Outstanding AR',
          value: summary?.outstanding_ar != null ? fmtMoney(summary.outstanding_ar) : '—',
          hint: 'Open customer balances',
          tone: summary?.outstanding_ar > 0 ? 'warning' : 'success',
        },
      ];
    }

    return [
      {
        label: 'Low Stock Alerts',
        value: stats.lowStockAlerts ?? '—',
        hint: 'Products below reorder level',
        tone: stats.lowStockAlerts > 0 ? 'danger' : 'success',
      },
      {
        label: 'Expiry Alerts',
        value: stats.expiryAlerts ?? '—',
        hint: 'Batches expiring within 30 days',
        tone: stats.expiryAlerts > 0 ? 'warning' : 'success',
      },
      {
        label: 'Approved POs',
        value: stats.openPos ?? '—',
        hint: 'Ready for GRN processing',
        tone: 'accent',
      },
      {
        label: 'Pending Shop Visits',
        value: canSeePendingVisits ? (stats.pendingShopVisits ?? '—') : '—',
        hint: canSeePendingVisits ? 'Overdue route visits' : 'Role-restricted',
        tone: canSeePendingVisits && stats.pendingShopVisits > 0 ? 'warning' : 'info',
      },
    ];
  }, [period, summary, stats, canSeePendingVisits]);

  const topProducts = useMemo(() => {
    const rows = [...(stats.lowStockItems || [])];
    return rows
      .sort(
        (a, b) =>
          (Number(b.reorder_level || 0) - Number(b.total_qty_available || 0))
          - (Number(a.reorder_level || 0) - Number(a.total_qty_available || 0))
      )
      .slice(0, 6);
  }, [stats.lowStockItems]);

  const targetValue = summary?.sales_mtd != null && Number(summary.sales_mtd) > 0
    ? Math.ceil(Number(summary.sales_mtd) * 1.2)
    : 100000;
  const achievementValue = summary?.sales_mtd != null ? Number(summary.sales_mtd) : 0;
  const targetPercent = Math.max(0, Math.min(100, Math.round((achievementValue / targetValue) * 100)));
  const referenceDateMs = useMemo(() => {
    const base = summary?.as_of ? new Date(summary.as_of) : new Date();
    base.setHours(0, 0, 0, 0);
    return base.getTime();
  }, [summary]);

  return (
    <Layout title="Dashboard">
      <section className="dashboard-hero">
        <div className="dashboard-hero-text">
          <div className="dashboard-hero-date">{today}</div>
          <h2>Welcome back, {user?.fullName?.split(' ')[0] || 'User'}</h2>
          <p>{ROLE_LABELS[user?.role] || user?.role} · Operations control center</p>
        </div>
        <div className="dashboard-hero-chip">
          <span>{period === 'daily' ? 'Daily focus' : 'Monthly focus'}</span>
          <strong>Dashboard live</strong>
        </div>
      </section>

      <section className="dashboard-performance">
        <div className="dashboard-card dashboard-performance-main">
          <div className="dashboard-card-head">
            <div>
              <h3>Performance snapshot</h3>
              <p>Switch between daily execution and monthly sales view</p>
            </div>
            <div className="dashboard-toggle" role="tablist" aria-label="Dashboard period">
              <button
                className={`dashboard-toggle-btn${period === 'daily' ? ' active' : ''}`}
                onClick={() => setPeriod('daily')}
                role="tab"
                aria-selected={period === 'daily'}
              >
                Daily
              </button>
              <button
                className={`dashboard-toggle-btn${period === 'monthly' ? ' active' : ''}`}
                onClick={() => setPeriod('monthly')}
                role="tab"
                aria-selected={period === 'monthly'}
              >
                Monthly
              </button>
            </div>
          </div>
          <div className="dashboard-kpi-grid">
            {kpis.map((item) => (
              <article key={item.label} className={`dashboard-kpi-card ${toneClass(item.tone)}`}>
                <span className="dashboard-kpi-label">{item.label}</span>
                <strong className="dashboard-kpi-value">{item.value}</strong>
                <span className="dashboard-kpi-hint">{item.hint}</span>
              </article>
            ))}
          </div>
        </div>

        <div className="dashboard-card dashboard-target-card">
          <div className="dashboard-card-head">
            <div>
              <h3>Target vs Achievement</h3>
              <p>Auto benchmark from current MTD momentum</p>
            </div>
            <span className="badge badge-accent">{targetPercent}%</span>
          </div>
          <div className="dashboard-target-value">{fmtMoney(achievementValue)}</div>
          <div className="dashboard-target-meta">
            <span>Target: {fmtMoney(targetValue)}</span>
            <span>As of {summary?.as_of || 'today'}</span>
          </div>
          <div className="dashboard-progress-track">
            <div className="dashboard-progress-bar" style={{ width: `${targetPercent}%` }} />
          </div>
          <p className="dashboard-target-note">
            {targetPercent >= 100 ? 'Target reached. Keep momentum strong.' : `${100 - targetPercent}% left to reach benchmark target.`}
          </p>
        </div>
      </section>

      <section className="dashboard-card" style={{ marginBottom: '18px' }}>
        <div className="dashboard-card-head">
          <div>
            <h3>Quick actions</h3>
            <p>Frequently used shortcuts for daily workflow</p>
          </div>
        </div>
        <div className="dashboard-actions-grid">
          {quickActions.map((action) => (
            <Link key={action.to} to={action.to} className="dashboard-action-tile">
              <div className="dashboard-action-icon" style={{ color: action.color, background: action.bg }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </div>
              <div>
                <div className="dashboard-action-title">{action.label}</div>
                <div className="dashboard-action-desc">{action.desc}</div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="dashboard-lower-grid">
        <article className="dashboard-card">
          <div className="dashboard-card-head">
            <div>
              <h3>Route / store status</h3>
              <p>Overdue scheduled visits requiring follow-up</p>
            </div>
            {canSeePendingVisits && <span className="badge badge-warning">{stats.pendingShopVisits ?? 0} pending</span>}
          </div>

          {!canSeePendingVisits && (
            <div className="dashboard-empty">You do not have permission to view pending visit details.</div>
          )}
          {canSeePendingVisits && stats.pendingVisitShops.length === 0 && (
            <div className="dashboard-empty">No overdue shop visits. Route schedule is healthy.</div>
          )}
          {canSeePendingVisits && stats.pendingVisitShops.length > 0 && (
            <div className="dashboard-list">
              {stats.pendingVisitShops.slice(0, 6).map((shop) => {
                const daysOverdue = Math.max(
                  0,
                  Math.floor((referenceDateMs - new Date(shop.next_visit_date).getTime()) / (1000 * 60 * 60 * 24))
                );
                return (
                  <div key={shop.id} className="dashboard-list-item">
                    <div>
                      <div className="dashboard-list-title">{shop.name}</div>
                      <div className="dashboard-list-sub">{shop.route_name} · {shop.route_region}</div>
                    </div>
                    <div className="dashboard-list-meta">
                      <span>{shop.next_visit_date}</span>
                      <strong>{daysOverdue}d overdue</strong>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>

        <article className="dashboard-card">
          <div className="dashboard-card-head">
            <div>
              <h3>Top products</h3>
              <p>Operational priority products from stock signals</p>
            </div>
          </div>
          {topProducts.length === 0 && (
            <div className="dashboard-empty">Product signals are loading or currently unavailable.</div>
          )}
          {topProducts.length > 0 && (
            <div className="dashboard-list">
              {topProducts.map((product) => {
                const qty = Number(product.total_qty_available || 0);
                const reorder = Number(product.reorder_level || 0);
                const deficit = Math.max(0, reorder - qty);
                return (
                  <div key={product.product_id} className="dashboard-list-item">
                    <div>
                      <div className="dashboard-list-title">{product.product_name}</div>
                      <div className="dashboard-list-sub">{product.category || 'General'}</div>
                    </div>
                    <div className="dashboard-list-meta">
                      <span>Qty {qty} / RL {reorder}</span>
                      <strong className={deficit > 0 ? 'text-danger' : 'text-success'}>
                        {deficit > 0 ? `-${deficit}` : 'OK'}
                      </strong>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </article>
      </section>
    </Layout>
  );
}
