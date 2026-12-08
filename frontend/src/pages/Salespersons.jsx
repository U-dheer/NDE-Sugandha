import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useToast } from '../components/Toast';
import { salespersonApi } from '../services/day7';
import { usersApi } from '../services/users';

const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);

export default function Salespersons() {
  const toast = useToast();
  const navigate = useNavigate();
  const [rows,        setRows]        = useState([]);
  const [allUsers,    setAllUsers]    = useState([]);
  const [loading,     setLoading]     = useState(false);
  const [error,       setError]       = useState('');
  const [drawer,      setDrawer]      = useState(false);
  const [selectedUser,setSelectedUser]= useState('');
  const [kind,        setKind]        = useState('sales_rep');
  const [saveErr,     setSaveErr]     = useState('');
  const [saving,      setSaving]      = useState(false);
  const [search,      setSearch]      = useState('');
  const [page,        setPage]        = useState(1);
  const [rpp,         setRpp]         = useState(10);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [spRes, uRes] = await Promise.all([
        salespersonApi.list({}),
        usersApi.list(),
      ]);
      setRows(spRes.data.salespersons || []);
      setAllUsers(uRes.data.users || []);
    } catch (e) {
      setError(e.response?.data?.message || 'Failed to load');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  // Users with sales_rep or agent role who are not yet linked
  const linkedUserIds = new Set(rows.map(r => r.user_id));
  const eligibleUsers = allUsers.filter(
    u => (u.role === 'sales_rep' || u.role === 'agent') && u.is_active && !linkedUserIds.has(u.id)
  );

  const openDrawer = () => {
    setSelectedUser(''); setKind('sales_rep'); setSaveErr(''); setDrawer(true);
  };

  // Auto-set kind when user changes
  const onUserSelect = (userId) => {
    setSelectedUser(userId);
    if (userId) {
      const u = allUsers.find(x => String(x.id) === userId);
      if (u) setKind(u.role); // role is either 'sales_rep' or 'agent'
    }
  };

  const onCreate = async (e) => {
    e.preventDefault();
    if (!selectedUser) { setSaveErr('Please select a user'); return; }
    setSaving(true); setSaveErr('');
    try {
      await salespersonApi.create({ userId: parseInt(selectedUser, 10), kind });
      toast('Salesperson linked successfully', 'success');
      setDrawer(false);
      await load();
    } catch (err) {
      setSaveErr(err.response?.data?.message || 'Create failed');
    } finally { setSaving(false); }
  };

  const closeDrawer = () => { setDrawer(false); setSaveErr(''); };

  const filtered = useMemo(() =>
    rows.filter(r =>
      `${r.full_name} ${r.username} ${r.kind}`.toLowerCase().includes(search.toLowerCase())
    ),
    [rows, search]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  const selectedUserObj = allUsers.find(u => String(u.id) === selectedUser);

  return (
    <Layout title="Salespersons">

      {/* ── Drawer ── */}
      {drawer && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && closeDrawer()}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">Link User as Salesperson</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={closeDrawer}><CloseIcon /></button>
            </div>
            <form onSubmit={onCreate} style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div className="drawer-body">
                <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 16 }}>
                  Select a user with role <strong>Sales Rep</strong> or <strong>Agent</strong> to link them as a salesperson.
                  The kind is set automatically from their account role.
                </p>

                {eligibleUsers.length === 0 ? (
                  <div className="alert" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', fontSize: 13 }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0, opacity: 0.6 }}>
                      <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                    </svg>
                    No eligible users found. First create a user with the <strong>Sales Rep</strong> or <strong>Agent</strong> role in <a href="/users" style={{ color: 'var(--accent)' }}>User Management</a>.
                  </div>
                ) : (
                  <>
                    <div className="form-group">
                      <label className="form-label">Select User *</label>
                      <select className="form-select" required value={selectedUser} onChange={e => onUserSelect(e.target.value)}>
                        <option value="">— Select a user —</option>
                        {eligibleUsers.map(u => (
                          <option key={u.id} value={u.id}>
                            {u.full_name} (@{u.username}) — {u.role === 'sales_rep' ? 'Sales Rep' : 'Agent'}
                          </option>
                        ))}
                      </select>
                    </div>

                    {selectedUserObj && (
                      <div style={{ padding: '10px 14px', borderRadius: 'var(--r-md)', background: 'var(--surface-2)', border: '1px solid var(--border)', marginBottom: 4 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'var(--accent)', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 700, flexShrink: 0 }}>
                            {selectedUserObj.full_name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 14 }}>{selectedUserObj.full_name}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                              @{selectedUserObj.username} · {selectedUserObj.email}
                            </div>
                          </div>
                        </div>
                        <div style={{ marginTop: 10, display: 'flex', gap: 10 }}>
                          <div className="form-group" style={{ marginBottom: 0, flex: 1 }}>
                            <label className="form-label">Kind</label>
                            <select className="form-select" value={kind} onChange={e => setKind(e.target.value)}>
                              <option value="sales_rep">Sales Rep</option>
                              <option value="agent">Agent</option>
                            </select>
                            <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>Auto-set from role. Change only if needed.</div>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                )}

                {saveErr && (
                  <div className="alert alert-error" style={{ marginTop: 12 }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {saveErr}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="button" className="btn btn-ghost" onClick={closeDrawer}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving || eligibleUsers.length === 0}>
                  {saving ? <><div className="spinner" />Linking…</> : 'Link as Salesperson'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Salespersons</h2>
          <p>Agents and sales reps — click a row to open the full profile</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={openDrawer}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          Link User
        </button>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── Info banner if no eligible users ── */}
      {!loading && eligibleUsers.length === 0 && rows.length === 0 && (
        <div className="alert" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', marginBottom: 14, fontSize: 13 }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0, opacity: 0.6 }}>
            <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
          </svg>
          No salespersons yet. Go to <a href="/users" style={{ color: 'var(--accent)' }}>User Management</a> to create users with the <strong>Sales Rep</strong> or <strong>Agent</strong> role first.
        </div>
      )}

      {/* ── Search ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ position: 'relative' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input className="form-input" placeholder="Search by name, username or kind…" value={search}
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
                    <th>Name</th>
                    <th>Username</th>
                    <th>Email</th>
                    <th>Kind</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={6} className="table-empty">
                      {search ? 'No salespersons match your search' : 'No salespersons yet'}
                    </td></tr>
                  ) : paged.map(r => (
                    <tr key={r.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => navigate(`/salespersons/${r.id}`)}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'var(--accent)', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
                            {r.full_name?.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}
                          </div>
                          <span className="text-strong">{r.full_name}</span>
                        </div>
                      </td>
                      <td className="mono" style={{ color: 'var(--text-3)', fontSize: 12 }}>{r.username}</td>
                      <td style={{ fontSize: 12 }}>{r.email || <span className="text-muted">—</span>}</td>
                      <td>
                        <span className={`badge ${r.kind === 'agent' ? 'badge-warning' : 'badge-info'}`} style={{ textTransform: 'capitalize' }}>
                          {r.kind.replace('_', ' ')}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${r.is_active ? 'badge-success' : 'badge-neutral'}`}>
                          {r.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td onClick={e => e.stopPropagation()}>
                        <Link to={`/salespersons/${r.id}`} className="btn btn-ghost btn-sm">View profile</Link>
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
              {search ? 'No salespersons match your search' : 'No salespersons yet'}
            </div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(r => (
                  <div key={r.id} className="supplier-card" role="button" tabIndex={0}
                    onClick={() => navigate(`/salespersons/${r.id}`)}
                    onKeyDown={e => e.key === 'Enter' && navigate(`/salespersons/${r.id}`)}
                    style={{ borderLeft: `3px solid ${r.is_active ? 'var(--success)' : 'var(--text-3)'}`, cursor: 'pointer' }}>
                    <div className="supplier-card-header">
                      <span className="supplier-card-name">{r.full_name}</span>
                      <span className={`badge ${r.is_active ? 'badge-success' : 'badge-neutral'}`}>{r.is_active ? 'Active' : 'Inactive'}</span>
                    </div>
                    {r.rep_number && (
                      <div className="supplier-card-row">
                        <span className="label">Rep ID</span>
                        <span className="mono" style={{ fontWeight: 700, color: 'var(--primary)', letterSpacing: 1 }}>#{r.rep_number}</span>
                      </div>
                    )}
                    <div className="supplier-card-row"><span className="label">Username</span><span className="mono">{r.username}</span></div>
                    <div className="supplier-card-row">
                      <span className="label">Kind</span>
                      <span className={`badge ${r.kind === 'agent' ? 'badge-warning' : 'badge-info'}`} style={{ textTransform: 'capitalize' }}>
                        {r.kind.replace('_', ' ')}
                      </span>
                    </div>
                    <div style={{ marginTop: 8 }}>
                      <Link to={`/salespersons/${r.id}`} className="btn btn-ghost btn-sm" onClick={e => e.stopPropagation()}>View profile →</Link>
                    </div>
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
