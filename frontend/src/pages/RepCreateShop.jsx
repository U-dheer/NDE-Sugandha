import { useEffect, useState } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import RepBottomNav from '../components/RepBottomNav';
import { useOffline } from '../context/OfflineContext';
import { isAppOffline } from '../offline/connectivity';
import { repDb } from '../offline/db';
import { submitRepShopCreate } from '../offline/repositories/repShop.repo';
import {
  listCachedCustomerCategories,
  syncCustomerCategoriesFromApi,
} from '../offline/repositories/customerCategories.repo';

export default function RepCreateShop() {
  const { routeId } = useParams();
  const navigate    = useNavigate();
  const location    = useLocation();
  const routeName   = location.state?.routeName   || 'Route';
  const routeRegion = location.state?.routeRegion || '';
  const { isOnline } = useOffline();

  const [categories, setCategories] = useState([]);
  const [catLoading, setCatLoading] = useState(true);
  const [saving,     setSaving]     = useState(false);
  const [error,      setError]      = useState('');

  const [form, setForm] = useState({
    name: '', ownerName: '', phone: '', whatsappNumber: '', email: '', address: '', categoryId: '',
  });

  const [gpsLocation, setGpsLocation] = useState(null);  // { latitude, longitude }
  const [locError, setLocError]     = useState('');
  const [locLoading, setLocLoading] = useState(false);
  const [mapsLink, setMapsLink]     = useState('');
  const [linkLoading, setLinkLoading] = useState(false);

  function captureGps() {
    if (!navigator.geolocation) {
      setLocError('GPS not supported on this device');
      return;
    }
    setLocLoading(true);
    setLocError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLocation({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
        setLocLoading(false);
      },
      (err) => {
        setLocError(err.code === 1 ? 'Location permission denied — allow location access and retry' : 'Could not get GPS location');
        setLocLoading(false);
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  }

  async function extractFromLink() {
    const url = mapsLink.trim();
    if (!url) return;
    setLinkLoading(true);
    setLocError('');
    try {
      const { default: api } = await import('../services/api');
      const res = await api.post('/shops/parse-location', { url });
      setGpsLocation({ latitude: res.data.latitude, longitude: res.data.longitude });
      setMapsLink('');
    } catch (err) {
      setLocError(err?.response?.data?.message || 'Could not extract location from this link');
    } finally {
      setLinkLoading(false);
    }
  }

  function getErrorMessage(err) {
    return (
      err?.response?.data?.message
      || err?.response?.data?.errors?.[0]?.message
      || err?.message
      || String(err || '')
      || 'Failed to create shop. Please try again.'
    );
  }

  function pickDefaultCategory(list) {
    if (!Array.isArray(list) || list.length === 0) return null;
    return list.find((c) => String(c.name || '').toLowerCase().includes('silver'))
      || list.find((c) => !String(c.name || '').toLowerCase().includes('bronze'))
      || list[0];
  }

  async function deriveCategoryFallbackFromCachedShops() {
    await repDb.open();
    const rid = Number(routeId);
    const routeShops = Number.isFinite(rid)
      ? await repDb.shops.where('route_id').equals(rid).toArray()
      : [];
    const allShops = routeShops.length ? routeShops : await repDb.shops.toArray();
    const candidates = allShops
      .filter((s) => Number.isFinite(Number(s.category_id)))
      .map((s) => ({
        id: Number(s.category_id),
        name: s.category_name || `Category ${s.category_id}`,
        credit_limit: Number(s.credit_limit ?? 0),
        is_active: true,
      }));
    const unique = [];
    const seen = new Set();
    for (const c of candidates) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      unique.push(c);
    }
    return unique;
  }

  useEffect(() => {
    async function loadCategories() {
      try {
        const offlineNow = isAppOffline() || !isOnline;
        if (!offlineNow) {
          const cats = await syncCustomerCategoriesFromApi();
          setCategories(cats ?? []);
        } else {
          const active = await listCachedCustomerCategories();
          if (active.length) {
            setCategories(active);
          } else {
            const fallback = await deriveCategoryFallbackFromCachedShops();
            setCategories(fallback);
          }
        }
      } catch {
        try {
          const fallback = await deriveCategoryFallbackFromCachedShops();
          setCategories(fallback);
        } catch {
          setCategories([]);
        }
      } finally {
        setCatLoading(false);
      }
    }
    loadCategories();
  }, [isOnline]);

  useEffect(() => {
    if (!categories.length) return;
    setForm((f) => {
      if (f.categoryId && categories.some((c) => String(c.id) === String(f.categoryId))) {
        return f;
      }
      const def = pickDefaultCategory(categories);
      return { ...f, categoryId: def ? String(def.id) : '' };
    });
  }, [categories]);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!form.name.trim())             { setError('Shop name is required'); return; }
    const selectedCat = categories.find((c) => String(c.id) === String(form.categoryId))
      || pickDefaultCategory(categories);
    const catId  = selectedCat ? Number(selectedCat.id) : NaN;
    const routId = parseInt(routeId, 10);
    if (!Number.isFinite(catId)) {
      setError('No offline category data found for this route. Go online once on this page, then retry offline.');
      return;
    }
    if (!Number.isFinite(routId))      { setError('Invalid route'); return; }
    const emailVal = form.email.trim();
    if (emailVal && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      setError('Please enter a valid email address'); return;
    }

    setSaving(true);
    try {
      const tempShopId = `tmp-shop-${Date.now()}`;
      const result = await submitRepShopCreate({
        tempShopId,
        name:           form.name.trim(),
        ownerName:      form.ownerName.trim()      || undefined,
        phone:          form.phone.trim()          || undefined,
        whatsappNumber: form.whatsappNumber.trim() || undefined,
        email:          emailVal                   || undefined,
        address:     form.address.trim()    || undefined,
        categoryId:  catId,
        categoryName: selectedCat?.name || null,
        creditLimit: selectedCat?.credit_limit ?? 0,
        routeId:     routId,
        latitude:    gpsLocation?.latitude  ?? undefined,
        longitude:   gpsLocation?.longitude ?? undefined,
      });
      navigate(`/rep/routes/${routeId}`, {
        state: {
          routeName,
          routeRegion,
          queuedShopName: result.mode === 'queued' ? form.name.trim() : null,
        },
      });
    } catch (err) {
      const msg = getErrorMessage(err);
      console.error('[RepCreateShop] submit failed', {
        message: msg,
        code: err?.code || null,
        status: err?.response?.status || null,
        raw: err,
      });
      // Defensive fallback: if UI is offline, avoid hard-failing the action.
      if (!isOnline && !/required|invalid|email|category/i.test(msg)) {
        setError('Offline create is retrying. Please tap Create Shop once more.');
      } else {
        setError(msg);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-base)', paddingBottom: 84 }}>

      {/* ── Header ── */}
      <div style={{
        background: 'linear-gradient(135deg, #0f2744 0%, #1a3a6b 60%, #1e4d8c 100%)',
        padding: '20px 20px 24px',
      }}>
        <button
          onClick={() => navigate(`/rep/routes/${routeId}`, { state: { routeName, routeRegion } })}
          style={{
            background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff',
            borderRadius: 8, padding: '6px 14px', fontSize: 12, fontWeight: 600,
            cursor: 'pointer', marginBottom: 18,
            display: 'inline-flex', alignItems: 'center', gap: 6, letterSpacing: 0.3,
          }}
        >
          ← {routeName}
        </button>

        <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', marginBottom: 6 }}>
          Field Sales · New Outlet
        </div>
        <div style={{ color: '#fff', fontSize: 22, fontWeight: 800, lineHeight: 1.1 }}>Create Shop</div>
        <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 6 }}>
          Add a new outlet to <span style={{ color: '#f5a623', fontWeight: 700 }}>{routeName}</span>
        </div>
      </div>

      {/* ── Form ── */}
      <form onSubmit={onSubmit} style={{ padding: '20px 16px 0' }}>

        {/* Shop Name */}
        <FieldBlock label="Shop Name" required>
          <input
            required
            autoFocus
            value={form.name}
            onChange={e => set('name', e.target.value)}
            placeholder="e.g. Perera General Store"
            style={inputStyle}
          />
        </FieldBlock>

        {/* Owner Name */}
        <FieldBlock label="Owner Name">
          <input
            value={form.ownerName}
            onChange={e => set('ownerName', e.target.value)}
            placeholder="e.g. Kamal Perera"
            style={inputStyle}
          />
        </FieldBlock>

        {/* Phone + WhatsApp — side by side */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
          <div>
            <div style={labelStyle}>Phone</div>
            <input
              type="tel"
              value={form.phone}
              onChange={e => set('phone', e.target.value)}
              placeholder="0771234567"
              style={inputStyle}
            />
          </div>
          <div>
            <div style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 5 }}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="#25D366"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
              WhatsApp
            </div>
            <input
              type="tel"
              value={form.whatsappNumber}
              onChange={e => set('whatsappNumber', e.target.value)}
              placeholder="0771234567"
              style={inputStyle}
            />
          </div>
        </div>

        {/* Email */}
        <div style={{ marginBottom: 14 }}>
          <div style={labelStyle}>Email</div>
            <input
              type="email"
              value={form.email}
              onChange={e => set('email', e.target.value)}
              placeholder="shop@email.com"
              style={inputStyle}
            />
        </div>

        {/* Address */}
        <FieldBlock label="Address">
          <textarea
            value={form.address}
            onChange={e => set('address', e.target.value)}
            placeholder="Shop location / address…"
            rows={2}
            style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 }}
          />
        </FieldBlock>

        {/* Location */}
        <div style={{ marginBottom: 14 }}>
          <div style={labelStyle}>Shop Location <span style={{ color: 'var(--text-3)', fontWeight: 400, textTransform: 'none', letterSpacing: 0 }}>(optional)</span></div>

          {/* Option 1 — GPS button */}
          <button
            type="button"
            onClick={captureGps}
            disabled={locLoading}
            style={{
              width: '100%', padding: '11px 14px', borderRadius: 12, marginBottom: 8,
              background: gpsLocation ? 'rgba(22,163,74,0.08)' : 'rgba(30,77,140,0.06)',
              border: `1.5px solid ${gpsLocation ? 'rgba(22,163,74,0.35)' : 'rgba(30,77,140,0.22)'}`,
              color: gpsLocation ? '#16a34a' : '#1e4d8c',
              fontSize: 13, fontWeight: 700, cursor: locLoading ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', gap: 8,
            }}
          >
            <PinIcon />
            {locLoading ? 'Getting GPS…' : gpsLocation ? `📍 ${gpsLocation.latitude.toFixed(5)}, ${gpsLocation.longitude.toFixed(5)}` : 'Capture My Location (GPS)'}
            {gpsLocation && <span style={{ marginLeft: 'auto', fontSize: 11, fontWeight: 400 }}>tap to update</span>}
          </button>

          {/* Option 2 — Google Maps link */}
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="url"
              value={mapsLink}
              onChange={e => setMapsLink(e.target.value)}
              placeholder="Paste Google Maps link…"
              style={{ ...inputStyle, flex: 1 }}
            />
            <button
              type="button"
              onClick={extractFromLink}
              disabled={linkLoading || !mapsLink.trim()}
              style={{
                padding: '0 16px', borderRadius: 12, flexShrink: 0,
                background: '#1e4d8c', color: '#fff', border: 'none',
                fontSize: 13, fontWeight: 700, cursor: linkLoading || !mapsLink.trim() ? 'not-allowed' : 'pointer',
                opacity: !mapsLink.trim() ? 0.5 : 1,
              }}
            >
              {linkLoading ? '…' : 'Set'}
            </button>
          </div>

          {locError && (
            <div style={{ marginTop: 6, fontSize: 12, color: '#dc2626', display: 'flex', alignItems: 'center', gap: 5 }}>
              <WarnIcon /> {locError}
            </div>
          )}
        </div>

        {/* Category — locked to Silver for reps */}
        <FieldBlock label="Category">
          <div style={{
            ...inputStyle,
            display: 'flex', alignItems: 'center', gap: 10,
            background: 'rgba(30,77,140,0.06)',
            border: '1.5px solid rgba(30,77,140,0.2)',
            color: '#1e4d8c',
          }}>
            <span style={{ fontWeight: 700 }}>
              {catLoading
                ? 'Loading…'
                : (categories.find(c => String(c.id) === form.categoryId)?.name || (categories.length ? 'Default' : 'Unavailable offline'))}
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-3)', marginLeft: 4 }}>(Default · set by admin)</span>
          </div>
        </FieldBlock>

        {/* Route — read-only display */}
        <div style={{ marginBottom: 20 }}>
          <div style={labelStyle}>Route</div>
          <div style={{
            padding: '12px 14px', borderRadius: 12,
            background: 'rgba(30,77,140,0.08)',
            border: '1.5px solid rgba(30,77,140,0.22)',
            display: 'flex', alignItems: 'center', gap: 10,
          }}>
            <TruckIcon />
            <div>
              <div style={{ fontWeight: 700, fontSize: 14, color: '#1e4d8c' }}>{routeName}</div>
              {routeRegion && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>{routeRegion}</div>}
            </div>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div style={{
            background: '#fee2e2', border: '1px solid #fecaca', borderRadius: 12,
            padding: '12px 14px', fontSize: 13, color: '#dc2626',
            marginBottom: 16, display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <WarnIcon /> {error}
          </div>
        )}

        {/* Submit */}
        <button
          type="submit"
          disabled={saving || catLoading}
          style={{
            width: '100%', padding: '16px', marginBottom: 8,
            background: saving ? '#334155' : 'linear-gradient(135deg, #0f2744, #1e4d8c)',
            color: '#fff', border: 'none', borderRadius: 14,
            fontWeight: 700, fontSize: 16, cursor: saving ? 'not-allowed' : 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10,
            boxShadow: saving ? 'none' : '0 4px 16px rgba(15,39,68,0.25)',
            transition: 'all 0.2s',
          }}
        >
          {saving ? (
            <><div className="spinner" style={{ width: 16, height: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.25)', borderTopColor: '#fff' }} /> Creating shop…</>
          ) : (
            <><PlusIcon /> Create Shop</>
          )}
        </button>

        <button
          type="button"
          onClick={() => navigate(`/rep/routes/${routeId}`, { state: { routeName, routeRegion } })}
          style={{
            width: '100%', padding: '14px',
            background: 'var(--bg-elevated)', color: 'var(--text-2)',
            border: '1px solid var(--border)', borderRadius: 14,
            fontWeight: 600, fontSize: 14, cursor: 'pointer',
          }}
        >
          Cancel
        </button>

      </form>

      <RepBottomNav active="routes" />
    </div>
  );
}

// ── Field helpers ──────────────────────────────────────────────
function FieldBlock({ label, required, children }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={labelStyle}>{label}{required && <span style={{ color: '#dc2626', marginLeft: 2 }}>*</span>}</div>
      {children}
    </div>
  );
}

const labelStyle = {
  fontSize: 11, fontWeight: 700, color: 'var(--text-2)',
  marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.8,
};
const inputStyle = {
  width: '100%', padding: '12px 14px', borderRadius: 12,
  border: '1.5px solid var(--border)', background: 'var(--bg-elevated)',
  color: 'var(--text-1)', fontSize: 14, outline: 'none',
  boxSizing: 'border-box',
};

// ── Icons ──────────────────────────────────────────────────────
function PlusIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>;
}
function ChevronDown() {
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>;
}
function TruckIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1e4d8c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>;
}
function WarnIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>;
}
function PinIcon() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>;
}
