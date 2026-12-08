import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { salespersonApi, salesRouteApi, shopApi, loadingSheetApi, unloadingApi, salesReturnUnloadingApi } from '../services/day7';
import { stockApi } from '../services/day4';
import { invoiceApi, salesReferenceApi } from '../services/day8';
import { customerReturnsApi, repShopReturnsApi } from '../services/day9';
import { distributionExpensesApi } from '../services/day10';
import api from '../services/api';
import { fmtDateTimeLK, fmtQty } from '../utils';
import RepKpiTargetsPanel from '../components/RepKpiTargetsPanel';

const LK = 'Asia/Colombo';

function todayIso() {
  return new Date().toLocaleDateString('en-CA', { timeZone: LK });
}

function fmtDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en-GB', { timeZone: LK, day: '2-digit', month: 'short', year: 'numeric' });
  } catch { return String(iso).slice(0, 10); }
}

function fmtMoney(n) {
  return 'Rs ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function initials(name) {
  return (name || '?').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
}

const INV_STATUS = {
  paid: 'badge-success', partial: 'badge-warning', open: 'badge-danger', cancelled: 'badge-neutral',
};
const PRE_STATUS = {
  draft: 'badge-neutral', open: 'badge-info', submitted: 'badge-success', completed: 'badge-neutral', cancelled: 'badge-danger',
};
const RET_STATUS = {
  pending: 'badge-warning', approved: 'badge-success', rejected: 'badge-danger',
};

const REP_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'kpi-targets', label: 'KPI Targets' },
  { id: 'routes', label: 'Routes & Shops' },
  { id: 'stock', label: 'Van Stock' },
  { id: 'loading', label: 'Loading' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'preorders', label: 'Pre-Orders' },
  { id: 'returns', label: 'Returns' },
  { id: 'finance', label: 'Finance' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'messages', label: 'Messages' },
  { id: 'daily', label: 'Daily Report' },
];

const AGENT_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'preorders', label: 'Pre-Orders' },
  { id: 'invoices', label: 'Invoices' },
  { id: 'messages', label: 'Messages' },
  { id: 'daily', label: 'Daily Report' },
];

function KpiCard({ label, value, sub, accent = 'var(--accent)' }) {
  return (
    <div className="stat-card" style={{ padding: '14px 16px', position: 'relative', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, background: accent }} />
      <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-3)', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-1)', fontFamily: 'monospace' }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

function EmptyBlock({ text }) {
  return <div className="table-empty" style={{ padding: 32, textAlign: 'center' }}>{text}</div>;
}

function MobileCard({ rows }) {
  return (
    <div className="supplier-cards show-mobile" style={{ marginTop: 12 }}>
      {rows}
    </div>
  );
}

