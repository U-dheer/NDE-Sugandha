import { useEffect, useState, useCallback } from 'react';
import Layout from '../components/Layout';
import api from '../services/api';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';

const LK = 'Asia/Colombo';
function todayIso() { return new Date().toLocaleDateString('en-CA', { timeZone: LK }); }
function fmtMoney(n) { return 'Rs. ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtDate(d) { if (!d) return '—'; return new Date(String(d).slice(0,10) + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
function fmtDT(d) { if (!d) return '—'; return new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: LK }); }

export default function FinanceCashAdvances() {
  const toast   = useToast();
  const confirm = useConfirm();

  const [tab, setTab] = useState('float');

  // ── Float Settings state ──
  const [settings,     setSettings]     = useState([]);
  const [settingsLoad, setSettingsLoad] = useState(true);
  const [editId,       setEditId]       = useState(null);
  const [editAmt,      setEditAmt]      = useState('');
  const [savingEdit,   setSavingEdit]   = useState(false);

  // ── Bulk set modal ──
  const [bulkModal,  setBulkModal]  = useState(false);
  const [bulkAmt,    setBulkAmt]    = useState('');
  const [savingBulk, setSavingBulk] = useState(false);

  // ── Daily Advances state ──
  const [advances,    setAdvances]    = useState([]);
  const [advLoad,     setAdvLoad]     = useState(true);
  const [advFilter,   setAdvFilter]   = useState({ from: '', to: '', rep_id: '' });

  // ── Issue single modal ──
  const [issueModal,  setIssueModal]  = useState(false);
  const [issueRep,    setIssueRep]    = useState('');
  const [issueDate,   setIssueDate]   = useState(todayIso());
  const [issueAmt,    setIssueAmt]    = useState('');
  const [issueNotes,  setIssueNotes]  = useState('');
  const [issueSaving, setIssueSaving] = useState(false);

  // ── Bulk issue modal ──
  const [bulkIssueModal,   setBulkIssueModal]   = useState(false);
  const [bulkIssueDate,    setBulkIssueDate]    = useState(todayIso());
  const [bulkIssueAmt,     setBulkIssueAmt]     = useState('');
  const [bulkIssueSaving,  setBulkIssueSaving]  = useState(false);

  const loadSettings = useCallback(async () => {
    setSettingsLoad(true);
    try {
      const res = await api.get('/finance/float-settings');
      setSettings(res.data.settings || []);
    } catch { toast('Failed to load float settings', 'error'); }
    finally { setSettingsLoad(false); }
  }, []); // eslint-disable-line

  const loadAdvances = useCallback(async () => {
    setAdvLoad(true);
    try {
      const params = {};
      if (advFilter.from)   params.from   = advFilter.from;
      if (advFilter.to)     params.to     = advFilter.to;
      if (advFilter.rep_id) params.rep_id = advFilter.rep_id;
      const res = await api.get('/finance/cash-advances', { params });
      setAdvances(res.data.advances || []);
    } catch { toast('Failed to load advances', 'error'); }
    finally { setAdvLoad(false); }
  }, [advFilter]); // eslint-disable-line

  useEffect(() => { loadSettings(); }, [loadSettings]);
  useEffect(() => { if (tab === 'advances') loadAdvances(); }, [tab, loadAdvances]);

  async function saveFloatEdit(spId) {
    setSavingEdit(true);
    try {
      await api.patch(`/finance/float-settings/${spId}`, { float_amount: parseFloat(editAmt) || 0 });
      toast('Float updated', 'success');
      setEditId(null);
      loadSettings();
    } catch (err) { toast(err.response?.data?.message || 'Save failed', 'error'); }
    finally { setSavingEdit(false); }
  }

  async function saveBulkFloat() {
    if (!bulkAmt || isNaN(Number(bulkAmt))) return;
    const ok = await confirm({
      title: 'Set Float for All Reps',
      message: `Set permanent float to ${fmtMoney(bulkAmt)} for ALL active reps. Continue?`,
      confirmLabel: 'Set All',
    });
    if (!ok) return;
    setSavingBulk(true);
    try {
      const res = await api.post('/finance/float-settings/bulk', { float_amount: parseFloat(bulkAmt) });
      toast(`Updated ${res.data.updated} reps`, 'success');
      setBulkModal(false); setBulkAmt('');
      loadSettings();
    } catch (err) { toast(err.response?.data?.message || 'Bulk save failed', 'error'); }
    finally { setSavingBulk(false); }
  }

  async function handleIssueAdvance() {
    if (!issueRep || !issueDate || !issueAmt) return;
    setIssueSaving(true);
    try {
      await api.post('/finance/cash-advances', {
        salesperson_id: parseInt(issueRep, 10),
        advance_date: issueDate,
        amount: parseFloat(issueAmt),
        notes: issueNotes.trim() || null,
      });
      toast('Advance issued', 'success');
      setIssueModal(false); setIssueRep(''); setIssueAmt(''); setIssueNotes('');
      if (tab === 'advances') loadAdvances();
    } catch (err) { toast(err.response?.data?.message || 'Issue failed', 'error'); }
    finally { setIssueSaving(false); }
  }

  async function handleBulkIssue() {
    if (!bulkIssueDate) return;
    const amtNote = bulkIssueAmt ? fmtMoney(bulkIssueAmt) : "each rep's permanent float";
    const ok = await confirm({
      title: 'Issue Advance to All Reps',
      message: `Issue ${amtNote} to all active reps for ${fmtDate(bulkIssueDate)}?`,
      confirmLabel: 'Issue All',
    });
    if (!ok) return;
    setBulkIssueSaving(true);
    try {
      const body = { advance_date: bulkIssueDate, reps: 'all' };
      if (bulkIssueAmt) body.amount_override = parseFloat(bulkIssueAmt);
      const res = await api.post('/finance/cash-advances/bulk', body);
      toast(`Issued to ${res.data.issued} reps`, 'success');
      setBulkIssueModal(false); setBulkIssueAmt('');
      if (tab === 'advances') loadAdvances();
    } catch (err) { toast(err.response?.data?.message || 'Bulk issue failed', 'error'); }
    finally { setBulkIssueSaving(false); }
  }

  const totalFloat = settings.reduce((s, r) => s + Number(r.float_amount || 0), 0);

  return (
    <Layout title="Cash Advances">

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Cash Advances</h2>
          <p>Morning float issued to reps before they leave on their routes</p>
        </div>
        <div className="page-header-actions">
          {tab === 'float' && (
            <button className="btn btn-warning" onClick={() => setBulkModal(true)}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
              Set All Same Amount
            </button>
          )}
          {tab === 'advances' && (
            <>
              <button className="btn btn-primary" onClick={() => { setIssueModal(true); setIssueDate(todayIso()); setIssueRep(''); setIssueAmt(''); setIssueNotes(''); }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                Issue to One Rep
              </button>
              <button className="btn btn-success" onClick={() => { setBulkIssueModal(true); setBulkIssueDate(todayIso()); setBulkIssueAmt(''); }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                Issue to All Reps
              </button>
            </>
          )}
        </div>
      </div>

      {/* ── Tabs ── */}
      <div className="tabs">
        <button className={`tab-btn${tab === 'float' ? ' active' : ''}`} onClick={() => setTab('float')}>
          Float Settings
        </button>
        <button className={`tab-btn${tab === 'advances' ? ' active' : ''}`} onClick={() => setTab('advances')}>
          Daily Advances
        </button>
      </div>

      {/* ── FLOAT SETTINGS TAB ── */}
      {tab === 'float' && (
        <>
          {/* Summary bar */}
          <div className="card" style={{ padding: '12px 18px', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 24 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Active Reps</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--text)', marginTop: 2 }}>{settings.length}</div>
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Total Daily Float</div>
                <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--accent-text)', marginTop: 2 }}>{fmtMoney(totalFloat)}</div>
              </div>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Click <strong>Edit</strong> on any row to change a rep's float amount</div>
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Rep</th>
                    <th style={{ textAlign: 'right' }}>Permanent Float</th>
                    <th>Last Updated</th>
                    <th>Updated By</th>
                    <th style={{ width: 120 }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {settingsLoad ? (
                    <tr><td colSpan={5} style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                        <div className="spinner" /> Loading…
                      </div>
                    </td></tr>
                  ) : settings.length === 0 ? (
                    <tr><td colSpan={5} className="table-empty">No active reps found</td></tr>
                  ) : settings.map(r => (
                    <tr key={r.salesperson_id}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'var(--accent)', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
                            {r.rep_name?.split(' ').map(w => w[0]).slice(0,2).join('').toUpperCase()}
                          </div>
                          <div>
                            <div className="text-strong">{r.rep_name}</div>
                            {r.rep_number && <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>#{r.rep_number}</div>}
                          </div>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {editId === r.salesperson_id ? (
                          <input
                            type="number" min="0" step="0.01"
                            value={editAmt}
                            onChange={e => setEditAmt(e.target.value)}
                            autoFocus
                            className="form-input"
                            style={{ width: 140, textAlign: 'right', fontFamily: 'monospace' }}
                          />
                        ) : (
                          <span className="mono" style={{ fontWeight: 700, fontSize: 14 }}>{fmtMoney(r.float_amount)}</span>
                        )}
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.updated_at ? fmtDT(r.updated_at) : '—'}</td>
                      <td style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.updated_by_name || '—'}</td>
                      <td>
                        {editId === r.salesperson_id ? (
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button className="btn btn-success btn-sm" onClick={() => saveFloatEdit(r.salesperson_id)} disabled={savingEdit}>
                              {savingEdit ? <div className="spinner" /> : 'Save'}
                            </button>
                            <button className="btn btn-ghost btn-sm" onClick={() => setEditId(null)}>Cancel</button>
                          </div>
                        ) : (
                          <button className="btn btn-ghost btn-sm" onClick={() => { setEditId(r.salesperson_id); setEditAmt(String(Number(r.float_amount).toFixed(2))); }}>
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ── DAILY ADVANCES TAB ── */}
      {tab === 'advances' && (
        <>
          {/* Filter bar */}
          <div className="card" style={{ padding: '12px 16px', marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                className="form-select"
                value={advFilter.rep_id}
                onChange={e => setAdvFilter(f => ({ ...f, rep_id: e.target.value }))}
                style={{ minWidth: 170 }}
              >
                <option value="">All Reps</option>
                {settings.map(s => (
                  <option key={s.salesperson_id} value={s.salesperson_id}>{s.rep_name}</option>
                ))}
              </select>
              <input type="date" className="form-input" value={advFilter.from} onChange={e => setAdvFilter(f => ({ ...f, from: e.target.value }))} style={{ width: 150 }} />
              <input type="date" className="form-input" value={advFilter.to}   onChange={e => setAdvFilter(f => ({ ...f, to: e.target.value }))}   style={{ width: 150 }} />
              <button className="btn btn-primary btn-sm" onClick={loadAdvances}>Filter</button>
            </div>
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Rep</th>
                    <th style={{ textAlign: 'right' }}>Amount</th>
                    <th>Notes</th>
                    <th>Issued By</th>
                    <th>Issued At</th>
                  </tr>
                </thead>
                <tbody>
                  {advLoad ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                        <div className="spinner" /> Loading…
                      </div>
                    </td></tr>
                  ) : advances.length === 0 ? (
                    <tr><td colSpan={6} className="table-empty">No advances found</td></tr>
                  ) : advances.map(a => (
                    <tr key={a.id}>
                      <td><span className="text-strong">{fmtDate(a.advance_date)}</span></td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--accent)', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
                            {a.rep_name?.split(' ').map(w => w[0]).slice(0,2).join('').toUpperCase()}
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, fontSize: 13 }}>{a.rep_name}</div>
                            {a.rep_number && <div className="mono" style={{ fontSize: 11, color: 'var(--text-3)' }}>#{a.rep_number}</div>}
                          </div>
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <span className="mono" style={{ fontWeight: 700, fontSize: 14, color: 'var(--success)' }}>{fmtMoney(a.amount)}</span>
                      </td>
                      <td style={{ fontSize: 12, color: 'var(--text-3)' }}>{a.notes || <span className="text-muted">—</span>}</td>
                      <td style={{ fontSize: 13 }}>{a.issued_by_name || <span className="text-muted">—</span>}</td>
                      <td style={{ fontSize: 12, color: 'var(--text-3)' }}>{fmtDT(a.issued_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ── Bulk float modal ── */}
      {bulkModal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setBulkModal(false)}>
          <div className="modal">
            <div className="modal-header">
              <span className="modal-title">Set Float — All Reps</span>
              <button className="drawer-close" onClick={() => setBulkModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 16, lineHeight: 1.6 }}>
                This will overwrite the permanent float amount for every active rep ({settings.length} reps total).
              </p>
              <div className="form-group">
                <label className="form-label">Amount per Rep (Rs.)</label>
                <input
                  type="number" min="0" step="0.01"
                  className="form-input"
                  value={bulkAmt}
                  onChange={e => setBulkAmt(e.target.value)}
                  placeholder="e.g. 5000"
                  autoFocus
                  style={{ fontFamily: 'monospace', fontSize: 16 }}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setBulkModal(false)}>Cancel</button>
              <button className="btn btn-warning" onClick={saveBulkFloat} disabled={savingBulk || !bulkAmt}>
                {savingBulk ? <><div className="spinner" /> Saving…</> : `Set All ${settings.length} Reps`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Single issue modal ── */}
      {issueModal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setIssueModal(false)}>
          <div className="modal">
            <div className="modal-header">
              <span className="modal-title">Issue Advance — Single Rep</span>
              <button className="drawer-close" onClick={() => setIssueModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Sales Rep *</label>
                <select className="form-select" value={issueRep} onChange={e => {
                  setIssueRep(e.target.value);
                  const rep = settings.find(s => String(s.salesperson_id) === e.target.value);
                  if (rep && !issueAmt) setIssueAmt(String(Number(rep.float_amount).toFixed(2)));
                }}>
                  <option value="">Select rep…</option>
                  {settings.map(s => (
                    <option key={s.salesperson_id} value={s.salesperson_id}>
                      {s.rep_name}{s.rep_number ? ` (#${s.rep_number})` : ''} — Float: {fmtMoney(s.float_amount)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Date *</label>
                <input type="date" className="form-input" value={issueDate} onChange={e => setIssueDate(e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Amount (Rs.) *</label>
                <input type="number" min="0" step="0.01" className="form-input" value={issueAmt} onChange={e => setIssueAmt(e.target.value)} placeholder="0.00" style={{ fontFamily: 'monospace', fontWeight: 700 }} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Notes (optional)</label>
                <textarea className="form-input" value={issueNotes} onChange={e => setIssueNotes(e.target.value)} rows={2} placeholder="e.g. Extra float for busy route…" style={{ resize: 'none', fontFamily: 'inherit' }} />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setIssueModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleIssueAdvance} disabled={issueSaving || !issueRep || !issueDate || !issueAmt}>
                {issueSaving ? <><div className="spinner" /> Issuing…</> : 'Issue Advance'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Bulk issue modal ── */}
      {bulkIssueModal && (
        <div className="modal-overlay" onClick={e => e.target === e.currentTarget && setBulkIssueModal(false)}>
          <div className="modal">
            <div className="modal-header">
              <span className="modal-title">Issue Advance — All Reps</span>
              <button className="drawer-close" onClick={() => setBulkIssueModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-3)', lineHeight: 1.6 }}>
                Issues an advance to all {settings.length} active reps. Leave the amount blank to use each rep's individual float setting.
              </p>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Date *</label>
                <input type="date" className="form-input" value={bulkIssueDate} onChange={e => setBulkIssueDate(e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Amount Override (Rs.) — optional</label>
                <input type="number" min="0" step="0.01" className="form-input" value={bulkIssueAmt} onChange={e => setBulkIssueAmt(e.target.value)} placeholder="Leave blank to use each rep's float setting" style={{ fontFamily: 'monospace' }} />
                {!bulkIssueAmt && settings.length > 0 && (
                  <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-3)' }}>
                    Will use individual floats — e.g. {settings.slice(0,2).map(s => `${s.rep_name.split(' ')[0]}: ${fmtMoney(s.float_amount)}`).join(', ')}{settings.length > 2 ? '…' : ''}
                  </div>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={() => setBulkIssueModal(false)}>Cancel</button>
              <button className="btn btn-success" onClick={handleBulkIssue} disabled={bulkIssueSaving || !bulkIssueDate}>
                {bulkIssueSaving ? <><div className="spinner" /> Issuing…</> : `Issue to All (${settings.length}) Reps`}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
