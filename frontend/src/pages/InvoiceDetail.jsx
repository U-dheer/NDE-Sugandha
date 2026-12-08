import { useEffect, useState, useCallback, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { useBranding } from '../context/BrandingContext';
import { invoiceApi } from '../services/day8';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { getSavedPrinter, sendToPrinter } from '../services/bluetoothPrint';
import { buildInvoiceReceipt, getSavedPaperWidth } from '../services/escpos';
import PrinterSetupPanel from '../components/PrinterSetupPanel';

function money(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(s) {
  if (!s) return '—';
  return String(s).slice(0, 10);
}

const STATUS_STYLE = {
  paid:      { badge: 'badge-success', color: 'var(--success)' },
  open:      { badge: 'badge-warning', color: 'var(--warning)' },
  partial:   { badge: 'badge-warning', color: 'var(--warning)' },
  cancelled: { badge: 'badge-neutral', color: 'var(--text-3)'  },
};

export default function InvoiceDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const confirm = useConfirm();

  const canReturn = ['admin', 'super_admin', 'accountant', 'sales_rep', 'agent'].includes(user?.role);
  const isAdmin   = user?.role === 'admin' || user?.role === 'super_admin';
  const toast     = useToast();
  const { branding } = useBranding();

  const [inv,        setInv]        = useState(null);
  const [err,        setErr]        = useState('');
  const [dueDate,    setDueDate]    = useState('');
  const [amountPaid, setAmountPaid] = useState('');
  const [busy,       setBusy]       = useState(false);
  const [btPrinting, setBtPrinting] = useState(false);
  const [btErr,      setBtErr]      = useState('');
  const [showPrinterSetup, setShowPrinterSetup] = useState(false);
  const [debitNotes, setDebitNotes] = useState([]);
  const [patchReason, setPatchReason] = useState('');
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [receiptMode, setReceiptMode] = useState('cash');
  const [receiptAmount, setReceiptAmount] = useState('');
  const [receiptChequeNo, setReceiptChequeNo] = useState('');
  const [receiptBank, setReceiptBank] = useState('');
  const [receiptDate, setReceiptDate] = useState('');
  const [receiptBusy, setReceiptBusy] = useState(false);
  const [showCNModal, setShowCNModal] = useState(false);
  const [cnAmount, setCnAmount] = useState('');
  const [cnReason, setCnReason] = useState('');
  const [cnNotes, setCnNotes] = useState('');
  const [cnBusy, setCnBusy] = useState(false);
  const [showDNModal, setShowDNModal] = useState(false);
  const [dnAmount, setDnAmount] = useState('');
  const [dnReason, setDnReason] = useState('');
  const [dnNotes, setDnNotes] = useState('');
  const [dnBusy, setDnBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await invoiceApi.get(id);
    const row = res.data.invoice;
    setInv(row);
    setDueDate(fmtDate(row.due_date));
    setAmountPaid(row.amount_paid != null ? String(row.amount_paid) : '');
  }, [id]);

  useEffect(() => {
    (async () => {
      try { await load(); }
      catch (ex) { setErr(ex.response?.data?.message || 'Failed to load invoice'); }
    })();
  }, [load]);

  useEffect(() => {
    api.get(`/debit-notes?invoiceId=${id}`)
      .then(r => setDebitNotes(r.data?.debitNotes ?? []))
      .catch(() => {});
  }, [id]);

  const onPatch = async (e) => {
    e.preventDefault();
    if (!patchReason.trim()) {
      setErr('Reason is required before saving changes');
      return;
    }
    const ok = await confirm({
      title: 'Confirm adjustment',
      message: `Reason: "${patchReason.trim()}"\n\nSave these changes to the invoice?`,
      confirmLabel: 'Save Changes',
    });
    if (!ok) return;
    setErr(''); setBusy(true);
    try {
      const payload = { dueDate };
      if (isAdmin && amountPaid !== '') payload.amountPaid = parseFloat(amountPaid);
      const res = await invoiceApi.patch(id, payload);
      setInv(res.data.invoice);
      setPatchReason('');
      toast('Invoice updated', 'success');
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Update failed');
    } finally { setBusy(false); }
  };

  const openReceiptModal = () => {
    setReceiptAmount(inv?.balance_due != null ? String(Number(inv.balance_due).toFixed(2)) : '');
    setReceiptMode('cash');
    setReceiptChequeNo('');
    setReceiptBank('');
    setReceiptDate(new Date().toISOString().slice(0, 10));
    setShowReceiptModal(true);
  };

  const onReceiptSubmit = async () => {
    if (!receiptAmount || parseFloat(receiptAmount) <= 0) { toast('Enter a valid amount', 'error'); return; }
    if (receiptMode === 'cheque' && !receiptChequeNo.trim()) { toast('Cheque number is required', 'error'); return; }
    setReceiptBusy(true);
    try {
      await api.post(`/invoices/${id}/collect-payment`, {
        mode: receiptMode,
        amount: parseFloat(receiptAmount),
        ...(receiptMode === 'cheque' ? { chequeNo: receiptChequeNo.trim(), bank: receiptBank.trim(), chequeDate: receiptDate } : {}),
      });
      setShowReceiptModal(false);
      await load();
      toast('Payment collected', 'success');
    } catch (ex) {
      toast(ex.response?.data?.message || 'Failed to collect payment', 'error');
    } finally { setReceiptBusy(false); }
  };

  const openCNModal = () => {
    setCnAmount(inv?.balance_due != null ? String(Number(inv.balance_due).toFixed(2)) : '');
    setCnReason('');
    setCnNotes('');
    setShowCNModal(true);
  };

  const onCNSubmit = async () => {
    if (!cnReason.trim()) { toast('Reason is required', 'error'); return; }
    if (!cnAmount || parseFloat(cnAmount) <= 0) { toast('Enter a valid amount', 'error'); return; }
    setCnBusy(true);
    try {
      await api.post('/customer-returns/credit-notes', {
        customerId: inv.customer_id,
        invoiceId: Number(id),
        amount: parseFloat(cnAmount),
        reason: cnReason.trim(),
        ...(cnNotes.trim() ? { notes: cnNotes.trim() } : {}),
      });
      setShowCNModal(false);
      await load();
      toast('Credit note created', 'success');
    } catch (ex) {
      toast(ex.response?.data?.message || 'Failed to create credit note', 'error');
    } finally { setCnBusy(false); }
  };

  const openDNModal = () => {
    setDnAmount(inv?.balance_due != null ? String(Number(inv.balance_due).toFixed(2)) : '');
    setDnReason('');
    setDnNotes('');
    setShowDNModal(true);
  };

  const onDNSubmit = async () => {
    if (!dnReason.trim()) { toast('Reason is required', 'error'); return; }
    if (!dnAmount || parseFloat(dnAmount) <= 0) { toast('Enter a valid amount', 'error'); return; }
    setDnBusy(true);
    try {
      await api.post('/debit-notes', {
        customerId: inv.customer_id,
        invoiceId: Number(id),
        amount: parseFloat(dnAmount),
        reason: dnReason.trim(),
        ...(dnNotes.trim() ? { notes: dnNotes.trim() } : {}),
      });
      setShowDNModal(false);
      const r = await api.get(`/debit-notes?invoiceId=${id}`);
      setDebitNotes(r.data?.debitNotes ?? []);
      toast('Debit note created', 'success');
    } catch (ex) {
      toast(ex.response?.data?.message || 'Failed to create debit note', 'error');
    } finally { setDnBusy(false); }
  };

  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [cancelReason,    setCancelReason]    = useState('');

  const onCancel = () => {
    setCancelReason('');
    setCancelModalOpen(true);
  };

  const doCancel = async () => {
    if (!cancelReason.trim()) return;
    setCancelModalOpen(false);
    setBusy(true);
    try {
      const res = await invoiceApi.cancel(id, { reason: cancelReason.trim() });
      setInv(res.data.invoice);
      toast('Invoice cancelled', 'warning');
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Cancel failed');
    } finally { setBusy(false); }
  };

  const onPdf = async () => {
    setErr('');
    try {
      const res = await invoiceApi.getPdfBlob(id);
      const blob = res.data;
      if (blob.type?.includes('application/json')) {
        const text = await blob.text();
        throw new Error(JSON.parse(text).message || 'PDF error');
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${inv?.invoice_number || 'invoice'}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      await load();
    } catch (ex) {
      setErr(ex.response?.data?.message || ex.message || 'PDF failed');
    }
  };

  const onBtPrint = async () => {
    if (!getSavedPrinter()) { setShowPrinterSetup(true); return; }
    setBtPrinting(true); setBtErr('');
    try {
      const receipt = buildInvoiceReceipt({
        invoiceNumber: inv.invoice_number,
        date: String(inv.invoice_date || '').slice(0, 10),
        shopName: inv.shop_name || inv.customer_name,
        items: (inv.lines || []).map(l => ({
          productName: l.product_name,
          qty: l.qty,
          billingPrice: l.unit_price,
          lineTotal: l.line_total,
        })),
        subtotal: inv.subtotal,
        total: inv.total_amount,
        balanceDue: inv.balance_due,
      }, getSavedPaperWidth());
      await sendToPrinter(receipt);
    } catch (ex) {
      const m = ex.message === 'NO_DEVICE'
        ? 'Printer not found — link it first.'
        : ex.message === 'WEB_BLUETOOTH_UNSUPPORTED'
        ? 'Web Bluetooth requires Chrome or Edge.'
        : (ex.message || 'Bluetooth print failed.');
      setBtErr(m);
    } finally { setBtPrinting(false); }
  };

  // Must be before any early return — Rules of Hooks
  const settlementsWithBal = useMemo(() => {
    if (!inv) return [];
    let bal = Number(inv.total_amount || 0);
    return (inv.settlements || []).map(s => {
      bal = Math.round((bal - Number(s.amount || 0)) * 100) / 100;
      return { ...s, running_balance: bal };
    });
  }, [inv]);

  const METHOD_STYLE = {
    cash:   { bg: '#d1fae5', color: '#065f46', label: 'Cash' },
    cheque: { bg: '#dbeafe', color: '#1e40af', label: 'Cheque' },
    return: { bg: '#ede9fe', color: '#5b21b6', label: 'Return' },
    credit: { bg: '#fef3c7', color: '#92400e', label: 'Credit' },
  };

  if (!inv) {
    return (
      <Layout title="Invoice">
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
          {err ? <span style={{ color: 'var(--danger)' }}>{err}</span> : <><div className="spinner" /> Loading…</>}
        </div>
      </Layout>
    );
  }

  const statusStyle  = STATUS_STYLE[inv.status] || STATUS_STYLE.open;
  const isCancelled  = inv.status === 'cancelled';
  const isPaid       = inv.status === 'paid';
  const balanceColor = Number(inv.balance_due) > 0 ? 'var(--danger)' : 'var(--success)';

  return (
    <Layout title={`Invoice ${inv.invoice_number}`}>
      <div style={{ marginBottom: 12 }}>
        <Link to="/invoices" style={{ fontSize: 13, color: 'var(--text-3)' }}>← Invoices</Link>
      </div>

      {err && (
        <div className="alert alert-error" style={{ marginBottom: 14 }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
          {err}
        </div>
      )}

      {/* ── Cancelled banner ── */}
      {isCancelled && (
        <div style={{
          background: '#fff1f2', border: '1px solid #fecaca',
          borderRadius: 10, padding: '12px 16px', marginBottom: 14,
        }}>
          <div style={{ fontWeight: 700, color: '#dc2626', fontSize: 14, marginBottom: inv.cancel_reason ? 6 : 0 }}>
            ⊘ This invoice has been cancelled
          </div>
          {inv.cancel_reason && (
            <div style={{ fontSize: 13, color: '#7f1d1d' }}>
              <span style={{ fontWeight: 600 }}>Reason: </span>{inv.cancel_reason}
            </div>
          )}
          {inv.cancelled_by_name && (
            <div style={{ fontSize: 11, color: '#b91c1c', marginTop: 4 }}>
              By {inv.cancelled_by_name}
              {inv.cancelled_at && (
                <span> · {new Date(inv.cancelled_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Colombo' })}</span>
              )}
            </div>
          )}
        </div>
      )}

      {inv.is_remark_invoice && (
        <div style={{
          background: 'rgba(124,58,237,0.08)', border: '1px solid rgba(124,58,237,0.25)',
          borderRadius: 10, padding: '12px 16px', marginBottom: 14,
        }}>
          <div style={{ fontWeight: 700, color: '#7c3aed', fontSize: 14 }}>Remark invoice</div>
          <div style={{ fontSize: 13, color: 'var(--text-2)', marginTop: 4 }}>
            Manually recorded old invoice — no product lines or stock movement.
            {inv.custom_message && <span style={{ display: 'block', marginTop: 6 }}>{inv.custom_message}</span>}
          </div>
        </div>
      )}

      {/* ── Summary stat cards ── */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <div className="stat-card" style={{ flex: '1 1 140px', padding: '10px 14px' }}>
          <div className="stat-label">Total Amount</div>
          <div style={{ fontSize: 20, fontWeight: 800, fontFamily: 'monospace' }}>{money(inv.total_amount)}</div>
          {inv.vat_amount > 0 && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>incl. VAT {money(inv.vat_amount)} ({inv.vat_rate}%)</div>}
        </div>
        <div className="stat-card" style={{ flex: '1 1 140px', padding: '10px 14px' }}>
          <div className="stat-label">Amount Paid</div>
          <div style={{ fontSize: 20, fontWeight: 800, fontFamily: 'monospace', color: 'var(--success)' }}>{money(inv.amount_paid)}</div>
        </div>
        <div className="stat-card" style={{ flex: '1 1 140px', padding: '10px 14px' }}>
          <div className="stat-label">Balance Due</div>
          <div style={{ fontSize: 20, fontWeight: 800, fontFamily: 'monospace', color: balanceColor }}>{money(inv.balance_due)}</div>
        </div>
        <div className="stat-card" style={{ flex: '1 1 140px', padding: '10px 14px' }}>
          <div className="stat-label">Status</div>
          <div style={{ marginTop: 6 }}>
            <span className={`badge ${statusStyle.badge}`} style={{ textTransform: 'capitalize', fontSize: 13 }}>{inv.status}</span>
          </div>
        </div>
      </div>

      {/* ── Invoice info ── */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="card-title" style={{ marginBottom: 14 }}>Invoice Details</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 2 }}>Customer</div>
            <div style={{ fontWeight: 600 }}>{inv.customer_name}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 2 }}>Shop</div>
            <div style={{ fontWeight: 600 }}>{inv.shop_name || '—'}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 2 }}>Invoice Date</div>
            <div className="mono">{fmtDate(inv.invoice_date)}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 2 }}>Due Date</div>
            <div className="mono">{fmtDate(inv.due_date)}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 2 }}>Payment Type</div>
            <div style={{ textTransform: 'capitalize' }}>{inv.payment_type || '—'}</div>
          </div>
          <div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 2 }}>Subtotal</div>
            <div className="mono">{money(inv.subtotal)}</div>
          </div>
          {inv.sales_reference_id && (
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 2 }}>Billing Reference</div>
              <Link to={`/sales-references/${inv.sales_reference_id}`} style={{ color: 'var(--accent-text)', fontSize: 13 }}>
                SR-{inv.sales_reference_id}
              </Link>
            </div>
          )}
        </div>

        {inv.cheque_image_path && (
          <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 8, fontWeight: 600 }}>Cheque image</div>
            <a
              href={`/api/uploads/${String(inv.cheque_image_path).replace(/^\//, '')}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: 'block', maxWidth: 480 }}
            >
              <img
                src={`/api/uploads/${String(inv.cheque_image_path).replace(/^\//, '')}`}
                alt="Cheque"
                style={{ width: '100%', maxHeight: 320, objectFit: 'contain', borderRadius: 8, border: '1px solid var(--border)' }}
              />
            </a>
          </div>
        )}

        {/* ── Action buttons ── */}
        <div style={{ display: 'flex', gap: 8, marginTop: 18, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary" onClick={onPdf} disabled={busy}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ marginRight: 6 }}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            Download PDF
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onBtPrint}
            disabled={btPrinting}
            style={{ background: '#1d4ed8', color: '#fff', borderColor: '#1d4ed8' }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6 }}><polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5"/></svg>
            {btPrinting ? 'Printing…' : 'Bluetooth Print'}
          </button>
          {btErr && (
            <div style={{ width: '100%', fontSize: 12, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
              ✗ {btErr}
              <button onClick={() => setShowPrinterSetup(true)} style={{ background: 'none', border: 'none', color: 'var(--accent-text)', fontSize: 12, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
                Printer Setup
              </button>
            </div>
          )}
          {inv?.shop_whatsapp && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ background: '#25D366', color: '#fff', borderColor: '#25D366' }}
              onClick={() => {
                const num = String(inv.shop_whatsapp).replace(/\D/g, '');
                const intl = num.startsWith('0') ? '94' + num.slice(1) : num;
                const bal = Number(inv.balance_due) || 0;
                const msg = [
                  `*${branding.shortName}*`,
                  `Invoice: ${inv.invoice_number}`,
                  `Shop: ${inv.shop_name || inv.customer_name || ''}`,
                  `Amount: Rs ${Number(inv.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`,
                  bal > 0.01
                    ? `Balance Due: Rs ${bal.toLocaleString(undefined, { minimumFractionDigits: 2 })}`
                    : `Status: PAID ✓`,
                  ``,
                  `Thank you for your business!`,
                ].join('\n');
                window.open(`https://wa.me/${intl}?text=${encodeURIComponent(msg)}`, '_blank');
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" style={{ marginRight: 6 }}><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
              Share via WhatsApp
            </button>
          )}
          {canReturn && !isCancelled && (
            <Link to={`/returns/new?invoiceId=${id}`} className="btn btn-secondary">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ marginRight: 6 }}><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.51"/></svg>
              Customer Return
            </Link>
          )}
          {isAdmin && !isCancelled && (
            <button type="button" className="btn btn-ghost" style={{ color: 'var(--danger)', borderColor: 'var(--danger)' }} onClick={onCancel} disabled={busy}>
              Cancel Invoice
            </button>
          )}
          {isAdmin && !isCancelled && (
            <button type="button" className="btn btn-primary"
              style={{ background: '#ea580c', borderColor: '#ea580c', color: '#fff' }}
              onClick={openReceiptModal} disabled={busy}>
              Receipt
            </button>
          )}
          {isAdmin && !isCancelled && (
            <button type="button" className="btn btn-primary"
              style={{ background: '#7c3aed', borderColor: '#7c3aed', color: '#fff' }}
              onClick={openCNModal} disabled={busy}>
              Credit Note
            </button>
          )}
          {isAdmin && !isCancelled && (
            <button type="button" className="btn btn-primary"
              style={{ background: '#92400e', borderColor: '#92400e', color: '#fff' }}
              onClick={openDNModal} disabled={busy}>
              Debit Note
            </button>
          )}
        </div>
      </div>

      {/* ── Paid Details — trace of every payment applied to this invoice ── */}
      {settlementsWithBal.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 14 }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
            <span className="card-title">Paid Details</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Document</th>
                  <th>Method</th>
                  <th style={{ textAlign: 'right' }}>Paid</th>
                  <th style={{ textAlign: 'right' }}>Balance</th>
                </tr>
              </thead>
              <tbody>
                {settlementsWithBal.map(s => {
                  const ms = METHOD_STYLE[s.payment_method] || { bg: '#f1f5f9', color: '#64748b', label: s.payment_method };
                  return (
                    <tr key={s.id}>
                      <td className="mono" style={{ fontSize: 12 }}>{fmtDate(s.settled_date)}</td>
                      <td className="mono" style={{ fontSize: 12 }}>
                        {s.document_no || s.receipt_number || s.paying_invoice_number || '—'}
                      </td>
                      <td>
                        <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 5, background: ms.bg, color: ms.color }}>
                          {ms.label}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{money(s.amount)}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: s.running_balance > 0.005 ? 'var(--danger)' : 'var(--success)' }}>
                        {money(s.running_balance)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3} style={{ textAlign: 'right', fontSize: 12, fontWeight: 700, padding: '6px 8px', color: 'var(--text-2)' }}>Total Paid</td>
                  <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, padding: '6px 8px', color: 'var(--success)' }}>
                    {money(settlementsWithBal.reduce((s, r) => s + Number(r.amount), 0))}
                  </td>
                  <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, padding: '6px 8px', color: balanceColor }}>
                    {money(inv.balance_due)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* ── Line items ── */}
      <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 14 }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
          <span className="card-title">Line Items</span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Product</th>
                <th style={{ width: 80, textAlign: 'right' }}>Qty</th>
                <th style={{ width: 110, textAlign: 'right' }}>Unit Price</th>
                <th style={{ width: 90, textAlign: 'right' }}>Cat Disc %</th>
                <th style={{ width: 110, textAlign: 'right' }}>Line Total</th>
                <th style={{ width: 110, textAlign: 'right' }}>Unit Cost</th>
              </tr>
            </thead>
            <tbody>
              {(inv.lines || []).length === 0 ? (
                <tr><td colSpan={6} className="table-empty">No line items</td></tr>
              ) : (inv.lines || []).map(l => (
                <tr key={l.id}>
                  <td className="text-strong">{l.product_name}</td>
                  <td style={{ textAlign: 'right' }} className="mono">{l.qty}</td>
                  <td style={{ textAlign: 'right' }} className="mono">{money(l.unit_price)}</td>
                  <td style={{ textAlign: 'right' }} className="mono">{l.category_discount_percent ?? 0}%</td>
                  <td style={{ textAlign: 'right' }} className="mono"><strong>{money(l.line_total)}</strong></td>
                  <td style={{ textAlign: 'right', color: 'var(--text-3)' }} className="mono">{money(l.unit_cost_at_sale)}</td>
                </tr>
              ))}
            </tbody>
            {(inv.lines || []).length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={4} style={{ textAlign: 'right', color: 'var(--text-2)', fontSize: 12, padding: '8px 12px' }}>Subtotal</td>
                  <td style={{ textAlign: 'right', padding: '8px 12px' }} className="mono">{money(inv.subtotal)}</td>
                  <td />
                </tr>
                {Number(inv.vat_amount) > 0 && (
                  <tr>
                    <td colSpan={4} style={{ textAlign: 'right', color: 'var(--text-2)', fontSize: 12, padding: '4px 12px' }}>VAT ({inv.vat_rate}%)</td>
                    <td style={{ textAlign: 'right', padding: '4px 12px' }} className="mono">{money(inv.vat_amount)}</td>
                    <td />
                  </tr>
                )}
                <tr style={{ borderTop: '2px solid var(--border)' }}>
                  <td colSpan={4} style={{ textAlign: 'right', fontWeight: 700, padding: '8px 12px' }}>Total</td>
                  <td style={{ textAlign: 'right', fontWeight: 800, padding: '8px 12px' }} className="mono">{money(inv.total_amount)}</td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* ── Debit Notes linked to this invoice ── */}
      {debitNotes.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 14 }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
            <span className="card-title">Debit Notes</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Debit Note #</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {debitNotes.map(dn => (
                  <tr key={dn.id}>
                    <td className="mono" style={{ fontWeight: 700 }}>{dn.document_number}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#ef4444', fontWeight: 600 }}>
                      {Number(dn.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </td>
                    <td style={{ fontSize: 13, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={dn.reason}>{dn.reason}</td>
                    <td>
                      <span className={`badge ${dn.status === 'approved' ? 'badge-success' : dn.status === 'cancelled' ? 'badge-neutral' : 'badge-warning'}`}>
                        {dn.status}
                      </span>
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>{fmtDate(dn.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Adjust (admin / non-cancelled) ── */}
      {!isCancelled && (
        <div className="card">
          <div className="card-title" style={{ marginBottom: 14 }}>
            {isAdmin ? 'Adjust Invoice' : 'Update Due Date'}
          </div>
          <form onSubmit={onPatch}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, marginBottom: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Due Date</label>
                <input type="date" className="form-input" value={dueDate} onChange={e => setDueDate(e.target.value)} />
              </div>
              {isAdmin && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Amount Paid (LKR) — recalculates balance</label>
                  <input type="number" step="0.01" min="0" className="form-input"
                    value={amountPaid} onChange={e => setAmountPaid(e.target.value)} placeholder="0.00" />
                </div>
              )}
            </div>
            <div className="form-group" style={{ marginBottom: 14 }}>
              <label className="form-label">
                Reason <span style={{ color: 'var(--danger)' }}>*</span>
              </label>
              <input type="text" className="form-input" required
                value={patchReason} onChange={e => setPatchReason(e.target.value)}
                placeholder="Required — describe why this adjustment is being made" />
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? <><div className="spinner" />Saving…</> : 'Save Changes'}
            </button>
          </form>

          {/* Settlements breakdown — visible to admin for reference when adjusting amount */}
          {isAdmin && settlementsWithBal.length > 0 && (
            <div style={{ marginTop: 20, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8 }}>
                Settled Payments ({settlementsWithBal.length})
              </div>
              <div className="table-wrap" style={{ borderRadius: 8, border: '1px solid var(--border)', overflow: 'hidden' }}>
                <table className="table" style={{ marginBottom: 0 }}>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Document</th>
                      <th>Method</th>
                      <th style={{ textAlign: 'right' }}>Paid</th>
                      <th style={{ textAlign: 'right' }}>Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {settlementsWithBal.map(s => {
                      const ms = METHOD_STYLE[s.payment_method] || { bg: '#f1f5f9', color: '#64748b', label: s.payment_method };
                      return (
                        <tr key={s.id}>
                          <td className="mono" style={{ fontSize: 12 }}>{fmtDate(s.settled_date)}</td>
                          <td className="mono" style={{ fontSize: 12 }}>
                            {s.document_no || s.receipt_number || s.paying_invoice_number || '—'}
                          </td>
                          <td>
                            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 5, background: ms.bg, color: ms.color }}>
                              {ms.label}
                            </span>
                          </td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600 }}>{money(s.amount)}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: s.running_balance > 0.005 ? 'var(--danger)' : 'var(--success)' }}>
                            {money(s.running_balance)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3} style={{ textAlign: 'right', fontSize: 12, fontWeight: 700, padding: '6px 8px', color: 'var(--text-2)' }}>Total Settled</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, padding: '6px 8px', color: 'var(--success)' }}>
                        {money(settlementsWithBal.reduce((s, r) => s + Number(r.amount), 0))}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, padding: '6px 8px', color: Number(inv.balance_due) > 0.005 ? 'var(--danger)' : 'var(--success)' }}>
                        {money(inv.balance_due)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <p style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 8 }}>
                Set the Amount Paid above to manually override. The balance is recalculated as: Total − Amount Paid.
              </p>
            </div>
          )}
        </div>
      )}

      {/* ── Receipt modal ── */}
      {showReceiptModal && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowReceiptModal(false); }}>
          <div className="modal" style={{ maxWidth: 460, width: '95%' }}>
            <div className="modal-header">
              <h3 className="modal-title">Collect Payment</h3>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                {inv.invoice_number} · {inv.shop_name || inv.customer_name}
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowReceiptModal(false)} style={{ marginLeft: 'auto' }}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Payment Mode</label>
                <select className="form-select" value={receiptMode} onChange={e => setReceiptMode(e.target.value)}>
                  <option value="cash">Cash</option>
                  <option value="cheque">Cheque</option>
                  <option value="return">Return (stock return)</option>
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Amount (LKR)</label>
                <input type="number" step="0.01" min="0" className="form-input"
                  value={receiptAmount} onChange={e => setReceiptAmount(e.target.value)} placeholder="0.00" />
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                  Balance due: Rs {money(inv.balance_due)}
                </div>
              </div>
              {receiptMode === 'cheque' && (
                <>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Cheque Number <span style={{ color: 'var(--danger)' }}>*</span></label>
                    <input type="text" className="form-input" value={receiptChequeNo}
                      onChange={e => setReceiptChequeNo(e.target.value)} placeholder="e.g. 123456" />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Bank</label>
                    <input type="text" className="form-input" value={receiptBank}
                      onChange={e => setReceiptBank(e.target.value)} placeholder="Bank name" />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label className="form-label">Cheque Date</label>
                    <input type="date" className="form-input" value={receiptDate}
                      onChange={e => setReceiptDate(e.target.value)} />
                  </div>
                </>
              )}
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowReceiptModal(false)} disabled={receiptBusy}>Cancel</button>
              <button type="button" className="btn btn-primary"
                style={{ background: '#ea580c', borderColor: '#ea580c' }}
                onClick={onReceiptSubmit} disabled={receiptBusy}>
                {receiptBusy ? 'Saving…' : 'Collect Payment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Credit Note modal ── */}
      {showCNModal && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowCNModal(false); }}>
          <div className="modal" style={{ maxWidth: 460, width: '95%' }}>
            <div className="modal-header">
              <h3 className="modal-title">Create Credit Note</h3>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                {inv.invoice_number} · {inv.shop_name || inv.customer_name}
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowCNModal(false)} style={{ marginLeft: 'auto' }}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Amount (LKR)</label>
                <input type="number" step="0.01" min="0" className="form-input"
                  value={cnAmount} onChange={e => setCnAmount(e.target.value)} placeholder="0.00" />
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                  Balance due: Rs {money(inv.balance_due)}
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Reason <span style={{ color: 'var(--danger)' }}>*</span></label>
                <input type="text" className="form-input" value={cnReason}
                  onChange={e => setCnReason(e.target.value)} placeholder="Reason for credit note" />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Notes</label>
                <textarea className="form-input" rows={2} value={cnNotes}
                  onChange={e => setCnNotes(e.target.value)} placeholder="Optional additional notes" />
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowCNModal(false)} disabled={cnBusy}>Cancel</button>
              <button type="button" className="btn btn-primary"
                style={{ background: '#7c3aed', borderColor: '#7c3aed' }}
                onClick={onCNSubmit} disabled={cnBusy}>
                {cnBusy ? 'Saving…' : 'Create Credit Note'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Debit Note modal ── */}
      {showDNModal && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowDNModal(false); }}>
          <div className="modal" style={{ maxWidth: 460, width: '95%' }}>
            <div className="modal-header">
              <h3 className="modal-title">Create Debit Note</h3>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                {inv.invoice_number} · {inv.shop_name || inv.customer_name}
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowDNModal(false)} style={{ marginLeft: 'auto' }}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Amount (LKR)</label>
                <input type="number" step="0.01" min="0" className="form-input"
                  value={dnAmount} onChange={e => setDnAmount(e.target.value)} placeholder="0.00" />
                <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                  Balance due: Rs {money(inv.balance_due)}
                </div>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Reason <span style={{ color: 'var(--danger)' }}>*</span></label>
                <input type="text" className="form-input" value={dnReason}
                  onChange={e => setDnReason(e.target.value)} placeholder="Reason for debit note" />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Notes</label>
                <textarea className="form-input" rows={2} value={dnNotes}
                  onChange={e => setDnNotes(e.target.value)} placeholder="Optional additional notes" />
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setShowDNModal(false)} disabled={dnBusy}>Cancel</button>
              <button type="button" className="btn btn-primary"
                style={{ background: '#92400e', borderColor: '#92400e' }}
                onClick={onDNSubmit} disabled={dnBusy}>
                {dnBusy ? 'Saving…' : 'Create Debit Note'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printer setup bottom-sheet */}
      {showPrinterSetup && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
          <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.55)' }} onClick={() => setShowPrinterSetup(false)} />
          <div style={{
            position: 'relative', background: 'var(--surface, #1e293b)',
            borderRadius: '20px 20px 0 0', maxHeight: '85dvh', overflowY: 'auto',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px 12px' }}>
              <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text-1)' }}>🖨️ Printer Setup</div>
              <button onClick={() => setShowPrinterSetup(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 20, lineHeight: 1 }}>✕</button>
            </div>
            <div style={{ padding: '0 20px 24px' }}>
              <PrinterSetupPanel />
            </div>
          </div>
        </div>
      )}

      {/* ── Cancel Invoice Modal ── */}
      {cancelModalOpen && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000,
        }}>
          <div style={{
            background: 'var(--bg-card, #fff)', borderRadius: 12, padding: 28,
            width: '100%', maxWidth: 440, boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
          }}>
            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6, color: '#dc2626' }}>
              Cancel Invoice
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 16 }}>
              Stock is <strong>not</strong> reversed. This cannot be undone.
            </div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 6, color: 'var(--text-1)' }}>
              Reason <span style={{ color: '#dc2626' }}>*</span>
            </label>
            <textarea
              autoFocus
              rows={3}
              placeholder="Enter cancellation reason…"
              value={cancelReason}
              onChange={e => setCancelReason(e.target.value)}
              style={{
                width: '100%', boxSizing: 'border-box', resize: 'vertical',
                border: '1.5px solid var(--border, #e2e8f0)', borderRadius: 8,
                padding: '8px 10px', fontSize: 13, fontFamily: 'inherit',
                outline: 'none', marginBottom: 18,
              }}
            />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setCancelModalOpen(false)}
              >
                Back
              </button>
              <button
                type="button"
                className="btn btn-danger"
                disabled={!cancelReason.trim()}
                style={{ background: '#dc2626', color: '#fff', borderColor: '#dc2626', opacity: cancelReason.trim() ? 1 : 0.45 }}
                onClick={doCancel}
              >
                Confirm Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
