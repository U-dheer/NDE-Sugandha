import { useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { useConfirm } from '../components/ConfirmDialog';
import { productCategoriesApi } from '../services/day3';
import { useFormDraft } from '../utils';

const emptyForm = { name: '', description: '' };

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

export default function ProductCategories() {
  const confirm = useConfirm();
  const [categories, setCategories] = useState([]);
  const [loading, setLoading]       = useState(false);
  const [error, setError]           = useState('');
  const [saveError, setSaveError]   = useState('');
  const [cForm, setCForm, clearCForm] = useFormDraft('product-cat-create', emptyForm);
  const [eForm, setEForm]             = useState(emptyForm);
  const [editId, setEditId]         = useState(null);
  const form    = editId ? eForm : cForm;
  const setForm = editId ? setEForm : setCForm;
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [saving, setSaving]         = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await productCategoriesApi.list();
      setCategories(res.data.categories || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load categories');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openCreate = () => {
    setEditId(null);
    setSaveError('');
    setDrawerOpen(true);
  };

  const openEdit = (c) => {
    setEditId(c.id);
    setEForm({ name: c.name || '', description: c.description || '' });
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
        await productCategoriesApi.update(editId, form);
      } else {
        await productCategoriesApi.create(form);
        clearCForm();
      }
      closeDrawer();
      await load();
    } catch (err) {
      setSaveError(err.response?.data?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async (id, name) => {
    const ok = await confirm({
      title:        'Delete Category',
      message:      `"${name}" will be permanently deleted. Products using this category will lose their category assignment.`,
      confirmLabel: 'Delete',
      variant:      'danger',
    });
    if (!ok) return;
    try {
      await productCategoriesApi.delete(id);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Delete failed');
    }
  };

  return (
    <Layout title="Product Categories">
      {/* Drawer */}
      {drawerOpen && (
        <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) closeDrawer(); }}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">{editId ? 'Edit Category' : 'New Category'}</span>
              <button className="btn btn-ghost btn-icon btn-sm" onClick={closeDrawer}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                  <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
                </svg>
              </button>
            </div>
            <form onSubmit={onSubmit} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">
                <div className="form-group">
                  <label className="form-label">Category Name *</label>
                  <input
                    required
                    value={form.name}
                    onChange={e => setForm(p => ({ ...p, name: e.target.value }))}
                    className="form-input"
                    placeholder="e.g. Spices"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Description</label>
                  <textarea
                    value={form.description}
                    onChange={e => setForm(p => ({ ...p, description: e.target.value }))}
                    className="form-textarea"
                    placeholder="Optional description"
                    rows={3}
                  />
                </div>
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
                  {saving ? <><div className="spinner" />{editId ? 'Updating…' : 'Creating…'}</> : (editId ? 'Update Category' : 'Create Category')}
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
          <h2>Product Categories</h2>
          <p>Manage categories used to classify products</p>
        </div>
        <div className="page-header-actions">
          <button onClick={openCreate} className="btn btn-primary">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
            New Category
          </button>
        </div>
      </div>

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
          <div className="spinner" /> Loading categories…
        </div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Category Name</th>
                  <th>Description</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {categories.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="table-empty">No categories yet — create one to get started</td>
                  </tr>
                ) : categories.map((c, i) => (
                  <tr key={c.id}>
                    <td className="mono" style={{ color: 'var(--text-3)', width: '48px' }}>{i + 1}</td>
                    <td className="text-strong">{c.name}</td>
                    <td style={{ color: 'var(--text-2)' }}>{c.description || <span className="text-muted">—</span>}</td>
                    <td>
                      <span className={`badge ${c.is_active ? 'badge-success' : 'badge-neutral'}`}>
                        {c.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="mono">{new Date(c.created_at).toLocaleDateString('en-GB')}</td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px' }}>
                        <button onClick={() => openEdit(c)} className="btn btn-ghost btn-icon btn-sm" title="Edit">
                          <IconEdit />
                        </button>
                        <button onClick={() => onDelete(c.id, c.name)} className="btn btn-ghost btn-icon btn-sm" title="Delete" style={{ color: 'var(--danger, #ef4444)' }}>
                          <IconDelete />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Layout>
  );
}
