import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import api from '../services/api';
import { loadInvoiceDraft, clearInvoiceDraft } from '../offline/repositories/invoiceDraft.repo';
import { submitRepInvoice } from '../offline/repositories/repInvoice.repo';
import { submitReceiptsSettlement } from '../offline/repositories/receiptsSettlement.repo';
import { useOffline } from '../context/OfflineContext';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { resolveBrandingLogoSrc } from '../utils/brandingAssets';
import { getSavedPrinter, sendToPrinter } from '../services/bluetoothPrint';
import { buildInvoiceReceipt, getSavedPaperWidth, preloadReceiptBranding } from '../services/escpos';
import { fmtCsPcs } from '../utils/invoiceBillFormat';
import PrinterSetupPanel from '../components/PrinterSetupPanel';

function fmtMoney(n) {
  if (!n && n !== 0) return 'Rs 0.00';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Colombo',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  });
}

export default function RepInvoiceConfirm() {
  const { routeId, shopId } = useParams();
  const { branding } = useBranding();
  const navigate = useNavigate();
  const location = useLocation();
  const printRef = useRef();
  const { isOnline } = useOffline();
  const { user } = useAuth();

  const [draft,     setDraft]     = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error,     setError]     = useState('');
  const [done,      setDone]      = useState(null); // { invoiceNumber, ... } | { receiptsOnly, applied, ... }
  const [previousInvoices, setPreviousInvoices] = useState([]);
  const [advanceSnap, setAdvanceSnap] = useState(0);
  const [btPrinting, setBtPrinting]   = useState(false);
  const [btError,    setBtError]      = useState('');
  const [showPrinterSetup, setShowPrinterSetup] = useState(false);
  const [receiptDate, setReceiptDate] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [paperSize, setPaperSize] = useState('80mm');
  const [showOutstanding, setShowOutstanding] = useState(false);
  // Stable idempotency key for this confirm session — reused across retries / re-taps
  // so a slow-network timeout can't create a duplicate invoice or settlement.
  const idemKeyRef = useRef(
    (typeof crypto !== 'undefined' && crypto.randomUUID)
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

  useEffect(() => {
    loadInvoiceDraft(shopId).then((saved) => {
      if (!saved) {
        navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice`, { state: location.state || {} });
        return;
      }
      setDraft(saved);
    }).catch(() => {
      navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice`, { state: location.state || {} });
    });
  }, [shopId]); // eslint-disable-line

  useEffect(() => {
    let alive = true;
    api.get('/invoices', { params: { shopId, limit: 100 } })
      .then((res) => {
        if (!alive) return;
        const all = res.data?.invoices ?? [];
        const openOnly = all
          .filter((inv) => ['open', 'partial'].includes(inv.status))
          .sort((a, b) => {
            const ad = new Date(a.invoice_date || a.created_at || 0).getTime();
            const bd = new Date(b.invoice_date || b.created_at || 0).getTime();
            return ad !== bd ? ad - bd : Number(a.id) - Number(b.id);
          });
        setPreviousInvoices(openOnly);
      })
      .catch(() => {
        if (!alive) return;
        setPreviousInvoices([]);
      });
    return () => { alive = false; };
  }, [shopId]);

  useEffect(() => {
    let alive = true;
    api.get(`/rep/shops/${shopId}/advance`)
      .then((r) => {
        if (!alive) return;
        setAdvanceSnap(Math.round(Number(r.data?.advance_balance ?? 0) * 100) / 100);
      })
      .catch(() => {
        if (!alive) return;
        setAdvanceSnap(0);
      });
    return () => { alive = false; };
  }, [shopId]);

  // Destructure with safe defaults so hooks below can always run (Rules of Hooks)
  const { items = [], billTotal, billTotalBase, dueDate, nextVisit, additionalDiscountPct, customMessage, customBillNumber, isPreOrder } = draft || {};
  const addDiscPct    = Number(additionalDiscountPct) || 0;
  const discountSaved = addDiscPct > 0
    ? Math.round((Number(billTotalBase || 0) - Number(billTotal || 0)) * 100) / 100
    : 0;
  const previousOutstanding = Number(draft?.outstanding || 0);
  const todayIso = new Date().toISOString().slice(0, 10);

  // Multi-payment amounts from draft
  const pmtDraft   = draft?.payments || {};
  const cashAmt    = Number(pmtDraft.cash?.amount)   || 0;
  const returnAmt  = Number(pmtDraft.return?.amount) || 0;
  const chequeAmt  = Number(pmtDraft.cheque?.amount) || 0;
  const totalPaid  = Math.round((cashAmt + returnAmt + chequeAmt) * 100) / 100;
  const chequeNo   = pmtDraft.cheque?.chequeNo  || '';
  const bank       = pmtDraft.cheque?.bank      || '';
  const chequeDate = pmtDraft.cheque?.chequeDate || '';
  const chequeImagePath = pmtDraft.cheque?.imagePath || null;

  // Invoice selection from draft — ids explicitly excluded by the rep (default: none excluded = settle all)
  const excludeInvoiceIds = useMemo(
    () => (Array.isArray(draft?.excludeInvoiceIds) ? draft.excludeInvoiceIds : []),
    [draft]
  );
  const applyToNewInvoice = draft?.applyToNewInvoice !== false; // default true
  const changeDisposition = draft?.changeDisposition || 'change'; // 'change' | 'advance'

  const isReceiptsOnly = Boolean(draft?.receiptsOnly);
  // When showOutstanding is off (and not receipts-only), exclude ALL previous invoices so only the current bill settles.
  // receiptsOnly has no new invoice — outstanding IS the whole point, so never blanket-exclude for it.
  const effectiveExcludeIds = useMemo(() => {
    if (!showOutstanding && !isReceiptsOnly) return previousInvoices.map(i => i.id);
    return excludeInvoiceIds;
  }, [showOutstanding, isReceiptsOnly, previousInvoices, excludeInvoiceIds]);

  // Settlement table: pool = cash + return + cheque; all payments settle oldest-first
  const settlementRows = useMemo(() => {
    if (!draft) return null;
    const pool_total = cashAmt + returnAmt + chequeAmt;
    // Still build the table when there are previous outstanding invoices (zero-payment credit invoice)
    if (pool_total <= 0 && previousInvoices.length === 0) return null;

    // Sort oldest-first (matches backend: date ASC, id ASC)
    const oldestFirst = [...previousInvoices].sort((a, b) => {
      const ad = new Date(a.invoice_date || a.created_at || 0).getTime();
      const bd = new Date(b.invoice_date || b.created_at || 0).getTime();
      return ad !== bd ? ad - bd : Number(a.id) - Number(b.id);
    });

    let pool = Math.round(pool_total * 100) / 100;
    const rows = [];

    for (const inv of oldestFirst) {
      const isSelected = !effectiveExcludeIds.includes(inv.id);
      const pc = Math.round((Number(inv.balance_due || 0)) * 100) / 100;
      if (pc <= 0) continue;
      if (!isSelected) {
        rows.push({ invoiceNo: inv.invoice_number, pc, applied: 0, crBalance: pc, skipped: true });
        continue;
      }
      const applied   = Math.round(Math.min(pool, pc) * 100) / 100;
      const crBalance = Math.round((pc - applied) * 100) / 100;
      rows.push({ invoiceNo: inv.invoice_number, pc, applied, crBalance });
      pool = Math.round((pool - applied) * 100) / 100;
    }

    let thisBillPc = 0, thisBillApplied = 0, thisBillCr = 0;
    if (!draft.receiptsOnly && applyToNewInvoice) {
      thisBillPc      = Math.round((Number(billTotal || 0)) * 100) / 100;
      thisBillApplied = Math.round(Math.min(pool, thisBillPc) * 100) / 100;
      thisBillCr      = Math.round(Math.max(0, thisBillPc - thisBillApplied) * 100) / 100;
    } else if (!draft.receiptsOnly && !applyToNewInvoice) {
      // New invoice not selected — show it as skipped
      thisBillPc      = Math.round((Number(billTotal || 0)) * 100) / 100;
      thisBillApplied = 0;
      thisBillCr      = thisBillPc;
    }

    const totalPc      = Math.round((rows.reduce((s, r) => s + r.pc, 0) + thisBillPc) * 100) / 100;
    const totalApplied = Math.round((rows.reduce((s, r) => s + r.applied, 0) + thisBillApplied) * 100) / 100;
    const totalCr      = Math.round((rows.reduce((s, r) => s + r.crBalance, 0) + thisBillCr) * 100) / 100;

    return {
      rows,          // all rows including skipped (for display)
      thisBill: { pc: thisBillPc, applied: thisBillApplied, crBalance: thisBillCr },
      totals:   { pc: totalPc, applied: totalApplied, crBalance: totalCr },
      hideThisBill: Boolean(draft.receiptsOnly),
    };
  }, [draft, cashAmt, returnAmt, chequeAmt, previousInvoices, billTotal, effectiveExcludeIds, applyToNewInvoice]);

  // Early return AFTER all hooks
  if (!draft) return null;

  const navState = {
    shopName: draft.shopName,
    shopAddress: draft.shopAddress,
    routeName: draft.routeName,
    routeRegion: draft.routeRegion,
    discountPercent: draft.discountPercent,
    creditLimit: draft.creditLimit,
    outstandingBalance: draft.outstanding,
    availableCredit: draft.availableCredit,
    customerId: draft.customerId,
    ...(location.state || {}),
    ...(draft.receiptsOnly ? { receiptsOnly: true } : {}),
  };
  const receiptsOnly = Boolean(draft.receiptsOnly);

  async function handleBtPrint({ invoiceNumber, totalAmount, balanceDue, isReceipt }) {
    if (!getSavedPrinter()) { setShowPrinterSetup(true); return; }
    setBtPrinting(true); setBtError('');
    try {
      await preloadReceiptBranding();
      const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const receipt = buildInvoiceReceipt({
        invoiceNumber,
        date: today,
        shopName: draft?.shopName,
        shopAddress: draft?.shopAddress,
        items: isReceipt ? [] : (items || []),
        subtotal: draft?.billTotalBase,
        discountAmt: discountSaved > 0 ? discountSaved : 0,
        total: totalAmount,
        balanceDue,
        cashAmt,
        returnAmt,
        chequeAmt,
        chequeNo,
        customMessage: draft?.customMessage,
      }, getSavedPaperWidth());
      await sendToPrinter(receipt);
    } catch (err) {
      const msg = err.message === 'NO_DEVICE'
        ? 'Printer not found — scan & link it first.'
        : err.message === 'WEB_BLUETOOTH_UNSUPPORTED'
        ? 'Web Bluetooth not supported on this browser. Use Chrome or Edge.'
        : (err.message || 'Bluetooth print failed.');
      setBtError(msg);
    } finally {
      setBtPrinting(false);
    }
  }

  async function handleConfirm() {
    setError('');
    setSubmitting(true);
    try {
      const paymentsPayload = {};
      if (cashAmt  > 0) paymentsPayload.cash   = cashAmt;
      if (returnAmt > 0) paymentsPayload.return = returnAmt;
      if (chequeAmt > 0) paymentsPayload.cheque = {
        amount: chequeAmt, chequeNo, bank, chequeDate,
        ...(chequeImagePath ? { imagePath: chequeImagePath } : {}),
        ...(pmtDraft.cheque?.chequeBlobId ? { chequeBlobId: pmtDraft.cheque.chequeBlobId } : {}),
      };

      if (draft.receiptsOnly) {
        const effReceiptDate = receiptDate || todayIso;
        const result = await submitReceiptsSettlement({
          shopId: parseInt(shopId, 10),
          payments: paymentsPayload,
          nextVisitDate: nextVisit || todayIso,
          changeDisposition,
          ...(effReceiptDate !== todayIso ? { requestedDate: effReceiptDate } : {}),
          ...(effectiveExcludeIds.length > 0 ? { excludeInvoiceIds: effectiveExcludeIds } : {}),
          idempotencyKey: idemKeyRef.current,
        });
        await clearInvoiceDraft(shopId);
        if (result.mode === 'queued') {
          setDone({
            pendingSync: true,
            receiptsOnly: true,
            receipt_number: 'Pending sync',
            applied: 0,
            change_amount: 0,
          });
          return;
        }
        setDone({
          receiptsOnly: true,
          receipt_id:        result.receipt_id,
          receipt_number:    result.receipt_number,
          backdatePending:   result.backdate_status === 'pending',
          backdateDate:      effReceiptDate,
          payments:          result.payments,
          applied:           result.applied ?? 0,
          remaining_advance: result.remaining_advance ?? 0,
          change_amount:     result.change_amount ?? 0,
          createdAt:         new Date().toISOString(),
        });
        return;
      }

      const payload = {
        shopId:       parseInt(shopId, 10),
        visitDate:    todayIso,
        nextVisitDate: nextVisit || todayIso,
        items: items.map(i => ({ productId: i.productId, quantity: i.qty, unitPrice: i.isFreeIssue ? 0 : i.billingPrice, extraDiscountPercent: i.extraDiscountPercent || 0, isFreeIssue: i.isFreeIssue || false })),
        payments: paymentsPayload,
        dueDate: dueDate || undefined,
        additionalDiscountPct: addDiscPct > 0 ? addDiscPct : undefined,
        ...(effectiveExcludeIds.length > 0 ? { excludeInvoiceIds: effectiveExcludeIds } : {}),
        applyToNewInvoice,
        changeDisposition,
        ...(customMessage?.trim()    ? { customMessage: customMessage.trim() }       : {}),
        ...(customBillNumber?.trim() ? { customBillNumber: customBillNumber.trim() } : {}),
        ...(isPreOrder               ? { isPreOrder: true }                          : {}),
        billTotal,
        idempotencyKey: idemKeyRef.current,
      };

      const result = await submitRepInvoice(payload);

      if (result.mode === 'queued') {
        await clearInvoiceDraft(shopId);
        setDone({
          pendingSync: true,
          invoiceNumber: 'Pending sync',
          totalAmount: billTotal,
          balanceDue: billTotal,
          status: 'pending',
          change_amount: 0,
        });
        return;
      }

      await clearInvoiceDraft(shopId);
      setDone({
        invoiceNumber: result.invoice_number,
        invoiceId: result.invoice_id,
        totalAmount: result.total_amount,
        balanceDue: result.balance_due,
        status: result.status,
        change_amount: result.change_amount ?? 0,
        createdAt: new Date().toISOString(),
      });
    } catch (ex) {
      setError(ex.message || ex.response?.data?.message || 'Failed to create invoice. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function handlePrint() {
    const pageRules = {
      '80mm': 'size: 80mm auto; margin: 2mm;',
      '88mm': 'size: 88mm auto; margin: 2mm;',
      a4: 'size: A4; margin: 12mm;',
    };
    let styleEl = document.getElementById('dynamic-page-size-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dynamic-page-size-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@page { ${pageRules[paperSize] || pageRules['80mm']} }`;
    document.body.setAttribute('data-paper-size', paperSize);
    window.addEventListener('afterprint', () => {
      styleEl.remove();
      document.body.removeAttribute('data-paper-size');
    }, { once: true });
    window.print();
  }

  function handleWhatsApp({ invoiceNumber, totalAmount, balanceDue, isReceipt }) {
    const raw = draft?.shopWhatsApp || '';
    const num = raw.replace(/\D/g, '');
    const intl = num.startsWith('0') ? '94' + num.slice(1) : num;
    const bal = Number(balanceDue) || 0;
    const lines = [
      `*${branding.shortName}*`,
      isReceipt ? `Receipt: ${invoiceNumber}` : `Invoice: ${invoiceNumber}`,
      `Shop: ${draft?.shopName || ''}`,
      `Amount: Rs ${Number(totalAmount || 0).toFixed(2)}`,
      bal > 0.01 ? `Balance Due: Rs ${bal.toFixed(2)}` : `Status: PAID ✓`,
      ``,
      `Thank you for your business!`,
    ];
    const url = `https://wa.me/${intl}?text=${encodeURIComponent(lines.join('\n'))}`;
    window.open(url, '_blank');
  }

  // ── Success screen ──
  if (done) {
    if (done.receiptsOnly && done.backdatePending) {
      const changeAmt = Number(done.change_amount || 0);
      const receiptDocProps = {
        done, draft, cashAmt, returnAmt, chequeAmt, chequeNo, bank, changeAmt,
        settlementRows, customMessage, nextVisit,
      };
      return (
        <div className="rep-wiz-page">
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '65vh', padding: 28, textAlign: 'center', gap: 16 }}>
            <div style={{ fontSize: 52 }}>⏳</div>
            <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: 'var(--text-1)' }}>Pending Admin Approval</h2>
            <div style={{ fontSize: 14, color: 'var(--text-2)', maxWidth: 310, lineHeight: 1.55 }}>
              Receipt <strong>{done.receipt_number}</strong> has been submitted. Printing is blocked until an admin approves the backdate to <strong>{done.backdateDate}</strong>.
            </div>
            <div style={{ fontSize: 12, color: '#78350f', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 8, padding: '10px 14px', maxWidth: 290, lineHeight: 1.5 }}>
              Once approved, use the Reprint option to print your receipt.
            </div>
            <button className="rep-confirm-done-btn" style={{ marginTop: 8 }}
              onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: navState })}>
              Done
            </button>
          </div>
        <PrinterModal open={showPrinterSetup} onClose={() => setShowPrinterSetup(false)} />
        <PreviewModal open={showPreview} onClose={() => setShowPreview(false)} onPrint={handlePrint} paperSize={paperSize} onPaperSizeChange={setPaperSize}>
          <ReceiptDoc {...receiptDocProps} />
        </PreviewModal>
        </div>
      );
    }

    if (done.receiptsOnly) {
      const changeAmt = Number(done.change_amount || 0);
      const receiptDocProps = {
        done, draft, cashAmt, returnAmt, chequeAmt, chequeNo, bank, changeAmt,
        settlementRows, customMessage, nextVisit,
      };
      return (
        <div className="rep-wiz-page">
          {/* Screen-only banner */}
          <div className="rep-inv-screen-banner no-print">
            <div className="rep-confirm-success-icon"><CheckCircle /></div>
            <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800 }}>Receipt Created</h2>
            <div className="rep-confirm-inv-num">{done.receipt_number || '—'}</div>
          </div>

          {/* Printable receipt — same format as sales invoice */}
          <div ref={printRef} className="rep-inv-printable">
            <ReceiptDoc {...receiptDocProps} />

            <div className="rep-confirm-done-actions no-print" style={{ margin: '16px 12px 0' }}>
              <button className="rep-confirm-print-btn" onClick={() => setShowPreview(true)}><PrintIcon /> Print Receipt</button>
              <button
                className="rep-confirm-print-btn"
                onClick={() => handleBtPrint({ invoiceNumber: done.receipt_number, totalAmount: done.applied, balanceDue: 0, isReceipt: true })}
                disabled={btPrinting}
                style={{ background: '#1d4ed8', color: '#fff', borderColor: '#1d4ed8', opacity: btPrinting ? 0.7 : 1 }}
              >
                <BtPrintIcon /> {btPrinting ? 'Printing…' : 'Bluetooth Print'}
              </button>
              {draft?.shopWhatsApp && (
                <button
                  className="rep-confirm-print-btn"
                  onClick={() => handleWhatsApp({ invoiceNumber: done.receipt_number, totalAmount: done.applied, balanceDue: 0, isReceipt: true })}
                  style={{ background: '#25D366', color: '#fff', borderColor: '#25D366' }}
                >
                  <WAIcon /> Share via WhatsApp
                </button>
              )}
              {btError && (
                <div style={{ fontSize: 12, color: '#fca5a5', padding: '6px 0', display: 'flex', alignItems: 'center', gap: 6 }}>
                  ✗ {btError}
                  <button onClick={() => setShowPrinterSetup(true)} style={{ background: 'none', border: 'none', color: '#93c5fd', fontSize: 12, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
                    Printer Setup
                  </button>
                </div>
              )}
              {done.receipt_id && !done.pendingSync && (
                <button
                  className="rep-confirm-print-btn"
                  onClick={() => navigate(`/rep/receipts/${done.receipt_id}/reprint`)}
                  style={{ background: '#6b7280', color: '#fff', borderColor: '#6b7280' }}
                >
                  Reprint Later
                </button>
              )}
              <button className="rep-confirm-done-btn" onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: navState })}>
                Done
              </button>
            </div>
          </div>
        <PrinterModal open={showPrinterSetup} onClose={() => setShowPrinterSetup(false)} />
        <RepBillPreviewModal open={showPreview} onClose={() => setShowPreview(false)} onPrint={handlePrint} paperSize={paperSize} onPaperSizeChange={setPaperSize}>
          <ReceiptDoc {...receiptDocProps} />
        </RepBillPreviewModal>
        </div>
      );
    }

    const balanceDue = Number(done.balanceDue) || 0;
    const invoiceDocProps = {
      done, draft, customBillNumber, items, addDiscPct, billTotalBase, discountSaved,
      cashAmt, returnAmt, chequeAmt, chequeNo, bank,
      settlementRows: showOutstanding ? settlementRows : null,
      customMessage, nextVisit, balanceDue,
      repName: user?.fullName || null,
      repCode: user?.salespersonId ? `SP-${String(user.salespersonId).padStart(3, '0')}` : null,
    };

    return (
      <div className="rep-wiz-page">

        {/* Screen-only success banner — hidden on print */}
        <div className="rep-inv-screen-banner no-print">
          <div className="rep-confirm-success-icon"><CheckCircle /></div>
          <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800 }}>
            {done.pendingSync ? 'Invoice Saved' : 'Invoice Created'}
          </h2>
          <div className="rep-confirm-inv-num">{done.invoiceNumber}</div>
          {done.pendingSync && (
            <p style={{ margin: '8px 0 0', fontSize: 13, opacity: 0.9 }}>
              Will sync when back online — invoice number assigned on server.
            </p>
          )}
        </div>

        {/* Printable invoice */}
        <div ref={printRef} className="rep-inv-printable">
          <InvoiceDoc {...invoiceDocProps} />

          {/* Screen-only actions */}
          <div className="rep-confirm-done-actions no-print" style={{ margin: '16px 12px 0' }}>
            <button className="rep-confirm-print-btn" onClick={() => setShowPreview(true)}><PrintIcon /> Print Receipt</button>
            <button
              className="rep-confirm-print-btn"
              onClick={() => handleBtPrint({ invoiceNumber: done.invoiceNumber, totalAmount: done.totalAmount, balanceDue: done.balanceDue })}
              disabled={btPrinting}
              style={{ background: '#1d4ed8', color: '#fff', borderColor: '#1d4ed8', opacity: btPrinting ? 0.7 : 1 }}
            >
              <BtPrintIcon /> {btPrinting ? 'Printing…' : 'Bluetooth Print'}
            </button>
            {draft?.shopWhatsApp && !done.pendingSync && (
              <button
                className="rep-confirm-print-btn"
                onClick={() => handleWhatsApp({ invoiceNumber: done.invoiceNumber, totalAmount: done.totalAmount, balanceDue: done.balanceDue })}
                style={{ background: '#25D366', color: '#fff', borderColor: '#25D366' }}
              >
                <WAIcon /> Share via WhatsApp
              </button>
            )}
            {btError && (
              <div style={{ fontSize: 12, color: '#fca5a5', padding: '6px 0', display: 'flex', alignItems: 'center', gap: 6 }}>
                ✗ {btError}
                <button onClick={() => setShowPrinterSetup(true)} style={{ background: 'none', border: 'none', color: '#93c5fd', fontSize: 12, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
                  Printer Setup
                </button>
              </div>
            )}
            <button className="rep-confirm-done-btn" onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: navState })}>
              Done
            </button>
          </div>
        </div>
      <PrinterModal open={showPrinterSetup} onClose={() => setShowPrinterSetup(false)} />
      <RepBillPreviewModal open={showPreview} onClose={() => setShowPreview(false)} onPrint={handlePrint} paperSize={paperSize} onPaperSizeChange={setPaperSize}>
        <InvoiceDoc {...invoiceDocProps} />
      </RepBillPreviewModal>
      </div>
    );
  }

  // ── Review screen ──
  return (
    <div className="rep-wiz-page">
      <div className="rep-wiz-header">
        <div className="rep-wiz-header-row">
          <button className="rep-wiz-back" onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice/payment`, { state: navState })}>
            <ChevronLeft /> Payment
          </button>
          <div className="rep-wiz-steps"><span className="rep-wiz-dot"/><span className="rep-wiz-dot"/><span className="rep-wiz-dot active"/></div>
          <div style={{ width: 34 }} />
        </div>
        <div className="rep-wiz-shop-label">{draft.shopName}</div>
      </div>

      <div className="rep-wiz-content">
        <div className="rep-confirm-preview-card">
          {/* Invoice header */}
          <div className="rep-confirm-preview-header">
            <span style={{ fontWeight: 600, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              {receiptsOnly ? 'Receipt preview' : 'Invoice Preview'}
            </span>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-tertiary)' }}>{fmtDateTime(new Date().toISOString())}</span>
          </div>
          {customBillNumber?.trim() && (
            <div style={{
              display: 'inline-flex', alignItems: 'center', gap: 6,
              background: '#fef3c7', border: '1px solid #f59e0b',
              borderRadius: 8, padding: '4px 10px', marginBottom: 8,
              fontSize: 12, fontWeight: 700, color: '#92400e', fontFamily: 'Arial, Helvetica, sans-serif',
            }}>
              <span style={{ fontSize: 10, fontWeight: 600, color: '#b45309', letterSpacing: 0.5 }}>BILL NO</span>
              {customBillNumber.trim()}
            </div>
          )}
          <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 4 }}>{draft.shopName}</div>
          {draft.shopAddress && <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginBottom: 12 }}>{draft.shopAddress}</div>}

          <div className="rep-confirm-divider" />

          {/* Line items */}
          <div className="rep-confirm-section-label">Items</div>
          {receiptsOnly && items.length === 0 && (
            <div className="rep-confirm-line" style={{ opacity: 0.8 }}>
              <span className="rep-confirm-line-name">No new sale — settlement only</span>
              <span className="rep-confirm-line-qty">—</span>
              <span className="rep-confirm-line-total">{fmtMoney(0)}</span>
            </div>
          )}
          {items.map((it, i) => (
            <div key={i} className={`rep-confirm-line${it.isFreeIssue ? '' : ' rep-confirm-line--bill'}`}
              style={it.isFreeIssue ? { background: '#f0fdf4', borderRadius: 6, padding: '4px 6px', marginBottom: 2 } : {}}>
              <div className="rep-confirm-line-main">
                <div className="rep-confirm-line-name" style={it.isFreeIssue ? { color: '#15803d', fontWeight: 700 } : {}}>
                  {it.productName}
                </div>
                <div className="rep-confirm-line-qty-sub">{fmtCsPcs(it.cs, it.pcs)}</div>
              </div>
              <div className="rep-confirm-line-unit">
                {it.isFreeIssue
                  ? <span style={{ fontSize: 11, fontWeight: 800, color: '#15803d', background: '#dcfce7', padding: '2px 8px', borderRadius: 12 }}>FREE</span>
                  : <div className="rep-confirm-line-unit-price">Rs {Number(it.billingPrice).toFixed(2)}</div>
                }
              </div>
              <span className="rep-confirm-line-total" style={it.isFreeIssue ? { color: '#15803d' } : {}}>
                {it.isFreeIssue ? 'Rs 0.00' : fmtMoney(it.lineTotal)}
              </span>
            </div>
          ))}

          <div className="rep-confirm-divider" />
          <div className="rep-confirm-total-row">
            <span>Net Total</span>
            <strong>{fmtMoney(billTotal)}</strong>
          </div>
          {addDiscPct > 0 && (
            <div className="rep-confirm-total-row">
              <span style={{ color: '#10b981', fontWeight: 600 }}>Additional Discount</span>
              <strong style={{ color: '#10b981' }}>{addDiscPct}% applied</strong>
            </div>
          )}

          <div className="rep-confirm-divider" />

          {/* Payment */}
          <div className="rep-confirm-section-label">Payment</div>
          {cashAmt > 0 && (
            <div className="rep-confirm-total-row">
              <span>Cash</span>
              <span style={{ color: '#10b981', fontWeight: 600 }}>{fmtMoney(cashAmt)}</span>
            </div>
          )}
          {returnAmt > 0 && (
            <div className="rep-confirm-total-row">
              <span>Return</span>
              <span style={{ color: '#7c3aed', fontWeight: 600 }}>{fmtMoney(returnAmt)}</span>
            </div>
          )}
          {chequeAmt > 0 && (
            <div className="rep-confirm-total-row">
              <span>Cheque {chequeNo ? `#${chequeNo}` : ''}{bank ? ` · ${bank}` : ''}</span>
              <span style={{ color: '#f59e0b', fontWeight: 600 }}>{fmtMoney(chequeAmt)}</span>
            </div>
          )}
          {totalPaid > 0 && (
            <div className="rep-confirm-total-row" style={{ marginTop: 4 }}>
              <span style={{ fontWeight: 700 }}>Total Paid</span>
              <strong style={{ color: '#1e40af' }}>{fmtMoney(totalPaid)}</strong>
            </div>
          )}
          {totalPaid === 0 && (
            <div className="rep-confirm-total-row">
              <span>Credit (no payment)</span>
              <span>Rs 0.00</span>
            </div>
          )}
          {/* Show Outstanding toggle — only when there are previous open invoices */}
          {!receiptsOnly && previousInvoices.length > 0 && (
            <div style={{
              marginTop: 12, display: 'flex', alignItems: 'center', gap: 10,
              padding: '10px 12px', borderRadius: 10,
              background: showOutstanding ? '#eff6ff' : '#f8fafc',
              border: `1.5px solid ${showOutstanding ? '#93c5fd' : '#e2e8f0'}`,
            }}>
              <input
                id="showOutstandingChk"
                type="checkbox"
                checked={showOutstanding}
                onChange={e => setShowOutstanding(e.target.checked)}
                style={{ width: 18, height: 18, accentColor: '#2563eb', cursor: 'pointer', flexShrink: 0 }}
              />
              <label htmlFor="showOutstandingChk" style={{ fontSize: 13, fontWeight: 600, color: showOutstanding ? '#1d4ed8' : '#64748b', cursor: 'pointer', userSelect: 'none' }}>
                Show Outstanding Bills &amp; Settle
              </label>
              {!showOutstanding && previousInvoices.length > 0 && (
                <span style={{ marginLeft: 'auto', fontSize: 11, color: '#94a3b8' }}>
                  {previousInvoices.length} pending
                </span>
              )}
            </div>
          )}

          {showOutstanding && settlementRows && (
            <div style={{ marginTop: 12 }}>
              <div className="rep-confirm-section-label">Outstanding &amp; Settlement</div>
              <div style={{ border: '1px solid #e5e7eb', borderRadius: 10, overflow: 'hidden', marginTop: 6 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr', gap: 8, padding: '8px 10px', background: '#f8fafc', fontWeight: 700, fontSize: 12 }}>
                  <span>Invoice#</span>
                  <span style={{ textAlign: 'right' }}>Owed</span>
                  <span style={{ textAlign: 'right' }}>Applied</span>
                  <span style={{ textAlign: 'right' }}>Balance</span>
                </div>
                {settlementRows.rows.map((r) => (
                  <div key={r.invoiceNo} style={{
                    display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr', gap: 8,
                    padding: '8px 10px', borderTop: '1px solid #eef2f7', fontSize: 12,
                    opacity: r.skipped ? 0.4 : 1,
                  }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      {r.skipped && <span style={{ fontSize: 10, color: '#9ca3af' }}>–</span>}
                      {r.invoiceNo}
                    </span>
                    <span style={{ textAlign: 'right' }}>{r.pc.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span style={{ textAlign: 'right' }}>{r.applied.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span style={{ textAlign: 'right', fontWeight: 600 }}>{r.crBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                ))}
                {!settlementRows.hideThisBill && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr', gap: 8, padding: '8px 10px', borderTop: '1px dashed #dbe2ea', fontSize: 12 }}>
                    <span style={{ fontWeight: 700 }}>This Bill</span>
                    <span style={{ textAlign: 'right' }}>{settlementRows.thisBill.pc.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span style={{ textAlign: 'right' }}>{settlementRows.thisBill.applied.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    <span style={{ textAlign: 'right', fontWeight: 700 }}>{settlementRows.thisBill.crBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr', gap: 8, padding: '8px 10px', borderTop: '1px solid #eef2f7', background: '#f8fafc', fontSize: 12, fontWeight: 700 }}>
                  <span>Total</span>
                  <span style={{ textAlign: 'right' }}>{settlementRows.totals.pc.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  <span style={{ textAlign: 'right' }}>{settlementRows.totals.applied.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  <span style={{ textAlign: 'right', color: settlementRows.totals.crBalance > 0 ? '#ef4444' : '#10b981' }}>
                    {settlementRows.totals.crBalance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>
          )}
          {customMessage?.trim() && (
            <>
              <div className="rep-confirm-divider" />
              <div className="rep-confirm-section-label">Note on Invoice</div>
              <div style={{ fontSize: 12, color: '#78350f', lineHeight: 1.5, padding: '4px 0' }}>
                {customMessage.trim()}
              </div>
            </>
          )}
          {dueDate && totalPaid < Number(billTotal || 0) && (
            <div className="rep-confirm-total-row">
              <span>Due Date</span>
              <span>{fmtDate(dueDate)}</span>
            </div>
          )}
          {/* Change due highlight */}
          {(() => {
            if (!cashAmt) return null;
            let excess;
            if (draft.receiptsOnly) {
              // Receipts-only: change based on total selected outstanding
              const oldestFirst = [...previousInvoices].sort((a, b) => {
                const ad = new Date(a.invoice_date||a.created_at||0).getTime();
                const bd = new Date(b.invoice_date||b.created_at||0).getTime();
                return ad !== bd ? ad - bd : Number(a.id) - Number(b.id);
              });
              const selectedOldTotal = oldestFirst
                .filter(inv => !effectiveExcludeIds.includes(inv.id))
                .reduce((s, inv) => Math.round((s + Number(inv.balance_due||0)) * 100) / 100, 0);
              const returnCover = Math.round(Math.min(returnAmt, selectedOldTotal) * 100) / 100;
              const cashNeeded  = Math.round(Math.max(0, selectedOldTotal - returnCover) * 100) / 100;
              excess = Math.round(Math.max(0, cashAmt - cashNeeded) * 100) / 100;
            } else {
              // Sales invoice: change is based on THIS BILL only, not old outstanding
              const bill        = Number(billTotal || 0);
              const returnCover = Math.round(Math.min(returnAmt, bill) * 100) / 100;
              const cashNeeded  = Math.round(Math.max(0, bill - returnCover) * 100) / 100;
              excess = Math.round(Math.max(0, cashAmt - cashNeeded) * 100) / 100;
            }
            if (excess < 0.01) return null;
            return (
              <div style={{
                marginTop: 10, padding: '10px 12px', borderRadius: 10,
                background: changeDisposition === 'change' ? '#fef2f2' : '#f0fdf4',
                border: `1.5px solid ${changeDisposition === 'change' ? '#fca5a5' : '#86efac'}`,
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700, fontSize: 13, color: changeDisposition === 'change' ? '#dc2626' : '#16a34a' }}>
                    {changeDisposition === 'change' ? '💸 Give change back' : '🏦 Keep as advance credit'}
                  </span>
                  <strong style={{ fontSize: 15, color: changeDisposition === 'change' ? '#dc2626' : '#16a34a' }}>
                    {fmtMoney(excess)}
                  </strong>
                </div>
              </div>
            );
          })()}
          {chequeAmt > 0 && chequeImagePath && (
            <div style={{ marginTop: 12 }}>
              <div className="rep-confirm-section-label">Cheque photo</div>
              <div className="rep-cheque-preview-wrap" style={{ marginTop: 6 }}>
                <img src={`/api/uploads/${String(chequeImagePath).replace(/^\//, '')}`} alt="Cheque" />
              </div>
            </div>
          )}

          {receiptsOnly && (
            <>
              <div className="rep-confirm-divider" />
              <div className="rep-confirm-total-row" style={{ alignItems: 'flex-start' }}>
                <span>Receipt Date</span>
                <div style={{ textAlign: 'right' }}>
                  <input
                    type="date"
                    value={receiptDate || todayIso}
                    min={new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)}
                    max={todayIso}
                    onChange={e => setReceiptDate(e.target.value)}
                    style={{ fontSize: 13, padding: '4px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-1)' }}
                  />
                  {receiptDate && receiptDate !== todayIso && (
                    <div style={{ fontSize: 11, color: '#d97706', marginTop: 3 }}>⚠ Needs admin approval</div>
                  )}
                </div>
              </div>
            </>
          )}
          <div className="rep-confirm-divider" />
          <div className="rep-confirm-total-row">
            <span>Next Visit</span>
            <span>{fmtDate(nextVisit)}</span>
          </div>
        </div>

        {error && (
          <div className="alert alert-error" style={{ margin: '12px 0' }}>
            <ErrIcon /> {error}
          </div>
        )}
        {!isOnline && !draft.receiptsOnly && (
          <div style={{ margin: '0 0 12px', padding: '10px 12px', background: '#fef3c7', borderRadius: 8, fontSize: 12, color: '#92400e' }}>
            Offline — confirm will queue this invoice for sync when you reconnect.
          </div>
        )}
        <div style={{ height: 80 }} />
      </div>

      {/* Footer */}
      <div className="rep-wiz-footer">
        <button className="rep-wiz-back-btn" onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice/payment`, { state: navState })} disabled={submitting}>
          <ChevronLeft /> Edit
        </button>
        <button className="rep-wiz-confirm-btn" onClick={handleConfirm} disabled={submitting}>
          {submitting ? <><Spinner /> Confirming…</> : <><CheckIcon /> Confirm</>}
        </button>
      </div>
    </div>
  );
}

function ChevronLeft()   { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function CheckIcon()     { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>; }
function CheckCircle()   { return <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>; }
function PrintIcon()     { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>; }
function BtPrintIcon()   { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 4 }}><polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5"/></svg>; }
function ErrIcon()       { return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>; }
function Spinner()       { return <div className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />; }
function WAIcon()        { return <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" style={{ marginRight: 5 }}><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>; }

function PrinterModal({ open, onClose }) {
  if (!open) return null;
  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.55)' }} onClick={onClose} />
      <div style={{
        position: 'relative', background: 'var(--surface, #1e293b)',
        borderRadius: '20px 20px 0 0', padding: '0 0 env(safe-area-inset-bottom)',
        maxHeight: '85dvh', overflowY: 'auto',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 20px 12px' }}>
          <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text-1)' }}>🖨️ Printer Setup</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 20, lineHeight: 1 }}>✕</button>
        </div>
        <div style={{ padding: '0 20px 24px' }}>
          <PrinterSetupPanel />
        </div>
      </div>
    </div>
  );
}

export function ReceiptDoc({ done, draft, cashAmt, returnAmt, chequeAmt, chequeNo, bank, changeAmt, settlementRows, customMessage, nextVisit }) {
  const { branding } = useBranding();
  return (
    <div className="rep-inv-doc">

      {/* Company header */}
      <div className="rep-inv-header">
        <div>
          <img src={resolveBrandingLogoSrc(branding)} alt={branding.displayName} style={{ height: 40, width: 'auto', objectFit: 'contain', display: 'block', marginBottom: 2 }} />
          <div style={{ fontSize: 11, fontWeight: 700, color: '#111', marginBottom: 2 }}>{branding.shortName}</div>
          {branding.legalName && branding.legalName !== branding.shortName && (
            <div style={{ fontSize: 9, color: '#64748b', marginBottom: 2 }}>{branding.legalName}</div>
          )}
          <div className="rep-inv-company-sub">Payment Receipt</div>
        </div>
        <div className="rep-inv-header-right">
          <div className="rep-inv-number">{done.receipt_number || '—'}</div>
          <div className="rep-inv-date-val">{fmtDateTime(done.createdAt)}</div>
        </div>
      </div>

      <div className="rep-inv-rule" />

      {/* Bill To */}
      <div className="rep-inv-billto">
        <div className="rep-inv-label">BILL TO</div>
        <div className="rep-inv-shop">{draft.shopName}</div>
        {draft.shopAddress && <div className="rep-inv-addr">{draft.shopAddress}</div>}
        {draft.routeName   && <div className="rep-inv-addr">Route: {draft.routeName}</div>}
      </div>

      <div className="rep-inv-rule" />

      {/* Payment summary — Return first, then Cash, then Cheque */}
      <div className="rep-inv-totals">
        {returnAmt > 0 && (
          <div className="rep-inv-total-row">
            <span>Return</span>
            <span>Rs {returnAmt.toFixed(2)}</span>
          </div>
        )}
        {cashAmt > 0 && (
          <div className="rep-inv-total-row">
            <span>{changeAmt > 0.01 ? 'Cash Received' : 'Cash'}</span>
            <span>Rs {cashAmt.toFixed(2)}</span>
          </div>
        )}
        {returnAmt > 0 && (
          <div className="rep-inv-total-row">
            <span>Return (advance)</span>
            <span>Rs {returnAmt.toFixed(2)}</span>
          </div>
        )}
        {chequeAmt > 0 && (
          <div className="rep-inv-total-row">
            <span>Cheque {chequeNo ? `#${chequeNo}` : ''}{bank ? ` · ${bank}` : ''}</span>
            <span>Rs {chequeAmt.toFixed(2)}</span>
          </div>
        )}
        {changeAmt > 0.01 && (
          <div className="rep-inv-total-row" style={{ color: '#dc2626' }}>
            <span>Change Returned</span>
            <strong>Rs {changeAmt.toFixed(2)}</strong>
          </div>
        )}
        <div className="rep-inv-total-row rep-inv-paid">
          <span>Total Applied</span>
          <strong>Rs {Number(done.applied || 0).toFixed(2)}</strong>
        </div>
        {Number(done.remaining_advance || 0) > 0.01 && (
          <div className="rep-inv-total-row" style={{ color: '#10b981' }}>
            <span>Customer Advance (balance)</span>
            <strong>Rs {Number(done.remaining_advance).toFixed(2)}</strong>
          </div>
        )}
      </div>

      {/* Settlement table */}
      {settlementRows && settlementRows.rows.length > 0 && (
        <RepFieldBillSettlement settlementRows={settlementRows} includeThisBill={false} />
      )}

      <RepFieldBillNote text={customMessage} />

      <div className="rep-inv-rule" />

      <div className="rep-inv-footer">
        <span>Next Visit: {fmtDate(nextVisit)}</span>
        <span style={{ fontWeight: 700 }}>Thank You</span>
      </div>
    </div>
  );
}

export function InvoiceDoc({ done, draft, customBillNumber, items, addDiscPct, billTotalBase, discountSaved, cashAmt, returnAmt, chequeAmt, chequeNo, bank, settlementRows, customMessage, nextVisit, balanceDue, repName, repCode, isReprint = false }) {
  const { branding } = useBranding();
  return (
    <div className="rep-inv-doc">

      {/* ── Company header ── */}
      <div className="rep-inv-header">
        <div>
          <img src={resolveBrandingLogoSrc(branding)} alt={branding.displayName} style={{ height: 40, width: 'auto', objectFit: 'contain', display: 'block', marginBottom: 2 }} />
          <div style={{ fontSize: 11, fontWeight: 700, color: '#111', marginBottom: 2 }}>{branding.shortName}</div>
          {branding.legalName && branding.legalName !== branding.shortName && (
            <div style={{ fontSize: 9, color: '#64748b', marginBottom: 2 }}>{branding.legalName}</div>
          )}
          <div className="rep-inv-company-sub">Field Sales Invoice</div>
        </div>
        <div className="rep-inv-header-right">
          <div className="rep-inv-number">{done.invoiceNumber}</div>
          {customBillNumber?.trim() && (
            <div className="rep-inv-bill-ref">
              Ref: {customBillNumber.trim()}
            </div>
          )}
          <div className="rep-inv-date-val">{fmtDateTime(done.createdAt)}</div>
          {repName && <div className="rep-inv-date-val" style={{ marginTop: 4 }}>{repName}</div>}
          {repCode && <div className="rep-inv-date-val" style={{ opacity: 0.65 }}>{repCode}</div>}
        </div>
      </div>

      {/* ── Bill To ── */}
      <div className="rep-inv-billto">
        <div className="rep-inv-label">BILL TO</div>
        <div className="rep-inv-shop">{draft.shopName}</div>
        {draft.shopAddress && <div className="rep-inv-addr">{draft.shopAddress}</div>}
        {draft.routeName   && <div className="rep-inv-addr">Route: {draft.routeName}</div>}
      </div>

      {/* ── Items table ── */}
      <RepFieldBillItemsTable items={items} />

      <div className="rep-inv-rule" />

      {/* ── Totals ── */}
      {(() => {
        const changeAmt  = Number(done.change_amount || 0);
        const hasChange  = changeAmt > 0.01;
        // Net amount actually applied to this invoice
        const netApplied = Math.round((Number(done.totalAmount || 0) - Number(done.balanceDue || 0)) * 100) / 100;
        return (
          <div className="rep-inv-totals">
            {addDiscPct > 0 && (
              <>
                <div className="rep-inv-total-row">
                  <span>Subtotal</span>
                  <span>Rs {Number(billTotalBase || 0).toFixed(2)}</span>
                </div>
                <div className="rep-inv-total-row" style={{ color: '#10b981' }}>
                  <span>Discount ({addDiscPct}%)</span>
                  <strong style={{ color: '#10b981' }}>− Rs {discountSaved.toFixed(2)}</strong>
                </div>
              </>
            )}
            <div className="rep-inv-total-row">
              <span>Net Total</span>
              <strong>Rs {Number(done.totalAmount).toFixed(2)}</strong>
            </div>

            {/* Payment lines — Return/advance first, then Cash, then Cheque */}
            {returnAmt > 0 && (
              <div className="rep-inv-total-row">
                <span>Return</span>
                <span>Rs {returnAmt.toFixed(2)}</span>
              </div>
            )}
            {cashAmt > 0 && (
              <div className="rep-inv-total-row">
                <span>{hasChange ? 'Cash Received' : 'Cash'}</span>
                <span>Rs {cashAmt.toFixed(2)}</span>
              </div>
            )}
            {returnAmt > 0 && (
              <div className="rep-inv-total-row">
                <span>Return (advance)</span>
                <span>Rs {returnAmt.toFixed(2)}</span>
              </div>
            )}
            {chequeAmt > 0 && (
              <div className="rep-inv-total-row">
                <span>Cheque {chequeNo ? `#${chequeNo}` : ''}{bank ? ` · ${bank}` : ''}</span>
                <span>Rs {chequeAmt.toFixed(2)}</span>
              </div>
            )}

            {/* Change returned — shown BEFORE "Total Paid" */}
            {hasChange && (
              <div className="rep-inv-total-row" style={{ color: '#dc2626' }}>
                <span>Change Returned</span>
                <strong>Rs {changeAmt.toFixed(2)}</strong>
              </div>
            )}

            {/* Total Paid = net applied to invoice (not received amount) */}
            {netApplied > 0 && (
              <div className="rep-inv-total-row rep-inv-paid">
                <span>Total Paid</span>
                <strong>Rs {netApplied.toFixed(2)}</strong>
              </div>
            )}

            {balanceDue > 0.01 && (
              <div className="rep-inv-total-row rep-inv-due">
                <span>Balance Due</span>
                <strong>Rs {balanceDue.toFixed(2)}</strong>
              </div>
            )}
            {balanceDue <= 0.01 && done.status === 'paid' && (
              <div className="rep-inv-total-row rep-inv-paid">
                <span>Status</span>
                <strong>PAID</strong>
              </div>
            )}
          </div>
        );
      })()}

      {/* ── Settlement / Outstanding ── */}
      {settlementRows && (settlementRows.rows.length > 0 || !settlementRows.hideThisBill) && (
        <RepFieldBillSettlement settlementRows={settlementRows} />
      )}

      <RepFieldBillNote text={customMessage} />

      <div className="rep-inv-rule" />

      {/* ── Footer ── */}
      <div className="rep-inv-footer">
        <span>Next Visit: {fmtDate(nextVisit)}</span>
        <span style={{ fontWeight: 700 }}>Thank You</span>
      </div>

      {isReprint && (
        <>
          <div className="rep-inv-rule" />
          <div className="rep-inv-reprint-label">Reprint Invoice</div>
        </>
      )}
    </div>
  );
}

const PAPER_SIZE_OPTIONS = [
  { value: '80mm', label: '80mm' },
  { value: '88mm', label: '88mm' },
  { value: 'a4', label: 'A4' },
];

function PreviewModal({ open, onClose, onPrint, paperSize, onPaperSizeChange, children }) {
  if (!open) return null;
  return (
    <div
      className="no-print rep-preview-modal-backdrop"
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="rep-preview-modal-content">
        <div className="rep-preview-modal-header">
          <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text-1)' }}>Preview</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 20, lineHeight: 1 }}>✕</button>
        </div>
        <div className="rep-preview-paper-size-row">
          <span className="rep-preview-paper-size-label">Paper size</span>
          <div className="rep-preview-paper-size-options">
            {PAPER_SIZE_OPTIONS.map(opt => (
              <button
                key={opt.value}
                type="button"
                className={`rep-preview-paper-size-btn${paperSize === opt.value ? ' active' : ''}`}
                onClick={() => onPaperSizeChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className={`rep-preview-modal-body paper-${paperSize}`}>
          {children}
        </div>
        <div className="rep-preview-modal-actions">
          <button className="rep-confirm-print-btn" onClick={onClose} style={{ flex: 1 }}>Cancel</button>
          <button className="rep-confirm-print-btn" onClick={onPrint} style={{ flex: 1, background: '#1d4ed8', color: '#fff', borderColor: '#1d4ed8' }}>
            <PrintIcon /> Print
          </button>
        </div>
      </div>
    </div>
  );
}
