import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { listShopsByRoute } from '../offline/repositories/shops.repo';
import { getQueuedShopStatusByRoute, isTempShopId } from '../offline/repositories/tempShop.repo';
import { repDb, QUEUE_STATUS } from '../offline/db';
import { useToast } from '../components/Toast';
import RepBottomNav from '../components/RepBottomNav';
import OfflineEmptyState from '../components/OfflineEmptyState';
import { isOfflineError } from '../offline/offlineErrors';
import { subscribeSyncState } from '../offline/syncWorker';

export default function RepRouteShops() {
  const { routeId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const showToast = useToast();

  const [shops, setShops] = useState([]);
  const [cachedRouteName, setCachedRouteName] = useState('');
  const [cachedRouteRegion, setCachedRouteRegion] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [offlineFailed, setOfflineFailed] = useState(false);
  const [queuedStatus, setQueuedStatus] = useState(new Map());

  const routeName   = location.state?.routeName   || cachedRouteName || 'Route';
  const routeRegion = location.state?.routeRegion || cachedRouteRegion || '';

  useEffect(() => {
    if (location.state?.routeName) return;
    const rid = Number.parseInt(String(routeId), 10);
    if (!Number.isFinite(rid)) return;
    repDb.routes.get(rid).then((route) => {
      if (route?.name) setCachedRouteName(route.name);
      if (route?.region) setCachedRouteRegion(route.region);
    }).catch(() => {});
  }, [routeId, location.state?.routeName]);

  const loadShops = () => {
    listShopsByRoute(routeId)
      .then(({ shops: list }) => {
        setShops(list);
        setLoading(false);
      })
      .catch((err) => {
        setOfflineFailed(isOfflineError(err));
        setLoading(false);
      });
    getQueuedShopStatusByRoute(routeId)
      .then(setQueuedStatus)
      .catch(() => {});
  };

  useEffect(() => {
    loadShops();
  }, [routeId]);

  useEffect(() => {
    return subscribeSyncState(() => {
      loadShops();
    });
  }, [routeId]);

  useEffect(() => {
    const queuedShopName = location.state?.queuedShopName;
    if (!queuedShopName) return;
    showToast(`${queuedShopName} saved offline — will sync when online`, 'success');
  }, [location.state?.queuedShopName, showToast]);

  const filtered = shops.filter(s =>
    `${s.name} ${s.address || ''} ${s.owner_name || ''}`.toLowerCase().includes(search.toLowerCase())
  );

  function handleScan() {
    showToast('QR scanning is available on the mobile app', 'info');
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-base)', paddingBottom: 84 }}>

      {/* ── Header ── */}
      <div style={{
        background: 'linear-gradient(135deg, #0f2744 0%, #1a3a6b 60%, #1e4d8c 100%)',
        padding: '10px 14px 12px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <button onClick={() => navigate('/rep/routes')} style={{
            background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff',
            borderRadius: 7, padding: '4px 10px', fontSize: 11, fontWeight: 600,
            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5,
          }}>
            ← Routes
          </button>
          <div style={{
            background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.18)',
            borderRadius: 8, padding: '4px 10px', textAlign: 'center',
          }}>
            <span style={{ color: '#f5a623', fontSize: 16, fontWeight: 800 }}>{loading ? '—' : shops.length}</span>
            <span style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, textTransform: 'uppercase', letterSpacing: 1, marginLeft: 4 }}>shops</span>
          </div>
        </div>

        <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 2 }}>
          Field Sales · Route
        </div>
        <div style={{ color: '#fff', fontSize: 17, fontWeight: 800, lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {routeName}
        </div>
        {routeRegion && (
          <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11, marginTop: 2 }}>{routeRegion}</div>
        )}

        {/* Action bar */}
        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
          <button onClick={handleScan} style={{
            flex: 1, background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.18)',
            color: '#fff', borderRadius: 8, padding: '7px 10px', fontSize: 11, fontWeight: 600,
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          }}>
            <QrIcon /> Scan Outlet
          </button>
          <Link
            to={`/rep/routes/${routeId}/shops/new`}
            state={{ routeName, routeRegion }}
            style={{
              flex: 1, background: '#f5a623', border: 'none',
              color: '#0f2744', borderRadius: 8, padding: '7px 10px', fontSize: 11, fontWeight: 700,
              cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              textDecoration: 'none',
            }}
          >
            <PlusIcon /> New Shop
          </Link>
        </div>
      </div>

      {/* ── Search ── */}
      <div style={{ padding: '8px 12px 0' }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8,
          background: 'var(--bg-elevated)', border: '1px solid var(--border)',
          borderRadius: 9, padding: '7px 12px',
        }}>
          <SearchIcon />
          <input
            type="text"
            placeholder="Search shops, owner, address…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{
              flex: 1, background: 'transparent', border: 'none', outline: 'none',
              fontSize: 13, color: 'var(--text-1)',
            }}
          />
          {search && (
            <button onClick={() => setSearch('')} style={{
              background: 'none', border: 'none', cursor: 'pointer',
              color: 'var(--text-3)', padding: 0, fontSize: 15, lineHeight: 1,
            }}>✕</button>
          )}
        </div>
      </div>

      {/* ── Shop list ── */}
      <div style={{ padding: '6px 12px 0' }}>
        {loading && (
          <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)', fontSize: 13 }}>
            Loading shops…
          </div>
        )}
        {!loading && offlineFailed && shops.length === 0 && (
          <OfflineEmptyState />
        )}
        {!loading && !offlineFailed && filtered.length === 0 && (
          <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
            <div style={{ fontSize: 30, marginBottom: 8 }}>🏪</div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>No shops found</div>
            {search && <div style={{ fontSize: 11, marginTop: 3 }}>Try a different search</div>}
          </div>
        )}

        {!loading && filtered.map((shop, idx) => {
          const metaParts = [
            shop.owner_name,
            shop.address,
            shop.next_visit_date
              ? new Date(shop.next_visit_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: 'Asia/Colombo' })
              : null,
          ].filter(Boolean);

          const queueState = queuedStatus.get(String(shop.id))
            || (shop._queuedOffline || isTempShopId(shop.id) ? (shop._queueStatus || QUEUE_STATUS.pending) : null);
          const queueBadge = queueState === QUEUE_STATUS.failed
            ? { label: 'Sync failed', color: '#dc2626', bg: '#fef2f2' }
            : queueState && queueState !== QUEUE_STATUS.synced
              ? { label: 'Pending sync', color: '#b45309', bg: '#fffbeb' }
              : null;

          return (
            <Link
              key={shop.id}
              to={`/rep/routes/${routeId}/shops/${shop.id}`}
              className="rep-shop-card"
              state={{ shopName: shop.name, routeName, routeRegion, routeId }}
            >
              <div className="rep-shop-card-left">
                <div style={{
                  width: 24, height: 24, borderRadius: 7,
                  background: 'rgba(30,77,140,0.10)',
                  border: '1.5px solid rgba(30,77,140,0.18)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0, fontWeight: 800, fontSize: 11, color: '#1e4d8c',
                }}>
                  {idx + 1}
                </div>
                <div className="rep-shop-info">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0, flexWrap: 'wrap' }}>
                    <div className="rep-shop-name" style={{ flex: 1, minWidth: 0 }}>{shop.name}</div>
                    {shop.shop_number && (
                      <span style={{ fontSize: 12, fontWeight: 800, color: '#1e4d8c', background: 'rgba(30,77,140,0.08)', border: '1px solid rgba(30,77,140,0.18)', borderRadius: 4, padding: '1px 5px', fontFamily: 'monospace', flexShrink: 0 }}>
                        #{shop.shop_number}
                      </span>
                    )}
                    {queueBadge && (
                      <span
                        style={{
                          flexShrink: 0,
                          fontSize: 9,
                          fontWeight: 700,
                          color: queueBadge.color,
                          background: queueBadge.bg,
                          padding: '2px 6px',
                          borderRadius: 6,
                          textTransform: 'uppercase',
                          letterSpacing: 0.3,
                        }}
                      >
                        {queueBadge.label}
                      </span>
                    )}
                    {shop.category_name && (
                      <span className="rep-shop-tag rep-shop-tag--cat" style={{ flexShrink: 0 }}>{shop.category_name}</span>
                    )}
                  </div>
                  {metaParts.length > 0 && (
                    <div className="rep-shop-meta">{metaParts.join(' · ')}</div>
                  )}
                </div>
              </div>
              <div className="rep-shop-card-right">
                {shop.address && (
                  <a
                    href={`https://www.google.com/maps/search/${encodeURIComponent(shop.address)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rep-maps-btn"
                    onClick={e => e.stopPropagation()}
                    title="Open in Maps"
                  >
                    <MapPinIcon />
                  </a>
                )}
                <ChevronIcon />
              </div>
            </Link>
          );
        })}

        {!loading && shops.length > 0 && (
          <div style={{ textAlign: 'center', padding: '4px 0 6px', fontSize: 11, color: 'var(--text-3)' }}>
            {filtered.length} shop{filtered.length !== 1 ? 's' : ''}
          </div>
        )}
      </div>

      <RepBottomNav active="routes" />
    </div>
  );
}

function PlusIcon()   { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>; }
function QrIcon()     { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="3" height="3"/></svg>; }
function SearchIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>; }
function MapPinIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>; }
function ChevronIcon(){ return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>; }
