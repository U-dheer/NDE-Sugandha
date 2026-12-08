import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { useToast } from '../components/Toast';
import { shopApi, salespersonApi } from '../services/day7';
import { productsApi } from '../services/day3';
import { salesReferenceApi, invoiceApi } from '../services/day8';
import { useAuth } from '../context/AuthContext';
import { fmtQty } from '../utils';

function money(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function SalesReferenceDetail() {
  const { id }   = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [ref,          setRef]          = useState(null);
  const [invoice,      setInvoice]      = useState(null);
  const [shops,        setShops]        = useState([]);
  const [products,     setProducts]     = useState([]);
  const [people,       setPeople]       = useState([]);
  const [lines,        setLines]        = useState([]);
  const [shopId,       setShopId]       = useState('');
  const [salespersonId,setSalespersonId]= useState('');
  const [visitDate,    setVisitDate]    = useState('');
  const [nextVisitDate,setNextVisitDate]= useState('');
  const [notes,        setNotes]        = useState('');
  const [paymentType,  setPaymentType]  = useState('cash');
  const [amountPaid,   setAmountPaid]   = useState('');
  const [dueDate,      setDueDate]      = useState('');
  const [customMessage,setCustomMessage]= useState("Cheques should be drawn in favour of 'VDREX LANKA'");
  const [saveErr,      setSaveErr]      = useState('');
  const [submitErr,    setSubmitErr]    = useState('');
  const [busy,         setBusy]         = useState(false);
  const [sortDir,      setSortDir]      = useState('asc');

  // Open pre-order invoicing state
  const [avail,        setAvail]        = useState(null);
  const [availLoading, setAvailLoading] = useState(false);
  const [invoiceQtys,  setInvoiceQtys]  = useState({});

  // Cancel modal state
  const [showCancel,   setShowCancel]   = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelBusy,   setCancelBusy]   = useState(false);
  const [cancelErr,    setCancelErr]    = useState('');

  const adminLike  = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant';
  const canBill    = adminLike || user?.role === 'agent';
  const canCancel  = user?.role !== 'agent';
  const toast      = useToast();
  const [dlPdf,    setDlPdf]    = useState(false);

  const downloadInvoicePdf = async () => {
    if (!invoice) return;
    setDlPdf(true);
    try {
      const res = await invoiceApi.getPdfBlob(invoice.id);
      const blob = res.data;
      if (blob.type?.includes('application/json')) {
        const text = await blob.text();
        throw new Error(JSON.parse(text).message || 'PDF error');
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${invoice.invoice_number || 'invoice'}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (ex) {
      toast(ex.message || 'PDF download failed', 'error');
    } finally { setDlPdf(false); }
  };
  const skuNum = (sku) => { const n = parseInt((sku || '').replace(/[^0-9]/g, ''), 10); return isNaN(n) ? Infinity : n; };
  const sortedProducts = [...products].sort((a, b) => { const d = skuNum(a.sku) - skuNum(b.sku); return sortDir === 'desc' ? -d : d; });

  const load = useCallback(async () => {
    const res = await salesReferenceApi.get(id);
    const r   = res.data.sales_reference;
    setRef(r);
    setInvoice(res.data.invoice || null);
    setShopId(String(r.shop_id));
    setVisitDate(r.visit_date?.slice(0, 10) || '');
    setNextVisitDate(r.next_visit_date?.slice(0, 10) || '');
    setNotes(r.notes || '');
    setSalespersonId(String(r.salesperson_id || ''));
    const its = (res.data.items || []).map(it => ({
      productId:            String(it.product_id),
      productName:          it.product_name || '',
      quantity:             String(it.quantity),
      unitPrice:            it.unit_price != null ? String(it.unit_price) : '',
      extraDiscountPercent: String(it.extra_discount_percent ?? 0),
    }));
    setLines(its.length ? its : [{ productId: '', productName: '', quantity: '', unitPrice: '' }]);
  }, [id]);

  useEffect(() => {
    (async () => {
      try {
        await load();
        const [sh, pr] = await Promise.all([
          shopApi.list({ is_active: 'true' }),
          productsApi.list({ is_active: 'true', isFinishedGood: 'true' }),
        ]);
        setShops(sh.data.shops || []);
        setProducts(pr.data.products || []);
        if (adminLike) {
          const p = await salespersonApi.list({ is_active: 'true' });
          setPeople(p.data.salespersons || []);
        }
      } catch (ex) {
        setSaveErr(ex.response?.data?.message || 'Failed to load');
      }
    })();
  }, [id, load, adminLike]);

  // Load stock availability when viewing a confirmed (open) pre-order
  useEffect(() => {
    if (ref?.status !== 'open') return;
    setAvailLoading(true);
    salesReferenceApi.preOrderAvailability(id)
      .then(r => {
        setAvail(r.data);
        const init = {};
        for (const ln of r.data.lines || []) {
          init[ln.product_id] = String(ln.suggested_invoice_qty);
        }
        setInvoiceQtys(init);
      })
      .catch(() => {})
      .finally(() => setAvailLoading(false));
  }, [id, ref?.status]);

  const addLine    = () => setLines(l => [...l, { productId: '', productName: '', quantity: '', unitPrice: '' }]);
  const removeLine = (i) => setLines(l => l.filter((_, j) => j !== i));
  const setLine    = (i, field, val) => {
    setLines(rows => rows.map((row, j) => {
      if (j !== i) return row;
      const updated = { ...row, [field]: val };
      if (field === 'productId') {
        const p = products.find(x => String(x.id) === val);
        updated.productName = p?.name || '';
        if (!row.unitPrice && p?.default_selling_price) updated.unitPrice = String(p.default_selling_price);
      }
      return updated;
    }));
  };

  const buildItems = () =>
    lines
      .filter(l => l.productId && l.quantity)
      .map(l => {
        const o = { productId: parseInt(l.productId, 10), quantity: parseFloat(l.quantity) };
        if (l.unitPrice) o.unitPrice = parseFloat(l.unitPrice);
        return o;
      });

  const onSave = async (e) => {
    e.preventDefault();
    if (ref?.status !== 'draft') return;
    setSaveErr(''); setSubmitErr(''); setBusy(true);
    try {
      const items = buildItems();
      if (!items.length) { setSaveErr('Add at least one product line.'); setBusy(false); return; }
      const payload = { shopId: parseInt(shopId, 10), visitDate, nextVisitDate, notes, items };
      if (adminLike && salespersonId) payload.salespersonId = parseInt(salespersonId, 10);
      await salesReferenceApi.update(id, payload);
      toast('Billing reference saved', 'success');
      await load();
    } catch (ex) {
      setSaveErr(ex.response?.data?.message || 'Save failed');
    } finally { setBusy(false); }
  };

  const onSubmit = async () => {
    if (ref?.status !== 'draft') return;
    setSaveErr(''); setSubmitErr(''); setBusy(true);
    try {
      // Save draft first
      const items = buildItems();
      if (!items.length) { setSubmitErr('Add at least one product line before submitting.'); setBusy(false); return; }
      const updatePayload = { shopId: parseInt(shopId, 10), visitDate, nextVisitDate, notes, items };
      if (adminLike && salespersonId) updatePayload.salespersonId = parseInt(salespersonId, 10);
      await salesReferenceApi.update(id, updatePayload);

      // Then submit
      const body = { paymentType };
      if (paymentType === 'partial') {
        if (!amountPaid) { setSubmitErr('Enter the amount paid for a partial payment.'); setBusy(false); return; }
        body.amountPaid = parseFloat(amountPaid);
      }
      if (paymentType !== 'cash') {
        if (!dueDate) { setSubmitErr('A due date is required for credit or partial payment.'); setBusy(false); return; }
        body.dueDate = dueDate;
      }
      if (customMessage.trim()) body.customMessage = customMessage.trim();

      const res = await salesReferenceApi.submit(id, body);
      toast('Invoice created successfully', 'success');
      navigate(`/invoices/${res.data.invoice_id}`);
    } catch (ex) {
      const msg = ex.response?.data?.message || 'Submit failed';
      const details = ex.response?.data?.details;
      setSubmitErr(details ? `${msg} — ${JSON.stringify(details)}` : msg);
    } finally { setBusy(false); }
  };

  const onCancel = async () => {
    if (isOpen && cancelReason.trim().length < 10) {
      setCancelErr('Please enter a reason (at least 10 characters)');
      return;
    }
    setCancelBusy(true); setCancelErr('');
    try {
      await salesReferenceApi.cancel(id, { reason: cancelReason.trim(), cancellationReason: cancelReason.trim() });
      toast('Pre-order cancelled', 'success');
      navigate('/sales-references');
    } catch (ex) {
      setCancelErr(ex.response?.data?.message || 'Cancel failed');
    } finally { setCancelBusy(false); }
  };

  const onInvoiceOpen = async () => {
    setSubmitErr(''); setBusy(true);
    try {
      const lineOverrides = (avail?.lines || []).map(ln => ({
        productId: ln.product_id,
        quantity:  Math.max(0, parseFloat(invoiceQtys[ln.product_id] || '0') || 0),
      })).filter(o => o.quantity > 0);

      if (!lineOverrides.length) {
        setSubmitErr('No quantity to invoice — all products are out of stock or set to 0.');
        setBusy(false);
        return;
      }
      const body = { paymentType, lineOverrides };
      if (paymentType === 'partial') {
        if (!amountPaid) { setSubmitErr('Enter the amount paid.'); setBusy(false); return; }
        body.amountPaid = parseFloat(amountPaid);
      }
      if (paymentType !== 'cash') {
        if (!dueDate) { setSubmitErr('A due date is required.'); setBusy(false); return; }
        body.dueDate = dueDate;
      }
      if (customMessage.trim()) body.customMessage = customMessage.trim();
      const res = await salesReferenceApi.submit(id, body);
      toast('Invoice created successfully', 'success');
      navigate(`/invoices/${res.data.invoice_id}`);
    } catch (ex) {
      const msg = ex.response?.data?.message || 'Submit failed';
      const details = ex.response?.data?.details;
      setSubmitErr(details ? `${msg} — ${JSON.stringify(details)}` : msg);
    } finally { setBusy(false); }
  };

  if (!ref) {
    return (
      <Layout title="Billing Reference">
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          {saveErr ? <span style={{ color: 'var(--danger)' }}>{saveErr}</span> : <><div className="spinner" /> Loading…</>}
        </div>
      </Layout>
    );
  }

  const isDraft     = ref.status === 'draft';
  const isOpen      = ref.status === 'open';
  const isSubmitted = ref.status === 'submitted';

  return (
    <Layout title={`Billing Reference #${id}`}>
      <div style={{ marginBottom: 12 }}>
        <Link to="/sales-references" style={{ fontSize: 13, color: 'var(--text-3)' }}>← Billing References</Link>
      </div>

      {/* ── Status banner ── */}
      {isSubmitted && invoice && (
        <div className="alert" style={{ background: 'rgba(16,185,129,0.1)', border: '1px solid var(--success)', marginBottom: 14, color: 'var(--success)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><polyline points="20 6 9 17 4 12"/></svg>
          <span>
            Submitted — Invoice{' '}
            <Link to={`/invoices/${invoice.id}`} style={{ color: 'var(--success)', textDecoration: 'underline' }}>
              {invoice.invoice_number}
            </Link>{' '}generated ({invoice.status})
          </span>
          <button
            type="button"
            onClick={downloadInvoicePdf}
            disabled={dlPdf}
            title="Download invoice PDF"
            style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(16,185,129,0.15)', border: '1px solid var(--success)', borderRadius: 'var(--r-md)', padding: '4px 12px', color: 'var(--success)', cursor: 'pointer', fontSize: 13, fontWeight: 600, flexShrink: 0 }}>
            {dlPdf
              ? <><div className="spinner" style={{ width: 13, height: 13 }} />Downloading…</>
              : <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>Download PDF</>
            }
          </button>
        </div>
      )}

      {/* ── Open pre-order banner ── */}
      {isOpen && (
        <div className="alert" style={{ background: 'rgba(245,158,11,0.1)', border: '1px solid #f59e0b', marginBottom: 14, color: '#92400e', fontWeight: 600 }}>
          ⏳ This pre-sales order is confirmed by the rep and waiting to be invoiced.
          {ref.delivery_date && <span style={{ marginLeft: 8, fontWeight: 400 }}>Delivery: {ref.delivery_date?.slice(0,10)}</span>}
        </div>
      )}

      {/* ── Open pre-order: stock matching + invoice ── */}
      {isOpen && canBill && (
        <div className="card" style={{ border: '2px solid #f59e0b', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round"><path d="M20 7H4a2 2 0 00-2 2v6a2 2 0 002 2h16a2 2 0 002-2V9a2 2 0 00-2-2z"/><path d="M16 21V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v16"/></svg>
            <span style={{ fontWeight: 700, fontSize: 15 }}>Stock Check &amp; Invoice</span>
          </div>

          {availLoading && <div style={{ color: 'var(--text-3)', fontSize: 13 }}>Checking van stock…</div>}

          {!availLoading && avail && (
            <>
              {/* Summary chips */}
              <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 700, padding: '4px 12px', borderRadius: 20, background: '#d1fae5', color: '#065f46' }}>
                  ✓ {avail.summary.lines_with_rep_stock} product{avail.summary.lines_with_rep_stock !== 1 ? 's' : ''} in stock
                </span>
                {avail.summary.lines_no_rep_stock > 0 && (
                  <span style={{ fontSize: 12, fontWeight: 700, padding: '4px 12px', borderRadius: 20, background: '#fee2e2', color: '#991b1b' }}>
                    ✕ {avail.summary.lines_no_rep_stock} out of stock
                  </span>
                )}
              </div>

              {/* Stock table */}
              <div className="table-wrap" style={{ marginBottom: 16 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th style={{ width: 110, textAlign: 'right' }}>Ordered</th>
                      <th style={{ width: 110, textAlign: 'right' }}>Van Stock</th>
                      <th style={{ width: 130, textAlign: 'right' }}>Invoice Qty</th>
                      <th style={{ width: 110, textAlign: 'right' }}>Short</th>
                    </tr>
                  </thead>
                  <tbody>
                    {avail.lines.map(ln => {
                      const invoiceQty = Math.max(0, parseFloat(invoiceQtys[ln.product_id] || '0') || 0);
                      const short      = Math.max(0, ln.preorder_qty - invoiceQty);
                      const overStock  = invoiceQty > ln.rep_stock;
                      const fullFill   = invoiceQty >= ln.preorder_qty && !overStock;
                      const partial    = invoiceQty > 0 && invoiceQty < ln.preorder_qty;
                      const noStock    = ln.rep_stock <= 0;
                      return (
                        <tr key={ln.product_id}>
                          <td>
                            <div style={{ fontWeight: 600 }}>{ln.product_name}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{ln.sku}</div>
                          </td>
                          <td style={{ textAlign: 'right' }}>{fmtQty(ln.preorder_qty)}</td>
                          <td style={{ textAlign: 'right' }}>
                            <span style={{ fontWeight: 700, color: noStock ? '#dc2626' : ln.rep_stock < ln.preorder_qty ? '#f59e0b' : '#16a34a' }}>
                              {fmtQty(ln.rep_stock)}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <input
                              type="number"
                              min="0"
                              max={ln.rep_stock}
                              step="0.001"
                              className="form-input"
                              style={{ width: 90, textAlign: 'right', borderColor: overStock ? '#dc2626' : undefined }}
                              value={invoiceQtys[ln.product_id] ?? ''}
                              onChange={e => setInvoiceQtys(q => ({ ...q, [ln.product_id]: e.target.value }))}
                            />
                            {overStock && (
                              <div style={{ fontSize: 10, color: '#dc2626', marginTop: 2 }}>Exceeds stock</div>
                            )}
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            {short > 0
                              ? <span style={{ color: '#dc2626', fontWeight: 700 }}>−{fmtQty(short)}</span>
                              : <span style={{ color: '#16a34a' }}>✓</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {avail.summary.lines_no_rep_stock > 0 && (
                <div className="alert" style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid #fca5a5', marginBottom: 14, color: '#991b1b', fontSize: 13 }}>
                  Some products have no van stock. They will be skipped in the invoice. Only products with Invoice Qty &gt; 0 will be billed.
                </div>
              )}

              {/* Payment fields */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14, marginBottom: 16 }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Payment Type *</label>
                  <select className="form-select" value={paymentType} onChange={e => { setPaymentType(e.target.value); setAmountPaid(''); setDueDate(''); }}>
                    <option value="cash">Cash — paid in full</option>
                    <option value="credit">Credit — full amount on account</option>
                    <option value="partial">Partial — part now, rest on account</option>
                  </select>
                </div>
                {paymentType === 'partial' && (
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Amount Paid (LKR) *</label>
                    <input type="number" min="0.01" step="0.01" className="form-input"
                      value={amountPaid} onChange={e => setAmountPaid(e.target.value)} placeholder="0.00" />
                  </div>
                )}
                {paymentType !== 'cash' && (
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Balance Due Date *</label>
                    <input type="date" className="form-input" value={dueDate} onChange={e => setDueDate(e.target.value)} />
                  </div>
                )}
              </div>

              <div className="form-group" style={{ marginBottom: 16 }}>
                <label className="form-label">Note on Invoice</label>
                <textarea className="form-input" rows={3}
                  placeholder="Optional message printed on the invoice…"
                  value={customMessage} onChange={e => setCustomMessage(e.target.value)}
                  style={{ resize: 'vertical' }} />
              </div>

              {submitErr && (
                <div className="alert alert-error" style={{ marginBottom: 14 }}>
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
                  {submitErr}
                </div>
              )}

              <button type="button" className="btn btn-primary" disabled={busy} onClick={onInvoiceOpen} style={{ minWidth: 180 }}>
                {busy
                  ? <><div className="spinner" />Creating Invoice…</>
                  : <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ marginRight: 6 }}><polyline points="20 6 9 17 4 12"/></svg>Create Invoice</>
                }
              </button>
            </>
          )}
        </div>
      )}

      {/* ── Details / Edit form ── */}
      <form onSubmit={onSave}>
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-title" style={{ marginBottom: 14 }}>Visit Details</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
            {adminLike && (
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Salesperson</label>
                <select className="form-select" value={salespersonId} onChange={e => setSalespersonId(e.target.value)} disabled={!isDraft}>
                  <option value="">— Select —</option>
                  {people.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                </select>
              </div>
            )}
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Shop</label>
              <select className="form-select" required value={shopId} onChange={e => setShopId(e.target.value)} disabled={!isDraft}>
                <option value="">— Select shop —</option>
                {shops.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Visit Date</label>
              <input type="date" className="form-input" required value={visitDate} onChange={e => setVisitDate(e.target.value)} disabled={!isDraft} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Next Visit Date</label>
              <input type="date" className="form-input" required value={nextVisitDate} onChange={e => setNextVisitDate(e.target.value)} disabled={!isDraft} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Notes</label>
              <input className="form-input" value={notes} onChange={e => setNotes(e.target.value)} disabled={!isDraft} placeholder="Optional…" />
            </div>
          </div>
        </div>

        {/* ── Product lines ── */}
        <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 14 }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span className="card-title">Products Sold</span>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select className="form-select" value={sortDir} onChange={e => setSortDir(e.target.value)} style={{ height: 32, fontSize: 12, padding: '0 8px' }}>
                <option value="asc">SKU: First to Last</option>
                <option value="desc">SKU: Last to First</option>
              </select>
            </div>
            {isDraft && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={addLine}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                Add Line
              </button>
            )}
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th style={{ width: 110 }}>Qty</th>
                  <th style={{ width: 130 }}>Unit Price</th>
                  {isDraft && <th style={{ width: 44 }} />}
                </tr>
              </thead>
              <tbody>
                {lines.map((line, i) => (
                  <tr key={i}>
                    <td>
                      {isDraft ? (
                        <select className="form-select" value={line.productId} onChange={e => setLine(i, 'productId', e.target.value)}>
                          <option value="">— Select product —</option>
                          {sortedProducts.map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                        </select>
                      ) : (
                        <span className="text-strong">{line.productName || `Product #${line.productId}`}</span>
                      )}
                    </td>
                    <td>
                      {isDraft
                        ? <input type="number" min="0.001" step="0.001" className="form-input" placeholder="Qty" value={line.quantity} onChange={e => setLine(i, 'quantity', e.target.value)} />
                        : <span>{fmtQty(line.quantity)}</span>}
                    </td>
                    <td>
                      {isDraft
                        ? <input type="number" min="0" step="0.01" className="form-input" placeholder="Default" value={line.unitPrice} onChange={e => setLine(i, 'unitPrice', e.target.value)} />
                        : <span className="mono">{money(line.unitPrice)}</span>}
                    </td>
                    {isDraft && (
                      <td>
                        {lines.length > 1 && (
                          <button type="button" className="btn btn-ghost btn-icon btn-sm" style={{ color: 'var(--danger)' }} onClick={() => removeLine(i)}>
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/></svg>
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {saveErr && (
          <div className="alert alert-error" style={{ marginBottom: 14 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
            {saveErr}
          </div>
        )}

        {isDraft && (
          <button type="submit" className="btn btn-secondary" disabled={busy} style={{ marginBottom: 24 }}>
            {busy ? <><div className="spinner" />Saving…</> : 'Save Draft'}
          </button>
        )}
      </form>

      {/* ── Submit & Invoice section ── */}
      {isDraft && (
        <div className="card" style={{ border: '2px solid var(--accent)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round">
              <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
              <polyline points="14 2 14 8 20 8"/>
              <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
            </svg>
            <span style={{ fontWeight: 700, fontSize: 15 }}>Submit & Generate Invoice</span>
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 16 }}>
            Once submitted, an invoice will be created automatically and stock will be deducted. This cannot be undone.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14, marginBottom: 16 }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Payment Type *</label>
              <select className="form-select" value={paymentType} onChange={e => { setPaymentType(e.target.value); setAmountPaid(''); setDueDate(''); }}>
                <option value="cash">Cash — paid in full now</option>
                <option value="credit">Credit — full amount on account</option>
                <option value="partial">Partial — part now, rest on account</option>
              </select>
            </div>
            {paymentType === 'partial' && (
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Amount Paid Now (LKR) *</label>
                <input type="number" min="0.01" step="0.01" className="form-input"
                  value={amountPaid} onChange={e => setAmountPaid(e.target.value)} placeholder="0.00" />
              </div>
            )}
            {(paymentType === 'credit' || paymentType === 'partial') && (
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Balance Due Date *</label>
                <input type="date" className="form-input" value={dueDate} onChange={e => setDueDate(e.target.value)} />
              </div>
            )}
          </div>

          <div className="form-group" style={{ marginBottom: 16 }}>
            <label className="form-label">Note on Invoice</label>
            <textarea className="form-input" rows={3}
              placeholder="Optional message printed on the invoice…"
              value={customMessage} onChange={e => setCustomMessage(e.target.value)}
              style={{ resize: 'vertical' }} />
          </div>

          {submitErr && (
            <div className="alert alert-error" style={{ marginBottom: 14 }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
              <div>
                <strong>Submit failed:</strong> {submitErr}
                {submitErr.includes('Insufficient stock') && (
                  <div style={{ marginTop: 6, fontSize: 12 }}>
                    There is no stock available for one or more products. Make sure products have been received via GRN and loaded via a Loading Sheet before submitting a sales reference.
                  </div>
                )}
              </div>
            </div>
          )}

          <button type="button" className="btn btn-primary" disabled={busy} onClick={onSubmit} style={{ minWidth: 180 }}>
            {busy
              ? <><div className="spinner" />Generating Invoice…</>
              : <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ marginRight: 6 }}><polyline points="20 6 9 17 4 12"/></svg>Submit & Create Invoice</>
            }
          </button>
        </div>
      )}
      {/* ── Cancel button (draft or open, not submitted) ── */}
      {(isDraft || isOpen) && canCancel && (
        <div style={{ marginTop: 24, paddingBottom: 8 }}>
          <button
            type="button"
            onClick={() => { setShowCancel(true); setCancelReason(''); setCancelErr(''); }}
            style={{
              background: 'transparent', border: '1.5px solid #fca5a5',
              color: '#dc2626', borderRadius: 8, padding: '8px 18px',
              fontSize: 13, fontWeight: 700, cursor: 'pointer',
            }}
          >
            Cancel Pre-Order
          </button>
        </div>
      )}

      {/* ── Cancel modal ── */}
      {showCancel && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          zIndex: 999, padding: 20,
        }}>
          <div style={{
            background: 'var(--bg-elevated)', borderRadius: 16,
            padding: 24, width: '100%', maxWidth: 440,
            boxShadow: '0 20px 60px rgba(0,0,0,0.3)',
          }}>
            <div style={{ fontWeight: 800, fontSize: 17, color: '#dc2626', marginBottom: 6 }}>
              Cancel Pre-Order
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 16 }}>
              {ref?.preorder_number} — {ref?.shop_name}
            </div>

            {isOpen && (
              <>
                <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-2)', display: 'block', marginBottom: 6 }}>
                  Reason for cancellation * <span style={{ color: '#dc2626' }}>(required, min 10 chars)</span>
                </label>
                <textarea
                  rows={3}
                  placeholder="e.g. Customer cancelled order, wrong products, delivery issue…"
                  value={cancelReason}
                  onChange={e => setCancelReason(e.target.value)}
                  style={{
                    width: '100%', padding: '10px 12px', borderRadius: 8,
                    border: '1.5px solid var(--border)', background: 'var(--bg-base)',
                    color: 'var(--text-1)', fontSize: 13, resize: 'none',
                    outline: 'none', boxSizing: 'border-box', marginBottom: 8,
                  }}
                />
                <div style={{ fontSize: 11, color: '#f59e0b', marginBottom: 8 }}>
                  ⚠ Cancelling a confirmed pre-order will release the credit hold (Rs {Number(ref?.credit_reserved_amount || 0).toLocaleString()} back to customer credit).
                </div>
              </>
            )}

            {isDraft && (
              <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 16 }}>
                This draft has no credit hold. Cancelling will remove it permanently.
              </div>
            )}

            {cancelErr && (
              <div style={{ color: '#dc2626', fontSize: 12, marginBottom: 10 }}>{cancelErr}</div>
            )}

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => setShowCancel(false)}
                style={{
                  flex: 1, padding: '10px', borderRadius: 8, border: '1px solid var(--border)',
                  background: 'transparent', color: 'var(--text-2)', fontWeight: 700, cursor: 'pointer',
                }}
              >
                Keep Order
              </button>
              <button
                onClick={onCancel}
                disabled={cancelBusy}
                style={{
                  flex: 1, padding: '10px', borderRadius: 8, border: 'none',
                  background: cancelBusy ? '#fca5a5' : '#dc2626',
                  color: '#fff', fontWeight: 700, cursor: 'pointer',
                }}
              >
                {cancelBusy ? 'Cancelling…' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

    </Layout>
  );
}
