import { useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useConfirm } from '../components/ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { customerCategoryApi, creditSettingsApi } from '../services/day6';
import { useFormDraft } from '../utils';

const emptyCat = { name: '', defaultDiscountPercent: '0', creditLimit: '0' };

const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);

export default function CustomerCategories() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const confirm = useConfirm();

  const [categories,      setCategories]      = useState([]);
  const [graceDays,       setGraceDays]       = useState('');
  const [settlementOrder, setSettlementOrder] = useState('first_bill_first');
  const [discountCap,     setDiscountCap]     = useState('5');
  const [graceSaving,     setGraceSaving]     = useState(false);
  const [graceMsg,        setGraceMsg]        = useState('');
  const [loading,         setLoading]         = useState(false);
  const [error,           setError]           = useState('');
  const [saveError,       setSaveError]       = useState('');
  const [cForm, setCForm, clearCForm] = useFormDraft('customer-cat-create', emptyCat);
  const [eForm, setEForm]             = useState(emptyCat);
  const [editId,          setEditId]          = useState(null);
  const form    = editId ? eForm : cForm;
  const setForm = editId ? setEForm : setCForm;
  const [drawerOpen,      setDrawerOpen]      = useState(false);
  const [saving,          setSaving]          = useState(false);
  const [search,          setSearch]          = useState('');
  const [page,            setPage]            = useState(1);
  const [rpp,             setRpp]             = useState(10);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const [catRes, setRes] = await Promise.all([
        customerCategoryApi.list({}),
        isAdmin ? creditSettingsApi.get().catch(() => ({ data: { settings: {} } })) : Promise.resolve({ data: {} }),
      ]);
      setCategories(catRes.data.categories || []);
      if (isAdmin && setRes.data?.settings) {
        setGraceDays(String(setRes.data.settings.invoice_overdue_grace_days ?? 0));
        setSettlementOrder(setRes.data.settings.credit_note_settlement_order || 'first_bill_first');
        setDiscountCap(String(setRes.data.settings.default_max_additional_discount_percent ?? 5));
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [isAdmin]);

  const openCreate = () => { setEditId(null); setSaveError(''); setDrawerOpen(true); };
  const openEdit = (c) => {
    setEditId(c.id);
    setEForm({ name: c.name || '', defaultDiscountPercent: String(c.default_discount_percent ?? 0), creditLimit: String(c.credit_limit ?? 0) });
    setSaveError(''); setDrawerOpen(true);
  };
  const closeDrawer = () => { setDrawerOpen(false); setSaveError(''); };

  const onDeactivate = async (id) => {
    if (!isAdmin) return;
    const ok = await confirm({ title: 'Deactivate Category', message: 'This cannot be undone — the category cannot be reactivated.', confirmLabel: 'Deactivate', variant: 'danger' });
    if (!ok) return;
    setSaveError('');
    try {
      await customerCategoryApi.remove(id);
      await load();
    } catch (err) {
      setSaveError(err.response?.data?.message || 'Deactivate failed');
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSaving(true); setSaveError('');
    try {
      const payload = { name: form.name, defaultDiscountPercent: parseFloat(form.defaultDiscountPercent) || 0, creditLimit: parseFloat(form.creditLimit) || 0 };
      if (editId) { await customerCategoryApi.update(editId, payload); }
      else { await customerCategoryApi.create(payload); clearCForm(); }
      closeDrawer(); await load();
    } catch (err) {
      setSaveError(err.response?.data?.message || 'Save failed');
    } finally { setSaving(false); }
  };

  const saveGrace = async (e) => {
    e.preventDefault();
    if (!isAdmin) return;
    setGraceSaving(true); setGraceMsg('');
    try {
      await creditSettingsApi.update({
        invoiceOverdueGraceDays: parseInt(graceDays, 10),
        creditNoteSettlementOrder: settlementOrder,
        defaultMaxAdditionalDiscountPercent: parseFloat(discountCap),
      });
      setGraceMsg('Saved.');
      await load();
    } catch (err) {
      setGraceMsg(err.response?.data?.message || 'Could not save');
    } finally { setGraceSaving(false); }
  };

  const filtered = useMemo(() =>
    categories.filter(c => c.name.toLowerCase().includes(search.toLowerCase())),
    [categories, search]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  return (
    <Layout title="Customer Categories">

      {/* ── Drawer ── */}
      {drawerOpen && isAdmin && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && closeDrawer()}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">{editId ? 'Edit Category' : 'New Category'}</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={closeDrawer} aria-label="Close"><CloseIcon /></button>
            </div>
            <form onSubmit={onSubmit} style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <div className="drawer-body">
                <div className="form-group">
                  <label className="form-label">Name *</label>
                  <input className="form-input" value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} required />
                </div>
                <div className="form-group">
                  <label className="form-label">Default discount %</label>
                  <input type="number" min="0" max="100" step="0.01" className="form-input"
                    value={form.defaultDiscountPercent}
                    onChange={e => setForm(p => ({ ...p, defaultDiscountPercent: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Category Credit Limit (LKR)</label>
                  <input type="number" min="0" step="0.01" className="form-input"
                    value={form.creditLimit}
                    onChange={e => setForm(p => ({ ...p, creditLimit: e.target.value }))}
                    placeholder="0.00" />
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>Auto-applied when a shop is assigned this category</div>
                </div>
                {saveError && (
                  <div className="alert alert-error">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                    {saveError}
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
          <h2>Customer Categories</h2>
          <p>Manage customer tiers and default discounts</p>
        </div>
        {isAdmin && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            New Category
          </button>
        )}
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── Credit settings (admin only) ── */}
      {isAdmin && (
        <div className="card" style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>Credit &amp; Collections</div>
          <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 12 }}>
            Overdue flag uses grace days; credit notes apply to open invoices in the order chosen below.
          </p>
          <form onSubmit={saveGrace} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
            <div className="form-group" style={{ marginBottom: 0, flex: '0 0 160px' }}>
              <label className="form-label">Overdue grace (days)</label>
              <input type="number" min="0" max="3650" className="form-input" value={graceDays}
                onChange={e => setGraceDays(e.target.value)} />
            </div>
            <div className="form-group" style={{ marginBottom: 0, flex: '1 1 240px' }}>
              <label className="form-label">Credit note settlement order</label>
              <select className="form-select" value={settlementOrder} onChange={e => setSettlementOrder(e.target.value)}>
                <option value="first_bill_first">Oldest unpaid invoice first</option>
                <option value="last_bill_first">Newest unpaid invoice first</option>
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0, flex: '0 0 200px' }}>
              <label className="form-label">
                Default max additional discount (%)
                <span style={{ marginLeft: 6, fontSize: 10, background: '#fef3c7', color: '#92400e', padding: '1px 6px', borderRadius: 4, fontWeight: 700 }}>
                  applies when shop has no per-shop limit
                </span>
              </label>
              <input type="number" min="0" max="100" step="0.5" className="form-input" value={discountCap}
                onChange={e => setDiscountCap(e.target.value)} placeholder="5" />
            </div>
            <button type="submit" className="btn btn-primary" disabled={graceSaving}>{graceSaving ? 'Saving…' : 'Save Settings'}</button>
            {graceMsg && <span style={{ fontSize: 13, color: 'var(--text-2)', alignSelf: 'center' }}>{graceMsg}</span>}
          </form>
        </div>
      )}

      {/* ── Search ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ position: 'relative' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
            style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input className="form-input" placeholder="Search categories…" value={search}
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
                    <th>Default Discount</th>
                    <th style={{ textAlign: 'right' }}>Credit Limit (LKR)</th>
                    <th>Active</th>
                    {isAdmin && <th />}
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={isAdmin ? 5 : 4} className="table-empty">
                      {search ? 'No categories match your search' : 'No categories yet'}
                    </td></tr>
                  ) : paged.map(c => (
                    <tr key={c.id}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td className="text-strong">{c.name}</td>
                      <td>{c.default_discount_percent}%</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>
                        {Number(c.credit_limit ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td>
                        <span className={`badge ${c.is_active ? 'badge-success' : 'badge-neutral'}`}>
                          {c.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {isAdmin && (
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(c)}>Edit</button>
                          {c.is_active && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => onDeactivate(c.id)}
                              title="Deactivate category"
                              style={{ marginLeft: 6, color: '#ef4444' }}
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
                              </svg>
                            </button>
                          )}
                        </td>
                      )}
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
              {search ? 'No categories match your search' : 'No categories yet'}
            </div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(c => (
                  <div key={c.id} className="supplier-card"
                    style={{ borderLeft: `3px solid ${c.is_active ? 'var(--success)' : 'var(--text-3)'}` }}>
                    <div className="supplier-card-header">
                      <span className="supplier-card-name">{c.name}</span>
                      <span className={`badge ${c.is_active ? 'badge-success' : 'badge-neutral'}`}>{c.is_active ? 'Active' : 'Inactive'}</span>
                    </div>
                    <div className="supplier-card-row"><span className="label">Default Discount</span><span>{c.default_discount_percent}%</span></div>
                    {isAdmin && (
                      <div style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(c)}>Edit</button>
                        {c.is_active && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => onDeactivate(c.id)}
                            title="Deactivate category"
                            style={{ color: '#ef4444' }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
                            </svg>
                          </button>
                        )}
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

      {!isAdmin && (
        <p style={{ fontSize: 13, color: 'var(--text-3)', marginTop: 12 }}>
          Only administrators can create or edit categories and overdue settings.
        </p>
      )}
    </Layout>
  );
}
