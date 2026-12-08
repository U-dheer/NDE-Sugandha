import { useEffect, useState, useMemo, useCallback } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { salesReferenceApi } from '../services/day8';
import { useToast } from '../components/Toast';
import RepBottomNav from '../components/RepBottomNav';

function fmtDate(iso) {
  if (!iso) return '—';
  return String(iso).slice(0, 10);
}

function statusStyle(st) {
  switch (st) {
    case 'draft':
      return { bg: 'rgba(100,116,139,0.15)', color: '#64748b', label: 'Draft' };
    case 'open':
      return { bg: 'rgba(37,99,235,0.12)', color: '#2563eb', label: 'Open' };
    case 'submitted':
      return { bg: 'rgba(22,163,74,0.12)', color: '#16a34a', label: 'Invoiced' };
    case 'cancelled':
      return { bg: 'rgba(220,38,38,0.1)', color: '#dc2626', label: 'Closed' };
    default:
      return { bg: 'rgba(100,116,139,0.12)', color: '#64748b', label: st || '—' };
  }
}

export default function RepShopPreOrders() {
  const { routeId, shopId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const showToast = useToast();
  const shopCtx = location.state || {};
  const routeName = shopCtx.routeName || 'Route';
  const routeRegion = shopCtx.routeRegion || '';

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    salesReferenceApi
      .list({ shopId, limit: 100 })
      .then((r) => setRows(r.data?.sales_references || []))
      .catch((e) => showToast(e.response?.data?.message || 'Failed to load pre-orders', 'error'))
      .finally(() => setLoading(false));
  }, [shopId, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const sorted = useMemo(
    () => [...rows].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
    [rows]
  );

  return (
    <div className="rep-wiz-page">
      <div className="rep-wiz-header">
        <div className="rep-wiz-header-row">
          <button
            type="button"
            className="rep-wiz-back"
            onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}
          >
            ← {shopCtx.shopName || 'Shop'}
          </button>
          <span className="rep-wiz-title">My pre-orders</span>
          <div style={{ width: 36 }} />
        </div>
        <div className="rep-wiz-shop-label" style={{ marginTop: 4 }}>
          {routeName}
          {routeRegion ? ` · ${routeRegion}` : ''}
        </div>
      </div>

      <div className="rep-wiz-content" style={{ paddingTop: 12 }}>
        {loading && <div className="rep-list-empty">Loading…</div>}
        {!loading && sorted.length === 0 && (
          <div className="rep-list-empty">No pre-sales orders for this shop yet. Use Take order on the shop screen.</div>
        )}
        {!loading &&
          sorted.map((ref) => {
            const st = statusStyle(ref.status);
            const num = ref.preorder_number || `PR-${ref.id}`;
            return (
              <Link
                key={ref.id}
                to={`/rep/routes/${routeId}/shops/${shopId}/preorder/${ref.id}`}
                state={shopCtx}
                style={{
                  display: 'block',
                  marginBottom: 10,
                  padding: '14px 16px',
                  borderRadius: 14,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-elevated)',
                  textDecoration: 'none',
                  color: 'inherit',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-primary)' }}>{num}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 4 }}>
                      {ref.line_count != null ? `${ref.line_count} items` : '—'}
                      {ref.delivery_date ? ` · Delivery ${fmtDate(ref.delivery_date)}` : ''}
                    </div>
                  </div>
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: 0.06,
                      padding: '4px 10px',
                      borderRadius: 20,
                      background: st.bg,
                      color: st.color,
                    }}
                  >
                    {st.label}
                  </span>
                </div>
              </Link>
            );
          })}
        <div style={{ height: 80 }} />
      </div>

      <RepBottomNav active="routes" />
    </div>
  );
}