export default function SalespersonProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toggling, setToggling] = useState(false);

  const sp = profile?.salesperson;
  const kpis = profile?.kpis;
  const isSalesRep = sp?.kind === 'sales_rep';
  const tabs = isSalesRep ? REP_TABS : AGENT_TABS;
  const validTabIds = tabs.map(t => t.id);

  const activeTab = validTabIds.includes(searchParams.get('tab')) ? searchParams.get('tab') : 'overview';

  const setTab = (tabId) => {
    setSearchParams({ tab: tabId }, { replace: true });
  };

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await salespersonApi.getProfile(id);
      setProfile(res.data);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { loadProfile(); }, [loadProfile]);

  const toggleActive = async () => {
    if (!isAdmin || !sp) return;
    setToggling(true);
    try {
      await salespersonApi.update(sp.id, { isActive: !sp.is_active });
      toast(sp.is_active ? 'Salesperson deactivated' : 'Salesperson activated', 'success');
      await loadProfile();
    } catch (err) {
      toast(err.response?.data?.message || 'Update failed', 'error');
    } finally {
      setToggling(false);
    }
  };

  // Billing Store: which stock pool this rep's invoices deduct from by default.
  // 'van' = Van Stock (rep) | 'pre' = Pre Billing Stock (rep_pre). Admin-only.
  const [savingBilling, setSavingBilling] = useState(false);
  const setBillingStore = async (choice) => {
    if (!isAdmin || !sp || savingBilling || choice === (sp.billing_store || 'van')) return;
    setSavingBilling(true);
    try {
      await salespersonApi.update(sp.id, { billingStore: choice });
      toast(choice === 'pre' ? 'Billing store set to Pre Billing Stock' : 'Billing store set to Van Stock', 'success');
      await loadProfile();
    } catch (err) {
      toast(err.response?.data?.message || 'Update failed', 'error');
    } finally {
      setSavingBilling(false);
    }
  };

  if (loading) {
    return (
      <Layout title="Salesperson Profile">
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <div className="spinner" /> Loading profile…
        </div>
      </Layout>
    );
  }

  if (error || !sp) {
    return (
      <Layout title="Salesperson Profile">
        <div className="alert alert-error" style={{ marginBottom: 16 }}>{error || 'Not found'}</div>
        <button type="button" className="btn btn-ghost" onClick={() => navigate('/salespersons')}>← Back to list</button>
      </Layout>
    );
  }

  return (
    <Layout title={`${sp.full_name} — Profile`}>
      <style>{`
        .sp-tab-bar {
          display: flex; gap: 6px; overflow-x: auto; padding-bottom: 4px;
          -webkit-overflow-scrolling: touch; scrollbar-width: none;
        }
        .sp-tab-bar::-webkit-scrollbar { display: none; }
        .sp-tab {
          flex-shrink: 0; padding: 8px 14px; border-radius: 999px; border: 1px solid var(--border);
          background: var(--bg-elevated); color: var(--text-2); font-size: 12px; font-weight: 600;
          cursor: pointer; white-space: nowrap; transition: all 0.15s;
        }
        .sp-tab.active {
          background: var(--accent); color: #000; border-color: var(--accent); font-weight: 700;
        }
        .sp-kpi-grid {
          display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px;
        }
        @media (max-width: 768px) {
          .sp-kpi-grid { grid-template-columns: repeat(2, 1fr); }
          .sp-header-actions { flex-direction: column; align-items: stretch !important; }
        }
        @media (max-width: 420px) {
          .sp-kpi-grid { grid-template-columns: 1fr; }
        }
      `}</style>

      {/* Breadcrumb */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <Link to="/salespersons" style={{ fontSize: 13, color: 'var(--text-3)', textDecoration: 'none' }}>← Salespersons</Link>
        <span style={{ color: 'var(--text-3)', fontSize: 11 }}>/</span>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{sp.full_name}</span>
      </div>

      {/* Header */}
      <div className="card" style={{ padding: '18px 20px', marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{
            width: 56, height: 56, borderRadius: '50%', background: 'var(--accent)', color: '#000',
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 18, fontWeight: 800, flexShrink: 0,
          }}>
            {initials(sp.full_name)}
          </div>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>{sp.full_name}</h2>
              {sp.rep_number && <span className="mono" style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 700 }}>#{sp.rep_number}</span>}
              <span className={`badge ${sp.kind === 'agent' ? 'badge-warning' : 'badge-info'}`} style={{ textTransform: 'capitalize' }}>
                {sp.kind?.replace('_', ' ')}
              </span>
              <span className={`badge ${sp.is_active ? 'badge-success' : 'badge-neutral'}`}>
                {sp.is_active ? 'Active' : 'Inactive'}
              </span>
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-3)', marginTop: 6 }}>
              @{sp.username} · {sp.email || 'No email'} · Role: {sp.role}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 4 }}>
              Linked since {fmtDate(sp.created_at)}
            </div>
          </div>
          <div className="sp-header-actions" style={{ display: 'flex', gap: 8, flexShrink: 0, alignItems: 'center', flexWrap: 'wrap' }}>
            {isSalesRep && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start', marginRight: 4 }}
                title={isAdmin ? 'Which stock pool this rep bills from by default' : undefined}>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '.03em' }}>Billing Store</span>
                <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 999, overflow: 'hidden' }}>
                  {[{ v: 'van', l: 'Van Stock' }, { v: 'pre', l: 'Pre Billing Stock' }].map(opt => {
                    const active = (sp.billing_store || 'van') === opt.v;
                    return (
                      <button key={opt.v} type="button"
                        disabled={!isAdmin || savingBilling}
                        onClick={() => setBillingStore(opt.v)}
                        style={{ border: 'none', padding: '5px 12px', fontSize: 12, fontWeight: 700,
                          cursor: isAdmin ? 'pointer' : 'default',
                          background: active ? 'var(--accent)' : 'transparent',
                          color: active ? '#fff' : 'var(--text-2)' }}>
                        {opt.l}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {isAdmin && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={toggling} onClick={toggleActive}>
                {sp.is_active ? 'Deactivate' : 'Activate'}
              </button>
            )}
            {isSalesRep && (
              <Link to={`/loading-sheets/new?salespersonId=${sp.id}`} className="btn btn-primary btn-sm">+ Loading Sheet</Link>
            )}
            <Link to={`/admin/rep-report?spId=${sp.id}`} className="btn btn-ghost btn-sm">Daily report ↗</Link>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="sp-tab-bar" style={{ marginBottom: 16 }}>
        {tabs.map(t => (
          <button key={t.id} type="button" className={`sp-tab ${activeTab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === 'messages' && kpis?.unreadMessages > 0 && (
              <span style={{ marginLeft: 6, background: '#dc2626', color: '#fff', borderRadius: 20, padding: '1px 6px', fontSize: 10 }}>{kpis.unreadMessages}</span>
            )}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <OverviewTab profile={profile} isSalesRep={isSalesRep} onTab={setTab} />
      )}
      {activeTab === 'kpi-targets' && isSalesRep && (
        <RepKpiTargetsPanel salespersonId={sp.id} readOnly={!isAdmin} />
      )}
      {activeTab === 'routes' && isSalesRep && <RoutesTab spId={sp.id} routes={profile.routes || []} />}
      {activeTab === 'stock' && isSalesRep && <StockTab spId={sp.id} />}
      {activeTab === 'loading' && isSalesRep && <LoadingTab spId={sp.id} />}
      {activeTab === 'invoices' && <InvoicesTab spId={sp.id} />}
      {activeTab === 'preorders' && <PreOrdersTab spId={sp.id} />}
      {activeTab === 'returns' && isSalesRep && <ReturnsTab spId={sp.id} />}
      {activeTab === 'finance' && isSalesRep && <FinanceTab spId={sp.id} />}
      {activeTab === 'expenses' && isSalesRep && <ExpensesTab spId={sp.id} />}
      {activeTab === 'messages' && <MessagesTab userId={sp.user_id} onRead={loadProfile} />}
      {activeTab === 'daily' && <DailyReportTab spId={sp.id} repName={sp.full_name} />}
    </Layout>
  );
}

function OverviewTab({ profile, isSalesRep, onTab }) {
  const kpis = profile.kpis || {};
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="sp-kpi-grid">
        {isSalesRep && (
          <>
            <KpiCard label="Routes" value={kpis.routeCount ?? 0} accent="#1e4d8c" />
            <KpiCard label="Shops" value={kpis.shopCount ?? 0} accent="#0891b2" />
            <KpiCard label="Van SKUs" value={kpis.vanSkuCount ?? 0} sub={`${fmtQty(kpis.vanTotalQty)} units`} accent="#7c3aed" />
            <KpiCard label="Open AR" value={fmtMoney(kpis.openAr)} sub={`${kpis.openInvoiceCount ?? 0} invoices`} accent="#dc2626" />
          </>
        )}
        <KpiCard label="Today invoices" value={kpis.todayInvoiceCount ?? 0} sub={fmtMoney(kpis.todayInvoiced)} accent="#059669" />
        <KpiCard label="Today collected" value={fmtMoney(kpis.todayCollected)} accent="#16a34a" />
        <KpiCard label="Open pre-orders" value={kpis.openPreOrders ?? 0} sub={`${kpis.submittedPreOrders ?? 0} submitted`} accent="#7c3aed" />
        {isSalesRep && (
          <>
            <KpiCard label="Pending handovers" value={kpis.pendingHandovers ?? 0} sub={kpis.rejectedHandovers ? `${kpis.rejectedHandovers} rejected` : null} accent="#f59e0b" />
            <KpiCard label="Pending returns" value={kpis.pendingReturns ?? 0} accent="#ea580c" />
            <KpiCard label="Loading sheets" value={kpis.approvedLoadingSheets ?? 0} sub={`${kpis.draftLoadingSheets ?? 0} draft`} accent="#1e4d8c" />
          </>
        )}
        {kpis.unreadMessages > 0 && (
          <KpiCard label="Unread messages" value={kpis.unreadMessages} accent="#dc2626" />
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
        <div className="card" style={{ padding: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Recent invoices</div>
          {(profile.recentInvoices || []).length === 0
            ? <EmptyBlock text="No recent invoices" />
            : profile.recentInvoices.map(inv => (
              <Link key={inv.id} to={`/invoices/${inv.id}`} style={{ display: 'block', padding: '8px 0', borderBottom: '1px solid var(--border)', textDecoration: 'none', color: 'inherit' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>{inv.invoice_number}</span>
                  <span style={{ fontWeight: 700 }}>{fmtMoney(inv.total_amount)}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>{inv.shop_name} · {fmtDate(inv.invoice_date)}</div>
              </Link>
            ))}
          <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={() => onTab('invoices')}>View all →</button>
        </div>

        <div className="card" style={{ padding: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Recent pre-orders</div>
          {(profile.recentPreOrders || []).length === 0
            ? <EmptyBlock text="No recent pre-orders" />
            : profile.recentPreOrders.map(po => (
              <Link key={po.id} to={`/sales-references/${po.id}`} style={{ display: 'block', padding: '8px 0', borderBottom: '1px solid var(--border)', textDecoration: 'none', color: 'inherit' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <span className="mono" style={{ fontSize: 12, fontWeight: 600 }}>{po.preorder_number}</span>
                  <span className={`badge ${PRE_STATUS[po.status] || 'badge-neutral'}`}>{po.status}</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>{po.shop_name} · {fmtDate(po.created_at)}</div>
              </Link>
            ))}
          <button type="button" className="btn btn-ghost btn-sm" style={{ marginTop: 10 }} onClick={() => onTab('preorders')}>View all →</button>
        </div>
      </div>

      {isSalesRep && (profile.routes || []).length > 0 && (
        <div className="card" style={{ padding: 16 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Assigned routes</div>
          <div className="table-wrap hide-mobile">
            <table className="table">
              <thead><tr><th>Route</th><th>Region</th><th>Shops</th></tr></thead>
              <tbody>
                {profile.routes.map(r => (
                  <tr key={r.id}>
                    <td className="text-strong">{r.name}</td>
                    <td>{r.region || '—'}</td>
                    <td>{r.shop_count ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <MobileCard rows={profile.routes.map(r => (
            <div key={r.id} className="supplier-card">
              <div className="supplier-card-header"><span className="supplier-card-name">{r.name}</span><span>{r.shop_count ?? 0} shops</span></div>
              {r.region && <div className="supplier-card-row"><span className="label">Region</span><span>{r.region}</span></div>}
            </div>
          ))} />
        </div>
      )}
    </div>
  );
}

function RoutesTab({ spId, routes: initialRoutes }) {
  const [routes, setRoutes] = useState(initialRoutes);
  const [expanded, setExpanded] = useState(null);
  const [shops, setShops] = useState({});
  const [loadingShops, setLoadingShops] = useState(null);

  useEffect(() => {
    salesRouteApi.list({ salespersonId: spId }).then(r => setRoutes(r.data.routes || [])).catch(() => {});
  }, [spId]);

  const toggleRoute = async (routeId) => {
    if (expanded === routeId) { setExpanded(null); return; }
    setExpanded(routeId);
    if (shops[routeId]) return;
    setLoadingShops(routeId);
    try {
      const res = await shopApi.list({ routeId });
      setShops(prev => ({ ...prev, [routeId]: res.data.shops || [] }));
    } finally {
      setLoadingShops(null);
    }
  };

  if (routes.length === 0) return <div className="card"><EmptyBlock text="No routes assigned" /></div>;

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      {routes.map(r => (
        <div key={r.id} style={{ borderBottom: '1px solid var(--border)' }}>
          <button type="button" onClick={() => toggleRoute(r.id)} style={{
            width: '100%', textAlign: 'left', padding: '14px 16px', background: expanded === r.id ? 'var(--surface-2)' : 'transparent',
            border: 'none', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>{r.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{r.region || 'No region'} · {r.shop_count ?? 0} shops</div>
            </div>
            <span style={{ color: 'var(--text-3)' }}>{expanded === r.id ? '▲' : '▼'}</span>
          </button>
          {expanded === r.id && (
            <div style={{ padding: '0 16px 14px' }}>
              {loadingShops === r.id && <div style={{ padding: 12, color: 'var(--text-3)', fontSize: 13 }}>Loading shops…</div>}
              {(shops[r.id] || []).map(sh => (
                <Link key={sh.id} to={`/shops/${sh.id}`} style={{
                  display: 'block', padding: '10px 12px', marginBottom: 6, borderRadius: 8,
                  border: '1px solid var(--border)', textDecoration: 'none', color: 'inherit', background: 'var(--bg-elevated)',
                }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{sh.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>
                    Next visit: {fmtDate(sh.next_visit_date)} · {sh.is_active ? 'Active' : 'Inactive'}
                  </div>
                </Link>
              ))}
              {(shops[r.id] || []).length === 0 && loadingShops !== r.id && (
                <div style={{ fontSize: 13, color: 'var(--text-3)', padding: 8 }}>No shops on this route</div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function StockTab({ spId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    stockApi.listBatches({ storeType: 'rep', salespersonId: spId })
      .then(r => {
        const batches = r.data.batches || [];
        const map = new Map();
        for (const b of batches) {
          const key = b.product_id;
          if (!map.has(key)) map.set(key, { ...b, qty_available: 0 });
          map.get(key).qty_available += Number(b.qty_available);
        }
        setRows([...map.values()].sort((a, b) => a.product_name.localeCompare(b.product_name)));
      })
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [spId]);

  if (loading) return <div className="card" style={{ padding: 32, textAlign: 'center' }}><div className="spinner" /></div>;
  if (rows.length === 0) return <div className="card"><EmptyBlock text="No van stock" /></div>;

  return (
    <>
      <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Product</th><th>SKU</th><th style={{ textAlign: 'right' }}>Qty</th><th>Unit</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.product_id}>
                  <td className="text-strong">{r.product_name}</td>
                  <td className="mono">{r.sku}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtQty(r.qty_available)}</td>
                  <td>{r.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <MobileCard rows={rows.map(r => (
        <div key={r.product_id} className="supplier-card">
          <div className="supplier-card-header"><span className="supplier-card-name">{r.product_name}</span><span style={{ fontWeight: 700 }}>{fmtQty(r.qty_available)}</span></div>
          <div className="supplier-card-row"><span className="label">SKU</span><span className="mono">{r.sku}</span></div>
        </div>
      ))} />
    </>
  );
}

function LoadingTab({ spId }) {
  const [sheets, setSheets] = useState([]);
  const [unloadings, setUnloadings] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      loadingSheetApi.list({ salespersonId: spId }),
      unloadingApi.list({ salespersonId: spId }),
    ]).then(([sRes, uRes]) => {
      setSheets(sRes.data.loadingSheets || sRes.data.loading_sheets || sRes.data.sheets || []);
      setUnloadings(uRes.data.unloadings || []);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [spId]);

  if (loading) return <div className="card" style={{ padding: 32, textAlign: 'center' }}><div className="spinner" /></div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 700 }}>Loading sheets</div>
        {sheets.length === 0 ? <EmptyBlock text="No loading sheets" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Sheet #</th><th>Status</th><th>Date</th><th></th></tr></thead>
              <tbody>
                {sheets.map(s => (
                  <tr key={s.id}>
                    <td className="mono text-strong">{s.sheet_number}</td>
                    <td><span className={`badge ${s.status === 'approved' ? 'badge-success' : s.status === 'draft' ? 'badge-warning' : 'badge-neutral'}`}>{s.status}</span></td>
                    <td style={{ fontSize: 12 }}>{fmtDate(s.created_at)}</td>
                    <td><Link to={`/loading-sheets/${s.id}`} className="btn btn-ghost btn-sm">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 700 }}>Unloadings</div>
        {unloadings.length === 0 ? <EmptyBlock text="No unloadings" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>UNL #</th><th>Sheet</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {unloadings.map(u => (
                  <tr key={u.id}>
                    <td className="mono">{u.unloading_number}</td>
                    <td>{u.sheet_number || '—'}</td>
                    <td><span className={`badge ${u.status === 'approved' ? 'badge-success' : 'badge-warning'}`}>{u.status}</span></td>
                    <td><Link to={`/unloadings/${u.id}`} className="btn btn-ghost btn-sm">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function InvoicesTab({ spId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const rpp = 10;

  useEffect(() => {
    setLoading(true);
    invoiceApi.list({ salespersonId: spId })
      .then(r => setRows(r.data.invoices || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [spId]);

  const paged = rows.slice((page - 1) * rpp, page * rpp);

  if (loading) return <div className="card" style={{ padding: 32, textAlign: 'center' }}><div className="spinner" /></div>;

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      {rows.length === 0 ? <EmptyBlock text="No invoices" /> : (
        <>
          <div className="table-wrap hide-mobile">
            <table className="table">
              <thead><tr><th>Invoice</th><th>Shop</th><th>Status</th><th style={{ textAlign: 'right' }}>Total</th><th>Date</th><th></th></tr></thead>
              <tbody>
                {paged.map(inv => (
                  <tr key={inv.id}>
                    <td className="mono text-strong">{inv.invoice_number}</td>
                    <td>{inv.shop_name || '—'}</td>
                    <td><span className={`badge ${INV_STATUS[inv.status] || 'badge-neutral'}`}>{inv.status}</span></td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtMoney(inv.total_amount)}</td>
                    <td style={{ fontSize: 12 }}>{fmtDate(inv.invoice_date)}</td>
                    <td><Link to={`/invoices/${inv.id}`} className="btn btn-ghost btn-sm">View</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <MobileCard rows={paged.map(inv => (
            <Link key={inv.id} to={`/invoices/${inv.id}`} className="supplier-card" style={{ textDecoration: 'none', color: 'inherit' }}>
              <div className="supplier-card-header">
                <span className="supplier-card-name mono">{inv.invoice_number}</span>
                <span className={`badge ${INV_STATUS[inv.status] || 'badge-neutral'}`}>{inv.status}</span>
              </div>
              <div className="supplier-card-row"><span className="label">Total</span><span style={{ fontWeight: 700 }}>{fmtMoney(inv.total_amount)}</span></div>
              <div className="supplier-card-row"><span className="label">Shop</span><span>{inv.shop_name}</span></div>
            </Link>
          ))} />
          <TablePagination total={rows.length} page={page} rowsPerPage={rpp} onPageChange={setPage} onRowsPerPageChange={() => {}} />
        </>
      )}
    </div>
  );
}

function PreOrdersTab({ spId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    salesReferenceApi.list({ salespersonId: spId })
      .then(r => setRows(r.data.sales_references || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [spId]);

  if (loading) return <div className="card" style={{ padding: 32, textAlign: 'center' }}><div className="spinner" /></div>;

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      {rows.length === 0 ? <EmptyBlock text="No pre-orders" /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Pre-order</th><th>Shop</th><th>Status</th><th style={{ textAlign: 'right' }}>Total</th><th></th></tr></thead>
            <tbody>
              {rows.map(po => (
                <tr key={po.id}>
                  <td className="mono">{po.preorder_number || `PR-${po.id}`}</td>
                  <td>{po.shop_name}</td>
                  <td><span className={`badge ${PRE_STATUS[po.status] || 'badge-neutral'}`}>{po.status}</span></td>
                  <td style={{ textAlign: 'right' }}>{fmtMoney(po.total_amount)}</td>
                  <td><Link to={`/sales-references/${po.id}`} className="btn btn-ghost btn-sm">Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ReturnsTab({ spId }) {
  const [customerRet, setCustomerRet] = useState([]);
  const [posRet, setPosRet] = useState([]);
  const [srus, setSrus] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      customerReturnsApi.list({ salespersonId: spId }),
      repShopReturnsApi.list({ salespersonId: spId }),
      salesReturnUnloadingApi.list({ salespersonId: spId }),
    ]).then(([c, p, s]) => {
      setCustomerRet(c.data.returns || []);
      setPosRet(p.data.returns || []);
      setSrus(s.data.srus || []);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [spId]);

  if (loading) return <div className="card" style={{ padding: 32, textAlign: 'center' }}><div className="spinner" /></div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {[
        { title: 'Invoice returns', rows: customerRet, link: (r) => `/returns/${r.id}`, label: (r) => r.invoice_number || `RTN-${r.id}` },
        { title: 'Shop POS returns', rows: posRet, link: (r) => `/returns/${r.id}`, label: (r) => r.return_number },
        { title: 'Sales return unloadings', rows: srus, link: (r) => `/sales-return-unloadings/${r.id}`, label: (r) => r.sru_number },
      ].map(section => (
        <div key={section.title} className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 700 }}>{section.title}</div>
          {section.rows.length === 0 ? <EmptyBlock text="None" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>Ref</th><th>Status</th><th>Date</th><th></th></tr></thead>
                <tbody>
                  {section.rows.map(r => (
                    <tr key={r.id}>
                      <td className="mono">{section.label(r)}</td>
                      <td><span className={`badge ${RET_STATUS[r.status] || 'badge-neutral'}`}>{r.status}</span></td>
                      <td style={{ fontSize: 12 }}>{fmtDate(r.created_at)}</td>
                      <td><Link to={section.link(r)} className="btn btn-ghost btn-sm">Open</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function FinanceTab({ spId }) {
  const [handovers, setHandovers] = useState([]);
  const [advances, setAdvances] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      api.get('/finance/handovers', { params: { rep_id: spId } }),
      api.get('/finance/cash-advances', { params: { rep_id: spId } }),
    ]).then(([h, a]) => {
      setHandovers(h.data.handovers || []);
      setAdvances(a.data.advances || []);
    }).catch(() => {}).finally(() => setLoading(false));
  }, [spId]);

  if (loading) return <div className="card" style={{ padding: 32, textAlign: 'center' }}><div className="spinner" /></div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 700 }}>Cash & cheque handovers</div>
        {handovers.length === 0 ? <EmptyBlock text="No handovers" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>Status</th><th style={{ textAlign: 'right' }}>Cash actual</th><th style={{ textAlign: 'right' }}>Variance</th></tr></thead>
              <tbody>
                {handovers.map(h => (
                  <tr key={h.id}>
                    <td>{fmtDate(h.handover_date)}</td>
                    <td><span className={`badge ${h.status === 'approved' ? 'badge-success' : h.status === 'rejected' ? 'badge-danger' : 'badge-warning'}`}>{h.status}</span></td>
                    <td style={{ textAlign: 'right' }}>{fmtMoney(h.total_cash_actual)}</td>
                    <td style={{ textAlign: 'right', color: Number(h.variance) < 0 ? 'var(--danger)' : 'var(--success)' }}>{fmtMoney(h.variance)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 700 }}>Cash advances</div>
        {advances.length === 0 ? <EmptyBlock text="No advances" /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th style={{ textAlign: 'right' }}>Amount</th><th>Notes</th></tr></thead>
              <tbody>
                {advances.map(a => (
                  <tr key={a.id}>
                    <td>{fmtDate(a.advance_date)}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtMoney(a.amount)}</td>
                    <td style={{ fontSize: 12 }}>{a.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function ExpensesTab({ spId }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    distributionExpensesApi.list({ salespersonId: spId })
      .then(r => setRows(r.data.expenses || r.data.distribution_expenses || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [spId]);

  if (loading) return <div className="card" style={{ padding: 32, textAlign: 'center' }}><div className="spinner" /></div>;

  return (
    <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
      {rows.length === 0 ? <EmptyBlock text="No expenses" /> : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Date</th><th>Category</th><th>Status</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
            <tbody>
              {rows.map(e => (
                <tr key={e.id}>
                  <td>{fmtDate(e.expense_date)}</td>
                  <td>{e.category || e.expense_type || '—'}</td>
                  <td><span className={`badge ${e.status === 'approved' ? 'badge-success' : e.status === 'pending' ? 'badge-warning' : 'badge-neutral'}`}>{e.status}</span></td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtMoney(e.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function MessagesTab({ userId, onRead }) {
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    salespersonApi.listAdminNotes({ userId })
      .then(r => setNotes(r.data.notes || []))
      .catch(() => setNotes([]))
      .finally(() => setLoading(false));
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  const markRead = async (noteId) => {
    await salespersonApi.markNoteRead(noteId).catch(() => {});
    setNotes(prev => prev.map(n => n.id === noteId ? { ...n, is_read: true } : n));
    onRead?.();
  };

  if (loading) return <div className="card" style={{ padding: 32, textAlign: 'center' }}><div className="spinner" /></div>;
  if (notes.length === 0) return <div className="card"><EmptyBlock text="No messages from this rep" /></div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {notes.map(n => (
        <div key={n.id} className="card" style={{
          padding: '12px 16px',
          borderLeft: `4px solid ${n.is_read ? 'var(--border)' : '#1e4d8c'}`,
          background: n.is_read ? 'var(--bg-elevated)' : 'rgba(30,77,140,0.06)',
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, lineHeight: 1.5, wordBreak: 'break-word' }}>{n.content}</div>
              <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 6 }}>{fmtDateTimeLK(n.created_at)}</div>
            </div>
            {!n.is_read && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => markRead(n.id)}>Mark read</button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function DailyReportTab({ spId, repName }) {
  const [date, setDate] = useState(todayIso());
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api.get('/rep/admin-report', { params: { salespersonId: spId, date } })
      .then(r => setReport(r.data))
      .catch(() => setReport(null))
      .finally(() => setLoading(false));
  }, [spId, date]);

  const sum = report?.summary || {};

  if (loading) return <div className="card" style={{ padding: 32, textAlign: 'center' }}><div className="spinner" /></div>;

  return (
    <div>
      <div className="card" style={{ padding: 14, marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <label style={{ fontSize: 13, fontWeight: 600 }}>Report date</label>
        <input type="date" className="form-input" style={{ width: 160 }} value={date} max={todayIso()} onChange={e => e.target.value && setDate(e.target.value)} />
        <Link to={`/admin/rep-report?spId=${spId}&date=${date}`} className="btn btn-ghost btn-sm">Full screen ↗</Link>
      </div>

      {!report ? (
        <div className="card"><EmptyBlock text="Could not load daily report" /></div>
      ) : (
        <>
          <div style={{
            background: 'linear-gradient(135deg, #0f2744 0%, #1e4d8c 100%)',
            borderRadius: 14, padding: '16px 18px', marginBottom: 16, color: '#fff',
          }}>
            <div style={{ fontSize: 10, opacity: 0.6, letterSpacing: 2, textTransform: 'uppercase' }}>Daily snapshot</div>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>{repName}</div>
            <div style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>{fmtDate(date)}</div>
          </div>

          <div className="sp-kpi-grid" style={{ marginBottom: 16 }}>
            {[
              { label: 'Visits planned', value: sum.plannedVisits ?? 0 },
              { label: 'Invoices', value: sum.invoiceCount ?? 0 },
              { label: 'Pre-orders', value: sum.preOrderCount ?? 0 },
              { label: 'Returns', value: sum.returnCount ?? 0 },
              { label: 'Lost calls', value: sum.lostCallCount ?? 0 },
              { label: 'Van SKUs', value: sum.vanStockCount ?? 0 },
            ].map(k => (
              <KpiCard key={k.label} label={k.label} value={k.value} accent="#1e4d8c" />
            ))}
          </div>

          <div className="card" style={{ padding: 16, marginBottom: 16 }}>
            <div style={{ fontWeight: 700, marginBottom: 10 }}>Collections</div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}><span>Cash</span><span style={{ fontWeight: 700 }}>{fmtMoney(sum.cashTotal)}</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0' }}><span>Cheque</span><span style={{ fontWeight: 700 }}>{fmtMoney(sum.chequeTotal)}</span></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderTop: '1px solid var(--border)', marginTop: 6 }}><span style={{ fontWeight: 700 }}>Total collected</span><span style={{ fontWeight: 800, color: 'var(--accent)' }}>{fmtMoney(sum.totalCollected)}</span></div>
          </div>

          {(report.invoices || []).length > 0 && (
            <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
              <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', fontWeight: 700 }}>Invoices ({report.invoices.length})</div>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Invoice</th><th>Shop</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
                  <tbody>
                    {report.invoices.map(inv => (
                      <tr key={inv.id}>
                        <td className="mono"><Link to={`/invoices/${inv.id}`}>{inv.invoice_number}</Link></td>
                        <td>{inv.shop_name}</td>
                        <td style={{ textAlign: 'right' }}>{fmtMoney(inv.total_amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
