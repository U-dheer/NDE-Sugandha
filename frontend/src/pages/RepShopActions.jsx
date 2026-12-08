import { useEffect, useState, useRef } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { getShopDetail } from '../offline/repositories/shops.repo';
import { recordLostCall } from '../offline/repositories/lostCall.repo';
import { repDb } from '../offline/db';
import { shopApi, repApi } from '../services/day7';
import { salesReferenceApi } from '../services/day8';
import { repShopReturnsApi } from '../services/day9';
import { useToast } from '../components/Toast';
import api from '../services/api';
import RepBottomNav from '../components/RepBottomNav';
import OfflineEmptyState from '../components/OfflineEmptyState';
import { isOfflineError, OFFLINE_ACTION_MSG } from '../offline/offlineErrors';
import { useOffline } from '../context/OfflineContext';
import { getCurrentPosition, watchPosition, haversineMeters, isWithinGeofence, mapsLink, DEFAULT_GEOFENCE_RADIUS } from '../utils/geo';
import ShopGeofenceMap from '../components/ShopGeofenceMap';

function fmtTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtDistance(m) {
  if (m == null) return '';
  return m < 1000 ? ` · ${m} m from shop` : ` · ${(m / 1000).toFixed(1)} km from shop`;
}

function fmtMoney(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return 'Rs. ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function ShopPhoneLink({ phone, style, className }) {
  if (!phone?.trim()) return null;
  const tel = phone.trim();
  return (
    <a
      href={`tel:${tel.replace(/\s/g, '')}`}
      className={className}
      style={{
        color: '#f5a623',
        fontFamily: 'monospace',
        fontWeight: 700,
        fontSize: 15,
        textDecoration: 'none',
        letterSpacing: 0.3,
        flexShrink: 0,
        ...style,
      }}
    >
      {tel}
    </a>
  );
}

function resolveShopPhone(shop) {
  return String(shop?.phone || shop?.whatsapp_number || '').trim();
}

