import { useEffect, useState, useMemo } from 'react';
import { Link, useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { shopApi } from '../services/day7';
import { invoiceApi } from '../services/day8';
import { customerPdcApi, customerInvoiceApi, customerApi } from '../services/day6';
import api from '../services/api';

/* ── Helpers ─────────────────────────────────────────────────────────────── */
function money(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(v) {
  if (!v) return '—';
  try {
    return new Date(v).toLocaleDateString('en-LK', {
      timeZone: 'Asia/Colombo', year: 'numeric', month: 'short', day: '2-digit',
    });
  } catch { return String(v).slice(0, 10); }
}

const STATUS_BADGE = {
  open: 'badge-warning', partial: 'badge-warning',
  paid: 'badge-success', cancelled: 'badge-neutral',
};
const AGING_BUCKETS = [
  { key: '0-14',  label: '0 – 14 days',  color: '#16a34a', bg: 'rgba(34,197,94,0.07)'   },
  { key: '15-28', label: '15 – 28 days', color: '#ca8a04', bg: 'rgba(250,204,21,0.09)'  },
  { key: '29-45', label: '29 – 45 days', color: '#ea580c', bg: 'rgba(249,115,22,0.09)'  },
  { key: '46+',   label: '46+ days',     color: '#dc2626', bg: 'rgba(239,68,68,0.09)'   },
];

/* ── Sub-components ──────────────────────────────────────────────────────── */
function DetailRow({ icon, label, value }) {
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13 }}>
      <span style={{ flexShrink: 0, width: 18, textAlign: 'center', fontSize: 14, lineHeight: '1.4' }}>{icon}</span>
      <span style={{ flexShrink: 0, width: 110, color: 'var(--text-3)', fontSize: 12 }}>{label}</span>
      <span style={{ color: 'var(--text-1)', fontWeight: 500, wordBreak: 'break-word' }}>{value}</span>
    </div>
  );
}

function KpiCard({ label, value, sub, accentColor, icon, valueColor }) {
  return (
    <div style={{
      background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 12,
      padding: '18px 20px', position: 'relative', overflow: 'hidden',
    }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 3, background: accentColor, borderRadius: '12px 12px 0 0' }} />
      <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--text-3)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 15 }}>{icon}</span>{label}
      </div>
      <div style={{ fontSize: 21, fontWeight: 800, color: valueColor || 'var(--text-1)', letterSpacing: '-0.4px', fontFamily: 'monospace' }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 5 }}>{sub}</div>}
    </div>
  );
}

function SectionTitle({ children }) {
  return (
    <div style={{
      fontSize: 13, fontWeight: 700, color: 'var(--text-1)',
      letterSpacing: '-0.1px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8,
    }}>{children}</div>
  );
}

function EmptyState({ icon, text }) {
  return (
    <div style={{ padding: '48px 24px', textAlign: 'center', color: 'var(--text-3)' }}>
      <div style={{ fontSize: 32, marginBottom: 10 }}>{icon}</div>
      <div style={{ fontSize: 14, fontWeight: 600 }}>{text}</div>
    </div>
  );
}

