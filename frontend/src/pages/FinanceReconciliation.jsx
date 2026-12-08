import { useCallback, useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { financeApi } from '../services/finance';
import { salespersonApi } from '../services/day7';
import { useToast } from '../components/Toast';
import { fmtDate, fmtMoney, downloadBlob, ChequeStatusBadge, FINANCE_KPI_PALETTE, financeOutletName } from './financeShared';

const RECON_LABELS = {
  scheduled: { label: 'Scheduled', cls: 'badge-warning' },
  clearedNoSlip: { label: 'Cleared (no slip)', cls: 'badge-neutral' },
  deposited: { label: 'Deposited', cls: 'badge-success' },
  bounced: { label: 'Returned', cls: 'badge-danger' },
};

export default function FinanceReconciliation() {
  const toast = useToast();
  const [summary, setSummary] = useState(null);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [reps, setReps] = useState([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [bank, setBank] = useState('');
  const [repId, setRepId] = useState('');

  useEffect(() => {
    salespersonApi.list({ is_active: 'true' }).then(r => setReps(r.data.salespersons || [])).catch(() => {});
  }, []);

  const filterParams = () => {
    const params = {};
    if (from) params.from = from;
    if (to) params.to = to;
    if (bank.trim()) params.bank = bank.trim();
    if (repId) params.repId = repId;
    return params;
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await financeApi.reconciliation(filterParams());
      setSummary(res.data.summary);
      setItems(res.data.items || []);
    } catch {
      toast('Failed to load reconciliation', 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, bank, repId]); // eslint-disable-line

  useEffect(() => { load(); }, [load]);

  async function handleExport(format) {
    setExporting(true);
    try {
      const res = await financeApi.exportReconciliation(filterParams(), format);
      downloadBlob(res.data, format === 'pdf' ? 'deposit-reconciliation.pdf' : 'deposit-reconciliation.xlsx');
    } catch {
      toast('Export failed', 'error');
    } finally {
      setExporting(false);
    }
  }

  const summaryCards = summary ? [
    { key: 'scheduled', ...summary.scheduled },
    { key: 'deposited', ...summary.deposited },
    { key: 'clearedNoSlip', ...summary.clearedNoSlip },
    { key: 'bounced', ...summary.bounced },
  ] : [];

  return (
    <Layout title="Deposit Reconciliation">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Deposit Reconciliation</h2>
          <p style={{ fontSize: 13, color: 'var(--text-3)', margin: 0 }}>
            Compare scheduled, cleared, and deposited cheques
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={exporting} onClick={() => handleExport('xlsx')}>Excel</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={exporting} onClick={() => handleExport('pdf')}>PDF</button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16, padding: '14px 16px' }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">From</label>
            <input type="date" className="form-input" value={from} onChange={e => setFrom(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">To</label>
            <input type="date" className="form-input" value={to} onChange={e => setTo(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
            <label className="form-label">Cheque Bank</label>
            <input className="form-input" value={bank} onChange={e => setBank(e.target.value)} placeholder="Filter bank" />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">Rep</label>
            <select className="form-select" value={repId} onChange={e => setRepId(e.target.value)}>
              <option value="">All Reps</option>
              {reps.map(sp => <option key={sp.id} value={sp.id}>{sp.full_name}</option>)}
            </select>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={load} disabled={loading}>Filter</button>
        </div>
      </div>

      {summary && (
        <div className="db2-kpi-cards" style={{ marginBottom: 16 }}>
          {summaryCards.map((s, i) => {
            const meta = RECON_LABELS[s.key];
            const pal = FINANCE_KPI_PALETTE[i % FINANCE_KPI_PALETTE.length];
            return (
              <article key={s.key} className="db2-kpi-card" style={{ '--kpi-top': pal.top, '--kpi-value-color': pal.value, '--kpi-glow': pal.glow }}>
                <div className="db2-kpi-top-bar" />
                <div className="db2-kpi-content">
                  <div className="db2-kpi-label">{meta.label}</div>
                  <div className="db2-kpi-value">{s.count}</div>
                  <div className="db2-kpi-hint">{fmtMoney(s.total)}</div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Cheque Date</th>
                <th>Cheque #</th>
                <th>Bank</th>
                <th>Shop</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th>Status</th>
                <th>Reconciliation</th>
                <th>Deposit Slip</th>
                <th>Handover</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} className="table-empty">Loading…</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={9} className="table-empty">No records</td></tr>
              ) : items.map(r => {
                const reconKey = r.status === 'pending' ? 'scheduled'
                  : r.status === 'bounced' ? 'bounced'
                  : r.bank_deposit_id ? 'deposited' : 'clearedNoSlip';
                const meta = RECON_LABELS[reconKey];
                return (
                  <tr key={r.id}>
                    <td>{fmtDate(r.cheque_date)}</td>
                    <td className="mono">{r.cheque_number}</td>
                    <td>{r.bank}</td>
                    <td className="text-strong">{financeOutletName(r)}</td>
                    <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtMoney(r.face_amount)}</td>
                    <td><ChequeStatusBadge status={r.status} /></td>
                    <td><span className={`badge ${meta.cls}`}>{meta.label}</span></td>
                    <td className="mono" style={{ fontSize: 12 }}>{r.deposit_number || '—'}</td>
                    <td style={{ fontSize: 12 }}>{r.handover_status || '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}
