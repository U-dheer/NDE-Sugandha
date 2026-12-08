import { useEffect, useState, useCallback } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import Layout from '../components/Layout';
import api from '../services/api';
import { reportsApi, adjustmentsApi } from '../services/day10';

/* ─── helpers ─────────────────────────────────────────── */
function todayIso() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
}
function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
  });
}
function fmtTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-GB', {
    hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo',
  });
}
function fmtMoney(n) {
  return 'Rs ' + Number(n || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2, maximumFractionDigits: 2,
  });
}
function firstOfMonthISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 250);
}

/* ─── badge maps ───────────────────────────────────────── */
const INV_STATUS = {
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
  const s = map[status] || { bg: '#f1f5f9', color: '#64748b', label: status || '—' };
  return (
    <span style={{
      display: 'inline-block', padding: '2px 9px', borderRadius: 20,
      background: s.bg, color: s.color, fontSize: 11, fontWeight: 700,
      whiteSpace: 'nowrap',
    }}>{s.label}</span>
  );
}

/* ─── collapsible section ──────────────────────────────── */
function Section({ icon, title, count, accentColor = '#0f2744', children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ marginBottom: 16, border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
      <button
        onClick={() => setOpen(v => !v)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '12px 16px', background: 'var(--bg-elevated)', border: 'none', cursor: 'pointer',
          borderBottom: open ? '1px solid var(--border)' : 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 16 }}>{icon}</span>
          <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-1)' }}>{title}</span>
          {count != null && (
            <span style={{
              background: accentColor, color: '#fff',
              borderRadius: 20, fontSize: 11, fontWeight: 800, padding: '1px 8px',
            }}>{count}</span>
          )}
        </div>
        <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{open ? '▲' : '▼'}</span>
      </button>
      {open && <div style={{ padding: '12px 16px' }}>{children}</div>}
    </div>
  );
}

/* ─── money row ────────────────────────────────────────── */
function MoneyRow({ label, value, color, bold, topBorder }) {
  return (
    <div style={{
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      padding: '7px 0', borderTop: topBorder ? '1px solid var(--border)' : undefined,
    }}>
      <span style={{ fontSize: 13, color: 'var(--text-2)' }}>{label}</span>
      <span style={{ fontWeight: bold ? 800 : 600, color: color || 'var(--text-1)', fontSize: bold ? 15 : 13 }}>
        {value}
      </span>
    </div>
  );
}

