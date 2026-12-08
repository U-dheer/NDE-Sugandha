import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { shopApi, salesRouteApi } from '../services/day7';
import { salespersonApi } from '../services/day7';
import { customerCategoryApi } from '../services/day6';
import { useAuth } from '../context/AuthContext';
import { useFormDraft } from '../utils';

const fmtSLDate = (iso) => {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString('en-LK', {
    timeZone: 'Asia/Colombo',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};

const emptyForm = {
  name: '', ownerName: '', phone: '', whatsappNumber: '', email: '', address: '',
  locationLink: '',
  categoryId: '', creditLimit: '', maxDiscountPercent: '', routeId: '',
};

const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
  </svg>
);

export default function Shops() {
  const { user }      = useAuth();
  const location      = useLocation();
  const isRepView     = location.pathname.startsWith('/rep/');
  const shopBase      = isRepView ? '/rep/shops' : '/shops';
  const isAdminLevel  = user?.role === 'admin' || user?.role === 'warehouse';
  const canCreate     = !isRepView && (isAdminLevel || (user?.permissions || []).includes('shops.create'));
  const toast         = useToast();
  const confirm       = useConfirm();

  const [shops,       setShops]       = useState([]);
  const [routes,      setRoutes]      = useState([]);
  const [salespersons,setSalespersons]= useState([]);
  const [categories,  setCategories]  = useState([]);
  const [loading,     setLoading]     = useState(false);
  const [error,       setError]       = useState('');
  const [drawer,      setDrawer]      = useState(false);
  const [editId,      setEditId]      = useState(null);
  const [cForm, setCForm, clearCForm] = useFormDraft('shop-create', emptyForm);
  const [eForm, setEForm]             = useState(emptyForm);
  const form    = editId ? eForm : cForm;
  const setForm = editId ? setEForm : setCForm;
  const [saveErr,     setSaveErr]     = useState('');
  const [saving,      setSaving]      = useState(false);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [search,      setSearch]      = useState('');
  const [repFilter,   setRepFilter]   = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [page,        setPage]        = useState(1);
  const [rpp,         setRpp]         = useState(10);
  const [msgShop,     setMsgShop]     = useState(null); // shop object for messages modal
  const [messages,    setMessages]    = useState([]);
  const [msgLoading,  setMsgLoading]  = useState(false);
  const [newMsg,      setNewMsg]      = useState('');
  const [msgSaving,   setMsgSaving]   = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const params = { is_active: 'true' };
      if (pendingOnly) params.pendingVisit = 'true';
      if (isRepView) {
        const [sRes, rRes] = await Promise.all([
          shopApi.list(params),
          salesRouteApi.list({}),
        ]);
        setShops(sRes.data.shops || []);
        setRoutes(rRes.data.routes || []);
        setCategories([]);
        setSalespersons([]);
      } else {
        const [sRes, rRes, cRes, spRes] = await Promise.all([
          shopApi.list(params),
          salesRouteApi.list({}),
          customerCategoryApi.list({ is_active: 'true' }),
          salespersonApi.list({ is_active: 'true' }),
        ]);
        setShops(sRes.data.shops || []);
        setRoutes(rRes.data.routes || []);
        setCategories(cRes.data.categories || []);
        setSalespersons(spRes.data.salespersons || []);
      }
    } catch (e) {
      setError(e.response?.data?.message || 'Failed to load');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [pendingOnly, isRepView]);

  const openCreate = () => {
    setEditId(null);
    if (!cForm.categoryId) {
      const silverCat = categories.find(c => c.name.toLowerCase() === 'silver');
      if (silverCat) setCForm(f => ({ ...f, categoryId: String(silverCat.id), creditLimit: String(silverCat.credit_limit ?? 0) }));
    }
    setSaveErr(''); setDrawer(true);
  };

  const openEdit = (s) => {
    setEditId(s.id);
    setEForm({
      name: s.name || '', ownerName: s.owner_name || '', phone: s.phone || '',
      whatsappNumber: s.whatsapp_number || '',
      email: s.email || '', address: s.address || '',
      locationLink: s.location_link || '',
      categoryId: String(s.category_id || ''), creditLimit: String(s.credit_limit ?? ''),
      maxDiscountPercent: s.max_discount_percent != null ? String(s.max_discount_percent) : '',
      routeId: String(s.route_id || ''),
    });
    setSaveErr(''); setDrawer(true);
  };

  const closeDrawer = () => { setDrawer(false); setSaveErr(''); };

  const openMessages = async (shop) => {
    setMsgShop(shop);
    setNewMsg('');
    setMsgLoading(true);
    try {
      const res = await shopApi.getMessages(shop.id);
      setMessages(res.data?.messages ?? []);
    } catch { setMessages([]); }
    finally { setMsgLoading(false); }
  };

  const sendMessage = async () => {
    if (!newMsg.trim() || !msgShop) return;
    setMsgSaving(true);
    try {
      await shopApi.createMessage(msgShop.id, newMsg.trim());
      setNewMsg('');
      const res = await shopApi.getMessages(msgShop.id);
      setMessages(res.data?.messages ?? []);
      toast('Message added', 'success');
    } catch (e) {
      toast(e.response?.data?.message || 'Failed to add message', 'error');
    } finally { setMsgSaving(false); }
  };

  const removeMessage = async (msgId) => {
    try {
      await shopApi.deleteMessage(msgShop.id, msgId);
      setMessages(m => m.filter(x => x.id !== msgId));
    } catch { toast('Failed to remove message', 'error'); }
  };

  const onDelete = async (id) => {
    const ok = await confirm({ title: 'Delete Shop', message: 'This will permanently delete the shop and all associated records.', confirmLabel: 'Delete', variant: 'danger' });
    if (!ok) return;
    setSaveErr('');
    try {
      await shopApi.remove(id);
      toast('Shop deleted', 'success');
      await load();
    } catch (err) {
      setSaveErr(err.response?.data?.message || 'Delete failed');
    }
  };

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const onCategoryChange = (catId) => {
    set('categoryId', catId);
    if (!editId) {
      const cat = categories.find(c => String(c.id) === catId);
      if (cat) set('creditLimit', String(cat.credit_limit ?? 0));
    }
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true); setSaveErr('');
    const catId  = parseInt(form.categoryId, 10);
    const routId = parseInt(form.routeId, 10);
    if (!Number.isFinite(catId))  { setSaveErr('Please select a category'); setSaving(false); return; }
    if (!Number.isFinite(routId)) { setSaveErr('Please select a route');    setSaving(false); return; }
    const emailVal = form.email.trim();
    if (emailVal && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal)) {
      setSaveErr('Please enter a valid email address'); setSaving(false); return;
    }
    try {
      const payload = {
        name: form.name,
        ownerName: form.ownerName || undefined,
        phone: form.phone || undefined,
        whatsappNumber: form.whatsappNumber || undefined,
        email: emailVal || undefined,
        address: form.address || undefined,
        locationLink: form.locationLink || undefined,
        categoryId: catId,
        creditLimit: form.creditLimit !== '' ? parseFloat(form.creditLimit) : undefined,
        maxDiscountPercent: form.maxDiscountPercent !== '' ? parseFloat(form.maxDiscountPercent) : null,
        routeId: routId,
      };
      if (editId) { await shopApi.update(editId, payload); toast('Shop updated', 'success'); }
      else { await shopApi.create(payload); toast('Shop created successfully', 'success'); clearCForm(); }
      closeDrawer(); await load();
    } catch (err) {
      setSaveErr(err.response?.data?.message || 'Save failed');
    } finally { setSaving(false); }
  };

  const repRouteIds = useMemo(() => {
    if (!repFilter) return null;
    return new Set(
      routes
        .filter(r => String(r.assigned_salesperson_id) === repFilter)
        .map(r => r.id)
    );
  }, [repFilter, routes]);

  const filtered = useMemo(() =>
    shops
      .filter(s => !repRouteIds || repRouteIds.has(s.route_id))
      .filter(s => !routeFilter || String(s.route_id) === routeFilter)
      .filter(s =>
        `${s.name} ${s.owner_name || ''} ${s.phone || ''} ${s.route_name}`.toLowerCase().includes(search.toLowerCase())
      ),
    [shops, search, repFilter, repRouteIds, routeFilter]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  return (
    <Layout title="Shops">

      {/* ── Drawer ── */}
      {drawer && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && closeDrawer()}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">{editId ? 'Edit Shop' : 'New Shop'}</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={closeDrawer}><CloseIcon /></button>
            </div>
            <form onSubmit={onSubmit} style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
              <div className="drawer-body">

                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>Shop Info</div>
                <div className="form-group">
                  <label className="form-label">Shop Name *</label>
                  <input className="form-input" value={form.name} onChange={e => set('name', e.target.value)} required placeholder="e.g. Vinoka Stores" />
                </div>
                <div className="form-group">
                  <label className="form-label">Owner / Contact Name</label>
                  <input className="form-input" value={form.ownerName} onChange={e => set('ownerName', e.target.value)} placeholder="Shop owner's name" />
                </div>
                <div className="form-group">
                  <label className="form-label">Phone</label>
                  <input className="form-input" value={form.phone} onChange={e => set('phone', e.target.value)} placeholder="+94 77 000 0000" />
                </div>
                <div className="form-group">
                  <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="#25D366" style={{ flexShrink: 0 }}><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                    WhatsApp Number
                  </label>
                  <input className="form-input" value={form.whatsappNumber} onChange={e => set('whatsappNumber', e.target.value)} placeholder="+94 77 000 0000" />
                </div>
                <div className="form-group">
                  <label className="form-label">Email</label>
                  <input type="email" className="form-input" value={form.email} onChange={e => set('email', e.target.value)} placeholder="shop@email.com" />
                </div>
                <div className="form-group">
                  <label className="form-label">Address</label>
                  <textarea className="form-textarea" rows={2} value={form.address} onChange={e => set('address', e.target.value)} placeholder="Street, city…" />
                </div>
                <div className="form-group">
                  <label className="form-label">Location Link</label>
                  <input type="url" className="form-input" value={form.locationLink} onChange={e => set('locationLink', e.target.value)} placeholder="https://maps.google.com/…" />
                </div>

                {isAdminLevel && (
                  <>
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '16px 0 10px' }}>Credit & Category</div>
                    <div className="form-group">
                      <label className="form-label">Category *</label>
                      <select className="form-select" required value={form.categoryId} onChange={e => onCategoryChange(e.target.value)}>
                        <option value="">— Select category —</option>
                        {categories.map(c => (
                          <option key={c.id} value={c.id}>{c.name} — {c.default_discount_percent}% disc, LKR {Number(c.credit_limit ?? 0).toLocaleString()} limit</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Credit Limit (LKR)</label>
                      <input type="number" min="0" step="0.01" className="form-input"
                        value={form.creditLimit} onChange={e => set('creditLimit', e.target.value)} placeholder="Auto from category" />
                      <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>Auto-filled from category. Override if needed.</div>
                    </div>
                    <div className="form-group">
                      <label className="form-label">Max Invoice Discount % (Rep)</label>
                      <input type="number" min="0" max="100" step="0.5" className="form-input"
                        value={form.maxDiscountPercent} onChange={e => set('maxDiscountPercent', e.target.value)} placeholder="No limit" />
                      <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>Max extra discount rep can give on invoices for this shop. Leave blank for no limit.</div>
                    </div>
                  </>
                )}

                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', margin: '16px 0 10px' }}>Route</div>
                <div className="form-group">
                  <label className="form-label">Route *</label>
                  <select className="form-select" required value={form.routeId} onChange={e => set('routeId', e.target.value)}>
                    <option value="">— Select route —</option>
                    {routes.map(r => (
                      <option key={r.id} value={r.id}>{r.name}{r.region ? ` — ${r.region}` : ''}</option>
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
                <button type="submit" className="btn btn-primary" disabled={saving} style={{ flex: 1 }}>
                  {saving ? <><div className="spinner" />Saving…</> : editId ? 'Save Changes' : 'Create Shop'}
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
          <h2>{isRepView ? 'My Shops' : 'Shops'}</h2>
          <p>
            {isRepView
              ? 'Shops on your assigned routes — view contact details and visit history'
              : 'Customer shop locations — each shop manages its own credit and visit schedule'}
          </p>
        </div>
        {canCreate && (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            New Shop
          </button>
        )}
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
            <input className="form-input" placeholder="Search shop, owner, phone…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          {!isRepView && <select className="form-select" style={{ flex: '0 0 200px' }} value={repFilter}
            onChange={e => { setRepFilter(e.target.value); setRouteFilter(''); setPage(1); }}>
            <option value="">All Reps</option>
            {salespersons.map(sp => (
              <option key={sp.id} value={String(sp.id)}>
                {sp.full_name} ({sp.kind === 'sales_rep' ? 'Rep' : 'Agent'})
              </option>
            ))}
          </select>}
          <select className="form-select" style={{ flex: '0 0 180px' }} value={routeFilter}
            onChange={e => { setRouteFilter(e.target.value); setPage(1); }}>
            <option value="">All routes</option>
            {(repFilter
              ? routes.filter(r => String(r.assigned_salesperson_id) === repFilter)
              : routes
            ).map(r => <option key={r.id} value={String(r.id)}>{r.name}</option>)}
          </select>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, whiteSpace: 'nowrap', cursor: 'pointer' }}>
            <input type="checkbox" checked={pendingOnly} onChange={e => { setPendingOnly(e.target.checked); setPage(1); }} />
            Overdue visits only
          </label>
        </div>
        {repFilter && (
          <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>
              Showing shops for <strong style={{ color: 'var(--accent)' }}>
                {salespersons.find(sp => String(sp.id) === repFilter)?.full_name}
              </strong>
              {' '}— {repRouteIds?.size ?? 0} route{repRouteIds?.size !== 1 ? 's' : ''}, {filtered.length} shop{filtered.length !== 1 ? 's' : ''}
            </span>
            <button className="btn btn-ghost btn-sm" style={{ fontSize: 11, padding: '2px 8px' }}
              onClick={() => { setRepFilter(''); setRouteFilter(''); setPage(1); }}>
              Clear
            </button>
          </div>
        )}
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
                    <th>Shop ID</th>
                    <th>Shop</th>
                    <th>Owner</th>
                    <th>Phone</th>
                    <th>Category</th>
                    <th style={{ textAlign: 'right' }}>Credit Limit</th>
                    <th>Route</th>
                    <th>Next Visit</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={9} className="table-empty">
                      {search || routeFilter || repFilter || pendingOnly ? 'No shops match your filters' : 'No shops yet'}
                    </td></tr>
                  ) : paged.map(s => (
                    <tr key={s.id}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td>
                        <span className="mono" style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-2)', letterSpacing: '0.05em' }}>
                          #{s.shop_number ?? '—'}
                        </span>
                      </td>
                      <td>
                        <Link to={`${shopBase}/${s.id}`} className="text-strong" style={{ color: 'var(--accent)', textDecoration: 'none' }}>{s.name}</Link>
                      </td>
                      <td style={{ fontSize: 13 }}>{s.owner_name || <span style={{ color: 'var(--text-3)' }}>—</span>}</td>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {s.phone
                          ? <a href={`tel:${String(s.phone).replace(/\s/g, '')}`} style={{ color: 'var(--accent)', textDecoration: 'none' }}>{s.phone}</a>
                          : <span style={{ color: 'var(--text-3)' }}>—</span>}
                      </td>
                      <td style={{ fontSize: 13 }}>{s.category_name}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>
                        {Number(s.credit_limit ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td style={{ fontSize: 13 }}>{s.route_name}</td>
                      <td>
                        {s.next_visit_date
                          ? <><span style={{ fontSize: 13 }}>{fmtSLDate(s.next_visit_date)}</span>
                              {pendingOnly && <span className="badge badge-danger" style={{ marginLeft: 6, fontSize: 10 }}>OVERDUE</span>}</>
                          : <span style={{ color: 'var(--text-3)' }}>—</span>}
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {isRepView ? (
                          <>
                            <Link
                              to={`/rep/routes/${s.route_id}/shops/${s.id}`}
                              state={{ shopName: s.name, routeName: s.route_name, routeRegion: s.route_region }}
                              className="btn btn-primary btn-sm"
                              style={{ marginRight: 4 }}
                            >
                              Visit
                            </Link>
                            <Link to={`${shopBase}/${s.id}`} className="btn btn-ghost btn-sm">Details</Link>
                          </>
                        ) : (
                          <>
                            <Link to={`${shopBase}/${s.id}?tab=account`} className="btn btn-ghost btn-sm" style={{ marginRight: 4 }}>View</Link>
                            <Link to={`${shopBase}/${s.id}`} className="btn btn-primary btn-sm" style={{ marginRight: 4 }}>History</Link>
                            {isAdminLevel && (
                              <>
                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(s)}>Edit</button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => openMessages(s)}
                                  title="Shop Messages / Reminders"
                                  style={{ marginLeft: 4 }}
                                >📢</button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => onDelete(s.id)}
                                  title="Delete shop"
                                  aria-label="Delete shop"
                                  style={{ marginLeft: 6 }}
                                >
                                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="3 6 5 6 21 6"/>
                                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                                    <path d="M10 11v6M14 11v6"/>
                                    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                                  </svg>
                                </button>
                              </>
                            )}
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
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>
              {search || routeFilter || repFilter || pendingOnly ? 'No shops match your filters' : 'No shops yet'}
            </div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(s => (
                  <div key={s.id} className="supplier-card"
                    style={{ borderLeft: `3px solid ${pendingOnly && s.next_visit_date ? 'var(--danger)' : 'var(--accent)'}` }}>

                    {/* A. Shop name & Number */}
                    <div className="supplier-card-header">
                      <span className="supplier-card-name" style={{ color: 'var(--text-1)' }}>{s.name}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        {s.shop_number && (
                          <span className="mono" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-2)', background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 5, padding: '2px 7px' }}>
                            #{s.shop_number}
                          </span>
                        )}
                        {pendingOnly && s.next_visit_date && (
                          <span className="badge badge-danger" style={{ fontSize: 10 }}>OVERDUE</span>
                        )}
                      </div>
                    </div>

                    {/* B. Address */}
                    <div className="supplier-card-row">
                      <span className="label">Address</span>
                      <span style={{ color: s.address ? 'var(--text-1)' : 'var(--text-3)' }}>{s.address || '—'}</span>
                    </div>

                    {/* C. Telephone */}
                    <div className="supplier-card-row">
                      <span className="label">Phone</span>
                      {s.phone
                        ? <a href={`tel:${s.phone}`} className="mono" style={{ color: 'var(--accent)', textDecoration: 'none', fontSize: 13 }}>{s.phone}</a>
                        : <span style={{ color: 'var(--text-3)' }}>—</span>}
                    </div>

                    <div className="supplier-card-row">
                      <span className="label">Route</span>
                      <span>{s.route_name || '—'}</span>
                    </div>

                    {/* D. Buttons */}
                    <div style={{ display: 'grid', gridTemplateColumns: isRepView ? '1fr 1fr' : '1fr 1fr', gap: 8, marginTop: 12 }}>
                      {isRepView ? (
                        <>
                          <Link
                            to={`/rep/routes/${s.route_id}/shops/${s.id}`}
                            state={{ shopName: s.name, routeName: s.route_name, routeRegion: s.route_region }}
                            className="btn btn-primary btn-sm"
                            style={{ textAlign: 'center', justifyContent: 'center' }}
                          >
                            Visit Shop
                          </Link>
                          <Link to={`${shopBase}/${s.id}`}
                            className="btn btn-secondary btn-sm"
                            style={{ textAlign: 'center', justifyContent: 'center' }}>
                            Details
                          </Link>
                        </>
                      ) : (
                        <>
                          <Link to={`${shopBase}/${s.id}?tab=account`}
                            className="btn btn-secondary btn-sm"
                            style={{ textAlign: 'center', justifyContent: 'center' }}>
                            🏪 View Shop
                          </Link>
                          <Link to={`${shopBase}/${s.id}`}
                            className="btn btn-primary btn-sm"
                            style={{ textAlign: 'center', justifyContent: 'center' }}>
                            📋 History Report
                          </Link>
                        </>
                      )}
                    </div>

                    {/* Admin actions */}
                    {isAdminLevel && (
                      <div style={{ display: 'flex', gap: 6, marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(s)} style={{ flex: 1 }}>Edit</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => openMessages(s)} title="Reminders">📢</button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDelete(s.id)} title="Delete shop" style={{ color: 'var(--danger)' }}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                            <path d="M10 11v6M14 11v6"/>
                            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                          </svg>
                        </button>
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

      {/* ── Shop Messages Modal ── */}
      {msgShop && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}
          onClick={() => setMsgShop(null)}>
          <div style={{ background: 'var(--surface)', borderRadius: 16, width: '100%', maxWidth: 520, maxHeight: '80vh', display: 'flex', flexDirection: 'column', boxShadow: '0 24px 64px rgba(0,0,0,0.3)' }}
            onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>📢 Shop Reminders</div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{msgShop.name} — messages shown to rep on visit</div>
              </div>
              <button type="button" onClick={() => setMsgShop(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', padding: 4 }}>
                <CloseIcon />
              </button>
            </div>
            {/* Message list */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
              {msgLoading && <div style={{ color: 'var(--text-3)', textAlign: 'center', padding: 24 }}>Loading…</div>}
              {!msgLoading && messages.length === 0 && (
                <div style={{ color: 'var(--text-3)', textAlign: 'center', padding: 24, fontSize: 13 }}>No reminders set for this shop</div>
              )}
              {messages.map(m => (
                <div key={m.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, color: 'var(--text)' }}>{m.message}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>By {m.created_by_name} · {new Date(m.created_at).toLocaleDateString()}</div>
                  </div>
                  <button type="button" onClick={() => removeMessage(m.id)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', padding: 4, flexShrink: 0 }}>
                    <CloseIcon />
                  </button>
                </div>
              ))}
            </div>
            {/* Add new message */}
            <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', gap: 8 }}>
              <input
                type="text"
                className="form-input"
                placeholder="Type a reminder message…"
                value={newMsg}
                onChange={e => setNewMsg(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && !msgSaving && sendMessage()}
                style={{ flex: 1 }}
              />
              <button type="button" className="btn btn-primary btn-sm" onClick={sendMessage} disabled={msgSaving || !newMsg.trim()}>
                {msgSaving ? '…' : 'Add'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
