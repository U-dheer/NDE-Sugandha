import { useEffect, useState } from 'react';
import { useNavigate, useParams, useLocation, Link } from 'react-router-dom';
import { salesReferenceApi, invoiceApi } from '../services/day8';
import { totalQtyToCsPcs } from '../utils/repQty';
import RepBottomNav from '../components/RepBottomNav';
import { useAuth } from '../context/AuthContext';

const CANCELLABLE = ['draft', 'open'];

function fmtMoney(n) {
  if (n == null || Number.isNaN(Number(n))) return 'Rs 0.00';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

function preorderNumberFromRef(ref) {
  if (!ref?.id || !ref?.created_at) return '';
  const y = new Date(ref.created_at).getFullYear();
  return `PR-${y}-${String(ref.id).padStart(5, '0')}`;
}

export default function RepPreOrderDetail() {
  const { routeId, shopId, refId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const canCancel = user?.role === 'sales_rep';

  const shopCtx = location.state || {};

  const [ref,         setRef]         = useState(null);
  const [items,       setItems]       = useState([]);
  const [invoice,     setInvoice]     = useState(null);
  const [invoiceFull, setInvoiceFull] = useState(null);
  const [loading,     setLoading]     = useState(true);
  const [err,         setErr]         = useState('');

  // Cancel modal
  const [showCancel,  setShowCancel]  = useState(false);
  const [reason,      setReason]      = useState('');
  const [cancelling,  setCancelling]  = useState(false);
  const [cancelError, setCancelError] = useState('');

  useEffect(() => {
    salesReferenceApi
      .get(refId)
      .then(async (r) => {
        const refData = r.data?.sales_reference ?? null;
        const inv = r.data?.invoice ?? null;
        setRef(refData);
        setItems(r.data?.items ?? []);
        setInvoice(inv);
        if (inv?.id) {
          try {
            const ir = await invoiceApi.get(inv.id);
            setInvoiceFull(ir.data?.invoice ?? null);
          } catch { /* non-critical */ }
        }
      })
      .catch((e) => setErr(e.response?.data?.message || 'Failed to load pre-order'))
      .finally(() => setLoading(false));
  }, [refId]);

  const lineTotal = items.reduce((s, i) => s + round2(Number(i.unit_price || 0) * Number(i.quantity || 0)), 0);

  async function handleCancel() {
    const trimmed = reason.trim();
    if (!trimmed) { setCancelError('Please give a reason.'); return; }
    if (ref?.status === 'open' && trimmed.length < 10) {
      setCancelError('Reason must be at least 10 characters for a confirmed order.');
      return;
    }
    setCancelling(true);
    setCancelError('');
    try {
      await salesReferenceApi.cancel(refId, { cancellationReason: trimmed });
      setRef(prev => ({ ...prev, status: 'cancelled', cancellation_reason: trimmed }));
      setShowCancel(false);
      setReason('');
    } catch (e) {
      setCancelError(e.response?.data?.message || 'Could not cancel. Try again.');
    } finally {
      setCancelling(false);
    }
  }

  if (loading) {
    return (
      <div className="rep-wiz-page">
        <div className="rep-wiz-header">
          <div className="rep-wiz-header-row">
            <button type="button" className="rep-wiz-back" onClick={() => navigate(-1)}>
              ← Back
            </button>
            <span style={{ fontWeight: 700 }}>Pre-sales order</span>
            <div style={{ width: 36 }} />
          </div>
        </div>
        <div className="rep-list-empty">Loading…</div>
      </div>
    );
  }

  if (err) {
    return (
      <div className="rep-wiz-page">
        <div className="rep-wiz-header">
          <div className="rep-wiz-header-row">
            <button type="button" className="rep-wiz-back" onClick={() => navigate(-1)}>
              ← Back
            </button>
            <span style={{ fontWeight: 700 }}>Pre-sales order</span>
            <div style={{ width: 36 }} />
          </div>
        </div>
        <div className="rep-list-empty" style={{ color: '#ef4444' }}>
          {err}
        </div>
      </div>
    );
  }

  const st = ref?.status || 'draft';

  return (
    <div className="rep-wiz-page">
      <div className="rep-wiz-header">
        <div className="rep-wiz-header-row">
          <button type="button" className="rep-wiz-back" onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}>
            ← {shopCtx.shopName || 'Shop'}
          </button>
          <span style={{ fontWeight: 700, fontSize: 14 }}>Pre-sales order</span>
          <span
            style={{
              fontSize: 11,
              fontWeight: 600,
              padding: '2px 8px',
              borderRadius: 20,
              background: (st === 'submitted' || st === 'completed') ? '#d1fae5' : st === 'open' ? '#dbeafe' : st === 'cancelled' ? '#e5e7eb' : '#fef3c7',
              color: (st === 'submitted' || st === 'completed') ? '#065f46' : st === 'open' ? '#1e40af' : '#374151',
            }}
          >
            {st === 'open' ? 'CONFIRMED' : st === 'completed' ? 'COMPLETED' : st.toUpperCase()}
          </span>
        </div>
        <div style={{ padding: '4px 16px 10px', fontSize: 12, color: 'var(--text-muted,#888)' }}>
          {preorderNumberFromRef(ref)} · Visit {fmtDate(ref?.visit_date)}
          {ref?.delivery_date && ` · Delivery ${fmtDate(ref.delivery_date)}`}
        </div>
      </div>

      <div className="rep-wiz-content">
        <div style={{ margin: '10px 14px 0', fontWeight: 700, fontSize: 13, color: 'var(--text-muted,#888)' }}>ITEMS</div>
        {items.map((item, i) => (
          <div
            key={item.id || i}
            style={{
              background: 'var(--card-bg,#fff)',
              border: '1px solid var(--border,#e5e7eb)',
              borderRadius: 10,
              padding: '10px 14px',
              margin: '6px 14px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{item.product_name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted,#888)', marginTop: 2 }}>
                {item.quantity} pcs × {fmtMoney(item.unit_price)}
              </div>
            </div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{fmtMoney(round2(Number(item.unit_price || 0) * Number(item.quantity || 0)))}</div>
          </div>
        ))}

        <div
          style={{
            margin: '10px 14px',
            padding: '12px 14px',
            background: 'var(--card-bg,#fff)',
            border: '1px solid var(--border,#e5e7eb)',
            borderRadius: 10,
            display: 'flex',
            justifyContent: 'space-between',
            fontWeight: 700,
            fontSize: 16,
          }}
        >
          <span>Total</span>
          <span>{fmtMoney(round2(lineTotal))}</span>
        </div>

        {st === 'draft' && (
          <div style={{ padding: '12px 14px', fontSize: 14, color: 'var(--text-2)' }}>
            <p style={{ margin: '0 0 12px' }}>This order is still a draft. Open the preview to confirm it and reserve credit.</p>
            <button
              type="button"
              className="rep-wiz-next-btn"
              style={{ width: '100%', background: '#1565C0' }}
              onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}/preorder/${refId}/confirm`, { state: shopCtx })}
            >
              Go to order preview →
            </button>
          </div>
        )}

        {st === 'open' && (
          <div style={{ padding: '12px 14px', fontSize: 14, color: 'var(--text-2)' }}>
            <p style={{ margin: 0 }}>
              Pre-order confirmed. Visit the shop and create an invoice when you are ready to deliver.
            </p>
          </div>
        )}

        {st === 'completed' && (
          <div style={{ padding: '12px 14px', fontSize: 14, color: '#065f46', background: '#d1fae5', borderRadius: 10, margin: '0 14px' }}>
            <p style={{ margin: 0, fontWeight: 600 }}>All stock from this pre-order has been invoiced.</p>
          </div>
        )}

        {st === 'submitted' && invoice && (
          <div style={{ margin: '12px 14px 0' }}>
            {/* Invoice header */}
            <div style={{
              background: '#f0fdf4', border: '1px solid #86efac',
              borderRadius: 12, padding: '12px 14px', marginBottom: 10,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <div>
                  <div style={{ fontSize: 11, color: '#16a34a', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>Invoice Created</div>
                  <Link to={`/invoices/${invoice.id}`} style={{ fontWeight: 800, fontSize: 16, color: '#15803d' }}>
                    {invoice.invoice_number}
                  </Link>
                </div>
                {invoiceFull?.status && (
                  <span style={{
                    fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20, textTransform: 'capitalize',
                    background: invoiceFull.status === 'paid' ? '#d1fae5' : invoiceFull.status === 'partial' ? '#fef3c7' : '#fee2e2',
                    color: invoiceFull.status === 'paid' ? '#065f46' : invoiceFull.status === 'partial' ? '#92400e' : '#991b1b',
                  }}>{invoiceFull.status}</span>
                )}
              </div>
              {invoiceFull && (
                <div style={{ display: 'flex', gap: 16, marginTop: 8, flexWrap: 'wrap', fontSize: 12 }}>
                  <span style={{ color: '#374151' }}>Total: <strong>{fmtMoney(invoiceFull.total_amount)}</strong></span>
                  <span style={{ color: '#16a34a' }}>Paid: <strong>{fmtMoney(invoiceFull.amount_paid)}</strong></span>
                  {Number(invoiceFull.balance_due) > 0 && (
                    <span style={{ color: '#dc2626' }}>Balance: <strong>{fmtMoney(invoiceFull.balance_due)}</strong></span>
                  )}
                </div>
              )}
            </div>

            {/* Invoice lines */}
            {invoiceFull?.lines?.length > 0 && (
              <div style={{ background: 'var(--card-bg,#fff)', border: '1px solid var(--border,#e5e7eb)', borderRadius: 12, overflow: 'hidden', marginBottom: 10 }}>
                <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border,#e5e7eb)', fontWeight: 700, fontSize: 12, color: 'var(--text-muted,#888)', textTransform: 'uppercase', letterSpacing: 0.4 }}>
                  Billed Lines
                </div>
                {invoiceFull.lines.map((l, i) => (
                  <div key={l.id || i} style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: '10px 14px', borderBottom: i < invoiceFull.lines.length - 1 ? '1px solid var(--border,#e5e7eb)' : 'none',
                  }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{l.product_name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-muted,#888)', marginTop: 2 }}>
                        {l.qty} × {fmtMoney(l.unit_price)}
                        {Number(l.category_discount_percent) > 0 && ` · ${l.category_discount_percent}% disc`}
                      </div>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{fmtMoney(l.line_total)}</div>
                  </div>
                ))}
                <div style={{
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  padding: '10px 14px', borderTop: '2px solid var(--border,#e5e7eb)',
                  background: '#f9fafb',
                }}>
                  <span style={{ fontWeight: 700 }}>Invoice Total</span>
                  <span style={{ fontWeight: 800, fontSize: 16 }}>{fmtMoney(invoiceFull.total_amount)}</span>
                </div>
              </div>
            )}
          </div>
        )}

        {st === 'cancelled' && ref?.cancellation_reason && (
          <div style={{ padding: '12px 14px', fontSize: 13, background: '#fef2f2', borderRadius: 10, margin: '0 14px' }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Cancellation reason</div>
            <div style={{ whiteSpace: 'pre-wrap' }}>{ref.cancellation_reason}</div>
          </div>
        )}

        <div style={{ height: 80 }} />
      </div>

      <div className="rep-wiz-footer">
        <div className="rep-wiz-footer-summary">
          {items.length} item{items.length !== 1 ? 's' : ''} · {fmtMoney(round2(lineTotal))}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {st === 'open' && (
            <button
              type="button"
              className="rep-wiz-next-btn"
              onClick={() => {
                const qtys = {};
                for (const item of items) {
                  qtys[item.product_id] = totalQtyToCsPcs(
                    item.quantity,
                    item.pack_case_size ?? item.case_size ?? 1
                  );
                }
                const draft = JSON.parse(sessionStorage.getItem(`rep-invoice-draft-${shopId}`) || '{}');
                sessionStorage.setItem(`rep-invoice-draft-${shopId}`, JSON.stringify({ ...draft, shopId: Number(shopId), routeId, qtys, isPreOrder: true, ...shopCtx }));
                navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice`, { state: shopCtx });
              }}
            >
              Invoice
            </button>
          )}
          {canCancel && CANCELLABLE.includes(st) ? (
            <button
              type="button"
              onClick={() => { setShowCancel(true); setCancelError(''); setReason(''); }}
              style={{
                padding: '10px 18px', borderRadius: 12,
                border: '1.5px solid #fecaca', background: '#fef2f2',
                fontWeight: 700, fontSize: 14, color: '#dc2626', cursor: 'pointer',
              }}
            >
              Cancel Order
            </button>
          ) : (
            <button
              type="button"
              className="rep-wiz-next-btn"
              onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}
            >
              Back to shop
            </button>
          )}
        </div>
      </div>

      <RepBottomNav active="routes" />

      {/* Cancel modal */}
      {showCancel && (
        <div
          onClick={() => { if (!cancelling) { setShowCancel(false); setReason(''); setCancelError(''); } }}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
            display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
            zIndex: 1000,
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: '#fff', borderRadius: '20px 20px 0 0',
              padding: '24px 20px 40px', width: '100%', maxWidth: 480,
              boxShadow: '0 -4px 24px rgba(0,0,0,0.15)',
            }}
          >
            <div style={{ width: 40, height: 4, background: '#e5e7eb', borderRadius: 4, margin: '0 auto 20px' }} />

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
              <div style={{
                width: 36, height: 36, borderRadius: '50%',
                background: '#fef2f2', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}>
                <TrashIcon />
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: 16, color: '#0f172a' }}>Cancel Pre-order</div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 1 }}>
                  {ref?.preorder_number || `REF-${refId}`}
                </div>
              </div>
            </div>

            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#374151', marginTop: 16, marginBottom: 6 }}>
              Reason for cancellation
              {st === 'open' && <span style={{ color: '#ef4444' }}> *</span>}
            </label>
            <textarea
              rows={3}
              placeholder={st === 'open' ? 'Explain why (min 10 characters)…' : 'Optional reason…'}
              value={reason}
              onChange={e => { setReason(e.target.value); setCancelError(''); }}
              style={{
                width: '100%', boxSizing: 'border-box',
                border: cancelError ? '1.5px solid #ef4444' : '1.5px solid #d1d5db',
                borderRadius: 10, padding: '10px 12px',
                fontSize: 14, resize: 'none', outline: 'none',
                fontFamily: 'inherit', color: '#0f172a',
              }}
            />
            {cancelError && (
              <div style={{ fontSize: 12, color: '#ef4444', marginTop: 4 }}>{cancelError}</div>
            )}

            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button
                type="button"
                onClick={() => { setShowCancel(false); setReason(''); setCancelError(''); }}
                disabled={cancelling}
                style={{
                  flex: 1, padding: '12px 0', borderRadius: 12,
                  border: '1.5px solid #e5e7eb', background: '#fff',
                  fontWeight: 600, fontSize: 14, color: '#374151', cursor: 'pointer',
                }}
              >
                Keep
              </button>
              <button
                type="button"
                onClick={handleCancel}
                disabled={cancelling}
                style={{
                  flex: 1, padding: '12px 0', borderRadius: 12,
                  border: 'none', background: cancelling ? '#fca5a5' : '#dc2626',
                  fontWeight: 700, fontSize: 14, color: '#fff',
                  cursor: cancelling ? 'not-allowed' : 'pointer',
                  transition: 'background 0.15s',
                }}
              >
                {cancelling ? 'Cancelling…' : 'Yes, Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TrashIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4h6v2" />
    </svg>
  );
}
