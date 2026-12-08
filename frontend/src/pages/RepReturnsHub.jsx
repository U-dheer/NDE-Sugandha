import { useEffect, useState } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { repShopReturnsApi } from '../services/day9';
import RepBottomNav from '../components/RepBottomNav';
import { ReturnDoc } from '../components/RepFieldBillDoc';
import { useOffline } from '../context/OfflineContext';

const LK = 'Asia/Colombo';
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: LK });
}
function fmtMoney(n) {
  return 'Rs ' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function returnStatusStyle(r) {
  if (r.status === 'pending')  return { bg: '#fef3c7', color: '#d97706', label: 'Pending'      };
  if (r.status === 'rejected') return { bg: '#fee2e2', color: '#dc2626', label: 'Rejected'     };
  if (r.status === 'approved') {
    return r.has_settlements
      ? { bg: '#d1fae5', color: '#059669', label: 'Settled'      }
      : { bg: '#e0f2fe', color: '#0284c7', label: 'Credit Added' };
  }
  return { bg: '#f1f5f9', color: '#64748b', label: r.status };
}

export default function RepReturnsHub() {
  const { routeId, shopId } = useParams();
  const navigate  = useNavigate();
  const location  = useLocation();
  const shopCtx   = location.state || {};
  const { isOnline } = useOffline();

  const [tab,     setTab]     = useState('history');
  const [returns, setReturns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detail,  setDetail]  = useState(null);

  useEffect(() => {
    repShopReturnsApi.list({ shopId, limit: 100 })
      .then(r => setReturns(r.data?.returns || []))
      .catch(() => setReturns([]))
      .finally(() => setLoading(false));
  }, [shopId]);

  function goNewReturn() {
    navigate(`/rep/routes/${routeId}/shops/${shopId}/return`, { state: shopCtx });
  }

  async function openDetail(id) {
    try {
      const r = await repShopReturnsApi.get(id);
      setDetail({
        ret:         r.data.return,
        lines:       r.data.lines       || [],
        settlements: r.data.settlements || [],
        advanceAdded: r.data.advanceAdded ?? 0,
      });
    } catch { /* ignore */ }
  }

  function printReturnBill() {
    let styleEl = document.getElementById('dynamic-page-size-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dynamic-page-size-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = '@page { size: 80mm auto; margin: 2mm; }';
    document.body.setAttribute('data-paper-size', '80mm');
    window.addEventListener('afterprint', () => {
      styleEl.remove();
      document.body.removeAttribute('data-paper-size');
    }, { once: true });
    window.print();
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', paddingBottom: 80 }}>

      {/* Header */}
      <div style={{
        background: 'linear-gradient(135deg, #7f1d1d 0%, #991b1b 60%, #c62828 100%)',
        padding: '14px 16px 0',
      }}>
        <button
          onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}
          style={{ background: 'rgba(255,255,255,0.15)', border: 'none', color: '#fff', borderRadius: 8, padding: '5px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', marginBottom: 10 }}
        >
          ← {shopCtx.shopName || 'Shop'}
        </button>
        <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10, letterSpacing: 2, textTransform: 'uppercase' }}>
          Returns
        </div>
        <div style={{ color: '#fff', fontSize: 18, fontWeight: 800, marginTop: 2, marginBottom: 12 }}>
          {shopCtx.shopName || 'Shop'}
        </div>

        {/* Sub-tabs */}
        <div style={{ display: 'flex', gap: 0 }}>
          {[
            { key: 'history',   label: 'History' },
            { key: 'new',       label: '+ New Return' },
          ].map(t => (
            <button
              key={t.key}
              onClick={() => t.key === 'new' ? goNewReturn() : setTab(t.key)}
              style={{
                flex: 1, padding: '10px 0', border: 'none',
                background: tab === t.key ? 'rgba(255,255,255,0.18)' : 'transparent',
                color: t.key === 'new' ? '#fca5a5' : tab === t.key ? '#fff' : 'rgba(255,255,255,0.55)',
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

      {/* History tab */}
      {tab === 'history' && (
        <div style={{ padding: '12px 14px' }}>
          {loading && <div style={{ textAlign: 'center', padding: 32, color: '#64748b' }}>Loading…</div>}

          {!loading && !isOnline && (
            <div style={{ padding: '10px 12px', marginBottom: 10, background: '#fef3c7', borderRadius: 8, fontSize: 12, color: '#92400e' }}>
              Offline — history may be outdated. New returns can still be submitted from &quot;+ New Return&quot;.
            </div>
          )}

          {!loading && returns.length === 0 && (
            <div style={{ textAlign: 'center', padding: 40, color: '#64748b' }}>
              <div style={{ fontSize: 32, marginBottom: 8 }}>📋</div>
              <div style={{ fontWeight: 700 }}>No returns yet</div>
              <div style={{ fontSize: 12, marginTop: 4 }}>Tap "+ New Return" to submit one</div>
            </div>
          )}

          {returns.map(r => {
            const sc = returnStatusStyle(r);
            return (
              <div
                key={r.id}
                onClick={() => openDetail(r.id)}
                style={{
                  background: '#fff', borderRadius: 12, padding: '12px 14px', marginBottom: 8,
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  borderLeft: `4px solid ${sc.color}`,
                  boxShadow: '0 1px 3px rgba(0,0,0,0.07)', cursor: 'pointer',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: '#0f172a' }} className="mono">
                    {r.return_number || `RTN-${r.id}`}
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                    {fmtDate(r.created_at)}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 12 }}>
                  <div style={{ fontWeight: 800, fontSize: 13 }}>{fmtMoney(r.total_amount)}</div>
                  <div style={{
                    marginTop: 4, display: 'inline-block', padding: '2px 10px',
                    borderRadius: 20, background: sc.bg, color: sc.color,
                    fontSize: 10, fontWeight: 700,
                  }}>
                    {sc.label}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Return detail modal */}
      {detail && (
        <div
          onClick={() => setDetail(null)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 200, display: 'flex', alignItems: 'flex-end' }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{ background: '#fff', borderRadius: '20px 20px 0 0', width: '100%', maxHeight: '85vh', overflowY: 'auto', padding: '20px 16px 32px' }}
          >
            {/* Header */}
            <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 16, color: '#0f172a' }}>{detail.ret.return_number || `RTN-${detail.ret.id}`}</div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{fmtDate(detail.ret.created_at)}</div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={printReturnBill}
                  style={{ background: '#1d4ed8', color: '#fff', border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                  Print
                </button>
                <button onClick={() => setDetail(null)}
                  style={{ background: '#f1f5f9', border: 'none', borderRadius: 8, padding: '6px 12px', fontSize: 13, cursor: 'pointer' }}>✕</button>
              </div>
            </div>

            <div className="rep-inv-printable" id="rep-return-detail-print">
              <ReturnDoc
                returnNumber={detail.ret.return_number || `RTN-${detail.ret.id}`}
                createdAt={detail.ret.created_at}
                shopName={detail.ret.shop_name || shopCtx.shopName}
                routeName={shopCtx.routeName}
                items={detail.lines}
                totalAmount={detail.ret.total_amount}
                repNotes={detail.ret.rep_notes}
              />
            </div>

            {/* Settlement section */}
            <div className="no-print">
            {detail.settlements.length > 0 && (
              <>
                <div style={{ borderTop: '2px dashed #e2e8f0', margin: '8px 0 12px' }} />
                <div style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8 }}>
                  Settlement — oldest invoice first
                </div>
                {detail.settlements.map((s, i) => {
                  const statusColor = s.invoice_status === 'paid' ? '#16a34a' : s.invoice_status === 'partial' ? '#f59e0b' : '#64748b';
                  const statusLabel = s.invoice_status === 'paid' ? 'Paid' : s.invoice_status === 'partial' ? 'Partial' : s.invoice_status;
                  return (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      padding: '9px 10px', marginBottom: 6,
                      background: '#f8fafc', borderRadius: 10,
                      border: '1px solid #e2e8f0',
                      borderLeft: `3px solid ${statusColor}`,
                    }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 12, color: '#0f172a' }}>{s.invoice_number}</div>
                        <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>{fmtDate(s.invoice_date)}</div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 800, fontSize: 13, color: '#16a34a' }}>− {fmtMoney(s.amount_applied)}</div>
                        <div style={{ fontSize: 10, fontWeight: 700, color: statusColor, marginTop: 2 }}>{statusLabel}</div>
                      </div>
                    </div>
                  );
                })}

                {/* Advance row */}
                {detail.advanceAdded > 0 && (
                  <div style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '9px 10px', marginBottom: 6,
                    background: '#f0fdf4', borderRadius: 10,
                    border: '1px solid #bbf7d0', borderLeft: '3px solid #16a34a',
                  }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 12, color: '#0f172a' }}>Customer Advance</div>
                      <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>Added to credit balance</div>
                    </div>
                    <div style={{ fontWeight: 800, fontSize: 13, color: '#16a34a' }}>+ {fmtMoney(detail.advanceAdded)}</div>
                  </div>
                )}

                {/* Summary */}
                <div style={{ background: '#f1f5f9', borderRadius: 10, padding: '10px 12px', marginTop: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#475569', marginBottom: 4 }}>
                    <span>Applied to invoices</span>
                    <span style={{ fontWeight: 700 }}>
                      {fmtMoney(detail.settlements.reduce((s, r) => s + Number(r.amount_applied), 0))}
                    </span>
                  </div>
                  {detail.advanceAdded > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#475569' }}>
                      <span>Added to advance</span>
                      <span style={{ fontWeight: 700, color: '#16a34a' }}>{fmtMoney(detail.advanceAdded)}</span>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* No settlement yet */}
            {detail.settlements.length === 0 && (
              <>
                <div style={{ borderTop: '2px dashed #e2e8f0', margin: '8px 0 12px' }} />
                <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 12, padding: '8px 0' }}>
                  No invoice settlements recorded for this return.
                </div>
              </>
            )}
            </div>

            {/* Settlement section */}
            {detail.settlements.length > 0 && (
              <>
                <div style={{ borderTop: '2px dashed #e2e8f0', margin: '8px 0 12px' }} />
                <div style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8 }}>
                  Settlement — oldest invoice first
                </div>
                {detail.settlements.map((s, i) => {
                  const statusColor = s.invoice_status === 'paid' ? '#16a34a' : s.invoice_status === 'partial' ? '#f59e0b' : '#64748b';
                  const statusLabel = s.invoice_status === 'paid' ? 'Paid' : s.invoice_status === 'partial' ? 'Partial' : s.invoice_status;
                  return (
                    <div key={i} style={{
                      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                      padding: '9px 10px', marginBottom: 6,
                      background: '#f8fafc', borderRadius: 10,
                      border: '1px solid #e2e8f0',
                      borderLeft: `3px solid ${statusColor}`,
                    }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 12, color: '#0f172a' }}>{s.invoice_number}</div>
                        <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>{fmtDate(s.invoice_date)}</div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 800, fontSize: 13, color: '#16a34a' }}>− {fmtMoney(s.amount_applied)}</div>
                        <div style={{ fontSize: 10, fontWeight: 700, color: statusColor, marginTop: 2 }}>{statusLabel}</div>
                      </div>
                    </div>
                  );
                })}

                {/* Advance row */}
                {detail.advanceAdded > 0 && (
                  <div style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '9px 10px', marginBottom: 6,
                    background: '#f0fdf4', borderRadius: 10,
                    border: '1px solid #bbf7d0', borderLeft: '3px solid #16a34a',
                  }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 12, color: '#0f172a' }}>Customer Advance</div>
                      <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>Added to credit balance</div>
                    </div>
                    <div style={{ fontWeight: 800, fontSize: 13, color: '#16a34a' }}>+ {fmtMoney(detail.advanceAdded)}</div>
                  </div>
                )}

                {/* Summary */}
                <div style={{ background: '#f1f5f9', borderRadius: 10, padding: '10px 12px', marginTop: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#475569', marginBottom: 4 }}>
                    <span>Applied to invoices</span>
                    <span style={{ fontWeight: 700 }}>
                      {fmtMoney(detail.settlements.reduce((s, r) => s + Number(r.amount_applied), 0))}
                    </span>
                  </div>
                  {detail.advanceAdded > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: '#475569' }}>
                      <span>Added to advance</span>
                      <span style={{ fontWeight: 700, color: '#16a34a' }}>{fmtMoney(detail.advanceAdded)}</span>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* No settlement yet */}
            {detail.settlements.length === 0 && (
              <>
                <div style={{ borderTop: '2px dashed #e2e8f0', margin: '8px 0 12px' }} />
                <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 12, padding: '8px 0' }}>
                  No invoice settlements recorded for this return.
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <RepBottomNav active="routes" />
    </div>
  );
}
