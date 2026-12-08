import { useCallback, useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { financeApi } from '../services/finance';
import { useToast } from '../components/Toast';
import { fmtDate, fmtDateTime, fmtMoney, ChequeStatusBadge, financeOutletName } from './financeShared';

export default function FinanceReturnCheques() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (from) params.from = from;
      if (to) params.to = to;
      const res = await financeApi.listReturnCheques(params);
      setRows(res.data.cheques || []);
    } catch {
      toast('Failed to load returned cheques', 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to]); // eslint-disable-line

  useEffect(() => { load(); }, [load]);

  return (
    <Layout title="Return Cheques">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Return Cheques</h2>
          <p style={{ fontSize: 13, color: 'var(--text-3)', margin: 0 }}>
            Bounced/returned cheques — invoice balances were reopened where linked. Mark new returns from Cheque Register.
          </p>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16, padding: '14px 16px' }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">Returned from</label>
            <input type="date" className="form-input" value={from} onChange={e => setFrom(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">Returned to</label>
            <input type="date" className="form-input" value={to} onChange={e => setTo(e.target.value)} />
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={load} disabled={loading}>Filter</button>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Returned</th>
                <th>Cheque Date</th>
                <th>Cheque #</th>
                <th>Bank</th>
                <th>Shop</th>
                <th>Rep</th>
                <th>Invoice</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={9} className="table-empty">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={9} className="table-empty">No returned cheques</td></tr>
              ) : rows.map(r => (
                <tr key={r.id}>
                  <td>{r.bounced_at ? fmtDateTime(r.bounced_at) : '—'}</td>
                  <td>{fmtDate(r.cheque_date)}</td>
                  <td className="mono">{r.cheque_number}</td>
                  <td>{r.bank}</td>
                  <td className="text-strong">{financeOutletName(r)}</td>
                  <td>{r.rep_name || '—'}</td>
                  <td className="mono" style={{ fontSize: 12 }}>{r.invoice_number || '—'}</td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtMoney(r.face_amount)}</td>
                  <td><ChequeStatusBadge status={r.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}
