export const REP_BILL_PAPER_SIZES = [
  { value: '80mm', label: '80mm' },
  { value: '88mm', label: '88mm' },
  { value: 'a4', label: 'A4' },
];

function PrintIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="6 9 6 2 18 2 18 9" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" />
    </svg>
  );
}

export default function RepBillPreviewModal({
  open,
  onClose,
  onPrint,
  paperSize,
  onPaperSizeChange,
  title = 'Preview',
  children,
}) {
  if (!open) return null;

  return (
    <div
      className="no-print rep-preview-modal-backdrop"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="rep-preview-modal-content">
        <div className="rep-preview-modal-header">
          <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text-1)' }}>{title}</div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 20, lineHeight: 1 }}
          >
            ✕
          </button>
        </div>
        <div className="rep-preview-paper-size-row">
          <span className="rep-preview-paper-size-label">Paper size</span>
          <div className="rep-preview-paper-size-options">
            {REP_BILL_PAPER_SIZES.map((opt) => (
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
          <button type="button" className="rep-confirm-print-btn" onClick={onClose} style={{ flex: 1 }}>Cancel</button>
          <button
            type="button"
            className="rep-confirm-print-btn"
            onClick={onPrint}
            style={{ flex: 1, background: '#1d4ed8', color: '#fff', borderColor: '#1d4ed8' }}
          >
            <PrintIcon /> Print
          </button>
        </div>
      </div>
    </div>
  );
}