export default function RepShopActions() {
  const { routeId, shopId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const showToast = useToast();
  const { isOnline } = useOffline();

  const [cachedRouteName, setCachedRouteName] = useState('');
  const [cachedRouteRegion, setCachedRouteRegion] = useState('');
  const [shop,     setShop]     = useState(null);
  const [credit,   setCredit]   = useState(null);
  const [summary,  setSummary]  = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [loading,  setLoading]  = useState(true);
  const [offlineFailed, setOfflineFailed] = useState(false);
  const [modal,    setModal]    = useState(null);
  const [lostNote, setLostNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [remindPreorder, setRemindPreorder] = useState(false);
  const [remindReturn, setRemindReturn] = useState(false);
  const [shopMessages, setShopMessages] = useState([]);

  // GPS visit check-in / check-out
  const [visit, setVisit] = useState(null);
  const [visitHistory, setVisitHistory] = useState([]);
  const [visitLoading, setVisitLoading] = useState(false);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [geoMsg, setGeoMsg] = useState('');

  // Live geofence tracking
  const [tracking, setTracking] = useState(false);
  const [repPos, setRepPos] = useState(null);
  const [arrived, setArrived] = useState(false);
  const stopWatchRef = useRef(null);
  const GEOFENCE = shop?.geofence_radius_m || DEFAULT_GEOFENCE_RADIUS;

  const routeName   = location.state?.routeName   || cachedRouteName || 'Route';
  const routeRegion = location.state?.routeRegion || cachedRouteRegion || '';

  useEffect(() => {
    if (location.state?.routeName || !routeId) return;
    const rid = Number.parseInt(String(routeId), 10);
    if (!Number.isFinite(rid)) return;
    repDb.routes.get(rid).then((route) => {
      if (route?.name) setCachedRouteName(route.name);
      if (route?.region) setCachedRouteRegion(route.region);
    }).catch(() => {});
  }, [routeId, location.state?.routeName]);

  useEffect(() => {
    if (!isOnline) return undefined;
    shopApi.getMessages(shopId)
      .then(r => setShopMessages(r.data?.messages ?? []))
      .catch(() => {});
    return undefined;
  }, [shopId, isOnline]);

  // Load current + recent GPS visits for this shop
  useEffect(() => {
    if (!isOnline || !shopId) return undefined;
    let cancelled = false;
    setVisitLoading(true);
    repApi.listVisits({ shopId })
      .then(r => {
        if (cancelled) return;
        const visits = r.data?.visits ?? [];
        setVisit(visits.find(v => !v.check_out_at) || visits[0] || null);
        setVisitHistory(visits.slice(0, 8));
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setVisitLoading(false); });
    return () => { cancelled = true; };
  }, [shopId, isOnline]);

  async function refreshVisit() {
    try {
      const r = await repApi.listVisits({ shopId });
      const visits = r.data?.visits ?? [];
      setVisit(visits.find(v => !v.check_out_at) || visits[0] || null);
      setVisitHistory(visits.slice(0, 8));
    } catch { /* ignore */ }
  }

  async function captureAndSubmit(submitFn, successMsg) {
    if (!isOnline) { showToast(OFFLINE_ACTION_MSG, 'warning'); return; }
    setGpsBusy(true);
    setGeoMsg('');
    try {
      const pos = await getCurrentPosition();
      const payload = {
        lat: pos.lat,
        lng: pos.lng,
        accuracy: pos.accuracy != null ? Math.round(pos.accuracy) : undefined,
      };
      const shopLoc = { lat: shop?.latitude, lng: shop?.longitude };
      if (shopLoc.lat != null) {
        payload.withinGeofence = isWithinGeofence(shopLoc, pos, GEOFENCE);
        payload.geofenceRadius = GEOFENCE;
      }
      const res = await submitFn(payload);
      showToast(successMsg, 'success');
      await refreshVisit();
    } catch (err) {
      const msg = err?.message || 'Could not get your location';
      setGeoMsg(msg);
      showToast(msg, 'error');
    } finally {
      setGpsBusy(false);
    }
  }

  function handleCheckIn() {
    captureAndSubmit((p) => repApi.checkIn(shopId, p), 'Checked in — location captured');
  }

  function handleCheckOut() {
    captureAndSubmit((p) => repApi.checkOut(shopId, p), 'Checked out — visit logged');
  }

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setOfflineFailed(false);
      try {
        const detail = await getShopDetail(shopId);
        if (cancelled) return;
        setShop(detail.shop);
        setCredit(detail.credit);
        if (!detail.shop) setOfflineFailed(true);

        if (isOnline) {
          const [invR, sumR] = await Promise.allSettled([
            api.get('/invoices', { params: { limit: 300 } }),
            api.get(`/shops/${shopId}/dashboard-summary`),
          ]);
          if (cancelled) return;
          if (invR.status === 'fulfilled') {
            const all = invR.value?.data?.invoices ?? [];
            setInvoices(all.filter((i) => String(i.shop_id) === String(shopId)));
          }
          if (sumR.status === 'fulfilled') {
            setSummary(sumR.value?.data?.summary ?? null);
          }
        }
      } catch (err) {
        if (cancelled) return;
        if (isOfflineError(err)) setOfflineFailed(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [shopId, isOnline]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      salesReferenceApi.list({ shopId, limit: 100 }).catch(() => ({ data: { sales_references: [] } })),
      repShopReturnsApi.list({ shopId, limit: 100, status: 'pending' }).catch(() => ({ data: { returns: [] } })),
    ]).then(([srRes, retRes]) => {
      if (cancelled) return;
      const refs = srRes.data?.sales_references || [];
      setRemindPreorder(refs.some((r) => r.status === 'draft' || r.status === 'open'));
      const returns = retRes.data?.returns || [];
      setRemindReturn(returns.length > 0);
    });
    return () => {
      cancelled = true;
    };
  }, [shopId]);

  function startTracking() {
    if (!isOnline) { showToast(OFFLINE_ACTION_MSG, 'warning'); return; }
    setGeoMsg('');
    setTracking(true);
    stopWatchRef.current = watchPosition(
      (pos) => {
        setRepPos(pos);
        const shopLoc = { lat: shop?.latitude, lng: shop?.longitude };
        if (shopLoc.lat == null || shopLoc.lng == null) return;
        const within = isWithinGeofence(shopLoc, pos, GEOFENCE);
        if (within && !arrived) {
          setArrived(true);
          // Auto check-in the moment the rep enters the shop geofence.
          if (!visit || visit.check_out_at) {
            repApi.checkIn(shopId, {
              lat: pos.lat,
              lng: pos.lng,
              accuracy: pos.accuracy != null ? Math.round(pos.accuracy) : undefined,
              withinGeofence: true,
              geofenceRadius: GEOFENCE,
            })
              .then(() => refreshVisit())
              .catch(() => {});
          }
          showToast('Arrived at the shop — visit logged', 'success');
        }
      },
      (err) => {
        setGeoMsg(err?.message || 'Could not track location');
        showToast(err?.message || 'Could not track location', 'error');
        setTracking(false);
      }
    );
  }

  function stopTracking() {
    if (stopWatchRef.current) stopWatchRef.current();
    stopWatchRef.current = null;
    setTracking(false);
  }

  // Reset live-tracking state when switching shops; clean up the watch on unmount.
  useEffect(() => {
    setRepPos(null);
    setArrived(false);
    setTracking(false);
    return () => { if (stopWatchRef.current) stopWatchRef.current(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopId]);

  function getShopCtx() {
    return {
      shopName: shop?.name,
      shopAddress: shop?.address,
      shopWhatsApp: shop?.whatsapp_number || null,
      routeName,
      routeRegion,
      discountPercent: shop?.default_discount_percent ?? 0,
      creditLimit: credit?.credit_limit ?? shop?.category_credit_limit ?? 0,
      outstandingBalance: credit?.outstanding_balance ?? 0,
      availableCredit: credit?.available_credit ?? 0,
      customerId: shop?.customer_id,
      maxDiscountPercent: shop?.max_discount_percent ?? null,
    };
  }

  function handleAction(key) {
    if (!isOnline && key !== 'lostcall' && key !== 'presales' && key !== 'return' && key !== 'invoice' && key !== 'collect') {
      showToast(OFFLINE_ACTION_MSG, 'warning');
      return;
    }
    const shopCtx = getShopCtx();
    switch (key) {
      case 'presales':
        navigate(`/rep/routes/${routeId}/shops/${shopId}/presales-hub`, { state: shopCtx });
        break;
      case 'return':
        navigate(`/rep/routes/${routeId}/shops/${shopId}/returns-hub`, { state: shopCtx });
        break;
      case 'invoice':
        navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice`, { state: shopCtx });
        break;
      case 'collect':
        navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice/payment`, {
          state: { ...shopCtx, receiptsOnly: true },
        });
        break;
      case 'prevtxn':
      case 'oldtxn':
        setModal('prevtxn');
        break;
      case 'lostcall':
        setModal('lostcall');
        break;
      case 'asset':
        setModal('asset');
        break;
      case 'upload':
        setModal('upload');
        break;
      default:
        break;
    }
  }

  async function submitLostCall() {
    setSubmitting(true);
    try {
      const result = await recordLostCall(shopId, lostNote.trim() || null);
      setModal(null);
      setLostNote('');
      showToast(
        result.mode === 'queued'
          ? 'Lost call saved — will sync when back online'
          : 'Lost call recorded successfully',
        'success'
      );
    } catch {
      showToast('Failed to record lost call', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  const outstanding     = invoices.filter(i => i.status === 'open' || i.status === 'partial');
  const totalOutstanding = outstanding.reduce((s, i) => s + Number(i.balance_due || 0), 0);
  const availCredit     = credit?.available_credit ?? (Number(shop?.category_credit_limit ?? 0) - totalOutstanding);
  const creditLimit     = credit?.credit_limit ?? Number(shop?.category_credit_limit ?? 0);
  const aclPct          = creditLimit > 0 ? Math.round((availCredit / creditLimit) * 100) : 0;
  const shopPhone       = resolveShopPhone(shop);

  return (
    <div className="rep-shop-actions-root">

      {/* ── Header ── */}
      <div style={{
        background: 'linear-gradient(135deg, #0f2744 0%, #1a3a6b 60%, #1e4d8c 100%)',
        padding: '20px 20px 20px',
      }}>
        <button
          onClick={() => navigate(`/rep/routes/${routeId}`, { state: { routeName, routeRegion } })}
          style={{
            background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff',
            borderRadius: 8, padding: '6px 14px', fontSize: 12, fontWeight: 600,
            cursor: 'pointer', marginBottom: 16,
            display: 'inline-flex', alignItems: 'center', gap: 6, letterSpacing: 0.3,
          }}
        >
          ← {routeName}
        </button>

        <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', marginBottom: 6 }}>
          Field Sales · Shop Visit
        </div>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ color: '#fff', fontSize: 20, fontWeight: 800, lineHeight: 1.2, minWidth: 0 }}>
            {loading ? '…' : (shop?.name || '—')}
          </div>
          {!loading && shopPhone && (
            <ShopPhoneLink phone={shopPhone} style={{ marginTop: 2 }} />
          )}
        </div>
        {shop?.route_name && (
          <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 4 }}>
            {shop.route_name}{routeRegion ? ` · ${routeRegion}` : ''}
          </div>
        )}
        {!loading && shop && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <PhoneIcon style={{ color: 'rgba(255,255,255,0.45)' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.45)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              Telephone
            </span>
            {shopPhone
              ? <ShopPhoneLink phone={shopPhone} style={{ fontSize: 14 }} />
              : <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.35)', fontStyle: 'italic' }}>Not on file</span>}
          </div>
        )}
        {!loading && summary?.billing_month_total != null && (
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            background: 'rgba(245,166,35,0.15)', border: '1px solid rgba(245,166,35,0.35)',
            borderRadius: 8, padding: '4px 10px', marginTop: 8,
          }}>
            <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.55)', fontWeight: 600 }}>
              {summary.billing_month_label}
            </span>
            <span style={{ fontSize: 13, fontWeight: 800, color: '#f5a623' }}>
              Rs {Number(summary.billing_month_total).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
            </span>
          </div>
        )}
      </div>

      <div style={{ padding: '16px 16px 0' }}>

      {!loading && offlineFailed && !shop && (
        <OfflineEmptyState />
      )}

      {/* Shop messages / reminders banner */}
      {shopMessages.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          {shopMessages.map(msg => (
            <div key={msg.id} style={{
              display: 'flex', alignItems: 'flex-start', gap: 10,
              background: 'linear-gradient(135deg, #fffbeb 0%, #fef3c7 100%)',
              border: '1.5px solid #f59e0b',
              borderLeft: '4px solid #d97706',
              borderRadius: 10, padding: '10px 14px', marginBottom: 8,
            }}>
              <span style={{ fontSize: 18, lineHeight: 1 }}>📢</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#92400e', marginBottom: 2 }}>Reminder</div>
                <div style={{ fontSize: 13, color: '#78350f', lineHeight: 1.45 }}>{msg.message}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Shop info card */}
      {!loading && shop && (
        <div className="rep-shop-info-card">
          {/* Row 1 */}
          <div className="rep-shop-info-row">
            <div className="rep-shop-info-col">
              <span>Category</span>
              <strong>{shop.category_name || '—'}</strong>
            </div>
            <div className="rep-shop-info-col">
              <span>Telephone</span>
              <strong>
                {shopPhone
                  ? <a href={`tel:${shopPhone.replace(/\s/g, '')}`} style={{ color: 'var(--accent)', textDecoration: 'none', fontFamily: 'monospace' }}>{shopPhone}</a>
                  : <span style={{ color: 'var(--text-3)', fontWeight: 500 }}>Not on file</span>}
              </strong>
            </div>
            <div className="rep-shop-info-col">
              <span>Credit Limit</span>
              <strong>{fmtMoney(creditLimit)}</strong>
            </div>
          </div>

          {/* Row 2 — discount + balances */}
          <div className="rep-shop-info-row">
            <div className="rep-shop-info-col">
              <span>Discount</span>
              <strong>{shop.default_discount_percent ?? 0}%</strong>
            </div>
            <div className="rep-shop-info-col">
              <span>Outstanding</span>
              <strong className={totalOutstanding > 0 ? 'text-danger' : 'text-success'}>
                {fmtMoney(credit?.outstanding_balance ?? totalOutstanding)}
              </strong>
            </div>
            <div className="rep-shop-info-col">
              <span>ACL</span>
              <strong className={availCredit < 0 ? 'text-danger' : ''}>{fmtMoney(availCredit)}</strong>
            </div>
          </div>

          {/* Row 3 — ACL % + dashboard summary */}
          <div className="rep-shop-info-row">
            <div className="rep-shop-info-col">
              <span>ACL %</span>
              <strong className={aclPct < 20 ? 'text-danger' : aclPct < 40 ? 'text-warning' : 'text-success'}>
                {aclPct}%
              </strong>
            </div>
            <div className="rep-shop-info-col">
              <span>Open Invoices</span>
              <strong>{outstanding.length}</strong>
            </div>
            <div className="rep-shop-info-col">
              <span>Overdue</span>
              <strong className={summary?.overdue_count > 0 ? 'text-danger' : ''}>
                {summary ? `${summary.overdue_count} (${fmtMoney(summary.overdue_amount)})` : outstanding.filter(i => i.status === 'open').length}
              </strong>
            </div>
            <div className="rep-shop-info-col">
              <span>Last Visit</span>
              <strong>{summary?.days_since_last_visit != null ? `${summary.days_since_last_visit}d ago` : (shop.next_visit_date || '—')}</strong>
            </div>
          </div>

          {/* Row 4 — cheques + next visit */}
          {(summary?.pending_cheques_count > 0 || shop.next_visit_date) && (
            <div className="rep-shop-info-row">
              {summary?.pending_cheques_count > 0 && (
                <div className="rep-shop-info-col" style={{ gridColumn: 'span 2' }}>
                  <span>Pending Cheques</span>
                  <strong>{fmtMoney(summary.pending_cheques_amount)} ({summary.pending_cheques_count})</strong>
                </div>
              )}
              <div className="rep-shop-info-col">
                <span>Next Visit</span>
                <strong>{shop.next_visit_date || '—'}</strong>
              </div>
            </div>
          )}

          {shop.address && (
            <div className="rep-shop-info-address">
              <MapPinIcon /> {shop.address}
              <a href={`https://www.google.com/maps/search/${encodeURIComponent(shop.address)}`} target="_blank" rel="noreferrer" className="rep-maps-link">
                Open Maps
              </a>
            </div>
          )}
        </div>
      )}

      {/* GPS visit check-in / check-out */}
      {!loading && shop && (
        <section className="rep-shop-actions-section" aria-labelledby="rep-shop-sec-visit-att" style={{ marginTop: 16 }}>
          <div className="rep-shop-actions-section__head" id="rep-shop-sec-visit-att">
            <h3>Visit attendance</h3>
            <p>GPS-verified check-in / check-out builds visit accountability.</p>
          </div>

          {/* Live geofence tracking + map */}
          <div style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>Live geofence tracking</div>
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  {shop?.latitude != null
                    ? `Geofence ${GEOFENCE} m around the shop`
                    : 'Set shop coordinates to enable geofence verification'}
                </div>
              </div>
              <button type="button" onClick={tracking ? stopTracking : startTracking} disabled={!isOnline}
                style={{
                  background: tracking ? '#dc2626' : '#1e4d8c', color: '#fff', border: 'none',
                  borderRadius: 8, padding: '9px 16px', fontWeight: 700, fontSize: 13, whiteSpace: 'nowrap',
                  cursor: isOnline ? 'pointer' : 'not-allowed', opacity: isOnline ? 1 : 0.5,
                }}>
                {tracking ? '■ Stop tracking' : '▶ Start tracking'}
              </button>
            </div>

            {shop?.latitude != null && (
              <ShopGeofenceMap
                shopLat={shop.latitude}
                shopLng={shop.longitude}
                radius={GEOFENCE}
                repPos={repPos}
                arrived={arrived}
              />
            )}

            {repPos && (
              <div style={{
                display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8, fontSize: 12,
              }}>
                <span style={{
                  padding: '4px 10px', borderRadius: 999, fontWeight: 700,
                  background: arrived ? '#dcfce7' : '#fef3c7', color: arrived ? '#166534' : '#92400e',
                }}>
                  {arrived ? '✅ Arrived at shop' : '🚶 En route to shop'}
                </span>
                {shop?.latitude != null && (() => {
                  const d = haversineMeters({ lat: shop.latitude, lng: shop.longitude }, repPos);
                  return d != null ? (
                    <span style={{ padding: '4px 10px', borderRadius: 999, background: '#eef2f7', color: '#334155', fontWeight: 600 }}>
                      {d < 1000 ? `${d} m to shop` : `${(d / 1000).toFixed(1)} km to shop`}
                    </span>
                  ) : null;
                })()}
                {repPos.accuracy != null && (
                  <span style={{ padding: '4px 10px', borderRadius: 999, background: '#eef2f7', color: '#334155' }}>
                    GPS ±{Math.round(repPos.accuracy)} m
                  </span>
                )}
              </div>
            )}
          </div>

          <div style={{
            background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 14,
          }}>
            {gpsBusy && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#1e4d8c', fontWeight: 600, fontSize: 13 }}>
                <span className="rep-spinner" /> Locating you with GPS…
              </div>
            )}

            {!gpsBusy && !visit && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Not checked in yet</div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>Confirm you're at the shop to start the visit.</div>
                </div>
                <button type="button" onClick={handleCheckIn} disabled={!isOnline}
                  style={{ background: '#16a34a', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 16px', fontWeight: 700, fontSize: 13, cursor: isOnline ? 'pointer' : 'not-allowed', opacity: isOnline ? 1 : 0.5, whiteSpace: 'nowrap' }}>
                  📍 Check In
                </button>
              </div>
            )}

            {!gpsBusy && visit && !visit.check_out_at && (() => {
              const dist = haversineMeters(
                { lat: shop.latitude, lng: shop.longitude },
                { lat: visit.check_in_lat, lng: visit.check_in_lng }
              );
              return (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, color: '#16a34a' }}>✅ Checked in</div>
                    <div style={{ fontSize: 12, color: '#64748b' }}>
                      {fmtTime(visit.check_in_at)}
                      {visit.check_in_lat != null && (
                        <> · <a href={mapsLink(visit.check_in_lat, visit.check_in_lng)} target="_blank" rel="noreferrer" style={{ color: '#1e4d8c' }}>view pin</a></>
                      )}
                      {fmtDistance(dist)}
                    </div>
                  </div>
                  <button type="button" onClick={handleCheckOut} disabled={!isOnline}
                    style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 16px', fontWeight: 700, fontSize: 13, cursor: isOnline ? 'pointer' : 'not-allowed', opacity: isOnline ? 1 : 0.5, whiteSpace: 'nowrap' }}>
                    Check Out
                  </button>
                </div>
              );
            })()}

            {!gpsBusy && visit && visit.check_out_at && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>🏁 Visit complete</div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    In {fmtTime(visit.check_in_at)} → Out {fmtTime(visit.check_out_at)}
                    {visit.duration_minutes != null ? ` · ${Math.round(visit.duration_minutes)} min` : ''}
                  </div>
                </div>
                <button type="button" onClick={handleCheckIn} disabled={!isOnline}
                  style={{ background: '#16a34a', color: '#fff', border: 'none', borderRadius: 8, padding: '9px 16px', fontWeight: 700, fontSize: 13, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                  📍 New Visit
                </button>
              </div>
            )}

            {geoMsg && <div style={{ marginTop: 10, fontSize: 12, color: '#dc2626' }}>{geoMsg}</div>}
            {!isOnline && (
              <div style={{ marginTop: 10, fontSize: 12, color: '#64748b' }}>
                You're offline — check-in requires GPS and a connection.
              </div>
            )}
          </div>

          {visitHistory.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Recent visits
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {visitHistory.map(v => (
                  <div key={v.id} style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    background: '#fff', border: '1px solid #eef2f7', borderRadius: 10, padding: '8px 12px',
                  }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{fmtDate(v.check_in_at)}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>
                        {fmtTime(v.check_in_at)} → {v.check_out_at ? fmtTime(v.check_out_at) : 'open'}
                        {v.duration_minutes != null ? ` · ${Math.round(v.duration_minutes)} min` : ''}
                      </div>
                    </div>
                    {v.check_in_lat != null && (
                      <a href={mapsLink(v.check_in_lat, v.check_in_lng)} target="_blank" rel="noreferrer"
                        style={{ fontSize: 18, textDecoration: 'none' }} title="Open check-in location">📍</a>
                    )}
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 8 }}>
                <Link to="/rep/visits" style={{ fontSize: 12, color: '#1e4d8c', fontWeight: 600, textDecoration: 'none' }}>
                  View all my visits →
                </Link>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Actions grouped into sub-areas (inside this page, below shop summary) */}
      <section className="rep-shop-actions-section" aria-labelledby="rep-shop-sec-sales">
        <div className="rep-shop-actions-section__head" id="rep-shop-sec-sales">
          <h3>Sales &amp; billing</h3>
          <p>Pre-orders, new invoices, returns, and payment collection for this shop.</p>
        </div>
        <div className="rep-actions-grid rep-actions-grid--shop">
          <button type="button" className="rep-action-btn" style={{ '--action-color': '#00897B', position: 'relative' }} onClick={() => handleAction('presales')}>
            {remindPreorder && (
              <span className="rep-action-tile__remind" title="Draft or open pre-orders exist for this shop">
                <RemindBellIcon />
              </span>
            )}
            <div className="rep-action-icon-wrap"><ActionIcon name="presales" /></div>
            <div className="rep-action-label">Pre-sales</div>
            <div className="rep-action-sub">Take orders · manage pre-orders</div>
          </button>

          <button type="button" className="rep-action-btn" style={{ '--action-color': '#1565C0' }} onClick={() => handleAction('invoice')}>
            <div className="rep-action-icon-wrap"><ActionIcon name="invoice" /></div>
            <div className="rep-action-label">Sales invoice</div>
            <div className="rep-action-sub">New sale + payment flow</div>
          </button>

          <button type="button" className="rep-action-btn" style={{ '--action-color': '#C62828', position: 'relative' }} onClick={() => handleAction('return')}>
            {remindReturn && (
              <span className="rep-action-tile__remind" title="Shop returns are waiting for office review">
                <RemindBellIcon />
              </span>
            )}
            <div className="rep-action-icon-wrap"><ActionIcon name="return" /></div>
            <div className="rep-action-label">Returns</div>
            <div className="rep-action-sub">Shop return (MRP × tier)</div>
          </button>

          <button type="button" className="rep-action-btn" style={{ '--action-color': '#B45309' }} onClick={() => handleAction('collect')}>
            <div className="rep-action-icon-wrap"><ActionIcon name="collect" /></div>
            <div className="rep-action-label">Receipts</div>
            <div className="rep-action-sub">Cash or cheque on open invoices</div>
          </button>
        </div>
      </section>

      <section className="rep-shop-actions-section" aria-labelledby="rep-shop-sec-visit">
        <div className="rep-shop-actions-section__head" id="rep-shop-sec-visit">
          <h3>Visit &amp; documentation</h3>
          <p>On-site notes, assets, and visit photos for this shop.</p>
        </div>
        <div className="rep-actions-grid rep-actions-grid--shop">
          <button type="button" className="rep-action-btn" style={{ '--action-color': '#E65100' }} onClick={() => handleAction('asset')}>
            <div className="rep-action-icon-wrap"><ActionIcon name="asset" /></div>
            <div className="rep-action-label">Asset Eye</div>
            <div className="rep-action-sub">Track company assets</div>
          </button>

          <button type="button" className="rep-action-btn" style={{ '--action-color': '#6A1B9A' }} onClick={() => handleAction('lostcall')}>
            <div className="rep-action-icon-wrap"><ActionIcon name="lostcall" /></div>
            <div className="rep-action-label">Lost call</div>
            <div className="rep-action-sub">Mark lost call</div>
          </button>

          <button type="button" className="rep-action-btn" style={{ '--action-color': '#00695C' }} onClick={() => handleAction('upload')}>
            <div className="rep-action-icon-wrap"><ActionIcon name="upload" /></div>
            <div className="rep-action-label">Image upload</div>
            <div className="rep-action-sub">Visit photos</div>
          </button>
        </div>
      </section>

      <section className="rep-shop-actions-section" aria-labelledby="rep-shop-sec-history">
        <div className="rep-shop-actions-section__head" id="rep-shop-sec-history">
          <h3>History</h3>
          <p>Review past invoices and older activity for this shop.</p>
        </div>
        <div className="rep-actions-grid rep-actions-grid--shop">
          <button type="button" className="rep-action-btn" style={{ '--action-color': '#2E7D32' }} onClick={() => handleAction('prevtxn')}>
            <div className="rep-action-icon-wrap"><ActionIcon name="prevtxn" /></div>
            <div className="rep-action-label">Previous transactions</div>
            <div className="rep-action-sub">Invoices for this shop</div>
          </button>

          <button type="button" className="rep-action-btn" style={{ '--action-color': '#37474F' }} onClick={() => handleAction('oldtxn')}>
            <div className="rep-action-icon-wrap"><ActionIcon name="oldtxn" /></div>
            <div className="rep-action-label">Previous old transactions</div>
            <div className="rep-action-sub">Track past transactions</div>
          </button>
        </div>
      </section>

      <div style={{ height: 16 }} />
      {modal === 'prevtxn' && (
        <div className="rep-modal-overlay" onClick={() => setModal(null)}>
          <div className="rep-modal" onClick={e => e.stopPropagation()}>
            <div className="rep-modal-head">
              <h3>Previous Transactions</h3>
              <p>{shop?.name}</p>
              <button className="rep-modal-close" onClick={() => setModal(null)}><CloseIcon /></button>
            </div>
            {invoices.length === 0 ? (
              <div className="rep-list-empty">No invoices found for this shop.</div>
            ) : (
              <div className="rep-modal-list">
                {invoices.slice(0, 20).map(inv => (
                  <Link key={inv.id} to={`/invoices/${inv.id}`} className="rep-modal-list-item" onClick={() => setModal(null)}>
                    <div>
                      <div className="rep-modal-item-title">{inv.invoice_number}</div>
                      <div className="rep-modal-item-sub">{inv.invoice_date?.slice(0, 10)}</div>
                    </div>
                    <div className="rep-modal-item-right">
                      <span className={`badge badge-${inv.status === 'paid' ? 'success' : inv.status === 'cancelled' ? 'danger' : inv.status === 'partial' ? 'warning' : 'accent'}`}>{inv.status}</span>
                      <strong>Rs. {Number(inv.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Lost Call modal */}
      {modal === 'lostcall' && (
        <div className="rep-modal-overlay" onClick={() => setModal(null)}>
          <div className="rep-modal" onClick={e => e.stopPropagation()}>
            <div className="rep-modal-head">
              <h3>Mark Lost Call</h3>
              <p>Record visit with no sale — {shop?.name}</p>
              <button className="rep-modal-close" onClick={() => setModal(null)}><CloseIcon /></button>
            </div>
            <div className="rep-modal-body">
              <label className="rep-modal-label">Reason / Notes (optional)</label>
              <textarea className="rep-modal-textarea" placeholder="e.g. Shop closed, owner not available…" value={lostNote} onChange={e => setLostNote(e.target.value)} rows={3} />
              {!isOnline && (
                <p style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8, marginBottom: 0 }}>
                  You are offline — this will sync when you reconnect.
                </p>
              )}
              <div className="rep-modal-actions">
                <button className="rep-modal-btn rep-modal-btn--cancel" onClick={() => setModal(null)}>Cancel</button>
                <button className="rep-modal-btn rep-modal-btn--submit" onClick={submitLostCall} disabled={submitting}>
                  {submitting ? 'Recording…' : 'Record Lost Call'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Asset Eye modal */}
      {modal === 'asset' && (
        <div className="rep-modal-overlay" onClick={() => setModal(null)}>
          <div className="rep-modal" onClick={e => e.stopPropagation()}>
            <div className="rep-modal-head">
              <h3>Asset Eye</h3>
              <p>Track Company Assets — {shop?.name}</p>
              <button className="rep-modal-close" onClick={() => setModal(null)}><CloseIcon /></button>
            </div>
            <div className="rep-modal-body rep-modal-coming-soon">
              <AssetIcon />
              <h4>Asset Tracking</h4>
              <p>Company asset tracking will be available in the next update.</p>
              <button className="rep-modal-btn rep-modal-btn--cancel" onClick={() => setModal(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Image Upload modal */}
      {modal === 'upload' && (
        <div className="rep-modal-overlay" onClick={() => setModal(null)}>
          <div className="rep-modal" onClick={e => e.stopPropagation()}>
            <div className="rep-modal-head">
              <h3>Image Upload</h3>
              <p>Upload visit photos — {shop?.name}</p>
              <button className="rep-modal-close" onClick={() => setModal(null)}><CloseIcon /></button>
            </div>
            <div className="rep-modal-body rep-modal-coming-soon">
              <UploadIcon />
              <h4>Photo Upload</h4>
              <p>Visit photo uploads will be available in the next update.</p>
              <button className="rep-modal-btn rep-modal-btn--cancel" onClick={() => setModal(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
      </div>{/* end content padding div */}

      <RepBottomNav active="routes" />
    </div>
  );
}

function ActionIcon({ name }) {
  const icons = {
    presales: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>,
    invoice:  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>,
    return:   <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.51"/></svg>,
    asset:    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>,
    lostcall: <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07C9.44 17.16 8.7 16.49 8 15.82"/><path d="M1 1l22 22"/></svg>,
    prevtxn:  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
    oldtxn:   <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/></svg>,
    upload:   <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>,
    collect:  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>,
  };
  return icons[name] || null;
}

function AssetIcon()  { return <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: '#E65100', marginBottom: 8 }}><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>; }
function UploadIcon() { return <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: '#00695C', marginBottom: 8 }}><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>; }
function BackIcon()   { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function CloseIcon()  { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>; }
function MapPinIcon() { return <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>; }
function PhoneIcon({ style }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={style}>
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>
    </svg>
  );
}

function RemindBellIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}
