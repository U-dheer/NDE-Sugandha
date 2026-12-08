import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { usersApi } from '../services/users';
import { MODULE_GROUPS, MODULE_LABELS, ROLE_DEFAULTS, SUB_MODULES } from '../utils/permissions';
import { useFormDraft } from '../utils';

const ROLE_BADGE = {
  admin:      'badge-danger',
  warehouse:  'badge-info',
  sales_rep:  'badge-success',
  agent:      'badge-warning',
  accountant: 'badge-neutral',
};

const ROLE_LABEL = {
  admin:      'Administrator',
  warehouse:  'Warehouse',
  sales_rep:  'Sales Rep',
  agent:      'Agent',
  accountant: 'Accountant',
};

const emptyCreate = { username: '', email: '', fullName: '', password: '', roleId: '' };
const emptyEdit   = { username: '', fullName: '', email: '', roleId: '', isActive: true };
const emptyReset  = { newPassword: '', confirm: '' };

const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);

export default function Users() {
  const { user: me }    = useAuth();
  const confirm         = useConfirm();
  const toast           = useToast();

  const [users,   setUsers]   = useState([]);
  const [roles,   setRoles]   = useState([]);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');

  // Filters
  const [search,      setSearch]      = useState('');
  const [roleFilter,  setRoleFilter]  = useState('');
  const [statusFilter,setStatusFilter]= useState('active');
  const [page,  setPage]  = useState(1);
  const [rpp,   setRpp]   = useState(10);

  // Create drawer
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm, clearCreateForm] = useFormDraft('user-create', emptyCreate);
  const [createErr,  setCreateErr]  = useState('');
  const [creating,   setCreating]   = useState(false);
  const [showPwd,    setShowPwd]    = useState(false);

  // Edit drawer
  const [editOpen,       setEditOpen]       = useState(false);
  const [editId,         setEditId]         = useState(null);
  const [editForm,       setEditForm]       = useState(emptyEdit);
  const [editErr,        setEditErr]        = useState('');
  const [editing,        setEditing]        = useState(false);
  // Permissions inside edit drawer
  const [permChecked,    setPermChecked]    = useState({});   // module → true/false
  const [roleDefaults,   setRoleDefaults]   = useState([]);
  const [permLoading,    setPermLoading]    = useState(false);
  const [permExpanded,   setPermExpanded]   = useState(false);

  // Reset password modal
  const [resetOpen, setResetOpen] = useState(false);
  const [resetId,   setResetId]   = useState(null);
  const [resetName, setResetName] = useState('');
  const [resetForm, setResetForm] = useState(emptyReset);
  const [resetErr,  setResetErr]  = useState('');
  const [resetting, setResetting] = useState(false);
  const [showNew,   setShowNew]   = useState(false);

  // Passcode modal
  const [pcOpen,    setPcOpen]    = useState(false);
  const [pcId,      setPcId]      = useState(null);
  const [pcName,    setPcName]    = useState('');
  const [pcCode,    setPcCode]    = useState('');
  const [pcErr,     setPcErr]     = useState('');
  const [pcSaving,  setPcSaving]  = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [uRes, rRes] = await Promise.all([usersApi.list(), usersApi.listRoles()]);
      setUsers(uRes.data.users || []);
      setRoles(rRes.data.roles || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load users');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const filtered = useMemo(() => users
    .filter(u => roleFilter  === '' || u.role === roleFilter)
    .filter(u => statusFilter === 'active' ? u.is_active : statusFilter === 'inactive' ? !u.is_active : true)
    .filter(u => !search.trim() || `${u.full_name} ${u.username} ${u.email}`.toLowerCase().includes(search.toLowerCase())),
    [users, search, roleFilter, statusFilter]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  // ── Create ──────────────────────────────────────────────────────────────────
  const openCreate = () => { setCreateErr(''); setShowPwd(false); setCreateOpen(true); };

  const submitCreate = async (e) => {
    e.preventDefault(); setCreating(true); setCreateErr('');
    try {
      await usersApi.create({
        username: createForm.username,
        email:    createForm.email,
        fullName: createForm.fullName,
        password: createForm.password,
        roleId:   parseInt(createForm.roleId, 10),
      });
      toast('User created successfully', 'success');
      clearCreateForm(); setCreateOpen(false); await load();
    } catch (err) {
      setCreateErr(err.response?.data?.message || err.response?.data?.errors?.[0]?.message || 'Create failed');
    } finally { setCreating(false); }
  };

  // ── Edit ─────────────────────────────────────────────────────────────────────
  const openEdit = async (u) => {
    setEditId(u.id);
    setEditForm({ username: u.username, fullName: u.full_name, email: u.email, roleId: String(u.role_id), isActive: u.is_active });
    setEditErr(''); setPermExpanded(false);
    setEditOpen(true);

    // Load current permissions
    setPermLoading(true);
    try {
      const res = await usersApi.getPermissions(u.id);
      const { roleDefaults: rd, effective } = res.data;
      setRoleDefaults(rd);
      // Build checked map from effective list
      const checked = {};
      effective.forEach(m => { checked[m] = true; });
      setPermChecked(checked);
    } catch {
      // fallback: use role defaults
      const rd = ROLE_DEFAULTS[u.role] || [];
      setRoleDefaults(rd);
      const checked = {};
      rd.forEach(m => { checked[m] = true; });
      setPermChecked(checked);
    } finally { setPermLoading(false); }
  };

  // When role changes in edit form, reset permissions to new role defaults
  const onEditRoleChange = (newRoleId) => {
    set('edit', 'roleId', newRoleId);
    const roleName = roles.find(r => String(r.id) === newRoleId)?.name || '';
    const rd = ROLE_DEFAULTS[roleName] || [];
    setRoleDefaults(rd);
    const checked = {};
    rd.forEach(m => { checked[m] = true; });
    setPermChecked(checked);
  };

  const togglePerm = (module) => {
    setPermChecked(prev => ({ ...prev, [module]: !prev[module] }));
  };

  const submitEdit = async (e) => {
    e.preventDefault(); setEditing(true); setEditErr('');
    try {
      // 1. Update user profile + role
      await usersApi.update(editId, {
        username: editForm.username,
        fullName: editForm.fullName,
        email:    editForm.email,
        roleId:   parseInt(editForm.roleId, 10),
        isActive: editForm.isActive,
      });

      // 2. Compute and save permission overrides vs role defaults
      const roleName = roles.find(r => String(r.id) === editForm.roleId)?.name || '';
      const rd = new Set(ROLE_DEFAULTS[roleName] || []);
      const overrides = {};
      for (const [mod, allowed] of Object.entries(permChecked)) {
        const isDefault = rd.has(mod);
        if (allowed && !isDefault) overrides[mod] = true;   // granted extra
        if (!allowed && isDefault) overrides[mod] = false;  // revoked default
      }
      await usersApi.updatePermissions(editId, overrides);
      toast('User updated', 'success');
      setEditOpen(false); await load();
    } catch (err) {
      setEditErr(err.response?.data?.message || 'Update failed');
    } finally { setEditing(false); }
  };

  // ── Deactivate / Activate quick toggle ───────────────────────────────────────
  const toggleActive = async (u) => {
    const action = u.is_active ? 'Deactivate' : 'Activate';
    const ok = await confirm({
      title:        `${action} ${u.full_name}`,
      message:      u.is_active
        ? `${u.full_name} will no longer be able to log in.`
        : `${u.full_name} will be able to log in again.`,
      confirmLabel: action,
      variant:      u.is_active ? 'danger' : 'default',
    });
    if (!ok) return;
    try {
      await usersApi.update(u.id, { isActive: !u.is_active });
      toast(`${u.full_name} ${u.is_active ? 'deactivated' : 'activated'}`, u.is_active ? 'warning' : 'success');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Update failed');
    }
  };

  // ── Delete ───────────────────────────────────────────────────────────────────
  const deleteUser = async (u) => {
    const ok = await confirm({
      title:        `Delete ${u.full_name}`,
      message:      `Permanently delete this account? This cannot be undone. If the user has records linked to their account, deletion will be blocked.`,
      confirmLabel: 'Delete',
      variant:      'danger',
    });
    if (!ok) return;
    try {
      await usersApi.remove(u.id);
      toast('User deleted', 'success');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Delete failed');
    }
  };

  // ── Reset password ───────────────────────────────────────────────────────────
  const openReset = (u) => {
    setResetId(u.id); setResetName(u.full_name);
    setResetForm(emptyReset); setResetErr(''); setShowNew(false); setResetOpen(true);
  };

  // ── Passcode management ──────────────────────────────────────────────────────
  const openPasscode = (u) => {
    setPcId(u.id); setPcName(u.full_name);
    setPcCode(''); setPcErr(''); setPcOpen(true);
  };

  const submitPasscode = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(pcCode)) {
      setPcErr('Passcode must be exactly 6 digits (numbers only).');
      return;
    }
    setPcSaving(true); setPcErr('');
    try {
      await usersApi.setPasscode(pcId, pcCode);
      toast(`Passcode set for ${pcName}`, 'success');
      setPcOpen(false); await load();
    } catch (err) {
      setPcErr(err.response?.data?.message || 'Failed to set passcode');
    } finally { setPcSaving(false); }
  };

  const removePasscode = async (u) => {
    const ok = await confirm({
      title:        `Remove Passcode — ${u.full_name}`,
      message:      `${u.full_name} will no longer be able to sign in with a passcode.`,
      confirmLabel: 'Remove',
      variant:      'danger',
    });
    if (!ok) return;
    try {
      await usersApi.removePasscode(u.id);
      toast(`Passcode removed for ${u.full_name}`, 'warning');
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to remove passcode');
    }
  };

  const submitReset = async (e) => {
    e.preventDefault();
    if (resetForm.newPassword !== resetForm.confirm) {
      setResetErr('Passwords do not match'); return;
    }
    setResetting(true); setResetErr('');
    try {
      await usersApi.resetPassword(resetId, resetForm.newPassword);
      toast(`Password reset for ${resetName}`, 'success');
      setResetOpen(false);
    } catch (err) {
      setResetErr(err.response?.data?.message || 'Reset failed');
    } finally { setResetting(false); }
  };

  const set    = (s, k, v) => s === 'create' ? setCreateForm(f => ({ ...f, [k]: v }))
                             : s === 'edit'   ? setEditForm(f => ({ ...f, [k]: v }))
                             :                  setResetForm(f => ({ ...f, [k]: v }));

  return (
    <Layout title="User Management">

      {/* ── Create drawer ── */}
      {createOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setCreateOpen(false)}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">New User</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setCreateOpen(false)}><CloseIcon /></button>
            </div>
            <form onSubmit={submitCreate} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">
                <div className="form-group">
                  <label className="form-label">Full Name *</label>
                  <input className="form-input" required value={createForm.fullName} onChange={e => set('create', 'fullName', e.target.value)} placeholder="e.g. Kamal Perera" />
                </div>
                <div className="form-group">
                  <label className="form-label">Username *</label>
                  <input className="form-input" required value={createForm.username} onChange={e => set('create', 'username', e.target.value.toLowerCase().replace(/\s/g, ''))} placeholder="e.g. kamal.perera" />
                </div>
                <div className="form-group">
                  <label className="form-label">Email *</label>
                  <input type="email" className="form-input" required value={createForm.email} onChange={e => set('create', 'email', e.target.value)} placeholder="kamal@company.com" />
                </div>
                <div className="form-group">
                  <label className="form-label">Role *</label>
                  <select className="form-select" required value={createForm.roleId} onChange={e => set('create', 'roleId', e.target.value)}>
                    <option value="">— Select role —</option>
                    {roles.map(r => (
                      <option key={r.id} value={r.id}>{ROLE_LABEL[r.name] || r.name} — {r.description}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Password * (min. 8 characters)</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      type={showPwd ? 'text' : 'password'}
                      className="form-input" required minLength={8}
                      value={createForm.password} onChange={e => set('create', 'password', e.target.value)}
                      placeholder="Min. 8 characters" style={{ paddingRight: 44 }}
                    />
                    <button type="button" onClick={() => setShowPwd(v => !v)}
                      style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 11 }}>
                      {showPwd ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>
                {createErr && (
                  <div className="alert alert-error">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {createErr}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="submit" className="btn btn-primary" disabled={creating} style={{ flex: 1 }}>
                  {creating ? <><div className="spinner" />Creating…</> : 'Create User'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setCreateOpen(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Edit drawer ── */}
      {editOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setEditOpen(false)}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">Edit User</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setEditOpen(false)}><CloseIcon /></button>
            </div>
            <form onSubmit={submitEdit} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">
                <div className="form-group">
                  <label className="form-label">Username *</label>
                  <input
                    className="form-input"
                    required
                    value={editForm.username}
                    onChange={e => set('edit', 'username', e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                    placeholder="lowercase, letters/numbers/_"
                    autoComplete="off"
                    style={{ fontFamily: 'monospace' }}
                  />
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>Login username — lowercase letters, numbers and underscores only</div>
                </div>
                <div className="form-group">
                  <label className="form-label">Full Name *</label>
                  <input className="form-input" required value={editForm.fullName} onChange={e => set('edit', 'fullName', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Email *</label>
                  <input type="email" className="form-input" required value={editForm.email} onChange={e => set('edit', 'email', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Role *</label>
                  <select className="form-select" required value={editForm.roleId}
                    onChange={e => onEditRoleChange(e.target.value)}
                    disabled={editId === me?.id}>
                    {roles.map(r => (
                      <option key={r.id} value={r.id}>{ROLE_LABEL[r.name] || r.name}</option>
                    ))}
                  </select>
                  {editId === me?.id && (
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>You cannot change your own role.</div>
                  )}
                </div>
                <div className="form-group">
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: editId === me?.id ? 'not-allowed' : 'pointer', fontSize: 13 }}>
                    <input type="checkbox" checked={editForm.isActive}
                      disabled={editId === me?.id}
                      onChange={e => set('edit', 'isActive', e.target.checked)} />
                    Account active
                  </label>
                  {editId === me?.id && (
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>You cannot deactivate your own account.</div>
                  )}
                </div>
                {/* ── Permissions panel ── */}
                <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14, marginTop: 4 }}>
                  <button type="button"
                    style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-1)', fontSize: 13, fontWeight: 600, padding: 0, width: '100%', justifyContent: 'space-between' }}
                    onClick={() => setPermExpanded(v => !v)}>
                    <span>Module Permissions</span>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                      style={{ transform: permExpanded ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }}>
                      <polyline points="6 9 12 15 18 9"/>
                    </svg>
                  </button>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                    Tick = can access · Untick = blocked. Greyed = role default.
                  </div>

                  {permExpanded && (
                    <div style={{ marginTop: 12 }}>
                      {permLoading ? (
                        <div style={{ textAlign: 'center', color: 'var(--text-3)', padding: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div className="spinner" /> Loading permissions…
                        </div>
                      ) : (
                        MODULE_GROUPS.map(group => (
                          <div key={group.label} style={{ marginBottom: 14 }}>
                            <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>
                              {group.label}
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                              {group.modules.map(mod => {
                                const isDefault    = roleDefaults.includes(mod);
                                const isChecked    = !!permChecked[mod];
                                const isOverridden = isChecked !== isDefault;
                                const subMods      = SUB_MODULES[mod] || [];
                                return (
                                  <div key={mod}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
                                      <input
                                        type="checkbox"
                                        checked={isChecked}
                                        onChange={() => togglePerm(mod)}
                                      />
                                      <span style={{ color: isOverridden ? 'var(--accent)' : 'var(--text-2)', fontWeight: isOverridden ? 600 : 400 }}>
                                        {MODULE_LABELS[mod] || mod}
                                      </span>
                                      {isOverridden && (
                                        <span style={{ fontSize: 10, color: isChecked ? 'var(--success)' : 'var(--danger)', fontWeight: 700 }}>
                                          {isChecked ? '+ granted' : '− revoked'}
                                        </span>
                                      )}
                                    </label>
                                    {isChecked && subMods.length > 0 && (
                                      <div style={{ paddingLeft: 24, marginTop: 4, display: 'flex', flexDirection: 'column', gap: 4 }}>
                                        {subMods.map(sub => {
                                          const subChecked = !!permChecked[sub.key];
                                          return (
                                            <label key={sub.key} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
                                              <input
                                                type="checkbox"
                                                checked={subChecked}
                                                onChange={() => togglePerm(sub.key)}
                                              />
                                              <span style={{ color: subChecked ? 'var(--accent)' : 'var(--text-3)', fontWeight: subChecked ? 600 : 400 }}>
                                                {sub.label}
                                              </span>
                                              {subChecked && (
                                                <span style={{ fontSize: 10, color: 'var(--success)', fontWeight: 700 }}>+ granted</span>
                                              )}
                                            </label>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {editErr && (
                  <div className="alert alert-error">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {editErr}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="submit" className="btn btn-primary" disabled={editing} style={{ flex: 1 }}>
                  {editing ? <><div className="spinner" />Saving…</> : 'Save Changes'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setEditOpen(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Reset password modal ── */}
      {resetOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setResetOpen(false)}>
          <div className="drawer" style={{ maxWidth: 420 }}>
            <div className="drawer-header">
              <span className="drawer-title">Reset Password</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setResetOpen(false)}><CloseIcon /></button>
            </div>
            <form onSubmit={submitReset}>
              <div className="drawer-body">
                <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 14 }}>
                  Setting a new password for <strong>{resetName}</strong>. They will be logged out and must sign in again.
                </p>
                <div className="form-group">
                  <label className="form-label">New Password *</label>
                  <div style={{ position: 'relative' }}>
                    <input type={showNew ? 'text' : 'password'} className="form-input" required minLength={8}
                      value={resetForm.newPassword} onChange={e => set('reset', 'newPassword', e.target.value)}
                      placeholder="Min. 8 characters" style={{ paddingRight: 44 }} />
                    <button type="button" onClick={() => setShowNew(v => !v)}
                      style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 11 }}>
                      {showNew ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>
                <div className="form-group">
                  <label className="form-label">Confirm Password *</label>
                  <input type="password" className="form-input" required minLength={8}
                    value={resetForm.confirm} onChange={e => set('reset', 'confirm', e.target.value)}
                    placeholder="Repeat password" />
                </div>
                {resetErr && (
                  <div className="alert alert-error">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {resetErr}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="submit" className="btn btn-primary" disabled={resetting} style={{ flex: 1 }}>
                  {resetting ? <><div className="spinner" />Resetting…</> : 'Reset Password'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setResetOpen(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Passcode modal ── */}
      {pcOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setPcOpen(false)}>
          <div className="drawer" style={{ maxWidth: 420 }}>
            <div className="drawer-header">
              <span className="drawer-title">Set Passcode</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setPcOpen(false)}><CloseIcon /></button>
            </div>
            <form onSubmit={submitPasscode}>
              <div className="drawer-body">
                <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 16 }}>
                  Setting a 6-digit passcode for <strong>{pcName}</strong>. They can use it to sign in from the login screen.
                </p>
                <div className="form-group">
                  <label className="form-label">6-Digit Passcode *</label>
                  <input
                    className="form-input"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    autoFocus
                    value={pcCode}
                    onChange={e => { setPcCode(e.target.value.replace(/\D/g, '').slice(0, 6)); if (pcErr) setPcErr(''); }}
                    placeholder="e.g. 123456"
                    style={{ fontFamily: 'monospace', letterSpacing: '0.3em', fontSize: 20, textAlign: 'center' }}
                  />
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                    Digits only · exactly 6 characters
                  </div>
                </div>
                {/* Visual dot indicator */}
                <div style={{ display: 'flex', justifyContent: 'center', gap: 10, margin: '8px 0 4px' }}>
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} style={{
                      width: 11, height: 11, borderRadius: '50%',
                      border: `2px solid ${i < pcCode.length ? 'var(--accent)' : 'var(--border-light)'}`,
                      background: i < pcCode.length ? 'var(--accent)' : 'transparent',
                      boxShadow: i < pcCode.length ? '0 0 6px rgba(245,158,11,0.45)' : 'none',
                      transition: 'all 100ms',
                    }} />
                  ))}
                </div>
                {pcErr && (
                  <div className="alert alert-error" style={{ marginTop: 12 }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {pcErr}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="submit" className="btn btn-primary" disabled={pcSaving || pcCode.length !== 6} style={{ flex: 1 }}>
                  {pcSaving ? <><div className="spinner" />Saving…</> : 'Set Passcode'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setPcOpen(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>User Management</h2>
          <p>Create accounts, assign roles, and manage access</p>
        </div>
        <button className="btn btn-primary" onClick={openCreate}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          New User
        </button>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── Role info cards ── */}
      <div className="role-summary-grid">
        {roles.map(r => {
          const count = users.filter(u => u.role === r.name && u.is_active).length;
          return (
            <div key={r.id} className="stat-card" style={{ padding: '10px 14px', cursor: 'pointer', border: roleFilter === r.name ? '1px solid var(--accent)' : undefined }}
              onClick={() => setRoleFilter(prev => prev === r.name ? '' : r.name)}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span className={`badge ${ROLE_BADGE[r.name] || 'badge-neutral'}`} style={{ fontSize: 10 }}>{ROLE_LABEL[r.name] || r.name}</span>
                <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-1)' }}>{count}</span>
              </div>
              <div className="stat-label">{r.description}</div>
            </div>
          );
        })}
      </div>

      {/* ── Filters ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div className="page-filter-row">
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input className="form-input" placeholder="Search name, username or email…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          <select className="form-select" style={{ flex: '0 0 160px' }} value={roleFilter} onChange={e => { setRoleFilter(e.target.value); setPage(1); }}>
            <option value="">All roles</option>
            {roles.map(r => <option key={r.id} value={r.name}>{ROLE_LABEL[r.name] || r.name}</option>)}
          </select>
          <select className="form-select" style={{ flex: '0 0 140px' }} value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setPage(1); }}>
            <option value="active">Active only</option>
            <option value="inactive">Inactive only</option>
            <option value="all">All users</option>
          </select>
        </div>
      </div>

      {/* ── Desktop table ── */}
      <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <div className="spinner" /> Loading users…
          </div>
        ) : (
          <>
            <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="card-title">Users</span>
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{filtered.length} user{filtered.length !== 1 ? 's' : ''}</span>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Full Name</th>
                    <th>Username</th>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Last Login</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={7} className="table-empty">
                      {search || roleFilter || statusFilter !== 'active' ? 'No users match your filters' : 'No users found'}
                    </td></tr>
                  ) : paged.map(u => (
                    <tr key={u.id}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{
                            width: 32, height: 32, borderRadius: '50%',
                            background: 'var(--accent)', color: '#000',
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: 12, fontWeight: 700, flexShrink: 0,
                          }}>
                            {u.full_name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}
                          </div>
                          <span className="text-strong">{u.full_name}{u.id === me?.id && <span style={{ fontSize: 10, color: 'var(--text-3)', marginLeft: 6 }}>(you)</span>}</span>
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>
                        {u.username}
                        {u.has_passcode && (
                          <span title="Passcode enabled" style={{
                            display: 'inline-flex', alignItems: 'center', marginLeft: 6,
                            fontSize: 10, fontWeight: 700, letterSpacing: '0.04em',
                            color: 'var(--success-text)',
                            background: 'var(--success-bg)',
                            border: '1px solid var(--success-border)',
                            borderRadius: 4, padding: '1px 5px',
                          }}>PIN</span>
                        )}
                      </td>
                      <td style={{ fontSize: 12 }}>{u.email}</td>
                      <td><span className={`badge ${ROLE_BADGE[u.role] || 'badge-neutral'}`}>{ROLE_LABEL[u.role] || u.role}</span></td>
                      <td className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>
                        {u.last_login ? new Date(u.last_login).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
                      </td>
                      <td>
                        <span className={`badge ${u.is_active ? 'badge-success' : 'badge-neutral'}`}>
                          {u.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button className="btn btn-ghost btn-sm" style={{ marginRight: 4 }} onClick={() => openEdit(u)}>Edit</button>
                        <button className="btn btn-ghost btn-sm" style={{ marginRight: 4 }} onClick={() => openReset(u)}>Reset pwd</button>
                        <button className="btn btn-ghost btn-sm" style={{ marginRight: 4 }} onClick={() => openPasscode(u)}
                          title={u.has_passcode ? 'Change passcode' : 'Set passcode'}>
                          {u.has_passcode ? 'Passcode ✓' : 'Set PIN'}
                        </button>
                        {u.has_passcode && (
                          <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)', marginRight: 4 }}
                            onClick={() => removePasscode(u)} title="Remove passcode">
                            Remove PIN
                          </button>
                        )}
                        {u.id !== me?.id && (
                          <>
                            <button className="btn btn-ghost btn-sm"
                              onClick={() => toggleActive(u)}
                              style={{ color: u.is_active ? 'var(--danger)' : 'var(--success)', marginRight: 4 }}>
                              {u.is_active ? 'Deactivate' : 'Activate'}
                            </button>
                            <button className="btn btn-ghost btn-sm"
                              style={{ color: 'var(--danger)' }}
                              onClick={() => deleteUser(u)}
                              title="Delete user">
                              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="3 6 5 6 21 6"/>
                                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                                <path d="M10 11v6M14 11v6"/>
                                <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                              </svg>
                            </button>
                          </>
                        )}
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
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>No users match your filters</div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(u => (
                  <div key={u.id} className="supplier-card"
                    style={{ borderLeft: `3px solid ${u.is_active ? 'var(--success)' : 'var(--text-3)'}` }}>
                    <div className="supplier-card-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div style={{ width: 30, height: 30, borderRadius: '50%', background: 'var(--accent)', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
                          {u.full_name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}
                        </div>
                        <span className="supplier-card-name">{u.full_name}</span>
                      </div>
                      <span className={`badge ${ROLE_BADGE[u.role] || 'badge-neutral'}`} style={{ fontSize: 10 }}>{ROLE_LABEL[u.role] || u.role}</span>
                    </div>
                    <div className="supplier-card-row"><span className="label">Username</span><span className="mono">{u.username}</span></div>
                    <div className="supplier-card-row"><span className="label">Email</span><span style={{ fontSize: 12 }}>{u.email}</span></div>
                    <div className="supplier-card-row">
                      <span className="label">Status</span>
                      <span className={`badge ${u.is_active ? 'badge-success' : 'badge-neutral'}`}>{u.is_active ? 'Active' : 'Inactive'}</span>
                    </div>
                    <div className="mobile-action-grid">
                      <button className="btn btn-ghost btn-sm" onClick={() => openEdit(u)}>Edit</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => openReset(u)}>Reset pwd</button>
                      <button className="btn btn-ghost btn-sm" onClick={() => openPasscode(u)}>
                        {u.has_passcode ? 'Passcode ✓' : 'Set PIN'}
                      </button>
                      {u.has_passcode && (
                        <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}
                          onClick={() => removePasscode(u)}>Remove PIN</button>
                      )}
                      {u.id !== me?.id && (
                        <>
                          <button className="btn btn-ghost btn-sm" style={{ color: u.is_active ? 'var(--danger)' : 'var(--success)' }}
                            onClick={() => toggleActive(u)}>
                            {u.is_active ? 'Deactivate' : 'Activate'}
                          </button>
                          <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}
                            onClick={() => deleteUser(u)} title="Delete user">
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="3 6 5 6 21 6"/>
                              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                              <path d="M10 11v6M14 11v6"/>
                              <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                            </svg>
                          </button>
                        </>
                      )}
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
