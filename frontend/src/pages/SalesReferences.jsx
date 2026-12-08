import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { salesReferenceApi } from '../services/day8';
import { salespersonApi, salesRouteApi } from '../services/day7';
import { useAuth } from '../context/AuthContext';

const STATUS_BADGE = {
  draft:     'badge-warning',
  open:      'badge-info',
  submitted: 'badge-success',
  cancelled: 'badge-neutral',
};

const STATUS_LABEL = {
  draft:     'Draft',
  open:      'Open',
  submitted: 'Submitted',
  cancelled: 'Cancelled',
};

function fmtDate(v) {
  if (!v) return '—';
  const s = String(v).slice(0, 10);
  try {
    return new Date(`${s}T00:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return s;
  }
}

export default function SalesReferences() {
  const { user } = useAuth();
  const isAdminLevel = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant';

  const [rows,    setRows]    = useState([]);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const [search,  setSearch]  = useState('');
  const [status,  setStatus]  = useState('');
  const [spFilter, setSpFilter] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [salespersons, setSalespersons] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [page,    setPage]    = useState(1);
  const [rpp,     setRpp]     = useState(10);

  const load = () => {
    setLoading(true); setError('');
    const params = {};
    if (isAdminLevel && spFilter) params.salespersonId = spFilter;
    if (isAdminLevel && routeFilter) params.routeId = routeFilter;
    salesReferenceApi.list(params)
      .then(res => { setRows(res.data.sales_references || []); setPage(1); })
      .catch(ex => setError(ex.response?.data?.message || 'Failed to load'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [spFilter, routeFilter, isAdminLevel]);

  useEffect(() => {
    if (isAdminLevel) {
      Promise.all([
        salespersonApi.list({ limit: 200 }),
        salesRouteApi.list({}),
      ])
        .then(([spRes, routeRes]) => {
          setSalespersons(spRes.data?.salespersons || spRes.data || []);
          setRoutes(routeRes.data?.routes || []);
        })
        .catch(() => {});
    }
  }, [isAdminLevel]);

  const routeOptions = useMemo(() => {
    if (!spFilter) return routes;
    return routes.filter((r) => String(r.assigned_salesperson_id) === spFilter);
  }, [routes, spFilter]);

  useEffect(() => {
    if (routeFilter && !routeOptions.some((r) => String(r.id) === routeFilter)) {
      setRouteFilter('');
    }
  }, [spFilter, routeOptions, routeFilter]);

  const filtered = useMemo(() =>
    rows
      .filter(r => !status || r.status === status)
      .filter(r =>
        `${r.shop_name || ''} ${r.rep_name || ''} ${r.route_name || ''} ${r.visit_date || ''} ${r.status || ''}`.toLowerCase().includes(search.toLowerCase())
      ),
    [rows, search, status]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  const draftCount     = rows.filter(r => r.status === 'draft').length;
  const submittedCount = rows.filter(r => r.status === 'submitted').length;
  const hasFilters = search || status || spFilter || routeFilter;

  return (
    <Layout title="Billing References">

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Billing References</h2>
          <p>Shop visit records — submit to generate an invoice</p>
        </div>
        <Link to="/sales-references/new" className="btn btn-primary">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          New Sales Reference
        </Link>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── Summary cards ── */}
      {!loading && rows.length > 0 && (
        <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
          <div className="stat-card" style={{ flex: '1 1 140px', padding: '10px 14px', cursor: 'pointer', border: status === 'draft' ? '1px solid var(--warning)' : undefined }}
            onClick={() => setStatus(prev => prev === 'draft' ? '' : 'draft')}>
            <div className="stat-label">Pending Draft</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--warning)' }}>{draftCount}</div>
          </div>
          <div className="stat-card" style={{ flex: '1 1 140px', padding: '10px 14px', cursor: 'pointer', border: status === 'submitted' ? '1px solid var(--success)' : undefined }}
            onClick={() => setStatus(prev => prev === 'submitted' ? '' : 'submitted')}>
            <div className="stat-label">Submitted (Invoiced)</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--success)' }}>{submittedCount}</div>
          </div>
        </div>
      )}

      {/* ── Filters ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input className="form-input" placeholder="Search shop, rep, route or date…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          <select className="form-select" style={{ flex: '0 0 160px' }} value={status}
            onChange={e => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="open">Open</option>
            <option value="submitted">Submitted</option>
          </select>
          {isAdminLevel && (
            <>
              <select className="form-select" style={{ flex: '0 0 180px' }} value={spFilter}
                onChange={e => { setSpFilter(e.target.value); setPage(1); }}>
                <option value="">All sales reps</option>
                {salespersons.map(sp => (
                  <option key={sp.id} value={String(sp.id)}>{sp.full_name || sp.username}</option>
                ))}
              </select>
              <select className="form-select" style={{ flex: '0 0 180px' }} value={routeFilter}
                onChange={e => { setRouteFilter(e.target.value); setPage(1); }}>
                <option value="">All routes</option>
                {routeOptions.map(rt => (
                  <option key={rt.id} value={String(rt.id)}>{rt.name}{rt.region ? ` (${rt.region})` : ''}</option>
                ))}
              </select>
            </>
          )}
        </div>
      </div>

      {/* ── Desktop table ── */}
      <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <div className="spinner" /> Loading…
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Shop</th>
                    {isAdminLevel && <th>Sales Rep</th>}
                    {isAdminLevel && <th>Route</th>}
                    <th>Visit Date</th>
                    <th>Next Visit</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={isAdminLevel ? 7 : 5} className="table-empty">
                      {hasFilters ? 'No sales references match your filters' : 'No sales references yet — create one to start selling'}
                    </td></tr>
                  ) : paged.map(r => (
                    <tr key={r.id}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td className="text-strong">{r.shop_name || `Shop #${r.shop_id}`}</td>
                      {isAdminLevel && (
                        <td style={{ fontSize: 12 }}>{r.rep_name || <span style={{ color: 'var(--text-3)' }}>—</span>}</td>
                      )}
                      {isAdminLevel && (
                        <td style={{ fontSize: 12 }}>{r.route_name || <span style={{ color: 'var(--text-3)' }}>—</span>}</td>
                      )}
                      <td className="mono" style={{ fontSize: 12 }}>{fmtDate(r.visit_date)}</td>
                      <td className="mono" style={{ fontSize: 12 }}>{fmtDate(r.next_visit_date)}</td>
                      <td>
                        <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`}>
                          {STATUS_LABEL[r.status] || r.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <Link to={`/sales-references/${r.id}`} className="btn btn-ghost btn-sm">
                          {r.status === 'draft' ? 'Edit & Submit' : 'View'}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination total={filtered.length} page={page} rowsPerPage={rpp}
              onPageChange={setPage} onRowsPerPageChange={r => { setRpp(r); setPage(1); }} />
          </>
        )}
      </div>

      {/* ── Mobile cards ── */}
      <div className="show-mobile">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {loading ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <div className="spinner" /> Loading…
            </div>
          ) : paged.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>
              {hasFilters ? 'No sales references match your filters' : 'No sales references yet'}
            </div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(r => (
                  <Link key={r.id} to={`/sales-references/${r.id}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                    <div className="supplier-card"
                      style={{ borderLeft: `3px solid ${r.status === 'submitted' ? 'var(--success)' : r.status === 'cancelled' ? 'var(--text-3)' : 'var(--warning)'}` }}>
                      <div className="supplier-card-header">
                        <span className="supplier-card-name">{r.shop_name || `Shop #${r.shop_id}`}</span>
                        <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`}>
                          {STATUS_LABEL[r.status] || r.status}
                        </span>
                      </div>
                      {isAdminLevel && r.rep_name && (
                        <div className="supplier-card-row"><span className="label">Sales Rep</span><span>{r.rep_name}</span></div>
                      )}
                      {isAdminLevel && r.route_name && (
                        <div className="supplier-card-row"><span className="label">Route</span><span>{r.route_name}</span></div>
                      )}
                      <div className="supplier-card-row"><span className="label">Visit</span><span className="mono">{fmtDate(r.visit_date)}</span></div>
                      <div className="supplier-card-row"><span className="label">Next Visit</span><span className="mono">{fmtDate(r.next_visit_date)}</span></div>
                    </div>
                  </Link>
                ))}
              </div>
              {filtered.length > rpp && (
                <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                  <TablePagination total={filtered.length} page={page} rowsPerPage={rpp}
                    onPageChange={setPage} onRowsPerPageChange={r => { setRpp(r); setPage(1); }} />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}
