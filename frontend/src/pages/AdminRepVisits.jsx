import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { salespersonApi } from '../services/day7';
import { adminVisitsApi } from '../services/day7';
import { haversineMeters, mapsLink } from '../utils/geo';
import { useToast } from '../components/Toast';
import RepVisitsTrackMap from '../components/RepVisitsTrackMap';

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

export default function AdminRepVisits() {
  const showToast = useToast();
  const [reps, setReps] = useState([]);
  const [repId, setRepId] = useState('');
  const [range, setRange] = useState('all');
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;

  useEffect(() => {
    salespersonApi.list({})
      .then((r) => {
        const list = r.data?.salespersons ?? [];
        setReps(list);
        if (list.length && !repId) setRepId(String(list[0].id));
      })
      .catch(() => showToast('Failed to load sales reps', 'error'));
  }, [showToast]);

  useEffect(() => {
    if (!repId) return undefined;
    let cancelled = false;
    setLoading(true);
    setPage(1);
    const params = { salespersonId: repId };
    if (range === 'today') params.from = todayISO();
    adminVisitsApi.list(params)
      .then((r) => { if (!cancelled) setVisits(r.data?.visits ?? []); })
      .catch(() => { if (!cancelled) showToast('Failed to load visit log', 'error'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [repId, range, showToast]);

  const totalPages = Math.max(1, Math.ceil(visits.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedVisits = visits.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const totalDuration = useMemo(
    () => visits.reduce((s, v) => s + (v.duration_minutes || 0), 0),
    [visits]
  );

  const mapPoints = useMemo(
    () => visits
      .filter((v) => v.check_in_lat != null)
      .map((v) => ({
        lat: v.check_in_lat,
        lng: v.check_in_lng,
        within: v.within_geofence,
        label: `${v.shop_name || 'Shop'} — ${fmtDateTime(v.check_in_at)}`,
      })),
    [visits]
  );

  const repName = reps.find((r) => String(r.id) === String(repId))?.full_name || 'rep';

  return (
    <Layout title="Rep Visit Tracking">
      <div className="rep-visits-log" style={{ maxWidth: 1040 }}>
        <div className="rep-visits-log-toolbar no-print">
          <Link to="/" className="btn btn-ghost btn-sm">← Dashboard</Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' }}>
            <select
              className="form-input"
              style={{ width: 'auto', minWidth: 200 }}
              value={repId}
              onChange={(e) => setRepId(e.target.value)}
            >
              {reps.length === 0 && <option value="">No reps</option>}
              {reps.map((r) => (
                <option key={r.id} value={r.id}>{r.full_name} ({r.username})</option>
              ))}
            </select>
            <div className="rep-visits-log-range">
              {['today', 'all'].map((r) => (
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
        </div>

        <div className="dashboard-card rep-visits-log-card">
          <div className="dashboard-card-head">
            <div>
              <h3>GPS Visit Log — {repName}</h3>
              <p>
                {visits.length} visit{visits.length === 1 ? '' : 's'}
                {' · '}{Math.round(totalDuration)} min total on site
              </p>
            </div>
          </div>

          {loading ? (
            <div className="rep-visits-empty">Loading…</div>
          ) : visits.length === 0 ? (
            <div className="rep-visits-empty">No visits recorded{range === 'today' ? ' today' : ''}.</div>
          ) : (
            <>
              <div style={{ marginBottom: 18 }}>
                <RepVisitsTrackMap points={mapPoints} />
                <div style={{ display: 'flex', gap: 16, marginTop: 8, fontSize: 12, color: '#64748b', flexWrap: 'wrap' }}>
                  <span><span style={{ color: '#16a34a', fontWeight: 700 }}>●</span> At shop</span>
                  <span><span style={{ color: '#dc2626', fontWeight: 700 }}>●</span> Outside geofence</span>
                  <span><span style={{ color: '#1e4d8c', fontWeight: 700 }}>●</span> Unverified</span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, fontSize: 12, color: '#64748b' }}>
                <span>Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, visits.length)} of {visits.length}</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={safePage <= 1}
                    onClick={() => setPage(safePage - 1)}
                  >
                    ‹ Prev
                  </button>
                  <span style={{ alignSelf: 'center', fontWeight: 700, color: 'var(--text-1)' }}>{safePage} / {totalPages}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage(safePage + 1)}
                  >
                    Next ›
                  </button>
                </div>
              </div>

              <div style={{ maxHeight: 520, overflowY: 'auto', paddingRight: 4 }}>
                <div className="rep-visit-list">
                  {paginatedVisits.map((v) => {
                    const dist = haversineMeters(
                      { lat: v.shop_lat, lng: v.shop_lng },
                      { lat: v.check_in_lat, lng: v.check_in_lng }
                    );
                    return (
                      <div className="rep-visit-item" key={v.id}>
                        <div className="rep-visit-item__top">
                          <div className="rep-visit-item__shop">
                            <span className="rep-visit-item__name">{v.shop_name || '—'}</span>
                            <span className="rep-visit-item__id">Visit #{v.id} · {fmtDateTime(v.check_in_at).split(',')[0]}</span>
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
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, fontSize: 12, color: '#64748b' }}>
                <span>Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, visits.length)} of {visits.length}</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={safePage <= 1}
                    onClick={() => setPage(safePage - 1)}
                  >
                    ‹ Prev
                  </button>
                  <span style={{ alignSelf: 'center', fontWeight: 700, color: 'var(--text-1)' }}>{safePage} / {totalPages}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-secondary"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage(safePage + 1)}
                  >
                    Next ›
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}
