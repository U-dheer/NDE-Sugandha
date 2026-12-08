import { useEffect, useState, useCallback } from 'react';
import Layout from '../components/Layout';
import api from '../services/api';
import { financeApi } from '../services/finance';
import { salespersonApi } from '../services/day7';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { downloadBlob } from './financeShared';

const LK = 'Asia/Colombo';
function fmtMoney(n) { return 'Rs. ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtDate(d)  { if (!d) return '—'; return new Date(String(d).slice(0,10) + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
function fmtDT(d)    { if (!d) return '—'; return new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: LK }); }

const STATUS = {
  missing:  { cls: 'badge-neutral', label: 'Open'      },
  open:     { cls: 'badge-warning', label: 'Pending'   },
  approved: { cls: 'badge-success', label: 'Approved'  },
  rejected: { cls: 'badge-error',   label: 'Rejected'  },
};

export default function FinanceHandovers() {
  const toast   = useToast();
  const confirm = useConfirm();

  const [handovers,   setHandovers]   = useState([]);
  const [breakdown,   setBreakdown]   = useState([]);
  const [outstanding, setOutstanding] = useState([]);
  const [reps,        setReps]        = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [detail,      setDetail]      = useState(null);
  const [detailOpen,  setDetailOpen]  = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);

  const [filterStatus, setFilterStatus] = useState('');
  const [filterFrom,   setFilterFrom]   = useState('');
  const [filterTo,     setFilterTo]     = useState('');
  const [filterRepId,  setFilterRepId]  = useState('');

  const [rejectId,     setRejectId]     = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejecting,    setRejecting]    = useState(false);

  const [adjId,     setAdjId]     = useState(null);
  const [adjAmt,    setAdjAmt]    = useState('');
  const [adjNotes,  setAdjNotes]  = useState('');
  const [adjSaving, setAdjSaving] = useState(false);
  const [exporting, setExporting] = useState(false);

  const filterParams = useCallback(() => {
    const params = {};
    if (filterStatus) params.status = filterStatus;
    if (filterFrom)   params.from   = filterFrom;
    if (filterTo)     params.to     = filterTo;
    if (filterRepId)  params.rep_id = filterRepId;
    return params;
  }, [filterStatus, filterFrom, filterTo, filterRepId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = filterParams();
      const [listRes, breakdownRes, outstandingRes] = await Promise.all([
        api.get('/finance/handovers', { params }),
        api.get('/finance/handovers/breakdown', { params: { from: params.from, to: params.to, rep_id: params.rep_id } }),
        api.get('/finance/handovers/outstanding', { params: { rep_id: params.rep_id, from: params.from, to: params.to } }),
      ]);
      setHandovers(listRes.data.handovers || []);
      setBreakdown(breakdownRes.data.breakdown || []);
      setOutstanding(outstandingRes.data.days || []);
    } catch { toast('Failed to load handovers', 'error'); }
    finally { setLoading(false); }
  }, [filterParams]); // eslint-disable-line

  useEffect(() => {
    salespersonApi.list({ is_active: 'true' })
      .then(r => setReps(r.data.salespersons || []))
      .catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  async function openDetail(id) {
    setDetailLoading(true);
    setDetailOpen(true);
    setDetail(null);
    try {
      const res = await api.get(`/finance/handovers/${id}`);
      setDetail(res.data);
    } catch { toast('Failed to load detail', 'error'); setDetailOpen(false); }
    finally { setDetailLoading(false); }
  }

  async function handleApprove(id) {
    const ok = await confirm({ title: 'Approve Handover?', message: 'Confirm that you have received the cash and cheques from the rep.' });
    if (!ok) return;
    try {
      await api.patch(`/finance/handovers/${id}/approve`);
      toast('Handover approved', 'success');
      load();
      setDetailOpen(false);
    } catch (err) { toast(err.response?.data?.message || 'Approve failed', 'error'); }
  }

  async function handleReject() {
    if (!rejectReason.trim()) return;
    setRejecting(true);
    try {
      await api.patch(`/finance/handovers/${rejectId}/reject`, { reason: rejectReason.trim() });
      toast('Handover rejected — rep notified', 'success');
      setRejectId(null); setRejectReason('');
      load();
      setDetailOpen(false);
    } catch (err) { toast(err.response?.data?.message || 'Reject failed', 'error'); }
    finally { setRejecting(false); }
  }

  async function handleTempAdj() {
    if (!adjAmt || isNaN(Number(adjAmt))) return;
    setAdjSaving(true);
    try {
      await api.post(`/finance/handovers/${adjId}/temp-adjustment`, { amount: Number(adjAmt), notes: adjNotes.trim() || null });
      toast('Temp adjustment saved', 'success');
      setAdjId(null); setAdjAmt(''); setAdjNotes('');
      if (detail?.handover?.id === adjId) {
        const res = await api.get(`/finance/handovers/${adjId}`);
        setDetail(res.data);
      }
      load();
    } catch (err) { toast(err.response?.data?.message || 'Save failed', 'error'); }
    finally { setAdjSaving(false); }
  }

  async function handleExport(format) {
    setExporting(true);
    try {
      const res = await financeApi.exportHandoverReport(filterParams(), format);
      downloadBlob(res.data, format === 'pdf' ? 'rep-cash-handover-report.pdf' : 'rep-cash-handover-report.xlsx');
    } catch { toast('Export failed', 'error'); }
    finally { setExporting(false); }
  }

  const dailyRows = [
    ...handovers.map(h => ({ ...h, key: `h-${h.id}`, isOutstanding: false })),
    ...outstanding.map(d => ({
      key: `o-${d.salesperson_id}-${d.handover_date}`,
      handover_date: d.handover_date,
      rep_name: d.rep_name,
      rep_number: d.rep_number,
      total_cash_system: d.cash_system,
      total_cash_actual: null,
      variance: null,
      cheque_count: d.cheque_count,
      status: 'missing',
      submitted_at: null,
      isOutstanding: true,
    })),
  ].sort((a, b) => (a.handover_date < b.handover_date ? 1 : a.handover_date > b.handover_date ? -1 : 0));

  const pendingCount = handovers.filter(h => h.status === 'open').length;
  const reportTotals = breakdown.reduce((acc, row) => ({
    handovers: acc.handovers + Number(row.handover_count || 0),
    cashSystem: acc.cashSystem + Number(row.total_cash_system || 0),
    cashActual: acc.cashActual + Number(row.total_cash_actual || 0),
    variance: acc.variance + Number(row.total_variance || 0),
    shortage: acc.shortage + Number(row.total_shortage || 0),
    shortageDays: acc.shortageDays + Number(row.shortage_count || 0),
    cheques: acc.cheques + Number(row.total_cheque_system || 0),
    tempAdj: acc.tempAdj + Number(row.total_temp_adj || 0),
  }), { handovers: 0, cashSystem: 0, cashActual: 0, variance: 0, shortage: 0, shortageDays: 0, cheques: 0, tempAdj: 0 });

  return (
    <Layout title="Cash Handovers">

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>
            Cash &amp; Cheque Handovers
            {pendingCount > 0 && (
              <span className="badge badge-warning" style={{ marginLeft: 10, verticalAlign: 'middle', fontSize: 12 }}>
                {pendingCount} pending
              </span>
            )}
          </h2>
          <p>Review and confirm daily cash and cheque submissions from field reps</p>
        </div>
      </div>

      {/* ── Filter bar ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="form-select" value={filterStatus} onChange={e => setFilterStatus(e.target.value)} style={{ minWidth: 150 }}>
            <option value="">All Statuses</option>
            <option value="open">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
          <input type="date" className="form-input" value={filterFrom} onChange={e => setFilterFrom(e.target.value)} style={{ width: 150 }} />
          <input type="date" className="form-input" value={filterTo}   onChange={e => setFilterTo(e.target.value)}   style={{ width: 150 }} />
          <button className="btn btn-primary btn-sm" onClick={load}>Filter</button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={exporting || loading}
            onClick={() => handleExport('pdf')}
          >
            Print
          </button>
          <select
            className="form-select"
            value={filterRepId}
            onChange={e => setFilterRepId(e.target.value)}
            style={{ minWidth: 180, marginLeft: 'auto' }}
          >
            <option value="">All Reps</option>
            {reps.map(r => (
              <option key={r.id} value={r.id}>
                {r.full_name || r.username}{r.rep_number ? ` (#${r.rep_number})` : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* ── Rep-wise summary report ── */}
      {!loading && breakdown.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 16 }}>
          <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Rep-wise Summary</div>
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                Full collection report with cash shortages for the selected period
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="badge badge-neutral">{reportTotals.handovers} handover{reportTotals.handovers !== 1 ? 's' : ''}</span>
              {reportTotals.shortageDays > 0 && (
                <span className="badge badge-error">{reportTotals.shortageDays} shortage day{reportTotals.shortageDays !== 1 ? 's' : ''}</span>
              )}
              {Math.abs(reportTotals.shortage) > 0.01 && (
                <span className="badge badge-error">Total shortage {fmtMoney(reportTotals.shortage)}</span>
              )}
              <button type="button" className="btn btn-secondary btn-sm" disabled={exporting || loading} onClick={() => handleExport('xlsx')}>Excel</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={exporting || loading} onClick={() => handleExport('pdf')}>PDF</button>
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Rep</th>
                  <th style={{ textAlign: 'center' }}>Handovers</th>
                  <th style={{ textAlign: 'right' }}>Cash (System)</th>
                  <th style={{ textAlign: 'right' }}>Cash (Actual)</th>
                  <th style={{ textAlign: 'right' }}>Variance</th>
                  <th style={{ textAlign: 'right' }}>Cash Shortage</th>
                  <th style={{ textAlign: 'right' }}>Temp Adj.</th>
                  <th style={{ textAlign: 'right' }}>Cheques</th>
                  <th style={{ textAlign: 'center' }}>Approved</th>
                  <th style={{ textAlign: 'center' }}>Pending</th>
                  <th style={{ textAlign: 'center' }}>Rejected</th>
                  <th style={{ width: 90 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {breakdown.map(row => {
                  const variance = Number(row.total_variance || 0);
                  const shortage = Number(row.total_shortage || 0);
                  const tempAdj  = Number(row.total_temp_adj || 0);
                  return (
                    <tr key={row.salesperson_id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--accent)', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
                            {row.rep_name?.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>{row.rep_name}</div>
                            {row.rep_number && <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>#{row.rep_number}</div>}
                          </div>
                        </div>
                      </td>
                      <td style={{ textAlign: 'center' }}>{row.handover_count}</td>
                      <td style={{ textAlign: 'right' }}><span className="mono" style={{ fontSize: 13 }}>{fmtMoney(row.total_cash_system)}</span></td>
                      <td style={{ textAlign: 'right' }}><span className="mono" style={{ fontWeight: 700, fontSize: 13 }}>{fmtMoney(row.total_cash_actual)}</span></td>
                      <td style={{ textAlign: 'right' }}>
                        <span className="mono" style={{ fontWeight: 700, fontSize: 13, color: variance < -0.01 ? 'var(--error)' : variance > 0.01 ? 'var(--success)' : 'var(--text-3)' }}>
                          {Math.abs(variance) < 0.01 ? '—' : `${variance > 0 ? '+' : ''}${fmtMoney(variance)}`}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {shortage > 0.01 ? (
                          <span className="mono" style={{ fontWeight: 700, fontSize: 13, color: 'var(--error)' }}>
                            {fmtMoney(shortage)}
                            <span style={{ display: 'block', fontSize: 10, fontWeight: 600, color: 'var(--text-3)' }}>
                              {row.shortage_count} day{Number(row.shortage_count) !== 1 ? 's' : ''}
                            </span>
                          </span>
                        ) : <span className="text-muted">—</span>}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {tempAdj > 0.01
                          ? <span className="mono" style={{ fontSize: 13, color: 'var(--warning)' }}>{fmtMoney(tempAdj)}</span>
                          : <span className="text-muted">—</span>}
                      </td>
                      <td style={{ textAlign: 'right' }}><span className="mono" style={{ fontSize: 13 }}>{fmtMoney(row.total_cheque_system)}</span></td>
                      <td style={{ textAlign: 'center' }}>{row.approved_count}</td>
                      <td style={{ textAlign: 'center' }}>{row.pending_count}</td>
                      <td style={{ textAlign: 'center' }}>{row.rejected_count}</td>
                      <td>
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={() => setFilterRepId(String(row.salesperson_id))}
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {breakdown.length > 1 && (
                  <tr style={{ background: 'var(--bg-hover)', fontWeight: 700 }}>
                    <td>Total</td>
                    <td style={{ textAlign: 'center' }}>{reportTotals.handovers}</td>
                    <td style={{ textAlign: 'right' }}><span className="mono">{fmtMoney(reportTotals.cashSystem)}</span></td>
                    <td style={{ textAlign: 'right' }}><span className="mono">{fmtMoney(reportTotals.cashActual)}</span></td>
                    <td style={{ textAlign: 'right' }}>
                      <span className="mono" style={{ color: reportTotals.variance < -0.01 ? 'var(--error)' : reportTotals.variance > 0.01 ? 'var(--success)' : undefined }}>
                        {Math.abs(reportTotals.variance) < 0.01 ? '—' : `${reportTotals.variance > 0 ? '+' : ''}${fmtMoney(reportTotals.variance)}`}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <span className="mono" style={{ color: reportTotals.shortage > 0.01 ? 'var(--error)' : undefined }}>
                        {reportTotals.shortage > 0.01 ? fmtMoney(reportTotals.shortage) : '—'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <span className="mono">{reportTotals.tempAdj > 0.01 ? fmtMoney(reportTotals.tempAdj) : '—'}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}><span className="mono">{fmtMoney(reportTotals.cheques)}</span></td>
                    <td colSpan={4} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── Daily detail table ── */}
      {filterRepId && (
        <div style={{ marginBottom: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 13, color: 'var(--text-3)' }}>
            Daily handovers for <strong style={{ color: 'var(--text)' }}>
              {reps.find(r => String(r.id) === filterRepId)?.full_name || breakdown[0]?.rep_name || 'selected rep'}
            </strong>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={() => setFilterRepId('')}>Clear rep filter</button>
        </div>
      )}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Rep</th>
                <th style={{ textAlign: 'right' }}>Cash (System)</th>
                <th style={{ textAlign: 'right' }}>Cash (Actual)</th>
                <th style={{ textAlign: 'right' }}>Variance</th>
                <th style={{ textAlign: 'center' }}>Cheques</th>
                <th style={{ textAlign: 'center' }}>Status</th>
                <th>Submitted</th>
                <th style={{ width: 160 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} style={{ textAlign: 'center', padding: 48 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, color: 'var(--text-3)' }}>
                    <div className="spinner" /> Loading…
                  </div>
                </td></tr>
              ) : dailyRows.length === 0 ? (
                <tr><td colSpan={9} className="table-empty">No handovers found</td></tr>
              ) : dailyRows.map(h => {
                const v  = h.variance == null ? null : Number(h.variance);
                const st = STATUS[h.status] || STATUS.open;
                return (
                  <tr key={h.key} style={h.isOutstanding ? { background: 'rgba(239,68,68,0.04)' } : undefined}>
                    <td><span className="text-strong">{fmtDate(h.handover_date)}</span></td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--accent)', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
                          {h.rep_name?.split(' ').map(w => w[0]).slice(0,2).join('').toUpperCase()}
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 13 }}>{h.rep_name}</div>
                          {h.rep_number && <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>#{h.rep_number}</div>}
                        </div>
                      </div>
                    </td>
                    <td style={{ textAlign: 'right' }}><span className="mono" style={{ fontSize: 13 }}>{fmtMoney(h.total_cash_system)}</span></td>
                    <td style={{ textAlign: 'right' }}>
                      {h.isOutstanding
                        ? <span className="text-muted">—</span>
                        : <span className="mono" style={{ fontWeight: 700, fontSize: 13 }}>{fmtMoney(h.total_cash_actual)}</span>}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      {v == null ? <span className="text-muted">—</span> : (
                        <span className="mono" style={{ fontWeight: 700, fontSize: 13, color: v < -0.01 ? 'var(--error)' : v > 0.01 ? 'var(--success)' : 'var(--text-3)' }}>
                          {Math.abs(v) < 0.01 ? '—' : `${v > 0 ? '+' : ''}${fmtMoney(v)}`}
                          {v < -0.01 && <span style={{ display: 'block', fontSize: 10, fontWeight: 600 }}>shortage</span>}
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      {Number(h.cheque_count) > 0
                        ? <span className="badge badge-info">{h.cheque_count} cheque{h.cheque_count > 1 ? 's' : ''}</span>
                        : <span className="text-muted">—</span>}
                    </td>
                    <td style={{ textAlign: 'center' }}>
                      <span className={`badge ${st.cls}`}>{st.label}</span>
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--text-3)' }}>{fmtDT(h.submitted_at)}</td>
                    <td>
                      {h.isOutstanding ? (
                        <span className="text-muted" style={{ fontSize: 12 }}>Not submitted</span>
                      ) : (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button className="btn btn-ghost btn-sm" onClick={() => openDetail(h.id)}>View</button>
                        {h.status === 'open' && (
                          <>
                            <button className="btn btn-success btn-sm" onClick={() => handleApprove(h.id)}>Approve</button>
                            <button className="btn btn-danger btn-sm" onClick={() => { setRejectId(h.id); setRejectReason(''); }}>Reject</button>
                          </>
                        )}
                      </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Detail drawer ── */}
      {detailOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setDetailOpen(false)}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">
                {detail ? `${detail.handover.rep_name} · ${fmtDate(detail.handover.handover_date)}` : 'Handover Detail'}
              </span>
              <button className="drawer-close" onClick={() => setDetailOpen(false)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>

            <div className="drawer-body">
              {detailLoading && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 48, color: 'var(--text-3)', gap: 10 }}>
                  <div className="spinner" /> Loading…
                </div>
              )}

              {detail && !detailLoading && (
                <>
                  {/* Status row */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span className={`badge ${STATUS[detail.handover.status]?.cls || 'badge-warning'}`} style={{ fontSize: 13, padding: '4px 12px' }}>
                      {STATUS[detail.handover.status]?.label || detail.handover.status}
                    </span>
                    {detail.handover.is_manual && <span className="badge badge-neutral">Manual</span>}
                  </div>

                  {/* Collection breakdown */}
                  <Section title="Collection Breakdown">
                    <Row label="Invoice Cash (System)"  value={fmtMoney(detail.handover.invoice_cash_system)} />
                    <Row label="Receipt Cash (System)"  value={fmtMoney(detail.handover.receipt_cash_system)} />
                    <Row label="Total Cash (System)"    value={fmtMoney(detail.handover.total_cash_system)} bold />
                    <div style={{ margin: '8px 0', borderTop: '1px dashed var(--border)' }} />
                    <Row label="Invoice Cash (Actual)"  value={fmtMoney(detail.handover.invoice_cash_actual)} />
                    <Row label="Receipt Cash (Actual)"  value={fmtMoney(detail.handover.receipt_cash_actual)} />
                    <Row label="Total Cash (Actual)"    value={fmtMoney(detail.handover.total_cash_actual)} bold />
                    <div style={{ margin: '8px 0', borderTop: '1px dashed var(--border)' }} />
                    <Row
                      label="Variance"
                      value={Math.abs(Number(detail.handover.variance)) < 0.01 ? 'None' : `${Number(detail.handover.variance) > 0 ? '+' : ''}${fmtMoney(detail.handover.variance)}`}
                      color={Number(detail.handover.variance) < -0.01 ? 'var(--error)' : Number(detail.handover.variance) > 0.01 ? 'var(--success)' : undefined}
                      bold
                    />
                    {Number(detail.handover.total_cheque_system) > 0 && (
                      <Row label="Cheques (System)" value={fmtMoney(detail.handover.total_cheque_system)} />
                    )}
                  </Section>

                  {/* Cheques */}
                  {detail.cheques?.length > 0 && (
                    <Section title={`Cheques (${detail.cheques.filter(c => c.included).length} included)`}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {detail.cheques.map(c => (
                          <div key={c.cheque_id} style={{
                            display: 'flex', alignItems: 'center', gap: 10,
                            padding: '8px 10px', borderRadius: 'var(--r-md)',
                            background: c.included ? 'var(--bg-hover)' : 'transparent',
                            border: '1px solid var(--border)',
                            opacity: c.included ? 1 : 0.4,
                          }}>
                            <span style={{ fontSize: 16, flexShrink: 0 }}>{c.included ? '☑' : '☐'}</span>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div className="mono" style={{ fontWeight: 700, fontSize: 13 }}>{c.cheque_number}</div>
                              <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1 }}>
                                {c.bank} · Due {c.cheque_date ? new Date(c.cheque_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—'}
                                {c.invoice_number && ` · ${c.invoice_number}`}
                              </div>
                            </div>
                            <span className="mono" style={{ fontWeight: 700, fontSize: 13, flexShrink: 0 }}>{fmtMoney(c.face_amount)}</span>
                          </div>
                        ))}
                      </div>
                    </Section>
                  )}

                  {/* Rep message */}
                  {detail.handover.rep_message && (
                    <Section title="Rep Message">
                      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6 }}>{detail.handover.rep_message}</p>
                    </Section>
                  )}

                  {/* Rejection reason */}
                  {detail.handover.rejection_reason && (
                    <Section title="Rejection Reason">
                      <p style={{ margin: 0, fontSize: 13, color: 'var(--error)', lineHeight: 1.6 }}>{detail.handover.rejection_reason}</p>
                    </Section>
                  )}

                  {/* Temp adjustment */}
                  {detail.handover.temp_adj_amount && (
                    <Section title="Temp Adjustment">
                      <Row label="Amount" value={fmtMoney(detail.handover.temp_adj_amount)} bold />
                      {detail.handover.temp_adj_notes && <Row label="Notes" value={detail.handover.temp_adj_notes} />}
                      <Row label="By" value={detail.handover.temp_adj_by_name || '—'} />
                      <Row label="At" value={fmtDT(detail.handover.temp_adj_at)} />
                    </Section>
                  )}

                  {/* Review info */}
                  {detail.handover.reviewed_at && (
                    <Section title="Review">
                      <Row label="Reviewed By" value={detail.handover.reviewed_by_name || '—'} />
                      <Row label="Reviewed At" value={fmtDT(detail.handover.reviewed_at)} />
                    </Section>
                  )}
                </>
              )}
            </div>

            {/* Drawer footer actions */}
            {detail && !detailLoading && detail.handover.status === 'open' && (
              <div className="drawer-footer" style={{ flexDirection: 'column', gap: 8 }}>
                <button className="btn btn-success" style={{ width: '100%' }} onClick={() => handleApprove(detail.handover.id)}>
                  Approve Handover
                </button>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-danger" style={{ flex: 1 }} onClick={() => { setRejectId(detail.handover.id); setRejectReason(''); }}>
                    Reject
                  </button>
                  {Number(detail.handover.variance) < -0.01 && !detail.handover.temp_adj_amount && (
                    <button className="btn btn-warning" style={{ flex: 1 }} onClick={() => { setAdjId(detail.handover.id); setAdjAmt(String(Math.abs(Number(detail.handover.variance)).toFixed(2))); setAdjNotes(''); }}>
                      Temp Adjustment
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Reject modal ── */}
      {rejectId && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setRejectId(null)}>
          <div className="modal">
            <div className="modal-header">
              <span className="modal-title">Reject Handover</span>
              <button className="drawer-close" onClick={() => setRejectId(null)}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-3)', lineHeight: 1.6 }}>
                Provide a reason. The rep will see this and can reset and resubmit.
              </p>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Rejection Reason *</label>
                <textarea
                  className="form-input"
                  value={rejectReason}
                  onChange={e => setRejectReason(e.target.value)}
                  placeholder="Enter rejection reason…"
                  rows={4}
                  style={{ resize: 'none', fontFamily: 'inherit' }}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setRejectId(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={handleReject} disabled={rejecting || !rejectReason.trim()}>
                {rejecting ? <><div className="spinner" /> Rejecting…</> : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Temp adjustment modal ── */}
      {adjId && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setAdjId(null)}>
          <div className="modal">
            <div className="modal-header">
              <span className="modal-title">Temp Adjustment — Shortage</span>
              <button className="drawer-close" onClick={() => setAdjId(null)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-3)', lineHeight: 1.6 }}>
                Record a temporary adjustment to cover the shortage. This parks the gap in a suspense entry until the rep settles it.
              </p>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Amount (Rs.) *</label>
                <input type="number" min="0" step="0.01" className="form-input" value={adjAmt} onChange={e => setAdjAmt(e.target.value)} style={{ fontFamily: 'monospace', fontSize: 16 }} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Notes (optional)</label>
                <textarea className="form-input" value={adjNotes} onChange={e => setAdjNotes(e.target.value)} placeholder="e.g. Deduct from next salary, will settle tomorrow…" rows={3} style={{ resize: 'none', fontFamily: 'inherit' }} />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setAdjId(null)}>Cancel</button>
              <button className="btn btn-warning" onClick={handleTempAdj} disabled={adjSaving || !adjAmt}>
                {adjSaving ? <><div className="spinner" /> Saving…</> : 'Save Adjustment'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}

function Section({ title, children }) {
  return (
    <div>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 8 }}>{title}</div>
      <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 'var(--r-lg)', padding: '10px 14px' }}>
        {children}
      </div>
    </div>
  );
}

function Row({ label, value, bold, color }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 0', fontSize: 13 }}>
      <span style={{ color: 'var(--text-3)' }}>{label}</span>
      <span className="mono" style={{ fontWeight: bold ? 700 : 500, color: color || 'var(--text)' }}>{value}</span>
    </div>
  );
}