/* ─── Adjust control (audit-logged correction) ─────────── */
function AdjustControl({ entityType, entityId, adjustmentTotal, onSaved }) {
  const [open,    setOpen]    = useState(false);
  const [amount,  setAmount]  = useState('');
  const [reason,  setReason]  = useState('');
  const [saving,  setSaving]  = useState(false);
  const [error,   setError]   = useState('');

  async function submit() {
    const amt = Number(amount);
    if (!amt) { setError('Enter a non-zero amount'); return; }
    if (!reason.trim()) { setError('Reason is required'); return; }
    setSaving(true); setError('');
    try {
      await adjustmentsApi.create({ entityType, entityId, adjustmentAmount: amt, reason: reason.trim() });
      setOpen(false); setAmount(''); setReason('');
      onSaved?.();
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to save adjustment');
    } finally { setSaving(false); }
  }

  if (!open) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
        {Number(adjustmentTotal) !== 0 && (
          <span style={{ fontSize: 11, fontWeight: 700, color: Number(adjustmentTotal) > 0 ? '#16a34a' : '#dc2626' }}>
            Adjustment: {Number(adjustmentTotal) > 0 ? '+' : ''}{fmtMoney(adjustmentTotal)}
          </span>
        )}
        <button
          type="button" onClick={() => setOpen(true)}
          style={{ fontSize: 11, fontWeight: 700, color: '#1e4d8c', background: 'none', border: '1px solid #1e4d8c', borderRadius: 6, padding: '2px 8px', cursor: 'pointer' }}
        >
          Adjust
        </button>
      </div>
    );
  }

  return (
    <div style={{ marginTop: 8, padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', gap: 6, marginBottom: 6 }}>
        <input
          type="number" placeholder="Amount (+/-)" value={amount}
          onChange={e => setAmount(e.target.value)}
          style={{ width: 120, padding: '5px 8px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 12 }}
        />
        <input
          type="text" placeholder="Reason" value={reason}
          onChange={e => setReason(e.target.value)}
          style={{ flex: 1, padding: '5px 8px', borderRadius: 6, border: '1px solid var(--border)', fontSize: 12 }}
        />
      </div>
      {error && <div style={{ color: '#dc2626', fontSize: 11, marginBottom: 6 }}>{error}</div>}
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" disabled={saving} onClick={submit}
          style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: '#1e4d8c', border: 'none', borderRadius: 6, padding: '5px 12px', cursor: 'pointer' }}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" onClick={() => { setOpen(false); setError(''); }}
          style={{ fontSize: 11, color: 'var(--text-3)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 12px', cursor: 'pointer' }}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/* ─── Rep list card ────────────────────────────────────── */
function RepCard({ rep, selected, onClick }) {
  const isActive = selected;
  return (
    <button
      onClick={onClick}
      style={{
        width: '100%', textAlign: 'left', cursor: 'pointer',
        padding: '12px 14px', borderRadius: 10, marginBottom: 6,
        border: `2px solid ${isActive ? '#1e4d8c' : 'var(--border)'}`,
        background: isActive ? 'rgba(30,77,140,0.07)' : 'var(--bg-elevated)',
        transition: 'all 0.15s',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 14, color: isActive ? '#1e4d8c' : 'var(--text-1)' }}>
            {rep.full_name || rep.username}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2, textTransform: 'capitalize' }}>
            {rep.kind?.replace('_', ' ') || 'Sales Rep'}
          </div>
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#059669' }}>
            {Number(rep.today_invoices) > 0 ? `${rep.today_invoices} inv` : ''}
          </div>
          {Number(rep.today_total) > 0 && (
            <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>
              {fmtMoney(rep.today_total)}
            </div>
          )}
        </div>
      </div>
    </button>
  );
}

/* ─── main page ────────────────────────────────────────── */
export default function AdminRepReport() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [reps,        setReps]        = useState([]);
  const [repsLoading, setRepsLoading] = useState(true);
  const [selectedId,  setSelectedId]  = useState(() => {
    const p = parseInt(searchParams.get('spId'), 10);
    return Number.isFinite(p) ? p : null;
  });
  const [date,        setDate]        = useState(() => searchParams.get('date') || todayIso());
  const [report,      setReport]      = useState(null);
  const [repLoading,  setRepLoading]  = useState(false);
  const [repError,    setRepError]    = useState('');
  const [dcrData,     setDcrData]     = useState(null);
  const [dlLoading,   setDlLoading]   = useState('');   // 'pdf' | 'xlsx' | ''

  // ── Returns & Receipts: Daily / Monthly toggle ──
  const [rrPeriod,    setRrPeriod]    = useState('daily'); // 'daily' | 'monthly'
  const [monthStart,  setMonthStart]  = useState(firstOfMonthISO());
  const [monthEnd,    setMonthEnd]    = useState(todayIso());
  const [monthReturns,  setMonthReturns]  = useState([]);
  const [monthReceipts, setMonthReceipts] = useState([]);
  const [monthLoading,  setMonthLoading]  = useState(false);
  const [monthDlLoading, setMonthDlLoading] = useState(''); // 'returns-pdf' | 'returns-xlsx' | 'receipts-pdf' | 'receipts-xlsx' | ''

  // Load rep list
  useEffect(() => {
    api.get('/rep/admin-report')
      .then(r => setReps(r.data?.reps ?? []))
      .catch(() => setReps([]))
      .finally(() => setRepsLoading(false));
  }, []);

  // Load report when rep or date changes
  const loadReport = useCallback((spId, d) => {
    if (!spId) return;
    setRepLoading(true);
    setRepError('');
    setDcrData(null);
    api.get('/rep/admin-report', { params: { salespersonId: spId, date: d } })
      .then(r => setReport(r.data))
      .catch(() => setRepError('Failed to load report'))
      .finally(() => setRepLoading(false));
    api.get('/reports/field/dcr', { params: { date: d, salespersonId: spId, format: 'json' } })
      .then(r => setDcrData(r.data?.report ?? null))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (selectedId) {
      loadReport(selectedId, date);
      setSearchParams({ spId: selectedId, date }, { replace: true });
    }
  }, [selectedId, date]); // eslint-disable-line

  const loadMonthly = useCallback((spId, start, end) => {
    if (!spId || !start || !end || start > end) return;
    setMonthLoading(true);
    Promise.allSettled([
      reportsApi.salesReturns({ startDate: start, endDate: end, salespersonId: spId }),
      reportsApi.receiptsReport({ startDate: start, endDate: end, salespersonId: spId }),
    ]).then(([retR, rcptR]) => {
      setMonthReturns(retR.status === 'fulfilled' ? (retR.value?.data?.report ?? []) : []);
      setMonthReceipts(rcptR.status === 'fulfilled' ? (rcptR.value?.data?.report ?? []) : []);
    }).finally(() => setMonthLoading(false));
  }, []);

  useEffect(() => {
    if (selectedId && rrPeriod === 'monthly') {
      loadMonthly(selectedId, monthStart, monthEnd);
    }
  }, [selectedId, rrPeriod, monthStart, monthEnd]); // eslint-disable-line

  function selectRep(id) {
    setSelectedId(id);
    setReport(null);
  }

  function refreshAll() {
    if (!selectedId) return;
    loadReport(selectedId, date);
    if (rrPeriod === 'monthly') loadMonthly(selectedId, monthStart, monthEnd);
  }

  async function downloadDcr(fmt) {
    if (!selectedId) { setRepError('Select a salesperson first'); return; }
    setDlLoading(fmt); setRepError('');
    try {
      const fn = fmt === 'pdf' ? reportsApi.downloadPdf : reportsApi.download;
      const { data } = await fn('reports/field/dcr', { date, salespersonId: selectedId }, `dcr-${date}.${fmt}`);
      downloadBlob(data, `dcr-${date}.${fmt}`);
    } catch (e) {
      setRepError(e?.response?.data?.message || `Failed to download ${fmt.toUpperCase()} — please try again`);
    } finally { setDlLoading(''); }
  }

  async function downloadMonthly(kind, fmt) {
    if (!selectedId) { setRepError('Select a salesperson first'); return; }
    const key = `${kind}-${fmt}`;
    setMonthDlLoading(key); setRepError('');
    const path = kind === 'returns' ? 'reports/physical/sales-returns' : 'reports/field/receipts';
    try {
      const fn = fmt === 'pdf' ? reportsApi.downloadPdf : reportsApi.download;
      const { data } = await fn(path, { startDate: monthStart, endDate: monthEnd, salespersonId: selectedId }, `${kind}-${monthStart}-${monthEnd}.${fmt}`);
      downloadBlob(data, `${kind}-${monthStart}-${monthEnd}.${fmt}`);
    } catch (e) {
      setRepError(e?.response?.data?.message || `Failed to download ${fmt.toUpperCase()} — please try again`);
    } finally { setMonthDlLoading(''); }
  }

  const sum = report?.summary || {};
  const isToday = date === todayIso();

  const kpis = [
    { label: 'Visits Planned', value: sum.plannedVisits  ?? 0, color: '#1e4d8c' },
    { label: 'Invoices',       value: sum.invoiceCount   ?? 0, color: '#059669' },
    { label: 'Pre-Orders',     value: sum.preOrderCount  ?? 0, color: '#7c3aed' },
    { label: 'Lost Calls',     value: sum.lostCallCount  ?? 0, color: '#dc2626' },
    { label: 'Returns',        value: sum.returnCount    ?? 0, color: '#f59e0b' },
    { label: 'Van Stock SKUs', value: sum.vanStockCount  ?? 0, color: '#0891b2' },
  ];

  return (
    <Layout title="Sales Rep Report">
      <style>{`
        .arr-layout { display: grid; grid-template-columns: 280px 1fr; gap: 20px; align-items: start; }
        .arr-sidebar { position: sticky; top: 80px; }
        .arr-date-input {
          padding: 7px 11px; border-radius: 8px; border: 1.5px solid var(--border);
          background: var(--bg-elevated); color: var(--text-1); font-size: 13px; outline: none;
          width: 100%;
        }
        .arr-date-input:focus { border-color: #1e4d8c; }
        @media (max-width: 768px) {
          .arr-layout { grid-template-columns: 1fr; }
          .arr-sidebar { position: static; }
        }
      `}</style>

      {/* Page header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <button onClick={() => navigate('/dashboard')}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 13 }}>
          ← Dashboard
        </button>
        <div style={{ fontSize: 11, color: 'var(--text-3)' }}>/</div>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: 'var(--text-1)' }}>
          Sales Rep Report
        </h2>
      </div>

      <div className="arr-layout">

        {/* ── Sidebar: Rep list + date ── */}
        <div className="arr-sidebar">
          <div className="card" style={{ padding: 14, marginBottom: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8 }}>
              Report Date
            </div>
            <input
              type="date"
              className="arr-date-input"
              value={date}
              max={todayIso()}
              onChange={e => e.target.value && setDate(e.target.value)}
            />
            {!isToday && (
              <button
                onClick={() => setDate(todayIso())}
                style={{ marginTop: 8, width: '100%', padding: '6px', borderRadius: 8, border: '1px solid var(--border)', background: 'none', cursor: 'pointer', fontSize: 12, color: '#1e4d8c', fontWeight: 600 }}
              >
                ← Back to Today
              </button>
            )}
            <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-3)', textAlign: 'center' }}>
              {fmtDate(date)}{isToday ? ' (Today)' : ''}
            </div>
          </div>

          <div className="card" style={{ padding: 14 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 10 }}>
              Sales Reps
              {!repsLoading && <span style={{ marginLeft: 6, background: '#e0f2fe', color: '#0284c7', borderRadius: 20, padding: '1px 7px', fontSize: 10 }}>{reps.length}</span>}
            </div>
            {repsLoading && <div style={{ color: 'var(--text-3)', fontSize: 13, textAlign: 'center', padding: 16 }}>Loading…</div>}
            {!repsLoading && reps.length === 0 && (
              <div style={{ color: 'var(--text-3)', fontSize: 13, textAlign: 'center', padding: 16 }}>No active reps</div>
            )}
            {reps.map(rep => (
              <RepCard
                key={rep.id}
                rep={rep}
                selected={selectedId === rep.id}
                onClick={() => selectRep(rep.id)}
              />
            ))}
          </div>
        </div>

        {/* ── Main report panel ── */}
        <div>
          {!selectedId && (
            <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-3)' }}>
              <div style={{ fontSize: 40, marginBottom: 14 }}>👈</div>
              <div style={{ fontWeight: 700, fontSize: 16 }}>Select a sales rep</div>
              <div style={{ fontSize: 13, marginTop: 6 }}>Choose a rep from the list to view their daily report</div>
            </div>
          )}

          {selectedId && repLoading && (
            <div style={{ textAlign: 'center', padding: 60, color: 'var(--text-3)' }}>
              <div className="spinner" style={{ margin: '0 auto 12px' }} />
              Loading report…
            </div>
          )}

          {selectedId && !repLoading && repError && (
            <div className="alert alert-error">{repError}</div>
          )}

          {selectedId && !repLoading && report && (
            <>
              {/* Rep header */}
              <div style={{
                background: 'linear-gradient(135deg, #0f2744 0%, #1e4d8c 100%)',
                borderRadius: 14, padding: '18px 20px', marginBottom: 16, color: '#fff',
                display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start',
              }}>
                <div>
                  <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', letterSpacing: 2, textTransform: 'uppercase' }}>Daily Report</div>
                  <div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>
                    {report.rep?.full_name || report.rep?.username}
                  </div>
                  <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.6)', marginTop: 3, textTransform: 'capitalize' }}>
                    {report.rep?.kind?.replace('_', ' ')} · {fmtDate(date)}{isToday ? ' (Today)' : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end', flexShrink: 0 }}>
                  <Link
                    to={`/reports?tab=field&spId=${selectedId}&date=${date}`}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 6,
                      padding: '8px 14px', borderRadius: 8, textDecoration: 'none',
                      background: '#f5a623', color: '#0f2744', fontWeight: 800, fontSize: 12,
                      whiteSpace: 'nowrap', marginTop: 4,
                    }}
                  >
                    🖨 Daily Collection Report
                  </Link>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" disabled={dlLoading === 'pdf'} onClick={() => downloadDcr('pdf')}
                      style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 6, padding: '5px 10px', cursor: 'pointer' }}>
                      {dlLoading === 'pdf' ? '…' : '⬇ PDF'}
                    </button>
                    <button type="button" disabled={dlLoading === 'xlsx'} onClick={() => downloadDcr('xlsx')}
                      style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 6, padding: '5px 10px', cursor: 'pointer' }}>
                      {dlLoading === 'xlsx' ? '…' : '⬇ Excel'}
                    </button>
                  </div>
                </div>
              </div>

              {/* KPI grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 16 }}>
                {kpis.map(k => (
                  <div key={k.label} style={{
                    background: 'var(--bg-elevated)', border: '1px solid var(--border)',
                    borderRadius: 10, padding: '12px 8px', textAlign: 'center',
                  }}>
                    <div style={{ fontSize: 22, fontWeight: 900, color: k.color }}>{k.value}</div>
                    <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 3, lineHeight: 1.3 }}>{k.label}</div>
                  </div>
                ))}
              </div>

              {/* Collections */}
              <Section icon="💰" title="Collections" accentColor="#059669">
                <MoneyRow label="Total Invoiced"      value={fmtMoney(sum.totalInvoiced)}  color="#0f2744" />
                <MoneyRow label="Cash Collected"      value={fmtMoney(sum.cashTotal)}       color="#16a34a" />
                <MoneyRow label="Cheque Collected"    value={fmtMoney(sum.chequeTotal)}     color="#7c3aed" />
                {Number(sum.creditTotal) > 0 && (
                  <MoneyRow label="Credit (on account)" value={fmtMoney(sum.creditTotal)}   color="#dc2626" />
                )}
                <MoneyRow label="Total Collected"     value={fmtMoney(sum.totalCollected)} color="#f5a623" bold topBorder />
              </Section>

              {/* Invoices */}
              {(report.invoices || []).length > 0 && (
                <Section icon="📄" title="Invoices" count={report.invoices.length} accentColor="#059669">
                  {report.invoices.map(inv => {
                    const s = INV_STATUS[inv.status] || INV_STATUS.open;
                    const pType = inv.payment_type === 'cash' ? '💵 Cash'
                      : inv.payment_type === 'cheque' ? '🏦 Cheque'
                      : inv.payment_type === 'credit' ? '📋 Credit' : inv.payment_type;
                    return (
                      <div key={inv.id} style={{
                        border: '1px solid var(--border)', borderLeft: `4px solid ${s.color}`,
                        borderRadius: 10, padding: '11px 13px', marginBottom: 8,
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: 13 }}>{inv.invoice_number}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{inv.shop_name}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>{inv.route_name} · {pType}</div>
                          </div>
                          <div style={{ textAlign: 'right', flexShrink: 0 }}>
                            <div style={{ fontWeight: 800, fontSize: 14 }}>{fmtMoney(inv.total_amount)}</div>
                            <div style={{ marginTop: 4 }}><Badge map={INV_STATUS} status={inv.status} /></div>
                          </div>
                        </div>
                        {(Number(inv.amount_paid) > 0 || Number(inv.balance_due) > 0) && (
                          <div style={{ display: 'flex', gap: 16, marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--border)', flexWrap: 'wrap' }}>
                            {Number(inv.amount_paid) > 0 && (
                              <div style={{ fontSize: 12 }}>
                                <span style={{ color: 'var(--text-3)' }}>Paid </span>
                                <span style={{ fontWeight: 700, color: '#16a34a' }}>{fmtMoney(inv.amount_paid)}</span>
                              </div>
                            )}
                            {Number(inv.balance_due) > 0 && (
                              <div style={{ fontSize: 12 }}>
                                <span style={{ color: 'var(--text-3)' }}>Balance </span>
                                <span style={{ fontWeight: 700, color: '#dc2626' }}>{fmtMoney(inv.balance_due)}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </Section>
              )}

              {/* Pre-Orders */}
              {(report.preOrders || []).length > 0 && (
                <Section icon="📋" title="Pre-Orders" count={report.preOrders.length} accentColor="#7c3aed">
                  {report.preOrders.map(po => {
                    const s = PRE_STATUS[po.status] || PRE_STATUS.draft;
                    return (
                      <div key={po.id} style={{
                        border: '1px solid var(--border)', borderLeft: `4px solid ${s.color}`,
                        borderRadius: 10, padding: '11px 13px', marginBottom: 8,
                        display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10,
                      }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{po.preorder_number}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{po.shop_name}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>
                            {po.item_count} item{Number(po.item_count) !== 1 ? 's' : ''} · {fmtTime(po.created_at)}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: 14 }}>{fmtMoney(po.order_total)}</div>
                          <div style={{ marginTop: 4 }}><Badge map={PRE_STATUS} status={po.status} /></div>
                        </div>
                      </div>
                    );
                  })}
                </Section>
              )}

              {/* ── Returns & Receipts: period toggle ── */}
              <div style={{
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                marginBottom: 10, marginTop: 4,
              }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1 }}>
                  Returns &amp; Receipts
                </div>
                <div style={{ display: 'flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
                  {['daily', 'monthly'].map(p => (
                    <button key={p} type="button" onClick={() => setRrPeriod(p)}
                      style={{
                        padding: '5px 14px', fontSize: 12, fontWeight: 700, border: 'none', cursor: 'pointer',
                        background: rrPeriod === p ? '#1e4d8c' : 'var(--bg-elevated)',
                        color: rrPeriod === p ? '#fff' : 'var(--text-2)', textTransform: 'capitalize',
                      }}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              {rrPeriod === 'monthly' && (
                <div className="card" style={{ padding: 14, marginBottom: 16 }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                    <div>
                      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', marginBottom: 4 }}>From</div>
                      <input type="date" value={monthStart} max={monthEnd} onChange={e => e.target.value && setMonthStart(e.target.value)} className="arr-date-input" />
                    </div>
                    <div>
                      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', marginBottom: 4 }}>To</div>
                      <input type="date" value={monthEnd} min={monthStart} max={todayIso()} onChange={e => e.target.value && setMonthEnd(e.target.value)} className="arr-date-input" />
                    </div>
                  </div>

                  {monthLoading && <div style={{ textAlign: 'center', padding: 20, color: 'var(--text-3)' }}>Loading…</div>}

                  {!monthLoading && (
                    <>
                      {/* Monthly Returns */}
                      <div style={{ marginBottom: 18 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                          <div style={{ fontWeight: 700, fontSize: 13, color: '#f59e0b' }}>Returns ({monthReturns.length})</div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" disabled={monthDlLoading === 'returns-pdf'} onClick={() => downloadMonthly('returns', 'pdf')}
                              style={{ fontSize: 11, fontWeight: 700, color: '#1e4d8c', background: 'none', border: '1px solid #1e4d8c', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}>
                              {monthDlLoading === 'returns-pdf' ? '…' : '⬇ PDF'}
                            </button>
                            <button type="button" disabled={monthDlLoading === 'returns-xlsx'} onClick={() => downloadMonthly('returns', 'xlsx')}
                              style={{ fontSize: 11, fontWeight: 700, color: '#1e4d8c', background: 'none', border: '1px solid #1e4d8c', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}>
                              {monthDlLoading === 'returns-xlsx' ? '…' : '⬇ Excel'}
                            </button>
                          </div>
                        </div>
                        {monthReturns.length === 0 ? (
                          <div style={{ color: 'var(--text-3)', fontSize: 13, padding: 12, textAlign: 'center' }}>No returns in this period</div>
                        ) : (
                          <div style={{ overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '1px solid var(--border)' }}>
                                  {['Date', 'Return #', 'Shop', 'Product', 'Qty', 'Value', 'Adj.', 'Net', ''].map(h => (
                                    <th key={h} style={{ padding: '6px 10px', textAlign: 'left', fontWeight: 700, color: '#64748b', fontSize: 10, textTransform: 'uppercase' }}>{h}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {monthReturns.map((r, i) => (
                                  <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                                    <td style={{ padding: '6px 10px', whiteSpace: 'nowrap' }}>{fmtDate(String(r.date).slice(0, 10))}</td>
                                    <td style={{ padding: '6px 10px' }}>RTN-{r.return_id}</td>
                                    <td style={{ padding: '6px 10px' }}>{r.shop_name}</td>
                                    <td style={{ padding: '6px 10px' }}>{r.product_name}</td>
                                    <td style={{ padding: '6px 10px' }}>{Number(r.qty)}</td>
                                    <td style={{ padding: '6px 10px', fontWeight: 700 }}>{fmtMoney(r.value)}</td>
                                    <td style={{ padding: '6px 10px', color: Number(r.adjustment_total) >= 0 ? '#16a34a' : '#dc2626' }}>
                                      {Number(r.adjustment_total) !== 0 ? fmtMoney(r.adjustment_total) : '—'}
                                    </td>
                                    <td style={{ padding: '6px 10px', fontWeight: 800 }}>{fmtMoney(Number(r.value) + Number(r.adjustment_total))}</td>
                                    <td style={{ padding: '6px 10px' }}>
                                      <AdjustControl entityType="return" entityId={r.return_id} adjustmentTotal={r.adjustment_total} onSaved={refreshAll} />
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      {/* Monthly Receipts */}
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                          <div style={{ fontWeight: 700, fontSize: 13, color: '#0369a1' }}>Receipts ({monthReceipts.length})</div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button type="button" disabled={monthDlLoading === 'receipts-pdf'} onClick={() => downloadMonthly('receipts', 'pdf')}
                              style={{ fontSize: 11, fontWeight: 700, color: '#1e4d8c', background: 'none', border: '1px solid #1e4d8c', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}>
                              {monthDlLoading === 'receipts-pdf' ? '…' : '⬇ PDF'}
                            </button>
                            <button type="button" disabled={monthDlLoading === 'receipts-xlsx'} onClick={() => downloadMonthly('receipts', 'xlsx')}
                              style={{ fontSize: 11, fontWeight: 700, color: '#1e4d8c', background: 'none', border: '1px solid #1e4d8c', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}>
                              {monthDlLoading === 'receipts-xlsx' ? '…' : '⬇ Excel'}
                            </button>
                          </div>
                        </div>
                        {monthReceipts.length === 0 ? (
                          <div style={{ color: 'var(--text-3)', fontSize: 13, padding: 12, textAlign: 'center' }}>No receipts in this period</div>
                        ) : (
                          <div style={{ overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '1px solid var(--border)' }}>
                                  {['Date', 'Receipt #', 'Shop', 'Cash', 'Cheque', 'Return', 'Applied', 'Adj.', 'Net', ''].map(h => (
                                    <th key={h} style={{ padding: '6px 10px', textAlign: 'left', fontWeight: 700, color: '#64748b', fontSize: 10, textTransform: 'uppercase' }}>{h}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {monthReceipts.map((r, i) => (
                                  <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                                    <td style={{ padding: '6px 10px', whiteSpace: 'nowrap' }}>{fmtDate(String(r.date).slice(0, 10))}</td>
                                    <td style={{ padding: '6px 10px' }}>{r.receipt_number}</td>
                                    <td style={{ padding: '6px 10px' }}>{r.shop_name}</td>
                                    <td style={{ padding: '6px 10px' }}>{Number(r.cash_amount) > 0 ? fmtMoney(r.cash_amount) : '—'}</td>
                                    <td style={{ padding: '6px 10px' }}>{Number(r.cheque_amount) > 0 ? fmtMoney(r.cheque_amount) : '—'}</td>
                                    <td style={{ padding: '6px 10px' }}>{Number(r.return_amount) > 0 ? fmtMoney(r.return_amount) : '—'}</td>
                                    <td style={{ padding: '6px 10px', fontWeight: 700 }}>{fmtMoney(r.total_applied)}</td>
                                    <td style={{ padding: '6px 10px', color: Number(r.adjustment_total) >= 0 ? '#16a34a' : '#dc2626' }}>
                                      {Number(r.adjustment_total) !== 0 ? fmtMoney(r.adjustment_total) : '—'}
                                    </td>
                                    <td style={{ padding: '6px 10px', fontWeight: 800 }}>{fmtMoney(Number(r.total_applied) + Number(r.adjustment_total))}</td>
                                    <td style={{ padding: '6px 10px' }}>
                                      <AdjustControl entityType="receipt" entityId={r.receipt_id} adjustmentTotal={r.adjustment_total} onSaved={refreshAll} />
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
                </div>
              )}

              {/* Returns (daily) */}
              {rrPeriod === 'daily' && (report.returns || []).length > 0 && (
                <Section icon="↩️" title="Returns" count={report.returns.length} accentColor="#f59e0b">
                  {report.returns.map(r => (
                    <div key={r.id} style={{
                      border: '1px solid var(--border)',
                      borderLeft: `4px solid ${(RET_STATUS[r.status] || RET_STATUS.pending).color}`,
                      borderRadius: 10, padding: '11px 13px', marginBottom: 8,
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{r.return_number || `RTN-${r.id}`}</div>
                          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                            {r.customer_name} · {fmtTime(r.created_at)}
                          </div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 800, fontSize: 14, color: '#f59e0b' }}>{fmtMoney(r.value)}</div>
                          <div style={{ marginTop: 4 }}><Badge map={RET_STATUS} status={r.status} /></div>
                        </div>
                      </div>
                      <AdjustControl entityType="return" entityId={r.id} adjustmentTotal={r.adjustment_total} onSaved={refreshAll} />
                    </div>
                  ))}
                </Section>
              )}

              {/* Receipts (daily) */}
              {rrPeriod === 'daily' && (report.receipts || []).length > 0 && (
                <Section icon="🧾" title="Receipts" count={report.receipts.length} accentColor="#0369a1">
                  {report.receipts.map(r => (
                    <div key={r.id} style={{
                      border: '1px solid var(--border)', borderLeft: '4px solid #0369a1',
                      borderRadius: 10, padding: '11px 13px', marginBottom: 8,
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{r.receipt_number}</div>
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
                          <div style={{ fontSize: 11 }}><span style={{ color: 'var(--text-3)' }}>Cash </span><span style={{ fontWeight: 700, color: '#16a34a' }}>{fmtMoney(r.cash_amount)}</span></div>
                        )}
                        {Number(r.cheque_amount) > 0 && (
                          <div style={{ fontSize: 11 }}><span style={{ color: 'var(--text-3)' }}>Cheque </span><span style={{ fontWeight: 700, color: '#7c3aed' }}>{fmtMoney(r.cheque_amount)}</span></div>
                        )}
                        {Number(r.return_amount) > 0 && (
                          <div style={{ fontSize: 11 }}><span style={{ color: 'var(--text-3)' }}>Return </span><span style={{ fontWeight: 700, color: '#f59e0b' }}>{fmtMoney(r.return_amount)}</span></div>
                        )}
                        {Number(r.change_amount) > 0.01 && (
                          <div style={{ fontSize: 11 }}><span style={{ color: 'var(--text-3)' }}>Change </span><span style={{ fontWeight: 700, color: '#dc2626' }}>{fmtMoney(r.change_amount)}</span></div>
                        )}
                      </div>
                      <AdjustControl entityType="receipt" entityId={r.id} adjustmentTotal={r.adjustment_total} onSaved={refreshAll} />
                    </div>
                  ))}
                </Section>
              )}

              {/* Lost Calls */}
              {(report.lostCalls || []).length > 0 && (
                <Section icon="📵" title="Lost Calls" count={report.lostCalls.length} accentColor="#dc2626">
                  {report.lostCalls.map((lc, i) => (
                    <div key={i} style={{
                      border: '1px solid #fecaca', borderLeft: '4px solid #ef4444',
                      borderRadius: 10, padding: '11px 13px', marginBottom: 8,
                    }}>
                      <div style={{ fontWeight: 700, fontSize: 13, color: '#dc2626' }}>{lc.shop_name || '—'}</div>
                      {lc.details?.notes && <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 3 }}>{lc.details.notes}</div>}
                      <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>{fmtTime(lc.created_at)}</div>
                    </div>
                  ))}
                </Section>
              )}

              {/* Van Stock */}
              {(report.vanStock || []).length > 0 && (
                <Section icon="🚐" title="Van Stock (current)" count={report.vanStock.length} accentColor="#0891b2" defaultOpen={false}>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid var(--border)' }}>
                          {['Product', 'SKU', 'Qty Available', 'Unit'].map(h => (
                            <th key={h} style={{ padding: '7px 10px', textAlign: 'left', fontWeight: 700, color: 'var(--text-3)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {report.vanStock.map((s, i) => (
                          <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                            <td style={{ padding: '8px 10px', fontWeight: 600 }}>{s.product_name}</td>
                            <td style={{ padding: '8px 10px', color: 'var(--text-3)', fontFamily: 'monospace', fontSize: 12 }}>{s.sku || '—'}</td>
                            <td style={{ padding: '8px 10px', fontWeight: 700, color: '#0891b2' }}>{Number(s.qty_available).toFixed(2)}</td>
                            <td style={{ padding: '8px 10px', color: 'var(--text-3)', fontSize: 12 }}>{s.unit || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Section>
              )}

              {/* Daily Collection Report inline */}
              {dcrData && (() => {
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
                  <div style={{ marginBottom: 16, border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
                    {/* Header */}
                    <div style={{
                      background: 'linear-gradient(90deg, #0f2744, #1e4d8c)',
                      padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    }}>
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 14, color: '#fff' }}>Daily Collection Report</div>
                        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>{callRows.length} entries · {fmtDate(date)}</div>
                      </div>
                      <div style={{ display: 'flex', gap: 10 }}>
                        {[
                          { label: 'Cash',   value: ds.totalCash,   color: '#a7f3d0' },
                          { label: 'Cheque', value: ds.totalCheque, color: '#c4b5fd' },
                          { label: 'Credit', value: ds.totalCredit, color: '#fca5a5' },
                        ].map(c => (
                          <div key={c.label} style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: 9, color: 'rgba(255,255,255,0.5)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 }}>{c.label}</div>
                            <div style={{ fontSize: 13, fontWeight: 800, color: c.color }}>{fmtMoney(c.value)}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Call sheet table */}
                    <div style={{ overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid var(--border)' }}>
                            {['#', 'Time', 'Shop', 'Type', 'Ref / Invoice', 'Bill Value', 'Cash', 'Cheque'].map(h => (
                              <th key={h} style={{ padding: '8px 12px', textAlign: ['Bill Value','Cash','Cheque'].includes(h) ? 'right' : 'left', fontWeight: 700, color: '#64748b', fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.05em', whiteSpace: 'nowrap' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {callRows.length === 0 ? (
                            <tr><td colSpan={8} style={{ textAlign: 'center', padding: 24, color: '#94a3b8' }}>No activity recorded for this date</td></tr>
                          ) : callRows.map((r, i) => {
                            const bc = BADGE[r.status] || { bg: '#f1f5f9', color: '#64748b' };
                            return (
                              <tr key={i} style={{ borderBottom: '1px solid var(--border)', background: i % 2 === 0 ? 'var(--bg-elevated)' : '#fafafa' }}>
                                <td style={{ padding: '8px 12px', color: '#94a3b8', fontSize: 11 }}>{i + 1}</td>
                                <td style={{ padding: '8px 12px', whiteSpace: 'nowrap', fontSize: 11 }}>{fmtTime(r.time)}</td>
                                <td style={{ padding: '8px 12px', fontWeight: 700 }}>{r.shopName}</td>
                                <td style={{ padding: '8px 12px' }}>
                                  <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 10, background: bc.bg, color: bc.color, fontSize: 10, fontWeight: 700 }}>{r.status}</span>
                                </td>
                                <td style={{ padding: '8px 12px', fontFamily: 'monospace', fontSize: 11, color: 'var(--text-3)' }}>{r.ref || '—'}</td>
                                <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: r.value > 0 ? 700 : 400, color: r.value > 0 ? 'var(--text-1)' : '#94a3b8' }}>{r.value > 0 ? fmtMoney(r.value) : '—'}</td>
                                <td style={{ padding: '8px 12px', textAlign: 'right', color: r.cash > 0 ? '#16a34a' : '#94a3b8', fontWeight: r.cash > 0 ? 700 : 400 }}>{r.cash > 0 ? fmtMoney(r.cash) : '—'}</td>
                                <td style={{ padding: '8px 12px', textAlign: 'right', color: r.cheque > 0 ? '#7c3aed' : '#94a3b8', fontWeight: r.cheque > 0 ? 700 : 400 }}>{r.cheque > 0 ? fmtMoney(r.cheque) : '—'}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                        {callRows.length > 0 && (
                          <tfoot>
                            <tr style={{ background: '#e2e8f0', borderTop: '2px solid #cbd5e1' }}>
                              <td colSpan={5} style={{ padding: '8px 12px', fontWeight: 800, fontSize: 12 }}>Total</td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 800 }}>{fmtMoney(ds.totalSale)}</td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 800, color: '#16a34a' }}>{fmtMoney(ds.totalCash)}</td>
                              <td style={{ padding: '8px 12px', textAlign: 'right', fontWeight: 800, color: '#7c3aed' }}>{fmtMoney(ds.totalCheque)}</td>
                            </tr>
                          </tfoot>
                        )}
                      </table>
                    </div>

                    {/* Cheques */}
                    {allCheques.length > 0 && (
                      <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)' }}>
                        <div style={{ fontWeight: 700, fontSize: 12, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8 }}>Cheques ({allCheques.length})</div>
                        {allCheques.map((c, i) => (
                          <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                            <div>
                              <span style={{ fontWeight: 700 }}>{c.cheque_number}</span>
                              <span style={{ color: 'var(--text-3)', marginLeft: 8 }}>{c.shop_name} · {c.bank || '—'} · Due {c.cheque_date?.slice(0, 10) || '—'}</span>
                            </div>
                            <span style={{ fontWeight: 800, color: '#7c3aed' }}>{fmtMoney(c.face_amount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Empty state */}
              {!sum.invoiceCount && !sum.lostCallCount && !sum.returnCount && !sum.preOrderCount && (
                <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)', border: '1px dashed var(--border)', borderRadius: 14 }}>
                  <div style={{ fontSize: 36, marginBottom: 12 }}>📋</div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>No activity recorded</div>
                  <div style={{ fontSize: 13, marginTop: 6 }}>
                    {isToday ? 'Nothing logged today for this rep' : `Nothing found for ${fmtDate(date)}`}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Layout>
  );
}
