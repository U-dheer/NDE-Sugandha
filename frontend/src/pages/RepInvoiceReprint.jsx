import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { invoiceApi } from '../services/day8';
import { InvoiceDoc } from './RepInvoiceConfirm';
import { mapInvoiceToDocProps, printRepFieldBill } from '../utils/mapInvoiceToDocProps';

const PAPER_SIZES = [
  { value: '80mm', label: '80mm' },
  { value: '88mm', label: '88mm' },
  { value: 'a4', label: 'A4' },
];

export default function RepInvoiceReprint() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [docProps, setDocProps] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paperSize, setPaperSize] = useState('80mm');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    invoiceApi
      .get(id)
      .then((res) => {
        if (cancelled) return;
        const inv = res.data?.invoice;
        if (!inv) {
          setError('Invoice not found.');
          return;
        }
        setDocProps(mapInvoiceToDocProps(inv));
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.response?.data?.message || 'Could not load invoice. Please try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [id]);

  function handlePrint() {
    printRepFieldBill(paperSize);
  }

  return (
    <div className="rep-wiz-page">
      {/* Controls — hidden on print */}
      <div className="rep-wiz-header no-print">
        <div className="rep-wiz-header-row">
          <button className="rep-wiz-back" onClick={() => navigate(-1)}>
            <ChevronLeft /> Back
          </button>
          <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-1)' }}>Reprint Invoice</div>
          <span style={{ width: 24 }} />
        </div>
        <div className="rep-preview-paper-size-row" style={{ padding: '10px 16px 0' }}>
          <span className="rep-preview-paper-size-label">Paper size</span>
          <div className="rep-preview-paper-size-options">
            {PAPER_SIZES.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`rep-preview-paper-size-btn${paperSize === opt.value ? ' active' : ''}`}
                onClick={() => setPaperSize(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading && <div className="rep-list-empty">Loading invoice…</div>}
      {!loading && error && (
        <div className="rep-list-empty" style={{ color: '#ef4444' }}>{error}</div>
      )}

      {!loading && !error && docProps && (
        <>
          <div className="rep-inv-printable">
            <InvoiceDoc {...docProps} />
          </div>
          <div className="rep-wiz-footer no-print">
            <button
              className="rep-confirm-print-btn"
              onClick={handlePrint}
              style={{ flex: 1, justifyContent: 'center', background: '#1d4ed8', color: '#fff', borderColor: '#1d4ed8' }}
            >
              <PrintIcon /> Print
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function ChevronLeft() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function PrintIcon() { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>; }
