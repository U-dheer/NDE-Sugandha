import { useEffect, useState } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { salesReferenceApi } from '../services/day8';
import RepBottomNav from '../components/RepBottomNav';
import { useOffline } from '../context/OfflineContext';
import { useAuth } from '../context/AuthContext';

const LK = 'Asia/Colombo';
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: LK });
}
function fmtMoney(n) {
  return 'Rs ' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const STATUS = {
  draft:     { bg: '#fef3c7', color: '#d97706', label: 'Draft' },
  open:      { bg: '#dbeafe', color: '#1d4ed8', label: 'Confirmed' },
  submitted: { bg: '#d1fae5', color: '#059669', label: 'Submitted' },
  confirmed: { bg: '#d1fae5', color: '#059669', label: 'Confirmed' },
  completed: { bg: '#d1fae5', color: '#059669', label: 'Completed' },
  cancelled: { bg: '#f3f4f6', color: '#6b7280', label: 'Cancelled' },
  invoiced:  { bg: '#ede9fe', color: '#7c3aed', label: 'Invoiced' },
};

const CANCELLABLE = ['draft', 'open'];

export default function RepPreSalesHub() {
  const { routeId, shopId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const shopCtx  = location.state || {};
  const { isOnline } = useOffline();
  const { user } = useAuth();
  const canCancel = user?.role === 'sales_rep';

  const [tab,        setTab]        = useState('preorders');
  const [refs,       setRefs]       = useState([]);
  const [loading,    setLoading]    = useState(true);

  // Cancel modal state
  const [cancelTarget, setCancelTarget] = useState(null); // { id, status, refNum }
  const [reason,       setReason]       = useState('');
  const [cancelling,   setCancelling]   = useState(false);
  const [cancelError,  setCancelError]  = useState('');

  useEffect(() => {
    salesReferenceApi.list({ shopId, limit: 100 })
      .then(r => setRefs(r.data?.sales_references || []))
      .catch(() => setRefs([]))
      .finally(() => setLoading(false));
  }, [shopId]);

  function openCancel(e, r) {
    e.stopPropagation();
    setReason('');
    setCancelError('');
    setCancelTarget({ id: r.id, status: r.status, refNum: r.reference_number || r.preorder_number || `REF-${r.id}` });
  }

  function closeCancel() {
    if (cancelling) return;
    setCancelTarget(null);
    setReason('');
    setCancelError('');
  }

  async function handleCancel() {
    if (!cancelTarget) return;
    const trimmed = reason.trim();
    if (!trimmed) { setCancelError('Please give a reason.'); return; }
    if (cancelTarget.status === 'open' && trimmed.length < 10) {
      setCancelError('Reason must be at least 10 characters for a confirmed order.');
      return;
    }
    setCancelling(true);
    setCancelError('');
    try {
      await salesReferenceApi.cancel(cancelTarget.id, { cancellationReason: trimmed });
      setRefs(prev => prev.map(r =>
        r.id === cancelTarget.id ? { ...r, status: 'cancelled' } : r
      ));
      setCancelTarget(null);
      setReason('');
    } catch (e) {
      setCancelError(e.response?.data?.message || 'Could not cancel. Try again.');
    } finally {
      setCancelling(false);
    }
  }

  function goTakeOrder() {
    navigate(`/rep/routes/${routeId}/shops/${shopId}/preorder`, { state: shopCtx });
  }

  const active = refs.filter(r => r.status === 'draft' || r.status === 'open');
  const done   = refs.filter(r => r.status !== 'draft' && r.status !== 'open');

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', paddingBottom: 80 }}>

      {/* Header */}
      <div style={{
        background: 'linear-gradient(135deg, #004d40 0%, #00695c 60%, #00897b 100%)',
        padding: '14px 16px 0',
      }}>
        <button
          onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}
          style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: '#fff', borderRadius: 8, padding: '5px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', marginBottom: 10 }}
        >
          ← {shopCtx.shopName || 'Shop'}
        </button>
        <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10, letterSpacing: 2, textTransform: 'uppercase' }}>
          Pre-Sales
        </div>
        <div style={{ color: '#fff', fontSize: 18, fontWeight: 800, marginTop: 2, marginBottom: 12 }}>
          {shopCtx.shopName || 'Shop'}
        </div>

        {/* Sub-tabs */}
        <div style={{ display: 'flex', gap: 0 }}>
          {[
            { key: 'preorders', label: 'My Pre-orders' + (active.length > 0 ? ` (${active.length})` : '') },
            { key: 'new',       label: '+ Take Order' },
          ].map(t => (
            <button
              key={t.key}
              onClick={() => t.key === 'new' ? goTakeOrder() : setTab(t.key)}
              style={{
                flex: 1, padding: '10px 0', border: 'none',
                background: tab === t.key ? 'rgba(255,255,255,0.18)' : 'transparent',
                color: t.key === 'new' ? '#a7f3d0' : tab === t.key ? '#fff' : 'rgba(255,255,255,0.55)',
                fontWeight: tab === t.key || t.key === 'new' ? 700 : 500,
                fontSize: 13, cursor: 'pointer',
                borderBottom: tab === t.key ? '3px solid #fff' : '3px solid transparent',
                transition: 'all 0.15s',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Pre-orders list tab */}
      {tab === 'preorders' && (
        <div style={{ padding: '12px 14px' }}>
          {loading && <div style={{ textAlign: 'center', padding: 32, color: '#64748b' }}>Loading…</div>}

          {!loading && !isOnline && (
            <div style={{ padding: '10px 12px', marginBottom: 10, background: '#fef3c7', borderRadius: 8, fontSize: 12, color: '#92400e' }}>
              Offline — order list may be outdated. New orders can still be taken from &quot;+ Take Order&quot;.
            </div>
          )}

          {!loading && refs.length === 0 && (
            <div style={{ textAlign: 'center', padding: 40, color: '#64748b' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>📝</div>
              <div style={{ fontWeight: 700 }}>No pre-orders yet</div>
              <div style={{ fontSize: 12, marginTop: 4 }}>Tap "+ Take Order" to create one</div>
            </div>
          )}

          {active.length > 0 && (
            <>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#0f172a', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 6 }}>
                Active
              </div>
              {active.map(r => (
                <PreOrderCard
                  key={r.id} r={r}
                  routeId={routeId} shopId={shopId} shopCtx={shopCtx}
                  navigate={navigate}
                  onDelete={canCancel ? (e) => openCancel(e, r) : undefined}
                />
              ))}
            </>
          )}

          {done.length > 0 && (
            <>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: 1, margin: '12px 0 6px' }}>
                Completed / Cancelled
              </div>
              {done.map(r => (
                <PreOrderCard
                  key={r.id} r={r}
                  routeId={routeId} shopId={shopId} shopCtx={shopCtx}
                  navigate={navigate}
                />
              ))}
            </>
          )}
        </div>
      )}

      <RepBottomNav active="routes" />

      {/* Cancel modal */}
      {cancelTarget && (
        <div
          onClick={closeCancel}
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
              padding: '24px 20px 36px', width: '100%', maxWidth: 480,
              boxShadow: '0 -4px 24px rgba(0,0,0,0.15)',
            }}
          >
            {/* Handle bar */}
            <div style={{ width: 40, height: 4, background: '#e5e7eb', borderRadius: 4, margin: '0 auto 20px' }} />

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
              <div style={{
                width: 36, height: 36, borderRadius: '50%',
                background: '#fef2f2', display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <TrashIcon />
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: 16, color: '#0f172a' }}>Cancel Pre-order</div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 1 }}>{cancelTarget.refNum}</div>
              </div>
            </div>

            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#374151', marginTop: 16, marginBottom: 6 }}>
              Reason for cancellation
              {cancelTarget.status === 'open' && <span style={{ color: '#ef4444' }}> *</span>}
            </label>
            <textarea
              rows={3}
              placeholder={cancelTarget.status === 'open' ? 'Explain why (min 10 characters)…' : 'Optional reason…'}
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
                onClick={closeCancel}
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
                onClick={handleCancel}
                disabled={cancelling}
                style={{
                  flex: 1, padding: '12px 0', borderRadius: 12,
                  border: 'none', background: cancelling ? '#fca5a5' : '#dc2626',
                  fontWeight: 700, fontSize: 14, color: '#fff', cursor: cancelling ? 'not-allowed' : 'pointer',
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

function PreOrderCard({ r, routeId, shopId, shopCtx, navigate, onDelete }) {
  const sc = STATUS[r.status] || { bg: '#f3f4f6', color: '#6b7280', label: r.status };
  const canDelete = CANCELLABLE.includes(r.status);
  return (
    <div
      onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}/preorder/${r.id}`, { state: shopCtx })}
      style={{
        background: '#fff', borderRadius: 12, padding: '12px 14px', marginBottom: 8,
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        borderLeft: `4px solid ${sc.color}`,
        boxShadow: '0 1px 3px rgba(0,0,0,0.07)', cursor: 'pointer',
      }}
    >
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }} className="mono">
          {r.reference_number || r.preorder_number || `REF-${r.id}`}
        </div>
        <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
          {new Date(r.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo' })}
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, marginLeft: 12 }}>
        <div style={{ textAlign: 'right' }}>
          {r.total_amount != null && (
            <div style={{ fontWeight: 800, fontSize: 13 }}>
              {'Rs ' + Number(r.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          )}
          <div style={{
            marginTop: 4, display: 'inline-block', padding: '2px 10px',
            borderRadius: 20, background: sc.bg, color: sc.color,
            fontSize: 10, fontWeight: 700,
          }}>
            {sc.label}
          </div>
        </div>
        {canDelete && onDelete && (
          <button
            onClick={onDelete}
            style={{
              background: '#fef2f2', border: '1px solid #fecaca',
              borderRadius: 8, padding: '6px 8px',
              cursor: 'pointer', display: 'flex', alignItems: 'center',
              flexShrink: 0,
            }}
          >
            <TrashIcon />
          </button>
        )}
      </div>
    </div>
  );
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#dc2626" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6M14 11v6" />
      <path d="M9 6V4h6v2" />
    </svg>
  );
}
