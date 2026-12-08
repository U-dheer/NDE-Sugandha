import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useAuth } from '../context/AuthContext';
import { distributionExpensesApi } from '../services/day10';
import { salesRouteApi } from '../services/day7';
import { useFormDraft } from '../utils';

const TYPES = [
  { value: 'fuel',                label: 'Fuel' },
  { value: 'parking',             label: 'Parking' },
  { value: 'vehicle_maintenance', label: 'Vehicle Maintenance' },
  { value: 'other',               label: 'Other' },
];

const DRAFT_INIT_DIST = { routeId: '', expenseDate: '', expenseType: 'fuel', amount: '', notes: '' };

const STATUS_BADGE = {
  pending:  'badge-warning',
  approved: 'badge-success',
  rejected: 'badge-neutral',
  draft:    'badge-neutral',
};

export default function DistributionExpenses() {
  const { user } = useAuth();
  const isAdmin  = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant';
  const canCreate = ['admin', 'accountant', 'sales_rep', 'agent'].includes(user?.role);

  const [rows,         setRows]         = useState([]);
  const [routes,       setRoutes]       = useState([]);
  const [error,        setError]        = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search,       setSearch]       = useState('');
  const [page,         setPage]         = useState(1);
  const [rpp,          setRpp]          = useState(10);

  const [form, setForm] = useFormDraft('dist-expense', DRAFT_INIT_DIST);

  useEffect(() => {
    if (!form.expenseDate) setForm(f => ({ ...f, expenseDate: new Date().toISOString().slice(0, 10) }));
  }, []); // eslint-disable-line

  const [rejectId,     setRejectId]     = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busy,         setBusy]         = useState(false);

  const load = async () => {
    setError('');
    try {
      const [expRes, routeRes] = await Promise.all([
        distributionExpensesApi.list({}),
        salesRouteApi.list({}),
      ]);
      setRows(expRes.data.expenses || []);
      setRoutes(routeRes.data.routes || []);
    } catch (ex) {
      setError(ex.response?.data?.message || 'Failed to load');
    }
  };

  useEffect(() => { load(); }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await distributionExpensesApi.create({
        routeId: parseInt(form.routeId, 10),
        expenseDate: form.expenseDate,
        expenseType: form.expenseType,
        amount: parseFloat(form.amount),
        notes: form.notes || undefined,
      });
      setForm(f => ({ ...f, amount: '', notes: '' }));
      await load();
    } catch (ex) {
      setError(ex.response?.data?.message || 'Save failed');
    } finally { setBusy(false); }
  };

  const approve = async (id) => {
    setBusy(true);
    try { await distributionExpensesApi.approve(id); await load(); }
    catch (ex) { setError(ex.response?.data?.message || 'Approve failed'); }
    finally { setBusy(false); }
  };

  const reject = async (id) => {
    if (!rejectReason.trim()) { setError('Rejection reason is required'); return; }
    setBusy(true);
    try {
      await distributionExpensesApi.reject(id, rejectReason.trim());
      setRejectId(null); setRejectReason('');
      await load();
    } catch (ex) {
      setError(ex.response?.data?.message || 'Reject failed');
    } finally { setBusy(false); }
  };

  const filtered = useMemo(() =>
    rows
      .filter(r => !statusFilter || r.status === statusFilter)
      .filter(r =>
        `${r.route_name} ${r.salesperson_name} ${r.expense_type}`.toLowerCase().includes(search.toLowerCase())
      ),
    [rows, search, statusFilter]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  const fmt = (v) => v != null ? Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';

  return (
    <Layout title="Distribution Expenses">

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Distribution Expenses</h2>
          <p>Route-related fuel, parking and vehicle expenses</p>
        </div>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── New expense form (eligible roles only) ── */}
      {canCreate && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>Submit Expense</div>
          <form onSubmit={submit} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
            <div className="form-group" style={{ flex: '1 1 180px', marginBottom: 0 }}>
              <label className="form-label">Route *</label>
              <select className="form-select" required value={form.routeId} onChange={e => setForm(f => ({ ...f, routeId: e.target.value }))}>
                <option value="">— Select route —</option>
                {routes.map(r => (
                  <option key={r.id} value={r.id}>{r.name}{r.region ? ` (${r.region})` : ''}</option>
                ))}
              </select>
            </div>
            <div className="form-group" style={{ flex: '0 0 150px', marginBottom: 0 }}>
              <label className="form-label">Date *</label>
              <input type="date" className="form-input" required value={form.expenseDate}
                onChange={e => setForm(f => ({ ...f, expenseDate: e.target.value }))} />
            </div>
            <div className="form-group" style={{ flex: '0 0 180px', marginBottom: 0 }}>
              <label className="form-label">Type *</label>
              <select className="form-select" value={form.expenseType} onChange={e => setForm(f => ({ ...f, expenseType: e.target.value }))}>
                {TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <div className="form-group" style={{ flex: '0 0 130px', marginBottom: 0 }}>
              <label className="form-label">Amount *</label>
              <input type="number" className="form-input" required min="0" step="0.01" value={form.amount}
                onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} />
            </div>
            <div className="form-group" style={{ flex: '1 1 200px', marginBottom: 0 }}>
              <label className="form-label">Notes</label>
              <input className="form-input" value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Submitting…' : 'Submit'}</button>
          </form>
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
            <input className="form-input" placeholder="Search route, rep or type…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          <select className="form-select" style={{ flex: '0 0 160px' }} value={statusFilter}
            onChange={e => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="draft">Draft</option>
          </select>
        </div>
      </div>

      {/* ── Desktop table ── */}
      <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Route</th>
                <th>Rep</th>
                <th>Type</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th>Status</th>
                {isAdmin && <th />}
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 ? (
                <tr><td colSpan={isAdmin ? 7 : 6} className="table-empty">
                  {search || statusFilter ? 'No expenses match your filters' : 'No expenses yet'}
                </td></tr>
              ) : paged.map(r => (
                <>
                  <tr key={r.id}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                    <td className="mono" style={{ fontSize: 12 }}>{r.expense_date}</td>
                    <td>{r.route_name}</td>
                    <td>{r.salesperson_name}</td>
                    <td style={{ textTransform: 'capitalize' }}>{r.expense_type?.replace('_', ' ')}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{fmt(r.amount)}</td>
                    <td><span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span></td>
                    {isAdmin && (
                      <td style={{ textAlign: 'right' }}>
                        {r.status === 'pending' && (
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => approve(r.id)}>Approve</button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRejectId(rejectId === r.id ? null : r.id)}>Reject</button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                  {rejectId === r.id && isAdmin && (
                    <tr key={`${r.id}-reject`}>
                      <td colSpan={isAdmin ? 7 : 6} style={{ background: 'var(--surface-2)', padding: '10px 16px' }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <input className="form-input" placeholder="Rejection reason…" value={rejectReason}
                            onChange={e => setRejectReason(e.target.value)} style={{ flex: '1 1 240px', maxWidth: 320 }} />
                          <button type="button" className="btn btn-sm" style={{ background: 'var(--danger)', color: '#fff' }}
                            onClick={() => reject(r.id)}>Confirm Reject</button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setRejectId(null); setRejectReason(''); }}>Cancel</button>
                        </div>
                      </td>
                    </tr>
                  )}
                </>
              ))}
            </tbody>
          </table>
        </div>
        <TablePagination total={filtered.length} page={page} rowsPerPage={rpp}
          onPageChange={setPage} onRowsPerPageChange={r => { setRpp(r); setPage(1); }} />
      </div>

      {/* ── Mobile cards ── */}
      <div className="show-mobile">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {paged.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>
              {search || statusFilter ? 'No expenses match your filters' : 'No expenses yet'}
            </div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(r => (
                  <div key={r.id} className="supplier-card"
                    style={{ borderLeft: `3px solid ${r.status === 'approved' ? 'var(--success)' : r.status === 'rejected' ? 'var(--danger)' : 'var(--warning)'}` }}>
                    <div className="supplier-card-header">
                      <span className="supplier-card-name" style={{ textTransform: 'capitalize' }}>{r.expense_type?.replace('_', ' ')}</span>
                      <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span>
                    </div>
                    <div className="supplier-card-row"><span className="label">Route</span><span>{r.route_name}</span></div>
                    <div className="supplier-card-row"><span className="label">Rep</span><span>{r.salesperson_name}</span></div>
                    <div className="supplier-card-row"><span className="label">Date</span><span className="mono" style={{ fontSize: 12 }}>{r.expense_date}</span></div>
                    <div className="supplier-card-row"><span className="label">Amount</span><span className="mono" style={{ fontWeight: 700 }}>{fmt(r.amount)}</span></div>
                    {isAdmin && r.status === 'pending' && (
                      <div style={{ marginTop: 8, display: 'flex', gap: 6 }}>
                        <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => approve(r.id)}>Approve</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRejectId(rejectId === r.id ? null : r.id)}>Reject</button>
                      </div>
                    )}
                    {rejectId === r.id && isAdmin && (
                      <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <input className="form-input" placeholder="Rejection reason…" value={rejectReason}
                          onChange={e => setRejectReason(e.target.value)} />
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className="btn btn-sm" style={{ background: 'var(--danger)', color: '#fff' }}
                            onClick={() => reject(r.id)}>Confirm</button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setRejectId(null); setRejectReason(''); }}>Cancel</button>
                        </div>
                      </div>
                    )}
                  </div>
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
