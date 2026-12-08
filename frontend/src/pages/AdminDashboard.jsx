import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import api from '../services/api';
import { supplierApi, poApi, grnApi } from '../services/day3';
import { stockApi } from '../services/day4';
import { customerApi } from '../services/day6';
import { shopApi } from '../services/day7';
import { dashboardApi } from '../services/day12';
import HealthGauge from '../components/dashboard/HealthGauge';
import KpiCard from '../components/dashboard/KpiCard';
import QuickActionsPanel from '../components/dashboard/QuickActionsPanel';
import TargetPanel from '../components/dashboard/TargetPanel';
import RegionMap from '../components/dashboard/RegionMap';
import OpsLoadPanel from '../components/dashboard/OpsLoadPanel';
import ActivityFeed from '../components/dashboard/ActivityFeed';
import { fmtMoney, KPI_PALETTE } from '../components/dashboard/dashboardUtils';
import SalesTrendPanel from '../components/dashboard/SalesTrendPanel';
import SystemSettings from './SystemSettings';

/* ── KPI icon badges (Feather-style, tinted per tone) ── */
const svgProps = {
  viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
};
const IconMoney  = () => (<svg {...svgProps}><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>);
const IconTrend  = () => (<svg {...svgProps}><polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/></svg>);
const IconDoc    = () => (<svg {...svgProps}><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>);
const IconWallet = () => (<svg {...svgProps}><path d="M21 12V7H5a2 2 0 010-4h14v4"/><path d="M3 5v14a2 2 0 002 2h16v-5"/><path d="M18 12a2 2 0 000 4h4v-4z"/></svg>);
const IconAlert  = () => (<svg {...svgProps}><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>);
const IconClock  = () => (<svg {...svgProps}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>);
const IconCheck  = () => (<svg {...svgProps}><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>);
const IconBox    = () => (<svg {...svgProps}><path d="M21 16V8a2 2 0 00-1-1.73l-7-4a2 2 0 00-2 0l-7 4A2 2 0 003 8v8a2 2 0 001 1.73l7 4a2 2 0 002 0l7-4A2 2 0 0021 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>);

// Icon badge tone per KPI slot — mirrors the reference's multi-colour badges
const KPI_TONES = [
  { color: 'var(--accent)',  bg: 'var(--accent-dim)'  },
  { color: 'var(--info)',    bg: 'var(--info-bg)'     },
  { color: 'var(--success)', bg: 'var(--success-bg)'  },
  { color: 'var(--warning)', bg: 'var(--warning-bg)'  },
];

function fmtDateTime(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
    timeZone: 'Asia/Colombo',
  });
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const [dashTab, setDashTab] = useState('overview');
  const [cancellations, setCancellations] = useState([]);
  const [preorderCancellations, setPreorderCancellations] = useState([]);
  const [period, setPeriod] = useState('monthly');
  const [summary, setSummary] = useState(null);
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

  useEffect(() => {
    const load = async () => {
      const [adminRes, suppRes, poRes, grnRes, lowRes, expRes, custRes, pendRes] = await Promise.allSettled([
        dashboardApi.getAdmin(),
        supplierApi.list({ is_active: 'true' }),
        poApi.list({ status: 'approved' }),
        grnApi.list({ status: 'draft' }),
        stockApi.lowStockAlerts({}),
        stockApi.expiryAlerts({}),
        customerApi.list({ is_active: 'true' }),
        shopApi.pendingVisits(),
      ]);

      const s = adminRes.status === 'fulfilled' ? adminRes.value?.data?.summary : null;
      setSummary(s ?? null);

      const custList = custRes.status === 'fulfilled' ? (custRes.value.data.customers || []) : [];
      const lowStockItems = lowRes.status === 'fulfilled' ? (lowRes.value.data.lowStock || []) : [];

      setStats({
        suppliers: suppRes.status === 'fulfilled' ? (suppRes.value.data.suppliers?.length ?? 0) : '—',
        openPos: s?.approved_open_po_count ?? (poRes.status === 'fulfilled' ? (poRes.value.data.purchaseOrders?.length ?? 0) : '—'),
        pendingGrns: s?.draft_grn_count ?? (grnRes.status === 'fulfilled' ? (grnRes.value.data.grns?.length ?? 0) : '—'),
        lowStockAlerts: s?.low_stock_product_count ?? (lowRes.status === 'fulfilled' ? lowStockItems.length : '—'),
        expiryAlerts: s?.expiry_batch_count ?? (expRes.status === 'fulfilled' ? (expRes.value.data.expiry?.length ?? 0) : '—'),
        activeCustomers: custList.length,
        overdueCustomers: custList.filter((c) => c.is_overdue).length,
        pendingShopVisits: pendRes.status === 'fulfilled' ? (pendRes.value.data.shops?.length ?? 0) : '—',
        pendingVisitShops: pendRes.status === 'fulfilled' ? (pendRes.value.data.shops || []) : [],
        lowStockItems,
      });
    };
    load();
  }, []);

  useEffect(() => {
    api.get('/dashboard/invoice-cancellations')
      .then(r => setCancellations(r.data?.cancellations ?? []))
      .catch(() => {});
    api.get('/dashboard/preorder-cancellations')
      .then(r => setPreorderCancellations(r.data?.cancellations ?? []))
      .catch(() => {});
  }, []);

  const DASH_TABS = [
    { key: 'overview', label: 'Overview', icon: '📊' },
    { key: 'settings', label: 'Settings', icon: '⚙️' },
  ];

  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });

  const hour = new Date().getHours();
  const greetWord = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = user?.fullName?.split(' ')[0] || 'Admin';

  const monthlyKpis = useMemo(() => [
    {
      label: 'Sales (MTD)',
      value: summary?.sales_mtd != null ? `Rs ${fmtMoney(summary.sales_mtd)}` : '—',
      hint: 'Invoice revenue this month',
      delta: summary?.deltas?.sales_mtd,
      deltaLabel: 'vs prior month',
      trend: summary?.trends?.sales_7d,
      icon: <IconMoney />,
    },
    {
      label: 'Sales (WTD)',
      value: summary?.sales_wtd != null ? `Rs ${fmtMoney(summary.sales_wtd)}` : '—',
      hint: 'Week to date performance',
      delta: summary?.deltas?.sales_wtd,
      deltaLabel: 'vs prior week',
      trend: summary?.trends?.sales_7d,
      icon: <IconTrend />,
    },
    {
      label: 'Invoices (MTD)',
      value: summary?.invoices_mtd ?? '—',
      hint: 'Invoice count this month',
      delta: summary?.deltas?.invoices_mtd,
      deltaLabel: 'vs prior month',
      trend: summary?.trends?.invoices_7d,
      icon: <IconDoc />,
    },
    {
      label: 'Outstanding AR',
      value: summary?.outstanding_ar != null ? `Rs ${fmtMoney(summary.outstanding_ar)}` : '—',
      hint: 'Open customer balances',
      delta: summary?.deltas?.outstanding_ar,
      deltaLabel: 'vs 30d ago',
      trend: summary?.trends?.sales_7d,
      icon: <IconWallet />,
    },
  ], [summary]);

  const dailyKpis = useMemo(() => [
    { label: 'Low Stock Alerts', value: stats.lowStockAlerts ?? '—', hint: 'Products below reorder level', icon: <IconAlert /> },
    { label: 'Expiry Alerts', value: stats.expiryAlerts ?? '—', hint: 'Batches expiring within 30 days', icon: <IconClock /> },
    { label: 'Approved POs', value: stats.openPos ?? '—', hint: 'Ready for GRN processing', icon: <IconCheck /> },
    { label: 'Pending GRNs', value: stats.pendingGrns ?? '—', hint: 'Draft GRNs awaiting approval', icon: <IconBox /> },
  ], [stats]);

  const kpis = period === 'monthly' ? monthlyKpis : dailyKpis;

  return (
    <Layout title="Dashboard">

      <div className="admin-dash-tabs">
        {DASH_TABS.map(t => (
          <button
            key={t.key}
            type="button"
            onClick={() => setDashTab(t.key)}
            className={`admin-dash-tab-btn${dashTab === t.key ? ' admin-dash-tab-btn--active' : ''}`}
          >
            <span>{t.icon}</span>{t.label}
          </button>
        ))}
      </div>

      {dashTab === 'settings' && <SystemSettings />}

      {dashTab === 'overview' && <>
      {/* ── Greeting header ── */}
      <div className="mdash-header">
        <div>
          <h1 className="mdash-greeting">{greetWord}, {firstName} <span className="mdash-wave">👋</span></h1>
          <p className="mdash-sub">Here's what's happening across your distribution network today.</p>
        </div>
        <div className="mdash-datepill">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>
          </svg>
          {today}
        </div>
      </div>

      {/* ── KPI row ── */}
      <section className="db2-kpi-row">
        <div className="db2-kpi-period-toggle">
          <span className="db2-kpi-period-label">View:</span>
          {['monthly', 'daily'].map((p) => (
            <button key={p} type="button"
              className={`db2-period-btn${period === p ? ' active' : ''}`}
              onClick={() => setPeriod(p)}>
              {p.charAt(0).toUpperCase() + p.slice(1)}
            </button>
          ))}
        </div>
        <div className="db2-kpi-cards">
          {kpis.map((item, i) => {
            const pal = KPI_PALETTE[i % 4];
            const tone = KPI_TONES[i % 4];
            return (
              <KpiCard key={item.label} label={item.label} value={item.value}
                hint={item.hint}
                delta={period === 'monthly' ? item.delta : undefined}
                deltaLabel={period === 'monthly' ? item.deltaLabel : undefined}
                trend={period === 'monthly' ? item.trend : []}
                palette={pal}
                icon={item.icon}
                style={{
                  '--kpi-top': pal.top, '--kpi-value-color': pal.value, '--kpi-glow': pal.glow,
                  '--kpi-icon-color': tone.color, '--kpi-icon-bg': tone.bg,
                }}
              />
            );
          })}
        </div>
      </section>

      {/* ── Row 1 (2-col): Sales bar chart | Invoice line chart ── */}
      <section className="admin-dash-grid-2">
        <SalesTrendPanel summary={summary} layout="bar-only" />
        <SalesTrendPanel summary={summary} layout="line-only" />
      </section>

      {/* ── Row 2 (2-col): Quick Actions | Target Panel ── */}
      <section className="admin-dash-grid-2">
        <QuickActionsPanel />
        <TargetPanel summary={summary} />
      </section>

      {/* ── Row 3 (2-col): Health Gauge | Ops Load ── */}
      <section className="admin-dash-grid-2">
        <HealthGauge stats={stats} summary={summary} />
        <OpsLoadPanel opsLoad={summary?.ops_load} />
      </section>

      {/* ── Row 4 (2-col): Region Map | Activity Feed ── */}
      <section className="admin-dash-grid-2 admin-dash-grid-2--last">
        <RegionMap regions={summary?.region_summary} />
        <ActivityFeed items={summary?.activity} />
      </section>

      <section className="db2-panel" style={{ marginTop: 20 }}>
        <div className="db2-panel-header">
          <div className="db2-panel-title">
            <span style={{ color: '#ef4444' }}>⊘</span> Cancelled Invoices
          </div>
          {cancellations.length > 0 && (
            <div className="db2-count-badge db2-count-badge--danger">{cancellations.length} records</div>
          )}
        </div>
        {cancellations.length === 0 ? (
          <div className="db2-empty-state"><span>No cancelled invoices.</span></div>
        ) : (
          <>
            <div className="admin-cancel-table-wrap">
              <table className="admin-cancel-table">
                <thead>
                  <tr>
                    {['Invoice #', 'Shop', 'Amount', 'Cancelled By', 'Date & Time', 'Reason'].map(h => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cancellations.map(c => {
                    const d = c.details || {};
                    return (
                      <tr key={c.id}>
                        <td className="admin-cancel-inv">{d.invoice_number || '—'}</td>
                        <td>{d.shop_name || '—'}</td>
                        <td>Rs {Number(d.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                        <td className="admin-cancel-muted">{c.cancelled_by || c.username || '—'}</td>
                        <td className="admin-cancel-date">{fmtDateTime(c.created_at)}</td>
                        <td className="admin-cancel-muted">{d.reason || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="admin-cancel-cards">
              {cancellations.map(c => {
                const d = c.details || {};
                return (
                  <article key={c.id} className="admin-cancel-card">
                    <div className="admin-cancel-card-head">
                      <span className="admin-cancel-inv">{d.invoice_number || '—'}</span>
                      <span className="admin-cancel-card-amt">
                        Rs {Number(d.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="admin-cancel-card-row"><span>Shop</span><strong>{d.shop_name || '—'}</strong></div>
                    <div className="admin-cancel-card-row"><span>By</span><strong>{c.cancelled_by || c.username || '—'}</strong></div>
                    <div className="admin-cancel-card-row"><span>When</span><strong>{fmtDateTime(c.created_at)}</strong></div>
                    {d.reason && (
                      <div className="admin-cancel-card-reason">{d.reason}</div>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      <section className="db2-panel" style={{ marginTop: 20 }}>
        <div className="db2-panel-header">
          <div className="db2-panel-title">
            <span style={{ color: '#f59e0b' }}>⊘</span> Cancelled Pre-Orders
          </div>
          {preorderCancellations.length > 0 && (
            <div className="db2-count-badge db2-count-badge--danger">{preorderCancellations.length} records</div>
          )}
        </div>
        {preorderCancellations.length === 0 ? (
          <div className="db2-empty-state"><span>No cancelled pre-orders.</span></div>
        ) : (
          <>
            <div className="admin-cancel-table-wrap">
              <table className="admin-cancel-table">
                <thead>
                  <tr>
                    {['Shop', 'Credit Released', 'Prior Status', 'Cancelled By', 'Role', 'Date & Time', 'Reason'].map(h => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preorderCancellations.map(c => {
                    const d = c.details || {};
                    return (
                      <tr key={c.id}>
                        <td><strong>{d.shop_name || '—'}</strong></td>
                        <td>{Number(d.credit_released) > 0 ? `Rs ${Number(d.credit_released).toLocaleString(undefined, { minimumFractionDigits: 2 })}` : '—'}</td>
                        <td>{d.prior_status === 'open' ? 'Confirmed' : 'Draft'}</td>
                        <td>{c.cancelled_by || c.username || '—'}</td>
                        <td>{c.cancelled_by_role || '—'}</td>
                        <td className="admin-cancel-date">{fmtDateTime(c.created_at)}</td>
                        <td className="admin-cancel-muted">{d.reason || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="admin-cancel-cards">
              {preorderCancellations.map(c => {
                const d = c.details || {};
                return (
                  <article key={c.id} className="admin-cancel-card">
                    <div className="admin-cancel-card-head">
                      <span className="admin-cancel-card-shop">{d.shop_name || '—'}</span>
                      <span className="admin-cancel-card-badge">
                        {d.prior_status === 'open' ? 'Confirmed' : 'Draft'}
                      </span>
                    </div>
                    {Number(d.credit_released) > 0 && (
                      <div className="admin-cancel-card-row">
                        <span>Credit released</span>
                        <strong>Rs {Number(d.credit_released).toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
                      </div>
                    )}
                    <div className="admin-cancel-card-row"><span>By</span><strong>{c.cancelled_by || c.username || '—'}</strong></div>
                    <div className="admin-cancel-card-row"><span>Role</span><strong>{c.cancelled_by_role || '—'}</strong></div>
                    <div className="admin-cancel-card-row"><span>When</span><strong>{fmtDateTime(c.created_at)}</strong></div>
                    {d.reason && (
                      <div className="admin-cancel-card-reason">{d.reason}</div>
                    )}
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>
      </>}

    </Layout>
  );
}
