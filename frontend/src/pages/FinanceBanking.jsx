import { useCallback, useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import { financeApi } from '../services/finance';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { fmtDate, fmtMoney, FinanceSection, FinanceRow, todayIsoLK, financeOutletName } from './financeShared';

export default function FinanceBanking() {
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState('create');
  const [banks, setBanks] = useState([]);
  const [pending, setPending] = useState([]);
  const [deposits, setDeposits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [bankId, setBankId] = useState('');
  const [depositDate, setDepositDate] = useState(todayIsoLK);
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [banksRes, schedRes, depRes] = await Promise.all([
        financeApi.listBanks({ activeOnly: 'true' }),
        financeApi.bankingSchedule({}),
        financeApi.listDeposits({}),
      ]);
      setBanks(banksRes.data.banks || []);
      setPending(schedRes.data.cheques || []);
      setDeposits(depRes.data.deposits || []);
    } catch {
      toast('Failed to load banking data', 'error');
    } finally {
      setLoading(false);
    }
  }, []); // eslint-disable-line

  useEffect(() => { load(); }, [load]);

  function toggle(id) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const selectedTotal = useMemo(() => {
    let t = 0;
    for (const c of pending) {
      if (selected.has(c.id)) t += Number(c.face_amount || 0);
    }
    return t;
  }, [pending, selected]);

  async function handleCreateDeposit(e) {
    e.preventDefault();
    const ids = [...selected];
    if (!bankId) { toast('Select a bank account', 'error'); return; }
    if (!ids.length) { toast('Select cheques for this deposit', 'error'); return; }
    const ok = await confirm({
      title: 'Create Deposit Slip?',
      message: `Deposit ${ids.length} cheque(s) totalling ${fmtMoney(selectedTotal)}?`,
      confirmLabel: 'Create Deposit',
      variant: 'primary',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await financeApi.createDeposit({
        bankId: parseInt(bankId, 10),
        depositDate,
        referenceNo: referenceNo.trim() || null,
        notes: notes.trim() || null,
        chequeIds: ids,
      });
      if (res.data.warnings?.length) toast(res.data.warnings[0], 'warning');
      toast(`Deposit ${res.data.deposit.deposit_number} created`);
      setSelected(new Set());
      setReferenceNo('');
      setNotes('');
      setTab('history');
      load();
    } catch (ex) {
      toast(ex.response?.data?.message || 'Deposit failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function openDeposit(id) {
    setDetailLoading(true);
    setDetailOpen(true);
    setDetail(null);
    try {
      const res = await financeApi.getDeposit(id);
      setDetail(res.data);
    } catch {
      toast('Failed to load deposit', 'error');
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  return (
    <Layout title="Bank Deposits">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Bank Deposits</h2>
          <p style={{ fontSize: 13, color: 'var(--text-3)', margin: 0 }}>
            Create formal deposit slips — clears cheques and records the bank deposit
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button type="button" className={`btn btn-sm ${tab === 'create' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('create')}>New Deposit</button>
        <button type="button" className={`btn btn-sm ${tab === 'history' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setTab('history')}>Deposit History</button>
      </div>

      {loading ? (
        <div className="card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>Loading…</div>
      ) : tab === 'create' ? (
        <>
          <form onSubmit={handleCreateDeposit}>
            <div className="card" style={{ marginBottom: 16, padding: '14px 16px' }}>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <div className="form-group" style={{ marginBottom: 0, minWidth: 180 }}>
                  <label className="form-label">Bank Account *</label>
                  <select className="form-select" value={bankId} onChange={e => setBankId(e.target.value)} required>
                    <option value="">Select bank</option>
                    {banks.map(b => (
                      <option key={b.id} value={b.id}>
                        {b.name}{b.account_number ? ` · ${b.account_number}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
                  <label className="form-label">Deposit Date *</label>
                  <input type="date" className="form-input" value={depositDate} onChange={e => setDepositDate(e.target.value)} required />
                </div>
                <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
                  <label className="form-label">Reference #</label>
                  <input className="form-input" value={referenceNo} onChange={e => setReferenceNo(e.target.value)} placeholder="Bank ref" />
                </div>
                <div className="form-group" style={{ marginBottom: 0, flex: 1, minWidth: 160 }}>
                  <label className="form-label">Notes</label>
                  <input className="form-input" value={notes} onChange={e => setNotes(e.target.value)} />
                </div>
              </div>
            </div>

            <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 16 }}>
              <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>Select Pending Cheques</span>
                <span style={{ color: 'var(--accent-text)', fontWeight: 700 }}>
                  {selected.size} selected · {fmtMoney(selectedTotal)}
                </span>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ width: 36 }} />
                      <th>Date</th>
                      <th>Cheque #</th>
                      <th>Bank</th>
                      <th>Shop</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pending.length === 0 ? (
                      <tr><td colSpan={6} className="table-empty">No pending cheques</td></tr>
                    ) : pending.map(c => (
                      <tr key={c.id}>
                        <td><input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} /></td>
                        <td>{fmtDate(c.cheque_date)}</td>
                        <td className="mono">{c.cheque_number}</td>
                        <td>{c.bank}</td>
                        <td className="text-strong">{financeOutletName(c)}</td>
                        <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtMoney(c.face_amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <button type="submit" className="btn btn-primary" disabled={busy || !selected.size || !bankId}>
              Create Deposit Slip
            </button>
          </form>
        </>
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Slip #</th>
                  <th>Date</th>
                  <th>Bank</th>
                  <th>Reference</th>
                  <th style={{ textAlign: 'right' }}>Total</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {deposits.length === 0 ? (
                  <tr><td colSpan={6} className="table-empty">No deposits yet</td></tr>
                ) : deposits.map(d => (
                  <tr key={d.id}>
                    <td className="mono">{d.deposit_number}</td>
                    <td>{fmtDate(d.deposit_date)}</td>
                    <td>{d.bank_name}</td>
                    <td>{d.reference_no || '—'}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--success-text)' }}>{fmtMoney(d.total_amount)}</td>
                    <td>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => openDeposit(d.id)}>View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {detailOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setDetailOpen(false)}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">
                {detail?.deposit ? detail.deposit.deposit_number : 'Deposit Detail'}
              </span>
              <button type="button" className="drawer-close" onClick={() => setDetailOpen(false)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div className="drawer-body">
              {detailLoading && <div className="table-empty">Loading…</div>}
              {detail && !detailLoading && (
                <>
                  <FinanceSection title="Deposit">
                    <FinanceRow label="Bank" value={detail.deposit.bank_name} />
                    <FinanceRow label="Account" value={detail.deposit.account_number || '—'} />
                    <FinanceRow label="Date" value={fmtDate(detail.deposit.deposit_date)} />
                    <FinanceRow label="Reference" value={detail.deposit.reference_no || '—'} />
                    <FinanceRow label="Total" value={fmtMoney(detail.deposit.total_amount)} bold color="var(--success-text)" />
                    <FinanceRow label="Created By" value={detail.deposit.created_by_name || '—'} />
                  </FinanceSection>
                  <FinanceSection title={`Cheques (${detail.items?.length || 0})`}>
                    <div className="table-wrap">
                      <table className="table">
                        <thead>
                          <tr>
                            <th>Cheque #</th>
                            <th>Shop</th>
                            <th style={{ textAlign: 'right' }}>Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(detail.items || []).map(it => (
                            <tr key={it.id}>
                              <td className="mono">{it.cheque_number}</td>
                              <td>{financeOutletName(it)}</td>
                              <td style={{ textAlign: 'right' }}>{fmtMoney(it.amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </FinanceSection>
                </>
              )}
            </div>
            {detail && !detailLoading && (
              <div className="drawer-footer">
                <button type="button" className="btn btn-secondary" style={{ width: '100%' }} onClick={() => window.print()}>Print Slip</button>
              </div>
            )}
          </div>
        </div>
      )}
    </Layout>
  );
}
