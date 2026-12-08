import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Layout from '../components/Layout';
import { dashboardApi } from '../services/day12';
import { salesRouteApi, shopApi, repApi } from '../services/day7';
import api from '../services/api';

const KPI_COLORS = ['#00796B', '#558B2F', '#1565C0', '#4527A0', '#BF360C', '#37474F', '#6A1F1A'];

function formatKpiValue(kpi) {
  const v = Number(kpi?.actual ?? 0);
  if (kpi?.valueType === 'amount') return fmtMoney(v);
  if (kpi?.valueType === 'percent') return `${v}%`;
  return fmtNum(v);
}

function formatKpiSub(kpi) {
  if (!kpi?.target || Number(kpi.target) <= 0) return 'no target set';
  const target = kpi.valueType === 'amount'
    ? fmtMoney(kpi.target)
    : kpi.valueType === 'percent'
      ? `${kpi.target}%`
      : fmtNum(kpi.target);
  return `target ${target} · ${kpi.achievementPercent}%`;
}

function fmtMoney(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return 'Rs. ' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtNum(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString();
}

// ── Circular progress SVG ──────────────────────────────────────
function CircularProgress({ percent }) {
  const r = 65;
  const cx = 80, cy = 80;
  const circ = 2 * Math.PI * r;
  const offset = circ - (Math.min(100, Math.max(0, percent)) / 100) * circ;
  return (
    <svg width="160" height="160" viewBox="0 0 160 160">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="12" />
      <circle
        cx={cx} cy={cy} r={r} fill="none" stroke="#fff" strokeWidth="12"
        strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round"
        transform={`rotate(-90 ${cx} ${cy})`}
        style={{ transition: 'stroke-dashoffset 1s cubic-bezier(0.16,1,0.3,1)' }}
      />
      <text x={cx} y={cy - 8} textAnchor="middle" fill="#fff" fontSize="28" fontWeight="700" fontFamily="Inter,sans-serif">
        {percent}%
      </text>
      <text x={cx} y={cy + 16} textAnchor="middle" fill="rgba(255,255,255,0.72)" fontSize="11" fontFamily="Inter,sans-serif">
        of target
      </text>
    </svg>
  );
}

// ── KPI tile ─────────────────────────────────────────────────
function KpiTile({ label, value, sub, color, loading }) {
  return (
    <div className="rep-kpi-tile" style={{ background: color }}>
      <span className="rep-kpi-label">{label}</span>
      <strong className="rep-kpi-value">{loading ? '…' : value}</strong>
      {sub && <span className="rep-kpi-sub">{sub}</span>}
    </div>
  );
}

export default function SalesRepDashboard() {
  const { user } = useAuth();
  const [tab, setTab] = useState('daily');
  const [summary, setSummary]     = useState(null);
  const [routes, setRoutes]       = useState([]);
  const [shops, setShops]         = useState([]);
  const [invoices, setInvoices]   = useState([]);
  const [kpiData, setKpiData]     = useState(null);
  const [loading, setLoading]     = useState(true);
  const [kpiLoading, setKpiLoading] = useState(true);

  const periodMap = { daily: 'daily', weekly: 'weekly', monthly: 'monthly' };
  const activePeriod = periodMap[tab] || 'daily';

  const todayIso = new Date().toISOString().slice(0, 10);
  const todayLabel = new Date().toLocaleDateString('en-GB', {
    weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
  });
  const monthLabel = new Date().toLocaleString('en-US', { month: 'long', year: 'numeric' });

  useEffect(() => {
    setLoading(true);
    Promise.allSettled([
      dashboardApi.getSummary(),
      salesRouteApi.list({ limit: 200 }),
      shopApi.list({ limit: 500 }),
      api.get('/invoices', { params: { limit: 300 } }),
    ]).then(([sumR, routeR, shopR, invR]) => {
      if (sumR.status === 'fulfilled')   setSummary(sumR.value?.data?.summary ?? null);
      if (routeR.status === 'fulfilled') setRoutes(routeR.value?.data?.routes ?? []);
      if (shopR.status === 'fulfilled')  setShops(shopR.value?.data?.shops ?? []);
      if (invR.status === 'fulfilled')   setInvoices(invR.value?.data?.invoices ?? []);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    setKpiLoading(true);
    repApi.kpiAchievements({ period: activePeriod })
      .then((res) => setKpiData(res.data))
      .catch(() => setKpiData(null))
      .finally(() => setKpiLoading(false));
  }, [activePeriod]);

  const outstandingAr = Number(summary?.outstanding_ar ?? 0);
  const primary = kpiData?.primary;
  const targetValue = Number(primary?.target ?? 0);
  const achievementValue = Number(primary?.actual ?? 0);
  const achievePct = primary?.achievementPercent ?? 0;

  const kpiTiles = (kpiData?.kpis || [])
    .filter((k) => !kpiData?.primary || k.key !== kpiData.primary.key)
    .map((k, i) => ({
      label: k.label,
      value: formatKpiValue(k),
      sub: formatKpiSub(k),
      color: KPI_COLORS[i % KPI_COLORS.length],
    }));

  const todayStr = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

  return (
    <Layout title="Dashboard">

      {/* ── Rep Header ── */}
      <div className="rep-header">
        <div>
          <h2 className="rep-header-name">{user?.fullName || user?.username || 'Sales Rep'}</h2>
          <p className="rep-header-sub">{todayLabel}</p>
        </div>
        <div className="rep-tabs">
          <button className={`rep-tab${tab === 'daily'   ? ' active' : ''}`} onClick={() => setTab('daily')}>
            Daily Achievements
          </button>
          <button className={`rep-tab${tab === 'weekly'  ? ' active' : ''}`} onClick={() => setTab('weekly')}>
            Weekly Achievements
          </button>
          <button className={`rep-tab${tab === 'monthly' ? ' active' : ''}`} onClick={() => setTab('monthly')}>
            Monthly Achievements
          </button>
        </div>
      </div>

      {/* ── Top Section ── */}
      <div className="rep-top-grid">

        {/* Target card */}
        <div className="rep-target-card">
          <div className="rep-target-card-title">Target vs Achievement</div>
          <div className="rep-circle-wrap">
            <CircularProgress percent={achievePct} />
          </div>

          {/* Numerical comparison bar */}
          <div className="rep-target-bar">
            <div className="rep-target-bar-item">
              <span className="rep-target-bar-num">{targetValue > 0 ? fmtNum(Math.round(targetValue)) : '—'}</span>
              <span className="rep-target-bar-label">Target ({primary?.label || 'Net Sales'})</span>
            </div>
            <span className="rep-target-bar-vs">Vs</span>
            <div className="rep-target-bar-item">
              <span className="rep-target-bar-num rep-target-bar-num--ach">
                {kpiLoading ? '…' : (primary?.valueType === 'amount' ? fmtNum(Math.round(achievementValue)) : formatKpiValue({ ...primary, actual: achievementValue }))}
              </span>
              <span className="rep-target-bar-label">Achievement</span>
            </div>
          </div>

          <p className="rep-net-label">
            {primary?.label || 'Net sales'} &nbsp;
            <strong>{kpiLoading ? '…' : (primary?.valueType === 'amount' ? fmtMoney(achievementValue) : formatKpiValue({ ...primary, actual: achievementValue }))}</strong>
          </p>
        </div>

        {/* Nav tiles — 2 columns × 3 rows = 6 tiles */}
        <div className="rep-nav-tiles">
          <Link to="/rep/routes" className="rep-nav-tile rep-nav-tile--teal">
            <span className="rep-nav-tile-title">Routes</span>
            <span className="rep-nav-tile-sub">Bill By Routes</span>
            <span className="rep-nav-tile-count">{loading ? '…' : routes.length}</span>
          </Link>
          <Link to="/rep/shops" className="rep-nav-tile rep-nav-tile--olive">
            <span className="rep-nav-tile-title">Shop</span>
            <span className="rep-nav-tile-sub">Bill By Shops</span>
            <span className="rep-nav-tile-count">{loading ? '…' : shops.length}</span>
          </Link>
          <Link to="/invoices" className="rep-nav-tile rep-nav-tile--maroon">
            <span className="rep-nav-tile-title">Debtors</span>
            <span className="rep-nav-tile-sub">Filter By Routes</span>
            <span className="rep-nav-tile-count">{loading ? '…' : fmtMoney(outstandingAr)}</span>
          </Link>
          <Link to="/sales-references/new" className="rep-nav-tile rep-nav-tile--purple">
            <span className="rep-nav-tile-title">Pre-Sales</span>
            <span className="rep-nav-tile-sub">Take New Orders</span>
            <span className="rep-nav-tile-count">→</span>
          </Link>
          <Link to="/loading-sheets" className="rep-nav-tile rep-nav-tile--blue">
            <span className="rep-nav-tile-title">Loading</span>
            <span className="rep-nav-tile-sub">My Loading Sheets</span>
            <span className="rep-nav-tile-count">→</span>
          </Link>
          <Link to="/returns" className="rep-nav-tile rep-nav-tile--slate">
            <span className="rep-nav-tile-title">Returns</span>
            <span className="rep-nav-tile-sub">Sales Returns</span>
            <span className="rep-nav-tile-count">→</span>
          </Link>
        </div>
      </div>

      {/* ── KPI Grid ── */}
      <div className="rep-kpi-section">
        <h3 className="rep-kpi-section-title">
          {tab === 'daily'
            ? <>Today KPI <span>( {todayStr} )</span></>
            : tab === 'weekly'
            ? <>Weekly KPI <span>( week to {todayStr} )</span></>
            : <>Monthly KPI <span>( {monthLabel} )</span></>}
        </h3>
        <div className="rep-kpi-grid">
          {kpiTiles.length > 0
            ? kpiTiles.map(k => <KpiTile key={k.label} {...k} loading={kpiLoading} />)
            : <KpiTile label="KPIs" value="—" sub="Admin has not set targets yet" color="#37474F" loading={kpiLoading} />}
        </div>
      </div>

      {/* ── Daily Call Report banner ── */}
      <div style={{ marginTop: 16, display: 'flex', gap: 10 }}>
        <Link
          to="/rep/monthly-summary"
          style={{
            flex: 1, display: 'flex', alignItems: 'center', gap: 12,
            background: 'linear-gradient(135deg, #4c1d95 0%, #7c3aed 100%)',
            borderRadius: 12, padding: '13px 16px', textDecoration: 'none',
          }}
        >
          <span style={{ fontSize: 26 }}>📅</span>
          <div style={{ flex: 1 }}>
            <div style={{ color: '#fff', fontWeight: 800, fontSize: 14 }}>Monthly Summary</div>
            <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11, marginTop: 2 }}>
              Sales · Collection · Outstanding · Returns · Shortages
            </div>
          </div>
          <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 18 }}>›</div>
        </Link>
      </div>

      <div style={{ marginTop: 10, display: 'flex', gap: 10 }}>
        <Link
          to="/rep/end-of-day"
          state={{ view: 'dcr' }}
          style={{
            flex: 1, display: 'flex', alignItems: 'center', gap: 12,
            background: 'linear-gradient(135deg, #0f2744 0%, #1e4d8c 100%)',
            borderRadius: 12, padding: '13px 16px', textDecoration: 'none',
          }}
        >
          <span style={{ fontSize: 26 }}>📋</span>
          <div style={{ flex: 1 }}>
            <div style={{ color: '#fff', fontWeight: 800, fontSize: 14 }}>Daily Call Report</div>
            <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 11, marginTop: 2 }}>
              {todayStr} &nbsp;·&nbsp; Download / Print DCR
            </div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div style={{ color: '#f5a623', fontSize: 11, fontWeight: 700 }}>Today</div>
            <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 18, marginTop: 2 }}>›</div>
          </div>
        </Link>
        <Link
          to={`/reports?tab=field&date=${todayIso}`}
          style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: 3, background: '#fff', border: '1.5px solid #e2e8f0', borderRadius: 12,
            padding: '13px 14px', textDecoration: 'none', minWidth: 64,
            boxShadow: '0 1px 4px rgba(0,0,0,0.07)',
          }}
        >
          <ReportIcon />
          <span style={{ fontSize: 10, fontWeight: 700, color: '#0f2744', marginTop: 2 }}>Full DCR</span>
        </Link>
      </div>

      {/* ── Quick Actions ── */}
      <div className="dashboard-card" style={{ marginTop: 12 }}>
        <div className="dashboard-card-head">
          <div>
            <h3>Quick Actions</h3>
            <p>Your daily workflow shortcuts</p>
          </div>
        </div>
        <div className="rep-quick-actions">
          <Link to="/rep/routes"        className="rep-quick-btn rep-quick-btn--teal">   <RouteIcon />   My Routes    </Link>
          <Link to="/invoices"          className="rep-quick-btn rep-quick-btn--info">   <InvoiceIcon /> New Invoice  </Link>
          <Link to="/returns/new"       className="rep-quick-btn rep-quick-btn--danger"> <ReturnIcon />  Sales Return </Link>
          <Link to="/rep/shops"             className="rep-quick-btn rep-quick-btn--purple"> <ShopIcon />    Outlets      </Link>
          <Link to="/loading-sheets"    className="rep-quick-btn rep-quick-btn--success"><LoadIcon />    Loading      </Link>
          <Link to="/rep/price-list"    className="rep-quick-btn rep-quick-btn--amber"> <PriceListIcon /> Price List   </Link>
        </div>
      </div>

      {/* ── Recent Invoices ── */}
      {invoices.length > 0 && (
        <div className="dashboard-card" style={{ marginTop: 16 }}>
          <div className="dashboard-card-head">
            <div>
              <h3>Recent Invoices</h3>
              <p>Last {Math.min(invoices.length, 8)} transactions</p>
            </div>
            <Link to="/invoices" className="badge badge-accent" style={{ textDecoration: 'none', fontSize: '0.78rem' }}>
              View all
            </Link>
          </div>
          <div className="dashboard-list">
            {invoices.slice(0, 8).map(inv => (
              <Link key={inv.id} to={`/invoices/${inv.id}`} className="dashboard-list-item" style={{ textDecoration: 'none', color: 'inherit' }}>
                <div>
                  <div className="dashboard-list-title">{inv.shop_name || inv.customer_name || '—'}</div>
                  <div className="dashboard-list-sub">{inv.invoice_number} · {inv.invoice_date?.slice(0, 10)}</div>
                </div>
                <div className="dashboard-list-meta">
                  <span className={`badge badge-${inv.status === 'paid' ? 'success' : inv.status === 'cancelled' ? 'danger' : inv.status === 'partial' ? 'warning' : 'accent'}`}>
                    {inv.status}
                  </span>
                  <strong>Rs. {Number(inv.total_amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                </div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </Layout>
  );
}

// ── Inline icons ──────────────────────────────────────────────
function InvoiceIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>; }
function ReturnIcon()  { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.51"/></svg>; }
function ShopIcon()    { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>; }
function RouteIcon()   { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="6" cy="19" r="3"/><circle cx="18" cy="5" r="3"/><path d="M12 19h4.5a3.5 3.5 0 0 0 0-7h-8a3.5 3.5 0 0 1 0-7H12"/></svg>; }
function LoadIcon()    { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>; }
function PriceListIcon() { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>; }
function ReportIcon()  { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="12" y1="9" x2="8" y2="9"/></svg>; }
