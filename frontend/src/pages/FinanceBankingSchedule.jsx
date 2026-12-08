import { useCallback, useEffect, useMemo, useState } from 'react';
import Layout from '../components/Layout';
import { financeApi } from '../services/finance';
import { salespersonApi } from '../services/day7';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import { fmtDate, fmtMoney, financeOutletName } from './financeShared';

export default function FinanceBankingSchedule() {
  const toast = useToast();
  const confirm = useConfirm();
  const [schedule, setSchedule] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reps, setReps] = useState([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [repId, setRepId] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    salespersonApi.list({ is_active: 'true' }).then(r => setReps(r.data.salespersons || [])).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (from) params.from = from;
      if (to) params.to = to;
      if (repId) params.repId = repId;
      const res = await financeApi.bankingSchedule(params);
      setSchedule(res.data.schedule || []);
      setSelected(new Set());
    } catch {
      toast('Failed to load banking schedule', 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, repId]); // eslint-disable-line

  useEffect(() => { load(); }, [load]);

  function toggle(id) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleDay(cheques) {
    const ids = cheques.map(c => c.id);
    const allOn = ids.every(id => selected.has(id));
    setSelected(prev => {
      const next = new Set(prev);
      ids.forEach(id => (allOn ? next.delete(id) : next.add(id)));
      return next;
    });
  }

  async function depositSelected() {
    const ids = [...selected];
    if (!ids.length) {
      toast('Select cheques to deposit', 'error');
      return;
    }
    const ok = await confirm({
      title: 'Deposit Selected?',
      message: `Mark ${ids.length} cheque(s) as cleared (deposited)?`,
      confirmLabel: 'Deposit',
      variant: 'primary',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await financeApi.clearCheques(ids);
      if (res.data.warnings?.length) toast(res.data.warnings[0], 'warning');
      toast(`${ids.length} cheque(s) cleared`);
      load();
    } catch (ex) {
      toast(ex.response?.data?.message || 'Deposit failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  const selectedTotal = useMemo(() => {
    let t = 0;
    for (const g of schedule) {
      for (const c of g.cheques) {
        if (selected.has(c.id)) t += Number(c.face_amount || 0);
      }
    }
    return t;
  }, [schedule, selected]);

  function handlePrint() {
    window.print();
  }

  return (
    <Layout title="Banking Schedule">
      <div className="page-header no-print">
        <div className="page-header-left">
          <h2>Banking Schedule</h2>
          <p style={{ fontSize: 13, color: 'var(--text-3)', margin: 0 }}>
            Pending cheques grouped by deposit date — quick clear here, or use Bank Deposits for a formal slip
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handlePrint}>Print</button>
      </div>

      <div className="card no-print" style={{ marginBottom: 16, padding: '14px 16px' }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">From</label>
            <input type="date" className="form-input" value={from} onChange={e => setFrom(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">To</label>
            <input type="date" className="form-input" value={to} onChange={e => setTo(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 160 }}>
            <label className="form-label">Rep</label>
            <select className="form-select" value={repId} onChange={e => setRepId(e.target.value)}>
              <option value="">All Reps</option>
              {reps.map(sp => <option key={sp.id} value={sp.id}>{sp.full_name}</option>)}
            </select>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={load} disabled={loading}>Load</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy || selected.size === 0} onClick={depositSelected}>
            Deposit selected ({selected.size}) · {fmtMoney(selectedTotal)}
          </button>
        </div>
      </div>

      <div className="print-only" style={{ display: 'none' }}>
        <h1 style={{ fontSize: 18, marginBottom: 8 }}>Banking Schedule</h1>
        <p style={{ fontSize: 12, marginBottom: 16 }}>{from || '—'} to {to || '—'}</p>
      </div>

      {loading ? (
        <div className="card" style={{ padding: 24, textAlign: 'center', color: 'var(--text-3)' }}>Loading…</div>
      ) : schedule.length === 0 ? (
        <div className="card" style={{ padding: 24, textAlign: 'center', color: 'var(--text-3)' }}>No pending cheques in this range</div>
      ) : schedule.map(group => (
        <div key={group.date} className="card" style={{ marginBottom: 16, padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <strong>{fmtDate(group.date)}</strong>
              <span style={{ marginLeft: 12, fontSize: 13, color: 'var(--text-3)' }}>{group.cheques.length} cheque(s)</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontWeight: 700, color: 'var(--accent-text)' }}>{fmtMoney(group.total)}</span>
              <button type="button" className="btn btn-ghost btn-sm no-print" onClick={() => toggleDay(group.cheques)}>Toggle day</button>
            </div>
          </div>
          {group.byBank?.length > 0 && (
            <div style={{ padding: '8px 16px', borderBottom: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {group.byBank.map(b => (
                <span key={b.bank} className="badge badge-neutral" style={{ fontSize: 11 }}>
                  {b.bank}: {b.count} · {fmtMoney(b.total)}
                </span>
              ))}
            </div>
          )}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th className="no-print" style={{ width: 36 }} />
                  <th>Cheque #</th>
                  <th>Bank</th>
                  <th>Shop</th>
                  <th>Rep</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {group.cheques.map(c => (
                  <tr key={c.id}>
                    <td className="no-print">
                      <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                    </td>
                    <td className="mono">{c.cheque_number}</td>
                    <td>{c.bank}</td>
                    <td className="text-strong">{financeOutletName(c)}</td>
                    <td>{c.rep_name || '—'}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtMoney(c.face_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </Layout>
  );
}
