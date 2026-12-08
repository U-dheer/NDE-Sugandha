import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { repReceiptsApi } from '../services/day8';
import { getSavedPrinter, sendToPrinter } from '../services/bluetoothPrint';
import { buildInvoiceReceipt, getSavedPaperWidth } from '../services/escpos';
import PrinterSetupPanel from '../components/PrinterSetupPanel';
import RepBillPreviewModal from '../components/RepBillPreviewModal';
import { ReceiptDoc } from './RepInvoiceConfirm';

function r2(n) { return Math.round(Number(n || 0) * 100) / 100; }

function PrintIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>; }
function BtPrintIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5"/></svg>; }
function ChevronLeft() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>; }

export default function RepReceiptReprint() {
  const { receiptId } = useParams();
  const navigate = useNavigate();
  const printRef = useRef();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [receiptData, setReceiptData] = useState(null);
  const [btPrinting, setBtPrinting] = useState(false);
  const [btError, setBtError] = useState('');
  const [showPrinterSetup, setShowPrinterSetup] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [paperSize, setPaperSize] = useState('80mm');

  useEffect(() => {
    repReceiptsApi.get(receiptId)
      .then((res) => {
        setReceiptData(res.data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.response?.data?.message || 'Receipt not found');
        setLoading(false);
      });
  }, [receiptId]);

  if (loading) {
    return (
      <div className="rep-wiz-page" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
        <div style={{ color: 'var(--text-secondary)', fontSize: 14 }}>Loading receipt…</div>
      </div>
    );
  }

  if (error || !receiptData) {
    return (
      <div className="rep-wiz-page" style={{ padding: 24 }}>
        <button className="rep-wiz-back" onClick={() => navigate(-1)} style={{ marginBottom: 16 }}>
          <ChevronLeft /> Back
        </button>
        <div style={{ color: '#ef4444', background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 8, padding: '12px 16px', fontSize: 14 }}>
          {error || 'Receipt not found'}
        </div>
      </div>
    );
  }

  const { receipt, settlements, cheque } = receiptData;

  if (receipt?.backdate_status === 'pending') {
    return (
      <div className="rep-wiz-page">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '65vh', padding: 28, textAlign: 'center', gap: 16 }}>
          <div style={{ fontSize: 52 }}>⏳</div>
          <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800 }}>Pending Admin Approval</h2>
          <div style={{ fontSize: 14, color: 'var(--text-2)', maxWidth: 310, lineHeight: 1.55 }}>
            Receipt <strong>{receipt.receipt_number}</strong> cannot be printed until an admin approves the backdate to <strong>{receipt.backdate_requested_date?.slice(0, 10)}</strong>.
          </div>
          <div style={{ fontSize: 12, color: '#78350f', background: '#fef3c7', border: '1px solid #fcd34d', borderRadius: 8, padding: '10px 14px', maxWidth: 290, lineHeight: 1.5 }}>
            Contact your admin to approve or reject this request.
          </div>
          <button onClick={() => navigate(-1)}
            style={{ marginTop: 8, padding: '12px 32px', borderRadius: 10, border: 'none', background: '#1e3a5f', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>
            Back
          </button>
        </div>
      </div>
    );
  }

  const done = {
    receiptsOnly: true,
    receipt_number: receipt.receipt_number,
    applied: r2(receipt.total_applied),
    remaining_advance: r2(receipt.remaining_advance),
    change_amount: r2(receipt.change_amount),
    createdAt: receipt.receipt_date,
  };

  const draft = {
    shopName: receipt.shop_name,
    shopAddress: receipt.shop_address || '',
    routeName: receipt.route_name || '',
  };

  const cashAmt   = r2(receipt.cash_amount);
  const returnAmt = r2(receipt.return_amount);
  const chequeAmt = r2(receipt.cheque_amount);
  const chequeNo  = cheque?.cheque_number || '';
  const bank      = cheque?.bank || '';
  const changeAmt = r2(receipt.change_amount);

  const totalPc = settlements.reduce((s, row) => s + r2(row.amount), 0);
  const settlementRows = settlements.length > 0 ? {
    rows: settlements.map((s) => ({
      invoiceNo: s.invoice_number,
      pc: r2(s.amount),
      applied: r2(s.amount),
      crBalance: 0,
    })),
    thisBill: { pc: 0, applied: 0, crBalance: 0 },
    totals: { pc: r2(totalPc), applied: r2(totalPc), crBalance: 0 },
    hideThisBill: true,
  } : null;

  const receiptDocProps = {
    done, draft, cashAmt, returnAmt, chequeAmt, chequeNo, bank, changeAmt,
    settlementRows, customMessage: null, nextVisit: null,
  };

  async function handleBtPrint() {
    if (!getSavedPrinter()) { setShowPrinterSetup(true); return; }
    setBtPrinting(true); setBtError('');
    try {
      const today = new Date(receipt.receipt_date).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const escData = buildInvoiceReceipt({
        invoiceNumber: receipt.receipt_number,
        date: today,
        shopName: receipt.shop_name,
        shopAddress: receipt.shop_address,
        items: [],
        total: r2(receipt.total_applied),
        balanceDue: 0,
        cashAmt,
        returnAmt,
        chequeAmt,
        chequeNo,
      }, getSavedPaperWidth());
      await sendToPrinter(escData);
    } catch (err) {
      const msg = err.message === 'NO_DEVICE'
        ? 'Printer not found — scan & link it first.'
        : err.message === 'WEB_BLUETOOTH_UNSUPPORTED'
        ? 'Web Bluetooth not supported on this browser.'
        : (err.message || 'Bluetooth print failed.');
      setBtError(msg);
    } finally {
      setBtPrinting(false);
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

  return (
    <div className="rep-wiz-page">
      <div className="rep-inv-screen-banner no-print">
        <button className="rep-wiz-back" onClick={() => navigate(-1)} style={{ alignSelf: 'flex-start', marginBottom: 8 }}>
          <ChevronLeft /> Back
        </button>
        <div style={{ fontWeight: 700, fontSize: '1.1rem' }}>Receipt Reprint</div>
        <div style={{ fontSize: '0.9rem', opacity: 0.8 }}>{receipt.receipt_number}</div>
      </div>

      <div ref={printRef} className="rep-inv-printable">
        <ReceiptDoc {...receiptDocProps} />

        <div className="rep-confirm-done-actions no-print" style={{ margin: '16px 12px 0' }}>
          <button className="rep-confirm-print-btn" onClick={() => setShowPreview(true)}><PrintIcon /> Print Receipt</button>
          <button
            className="rep-confirm-print-btn"
            onClick={handleBtPrint}
            disabled={btPrinting}
            style={{ background: '#1d4ed8', color: '#fff', borderColor: '#1d4ed8', opacity: btPrinting ? 0.7 : 1 }}
          >
            <BtPrintIcon /> {btPrinting ? 'Printing…' : 'Bluetooth Print'}
          </button>
          {btError && (
            <div style={{ fontSize: 12, color: '#ef4444', padding: '4px 0' }}>
              ✗ {btError}{' '}
              <button onClick={() => setShowPrinterSetup(true)} style={{ background: 'none', border: 'none', color: '#3b82f6', fontSize: 12, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
                Printer Setup
              </button>
            </div>
          )}
          <button className="rep-confirm-done-btn" onClick={() => navigate(-1)}>Done</button>
        </div>
      </div>

      {showPrinterSetup && (
        <div style={{ padding: '0 20px 24px' }}>
          <PrinterSetupPanel />
        </div>
      )}

      <RepBillPreviewModal open={showPreview} onClose={() => setShowPreview(false)} onPrint={handlePrint} paperSize={paperSize} onPaperSizeChange={setPaperSize}>
        <ReceiptDoc {...receiptDocProps} />
      </RepBillPreviewModal>
    </div>
  );
}
