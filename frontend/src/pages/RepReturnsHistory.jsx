import { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { repShopReturnsApi } from '../services/day9';
import { useToast } from '../components/Toast';
import RepBottomNav from '../components/RepBottomNav';
import { ReturnDoc } from '../components/RepFieldBillDoc';

function fmtMoney(n) {
  if (n == null || Number.isNaN(Number(n))) return 'Rs 0.00';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

export default function RepReturnsHistory() {
  const navigate = useNavigate();
  const location = useLocation();
  const showToast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(null);

  const filterShopId = location.state?.filterShopId;
  const backState = location.state;

  useEffect(() => {
    const params = { limit: 100 };
    if (filterShopId != null && String(filterShopId).trim() !== '') {
      params.shopId = filterShopId;
    }
    repShopReturnsApi
      .list(params)
      .then((res) => setRows(res.data?.returns || []))
      .catch((e) => showToast(e.response?.data?.message || 'Failed to load returns', 'error'))
      .finally(() => setLoading(false));
  }, [filterShopId, showToast]);

  async function openDetail(id) {
    try {
      const res = await repShopReturnsApi.get(id);
      setDetail({ ret: res.data.return, lines: res.data.lines || [] });
    } catch (e) {
      showToast(e.response?.data?.message || 'Failed to load return', 'error');
    }
  }

  function goBack() {
    if (backState?.routeId != null && backState?.shopId != null) {
      navigate(`/rep/routes/${backState.routeId}/shops/${backState.shopId}`, {
        state: { routeName: backState.routeName, routeRegion: backState.routeRegion },
      });
    } else {
      navigate('/rep/dashboard');
    }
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
    <div className="rep-wiz-page">
      <div className="rep-wiz-header">
        <div className="rep-wiz-header-row">
          <button type="button" className="rep-wiz-back" onClick={goBack}>
            {backState?.routeId != null ? '← Shop' : '← Dashboard'}
          </button>
          <div style={{ fontWeight: 800, fontSize: 15 }}>Return history</div>
          <div style={{ width: 56 }} />
        </div>
        {backState?.shopName && (
          <div className="rep-wiz-shop-label" style={{ marginTop: 4 }}>
            This shop: {backState.shopName}
          </div>
        )}
      </div>

      <div className="rep-wiz-content" style={{ paddingTop: 8 }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 32, color: 'var(--text-3)' }}>Loading…</div>
        ) : rows.length === 0 ? (
          <div style={{ padding: 24, color: 'var(--text-3)', textAlign: 'center' }}>
            {filterShopId != null && String(filterShopId).trim() !== ''
              ? 'No returns for this shop yet.'
              : 'No shop returns yet.'}
          </div>
        ) : (
          rows.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => openDetail(r.id)}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                padding: '14px 16px',
                marginBottom: 10,
                borderRadius: 14,
                border: '1px solid var(--border)',
                background: 'var(--bg-elevated)',
                cursor: 'pointer',
              }}
            >
              <div style={{ fontWeight: 800, fontSize: 14, color: '#0f2744' }}>{r.return_number}</div>
              <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 4 }}>{r.shop_name}</div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, fontSize: 13 }}>
                <span style={{ color: 'var(--text-3)' }}>{r.created_at?.slice(0, 10)}</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {(() => {
                    const sc = returnStatusStyle(r);
                    return (
                      <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 9px', borderRadius: 20, background: sc.bg, color: sc.color }}>
                        {sc.label}
                      </span>
                    );
                  })()}
                  <strong>{fmtMoney(r.total_amount)}</strong>
                </div>
              </div>
              {r.products_summary && (
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 6, lineHeight: 1.35 }}>{r.products_summary}</div>
              )}
            </button>
          ))
        )}
      </div>

      {detail && (
        <div
          className="no-print"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15,39,68,0.45)',
            zIndex: 200,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
            padding: 0,
          }}
          onClick={() => setDetail(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            style={{
              background: 'var(--bg-elevated)',
              borderRadius: '20px 20px 0 0',
              maxHeight: '88vh',
              overflow: 'auto',
              width: '100%',
              maxWidth: 520,
              padding: '20px 18px 28px',
              boxShadow: '0 -8px 32px rgba(0,0,0,0.2)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 }}>
              <div>
                <div style={{ fontSize: 11, color: 'var(--text-3)' }}>Return</div>
                <div style={{ fontWeight: 800, fontSize: 18 }}>{detail.ret.return_number}</div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-primary btn-sm" onClick={printReturnBill}>Print</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDetail(null)}>
                  Close
                </button>
              </div>
            </div>
            <div className="rep-inv-printable">
              <ReturnDoc
                returnNumber={detail.ret.return_number}
                createdAt={detail.ret.created_at}
                shopName={detail.ret.shop_name}
                items={detail.lines || []}
                totalAmount={detail.ret.total_amount}
                repNotes={detail.ret.rep_notes}
              />
            </div>
          </div>
        </div>
      )}

      <RepBottomNav active="" />
    </div>
  );
}
