import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { listRoutes } from '../offline/repositories/routes.repo';
import RepBottomNav from '../components/RepBottomNav';
import OfflineEmptyState from '../components/OfflineEmptyState';
import { isOfflineError } from '../offline/offlineErrors';
import { useBranding } from '../context/BrandingContext';

export default function RepRoutes() {
  const navigate = useNavigate();
  const { branding } = useBranding();
  const [routes, setRoutes] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [offlineFailed, setOfflineFailed] = useState(false);

  useEffect(() => {
    listRoutes()
      .then(({ routes: list }) => {
        setRoutes(list);
        setLoading(false);
      })
      .catch((err) => {
        setOfflineFailed(isOfflineError(err));
        setLoading(false);
      });
  }, []);

  const filtered = routes.filter(r =>
    `${r.name} ${r.region || ''}`.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-base)', paddingBottom: 84 }}>

      {/* ── Header ── */}
      <div style={{
        background: 'linear-gradient(135deg, #0f2744 0%, #1a3a6b 60%, #1e4d8c 100%)',
        padding: '10px 14px 12px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <button onClick={() => navigate('/rep/dashboard')} style={{
            background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff',
            borderRadius: 7, padding: '4px 10px', fontSize: 11, fontWeight: 600,
            cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5,
          }}>
            ← Dashboard
          </button>
          <div style={{
            background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.18)',
            borderRadius: 8, padding: '4px 10px', textAlign: 'center',
          }}>
            <span style={{ color: '#f5a623', fontSize: 16, fontWeight: 800 }}>{loading ? '—' : routes.length}</span>
            <span style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, textTransform: 'uppercase', letterSpacing: 1, marginLeft: 4 }}>routes</span>
          </div>
        </div>
        <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: 9, letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 2 }}>
          {branding.shortName} · Field Sales
        </div>
        <div style={{ color: '#fff', fontSize: 17, fontWeight: 800, lineHeight: 1.1 }}>My Routes</div>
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
            placeholder="Search routes…"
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

      {/* ── Route list ── */}
      <div style={{ padding: '6px 12px 0' }}>
        {loading && (
          <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)', fontSize: 13 }}>
            Loading routes…
          </div>
        )}

        {!loading && offlineFailed && routes.length === 0 && (
          <OfflineEmptyState />
        )}

        {!loading && !offlineFailed && filtered.length === 0 && (
          <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
            <div style={{ fontSize: 30, marginBottom: 8 }}>🗺</div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>No routes found</div>
            {search && <div style={{ fontSize: 11, marginTop: 3 }}>Try a different search</div>}
          </div>
        )}

        {!loading && filtered.map(route => (
          <Link
            key={route.id}
            to={`/rep/routes/${route.id}`}
            state={{ routeName: route.name, routeRegion: route.region }}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              background: 'var(--bg-elevated)', border: '1px solid var(--border)',
              borderLeft: '3px solid #1e4d8c',
              borderRadius: 9, padding: '9px 12px', marginBottom: 6,
              textDecoration: 'none', color: 'inherit',
              transition: 'box-shadow 0.15s',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{
                width: 36, height: 36, borderRadius: 9,
                background: 'rgba(30,77,140,0.10)',
                border: '1.5px solid rgba(30,77,140,0.18)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0,
              }}>
                <TruckIcon />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{route.name}</div>
                {route.region && (
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>{route.region}</div>
                )}
              </div>
            </div>
            <ChevronIcon />
          </Link>
        ))}

        {!loading && filtered.length > 0 && (
          <div style={{ textAlign: 'center', padding: '4px 0 6px', fontSize: 11, color: 'var(--text-3)' }}>
            {filtered.length} route{filtered.length !== 1 ? 's' : ''}
          </div>
        )}
      </div>

      <RepBottomNav active="routes" />
    </div>
  );
}

function TruckIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none"
      stroke="#1e4d8c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="1" y="3" width="15" height="13"/>
      <polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/>
      <circle cx="5.5" cy="18.5" r="2.5"/>
      <circle cx="18.5" cy="18.5" r="2.5"/>
    </svg>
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
function ChevronIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none"
      stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="9 18 15 12 9 6"/>
    </svg>
  );
}
