import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { repApi } from '../services/day7';
import { haversineMeters, mapsLink } from '../utils/geo';
import { useToast } from '../components/Toast';

function fmtDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function GeofenceBadge({ value }) {
  if (value === true) return <span className="badge badge-success">✅ At shop</span>;
  if (value === false) return <span className="badge badge-warning">⚠️ Outside</span>;
  return <span className="badge badge-muted">n/a</span>;
}

function PinIcon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false"
      style={{ flexShrink: 0, display: 'block' }}>
      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  );
}

export default function RepVisitsLog() {
  const showToast = useToast();
  const [range, setRange] = useState('today');
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = {};
    if (range === 'today') params.from = todayISO();
    repApi.listVisits(params)
      .then(r => { if (!cancelled) setVisits(r.data?.visits ?? []); })
      .catch(() => { if (!cancelled) showToast('Failed to load visit log', 'error'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [range, showToast]);

  const totalDuration = useMemo(
    () => visits.reduce((s, v) => s + (v.duration_minutes || 0), 0),
    [visits]
  );

  return (
    <Layout title="My Visits">
      <div className="rep-visits-log">

        {/* Toolbar */}
        <div className="rep-visits-log-toolbar no-print">
          <Link to="/" className="btn btn-ghost btn-sm">← Dashboard</Link>
          <div className="rep-visits-log-range">
            {['today', 'all'].map(r => (
              <button
                key={r}
                type="button"
                className={`btn btn-sm ${range === r ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setRange(r)}
              >
                {r === 'today' ? 'Today' : 'All'}
              </button>
            ))}
          </div>
        </div>

        {/* Summary card */}
        <div className="dashboard-card rep-visits-log-card">
          <div className="dashboard-card-head">
            <div>
              <h3>GPS Visit Log</h3>
              <p>
                {visits.length} visit{visits.length === 1 ? '' : 's'}
                {' · '}{Math.round(totalDuration)} min total on site
              </p>
            </div>
          </div>

          {loading ? (
            <div className="rep-visits-empty">Loading…</div>
          ) : visits.length === 0 ? (
            <div className="rep-visits-empty">
              No visits recorded{range === 'today' ? ' today' : ''}.
            </div>
          ) : (
            <div className="rep-visit-list">
              {visits.map(v => {
                const dist = haversineMeters(
                  { lat: v.shop_lat, lng: v.shop_lng },
                  { lat: v.check_in_lat, lng: v.check_in_lng }
                );
                return (
                  <div className="rep-visit-item" key={v.id}>
                    <div className="rep-visit-item__top">
                      <div className="rep-visit-item__shop">
                        <span className="rep-visit-item__name">{v.shop_name || '—'}</span>
                        <span className="rep-visit-item__id">Visit #{v.id}</span>
                      </div>
                      <GeofenceBadge value={v.within_geofence} />
                    </div>

                    <div className="rep-visit-details">
                      <div className="rep-visit-detail">
                        <span className="rep-visit-detail__label">Check In</span>
                        <span className="rep-visit-detail__value">{fmtDateTime(v.check_in_at)}</span>
                      </div>
                      <div className="rep-visit-detail">
                        <span className="rep-visit-detail__label">Check Out</span>
                        <span className="rep-visit-detail__value">
                          {v.check_out_at ? fmtDateTime(v.check_out_at) : <span className="badge badge-accent">open</span>}
                        </span>
                      </div>
                      <div className="rep-visit-detail">
                        <span className="rep-visit-detail__label">On-site</span>
                        <span className="rep-visit-detail__value">
                          {v.duration_minutes != null ? `${Math.round(v.duration_minutes)} min` : '—'}
                        </span>
                      </div>
                      <div className="rep-visit-detail">
                        <span className="rep-visit-detail__label">Distance</span>
                        <span className="rep-visit-detail__value">
                          {dist != null
                            ? (dist < 1000 ? `${dist} m` : `${(dist / 1000).toFixed(1)} km`)
                            : '—'}
                          <span className="rep-visit-detail__sub"> from shop</span>
                        </span>
                      </div>
                      <div className="rep-visit-detail">
                        <span className="rep-visit-detail__label">GPS Pin</span>
                        <span className="rep-visit-detail__value">
                          {v.check_in_lat != null ? (
                            <a
                              href={mapsLink(v.check_in_lat, v.check_in_lng)}
                              target="_blank"
                              rel="noreferrer"
                              className="rep-visit-map-link"
                            >
                              <span className="rep-visit-pin" aria-hidden="true">📍</span> Open in OpenStreetMap
                            </a>
                          ) : (
                            <span className="rep-visit-detail__sub">no GPS captured</span>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
