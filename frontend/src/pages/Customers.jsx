import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useConfirm } from '../components/ConfirmDialog';
import { customerApi, customerCategoryApi } from '../services/day6';
import { useFormDraft } from '../utils';

const emptyForm = { name: '', email: '', phone: '', address: '', categoryId: '', creditLimit: '' };

export default function Customers() {
  const confirm = useConfirm();
  const [searchParams] = useSearchParams();

  const [customers,   setCustomers]   = useState([]);
  const [categories,  setCategories]  = useState([]);
  const [loading,     setLoading]     = useState(false);
  const [error,       setError]       = useState('');

  // Filters
  const [search,        setSearch]        = useState('');
  const [categoryFilter,setCategoryFilter] = useState('');
  const [overdueFilter, setOverdueFilter]  = useState('');
  const [activeOnly,    setActiveOnly]     = useState(true);

  // Pagination
  const [page, setPage] = useState(1);
  const [rpp,  setRpp]  = useState(10);

  // Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editId,     setEditId]     = useState(null);
  const [cForm, setCForm, clearCForm] = useFormDraft('customer-create', emptyForm);
  const [eForm, setEForm]             = useState(emptyForm);
  const form    = editId ? eForm : cForm;
  const setForm = editId ? setEForm : setCForm;
  const [saving,     setSaving]     = useState(false);
  const [saveError,  setSaveError]  = useState('');

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [custRes, catRes] = await Promise.all([
        customerApi.list({ is_active: activeOnly ? 'true' : undefined }),
        customerCategoryApi.list({ is_active: 'true' }),
      ]);
      setCustomers(custRes.data.customers || []);
      setCategories(catRes.data.categories || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load customers');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [activeOnly]);

  useEffect(() => {
    if (searchParams.get('overdue') === 'true') setOverdueFilter('true');
  }, [searchParams]);

  const filtered = useMemo(() => customers
    .filter(c => !categoryFilter || String(c.category_id) === categoryFilter)
    .filter(c => overdueFilter === '' ? true : overdueFilter === 'true' ? c.is_overdue : !c.is_overdue)
    .filter(c => !search.trim() || c.name.toLowerCase().includes(search.toLowerCase()) ||
      (c.phone || '').includes(search) || (c.email || '').toLowerCase().includes(search.toLowerCase())),
    [customers, search, categoryFilter, overdueFilter]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  const openCreate = () => {
    setEditId(null); setSaveError(''); setDrawerOpen(true);
  };

  const openEdit = (c) => {
    setEditId(c.id);
    setEForm({
      name:        c.name || '',
      email:       c.email || '',
      phone:       c.phone || '',
      address:     c.address || '',
      categoryId:  String(c.category_id),
      creditLimit: String(c.credit_limit ?? ''),
    });
    setSaveError(''); setDrawerOpen(true);
  };

  const closeDrawer = () => { setDrawerOpen(false); setSaveError(''); };

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setSaveError('');
    try {
      const payload = {
        name:        form.name,
        email:       form.email || undefined,
        phone:       form.phone || undefined,
        address:     form.address || undefined,
        categoryId:  parseInt(form.categoryId, 10),
        creditLimit: form.creditLimit === '' ? undefined : parseFloat(form.creditLimit),
      };
      if (editId) {
        await customerApi.update(editId, payload);
      } else {
        await customerApi.create(payload);
        clearCForm();
      }
      closeDrawer();
      await load();
    } catch (err) {
      setSaveError(err.response?.data?.message || 'Save failed');
    } finally { setSaving(false); }
  };

  const onDeactivate = async (id, name) => {
    const ok = await confirm({
      title: 'Deactivate Customer',
      message: `"${name}" will be hidden from active lists. Historical data is kept.`,
      confirmLabel: 'Deactivate',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await customerApi.deactivate(id);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to deactivate customer');
    }
  };

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  return (
    <Layout title="Customers">

      {/* ── Drawer ── */}
      {drawerOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && closeDrawer()}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">{editId ? 'Edit Customer' : 'New Customer'}</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={closeDrawer}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <form onSubmit={onSubmit} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">
                <div className="form-group">
                  <label className="form-label">Name *</label>
                  <input className="form-input" required value={form.name} onChange={e => set('name', e.target.value)} placeholder="Customer name" />
                </div>
                <div className="form-group">
                  <label className="form-label">Category *</label>
                  <select className="form-select" required value={form.categoryId} onChange={e => set('categoryId', e.target.value)}>
                    <option value="">— Select category —</option>
                    {categories.map(c => (
                      <option key={c.id} value={c.id}>{c.name} ({c.default_discount_percent}% discount)</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Credit Limit (LKR)</label>
                  <input type="number" min="0" step="0.01" className="form-input"
                    value={form.creditLimit} onChange={e => set('creditLimit', e.target.value)} placeholder="0.00" />
                </div>
                <div className="form-group">
                  <label className="form-label">Phone</label>
                  <input className="form-input" value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="+94 77 000 0000" />
                </div>
                <div className="form-group">
                  <label className="form-label">Email</label>
                  <input type="email" className="form-input" value={form.email} onChange={e => set('email', e.target.value)} placeholder="customer@email.com" />
                </div>
                <div className="form-group">
                  <label className="form-label">Address</label>
                  <textarea className="form-textarea" rows={3} value={form.address} onChange={e => set('address', e.target.value)} placeholder="Street, city…" />
                </div>
                {saveError && (
                  <div className="alert alert-error">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {saveError}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="submit" className="btn btn-primary" disabled={saving} style={{ flex: 1 }}>
                  {saving ? <><div className="spinner" />Saving…</> : editId ? 'Save Changes' : 'Create Customer'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={closeDrawer}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Customers</h2>
          <p>Manage customer accounts, credit limits and overdue status</p>
        </div>
        <div className="page-header-actions">
          <button className="btn btn-primary" onClick={openCreate}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            New Customer
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── Filters ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div className="page-filter-row">
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input className="form-input" placeholder="Search name, phone or email…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          <select className="form-select" style={{ flex: '0 0 160px' }} value={categoryFilter}
            onChange={e => { setCategoryFilter(e.target.value); setPage(1); }}>
            <option value="">All categories</option>
            {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="form-select" style={{ flex: '0 0 150px' }} value={overdueFilter}
            onChange={e => { setOverdueFilter(e.target.value); setPage(1); }}>
            <option value="">Any status</option>
            <option value="true">Overdue only</option>
            <option value="false">Not overdue</option>
          </select>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'var(--text-2)', whiteSpace: 'nowrap', cursor: 'pointer' }}>
            <input type="checkbox" checked={activeOnly} onChange={e => { setActiveOnly(e.target.checked); setPage(1); }} />
            Active only
          </label>
        </div>
      </div>

      {/* ── Desktop table ── */}
      <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="card-title">Customers</span>
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{filtered.length} record{filtered.length !== 1 ? 's' : ''}</span>
        </div>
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
                    <th>Category</th>
                    <th>Phone</th>
                    <th>Email</th>
                    <th style={{ textAlign: 'right' }}>Credit Limit</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={7} className="table-empty">
                      {search || categoryFilter || overdueFilter ? 'No customers match your filters' : 'No customers found'}
                    </td></tr>
                  ) : paged.map(c => (
                    <tr key={c.id}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td>
                        <Link to={`/customers/${c.id}`} className="text-strong" style={{ color: 'var(--accent)', textDecoration: 'none' }}>
                          {c.name}
                        </Link>
                        {c.is_overdue && (
                          <span className="badge badge-danger" style={{ marginLeft: 8, fontSize: 10 }}>Overdue</span>
                        )}
                      </td>
                      <td style={{ fontSize: 13 }}>{c.category_name}</td>
                      <td className="mono" style={{ fontSize: 12 }}>{c.phone || <span className="text-muted">—</span>}</td>
                      <td style={{ fontSize: 12 }}>{c.email || <span className="text-muted">—</span>}</td>
                      <td style={{ textAlign: 'right', fontWeight: 600 }}>
                        {Number(c.credit_limit).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td>
                        {c.is_active
                          ? <span className="badge badge-success">Active</span>
                          : <span className="badge badge-neutral">Inactive</span>}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <Link to={`/customers/${c.id}`} className="btn btn-ghost btn-sm" style={{ marginRight: 4 }}>View</Link>
                        <button className="btn btn-ghost btn-sm" onClick={() => openEdit(c)}>Edit</button>
                        {c.is_active && (
                          <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}
                            onClick={() => onDeactivate(c.id, c.name)}>Deactivate</button>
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
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>
            {search || categoryFilter || overdueFilter ? 'No customers match your filters' : 'No customers found'}
          </div>
        ) : (
          <>
            <div className="supplier-cards">
              {paged.map(c => (
                <div key={c.id} className="supplier-card"
                  style={{ borderLeft: `3px solid ${c.is_overdue ? 'var(--danger)' : c.is_active ? 'var(--success)' : 'var(--border)'}` }}>
                  <div className="supplier-card-header">
                    <Link to={`/customers/${c.id}`} className="supplier-card-name" style={{ color: 'var(--accent)', textDecoration: 'none' }}>
                      {c.name}
                    </Link>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {c.is_overdue && <span className="badge badge-danger" style={{ fontSize: 10 }}>Overdue</span>}
                      {c.is_active
                        ? <span className="badge badge-success">Active</span>
                        : <span className="badge badge-neutral">Inactive</span>}
                    </div>
                  </div>
                  <div className="supplier-card-row"><span className="label">Category</span><span>{c.category_name}</span></div>
                  {c.phone && <div className="supplier-card-row"><span className="label">Phone</span><span className="mono">{c.phone}</span></div>}
                  {c.email && <div className="supplier-card-row"><span className="label">Email</span><span style={{ fontSize: 12 }}>{c.email}</span></div>}
                  <div className="supplier-card-row">
                    <span className="label">Credit Limit</span>
                    <span style={{ fontWeight: 600 }}>LKR {Number(c.credit_limit).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                  </div>
                  <div className="supplier-card-row" style={{ marginTop: 6, gap: 8 }}>
                    <Link to={`/customers/${c.id}`} className="btn btn-ghost btn-sm">View</Link>
                    <button className="btn btn-ghost btn-sm" onClick={() => openEdit(c)}>Edit</button>
                    {c.is_active && (
                      <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }}
                        onClick={() => onDeactivate(c.id, c.name)}>Deactivate</button>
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
