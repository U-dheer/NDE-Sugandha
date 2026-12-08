import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Layout from '../components/Layout';
import RepBottomNav from '../components/RepBottomNav';
import { salespersonApi } from '../services/day7';
import { reportsApi } from '../services/day10';
import api from '../services/api';

const LK = 'Asia/Colombo';

function monthRangeIso() {
  const end = new Date();
  const start = new Date(end.getFullYear(), end.getMonth(), 1);
  const f = (d) => d.toLocaleDateString('en-CA', { timeZone: LK });
  return { startDate: f(start), endDate: f(end) };
}

function fmtMoney(n) {
  return 'Rs. ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function KpiCard({ label, value, color, sub }) {
  return (
    <div style={{
      background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 10,
      padding: '12px 14px', minWidth: 0,
    }}>
      <div style={{ fontSize: 10, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 4 }}>{label}</div>
      <div style={{ fontWeight: 800, fontSize: 16, color: color || 'var(--text-1)', lineHeight: 1.2 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

function Section({ title, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ marginBottom: 14, border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        style={{
          width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          padding: '12px 16px', background: 'var(--bg-elevated)', border: 'none', cursor: 'pointer',
          borderBottom: open ? '1px solid var(--border)' : 'none',
        }}
      >
        <span style={{ fontWeight: 700, fontSize: 14 }}>{title}</span>
        <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{open ? '▲' : '▼'}</span>
      </button>
      {open && <div style={{ padding: '12px 16px' }}>{children}</div>}
    </div>
  );
}

function ReportBody({ report, adminMode }) {
  const s = report?.summary || {};
  const rep = report?.rep || {};

  return (
  <>
    <div className="rms-print-header" style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 10, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 2 }}>NDE</div>
      <h2 style={{ margin: '4px 0 2px', fontSize: 18, fontWeight: 800 }}>Rep Monthly Summary</h2>
      <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
        {rep.rep_name}{rep.rep_number ? ` (#${rep.rep_number})` : ''}
        {' · '}{report.period?.startDate} → {report.period?.endDate}
      </div>
    </div>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 20 }}>
      <KpiCard label="Total Sales" value={fmtMoney(s.total_sales)} color="#1e4d8c" sub={`${s.invoice_count || 0} invoices`} />
      <KpiCard label="Total Collected" value={fmtMoney(s.total_collected)} color="#059669" sub={`Cash ${fmtMoney(s.receipt_cash)} · Chq ${fmtMoney(s.receipt_cheque)}`} />
      <KpiCard label="Outstanding" value={fmtMoney(s.portfolio_outstanding)} color="#b45309" sub={`${s.open_invoice_count || 0} open · ${s.shops_with_balance || 0} shops`} />
      <KpiCard label="Sales Returns" value={fmtMoney(s.return_value)} color="#dc2626" sub={`${s.return_count || 0} returns`} />
      <KpiCard label="Cash Shortage" value={fmtMoney(s.cash_shortage)} color={s.cash_shortage > 0 ? '#dc2626' : 'var(--text-1)'} sub={`${s.shortage_days || 0} shortage day(s)`} />
      <KpiCard label="Handovers" value={String(s.handover_count || 0)} color="#7c3aed" sub={`${s.handovers_approved || 0} approved · ${s.handovers_pending || 0} pending`} />
    </div>

    <Section title="Sales & Collection">
      <div style={{ display: 'grid', gridTemplateColumns: adminMode ? '1fr 1fr' : '1fr', gap: 16 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 8, color: 'var(--text-2)' }}>Sales</div>
          {[
            ['Cash sales', s.cash_sales],
            ['Credit sales', s.credit_sales],
            ['Cheque sales', s.cheque_sales],
            ['Total sales', s.total_sales],
          ].map(([l, v]) => (
            <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', fontSize: 13 }}>
              <span style={{ color: 'var(--text-2)' }}>{l}</span>
              <span style={{ fontWeight: 600 }}>{fmtMoney(v)}</span>
            </div>
          ))}
        </div>
        <div>
          <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 8, color: 'var(--text-2)' }}>Collection</div>
          {[
            ['On invoices', s.invoice_collected],
            ['Receipt cash', s.receipt_cash],
            ['Receipt cheque', s.receipt_cheque],
            ['Receipt settlements', s.receipt_applied],
            ['Total collected', s.total_collected],
          ].map(([l, v]) => (
            <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', fontSize: 13, borderTop: l === 'Total collected' ? '1px solid var(--border)' : undefined }}>
              <span style={{ color: 'var(--text-2)', fontWeight: l === 'Total collected' ? 700 : 400 }}>{l}</span>
              <span style={{ fontWeight: l === 'Total collected' ? 800 : 600 }}>{fmtMoney(v)}</span>
            </div>
          ))}
        </div>
      </div>
    </Section>

    <Section title="Cash Settlement & Shortages">
      {[
        ['Cash (system)', s.cash_system],
        ['Cash (actual)', s.cash_actual],
        ['Variance', s.cash_variance],
        ['Cash shortage', s.cash_shortage],
        ['Cheques handed over', s.cheque_handover],
      ].map(([l, v]) => (
        <div key={l} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', fontSize: 13 }}>
          <span style={{ color: 'var(--text-2)' }}>{l}</span>
          <span style={{ fontWeight: 600, color: l === 'Cash shortage' && Number(v) > 0 ? '#dc2626' : undefined }}>{fmtMoney(v)}</span>
        </div>
      ))}
      {(report.handovers || []).length > 0 && (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="table">
            <thead>
              <tr>
                <th>Date</th>
                <th style={{ textAlign: 'right' }}>System</th>
                <th style={{ textAlign: 'right' }}>Actual</th>
                <th style={{ textAlign: 'right' }}>Shortage</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {report.handovers.map((h, i) => (
                <tr key={i}>
                  <td>{h.handover_date}</td>
                  <td style={{ textAlign: 'right' }}>{fmtMoney(h.cash_system)}</td>
                  <td style={{ textAlign: 'right' }}>{fmtMoney(h.cash_actual)}</td>
                  <td style={{ textAlign: 'right', color: h.cash_shortage > 0 ? '#dc2626' : undefined }}>{h.cash_shortage > 0 ? fmtMoney(h.cash_shortage) : '—'}</td>
                  <td style={{ textTransform: 'capitalize' }}>{h.status === 'open' ? 'Pending' : h.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>

    <Section title={`Outstanding by Shop (${(report.outstanding_shops || []).length})`} defaultOpen={false}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Shop</th><th>Shop #</th><th style={{ textAlign: 'right' }}>Open Inv.</th><th style={{ textAlign: 'right' }}>Balance</th></tr>
          </thead>
          <tbody>
            {(report.outstanding_shops || []).length === 0
              ? <tr><td colSpan={4} className="table-empty">No outstanding balance</td></tr>
              : report.outstanding_shops.map((r, i) => (
                <tr key={i}>
                  <td className="text-strong">{r.shop_name}</td>
                  <td className="mono">{r.shop_number || '—'}</td>
                  <td style={{ textAlign: 'right' }}>{r.open_invoices}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtMoney(r.balance_due)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </Section>

    <Section title={`Sales Invoices (${(report.invoices || []).length})`} defaultOpen={false}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Invoice</th><th>Shop</th><th>Date</th><th style={{ textAlign: 'right' }}>Bill</th><th style={{ textAlign: 'right' }}>Received</th><th style={{ textAlign: 'right' }}>Balance</th></tr>
          </thead>
          <tbody>
            {(report.invoices || []).map((r, i) => (
              <tr key={i}>
                <td className="mono">{r.invoice_number}</td>
                <td>{r.shop_name}</td>
                <td>{r.invoice_date}</td>
                <td style={{ textAlign: 'right' }}>{fmtMoney(r.bill_amount)}</td>
                <td style={{ textAlign: 'right' }}>{fmtMoney(r.received)}</td>
                <td style={{ textAlign: 'right' }}>{fmtMoney(r.balance_due)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>

    <Section title={`Sales Returns (${(report.returns || []).length})`} defaultOpen={false}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr><th>Date</th><th>Return #</th><th>Shop</th><th>Invoice</th><th style={{ textAlign: 'right' }}>Value</th><th>Status</th></tr>
          </thead>
          <tbody>
            {(report.returns || []).length === 0
              ? <tr><td colSpan={6} className="table-empty">No returns in this period</td></tr>
              : report.returns.map((r, i) => (
                <tr key={i}>
                  <td>{r.return_date}</td>
                  <td className="mono">#{r.return_id}</td>
                  <td>{r.shop_name || '—'}</td>
                  <td className="mono">{r.invoice_number}</td>
                  <td style={{ textAlign: 'right', fontWeight: 600 }}>{fmtMoney(r.return_value)}</td>
                  <td style={{ textTransform: 'capitalize' }}>{r.status}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </Section>
  </>
  );
}

export default function RepMonthlySummary({ adminMode = false, embedded = false }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const defaults = useMemo(() => monthRangeIso(), []);
  const [startDate, setStartDate] = useState(defaults.startDate);
  const [endDate, setEndDate] = useState(defaults.endDate);
  const [repId, setRepId] = useState(searchParams.get('spId') || '');
  const [reps, setReps] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!adminMode) return;
    salespersonApi.list({ is_active: 'true' })
      .then(r => setReps(r.data.salespersons || []))
      .catch(() => {});
  }, [adminMode]);

  const params = useCallback(() => {
    const p = { startDate, endDate };
    if (adminMode && repId) p.salespersonId = repId;
    return p;
  }, [startDate, endDate, repId, adminMode]);

  const load = useCallback(async () => {
    if (adminMode && !repId) {
      setError('Select a rep');
      return;
    }
    setError('');
    setLoading(true);
    setReport(null);
    try {
      const res = adminMode
        ? await reportsApi.repMonthlySummary(params())
        : await api.get('/rep/monthly-summary', { params: { startDate, endDate } });
      setReport(res.data.report);
    } catch (ex) {
      setError(ex.response?.data?.message || 'Failed to load report');
    } finally {
      setLoading(false);
    }
  }, [adminMode, params, repId, startDate, endDate]);

  const exportFile = async (format) => {
    if (adminMode && !repId) return;
    setExporting(true);
    try {
      const p = { ...params(), format };
      const res = adminMode
        ? await api.get('/reports/rep/monthly-summary', { params: p, responseType: 'blob', timeout: 120000 })
        : await api.get('/rep/monthly-summary', { params: { startDate, endDate, format }, responseType: 'blob', timeout: 120000 });
      downloadBlob(res.data, format === 'pdf' ? 'rep-monthly-summary.pdf' : 'rep-monthly-summary.xlsx');
    } catch {
      setError('Export failed');
    } finally {
      setExporting(false);
    }
  };

  const filters = (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 16 }}>
      {adminMode && (
        <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
          <label className="form-label">Rep</label>
          <select className="form-select" value={repId} onChange={e => setRepId(e.target.value)}>
            <option value="">Select rep…</option>
            {reps.map(r => (
              <option key={r.id} value={r.id}>
                {r.full_name}{r.rep_number ? ` (#${r.rep_number})` : ''}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="form-group" style={{ marginBottom: 0 }}>
        <label className="form-label">From</label>
        <input type="date" className="form-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
      </div>
      <div className="form-group" style={{ marginBottom: 0 }}>
        <label className="form-label">To</label>
        <input type="date" className="form-input" value={endDate} onChange={e => setEndDate(e.target.value)} />
      </div>
      <button type="button" className="btn btn-primary btn-sm" onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Load'}</button>
      <button type="button" className="btn btn-secondary btn-sm" disabled={!report || exporting} onClick={() => exportFile('pdf')}>PDF</button>
      <button type="button" className="btn btn-secondary btn-sm" disabled={!report || exporting} onClick={() => exportFile('xlsx')}>Excel</button>
      <button type="button" className="btn btn-secondary btn-sm" disabled={!report} onClick={() => window.print()}>Print</button>
    </div>
  );

  const content = (
    <>
      <style>{`
        @media print {
          .no-print, .rep-bottom-nav { display: none !important; }
          body { background: #fff; }
          .rms-print-area { padding: 0 !important; }
        }
      `}</style>
      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}
      <div className="no-print">{filters}</div>
      {!report && !loading && (
        <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
          Set the month range{adminMode ? ' and rep' : ''}, then click <strong>Load</strong>.
        </div>
      )}
      {loading && (
        <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>Loading report…</div>
      )}
      {report && (
        <div className="rms-print-area"><ReportBody report={report} adminMode={adminMode} /></div>
      )}
    </>
  );

  if (embedded) {
    return <div style={{ padding: '0 0 8px' }}>{content}</div>;
  }

  if (adminMode) {
    return (
      <Layout title="Rep Monthly Summary">
        <div className="page-header">
          <div className="page-header-left">
            <h2>Rep Monthly Summary</h2>
            <p>Full monthly report — sales, collection, outstanding, returns, cash settlement & shortages</p>
          </div>
        </div>
        <div className="card" style={{ padding: 20 }}>{content}</div>
      </Layout>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-base)', paddingBottom: 84 }}>
      <div className="no-print" style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '12px 16px', borderBottom: '1px solid var(--border)', background: 'var(--bg-elevated)',
      }}>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate(-1)}>← Back</button>
        <span style={{ fontWeight: 800, fontSize: 13, letterSpacing: 0.5 }}>MONTHLY SUMMARY</span>
        <button type="button" className="btn btn-ghost btn-sm" disabled={!report} onClick={() => window.print()}>Print</button>
      </div>
      <div style={{ padding: '16px 16px 0' }}>{content}</div>
      <RepBottomNav />
    </div>
  );
}
