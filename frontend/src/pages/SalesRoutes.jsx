import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useConfirm } from '../components/ConfirmDialog';
import { salesRouteApi, salespersonApi } from '../services/day7';
import { useFormDraft } from '../utils';

const EMPTY_ROUTE = { name: '', region: '', assignedSalespersonId: '' };

const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);

export default function SalesRoutes() {
  const confirm = useConfirm();
  const [routes,  setRoutes]  = useState([]);
  const [reps,    setReps]    = useState([]);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const [drawer,  setDrawer]  = useState(false);
  const [editId,  setEditId]  = useState(null);
  const [cForm, setCForm, clearCForm] = useFormDraft('route-create', EMPTY_ROUTE);
  const [eForm, setEForm]             = useState(EMPTY_ROUTE);
  const form    = editId ? eForm : cForm;
  const setForm = editId ? setEForm : setCForm;
  const [saveErr, setSaveErr] = useState('');
  const [saving,  setSaving]  = useState(false);
  const [search,  setSearch]  = useState('');
  const [page,    setPage]    = useState(1);
  const [rpp,     setRpp]     = useState(10);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [rRes, sRes] = await Promise.all([
        salesRouteApi.list({}),
        salespersonApi.list({ kind: 'sales_rep', is_active: 'true' }),
      ]);
      setRoutes(rRes.data.routes || []);
      setReps(sRes.data.salespersons || []);
    } catch (e) {
      setError(e.response?.data?.message || 'Failed to load');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const openCreate = () => { setEditId(null); setSaveErr(''); setDrawer(true); };
  const openEdit = (rt) => {
    setEditId(rt.id);
    setEForm({ name: rt.name || '', region: rt.region || '', assignedSalespersonId: String(rt.assigned_salesperson_id || '') });
    setSaveErr(''); setDrawer(true);
  };
  const closeDrawer = () => { setDrawer(false); setSaveErr(''); };

  const onDelete = async (id) => {
    const ok = await confirm({ title: 'Delete Route', message: 'This will permanently delete the route. Shops on this route will be unassigned.', confirmLabel: 'Delete', variant: 'danger' });
    if (!ok) return;
    setSaveErr('');
    try {
      await salesRouteApi.remove(id);
      await load();
    } catch (err) {
      setSaveErr(err.response?.data?.message || 'Delete failed');
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setSaveErr('');
    try {
      const payload = {
        name: form.name,
        region: form.region || undefined,
        assignedSalespersonId: parseInt(form.assignedSalespersonId, 10),
      };
      if (editId) { await salesRouteApi.update(editId, payload); }
      else { await salesRouteApi.create(payload); clearCForm(); }
      closeDrawer(); await load();
    } catch (err) {
      setSaveErr(err.response?.data?.message || 'Save failed');
    } finally { setSaving(false); }
  };

  const filtered = useMemo(() =>
    routes.filter(rt =>
      `${rt.name} ${rt.region || ''} ${rt.rep_name || ''}`.toLowerCase().includes(search.toLowerCase())
    ),
    [routes, search]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  return (
    <Layout title="Sales Routes">

      {/* ── Drawer ── */}
      {drawer && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && closeDrawer()}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">{editId ? 'Edit Route' : 'New Route'}</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={closeDrawer} aria-label="Close"><CloseIcon /></button>
            </div>
            <form onSubmit={onSubmit} style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div className="drawer-body">
                <div className="form-group">
                  <label className="form-label">Name *</label>
                  <input className="form-input" value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Region</label>
                  <input className="form-input" value={form.region} onChange={e => setForm(p => ({ ...p, region: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Assigned Sales Rep *</label>
                  <select className="form-select" value={form.assignedSalespersonId}
                    onChange={e => setForm(p => ({ ...p, assignedSalespersonId: e.target.value }))} required>
                    <option value="">— Select rep —</option>
                    {reps.map(r => (
                      <option key={r.id} value={r.id}>{r.full_name} ({r.username})</option>
                    ))}
                  </select>
                </div>
                {saveErr && (
                  <div className="alert alert-error">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {saveErr}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="button" className="btn btn-ghost" onClick={closeDrawer}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Sales Routes</h2>
          <p>Distribution routes assigned to sales representatives</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={openCreate}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          New Route
        </button>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── Search ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ position: 'relative' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input className="form-input" placeholder="Search routes, region or rep…" value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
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
                    <th>Route Name</th>
                    <th>Region</th>
                    <th>Sales Rep</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={4} className="table-empty">
                      {search ? 'No routes match your search' : 'No routes yet'}
                    </td></tr>
                  ) : paged.map(rt => (
                    <tr key={rt.id}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td className="text-strong">{rt.name}</td>
                      <td>{rt.region || <span style={{ color: 'var(--text-3)' }}>—</span>}</td>
                      <td>{rt.rep_name}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(rt)}>Edit</button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onDelete(rt.id)}
                          title="Delete route"
                          aria-label="Delete route"
                          style={{ marginLeft: 6 }}
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                            <path d="M10 11v6M14 11v6"/>
                            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                          </svg>
                        </button>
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
              {search ? 'No routes match your search' : 'No routes yet'}
            </div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(rt => (
                  <div key={rt.id} className="supplier-card" style={{ borderLeft: '3px solid var(--accent)' }}>
                    <div className="supplier-card-header">
                      <span className="supplier-card-name">{rt.name}</span>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(rt)}>Edit</button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onDelete(rt.id)}
                          title="Delete route"
                          aria-label="Delete route"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                            <path d="M10 11v6M14 11v6"/>
                            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                          </svg>
                        </button>
                      </div>
                    </div>
                    <div className="supplier-card-row"><span className="label">Region</span><span>{rt.region || '—'}</span></div>
                    <div className="supplier-card-row"><span className="label">Rep</span><span>{rt.rep_name}</span></div>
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
