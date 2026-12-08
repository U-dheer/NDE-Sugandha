import { useEffect, useState, useMemo } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { salesReferenceApi, invoiceApi } from '../services/day8';
import RepBottomNav from '../components/RepBottomNav';
import CompanyLogo from '../components/CompanyLogo';
import { useBranding } from '../context/BrandingContext';
import { mapInvoiceToDocProps, printRepFieldBill } from '../utils/mapInvoiceToDocProps';

const LK = 'Asia/Colombo';

function fmtMoney(n) {
  return 'Rs. ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: LK });
}

const STATUS = {
  paid:      { label: 'Paid',      color: '#16a34a', bg: '#dcfce7', border: '#16a34a' },
  open:      { label: 'Unpaid',    color: '#dc2626', bg: '#fee2e2', border: '#dc2626' },
  partial:   { label: 'Partial',   color: '#f59e0b', bg: '#fef3c7', border: '#f59e0b' },
  cancelled: { label: 'Cancelled', color: '#64748b', bg: '#f1f5f9', border: '#94a3b8' },
};

const FILTERS = [
  { key: '',          label: 'All'       },
  { key: 'open',      label: 'Unpaid'    },
  { key: 'partial',   label: 'Partial'   },
  { key: 'paid',      label: 'Paid'      },
  { key: 'cancelled', label: 'Cancelled' },
];

const CANCEL_WINDOW_H = 24;

const PREORDER_STATUS = {
  draft:     { label: 'Draft',     color: '#64748b', bg: '#f1f5f9' },
  open:      { label: 'Open',      color: '#d97706', bg: '#fef3c7' },
  submitted: { label: 'Submitted', color: '#1e4d8c', bg: '#dbeafe' },
  confirmed: { label: 'Confirmed', color: '#16a34a', bg: '#dcfce7' },
  cancelled: { label: 'Cancelled', color: '#94a3b8', bg: '#f1f5f9' },
};

function canCancel(inv) {
  if (inv.status === 'cancelled') return false;
  const ageH = (Date.now() - new Date(inv.created_at).getTime()) / 3600000;
  return ageH <= CANCEL_WINDOW_H;
}

/** Product category names from list API (Postgres text[]). */
function preorderCategories(po) {
  const raw = po?.product_categories;
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  return [];
}

function preorderMatchesCat(po, activeCat) {
  if (activeCat === 'ALL') return true;
  const cats = preorderCategories(po);
  const want = activeCat.toLowerCase();
  return cats.some((c) => String(c).toLowerCase() === want);
}

