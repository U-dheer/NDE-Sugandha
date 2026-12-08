import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { reportsApi } from '../services/day10';
import api from '../services/api';
import RepBottomNav from '../components/RepBottomNav';

const LK = 'Asia/Colombo';

function todayISO() {
  return new Date().toLocaleDateString('en-CA', { timeZone: LK });
}
function firstOfMonthISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
function fmtDate(v) {
  if (!v) return '—';
  try { return new Date(v + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); }
  catch { return String(v).slice(0, 10); }
}
function fmtMoney(n) {
  return 'Rs. ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

const STATUS_INV = {
  paid:      { bg: '#d1fae5', color: '#065f46', label: 'Paid' },
  partial:   { bg: '#fef3c7', color: '#92400e', label: 'Partial' },
  open:      { bg: '#fee2e2', color: '#991b1b', label: 'Unpaid' },
  cancelled: { bg: '#f1f5f9', color: '#64748b', label: 'Cancelled' },
};
const STATUS_PRE = {
  draft:     { bg: '#ede9fe', color: '#5b21b6', label: 'Draft' },
  open:      { bg: '#dbeafe', color: '#1e40af', label: 'Open' },
  submitted: { bg: '#d1fae5', color: '#065f46', label: 'Submitted' },
  completed: { bg: '#f0fdf4', color: '#166534', label: 'Completed' },
  cancelled: { bg: '#fee2e2', color: '#991b1b', label: 'Cancelled' },
};
const STATUS_RET = {
  pending:  { bg: '#fef3c7', color: '#d97706', label: 'Pending' },
  approved: { bg: '#d1fae5', color: '#059669', label: 'Approved' },
  rejected: { bg: '#fee2e2', color: '#dc2626', label: 'Rejected' },
};

function StatusChip({ map, status }) {
  const s = (map && map[status]) || { bg: '#f1f5f9', color: '#64748b', label: status || '—' };
  return (
    <span style={{
      display: 'inline-block', padding: '2px 9px', borderRadius: 20,
      background: s.bg, color: s.color, fontSize: 11, fontWeight: 700,
    }}>{s.label}</span>
  );
}

const TABS = [
  { key: 'invoices',   label: 'Invoice Report', xlsxPath: 'reports/field/monthly-invoices',   xlsxFile: 'invoices.xlsx',   pdfPath: 'reports/field/monthly-invoices',   pdfFile: 'invoices.pdf' },
  { key: 'products',   label: 'Product-wise',   xlsxPath: 'reports/physical/daily-sales',      xlsxFile: 'products.xlsx',   pdfPath: 'reports/physical/daily-sales',     pdfFile: 'products.pdf' },
  { key: 'returns',    label: 'Returns',        xlsxPath: 'reports/physical/sales-returns',    xlsxFile: 'returns.xlsx',    pdfPath: 'reports/physical/sales-returns',   pdfFile: 'returns.pdf' },
  { key: 'preorders',  label: 'Pre-orders',     xlsxPath: 'reports/field/pre-orders',          xlsxFile: 'pre-orders.xlsx', pdfPath: 'reports/field/pre-orders',         pdfFile: 'pre-orders.pdf' },
  { key: 'handovers',  label: 'Collections',    noDownload: true },
];

export default function RepReports() {
  const navigate = useNavigate();
  const [tab,        setTab]        = useState('invoices');
  const [startDate,  setStartDate]  = useState(firstOfMonthISO());
  const [endDate,    setEndDate]    = useState(todayISO());
  const [loading,    setLoading]    = useState(false);
  const [dlLoading,  setDlLoading]  = useState('');   // 'xlsx' | 'pdf' | ''
  const [error,      setError]      = useState('');
  const [report,     setReport]     = useState(null);

  const currentTab = TABS.find(t => t.key === tab);
  const dateParams = { startDate, endDate };

  async function loadReport() {
    if (!startDate || !endDate) { setError('Please set both dates.'); return; }
    if (startDate > endDate)    { setError('Start date must be before end date.'); return; }
    setError(''); setLoading(true); setReport(null);
    try {
      let res;
      if (tab === 'invoices')   res = await reportsApi.fieldMonthlyInvoices(dateParams);
      if (tab === 'products')   res = await reportsApi.dailySales(dateParams);
      if (tab === 'returns')    res = await reportsApi.salesReturns(dateParams);
      if (tab === 'preorders')  res = await reportsApi.fieldPreOrders(dateParams);
      if (tab === 'handovers') {
        res = await api.get('/rep/handovers');
        const all = res.data.handovers || [];
        const filtered = all.filter(h => {
          const d = String(h.handover_date).slice(0, 10);
          return d >= startDate && d <= endDate;
        });
        setReport(filtered);
        return;
      }
      setReport(res.data.report);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to load report.');
    } finally { setLoading(false); }
  }

  async function downloadXlsx() {
    if (!startDate || !endDate || startDate > endDate) { setError('Set a valid date range first.'); return; }
    setDlLoading('xlsx'); setError('');
    try {
      const { data } = await reportsApi.download(currentTab.xlsxPath, dateParams, currentTab.xlsxFile);
      downloadBlob(data, currentTab.xlsxFile);
    } catch { setError('Excel download failed.'); }
    finally { setDlLoading(''); }
  }

  async function downloadPdf() {
    if (!startDate || !endDate || startDate > endDate) { setError('Set a valid date range first.'); return; }
    setDlLoading('pdf'); setError('');
    try {
      const { data } = await reportsApi.downloadPdf(currentTab.pdfPath, dateParams, currentTab.pdfFile);
      downloadBlob(data, currentTab.pdfFile);
    } catch { setError('PDF download failed.'); }
    finally { setDlLoading(''); }
  }

  function handleTabChange(key) {
    setTab(key); setReport(null); setError('');
  }

  const rows = tab === 'products'
    ? (Array.isArray(report) ? report : report?.daily || [])
    : (Array.isArray(report) ? report : []);

  const totalInvoiced   = tab === 'invoices'  ? rows.reduce((s, r) => s + Number(r.bill_amount  || 0), 0) : 0;
  const totalBalance    = tab === 'invoices'  ? rows.reduce((s, r) => s + Number(r.balance_due  || 0), 0) : 0;
  const totalRevenue    = tab === 'products'  ? rows.reduce((s, r) => s + Number(r.revenue      || 0), 0) : 0;
  const totalQty        = tab === 'products'  ? rows.reduce((s, r) => s + Number(r.qty_sold     || 0), 0) : 0;
  const totalOrderValue = tab === 'preorders' ? rows.reduce((s, r) => s + Number(r.order_total  || 0), 0) : 0;

  const busy = loading || !!dlLoading;

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', paddingBottom: 80 }}>

      {/* ── Header ── */}
      <div style={{
        background: 'linear-gradient(135deg, #0f2744 0%, #1e4d8c 100%)',
        color: '#fff', padding: '0 16px', paddingTop: 'env(safe-area-inset-top, 0px)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 0 10px' }}>
          <button onClick={() => navigate('/rep/dashboard')} style={{
            background: 'rgba(255,255,255,0.12)', border: 'none', borderRadius: 10,
            color: '#fff', width: 36, height: 36, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <polyline points="15 18 9 12 15 6"/>
            </svg>
          </button>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800, letterSpacing: -0.3 }}>My Reports</div>
            <div style={{ fontSize: 11, opacity: 0.7, marginTop: 1 }}>
              {fmtDate(startDate)} — {fmtDate(endDate)}
            </div>
          </div>
        </div>

        {/* Date range */}
        <div style={{ display: 'flex', gap: 8, paddingBottom: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.6)', marginBottom: 4 }}>From</div>
            <input type="date" value={startDate}
              onChange={e => { setStartDate(e.target.value); setReport(null); }}
              style={{
                width: '100%', padding: '8px 10px', borderRadius: 10, border: 'none',
                background: 'rgba(255,255,255,0.12)', color: '#fff', fontSize: 13,
                colorScheme: 'dark', boxSizing: 'border-box',
              }}
            />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.6)', marginBottom: 4 }}>To</div>
            <input type="date" value={endDate}
              onChange={e => { setEndDate(e.target.value); setReport(null); }}
              style={{
                width: '100%', padding: '8px 10px', borderRadius: 10, border: 'none',
                background: 'rgba(255,255,255,0.12)', color: '#fff', fontSize: 13,
                colorScheme: 'dark', boxSizing: 'border-box',
              }}
            />
          </div>
        </div>

        {/* Sub-tabs */}
        <div style={{ display: 'flex', marginBottom: -1, overflowX: 'auto' }}>
          {TABS.map(t => (
            <button key={t.key} onClick={() => handleTabChange(t.key)} style={{
              flex: '0 0 auto', padding: '8px 14px', border: 'none', cursor: 'pointer',
              fontSize: 12, fontWeight: 700,
              background: tab === t.key ? '#fff' : 'transparent',
              color: tab === t.key ? '#0f2744' : 'rgba(255,255,255,0.65)',
              borderRadius: '10px 10px 0 0',
              borderBottom: tab === t.key ? '2px solid #fff' : '2px solid transparent',
              transition: 'all 0.15s', whiteSpace: 'nowrap',
            }}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Body ── */}
      <div style={{ padding: 14 }}>

        <button
          type="button"
          onClick={() => navigate('/rep/monthly-summary')}
          style={{
            width: '100%', marginBottom: 12, padding: '14px 16px', borderRadius: 12, border: 'none',
            background: 'linear-gradient(90deg, #4c1d95 0%, #7c3aed 100%)', color: '#fff',
            textAlign: 'left', cursor: 'pointer', boxShadow: '0 3px 12px rgba(124,58,237,0.25)',
          }}
        >
          <div style={{ fontWeight: 800, fontSize: 14 }}>Monthly Full Summary</div>
          <div style={{ fontSize: 11, opacity: 0.8, marginTop: 4 }}>
            One report: sales, collection, outstanding, returns, cash settlement & shortages
          </div>
        </button>

        {/* Action buttons row */}
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          {/* Load */}
          <button onClick={loadReport} disabled={busy} style={{
            flex: 2, padding: '12px 0', borderRadius: 12, border: 'none',
            background: loading ? '#94a3b8' : 'linear-gradient(90deg, #db2777 0%, #9d174d 100%)',
            color: '#fff', fontWeight: 700, fontSize: 13,
            cursor: busy ? 'not-allowed' : 'pointer',
            boxShadow: loading ? 'none' : '0 3px 12px rgba(219,39,119,0.3)',
          }}>
            {loading ? 'Loading…' : 'Load Report'}
          </button>

          {/* Excel */}
          {!currentTab?.noDownload && <button onClick={downloadXlsx} disabled={busy} style={{
            flex: 1, padding: '12px 0', borderRadius: 12, border: 'none',
            background: dlLoading === 'xlsx' ? '#94a3b8' : '#16a34a',
            color: '#fff', fontWeight: 700, fontSize: 13,
            cursor: busy ? 'not-allowed' : 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
          }}>
            {dlLoading === 'xlsx' ? (
              <Spinner />
            ) : (
              <>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7 10 12 15 17 10"/>
                  <line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                Excel
              </>
            )}
          </button>}

          {/* PDF */}
          {!currentTab?.noDownload && <button onClick={downloadPdf} disabled={busy} style={{
            flex: 1, padding: '12px 0', borderRadius: 12, border: 'none',
            background: dlLoading === 'pdf' ? '#94a3b8' : '#dc2626',
            color: '#fff', fontWeight: 700, fontSize: 13,
            cursor: busy ? 'not-allowed' : 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
          }}>
            {dlLoading === 'pdf' ? (
              <Spinner />
            ) : (
              <>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="7 10 12 15 17 10"/>
                  <line x1="12" y1="15" x2="12" y2="3"/>
                </svg>
                PDF
              </>
            )}
          </button>}
        </div>

        {error && (
          <div style={{
            background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: 10,
            padding: '10px 14px', color: '#991b1b', fontSize: 13, marginBottom: 12,
          }}>{error}</div>
        )}

        {/* ── Invoice Report ── */}
        {tab === 'invoices' && report !== null && (
          rows.length === 0 ? <EmptyState label="No invoices found for this period." /> : (
            <>
              <SummaryRow items={[
                { label: 'Invoices',     value: rows.length },
                { label: 'Total Billed', value: fmtMoney(totalInvoiced) },
                { label: 'Outstanding',  value: fmtMoney(totalBalance) },
              ]} />
              {rows.map((r, i) => (
                <div key={i} style={cardStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: '#0f2744' }}>{r.invoice_number}</div>
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{r.customer_name}</div>
                    </div>
                    <StatusChip map={STATUS_INV} status={r.status} />
                  </div>
                  <div style={{ display: 'flex', gap: 12, marginTop: 10 }}>
                    <KV label="Date"    value={fmtDate(r.invoice_date)} />
                    <KV label="Amount"  value={fmtMoney(r.bill_amount)} />
                    <KV label="Balance" value={fmtMoney(r.balance_due)} highlight={Number(r.balance_due) > 0} />
                  </div>
                  {r.payment_type && (
                    <div style={{ marginTop: 6, fontSize: 11, color: '#94a3b8', textTransform: 'capitalize' }}>
                      {r.payment_type} payment
                    </div>
                  )}
                </div>
              ))}
            </>
          )
        )}

        {/* ── Product-wise Report ── */}
        {tab === 'products' && report !== null && (
          rows.length === 0 ? <EmptyState label="No product sales found for this period." /> : (
            <>
              <SummaryRow items={[
                { label: 'Products',  value: rows.length },
                { label: 'Total Qty', value: Number(totalQty).toLocaleString() },
                { label: 'Revenue',   value: fmtMoney(totalRevenue) },
              ]} />
              {rows.map((r, i) => (
                <div key={i} style={cardStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 13, color: '#0f2744' }}>{r.product_name}</div>
                      {r.sku && <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 1 }}>{r.sku}</div>}
                    </div>
                    {r.sale_date && <div style={{ fontSize: 11, color: '#64748b' }}>{fmtDate(r.sale_date)}</div>}
                  </div>
                  <div style={{ display: 'flex', gap: 12, marginTop: 10 }}>
                    <KV label="Qty Sold" value={Number(r.qty_sold || 0).toLocaleString()} />
                    <KV label="Revenue"  value={fmtMoney(r.revenue)} />
                    <KV label="Invoices" value={r.invoice_count ?? '—'} />
                  </div>
                </div>
              ))}
            </>
          )
        )}

        {/* ── Returns Report ── */}
        {tab === 'returns' && report !== null && (
          rows.length === 0 ? <EmptyState label="No returns found for this period." /> : (
            <>
              <SummaryRow items={[
                { label: 'Returns',  value: rows.length },
                { label: 'Products', value: [...new Set(rows.map(r => r.product_name))].length },
                { label: 'Shops',    value: [...new Set(rows.map(r => r.customer_name))].length },
              ]} />
              {rows.map((r, i) => (
                <div key={i} style={cardStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: '#0f2744' }}>Return #{r.return_id}</div>
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{r.customer_name}</div>
                    </div>
                    <StatusChip map={STATUS_RET} status={r.status} />
                  </div>
                  <div style={{ display: 'flex', gap: 12, marginTop: 10 }}>
                    <KV label="Date"    value={fmtDate(r.date)} />
                    <KV label="Product" value={r.product_name} />
                    <KV label="Qty"     value={r.qty} />
                  </div>
                  {r.reason && (
                    <div style={{ marginTop: 6, fontSize: 11, color: '#64748b' }}>Reason: {r.reason}</div>
                  )}
                </div>
              ))}
            </>
          )
        )}

        {/* ── Pre-orders Report ── */}
        {tab === 'preorders' && report !== null && (
          rows.length === 0 ? <EmptyState label="No pre-orders found for this period." /> : (
            <>
              <SummaryRow items={[
                { label: 'Orders',      value: rows.length },
                { label: 'Total Value', value: fmtMoney(totalOrderValue) },
                { label: 'Shops',       value: [...new Set(rows.map(r => r.shop_name))].length },
              ]} />
              {rows.map((r, i) => (
                <div key={i} style={cardStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: '#0f2744', fontFamily: 'monospace' }}>
                        {r.preorder_number}
                      </div>
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{r.shop_name}</div>
                    </div>
                    <StatusChip map={STATUS_PRE} status={r.status} />
                  </div>
                  <div style={{ display: 'flex', gap: 12, marginTop: 10 }}>
                    <KV label="Date"  value={fmtDate(r.created_date)} />
                    <KV label="Items" value={r.item_count} />
                    <KV label="Value" value={fmtMoney(r.order_total)} />
                  </div>
                  {r.visit_date && (
                    <div style={{ marginTop: 6, fontSize: 11, color: '#64748b' }}>
                      Expected visit: {fmtDate(r.visit_date)}
                    </div>
                  )}
                </div>
              ))}
            </>
          )
        )}

        {/* ── Handovers / Collection Breakdown ── */}
        {tab === 'handovers' && report !== null && (() => {
          const hdRows = Array.isArray(report) ? report : [];
          const totalSys    = hdRows.reduce((s, h) => s + Number(h.total_cash_system  || 0), 0);
          const totalActual = hdRows.reduce((s, h) => s + Number(h.total_cash_actual  || 0), 0);
          const totalCheque = hdRows.reduce((s, h) => s + Number(h.total_cheque_system|| 0), 0);
          const totalVar    = hdRows.reduce((s, h) => s + Number(h.variance           || 0), 0);
          const ST = { open: { bg: '#dbeafe', color: '#1e40af', label: 'Open' }, approved: { bg: '#d1fae5', color: '#065f46', label: 'Approved' }, rejected: { bg: '#fee2e2', color: '#991b1b', label: 'Rejected' } };
          return hdRows.length === 0 ? <EmptyState label="No handovers found for this period." /> : (
            <>
              <SummaryRow items={[
                { label: 'Handovers',   value: hdRows.length },
                { label: 'Cash System', value: fmtMoney(totalSys) },
                { label: 'Cash Actual', value: fmtMoney(totalActual) },
              ]} />
              <SummaryRow items={[
                { label: 'Cheques',   value: fmtMoney(totalCheque) },
                { label: 'Variance',  value: (totalVar < -0.01 ? '' : '+') + fmtMoney(totalVar) },
                { label: 'Approved',  value: hdRows.filter(h => h.status === 'approved').length },
              ]} />
              {hdRows.map((h, i) => {
                const s = ST[h.status] || ST.open;
                const v = Number(h.variance);
                return (
                  <div key={i} style={cardStyle}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13, color: '#0f2744' }}>{fmtDate(h.handover_date)}</div>
                        {h.is_manual && <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 1 }}>Manual</div>}
                      </div>
                      <span style={{ display: 'inline-block', padding: '2px 9px', borderRadius: 20, background: s.bg, color: s.color, fontSize: 11, fontWeight: 700 }}>{s.label}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                      <KV label="Cash (System)" value={fmtMoney(h.total_cash_system)} />
                      <KV label="Cash (Actual)" value={fmtMoney(h.total_cash_actual)} />
                      <KV label="Cheques"       value={`${h.cheque_count || 0} item${h.cheque_count !== 1 ? 's' : ''}`} />
                    </div>
                    {v !== 0 && (
                      <div style={{ marginTop: 6, fontSize: 11, fontWeight: 700, color: v < 0 ? '#dc2626' : '#16a34a' }}>
                        Variance: {v > 0 ? '+' : ''}{fmtMoney(v)} {v < 0 ? '(shortage)' : '(excess)'}
                      </div>
                    )}
                    {h.rejection_reason && (
                      <div style={{ marginTop: 6, fontSize: 11, color: '#dc2626' }}>Rejected: {h.rejection_reason}</div>
                    )}
                  </div>
                );
              })}
            </>
          );
        })()}

        {/* Empty prompt */}
        {report === null && !loading && !error && (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#94a3b8', fontSize: 13 }}>
            <div style={{ fontSize: 36, marginBottom: 10 }}>📊</div>
            <div style={{ fontWeight: 600 }}>Set a date range and tap Load Report</div>
            <div style={{ marginTop: 6, fontSize: 12 }}>or tap Excel / PDF to download directly</div>
          </div>
        )}
      </div>

      <RepBottomNav active="reports" />
    </div>
  );
}

