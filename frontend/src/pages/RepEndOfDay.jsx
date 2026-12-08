import { useEffect, useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { resolveBrandingLogoSrc } from '../utils/brandingAssets';
import api from '../services/api';
import RepBottomNav from '../components/RepBottomNav';

const LK = 'Asia/Colombo';

function todayIso() {
  return new Date().toLocaleDateString('en-CA', { timeZone: LK }); // YYYY-MM-DD
}

function fmtDateDisplay(iso) {
  if (!iso) return '—';
  const d = new Date(iso + 'T00:00:00');
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
}

function fmtTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: LK });
}

function fmtMoney(n) {
  return 'Rs. ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function isToday(iso) {
  return iso === todayIso();
}

const STATUS_COLOR = {
  paid:      { bg: '#d1fae5', color: '#065f46', label: 'Paid' },
  partial:   { bg: '#fef3c7', color: '#92400e', label: 'Partial' },
  open:      { bg: '#fee2e2', color: '#991b1b', label: 'Unpaid' },
  cancelled: { bg: '#f1f5f9', color: '#64748b', label: 'Cancelled' },
};

const PRE_STATUS = {
  draft:     { bg: '#ede9fe', color: '#5b21b6', label: 'Draft' },
  open:      { bg: '#dbeafe', color: '#1e40af', label: 'Open' },
  submitted: { bg: '#d1fae5', color: '#065f46', label: 'Submitted' },
  completed: { bg: '#f1f5f9', color: '#64748b', label: 'Completed' },
  cancelled: { bg: '#fee2e2', color: '#991b1b', label: 'Cancelled' },
};

const RET_STATUS = {
  pending:  { bg: '#fef3c7', color: '#d97706', label: 'Pending' },
  approved: { bg: '#d1fae5', color: '#059669', label: 'Approved' },
  rejected: { bg: '#fee2e2', color: '#dc2626', label: 'Rejected' },
};

function Badge({ map, status }) {
  const s = map[status] || { bg: '#f1f5f9', color: '#64748b', label: status };
  return (
    <span style={{
      display: 'inline-block', padding: '2px 10px', borderRadius: 20,
      background: s.bg, color: s.color, fontSize: 11, fontWeight: 700,
    }}>{s.label}</span>
  );
}

function Section({ icon, title, count, children, accent = '#0f2744', defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ marginBottom: 14 }}>
      <button
        onClick={() => setOpen(v => !v)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: 'var(--bg-elevated)', border: '1px solid var(--border)',
          borderRadius: open ? '12px 12px 0 0' : 12, padding: '11px 14px',
          cursor: 'pointer', borderBottom: open ? '1px solid var(--border)' : undefined,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 16 }}>{icon}</span>
          <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-1)' }}>{title}</span>
          {count != null && (
            <span style={{
              background: accent, color: '#fff', borderRadius: 20,
              fontSize: 11, fontWeight: 800, padding: '1px 8px',
            }}>{count}</span>
          )}
        </div>
        <span style={{ fontSize: 12, color: 'var(--text-3)', fontWeight: 700 }}>{open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div style={{
          background: 'var(--bg-elevated)', border: '1px solid var(--border)',
          borderTop: 'none', borderRadius: '0 0 12px 12px', padding: '10px 14px',
        }}>
          {children}
        </div>
      )}
    </div>
  );
}

function MoneyRow({ label, value, color, bold, borderTop }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      padding: '8px 0', borderTop: borderTop ? '1px solid var(--border)' : undefined,
    }}>
      <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{label}</span>
      <span style={{ fontWeight: bold ? 800 : 600, color: color || 'var(--text-1)', fontSize: bold ? 15 : 13 }}>
        {value}
      </span>
    </div>
  );
}

