import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import RepBottomNav from '../components/RepBottomNav';

function fmtMoney(n) { return 'Rs. ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtDate(d) { if (!d) return '—'; return new Date(d + (String(d).length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
function fmtDateShort(d) { if (!d) return '—'; return new Date(d + (String(d).length === 10 ? 'T00:00:00' : '')).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
function todayISO() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }); }

const DISPLAY_STATUS = {
  open:       { label: 'Open',       bg: 'rgba(59,130,246,0.12)',  color: '#2563eb', border: 'rgba(59,130,246,0.3)'  },
  pending:    { label: 'Incomplete', bg: 'rgba(245,158,11,0.12)',  color: '#d97706', border: 'rgba(245,158,11,0.3)'  },
  incomplete: { label: 'Incomplete', bg: 'rgba(239,68,68,0.12)',   color: '#dc2626', border: 'rgba(239,68,68,0.3)'   },
  complete:   { label: 'Complete',   bg: 'rgba(16,185,129,0.12)',  color: '#059669', border: 'rgba(16,185,129,0.3)'  },
};

export default function RepHandover() {
  const navigate = useNavigate();
  const [screen, setScreen] = useState('list'); // list | form | detail
  const [listTab, setListTab] = useState('system'); // system | manual

  const [systemDays, setSystemDays] = useState([]);
  const [manualRows, setManualRows] = useState([]);
  const [loadingList, setLoadingList] = useState(true);

  // Form state
  const [formDate, setFormDate] = useState(todayISO());
  const [formHandoverId, setFormHandoverId] = useState(null);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [isManual, setIsManual] = useState(false);
  const [invCashActual, setInvCashActual] = useState('');
  const [rcptCashActual, setRcptCashActual] = useState('');
  const [selectedCheques, setSelectedCheques] = useState([]);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [formEditable, setFormEditable] = useState(true);
  const [canResetForm, setCanResetForm] = useState(false);

  // Detail state
  const [detail, setDetail] = useState(null);
  const [detailCheques, setDetailCheques] = useState([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const [daysRes, allRes] = await Promise.all([
        api.get('/rep/handovers/days'),
        api.get('/rep/handovers'),
      ]);
      setSystemDays(daysRes.data.days || []);
      const manual = (allRes.data.handovers || []).filter((h) => h.is_manual);
      setManualRows(manual);
    } catch { /* ignore */ }
    finally { setLoadingList(false); }
  }, []);

  useEffect(() => { loadList(); }, [loadList]);

  async function loadPreview(date) {
    setPreviewLoading(true);
    setPreviewError('');
    try {
      const res = await api.get('/rep/handovers/preview', { params: { date } });
      setPreview(res.data);
      if (!formHandoverId) {
        setInvCashActual(String(Number(res.data.invoice_cash_system || 0).toFixed(2)));
        setRcptCashActual(String(Number(res.data.receipt_cash_system || 0).toFixed(2)));
        setSelectedCheques((res.data.cheques || []).map((c) => c.id));
      }
      return res.data;
    } catch (err) {
      setPreview(null);
      setPreviewError(err.response?.data?.message || 'Could not load system totals for this date.');
      return null;
    } finally {
      setPreviewLoading(false);
    }
  }

  async function openForm({ date = todayISO(), manual = false, handoverId = null, rejected = false } = {}) {
    setFormDate(date);
    setFormHandoverId(handoverId);
    setIsManual(manual);
    setMessage('');
    setSubmitError('');
    setFormEditable(true);
    setCanResetForm(rejected);
    setPreview(null);
    setInvCashActual('');
    setRcptCashActual('');
    setSelectedCheques([]);
    setScreen('form');

    if (handoverId) {
      try {
        const res = await api.get(`/rep/handovers/${handoverId}`);
        const h = res.data.handover;
        setMessage(h.rep_message || '');
        setInvCashActual(String(Number(h.invoice_cash_actual || 0).toFixed(2)));
        setRcptCashActual(String(Number(h.receipt_cash_actual || 0).toFixed(2)));
        setIsManual(!!h.is_manual);
        setSelectedCheques((res.data.cheques || []).filter((c) => c.included).map((c) => c.cheque_id));
        setPreview({
          invoice_cash_system: h.invoice_cash_system,
          receipt_cash_system: h.receipt_cash_system,
          total_cash_system: h.total_cash_system,
          total_cheque_system: h.total_cheque_system,
          cheques: (res.data.cheques || []).map((c) => ({
            id: c.cheque_id,
            cheque_number: c.cheque_number,
            bank: c.bank,
            cheque_date: c.cheque_date,
            face_amount: c.face_amount,
            invoice_number: c.invoice_number,
          })),
        });
      } catch {
        await loadPreview(date);
      }
    } else if (!manual) {
      await loadPreview(date);
    } else {
      setInvCashActual('0.00');
      setRcptCashActual('0.00');
    }
  }

  async function openDetail(id) {
    setDetailLoading(true);
    setScreen('detail');
    try {
      const res = await api.get(`/rep/handovers/${id}`);
      setDetail(res.data.handover);
      setDetailCheques(res.data.cheques || []);
    } catch {
      setDetail(null);
      setDetailCheques([]);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleSubmit() {
    if (!formDate || !message.trim()) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      await api.post('/rep/handovers', {
        handover_date: formDate,
        invoice_cash_actual: parseFloat(invCashActual) || 0,
        receipt_cash_actual: parseFloat(rcptCashActual) || 0,
        rep_message: message.trim(),
        is_manual: isManual,
        cheque_ids: selectedCheques,
      });
      await loadList();
      setScreen('list');
    } catch (err) {
      setSubmitError(err.response?.data?.message || 'Submit failed. Try again.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReset(id, date) {
    try {
      await api.patch(`/rep/handovers/${id}/reset`);
      await loadList();
      await openForm({ date, manual: false, handoverId: id, rejected: true });
    } catch { /* ignore */ }
  }

  function toggleCheque(id) {
    if (!formEditable) return;
    setSelectedCheques((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  useEffect(() => {
    if (screen !== 'form' || isManual) return;
    const t = setTimeout(() => {
      if (formDate) loadPreview(formDate);
    }, 300);
    return () => clearTimeout(t);
  }, [formDate, screen, isManual]); // eslint-disable-line react-hooks/exhaustive-deps

  const invActual = parseFloat(invCashActual) || 0;
  const rcptActual = parseFloat(rcptCashActual) || 0;
  const totalActual = invActual + rcptActual;
  const totalSystem = preview ? (Number(preview.total_cash_system) || 0) : 0;
  const variance = totalActual - totalSystem;
  const showFormBody = isManual || preview || previewLoading;
  const canSubmit = message.trim() && (isManual || preview) && formEditable;

  // ── List ─────────────────────────────────────────────────────────────────────
  if (screen === 'list') {
    const rows = listTab === 'system' ? systemDays : manualRows.map((h) => ({
      handover_date: String(h.handover_date).slice(0, 10),
      cash_system: h.total_cash_system,
      cheque_count: h.cheque_count,
      handover_id: h.id,
      display_status: h.status === 'approved' ? 'complete' : h.status === 'rejected' ? 'incomplete' : h.status === 'open' && h.submitted_at ? 'pending' : 'open',
      is_manual: true,
    }));

    return (
      <div style={{ minHeight: '100vh', background: '#f1f5f9', paddingBottom: 80 }}>
        <Header onBack={() => navigate('/rep/end-of-day')} subtitle="Finance" title="Daily Cash & Cheque Hand Over" />

        <div style={{ padding: '12px 14px 0' }}>
          <div style={{ display: 'flex', background: '#fff', borderRadius: 12, border: '1px solid #e2e8f0', overflow: 'hidden', marginBottom: 12 }}>
            {[
              { key: 'system', label: 'By System' },
              { key: 'manual', label: 'Manual Transfer' },
            ].map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setListTab(t.key)}
                style={{
                  flex: 1, padding: '11px 0', border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: 13,
                  background: listTab === t.key ? '#16a34a' : 'transparent',
                  color: listTab === t.key ? '#fff' : '#64748b',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          {listTab === 'manual' && (
            <button
              type="button"
              onClick={() => openForm({ date: todayISO(), manual: true })}
              style={{
                width: '100%', padding: '12px 16px', borderRadius: 12, border: 'none', marginBottom: 12,
                background: 'linear-gradient(135deg, #d97706, #f59e0b)', color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer',
              }}
            >
              + New Manual Handover
            </button>
          )}
        </div>

        <div style={{ padding: '0 14px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {loadingList && <div style={{ textAlign: 'center', padding: 40, color: '#94a3b8', fontSize: 13 }}>Loading…</div>}

          {!loadingList && rows.length === 0 && (
            <div style={{ textAlign: 'center', padding: '36px 20px', borderRadius: 14, background: '#fff', border: '1px solid #e2e8f0', color: '#94a3b8', fontSize: 13 }}>
              {listTab === 'system'
                ? 'No collection days in the last 60 days.'
                : 'No manual transfers yet.'}
            </div>
          )}

          {rows.map((row) => {
            const st = DISPLAY_STATUS[row.display_status] || DISPLAY_STATUS.open;
            const needsTransfer = row.display_status === 'open';
            const canView = row.handover_id && !needsTransfer;
            return (
              <div key={`${row.handover_date}-${row.handover_id || 'new'}`} style={{
                background: '#fff', borderRadius: 12, border: '1px solid #e2e8f0', padding: '12px 14px',
                display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, alignItems: 'center',
              }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 14, color: '#0f172a' }}>{fmtDateShort(row.handover_date)}</div>
                  <div style={{ display: 'flex', gap: 12, marginTop: 6, fontSize: 12, color: '#64748b' }}>
                    <span>Cash <strong style={{ color: '#1e4d8c' }}>{fmtMoney(row.cash_system)}</strong></span>
                    <span>Chq <strong style={{ color: '#7c3aed' }}>{row.cheque_count ?? 0}</strong></span>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span style={{
                    display: 'inline-block', fontSize: 10, fontWeight: 700, padding: '3px 10px', borderRadius: 20, marginBottom: 6,
                    background: st.bg, color: st.color, border: `1px solid ${st.border}`,
                  }}>{st.label}</span>
                  <div>
                    {needsTransfer && (
                      <button
                        type="button"
                        onClick={() => openForm({ date: row.handover_date, manual: false, handoverId: row.handover_id || null })}
                        style={{ background: 'none', border: 'none', color: '#ea580c', fontWeight: 700, fontSize: 12, cursor: 'pointer', padding: 0 }}
                      >
                        Transfer Now
                      </button>
                    )}
                    {canView && (
                      <button
                        type="button"
                        onClick={() => openDetail(row.handover_id)}
                        style={{ background: 'none', border: 'none', color: '#ea580c', fontWeight: 700, fontSize: 12, cursor: 'pointer', padding: 0 }}
                      >
                        View
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <RepBottomNav active="eod" />
      </div>
    );
  }

  // ── Detail (read-only) ───────────────────────────────────────────────────────
  if (screen === 'detail') {
    const h = detail;
    const st = h ? (DISPLAY_STATUS[h.status === 'approved' ? 'complete' : h.status === 'rejected' ? 'incomplete' : 'pending'] || DISPLAY_STATUS.pending) : null;
    return (
      <div style={{ minHeight: '100vh', background: '#f1f5f9', paddingBottom: 100 }}>
        <Header onBack={() => setScreen('list')} subtitle="Handover" title="Daily Cash & Cheque Hand Over" />
        <div style={{ padding: 14 }}>
          {detailLoading && <div style={{ textAlign: 'center', padding: 30, color: '#94a3b8' }}>Loading…</div>}
          {!detailLoading && h && (
            <>
              <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #e2e8f0', padding: 16, marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <div style={{ fontWeight: 800, fontSize: 16 }}>{fmtDate(h.handover_date)}</div>
                  {st && (
                    <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20, background: st.bg, color: st.color }}>{st.label}</span>
                  )}
                </div>
                <DetailRow label="Invoice Cash (System)" value={fmtMoney(h.invoice_cash_system)} />
                <DetailRow label="Receipt Cash (System)" value={fmtMoney(h.receipt_cash_system)} />
                <DetailRow label="Invoice Cash (Actual)" value={fmtMoney(h.invoice_cash_actual)} bold />
                <DetailRow label="Receipt Cash (Actual)" value={fmtMoney(h.receipt_cash_actual)} bold />
                <DetailRow label="Total Actual" value={fmtMoney(h.total_cash_actual)} bold />
                {Number(h.variance) !== 0 && (
                  <DetailRow label="Variance" value={fmtMoney(h.variance)} color={Number(h.variance) < 0 ? '#dc2626' : '#059669'} />
                )}
                {h.rep_message && (
                  <div style={{ marginTop: 12, padding: 10, background: '#f8fafc', borderRadius: 8, fontSize: 13 }}>{h.rep_message}</div>
                )}
                {h.rejection_reason && (
                  <div style={{ marginTop: 10, padding: 10, background: '#fef2f2', borderRadius: 8, fontSize: 13, color: '#dc2626' }}>
                    <strong>Rejected:</strong> {h.rejection_reason}
                  </div>
                )}
              </div>

              {detailCheques.length > 0 && (
                <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #e2e8f0', padding: 16, marginBottom: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', marginBottom: 10, textTransform: 'uppercase' }}>Cheques</div>
                  {detailCheques.filter((c) => c.included).map((c) => (
                    <div key={c.cheque_id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13 }}>
                      <div>
                        <div style={{ fontWeight: 700, fontFamily: 'monospace' }}>{c.cheque_number}</div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>{c.bank} · {fmtDateShort(c.cheque_date?.slice?.(0, 10) || c.cheque_date)}</div>
                      </div>
                      <div style={{ fontWeight: 800, color: '#7c3aed' }}>{fmtMoney(c.face_amount)}</div>
                    </div>
                  ))}
                </div>
              )}

              {h.status === 'rejected' && (
                <button
                  type="button"
                  onClick={() => handleReset(h.id, String(h.handover_date).slice(0, 10))}
                  style={{
                    width: '100%', padding: 13, borderRadius: 11, border: 'none',
                    background: '#facc15', color: '#422006', fontWeight: 800, fontSize: 14, cursor: 'pointer',
                  }}
                >
                  Reset
                </button>
              )}
            </>
          )}
        </div>
        <RepBottomNav active="eod" />
      </div>
    );
  }

  // ── Form ─────────────────────────────────────────────────────────────────────
  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', paddingBottom: 100 }}>
      <Header onBack={() => setScreen('list')} subtitle="New Handover" title="Daily Cash & Cheque Hand Over" />

      <div style={{ padding: '14px 14px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #e2e8f0', padding: '14px 16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Handover Date</div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={isManual}
                onChange={(e) => {
                  setIsManual(e.target.checked);
                  if (e.target.checked) {
                    setInvCashActual(invCashActual || '0.00');
                    setRcptCashActual(rcptCashActual || '0.00');
                  }
                }}
                disabled={!formEditable}
                style={{ accentColor: '#f59e0b', width: 14, height: 14 }}
              />
              <span style={{ color: isManual ? '#f59e0b' : '#94a3b8', fontWeight: isManual ? 700 : 400 }}>Manual Handover</span>
            </label>
          </div>
          <input
            type="date"
            value={formDate}
            onChange={(e) => setFormDate(e.target.value)}
            disabled={!formEditable}
            style={{
              width: '100%', padding: '10px 12px', borderRadius: 9, boxSizing: 'border-box',
              border: '1.5px solid #e2e8f0', fontSize: 15, fontWeight: 700, color: '#0f172a', background: '#f8fafc', outline: 'none',
            }}
          />
          {isManual && (
            <div style={{ marginTop: 8, fontSize: 11, color: '#f59e0b', lineHeight: 1.5 }}>
              Cash &amp; cheque details entered manually for late payments not in system totals.
            </div>
          )}
        </div>

        {previewLoading && (
          <div style={{ textAlign: 'center', padding: 20, color: '#94a3b8', fontSize: 13 }}>Loading system data…</div>
        )}

        {previewError && !isManual && (
          <div style={{ padding: '10px 14px', borderRadius: 9, background: '#fef3c7', border: '1px solid #fcd34d', fontSize: 13, color: '#92400e' }}>
            {previewError} Enable <strong>Manual Handover</strong> to enter amounts anyway.
          </div>
        )}

        {showFormBody && !previewLoading && (
          <>
            <CollectionCard
              title="Invoice Collection"
              systemAmt={preview?.invoice_cash_system ?? 0}
              actualValue={invCashActual}
              onActualChange={setInvCashActual}
              isManual={isManual}
              disabled={!formEditable}
            />
            <CollectionCard
              title="Receipt Collection"
              systemAmt={preview?.receipt_cash_system ?? 0}
              actualValue={rcptCashActual}
              onActualChange={setRcptCashActual}
              isManual={isManual}
              disabled={!formEditable}
            />

            <div style={{ background: '#fff', borderRadius: 14, border: '2px solid #16a34a', padding: '14px 16px' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: 10 }}>Total</div>
              {!isManual && (
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, fontSize: 13 }}>
                  <span style={{ color: '#64748b' }}>Cumulative value by system</span>
                  <span style={{ fontWeight: 700, color: '#16a34a' }}>{fmtMoney(totalSystem)}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
                <span style={{ color: '#64748b' }}>Actual hand over</span>
                <span style={{ fontWeight: 800 }}>{fmtMoney(totalActual)}</span>
              </div>
              {!isManual && variance !== 0 && (
                <div style={{ marginTop: 8, fontSize: 12, fontWeight: 700, color: variance < 0 ? '#dc2626' : '#059669' }}>
                  {variance < 0 ? 'Shortage' : 'Excess'}: {fmtMoney(Math.abs(variance))}
                </div>
              )}
            </div>

            {(preview?.cheques?.length > 0 || (isManual && preview?.cheques?.length === 0)) && preview?.cheques?.length > 0 && (
              <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #e2e8f0', padding: '14px 16px' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: 12 }}>Cheques</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {preview.cheques.map((c) => {
                    const checked = selectedCheques.includes(c.id);
                    return (
                      <label
                        key={c.id}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 10,
                          cursor: formEditable ? 'pointer' : 'default',
                          border: `1.5px solid ${checked ? 'rgba(124,58,237,0.35)' : '#e2e8f0'}`,
                          background: checked ? 'rgba(124,58,237,0.05)' : '#f8fafc',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCheque(c.id)}
                          disabled={!formEditable}
                          style={{ accentColor: '#7c3aed', width: 16, height: 16, flexShrink: 0 }}
                        />
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 700, fontSize: 13, fontFamily: 'monospace' }}>{c.cheque_number}</div>
                          <div style={{ fontSize: 11, color: '#64748b' }}>
                            {c.bank} · {c.cheque_date ? fmtDateShort(String(c.cheque_date).slice(0, 10)) : '—'}
                          </div>
                        </div>
                        <div style={{ fontWeight: 800, fontSize: 14, color: '#7c3aed' }}>{fmtMoney(c.face_amount)}</div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #e2e8f0', padding: '14px 16px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: 8 }}>
            Message <span style={{ color: '#ef4444' }}>*</span>
          </div>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            disabled={!formEditable}
            placeholder="Add a note for the accounts team…"
            rows={3}
            style={{
              width: '100%', padding: '10px 12px', borderRadius: 9, boxSizing: 'border-box',
              border: '1.5px solid #e2e8f0', fontSize: 13, resize: 'none', outline: 'none', fontFamily: 'inherit',
            }}
          />
        </div>

        {submitError && (
          <div style={{ padding: '10px 14px', borderRadius: 9, background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', fontSize: 13, color: '#f87171' }}>
            {submitError}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: canResetForm ? '1fr 1fr 1fr' : '1fr 1fr', gap: 8 }}>
          <button
            type="button"
            onClick={() => setFormEditable(true)}
            disabled={formEditable}
            style={{
              padding: '12px 0', borderRadius: 11, border: '1.5px solid #e2e8f0',
              background: '#fff', color: '#64748b', fontWeight: 700, fontSize: 13, cursor: 'pointer',
            }}
          >
            EDIT
          </button>
          {canResetForm && formHandoverId && (
            <button
              type="button"
              onClick={() => handleReset(formHandoverId, formDate)}
              style={{
                padding: '12px 0', borderRadius: 11, border: 'none',
                background: '#facc15', color: '#422006', fontWeight: 800, fontSize: 13, cursor: 'pointer',
              }}
            >
              Reset
            </button>
          )}
          <button
            type="button"
            onClick={handleSubmit}
            disabled={submitting || !canSubmit}
            style={{
              padding: '12px 0', borderRadius: 11, border: 'none',
              background: submitting || !canSubmit ? '#94a3b8' : '#16a34a',
              color: '#fff', fontWeight: 800, fontSize: 13,
              cursor: submitting || !canSubmit ? 'not-allowed' : 'pointer',
            }}
          >
            {submitting ? 'Submitting…' : 'SUBMIT'}
          </button>
        </div>

        <div style={{ fontSize: 11, color: '#94a3b8', textAlign: 'center', lineHeight: 1.5 }}>
          Once submitted, accounts will review. If rejected, use Reset then SUBMIT again.
        </div>
      </div>

      <RepBottomNav active="eod" />
    </div>
  );
}

function Header({ onBack, subtitle, title }) {
  return (
    <div style={{ background: 'linear-gradient(135deg, #0f2744 0%, #1e4d8c 100%)', padding: '18px 16px 22px' }}>
      <button
        type="button"
        onClick={onBack}
        style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#fff', borderRadius: 8, padding: '5px 12px', fontSize: 12, cursor: 'pointer', marginBottom: 12 }}
      >
        ← Back
      </button>
      <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 10, letterSpacing: 2, textTransform: 'uppercase' }}>{subtitle}</div>
      <div style={{ color: '#fff', fontSize: 20, fontWeight: 800, marginTop: 2 }}>{title}</div>
    </div>
  );
}

function CollectionCard({ title, systemAmt, actualValue, onActualChange, isManual, disabled }) {
  return (
    <div style={{ background: '#fff', borderRadius: 14, border: '1px solid #e2e8f0', padding: '14px 16px' }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: 10 }}>{title}</div>
      {!isManual && (
        <div style={{ fontSize: 13, color: '#94a3b8', marginBottom: 6 }}>
          System: <strong style={{ color: '#f97316', fontFamily: 'monospace' }}>{fmtMoney(systemAmt)}</strong>
        </div>
      )}
      <div style={{ fontSize: 12, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>
        Actual amount handing over:
      </div>
      <input
        type="number"
        min="0"
        step="0.01"
        value={actualValue}
        onChange={(e) => onActualChange(e.target.value)}
        disabled={disabled}
        style={{
          width: '100%', padding: '12px 14px', borderRadius: 9, boxSizing: 'border-box',
          border: '2px solid #f97316', fontSize: 18, fontWeight: 700, fontFamily: 'monospace',
          background: disabled ? '#f1f5f9' : '#fff9f5', outline: 'none',
        }}
      />
    </div>
  );
}

function DetailRow({ label, value, bold, color }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', fontSize: 13 }}>
      <span style={{ color: '#64748b' }}>{label}</span>
      <span style={{ fontWeight: bold ? 800 : 600, color: color || '#0f172a' }}>{value}</span>
    </div>
  );
}