/* ── Sub-components ── */

const cardStyle = {
  background: '#fff', borderRadius: 14, padding: '13px 14px', marginBottom: 10,
  boxShadow: '0 1px 6px rgba(0,0,0,0.06)', border: '1px solid rgba(0,0,0,0.05)',
};

function KV({ label, value, highlight }) {
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600, letterSpacing: 0.3 }}>{label}</div>
      <div style={{
        fontSize: 13, fontWeight: 700, color: highlight ? '#dc2626' : '#1e293b',
        marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>{value ?? '—'}</div>
    </div>
  );
}

function EmptyState({ label }) {
  return (
    <div style={{ textAlign: 'center', padding: '32px 20px', color: '#94a3b8', fontSize: 13 }}>
      <div style={{ fontSize: 30, marginBottom: 8 }}>📭</div>
      {label}
    </div>
  );
}

function SummaryRow({ items }) {
  return (
    <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
      {items.map((item, i) => (
        <div key={i} style={{
          flex: 1, background: '#fff', borderRadius: 12, padding: '10px 12px',
          boxShadow: '0 1px 4px rgba(0,0,0,0.06)', border: '1px solid rgba(0,0,0,0.05)',
          textAlign: 'center',
        }}>
          <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 600 }}>{item.label}</div>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#0f2744', marginTop: 3 }}>{item.value}</div>
        </div>
      ))}
    </div>
  );
}

function Spinner() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
      style={{ animation: 'spin 0.8s linear infinite' }}>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/>
    </svg>
  );
}
