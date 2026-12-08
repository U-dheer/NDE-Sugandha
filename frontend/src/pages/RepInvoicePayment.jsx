import { useEffect, useState, useMemo, useRef, useCallback } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useOffline } from '../context/OfflineContext';
import { isAppOffline } from '../offline/connectivity';
import { loadInvoiceDraft, saveInvoiceDraft } from '../offline/repositories/invoiceDraft.repo';
import { saveChequeBlob } from '../offline/repositories/blobs.repo';
import { getShopDetail } from '../offline/repositories/shops.repo';

const CHEQUE_IMG_MAX_BYTES = 2 * 1024 * 1024;
const CHEQUE_IMG_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

function chequeImageSrc(path) {
  return path ? `/api/uploads/${String(path).replace(/^\//, '')}` : '';
}
function isValidStoredChequePath(p) {
  if (!p || typeof p !== 'string') return false;
  return /^cheque-images\/[A-Za-z0-9._-]+\.(jpe?g|png|gif|webp)$/i.test(p.trim());
}
function fmtMoney(n) {
  if (!n && n !== 0) return 'Rs 0.00';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${d.getFullYear()}`;
}
function round2(x) { return Math.round(Number(x) * 100) / 100; }
const todayIso = new Date().toISOString().slice(0, 10);
function defaultDueDate() { const d = new Date(); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10); }
function defaultNextVisit() { const d = new Date(); d.setDate(d.getDate() + 14); return d.toISOString().slice(0, 10); }

export default function RepInvoicePayment() {
  const { routeId, shopId } = useParams();
  const navigate  = useNavigate();
  const location  = useLocation();
  const locState  = location.state || {};
  const { user }  = useAuth();
  const { isOnline } = useOffline();

  const [draft,          setDraft]          = useState(null);
  const [allInvoices,    setAllInvoices]    = useState([]);
  const [advanceBalance, setAdvanceBalance] = useState(0);
  const [loadingInv,     setLoadingInv]     = useState(true);

  // Multi-payment state
  const [cashEnabled,   setCashEnabled]   = useState(false);
  const [cashAmt,       setCashAmt]       = useState('');
  const [returnEnabled, setReturnEnabled] = useState(false);
  const [returnAmt,     setReturnAmt]     = useState('');
  const [chequeEnabled, setChequeEnabled] = useState(false);
  const [chequeAmtStr,  setChequeAmtStr]  = useState('');
  const [chequeNo,      setChequeNo]      = useState('');
  const [bank,          setBank]          = useState('');
  const [chequeDate,    setChequeDate]    = useState(() => new Date().toISOString().slice(0, 10));
  const [chequeImageFile, setChequeImageFile] = useState(null);
  const [chequeImagePath, setChequeImagePath] = useState(null);
  const [chequeImageErr,  setChequeImageErr]  = useState('');
  const [paymentBusy,     setPaymentBusy]     = useState(false);
  const [previewUrl,      setPreviewUrl]      = useState('');
  const chequeFileRef = useRef(null);

  const [dueDate,          setDueDate]          = useState(defaultDueDate);
  const [nextVisit,        setNextVisit]        = useState(defaultNextVisit);
  const [discountPctStr,   setDiscountPctStr]   = useState('');
  const [customMessage,    setCustomMessage]    = useState("Cheques should be drawn in favour of 'VDREX LANKA'");
  const [customBillNumber, setCustomBillNumber] = useState('');

  // Invoice selection — ids the rep has explicitly EXCLUDED from settlement.
  // Default [] = settle everything outstanding, including invoices not yet
  // synced to this device (the backend re-queries live, so this stays correct
  // even when the local `outstanding` list below is incomplete or stale).
  const [excludedInvoiceIds, setExcludedInvoiceIds] = useState([]);
  // Whether to apply remaining pool to the new invoice (sales flow only)
  const [applyToNewInvoice, setApplyToNewInvoice] = useState(true);
  // Cash excess disposition: 'change' = give back to customer, 'advance' = store as credit
  const [changeDisposition, setChangeDisposition] = useState('change');

  // ── Load draft ──
  useEffect(() => {
    const navReceiptsOnly = Boolean(locState.receiptsOnly);

    async function load() {
      if (navReceiptsOnly) {
        const d = {
          shopId: Number(shopId), routeId,
          shopName: locState.shopName, shopAddress: locState.shopAddress,
          routeName: locState.routeName, routeRegion: locState.routeRegion,
          discountPercent: Number(locState.discountPercent ?? 0),
          creditLimit: Number(locState.creditLimit ?? 0),
          outstanding: Number(locState.outstandingBalance ?? 0),
          availableCredit: Number(locState.availableCredit ?? 0),
          customerId: locState.customerId,
          qtys: {}, items: [], billTotal: 0, receiptsOnly: true,
        };
        await saveInvoiceDraft(shopId, d);
        setDraft(d);
        return;
      }

      const saved = await loadInvoiceDraft(shopId);
      if (!saved) {
        navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice`, { state: locState });
        return;
      }
      setDraft(saved);

      // Restore multi-payment
      const pm = saved.payments || {};
      if (Number(pm.cash?.amount)   > 0) { setCashEnabled(true);   setCashAmt(String(pm.cash.amount)); }
      if (Number(pm.return?.amount) > 0) { setReturnEnabled(true); setReturnAmt(String(pm.return.amount)); }
      if (Number(pm.cheque?.amount) > 0) {
        setChequeEnabled(true);
        setChequeAmtStr(String(pm.cheque.amount));
        setChequeNo(pm.cheque.chequeNo || '');
        setBank(pm.cheque.bank || '');
        setChequeDate(pm.cheque.chequeDate || '');
        if (isValidStoredChequePath(pm.cheque.imagePath)) setChequeImagePath(pm.cheque.imagePath.trim());
      }
      if (saved.dueDate)   setDueDate(saved.dueDate);
      if (saved.nextVisit) setNextVisit(saved.nextVisit);
      if (saved.additionalDiscountPct > 0) setDiscountPctStr(String(saved.additionalDiscountPct));
      if ('customMessage' in saved) setCustomMessage(saved.customMessage);
      if (saved.customBillNumber) setCustomBillNumber(saved.customBillNumber);

      // Restore invoice selection
      if (Array.isArray(saved.excludeInvoiceIds)) setExcludedInvoiceIds(saved.excludeInvoiceIds);
      if (typeof saved.applyToNewInvoice === 'boolean') setApplyToNewInvoice(saved.applyToNewInvoice);
      if (saved.changeDisposition) setChangeDisposition(saved.changeDisposition);
    }

    load().catch(() => {
      navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice`, { state: locState });
    });
  }, [shopId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cheque photo preview
  useEffect(() => {
    if (chequeImageFile) {
      const u = URL.createObjectURL(chequeImageFile);
      setPreviewUrl(u);
      return () => URL.revokeObjectURL(u);
    }
    if (chequeImagePath) { setPreviewUrl(chequeImageSrc(chequeImagePath)); return undefined; }
    setPreviewUrl('');
    return undefined;
  }, [chequeImageFile, chequeImagePath]);

  // Load invoices + advance
  useEffect(() => {
    if (isOnline) {
      Promise.all([
        api.get('/invoices', { params: { shopId, limit: 50 } }),
        api.get(`/rep/shops/${shopId}/advance`),
      ]).then(([invRes, advRes]) => {
        const all = invRes.data?.invoices ?? [];
        setAllInvoices([...all].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
        setAdvanceBalance(round2(Number(advRes.data?.advance_balance ?? 0)));
      }).catch(() => {}).finally(() => setLoadingInv(false));
      return;
    }

    getShopDetail(shopId)
      .then((detail) => {
        setAdvanceBalance(round2(Number(detail.advanceBalance ?? 0)));
      })
      .catch(() => {})
      .finally(() => setLoadingInv(false));
  }, [shopId, isOnline]);

  // Drop stale return payment when advance is unavailable offline
  useEffect(() => {
    if (loadingInv) return;
    if (advanceBalance <= 0 && returnEnabled) {
      setReturnEnabled(false);
      setReturnAmt('');
    }
  }, [advanceBalance, loadingInv, returnEnabled]);

  const outstanding = useMemo(
    () => allInvoices.filter(i => ['open', 'partial'].includes(i.status)),
    [allInvoices]
  );

  const isInvSelected = useCallback((id) =>
    !excludedInvoiceIds.includes(id),
  [excludedInvoiceIds]);

  const toggleInvoice = useCallback((id, checked) => {
    setExcludedInvoiceIds(prev =>
      checked ? prev.filter(i => i !== id) : (prev.includes(id) ? prev : [...prev, id])
    );
  }, []);

  // Live totals
  const ca = cashEnabled   ? round2(Math.max(0, Number(cashAmt)     || 0)) : 0;
  const ra = returnEnabled ? round2(Math.max(0, Number(returnAmt)   || 0)) : 0;
  const qa = chequeEnabled ? round2(Math.max(0, Number(chequeAmtStr) || 0)) : 0;
  const totalPaid = round2(ca + ra + qa);

  // Live B/L for old invoices — only for selected invoices
  const computedBL = useMemo(() => {
    let pool = round2(ca + ra + qa); // all payments settle old invoices oldest-first
    const result = {};
    // Use oldest-first for settlement preview (same as backend: date ASC, id ASC)
    const oldestFirst = [...outstanding].sort((a,b) => {
      const ad = new Date(a.invoice_date||a.created_at||0).getTime();
      const bd = new Date(b.invoice_date||b.created_at||0).getTime();
      return ad !== bd ? ad - bd : Number(a.id) - Number(b.id);
    });
    for (const inv of oldestFirst) {
      if (!isInvSelected(inv.id)) { result[inv.id] = round2(Number(inv.balance_due)); continue; }
      const bl = round2(Number(inv.balance_due));
      if (bl <= 0) { result[inv.id] = 0; continue; }
      const apply = round2(Math.min(pool, bl));
      result[inv.id] = round2(bl - apply);
      pool = round2(pool - apply);
    }
    return result;
  }, [ca, ra, outstanding, isInvSelected]);

  // Cash excess — uses live discounted bill total so change calc is accurate
  const cashExcess = useMemo(() => {
    if (ca <= 0) return 0;
    const receiptsOnlyLocal = Boolean(draft?.receiptsOnly);
    const base     = Number(draft?.billTotalBase || draft?.billTotal || 0);
    const discPct  = Number(discountPctStr) || 0;
    const liveBill = round2(base * (1 - Math.max(0, Math.min(100, discPct)) / 100));
    if (!receiptsOnlyLocal) {
      // Sales invoice: change is based on THIS BILL only, not old outstanding
      const returnCover = round2(Math.min(ra, liveBill));
      const cashNeeded  = round2(Math.max(0, liveBill - returnCover));
      return round2(Math.max(0, ca - cashNeeded));
    }
    // Receipts-only: change based on total selected outstanding
    const selectedOldTotal = outstanding
      .filter(inv => isInvSelected(inv.id))
      .reduce((s, inv) => round2(s + round2(Number(inv.balance_due))), 0);
    const returnCover = round2(Math.min(ra, selectedOldTotal));
    const cashNeeded  = round2(Math.max(0, selectedOldTotal - returnCover));
    return round2(Math.max(0, ca - cashNeeded));
  }, [ca, ra, outstanding, isInvSelected, draft, discountPctStr]);

  if (!draft) return null;

  const receiptsOnly  = Boolean(draft.receiptsOnly);
  const shopCtx       = receiptsOnly ? { ...locState, receiptsOnly: true } : locState;
  const billTotalBase = Number(draft.billTotalBase || draft.billTotal || 0);
  const maxDiscCap = draft.maxDiscountPercent != null
    ? Number(draft.maxDiscountPercent)
    : locState.maxDiscountPercent != null
      ? Number(locState.maxDiscountPercent)
      : 5; // system default (backend enforces actual setting)
  const discountPct   = Math.min(maxDiscCap !== null ? maxDiscCap : 100, Math.max(0, Number(discountPctStr) || 0));
  const billTotal     = round2(billTotalBase * (1 - discountPct / 100));
  const savedAmount   = round2(billTotalBase - billTotal);
  const prevOutst    = Number(draft.outstanding || 0);
  const creditLim    = Number(draft.creditLimit || 0);
  const totalExposure = prevOutst + billTotal;
  const barPct        = creditLim > 0 ? Math.min(100, Math.round((totalExposure / creditLim) * 100)) : 0;

  const returnCap   = advanceBalance;
  const returnError = returnEnabled && Number(returnAmt) > returnCap + 0.001;
  const showDueDate = !receiptsOnly && (chequeEnabled || totalPaid < billTotal || billTotal === 0);

  function canNext() {
    if (!nextVisit) return false;
    if (chequeEnabled) {
      if (!chequeNo.trim() || !bank.trim() || !chequeDate || Number(chequeAmtStr) <= 0) return false;
    }
    if (returnEnabled) {
      const rv = Number(returnAmt) || 0;
      if (rv <= 0 || rv > returnCap + 0.001) return false;
    }
    if (receiptsOnly && totalPaid <= 0) return false;
    return true;
  }

  function clearChequePhoto() {
    setChequeImageErr(''); setChequeImagePath(null); setChequeImageFile(null);
    if (chequeFileRef.current) chequeFileRef.current.value = '';
  }
  function onChequePreviewError() {
    setChequeImageErr('Photo cannot be loaded — choose the file again.');
    setChequeImagePath(null); setChequeImageFile(null);
    if (chequeFileRef.current) chequeFileRef.current.value = '';
  }
  function onChequeImagePick(ev) {
    const f = ev.target.files?.[0];
    setChequeImageErr('');
    if (!f) return;
    if (!CHEQUE_IMG_TYPES.includes(f.type)) { setChequeImageErr('Use a JPEG, PNG, GIF, or WebP image.'); ev.target.value = ''; return; }
    if (f.size > CHEQUE_IMG_MAX_BYTES) { setChequeImageErr('Image must be 2 MB or smaller.'); ev.target.value = ''; return; }
    setChequeImageFile(f); setChequeImagePath(null);
  }

  async function handleNext() {
    setChequeImageErr('');
    let imgPath = chequeImagePath;
    let chequeBlobId = draft?.payments?.cheque?.chequeBlobId || null;

    if (chequeEnabled && chequeImageFile) {
      if (isAppOffline()) {
        chequeBlobId = await saveChequeBlob({
          blob: chequeImageFile,
          mimeType: chequeImageFile.type,
        });
        imgPath = null;
        setChequeImageFile(null);
        if (chequeFileRef.current) chequeFileRef.current.value = '';
      } else {
        setPaymentBusy(true);
        try {
          const fd = new FormData();
          fd.append('image', chequeImageFile);
          const res = await api.post('/rep/cheque-image', fd);
          imgPath = res.data?.path;
          if (!imgPath) throw new Error('Upload failed');
          setChequeImagePath(imgPath); setChequeImageFile(null);
          if (chequeFileRef.current) chequeFileRef.current.value = '';
        } catch (ex) {
          setChequeImageErr(ex.response?.data?.message || ex.message || 'Could not upload cheque photo');
          setPaymentBusy(false); return;
        } finally { setPaymentBusy(false); }
      }
    }

    const payments = {};
    if (ca > 0) payments.cash   = { amount: ca };
    if (ra > 0) payments.return = { amount: ra };
    if (qa > 0) payments.cheque = {
      amount: qa, chequeNo: chequeNo.trim(), bank: bank.trim(), chequeDate,
      ...(imgPath && isValidStoredChequePath(imgPath) ? { imagePath: imgPath } : {}),
      ...(chequeBlobId ? { chequeBlobId } : {}),
    };

    const updated = {
      ...draft, payments, dueDate, nextVisit,
      excludeInvoiceIds: excludedInvoiceIds,
      applyToNewInvoice,
      changeDisposition: cashExcess > 0.01 ? changeDisposition : 'change',
      additionalDiscountPct: discountPct,
      billTotal,            // discounted total for Step 3
      billTotalBase,        // original pre-discount total (kept for back-navigation)
      customMessage: customMessage.trim(),
      customBillNumber: customBillNumber.trim() || null,
    };
    // Remove legacy single-payment fields
    delete updated.paymentType; delete updated.receivedAmt;
    delete updated.chequeAmt; delete updated.chequeImagePath;

    await saveInvoiceDraft(shopId, updated);
    setDraft(updated);
    navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice/confirm`, { state: shopCtx });
  }

  return (
    <div className="rep-wiz-page">

      {/* ── Header ── */}
      <div className="rep-wiz-header">
        <div className="rep-wiz-header-row">
          <button className="rep-wiz-back" onClick={() => navigate(
            receiptsOnly ? `/rep/routes/${routeId}/shops/${shopId}` : `/rep/routes/${routeId}/shops/${shopId}/invoice`,
            { state: shopCtx }
          )}>
            <ChevronLeft /> {receiptsOnly ? 'Receipts' : 'Products'}
          </button>
          <div className="rep-wiz-steps">
            <span className={`rep-wiz-dot${receiptsOnly ? ' active' : ''}`} />
            <span className={`rep-wiz-dot${!receiptsOnly ? ' active' : ''}`} />
            <span className="rep-wiz-dot" />
          </div>
          <div style={{ width: 34 }} />
        </div>

        {receiptsOnly ? (
          <>
            <div className="rep-receipts-headline">Without invoicing — collection &amp; settlements</div>
            <div className="rep-wiz-bill-bar rep-wiz-bill-bar--receipts-only">
              <div className="rep-wiz-bill-total"><span>Outstanding</span><strong>{fmtMoney(prevOutst)}</strong></div>
            </div>
            {outstanding.length > 1 && (
              <div style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                background: 'rgba(255,255,255,0.12)', borderRadius: 8,
                padding: '6px 12px', marginTop: 6,
              }}>
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', letterSpacing: 0.5 }}>
                  {outstanding.length} open invoices
                </span>
                <strong style={{ fontSize: 15, color: '#fbbf24' }}>{fmtMoney(prevOutst)}</strong>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="rep-wiz-bill-bar">
              <div className="rep-wiz-bill-total"><span>Previous</span><strong>{fmtMoney(prevOutst)}</strong></div>
              <div className="rep-wiz-acl"><span>This Bill</span><strong>{fmtMoney(billTotal)}</strong></div>
            </div>

            {/* Total outstanding — old + this bill, always visible in header */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              background: 'rgba(255,255,255,0.12)', borderRadius: 8,
              padding: '6px 12px', margin: '6px 0',
            }}>
              <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)', letterSpacing: 0.5 }}>
                Total Outstanding
              </span>
              <strong style={{ fontSize: 15, color: '#fbbf24' }}>
                {fmtMoney(totalExposure)}
              </strong>
            </div>

            <div className="rep-wiz-credit-track">
              <div className="rep-wiz-credit-fill" style={{ width: `${barPct}%`, background: barPct > 90 ? '#ef4444' : barPct > 70 ? '#f59e0b' : '#10b981' }} />
            </div>
            <div className="rep-wiz-bar-label">{fmtMoney(totalExposure)} of {fmtMoney(creditLim)} ({barPct}%)</div>
          </>
        )}
      </div>

      {/* ── Content ── */}
      <div className="rep-wiz-content">
        {!isOnline && (
          <div style={{ margin: '0 0 12px', padding: '10px 12px', background: '#fef3c7', borderRadius: 8, fontSize: 12, color: '#92400e' }}>
            Offline — open invoice list may be outdated. Payments can be saved offline; cheque photos upload when back online.
          </div>
        )}

        {/* ── Optional Discount ── */}
        {!receiptsOnly && (
          <div className="rep-pay-section" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: discountPct > 0 ? 10 : 0 }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#374151' }}>Additional Discount</div>
                <div style={{ fontSize: 11, color: '#6b7280', marginTop: 1 }}>
                  Optional · applies to this bill only · max {maxDiscCap}%
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#f9fafb', border: `1.5px solid ${discountPct > 0 ? '#6366f1' : '#d1d5db'}`, borderRadius: 10, padding: '6px 12px' }}>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max={maxDiscCap !== null ? maxDiscCap : 100}
                  step="0.5"
                  placeholder="0"
                  value={discountPctStr}
                  onChange={e => setDiscountPctStr(e.target.value)}
                  style={{ width: 48, border: 'none', background: 'transparent', fontSize: 16, fontWeight: 800, color: '#4f46e5', textAlign: 'right', outline: 'none' }}
                />
                <span style={{ fontSize: 14, fontWeight: 700, color: '#6b7280' }}>%</span>
              </div>
            </div>
            {discountPct > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '8px 10px', background: '#eef2ff', borderRadius: 8 }}>
                <span style={{ color: '#4338ca', fontWeight: 600 }}>Saves customer</span>
                <span style={{ color: '#4338ca', fontWeight: 800 }}>− {fmtMoney(savedAmount)}</span>
              </div>
            )}
          </div>
        )}

        {/* ── Payment Methods ── */}
        <div className="rep-pay-section">
          <div className="rep-pay-section-title" style={{ marginBottom: 12 }}>Payment Methods</div>

          {/* CASH */}
          <MethodCard
            id="cash" label="Cash" color="#10b981"
            icon={<CashIcon />}
            enabled={cashEnabled} onToggle={() => setCashEnabled(v => !v)}
            amtValue={cashAmt} onAmtChange={setCashAmt}
          />

          {/* RETURN (advance) — always visible */}
          <MethodCard
            id="return" label="Return (advance)"
            subtitle={advanceBalance > 0 ? `Available: ${fmtMoney(advanceBalance)}` : 'No advance available'}
            color="#7c3aed"
            icon={<ReturnIcon />}
            enabled={returnEnabled} onToggle={() => { if (advanceBalance > 0) setReturnEnabled(v => !v); }}
            amtValue={returnAmt} onAmtChange={setReturnAmt}
            disabled={advanceBalance <= 0}
            disabledHint="Customer has no advance credit balance"
            error={returnError ? `Max: ${fmtMoney(returnCap)}` : null}
          />

          {/* CHEQUE */}
          <MethodCard
            id="cheque" label="Cheque" color="#f59e0b"
            icon={<ChequeIcon />}
            enabled={chequeEnabled} onToggle={() => setChequeEnabled(v => !v)}
            amtValue={chequeAmtStr} onAmtChange={setChequeAmtStr}
            extraFields={
              <div>
                <div className="rep-form-row">
                  <label>Cheque No.</label>
                  <input type="text" inputMode="numeric" className="rep-pay-input" placeholder="123456" value={chequeNo} onChange={e => setChequeNo(e.target.value)} />
                </div>
                <div className="rep-form-row">
                  <label>Bank</label>
                  <input type="text" className="rep-pay-input" placeholder="Bank name" value={bank} onChange={e => setBank(e.target.value)} />
                </div>
                <div className="rep-form-row">
                  <label>Cheque Date</label>
                  <input type="date" className="rep-pay-input" min="2020-01-01" max="2035-12-31" value={chequeDate} onChange={e => setChequeDate(e.target.value)} />
                </div>
                <div className="rep-cheque-image-field">
                  <div className="rep-form-row" style={{ marginBottom: 8 }}>
                    <label>Cheque photo</label>
                    <input ref={chequeFileRef} type="file" className="rep-cheque-file-input"
                      accept="image/jpeg,image/png,image/gif,image/webp" onChange={onChequeImagePick} />
                    <p className="rep-cheque-hint">JPEG, PNG, GIF, or WebP · max 2 MB</p>
                  </div>
                  {previewUrl && (
                    <div className="rep-cheque-preview-wrap">
                      <img src={previewUrl} alt="Cheque preview" onError={onChequePreviewError} />
                      <button type="button" className="rep-cheque-remove-photo" onClick={clearChequePhoto}>Remove photo</button>
                    </div>
                  )}
                  {chequeImageErr && <div className="rep-cheque-err">{chequeImageErr}</div>}
                </div>
              </div>
            }
          />
        </div>

        {/* ── Payment summary ── */}
        {totalPaid > 0 && (
          <div style={{ margin: '0 12px 12px', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 12, padding: '12px 14px' }}>
            {ca > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                <span style={{ color: '#374151' }}>Cash</span>
                <span style={{ fontWeight: 600, color: '#10b981' }}>{fmtMoney(ca)}</span>
              </div>
            )}
            {ra > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                <span style={{ color: '#374151' }}>Return (advance)</span>
                <span style={{ fontWeight: 600, color: '#7c3aed' }}>{fmtMoney(ra)}</span>
              </div>
            )}
            {qa > 0 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                <span style={{ color: '#374151' }}>Cheque</span>
                <span style={{ fontWeight: 600, color: '#f59e0b' }}>{fmtMoney(qa)}</span>
              </div>
            )}
            <div style={{ borderTop: '1px solid #bae6fd', marginTop: 6, paddingTop: 8, display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
              <span style={{ fontWeight: 700 }}>Total Received</span>
              <strong style={{ color: '#0369a1' }}>{fmtMoney(totalPaid)}</strong>
            </div>
            {cashExcess > 0.01 && (
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginTop: 6 }}>
                <span style={{ color: '#6b7280' }}>
                  {changeDisposition === 'change' ? 'Change to give back' : 'Excess → Advance credit'}
                </span>
                <span style={{ fontWeight: 700, color: changeDisposition === 'change' ? '#dc2626' : '#10b981' }}>
                  {fmtMoney(cashExcess)}
                </span>
              </div>
            )}
            {!receiptsOnly && billTotal > 0 && cashExcess <= 0.01 && (() => {
              const diff = round2(billTotal - totalPaid);
              if (Math.abs(diff) < 0.01) return null;
              return (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginTop: 6 }}>
                  <span style={{ color: '#6b7280' }}>Remaining (Credit)</span>
                  <span style={{ fontWeight: 600, color: '#ef4444' }}>{fmtMoney(Math.abs(diff))}</span>
                </div>
              );
            })()}
          </div>
        )}

        {/* ── Change Due ── shown when customer overpays with cash ── */}
        {cashExcess > 0.01 && (
          <div style={{
            margin: '0 12px 12px',
            background: 'linear-gradient(135deg, #fff7ed 0%, #ffedd5 100%)',
            border: '2px solid #f97316',
            borderRadius: 14, padding: '14px 16px',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <span style={{ fontSize: 20 }}>💵</span>
              <div>
                <div style={{ fontWeight: 800, fontSize: 15, color: '#9a3412' }}>Change Due</div>
                <div style={{ fontSize: 11, color: '#c2410c' }}>Customer overpaid — what do you want to do?</div>
              </div>
              <div style={{ marginLeft: 'auto', fontWeight: 900, fontSize: 20, color: '#9a3412' }}>
                {fmtMoney(cashExcess)}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={() => setChangeDisposition('change')}
                style={{
                  flex: 1, padding: '10px 8px', borderRadius: 10, cursor: 'pointer',
                  fontWeight: 700, fontSize: 13,
                  background: changeDisposition === 'change' ? '#dc2626' : '#fff',
                  color: changeDisposition === 'change' ? '#fff' : '#dc2626',
                  border: `2px solid #dc2626`,
                  transition: 'all 0.15s',
                }}
              >
                💸 Give Change Back
              </button>
              <button
                type="button"
                onClick={() => setChangeDisposition('advance')}
                style={{
                  flex: 1, padding: '10px 8px', borderRadius: 10, cursor: 'pointer',
                  fontWeight: 700, fontSize: 13,
                  background: changeDisposition === 'advance' ? '#10b981' : '#fff',
                  color: changeDisposition === 'advance' ? '#fff' : '#10b981',
                  border: `2px solid #10b981`,
                  transition: 'all 0.15s',
                }}
              >
                🏦 Keep as Advance
              </button>
            </div>
          </div>
        )}

        {/* ── Due date ── */}
        {showDueDate && (
          <div className="rep-pay-section">
            <div className="rep-form-row">
              <label>Payment Due Date</label>
              <input type="date" className="rep-pay-input" value={dueDate} onChange={e => setDueDate(e.target.value)} />
            </div>
          </div>
        )}

        {/* ── Custom Bill Number ── */}
        {!receiptsOnly && (
          <div className="rep-pay-section">
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 6 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#374151' }}>Bill Number <span style={{ fontWeight: 400, color: '#9ca3af' }}>(Optional)</span></div>
                <div style={{ fontSize: 11, color: '#6b7280', marginTop: 2 }}>Custom reference number for this bill. System invoice number is auto-generated.</div>
              </div>
            </div>
            <input
              type="text"
              className="rep-pay-input"
              placeholder="e.g. BL-001, R-2026-55…"
              value={customBillNumber}
              onChange={e => setCustomBillNumber(e.target.value)}
              maxLength={100}
              style={{ fontFamily: 'monospace', letterSpacing: '0.03em' }}
            />
          </div>
        )}

        {/* ── Custom message ── */}
        <div className="rep-pay-section">
          <div style={{ fontSize: 13, fontWeight: 700, color: '#374151', marginBottom: 6 }}>Note on Invoice</div>
          <textarea
            className="rep-pay-input"
            placeholder="Optional message printed on the invoice…"
            value={customMessage}
            onChange={e => setCustomMessage(e.target.value)}
            rows={3}
            style={{ resize: 'vertical', lineHeight: 1.5, padding: '8px 10px' }}
          />
        </div>

        {/* ── Next visit ── */}
        <div className="rep-pay-section">
          <div className="rep-form-row">
            <label>Next Visit Date</label>
            <input type="date" className="rep-pay-input" min={todayIso} value={nextVisit} onChange={e => setNextVisit(e.target.value)} />
          </div>
        </div>

        {/* ── Invoice Selection ── */}
        {!loadingInv && outstanding.length > 0 && (
          <div className="rep-pay-section">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div className="rep-pay-section-title">Apply to Invoices</div>
              {excludedInvoiceIds.length > 0 && (
                <button
                  onClick={() => setExcludedInvoiceIds([])}
                  style={{ fontSize: 11, color: '#1e40af', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                >
                  Select all
                </button>
              )}
            </div>
            <p style={{ fontSize: 11, color: '#6b7280', margin: '0 0 10px', lineHeight: 1.4 }}>
              Tick the invoices you want to settle with this payment.
            </p>

            {/* Old invoices — shown newest-first for easy visibility */}
            {outstanding.map(inv => {
              const selected = isInvSelected(inv.id);
              const bl = computedBL[inv.id] ?? round2(Number(inv.balance_due));
              const wasCleared = selected && bl <= 0 && Number(inv.balance_due) > 0;
              return (
                <label key={inv.id} style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  padding: '10px 0', borderBottom: '1px solid #f3f4f6',
                  cursor: 'pointer', opacity: selected ? 1 : 0.45,
                }}>
                  <input
                    type="checkbox" checked={selected}
                    onChange={e => toggleInvoice(inv.id, e.target.checked)}
                    style={{ width: 18, height: 18, flexShrink: 0, accentColor: '#1e4d8c' }}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{inv.invoice_number}</div>
                    <div style={{ fontSize: 11, color: '#6b7280' }}>{fmtDate(inv.invoice_date || inv.created_at)}</div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: 12, color: '#374151', fontWeight: 600 }}>{fmtMoney(Number(inv.balance_due))}</div>
                    {selected && (
                      <div style={{ fontSize: 11, fontWeight: 700, color: wasCleared ? '#10b981' : bl > 0 ? '#ef4444' : '#10b981' }}>
                        {wasCleared ? '✓ Cleared' : `B/L ${bl.toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
                      </div>
                    )}
                  </div>
                </label>
              );
            })}

            {/* This Bill — only in sales invoice flow */}
            {!receiptsOnly && billTotal > 0 && (
              <label style={{
                display: 'flex', alignItems: 'center', gap: 12,
                padding: '10px 0', marginTop: 4, cursor: 'pointer',
                opacity: applyToNewInvoice ? 1 : 0.45,
              }}>
                <input
                  type="checkbox" checked={applyToNewInvoice}
                  onChange={e => setApplyToNewInvoice(e.target.checked)}
                  style={{ width: 18, height: 18, flexShrink: 0, accentColor: '#1e4d8c' }}
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, color: '#1e4d8c' }}>This Bill (new invoice)</div>
                  <div style={{ fontSize: 11, color: '#6b7280' }}>Apply remaining payment to new invoice</div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: 12, color: '#374151', fontWeight: 600 }}>{fmtMoney(billTotal)}</div>
                </div>
              </label>
            )}

            {/* ── Total outstanding summary ── */}
            {(() => {
              const selectedTotal = outstanding
                .filter(inv => isInvSelected(inv.id))
                .reduce((s, inv) => round2(s + round2(Number(inv.balance_due))), 0);
              const allTotal = outstanding
                .reduce((s, inv) => round2(s + round2(Number(inv.balance_due))), 0);
              const allSelected = excludedInvoiceIds.length === 0;
              const selectedCount = outstanding.filter(inv => isInvSelected(inv.id)).length;
              const grandTotal = round2(selectedTotal + (!receiptsOnly && applyToNewInvoice ? billTotal : 0));
              return (
                <div style={{
                  marginTop: 12, paddingTop: 12, borderTop: '2px solid #e5e7eb',
                  display: 'flex', flexDirection: 'column', gap: 5,
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                    <span style={{ color: '#6b7280' }}>
                      Old outstanding {!allSelected ? `(${selectedCount} of ${outstanding.length} selected)` : `(${outstanding.length})`}
                    </span>
                    <span style={{ fontWeight: 600, color: selectedTotal > 0 ? '#dc2626' : '#6b7280' }}>
                      {fmtMoney(selectedTotal)}
                    </span>
                  </div>
                  {!allSelected && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                      <span style={{ color: '#9ca3af' }}>All outstanding (unselected included)</span>
                      <span style={{ color: '#9ca3af' }}>{fmtMoney(allTotal)}</span>
                    </div>
                  )}
                  {!receiptsOnly && applyToNewInvoice && billTotal > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                      <span style={{ color: '#6b7280' }}>This bill</span>
                      <span style={{ fontWeight: 600, color: '#1e4d8c' }}>{fmtMoney(billTotal)}</span>
                    </div>
                  )}
                  <div style={{
                    display: 'flex', justifyContent: 'space-between', fontSize: 13,
                    paddingTop: 6, borderTop: '1px dashed #d1d5db', marginTop: 2,
                  }}>
                    <span style={{ fontWeight: 700 }}>Total to settle</span>
                    <strong style={{ color: '#111827' }}>{fmtMoney(grandTotal)}</strong>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        <div style={{ height: 80 }} />
      </div>

      {/* ── Footer ── */}
      <div className="rep-wiz-footer">
        <button className="rep-wiz-back-btn" onClick={() => navigate(
          receiptsOnly ? `/rep/routes/${routeId}/shops/${shopId}` : `/rep/routes/${routeId}/shops/${shopId}/invoice`,
          { state: shopCtx }
        )}>
          <ChevronLeft /> Back
        </button>
        <button className="rep-wiz-next-btn" disabled={!canNext() || paymentBusy} onClick={handleNext}>
          {paymentBusy ? 'Uploading…' : <>Review <ChevronRight /></>}
        </button>
      </div>
    </div>
  );
}

// ── Defined outside the parent so React never unmounts it on re-render (prevents focus loss) ──
function MethodCard({ label, subtitle, color, icon, enabled, onToggle, amtValue, onAmtChange, disabled, disabledHint, error: methodError, extraFields }) {
  const borderColor = enabled ? color : '#e5e7eb';
  return (
    <div style={{
      border: `1.5px solid ${borderColor}`, borderRadius: 14, padding: '12px 14px',
      marginBottom: 10, background: 'var(--bg-surface)',
      transition: 'border-color 0.15s',
      opacity: disabled ? 0.55 : 1,
    }}>
      <button type="button" style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        width: '100%', background: 'none', border: 'none', cursor: disabled ? 'not-allowed' : 'pointer', padding: 0,
      }} onClick={disabled ? undefined : onToggle}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className={`rep-pay-toggle-pill${enabled ? ' on' : ''}`}
            style={enabled ? { background: color } : {}} />
          {icon}
          <div>
            <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-1)' }}>{label}</div>
            {subtitle && <div style={{ fontSize: 11, color: '#6b7280', marginTop: 1 }}>{subtitle}</div>}
          </div>
        </div>
        {enabled && Number(amtValue) > 0 && (
          <span style={{ fontSize: 13, fontWeight: 700, color }}>{fmtMoney(Number(amtValue))}</span>
        )}
      </button>

      {enabled && (
        <>
          <div style={{ borderTop: '1px solid #f3f4f6', paddingTop: 10, marginTop: 10 }}>
            <div className="rep-received-row">
              <span className="rep-received-label">Amount</span>
              <span className="rep-received-rs">Rs.</span>
              <input
                type="number" inputMode="decimal" className="rep-received-input"
                placeholder="0.00" value={amtValue} onChange={e => onAmtChange(e.target.value)}
                style={methodError ? { borderColor: '#ef4444', color: '#ef4444' } : {}}
              />
            </div>
            {methodError && (
              <div style={{ fontSize: 11, color: '#ef4444', marginTop: 4 }}>{methodError}</div>
            )}
          </div>
          {extraFields && (
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid #f3f4f6' }}>
              {extraFields}
            </div>
          )}
        </>
      )}
      {disabled && disabledHint && (
        <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 6 }}>{disabledHint}</div>
      )}
    </div>
  );
}

function ChevronLeft()  { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function ChevronRight() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>; }
function CashIcon()   { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>; }
function ReturnIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>; }
function ChequeIcon() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>; }
