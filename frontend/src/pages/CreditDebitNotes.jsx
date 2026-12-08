import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { customerApi } from '../services/day6';
import { salespersonApi, salesRouteApi } from '../services/day7';

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

function fmtMoney(n) {
  if (n == null) return '—';
  return 'Rs. ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB');
}

const STATUS_BADGE = {
  issued: 'badge-success',
  cancelled: 'badge-neutral',
  draft: 'badge-warning',
  approved: 'badge-success',
};

// ── Searchable customer combobox ─────────────────────────────────────────────
function CustomerCombobox({ customers, value, onChange, placeholder = 'Search customer…' }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const selected = customers.find(c => String(c.id) === String(value));

  useEffect(() => {
    function close(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const filtered = useMemo(() => {
    const lq = q.toLowerCase();
    return lq ? customers.filter(c => c.name.toLowerCase().includes(lq)) : customers;
  }, [customers, q]);

  function select(c) { onChange(String(c.id)); setQ(''); setOpen(false); }
  function clear() { onChange(''); setQ(''); setOpen(false); }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {selected && !open ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg-1)' }}>
          <span style={{ flex: 1, fontSize: 14 }}>{selected.name}</span>
          <button type="button" onClick={clear} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 16, lineHeight: 1, padding: 0 }}>×</button>
        </div>
      ) : (
        <input type="text" className="form-input" placeholder={selected ? selected.name : placeholder}
          value={q} onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} autoComplete="off" />
      )}
      {open && (
        <div style={{ position: 'absolute', zIndex: 200, top: '100%', left: 0, right: 0, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 16px rgba(0,0,0,0.15)', maxHeight: 220, overflowY: 'auto', marginTop: 2 }}>
          {filtered.length === 0 ? (
            <div style={{ padding: '10px 12px', fontSize: 13, color: 'var(--text-3)' }}>No customers found</div>
          ) : filtered.slice(0, 60).map(c => (
            <div key={c.id} onMouseDown={() => select(c)}
              style={{ padding: '8px 12px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid var(--border)' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-2)'}
              onMouseLeave={e => e.currentTarget.style.background = ''}>
              {c.name}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Customer invoice selector (loads after customer is picked) ───────────────
function CustomerInvoiceSelector({ invoices, loading, value, invoiceNumber, balanceDue, onSelect, onClear }) {
  if (loading) {
    return (
      <div style={{ padding: '8px 10px', fontSize: 13, color: 'var(--text-3)', border: '1px solid var(--border)', borderRadius: 6, display: 'flex', alignItems: 'center', gap: 8 }}>
        <div className="spinner" style={{ width: 14, height: 14, flexShrink: 0 }} />Loading invoices…
      </div>
    );
  }
  if (value) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1, padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg-1)', fontSize: 13 }}>
          <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{invoiceNumber}</span>
          {balanceDue != null && <span style={{ marginLeft: 8, color: 'var(--text-3)', fontSize: 12 }}>Rs. {Number(balanceDue).toLocaleString(undefined, { minimumFractionDigits: 2 })} due</span>}
        </div>
        <Link to={`/invoices/${value}`} target="_blank" style={{ fontSize: 12, color: 'var(--accent-text)', whiteSpace: 'nowrap', textDecoration: 'none' }}>Open ↗</Link>
        <button type="button" onClick={onClear} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 18, lineHeight: 1, padding: 0 }}>×</button>
      </div>
    );
  }
  if (!invoices.length) {
    return (
      <div style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-3)', border: '1px solid var(--border)', borderRadius: 6 }}>
        No open/partial invoices for this customer
      </div>
    );
  }
  return (
    <select className="form-select" value="" onChange={e => {
      const inv = invoices.find(i => String(i.id) === e.target.value);
      if (inv) onSelect(inv);
    }}>
      <option value="">— Select invoice —</option>
      {invoices.map(inv => (
        <option key={inv.id} value={inv.id}>
          {inv.invoice_number} — Rs.{Number(inv.balance_due).toLocaleString(undefined, { minimumFractionDigits: 2 })} ({inv.status})
        </option>
      ))}
    </select>
  );
}

// ── Invoice text-search field (for credit notes list filter) ─────────────────
function InvoiceSearchField({ value, invoiceNumber, onSelect, onClear }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    function close(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false); }
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  useEffect(() => {
    if (q.length < 2) { setResults([]); return; }
    const timer = setTimeout(async () => {
      try {
        const res = await api.get(`/customer-returns/invoice-search?q=${encodeURIComponent(q)}`);
        setResults(res.data?.invoices ?? []);
        setOpen(true);
      } catch { setResults([]); }
    }, 300);
    return () => clearTimeout(timer);
  }, [q]);

  function select(inv) { onSelect(inv); setQ(''); setResults([]); setOpen(false); }
  function clear() { onClear(); setQ(''); setResults([]); setOpen(false); }

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      {value && !open ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg-1)' }}>
          <span style={{ flex: 1, fontSize: 14, fontFamily: 'monospace' }}>{invoiceNumber}</span>
          <button type="button" onClick={clear} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 16, lineHeight: 1, padding: 0 }}>×</button>
        </div>
      ) : (
        <input type="text" className="form-input" placeholder="Type invoice number to filter…"
          value={q} onChange={e => setQ(e.target.value)} onFocus={() => q.length >= 2 && setOpen(true)} autoComplete="off" />
      )}
      {open && results.length > 0 && (
        <div style={{ position: 'absolute', zIndex: 200, top: '100%', left: 0, right: 0, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 16px rgba(0,0,0,0.15)', maxHeight: 220, overflowY: 'auto', marginTop: 2 }}>
          {results.map(inv => (
            <div key={inv.id} onMouseDown={() => select(inv)}
              style={{ padding: '8px 12px', cursor: 'pointer', fontSize: 13, borderBottom: '1px solid var(--border)' }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-2)'}
              onMouseLeave={e => e.currentTarget.style.background = ''}>
              <span style={{ fontFamily: 'monospace', fontWeight: 600, marginRight: 8 }}>{inv.invoice_number}</span>
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{inv.customer_name || inv.shop_name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Cascade form: Rep → Route → Customer → Invoice ───────────────────────────
// Defined at module level (not inside the render function) to prevent remounting
function CascadeFormFields({
  salespersons, routes,
  formSp, onSpChange,
  formRoute, onRouteChange,
  formCustomers, formData, onCustomerChange,
  formInvoices, formInvLoading,
  onInvoiceSelect, onInvoiceClear,
}) {
  const filteredRoutes = formSp
    ? routes.filter(r => String(r.assigned_salesperson_id) === String(formSp))
    : routes;

  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Sales Rep</label>
          <select className="form-select" value={formSp} onChange={e => onSpChange(e.target.value)}>
            <option value="">All Reps</option>
            {salespersons.map(sp => (
              <option key={sp.id} value={sp.id}>{sp.full_name || sp.username}</option>
            ))}
          </select>
        </div>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label className="form-label">Route</label>
          <select className="form-select" value={formRoute} onChange={e => onRouteChange(e.target.value)}>
            <option value="">All Routes</option>
            {filteredRoutes.map(r => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-group">
        <label className="form-label">Customer *</label>
        <CustomerCombobox
          customers={formCustomers}
          value={formData.customerId}
          onChange={onCustomerChange}
        />
      </div>

      {formData.customerId && (
        <div className="form-group">
          <label className="form-label">Invoice (open / partial)</label>
          <CustomerInvoiceSelector
            invoices={formInvoices}
            loading={formInvLoading}
            value={formData.invoiceId}
            invoiceNumber={formData.invoiceNumber}
            balanceDue={formData.invoiceBalance}
            onSelect={onInvoiceSelect}
            onClear={onInvoiceClear}
          />
        </div>
      )}
    </>
  );
}

// ── Data helpers ─────────────────────────────────────────────────────────────
async function fetchFilteredCustomers(spId, routeId) {
  const params = { is_active: 'true' };
  if (spId) params.salespersonId = spId;
  if (routeId) params.routeId = routeId;
  const r = await customerApi.list(params);
  return r.data?.customers ?? [];
}

async function fetchCustomerInvoices(customerId) {
  const params = new URLSearchParams({ customerId, dateFrom: '2010-01-01' });
  const r = await api.get(`/invoices?${params}`);
  const all = r.data?.invoices ?? [];
  return all.filter(i => i.status === 'open' || i.status === 'partial');
}

// ── Main page ────────────────────────────────────────────────────────────────
export default function CreditDebitNotes() {
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const isRep = user?.role === 'sales_rep' || user?.role === 'agent';
  const isAdmin = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant';

  const [tab, setTab] = useState('credit');

  // Lists
  const [creditNotes, setCreditNotes] = useState([]);
  const [cnLoading, setCnLoading] = useState(false);
  const [debitNotes, setDebitNotes] = useState([]);
  const [dnLoading, setDnLoading] = useState(false);

  // Reference data (loaded once on mount)
  const [salespersons, setSalespersons] = useState([]);
  const [routes, setRoutes] = useState([]);

  // Credit note list filter (by invoice)
  const [cnInvFilter, setCnInvFilter] = useState({ id: '', number: '' });

  // Debit notes list filters
  const [dnSearch, setDnSearch] = useState('');
  const [dnCustSearch, setDnCustSearch] = useState('');
  const [dnSpFilter, setDnSpFilter] = useState('');
  const [dnRouteFilter, setDnRouteFilter] = useState('');

  // Misc
  const [printingDnId, setPrintingDnId] = useState(null);
  const [viewDn, setViewDn] = useState(null);
  const [viewCn, setViewCn] = useState(null);
  const [viewCnSettlements, setViewCnSettlements] = useState([]);
  const [viewCnLoading, setViewCnLoading] = useState(false);

  // Credit note creation form state
  const [cnDrawer, setCnDrawer] = useState(false);
  const [cnForm, setCnForm] = useState({ customerId: '', invoiceId: '', invoiceNumber: '', invoiceBalance: null, amount: '', reason: '', notes: '' });
  const [cnSaving, setCnSaving] = useState(false);
  const [cnErr, setCnErr] = useState('');
  const [cnFormSp, setCnFormSp] = useState('');
  const [cnFormRoute, setCnFormRoute] = useState('');
  const [cnFormCustomers, setCnFormCustomers] = useState([]);
  const [cnFormInvoices, setCnFormInvoices] = useState([]);
  const [cnFormInvLoading, setCnFormInvLoading] = useState(false);

  // Debit note creation form state
  const [dnDrawer, setDnDrawer] = useState(false);
  const [dnForm, setDnForm] = useState({ customerId: '', invoiceId: '', invoiceNumber: '', invoiceBalance: null, amount: '', reason: '', notes: '' });
  const [dnSaving, setDnSaving] = useState(false);
  const [dnErr, setDnErr] = useState('');
  const [dnFormSp, setDnFormSp] = useState('');
  const [dnFormRoute, setDnFormRoute] = useState('');
  const [dnFormCustomers, setDnFormCustomers] = useState([]);
  const [dnFormInvoices, setDnFormInvoices] = useState([]);
  const [dnFormInvLoading, setDnFormInvLoading] = useState(false);

  // ── Load data ─────────────────────────────────────────────────────────────
  const loadCreditNotes = async () => {
    setCnLoading(true);
    try {
      const res = await api.get('/customer-returns/credit-notes');
      setCreditNotes(res.data?.creditNotes ?? []);
    } catch { /* silent */ } finally { setCnLoading(false); }
  };

  const loadDebitNotes = (spId = '', routeId = '') => {
    setDnLoading(true);
    const p = new URLSearchParams();
    if (spId) p.set('salespersonId', spId);
    if (routeId) p.set('routeId', routeId);
    api.get(`/debit-notes?${p}`)
      .then(r => setDebitNotes(r.data?.debitNotes ?? []))
      .catch(() => {})
      .finally(() => setDnLoading(false));
  };

  useEffect(() => {
    loadCreditNotes();
    loadDebitNotes();
    if (!isRep) {
      salespersonApi.list().then(r => setSalespersons(r.data?.salespersons ?? [])).catch(() => {});
      salesRouteApi.list().then(r => setRoutes(r.data?.routes ?? [])).catch(() => {});
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const isFirstDnFilter = useRef(true);
  useEffect(() => {
    if (isFirstDnFilter.current) { isFirstDnFilter.current = false; return; }
    if (isRep) return;
    loadDebitNotes(dnSpFilter, dnRouteFilter);
  }, [dnSpFilter, dnRouteFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Form cascade handlers ─────────────────────────────────────────────────
  const onCnFormSpChange = async (spId) => {
    setCnFormSp(spId);
    setCnFormRoute('');
    setCnForm(f => ({ ...f, customerId: '', invoiceId: '', invoiceNumber: '', invoiceBalance: null }));
    setCnFormInvoices([]);
    try { setCnFormCustomers(await fetchFilteredCustomers(spId, '')); } catch { setCnFormCustomers([]); }
  };

  const onCnFormRouteChange = async (routeId) => {
    setCnFormRoute(routeId);
    setCnForm(f => ({ ...f, customerId: '', invoiceId: '', invoiceNumber: '', invoiceBalance: null }));
    setCnFormInvoices([]);
    try { setCnFormCustomers(await fetchFilteredCustomers(cnFormSp, routeId)); } catch { setCnFormCustomers([]); }
  };

  const onCnFormCustomerChange = async (customerId) => {
    setCnForm(f => ({ ...f, customerId, invoiceId: '', invoiceNumber: '', invoiceBalance: null }));
    setCnFormInvoices([]);
    if (!customerId) return;
    setCnFormInvLoading(true);
    try { setCnFormInvoices(await fetchCustomerInvoices(customerId)); }
    catch { setCnFormInvoices([]); }
    finally { setCnFormInvLoading(false); }
  };

  const onDnFormSpChange = async (spId) => {
    setDnFormSp(spId);
    setDnFormRoute('');
    setDnForm(f => ({ ...f, customerId: '', invoiceId: '', invoiceNumber: '', invoiceBalance: null }));
    setDnFormInvoices([]);
    try { setDnFormCustomers(await fetchFilteredCustomers(spId, '')); } catch { setDnFormCustomers([]); }
  };

  const onDnFormRouteChange = async (routeId) => {
    setDnFormRoute(routeId);
    setDnForm(f => ({ ...f, customerId: '', invoiceId: '', invoiceNumber: '', invoiceBalance: null }));
    setDnFormInvoices([]);
    try { setDnFormCustomers(await fetchFilteredCustomers(dnFormSp, routeId)); } catch { setDnFormCustomers([]); }
  };

  const onDnFormCustomerChange = async (customerId) => {
    setDnForm(f => ({ ...f, customerId, invoiceId: '', invoiceNumber: '', invoiceBalance: null }));
    setDnFormInvoices([]);
    if (!customerId) return;
    setDnFormInvLoading(true);
    try { setDnFormInvoices(await fetchCustomerInvoices(customerId)); }
    catch { setDnFormInvoices([]); }
    finally { setDnFormInvLoading(false); }
  };

  // ── Open drawers (reset state) ────────────────────────────────────────────
  const openCnDrawer = async () => {
    setCnForm({ customerId: '', invoiceId: '', invoiceNumber: '', invoiceBalance: null, amount: '', reason: '', notes: '' });
    setCnFormSp(''); setCnFormRoute(''); setCnFormInvoices([]); setCnErr('');
    try { setCnFormCustomers(await fetchFilteredCustomers('', '')); } catch { setCnFormCustomers([]); }
    setCnDrawer(true);
  };

  const openDnDrawer = async () => {
    setDnForm({ customerId: '', invoiceId: '', invoiceNumber: '', invoiceBalance: null, amount: '', reason: '', notes: '' });
    setDnFormSp(''); setDnFormRoute(''); setDnFormInvoices([]); setDnErr('');
    try { setDnFormCustomers(await fetchFilteredCustomers('', '')); } catch { setDnFormCustomers([]); }
    setDnDrawer(true);
  };

  // ── Submit handlers ───────────────────────────────────────────────────────
  const handleCreateCn = async (e) => {
    e.preventDefault(); setCnErr('');
    if (!cnForm.customerId) { setCnErr('Select a customer'); return; }
    if (!cnForm.amount || Number(cnForm.amount) <= 0) { setCnErr('Enter a valid amount'); return; }
    if (!cnForm.reason.trim()) { setCnErr('Reason is required'); return; }
    setCnSaving(true);
    try {
      await api.post('/customer-returns/credit-notes', {
        customerId: parseInt(cnForm.customerId, 10),
        invoiceId: cnForm.invoiceId ? parseInt(cnForm.invoiceId, 10) : null,
        amount: parseFloat(cnForm.amount),
        reason: cnForm.reason.trim(),
        notes: cnForm.notes.trim() || null,
      });
      toast('Credit note created (draft — approve to apply)', 'success');
      setCnDrawer(false);
      await loadCreditNotes();
    } catch (ex) { setCnErr(ex.response?.data?.message || 'Failed to create credit note'); }
    finally { setCnSaving(false); }
  };

  const handleCreateDn = async (e) => {
    e.preventDefault(); setDnErr('');
    if (!dnForm.customerId) { setDnErr('Select a customer'); return; }
    if (!dnForm.amount || Number(dnForm.amount) <= 0) { setDnErr('Enter a valid amount'); return; }
    if (!dnForm.reason.trim()) { setDnErr('Reason is required'); return; }
    setDnSaving(true);
    try {
      await api.post('/debit-notes', {
        customerId: parseInt(dnForm.customerId, 10),
        invoiceId: dnForm.invoiceId ? parseInt(dnForm.invoiceId, 10) : null,
        amount: parseFloat(dnForm.amount),
        reason: dnForm.reason.trim(),
        notes: dnForm.notes.trim() || null,
      });
      toast('Debit note created', 'success');
      setDnDrawer(false);
      loadDebitNotes(dnSpFilter, dnRouteFilter);
    } catch (ex) { setDnErr(ex.response?.data?.message || 'Failed to create debit note'); }
    finally { setDnSaving(false); }
  };

  // ── Action handlers ───────────────────────────────────────────────────────
  const approveCn = async (cn) => {
    const ok = await confirm({ title: 'Approve Credit Note', message: 'Apply this credit to the customer?', confirmLabel: 'Approve', variant: 'primary' });
    if (!ok) return;
    try { await api.patch(`/customer-returns/credit-notes/${cn.id}/approve`); toast('Credit note approved', 'success'); await loadCreditNotes(); }
    catch (ex) { toast(ex.response?.data?.message || 'Approve failed', 'error'); }
  };

  const cancelCn = async (cn) => {
    const ok = await confirm({
      title: 'Cancel Credit Note',
      message: cn.status === 'issued' ? `Cancel issued credit note ${cn.document_number}? This reverses the credit applied.` : 'Cancel this draft credit note?',
      confirmLabel: 'Cancel Note', variant: 'danger',
    });
    if (!ok) return;
    try { await api.patch(`/customer-returns/credit-notes/${cn.id}/cancel`); toast('Credit note cancelled', 'warning'); await loadCreditNotes(); }
    catch (ex) { toast(ex.response?.data?.message || 'Cancel failed', 'error'); }
  };

  const approveDn = async (id) => {
    const ok = await confirm({ title: 'Approve Debit Note', message: 'Approve this debit note? This increases the customer outstanding balance.', confirmLabel: 'Approve', variant: 'primary' });
    if (!ok) return;
    try { await api.patch(`/debit-notes/${id}/approve`); toast('Debit note approved', 'success'); loadDebitNotes(dnSpFilter, dnRouteFilter); }
    catch (ex) { toast(ex.response?.data?.message || 'Approve failed', 'error'); }
  };

  const cancelDn = async (dn) => {
    const ok = await confirm({
      title: 'Cancel Debit Note',
      message: dn.status === 'approved' ? `Cancel approved debit note ${dn.document_number}? This reverses the adjustment.` : 'Cancel this debit note?',
      confirmLabel: 'Cancel Note', variant: 'danger',
    });
    if (!ok) return;
    try {
      await api.patch(`/debit-notes/${dn.id}/cancel`);
      toast('Debit note cancelled', 'warning');
      if (viewDn?.id === dn.id) setViewDn(v => ({ ...v, status: 'cancelled' }));
      loadDebitNotes(dnSpFilter, dnRouteFilter);
    } catch (ex) { toast(ex.response?.data?.message || 'Cancel failed', 'error'); }
  };

  const openViewCn = async (cn) => {
    setViewCn(cn);
    setViewCnSettlements([]);
    setViewCnLoading(true);
    try {
      const res = await api.get(`/customer-returns/credit-notes/${cn.id}`);
      setViewCnSettlements(res.data?.settlements ?? []);
    } catch { setViewCnSettlements([]); }
    finally { setViewCnLoading(false); }
  };

  const onPrintDn = async (id, docNum) => {
    setPrintingDnId(id);
    try {
      const res = await api.get(`/debit-notes/${id}/pdf`, { responseType: 'blob', timeout: 60000 });
      downloadBlob(res.data, `${docNum}.pdf`);
    } catch { toast('Failed to generate PDF', 'error'); }
    finally { setPrintingDnId(null); }
  };

  // ── Derived lists ─────────────────────────────────────────────────────────
  const filteredCreditNotes = useMemo(() => {
    if (!cnInvFilter.id) return creditNotes;
    return creditNotes.filter(cn => String(cn.invoice_id) === String(cnInvFilter.id));
  }, [creditNotes, cnInvFilter.id]);

  const filteredDebitNotes = useMemo(() => {
    const q1 = dnSearch.toLowerCase();
    const q2 = dnCustSearch.toLowerCase();
    return debitNotes.filter(dn =>
      (!q1 || (dn.document_number || '').toLowerCase().includes(q1)) &&
      (!q2 || (dn.customer_name || '').toLowerCase().includes(q2))
    );
  }, [debitNotes, dnSearch, dnCustSearch]);

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <Layout title="Credit & Debit Notes">

      {/* ── Credit Note Creation Drawer ── */}
      {cnDrawer && isAdmin && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setCnDrawer(false)}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">New Credit Note</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setCnDrawer(false)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <form onSubmit={handleCreateCn}>
              <div className="drawer-body">
                <div style={{ background: 'rgba(22,163,74,0.07)', border: '1px solid rgba(22,163,74,0.25)', borderRadius: 8, padding: '8px 12px', marginBottom: 14, fontSize: 12, color: '#166534' }}>
                  Manual credit note — starts as Draft. Approve to apply credit.
                </div>
                <CascadeFormFields
                  salespersons={salespersons}
                  routes={routes}
                  formSp={cnFormSp}
                  onSpChange={onCnFormSpChange}
                  formRoute={cnFormRoute}
                  onRouteChange={onCnFormRouteChange}
                  formCustomers={cnFormCustomers}
                  formData={cnForm}
                  onCustomerChange={onCnFormCustomerChange}
                  formInvoices={cnFormInvoices}
                  formInvLoading={cnFormInvLoading}
                  onInvoiceSelect={inv => setCnForm(f => ({ ...f, invoiceId: String(inv.id), invoiceNumber: inv.invoice_number, invoiceBalance: inv.balance_due }))}
                  onInvoiceClear={() => setCnForm(f => ({ ...f, invoiceId: '', invoiceNumber: '', invoiceBalance: null }))}
                />
                <div className="form-group">
                  <label className="form-label">Amount (Rs.) *</label>
                  <input type="number" min="0.01" step="0.01" className="form-input" required
                    value={cnForm.amount} onChange={e => setCnForm(f => ({ ...f, amount: e.target.value }))} placeholder="0.00" />
                </div>
                <div className="form-group">
                  <label className="form-label">Reason *</label>
                  <textarea className="form-textarea" rows={3} required
                    value={cnForm.reason} onChange={e => setCnForm(f => ({ ...f, reason: e.target.value }))}
                    placeholder="Reason for credit note…" />
                </div>
                <div className="form-group">
                  <label className="form-label">Notes (optional)</label>
                  <input type="text" className="form-input"
                    value={cnForm.notes} onChange={e => setCnForm(f => ({ ...f, notes: e.target.value }))} />
                </div>
                {cnErr && <div className="alert alert-error">{cnErr}</div>}
              </div>
              <div className="drawer-footer">
                <button type="submit" className="btn btn-primary" disabled={cnSaving} style={{ flex: 1 }}>
                  {cnSaving ? <><div className="spinner" />Saving…</> : 'Create Credit Note'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setCnDrawer(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Debit Note Creation Drawer ── */}
      {dnDrawer && !isRep && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setDnDrawer(false)}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">New Debit Note</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setDnDrawer(false)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <form onSubmit={handleCreateDn}>
              <div className="drawer-body">
                <CascadeFormFields
                  salespersons={salespersons}
                  routes={routes}
                  formSp={dnFormSp}
                  onSpChange={onDnFormSpChange}
                  formRoute={dnFormRoute}
                  onRouteChange={onDnFormRouteChange}
                  formCustomers={dnFormCustomers}
                  formData={dnForm}
                  onCustomerChange={onDnFormCustomerChange}
                  formInvoices={dnFormInvoices}
                  formInvLoading={dnFormInvLoading}
                  onInvoiceSelect={inv => setDnForm(f => ({ ...f, invoiceId: String(inv.id), invoiceNumber: inv.invoice_number, invoiceBalance: inv.balance_due }))}
                  onInvoiceClear={() => setDnForm(f => ({ ...f, invoiceId: '', invoiceNumber: '', invoiceBalance: null }))}
                />
                <div className="form-group">
                  <label className="form-label">Amount (Rs.) *</label>
                  <input type="number" min="0.01" step="0.01" className="form-input" required
                    value={dnForm.amount} onChange={e => setDnForm(f => ({ ...f, amount: e.target.value }))} placeholder="0.00" />
                </div>
                <div className="form-group">
                  <label className="form-label">Reason *</label>
                  <textarea className="form-textarea" rows={3} required
                    value={dnForm.reason} onChange={e => setDnForm(f => ({ ...f, reason: e.target.value }))}
                    placeholder="Reason for debit note…" />
                </div>
                <div className="form-group">
                  <label className="form-label">Notes (optional)</label>
                  <input type="text" className="form-input"
                    value={dnForm.notes} onChange={e => setDnForm(f => ({ ...f, notes: e.target.value }))} />
                </div>
                {dnErr && <div className="alert alert-error">{dnErr}</div>}
              </div>
              <div className="drawer-footer">
                <button type="submit" className="btn btn-primary" disabled={dnSaving} style={{ flex: 1 }}>
                  {dnSaving ? <><div className="spinner" />Saving…</> : 'Create Debit Note'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setDnDrawer(false)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── View Credit Note Drawer ── */}
      {viewCn && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setViewCn(null)}>
          <div className="drawer" style={{ maxWidth: 520 }}>
            <div className="drawer-header">
              <span className="drawer-title">{viewCn.document_number}</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setViewCn(null)}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div className="drawer-body">
              {/* Summary grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div><div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 3 }}>Customer</div><div style={{ fontWeight: 600 }}>{viewCn.customer_name}</div></div>
                <div><div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 3 }}>Status</div><span className={`badge ${STATUS_BADGE[viewCn.status] || 'badge-neutral'}`}>{viewCn.status}</span></div>
                <div><div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 3 }}>Amount</div><div style={{ fontWeight: 700, color: '#16a34a', fontSize: 18 }}>{fmtMoney(viewCn.total_amount)}</div></div>
                <div><div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 3 }}>Date</div><div>{fmtDate(viewCn.created_at)}</div></div>
                {viewCn.original_invoice_number && (
                  <div style={{ gridColumn: '1/-1' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 3 }}>Source Invoice</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontFamily: 'monospace' }}>{viewCn.original_invoice_number}</span>
                      {viewCn.invoice_id && <Link to={`/invoices/${viewCn.invoice_id}`} style={{ fontSize: 12, color: 'var(--accent-text)' }}>Open ↗</Link>}
                    </div>
                  </div>
                )}
              </div>

              {/* Reason */}
              <div style={{ background: 'var(--bg-2)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 4 }}>Reason</div>
                <div style={{ fontSize: 13, lineHeight: 1.5 }}>{viewCn.reason || '—'}</div>
              </div>
              {viewCn.notes && (
                <div style={{ background: 'var(--bg-2)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 4 }}>Notes</div>
                  <div style={{ fontSize: 13 }}>{viewCn.notes}</div>
                </div>
              )}

              {/* Settled invoices */}
              <div style={{ marginTop: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>
                  Settled Invoices
                </div>
                {viewCnLoading ? (
                  <div style={{ padding: '12px 0', display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-3)', fontSize: 13 }}>
                    <div className="spinner" style={{ width: 14, height: 14 }} /> Loading…
                  </div>
                ) : viewCnSettlements.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-3)', padding: '10px 0' }}>
                    {viewCn.status === 'issued' ? 'No invoice settlements recorded.' : 'Not yet applied — approve to settle invoices.'}
                  </div>
                ) : (
                  <div className="table-wrap" style={{ borderRadius: 8, border: '1px solid var(--border)', overflow: 'hidden' }}>
                    <table className="table" style={{ marginBottom: 0 }}>
                      <thead>
                        <tr>
                          <th>Invoice #</th>
                          <th style={{ textAlign: 'right' }}>Invoice Total</th>
                          <th style={{ textAlign: 'right' }}>Applied</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {viewCnSettlements.map(s => (
                          <tr key={s.invoice_id}>
                            <td className="mono" style={{ fontWeight: 600 }}>{s.invoice_number}</td>
                            <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{fmtMoney(s.invoice_total)}</td>
                            <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#16a34a' }}>{fmtMoney(s.amount_applied)}</td>
                            <td style={{ textAlign: 'right' }}>
                              <Link to={`/invoices/${s.invoice_id}`} style={{ fontSize: 12, color: 'var(--accent-text)', whiteSpace: 'nowrap' }}>Open ↗</Link>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={2} style={{ textAlign: 'right', fontSize: 12, fontWeight: 700, padding: '6px 8px', color: 'var(--text-2)' }}>Total Applied</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, padding: '6px 8px', color: '#16a34a' }}>
                            {fmtMoney(viewCnSettlements.reduce((s, r) => s + Number(r.amount_applied), 0))}
                          </td>
                          <td />
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>

              <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 14 }}>
                Created by: {viewCn.created_by_name || '—'}
                {viewCn.approved_by_name && <> &nbsp;|&nbsp; Approved by: {viewCn.approved_by_name}</>}
                {viewCn.approved_at && <> on {fmtDate(viewCn.approved_at)}</>}
              </div>
            </div>
            {isAdmin && viewCn.status !== 'cancelled' && viewCn.is_manual && (
              <div className="drawer-footer">
                {viewCn.status === 'draft' && (
                  <button type="button" className="btn btn-primary" style={{ flex: 1 }}
                    onClick={async () => { await approveCn(viewCn); setViewCn(null); }}>Approve</button>
                )}
                <button type="button" className="btn btn-ghost" style={{ color: 'var(--danger)' }}
                  onClick={() => { cancelCn(viewCn); setViewCn(null); }}>Cancel Note</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── View Debit Note Modal ── */}
      {viewDn && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setViewDn(null)}>
          <div className="drawer" style={{ maxWidth: 480 }}>
            <div className="drawer-header">
              <span className="drawer-title">{viewDn.document_number}</span>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button type="button" className="btn btn-ghost btn-sm" disabled={printingDnId === viewDn.id}
                  onClick={() => onPrintDn(viewDn.id, viewDn.document_number)}>
                  {printingDnId === viewDn.id ? <><div className="spinner" style={{ width: 12, height: 12 }} /> PDF…</> : '↓ PDF'}
                </button>
                <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setViewDn(null)}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                </button>
              </div>
            </div>
            <div className="drawer-body">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                <div><div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 3 }}>Customer</div><div style={{ fontWeight: 600 }}>{viewDn.customer_name}</div></div>
                <div><div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 3 }}>Status</div><span className={`badge ${STATUS_BADGE[viewDn.status] || 'badge-neutral'}`}>{viewDn.status}</span></div>
                <div><div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 3 }}>Amount</div><div style={{ fontWeight: 700, color: '#ef4444', fontSize: 18 }}>{fmtMoney(viewDn.amount)}</div></div>
                <div><div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 3 }}>Date</div><div>{fmtDate(viewDn.created_at)}</div></div>
                {viewDn.invoice_number && (
                  <div style={{ gridColumn: '1/-1' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 3 }}>Linked Invoice</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontFamily: 'monospace' }}>{viewDn.invoice_number}</span>
                      {viewDn.invoice_id && <Link to={`/invoices/${viewDn.invoice_id}`} style={{ fontSize: 12, color: 'var(--accent-text)' }}>Open ↗</Link>}
                    </div>
                  </div>
                )}
              </div>
              <div style={{ background: 'var(--bg-2)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 4 }}>Reason</div>
                <div style={{ fontSize: 13, lineHeight: 1.5 }}>{viewDn.reason}</div>
              </div>
              {viewDn.notes && (
                <div style={{ background: 'var(--bg-2)', borderRadius: 8, padding: 12, marginBottom: 12 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginBottom: 4 }}>Notes</div>
                  <div style={{ fontSize: 13 }}>{viewDn.notes}</div>
                </div>
              )}
              <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                Created by: {viewDn.created_by_name || '—'}
                {viewDn.approved_by_name && <> &nbsp;|&nbsp; Approved by: {viewDn.approved_by_name}</>}
                {viewDn.approved_at && <> on {fmtDate(viewDn.approved_at)}</>}
              </div>
            </div>
            {isAdmin && viewDn.status !== 'cancelled' && (
              <div className="drawer-footer">
                {viewDn.status === 'draft' && (
                  <button type="button" className="btn btn-primary" style={{ flex: 1 }}
                    onClick={async () => { await approveDn(viewDn.id); setViewDn(null); }}>Approve</button>
                )}
                <button type="button" className="btn btn-ghost" style={{ color: 'var(--danger)' }}
                  onClick={() => cancelDn(viewDn)}>Cancel Note</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Credit &amp; Debit Notes</h2>
          {!isRep && <p>Manage credit notes (from returns or manual) and debit note adjustments</p>}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {tab === 'credit' && isAdmin && (
            <button type="button" className="btn btn-primary" onClick={openCnDrawer}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              New Credit Note
            </button>
          )}
          {tab === 'debit' && !isRep && (
            <button type="button" className="btn btn-primary" onClick={openDnDrawer}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              New Debit Note
            </button>
          )}
        </div>
      </div>

      {/* ── Tabs ── */}
      <div style={{ display: 'flex', gap: 2, marginBottom: 18, borderBottom: '2px solid var(--border)' }}>
        {[{ key: 'credit', label: 'Credit Notes' }, { key: 'debit', label: 'Debit Notes' }].map(t => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)}
            style={{ padding: '8px 20px', border: 'none', background: 'none', cursor: 'pointer', fontWeight: tab === t.key ? 700 : 400, color: tab === t.key ? 'var(--accent)' : 'var(--text-2)', borderBottom: tab === t.key ? '2px solid var(--accent)' : '2px solid transparent', marginBottom: -2, fontSize: 14 }}>
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Credit Notes Tab ── */}
      {tab === 'credit' && (
        <>
          <div style={{ display: 'flex', gap: 10, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 260px', maxWidth: 340 }}>
              <InvoiceSearchField
                value={cnInvFilter.id}
                invoiceNumber={cnInvFilter.number}
                onSelect={inv => setCnInvFilter({ id: String(inv.id), number: inv.invoice_number })}
                onClear={() => setCnInvFilter({ id: '', number: '' })}
              />
            </div>
            {cnInvFilter.id && (
              <Link to={`/invoices/${cnInvFilter.id}`} className="btn btn-secondary btn-sm" style={{ whiteSpace: 'nowrap' }}>
                Open Invoice ↗
              </Link>
            )}
            {cnInvFilter.id && (
              <span style={{ fontSize: 12, color: 'var(--text-3)' }}>
                {filteredCreditNotes.length} note{filteredCreditNotes.length !== 1 ? 's' : ''} for {cnInvFilter.number}
              </span>
            )}
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            {cnLoading ? (
              <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>
                <div className="spinner" style={{ margin: '0 auto 12px' }} />Loading…
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Credit Note #</th>
                      <th>Customer</th>
                      <th>Orig. Invoice</th>
                      <th>Salesperson</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                      <th>Status</th>
                      <th>Date</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCreditNotes.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="table-empty">
                          {cnInvFilter.id ? 'No credit notes for this invoice' : 'No credit notes found'}
                        </td>
                      </tr>
                    ) : filteredCreditNotes.map(cn => (
                      <tr key={cn.id}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                          {cn.document_number}
                          {cn.is_manual && (
                            <span style={{ marginLeft: 6, fontSize: 10, background: 'var(--bg-2)', border: '1px solid var(--border)', borderRadius: 4, padding: '1px 5px', color: 'var(--text-3)' }}>manual</span>
                          )}
                        </td>
                        <td style={{ fontWeight: 600 }}>{cn.customer_name}</td>
                        <td style={{ fontFamily: 'monospace', fontSize: 12, color: 'var(--text-3)' }}>{cn.original_invoice_number || '—'}</td>
                        <td>{cn.salesperson_name || (cn.is_manual ? cn.created_by_name || '—' : '—')}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#16a34a', fontWeight: 600 }}>{fmtMoney(cn.total_amount)}</td>
                        <td><span className={`badge ${STATUS_BADGE[cn.status] || 'badge-neutral'}`}>{cn.status}</span></td>
                        <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{fmtDate(cn.created_at)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button type="button" className="btn btn-ghost btn-sm" style={{ marginRight: 4 }} onClick={() => openViewCn(cn)}>View</button>
                          {isAdmin && cn.is_manual && cn.status === 'draft' && (
                            <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--success)', marginRight: 4 }} onClick={() => approveCn(cn)}>Approve</button>
                          )}
                          {isAdmin && cn.is_manual && cn.status !== 'cancelled' && (
                            <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => cancelCn(cn)}>Cancel</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* ── Debit Notes Tab ── */}
      {tab === 'debit' && (
        <>
          <div style={{ display: 'flex', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
            <input type="text" className="form-input" placeholder="D/N No…" value={dnSearch}
              onChange={e => setDnSearch(e.target.value)} style={{ width: 130 }} />
            <input type="text" className="form-input" placeholder="Customer…" value={dnCustSearch}
              onChange={e => setDnCustSearch(e.target.value)} style={{ width: 180 }} />
            {!isRep && (
              <select className="form-select" value={dnSpFilter} onChange={e => setDnSpFilter(e.target.value)} style={{ width: 160 }}>
                <option value="">All Reps</option>
                {salespersons.map(sp => <option key={sp.id} value={sp.id}>{sp.full_name || sp.username}</option>)}
              </select>
            )}
            {!isRep && (
              <select className="form-select" value={dnRouteFilter} onChange={e => setDnRouteFilter(e.target.value)} style={{ width: 160 }}>
                <option value="">All Routes</option>
                {routes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            )}
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            {dnLoading ? (
              <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>
                <div className="spinner" style={{ margin: '0 auto 12px' }} />Loading…
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Debit Note #</th>
                      <th>Customer</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                      <th>Reason</th>
                      <th>Status</th>
                      <th>Date</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDebitNotes.length === 0 ? (
                      <tr><td colSpan={7} className="table-empty">No debit notes found</td></tr>
                    ) : filteredDebitNotes.map(dn => (
                      <tr key={dn.id} style={{ cursor: 'pointer' }} onClick={() => setViewDn(dn)}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 700 }}>{dn.document_number}</td>
                        <td style={{ fontWeight: 600 }}>{dn.customer_name}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#ef4444', fontWeight: 600 }}>{fmtMoney(dn.amount)}</td>
                        <td style={{ fontSize: 13, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={dn.reason}>{dn.reason}</td>
                        <td><span className={`badge ${STATUS_BADGE[dn.status] || 'badge-neutral'}`}>{dn.status}</span></td>
                        <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{fmtDate(dn.created_at)}</td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }} onClick={e => e.stopPropagation()}>
                          <button type="button" className="btn btn-ghost btn-sm" style={{ marginRight: 4 }}
                            disabled={printingDnId === dn.id} onClick={() => onPrintDn(dn.id, dn.document_number)}>
                            {printingDnId === dn.id ? '…' : '↓ PDF'}
                          </button>
                          {isAdmin && dn.status === 'draft' && (
                            <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--success)', marginRight: 4 }} onClick={() => approveDn(dn.id)}>Approve</button>
                          )}
                          {isAdmin && dn.status !== 'cancelled' && (
                            <button type="button" className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => cancelDn(dn)}>Cancel</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </Layout>
  );
}
