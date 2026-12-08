import { useCallback, useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { financeApi } from '../services/finance';
import { useToast } from '../components/Toast';
import { fmtDate, fmtDateTime, fmtMoney, financeOutletName } from './financeShared';

export default function FinanceReturnSettlements() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (from) params.from = from;
      if (to) params.to = to;
      if (search.trim()) params.search = search.trim();
      const res = await financeApi.listReturnSettlements(params);
      setRows(res.data.settlements || []);
    } catch {
      toast('Failed to load return settlements', 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, search]); // eslint-disable-line

  useEffect(() => { load(); }, [load]);

  const totalApplied = rows.reduce((s, r) => s + Number(r.amount_applied || 0), 0);

  return (
    <Layout title="Return Settlements">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Return Settlements</h2>
          <p style={{ fontSize: 13, color: 'var(--text-3)', margin: 0 }}>
            Credit note amounts applied to open invoices (return settlement ledger).
          </p>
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
          <div className="form-group" style={{ marginBottom: 0, minWidth: 180 }}>
            <label className="form-label">Search</label>
            <input className="form-input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Credit note, invoice, shop" />
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={load} disabled={loading}>Filter</button>
        </div>
      </div>

      {!loading && rows.length > 0 && (
        <div style={{ marginBottom: 16, fontSize: 13, color: 'var(--text-2)' }}>
          <strong>{rows.length}</strong> settlement(s) · Total applied: <strong>{fmtMoney(totalApplied)}</strong>
        </div>
      )}

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Credit Note</th>
                <th>Shop</th>
                <th>Rep</th>
                <th>Target Invoice</th>
                <th>Inv. Date</th>
                <th style={{ textAlign: 'right' }}>Applied</th>
                <th style={{ textAlign: 'right' }}>CN Total</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} className="table-empty">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={8} className="table-empty">No settlements found</td></tr>
              ) : rows.map(r => (
                <tr key={r.id}>
                  <td>{fmtDateTime(r.created_at)}</td>
                  <td className="mono">{r.credit_note_number}</td>
                  <td className="text-strong">{financeOutletName(r)}</td>
                  <td>{r.rep_name || '—'}</td>
                  <td className="mono" style={{ fontSize: 12 }}>{r.invoice_number}</td>
                  <td>{fmtDate(r.invoice_date)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--success-text)' }}>{fmtMoney(r.amount_applied)}</td>
                  <td style={{ textAlign: 'right' }}>{fmtMoney(r.credit_note_total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}
