import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { supplierApi } from '../services/day3';
import { useFormDraft } from '../utils';

const emptyForm = { name: '', contactPerson: '', phone: '', address: '', paymentTerms: '' };

const FIELD_LABELS = {
  name:          'Supplier Name',
  contactPerson: 'Contact Person',
  phone:         'Phone',
  address:       'Address',
  paymentTerms:  'Payment Terms',
};

const STATUS_OPTIONS = [
  { value: 'all',      label: 'All Suppliers' },
  { value: 'active',   label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
];

/* ── icon helpers ── */
const IconEdit = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
  </svg>
);
const IconDelete = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
    <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
  </svg>
);
const IconActivate = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
    <polyline points="22 4 12 14.01 9 11.01"/>
  </svg>
);
const IconDeactivate = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/>
  </svg>
);

export default function Suppliers() {
  const confirm = useConfirm();
  const toast   = useToast();
  const [suppliers, setSuppliers]       = useState([]);
  const [query, setQuery]               = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading]           = useState(false);
  const [error, setError]               = useState('');
  const [saveError, setSaveError]       = useState('');
  const [cForm, setCForm, clearCForm]   = useFormDraft('supplier-create', emptyForm);
  const [eForm, setEForm]               = useState(emptyForm);
  const [editId, setEditId]             = useState(null);
  const form    = editId ? eForm : cForm;
  const setForm = editId ? setEForm : setCForm;
  const [drawerOpen, setDrawerOpen]     = useState(false);
  const [saving, setSaving]             = useState(false);

  const loadSuppliers = async () => {
    setLoading(true);
    setError('');
    try {
      const params = { search: query };
      if (statusFilter === 'active')   params.is_active = 'true';
      if (statusFilter === 'inactive') params.is_active = 'false';
      const res = await supplierApi.list(params);
      setSuppliers(res.data.suppliers || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load suppliers');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadSuppliers(); }, [statusFilter]);

  const openCreate = () => {
    setEditId(null);
    setSaveError('');
    setDrawerOpen(true);
  };

  const openEdit = (s) => {
    setEditId(s.id);
    setEForm({
      name:          s.name || '',
      contactPerson: s.contact_person || '',
      phone:         s.phone || '',
      address:       s.address || '',
      paymentTerms:  s.payment_terms || '',
    });
    setSaveError('');
    setDrawerOpen(true);
  };

  const closeDrawer = () => { setDrawerOpen(false); setSaveError(''); };

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaveError('');
    try {
      if (editId) {
        await supplierApi.update(editId, form);
        toast('Supplier updated', 'success');
      } else {
        await supplierApi.create(form);
        toast('Supplier created successfully', 'success');
        clearCForm();
      }
      closeDrawer();
      await loadSuppliers();
    } catch (err) {
      setSaveError(err.response?.data?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const onDeactivate = async (id, name) => {
    const ok = await confirm({
      title:        'Deactivate Supplier',
      message:      `"${name}" will be marked inactive. You can reactivate them later.`,
      confirmLabel: 'Deactivate',
      variant:      'danger',
    });
    if (!ok) return;
    await supplierApi.deactivate(id);
    toast(`"${name}" deactivated`, 'warning');
    await loadSuppliers();
  };

  const onReactivate = async (id, name) => {
    const ok = await confirm({
      title:        'Reactivate Supplier',
      message:      `"${name}" will be marked active again.`,
      confirmLabel: 'Reactivate',
      variant:      'default',
    });
    if (!ok) return;
    await supplierApi.reactivate(id);
    toast(`"${name}" reactivated`, 'success');
    await loadSuppliers();
  };

  const onDelete = async (id, name) => {
    const ok = await confirm({
      title:        'Delete Supplier',
      message:      `"${name}" will be permanently deleted. This cannot be undone.`,
      confirmLabel: 'Delete',
      variant:      'danger',
    });
    if (!ok) return;
    try {
      await supplierApi.delete(id);
      toast('Supplier deleted', 'success');
      await loadSuppliers();
    } catch (err) {
      setError(err.response?.data?.message || 'Delete failed');
    }
  };

  const ActionButtons = ({ s }) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px' }}>
      <button onClick={() => openEdit(s)} className="btn btn-ghost btn-icon btn-sm" title="Edit">
        <IconEdit />
      </button>
      {s.is_active ? (
        <button onClick={() => onDeactivate(s.id, s.name)} className="btn btn-ghost btn-icon btn-sm" title="Deactivate" style={{ color: 'var(--warning, #f59e0b)' }}>
          <IconDeactivate />
        </button>
      ) : (
        <button onClick={() => onReactivate(s.id, s.name)} className="btn btn-ghost btn-icon btn-sm" title="Activate" style={{ color: 'var(--success, #10b981)' }}>
          <IconActivate />
        </button>
      )}
      <button onClick={() => onDelete(s.id, s.name)} className="btn btn-ghost btn-icon btn-sm" title="Delete" style={{ color: 'var(--danger, #ef4444)' }}>
        <IconDelete />
      </button>
    </div>
  );

  return (
    <Layout title="Suppliers">
      {/* Drawer */}
      {drawerOpen && (
        <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) closeDrawer(); }}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">{editId ? 'Edit Supplier' : 'New Supplier'}</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={closeDrawer} aria-label="Close">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
            <form onSubmit={onSubmit} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">
                {Object.keys(emptyForm).map((field) => (
                  <div key={field} className="form-group">
                    <label className="form-label">{FIELD_LABELS[field]}</label>
                    <input
                      value={form[field]}
                      onChange={(e) => setForm(p => ({ ...p, [field]: e.target.value }))}
                      className="form-input"
                      placeholder={FIELD_LABELS[field]}
                      required={field === 'name'}
                    />
                  </div>
                ))}
                {saveError && (
                  <div className="alert alert-error">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}>
                      <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/>
                    </svg>
                    {saveError}
                  </div>
                )}
              </div>
              <div className="drawer-footer">
                <button type="submit" disabled={saving} className="btn btn-primary" style={{ flex: 1 }}>
                  {saving ? <><div className="spinner" />{editId ? 'Updating…' : 'Creating…'}</> : (editId ? 'Update Supplier' : 'Create Supplier')}
                </button>
                <button type="button" onClick={closeDrawer} className="btn btn-ghost">Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Page header */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Supplier Master</h2>
          <p>Manage your supplier database</p>
        </div>
        <div className="page-header-actions">
          <button onClick={openCreate} className="btn btn-primary">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            New Supplier
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <div className="search-input-wrap">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadSuppliers()}
            placeholder="Search by name, contact, phone…"
            className="form-input"
          />
        </div>
        <button onClick={loadSuppliers} className="btn btn-secondary">Search</button>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="form-input"
          style={{ width: 'auto', minWidth: '140px' }}
        >
          {STATUS_OPTIONS.map(o => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      </div>

      {/* Error */}
      {error && (
        <div className="alert alert-error" style={{ marginBottom: '16px' }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/>
          </svg>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ padding: '48px', textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px' }}>
          <div className="spinner" /> Loading suppliers…
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Supplier Name</th>
                    <th>Contact Person</th>
                    <th>Phone</th>
                    <th>Payment Terms</th>
                    <th>Added Date</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="table-empty">
                        No suppliers found{query ? ` for "${query}"` : ''}
                      </td>
                    </tr>
                  ) : suppliers.map((s) => (
                    <tr key={s.id}>
                      <td className="text-strong">{s.name}</td>
                      <td>{s.contact_person || <span className="text-muted">—</span>}</td>
                      <td className="mono">{s.phone || <span className="text-muted">—</span>}</td>
                      <td>{s.payment_terms || <span className="text-muted">—</span>}</td>
                      <td className="mono">{s.created_at ? new Date(s.created_at).toLocaleDateString('en-GB') : <span className="text-muted">—</span>}</td>
                      <td>
                        <span className={`badge ${s.is_active ? 'badge-success' : 'badge-neutral'}`}>
                          {s.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td><ActionButtons s={s} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile cards */}
          <div className="show-mobile">
            {suppliers.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: '32px' }}>
                No suppliers found{query ? ` for "${query}"` : ''}
              </div>
            ) : (
              <div className="supplier-cards">
                {suppliers.map((s) => (
                  <div key={s.id} className="supplier-card">
                    <div className="supplier-card-header">
                      <span className="supplier-card-name">{s.name}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span className={`badge ${s.is_active ? 'badge-success' : 'badge-neutral'}`}>
                          {s.is_active ? 'Active' : 'Inactive'}
                        </span>
                        <ActionButtons s={s} />
                      </div>
                    </div>
                    {s.contact_person && (
                      <div className="supplier-card-row">
                        <span className="label">Contact</span>
                        <span>{s.contact_person}</span>
                      </div>
                    )}
                    {s.phone && (
                      <div className="supplier-card-row">
                        <span className="label">Phone</span>
                        <span className="mono">{s.phone}</span>
                      </div>
                    )}
                    {s.payment_terms && (
                      <div className="supplier-card-row">
                        <span className="label">Payment Terms</span>
                        <span>{s.payment_terms}</span>
                      </div>
                    )}
                    <div className="supplier-card-row">
                      <span className="label">Added</span>
                      <span className="mono">{s.created_at ? new Date(s.created_at).toLocaleDateString('en-GB') : '—'}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </Layout>
  );
}
