import { useCallback, useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { backdateApi } from '../services/day8';
import { salespersonApi } from '../services/day7';

const LK = 'Asia/Colombo';

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: LK });
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true, timeZone: LK,
  });
}

const STATUS_STYLE = {
  pending:  { bg: '#fef3c7', color: '#d97706', label: 'Pending' },
  approved: { bg: '#d1fae5', color: '#059669', label: 'Approved' },
  rejected: { bg: '#fee2e2', color: '#ef4444', label: 'Rejected' },
};

export default function AdminReceiptBackdate() {
  const [requests, setRequests]     = useState([]);
  const [loading,  setLoading]      = useState(true);
  const [reps,     setReps]         = useState([]);
  const [filterRep,    setFilterRep]    = useState('');
  const [filterStatus, setFilterStatus] = useState('pending');
  const [rejectModal,  setRejectModal]  = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    const params = {};
    if (filterRep)    params.repId  = filterRep;
    if (filterStatus) params.status = filterStatus;
    backdateApi.adminList(params)
      .then(r => setRequests(r.data.requests || []))
      .catch(() => setRequests([]))
      .finally(() => setLoading(false));
  }, [filterRep, filterStatus]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    salespersonApi.list({ is_active: 'true' })
      .then(r => setReps(r.data.salespersons || []))
      .catch(() => {});
  }, []);

  async function handleApprove(id) {
    setSaving(true); setErr('');
    try {
      await backdateApi.adminApprove(id);
      setRequests(prev => prev.map(r => r.id === id ? { ...r, backdate_status: 'approved' } : r));
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Approve failed');
    } finally { setSaving(false); }
  }

  async function handleReject() {
    if (!rejectModal || !rejectReason.trim()) return;
    setSaving(true); setErr('');
    try {
      await backdateApi.adminReject(rejectModal.id, rejectReason.trim());
      setRequests(prev => prev.map(r =>
        r.id === rejectModal.id
          ? { ...r, backdate_status: 'rejected', backdate_rejection_reason: rejectReason.trim() }
          : r
      ));
      setRejectModal(null); setRejectReason('');
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Reject failed');
    } finally { setSaving(false); }
  }

  const pendingCount  = requests.filter(r => r.backdate_status === 'pending').length;
  const approvedCount = requests.filter(r => r.backdate_status === 'approved').length;
  const rejectedCount = requests.filter(r => r.backdate_status === 'rejected').length;

  return (
    <Layout title="Receipt Backdate Approvals">
      <div style={{ maxWidth: 1000, margin: '0 auto', paddingBottom: 32 }}>

        {/* Summary cards */}
        <div style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
          {[
            { label: 'Pending',  value: pendingCount,  color: '#d97706', bg: '#fef3c7' },
            { label: 'Approved', value: approvedCount, color: '#059669', bg: '#d1fae5' },
            { label: 'Rejected', value: rejectedCount, color: '#ef4444', bg: '#fee2e2' },
          ].map(s => (
            <div key={s.label} style={{ flex: 1, background: s.bg, borderRadius: 12, padding: '14px 16px', textAlign: 'center' }}>
              <div style={{ fontSize: 26, fontWeight: 800, color: s.color }}>{s.value}</div>
              <div style={{ fontSize: 12, fontWeight: 600, color: s.color, opacity: 0.85, marginTop: 2 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {err && <div className="alert alert-error" style={{ marginBottom: 14 }}>{err}</div>}

        {/* Filters */}
        <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 12, padding: '14px 16px', marginBottom: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <div style={{ flex: '1 1 160px' }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', display: 'block', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.4 }}>Rep</label>
              <select value={filterRep} onChange={e => setFilterRep(e.target.value)}
                style={{ width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13, background: 'var(--bg-card)', color: 'var(--text-1)' }}>
                <option value="">All Reps</option>
                {reps.map(r => <option key={r.id} value={r.id}>{r.full_name || r.name}</option>)}
              </select>
            </div>
            <div style={{ flex: '1 1 140px' }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', display: 'block', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.4 }}>Status</label>
              <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}
                style={{ width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13, background: 'var(--bg-card)', color: 'var(--text-1)' }}>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="">All</option>
              </select>
            </div>
            <button onClick={() => { setFilterRep(''); setFilterStatus('pending'); }}
              style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-2)', fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
              Reset
            </button>
          </div>
        </div>

        {/* Table */}
        <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>Loading…</div>
          ) : requests.length === 0 ? (
            <div style={{ padding: 48, textAlign: 'center' }}>
              <div style={{ fontSize: 36, marginBottom: 10 }}>📅</div>
              <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-1)', marginBottom: 6 }}>No backdate requests</div>
              <div style={{ fontSize: 13, color: 'var(--text-3)' }}>Requests appear here when reps submit a receipt with a past date</div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 700 }}>
                <thead>
                  <tr style={{ background: 'var(--bg-base)', borderBottom: '2px solid var(--border)' }}>
                    {['Receipt #', 'Rep', 'Shop', 'Submitted', 'Requested Date', 'Amount', 'Status', ''].map(h => (
                      <th key={h} style={{ padding: '10px 14px', fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textAlign: 'left', textTransform: 'uppercase', letterSpacing: 0.4 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {requests.map((r, i) => {
                    const st = STATUS_STYLE[r.backdate_status] || STATUS_STYLE.pending;
                    return (
                      <tr key={r.id} style={{ borderBottom: '1px solid var(--border)', background: i % 2 === 0 ? 'transparent' : 'rgba(0,0,0,0.015)' }}>
                        <td style={{ padding: '11px 14px', fontFamily: 'monospace', fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{r.receipt_number}</td>
                        <td style={{ padding: '11px 14px', fontSize: 13, fontWeight: 600, color: 'var(--text-1)' }}>{r.rep_name || '—'}</td>
                        <td style={{ padding: '11px 14px', fontSize: 13, color: 'var(--text-1)' }}>{r.shop_name || '—'}</td>
                        <td style={{ padding: '11px 14px', fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{fmtDateTime(r.created_at)}</td>
                        <td style={{ padding: '11px 14px', fontSize: 13, fontWeight: 600, color: '#1e40af', whiteSpace: 'nowrap' }}>{fmtDate(r.backdate_requested_date)}</td>
                        <td style={{ padding: '11px 14px', fontSize: 13, color: 'var(--text-1)', whiteSpace: 'nowrap' }}>
                          Rs {Number(r.total_applied || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </td>
                        <td style={{ padding: '11px 14px' }}>
                          <span style={{ display: 'inline-block', padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700, background: st.bg, color: st.color }}>
                            {st.label}
                          </span>
                          {r.backdate_status === 'approved' && r.approved_by_name && (
                            <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>by {r.approved_by_name}</div>
                          )}
                          {r.backdate_status === 'rejected' && r.backdate_rejection_reason && (
                            <div style={{ fontSize: 11, color: '#ef4444', marginTop: 3, fontStyle: 'italic' }} title={r.backdate_rejection_reason}>
                              {String(r.backdate_rejection_reason).length > 40
                                ? `${String(r.backdate_rejection_reason).slice(0, 40)}…`
                                : r.backdate_rejection_reason}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '11px 14px', whiteSpace: 'nowrap' }}>
                          {r.backdate_status === 'pending' && (
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button disabled={saving} onClick={() => handleApprove(r.id)}
                                style={{ fontSize: 11, fontWeight: 700, color: '#059669', background: '#d1fae5', border: 'none', borderRadius: 6, padding: '5px 10px', cursor: 'pointer', opacity: saving ? 0.6 : 1 }}>
                                ✓ Approve
                              </button>
                              <button disabled={saving} onClick={() => { setRejectModal({ id: r.id, receiptNumber: r.receipt_number }); setRejectReason(''); }}
                                style={{ fontSize: 11, fontWeight: 700, color: '#ef4444', background: '#fee2e2', border: 'none', borderRadius: 6, padding: '5px 10px', cursor: 'pointer', opacity: saving ? 0.6 : 1 }}>
                                ✗ Reject
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Reject reason modal */}
      {rejectModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(11,15,26,0.8)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
          onClick={e => e.target === e.currentTarget && setRejectModal(null)}>
          <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: 18, padding: 28, width: '100%', maxWidth: 400, boxShadow: '0 32px 80px rgba(0,0,0,0.55)' }}>
            <h3 style={{ margin: '0 0 6px', fontSize: 17, fontWeight: 700 }}>Reject Backdate</h3>
            <p style={{ fontSize: 13, color: 'var(--text-2)', margin: '0 0 14px' }}>
              Rejecting <strong>{rejectModal.receiptNumber}</strong> — the receipt date reverts to today. Enter a reason.
            </p>
            <textarea className="form-textarea" rows={3} placeholder="Rejection reason (required)…"
              value={rejectReason} onChange={e => setRejectReason(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box' }} />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 14 }}>
              <button className="btn btn-ghost" onClick={() => { setRejectModal(null); setRejectReason(''); }}>Cancel</button>
              <button className="btn btn-danger" disabled={!rejectReason.trim() || saving} onClick={handleReject}>
                {saving ? 'Saving…' : 'Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