function InvoiceCard({ inv }) {
  const s = STATUS_COLOR[inv.status] || STATUS_COLOR.open;
  const pType = inv.payment_type === 'cash' ? '💵 Cash'
    : inv.payment_type === 'cheque' ? '🏦 Cheque'
    : inv.payment_type === 'credit' ? '📋 Credit'
    : inv.payment_type;

  return (
    <div style={{
      border: '1px solid var(--border)', borderRadius: 10,
      padding: '11px 13px', marginBottom: 8,
      borderLeft: `4px solid ${s.color}`,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{inv.invoice_number}</div>
          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{inv.shop_name}</div>
          <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>{inv.route_name} · {pType}</div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 10 }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-1)' }}>{fmtMoney(inv.total_amount)}</div>
          <div style={{ marginTop: 4 }}><Badge map={STATUS_COLOR} status={inv.status} /></div>
        </div>
      </div>
      {(Number(inv.amount_paid) > 0 || Number(inv.balance_due) > 0) && (
        <div style={{ display: 'flex', gap: 12, marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--border)' }}>
          {Number(inv.amount_paid) > 0 && (
            <div style={{ fontSize: 11 }}>
              <span style={{ color: 'var(--text-3)' }}>Paid </span>
              <span style={{ fontWeight: 700, color: '#16a34a' }}>{fmtMoney(inv.amount_paid)}</span>
            </div>
          )}
          {Number(inv.balance_due) > 0 && (
            <div style={{ fontSize: 11 }}>
              <span style={{ color: 'var(--text-3)' }}>Balance </span>
              <span style={{ fontWeight: 700, color: '#dc2626' }}>{fmtMoney(inv.balance_due)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PreOrderCard({ po }) {
  const s = PRE_STATUS[po.status] || PRE_STATUS.draft;
  return (
    <div style={{
      border: '1px solid var(--border)', borderRadius: 10,
      padding: '11px 13px', marginBottom: 8,
      borderLeft: `4px solid ${s.color}`,
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{po.preorder_number}</div>
          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{po.shop_name}</div>
          <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>
            {po.item_count} item{Number(po.item_count) !== 1 ? 's' : ''} · {fmtTime(po.created_at)}
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 10 }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-1)' }}>{fmtMoney(po.order_total)}</div>
          <div style={{ marginTop: 4 }}><Badge map={PRE_STATUS} status={po.status} /></div>
        </div>
      </div>
    </div>
  );
}

export default function RepEndOfDay() {
  const { user } = useAuth();
  const { branding } = useBranding();
  const navigate = useNavigate();
  const location = useLocation();

  const [date,       setDate]       = useState(todayIso);
  const [data,       setData]       = useState(null);
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState('');
  const [view,       setView]       = useState(location.state?.view === 'dcr' ? 'dcr' : 'summary');
  const [dcrData,    setDcrData]    = useState(null);
  const [dcrLoading, setDcrLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError('');
    api.get('/rep/eod', { params: { date } })
      .then(r => setData(r.data))
      .catch(() => setError('Failed to load report'))
      .finally(() => setLoading(false));
  }, [date]);

  useEffect(() => {
    if (view !== 'dcr') { setDcrData(null); return; }
    setDcrLoading(true);
    setDcrData(null);
    api.get('/reports/field/dcr', { params: { date, format: 'json' } })
      .then(r => setDcrData(r.data?.report ?? null))
      .catch(() => setDcrData(null))
      .finally(() => setDcrLoading(false));
  }, [view, date]);

  const sum = data?.summary || {};
  const isCurrentDay = isToday(date);

  const kpis = [
    { label: 'Invoices',    value: sum.invoiceCount  ?? 0, color: '#059669' },
    { label: 'Receipts',    value: sum.receiptCount  ?? 0, color: '#0369a1' },
    { label: 'Pre-Orders',  value: sum.preOrderCount ?? 0, color: '#7c3aed' },
    { label: 'Returns',     value: sum.returnCount   ?? 0, color: '#f59e0b' },
    { label: 'Lost Calls',  value: sum.lostCallCount ?? 0, color: '#dc2626' },
  ];

  const hasActivity = sum.invoiceCount || sum.receiptCount || sum.lostCallCount || sum.returnCount || sum.preOrderCount;

  return (
    <div className={view === 'dcr' ? 'eod-dcr-active' : ''} style={{ minHeight: '100vh', background: 'var(--bg-base)', paddingBottom: 84 }}>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .rep-bottom-nav { display: none !important; }
          body { background: #fff; margin: 0; }
          @page { size: A4; margin: 8mm 10mm; }
          /* summary view → show EOD doc */
          .eod-print-doc { display: block !important; }
          /* dcr view → hide EOD doc, show DCR doc */
          .eod-dcr-active .eod-print-doc { display: none !important; }
          .eod-dcr-active .dcr-rep-print { display: block !important; }
        }
        .eod-print-doc { display: none; font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #1e293b; }
        /* ─── DCR Office Print Template ─── */
        .dcr-rep-print { display:none; font-family:'Arial',sans-serif; font-size:9pt; color:#1a1a2e; background:#fff; }
        /* Outer frame */
        .dcr-doc { border:2px solid #0f2744; }
        /* Header */
        .dcr-doc-head { background:#0f2744; padding:10px 16px 9px; display:flex; justify-content:space-between; align-items:flex-start; }
        .dcr-doc-co-name { margin:0 0 2px; font-size:15pt; font-weight:900; color:#fff; letter-spacing:-0.3px; }
        .dcr-doc-co-sub  { margin:0; font-size:7pt; color:rgba(255,255,255,0.45); letter-spacing:1.5px; text-transform:uppercase; }
        .dcr-doc-title-blk { text-align:right; }
        .dcr-doc-title-main { margin:0 0 3px; font-size:12pt; font-weight:900; color:#f5a623; text-transform:uppercase; letter-spacing:0.8px; }
        .dcr-doc-title-ref  { margin:0; font-size:7.5pt; color:rgba(255,255,255,0.5); }
        /* Gold accent bar */
        .dcr-doc-accent { height:4px; background:linear-gradient(90deg,#f5a623 0%,#fcd34d 55%,#0f2744 100%); }
        /* Info bar */
        .dcr-doc-info { display:grid; grid-template-columns:repeat(4,1fr); background:#f1f5f9; padding:6px 16px; border-bottom:1px solid #cbd5e1; gap:4px; }
        .dcr-doc-info-lbl { font-size:6pt; font-weight:800; letter-spacing:1px; text-transform:uppercase; color:#64748b; display:block; margin-bottom:1px; }
        .dcr-doc-info-val { font-size:9pt; font-weight:800; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        /* KPI strip */
        .dcr-doc-kpis { display:grid; grid-template-columns:repeat(4,1fr); border-bottom:2px solid #0f2744; }
        .dcr-doc-kpi { padding:7px 10px; text-align:center; border-right:1px solid #e2e8f0; }
        .dcr-doc-kpi:last-child { border-right:none; }
        .dcr-doc-kpi-lbl { font-size:6.5pt; font-weight:700; letter-spacing:0.8px; text-transform:uppercase; color:#64748b; margin-bottom:3px; }
        .dcr-doc-kpi-val { font-size:10pt; font-weight:900; margin-bottom:1px; }
        .dcr-doc-kpi-sub { font-size:7pt; color:#94a3b8; }
        /* Section header */
        .dcr-doc-sec { background:#0f2744; color:#fff; padding:4px 10px; font-size:7pt; font-weight:800; letter-spacing:1.5px; text-transform:uppercase; display:flex; justify-content:space-between; align-items:center; margin-top:10px; }
        .dcr-doc-sec:first-of-type { margin-top:0; }
        .dcr-doc-sec em { font-style:normal; font-size:7pt; color:rgba(255,255,255,0.55); font-weight:600; letter-spacing:0; }
        /* Table */
        .dcr-doc-t { width:100%; border-collapse:collapse; font-size:8.5pt; border:1px solid #cbd5e1; border-top:none; }
        .dcr-doc-t th { background:#e8edf4; color:#0f172a; padding:4px 7px; font-size:6.5pt; font-weight:800; letter-spacing:0.7px; text-transform:uppercase; text-align:left; border-right:1px solid #cbd5e1; }
        .dcr-doc-t th:last-child { border-right:none; }
        .dcr-doc-t th.r { text-align:right; }
        .dcr-doc-t td { padding:4px 7px; border-bottom:1px solid #f0f4f8; border-right:1px solid #f0f4f8; color:#334155; vertical-align:middle; }
        .dcr-doc-t td:last-child { border-right:none; }
        .dcr-doc-t td.r { text-align:right; }
        .dcr-doc-t td.b { font-weight:700; color:#0f172a; }
        .dcr-doc-t td.m { font-family:'Courier New',monospace; font-size:8pt; }
        .dcr-doc-t td.dim { color:#94a3b8; font-size:8pt; }
        .dcr-doc-t tbody tr:nth-child(even) td { background:#f8fafc; }
        .dcr-doc-t tfoot td { background:#0f2744 !important; color:#fff; font-weight:800; font-size:9pt; padding:6px 8px; border-top:none; border-right:1px solid rgba(255,255,255,0.12); }
        .dcr-doc-t tfoot td:last-child { border-right:none; }
        .dcr-doc-t tfoot td.r { text-align:right; }
        /* Badge */
        .dcr-doc-badge { display:inline-block; padding:1px 6px; border-radius:2px; font-size:7.5pt; font-weight:700; border:1px solid rgba(0,0,0,0.08); }
        /* Summary totals — 4-col table row */
        .dcr-doc-summary-wrap { display:grid; grid-template-columns:repeat(4,1fr); gap:0; margin-top:10px; border:1px solid #cbd5e1; }
        .dcr-doc-summary-col { border-right:1px solid #cbd5e1; }
        .dcr-doc-summary-col:last-child { border-right:none; }
        .dcr-doc-summary-hdr { background:#0f2744; color:#f5a623; padding:4px 8px; font-size:6.5pt; font-weight:800; letter-spacing:0.8px; text-transform:uppercase; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .dcr-doc-summary-row { display:flex; justify-content:space-between; align-items:center; padding:5px 8px; font-size:8pt; }
        .dcr-doc-summary-row:last-child { background:#f8fafc; font-weight:800; font-size:9pt; color:#0f2744; border-top:1px solid #cbd5e1; }
        /* Body */
        .dcr-doc-body { padding:10px 16px 14px; }
        /* Signature block */
        .dcr-doc-sig { display:grid; grid-template-columns:repeat(3,1fr); gap:28px; margin-top:22px; padding-top:14px; border-top:2px solid #0f2744; }
        .dcr-doc-sig-lbl { font-size:6.5pt; font-weight:800; letter-spacing:1px; text-transform:uppercase; color:#64748b; margin-bottom:22px; }
        .dcr-doc-sig-line { border-bottom:1px solid #0f2744; height:1px; margin-bottom:4px; }
        .dcr-doc-sig-name { font-size:8pt; color:#334155; }
        /* Footer bar */
        .dcr-doc-foot { background:#f1f5f9; border-top:1px solid #cbd5e1; padding:5px 20px; display:flex; justify-content:space-between; align-items:center; font-size:7.5pt; color:#64748b; margin-top:0; }
        .dcr-doc-foot strong { color:#0f2744; }
        .eod-doc-header { background: linear-gradient(135deg,#0f2744 0%,#1a3a6b 60%,#1e4d8c 100%); padding: 20px 24px 18px; display: flex; justify-content: space-between; align-items: flex-start; }
        .eod-doc-brand { color: #fff; }
        .eod-doc-brand-name { font-size: 20px; font-weight: 800; letter-spacing: -0.5px; }
        .eod-doc-brand-sub { font-size: 10px; color: rgba(255,255,255,0.55); margin-top: 2px; letter-spacing: 1.5px; text-transform: uppercase; }
        .eod-doc-title { text-align: right; color: #fff; }
        .eod-doc-title-label { font-size: 15px; font-weight: 800; color: #f5a623; text-transform: uppercase; letter-spacing: 0.5px; }
        .eod-doc-title-sub { font-size: 11px; color: rgba(255,255,255,0.75); margin-top: 4px; }
        .eod-doc-divider { height: 4px; background: linear-gradient(90deg,#f5a623,#fbbf24,transparent); }
        .eod-doc-meta { display: flex; justify-content: space-between; padding: 12px 24px; background: #f8fafc; border-bottom: 1px solid #e2e8f0; font-size: 11px; }
        .eod-doc-meta-item { }
        .eod-doc-meta-label { font-size: 8px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #94a3b8; margin-bottom: 2px; }
        .eod-doc-meta-val { font-weight: 700; color: #0f172a; font-size: 12px; }
        .eod-doc-body { padding: 0 24px 24px; }
        .eod-doc-section { margin-top: 18px; }
        .eod-doc-section-title { font-size: 9px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: #94a3b8; margin-bottom: 6px; padding-bottom: 4px; border-bottom: 2px solid #0f2744; }
        .eod-doc-kpi-grid { display: grid; grid-template-columns: repeat(5,1fr); gap: 8px; margin-bottom: 2px; }
        .eod-doc-kpi { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 6px; text-align: center; }
        .eod-doc-kpi-val { font-size: 22px; font-weight: 900; color: #0f2744; }
        .eod-doc-kpi-label { font-size: 8px; color: #64748b; margin-top: 2px; text-transform: uppercase; letter-spacing: 0.5px; }
        .eod-doc-table { width: 100%; border-collapse: collapse; margin-top: 0; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden; }
        .eod-doc-table thead tr { background: #0f2744; }
        .eod-doc-table thead th { padding: 7px 8px; font-size: 8px; font-weight: 700; letter-spacing: 0.8px; text-transform: uppercase; color: rgba(255,255,255,0.85); text-align: left; border: none; }
        .eod-doc-table thead th.r { text-align: right; }
        .eod-doc-table tbody tr { border-bottom: 1px solid #f1f5f9; }
        .eod-doc-table tbody tr:nth-child(even) { background: #f8fafc; }
        .eod-doc-table tbody tr:last-child { border-bottom: none; }
        .eod-doc-table tbody td { padding: 6px 8px; font-size: 10px; color: #334155; border: none; }
        .eod-doc-table tbody td.r { text-align: right; }
        .eod-doc-table tbody td.bold { font-weight: 700; color: #0f172a; }
        .eod-doc-table tfoot tr { background: #f8fafc; border-top: 2px solid #e2e8f0; }
        .eod-doc-table tfoot td { padding: 6px 8px; font-size: 10px; font-weight: 700; color: #0f172a; }
        .eod-doc-table tfoot td.r { text-align: right; }
        .eod-doc-summary-table { width: 100%; border-collapse: collapse; }
        .eod-doc-summary-table tr { border-bottom: 1px solid #f1f5f9; }
        .eod-doc-summary-table td { padding: 5px 0; font-size: 11px; }
        .eod-doc-summary-table td.val { text-align: right; font-weight: 700; }
        .eod-doc-summary-table tr.total td { border-top: 2px solid #0f2744; padding-top: 8px; font-weight: 800; font-size: 13px; color: #0f2744; }
        .eod-badge { display: inline-block; padding: 1px 7px; border-radius: 12px; font-size: 9px; font-weight: 700; }
        .eod-doc-footer { margin-top: 24px; padding-top: 10px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; font-size: 9px; color: #94a3b8; }
        .eod-date-btn { background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.2); color: #fff; border-radius: 8px; padding: 6px 12px; font-size: 12px; cursor: pointer; display: flex; align-items: center; gap: 6px; }
        .eod-date-btn:hover { background: rgba(255,255,255,0.2); }
        .eod-date-input { background: rgba(255,255,255,0.12); border: 1px solid rgba(255,255,255,0.25); color: #fff; border-radius: 8px; padding: 6px 10px; font-size: 13px; cursor: pointer; outline: none; }
        .eod-date-input::-webkit-calendar-picker-indicator { filter: invert(1); }
      `}</style>

      {/* ── Header ── */}
      <div className="no-print" style={{
        background: 'linear-gradient(135deg, #0f2744 0%, #1e4d8c 100%)',
        padding: '18px 18px 16px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <button onClick={() => navigate('/rep/dashboard')}
            style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff', borderRadius: 8, padding: '6px 12px', fontSize: 12, cursor: 'pointer' }}>
            ← Dashboard
          </button>
          <button onClick={() => window.print()}
            style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff', borderRadius: 8, padding: '6px 12px', fontSize: 12, cursor: 'pointer' }}>
            🖨 Print
          </button>
        </div>

        <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', marginBottom: 4 }}>
          End of Day Report
        </div>
        <div style={{ color: '#fff', fontSize: 19, fontWeight: 800, marginBottom: 10 }}>
          {isCurrentDay ? 'Today' : 'History'} · Daily Summary
        </div>

        {/* Date selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)' }}>📅</div>
          <input
            type="date"
            className="eod-date-input"
            value={date}
            max={todayIso()}
            onChange={e => e.target.value && setDate(e.target.value)}
          />
          {!isCurrentDay && (
            <button className="eod-date-btn" onClick={() => setDate(todayIso())}>
              Today
            </button>
          )}
          <div style={{ flex: 1, fontSize: 12, color: 'rgba(255,255,255,0.65)', textAlign: 'right' }}>
            {fmtDateDisplay(date)}
          </div>
        </div>

        {/* View toggle */}
        <div style={{ display: 'flex', marginTop: 10, background: 'rgba(255,255,255,0.12)', borderRadius: 8, padding: 3, gap: 3 }}>
          {[
            { id: 'summary', label: 'EOD Summary' },
            { id: 'dcr',     label: 'Daily Call Report' },
          ].map(v => (
            <button key={v.id} onClick={() => setView(v.id)} style={{
              flex: 1, padding: '7px 0', borderRadius: 6, border: 'none',
              fontWeight: 700, fontSize: 12, cursor: 'pointer',
              background: view === v.id ? '#fff' : 'transparent',
              color: view === v.id ? '#0f2744' : 'rgba(255,255,255,0.65)',
              transition: 'all 0.15s',
            }}>{v.label}</button>
          ))}
        </div>
        <Link
          to="/rep/monthly-summary"
          className="no-print"
          style={{
            display: 'block', marginTop: 8, textAlign: 'center', padding: '8px 12px',
            borderRadius: 8, background: 'rgba(124,58,237,0.35)', color: '#fff',
            fontSize: 12, fontWeight: 700, textDecoration: 'none',
          }}
        >
          Monthly Full Summary — Sales · Collection · Outstanding · Shortages →
        </Link>
      </div>

      {/* ── PRINT DOCUMENT (hidden on screen, shown on print) ── */}
      {data && (
        <div className="eod-print-doc">

          {/* Header */}
          <div className="eod-doc-header">
            <div className="eod-doc-brand">
              <img src={resolveBrandingLogoSrc(branding)} alt={branding.displayName} style={{ height: 36, width: 'auto', objectFit: 'contain' }} />
            </div>
            <div className="eod-doc-title">
              <div className="eod-doc-title-label">Daily Call Report</div>
              <div className="eod-doc-title-sub">{fmtDateDisplay(date)}</div>
            </div>
          </div>
          <div className="eod-doc-divider" />

          {/* Meta */}
          <div className="eod-doc-meta">
            <div className="eod-doc-meta-item">
              <div className="eod-doc-meta-label">Sales Representative</div>
              <div className="eod-doc-meta-val">{user?.full_name || user?.username || '—'}</div>
            </div>
            <div className="eod-doc-meta-item">
              <div className="eod-doc-meta-label">Report Date</div>
              <div className="eod-doc-meta-val">{fmtDateDisplay(date)}</div>
            </div>
            <div className="eod-doc-meta-item" style={{ textAlign: 'right' }}>
              <div className="eod-doc-meta-label">Generated At</div>
              <div className="eod-doc-meta-val">{new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true })}</div>
            </div>
          </div>

          <div className="eod-doc-body">

            {/* KPI Summary */}
            <div className="eod-doc-section">
              <div className="eod-doc-section-title">Activity Summary</div>
              <div className="eod-doc-kpi-grid">
                {[
                  { label: 'Invoices',   val: sum.invoiceCount  ?? 0 },
                  { label: 'Receipts',   val: sum.receiptCount  ?? 0 },
                  { label: 'Pre-Orders', val: sum.preOrderCount ?? 0 },
                  { label: 'Returns',    val: sum.returnCount   ?? 0 },
                  { label: 'Lost Calls', val: sum.lostCallCount ?? 0 },
                ].map(k => (
                  <div key={k.label} className="eod-doc-kpi">
                    <div className="eod-doc-kpi-val">{k.val}</div>
                    <div className="eod-doc-kpi-label">{k.label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Collections */}
            <div className="eod-doc-section">
              <div className="eod-doc-section-title">Collections Summary</div>
              <table className="eod-doc-summary-table">
                <tbody>
                  <tr>
                    <td>Total Invoiced (Gross)</td>
                    <td className="val">{fmtMoney(sum.totalInvoiced)}</td>
                  </tr>
                  <tr>
                    <td>Cash Collected</td>
                    <td className="val" style={{ color: '#16a34a' }}>{fmtMoney(sum.cashTotal)}</td>
                  </tr>
                  <tr>
                    <td>Cheque Collected</td>
                    <td className="val" style={{ color: '#7c3aed' }}>{fmtMoney(sum.chequeTotal)}</td>
                  </tr>
                  {Number(sum.receiptTotal) > 0 && (
                    <tr>
                      <td>Receipts Applied (old invoices)</td>
                      <td className="val" style={{ color: '#0369a1' }}>{fmtMoney(sum.receiptTotal)}</td>
                    </tr>
                  )}
                  {Number(sum.creditTotal) > 0 && (
                    <tr>
                      <td>Credit — On Account (unpaid)</td>
                      <td className="val" style={{ color: '#dc2626' }}>{fmtMoney(sum.creditTotal)}</td>
                    </tr>
                  )}
                  <tr className="total">
                    <td>Total Collected</td>
                    <td className="val">{fmtMoney(sum.totalCollected)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Invoices Table */}
            {(data.invoices || []).length > 0 && (
              <div className="eod-doc-section">
                <div className="eod-doc-section-title">Invoices ({data.invoices.length})</div>
                <table className="eod-doc-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Invoice No.</th>
                      <th>Shop</th>
                      <th>Payment</th>
                      <th className="r">Total</th>
                      <th className="r">Paid</th>
                      <th className="r">Balance</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.invoices.map((inv, i) => {
                      const sc = { paid: '#d1fae5', partial: '#fef3c7', open: '#fee2e2', cancelled: '#f1f5f9' };
                      const tc = { paid: '#065f46', partial: '#92400e', open: '#991b1b', cancelled: '#64748b' };
                      return (
                        <tr key={inv.id}>
                          <td>{i + 1}</td>
                          <td className="bold">{inv.invoice_number}</td>
                          <td>{inv.shop_name}</td>
                          <td style={{ textTransform: 'capitalize' }}>{inv.payment_type}</td>
                          <td className="r">{fmtMoney(inv.total_amount)}</td>
                          <td className="r" style={{ color: '#16a34a' }}>{fmtMoney(inv.amount_paid)}</td>
                          <td className="r" style={{ color: Number(inv.balance_due) > 0 ? '#dc2626' : '#16a34a' }}>{fmtMoney(inv.balance_due)}</td>
                          <td>
                            <span className="eod-badge" style={{ background: sc[inv.status] || '#f1f5f9', color: tc[inv.status] || '#64748b' }}>
                              {inv.status === 'open' ? 'Unpaid' : inv.status.charAt(0).toUpperCase() + inv.status.slice(1)}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={4} style={{ fontWeight: 700 }}>Total</td>
                      <td className="r">{fmtMoney(sum.totalInvoiced)}</td>
                      <td className="r" style={{ color: '#16a34a' }}>{fmtMoney(sum.totalCollected)}</td>
                      <td className="r" style={{ color: '#dc2626' }}>{fmtMoney(sum.creditTotal)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {/* Receipts Table */}
            {(data.receipts || []).length > 0 && (
              <div className="eod-doc-section">
                <div className="eod-doc-section-title">Receipts — Settlement Only ({data.receipts.length})</div>
                <table className="eod-doc-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Receipt No.</th>
                      <th>Shop / Customer</th>
                      <th className="r">Cash</th>
                      <th className="r">Cheque</th>
                      <th className="r">Return</th>
                      <th className="r">Applied</th>
                      <th className="r">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.receipts.map((r, i) => (
                      <tr key={r.id}>
                        <td>{i + 1}</td>
                        <td className="bold">{r.receipt_number}</td>
                        <td>{r.shop_name}</td>
                        <td className="r">{Number(r.cash_amount) > 0 ? fmtMoney(r.cash_amount) : '—'}</td>
                        <td className="r">{Number(r.cheque_amount) > 0 ? fmtMoney(r.cheque_amount) : '—'}</td>
                        <td className="r">{Number(r.return_amount) > 0 ? fmtMoney(r.return_amount) : '—'}</td>
                        <td className="r bold" style={{ color: '#0369a1' }}>{fmtMoney(r.total_applied)}</td>
                        <td className="r" style={{ color: '#dc2626' }}>{Number(r.change_amount) > 0.01 ? fmtMoney(r.change_amount) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={6} style={{ fontWeight: 700 }}>Total Applied</td>
                      <td className="r">{fmtMoney(sum.receiptTotal)}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}

            {/* Returns Table */}
            {(data.returns || []).length > 0 && (
              <div className="eod-doc-section">
                <div className="eod-doc-section-title">Returns ({data.returns.length})</div>
                <table className="eod-doc-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Return No.</th>
                      <th>Shop</th>
                      <th>Time</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.returns.map((r, i) => {
                      const rc = { pending: ['#fef3c7','#d97706'], approved: ['#d1fae5','#059669'], rejected: ['#fee2e2','#dc2626'] };
                      const [bg, col] = rc[r.status] || ['#f1f5f9','#64748b'];
                      return (
                        <tr key={r.id}>
                          <td>{i + 1}</td>
                          <td className="bold">{r.return_number || `RTN-${r.id}`}</td>
                          <td>{r.shop_name || r.customer_name || '—'}</td>
                          <td>{fmtTime(r.created_at)}</td>
                          <td><span className="eod-badge" style={{ background: bg, color: col }}>{r.status}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pre-Orders Table */}
            {(data.preOrders || []).length > 0 && (
              <div className="eod-doc-section">
                <div className="eod-doc-section-title">Pre-Orders ({data.preOrders.length})</div>
                <table className="eod-doc-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Pre-Order No.</th>
                      <th>Shop</th>
                      <th className="r">Items</th>
                      <th className="r">Order Value</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.preOrders.map((po, i) => (
                      <tr key={po.id}>
                        <td>{i + 1}</td>
                        <td className="bold">{po.preorder_number}</td>
                        <td>{po.shop_name}</td>
                        <td className="r">{po.item_count}</td>
                        <td className="r">{fmtMoney(po.order_total)}</td>
                        <td><span className="eod-badge" style={{ background: '#ede9fe', color: '#5b21b6' }}>{po.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Lost Calls */}
            {(data.lostCalls || []).length > 0 && (
              <div className="eod-doc-section">
                <div className="eod-doc-section-title">Lost Calls ({data.lostCalls.length})</div>
                <table className="eod-doc-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Shop</th>
                      <th>Time</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.lostCalls.map((lc, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td className="bold">{lc.shop_name || '—'}</td>
                        <td>{fmtTime(lc.created_at)}</td>
                        <td style={{ color: '#64748b' }}>{lc.details?.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Footer */}
            <div className="eod-doc-footer">
              <span>{branding.shortName}</span>
              <span>Printed: {new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })} · This is a computer-generated report</span>
            </div>

          </div>
        </div>
      )}

      {/* ── DCR PRINT DOCUMENT (shown on print only when view==='dcr') ── */}
      {dcrData && (() => {
        const {
          invoices: invs = [], receipts: rcpts = [], returns: rets = [],
          lostCalls: lcs = [], cheques: chqs = [], receiptCheques: rchqs = [],
          summary: ds = {}, repName, routeName,
        } = dcrData;
        const allCheques = [...chqs, ...rchqs.map(c => ({ ...c, invoice_number: c.receipt_number || '' }))];
        const callRows = [
          ...invs.map(i => ({
            type: 'invoice', time: i.created_at, shopName: i.shop_name, ref: i.invoice_number,
            value: Number(i.total_amount),
            cash:   i.payment_type === 'cash' ? Number(i.amount_paid) : 0,
            cheque: (i.payment_type === 'cheque' || i.payment_type === 'partial')
              ? (chqs.find(c => c.invoice_number === i.invoice_number)?.face_amount || 0) : 0,
            status: i.payment_type === 'cash' ? 'Cash' : i.payment_type === 'credit' ? 'Credit' : i.payment_type === 'cheque' ? 'Cheque' : 'Partial',
          })),
          ...rcpts.map(r => ({ type: 'receipt', time: r.created_at, shopName: r.shop_name, ref: r.receipt_number, value: 0, cash: Number(r.cash_amount), cheque: Number(r.cheque_amount), status: 'Payment' })),
          ...rets.filter((r, i, a) => a.findIndex(x => x.return_id === r.return_id) === i)
            .map(r => ({ type: 'return', time: r.created_at, shopName: r.shop_name, ref: r.return_number || '', value: 0, cash: 0, cheque: 0, status: 'Return' })),
          ...lcs.map(lc => ({ type: 'lostcall', time: lc.created_at, shopName: lc.shop_name || '—', ref: '', value: 0, cash: 0, cheque: 0, status: 'Miscall' })),
        ].sort((a, b) => new Date(a.time) - new Date(b.time));
        const BADGE = {
          Cash: '#d1fae5', Credit: '#fee2e2', Cheque: '#ede9fe',
          Partial: '#fef3c7', Payment: '#dbeafe', Return: '#fef9c3', Miscall: '#fee2e2',
        };
        const printedAt = new Date().toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit', hour12:true });
        const printTime = new Date().toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit', hour12:true });
        const repDisplay = repName || user?.full_name || user?.username || '—';
        const docRef = `DCR-${date.replace(/-/g,'')}-${(repDisplay.replace(/\s+/g,'').slice(0,4)).toUpperCase()}`;
        return (
          <div className="dcr-rep-print">
            <div className="dcr-doc">

              {/* ── Letterhead header ── */}
              <div className="dcr-doc-head">
                <div>
                  <p className="dcr-doc-co-name">{branding.legalName}</p>
                  <p className="dcr-doc-co-sub">{branding.shortName} &nbsp;·&nbsp; {branding.tagline || branding.displayName}</p>
                </div>
                <div className="dcr-doc-title-blk">
                  <p className="dcr-doc-title-main">Daily Collection Report</p>
                  <p className="dcr-doc-title-ref">Document Ref: {docRef}</p>
                </div>
              </div>
              <div className="dcr-doc-accent" />

              {/* ── Info bar ── */}
              <div className="dcr-doc-info">
                <div><span className="dcr-doc-info-lbl">Sales Representative</span><span className="dcr-doc-info-val">{repDisplay}</span></div>
                <div><span className="dcr-doc-info-lbl">Route / Territory</span><span className="dcr-doc-info-val">{routeName || '—'}</span></div>
                <div><span className="dcr-doc-info-lbl">Report Date</span><span className="dcr-doc-info-val">{fmtDateDisplay(date)}</span></div>
                <div><span className="dcr-doc-info-lbl">Generated At</span><span className="dcr-doc-info-val">{printTime}</span></div>
              </div>

              {/* ── KPI summary strip ── */}
              <div className="dcr-doc-kpis">
                <div className="dcr-doc-kpi">
                  <div className="dcr-doc-kpi-lbl">Total Calls</div>
                  <div className="dcr-doc-kpi-val" style={{color:'#0f2744'}}>{callRows.length}</div>
                  <div className="dcr-doc-kpi-sub">entries</div>
                </div>
                <div className="dcr-doc-kpi">
                  <div className="dcr-doc-kpi-lbl">Total Sales</div>
                  <div className="dcr-doc-kpi-val" style={{color:'#0f2744'}}>{fmtMoney(ds.totalSale)}</div>
                  <div className="dcr-doc-kpi-sub">invoiced</div>
                </div>
                <div className="dcr-doc-kpi">
                  <div className="dcr-doc-kpi-lbl">Cash Collected</div>
                  <div className="dcr-doc-kpi-val" style={{color:'#16a34a'}}>{fmtMoney(ds.totalCash)}</div>
                  <div className="dcr-doc-kpi-sub">today</div>
                </div>
                <div className="dcr-doc-kpi">
                  <div className="dcr-doc-kpi-lbl">Cheques</div>
                  <div className="dcr-doc-kpi-val" style={{color:'#7c3aed'}}>{fmtMoney(ds.totalCheque)}</div>
                  <div className="dcr-doc-kpi-sub">collected</div>
                </div>
              </div>

              {/* ── Body ── */}
              <div className="dcr-doc-body">

                {/* Summary breakdown */}
                <div className="dcr-doc-summary-wrap">
                  {[
                    { lbl: 'Cash Sales',     val: ds.totalInvCash,       note: 'invoices' },
                    { lbl: 'Cheque Sales',   val: ds.totalInvCheque,     note: 'invoices' },
                    { lbl: 'Credit (O/S)',   val: ds.totalCredit,        note: 'unpaid' },
                    { lbl: 'Receipts',       val: Number(ds.totalReceiptCash||0) + Number(ds.totalReceiptCheque||0), note: 'settlement' },
                  ].map(s => (
                    <div key={s.lbl} className="dcr-doc-summary-col">
                      <div className="dcr-doc-summary-hdr">{s.lbl}</div>
                      <div className="dcr-doc-summary-row"><span style={{color:'#94a3b8',fontSize:'7pt'}}>{s.note}</span><span style={{fontWeight:800}}>{fmtMoney(s.val)}</span></div>
                    </div>
                  ))}
                </div>

                {/* ── Call Sheet ── */}
                <div className="dcr-doc-sec" style={{marginTop:14}}>
                  Daily Call Sheet
                  <em>{callRows.length} entries &nbsp;·&nbsp; {fmtDateDisplay(date)}</em>
                </div>
                <table className="dcr-doc-t">
                  <thead>
                    <tr>
                      <th style={{width:24}}>#</th>
                      <th style={{width:54}}>Time</th>
                      <th>Shop / Customer</th>
                      <th style={{width:62}}>Type</th>
                      <th style={{width:90}}>Invoice / Ref</th>
                      <th className="r" style={{width:78}}>Bill Value</th>
                      <th className="r" style={{width:78}}>Cash</th>
                      <th className="r" style={{width:78}}>Cheque</th>
                    </tr>
                  </thead>
                  <tbody>
                    {callRows.length === 0 ? (
                      <tr><td colSpan={8} style={{textAlign:'center',color:'#94a3b8',padding:'12px 0'}}>No activity recorded for this date</td></tr>
                    ) : callRows.map((r, i) => {
                      const BC = {
                        Cash:    {bg:'#dcfce7',color:'#166534'}, Credit:  {bg:'#fee2e2',color:'#991b1b'},
                        Cheque:  {bg:'#ede9fe',color:'#5b21b6'}, Partial: {bg:'#fef3c7',color:'#92400e'},
                        Payment: {bg:'#dbeafe',color:'#1e40af'}, Return:  {bg:'#fef9c3',color:'#92400e'},
                        Miscall: {bg:'#fee2e2',color:'#991b1b'},
                      }[r.status] || {bg:'#f1f5f9',color:'#64748b'};
                      return (
                        <tr key={i}>
                          <td className="dim">{i+1}</td>
                          <td>{fmtTime(r.time)}</td>
                          <td className="b">{r.shopName}</td>
                          <td><span className="dcr-doc-badge" style={{background:BC.bg,color:BC.color}}>{r.status}</span></td>
                          <td className="m">{r.ref || '—'}</td>
                          <td className="r">{r.value > 0 ? fmtMoney(r.value) : <span style={{color:'#cbd5e1'}}>—</span>}</td>
                          <td className="r" style={{color:r.cash>0?'#16a34a':undefined}}>{r.cash>0 ? fmtMoney(r.cash) : <span style={{color:'#cbd5e1'}}>—</span>}</td>
                          <td className="r" style={{color:r.cheque>0?'#7c3aed':undefined}}>{r.cheque>0 ? fmtMoney(r.cheque) : <span style={{color:'#cbd5e1'}}>—</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  {callRows.length > 0 && (
                    <tfoot>
                      <tr>
                        <td colSpan={5} className="r" style={{letterSpacing:'1px',fontSize:'7.5pt'}}>TOTAL</td>
                        <td className="r">{fmtMoney(ds.totalSale)}</td>
                        <td className="r">{fmtMoney(ds.totalCash)}</td>
                        <td className="r">{fmtMoney(ds.totalCheque)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>

                {/* ── Cheques ── */}
                {allCheques.length > 0 && (
                  <>
                    <div className="dcr-doc-sec">
                      Cheque Details
                      <em>{allCheques.length} cheque{allCheques.length!==1?'s':''} &nbsp;·&nbsp; Total: {fmtMoney(allCheques.reduce((s,c)=>s+Number(c.face_amount),0))}</em>
                    </div>
                    <table className="dcr-doc-t">
                      <thead><tr><th>#</th><th>Shop / Customer</th><th>Cheque No.</th><th>Bank</th><th>Cheque Date</th><th>Invoice Ref</th><th className="r">Amount</th></tr></thead>
                      <tbody>
                        {allCheques.map((c, i) => (
                          <tr key={i}>
                            <td className="dim">{i+1}</td>
                            <td className="b">{c.shop_name}</td>
                            <td className="m">{c.cheque_number}</td>
                            <td>{c.bank || '—'}</td>
                            <td>{c.cheque_date ? String(c.cheque_date).slice(0,10) : '—'}</td>
                            <td className="m">{c.invoice_number || '—'}</td>
                            <td className="r" style={{color:'#7c3aed',fontWeight:700}}>{fmtMoney(c.face_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={6} className="r" style={{letterSpacing:'1px',fontSize:'7.5pt'}}>TOTAL CHEQUES</td>
                          <td className="r">{fmtMoney(allCheques.reduce((s,c)=>s+Number(c.face_amount),0))}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </>
                )}

                {/* ── Lost Calls ── */}
                {lcs.length > 0 && (
                  <>
                    <div className="dcr-doc-sec">
                      Lost Calls / Miscalls
                      <em>{lcs.length} record{lcs.length!==1?'s':''}</em>
                    </div>
                    <table className="dcr-doc-t">
                      <thead><tr><th>#</th><th>Shop / Customer</th><th>Time</th><th>Notes / Reason</th></tr></thead>
                      <tbody>
                        {lcs.map((lc, i) => (
                          <tr key={i}>
                            <td className="dim">{i+1}</td>
                            <td className="b">{lc.shop_name || '—'}</td>
                            <td>{fmtTime(lc.created_at)}</td>
                            <td style={{color:'#64748b'}}>{lc.details?.notes || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </>
                )}

                {/* ── Signature block ── */}
                <div className="dcr-doc-sig">
                  <div>
                    <div className="dcr-doc-sig-lbl">Sales Representative</div>
                    <div className="dcr-doc-sig-line" />
                    <div className="dcr-doc-sig-name">{repDisplay}</div>
                  </div>
                  <div>
                    <div className="dcr-doc-sig-lbl">Supervisor / Manager</div>
                    <div className="dcr-doc-sig-line" />
                    <div className="dcr-doc-sig-name">&nbsp;</div>
                  </div>
                  <div>
                    <div className="dcr-doc-sig-lbl">Verified Date</div>
                    <div className="dcr-doc-sig-line" />
                    <div className="dcr-doc-sig-name">&nbsp;</div>
                  </div>
                </div>

              </div>{/* end body */}

              {/* ── Footer bar ── */}
              <div className="dcr-doc-foot">
                <span><strong>{branding.shortName}</strong> &nbsp;·&nbsp; Daily Collection Report</span>
                <span>Printed: {printedAt} &nbsp;·&nbsp; This is a computer-generated document</span>
              </div>

            </div>{/* end dcr-doc */}
          </div>
        );
      })()}

      <div className="no-print" style={{ padding: '14px 14px 0' }}>

        {view === 'summary' && loading && (
          <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
            <div className="spinner" style={{ margin: '0 auto 12px' }} />
            Loading report…
          </div>
        )}

        {view === 'summary' && !loading && error && (
          <div style={{ textAlign: 'center', padding: 40, color: '#dc2626' }}>{error}</div>
        )}

        {view === 'summary' && !loading && data && (
          <>
            {/* ── KPI strip ── */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, marginBottom: 14 }}>
              {kpis.map(k => (
                <div key={k.label} style={{
                  background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                  borderRadius: 10, padding: '10px 6px', textAlign: 'center',
                }}>
                  <div style={{ fontSize: 20, fontWeight: 900, color: k.color }}>{k.value}</div>
                  <div style={{ fontSize: 9, color: 'var(--text-3)', marginTop: 3, whiteSpace: 'pre-line', lineHeight: 1.3 }}>{k.label}</div>
                </div>
              ))}
            </div>

            {/* ── Collections ── */}
            <Section icon="💰" title="Collections" accent="#059669" defaultOpen>
              <MoneyRow label="Total Invoiced"        value={fmtMoney(sum.totalInvoiced)}  color="#0f2744" />
              <MoneyRow label="Cash Collected"        value={fmtMoney(sum.cashTotal)}       color="#16a34a" />
              <MoneyRow label="Cheque Collected"      value={fmtMoney(sum.chequeTotal)}     color="#7c3aed" />
              {Number(sum.receiptTotal) > 0 && (
                <MoneyRow label="Receipts Applied"    value={fmtMoney(sum.receiptTotal)}    color="#0369a1" />
              )}
              {Number(sum.creditTotal) > 0 && (
                <MoneyRow label="Credit (on account)" value={fmtMoney(sum.creditTotal)}     color="#dc2626" />
              )}
              <MoneyRow label="Total Collected"       value={fmtMoney(sum.totalCollected)}  color="#f5a623" bold borderTop />
            </Section>

            {(Number(sum.cashTotal) > 0 || Number(sum.chequeTotal) > 0) && (
              <button
                type="button"
                onClick={() => navigate('/rep/handover')}
                style={{
                  width: '100%', marginBottom: 14, padding: '13px 16px', borderRadius: 12, border: 'none',
                  background: 'linear-gradient(135deg, #1e4d8c, #2563eb)', color: '#fff',
                  fontWeight: 700, fontSize: 14, cursor: 'pointer',
                }}
              >
                Transfer Cash &amp; Cheques to Accounts →
              </button>
            )}

            {/* ── Invoices ── */}
            {(data.invoices || []).length > 0 && (
              <Section icon="📄" title="Invoices" count={data.invoices.length} accent="#059669" defaultOpen>
                {data.invoices.map(inv => <InvoiceCard key={inv.id} inv={inv} />)}
              </Section>
            )}

            {/* ── Receipts ── */}
            {(data.receipts || []).length > 0 && (
              <Section icon="🧾" title="Receipts" count={data.receipts.length} accent="#0369a1" defaultOpen>
                {data.receipts.map(r => (
                  <div key={r.id} style={{
                    border: '1px solid var(--border)', borderRadius: 10,
                    padding: '11px 13px', marginBottom: 8,
                    borderLeft: '4px solid #0369a1',
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{r.receipt_number}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{r.shop_name} · {r.customer_name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>{fmtTime(r.created_at)}</div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 10 }}>
                        <div style={{ fontWeight: 800, fontSize: 14, color: '#0369a1' }}>{fmtMoney(r.total_applied)}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>Applied</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 12, marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--border)', flexWrap: 'wrap' }}>
                      {Number(r.cash_amount) > 0 && (
                        <div style={{ fontSize: 11 }}>
                          <span style={{ color: 'var(--text-3)' }}>Cash </span>
                          <span style={{ fontWeight: 700, color: '#16a34a' }}>{fmtMoney(r.cash_amount)}</span>
                        </div>
                      )}
                      {Number(r.cheque_amount) > 0 && (
                        <div style={{ fontSize: 11 }}>
                          <span style={{ color: 'var(--text-3)' }}>Cheque </span>
                          <span style={{ fontWeight: 700, color: '#7c3aed' }}>{fmtMoney(r.cheque_amount)}</span>
                        </div>
                      )}
                      {Number(r.return_amount) > 0 && (
                        <div style={{ fontSize: 11 }}>
                          <span style={{ color: 'var(--text-3)' }}>Return </span>
                          <span style={{ fontWeight: 700, color: '#f59e0b' }}>{fmtMoney(r.return_amount)}</span>
                        </div>
                      )}
                      {Number(r.change_amount) > 0.01 && (
                        <div style={{ fontSize: 11 }}>
                          <span style={{ color: 'var(--text-3)' }}>Change </span>
                          <span style={{ fontWeight: 700, color: '#dc2626' }}>{fmtMoney(r.change_amount)}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </Section>
            )}

            {/* ── Pre-Orders ── */}
            {(data.preOrders || []).length > 0 && (
              <Section icon="📋" title="Pre-Orders" count={data.preOrders.length} accent="#7c3aed" defaultOpen>
                {data.preOrders.map(po => <PreOrderCard key={po.id} po={po} />)}
              </Section>
            )}

            {/* ── Returns ── */}
            {(data.returns || []).length > 0 && (
              <Section icon="↩️" title="Returns" count={data.returns.length} accent="#f59e0b" defaultOpen>
                {data.returns.map(r => {
                  const s = RET_STATUS[r.status] || RET_STATUS.pending;
                  return (
                    <div key={r.id} style={{
                      border: '1px solid var(--border)', borderRadius: 10,
                      padding: '11px 13px', marginBottom: 8,
                      borderLeft: `4px solid ${s.color}`,
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{r.return_number || `RTN-${r.id}`}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                          {r.customer_name} · {fmtTime(r.created_at)}
                        </div>
                      </div>
                      <Badge map={RET_STATUS} status={r.status} />
                    </div>
                  );
                })}
              </Section>
            )}

            {/* ── Lost Calls ── */}
            {(data.lostCalls || []).length > 0 && (
              <Section icon="📵" title="Lost Calls" count={data.lostCalls.length} accent="#dc2626" defaultOpen>
                {data.lostCalls.map((lc, i) => (
                  <div key={i} style={{
                    border: '1px solid #fecaca', borderLeft: '4px solid #ef4444',
                    borderRadius: 10, padding: '11px 13px', marginBottom: 8,
                  }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: '#dc2626' }}>{lc.shop_name || '—'}</div>
                    {lc.details?.notes && (
                      <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 3 }}>{lc.details.notes}</div>
                    )}
                    <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>{fmtTime(lc.created_at)}</div>
                  </div>
                ))}
              </Section>
            )}

            {/* ── Empty state ── */}
            {!hasActivity && (
              <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
                <div style={{ fontSize: 36, marginBottom: 12 }}>📋</div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>No activity recorded</div>
                <div style={{ fontSize: 12, marginTop: 6 }}>
                  {isCurrentDay ? 'Nothing logged today yet' : `Nothing found for ${fmtDateDisplay(date)}`}
                </div>
              </div>
            )}
          </>
        )}

        {/* ── Daily Call Report view ── */}
        {view === 'dcr' && dcrLoading && (
          <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
            <div className="spinner" style={{ margin: '0 auto 12px' }} />
            Loading Call Report…
          </div>
        )}
        {view === 'dcr' && !dcrLoading && !dcrData && (
          <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>📋</div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>No call report data</div>
            <div style={{ fontSize: 12, marginTop: 6 }}>No activity found for {fmtDateDisplay(date)}</div>
          </div>
        )}
        {view === 'dcr' && !dcrLoading && dcrData && (() => {
          const {
            invoices: invs = [], receipts: rcpts = [], returns: rets = [],
            lostCalls: lcs = [], cheques: chqs = [], receiptCheques: rchqs = [],
            summary: ds = {},
          } = dcrData;
          const allCheques = [...chqs, ...rchqs.map(c => ({ ...c, invoice_number: c.receipt_number || '' }))];
          const callRows = [
            ...invs.map(i => ({
              type: 'invoice', time: i.created_at, shopName: i.shop_name, ref: i.invoice_number,
              value: Number(i.total_amount),
              cash:   i.payment_type === 'cash' ? Number(i.amount_paid) : 0,
              cheque: (i.payment_type === 'cheque' || i.payment_type === 'partial')
                ? (chqs.find(c => c.invoice_number === i.invoice_number)?.face_amount || 0) : 0,
              status: i.payment_type === 'cash' ? 'Cash' : i.payment_type === 'credit' ? 'Credit' : i.payment_type === 'cheque' ? 'Cheque' : 'Partial',
            })),
            ...rcpts.map(r => ({ type: 'receipt', time: r.created_at, shopName: r.shop_name, ref: r.receipt_number, value: 0, cash: Number(r.cash_amount), cheque: Number(r.cheque_amount), status: 'Payment' })),
            ...rets.filter((r, i, a) => a.findIndex(x => x.return_id === r.return_id) === i)
              .map(r => ({ type: 'return', time: r.created_at, shopName: r.shop_name, ref: r.return_number || '', value: 0, cash: 0, cheque: 0, status: 'Return' })),
            ...lcs.map(lc => ({ type: 'lostcall', time: lc.created_at, shopName: lc.shop_name || '—', ref: '', value: 0, cash: 0, cheque: 0, status: 'Miscall' })),
          ].sort((a, b) => new Date(a.time) - new Date(b.time));

          const BADGE = {
            Cash:    { bg: '#d1fae5', color: '#065f46' }, Credit:  { bg: '#fee2e2', color: '#991b1b' },
            Cheque:  { bg: '#ede9fe', color: '#5b21b6' }, Partial: { bg: '#fef3c7', color: '#92400e' },
            Payment: { bg: '#dbeafe', color: '#1e40af' }, Return:  { bg: '#fef9c3', color: '#92400e' },
            Miscall: { bg: '#fee2e2', color: '#991b1b' },
          };

          return (
            <>
              {/* Collections mini-strip */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 14 }}>
                {[
                  { label: 'Cash',   value: ds.totalCash,   bg: '#d1fae5', color: '#065f46' },
                  { label: 'Cheque', value: ds.totalCheque, bg: '#ede9fe', color: '#5b21b6' },
                  { label: 'Credit', value: ds.totalCredit, bg: '#fee2e2', color: '#991b1b' },
                ].map(c => (
                  <div key={c.label} style={{ background: c.bg, borderRadius: 10, padding: '10px 12px', textAlign: 'center' }}>
                    <div style={{ fontSize: 9, color: c.color, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 }}>{c.label}</div>
                    <div style={{ fontSize: 15, fontWeight: 900, color: c.color, marginTop: 3 }}>{fmtMoney(c.value)}</div>
                  </div>
                ))}
              </div>

              {/* Call sheet table */}
              <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden', marginBottom: 14 }}>
                <div style={{ padding: '10px 14px', background: '#0f2744', color: '#fff', fontWeight: 700, fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Daily Call Sheet</span>
                  <span style={{ fontSize: 11, fontWeight: 600, color: 'rgba(255,255,255,0.6)' }}>{callRows.length} entries</span>
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid var(--border)' }}>
                        {['#', 'Time', 'Shop', 'Type', 'Ref / Invoice', 'Value', 'Cash', 'Cheque'].map(h => (
                          <th key={h} style={{ padding: '8px 10px', textAlign: h === 'Value' || h === 'Cash' || h === 'Cheque' ? 'right' : 'left', fontWeight: 700, color: '#64748b', fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {callRows.length === 0 ? (
                        <tr><td colSpan={8} style={{ textAlign: 'center', padding: 20, color: '#94a3b8' }}>No activity</td></tr>
                      ) : callRows.map((r, i) => {
                        const bc = BADGE[r.status] || { bg: '#f1f5f9', color: '#64748b' };
                        return (
                          <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                            <td style={{ padding: '7px 10px', color: '#94a3b8', fontSize: 11 }}>{i + 1}</td>
                            <td style={{ padding: '7px 10px', whiteSpace: 'nowrap', fontSize: 11 }}>{fmtTime(r.time)}</td>
                            <td style={{ padding: '7px 10px', fontWeight: 700 }}>{r.shopName}</td>
                            <td style={{ padding: '7px 10px' }}>
                              <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 10, background: bc.bg, color: bc.color, fontSize: 10, fontWeight: 700 }}>{r.status}</span>
                            </td>
                            <td style={{ padding: '7px 10px', fontFamily: 'monospace', fontSize: 11, color: 'var(--text-3)' }}>{r.ref || '—'}</td>
                            <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: r.value > 0 ? 700 : 400, color: r.value > 0 ? 'var(--text-1)' : '#94a3b8' }}>{r.value > 0 ? fmtMoney(r.value) : '—'}</td>
                            <td style={{ padding: '7px 10px', textAlign: 'right', color: r.cash > 0 ? '#16a34a' : '#94a3b8', fontWeight: r.cash > 0 ? 700 : 400 }}>{r.cash > 0 ? fmtMoney(r.cash) : '—'}</td>
                            <td style={{ padding: '7px 10px', textAlign: 'right', color: r.cheque > 0 ? '#7c3aed' : '#94a3b8', fontWeight: r.cheque > 0 ? 700 : 400 }}>{r.cheque > 0 ? fmtMoney(r.cheque) : '—'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    {callRows.length > 0 && (
                      <tfoot>
                        <tr style={{ background: '#f1f5f9', borderTop: '2px solid var(--border)' }}>
                          <td colSpan={5} style={{ padding: '8px 10px', fontWeight: 700, fontSize: 12 }}>Total</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 800 }}>{fmtMoney(ds.totalSale)}</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 800, color: '#16a34a' }}>{fmtMoney(ds.totalCash)}</td>
                          <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 800, color: '#7c3aed' }}>{fmtMoney(ds.totalCheque)}</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>

              {/* Cheques */}
              {allCheques.length > 0 && (
                <Section icon="🏦" title="Cheques" count={allCheques.length} accent="#7c3aed">
                  {allCheques.map((c, i) => (
                    <div key={i} style={{ border: '1px solid var(--border)', borderLeft: '4px solid #7c3aed', borderRadius: 10, padding: '10px 13px', marginBottom: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{c.cheque_number}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{c.shop_name} · {c.bank || '—'}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>Due: {c.cheque_date?.slice(0, 10) || '—'} · Ref: {c.invoice_number || '—'}</div>
                        </div>
                        <div style={{ fontWeight: 800, color: '#7c3aed', fontSize: 14 }}>{fmtMoney(c.face_amount)}</div>
                      </div>
                    </div>
                  ))}
                </Section>
              )}

              {/* Lost calls */}
              {lcs.length > 0 && (
                <Section icon="📵" title="Lost Calls" count={lcs.length} accent="#dc2626">
                  {lcs.map((lc, i) => (
                    <div key={i} style={{ border: '1px solid #fecaca', borderLeft: '4px solid #ef4444', borderRadius: 10, padding: '10px 13px', marginBottom: 8 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, color: '#dc2626' }}>{lc.shop_name || '—'}</div>
                      {lc.details?.notes && <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 3 }}>{lc.details.notes}</div>}
                      <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>{fmtTime(lc.created_at)}</div>
                    </div>
                  ))}
                </Section>
              )}
            </>
          );
        })()}
      </div>

      <RepBottomNav active="eod" />
    </div>
  );
}
