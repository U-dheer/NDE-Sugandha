import { useEffect, useState, useRef } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import api from '../services/api';
import { useToast } from '../components/Toast';
import { isAppOffline } from '../offline/connectivity';
import { saveChequeBlob } from '../offline/repositories/blobs.repo';
import { submitInvoiceCollect } from '../offline/repositories/invoiceCollect.repo';

const CHEQUE_IMG_MAX_BYTES = 2 * 1024 * 1024;
const CHEQUE_IMG_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];

function fmtMoney(n) {
  if (!n && n !== 0) return 'Rs 0.00';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(iso) {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

export default function RepCashCollect() {
  const { routeId, shopId } = useParams();
  const navigate  = useNavigate();
  const location  = useLocation();
  const shopCtx   = location.state || {};
  const showToast = useToast();
  const printRef  = useRef(null);
  const chequeFileRef = useRef(null);

  const [invoices, setInvoices]     = useState([]);
  const [loading, setLoading]       = useState(true);
  const [selected, setSelected]     = useState(null);
  const [mode, setMode]             = useState('cash');
  const [amount, setAmount]         = useState('');
  const [chequeNo, setChequeNo]     = useState('');
  const [bank, setBank]             = useState('');
  const [chequeDate, setChequeDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [submitting, setSubmitting] = useState(false);
  const [advanceBalance, setAdvanceBalance] = useState(0);
  const [chequeImageFile, setChequeImageFile] = useState(null);
  const [chequeImagePath, setChequeImagePath] = useState(null);
  const [chequeImageErr, setChequeImageErr] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [done, setDone] = useState(null); // { receipt_number, invoice_number, mode, amount }

  useEffect(() => {
    api.get('/invoices', { params: { limit: 300 } }).then(r => {
      const all = r.data?.invoices ?? [];
      setInvoices(
        all.filter(i => String(i.shop_id) === String(shopId) && ['open', 'partial'].includes(i.status))
           .sort((a, b) => new Date(a.due_date) - new Date(b.due_date))
      );
    }).catch(() => {}).finally(() => setLoading(false));
  }, [shopId]);

  useEffect(() => {
    api.get(`/rep/shops/${shopId}/advance`)
      .then(r => setAdvanceBalance(Number(r.data?.advance_balance ?? 0)))
      .catch(() => setAdvanceBalance(0));
  }, [shopId]);

  useEffect(() => {
    if (chequeImageFile) {
      const u = URL.createObjectURL(chequeImageFile);
      setPreviewUrl(u);
      return () => URL.revokeObjectURL(u);
    }
    if (chequeImagePath) {
      setPreviewUrl(`/api/uploads/${String(chequeImagePath).replace(/^\//, '')}`);
      return undefined;
    }
    setPreviewUrl('');
    return undefined;
  }, [chequeImageFile, chequeImagePath]);

  const totalOutstanding = invoices.reduce((s, i) => s + Number(i.balance_due || 0), 0);

  function openCollect(inv) {
    setSelected(inv);
    setAmount(Number(inv.balance_due).toFixed(2));
    setMode('cash');
    setChequeNo('');
    setBank('');
    setChequeDate('');
    setChequeImageFile(null);
    setChequeImagePath(null);
    setChequeImageErr('');
    if (chequeFileRef.current) chequeFileRef.current.value = '';
  }

  function closeModal() {
    setSelected(null);
    setChequeImageFile(null);
    setChequeImagePath(null);
    setChequeImageErr('');
    if (chequeFileRef.current) chequeFileRef.current.value = '';
  }

  function onChequeFile(ev) {
    const f = ev.target.files?.[0];
    setChequeImageErr('');
    if (!f) return;
    if (!CHEQUE_IMG_TYPES.includes(f.type)) {
      setChequeImageErr('Use JPEG, PNG, GIF, or WebP.');
      ev.target.value = '';
      return;
    }
    if (f.size > CHEQUE_IMG_MAX_BYTES) {
      setChequeImageErr('Image must be 2 MB or smaller.');
      ev.target.value = '';
      return;
    }
    setChequeImageFile(f);
    setChequeImagePath(null);
  }

  function canSubmit() {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0 || !selected) return false;
    if (amt > Number(selected.balance_due) + 0.001) return false;
    if (mode === 'return' && amt > advanceBalance + 0.001) return false;
    if (mode === 'cheque') {
      if (!chequeNo.trim() || !bank.trim() || !chequeDate) return false;
    }
    return true;
  }

  async function handleCollect() {
    if (!selected || !canSubmit()) return;
    const amt = Number(amount);
    setChequeImageErr('');
    let path = chequeImagePath;
    let chequeBlobId = null;

    if (mode === 'cheque' && chequeImageFile) {
      if (isAppOffline()) {
        try {
          chequeBlobId = await saveChequeBlob({
            blob: chequeImageFile,
            mimeType: chequeImageFile.type,
          });
          path = null;
          setChequeImageFile(null);
          if (chequeFileRef.current) chequeFileRef.current.value = '';
        } catch (ex) {
          setChequeImageErr(ex.message || 'Could not save cheque photo');
          return;
        }
      } else {
        setSubmitting(true);
        try {
          const fd = new FormData();
          fd.append('image', chequeImageFile);
          const res = await api.post('/rep/cheque-image', fd);
          path = res.data?.path;
          if (!path) throw new Error('Upload failed');
          setChequeImagePath(path);
          setChequeImageFile(null);
          if (chequeFileRef.current) chequeFileRef.current.value = '';
        } catch (ex) {
          setChequeImageErr(ex.response?.data?.message || ex.message || 'Could not upload cheque photo');
          setSubmitting(false);
          return;
        }
      }
    }

    setSubmitting(true);
    try {
      const result = await submitInvoiceCollect({
        invoiceId: selected.id,
        mode,
        amount: amt,
        ...(mode === 'cheque' ? {
          chequeNo: chequeNo.trim(),
          bank: bank.trim(),
          chequeDate,
          ...(path && /^cheque-images\//i.test(String(path)) ? { chequeImagePath: path } : {}),
          ...(chequeBlobId ? { chequeBlobId } : {}),
        } : {}),
      });

      const receiptLabel = result.mode === 'queued' ? 'Pending sync' : (result.receipt_number || 'Receipt');
      showToast(
        result.mode === 'queued'
          ? `Saved ${fmtMoney(amt)} — will sync when back online`
          : `Recorded ${fmtMoney(amt)} · ${receiptLabel}`,
        'success'
      );
      setDone({
        pendingSync: result.mode === 'queued',
        receipt_number: receiptLabel,
        invoice_number: selected.invoice_number,
        mode,
        amount: amt,
        shopName: shopCtx.shopName || 'Shop',
      });
      closeModal();

      if (!isAppOffline()) {
        const r = await api.get('/invoices', { params: { limit: 300 } });
        const all = r.data?.invoices ?? [];
        setInvoices(
          all.filter(i => String(i.shop_id) === String(shopId) && ['open', 'partial'].includes(i.status))
             .sort((a, b) => new Date(a.due_date) - new Date(b.due_date))
        );
        api.get(`/rep/shops/${shopId}/advance`)
          .then(rr => setAdvanceBalance(Number(rr.data?.advance_balance ?? 0)))
          .catch(() => {});
      }
    } catch (ex) {
      showToast(ex.response?.data?.message || ex.message || 'Failed to record payment', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  function handlePrint() {
    window.print();
  }

  return (
    <div className="rep-wiz-page">

      {/* Header */}
      <div className="rep-wiz-header">
        <div className="rep-wiz-header-row">
          <button className="rep-wiz-back" onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}>
            <ChevronLeft /> {shopCtx.shopName || 'Shop'}
          </button>
          <span className="rep-wiz-title">Receipts</span>
          <div style={{ width: 34 }} />
        </div>
        <div className="rep-collect-summary">
          <span>Total Outstanding</span>
          <strong className="text-danger">{fmtMoney(totalOutstanding)}</strong>
        </div>
      </div>

      {/* Invoice list */}
      <div className="rep-wiz-content">
        {loading && <div className="rep-list-empty">Loading invoices…</div>}

        {!loading && invoices.length === 0 && (
          <div className="rep-collect-empty">
            <AllClearIcon />
            <p>No outstanding invoices for this shop.</p>
          </div>
        )}

        {invoices.map(inv => (
          <div key={inv.id} className="rep-collect-card">
            <div className="rep-collect-card-top">
              <div>
                <div className="rep-collect-inv-num">{inv.invoice_number}</div>
                <div className="rep-collect-inv-meta">Due: {fmtDate(inv.due_date)}</div>
              </div>
              <span className={`badge badge-${inv.status === 'partial' ? 'warning' : 'accent'}`}>{inv.status}</span>
            </div>
            <div className="rep-collect-card-amounts">
              <div className="rep-collect-amt-col">
                <span>Total</span>
                <strong>{fmtMoney(inv.total_amount)}</strong>
              </div>
              <div className="rep-collect-amt-col">
                <span>Paid</span>
                <strong>{fmtMoney(inv.amount_paid)}</strong>
              </div>
              <div className="rep-collect-amt-col">
                <span>Balance</span>
                <strong className="text-danger">{fmtMoney(inv.balance_due)}</strong>
              </div>
            </div>
            <button className="rep-collect-btn" onClick={() => openCollect(inv)}>
              <CashIcon /> Collect Payment
            </button>
          </div>
        ))}

        <div style={{ height: 40 }} />
      </div>

      {/* ── Collection modal (same payment methods as invoice) ── */}
      {selected && (
        <div className="rep-modal-overlay" onClick={closeModal}>
          <div className="rep-modal rep-collect-modal" onClick={e => e.stopPropagation()}>
            <div className="rep-modal-head">
              <div>
                <h3>Collect Payment</h3>
                <p>{selected.invoice_number} · Balance {fmtMoney(selected.balance_due)}</p>
              </div>
              <button type="button" className="rep-modal-close" onClick={closeModal}><XIcon /></button>
            </div>
            <div className="rep-modal-body">

              <div className="rep-pay-section-title" style={{ marginBottom: 8 }}>Payment method</div>
              <div className="rep-pay-methods" style={{ marginBottom: 16 }}>
                <button type="button" className={`rep-pay-method-btn${mode === 'cash' ? ' active' : ''}`} onClick={() => setMode('cash')}>
                  <CashIcon /> Cash
                </button>
                <button type="button" className={`rep-pay-method-btn${mode === 'return' ? ' active' : ''}`} onClick={() => setMode('return')}>
                  <CreditIcon /> Return
                </button>
                <button type="button" className={`rep-pay-method-btn${mode === 'cheque' ? ' active' : ''}`} onClick={() => setMode('cheque')}>
                  <ChequeIcon /> Cheque
                </button>
              </div>

              {mode === 'return' && (
                <p className="rep-receipts-pay-hint" style={{ marginTop: 0 }}>
                  Customer advance available: <strong>{fmtMoney(advanceBalance)}</strong>
                </p>
              )}

              <div className="rep-form-row">
                <label>{mode === 'return' ? 'Amount from advance (Rs)' : 'Amount (Rs)'}</label>
                <input
                  type="number"
                  inputMode="decimal"
                  className="rep-pay-input"
                  placeholder="0.00"
                  value={amount}
                  max={mode === 'return' ? Math.min(Number(selected.balance_due), advanceBalance) : Number(selected.balance_due)}
                  onChange={e => setAmount(e.target.value)}
                />
              </div>

              {mode === 'cheque' && (
                <>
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
                  <div className="rep-form-row">
                    <label>Cheque photo</label>
                    <input ref={chequeFileRef} type="file" className="rep-cheque-file-input" accept="image/jpeg,image/png,image/gif,image/webp" onChange={onChequeFile} />
                    <p className="rep-cheque-hint">JPEG, PNG, GIF, or WebP · max 2 MB</p>
                  </div>
                  {previewUrl && (
                    <div className="rep-cheque-preview-wrap" style={{ marginBottom: 12 }}>
                      <img src={previewUrl} alt="Cheque preview" style={{ maxHeight: 120 }} />
                    </div>
                  )}
                  {chequeImageErr && <div className="rep-cheque-err" style={{ marginBottom: 8 }}>{chequeImageErr}</div>}
                </>
              )}

              <div className="rep-modal-actions">
                <button type="button" className="rep-modal-btn rep-modal-btn--cancel" onClick={closeModal} disabled={submitting}>Cancel</button>
                <button type="button" className="rep-modal-btn rep-modal-btn--submit" onClick={handleCollect} disabled={submitting || !canSubmit()}>
                  {submitting ? 'Recording…' : `Confirm ${fmtMoney(Number(amount) || 0)}`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Print receipt (invoice-style, titled RECEIPT + serial) */}
      {done && (
        <div className="rep-modal-overlay" onClick={() => setDone(null)}>
          <div className="rep-modal rep-collect-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 400 }}>
            <div className="rep-modal-head">
              <div>
                <h3>RECEIPT</h3>
                <p>{done.receipt_number}</p>
              </div>
              <button type="button" className="rep-modal-close" onClick={() => setDone(null)}><XIcon /></button>
            </div>
            <div className="rep-modal-body">
              <div className="rep-confirm-preview-card" ref={printRef}>
                <div className="rep-confirm-preview-header">
                  <span style={{ fontWeight: 700 }}>RECEIPT</span>
                  <span>{new Date().toISOString().slice(0, 10)}</span>
                </div>
                <div className="rep-confirm-divider" />
                <div className="rep-confirm-total-row">
                  <span>Serial</span>
                  <strong>{done.receipt_number}</strong>
                </div>
                <div className="rep-confirm-total-row">
                  <span>Shop</span>
                  <span>{done.shopName}</span>
                </div>
                <div className="rep-confirm-total-row">
                  <span>Invoice</span>
                  <span>{done.invoice_number}</span>
                </div>
                <div className="rep-confirm-total-row">
                  <span>Method</span>
                  <strong>{done.mode === 'cheque' ? 'Cheque' : done.mode === 'return' ? 'Return (advance)' : 'Cash'}</strong>
                </div>
                <div className="rep-confirm-total-row">
                  <span>Amount</span>
                  <strong>{fmtMoney(done.amount)}</strong>
                </div>
                <div className="rep-confirm-divider" />
                <div className="rep-confirm-footer-note" style={{ textAlign: 'center', fontWeight: 600 }}>Thank you</div>
              </div>
              <div className="rep-modal-actions no-print" style={{ marginTop: 12 }}>
                <button type="button" className="rep-modal-btn rep-modal-btn--submit" onClick={handlePrint}>
                  Print / Save PDF
                </button>
                <button type="button" className="rep-modal-btn rep-modal-btn--cancel" onClick={() => setDone(null)}>Close</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ChevronLeft() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function CashIcon()    { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>; }
function CreditIcon()  { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>; }
function ChequeIcon()  { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>; }
function XIcon()       { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>; }
function AllClearIcon(){ return <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: '#10b981', marginBottom: 8 }}><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>; }