/* ── Main Component ──────────────────────────────────────────────────────── */
export default function ShopDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const shopsListPath = location.pathname.startsWith('/rep/') ? '/rep/shops' : '/shops';

  const [shop,           setShop]           = useState(null);
  const [credit,         setCredit]         = useState(null);
  const [ledgerInvoices, setLedgerInvoices] = useState([]);
  const [pdcs,           setPdcs]           = useState([]);
  const [activity,       setActivity]       = useState([]);
  const [shopInvoices,   setShopInvoices]   = useState([]);
  const [loading,        setLoading]        = useState(true);
  const [error,          setError]          = useState('');
  const [formErr,        setFormErr]        = useState('');

  const [topProducts,     setTopProducts]     = useState([]);
  const [topProdsLoading, setTopProdsLoading] = useState(false);
  const [topProdsLoaded,  setTopProdsLoaded]  = useState(false);

  const VALID_TABS = ['invoices', 'financial', 'trend', 'products', 'account'];
  const [activeTab, setActiveTab] = useState(() => {
    const t = searchParams.get('tab');
    return VALID_TABS.includes(t) ? t : 'invoices';
  });
  const [invSearch,  setInvSearch]  = useState('');
  const [invStatus,  setInvStatus]  = useState('');

  const [invForm,  setInvForm]  = useState({ invoiceNumber: '', balanceDue: '', dueDate: '' });
  const [pdcForm,  setPdcForm]  = useState(() => ({ chequeNumber: '', bank: '', faceAmount: '', chequeDate: new Date().toISOString().slice(0, 10) }));
  const [overrideOpen,   setOverrideOpen]   = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideErr,    setOverrideErr]    = useState('');
  const [savingOverride, setSavingOverride] = useState(false);

  const isAdmin  = user?.role === 'admin';
  const canWrite = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant';

  /* ── Data loading ─────────────────────────────────────────────────────── */
  const loadAll = async () => {
    setLoading(true); setError('');
    try {
      const shopRes = await shopApi.get(id);
      const { shop: s, credit: cr } = shopRes.data;
      setShop(s); setCredit(cr);
      const custId = s.customer_id;
      const [invRes, pdcRes, actRes, shopInvRes] = await Promise.all([
        customerInvoiceApi.list(custId),
        customerPdcApi.list(custId),
        customerApi.activity(custId),
        invoiceApi.list({ shopId: s.id }),
      ]);
      setLedgerInvoices(invRes.data.invoices || []);
      setPdcs(pdcRes.data.pdcs || []);
      setActivity(actRes.data.activity || []);
      setShopInvoices(shopInvRes.data.invoices || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load shop');
    } finally { setLoading(false); }
  };

  useEffect(() => { loadAll(); }, [id]);

  useEffect(() => {
    if (activeTab === 'products' && !topProdsLoaded && shop) {
      setTopProdsLoading(true);
      api.get('/invoices/shop-top-products', { params: { shopId: shop.id } })
        .then(res => { setTopProducts(res.data.products || []); setTopProdsLoaded(true); })
        .catch(() => {})
        .finally(() => setTopProdsLoading(false));
    }
  }, [activeTab, topProdsLoaded, shop]);

  /* ── Computed values ──────────────────────────────────────────────────── */
  const agingBuckets = useMemo(() => {
    const now = Date.now();
    const b = { '0-14': 0, '15-28': 0, '29-45': 0, '46+': 0 };
    shopInvoices
      .filter(inv => (inv.status === 'open' || inv.status === 'partial') && Number(inv.balance_due) > 0)
      .forEach(inv => {
        const date = inv.invoice_date || inv.due_date || inv.created_at;
        const days = Math.floor((now - new Date(date).getTime()) / 86400000);
        if (days <= 14)      b['0-14']  += Number(inv.balance_due);
        else if (days <= 28) b['15-28'] += Number(inv.balance_due);
        else if (days <= 45) b['29-45'] += Number(inv.balance_due);
        else                 b['46+']   += Number(inv.balance_due);
      });
    return b;
  }, [shopInvoices]);

  const monthlyTrend = useMemo(() => {
    const months = {};
    shopInvoices
      .filter(inv => inv.status !== 'cancelled')
      .forEach(inv => {
        const d   = new Date(inv.invoice_date || inv.created_at);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        if (!months[key]) months[key] = { count: 0, billed: 0, collected: 0 };
        months[key].count++;
        months[key].billed    += Number(inv.total_amount || 0);
        months[key].collected += Number(inv.amount_paid  || 0);
      });
    return Object.entries(months)
      .sort(([a], [b]) => b.localeCompare(a))
      .slice(0, 12)
      .map(([key, data]) => ({
        key,
        label: new Date(key + '-01').toLocaleDateString('en-LK', {
          month: 'short', year: 'numeric', timeZone: 'Asia/Colombo',
        }),
        ...data,
        balance: data.billed - data.collected,
      }));
  }, [shopInvoices]);

  const kpis = useMemo(() => {
    const nc = shopInvoices.filter(i => i.status !== 'cancelled');
    const totalBilled    = nc.reduce((s, i) => s + Number(i.total_amount || 0), 0);
    const totalCollected = nc.reduce((s, i) => s + Number(i.amount_paid  || 0), 0);
    const totalOut       = nc.filter(i => i.status !== 'paid').reduce((s, i) => s + Number(i.balance_due || 0), 0);
    const overdue        = agingBuckets['46+'];
    const avgOrder       = nc.length > 0 ? totalBilled / nc.length : 0;
    return { totalBilled, totalCollected, totalOut, overdue, avgOrder, count: nc.length };
  }, [shopInvoices, agingBuckets]);

  const filteredInvoices = useMemo(() => {
    const q = invSearch.toLowerCase();
    return shopInvoices
      .filter(inv => !invStatus || inv.status === invStatus)
      .filter(inv => !q || `${inv.invoice_number} ${inv.shop_name || ''} ${inv.customer_name || ''}`.toLowerCase().includes(q));
  }, [shopInvoices, invSearch, invStatus]);

  const totalAgingAmt = Object.values(agingBuckets).reduce((s, v) => s + v, 0);
  const maxTopProduct = topProducts[0]?.total_value ?? 1;

  /* ── Credit position ──────────────────────────────────────────────────── */
  const limit       = Number(credit?.credit_limit ?? 0);
  const outstanding = Number(credit?.outstanding_balance ?? 0);
  const pendingPdc  = Number(credit?.pending_pdc_total ?? 0);
  const available   = Number(credit?.available_credit ?? 0);
  const usedPct     = limit > 0 ? Math.min(100, Math.max(0, ((limit - available) / limit) * 100)) : 0;

  /* ── Existing write handlers ──────────────────────────────────────────── */
  const addInvoice = async (e) => {
    e.preventDefault(); setFormErr('');
    try {
      await customerInvoiceApi.create(shop.customer_id, {
        invoiceNumber: invForm.invoiceNumber.trim(),
        balanceDue: parseFloat(invForm.balanceDue),
        dueDate: invForm.dueDate,
      });
      setInvForm({ invoiceNumber: '', balanceDue: '', dueDate: '' });
      await loadAll();
    } catch (err) { setFormErr(err.response?.data?.message || 'Could not add invoice'); }
  };

  const markPaid = async (invoiceId) => {
    try {
      await customerInvoiceApi.update(shop.customer_id, invoiceId, { status: 'paid', balanceDue: 0 });
      await loadAll();
    } catch (err) { setFormErr(err.response?.data?.message || 'Update failed'); }
  };

  const addPdc = async (e) => {
    e.preventDefault(); setFormErr('');
    try {
      await customerPdcApi.create(shop.customer_id, {
        chequeNumber: pdcForm.chequeNumber.trim(),
        bank:         pdcForm.bank.trim(),
        faceAmount:   parseFloat(pdcForm.faceAmount),
        chequeDate:   pdcForm.chequeDate,
      });
      setPdcForm({ chequeNumber: '', bank: '', faceAmount: '', chequeDate: new Date().toISOString().slice(0, 10) });
      await loadAll();
    } catch (err) { setFormErr(err.response?.data?.message || 'Could not add PDC'); }
  };

  const clearPdc = async (pdcId) => {
    try {
      await customerPdcApi.update(shop.customer_id, pdcId, { status: 'cleared' });
      await loadAll();
    } catch (err) { setFormErr(err.response?.data?.message || 'Update failed'); }
  };

  const submitOverride = async (e) => {
    e.preventDefault(); setSavingOverride(true); setOverrideErr('');
    try {
      await customerApi.grantCreditOverride(shop.customer_id, overrideReason.trim());
      setOverrideOpen(false); setOverrideReason('');
      await loadAll();
    } catch (err) {
      setOverrideErr(err.response?.data?.message || 'Failed');
    } finally { setSavingOverride(false); }
  };

  /* ── Loading / error states ───────────────────────────────────────────── */
  if (loading) {
    return (
      <Layout title="Shop Detail">
        <div style={{ padding: 64, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          <div className="spinner" /> Loading…
        </div>
      </Layout>
    );
  }
  if (error || !shop) {
    return (
      <Layout title="Shop Detail">
        <div className="alert alert-error" style={{ marginBottom: 16 }}>{error || 'Not found'}</div>
        <button type="button" className="btn btn-ghost" onClick={() => navigate(shopsListPath)}>← Back to Shops</button>
      </Layout>
    );
  }

  /* ── Tabs config ──────────────────────────────────────────────────────── */
  const TABS = [
    { id: 'invoices',  label: 'Invoice History',   icon: '🧾', badge: shopInvoices.length || null },
    { id: 'financial', label: 'Financial Summary',  icon: '📊' },
    { id: 'trend',     label: 'Monthly Trend',      icon: '📈', badge: monthlyTrend.length || null },
    { id: 'products',  label: 'Top Products',        icon: '🏆' },
    { id: 'account',   label: 'Account',             icon: '💼' },
  ];

  /* ── Render ───────────────────────────────────────────────────────────── */
  return (
    <Layout title={shop.name}>

      {/* Breadcrumb */}
      <div style={{ marginBottom: 16 }}>
        <Link to={shopsListPath} style={{ fontSize: 13, color: 'var(--text-3)', textDecoration: 'none' }}>
          ← Shops
        </Link>
      </div>

      {/* ═══════════════════ SHOP HEADER ═══════════════════ */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800, letterSpacing: '-0.4px', wordBreak: 'break-word' }}>{shop.name}</h2>
            {shop.shop_number && (
              <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-2)', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '2px 9px' }}>
                #{shop.shop_number}
              </span>
            )}
            <span style={{
              fontSize: 11, fontWeight: 700, textTransform: 'uppercase', padding: '3px 10px', borderRadius: 20,
              background: shop.is_active ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.1)',
              color: shop.is_active ? 'var(--success)' : 'var(--danger)',
              border: `1px solid ${shop.is_active ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'}`,
            }}>{shop.is_active ? 'Active' : 'Inactive'}</span>
            {credit?.is_overdue && (
              <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', padding: '3px 10px', borderRadius: 20, background: 'rgba(239,68,68,0.1)', color: 'var(--danger)', border: '1px solid rgba(239,68,68,0.3)' }}>
                Overdue
              </span>
            )}
          </div>
          {isAdmin && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOverrideOpen(true)}>
              Grant Credit Override
            </button>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 0, border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)' }}>
            <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-3)', letterSpacing: '0.07em', marginBottom: 10 }}>Contact</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <DetailRow icon="👤" label="Owner"   value={shop.owner_name || '—'} />
              <DetailRow icon="📞" label="Phone"   value={shop.phone ? <a href={`tel:${shop.phone}`} style={{ color: 'var(--accent)', textDecoration: 'none', fontFamily: 'monospace' }}>{shop.phone}</a> : '—'} />
              <DetailRow icon="✉️" label="Email"   value={shop.email ? <a href={`mailto:${shop.email}`} style={{ color: 'var(--accent)', textDecoration: 'none' }}>{shop.email}</a> : '—'} />
              <DetailRow icon="🏠" label="Address" value={shop.address || '—'} />
            </div>
          </div>
          <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--border)' }}>
            <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-3)', letterSpacing: '0.07em', marginBottom: 10 }}>Location</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <DetailRow icon="🗺️" label="Route" value={shop.route_name ? `${shop.route_name}${shop.route_region ? ` — ${shop.route_region}` : ''}` : '—'} />
              <DetailRow icon="📍" label="GPS"   value={shop.latitude && shop.longitude
                ? <a href={`https://www.google.com/maps?q=${shop.latitude},${shop.longitude}`} target="_blank" rel="noreferrer" style={{ color: 'var(--accent)', textDecoration: 'none', fontFamily: 'monospace', fontSize: 12 }}>
                    {Number(shop.latitude).toFixed(5)}, {Number(shop.longitude).toFixed(5)} ↗
                  </a>
                : '—'} />
              <DetailRow icon="📅" label="Next Visit"  value={shop.next_visit_date ? fmtDate(shop.next_visit_date) : '—'} />
              <DetailRow icon="🗓️" label="Registered"  value={shop.created_at ? fmtDate(shop.created_at) : '—'} />
            </div>
          </div>
          <div style={{ padding: '14px 18px' }}>
            <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-3)', letterSpacing: '0.07em', marginBottom: 10 }}>Business</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <DetailRow icon="🏷️" label="Category"       value={shop.category_name || '—'} />
              <DetailRow icon="💳" label="Credit Limit"    value={`Rs ${money(shop.credit_limit)}`} />
              <DetailRow icon="%" label="Cat. Discount"    value={shop.default_discount_percent != null ? `${shop.default_discount_percent}%` : '—'} />
              <DetailRow icon="🔒" label="Max Discount"    value={shop.max_discount_percent != null
                ? <span style={{ color: 'var(--warning)', fontWeight: 600 }}>{shop.max_discount_percent}%</span>
                : <span style={{ color: 'var(--text-3)', fontSize: 12 }}>Not set</span>} />
            </div>
          </div>
        </div>
      </div>

      {/* ═══════════════════ TAB NAVIGATION ═══════════════════ */}
      <div style={{
        display: 'flex', gap: 0, borderBottom: '2px solid var(--border)',
        marginBottom: 24, overflowX: 'auto', scrollbarWidth: 'none',
        WebkitOverflowScrolling: 'touch', msOverflowStyle: 'none',
      }}>
        {TABS.map(t => (
          <button key={t.id} onClick={() => setActiveTab(t.id)} style={{
            padding: '11px 22px',
            border: 'none',
            borderBottom: `2px solid ${activeTab === t.id ? 'var(--accent)' : 'transparent'}`,
            marginBottom: -2,
            background: 'none',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            display: 'flex',
            alignItems: 'center',
            gap: 7,
            fontSize: 13.5,
            fontWeight: activeTab === t.id ? 700 : 500,
            color: activeTab === t.id ? 'var(--accent-text)' : 'var(--text-2)',
            transition: 'all 0.15s',
          }}>
            <span style={{ fontSize: 15 }}>{t.icon}</span>
            {t.label}
            {t.badge != null && (
              <span style={{
                fontSize: 11, padding: '1px 7px', borderRadius: 10, fontWeight: 700,
                background: activeTab === t.id ? 'var(--accent-dim)' : 'var(--surface-2)',
                color: activeTab === t.id ? 'var(--accent-text)' : 'var(--text-3)',
              }}>{t.badge}</span>
            )}
          </button>
        ))}
      </div>

      {/* ═══════════════════ TAB: INVOICE HISTORY ═══════════════════ */}
      {activeTab === 'invoices' && (
        <div>
          {/* Filter bar */}
          <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 0 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                  style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
                  <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
                </svg>
                <input className="form-input" placeholder="Search invoice #…" value={invSearch}
                  onChange={e => setInvSearch(e.target.value)} style={{ paddingLeft: 32 }} />
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {['', 'open', 'partial', 'paid', 'cancelled'].map(s => (
                  <button key={s} type="button" onClick={() => setInvStatus(s)} style={{
                    padding: '5px 14px', borderRadius: 20, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                    border: invStatus === s ? '1px solid var(--accent)' : '1px solid var(--border)',
                    background: invStatus === s ? 'var(--accent-dim)' : 'var(--bg-elevated)',
                    color: invStatus === s ? 'var(--accent-text)' : 'var(--text-2)',
                    textTransform: 'capitalize',
                  }}>{s || 'All'}</button>
                ))}
              </div>
            </div>
          </div>

          {/* Invoice table */}
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            {filteredInvoices.length === 0 ? (
              <EmptyState icon="🧾" text={shopInvoices.length === 0 ? 'No invoices for this shop yet' : 'No invoices match your filter'} />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Invoice #</th>
                        <th>Date</th>
                        <th>Type</th>
                        <th style={{ textAlign: 'right' }}>Total</th>
                        <th style={{ textAlign: 'right' }}>Paid</th>
                        <th style={{ textAlign: 'right' }}>Balance</th>
                        <th>Status</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredInvoices.map(inv => {
                        const hasBalance = Number(inv.balance_due) > 0;
                        return (
                          <tr key={inv.id} style={{ borderLeft: `3px solid ${inv.status === 'paid' ? 'var(--success)' : inv.status === 'cancelled' ? 'var(--border)' : hasBalance ? 'var(--warning)' : 'var(--border)'}` }}>
                            <td>
                              <Link to={`/invoices/${inv.id}`} style={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--accent-text)', textDecoration: 'none', fontSize: 13 }}>
                                {inv.invoice_number}
                              </Link>
                            </td>
                            <td className="mono" style={{ fontSize: 12 }}>{fmtDate(inv.invoice_date || inv.created_at)}</td>
                            <td>
                              {inv.is_remark_invoice
                                ? <span className="badge" style={{ background: 'rgba(124,58,237,0.12)', color: '#7c3aed', fontWeight: 700, fontSize: 10 }}>Remark</span>
                                : <span style={{ color: 'var(--text-3)', fontSize: 12 }}>Sales</span>}
                            </td>
                            <td style={{ textAlign: 'right', fontFamily: 'monospace', fontSize: 13 }}>{money(inv.total_amount)}</td>
                            <td style={{ textAlign: 'right', fontFamily: 'monospace', fontSize: 13, color: 'var(--success)' }}>{money(inv.amount_paid)}</td>
                            <td style={{ textAlign: 'right', fontFamily: 'monospace', fontSize: 13, fontWeight: hasBalance ? 700 : 400, color: hasBalance ? 'var(--warning)' : 'var(--text-3)' }}>
                              {money(inv.balance_due)}
                            </td>
                            <td>
                              <span className={`badge ${STATUS_BADGE[inv.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>
                                {inv.status}
                              </span>
                            </td>
                            <td>
                              <Link to={`/invoices/${inv.id}`} className="btn btn-ghost btn-sm">View</Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Footer totals */}
                <div style={{
                  padding: '10px 18px', borderTop: '1px solid var(--border)',
                  background: 'var(--bg-elevated)', display: 'flex', gap: 28, flexWrap: 'wrap',
                  fontSize: 12, color: 'var(--text-2)',
                }}>
                  <span><strong style={{ color: 'var(--text-1)' }}>{filteredInvoices.length}</strong> invoices</span>
                  <span>Billed: <strong style={{ fontFamily: 'monospace', color: 'var(--text-1)' }}>
                    Rs {money(filteredInvoices.reduce((s, i) => s + Number(i.total_amount || 0), 0))}
                  </strong></span>
                  <span>Collected: <strong style={{ fontFamily: 'monospace', color: 'var(--success)' }}>
                    Rs {money(filteredInvoices.reduce((s, i) => s + Number(i.amount_paid || 0), 0))}
                  </strong></span>
                  <span>Outstanding: <strong style={{ fontFamily: 'monospace', color: 'var(--warning)' }}>
                    Rs {money(filteredInvoices.filter(i => i.status !== 'paid' && i.status !== 'cancelled').reduce((s, i) => s + Number(i.balance_due || 0), 0))}
                  </strong></span>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ═══════════════════ TAB: FINANCIAL SUMMARY ═══════════════════ */}
      {activeTab === 'financial' && (
        <div>
          {/* KPI grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 14, marginBottom: 24 }}>
            <KpiCard label="Total Billed"     icon="💰" value={`Rs ${money(kpis.totalBilled)}`}    accentColor="#1e4d8c" sub={`${kpis.count} invoices`} />
            <KpiCard label="Total Collected"  icon="✅" value={`Rs ${money(kpis.totalCollected)}`} accentColor="#16a34a" valueColor="var(--success)"
              sub={kpis.totalBilled > 0 ? `${((kpis.totalCollected / kpis.totalBilled) * 100).toFixed(1)}% collection rate` : undefined} />
            <KpiCard label="Outstanding"      icon="⏳" value={`Rs ${money(kpis.totalOut)}`}       accentColor="#ca8a04" valueColor={kpis.totalOut > 0 ? 'var(--warning)' : undefined} />
            <KpiCard label="Overdue (46+ days)" icon="🚨" value={`Rs ${money(kpis.overdue)}`}      accentColor="#dc2626" valueColor={kpis.overdue > 0 ? 'var(--danger)' : undefined} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
            {/* Aging breakdown */}
            <div className="card">
              <SectionTitle>📅 Aging Breakdown</SectionTitle>
              {totalAgingAmt === 0 ? (
                <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>
                  No outstanding balances
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {AGING_BUCKETS.map(bucket => {
                    const amt = agingBuckets[bucket.key] || 0;
                    const pct = totalAgingAmt > 0 ? (amt / totalAgingAmt) * 100 : 0;
                    return (
                      <div key={bucket.key} style={{
                        background: bucket.bg, borderRadius: 10, padding: '12px 16px',
                        border: `1px solid ${bucket.color}22`,
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                          <span style={{ fontSize: 13, fontWeight: 600, color: bucket.color }}>{bucket.label}</span>
                          <span style={{ fontFamily: 'monospace', fontSize: 13, fontWeight: 700, color: bucket.color }}>
                            Rs {money(amt)}
                          </span>
                        </div>
                        <div style={{ height: 6, background: 'rgba(0,0,0,0.08)', borderRadius: 3, overflow: 'hidden' }}>
                          <div style={{ width: `${pct}%`, height: '100%', background: bucket.color, borderRadius: 3, transition: 'width 0.4s ease', minWidth: amt > 0 ? 4 : 0 }} />
                        </div>
                        <div style={{ fontSize: 11, color: bucket.color, marginTop: 4, opacity: 0.8 }}>
                          {pct.toFixed(1)}% of outstanding
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Payment method breakdown */}
            <div className="card">
              <SectionTitle>💳 Payment Type</SectionTitle>
              {(() => {
                const cashCount   = shopInvoices.filter(i => i.payment_type === 'cash').length;
                const creditCount = shopInvoices.filter(i => i.payment_type === 'credit').length;
                const total = cashCount + creditCount;
                const rows = [
                  { label: 'Cash',   count: cashCount,   color: '#16a34a' },
                  { label: 'Credit', count: creditCount, color: '#1e4d8c' },
                ];
                return total === 0 ? (
                  <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>
                    No data available
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {rows.map(row => (
                      <div key={row.label}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{row.label}</span>
                          <span style={{ fontSize: 13, color: row.color, fontWeight: 700 }}>
                            {row.count} invoice{row.count !== 1 ? 's' : ''} ({total > 0 ? ((row.count / total) * 100).toFixed(0) : 0}%)
                          </span>
                        </div>
                        <div style={{ height: 8, background: 'var(--surface-2)', borderRadius: 4, overflow: 'hidden' }}>
                          <div style={{ width: `${total > 0 ? (row.count / total) * 100 : 0}%`, height: '100%', background: row.color, borderRadius: 4, transition: 'width 0.4s ease' }} />
                        </div>
                      </div>
                    ))}
                    <div style={{ marginTop: 8, padding: '12px 16px', background: 'var(--bg-elevated)', borderRadius: 8, border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 4 }}>Average Order Value</div>
                      <div style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: 18, color: 'var(--text-1)' }}>
                        Rs {money(kpis.avgOrder)}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════ TAB: MONTHLY TREND ═══════════════════ */}
      {activeTab === 'trend' && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {monthlyTrend.length === 0 ? (
            <EmptyState icon="📈" text="No invoice data to show trend" />
          ) : (
            <>
              <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>Last {monthlyTrend.length} months</span>
                <span style={{ fontSize: 12, color: 'var(--text-3)' }}>Newest first</span>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th style={{ textAlign: 'center' }}>Invoices</th>
                      <th style={{ textAlign: 'right' }}>Total Billed</th>
                      <th style={{ textAlign: 'right' }}>Collected</th>
                      <th style={{ textAlign: 'right' }}>Balance</th>
                      <th>Collection</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyTrend.map((m, idx) => {
                      const collectionPct = m.billed > 0 ? (m.collected / m.billed) * 100 : 100;
                      const isFirst = idx === 0;
                      return (
                        <tr key={m.key} style={{ background: isFirst ? 'var(--accent-dim)' : undefined }}>
                          <td style={{ fontWeight: isFirst ? 700 : 500, color: isFirst ? 'var(--accent-text)' : 'var(--text-1)', whiteSpace: 'nowrap' }}>
                            {m.label}
                            {isFirst && <span style={{ marginLeft: 8, fontSize: 10, background: 'var(--accent)', color: '#fff', padding: '1px 7px', borderRadius: 10, fontWeight: 700 }}>Latest</span>}
                          </td>
                          <td style={{ textAlign: 'center', fontWeight: 600 }}>{m.count}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontSize: 13 }}>{money(m.billed)}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontSize: 13, color: 'var(--success)', fontWeight: 600 }}>{money(m.collected)}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontSize: 13, color: m.balance > 0 ? 'var(--warning)' : 'var(--text-3)', fontWeight: m.balance > 0 ? 700 : 400 }}>
                            {money(m.balance)}
                          </td>
                          <td style={{ minWidth: 120 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <div style={{ flex: 1, height: 6, background: 'var(--surface-2)', borderRadius: 3, overflow: 'hidden' }}>
                                <div style={{ width: `${collectionPct}%`, height: '100%', background: collectionPct >= 100 ? 'var(--success)' : collectionPct >= 70 ? 'var(--warning)' : 'var(--danger)', borderRadius: 3 }} />
                              </div>
                              <span style={{ fontSize: 11, color: 'var(--text-3)', flexShrink: 0, width: 34, textAlign: 'right' }}>{collectionPct.toFixed(0)}%</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--bg-elevated)' }}>
                      <td style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>All Time</td>
                      <td style={{ textAlign: 'center', fontWeight: 700 }}>{kpis.count}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, fontSize: 13 }}>{money(kpis.totalBilled)}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, fontSize: 13, color: 'var(--success)' }}>{money(kpis.totalCollected)}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, fontSize: 13, color: kpis.totalOut > 0 ? 'var(--warning)' : 'var(--text-3)' }}>{money(kpis.totalOut)}</td>
                      <td style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 600 }}>
                        {kpis.totalBilled > 0 ? ((kpis.totalCollected / kpis.totalBilled) * 100).toFixed(1) : '100'}% overall
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ═══════════════════ TAB: TOP PRODUCTS ═══════════════════ */}
      {activeTab === 'products' && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {topProdsLoading ? (
            <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
              <div className="spinner" /> Loading products…
            </div>
          ) : topProducts.length === 0 ? (
            <EmptyState icon="🏆" text="No product sales data for this shop" />
          ) : (
            <>
              <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={{ fontWeight: 700, fontSize: 14 }}>Top {topProducts.length} Products by Sales Value</span>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ width: 44, textAlign: 'center' }}>#</th>
                      <th>Product</th>
                      <th style={{ textAlign: 'center' }}>Orders</th>
                      <th style={{ textAlign: 'right' }}>Total Qty</th>
                      <th style={{ textAlign: 'right' }}>Total Value</th>
                      <th>Share</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topProducts.map((p, idx) => {
                      const sharePct = maxTopProduct > 0 ? (Number(p.total_value) / maxTopProduct) * 100 : 0;
                      const totalAllValue = topProducts.reduce((s, x) => s + Number(x.total_value), 0);
                      const ofTotalPct = totalAllValue > 0 ? (Number(p.total_value) / totalAllValue) * 100 : 0;
                      const rankColors = ['#f59e0b', '#9ca3af', '#b45309'];
                      const isTop3 = idx < 3;
                      return (
                        <tr key={p.product_id}>
                          <td style={{ textAlign: 'center' }}>
                            {isTop3
                              ? <span style={{ fontSize: 16 }}>{['🥇','🥈','🥉'][idx]}</span>
                              : <span style={{ fontWeight: 700, color: 'var(--text-3)', fontSize: 13 }}>{idx + 1}</span>}
                          </td>
                          <td style={{ fontWeight: 600, fontSize: 13, color: 'var(--text-1)' }}>{p.product_name}</td>
                          <td style={{ textAlign: 'center' }}>
                            <span style={{ background: 'var(--accent-dim)', color: 'var(--accent-text)', padding: '2px 10px', borderRadius: 10, fontSize: 12, fontWeight: 700 }}>
                              {p.order_count}×
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontSize: 13 }}>{Number(p.total_qty).toLocaleString()}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, fontSize: 13 }}>Rs {money(p.total_value)}</td>
                          <td style={{ minWidth: 130 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <div style={{ flex: 1, height: 7, background: 'var(--surface-2)', borderRadius: 4, overflow: 'hidden' }}>
                                <div style={{
                                  width: `${sharePct}%`, height: '100%', borderRadius: 4,
                                  background: isTop3 ? (rankColors[idx] || 'var(--accent)') : 'var(--accent)',
                                  transition: 'width 0.4s ease',
                                }} />
                              </div>
                              <span style={{ fontSize: 11, color: 'var(--text-3)', flexShrink: 0, width: 34, textAlign: 'right' }}>{ofTotalPct.toFixed(0)}%</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ═══════════════════ TAB: ACCOUNT ═══════════════════ */}
      {activeTab === 'account' && (
        <div>
          {formErr && <div className="alert alert-error" style={{ marginBottom: 12 }}>{formErr}</div>}

          {/* Credit Position */}
          <div className="card" style={{ marginBottom: 16 }}>
            <div className="card-title" style={{ marginBottom: 14 }}>Credit Position</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12, marginBottom: 14 }}>
              {[
                { label: 'Credit Limit',  value: money(limit),       color: undefined },
                { label: 'Outstanding',   value: money(outstanding), color: outstanding > 0 ? 'var(--warning)' : undefined },
                { label: 'Pending PDC',   value: money(pendingPdc),  color: undefined },
                { label: 'Available',     value: money(available),   color: available < 0 ? 'var(--danger)' : 'var(--success)' },
              ].map(s => (
                <div key={s.label} className="stat-card" style={{ padding: 12 }}>
                  <div className="stat-label">{s.label}</div>
                  <div style={{ fontSize: 18, fontWeight: 700, color: s.color || 'var(--text-1)' }}>{s.value}</div>
                </div>
              ))}
            </div>
            <div style={{ height: 10, background: 'var(--surface-2)', borderRadius: 5, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${usedPct}%`, background: usedPct > 90 ? 'var(--danger)' : usedPct > 70 ? 'var(--warning)' : 'var(--success)', transition: 'width 0.3s ease' }} />
            </div>
            <div style={{ marginTop: 6, fontSize: 12, color: 'var(--text-3)' }}>
              {usedPct.toFixed(0)}% of credit limit used
              {credit?.has_active_override_today && (
                <strong style={{ color: 'var(--accent)', marginLeft: 8 }}>Credit override active today.</strong>
              )}
            </div>
          </div>

          {/* Add Ledger Invoice */}
          {canWrite && (
            <div className="card" style={{ marginBottom: 16 }}>
              <div className="card-title" style={{ marginBottom: 12 }}>Add Open Invoice (Ledger)</div>
              <form onSubmit={addInvoice} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Invoice #</label>
                  <input className="form-input" value={invForm.invoiceNumber} onChange={e => setInvForm(p => ({ ...p, invoiceNumber: e.target.value }))} required placeholder="INV-001" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Balance due</label>
                  <input type="number" min="0" step="0.01" className="form-input" value={invForm.balanceDue} onChange={e => setInvForm(p => ({ ...p, balanceDue: e.target.value }))} required placeholder="0.00" />
                </div>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Due date</label>
                  <input type="date" className="form-input" value={invForm.dueDate} onChange={e => setInvForm(p => ({ ...p, dueDate: e.target.value }))} required />
                </div>
                <button type="submit" className="btn btn-primary btn-sm">Add invoice</button>
              </form>
            </div>
          )}

          {/* Open Ledger Invoices */}
          <div className="card" style={{ marginBottom: 16, padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              <span className="card-title">Open Invoices (Ledger)</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Invoice #</th>
                    <th style={{ textAlign: 'right' }}>Balance</th>
                    <th>Due</th>
                    <th>Status</th>
                    {canWrite && <th />}
                  </tr>
                </thead>
                <tbody>
                  {ledgerInvoices.length === 0 ? (
                    <tr><td colSpan={canWrite ? 5 : 4} className="table-empty">No open invoices</td></tr>
                  ) : ledgerInvoices.map(inv => (
                    <tr key={inv.id}>
                      <td className="mono text-strong">{inv.invoice_number}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{money(inv.balance_due)}</td>
                      <td className="mono" style={{ fontSize: 12 }}>{inv.due_date}</td>
                      <td>
                        <span className={`badge ${STATUS_BADGE[inv.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{inv.status}</span>
                      </td>
                      {canWrite && (
                        <td style={{ textAlign: 'right' }}>
                          {inv.status === 'open' && (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => markPaid(inv.id)}>Mark paid</button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* PDCs */}
          <div className="card" style={{ marginBottom: 16, padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              <span className="card-title">Post-Dated Cheques</span>
            </div>
            {canWrite && (
              <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
                <form onSubmit={addPdc} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Cheque #</label>
                    <input className="form-input" value={pdcForm.chequeNumber} onChange={e => setPdcForm(p => ({ ...p, chequeNumber: e.target.value }))} required />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Bank</label>
                    <input className="form-input" value={pdcForm.bank} onChange={e => setPdcForm(p => ({ ...p, bank: e.target.value }))} required />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Amount</label>
                    <input type="number" min="0.01" step="0.01" className="form-input" value={pdcForm.faceAmount} onChange={e => setPdcForm(p => ({ ...p, faceAmount: e.target.value }))} required />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Cheque date</label>
                    <input type="date" className="form-input" min="2020-01-01" max="2035-12-31" value={pdcForm.chequeDate} onChange={e => setPdcForm(p => ({ ...p, chequeDate: e.target.value }))} required />
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm">Add PDC</button>
                </form>
              </div>
            )}
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Cheque #</th><th>Bank</th>
                    <th style={{ textAlign: 'right' }}>Amount</th>
                    <th>Date</th><th>Status</th>
                    {canWrite && <th />}
                  </tr>
                </thead>
                <tbody>
                  {pdcs.length === 0 ? (
                    <tr><td colSpan={canWrite ? 6 : 5} className="table-empty">No PDCs recorded</td></tr>
                  ) : pdcs.map(p => (
                    <tr key={p.id}>
                      <td className="mono text-strong">{p.cheque_number}</td>
                      <td style={{ fontSize: 13 }}>{p.bank}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{money(p.face_amount)}</td>
                      <td className="mono" style={{ fontSize: 12 }}>{p.cheque_date}</td>
                      <td>
                        <span className={`badge ${p.status === 'cleared' ? 'badge-success' : p.status === 'bounced' ? 'badge-danger' : 'badge-warning'}`} style={{ textTransform: 'capitalize' }}>
                          {p.status}
                        </span>
                      </td>
                      {canWrite && (
                        <td style={{ textAlign: 'right' }}>
                          {p.status === 'pending' && (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => clearPdc(p.id)}>Clear</button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Activity Log */}
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
              <span className="card-title">Activity Log</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>When</th><th>Action</th><th>Details</th></tr>
                </thead>
                <tbody>
                  {activity.length === 0 ? (
                    <tr><td colSpan={3} className="table-empty">No activity yet</td></tr>
                  ) : activity.map(a => (
                    <tr key={a.id}>
                      <td className="mono" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{new Date(a.created_at).toLocaleString()}</td>
                      <td style={{ fontSize: 13 }}>{a.action}</td>
                      <td style={{ fontSize: 12, color: 'var(--text-2)' }}>{a.details ? JSON.stringify(a.details) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════ CREDIT OVERRIDE MODAL ═══════════════════ */}
      {overrideOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setOverrideOpen(false)}>
          <div className="drawer" style={{ maxWidth: 420 }}>
            <div className="drawer-header">
              <span className="drawer-title">Credit Override</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setOverrideOpen(false)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
            <form onSubmit={submitOverride}>
              <div className="drawer-body">
                <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 12 }}>
                  Grants a one-time credit override for today only. Minimum 10 characters.
                </p>
                <div className="form-group">
                  <label className="form-label">Reason *</label>
                  <textarea className="form-textarea" rows={3} value={overrideReason}
                    onChange={e => setOverrideReason(e.target.value)} required minLength={10} />
                </div>
                {overrideErr && <div className="alert alert-error">{overrideErr}</div>}
              </div>
              <div className="drawer-footer">
                <button type="button" className="btn btn-ghost" onClick={() => setOverrideOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={savingOverride || overrideReason.trim().length < 10}>
                  {savingOverride ? 'Saving…' : 'Grant override'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
}