export default function RepInvoices() {
  const { branding } = useBranding();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [tab,      setTab]      = useState(() =>
    searchParams.get('tab') === 'preorders' ? 'preorders' : 'invoices'
  );
  const [invoices, setInvoices] = useState([]);
  const [preorders, setPreorders] = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [poLoading, setPoLoading] = useState(true);
  const [search,   setSearch]   = useState('');
  const [filter,   setFilter]   = useState('');
  const [poSearch, setPoSearch] = useState('');
  const [poCatFilter, setPoCatFilter] = useState(() => {
    const c = searchParams.get('cat');
    return c && c !== 'all' ? c : 'ALL';
  });

  // Cancel modal state
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling,   setCancelling]   = useState(false);
  const [cancelErr,    setCancelErr]    = useState('');

  const [detail,        setDetail]        = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showPreview,   setShowPreview]   = useState(false);
  const [paperSize,     setPaperSize]     = useState('80mm');

  // Reprint → full page with paper-size picker
  function handleReprint(inv) {
    navigate(`/rep/invoices/${inv.id}/reprint`);
  }

  async function openInvoiceDetail(inv) {
    setDetailLoading(true);
    try {
      const res = await invoiceApi.get(inv.id);
      const row = res.data?.invoice;
      if (!row) return;
      setDetail({
        inv: row,
        docProps: mapInvoiceToDocProps(row),
      });
    } catch {
      /* ignore */
    } finally {
      setDetailLoading(false);
    }
  }

  function printInvoiceBill() {
    printRepFieldBill(paperSize);
  }

  function closeInvoiceDetail() {
    setDetail(null);
    setShowPreview(false);
  }

  useEffect(() => {
    api.get('/invoices', { params: { limit: 300 } })
      .then(res => setInvoices(res.data?.invoices ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    salesReferenceApi.list({ limit: 300 })
      .then(res => setPreorders(res.data?.sales_references ?? []))
      .catch(() => {})
      .finally(() => setPoLoading(false));
  }, []);

  async function handleCancelConfirm() {
    if (!cancelReason.trim()) { setCancelErr('Please enter a reason'); return; }
    setCancelling(true);
    setCancelErr('');
    try {
      await api.post(`/rep/invoices/${cancelTarget.id}/cancel`, { reason: cancelReason.trim() });
      setInvoices(prev => prev.map(inv =>
        inv.id === cancelTarget.id ? { ...inv, status: 'cancelled' } : inv
      ));
      setCancelTarget(null);
      setCancelReason('');
    } catch (e) {
      setCancelErr(e.response?.data?.message || 'Failed to cancel invoice');
    } finally {
      setCancelling(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    const all = invoices
      .filter(inv => !filter || inv.status === filter)
      .filter(inv => !q || `${inv.invoice_number} ${inv.customer_name || ''} ${inv.shop_name || ''}`.toLowerCase().includes(q));

    // Limit to last 12 invoices per shop (invoices already arrive newest-first from API)
    if (!q && !filter) {
      const counts = {};
      return all.filter(inv => {
        const key = inv.shop_id || inv.customer_id || 'unknown';
        counts[key] = (counts[key] || 0) + 1;
        return counts[key] <= 12;
      });
    }
    return all;
  }, [invoices, search, filter]);

  const poCategories = useMemo(() => {
    const seen = new Set();
    const list = [];
    preorders.forEach((po) => {
      preorderCategories(po).forEach((name) => {
        if (name && !seen.has(name)) {
          seen.add(name);
          list.push(name);
        }
      });
    });
    return list.sort((a, b) => String(a).localeCompare(String(b)));
  }, [preorders]);

  const filteredPo = useMemo(() => {
    const q = poSearch.toLowerCase();
    return preorders
      .filter((po) => preorderMatchesCat(po, poCatFilter))
      .filter((po) => !q || `${po.preorder_number || ''} ${po.shop_name || ''}`.toLowerCase().includes(q));
  }, [preorders, poSearch, poCatFilter]);

  // Header stats
  const totalOutstanding = useMemo(() =>
    invoices.filter(i => i.status === 'open' || i.status === 'partial')
            .reduce((s, i) => s + Number(i.balance_due || 0), 0),
    [invoices]
  );
  const paidCount       = invoices.filter(i => i.status === 'paid').length;
  const pendingCount    = invoices.filter(i => i.status === 'open' || i.status === 'partial').length;
  const openPoCount     = preorders.filter(p => p.status === 'open' || p.status === 'draft').length;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-base)', paddingBottom: 84 }}>

      {/* ── Header ── */}
      <div style={{
        background: 'linear-gradient(135deg, #0f2744 0%, #1a3a6b 60%, #1e4d8c 100%)',
        padding: '20px 20px 20px',
      }}>
        <button onClick={() => navigate('/rep/dashboard')} style={{
          background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff',
          borderRadius: 8, padding: '6px 14px', fontSize: 12, fontWeight: 600,
          cursor: 'pointer', marginBottom: 16,
          display: 'inline-flex', alignItems: 'center', gap: 6, letterSpacing: 0.3,
        }}>
          ← Dashboard
        </button>

        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 12, marginBottom: 6 }}>
          <CompanyLogo size={40} />
          <div>
        <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', marginBottom: 6 }}>
          {branding.tagline || branding.legalName}
        </div>
        <div style={{ color: '#fff', fontSize: 22, fontWeight: 800, lineHeight: 1.1 }}>
          {tab === 'invoices' ? 'My Invoices' : 'My Pre-orders'}
        </div>
        <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 5 }}>
          {tab === 'invoices'
            ? (loading ? 'Loading…' : `${invoices.length} invoice${invoices.length !== 1 ? 's' : ''} total`)
            : (poLoading ? 'Loading…' : `${preorders.length} pre-order${preorders.length !== 1 ? 's' : ''} total`)}
        </div>
          </div>
        </div>

        {/* Stats strip */}
        {!loading && tab === 'invoices' && (
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <div style={{
              flex: 1, background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 12, padding: '10px 12px',
            }}>
              <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.2 }}>Outstanding</div>
              <div style={{ color: '#fbbf24', fontWeight: 800, fontSize: 14, marginTop: 3 }}>{fmtMoney(totalOutstanding)}</div>
            </div>
            <div style={{
              background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 12, padding: '10px 14px', textAlign: 'center',
            }}>
              <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.2 }}>Pending</div>
              <div style={{ color: '#f87171', fontWeight: 800, fontSize: 14, marginTop: 3 }}>{pendingCount}</div>
            </div>
            <div style={{
              background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 12, padding: '10px 14px', textAlign: 'center',
            }}>
              <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.2 }}>Paid</div>
              <div style={{ color: '#4ade80', fontWeight: 800, fontSize: 14, marginTop: 3 }}>{paidCount}</div>
            </div>
          </div>
        )}
        {!poLoading && tab === 'preorders' && (
          <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
            <div style={{
              background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 12, padding: '10px 14px', textAlign: 'center',
            }}>
              <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.2 }}>Open</div>
              <div style={{ color: '#fbbf24', fontWeight: 800, fontSize: 14, marginTop: 3 }}>{openPoCount}</div>
            </div>
            <div style={{
              background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 12, padding: '10px 14px', textAlign: 'center',
            }}>
              <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.2 }}>Submitted</div>
              <div style={{ color: '#93c5fd', fontWeight: 800, fontSize: 14, marginTop: 3 }}>{preorders.filter(p => p.status === 'submitted').length}</div>
            </div>
            <div style={{
              flex: 1, background: 'rgba(255,255,255,0.10)', border: '1px solid rgba(255,255,255,0.15)',
              borderRadius: 12, padding: '10px 14px', textAlign: 'center',
            }}>
              <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, textTransform: 'uppercase', letterSpacing: 1.2 }}>Confirmed</div>
              <div style={{ color: '#4ade80', fontWeight: 800, fontSize: 14, marginTop: 3 }}>{preorders.filter(p => p.status === 'confirmed').length}</div>
            </div>
          </div>
        )}

        {/* ── Tab switcher ── */}
        <div style={{ display: 'flex', gap: 4, marginTop: 16, background: 'rgba(0,0,0,0.25)', borderRadius: 12, padding: 4 }}>
          {[
            { key: 'invoices',  label: 'Invoices' },
            { key: 'preorders', label: `Pre-orders${openPoCount > 0 ? ` (${openPoCount})` : ''}` },
          ].map(t => (
            <button key={t.key} onClick={() => setTab(t.key)} style={{
              flex: 1, padding: '8px', borderRadius: 9, border: 'none', cursor: 'pointer',
              background: tab === t.key ? '#fff' : 'transparent',
              color: tab === t.key ? '#0f2744' : 'rgba(255,255,255,0.65)',
              fontWeight: 700, fontSize: 12, transition: 'all 0.15s',
            }}>{t.label}</button>
          ))}
        </div>
      </div>

      {/* ── Search + Filter ── */}
      <div style={{ padding: '14px 16px 0' }}>
        {tab === 'invoices' ? (
          <>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10,
              background: 'var(--bg-elevated)', border: '1px solid var(--border)',
              borderRadius: 14, padding: '11px 14px', marginBottom: 10,
            }}>
              <SearchIcon />
              <input type="text" placeholder="Search by invoice #, shop, customer…" value={search}
                onChange={e => setSearch(e.target.value)}
                style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', fontSize: 14, color: 'var(--text-1)' }} />
              {search && <button onClick={() => setSearch('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', padding: 0, fontSize: 16, lineHeight: 1 }}>✕</button>}
            </div>
            <div style={{ display: 'flex', gap: 7, overflowX: 'auto', paddingBottom: 2, scrollbarWidth: 'none' }}>
              {FILTERS.map(f => (
                <button key={f.key} onClick={() => setFilter(f.key)} style={{
                  padding: '6px 16px', borderRadius: 20, cursor: 'pointer',
                  fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0,
                  background: filter === f.key ? '#1e4d8c' : 'var(--bg-elevated)',
                  color: filter === f.key ? '#fff' : 'var(--text-2)',
                  border: filter === f.key ? '1px solid #1e4d8c' : '1px solid var(--border)',
                }}>{f.label}</button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10,
              background: 'var(--bg-elevated)', border: '1px solid var(--border)',
              borderRadius: 14, padding: '11px 14px', marginBottom: 10,
            }}>
              <SearchIcon />
              <input type="text" placeholder="Search by pre-order #, shop…" value={poSearch}
                onChange={e => setPoSearch(e.target.value)}
                style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', fontSize: 14, color: 'var(--text-1)' }} />
              {poSearch && <button onClick={() => setPoSearch('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', padding: 0, fontSize: 16, lineHeight: 1 }}>✕</button>}
            </div>
            <div className="rep-cat-tabs" style={{ position: 'static', padding: '0 0 10px', background: 'transparent', borderBottom: 'none' }}>
              <button
                type="button"
                className={`rep-cat-tab${poCatFilter === 'ALL' ? ' active' : ''}`}
                onClick={() => setPoCatFilter('ALL')}
              >
                All
              </button>
              {poCategories.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={`rep-cat-tab${poCatFilter === name ? ' active' : ''}`}
                  onClick={() => setPoCatFilter(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {/* ── Invoice list ── */}
      {tab === 'invoices' && (
      <div style={{ padding: '12px 16px 0' }}>
        {loading && <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)', fontSize: 14 }}>Loading invoices…</div>}

        {!loading && filtered.length === 0 && (
          <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
            <div style={{ fontSize: 36, marginBottom: 10 }}>📋</div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>No invoices found</div>
            {(search || filter) && <div style={{ fontSize: 12, marginTop: 4 }}>Try clearing your filters</div>}
          </div>
        )}

        {!loading && filtered.map(inv => {
          const sc = STATUS[inv.status] || STATUS.open;
          const isUnpaid = inv.status === 'open' || inv.status === 'partial';
          const eligible = canCancel(inv);
          const canReprint = inv.status !== 'cancelled';
          return (
            <div key={inv.id} style={{ marginBottom: 9 }}>
              <button
                type="button"
                onClick={() => openInvoiceDetail(inv)}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  width: '100%', textAlign: 'left',
                  background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                  borderLeft: `4px solid ${sc.border}`,
                  borderRadius: (canReprint || eligible) ? '14px 14px 0 0' : 14,
                  padding: '13px 14px', color: 'inherit', cursor: 'pointer',
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{inv.invoice_number}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {inv.shop_name || inv.customer_name || '—'}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2, display: 'flex', gap: 8 }}>
                    <span>{fmtDate(inv.invoice_date)}</span>
                    {inv.payment_type && <span style={{ textTransform: 'capitalize' }}>{inv.payment_type}</span>}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 12 }}>
                  <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-1)' }}>{fmtMoney(inv.total_amount)}</div>
                  <div style={{ display: 'inline-block', marginTop: 5, fontSize: 10, fontWeight: 700, padding: '3px 10px', borderRadius: 20, background: sc.bg, color: sc.color }}>{sc.label}</div>
                  {isUnpaid && Number(inv.balance_due) > 0 && (
                    <div style={{ fontSize: 10, color: sc.color, marginTop: 3, fontWeight: 600 }}>B/L {fmtMoney(inv.balance_due)}</div>
                  )}
                </div>
              </button>
              {canReprint && (
                <button
                  onClick={() => handleReprint(inv)}
                  style={{
                    width: '100%', padding: '7px', cursor: 'pointer',
                    background: '#f0f9ff', border: '1px solid var(--border)', borderTop: 'none',
                    borderRadius: eligible ? 0 : '0 0 14px 14px',
                    color: '#0369a1', fontSize: 11, fontWeight: 700, letterSpacing: 0.3,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
                  }}
                >
                  🖨 Reprint Invoice
                </button>
              )}
              {eligible && (
                <button onClick={() => { setCancelTarget(inv); setCancelReason(''); setCancelErr(''); }} style={{
                  width: '100%', padding: '7px', cursor: 'pointer',
                  background: '#fff1f2', border: '1px solid var(--border)', borderTop: 'none',
                  borderRadius: '0 0 14px 14px', color: '#dc2626', fontSize: 11, fontWeight: 700, letterSpacing: 0.3,
                }}>Cancel Invoice</button>
              )}
            </div>
          );
        })}

        {!loading && filtered.length > 0 && (
          <div style={{ textAlign: 'center', padding: '6px 0 8px', fontSize: 12, color: 'var(--text-3)' }}>
            Showing {filtered.length} of {invoices.length} invoices
          </div>
        )}
      </div>
      )}

      {/* ── Pre-orders list ── */}
      {tab === 'preorders' && (
      <div style={{ padding: '12px 16px 0' }}>
        {poLoading && <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)', fontSize: 14 }}>Loading pre-orders…</div>}

        {!poLoading && filteredPo.length === 0 && (
          <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
            <div style={{ fontSize: 36, marginBottom: 10 }}>🛒</div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>No pre-orders found</div>
            {(poSearch || poCatFilter !== 'ALL') && <div style={{ fontSize: 12, marginTop: 4 }}>Try clearing your filters</div>}
          </div>
        )}

        {!poLoading && filteredPo.map(po => {
          const sc = PREORDER_STATUS[po.status] || PREORDER_STATUS.open;
          return (
            <div key={po.id} style={{ marginBottom: 9 }}>
              <Link
                to={`/rep/routes/${po.route_id}/shops/${po.shop_id}/preorder/${po.id}`}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                  borderLeft: `4px solid ${sc.color}`,
                  borderRadius: 14, padding: '13px 14px',
                  textDecoration: 'none', color: 'inherit',
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>
                    {po.preorder_number || `PO-${po.id}`}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {po.shop_name || '—'}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <span>{fmtDate(po.created_at)}</span>
                    {po.line_count != null && <span>{po.line_count} item{po.line_count !== 1 ? 's' : ''}</span>}
                    {preorderCategories(po).length > 0 && (
                      <span style={{ color: '#64748b' }}>{preorderCategories(po).join(' · ')}</span>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 12 }}>
                  {po.total_amount != null && (
                    <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-1)', marginBottom: 4 }}>
                      {fmtMoney(po.total_amount)}
                    </div>
                  )}
                  <div style={{ display: 'inline-block', fontSize: 10, fontWeight: 700, padding: '3px 10px', borderRadius: 20, background: sc.bg, color: sc.color }}>
                    {sc.label}
                  </div>
                </div>
              </Link>
            </div>
          );
        })}

        {!poLoading && filteredPo.length > 0 && (
          <div style={{ textAlign: 'center', padding: '6px 0 8px', fontSize: 12, color: 'var(--text-3)' }}>
            Showing {filteredPo.length} of {preorders.length} pre-orders
          </div>
        )}
      </div>
      )}

      <RepBottomNav active="invoices" />

      {detailLoading && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', zIndex: 200,
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 14,
        }}>
          Loading invoice…
        </div>
      )}

      {detail?.docProps && (
        <>
          <div
            className="rep-inv-detail-backdrop"
            onClick={closeInvoiceDetail}
            role="presentation"
          >
            <div
              className="rep-inv-detail-sheet"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="no-print rep-inv-detail-toolbar">
                <div>
                  <div style={{ fontWeight: 800, fontSize: 16, color: '#0f172a' }}>{detail.inv.invoice_number}</div>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{fmtDate(detail.inv.invoice_date || detail.inv.created_at)}</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setShowPreview(true)}
                    style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={closeInvoiceDetail}
                    style={{ background: '#f1f5f9', border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 13, cursor: 'pointer' }}
                  >
                    ✕
                  </button>
                </div>
              </div>

              <div className="rep-inv-printable rep-inv-detail-preview" id="rep-invoice-detail-print">
                <InvoiceDoc {...detail.docProps} />
              </div>
            </div>
          </div>

          <RepBillPreviewModal
            open={showPreview}
            onClose={() => setShowPreview(false)}
            onPrint={printInvoiceBill}
            paperSize={paperSize}
            onPaperSizeChange={setPaperSize}
            title="Invoice Preview"
          >
            <InvoiceDoc {...detail.docProps} />
          </RepBillPreviewModal>
        </>
      )}

      {/* ── Cancel modal ── */}
      {cancelTarget && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)',
          display: 'flex', alignItems: 'flex-end', zIndex: 999,
        }}>
          <div style={{
            width: '100%', background: 'var(--bg-elevated)',
            borderRadius: '20px 20px 0 0', padding: '24px 20px 32px',
          }}>
            <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--text-1)', marginBottom: 4 }}>
              Cancel Invoice
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 16 }}>
              {cancelTarget.invoice_number} · {cancelTarget.shop_name || cancelTarget.customer_name}
            </div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)', marginBottom: 6 }}>
              Reason for cancellation *
            </div>
            <textarea
              rows={3}
              placeholder="e.g. Wrong items, customer rejected delivery…"
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              style={{
                width: '100%', padding: '10px 12px', borderRadius: 10,
                border: '1.5px solid var(--border)', background: 'var(--bg-base)',
                color: 'var(--text-1)', fontSize: 13, resize: 'none',
                outline: 'none', boxSizing: 'border-box',
              }}
            />
            {cancelErr && (
              <div style={{ color: '#dc2626', fontSize: 12, marginTop: 6 }}>{cancelErr}</div>
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button
                onClick={() => setCancelTarget(null)}
                style={{
                  flex: 1, padding: '12px', borderRadius: 12, border: '1px solid var(--border)',
                  background: 'transparent', color: 'var(--text-2)', fontWeight: 700, fontSize: 14, cursor: 'pointer',
                }}
              >
                Keep Invoice
              </button>
              <button
                onClick={handleCancelConfirm}
                disabled={cancelling}
                style={{
                  flex: 1, padding: '12px', borderRadius: 12, border: 'none',
                  background: cancelling ? '#fca5a5' : '#dc2626',
                  color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer',
                }}
              >
                {cancelling ? 'Cancelling…' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
      stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      style={{ flexShrink: 0 }}>
      <circle cx="11" cy="11" r="8"/>
      <line x1="21" y1="21" x2="16.65" y2="16.65"/>
    </svg>
  );
}
