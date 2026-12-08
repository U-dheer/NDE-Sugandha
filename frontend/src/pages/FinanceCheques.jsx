import { useCallback, useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { financeApi } from '../services/finance';
import { salespersonApi } from '../services/day7';
import { useToast } from '../components/Toast';
import { useConfirm } from '../components/ConfirmDialog';
import {
  fmtDate, fmtDateTime, fmtMoney, downloadBlob, chequeImageSrc,
  ChequeStatusBadge, FinanceSection, FinanceRow, financeOutletName,
} from './financeShared';

export default function FinanceCheques() {
  const toast = useToast();
  const confirm = useConfirm();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reps, setReps] = useState([]);
  const [status, setStatus] = useState('');
  const [bank, setBank] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [repId, setRepId] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);

  useEffect(() => {
    salespersonApi.list({ is_active: 'true' }).then(r => setReps(r.data.salespersons || [])).catch(() => {});
  }, []);

  const filterParams = () => {
    const params = {};
    if (status) params.status = status;
    if (bank.trim()) params.bank = bank.trim();
    if (from) params.from = from;
    if (to) params.to = to;
    if (repId) params.repId = repId;
    if (search.trim()) params.search = search.trim();
    return params;
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await financeApi.listCheques(filterParams());
      setRows(res.data.cheques || []);
    } catch {
      toast('Failed to load cheques', 'error');
    } finally {
      setLoading(false);
    }
  }, [status, bank, from, to, repId, search]); // eslint-disable-line

  useEffect(() => { load(); }, [load]);

  async function openDetail(id) {
    setDetailLoading(true);
    setDetailOpen(true);
    setDetail(null);
    setImageOpen(false);
    try {
      const res = await financeApi.getCheque(id);
      setDetail(res.data);
    } catch {
      toast('Failed to load cheque detail', 'error');
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleExport(format) {
    setExporting(true);
    try {
      const res = await financeApi.exportCheques(filterParams(), format);
      downloadBlob(res.data, format === 'pdf' ? 'cheque-register.pdf' : 'cheque-register.xlsx');
    } catch {
      toast('Export failed', 'error');
    } finally {
      setExporting(false);
    }
  }

  async function handleClear(id) {
    const ok = await confirm({
      title: 'Clear Cheque?',
      message: 'Mark this cheque as cleared (deposited)?',
      confirmLabel: 'Clear',
      variant: 'primary',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await financeApi.clearCheques([id]);
      if (res.data.warnings?.length) toast(res.data.warnings[0], 'warning');
      else toast('Cheque cleared');
      load();
      if (detailOpen) openDetail(id);
    } catch (ex) {
      toast(ex.response?.data?.message || 'Clear failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleBounce(id) {
    const ok = await confirm({
      title: 'Return Cheque?',
      message: 'Mark as returned/bounced? Linked invoice balance will be reopened.',
      confirmLabel: 'Mark Returned',
      variant: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await financeApi.bounceCheque(id);
      toast('Cheque marked as returned');
      load();
      if (detailOpen) openDetail(id);
    } catch (ex) {
      toast(ex.response?.data?.message || 'Return failed', 'error');
    } finally {
      setBusy(false);
    }
  }

  const ch = detail?.cheque;

  return (
    <Layout title="Cheque Register">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Cheque Register</h2>
          <p style={{ fontSize: 13, color: 'var(--text-3)', margin: 0 }}>
            All post-dated cheques — filter, export, clear, or mark returned
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-secondary btn-sm" disabled={exporting} onClick={() => handleExport('xlsx')}>Excel</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={exporting} onClick={() => handleExport('pdf')}>PDF</button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16, padding: '14px 16px' }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">Status</label>
            <select className="form-select" value={status} onChange={e => setStatus(e.target.value)}>
              <option value="">All</option>
              <option value="pending">Pending</option>
              <option value="cleared">Cleared</option>
              <option value="bounced">Returned</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
            <label className="form-label">Bank</label>
            <input className="form-input" value={bank} onChange={e => setBank(e.target.value)} placeholder="Filter bank" />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">Rep</label>
            <select className="form-select" value={repId} onChange={e => setRepId(e.target.value)}>
              <option value="">All Reps</option>
              {reps.map(sp => <option key={sp.id} value={sp.id}>{sp.full_name}</option>)}
            </select>
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">From</label>
            <input type="date" className="form-input" value={from} onChange={e => setFrom(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 130 }}>
            <label className="form-label">To</label>
            <input type="date" className="form-input" value={to} onChange={e => setTo(e.target.value)} />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 160 }}>
            <label className="form-label">Search</label>
            <input className="form-input" value={search} onChange={e => setSearch(e.target.value)} placeholder="Cheque #, shop, invoice" />
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={load} disabled={loading}>Filter</button>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Cheque Date</th>
                <th>Cheque #</th>
                <th>Bank</th>
                <th>Shop</th>
                <th>Rep</th>
                <th style={{ textAlign: 'right' }}>Amount</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={8} className="table-empty">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={8} className="table-empty">No cheques found</td></tr>
              ) : rows.map(r => (
                <tr key={r.id}>
                  <td>{fmtDate(r.cheque_date)}</td>
                  <td className="mono">{r.cheque_number}</td>
                  <td>{r.bank}</td>
                  <td className="text-strong">{financeOutletName(r)}</td>
                  <td>{r.rep_name || '—'}</td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtMoney(r.face_amount)}</td>
                  <td><ChequeStatusBadge status={r.status} /></td>
                  <td>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => openDetail(r.id)}>View</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {detailOpen && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setDetailOpen(false)}>
          <div className="drawer">
            <div className="drawer-header">
              <span className="drawer-title">
                {ch ? `${ch.cheque_number} · ${financeOutletName(ch)}` : 'Cheque Detail'}
              </span>
              <button type="button" className="drawer-close" onClick={() => setDetailOpen(false)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
            <div className="drawer-body">
              {detailLoading && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 48, color: 'var(--text-3)', gap: 10 }}>
                  <div className="spinner" /> Loading…
                </div>
              )}
              {ch && !detailLoading && (
                <>
                  <div style={{ marginBottom: 16 }}><ChequeStatusBadge status={ch.status} /></div>
                  {detail.warnings?.length > 0 && (
                    <div className="alert alert-warning" style={{ marginBottom: 16, fontSize: 13 }}>
                      {detail.warnings.join(' ')}
                    </div>
                  )}
                  <FinanceSection title="Cheque">
                    <FinanceRow label="Cheque Date" value={fmtDate(ch.cheque_date)} />
                    <FinanceRow label="Bank" value={ch.bank} />
                    <FinanceRow label="Amount" value={fmtMoney(ch.face_amount)} bold />
                    <FinanceRow label="Invoice" value={ch.invoice_number || '—'} />
                    <FinanceRow label="Shop" value={ch.shop_name || '—'} />
                    <FinanceRow label="Rep" value={ch.rep_name || '—'} />
                  </FinanceSection>
                  <FinanceSection title="Handover">
                    <FinanceRow label="Status" value={ch.handover_status || '—'} />
                    <FinanceRow label="Date" value={fmtDate(ch.handover_date)} />
                  </FinanceSection>
                  {(ch.cleared_at || ch.bounced_at) && (
                    <FinanceSection title="Lifecycle">
                      {ch.cleared_at && (
                        <>
                          <FinanceRow label="Cleared" value={fmtDateTime(ch.cleared_at)} />
                          <FinanceRow label="Cleared By" value={ch.cleared_by_name || '—'} />
                          <FinanceRow label="Deposit Slip" value={ch.deposit_number || '—'} />
                        </>
                      )}
                      {ch.bounced_at && (
                        <>
                          <FinanceRow label="Returned" value={fmtDateTime(ch.bounced_at)} />
                          <FinanceRow label="Returned By" value={ch.bounced_by_name || '—'} />
                        </>
                      )}
                    </FinanceSection>
                  )}
                  {ch.cheque_image_path && (
                    <FinanceSection title="Cheque Image">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setImageOpen(true)}>View image</button>
                    </FinanceSection>
                  )}
                </>
              )}
            </div>
            {ch && !detailLoading && ch.status === 'pending' && (
              <div className="drawer-footer" style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-primary" style={{ flex: 1 }} disabled={busy} onClick={() => handleClear(ch.id)}>Clear</button>
                <button type="button" className="btn btn-danger" style={{ flex: 1 }} disabled={busy} onClick={() => handleBounce(ch.id)}>Return</button>
              </div>
            )}
          </div>
        </div>
      )}

      {imageOpen && ch?.cheque_image_path && (
        <div className="overlay" onClick={() => setImageOpen(false)} style={{ zIndex: 300 }}>
          <div style={{ maxWidth: '90vw', maxHeight: '90vh', padding: 16 }} onClick={e => e.stopPropagation()}>
            <img src={chequeImageSrc(ch.cheque_image_path)} alt="Cheque" style={{ maxWidth: '100%', maxHeight: '85vh', borderRadius: 'var(--r-md)', border: '1px solid var(--border)' }} />
          </div>
        </div>
      )}
    </Layout>
  );
}
