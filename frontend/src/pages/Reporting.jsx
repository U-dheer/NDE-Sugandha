import { useEffect, useMemo, useReducer, useState, useRef } from 'react';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useAuth } from '../context/AuthContext';
import { useBranding } from '../context/BrandingContext';
import { Link, useLocation } from 'react-router-dom';
import { reportsApi } from '../services/day10';
import { salespersonApi, salesRouteApi, shopApi } from '../services/day7';
import { financeApi } from '../services/finance';
import { financeOutletName } from './financeShared';
import { fmtQty, fmtReportDate } from '../utils';

function defaultRange() {
  const end = new Date();
  const start = new Date(end.getFullYear(), end.getMonth(), 1);
  const f = (d) => d.toISOString().slice(0, 10);
  return { startDate: f(start), endDate: f(end) };
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 250);
}


function ReportToolbar({ loading, onLoad, onExcel, onPdf }) {
  return (
    <div className="filter-bar" style={{ marginBottom: 16 }}>
      <button type="button" className="btn btn-primary btn-sm" disabled={loading} onClick={onLoad}>Load</button>
      <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={onExcel}>Excel</button>
      <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={onPdf}>PDF</button>
    </div>
  );
}

function reportPageSlice(rows, page, rpp) {
  const list = Array.isArray(rows) ? rows : [];
  const total = list.length;
  const start = Math.max(0, (page - 1) * rpp);
  return { slice: list.slice(start, start + rpp), total };
}

const PG_KEYS = [
  'invReorder', 'invBatches', 'loadings', 'unloadings', 'dailySales', 'dailyMkt',
  'balCurr', 'balLoad', 'balUnload', 'balSale', 'returns',
  'salePeriod', 'saleTop', 'rep', 'credCust', 'credPdc', 'prodOrd', 'prodTrend',
  'distRep', 'distRoute', 'distType',
  'shopRoute', 'shopCat', 'agingRep', 'agingRoute', 'agingShop',
  'rwCredit', 'rwPdc', 'rwAging',
];

function initReportPaging() {
  const o = {};
  PG_KEYS.forEach((k) => { o[k] = { page: 1, rpp: 8 }; });
  return o;
}

function reportPagingReducer(state, action) {
  const cur = state[action.key] || { page: 1, rpp: 8 };
  switch (action.type) {
    case 'setPage':
      return { ...state, [action.key]: { ...cur, page: action.page } };
    case 'setRpp':
      return { ...state, [action.key]: { page: 1, rpp: action.rpp } };
    case 'reset':
      return { ...state, [action.key]: { page: 1, rpp: cur.rpp } };
    default:
      return state;
  }
}

function PagedReportBlock({ wrapStyle, total, page, rowsPerPage, onPageChange, onRowsPerPageChange, children }) {
  return (
    <div
      style={{
        marginBottom: 20,
        borderRadius: 'var(--r-lg)',
        border: '1px solid var(--border)',
        overflow: 'hidden',
        background: 'var(--bg-elevated)',
      }}
    >
      <div className="table-wrap" style={{ ...wrapStyle, marginBottom: 0 }}>
        <table className="table">{children}</table>
      </div>
      <TablePagination
        total={total}
        page={page}
        rowsPerPage={rowsPerPage}
        onPageChange={onPageChange}
        onRowsPerPageChange={onRowsPerPageChange}
      />
    </div>
  );
}

/** Renders a table + footer pagination; `children` receives the current page slice. */
function PagedRows({ rows, pgKey, pg, dispatchPg, wrapStyle, children }) {
  const cur = pg[pgKey] || { page: 1, rpp: 8 };
  const list = Array.isArray(rows) ? rows : [];
  const { slice, total } = reportPageSlice(list, cur.page, cur.rpp);
  return (
    <PagedReportBlock
      wrapStyle={wrapStyle}
      total={total}
      page={cur.page}
      rowsPerPage={cur.rpp}
      onPageChange={(p) => dispatchPg({ type: 'setPage', key: pgKey, page: p })}
      onRowsPerPageChange={(rpp) => dispatchPg({ type: 'setRpp', key: pgKey, rpp })}
    >
      {children(slice)}
    </PagedReportBlock>
  );
}

function fmtMatrixDate(dateStr) {
  const iso = String(dateStr ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '—';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
}

function LoadingMatrixPanel({ loading, matrixData, onLoad }) {
  const allSheetCols = matrixData
    ? matrixData.date_columns.flatMap(dc => dc.sheets)
    : [];

  return (
    <>
      {/* Mobile: shrink cells/fonts so the whole matrix fits a phone screen.
          !important overrides the per-cell inline styles below. */}
      <style>{`
        @media (max-width: 640px) {
          .loading-matrix th,
          .loading-matrix td { padding: 3px 4px !important; font-size: 10px !important; }
          .loading-matrix th > div { font-size: 8px !important; }
          .loading-matrix .mx-col-product {
            min-width: 72px !important;
            white-space: normal !important;
            word-break: break-word;
          }
        }
        @media (max-width: 380px) {
          .loading-matrix th,
          .loading-matrix td { padding: 2px 3px !important; font-size: 9px !important; }
        }
      `}</style>
      <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>
        7-day loading matrix — products × loading sheets. Filter by rep (above) or leave as All Reps.
      </p>
      <ReportToolbar loading={loading} onLoad={onLoad} onExcel={null} onPdf={null} />

      {matrixData && (
        matrixData.products.length === 0 ? (
          <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>
            No approved loading sheets in this date range.
          </div>
        ) : (
          <div style={{ overflowX: 'auto', borderRadius: 'var(--r-lg)', border: '1px solid var(--border)' }}>
            <table className="loading-matrix" style={{ borderCollapse: 'collapse', width: 'max-content', minWidth: '100%', fontSize: 13 }}>
              <thead>
                {/* Row 1 — dates, each spanning its sheets */}
                <tr>
                  <th rowSpan={2} style={thFixed}>SKU</th>
                  <th rowSpan={2} className="mx-col-product" style={{ ...thFixed, minWidth: 180, borderRight: '2px solid var(--border)' }}>Product</th>
                  {matrixData.date_columns.map(dc => (
                    <th
                      key={dc.date}
                      colSpan={dc.sheets.length}
                      style={{ ...thDate, borderRight: '1px solid var(--border)' }}
                    >
                      {fmtMatrixDate(dc.date)}
                    </th>
                  ))}
                  <th rowSpan={2} style={{ ...thFixed, textAlign: 'right', borderLeft: '2px solid var(--border)' }}>Total</th>
                </tr>
                {/* Row 2 — sheet numbers (rotated) */}
                <tr>
                  {matrixData.date_columns.flatMap((dc) =>
                    dc.sheets.map((sh, si) => (
                      <th
                        key={sh.id}
                        title={`${sh.rep_name} — ${sh.sheet_number}`}
                        style={{
                          ...thSheet,
                          borderRight: si === dc.sheets.length - 1 ? '1px solid var(--border)' : '1px solid var(--border-subtle, #e5e7eb)',
                        }}
                      >
                        <div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', whiteSpace: 'nowrap', fontSize: 11 }}>
                          {sh.sheet_number}
                        </div>
                      </th>
                    ))
                  )}
                </tr>
              </thead>
              <tbody>
                {matrixData.products.map((prod, ri) => {
                  let rowTotal = 0;
                  const dateCells = matrixData.date_columns.flatMap((dc) =>
                    dc.sheets.map((sh, si) => {
                      const qty = matrixData.cells[`${prod.product_id}_${sh.id}`] || 0;
                      rowTotal += qty;
                      return (
                        <td
                          key={sh.id}
                          style={{
                            textAlign: 'right',
                            padding: '6px 10px',
                            color: qty > 0 ? 'var(--text-1)' : 'var(--text-4, #ccc)',
                            borderRight: si === dc.sheets.length - 1 ? '1px solid var(--border)' : '1px solid var(--border-subtle, #e5e7eb)',
                            background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)',
                          }}
                        >
                          {qty > 0 ? fmtQty(qty) : ''}
                        </td>
                      );
                    })
                  );
                  return (
                    <tr key={prod.product_id}>
                      <td style={{ padding: '6px 10px', fontSize: 11, color: 'var(--text-3)', fontFamily: 'monospace', background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                        {prod.sku}
                      </td>
                      <td className="mx-col-product" style={{ padding: '6px 10px', fontWeight: 600, borderRight: '2px solid var(--border)', background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)', whiteSpace: 'nowrap' }}>
                        {prod.product_name}
                      </td>
                      {dateCells}
                      <td style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700, borderLeft: '2px solid var(--border)', background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)', color: rowTotal > 0 ? 'var(--success-text, #16a34a)' : 'var(--text-3)' }}>
                        {rowTotal > 0 ? fmtQty(rowTotal) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} style={{ padding: '6px 10px', fontWeight: 700, borderRight: '2px solid var(--border)', borderTop: '2px solid var(--border)', background: 'var(--bg-base)' }}>
                    Column totals
                  </td>
                  {allSheetCols.map((sh, si) => {
                    const colTotal = matrixData.products.reduce((sum, prod) => sum + (matrixData.cells[`${prod.product_id}_${sh.id}`] || 0), 0);
                    const isLastInDate = (() => {
                      let idx = 0;
                      for (const dc of matrixData.date_columns) {
                        idx += dc.sheets.length;
                        if (si < idx) return si === idx - 1;
                      }
                      return false;
                    })();
                    return (
                      <td
                        key={sh.id}
                        style={{
                          textAlign: 'right',
                          padding: '6px 10px',
                          fontWeight: 700,
                          borderTop: '2px solid var(--border)',
                          borderRight: isLastInDate ? '1px solid var(--border)' : '1px solid var(--border-subtle, #e5e7eb)',
                          background: 'var(--bg-base)',
                        }}
                      >
                        {colTotal > 0 ? fmtQty(colTotal) : ''}
                      </td>
                    );
                  })}
                  <td style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700, borderLeft: '2px solid var(--border)', borderTop: '2px solid var(--border)', background: 'var(--bg-base)', color: 'var(--success-text, #16a34a)' }}>
                    {fmtQty(matrixData.products.reduce((sum, prod) =>
                      sum + allSheetCols.reduce((s2, sh) => s2 + (matrixData.cells[`${prod.product_id}_${sh.id}`] || 0), 0), 0
                    ))}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )
      )}
    </>
  );
}

const thFixed = {
  padding: '8px 10px',
  background: 'var(--bg-base)',
  fontWeight: 600,
  fontSize: 12,
  borderBottom: '2px solid var(--border)',
  whiteSpace: 'nowrap',
  position: 'sticky',
  top: 0,
  zIndex: 1,
};

const thDate = {
  padding: '8px 10px',
  background: 'var(--bg-base)',
  fontWeight: 600,
  fontSize: 12,
  textAlign: 'center',
  borderBottom: '1px solid var(--border)',
  borderLeft: '1px solid var(--border)',
  position: 'sticky',
  top: 0,
  zIndex: 1,
};

const thSheet = {
  padding: '4px 6px',
  background: 'var(--bg-elevated)',
  fontWeight: 500,
  textAlign: 'center',
  height: 90,
  verticalAlign: 'bottom',
  borderBottom: '2px solid var(--border)',
  borderLeft: '1px solid var(--border-subtle, #e5e7eb)',
  position: 'sticky',
  top: 33,
  zIndex: 1,
};

function fmtMonthLabel(monthKey) {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || '—';
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
}

function fmtPeriodLabel(key, groupBy) {
  if (!key) return '—';
  if (groupBy === 'day') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return key;
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  }
  return fmtMonthLabel(key);
}

function SalesQtyMatrixPanel({ loading, matrixData, groupBy, onGroupByChange, onLoad, onExcel, onPdf }) {
  const periods = matrixData?.periods || [];
  const grandTotal = matrixData
    ? matrixData.products.reduce((s, prod) =>
        s + periods.reduce((ps, pk) => ps + (matrixData.cells[`${prod.product_id}_${pk}`] || 0), 0), 0)
    : 0;

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <p style={{ fontSize: 12, color: 'var(--text-3)', margin: 0 }}>
          Sales qty matrix — products × {groupBy === 'day' ? 'days' : 'months'}. Filter by rep (above) or leave as All Reps.
        </p>
        <div style={{ display: 'flex', gap: 0, border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden', marginLeft: 'auto' }}>
          {[{ v: 'month', l: 'Monthly' }, { v: 'day', l: 'Daily' }].map(opt => (
            <button key={opt.v} type="button"
              onClick={() => onGroupByChange(opt.v)}
              style={{
                padding: '5px 14px', fontSize: 12, fontWeight: groupBy === opt.v ? 700 : 400,
                background: groupBy === opt.v ? 'var(--primary)' : 'var(--bg-elevated)',
                color: groupBy === opt.v ? '#fff' : 'var(--text-2)',
                border: 'none', cursor: 'pointer',
              }}>
              {opt.l}
            </button>
          ))}
        </div>
      </div>

      <ReportToolbar loading={loading} onLoad={() => onLoad(groupBy)} onExcel={onExcel || null} onPdf={onPdf || null} />

      {matrixData && (
        matrixData.products.length === 0 ? (
          <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>
            No sales data in this date range.
          </div>
        ) : (
          <div style={{ overflowX: 'auto', borderRadius: 'var(--r-lg)', border: '1px solid var(--border)' }}>
            <table style={{ borderCollapse: 'collapse', width: 'max-content', minWidth: '100%', fontSize: 13 }}>
              <thead>
                <tr>
                  <th style={thFixed}>SKU</th>
                  <th style={{ ...thFixed, minWidth: 180, borderRight: '2px solid var(--border)' }}>Product</th>
                  {periods.map(pk => (
                    <th key={pk} style={{ ...thFixed, textAlign: 'right', minWidth: groupBy === 'day' ? 76 : 90, borderRight: '1px solid var(--border)' }}>
                      {fmtPeriodLabel(pk, groupBy)}
                    </th>
                  ))}
                  <th style={{ ...thFixed, textAlign: 'right', borderLeft: '2px solid var(--border)', minWidth: 80, color: 'var(--success-text, #16a34a)' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {matrixData.products.map((prod, ri) => {
                  let rowTotal = 0;
                  const cells = periods.map(pk => {
                    const qty = matrixData.cells[`${prod.product_id}_${pk}`] || 0;
                    rowTotal += qty;
                    return (
                      <td key={pk} style={{
                        textAlign: 'right', padding: '6px 10px',
                        color: qty > 0 ? 'var(--text-1)' : 'var(--text-4, #ccc)',
                        borderRight: '1px solid var(--border)',
                        background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)',
                      }}>
                        {qty > 0 ? fmtQty(qty) : ''}
                      </td>
                    );
                  });
                  return (
                    <tr key={prod.product_id}>
                      <td style={{ padding: '6px 10px', fontSize: 11, color: 'var(--text-3)', fontFamily: 'monospace', background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                        {prod.sku}
                      </td>
                      <td style={{ padding: '6px 10px', fontWeight: 600, borderRight: '2px solid var(--border)', background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)', whiteSpace: 'nowrap' }}>
                        {prod.product_name}
                      </td>
                      {cells}
                      <td style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700, borderLeft: '2px solid var(--border)', background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)', color: rowTotal > 0 ? 'var(--success-text, #16a34a)' : 'var(--text-3)' }}>
                        {rowTotal > 0 ? fmtQty(rowTotal) : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} style={{ padding: '6px 10px', fontWeight: 700, borderRight: '2px solid var(--border)', borderTop: '2px solid var(--border)', background: 'var(--bg-base)' }}>
                    Column totals
                  </td>
                  {periods.map(pk => {
                    const colTotal = matrixData.products.reduce((sum, prod) => sum + (matrixData.cells[`${prod.product_id}_${pk}`] || 0), 0);
                    return (
                      <td key={pk} style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700, borderRight: '1px solid var(--border)', borderTop: '2px solid var(--border)', background: 'var(--bg-base)', color: colTotal > 0 ? 'var(--success-text, #16a34a)' : 'var(--text-3)' }}>
                        {colTotal > 0 ? fmtQty(colTotal) : '—'}
                      </td>
                    );
                  })}
                  <td style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700, borderLeft: '2px solid var(--border)', borderTop: '2px solid var(--border)', background: 'var(--bg-base)', color: 'var(--success-text, #16a34a)' }}>
                    {fmtQty(grandTotal)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )
      )}
    </>
  );
}

export default function Reporting() {
  const { user } = useAuth();
  const { branding } = useBranding();
  const role = user?.role;
  const location = useLocation();
  const autoLoadedRef = useRef(false);
  const dr = useMemo(() => defaultRange(), []);
  const [startDate, setStartDate] = useState(dr.startDate);
  const [endDate, setEndDate] = useState(dr.endDate);
  const [groupBy, setGroupBy] = useState('day');
  const [storeType, setStoreType] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const [salesData,    setSalesData]    = useState(null);
  const [repData,      setRepData]      = useState(null);
  const [invData,      setInvData]      = useState(null);
  const [creditData,   setCreditData]   = useState(null);
  const [prodData,     setProdData]     = useState(null);
  const [expSumm,      setExpSumm]      = useState(null);
  const [stnData,      setStnData]      = useState(null);
  const [shopData,     setShopData]     = useState(null);
  const [newShopsCount, setNewShopsCount] = useState(0);
  const [agingData,    setAgingData]    = useState(null);
  const [agingBucket,  setAgingBucket]  = useState('all');
  const [shopSubTab,   setShopSubTab]   = useState('route');
  const [shopSearch,   setShopSearch]   = useState('');
  const [tab,          setTab]          = useState('sales');
  const [salesSubTab,     setSalesSubTab]     = useState('overview');
  const [salesSpId,       setSalesSpId]       = useState('');
  const [salesMatrixData, setSalesMatrixData] = useState(null);
  const [matrixGroupBy,   setMatrixGroupBy]   = useState('month');

  // Field Reports state
  const [fieldSubTab,      setFieldSubTab]      = useState('dcr');
  const [dcrDate,          setDcrDate]          = useState(new Date().toISOString().slice(0, 10));
  const [dcrData,          setDcrData]          = useState(null);
  const [monthlyInvData,   setMonthlyInvData]   = useState(null);
  const [debtorWiseData,   setDebtorWiseData]   = useState(null);
  const [fieldSpId,        setFieldSpId]        = useState('');
  const [fieldRouteId,     setFieldRouteId]     = useState('');
  const [fieldShopId,      setFieldShopId]      = useState('');
  const [fieldRoutes,      setFieldRoutes]      = useState([]);
  const [fieldShops,       setFieldShops]       = useState([]);

  // Physical stock reports
  const [invSubTab,    setInvSubTab]    = useState('status');
  const [salespersonId,setSalespersonId]= useState('');
  const [salespersons, setSalespersons] = useState([]);
  const [loadingsData, setLoadingsData] = useState(null);
  const [unloadData,   setUnloadData]   = useState(null);
  const [dailySalesData,setDailySalesData]=useState(null);
  const [stockBalData, setStockBalData] = useState(null);
  const [returnsData,  setReturnsData]  = useState(null);
  const [matrixData,   setMatrixData]   = useState(null);

  // Rep Wise tab state
  const [rwRepId,      setRwRepId]      = useState('');
  const [rwRouteId,    setRwRouteId]    = useState('');
  const [rwShopId,     setRwShopId]     = useState('');
  const [rwRoutes,     setRwRoutes]     = useState([]);
  const [rwShops,      setRwShops]      = useState([]);
  const [rwCreditData, setRwCreditData] = useState(null);
  const [rwAgingData,  setRwAgingData]  = useState(null);
  const [rwDebtorData, setRwDebtorData] = useState(null);
  const [rwLoading,    setRwLoading]    = useState(false);
  const [rwErr,        setRwErr]        = useState('');
  const [rwSubTab,     setRwSubTab]     = useState('credit');

  // Credit & PDC tab filters
  const [crRepId,    setCrRepId]    = useState('');
  const [crRouteId,  setCrRouteId]  = useState('');
  const [crRoutes,   setCrRoutes]   = useState([]);

  // Cash handover / shortage report
  const [hoRepId,       setHoRepId]       = useState('');
  const [hoStatus,      setHoStatus]      = useState('');
  const [hoBreakdown,   setHoBreakdown]   = useState(null);
  const [hoHandovers,   setHoHandovers]   = useState(null);
  const [hoLoading,     setHoLoading]     = useState(false);
  const [hoExporting,   setHoExporting]   = useState(false);
  const [hoErr,         setHoErr]         = useState('');

  // Monthly Debtor report
  const [dmYearMonth, setDmYearMonth] = useState(() => {
    const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
  const [dmSpId,    setDmSpId]    = useState('');
  const [dmRouteId, setDmRouteId] = useState('');
  const [dmRoutes,  setDmRoutes]  = useState([]);
  const [dmData,    setDmData]    = useState(null);
  const [dmLoading, setDmLoading] = useState(false);
  const [dmErr,     setDmErr]     = useState('');

  const [pg, dispatchPg] = useReducer(reportPagingReducer, undefined, initReportPaging);

  useEffect(() => {
    if (!invData) return;
    dispatchPg({ type: 'reset', key: 'invReorder' });
    dispatchPg({ type: 'reset', key: 'invBatches' });
  }, [invData]);
  useEffect(() => {
    if (loadingsData) dispatchPg({ type: 'reset', key: 'loadings' });
  }, [loadingsData]);
  useEffect(() => {
    if (unloadData) dispatchPg({ type: 'reset', key: 'unloadings' });
  }, [unloadData]);
  useEffect(() => {
    if (!dailySalesData) return;
    dispatchPg({ type: 'reset', key: 'dailySales' });
    dispatchPg({ type: 'reset', key: 'dailyMkt' });
  }, [dailySalesData]);
  useEffect(() => {
    if (!stockBalData) return;
    dispatchPg({ type: 'reset', key: 'balCurr' });
    dispatchPg({ type: 'reset', key: 'balLoad' });
    dispatchPg({ type: 'reset', key: 'balUnload' });
    dispatchPg({ type: 'reset', key: 'balSale' });
  }, [stockBalData]);
  useEffect(() => {
    if (returnsData) dispatchPg({ type: 'reset', key: 'returns' });
  }, [returnsData]);
  useEffect(() => {
    if (!salesData) return;
    dispatchPg({ type: 'reset', key: 'salePeriod' });
    dispatchPg({ type: 'reset', key: 'saleTop' });
  }, [salesData]);
  useEffect(() => {
    if (repData) dispatchPg({ type: 'reset', key: 'rep' });
  }, [repData]);
  useEffect(() => {
    if (!creditData) return;
    dispatchPg({ type: 'reset', key: 'credCust' });
    dispatchPg({ type: 'reset', key: 'credPdc' });
  }, [creditData]);
  useEffect(() => {
    if (!prodData) return;
    dispatchPg({ type: 'reset', key: 'prodOrd' });
    dispatchPg({ type: 'reset', key: 'prodTrend' });
  }, [prodData]);
  useEffect(() => {
    if (!expSumm) return;
    dispatchPg({ type: 'reset', key: 'distRep' });
    dispatchPg({ type: 'reset', key: 'distRoute' });
    dispatchPg({ type: 'reset', key: 'distType' });
  }, [expSumm]);
  useEffect(() => {
    if (!shopData) return;
    dispatchPg({ type: 'reset', key: 'shopRoute' });
    dispatchPg({ type: 'reset', key: 'shopCat' });
  }, [shopData]);
  useEffect(() => {
    if (!agingData) return;
    dispatchPg({ type: 'reset', key: 'agingRep' });
    dispatchPg({ type: 'reset', key: 'agingRoute' });
    dispatchPg({ type: 'reset', key: 'agingShop' });
  }, [agingData]);

  const loadFieldDcr = async (overrideDate, overrideSpId) => {
    const d   = overrideDate  ?? dcrDate;
    const sp  = overrideSpId  ?? fieldSpId;
    setErr(''); setLoading(true);
    try {
      const res = await reportsApi.fieldDcr({ date: d, ...(sp ? { salespersonId: sp } : {}) });
      setDcrData(res.data.report);
    } catch (ex) { setErr(ex.response?.data?.message || 'Failed'); }
    finally { setLoading(false); }
  };

  // Auto-load DCR when navigated here with ?tab=field&spId=X&date=Y
  useEffect(() => {
    if (autoLoadedRef.current) return;
    const params = new URLSearchParams(location.search);
    const tabParam  = params.get('tab');
    const spParam   = params.get('spId');
    const dateParam = params.get('date');
    if (tabParam === 'field' && (spParam || dateParam)) {
      autoLoadedRef.current = true;
      if (spParam)   setFieldSpId(spParam);
      if (dateParam) setDcrDate(dateParam);
      setFieldSubTab('dcr');
      // Switch to the field tab — find the tab setter
      setTab('field');
      loadFieldDcr(dateParam || undefined, spParam || undefined);
    }
  }, []); // eslint-disable-line

  const loadFieldMonthly = async () => {
    setErr(''); setLoading(true);
    try {
      const res = await reportsApi.fieldMonthlyInvoices({ startDate, endDate, ...(fieldSpId ? { salespersonId: fieldSpId } : {}) });
      setMonthlyInvData(res.data.report);
    } catch (ex) { setErr(ex.response?.data?.message || 'Failed'); }
    finally { setLoading(false); }
  };

  const loadFieldDebtor = async () => {
    setErr(''); setLoading(true);
    try {
      const params = {};
      if (fieldSpId)      params.salespersonId = fieldSpId;
      if (fieldRouteId)   params.routeId       = fieldRouteId;
      if (fieldShopId)    params.shopId        = fieldShopId;
      const res = await reportsApi.fieldDebtorWise(params);
      setDebtorWiseData(res.data.report);
    } catch (ex) { setErr(ex.response?.data?.message || 'Failed'); }
    finally { setLoading(false); }
  };

  const fieldDebtorParams = () => {
    const params = {};
    if (fieldSpId)    params.salespersonId = fieldSpId;
    if (fieldRouteId) params.routeId       = fieldRouteId;
    if (fieldShopId)  params.shopId        = fieldShopId;
    return params;
  };

  const can = {
    sales: ['admin', 'accountant', 'sales_rep', 'agent'].includes(role),
    rep: ['admin', 'accountant', 'sales_rep', 'agent'].includes(role),
    inv: ['admin', 'accountant', 'warehouse', 'sales_rep'].includes(role),
    credit: ['admin', 'accountant', 'sales_rep', 'agent'].includes(role),
    prod: ['admin', 'accountant', 'warehouse'].includes(role),
    dist: ['admin', 'accountant', 'sales_rep', 'agent'].includes(role),
    stn: ['admin', 'warehouse'].includes(role)
       || (user?.permissions || []).includes('stock_transfers.create')
       || (user?.permissions || []).includes('stock_transfers.approve'),
    shops: ['admin', 'accountant', 'sales_rep', 'agent'].includes(role),
    repwise: ['admin', 'accountant'].includes(role),
    repmonthly: ['admin', 'accountant'].includes(role),
    debtormonthly: ['admin', 'accountant'].includes(role),
  };

  const tabs = useMemo(
    () =>
      [
        { id: 'sales', label: 'Sales', show: can.sales },
        { id: 'rep', label: 'Rep performance', show: can.rep },
        { id: 'inv', label: 'Inventory', show: can.inv },
        { id: 'credit', label: 'Credit & PDC', show: can.credit },
        { id: 'prod', label: 'Production', show: can.prod },
        { id: 'dist', label: 'Distribution expenses', show: can.dist },
        { id: 'stn', label: 'STN Transfers', show: can.stn },
        { id: 'shops', label: 'Shops', show: can.shops },
        { id: 'field',   label: 'Field Reports', show: can.sales },
        { id: 'repwise', label: 'Rep Wise',      show: can.repwise },
        { id: 'repmonthly', label: 'Rep Monthly', show: can.repmonthly },
        { id: 'handovers',     label: 'Cash Handovers',   show: can.handovers },
        { id: 'debtormonthly', label: 'Monthly Debtor',    show: can.debtormonthly },
      ].filter((t) => t.show),
    [can.sales, can.rep, can.inv, can.credit, can.prod, can.dist, can.stn, can.shops, can.repwise, can.repmonthly, can.handovers, can.debtormonthly]
  );

  useEffect(() => {
    if (tabs.length && !tabs.some((x) => x.id === tab)) {
      setTab(tabs[0].id);
    }
  }, [tab, tabs]);

  const loadSales = async () => {
    setErr('');
    setLoading(true);
    try {
      const res = await reportsApi.sales({ startDate, endDate, groupBy });
      setSalesData(res.data.report);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Failed');
    } finally {
      setLoading(false);
    }
  };

  const loadSalesMatrix = async (gbOverride) => {
    setErr('');
    setLoading(true);
    try {
      const gb = gbOverride ?? matrixGroupBy;
      const res = await reportsApi.salesQtyMatrix({
        startDate, endDate, groupBy: gb,
        ...(salesSpId ? { salespersonId: salesSpId } : {}),
      });
      setSalesMatrixData(res.data.report);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Failed');
    } finally {
      setLoading(false);
    }
  };

  const loadRep = async () => {
    setErr('');
    setLoading(true);
    try {
      const res = await reportsApi.repPerformance({ startDate, endDate });
      setRepData(res.data.report);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Failed');
    } finally {
      setLoading(false);
    }
  };

  const loadInv = async () => {
    setErr('');
    setLoading(true);
    try {
      const res = await reportsApi.inventoryStatus({ storeType: storeType || undefined });
      setInvData(res.data.report);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Failed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setCrRouteId(''); setCrRoutes([]);
    if (!crRepId) return;
    salesRouteApi.list({ salespersonId: crRepId })
      .then(r => setCrRoutes(r.data.routes || []))
      .catch(() => {});
  }, [crRepId]);

  const loadCredit = async () => {
    setErr('');
    setLoading(true);
    try {
      const params = {};
      if (crRepId)   params.salespersonId = crRepId;
      if (crRouteId) params.routeId       = crRouteId;
      const res = await reportsApi.creditPdc(params);
      setCreditData(res.data.report);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Failed');
    } finally {
      setLoading(false);
    }
  };

  const loadProd = async () => {
    setErr('');
    setLoading(true);
    try {
      const res = await reportsApi.productionEfficiency({ startDate, endDate });
      setProdData(res.data.report);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Failed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    salespersonApi.list({ is_active: 'true' }).then(r => setSalespersons(r.data.salespersons || []));
  }, []);

  const physParams = () => ({ startDate, endDate, ...(salespersonId ? { salespersonId } : {}) });

  const loadPhysical = async (key, setter, apiFn) => {
    setErr(''); setLoading(true);
    try { const res = await apiFn(physParams()); setter(res.data.report); }
    catch (ex) { setErr(ex.response?.data?.message || 'Failed'); }
    finally { setLoading(false); }
  };

  const loadDist = async () => {
    setErr('');
    setLoading(true);
    try {
      const res = await reportsApi.distributionExpenseSummary({ startDate, endDate });
      setExpSumm(res.data.report);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Failed');
    } finally {
      setLoading(false);
    }
  };

  const loadStn = async () => {
    setErr(''); setLoading(true);
    try {
      const res = await reportsApi.stnTransferMatrix({ startDate, endDate });
      setStnData(res.data.report);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Failed');
    } finally { setLoading(false); }
  };

  const loadShops = async () => {
    setErr(''); setLoading(true);
    try {
      const fn = shopSubTab === 'route' ? reportsApi.shopsRouteWise
               : shopSubTab === 'category' ? reportsApi.shopsCategoryWise
               : reportsApi.shopsShopWise;
      const res = await fn({ startDate, endDate });
      setShopData(res.data.report);
      if (shopSubTab === 'shop') setNewShopsCount(res.data.newShopsCount ?? 0);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Failed');
    } finally { setLoading(false); }
  };

  const loadAging = async (bucket) => {
    const bkt = bucket ?? agingBucket;
    setErr(''); setLoading(true);
    try {
      const [repRes, routeRes, shopRes] = await Promise.all([
        reportsApi.agingRepWise({}),
        reportsApi.agingRouteWise({}),
        reportsApi.agingShopWise({ bucket: bkt }),
      ]);
      setAgingData({ rep: repRes.data.report, route: routeRes.data.report, shop: shopRes.data.report });
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Failed');
    } finally { setLoading(false); }
  };

  // ── Rep Wise cascading effects ─────────────────────────────────────────────
  useEffect(() => {
    setRwRouteId(''); setRwShopId(''); setRwRoutes([]); setRwShops([]);
    setRwCreditData(null); setRwAgingData(null); setRwDebtorData(null);
    if (!rwRepId) return;
    salesRouteApi.list({ salespersonId: rwRepId })
      .then(r => setRwRoutes(r.data.routes || []))
      .catch(() => {});
  }, [rwRepId]);

  useEffect(() => {
    setRwShopId(''); setRwShops([]);
    if (!rwRouteId) return;
    shopApi.list({ routeId: rwRouteId })
      .then(r => setRwShops(r.data.shops || []))
      .catch(() => {});
  }, [rwRouteId]);

  useEffect(() => {
    if (rwCreditData) dispatchPg({ type: 'reset', key: 'rwCredit' });
  }, [rwCreditData]);
  useEffect(() => {
    if (rwAgingData) dispatchPg({ type: 'reset', key: 'rwAging' });
  }, [rwAgingData]);

  // Field Debtor Wise cascading filters
  useEffect(() => {
    setFieldRouteId(''); setFieldShopId(''); setFieldRoutes([]); setFieldShops([]);
    setDebtorWiseData(null);
    if (fieldSubTab !== 'debtor') return;
    const needsRep = ['admin', 'accountant'].includes(role);
    if (needsRep && !fieldSpId) return;
    salesRouteApi.list(fieldSpId ? { salespersonId: fieldSpId } : {})
      .then(r => setFieldRoutes(r.data.routes || []))
      .catch(() => {});
  }, [fieldSpId, fieldSubTab, role]);

  useEffect(() => {
    setFieldShopId(''); setFieldShops([]);
    setDebtorWiseData(null);
    if (fieldSubTab !== 'debtor') return;
    if (!fieldRouteId) return;
    shopApi.list({ routeId: fieldRouteId })
      .then(r => setFieldShops(r.data.shops || []))
      .catch(() => {});
  }, [fieldRouteId, fieldSubTab]);

  const loadRepWise = async () => {
    setRwErr(''); setRwLoading(true);
    setRwCreditData(null); setRwAgingData(null); setRwDebtorData(null);
    const params = {};
    if (rwRepId)   params.salespersonId = rwRepId;
    if (rwRouteId) params.routeId       = rwRouteId;
    if (rwShopId)  params.shopId        = rwShopId;
    try {
      const [cr, ag, db] = await Promise.all([
        reportsApi.creditPdc(params),
        reportsApi.agingShopWise(params),
        reportsApi.fieldDebtorWise(params),
      ]);
      setRwCreditData(cr.data.report);
      setRwAgingData(ag.data.report);
      setRwDebtorData(db.data.report);
    } catch (ex) {
      setRwErr(ex.response?.data?.message || 'Failed to load report');
    } finally { setRwLoading(false); }
  };

  const handoverReportParams = () => {
    const params = { format: 'json' };
    if (startDate) params.from = startDate;
    if (endDate) params.to = endDate;
    if (hoRepId) params.rep_id = hoRepId;
    if (hoStatus) params.status = hoStatus;
    return params;
  };

  const loadHandoverReport = async () => {
    setHoErr(''); setHoLoading(true);
    setHoBreakdown(null); setHoHandovers(null);
    try {
      const res = await financeApi.handoverReport(handoverReportParams());
      setHoBreakdown(res.data.breakdown || []);
      setHoHandovers(res.data.handovers || []);
    } catch (ex) {
      setHoErr(ex.response?.data?.message || 'Failed to load handover report');
    } finally { setHoLoading(false); }
  };

  const exportHandoverReport = async (format) => {
    setHoExporting(true);
    try {
      const params = handoverReportParams();
      delete params.format;
      const res = await financeApi.exportHandoverReport(params, format);
      downloadBlob(res.data, format === 'pdf' ? 'rep-cash-handover-report.pdf' : 'rep-cash-handover-report.xlsx');
    } catch {
      setHoErr('Export failed');
    } finally { setHoExporting(false); }
  };

  // Monthly Debtor — cascade routes when salesperson changes
  useEffect(() => {
    setDmRouteId(''); setDmRoutes([]);
    if (!dmSpId) return;
    salesRouteApi.list({ salespersonId: dmSpId })
      .then(r => setDmRoutes(r.data.routes || []))
      .catch(() => {});
  }, [dmSpId]);

  const loadDebtorMonthly = async () => {
    if (!dmYearMonth) return;
    setDmErr(''); setDmLoading(true); setDmData(null);
    try {
      const params = { yearMonth: dmYearMonth };
      if (dmSpId)    params.salespersonId = dmSpId;
      if (dmRouteId) params.routeId       = dmRouteId;
      const res = await reportsApi.debtorDetailsMonthly(params);
      setDmData(res.data);
    } catch (ex) {
      setDmErr(ex.response?.data?.message || 'Failed to load report');
    } finally { setDmLoading(false); }
  };

  const dmExport = async (format) => {
    if (!dmYearMonth) return;
    const params = { yearMonth: dmYearMonth };
    if (dmSpId)    params.salespersonId = dmSpId;
    if (dmRouteId) params.routeId       = dmRouteId;
    const filename = `debtor-details-${dmYearMonth}.${format}`;
    if (format === 'pdf') {
      try {
        const res = await reportsApi.downloadPdf('/reports/debtor-details-monthly', params, filename);
        downloadBlob(res.data, filename);
      } catch { setDmErr('Export failed'); }
    } else {
      await xlsx('/reports/debtor-details-monthly', params, filename);
    }
  };

  const xlsx = async (path, params, name) => {
    setErr('');
    try {
      const res = await reportsApi.download(path, params, name);
      if (res.data.type?.includes('application/json')) {
        const t = await res.data.text();
        throw new Error(JSON.parse(t).message || 'Export error');
      }
      downloadBlob(res.data, name);
    } catch (ex) {
      setErr(ex.message || 'Export failed');
    }
  };

  const pdf = async (path, params, name) => {
    setErr('');
    try {
      const res = await reportsApi.downloadPdf(path, params, name);
      if (res.data.type?.includes('application/json')) {
        const t = await res.data.text();
        throw new Error(JSON.parse(t).message || 'Export error');
      }
      downloadBlob(res.data, name);
    } catch (ex) {
      setErr(ex.message || 'Export failed');
    }
  };

  return (
    <Layout title="Reporting">
      {/* ── Company Banner ── */}
      <div className="report-page-hero">
        <div style={{ position: 'absolute', right: -30, top: -30, width: 180, height: 180, borderRadius: '50%', background: 'rgba(255,255,255,0.04)' }} />
        <div style={{ position: 'absolute', right: 60, bottom: -40, width: 120, height: 120, borderRadius: '50%', background: 'rgba(255,255,255,0.03)' }} />
        <div style={{ position: 'relative' }}>
          <div style={{ fontSize: 10, letterSpacing: 3, textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)', marginBottom: 5, fontWeight: 600 }}>
            Enterprise Resource Planning System
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{
              width: 42, height: 42, borderRadius: 10,
              background: 'rgba(255,255,255,0.12)',
              border: '1.5px solid rgba(255,255,255,0.2)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 20,
            }}>🌿</div>
            <div>
              <h2 style={{ color: '#fff', margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: -0.5 }}>
                {branding.legalName}
              </h2>
              <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, marginTop: 1 }}>
                Sales &amp; Distribution Reporting Dashboard
              </div>
            </div>
          </div>
        </div>
        <div className="report-page-hero-date">
          <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 10, textTransform: 'uppercase', letterSpacing: 1 }}>Report Date</div>
          <div style={{ color: '#fff', fontWeight: 700, fontSize: 16, marginTop: 2 }}>
            {new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
          </div>
          <Link to="/distribution-expenses" style={{ display: 'inline-block', marginTop: 8, fontSize: 11, color: 'rgba(255,255,255,0.55)', textDecoration: 'none', borderBottom: '1px solid rgba(255,255,255,0.2)', paddingBottom: 1 }}>
            Distribution expense entries →
          </Link>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 18 }}>
        <div className="tabs" style={{ marginBottom: 16 }}>
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`tab-btn${tab === t.id ? ' active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          {tab !== 'credit' && tab !== 'debtormonthly' && (
            <>
              <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
                <label className="form-label">From</label>
                <input type="date" className="form-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
                <label className="form-label">To</label>
                <input type="date" className="form-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            </>
          )}
          {tab === 'sales' && salesSubTab === 'overview' && (
            <div className="form-group" style={{ marginBottom: 0, minWidth: 120 }}>
              <label className="form-label">Group by</label>
              <select className="form-select" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
                <option value="day">Day</option>
                <option value="month">Month</option>
                <option value="year">Year</option>
              </select>
            </div>
          )}
          {tab === 'sales' && salesSubTab === 'matrix' && (
            <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
              <label className="form-label">Sales Rep</label>
              <select className="form-select" value={salesSpId} onChange={e => setSalesSpId(e.target.value)}>
                <option value="">All Reps</option>
                {salespersons.map(sp => (
                  <option key={sp.id} value={sp.id}>{sp.full_name} ({(sp.kind || '').replace('_', ' ')})</option>
                ))}
              </select>
            </div>
          )}
          {tab === 'inv' && invSubTab === 'status' && (
            <div className="form-group" style={{ marginBottom: 0, minWidth: 160 }}>
              <label className="form-label">Store</label>
              <select className="form-select" value={storeType} onChange={(e) => setStoreType(e.target.value)}>
                <option value="">All</option>
                <option value="raw_material">Raw material</option>
                <option value="finished_goods">Finished goods</option>
                <option value="marketing">Marketing</option>
              </select>
            </div>
          )}
          {tab === 'inv' && invSubTab !== 'status' && (
            <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
              <label className="form-label">Sales Rep</label>
              <select className="form-select" value={salespersonId} onChange={e => setSalespersonId(e.target.value)}>
                <option value="">All Reps</option>
                {salespersons.map(sp => (
                  <option key={sp.id} value={sp.id}>{sp.full_name} ({(sp.kind||'').replace('_',' ')})</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {err && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ flexShrink: 0 }}><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/></svg>
          {err}
        </div>
      )}

      {tab === 'sales' && can.sales && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Sales</h3>
          </div>

          {/* Sub-tabs */}
          <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid var(--border)', marginBottom: 16 }}>
            {[{ id: 'overview', label: 'Overview' }, { id: 'matrix', label: 'Qty Matrix' }].map(st => (
              <button key={st.id} type="button"
                onClick={() => setSalesSubTab(st.id)}
                style={{
                  padding: '8px 18px', fontSize: 13, fontWeight: salesSubTab === st.id ? 700 : 400,
                  background: 'none', border: 'none', cursor: 'pointer',
                  borderBottom: salesSubTab === st.id ? '2px solid var(--primary)' : '2px solid transparent',
                  color: salesSubTab === st.id ? 'var(--primary)' : 'var(--text-2)',
                  marginBottom: -1,
                }}>
                {st.label}
              </button>
            ))}
          </div>

          {salesSubTab === 'overview' && (
            <>
              <ReportToolbar
                loading={loading}
                onLoad={loadSales}
                onExcel={() => xlsx('reports/sales', { startDate, endDate, groupBy }, 'sales-report.xlsx')}
                onPdf={() => pdf('reports/sales', { startDate, endDate, groupBy }, 'sales-report.pdf')}
              />
              {salesData && (
                <>
                  <p style={{ fontSize: '13px', color: 'var(--text-2)', marginBottom: 14 }}>
                    Avg discount % (proxy): {salesData.average_discount_percent_proxy?.toFixed?.(2) ?? salesData.average_discount_percent_proxy ?? '—'}
                  </p>
                  <div className="section-title">By period</div>
                  <PagedRows rows={salesData.periods} pgKey="salePeriod" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                    {(slice) => (
                      <>
                        <thead>
                          <tr><th>Period</th><th>Invoices</th><th>Revenue</th><th>Cash</th><th>Credit/partial</th></tr>
                        </thead>
                        <tbody>
                          {slice.map((p, i) => (
                            <tr key={i}>
                              <td>{String(p.period_start)}</td>
                              <td>{p.invoice_count}</td>
                              <td>{p.total_revenue}</td>
                              <td>{p.cash_total}</td>
                              <td>{p.credit_total}</td>
                            </tr>
                          ))}
                        </tbody>
                      </>
                    )}
                  </PagedRows>
                  <div className="section-title">Top products</div>
                  <PagedRows rows={salesData.top_products} pgKey="saleTop" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                    {(slice) => (
                      <>
                        <thead>
                          <tr><th>Product</th><th>Qty</th><th>Revenue</th></tr>
                        </thead>
                        <tbody>
                          {slice.map((p) => (
                            <tr key={p.product_id}>
                              <td className="text-strong">{p.product_name}</td>
                              <td>{fmtQty(p.qty_sold)}</td>
                              <td>{p.revenue}</td>
                            </tr>
                          ))}
                        </tbody>
                      </>
                    )}
                  </PagedRows>
                </>
              )}
            </>
          )}

          {salesSubTab === 'matrix' && (
            <SalesQtyMatrixPanel
              loading={loading}
              matrixData={salesMatrixData}
              groupBy={matrixGroupBy}
              onGroupByChange={(gb) => { setMatrixGroupBy(gb); setSalesMatrixData(null); }}
              onLoad={loadSalesMatrix}
              onExcel={() => xlsx('reports/sales/qty-matrix', { startDate, endDate, groupBy: matrixGroupBy, ...(salesSpId ? { salespersonId: salesSpId } : {}) }, 'sales-qty-matrix.xlsx')}
              onPdf={() => pdf('reports/sales/qty-matrix', { startDate, endDate, groupBy: matrixGroupBy, ...(salesSpId ? { salespersonId: salesSpId } : {}) }, 'sales-qty-matrix.pdf')}
            />
          )}
        </div>
      )}

      {tab === 'rep' && can.rep && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Rep performance</h3>
          </div>
          <ReportToolbar
            loading={loading}
            onLoad={loadRep}
            onExcel={() => xlsx('reports/rep-performance', { startDate, endDate }, 'rep-performance.xlsx')}
            onPdf={() => pdf('reports/rep-performance', { startDate, endDate }, 'rep-performance.pdf')}
          />
          {repData && (
            <PagedRows rows={repData} pgKey="rep" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
              {(slice) => (
                <>
                  <thead>
                    <tr>
                      <th>Rep</th><th>Sales</th><th>Invoices</th><th>Shops visited</th><th>Portfolio shops</th>
                      <th>Visit %</th><th>Outstanding</th><th>Returns</th>
                    </tr>
                  </thead>
                  <tbody>
                    {slice.map((r) => (
                      <tr key={r.salesperson_id}>
                        <td className="text-strong">{r.salesperson_name}</td>
                        <td>{r.total_sales}</td>
                        <td>{r.invoice_count}</td>
                        <td>{r.shops_visited_distinct}</td>
                        <td>{r.shops_on_portfolio}</td>
                        <td>{r.visit_compliance_percent ?? '—'}</td>
                        <td>{r.portfolio_outstanding}</td>
                        <td>{r.returns_initiated}</td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
            </PagedRows>
          )}
        </div>
      )}

      {tab === 'inv' && can.inv && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="card-header" style={{ padding: '18px 22px 0' }}>
            <div>
              <h3 className="card-title">Inventory reports</h3>
              <p style={{ fontSize: '12px', color: 'var(--text-3)', marginTop: 4 }}>Stock status and physical stock movement in the selected range.</p>
            </div>
          </div>
          <div className="tabs" style={{ margin: '0 22px 16px' }}>
            {[
              { id: 'status', label: 'Stock Status' },
              { id: 'loadings', label: '1. Loadings to Rep' },
              { id: 'matrix', label: '2. Loading Matrix' },
              { id: 'unloads', label: '3. Unloadings' },
              { id: 'daily', label: '4. Daily Sales' },
              { id: 'balance', label: '5. Stock Balance' },
              { id: 'returns', label: '6. Sales Returns' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                className={`tab-btn${invSubTab === s.id ? ' active' : ''}`}
                onClick={() => setInvSubTab(s.id)}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div style={{ padding: '0 22px 22px' }}>
          {/* ── Stock Status (existing) ── */}
          {invSubTab === 'status' && (
            <>
              <ReportToolbar
                loading={loading}
                onLoad={loadInv}
                onExcel={() => xlsx('reports/inventory-status', { storeType: storeType || undefined }, 'inventory.xlsx')}
                onPdf={() => pdf('reports/inventory-status', { storeType: storeType || undefined }, 'inventory.pdf')}
              />
              {invData && (
                <>
                  <div className="section-title">Below reorder level</div>
                  <PagedRows rows={invData.products_below_reorder} pgKey="invReorder" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                    {(slice) => (
                      <>
                        <thead><tr><th>Product</th><th>Reorder</th><th style={{ textAlign: 'right' }}>Total qty</th></tr></thead>
                        <tbody>
                          {slice.map((r) => (
                            <tr key={r.product_id}>
                              <td className="text-strong">{r.product_name}</td>
                              <td>{fmtQty(r.reorder_level)}</td>
                              <td style={{ textAlign: 'right' }}>{fmtQty(r.total_qty_all_stores)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </>
                    )}
                  </PagedRows>
                  <div className="section-title">Batches</div>
                  <PagedRows rows={invData.batches} pgKey="invBatches" pg={pg} dispatchPg={dispatchPg} wrapStyle={{ maxHeight: 420, overflowY: 'auto' }}>
                    {(slice) => (
                      <>
                        <thead><tr><th>Product</th><th>Batch</th><th>Store</th><th style={{ textAlign: 'right' }}>Qty</th><th>Expiry</th><th>Band</th><th>Slow 60d</th></tr></thead>
                        <tbody>
                          {slice.map((b) => (
                            <tr key={b.stock_batch_id}>
                              <td className="text-strong">{b.product_name}</td>
                              <td className="mono" style={{ fontSize: 12 }}>{b.batch_no}</td>
                              <td style={{ textTransform: 'capitalize' }}>{String(b.store_type || '').replace(/_/g, ' ')}</td>
                              <td style={{ textAlign: 'right' }}>{fmtQty(b.qty_available)}</td>
                              <td>{b.expiry_date || '—'}</td>
                              <td>{b.expiry_band}</td>
                              <td>{b.slow_moving_60d ? 'Yes' : 'No'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </>
                    )}
                  </PagedRows>
                </>
              )}
            </>
          )}

          {/* ── 1. Loadings to Rep ── */}
          {invSubTab === 'loadings' && (
            <>
              <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>All approved loading sheets to reps in the selected date range.</p>
              <ReportToolbar
                loading={loading}
                onLoad={() => loadPhysical('loadings', setLoadingsData, reportsApi.loadingsToRep)}
                onExcel={() => xlsx('reports/physical/loadings-to-rep', physParams(), 'loadings-to-rep.xlsx')}
                onPdf={() => pdf('reports/physical/loadings-to-rep', physParams(), 'loadings-to-rep.pdf')}
              />
              {loadingsData && (
                <PagedRows rows={loadingsData} pgKey="loadings" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                  {(slice) => (
                    <>
                      <thead><tr><th>Date</th><th>Sheet #</th><th>Rep</th><th>Product</th><th>SKU</th><th style={{ textAlign: 'right' }}>Requested</th><th style={{ textAlign: 'right' }}>Loaded</th></tr></thead>
                      <tbody>
                        {slice.length === 0
                          ? <tr><td colSpan={7} className="table-empty">No loadings in this range</td></tr>
                          : slice.map((r, i) => (
                            <tr key={i}>
                              <td>{fmtReportDate(r.date)}</td>
                              <td className="mono">{r.sheet_number}</td>
                              <td>{r.rep_name}</td>
                              <td className="text-strong">{r.product_name}</td>
                              <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.sku}</td>
                              <td style={{ textAlign: 'right' }}>{fmtQty(r.quantity_requested)}</td>
                              <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--success-text)' }}>{fmtQty(r.quantity_loaded)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </>
                  )}
                </PagedRows>
              )}
            </>
          )}

          {/* ── 2. Loading Matrix ── */}
          {invSubTab === 'matrix' && (
            <LoadingMatrixPanel
              loading={loading}
              matrixData={matrixData}
              onLoad={() => loadPhysical('matrix', setMatrixData, reportsApi.loadingMatrix)}
            />
          )}

          {/* ── 3. Unloadings ── */}
          {invSubTab === 'unloads' && (
            <>
              <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>All approved unloadings (stock returned from reps) in the selected date range.</p>
              <ReportToolbar
                loading={loading}
                onLoad={() => loadPhysical('unloads', setUnloadData, reportsApi.unloadingsReport)}
                onExcel={() => xlsx('reports/physical/unloadings', physParams(), 'unloadings.xlsx')}
                onPdf={() => pdf('reports/physical/unloadings', physParams(), 'unloadings.pdf')}
              />
              {unloadData && (
                <PagedRows rows={unloadData} pgKey="unloadings" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                  {(slice) => (
                    <>
                      <thead><tr><th>Date</th><th>Unloading #</th><th>Rep</th><th>Loading Sheet</th><th>Product</th><th>SKU</th><th style={{ textAlign: 'right' }}>Returned</th><th>Discrepancy</th></tr></thead>
                      <tbody>
                        {slice.length === 0
                          ? <tr><td colSpan={8} className="table-empty">No unloadings in this range</td></tr>
                          : slice.map((r, i) => (
                            <tr key={i}>
                              <td>{String(r.date).slice(0, 10)}</td>
                              <td className="mono">{r.unloading_number}</td>
                              <td>{r.rep_name}</td>
                              <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.sheet_number || 'Direct'}</td>
                              <td className="text-strong">{r.product_name}</td>
                              <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.sku}</td>
                              <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtQty(r.qty_returned)}</td>
                              <td>{r.has_discrepancy ? <span className="badge badge-warning">Yes</span> : <span className="badge badge-success">No</span>}</td>
                            </tr>
                          ))}
                      </tbody>
                    </>
                  )}
                </PagedRows>
              )}
            </>
          )}

          {/* ── 3. Daily Sales ── */}
          {invSubTab === 'daily' && (
            <>
              <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>Cumulative invoices by day + current marketing stock availability.</p>
              <ReportToolbar
                loading={loading}
                onLoad={() => loadPhysical('daily', setDailySalesData, reportsApi.dailySales)}
                onExcel={() => xlsx('reports/physical/daily-sales', physParams(), 'daily-sales.xlsx')}
                onPdf={() => pdf('reports/physical/daily-sales', physParams(), 'daily-sales.pdf')}
              />
              {dailySalesData && (
                <>
                  <div className="section-title">Daily sales by product</div>
                  <PagedRows rows={dailySalesData.daily} pgKey="dailySales" pg={pg} dispatchPg={dispatchPg} wrapStyle={{ marginBottom: 0 }}>
                    {(slice) => (
                      <>
                        <thead><tr><th>Date</th><th>Product</th><th>SKU</th><th style={{ textAlign: 'right' }}>Qty sold</th><th style={{ textAlign: 'right' }}>Revenue (Rs.)</th><th style={{ textAlign: 'right' }}>Invoices</th></tr></thead>
                        <tbody>
                          {slice.length === 0
                            ? <tr><td colSpan={6} className="table-empty">No sales in this range</td></tr>
                            : slice.map((r, i) => (
                              <tr key={i}>
                                <td>{String(r.sale_date).slice(0, 10)}</td>
                                <td className="text-strong">{r.product_name}</td>
                                <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.sku}</td>
                                <td style={{ textAlign: 'right', fontWeight: 700 }}>{fmtQty(r.qty_sold)}</td>
                                <td style={{ textAlign: 'right' }}>Rs. {Number(r.revenue).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                                <td style={{ textAlign: 'right' }}>{r.invoice_count}</td>
                              </tr>
                            ))}
                        </tbody>
                      </>
                    )}
                  </PagedRows>
                  <div className="section-title">Available stock (marketing)</div>
                  <PagedRows rows={dailySalesData.marketingStock} pgKey="dailyMkt" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                    {(slice) => (
                      <>
                        <thead><tr><th>Product</th><th>SKU</th><th style={{ textAlign: 'right' }}>Available qty</th></tr></thead>
                        <tbody>
                          {slice.map((r, i) => (
                            <tr key={i}>
                              <td className="text-strong">{r.product_name}</td>
                              <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.sku}</td>
                              <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--success-text)' }}>{fmtQty(r.available_qty)} {r.unit}</td>
                            </tr>
                          ))}
                        </tbody>
                      </>
                    )}
                  </PagedRows>
                </>
              )}
            </>
          )}

          {/* ── 4. Stock Balance (Marketing) ── */}
          {invSubTab === 'balance' && (
            <>
              <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>Marketing store stock balance. Excel export includes sheets: Current Stock, Loadings, Unloadings, Sales.</p>
              <ReportToolbar
                loading={loading}
                onLoad={() => loadPhysical('balance', setStockBalData, reportsApi.stockBalance)}
                onExcel={() => xlsx('reports/physical/stock-balance', physParams(), 'stock-balance.xlsx')}
                onPdf={() => pdf('reports/physical/stock-balance', physParams(), 'stock-balance.pdf')}
              />
              {stockBalData && (
                <>
                  <div className="section-title">Current marketing stock</div>
                  <PagedRows rows={stockBalData.currentStock} pgKey="balCurr" pg={pg} dispatchPg={dispatchPg} wrapStyle={{ marginBottom: 0 }}>
                    {(slice) => (
                      <>
                        <thead><tr><th>Product</th><th>SKU</th><th>Unit</th><th style={{ textAlign: 'right' }}>Qty</th><th style={{ textAlign: 'right' }}>Value (Rs.)</th></tr></thead>
                        <tbody>
                          {slice.map((r, i) => (
                            <tr key={i}>
                              <td className="text-strong">{r.product_name}</td>
                              <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.sku}</td>
                              <td>{r.unit}</td>
                              <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--success-text)' }}>{fmtQty(r.current_qty)}</td>
                              <td style={{ textAlign: 'right' }}>Rs. {Number(r.stock_value).toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                            </tr>
                          ))}
                        </tbody>
                      </>
                    )}
                  </PagedRows>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16 }}>
                    <div>
                      <div className="section-title" style={{ marginBottom: 8 }}>Loadings (period)</div>
                      <PagedRows rows={stockBalData.loadings} pgKey="balLoad" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                        {(slice) => (
                          <>
                            <thead><tr><th>Product</th><th style={{ textAlign: 'right' }}>Loaded</th></tr></thead>
                            <tbody>{slice.map((r, i) => <tr key={i}><td>{r.product_name}</td><td style={{ textAlign: 'right' }}>{fmtQty(r.qty_loaded)}</td></tr>)}</tbody>
                          </>
                        )}
                      </PagedRows>
                    </div>
                    <div>
                      <div className="section-title" style={{ marginBottom: 8 }}>Unloadings (period)</div>
                      <PagedRows rows={stockBalData.unloadings} pgKey="balUnload" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                        {(slice) => (
                          <>
                            <thead><tr><th>Product</th><th style={{ textAlign: 'right' }}>Returned</th></tr></thead>
                            <tbody>{slice.map((r, i) => <tr key={i}><td>{r.product_name}</td><td style={{ textAlign: 'right' }}>{fmtQty(r.qty_returned)}</td></tr>)}</tbody>
                          </>
                        )}
                      </PagedRows>
                    </div>
                    <div>
                      <div className="section-title" style={{ marginBottom: 8 }}>Sales (period)</div>
                      <PagedRows rows={stockBalData.sales} pgKey="balSale" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                        {(slice) => (
                          <>
                            <thead><tr><th>Product</th><th style={{ textAlign: 'right' }}>Sold</th></tr></thead>
                            <tbody>{slice.map((r, i) => <tr key={i}><td>{r.product_name}</td><td style={{ textAlign: 'right' }}>{fmtQty(r.qty_sold)}</td></tr>)}</tbody>
                          </>
                        )}
                      </PagedRows>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {/* ── 5. Sales Returns ── */}
          {invSubTab === 'returns' && (
            <>
              <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>
                Customer/sales returns. Returned items should be handed to Finished Goods store → then transferred to Marketing or sent to Production.
              </p>
              <ReportToolbar
                loading={loading}
                onLoad={() => loadPhysical('returns', setReturnsData, reportsApi.salesReturns)}
                onExcel={() => xlsx('reports/physical/sales-returns', physParams(), 'sales-returns.xlsx')}
                onPdf={() => pdf('reports/physical/sales-returns', physParams(), 'sales-returns.pdf')}
              />
              {returnsData && (
                <PagedRows rows={returnsData} pgKey="returns" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                  {(slice) => (
                    <>
                      <thead><tr><th>Date</th><th>Return #</th><th>Rep</th><th>Shop</th><th>Product</th><th>SKU</th><th style={{ textAlign: 'right' }}>Qty</th><th>Status</th><th>Reason</th></tr></thead>
                      <tbody>
                        {slice.length === 0
                          ? <tr><td colSpan={9} className="table-empty">No returns in this range</td></tr>
                          : slice.map((r, i) => (
                            <tr key={i}>
                              <td>{String(r.date).slice(0, 10)}</td>
                              <td className="mono" style={{ fontSize: 12 }}>{r.return_number || `#${r.return_id}`}</td>
                              <td>{r.rep_name}</td>
                              <td>{financeOutletName(r)}</td>
                              <td className="text-strong">{r.product_name}</td>
                              <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.sku}</td>
                              <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--warning-text)' }}>{fmtQty(r.qty)}</td>
                              <td><span className={`badge ${r.status === 'approved' ? 'badge-success' : r.status === 'cancelled' ? 'badge-neutral' : 'badge-warning'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span></td>
                              <td style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.reason || '—'}</td>
                            </tr>
                          ))}
                      </tbody>
                    </>
                  )}
                </PagedRows>
              )}
            </>
          )}
          </div>
        </div>
      )}

      {tab === 'credit' && can.credit && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Credit &amp; PDC</h3>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
            <select className="form-select" style={{ flex: '1 1 160px', maxWidth: 220 }} value={crRepId} onChange={e => setCrRepId(e.target.value)}>
              <option value="">All Reps</option>
              {salespersons.map(sp => <option key={sp.id} value={sp.id}>{sp.full_name}</option>)}
            </select>
            <select className="form-select" style={{ flex: '1 1 160px', maxWidth: 220 }} value={crRouteId} onChange={e => setCrRouteId(e.target.value)} disabled={!crRepId}>
              <option value="">All Routes</option>
              {crRoutes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <ReportToolbar
            loading={loading}
            onLoad={loadCredit}
            onExcel={() => xlsx('reports/credit-pdc', { ...(crRepId ? { salespersonId: crRepId } : {}), ...(crRouteId ? { routeId: crRouteId } : {}) }, 'credit-pdc.xlsx')}
            onPdf={() => pdf('reports/credit-pdc', { ...(crRepId ? { salespersonId: crRepId } : {}), ...(crRouteId ? { routeId: crRouteId } : {}) }, 'credit-pdc.pdf')}
          />
          {creditData && (
            <>
              <p style={{ fontSize: '13px', color: 'var(--text-2)', marginBottom: 14 }}>Grace days (overdue): {creditData.grace_days}</p>
              <div className="section-title">Customers</div>
              <PagedRows rows={creditData.customers} pgKey="credCust" pg={pg} dispatchPg={dispatchPg} wrapStyle={{ marginBottom: 0 }}>
                {(slice) => (
                  <>
                    <thead>
                      <tr><th>Shop / Customer</th><th>Limit</th><th>Outstanding</th><th>PDC pending</th><th>Available</th><th>Overdue</th></tr>
                    </thead>
                    <tbody>
                      {slice.map((c) => (
                        <tr key={c.customer_id} style={c.is_overdue ? { background: 'var(--danger-bg)' } : {}}>
                          <td>
                            <div className="text-strong">{c.shop_names || c.customer_name}</div>
                            {c.shop_names && <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{c.customer_name}</div>}
                          </td>
                          <td>{c.credit_limit}</td>
                          <td>{c.outstanding}</td>
                          <td>{c.pending_pdc}</td>
                          <td>{c.available_credit}</td>
                          <td>{c.is_overdue ? <span className="badge badge-danger">Yes</span> : <span className="badge badge-success">No</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                )}
              </PagedRows>
              <div className="section-title">Pending PDCs</div>
              <PagedRows rows={creditData.pending_pdcs} pgKey="credPdc" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                {(slice) => (
                  <>
                    <thead><tr><th>Shop</th><th>Cheque</th><th>Amount</th><th>Date</th></tr></thead>
                    <tbody>
                      {slice.map((p) => (
                        <tr key={p.id}>
                          <td className="text-strong">{financeOutletName(p)}</td>
                          <td className="mono">{p.cheque_number}</td>
                          <td>{p.face_amount}</td>
                          <td>{p.cheque_date}</td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                )}
              </PagedRows>
            </>
          )}

          {/* ── Aging Reports ── */}
          <div style={{ borderTop: '1px solid var(--border)', marginTop: 24, paddingTop: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
              <div>
                <h4 style={{ margin: 0, fontWeight: 700, fontSize: 15 }}>Aging / Outstanding</h4>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-3)' }}>Current outstanding balances — Rep Wise and Route Wise.</p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-primary btn-sm" disabled={loading} onClick={() => loadAging()}>Load Aging</button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => xlsx('reports/aging/rep-wise', {}, 'aging-rep-wise.xlsx')}>Rep Excel</button>
                <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => xlsx('reports/aging/route-wise', {}, 'aging-route-wise.xlsx')}>Route Excel</button>
              </div>
            </div>

            {agingData && (
              <>
                <div className="section-title">Rep Wise Outstanding</div>
                <PagedRows rows={agingData.rep} pgKey="agingRep" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                  {(slice) => (
                    <>
                      <thead>
                        <tr>
                          <th>Rep</th><th>Type</th>
                          <th style={{ textAlign: 'right' }}>Shops</th>
                          <th style={{ textAlign: 'right' }}>Open Inv.</th>
                          <th style={{ textAlign: 'right' }}>Total Outstanding</th>
                          <th style={{ textAlign: 'right' }}>Overdue Inv.</th>
                          <th style={{ textAlign: 'right' }}>Overdue Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slice.length === 0
                          ? <tr><td colSpan={7} className="table-empty">No outstanding</td></tr>
                          : slice.map((r) => (
                            <tr key={r.salesperson_id} style={Number(r.overdue_amount) > 0 ? { background: 'var(--danger-bg)' } : {}}>
                              <td className="text-strong">{r.rep_name}</td>
                              <td style={{ textTransform: 'capitalize' }}>{(r.kind || '').replace('_', ' ')}</td>
                              <td style={{ textAlign: 'right' }}>{r.shops_count}</td>
                              <td style={{ textAlign: 'right' }}>{r.open_invoices}</td>
                              <td style={{ textAlign: 'right', fontWeight: 600 }}>Rs. {Number(r.total_outstanding || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                              <td style={{ textAlign: 'right', color: Number(r.overdue_invoices) > 0 ? 'var(--danger-text,#dc2626)' : undefined }}>{r.overdue_invoices}</td>
                              <td style={{ textAlign: 'right', fontWeight: 600, color: Number(r.overdue_amount) > 0 ? 'var(--danger-text,#dc2626)' : undefined }}>
                                Rs. {Number(r.overdue_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </>
                  )}
                </PagedRows>

                <div className="section-title">Route Wise Outstanding</div>
                <PagedRows rows={agingData.route} pgKey="agingRoute" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                  {(slice) => (
                    <>
                      <thead>
                        <tr>
                          <th>Route</th><th>Region</th><th>Rep</th>
                          <th style={{ textAlign: 'right' }}>Shops</th>
                          <th style={{ textAlign: 'right' }}>Open Inv.</th>
                          <th style={{ textAlign: 'right' }}>Total Outstanding</th>
                          <th style={{ textAlign: 'right' }}>Overdue Inv.</th>
                          <th style={{ textAlign: 'right' }}>Overdue Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slice.length === 0
                          ? <tr><td colSpan={8} className="table-empty">No outstanding</td></tr>
                          : slice.map((r) => (
                            <tr key={r.route_id} style={Number(r.overdue_amount) > 0 ? { background: 'var(--danger-bg)' } : {}}>
                              <td className="text-strong">{r.route_name}</td>
                              <td>{r.region || '—'}</td>
                              <td>{r.rep_name || '—'}</td>
                              <td style={{ textAlign: 'right' }}>{r.shops_count}</td>
                              <td style={{ textAlign: 'right' }}>{r.open_invoices}</td>
                              <td style={{ textAlign: 'right', fontWeight: 600 }}>Rs. {Number(r.total_outstanding || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                              <td style={{ textAlign: 'right', color: Number(r.overdue_invoices) > 0 ? 'var(--danger-text,#dc2626)' : undefined }}>{r.overdue_invoices}</td>
                              <td style={{ textAlign: 'right', fontWeight: 600, color: Number(r.overdue_amount) > 0 ? 'var(--danger-text,#dc2626)' : undefined }}>
                                Rs. {Number(r.overdue_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </>
                  )}
                </PagedRows>

                {/* ── Shop Wise Aging ── */}
                <div style={{ marginTop: 20, borderTop: '1px solid var(--border)', paddingTop: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
                    <div className="section-title" style={{ margin: 0 }}>Shop Wise Aging (Invoice Detail)</div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                      {[
                        { label: 'All', value: 'all' },
                        { label: '0–14 Days', value: '0_14' },
                        { label: '15–28 Days', value: '15_28' },
                        { label: '29–45 Days', value: '29_45' },
                        { label: '46+ Days', value: '46_plus' },
                      ].map(b => (
                        <button
                          key={b.value}
                          type="button"
                          className={`btn btn-sm ${agingBucket === b.value ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() => {
                            setAgingBucket(b.value);
                            loadAging(b.value);
                          }}
                        >{b.label}</button>
                      ))}
                      <button type="button" className="btn btn-secondary btn-sm" disabled={loading} onClick={() => xlsx('reports/aging/shop-wise', { bucket: agingBucket }, `aging-shop-wise-${agingBucket}.xlsx`)}>Excel</button>
                    </div>
                  </div>
                  <PagedRows rows={agingData.shop || []} pgKey="agingShop" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                    {(slice) => (
                      <>
                        <thead>
                          <tr>
                            <th>Rep</th><th>Route</th><th>Shop</th>
                            <th className="mono">Invoice</th>
                            <th style={{ textAlign: 'right' }}>Invoice Date</th>
                            <th style={{ textAlign: 'right' }}>Due Date</th>
                            <th style={{ textAlign: 'right' }}>Days Old</th>
                            <th style={{ textAlign: 'right' }}>Balance Due</th>
                          </tr>
                        </thead>
                        <tbody>
                          {slice.length === 0
                            ? <tr><td colSpan={8} className="table-empty">No outstanding invoices</td></tr>
                            : slice.map((r, i) => {
                              const daysOld = Number(r.days_old || 0);
                              const ageColor = daysOld >= 46 ? 'var(--danger-text,#dc2626)' : daysOld >= 29 ? '#d97706' : daysOld >= 15 ? '#f59e0b' : undefined;
                              const today = new Date().toISOString().slice(0, 10);
                              const overdue = r.due_date && String(r.due_date).slice(0, 10) < today;
                              return (
                                <tr key={i} style={daysOld >= 46 ? { background: 'var(--danger-bg)' } : daysOld >= 29 ? { background: '#fffbeb' } : {}}>
                                  <td>{r.rep_name}</td>
                                  <td>{r.route_name}</td>
                                  <td className="text-strong">{r.shop_name}</td>
                                  <td className="mono" style={{ fontSize: 11 }}>{r.invoice_number}</td>
                                  <td style={{ textAlign: 'right', fontSize: 12 }}>{r.invoice_date}</td>
                                  <td style={{ textAlign: 'right', fontSize: 12, color: overdue ? 'var(--danger-text,#dc2626)' : undefined, fontWeight: overdue ? 600 : undefined }}>{r.due_date}</td>
                                  <td style={{ textAlign: 'right', fontWeight: 700, color: ageColor }}>{daysOld}d</td>
                                  <td style={{ textAlign: 'right', fontWeight: 600 }}>Rs. {Number(r.balance_due || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                </tr>
                              );
                            })}
                        </tbody>
                      </>
                    )}
                  </PagedRows>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'prod' && can.prod && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Production</h3>
          </div>
          <ReportToolbar
            loading={loading}
            onLoad={loadProd}
            onExcel={() => xlsx('reports/production-efficiency', { startDate, endDate }, 'production.xlsx')}
            onPdf={() => pdf('reports/production-efficiency', { startDate, endDate }, 'production.pdf')}
          />
          {prodData && (
            <>
              <p style={{ fontSize: '13px', color: 'var(--text-2)', marginBottom: 14 }}>Yield alert threshold: {prodData.yield_alert_threshold_percent}%</p>
              <div className="section-title">Orders</div>
              <PagedRows rows={prodData.orders} pgKey="prodOrd" pg={pg} dispatchPg={dispatchPg} wrapStyle={{ marginBottom: 0 }}>
                {(slice) => (
                  <>
                    <thead>
                      <tr><th>Order</th><th>Product</th><th>Planned</th><th>Actual</th><th>Yield %</th><th>Wastage</th><th>Completed</th><th>Below threshold</th></tr>
                    </thead>
                    <tbody>
                      {slice.map((o) => (
                        <tr key={o.id}>
                          <td className="mono">{o.order_number}</td>
                          <td className="text-strong">{o.product_name}</td>
                          <td>{fmtQty(o.planned_quantity)}</td>
                          <td>{fmtQty(o.actual_quantity)}</td>
                          <td>{o.yield_percentage}</td>
                          <td>{fmtQty(o.wastage)}</td>
                          <td>{o.completed_date}</td>
                          <td>{o.yield_below_threshold ? <span className="badge badge-warning">Yes</span> : <span className="badge badge-success">No</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                )}
              </PagedRows>
              <div className="section-title">Yield trend (by month)</div>
              <PagedRows rows={prodData.yield_trend_by_product_month} pgKey="prodTrend" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                {(slice) => (
                  <>
                    <thead><tr><th>Product</th><th>Month</th><th>Avg yield</th></tr></thead>
                    <tbody>
                      {slice.map((t, i) => (
                        <tr key={i}>
                          <td className="text-strong">{t.product_name}</td>
                          <td>{String(t.month_start)}</td>
                          <td>{t.avg_yield}</td>
                        </tr>
                      ))}
                    </tbody>
                  </>
                )}
              </PagedRows>
            </>
          )}
        </div>
      )}

      {tab === 'dist' && can.dist && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Distribution expenses</h3>
          </div>
          <ReportToolbar
            loading={loading}
            onLoad={loadDist}
            onExcel={() => xlsx('reports/distribution-expenses-summary', { startDate, endDate }, 'distribution-expenses.xlsx')}
            onPdf={() => pdf('reports/distribution-expenses-summary', { startDate, endDate }, 'distribution-expenses.pdf')}
          />
          {expSumm && (
            <>
              <p style={{ fontSize: '13px', color: 'var(--text-2)', marginBottom: 16 }}>
                Period invoice revenue: <strong>{expSumm.period_invoice_revenue}</strong>
                {' · '}Total approved expenses: <strong>{expSumm.total_approved_expenses}</strong>
                {' · '}Expense/revenue %: <strong>{expSumm.expense_to_revenue_percent ?? '—'}</strong>
              </p>
              <div className="section-title">By rep</div>
              <PagedRows rows={expSumm.by_rep} pgKey="distRep" pg={pg} dispatchPg={dispatchPg} wrapStyle={{ marginBottom: 0 }}>
                {(slice) => (
                  <>
                    <thead><tr><th>Rep</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
                    <tbody>
                      {slice.map((r) => (
                        <tr key={r.salesperson_id}><td className="text-strong">{r.salesperson_name}</td><td style={{ textAlign: 'right' }}>{r.total_amount}</td></tr>
                      ))}
                    </tbody>
                  </>
                )}
              </PagedRows>
              <div className="section-title">By route</div>
              <PagedRows rows={expSumm.by_route} pgKey="distRoute" pg={pg} dispatchPg={dispatchPg} wrapStyle={{ marginBottom: 0 }}>
                {(slice) => (
                  <>
                    <thead><tr><th>Route</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
                    <tbody>
                      {slice.map((r) => (
                        <tr key={r.route_id}><td className="text-strong">{r.route_name}</td><td style={{ textAlign: 'right' }}>{r.total_amount}</td></tr>
                      ))}
                    </tbody>
                  </>
                )}
              </PagedRows>
              <div className="section-title">By type</div>
              <PagedRows rows={expSumm.by_expense_type} pgKey="distType" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                {(slice) => (
                  <>
                    <thead><tr><th>Type</th><th style={{ textAlign: 'right' }}>Total</th></tr></thead>
                    <tbody>
                      {slice.map((r) => (
                        <tr key={r.expense_type}><td>{r.expense_type}</td><td style={{ textAlign: 'right' }}>{r.total_amount}</td></tr>
                      ))}
                    </tbody>
                  </>
                )}
              </PagedRows>
            </>
          )}
        </div>
      )}

      {tab === 'stn' && can.stn && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">STN Transfer Report — Finished Goods → Marketing</h3>
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>
            Shows all approved stock transfers in the selected date range.
            Rows = products, columns = STN numbers grouped by date, last column = product total.
          </p>
          <ReportToolbar
            loading={loading}
            onLoad={loadStn}
            onExcel={() => xlsx('reports/physical/stn-transfers', { startDate, endDate }, 'stn-transfers.xlsx')}
            onPdf={() => pdf('reports/physical/stn-transfers', { startDate, endDate }, 'stn-transfers.pdf')}
          />

          {stnData && (
            stnData.products.length === 0 ? (
              <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>
                No approved STN transfers in this date range.
              </div>
            ) : (() => {
              const cols = stnData.columns;
              const dateGroups = cols.reduce((acc, col) => {
                const g = acc.find(a => a.date === col.date);
                if (g) { g.stns.push(col); }
                else    { acc.push({ date: col.date, stns: [col] }); }
                return acc;
              }, []);
              return (
                <div style={{ overflowX: 'auto', borderRadius: 'var(--r-lg)', border: '1px solid var(--border)' }}>
                  <table style={{ borderCollapse: 'collapse', width: 'max-content', minWidth: '100%', fontSize: 13 }}>
                    <thead>
                      <tr>
                        <th rowSpan={2} style={thFixed}>SKU</th>
                        <th rowSpan={2} style={{ ...thFixed, minWidth: 180, borderRight: '2px solid var(--border)' }}>Product</th>
                        {dateGroups.map(dg => (
                          <th key={dg.date} colSpan={dg.stns.length}
                            style={{ ...thDate, borderRight: '1px solid var(--border)' }}>
                            {fmtMatrixDate(dg.date)}
                          </th>
                        ))}
                        <th rowSpan={2} style={{ ...thFixed, textAlign: 'right', borderLeft: '2px solid var(--border)' }}>Total</th>
                      </tr>
                      <tr>
                        {dateGroups.flatMap(dg =>
                          dg.stns.map((col, si) => (
                            <th key={col.key}
                              style={{ ...thSheet,
                                borderRight: si === dg.stns.length - 1 ? '1px solid var(--border)' : '1px solid var(--border-subtle,#e5e7eb)' }}>
                              <div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', whiteSpace: 'nowrap', fontSize: 11 }}>
                                {col.stn}
                              </div>
                            </th>
                          ))
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {stnData.products.map((prod, ri) => {
                        let rowTotal = 0;
                        const cells = dateGroups.flatMap(dg =>
                          dg.stns.map((col, si) => {
                            const qty = stnData.cells[`${prod.id}__${col.key}`] || 0;
                            rowTotal += qty;
                            return (
                              <td key={col.key} style={{
                                textAlign: 'right', padding: '6px 10px',
                                color: qty > 0 ? 'var(--text-1)' : 'var(--text-4,#ccc)',
                                borderRight: si === dg.stns.length - 1 ? '1px solid var(--border)' : '1px solid var(--border-subtle,#e5e7eb)',
                                background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)',
                              }}>
                                {qty > 0 ? fmtQty(qty) : ''}
                              </td>
                            );
                          })
                        );
                        return (
                          <tr key={prod.id}>
                            <td style={{ padding: '6px 10px', fontSize: 11, color: 'var(--text-3)', fontFamily: 'monospace', background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                              {prod.sku}
                            </td>
                            <td style={{ padding: '6px 10px', fontWeight: 600, borderRight: '2px solid var(--border)', background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)', whiteSpace: 'nowrap' }}>
                              {prod.name}
                            </td>
                            {cells}
                            <td style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700, borderLeft: '2px solid var(--border)', background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)', color: rowTotal > 0 ? 'var(--success-text,#16a34a)' : 'var(--text-3)' }}>
                              {rowTotal > 0 ? fmtQty(rowTotal) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={2} style={{ padding: '6px 10px', fontWeight: 700, borderRight: '2px solid var(--border)', borderTop: '2px solid var(--border)', background: 'var(--bg-base)' }}>
                          Column totals
                        </td>
                        {dateGroups.flatMap(dg =>
                          dg.stns.map((col, si) => {
                            const colTotal = stnData.products.reduce((s, p) => s + (stnData.cells[`${p.id}__${col.key}`] || 0), 0);
                            return (
                              <td key={col.key} style={{
                                textAlign: 'right', padding: '6px 10px', fontWeight: 700,
                                borderTop: '2px solid var(--border)',
                                borderRight: si === dg.stns.length - 1 ? '1px solid var(--border)' : '1px solid var(--border-subtle,#e5e7eb)',
                                background: 'var(--bg-base)',
                              }}>
                                {colTotal > 0 ? fmtQty(colTotal) : ''}
                              </td>
                            );
                          })
                        )}
                        <td style={{ textAlign: 'right', padding: '6px 10px', fontWeight: 700, borderLeft: '2px solid var(--border)', borderTop: '2px solid var(--border)', background: 'var(--bg-base)', color: 'var(--success-text,#16a34a)' }}>
                          {fmtQty(cols.reduce((s, col) =>
                            s + stnData.products.reduce((s2, p) => s2 + (stnData.cells[`${p.id}__${col.key}`] || 0), 0), 0
                          ))}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* ── Shops tab ── */}
      {tab === 'shops' && can.shops && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div className="card-header" style={{ padding: '18px 22px 0' }}>
            <div>
              <h3 className="card-title">Shop Reports</h3>
              <p style={{ fontSize: '12px', color: 'var(--text-3)', marginTop: 4 }}>Sales and outstanding by route or customer category for the selected date range.</p>
            </div>
          </div>
          <div className="tabs" style={{ margin: '0 22px 16px' }}>
            {[
              { id: 'route',    label: '1. Route Wise'    },
              { id: 'category', label: '2. Category Wise' },
              { id: 'shop',     label: '3. Shop Wise'     },
            ].map((s) => (
              <button key={s.id} type="button" className={`tab-btn${shopSubTab === s.id ? ' active' : ''}`}
                onClick={() => { setShopSubTab(s.id); setShopData(null); }}>
                {s.label}
              </button>
            ))}
          </div>
          <div style={{ padding: '0 22px 22px' }}>
            <div className="filter-bar" style={{ marginBottom: 16 }}>
              <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
                <label className="form-label">From</label>
                <input type="date" className="form-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
                <label className="form-label">To</label>
                <input type="date" className="form-input" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
              </div>
            </div>

            {/* Route Wise */}
            {shopSubTab === 'route' && (
              <>
                <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>
                  Shops, sales invoices and outstanding balance grouped by sales route.
                </p>
                <ReportToolbar
                  loading={loading}
                  onLoad={loadShops}
                  onExcel={() => xlsx('reports/shops/route-wise', { startDate, endDate }, 'shops-route-wise.xlsx')}
                  onPdf={() => pdf('reports/shops/route-wise', { startDate, endDate }, 'shops-route-wise.pdf')}
                />
                {shopData && (
                  <>
                    <div style={{ display: 'flex', gap: 16, marginBottom: 16, flexWrap: 'wrap' }}>
                      {[
                        { label: 'Routes', val: shopData.length },
                        { label: 'Total Shops', val: shopData.reduce((s, r) => s + Number(r.total_shops || 0), 0) },
                        { label: 'Period Sales', val: 'Rs. ' + shopData.reduce((s, r) => s + Number(r.period_sales || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) },
                        { label: 'Outstanding', val: 'Rs. ' + shopData.reduce((s, r) => s + Number(r.current_outstanding || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) },
                      ].map(({ label, val }) => (
                        <div key={label} style={{ background: 'var(--bg-base)', borderRadius: 8, padding: '10px 16px', minWidth: 140 }}>
                          <div style={{ fontSize: 11, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1 }}>{label}</div>
                          <div style={{ fontWeight: 700, fontSize: 18, marginTop: 2 }}>{val}</div>
                        </div>
                      ))}
                    </div>
                    <PagedRows rows={shopData} pgKey="shopRoute" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                      {(slice) => (
                        <>
                          <thead>
                            <tr>
                              <th>Route</th><th>Region</th><th>Rep</th>
                              <th style={{ textAlign: 'right' }}>Shops</th>
                              <th style={{ textAlign: 'right' }}>Active</th>
                              <th style={{ textAlign: 'right' }}>Invoices</th>
                              <th style={{ textAlign: 'right' }}>Period Sales</th>
                              <th style={{ textAlign: 'right' }}>Outstanding</th>
                              <th style={{ textAlign: 'right' }}>Open Inv.</th>
                            </tr>
                          </thead>
                          <tbody>
                            {slice.length === 0
                              ? <tr><td colSpan={9} className="table-empty">No data</td></tr>
                              : slice.map((r) => (
                                <tr key={r.route_id}>
                                  <td className="text-strong">{r.route_name}</td>
                                  <td>{r.region || '—'}</td>
                                  <td>{r.rep_name || '—'}</td>
                                  <td style={{ textAlign: 'right' }}>{r.total_shops}</td>
                                  <td style={{ textAlign: 'right' }}>{r.active_shops}</td>
                                  <td style={{ textAlign: 'right' }}>{r.period_invoices}</td>
                                  <td style={{ textAlign: 'right', fontWeight: 600 }}>Rs. {Number(r.period_sales || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                  <td style={{ textAlign: 'right', fontWeight: 600, color: Number(r.current_outstanding) > 0 ? 'var(--warning-text,#b45309)' : undefined }}>
                                    Rs. {Number(r.current_outstanding || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                  </td>
                                  <td style={{ textAlign: 'right' }}>{r.open_invoices}</td>
                                </tr>
                              ))}
                          </tbody>
                        </>
                      )}
                    </PagedRows>
                  </>
                )}
              </>
            )}

            {/* Category Wise */}
            {/* ── Shop Wise ── */}
            {shopSubTab === 'shop' && (
              <>
                <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>
                  Every shop individually — opening balance, period invoices, money received, returns, and due amount (Opening + Invoices − Received − Returns).
                  {startDate && endDate && (
                    <strong style={{ marginLeft: 8, color: 'var(--text-1)' }}>
                      Period: {startDate} → {endDate}
                    </strong>
                  )}
                </p>
                <ReportToolbar
                  loading={loading}
                  onLoad={() => { setShopSearch(''); loadShops(); }}
                  onExcel={() => xlsx('reports/shops/shop-wise', { startDate, endDate }, 'shops-shop-wise.xlsx')}
                  onPdf={() => pdf('reports/shops/shop-wise', { startDate, endDate }, 'shops-shop-wise.pdf')}
                />
                {shopData && (
                  <>
                    {/* Summary cards */}
                    <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
                      {[
                        { label: 'Shops',            val: shopData.length },
                        { label: 'New Shops',        val: newShopsCount, success: true },
                        { label: 'Period Invoices',  val: 'Rs. ' + shopData.reduce((s, r) => s + Number(r.period_invoices || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) },
                        { label: 'Money Received',   val: 'Rs. ' + shopData.reduce((s, r) => s + Number(r.period_payments || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) },
                        { label: 'Rtn Amount',       val: 'Rs. ' + shopData.reduce((s, r) => s + Number(r.rtn_amount || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 }), purple: true },
                        { label: 'Total Due',        val: 'Rs. ' + shopData.reduce((s, r) => s + Number(r.due_amount || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 }), danger: true },
                      ].map(({ label, val, danger, purple, success }) => (
                        <div key={label} style={{ background: 'var(--bg-base)', borderRadius: 8, padding: '10px 16px', minWidth: 160 }}>
                          <div style={{ fontSize: 11, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1 }}>{label}</div>
                          <div style={{ fontWeight: 700, fontSize: 17, marginTop: 2, color: danger ? 'var(--danger,#dc2626)' : purple ? '#7c3aed' : success ? 'var(--success,#16a34a)' : undefined }}>{val}</div>
                        </div>
                      ))}
                    </div>

                    {/* Search */}
                    <div style={{ marginBottom: 12 }}>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="Search shop name or rep…"
                        value={shopSearch}
                        onChange={e => setShopSearch(e.target.value)}
                        style={{ maxWidth: 340 }}
                      />
                    </div>

                    {(() => {
                      const q = shopSearch.trim().toLowerCase();
                      const filtered = q
                        ? shopData.filter(r =>
                            (r.shop_name || '').toLowerCase().includes(q) ||
                            (r.rep_name  || '').toLowerCase().includes(q)
                          )
                        : shopData;
                      return (
                        <PagedRows rows={filtered} pgKey="shopWise" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                          {(slice) => (
                            <>
                              <thead>
                                <tr>
                                  <th>Shop</th>
                                  <th>Route</th>
                                  <th>Category</th>
                                  <th>Rep</th>
                                  <th style={{ textAlign: 'right' }}>Opening Balance</th>
                                  <th style={{ textAlign: 'right' }}>Invoices</th>
                                  <th style={{ textAlign: 'right' }}>Period Amount</th>
                                  <th style={{ textAlign: 'right' }}>Money Received</th>
                                  <th style={{ textAlign: 'right' }}>Rtn Amount</th>
                                  <th style={{ textAlign: 'right' }}>Due Amount</th>
                                </tr>
                              </thead>
                              <tbody>
                                {slice.length === 0
                                  ? <tr><td colSpan={8} className="table-empty">No data</td></tr>
                                  : slice.map((r) => {
                                    const due = Number(r.due_amount || 0);
                                    const rtn = Number(r.rtn_amount || 0);
                                    return (
                                      <tr key={r.shop_id}>
                                        <td className="text-strong">
                                          <a href={`/shops/${r.shop_id}`} style={{ color: 'var(--accent-text)', textDecoration: 'none' }}>{r.shop_name}</a>
                                          <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 1, fontFamily: 'monospace' }}>#{r.shop_id}</div>
                                        </td>
                                        <td style={{ fontSize: 12, color: 'var(--text-2)' }}>{r.rep_name || '—'}</td>
                                        <td style={{ textAlign: 'right', color: Number(r.opening_balance) > 0 ? 'var(--warning-text,#b45309)' : undefined }}>
                                          Rs. {Number(r.opening_balance || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        </td>
                                        <td style={{ textAlign: 'right' }}>{r.period_invoice_count}</td>
                                        <td style={{ textAlign: 'right', fontWeight: 600 }}>
                                          Rs. {Number(r.period_invoices || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        </td>
                                        <td style={{ textAlign: 'right', color: 'var(--success,#16a34a)' }}>
                                          Rs. {Number(r.period_payments || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        </td>
                                        <td style={{ textAlign: 'right', color: rtn > 0 ? '#7c3aed' : 'var(--text-3)' }}>
                                          Rs. {rtn.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        </td>
                                        <td style={{ textAlign: 'right', fontWeight: 700, color: due > 0.01 ? 'var(--danger,#dc2626)' : 'var(--success,#16a34a)' }}>
                                          Rs. {due.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                        </td>
                                      </tr>
                                    );
                                  })}
                              </tbody>
                              <tfoot>
                                <tr style={{ borderTop: '2px solid var(--border)' }}>
                                  <td style={{ fontWeight: 700, fontSize: 13, padding: '8px 8px' }}>
                                    Total ({filtered.length} shops)
                                  </td>
                                  <td />
                                  <td style={{ textAlign: 'right', fontWeight: 700, fontFamily: 'monospace', padding: '8px 8px', color: 'var(--warning-text,#b45309)' }}>
                                    Rs. {filtered.reduce((s, r) => s + Number(r.opening_balance || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                  </td>
                                  <td style={{ textAlign: 'right', fontWeight: 700, fontFamily: 'monospace', padding: '8px 8px' }}>
                                    {filtered.reduce((s, r) => s + Number(r.period_invoice_count || 0), 0)}
                                  </td>
                                  <td style={{ textAlign: 'right', fontWeight: 700, fontFamily: 'monospace', padding: '8px 8px' }}>
                                    Rs. {filtered.reduce((s, r) => s + Number(r.period_invoices || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                  </td>
                                  <td style={{ textAlign: 'right', fontWeight: 700, fontFamily: 'monospace', padding: '8px 8px', color: 'var(--success,#16a34a)' }}>
                                    Rs. {filtered.reduce((s, r) => s + Number(r.period_payments || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                  </td>
                                  <td style={{ textAlign: 'right', fontWeight: 700, fontFamily: 'monospace', padding: '8px 8px', color: '#7c3aed' }}>
                                    Rs. {filtered.reduce((s, r) => s + Number(r.rtn_amount || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                  </td>
                                  <td style={{ textAlign: 'right', fontWeight: 800, fontFamily: 'monospace', padding: '8px 8px', color: 'var(--danger,#dc2626)' }}>
                                    Rs. {filtered.reduce((s, r) => s + Number(r.due_amount || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                  </td>
                                </tr>
                              </tfoot>
                            </>
                          )}
                        </PagedRows>
                      );
                    })()}
                  </>
                )}
              </>
            )}

            {shopSubTab === 'category' && (
              <>
                <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>
                  Shops, sales invoices and outstanding balance grouped by customer category.
                </p>
                <ReportToolbar
                  loading={loading}
                  onLoad={loadShops}
                  onExcel={() => xlsx('reports/shops/category-wise', { startDate, endDate }, 'shops-category-wise.xlsx')}
                  onPdf={() => pdf('reports/shops/category-wise', { startDate, endDate }, 'shops-category-wise.pdf')}
                />
                {shopData && (
                  <>
                    <div style={{ display: 'flex', gap: 16, marginBottom: 16, flexWrap: 'wrap' }}>
                      {[
                        { label: 'Categories', val: shopData.length },
                        { label: 'Total Shops', val: shopData.reduce((s, r) => s + Number(r.total_shops || 0), 0) },
                        { label: 'Period Sales', val: 'Rs. ' + shopData.reduce((s, r) => s + Number(r.period_sales || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) },
                        { label: 'Outstanding', val: 'Rs. ' + shopData.reduce((s, r) => s + Number(r.current_outstanding || 0), 0).toLocaleString(undefined, { minimumFractionDigits: 2 }) },
                      ].map(({ label, val }) => (
                        <div key={label} style={{ background: 'var(--bg-base)', borderRadius: 8, padding: '10px 16px', minWidth: 140 }}>
                          <div style={{ fontSize: 11, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1 }}>{label}</div>
                          <div style={{ fontWeight: 700, fontSize: 18, marginTop: 2 }}>{val}</div>
                        </div>
                      ))}
                    </div>
                    <PagedRows rows={shopData} pgKey="shopCat" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                      {(slice) => (
                        <>
                          <thead>
                            <tr>
                              <th>Category</th>
                              <th style={{ textAlign: 'right' }}>Disc %</th>
                              <th style={{ textAlign: 'right' }}>Shops</th>
                              <th style={{ textAlign: 'right' }}>Active</th>
                              <th style={{ textAlign: 'right' }}>Invoices</th>
                              <th style={{ textAlign: 'right' }}>Period Sales</th>
                              <th style={{ textAlign: 'right' }}>Outstanding</th>
                              <th style={{ textAlign: 'right' }}>Open Inv.</th>
                            </tr>
                          </thead>
                          <tbody>
                            {slice.length === 0
                              ? <tr><td colSpan={8} className="table-empty">No data</td></tr>
                              : slice.map((r) => (
                                <tr key={r.category_id}>
                                  <td className="text-strong">{r.category_name}</td>
                                  <td style={{ textAlign: 'right' }}>{r.discount_pct ?? '—'}</td>
                                  <td style={{ textAlign: 'right' }}>{r.total_shops}</td>
                                  <td style={{ textAlign: 'right' }}>{r.active_shops}</td>
                                  <td style={{ textAlign: 'right' }}>{r.period_invoices}</td>
                                  <td style={{ textAlign: 'right', fontWeight: 600 }}>Rs. {Number(r.period_sales || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                  <td style={{ textAlign: 'right', fontWeight: 600, color: Number(r.current_outstanding) > 0 ? 'var(--warning-text,#b45309)' : undefined }}>
                                    Rs. {Number(r.current_outstanding || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                                  </td>
                                  <td style={{ textAlign: 'right' }}>{r.open_invoices}</td>
                                </tr>
                              ))}
                          </tbody>
                        </>
                      )}
                    </PagedRows>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* ── Field Reports ── */}
      {tab === 'field' && can.sales && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {/* Header */}
          <div style={{
            background: 'linear-gradient(90deg, #0f2744 0%, #1e4d8c 100%)',
            padding: '18px 24px 0',
          }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 0 }}>
              <div>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: 2, marginBottom: 4 }}>{branding.legalName}</div>
                <h3 style={{ margin: 0, color: '#fff', fontWeight: 800, fontSize: 17 }}>Field Sales Reports</h3>
                <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 2, marginBottom: 14 }}>
                  Daily Call Report · Monthly Invoices · Debtor Wise Outstanding
                </div>
              </div>
            </div>
            <div className="tabs" style={{ borderBottom: 'none', gap: 2 }}>
              {[
                { id: 'dcr',     label: '📋 Daily Call Report' },
                { id: 'monthly', label: '📄 Monthly Invoices' },
                { id: 'debtor',  label: '💰 Debtor Wise' },
              ].map(s => (
                <button key={s.id} type="button"
                  onClick={() => setFieldSubTab(s.id)}
                  style={{
                    padding: '8px 18px', borderRadius: '8px 8px 0 0', border: 'none', cursor: 'pointer',
                    fontSize: 13, fontWeight: 600,
                    background: fieldSubTab === s.id ? 'var(--bg-elevated)' : 'transparent',
                    color: fieldSubTab === s.id ? 'var(--accent)' : 'rgba(255,255,255,0.65)',
                    marginBottom: 0,
                  }}>
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div style={{ padding: '20px 24px 24px' }}>

            {/* Shared filters */}
            <div style={{
              display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end',
              background: 'var(--bg-base)', borderRadius: 10, padding: '14px 16px', marginBottom: 20,
              border: '1px solid var(--border)',
            }}>
              {['admin', 'accountant'].includes(role) && (
                <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
                  <label className="form-label">Sales Rep</label>
                  <select className="form-select" value={fieldSpId} onChange={e => setFieldSpId(e.target.value)}>
                    <option value="">All Reps</option>
                    {salespersons.map(sp => (
                      <option key={sp.id} value={sp.id}>{sp.full_name}</option>
                    ))}
                  </select>
                </div>
              )}
              {fieldSubTab === 'dcr' && (
                <div className="form-group" style={{ marginBottom: 0, minWidth: 160 }}>
                  <label className="form-label">Date</label>
                  <input type="date" className="form-input" value={dcrDate} onChange={e => setDcrDate(e.target.value)} />
                </div>
              )}
              {fieldSubTab === 'monthly' && (
                <>
                  <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
                    <label className="form-label">From</label>
                    <input type="date" className="form-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
                    <label className="form-label">To</label>
                    <input type="date" className="form-input" value={endDate} onChange={e => setEndDate(e.target.value)} />
                  </div>
                </>
              )}
              {fieldSubTab === 'debtor' && (
                <>
                  <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
                    <label className="form-label">Route</label>
                    <select className="form-select" value={fieldRouteId} onChange={e => setFieldRouteId(e.target.value)}
                      disabled={['admin', 'accountant'].includes(role) && !fieldSpId}>
                      <option value="">All Routes</option>
                      {fieldRoutes.map(r => (
                        <option key={r.id} value={r.id}>{r.name}{r.region ? ` — ${r.region}` : ''}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
                    <label className="form-label">Shop</label>
                    <select className="form-select" value={fieldShopId} onChange={e => setFieldShopId(e.target.value)} disabled={!fieldRouteId}>
                      <option value="">All Shops</option>
                      {fieldShops.map(s => (
                        <option key={s.id} value={s.id}>#{s.shop_number} {s.name}</option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <button className="btn btn-primary btn-sm" disabled={loading}
                  onClick={fieldSubTab === 'dcr' ? () => loadFieldDcr() : fieldSubTab === 'monthly' ? () => loadFieldMonthly() : () => loadFieldDebtor()}>
                  {loading ? 'Loading…' : 'Load Report'}
                </button>
                {fieldSubTab === 'monthly' && (
                  <>
                    <button className="btn btn-secondary btn-sm" disabled={loading}
                      onClick={() => xlsx('reports/field/monthly-invoices', { startDate, endDate, ...(fieldSpId ? { salespersonId: fieldSpId } : {}) }, 'monthly-invoices.xlsx')}>
                      Excel
                    </button>
                    <button className="btn btn-secondary btn-sm" disabled={loading}
                      onClick={() => pdf('reports/field/monthly-invoices', { startDate, endDate, ...(fieldSpId ? { salespersonId: fieldSpId } : {}) }, 'monthly-invoices.pdf')}>
                      PDF
                    </button>
                  </>
                )}
                {fieldSubTab === 'debtor' && (
                  <>
                    <button className="btn btn-secondary btn-sm" disabled={loading}
                      onClick={() => xlsx('reports/field/debtor-wise', fieldDebtorParams(), 'debtor-wise.xlsx')}>
                      Excel
                    </button>
                    <button className="btn btn-secondary btn-sm" disabled={loading}
                      onClick={() => pdf('reports/field/debtor-wise', fieldDebtorParams(), 'debtor-wise.pdf')}>
                      PDF
                    </button>
                  </>
                )}
                {fieldSubTab === 'dcr' && (
                  <>
                    <button className="btn btn-secondary btn-sm" disabled={loading}
                      onClick={() => xlsx('reports/field/dcr', { date: dcrDate, ...(fieldSpId ? { salespersonId: fieldSpId } : {}) }, `dcr-${dcrDate}.xlsx`)}>
                      Excel
                    </button>
                    <button className="btn btn-secondary btn-sm" disabled={loading}
                      onClick={() => pdf('reports/field/dcr', { date: dcrDate, ...(fieldSpId ? { salespersonId: fieldSpId } : {}) }, `dcr-${dcrDate}.pdf`)}>
                      PDF
                    </button>
                    <button className="btn btn-secondary btn-sm" disabled={loading || !dcrData}
                      onClick={() => window.print()}>
                      Print Preview
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* ── DCR ── */}
            {fieldSubTab === 'dcr' && dcrData && (() => {
              const { grid, invoices: invs, cheques: chqs, receiptCheques: rchqs = [], returns: rets, receipts: rcpts = [], lostCalls: lcs = [], summary, repName, routeName } = dcrData;
              const fmtRs = n => 'Rs ' + Number(n||0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
              const fmtTime = iso => iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Colombo' }) : '—';
              const fmtDateLong = d => new Date(d + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

              // Build unified call rows (sorted by time)
              const callRows = [
                ...invs.map(i => ({ type: 'invoice', time: i.created_at, shopName: i.shop_name, invoiceNo: i.invoice_number, value: Number(i.total_amount), cash: i.payment_type === 'cash' ? Number(i.amount_paid) : 0, cheque: i.payment_type === 'cheque' || i.payment_type === 'partial' ? (chqs.find(c => c.invoice_number === i.invoice_number)?.face_amount || 0) : 0, receiptNo: '', returnNo: '', status: i.payment_type === 'cash' ? 'Billed-Cash' : i.payment_type === 'credit' ? 'Billed-Credit' : i.payment_type === 'cheque' ? 'Billed-Cheque' : 'Billed-Partial' })),
                ...rcpts.map(r => ({ type: 'receipt', time: r.created_at, shopName: r.shop_name, invoiceNo: '', value: 0, cash: Number(r.cash_amount), cheque: Number(r.cheque_amount), receiptNo: r.receipt_number, returnNo: '', status: 'Payment' })),
                ...rets.filter((r, i, a) => a.findIndex(x => x.return_id === r.return_id) === i).map(r => ({ type: 'return', time: r.created_at, shopName: r.shop_name, invoiceNo: '', value: 0, cash: 0, cheque: 0, receiptNo: '', returnNo: r.return_number, status: 'Return' })),
                ...lcs.map(lc => ({ type: 'lostcall', time: lc.created_at, shopName: lc.shop_name, invoiceNo: '', value: 0, cash: 0, cheque: 0, receiptNo: '', returnNo: '', status: 'Miscall' })),
              ].sort((a, b) => new Date(a.time) - new Date(b.time));

              const allCheques = [...chqs, ...rchqs.map(c => ({ ...c, invoice_number: c.receipt_number || '' }))];
              const billColumns = grid.columns?.length ? grid.columns : invs.map(inv => ({
                id: inv.id, invoice_number: inv.invoice_number, shop_name: inv.shop_name, bill_amount: Number(inv.total_amount || 0),
              }));

              return (
                <>
                  <style>{`
                    @media print {
                      .dcr-screen-only { display: none !important; }
                      .dcr-print-doc   { display: block !important; }
                      body { margin: 0; background: #fff; }
                      @page { size: A4 landscape; margin: 8mm 10mm; }
                    }
                    .dcr-print-doc { display: none; font-family: Arial, Helvetica, sans-serif; font-size: 10px; color: #1e293b; }
                    .dcr-ph { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
                    .dcr-ph-left h1 { margin: 0; font-size: 15px; font-weight: 900; color: #0f2744; }
                    .dcr-ph-left p  { margin: 2px 0 0; font-size: 10px; color: #64748b; }
                    .dcr-ph-meta    { display: flex; gap: 32px; font-size: 11px; }
                    .dcr-ph-meta-item label { display: block; font-size: 8px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: #94a3b8; margin-bottom: 2px; }
                    .dcr-ph-meta-item span  { font-weight: 800; font-size: 12px; color: #0f2744; }
                    .dcr-divider    { border: none; border-top: 3px solid #0f2744; margin: 6px 0 10px; }
                    .dcr-sec-title  { font-size: 8px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase; color: #0f2744; border-bottom: 1.5px solid #0f2744; padding-bottom: 3px; margin: 10px 0 5px; }
                    .dcr-t { width: 100%; border-collapse: collapse; font-size: 9.5px; }
                    .dcr-t th { background: #0f2744; color: rgba(255,255,255,0.9); padding: 5px 6px; font-size: 8px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; border: none; text-align: left; white-space: nowrap; }
                    .dcr-t th.r { text-align: right; }
                    .dcr-t td { padding: 4px 6px; border-bottom: 1px solid #f1f5f9; color: #334155; white-space: nowrap; }
                    .dcr-t td.r { text-align: right; }
                    .dcr-t td.bold { font-weight: 700; color: #0f172a; }
                    .dcr-t tr:nth-child(even) td { background: #f8fafc; }
                    .dcr-t tfoot td { background: #e2e8f0 !important; font-weight: 800; font-size: 10px; color: #0f2744; padding: 5px 6px; border-top: 2px solid #0f2744; }
                    .dcr-t tfoot td.r { text-align: right; }
                    .dcr-badge { display: inline-block; padding: 1px 6px; border-radius: 10px; font-size: 8px; font-weight: 700; }
                    .dcr-summary-wrap { display: flex; gap: 20px; margin-top: 10px; }
                    .dcr-summary-box { border: 1.5px solid #0f2744; border-radius: 6px; overflow: hidden; flex: 1; }
                    .dcr-summary-box-title { background: #0f2744; color: #fff; padding: 5px 10px; font-size: 9px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; }
                    .dcr-summary-row { display: flex; justify-content: space-between; padding: 5px 10px; border-bottom: 1px solid #e2e8f0; font-size: 10px; }
                    .dcr-summary-row:last-child { border-bottom: none; }
                    .dcr-summary-row.total { background: #f8fafc; font-weight: 800; font-size: 11px; color: #0f2744; border-top: 2px solid #0f2744; }
                    .dcr-grand-total { margin-top: 10px; background: #0f2744; color: #fff; border-radius: 6px; padding: 8px 14px; display: flex; justify-content: space-between; align-items: center; }
                    .dcr-grand-total span { font-size: 11px; font-weight: 700; }
                    .dcr-grand-total strong { font-size: 16px; font-weight: 900; color: #f5a623; }
                    .dcr-footer { margin-top: 12px; padding-top: 6px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; font-size: 8px; color: #94a3b8; }
                  `}</style>

                  {/* ── LANDSCAPE PRINT DOCUMENT ── */}
                  <div className="dcr-print-doc">
                    {/* Page header */}
                    <div className="dcr-ph">
                      <div className="dcr-ph-left">
                        <h1>Daily Collection Report</h1>
                        {branding.shortName}
                      </div>
                      <div className="dcr-ph-meta">
                        <div className="dcr-ph-meta-item">
                          <label>Date</label>
                          <span>{fmtDateLong(dcrDate)}</span>
                        </div>
                        <div className="dcr-ph-meta-item">
                          <label>Sales Representative</label>
                          <span>{repName || '—'}</span>
                        </div>
                        <div className="dcr-ph-meta-item">
                          <label>Route</label>
                          <span>{routeName || '—'}</span>
                        </div>
                      </div>
                    </div>
                    <hr className="dcr-divider" />

                    {/* ── Chart: Products × Invoices ── */}
                    {billColumns.length > 0 && grid.products.length > 0 && (() => {
                      const grandBill = billColumns.reduce((s, c) => s + Number(c.bill_amount || 0), 0);
                      return (
                        <>
                          <div className="dcr-sec-title">Daily Sales Chart</div>
                          <div style={{ overflowX: 'auto' }}>
                            <table className="dcr-t" style={{ fontSize: '7.5px' }}>
                              <thead>
                                <tr>
                                  <th style={{ minWidth: 130, textAlign: 'left' }}>Item Name</th>
                                  {billColumns.map(col => (
                                    <th key={col.id} style={{ minWidth: 42, textAlign: 'center', writingMode: 'vertical-rl', transform: 'rotate(180deg)', padding: '4px 2px', fontSize: '7px' }}>
                                      {col.invoice_number}
                                    </th>
                                  ))}
                                  <th className="r" style={{ minWidth: 55 }}>Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {grid.products.map(p => {
                                  const rowTotal = billColumns.reduce((s, col) => s + (Number(grid.cells?.[`${p.product_id}_${col.id}`]) || 0), 0);
                                  return (
                                    <tr key={p.product_id}>
                                      <td>{p.product_name}</td>
                                      {billColumns.map(col => {
                                        const qty = Number(grid.cells?.[`${p.product_id}_${col.id}`]) || 0;
                                        return <td key={col.id} style={{ textAlign: 'center' }}>{qty > 0 ? qty : ''}</td>;
                                      })}
                                      <td className="r bold">{rowTotal > 0 ? rowTotal : ''}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                              <tfoot>
                                <tr>
                                  <td>Bill Total</td>
                                  {billColumns.map(col => (
                                    <td key={col.id} style={{ textAlign: 'center', fontSize: '7px' }}>
                                      {Number(col.bill_amount) > 0 ? Number(col.bill_amount).toFixed(0) : ''}
                                    </td>
                                  ))}
                                  <td className="r">{fmtRs(grandBill)}</td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                        </>
                      );
                    })()}

                    {/* ── Invoices ── */}
                    {invs.length > 0 && (
                      <>
                        <div className="dcr-sec-title">Invoices</div>
                        <table className="dcr-t">
                          <thead>
                            <tr>
                              <th style={{ width: 22 }}>#</th>
                              <th style={{ width: 110 }}>Invoice No.</th>
                              <th>Shop</th>
                              <th className="r" style={{ width: 90 }}>Total</th>
                              <th className="r" style={{ width: 80 }}>Cash</th>
                              <th className="r" style={{ width: 80 }}>RTN</th>
                              <th className="r" style={{ width: 80 }}>Balance</th>
                              <th style={{ width: 70 }}>Payment</th>
                              <th style={{ width: 60 }}>Status</th>
                            </tr>
                          </thead>
                          <tbody>
                            {invs.map((inv, i) => (
                              <tr key={inv.id}>
                                <td style={{ color: '#94a3b8' }}>{i + 1}</td>
                                <td style={{ fontFamily: 'monospace', fontSize: 9 }}>{inv.invoice_number}</td>
                                <td className="bold">{inv.shop_name}</td>
                                <td className="r bold">{fmtRs(inv.total_amount)}</td>
                                <td className="r" style={{ color: '#16a34a' }}>{Number(inv.cash_paid) > 0 ? fmtRs(inv.cash_paid) : '—'}</td>
                                <td className="r" style={{ color: '#b45309' }}>{Number(inv.return_credit) > 0 ? fmtRs(inv.return_credit) : '—'}</td>
                                <td className="r" style={{ color: Number(inv.balance_due) > 0 ? '#dc2626' : '#94a3b8' }}>{fmtRs(inv.balance_due)}</td>
                                <td style={{ textTransform: 'capitalize' }}>{inv.payment_type}</td>
                                <td>{inv.status}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <td colSpan={3}>Total</td>
                              <td className="r">{fmtRs(invs.reduce((s, i) => s + Number(i.total_amount), 0))}</td>
                              <td className="r" style={{ color: '#16a34a' }}>{fmtRs(invs.reduce((s, i) => s + Number(i.cash_paid || 0), 0))}</td>
                              <td className="r" style={{ color: '#b45309' }}>{fmtRs(invs.reduce((s, i) => s + Number(i.return_credit || 0), 0))}</td>
                              <td className="r" style={{ color: '#dc2626' }}>{fmtRs(invs.reduce((s, i) => s + Number(i.balance_due), 0))}</td>
                              <td colSpan={2} />
                            </tr>
                          </tfoot>
                        </table>
                      </>
                    )}

                    {/* ── Receipts ── */}
                    {rcpts.length > 0 && (
                      <>
                        <div className="dcr-sec-title">Receipts</div>
                        <table className="dcr-t">
                          <thead>
                            <tr>
                              <th style={{ width: 22 }}>#</th>
                              <th style={{ width: 110 }}>Receipt No.</th>
                              <th>Shop</th>
                              <th className="r" style={{ width: 80 }}>Cash</th>
                              <th className="r" style={{ width: 80 }}>Cheque</th>
                              <th className="r" style={{ width: 80 }}>Return</th>
                              <th className="r" style={{ width: 90 }}>Total Applied</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rcpts.map((r, i) => (
                              <tr key={r.id}>
                                <td style={{ color: '#94a3b8' }}>{i + 1}</td>
                                <td style={{ fontFamily: 'monospace', fontSize: 9 }}>{r.receipt_number}</td>
                                <td className="bold">{r.shop_name}</td>
                                <td className="r" style={{ color: '#16a34a' }}>{Number(r.cash_amount) > 0 ? fmtRs(r.cash_amount) : '—'}</td>
                                <td className="r" style={{ color: '#7c3aed' }}>{Number(r.cheque_amount) > 0 ? fmtRs(r.cheque_amount) : '—'}</td>
                                <td className="r" style={{ color: '#b45309' }}>{Number(r.return_amount) > 0 ? fmtRs(r.return_amount) : '—'}</td>
                                <td className="r bold">{fmtRs(r.total_applied)}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <td colSpan={3}>Total</td>
                              <td className="r" style={{ color: '#16a34a' }}>{fmtRs(rcpts.reduce((s, r) => s + Number(r.cash_amount), 0))}</td>
                              <td className="r" style={{ color: '#7c3aed' }}>{fmtRs(rcpts.reduce((s, r) => s + Number(r.cheque_amount), 0))}</td>
                              <td className="r" style={{ color: '#b45309' }}>{fmtRs(rcpts.reduce((s, r) => s + Number(r.return_amount), 0))}</td>
                              <td className="r">{fmtRs(rcpts.reduce((s, r) => s + Number(r.total_applied), 0))}</td>
                            </tr>
                          </tfoot>
                        </table>
                      </>
                    )}

                    {/* ── Sales Cheques Collection ── */}
                    {chqs.length > 0 && (
                      <>
                        <div className="dcr-sec-title">Sales Cheques Collection</div>
                        <table className="dcr-t">
                          <thead>
                            <tr>
                              <th style={{ width: 22 }}>#</th>
                              <th style={{ width: 110 }}>Bill No.</th>
                              <th>Shop</th>
                              <th style={{ width: 90 }}>Chq Date</th>
                              <th style={{ width: 100 }}>Chq No.</th>
                              <th style={{ width: 100 }}>Bank</th>
                              <th className="r" style={{ width: 80 }}>Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {chqs.map((c, i) => (
                              <tr key={i}>
                                <td style={{ color: '#94a3b8' }}>{i + 1}</td>
                                <td style={{ fontFamily: 'monospace', fontSize: 9 }}>{c.invoice_number}</td>
                                <td className="bold">{c.shop_name}</td>
                                <td>{c.cheque_date ? String(c.cheque_date).slice(0, 10) : '—'}</td>
                                <td style={{ fontFamily: 'monospace' }}>{c.cheque_number}</td>
                                <td>{c.bank}</td>
                                <td className="r bold" style={{ color: '#7c3aed' }}>{fmtRs(c.face_amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <td colSpan={6}>Total Sales Cheques</td>
                              <td className="r">{fmtRs(chqs.reduce((s, c) => s + Number(c.face_amount), 0))}</td>
                            </tr>
                          </tfoot>
                        </table>
                      </>
                    )}

                    {/* ── Receipts Cheques Collection ── */}
                    {rchqs.length > 0 && (
                      <>
                        <div className="dcr-sec-title">Receipts Cheques Collection</div>
                        <table className="dcr-t">
                          <thead>
                            <tr>
                              <th style={{ width: 22 }}>#</th>
                              <th style={{ width: 110 }}>Receipt No.</th>
                              <th>Shop</th>
                              <th style={{ width: 90 }}>Chq Date</th>
                              <th style={{ width: 100 }}>Chq No.</th>
                              <th style={{ width: 100 }}>Bank</th>
                              <th className="r" style={{ width: 80 }}>Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rchqs.map((c, i) => (
                              <tr key={i}>
                                <td style={{ color: '#94a3b8' }}>{i + 1}</td>
                                <td style={{ fontFamily: 'monospace', fontSize: 9 }}>{c.receipt_number || c.invoice_number}</td>
                                <td className="bold">{c.shop_name}</td>
                                <td>{c.cheque_date ? String(c.cheque_date).slice(0, 10) : '—'}</td>
                                <td style={{ fontFamily: 'monospace' }}>{c.cheque_number}</td>
                                <td>{c.bank}</td>
                                <td className="r bold" style={{ color: '#6d28d9' }}>{fmtRs(c.face_amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <td colSpan={6}>Total Receipts Cheques</td>
                              <td className="r">{fmtRs(rchqs.reduce((s, c) => s + Number(c.face_amount), 0))}</td>
                            </tr>
                          </tfoot>
                        </table>
                      </>
                    )}

                    {/* ── Sales Returns ── */}
                    {rets.length > 0 && (
                      <>
                        <div className="dcr-sec-title">Sales Returns</div>
                        <table className="dcr-t">
                          <thead>
                            <tr>
                              <th style={{ width: 22 }}>#</th>
                              <th>Shop</th>
                              <th>Product</th>
                              <th className="r" style={{ width: 50 }}>Qty</th>
                              <th className="r" style={{ width: 80 }}>Value</th>
                              <th>Reason</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rets.map((r, i) => (
                              <tr key={i}>
                                <td style={{ color: '#94a3b8' }}>{i + 1}</td>
                                <td>{r.shop_name || '—'}</td>
                                <td className="bold">{r.product_name}</td>
                                <td className="r" style={{ color: '#dc2626', fontWeight: 700 }}>{r.qty}</td>
                                <td className="r">{Number(r.value) > 0 ? fmtRs(r.value) : '—'}</td>
                                <td style={{ fontSize: 8, color: '#64748b' }}>{r.reason || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <td colSpan={3}>Total</td>
                              <td className="r" style={{ color: '#dc2626' }}>{rets.reduce((s, r) => s + Number(r.qty), 0)}</td>
                              <td className="r">{fmtRs(rets.reduce((s, r) => s + Number(r.value), 0))}</td>
                              <td />
                            </tr>
                          </tfoot>
                        </table>
                      </>
                    )}

                    {/* ── Call Sheet Table ── */}
                    <div className="dcr-sec-title">Daily Call Sheet</div>
                    <table className="dcr-t">
                      <thead>
                        <tr>
                          <th style={{ width: 24 }}>#</th>
                          <th style={{ width: 52 }}>Time</th>
                          <th style={{ width: 160 }}>Shop Name</th>
                          <th style={{ width: 80 }}>Status</th>
                          <th style={{ width: 100 }}>Invoice No.</th>
                          <th className="r" style={{ width: 80 }}>Bill Value</th>
                          <th className="r" style={{ width: 80 }}>Cash</th>
                          <th className="r" style={{ width: 80 }}>Cheque</th>
                          <th style={{ width: 90 }}>Receipt No.</th>
                          <th style={{ width: 80 }}>Return Note</th>
                        </tr>
                      </thead>
                      <tbody>
                        {callRows.length === 0 && (
                          <tr><td colSpan={10} style={{ textAlign: 'center', color: '#94a3b8', padding: 10 }}>No activity</td></tr>
                        )}
                        {callRows.map((r, i) => {
                          const badgeStyle = r.type === 'invoice'
                            ? { background: r.status.includes('Cash') ? '#d1fae5' : r.status.includes('Credit') ? '#fee2e2' : '#ede9fe', color: r.status.includes('Cash') ? '#065f46' : r.status.includes('Credit') ? '#991b1b' : '#5b21b6' }
                            : r.type === 'receipt'
                              ? { background: '#dbeafe', color: '#1e40af' }
                              : r.type === 'return'
                                ? { background: '#fef3c7', color: '#92400e' }
                                : { background: '#fee2e2', color: '#991b1b' };
                          return (
                            <tr key={i}>
                              <td style={{ color: '#94a3b8' }}>{i + 1}</td>
                              <td>{fmtTime(r.time)}</td>
                              <td className="bold">{r.shopName || '—'}</td>
                              <td><span className="dcr-badge" style={badgeStyle}>{r.status}</span></td>
                              <td style={{ fontFamily: 'monospace', fontSize: 9 }}>{r.invoiceNo || '—'}</td>
                              <td className="r">{r.value > 0 ? fmtRs(r.value) : '—'}</td>
                              <td className="r" style={{ color: r.cash > 0 ? '#16a34a' : '#94a3b8' }}>{r.cash > 0 ? fmtRs(r.cash) : '—'}</td>
                              <td className="r" style={{ color: r.cheque > 0 ? '#7c3aed' : '#94a3b8' }}>{r.cheque > 0 ? fmtRs(r.cheque) : '—'}</td>
                              <td style={{ fontFamily: 'monospace', fontSize: 9 }}>{r.receiptNo || '—'}</td>
                              <td style={{ fontFamily: 'monospace', fontSize: 9, color: r.returnNo ? '#b45309' : '#94a3b8' }}>{r.returnNo || '—'}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td colSpan={5} className="r">Totals</td>
                          <td className="r">{fmtRs(summary.totalSale)}</td>
                          <td className="r" style={{ color: '#16a34a' }}>{fmtRs(summary.totalCash)}</td>
                          <td className="r" style={{ color: '#7c3aed' }}>{fmtRs(summary.totalCheque)}</td>
                          <td colSpan={2} />
                        </tr>
                      </tfoot>
                    </table>

                    {/* ── Cheque Details ── */}
                    {allCheques.length > 0 && (
                      <>
                        <div className="dcr-sec-title">Cheque Details</div>
                        <table className="dcr-t">
                          <thead>
                            <tr>
                              <th style={{ width: 24 }}>#</th>
                              <th style={{ width: 110 }}>Ref / Invoice No.</th>
                              <th style={{ width: 160 }}>Shop</th>
                              <th style={{ width: 90 }}>Cheque No.</th>
                              <th style={{ width: 100 }}>Bank</th>
                              <th style={{ width: 90 }}>Cheque Date</th>
                              <th className="r">Amount</th>
                            </tr>
                          </thead>
                          <tbody>
                            {allCheques.map((c, i) => (
                              <tr key={i}>
                                <td style={{ color: '#94a3b8' }}>{i + 1}</td>
                                <td style={{ fontFamily: 'monospace', fontSize: 9 }}>{c.invoice_number || '—'}</td>
                                <td className="bold">{c.shop_name}</td>
                                <td style={{ fontFamily: 'monospace' }}>{c.cheque_number}</td>
                                <td>{c.bank}</td>
                                <td>{c.cheque_date ? String(c.cheque_date).slice(0, 10) : '—'}</td>
                                <td className="r bold" style={{ color: '#7c3aed' }}>{fmtRs(c.face_amount)}</td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr>
                              <td colSpan={6}>Total Cheques</td>
                              <td className="r">{fmtRs(summary.totalCheque)}</td>
                            </tr>
                          </tfoot>
                        </table>
                      </>
                    )}

                    {/* ── Total Collection Summary ── */}
                    <div className="dcr-sec-title">Total Collection Summary</div>
                    <div className="dcr-summary-wrap">
                      <div className="dcr-summary-box">
                        <div className="dcr-summary-box-title">Invoice Collections</div>
                        <div className="dcr-summary-row"><span>Cash</span><span style={{ color: '#16a34a', fontWeight: 700 }}>{fmtRs(summary.totalInvCash)}</span></div>
                        <div className="dcr-summary-row"><span>Cheque</span><span style={{ color: '#7c3aed', fontWeight: 700 }}>{fmtRs(summary.totalInvCheque)}</span></div>
                        <div className="dcr-summary-row"><span>Credit (on account)</span><span style={{ color: '#dc2626', fontWeight: 700 }}>{fmtRs(summary.totalCredit)}</span></div>
                        <div className="dcr-summary-row total"><span>Invoice Total</span><span>{fmtRs(Number(summary.totalInvCash) + Number(summary.totalInvCheque))}</span></div>
                      </div>
                      <div className="dcr-summary-box">
                        <div className="dcr-summary-box-title">Receipt Collections</div>
                        <div className="dcr-summary-row"><span>Cash</span><span style={{ color: '#16a34a', fontWeight: 700 }}>{fmtRs(summary.totalReceiptCash)}</span></div>
                        <div className="dcr-summary-row"><span>Cheque</span><span style={{ color: '#7c3aed', fontWeight: 700 }}>{fmtRs(summary.totalReceiptCheque)}</span></div>
                        <div className="dcr-summary-row total"><span>Receipt Total</span><span>{fmtRs(Number(summary.totalReceiptCash) + Number(summary.totalReceiptCheque))}</span></div>
                      </div>
                      {(Number(summary.totalSettleCash) > 0 || Number(summary.totalSettleCheque) > 0) && (
                        <div className="dcr-summary-box">
                          <div className="dcr-summary-box-title">Old Invoice Settlements</div>
                          {Number(summary.totalSettleCash) > 0 && (
                            <div className="dcr-summary-row"><span>Cash</span><span style={{ color: '#16a34a', fontWeight: 700 }}>{fmtRs(summary.totalSettleCash)}</span></div>
                          )}
                          {Number(summary.totalSettleCheque) > 0 && (
                            <div className="dcr-summary-row"><span>Cheque</span><span style={{ color: '#7c3aed', fontWeight: 700 }}>{fmtRs(summary.totalSettleCheque)}</span></div>
                          )}
                          <div className="dcr-summary-row total"><span>Settlement Total</span><span>{fmtRs(Number(summary.totalSettleCash) + Number(summary.totalSettleCheque))}</span></div>
                        </div>
                      )}
                      <div className="dcr-summary-box">
                        <div className="dcr-summary-box-title">Grand Total</div>
                        <div className="dcr-summary-row"><span>Total Cash</span><span style={{ color: '#16a34a', fontWeight: 700 }}>{fmtRs(summary.totalCash)}</span></div>
                        <div className="dcr-summary-row"><span>Total Cheque</span><span style={{ color: '#7c3aed', fontWeight: 700 }}>{fmtRs(summary.totalCheque)}</span></div>
                        <div className="dcr-summary-row total"><span>Total Collection</span><span>{fmtRs(Number(summary.totalCash) + Number(summary.totalCheque))}</span></div>
                      </div>
                    </div>

                    <div className="dcr-footer">
                      <span>{branding.shortName} · Daily Collection Report</span>
                      <span>Printed: {new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })} · Computer-generated document</span>
                    </div>
                  </div>

                  {/* ── SCREEN VIEW ── */}
                  <div className="dcr-screen-only">
                  {/* Report title bar */}
                  <div style={{
                    background: 'var(--bg-base)', border: '1px solid var(--border)', borderRadius: 10,
                    padding: '14px 18px', marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                  }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 15 }}>Daily Collection Report</div>
                      <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                        {fmtDateLong(dcrDate)}
                        {repName && <span style={{ marginLeft: 8 }}>· {repName}</span>}
                        {routeName && <span style={{ marginLeft: 8 }}>· Route: {routeName}</span>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                      {[
                        { label: 'Total Sale', val: fmtRs(summary.totalSale), color: '#1e4d8c' },
                        { label: 'Cash', val: fmtRs(summary.totalCash), color: '#16a34a' },
                        { label: 'Credit', val: fmtRs(summary.totalCredit), color: '#b45309' },
                        { label: 'Cheque', val: fmtRs(summary.totalCheque), color: '#7c3aed' },
                      ].map(({ label, val, color }) => (
                        <div key={label} style={{ textAlign: 'center', padding: '6px 14px', borderRadius: 8, background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
                          <div style={{ fontSize: 10, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1 }}>{label}</div>
                          <div style={{ fontWeight: 800, fontSize: 14, color, marginTop: 2 }}>{val}</div>
                        </div>
                      ))}
                      <button
                        onClick={() => window.print()}
                        style={{ padding: '8px 16px', background: '#0f2744', color: '#fff', border: 'none', borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
                        🖨 Print
                      </button>
                    </div>
                  </div>

                  {/* Products × Invoices grid (paper chart layout) */}
                  {grid.products.length > 0 && (grid.columns?.length > 0 || invs.length > 0) ? (() => {
                    const grandBill = billColumns.reduce((s, c) => s + Number(c.bill_amount || 0), 0);
                    let cumulative = 0;
                    const billHdrStyle = {
                      ...fthStyle,
                      minWidth: 52,
                      maxWidth: 64,
                      textAlign: 'center',
                      padding: '8px 4px',
                      verticalAlign: 'bottom',
                    };
                    const billHdrText = {
                      writingMode: 'vertical-rl',
                      transform: 'rotate(180deg)',
                      margin: '0 auto',
                      fontFamily: 'monospace',
                      fontSize: 11,
                      fontWeight: 800,
                      letterSpacing: 0.3,
                      maxHeight: 72,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    };
                    return (
                    <div style={{ marginBottom: 20 }}>
                      <div style={{
                        textAlign: 'center',
                        marginBottom: 12,
                        padding: '14px 16px',
                        border: '2px solid var(--border)',
                        borderRadius: 10,
                        background: 'var(--bg-elevated)',
                      }}>
                        <div style={{ fontWeight: 800, fontSize: 16, letterSpacing: 0.4 }}>
                          Daily Sales, Revenue &amp; Expense Chart
                        </div>
                        <div style={{ fontWeight: 800, fontSize: 18, marginTop: 6, color: '#1e4d8c' }}>
                          {routeName || 'All Routes'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 6 }}>
                          Date: {fmtDateLong(dcrDate)}
                          {repName && <span> &nbsp;·&nbsp; Rep: {repName}</span>}
                        </div>
                      </div>
                      <div style={{ overflowX: 'auto', borderRadius: 10, border: '2px solid var(--border)' }}>
                        <table style={{ borderCollapse: 'collapse', width: 'max-content', minWidth: '100%', fontSize: 12 }}>
                          <thead>
                            <tr style={{ background: 'var(--bg-base)' }}>
                              <th style={{ ...fthStyle, minWidth: 36, textAlign: 'center' }}>S/No</th>
                              <th style={{ ...fthStyle, minWidth: 220, borderRight: '2px solid var(--border)' }}>Item Name</th>
                              {billColumns.map(col => (
                                <th key={col.id} style={billHdrStyle} title={`${col.invoice_number} — ${col.shop_name || ''}`}>
                                  <div style={billHdrText}>{col.invoice_number || '—'}</div>
                                </th>
                              ))}
                              <th style={{ ...fthStyle, textAlign: 'right', borderLeft: '2px solid var(--border)', background: 'var(--bg-base)', color: '#1e4d8c', minWidth: 72 }}>Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {grid.products.map((prod, ri) => {
                              let rowTotal = 0;
                              return (
                                <tr key={prod.id} style={{ background: ri % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                                  <td style={{ padding: '5px 8px', textAlign: 'center', color: 'var(--text-3)', fontSize: 11 }}>{ri + 1}</td>
                                  <td style={{ padding: '5px 10px', fontWeight: 600, borderRight: '2px solid var(--border)', whiteSpace: 'nowrap' }}>{prod.name}</td>
                                  {billColumns.map(col => {
                                    const qty = grid.cells[`${prod.id}__${col.id}`]?.qty || 0;
                                    rowTotal += qty;
                                    return (
                                      <td key={col.id} style={{
                                        textAlign: 'center', padding: '5px 6px',
                                        fontWeight: qty > 0 ? 700 : 400,
                                        color: qty > 0 ? 'var(--text-1)' : 'var(--text-4,#d1d5db)',
                                        borderRight: '1px solid var(--border-subtle,#e5e7eb)',
                                        fontFamily: 'monospace', fontSize: 11,
                                      }}>
                                        {qty > 0 ? qty : ''}
                                      </td>
                                    );
                                  })}
                                  <td style={{ textAlign: 'right', padding: '5px 10px', fontWeight: 800, borderLeft: '2px solid var(--border)', color: rowTotal > 0 ? '#1e4d8c' : 'var(--text-3)' }}>
                                    {rowTotal > 0 ? rowTotal : '—'}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                          <tfoot>
                            <tr style={{ background: 'var(--bg-elevated)', borderTop: '2px solid var(--border)' }}>
                              <td colSpan={2} style={{ padding: '8px 10px', fontWeight: 800, borderRight: '2px solid var(--border)' }}>Bill Amount</td>
                              {billColumns.map(col => (
                                <td key={`bill-${col.id}`} style={{ textAlign: 'center', padding: '8px 6px', fontWeight: 700, color: col.bill_amount > 0 ? '#b45309' : 'var(--text-3)', borderRight: '1px solid var(--border-subtle,#e5e7eb)', fontFamily: 'monospace', fontSize: 11 }}>
                                  {col.bill_amount > 0 ? fmtRs(col.bill_amount) : ''}
                                </td>
                              ))}
                              <td style={{ textAlign: 'right', padding: '8px 10px', fontWeight: 800, borderLeft: '2px solid var(--border)', color: '#b45309', fontFamily: 'monospace', fontSize: 11 }}>
                                {grandBill > 0 ? fmtRs(grandBill) : '—'}
                              </td>
                            </tr>
                            <tr style={{ background: 'var(--bg-base)', borderTop: '1px solid var(--border)' }}>
                              <td colSpan={2} style={{ padding: '8px 10px', fontWeight: 800, borderRight: '2px solid var(--border)' }}>Cumulative Value</td>
                              {billColumns.map(col => {
                                cumulative += Number(col.bill_amount || 0);
                                return (
                                  <td key={`cum-${col.id}`} style={{ textAlign: 'center', padding: '8px 6px', fontWeight: 700, color: cumulative > 0 ? '#1e4d8c' : 'var(--text-3)', borderRight: '1px solid var(--border-subtle,#e5e7eb)', fontFamily: 'monospace', fontSize: 11 }}>
                                    {cumulative > 0 ? fmtRs(cumulative) : ''}
                                  </td>
                                );
                              })}
                              <td style={{ textAlign: 'right', padding: '8px 10px', fontWeight: 800, borderLeft: '2px solid var(--border)', color: '#1e4d8c', fontFamily: 'monospace', fontSize: 11 }}>
                                {grandBill > 0 ? fmtRs(grandBill) : '—'}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                    );
                  })() : (
                    <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-3)', fontSize: 13 }}>No sales on this date.</div>
                  )}

                  {/* Receipts Cash + Summary side by side */}
                  {(() => {
                    const cashRcpts = rcpts.filter(r => Number(r.cash_amount) > 0);
                    const cashRcptTotal = cashRcpts.reduce((s, r) => s + Number(r.cash_amount), 0);
                    return (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 16, marginBottom: 20, alignItems: 'start' }}>
                    <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
                      <div style={{ background: 'var(--bg-base)', padding: '10px 14px', fontWeight: 700, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, borderBottom: '1px solid var(--border)', color: '#16a34a' }}>
                        Receipts Cash
                      </div>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: 'var(--bg-base)' }}>
                            <th style={fthStyle}>#</th>
                            <th style={fthStyle}>Receipt No.</th>
                            <th style={fthStyle}>Shop</th>
                            <th style={{ ...fthStyle, textAlign: 'right' }}>Cash Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {cashRcpts.length === 0
                            ? <tr><td colSpan={4} style={{ textAlign: 'center', padding: 12, color: 'var(--text-3)', fontSize: 12 }}>No cash receipts</td></tr>
                            : cashRcpts.map((r, idx) => (
                              <tr key={r.id} style={{ background: idx % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                                <td style={{ padding: '5px 8px', color: 'var(--text-3)' }}>{idx + 1}</td>
                                <td style={{ padding: '5px 10px', fontWeight: 600, fontFamily: 'monospace', fontSize: 11 }}>{r.receipt_number}</td>
                                <td style={{ padding: '5px 10px' }}>{r.shop_name}</td>
                                <td style={{ padding: '5px 10px', textAlign: 'right', fontWeight: 700, color: '#16a34a' }}>{fmtRs(r.cash_amount)}</td>
                              </tr>
                            ))}
                        </tbody>
                        <tfoot>
                          <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--bg-base)' }}>
                            <td colSpan={3} style={{ padding: '6px 10px', fontWeight: 700 }}>Total Cash Receipts</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800, color: '#16a34a' }}>{fmtRs(cashRcptTotal)}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Summary box */}
                    <div style={{ border: '2px solid #1e4d8c', borderRadius: 10, overflow: 'hidden', minWidth: 220 }}>
                      <div style={{ background: '#1e4d8c', padding: '10px 16px', fontWeight: 700, fontSize: 12, color: '#fff', textTransform: 'uppercase', letterSpacing: 1 }}>
                        Day Summary
                      </div>
                      {[
                        { label: 'Total Sale',   val: summary.totalSale,   color: '#1e4d8c' },
                        { label: 'Total Cash',   val: summary.totalCash,   color: '#16a34a' },
                        { label: 'Total Credit', val: summary.totalCredit, color: '#b45309' },
                        { label: 'Total Cheque', val: summary.totalCheque, color: '#7c3aed' },
                      ].map(({ label, val, color }, i) => (
                        <div key={label} style={{
                          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                          padding: '9px 16px', borderBottom: '1px solid var(--border)',
                          background: i % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)',
                        }}>
                          <span style={{ fontWeight: 600, fontSize: 12 }}>{label}</span>
                          <span style={{ fontWeight: 800, fontSize: 13, color }}>{fmtRs(val)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                    );
                  })()}

                  {/* Invoices */}
                  <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', marginBottom: 16 }}>
                    <div style={{ background: 'var(--bg-base)', padding: '10px 14px', fontWeight: 700, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, borderBottom: '1px solid var(--border)', color: '#1e4d8c' }}>
                      Invoices
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-base)' }}>
                          {['#', 'Invoice No.', 'Shop', 'Total', 'Paid', 'Balance', 'Payment', 'Status'].map(h => (
                            <th key={h} style={{ ...fthStyle, textAlign: ['Total','Paid','Balance'].includes(h) ? 'right' : 'left' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {invs.length === 0
                          ? <tr><td colSpan={8} style={{ textAlign: 'center', padding: 12, color: 'var(--text-3)' }}>No invoices</td></tr>
                          : invs.map((inv, i) => (
                            <tr key={inv.id} style={{ background: i % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                              <td style={{ padding: '5px 8px', color: 'var(--text-3)' }}>{i + 1}</td>
                              <td style={{ padding: '5px 10px', fontFamily: 'monospace', fontSize: 11, fontWeight: 600 }}>{inv.invoice_number}</td>
                              <td style={{ padding: '5px 10px', fontWeight: 600 }}>{inv.shop_name}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', fontWeight: 700 }}>{fmtRs(inv.total_amount)}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', color: '#16a34a' }}>{fmtRs(inv.amount_paid)}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', color: Number(inv.balance_due) > 0 ? '#dc2626' : 'var(--text-3)' }}>{fmtRs(inv.balance_due)}</td>
                              <td style={{ padding: '5px 10px', color: 'var(--text-2)', textTransform: 'capitalize' }}>{inv.payment_type}</td>
                              <td style={{ padding: '5px 10px' }}>
                                <span style={{ padding: '2px 8px', borderRadius: 10, fontSize: 10, fontWeight: 700, background: inv.status === 'paid' ? '#d1fae5' : inv.status === 'open' ? '#fee2e2' : '#fef3c7', color: inv.status === 'paid' ? '#065f46' : inv.status === 'open' ? '#991b1b' : '#92400e' }}>
                                  {inv.status}
                                </span>
                              </td>
                            </tr>
                          ))
                        }
                      </tbody>
                      {invs.length > 0 && (
                        <tfoot>
                          <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--bg-base)' }}>
                            <td colSpan={3} style={{ padding: '6px 10px', fontWeight: 700 }}>Total</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800 }}>{fmtRs(invs.reduce((s, i) => s + Number(i.total_amount), 0))}</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800, color: '#16a34a' }}>{fmtRs(invs.reduce((s, i) => s + Number(i.amount_paid), 0))}</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800, color: '#dc2626' }}>{fmtRs(invs.reduce((s, i) => s + Number(i.balance_due), 0))}</td>
                            <td colSpan={2} />
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>

                  {/* Receipts */}
                  {rcpts.length > 0 && (
                    <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', marginBottom: 16 }}>
                      <div style={{ background: 'var(--bg-base)', padding: '10px 14px', fontWeight: 700, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, borderBottom: '1px solid var(--border)', color: '#059669' }}>
                        Receipts
                      </div>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: 'var(--bg-base)' }}>
                            {['#', 'Receipt #', 'Shop', 'Cash', 'Cheque', 'Return', 'Total Applied', 'Adjustment'].map(h => (
                              <th key={h} style={{ ...fthStyle, textAlign: ['Cash','Cheque','Return','Total Applied','Adjustment'].includes(h) ? 'right' : 'left' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rcpts.map((r, i) => (
                            <tr key={r.id} style={{ background: i % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                              <td style={{ padding: '5px 8px', color: 'var(--text-3)' }}>{i + 1}</td>
                              <td style={{ padding: '5px 10px', fontFamily: 'monospace', fontSize: 11, fontWeight: 600 }}>{r.receipt_number}</td>
                              <td style={{ padding: '5px 10px', fontWeight: 600 }}>{r.shop_name}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', color: '#16a34a', fontWeight: 700 }}>{Number(r.cash_amount) > 0 ? fmtRs(r.cash_amount) : '—'}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', color: '#7c3aed', fontWeight: 700 }}>{Number(r.cheque_amount) > 0 ? fmtRs(r.cheque_amount) : '—'}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', color: '#b45309' }}>{Number(r.return_amount) > 0 ? fmtRs(r.return_amount) : '—'}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', fontWeight: 700 }}>{fmtRs(r.total_applied)}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', color: 'var(--text-2)' }}>{Number(r.adjustment_total) !== 0 ? fmtRs(r.adjustment_total) : '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--bg-base)' }}>
                            <td colSpan={3} style={{ padding: '6px 10px', fontWeight: 700 }}>Total</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800, color: '#16a34a' }}>{fmtRs(rcpts.reduce((s, r) => s + Number(r.cash_amount), 0))}</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800, color: '#7c3aed' }}>{fmtRs(rcpts.reduce((s, r) => s + Number(r.cheque_amount), 0))}</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800, color: '#b45309' }}>{fmtRs(rcpts.reduce((s, r) => s + Number(r.return_amount), 0))}</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800 }}>{fmtRs(rcpts.reduce((s, r) => s + Number(r.total_applied), 0))}</td>
                            <td />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}

                  {/* Sales Cheques (invoice-linked) */}
                  {chqs.length > 0 && (
                    <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', marginBottom: 16 }}>
                      <div style={{ background: 'var(--bg-base)', padding: '10px 14px', fontWeight: 700, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, borderBottom: '1px solid var(--border)', color: '#7c3aed' }}>
                        Sales Cheques Collection
                      </div>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: 'var(--bg-base)' }}>
                            {['#', 'Bill No.', 'Shop', 'Chq Date', 'Chq No.', 'Bank', 'Amount'].map(h => (
                              <th key={h} style={{ ...fthStyle, textAlign: h === 'Amount' ? 'right' : 'left' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {chqs.map((c, i) => (
                            <tr key={i} style={{ background: i % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                              <td style={{ padding: '5px 8px', color: 'var(--text-3)' }}>{i + 1}</td>
                              <td style={{ padding: '5px 10px', fontFamily: 'monospace', fontSize: 11, fontWeight: 600 }}>{c.invoice_number}</td>
                              <td style={{ padding: '5px 10px' }}>{c.shop_name}</td>
                              <td style={{ padding: '5px 10px' }}>{c.cheque_date ? String(c.cheque_date).slice(0, 10) : '—'}</td>
                              <td style={{ padding: '5px 10px', fontFamily: 'monospace' }}>{c.cheque_number}</td>
                              <td style={{ padding: '5px 10px' }}>{c.bank}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', fontWeight: 700, color: '#7c3aed' }}>{fmtRs(c.face_amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--bg-base)' }}>
                            <td colSpan={6} style={{ padding: '6px 10px', fontWeight: 700 }}>Total Sales Cheques</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800, color: '#7c3aed' }}>{fmtRs(chqs.reduce((s, c) => s + Number(c.face_amount), 0))}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}

                  {/* Receipts Cheques (receipt-linked) */}
                  {rchqs.length > 0 && (
                    <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', marginBottom: 16 }}>
                      <div style={{ background: 'var(--bg-base)', padding: '10px 14px', fontWeight: 700, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, borderBottom: '1px solid var(--border)', color: '#6d28d9' }}>
                        Receipts Cheques Collection
                      </div>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: 'var(--bg-base)' }}>
                            {['#', 'Receipt No.', 'Shop', 'Chq Date', 'Chq No.', 'Bank', 'Amount'].map(h => (
                              <th key={h} style={{ ...fthStyle, textAlign: h === 'Amount' ? 'right' : 'left' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rchqs.map((c, i) => (
                            <tr key={i} style={{ background: i % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                              <td style={{ padding: '5px 8px', color: 'var(--text-3)' }}>{i + 1}</td>
                              <td style={{ padding: '5px 10px', fontFamily: 'monospace', fontSize: 11, fontWeight: 600 }}>{c.receipt_number || c.invoice_number}</td>
                              <td style={{ padding: '5px 10px' }}>{c.shop_name}</td>
                              <td style={{ padding: '5px 10px' }}>{c.cheque_date ? String(c.cheque_date).slice(0, 10) : '—'}</td>
                              <td style={{ padding: '5px 10px', fontFamily: 'monospace' }}>{c.cheque_number}</td>
                              <td style={{ padding: '5px 10px' }}>{c.bank}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', fontWeight: 700, color: '#6d28d9' }}>{fmtRs(c.face_amount)}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--bg-base)' }}>
                            <td colSpan={6} style={{ padding: '6px 10px', fontWeight: 700 }}>Total Receipts Cheques</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800, color: '#6d28d9' }}>{fmtRs(rchqs.reduce((s, c) => s + Number(c.face_amount), 0))}</td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}

                  {/* Returns */}
                  {rets.length > 0 && (
                    <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden', marginBottom: 16 }}>
                      <div style={{ background: 'var(--bg-base)', padding: '10px 14px', fontWeight: 700, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, borderBottom: '1px solid var(--border)', color: '#dc2626' }}>
                        Returns
                      </div>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: 'var(--bg-base)' }}>
                            {['#', 'Shop', 'Product', 'Qty', 'Value (Rs)', 'Reason'].map(h => (
                              <th key={h} style={{ ...fthStyle, textAlign: h === 'Value (Rs)' ? 'right' : 'left' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {rets.map((r, i) => (
                            <tr key={i} style={{ background: i % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                              <td style={{ padding: '5px 8px', color: 'var(--text-3)' }}>{i + 1}</td>
                              <td style={{ padding: '5px 10px' }}>{r.shop_name || '—'}</td>
                              <td style={{ padding: '5px 10px', fontWeight: 600 }}>{r.product_name}</td>
                              <td style={{ padding: '5px 10px', fontWeight: 700, color: '#dc2626' }}>{r.qty}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', fontWeight: 700 }}>{Number(r.value) > 0 ? fmtRs(r.value) : '—'}</td>
                              <td style={{ padding: '5px 10px', color: 'var(--text-3)', fontSize: 11 }}>{r.reason || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                        <tfoot>
                          <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--bg-base)' }}>
                            <td colSpan={3} style={{ padding: '6px 10px', fontWeight: 700 }}>Total</td>
                            <td style={{ padding: '6px 10px', fontWeight: 800, color: '#dc2626' }}>{rets.reduce((s, r) => s + Number(r.qty), 0)}</td>
                            <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 800 }}>{fmtRs(rets.reduce((s, r) => s + Number(r.value), 0))}</td>
                            <td />
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  )}
                  </div>{/* end dcr-screen-only */}
                </>
              );
            })()}
            {fieldSubTab === 'dcr' && !dcrData && !loading && (
              <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-3)', fontSize: 13 }}>
                Select a date and click <strong>Load Report</strong> to view the Daily Call Report.
              </div>
            )}

            {/* ── Monthly Invoices ── */}
            {fieldSubTab === 'monthly' && monthlyInvData && (() => {
              const fmtRs = n => 'Rs ' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
              const totals = {
                bill:    monthlyInvData.reduce((s, r) => s + Number(r.bill_amount || 0), 0),
                received:monthlyInvData.reduce((s, r) => s + Number(r.received || 0), 0),
                returns: monthlyInvData.reduce((s, r) => s + Number(r.return_value || 0), 0),
                balance: monthlyInvData.reduce((s, r) => s + Number(r.balance_due || 0), 0),
              };
              return (
                <>
                  {/* KPI row */}
                  <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
                    {[
                      { label: 'Invoices',     val: monthlyInvData.length,       isMoney: false, color: '#1e4d8c' },
                      { label: 'Total Billed', val: totals.bill,                 isMoney: true,  color: '#1e4d8c' },
                      { label: 'Received',     val: totals.received,             isMoney: true,  color: '#16a34a' },
                      { label: 'Returns',      val: totals.returns,              isMoney: true,  color: '#b45309' },
                      { label: 'Balance Due',  val: totals.balance,              isMoney: true,  color: '#dc2626' },
                    ].map(({ label, val, isMoney, color }) => (
                      <div key={label} style={{ background: 'var(--bg-base)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 18px', minWidth: 140 }}>
                        <div style={{ fontSize: 10, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1 }}>{label}</div>
                        <div style={{ fontWeight: 800, fontSize: 17, color, marginTop: 3 }}>
                          {isMoney ? fmtRs(val) : val}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 10 }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr style={{ background: 'var(--bg-base)' }}>
                          {['Invoice No.', 'Shop', 'Date', 'Bill Amount', 'Status', 'Received', 'Return Value', 'Balance Due'].map(h => (
                            <th key={h} style={{ ...fthStyle, textAlign: ['Bill Amount','Received','Return Value','Balance Due'].includes(h) ? 'right' : 'left' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {monthlyInvData.length === 0
                          ? <tr><td colSpan={8} style={{ textAlign: 'center', padding: 20, color: 'var(--text-3)' }}>No invoices in this period.</td></tr>
                          : monthlyInvData.map((r, i) => (
                            <tr key={i} style={{ background: i % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                              <td style={{ padding: '6px 10px', fontFamily: 'monospace', fontSize: 11, fontWeight: 600 }}>{r.invoice_number}</td>
                              <td style={{ padding: '6px 10px', fontWeight: 600 }}>{financeOutletName(r)}</td>
                              <td style={{ padding: '6px 10px', fontSize: 11, color: 'var(--text-3)' }}>{String(r.invoice_date).slice(0, 10)}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 600 }}>{fmtRs(r.bill_amount)}</td>
                              <td style={{ padding: '6px 10px' }}>
                                <span className={`badge ${r.status === 'paid' ? 'badge-success' : r.status === 'open' ? 'badge-warning' : 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span>
                              </td>
                              <td style={{ padding: '6px 10px', textAlign: 'right', color: '#16a34a', fontWeight: 600 }}>{fmtRs(r.received)}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'right', color: Number(r.return_value) > 0 ? '#b45309' : 'var(--text-3)' }}>{fmtRs(r.return_value)}</td>
                              <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 700, color: Number(r.balance_due) > 0 ? '#dc2626' : '#16a34a' }}>{fmtRs(r.balance_due)}</td>
                            </tr>
                          ))}
                      </tbody>
                      <tfoot>
                        <tr style={{ background: 'var(--bg-base)', borderTop: '2px solid var(--border)' }}>
                          <td colSpan={3} style={{ padding: '7px 10px', fontWeight: 700 }}>Totals</td>
                          <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800 }}>{fmtRs(totals.bill)}</td>
                          <td />
                          <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: '#16a34a' }}>{fmtRs(totals.received)}</td>
                          <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: '#b45309' }}>{fmtRs(totals.returns)}</td>
                          <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 800, color: '#dc2626' }}>{fmtRs(totals.balance)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </>
              );
            })()}
            {fieldSubTab === 'monthly' && !monthlyInvData && !loading && (
              <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-3)', fontSize: 13 }}>
                Select a date range and click <strong>Load Report</strong> to view the Monthly Invoice List.
              </div>
            )}

            {/* ── Debtor Wise ── */}
            {fieldSubTab === 'debtor' && debtorWiseData && (() => {
              const fmtRs = n => 'Rs ' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
              const grandTotal = debtorWiseData.reduce((s, c) => s + c.total_outstanding, 0);
              const overdueTotal = debtorWiseData.filter(c => c.overdue_count > 0).reduce((s, c) => {
                return s + c.invoices.filter(i => i.is_overdue).reduce((s2, i) => s2 + i.balance_due, 0);
              }, 0);
              return (
                <>
                  {/* KPI */}
                  <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
                    {[
                      { label: 'Shops with AR',      val: debtorWiseData.length,                                                               isMoney: false, color: '#1e4d8c' },
                      { label: 'Total Outstanding', val: grandTotal,                                                                          isMoney: true,  color: '#b45309' },
                      { label: 'Overdue Amount',    val: overdueTotal,                                                                        isMoney: true,  color: '#dc2626' },
                      { label: 'Overdue Shops',      val: debtorWiseData.filter(c => c.overdue_count > 0).length,                              isMoney: false, color: '#dc2626' },
                    ].map(({ label, val, isMoney, color }) => (
                      <div key={label} style={{ background: 'var(--bg-base)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 18px', minWidth: 150 }}>
                        <div style={{ fontSize: 10, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1 }}>{label}</div>
                        <div style={{ fontWeight: 800, fontSize: 17, color, marginTop: 3 }}>{isMoney ? fmtRs(val) : val}</div>
                      </div>
                    ))}
                  </div>

                  {debtorWiseData.map(cust => (
                    <div key={cust.shop_id} style={{
                      border: cust.overdue_count > 0 ? '1.5px solid #fca5a5' : '1px solid var(--border)',
                      borderRadius: 10, marginBottom: 12, overflow: 'hidden',
                      background: cust.overdue_count > 0 ? 'var(--danger-bg,#fef2f2)' : 'var(--bg-elevated)',
                    }}>
                      <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        padding: '10px 16px', borderBottom: '1px solid var(--border)',
                        background: cust.overdue_count > 0 ? '#fef2f2' : 'var(--bg-base)',
                      }}>
                        <div>
                          <span style={{ fontWeight: 800, fontSize: 14 }}>{cust.shop_name}</span>
                          {cust.overdue_count > 0 && (
                            <span className="badge badge-danger" style={{ marginLeft: 8 }}>{cust.overdue_count} Overdue</span>
                          )}
                        </div>
                        <div style={{ fontWeight: 800, fontSize: 15, color: cust.overdue_count > 0 ? '#dc2626' : '#b45309' }}>
                          {fmtRs(cust.total_outstanding)}
                        </div>
                      </div>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: 'var(--bg-base)' }}>
                            {['Invoice No.', 'Inv. Date', 'Due Date', 'Total', 'Paid', 'Balance', 'Days Overdue'].map(h => (
                              <th key={h} style={{ ...fthStyle, textAlign: ['Total','Paid','Balance','Days Overdue'].includes(h) ? 'right' : 'left' }}>{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {cust.invoices.map((inv, i) => (
                            <tr key={inv.invoice_number} style={{
                              background: inv.is_overdue ? '#fff1f2' : i % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)',
                            }}>
                              <td style={{ padding: '5px 10px', fontFamily: 'monospace', fontSize: 11, fontWeight: 600 }}>{inv.invoice_number}</td>
                              <td style={{ padding: '5px 10px', fontSize: 11, color: 'var(--text-3)' }}>{inv.invoice_date}</td>
                              <td style={{ padding: '5px 10px', fontSize: 11, color: inv.is_overdue ? '#dc2626' : 'var(--text-3)' }}>{inv.due_date || '—'}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right' }}>{fmtRs(inv.total_amount)}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', color: '#16a34a' }}>{fmtRs(inv.amount_paid)}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', fontWeight: 700, color: '#dc2626' }}>{fmtRs(inv.balance_due)}</td>
                              <td style={{ padding: '5px 10px', textAlign: 'right', fontWeight: inv.days_overdue > 0 ? 700 : 400, color: inv.days_overdue > 30 ? '#dc2626' : inv.days_overdue > 0 ? '#b45309' : 'var(--text-3)' }}>
                                {inv.days_overdue > 0 ? `${inv.days_overdue}d` : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </>
              );
            })()}
            {fieldSubTab === 'debtor' && !debtorWiseData && !loading && (
              <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-3)', fontSize: 13 }}>
                Click <strong>Load Report</strong> to view outstanding debtors.
              </div>
            )}

          </div>
        </div>
      )}

      {/* ── Rep Wise Tab ── */}
      {tab === 'repwise' && can.repwise && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {/* Header */}
          <div style={{ background: 'linear-gradient(90deg, #0f2744 0%, #1e4d8c 100%)', padding: '18px 24px 16px' }}>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: 2, marginBottom: 4 }}>{branding.legalName}</div>
            <h3 style={{ margin: 0, color: '#fff', fontWeight: 800, fontSize: 17 }}>Rep Wise Report</h3>
            <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 2 }}>
              Drill down by Rep → Route → Shop · Credit, Aging &amp; Debtor breakdown
            </div>
          </div>

          <div style={{ padding: '20px 24px 28px' }}>

            {/* ── Cascading Filters ── */}
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', background: 'var(--bg-base)', border: '1px solid var(--border)', borderRadius: 10, padding: '14px 16px', marginBottom: 20 }}>

              <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
                <label className="form-label">Rep</label>
                <select className="form-select" value={rwRepId} onChange={e => setRwRepId(e.target.value)}>
                  <option value="">All Reps</option>
                  {salespersons.map(sp => (
                    <option key={sp.id} value={sp.id}>{sp.full_name} ({(sp.kind || '').replace('_', ' ')})</option>
                  ))}
                </select>
              </div>

              <div style={{ fontSize: 18, color: 'var(--text-3)', paddingBottom: 4, alignSelf: 'flex-end' }}>›</div>

              <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
                <label className="form-label">Route</label>
                <select className="form-select" value={rwRouteId} onChange={e => setRwRouteId(e.target.value)} disabled={!rwRepId}>
                  <option value="">All Routes</option>
                  {rwRoutes.map(r => (
                    <option key={r.id} value={r.id}>{r.name}{r.region ? ` — ${r.region}` : ''}</option>
                  ))}
                </select>
              </div>

              <div style={{ fontSize: 18, color: 'var(--text-3)', paddingBottom: 4, alignSelf: 'flex-end' }}>›</div>

              <div className="form-group" style={{ marginBottom: 0, minWidth: 200 }}>
                <label className="form-label">Shop</label>
                <select className="form-select" value={rwShopId} onChange={e => setRwShopId(e.target.value)} disabled={!rwRouteId}>
                  <option value="">All Shops</option>
                  {rwShops.map(s => (
                    <option key={s.id} value={s.id}>#{s.shop_number} {s.name}</option>
                  ))}
                </select>
              </div>

              <button className="btn btn-primary" disabled={rwLoading} onClick={loadRepWise} style={{ alignSelf: 'flex-end' }}>
                {rwLoading ? 'Loading…' : 'Load Report'}
              </button>
            </div>

            {/* Scope breadcrumb */}
            {(rwRepId || rwRouteId || rwShopId) && (
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 16, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 600, color: 'var(--text-2)' }}>Scope:</span>
                {rwRepId
                  ? <span style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '2px 10px', fontSize: 12 }}>
                      {salespersons.find(s => String(s.id) === String(rwRepId))?.full_name || 'Rep'}
                    </span>
                  : <span style={{ color: 'var(--text-3)' }}>All Reps</span>}
                {rwRouteId && <>
                  <span>›</span>
                  <span style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '2px 10px', fontSize: 12 }}>
                    {rwRoutes.find(r => String(r.id) === String(rwRouteId))?.name || 'Route'}
                  </span>
                </>}
                {rwShopId && <>
                  <span>›</span>
                  <span style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '2px 10px', fontSize: 12 }}>
                    {rwShops.find(s => String(s.id) === String(rwShopId))?.name || 'Shop'}
                  </span>
                </>}
              </div>
            )}

            {rwErr && <div className="alert alert-error" style={{ marginBottom: 16 }}>{rwErr}</div>}

            {/* ── Summary KPIs ── */}
            {rwCreditData && (() => {
              const totalOut    = rwCreditData.customers.reduce((s, c) => s + Number(c.outstanding || 0), 0);
              const totalPdc    = rwCreditData.customers.reduce((s, c) => s + Number(c.pending_pdc || 0), 0);
              const overdueAmt  = rwCreditData.customers.reduce((s, c) => s + Number(c.overdue_amount || 0), 0);
              const overdueCount= rwCreditData.customers.filter(c => c.is_overdue).length;
              const fmtRs = n => 'Rs ' + Number(n||0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
              return (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 24 }}>
                  {[
                    { label: 'Customers',      val: rwCreditData.customers.length, color: '#1e4d8c', mono: false },
                    { label: 'Total Outstanding', val: fmtRs(totalOut),   color: '#b45309', mono: true },
                    { label: 'Overdue Amount',    val: fmtRs(overdueAmt), color: '#dc2626', mono: true },
                    { label: 'Overdue Customers', val: overdueCount,      color: overdueCount > 0 ? '#dc2626' : 'var(--text-1)', mono: false },
                    { label: 'Pending PDC',       val: fmtRs(totalPdc),  color: '#7c3aed', mono: true },
                  ].map(({ label, val, color }) => (
                    <div key={label} style={{ background: 'var(--bg-base)', border: '1px solid var(--border)', borderRadius: 10, padding: '12px 16px' }}>
                      <div style={{ fontSize: 10, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 }}>{label}</div>
                      <div style={{ fontWeight: 800, fontSize: 16, color }}>{val}</div>
                    </div>
                  ))}
                </div>
              );
            })()}

            {/* ── Section selector + Print ── */}
            {rwCreditData && (() => {
              const rwSections = [
                { id: 'credit', label: 'Credit & PDC' },
                { id: 'aging',  label: 'Open Invoice Aging' },
                { id: 'debtor', label: 'Debtor Breakdown' },
              ];
              const rwScopeParts = [];
              if (rwRepId) rwScopeParts.push(salespersons.find(s => String(s.id) === String(rwRepId))?.full_name || 'Rep');
              else rwScopeParts.push('All Reps');
              if (rwRouteId) rwScopeParts.push(rwRoutes.find(r => String(r.id) === String(rwRouteId))?.name || 'Route');
              if (rwShopId) rwScopeParts.push(rwShops.find(s => String(s.id) === String(rwShopId))?.name || 'Shop');
              const rwScopeText = rwScopeParts.join(' › ');
              const rwAgingRepLabel = rwRepId
                ? (salespersons.find(s => String(s.id) === String(rwRepId))?.full_name || 'Rep')
                : 'All Reps';
              const rwAgingRouteLabel = rwRouteId
                ? (rwRoutes.find(r => String(r.id) === String(rwRouteId))?.name || 'Route')
                : 'All Routes';
              const rwFmtRs = n => 'Rs ' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
              const rwSectionLabel = rwSections.find(s => s.id === rwSubTab)?.label || '';
              const rwPrintedAt = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
              const rwCanPrint = (rwSubTab === 'credit' && rwCreditData)
                || (rwSubTab === 'aging' && rwAgingData)
                || (rwSubTab === 'debtor' && rwDebtorData);

              return (
                <>
                  <style>{`
                    @media print {
                      body * { visibility: hidden; }
                      .rw-print-doc, .rw-print-doc * { visibility: visible; }
                      .rw-print-doc {
                        display: block !important;
                        position: absolute;
                        left: 0;
                        top: 0;
                        width: 100%;
                      }
                      body { margin: 0; background: #fff; }
                      @page { size: A4 landscape; margin: 8mm 10mm; }
                    }
                    .rw-print-doc { display: none; font-family: Arial, Helvetica, sans-serif; font-size: 10px; color: #1e293b; }
                    .rw-ph { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
                    .rw-ph-left h1 { margin: 0; font-size: 15px; font-weight: 900; color: #0f2744; }
                    .rw-ph-left p  { margin: 2px 0 0; font-size: 10px; color: #64748b; }
                    .rw-ph-meta    { text-align: right; font-size: 10px; color: #64748b; }
                    .rw-ph-meta strong { display: block; font-size: 11px; color: #0f2744; margin-top: 2px; }
                    .rw-divider    { border: none; border-top: 3px solid #0f2744; margin: 6px 0 10px; }
                    .rw-sec-title  { font-size: 8px; font-weight: 800; letter-spacing: 1.5px; text-transform: uppercase; color: #0f2744; border-bottom: 1.5px solid #0f2744; padding-bottom: 3px; margin: 10px 0 5px; }
                    .rw-t { width: 100%; border-collapse: collapse; font-size: 9.5px; }
                    .rw-t th { background: #0f2744; color: rgba(255,255,255,0.9); padding: 5px 6px; font-size: 8px; font-weight: 700; letter-spacing: 0.5px; text-transform: uppercase; border: none; text-align: left; white-space: nowrap; }
                    .rw-t th.r { text-align: right; }
                    .rw-t td { padding: 4px 6px; border-bottom: 1px solid #f1f5f9; color: #334155; white-space: nowrap; }
                    .rw-t td.r { text-align: right; }
                    .rw-t td.bold { font-weight: 700; color: #0f172a; }
                    .rw-t tr:nth-child(even) td { background: #f8fafc; }
                    .rw-debtor-box { border: 1px solid #cbd5e1; border-radius: 4px; margin-bottom: 8px; overflow: hidden; page-break-inside: avoid; }
                    .rw-debtor-head { display: flex; justify-content: space-between; padding: 6px 10px; background: #f1f5f9; font-weight: 800; font-size: 11px; border-bottom: 1px solid #cbd5e1; }
                    .rw-footer { margin-top: 12px; padding-top: 6px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; font-size: 8px; color: #94a3b8; }
                    .rw-aging-meta { display: flex; gap: 24px; flex-wrap: wrap; margin-bottom: 8px; font-size: 10px; color: #334155; }
                    .rw-aging-meta strong { color: #0f2744; }
                  `}</style>

                  <div className="rw-print-doc">
                    <div className="rw-ph">
                      <div className="rw-ph-left">
                        <h1>Rep Wise Report — {rwSectionLabel}</h1>
                        {branding.shortName}
                      </div>
                      <div className="rw-ph-meta">
                        <span>Scope</span>
                        <strong>{rwScopeText}</strong>
                        <span style={{ marginTop: 6, display: 'block' }}>Printed: {rwPrintedAt}</span>
                      </div>
                    </div>
                    <hr className="rw-divider" />

                    {rwSubTab === 'credit' && rwCreditData && (
                      <>
                        <div className="rw-sec-title">Credit &amp; PDC · Grace days: {rwCreditData.grace_days}</div>
                        <table className="rw-t">
                          <thead>
                            <tr>
                              <th>Customer</th>
                              <th className="r">Credit Limit</th>
                              <th className="r">Outstanding</th>
                              <th className="r">PDC Pending</th>
                              <th className="r">Available</th>
                              <th className="r">Overdue</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rwCreditData.customers.length === 0
                              ? <tr><td colSpan={6} style={{ textAlign: 'center', color: '#94a3b8' }}>No customers</td></tr>
                              : rwCreditData.customers.map(c => (
                                <tr key={c.customer_id}>
                                  <td className="bold">{c.customer_name}</td>
                                  <td className="r">{rwFmtRs(c.credit_limit)}</td>
                                  <td className="r">{rwFmtRs(c.outstanding)}</td>
                                  <td className="r">{rwFmtRs(c.pending_pdc)}</td>
                                  <td className="r">{rwFmtRs(c.available_credit)}</td>
                                  <td className="r">{c.is_overdue ? rwFmtRs(c.overdue_amount) : 'Clear'}</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                        {rwCreditData.pending_pdcs.length > 0 && (
                          <>
                            <div className="rw-sec-title">Pending PDCs ({rwCreditData.pending_pdcs.length})</div>
                            <table className="rw-t">
                              <thead>
                                <tr><th>Shop</th><th>Cheque #</th><th>Bank</th><th className="r">Amount</th><th>Cheque Date</th></tr>
                              </thead>
                              <tbody>
                                {rwCreditData.pending_pdcs.map(p => (
                                  <tr key={p.id}>
                                    <td className="bold">{financeOutletName(p)}</td>
                                    <td>{p.cheque_number}</td>
                                    <td>{p.bank}</td>
                                    <td className="r">{rwFmtRs(p.face_amount)}</td>
                                    <td>{p.cheque_date ? String(p.cheque_date).slice(0, 10) : '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </>
                        )}
                      </>
                    )}

                    {rwSubTab === 'aging' && rwAgingData && (
                      <>
                        <div className="rw-sec-title">Open Invoice Aging · {rwAgingData.length} invoice{rwAgingData.length !== 1 ? 's' : ''}</div>
                        <div className="rw-aging-meta">
                          <span><strong>Rep:</strong> {rwAgingRepLabel}</span>
                          <span><strong>Route:</strong> {rwAgingRouteLabel}</span>
                        </div>
                        <table className="rw-t">
                          <thead>
                            <tr>
                              <th>Shop</th><th>Invoice</th>
                              <th className="r">Inv Date</th><th className="r">Due Date</th><th className="r">Age</th><th className="r">Balance Due</th>
                            </tr>
                          </thead>
                          <tbody>
                            {rwAgingData.length === 0
                              ? <tr><td colSpan={6} style={{ textAlign: 'center', color: '#94a3b8' }}>No open invoices</td></tr>
                              : rwAgingData.map((r, i) => (
                                <tr key={i}>
                                  <td className="bold">{r.shop_name}</td>
                                  <td>{r.invoice_number}</td>
                                  <td className="r">{r.invoice_date}</td>
                                  <td className="r">{r.due_date || '—'}</td>
                                  <td className="r">{Number(r.days_old || 0)}d</td>
                                  <td className="r">{rwFmtRs(r.balance_due)}</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </>
                    )}

                    {rwSubTab === 'debtor' && rwDebtorData && (
                      <>
                        <div className="rw-sec-title">Debtor Breakdown · {rwDebtorData.length} shop{rwDebtorData.length !== 1 ? 's' : ''} with AR</div>
                        {rwDebtorData.length === 0
                          ? <div style={{ textAlign: 'center', color: '#94a3b8', padding: 16 }}>No outstanding debtors for this selection.</div>
                          : rwDebtorData.map(cust => (
                            <div key={cust.shop_id} className="rw-debtor-box">
                              <div className="rw-debtor-head">
                                <span>{cust.shop_name}{cust.overdue_count > 0 ? ` (${cust.overdue_count} Overdue)` : ''}</span>
                                <span>{rwFmtRs(cust.total_outstanding)}</span>
                              </div>
                              <table className="rw-t">
                                <thead>
                                  <tr>
                                    <th>Invoice No.</th><th>Inv. Date</th><th>Due Date</th>
                                    <th className="r">Total</th><th className="r">Paid</th><th className="r">Balance</th><th className="r">Days Overdue</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {cust.invoices.map(inv => (
                                    <tr key={inv.invoice_number}>
                                      <td>{inv.invoice_number}</td>
                                      <td>{inv.invoice_date}</td>
                                      <td>{inv.due_date || '—'}</td>
                                      <td className="r">{rwFmtRs(inv.total_amount)}</td>
                                      <td className="r">{rwFmtRs(inv.amount_paid)}</td>
                                      <td className="r">{rwFmtRs(inv.balance_due)}</td>
                                      <td className="r">{inv.days_overdue > 0 ? `${inv.days_overdue}d` : '—'}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          ))}
                      </>
                    )}

                    <div className="rw-footer">
                      <span>{branding.shortName} · Rep Wise Report</span>
                      <span>Computer-generated document</span>
                    </div>
                  </div>

                  <div className="rw-screen-only" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {rwSections.map(s => (
                        <button key={s.id} type="button" onClick={() => setRwSubTab(s.id)}
                          style={{
                            padding: '8px 16px', borderRadius: 8, border: '1px solid var(--border)', cursor: 'pointer',
                            fontSize: 13, fontWeight: 600,
                            background: rwSubTab === s.id ? '#1e4d8c' : 'var(--bg-elevated)',
                            color: rwSubTab === s.id ? '#fff' : 'var(--text-2)',
                          }}>
                          {s.label}
                        </button>
                      ))}
                    </div>
                    <button type="button" disabled={!rwCanPrint}
                      onClick={() => window.print()}
                      style={{ padding: '8px 16px', background: '#0f2744', color: '#fff', border: 'none', borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: rwCanPrint ? 'pointer' : 'not-allowed', opacity: rwCanPrint ? 1 : 0.5 }}>
                      Print
                    </button>
                  </div>
                </>
              );
            })()}

            {/* ── Panel 1: Credit & PDC ── */}
            {rwSubTab === 'credit' && rwCreditData && (
              <div className="rw-screen-only" style={{ marginBottom: 24 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                  <div style={{ width: 4, height: 18, background: '#1e4d8c', borderRadius: 2 }} />
                  <span style={{ fontWeight: 700, fontSize: 14, textTransform: 'uppercase', letterSpacing: 0.5 }}>Credit &amp; PDC</span>
                  <span style={{ fontSize: 12, color: 'var(--text-3)' }}>Grace days: {rwCreditData.grace_days}</span>
                </div>
                <PagedRows rows={rwCreditData.customers} pgKey="rwCredit" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                  {(slice) => (
                    <>
                      <thead>
                        <tr>
                          <th>Customer</th>
                          <th style={{ textAlign: 'right' }}>Credit Limit</th>
                          <th style={{ textAlign: 'right' }}>Outstanding</th>
                          <th style={{ textAlign: 'right' }}>PDC Pending</th>
                          <th style={{ textAlign: 'right' }}>Available</th>
                          <th style={{ textAlign: 'right' }}>Overdue</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slice.length === 0
                          ? <tr><td colSpan={6} className="table-empty">No customers</td></tr>
                          : slice.map(c => (
                            <tr key={c.customer_id} style={c.is_overdue ? { background: 'var(--danger-bg)' } : {}}>
                              <td className="text-strong">{c.customer_name}</td>
                              <td style={{ textAlign: 'right' }}>Rs {Number(c.credit_limit).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                              <td style={{ textAlign: 'right', fontWeight: 600, color: Number(c.outstanding) > 0 ? '#b45309' : undefined }}>
                                Rs {Number(c.outstanding).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                              </td>
                              <td style={{ textAlign: 'right', color: Number(c.pending_pdc) > 0 ? '#7c3aed' : undefined }}>
                                Rs {Number(c.pending_pdc).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                              </td>
                              <td style={{ textAlign: 'right', fontWeight: 600, color: Number(c.available_credit) < 0 ? '#dc2626' : '#16a34a' }}>
                                Rs {Number(c.available_credit).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                              </td>
                              <td style={{ textAlign: 'right' }}>
                                {c.is_overdue
                                  ? <span className="badge badge-danger">Rs {Number(c.overdue_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                                  : <span className="badge badge-success">Clear</span>}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </>
                  )}
                </PagedRows>

                {rwCreditData.pending_pdcs.length > 0 && (
                  <>
                    <div style={{ marginTop: 14, marginBottom: 8, fontSize: 12, fontWeight: 700, color: '#7c3aed', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      Pending PDCs ({rwCreditData.pending_pdcs.length})
                    </div>
                    <PagedRows rows={rwCreditData.pending_pdcs} pgKey="rwPdc" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                      {(slice) => (
                        <>
                          <thead>
                            <tr><th>Shop</th><th>Cheque #</th><th>Bank</th><th style={{ textAlign: 'right' }}>Amount</th><th>Cheque Date</th></tr>
                          </thead>
                          <tbody>
                            {slice.map(p => (
                              <tr key={p.id}>
                                <td className="text-strong">{financeOutletName(p)}</td>
                                <td className="mono">{p.cheque_number}</td>
                                <td>{p.bank}</td>
                                <td style={{ textAlign: 'right', fontWeight: 600, color: '#7c3aed' }}>Rs {Number(p.face_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                <td>{p.cheque_date ? String(p.cheque_date).slice(0, 10) : '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </>
                      )}
                    </PagedRows>
                  </>
                )}
              </div>
            )}

            {/* ── Panel 2: Open Invoice Aging ── */}
            {rwSubTab === 'aging' && rwAgingData && (() => {
              const agingRepLabel = rwRepId
                ? (salespersons.find(s => String(s.id) === String(rwRepId))?.full_name || 'Rep')
                : 'All Reps';
              const agingRouteLabel = rwRouteId
                ? (rwRoutes.find(r => String(r.id) === String(rwRouteId))?.name || 'Route')
                : 'All Routes';
              return (
              <div className="rw-screen-only" style={{ marginBottom: 24 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                  <div style={{ width: 4, height: 18, background: '#b45309', borderRadius: 2 }} />
                  <span style={{ fontWeight: 700, fontSize: 14, textTransform: 'uppercase', letterSpacing: 0.5 }}>Open Invoice Aging</span>
                  <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{rwAgingData.length} open invoice{rwAgingData.length !== 1 ? 's' : ''}</span>
                </div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
                  {[
                    { label: 'Rep', val: agingRepLabel },
                    { label: 'Route', val: agingRouteLabel },
                  ].map(({ label, val }) => (
                    <div key={label} style={{ background: '#fdf2f8', border: '1px solid #fbcfe8', borderRadius: 8, padding: '8px 14px', minWidth: 160 }}>
                      <div style={{ fontSize: 10, color: '#9d174d', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 }}>{label}</div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: '#831843' }}>{val}</div>
                    </div>
                  ))}
                </div>
                <PagedRows rows={rwAgingData} pgKey="rwAging" pg={pg} dispatchPg={dispatchPg} wrapStyle={{}}>
                  {(slice) => (
                    <>
                      <thead>
                        <tr>
                          <th>Shop</th>
                          <th className="mono">Invoice</th>
                          <th style={{ textAlign: 'right' }}>Inv Date</th>
                          <th style={{ textAlign: 'right' }}>Due Date</th>
                          <th style={{ textAlign: 'right' }}>Age</th>
                          <th style={{ textAlign: 'right' }}>Balance Due</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slice.length === 0
                          ? <tr><td colSpan={6} className="table-empty">No open invoices</td></tr>
                          : slice.map((r, i) => {
                              const daysOld = Number(r.days_old || 0);
                              const ageColor = daysOld >= 46 ? '#dc2626' : daysOld >= 29 ? '#d97706' : daysOld >= 15 ? '#f59e0b' : 'var(--text-1)';
                              const today = new Date().toISOString().slice(0, 10);
                              const isOverdue = r.due_date && String(r.due_date).slice(0, 10) < today;
                              return (
                                <tr key={i} style={daysOld >= 46 ? { background: 'var(--danger-bg)' } : daysOld >= 29 ? { background: '#fffbeb' } : {}}>
                                  <td className="text-strong">{r.shop_name}</td>
                                  <td className="mono" style={{ fontSize: 11 }}>{r.invoice_number}</td>
                                  <td style={{ textAlign: 'right', fontSize: 12 }}>{r.invoice_date}</td>
                                  <td style={{ textAlign: 'right', fontSize: 12, color: isOverdue ? '#dc2626' : undefined, fontWeight: isOverdue ? 600 : undefined }}>{r.due_date || '—'}</td>
                                  <td style={{ textAlign: 'right', fontWeight: 700, color: ageColor }}>{daysOld}d</td>
                                  <td style={{ textAlign: 'right', fontWeight: 600 }}>Rs {Number(r.balance_due || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                </tr>
                              );
                            })}
                      </tbody>
                    </>
                  )}
                </PagedRows>
              </div>
              );
            })()}

            {/* ── Panel 3: Debtor Breakdown ── */}
            {rwSubTab === 'debtor' && rwDebtorData && (() => {
              const fmtRs = n => 'Rs ' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
              return (
                <div className="rw-screen-only">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                    <div style={{ width: 4, height: 18, background: '#dc2626', borderRadius: 2 }} />
                    <span style={{ fontWeight: 700, fontSize: 14, textTransform: 'uppercase', letterSpacing: 0.5 }}>Debtor Breakdown</span>
                    <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{rwDebtorData.length} shop{rwDebtorData.length !== 1 ? 's' : ''} with AR</span>
                  </div>
                  {rwDebtorData.length === 0
                    ? <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-3)', fontSize: 13 }}>No outstanding debtors for this selection.</div>
                    : rwDebtorData.map(cust => (
                      <div key={cust.shop_id} style={{
                        border: cust.overdue_count > 0 ? '1.5px solid #fca5a5' : '1px solid var(--border)',
                        borderRadius: 10, marginBottom: 10, overflow: 'hidden',
                        background: cust.overdue_count > 0 ? 'var(--danger-bg,#fef2f2)' : 'var(--bg-elevated)',
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 16px', borderBottom: '1px solid var(--border)', background: cust.overdue_count > 0 ? '#fef2f2' : 'var(--bg-base)' }}>
                          <div>
                            <span style={{ fontWeight: 800, fontSize: 14 }}>{cust.shop_name}</span>
                            {cust.overdue_count > 0 && <span className="badge badge-danger" style={{ marginLeft: 8 }}>{cust.overdue_count} Overdue</span>}
                          </div>
                          <div style={{ fontWeight: 800, fontSize: 15, color: cust.overdue_count > 0 ? '#dc2626' : '#b45309' }}>{fmtRs(cust.total_outstanding)}</div>
                        </div>
                        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                          <thead>
                            <tr style={{ background: 'var(--bg-base)' }}>
                              {['Invoice No.', 'Inv. Date', 'Due Date', 'Total', 'Paid', 'Balance', 'Days Overdue'].map(h => (
                                <th key={h} style={{ ...fthStyle, textAlign: ['Total', 'Paid', 'Balance', 'Days Overdue'].includes(h) ? 'right' : 'left' }}>{h}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {cust.invoices.map((inv, i) => (
                              <tr key={inv.invoice_number} style={{ background: inv.is_overdue ? '#fff1f2' : i % 2 === 0 ? 'var(--bg-elevated)' : 'var(--bg-base)' }}>
                                <td style={{ padding: '5px 10px', fontFamily: 'monospace', fontSize: 11, fontWeight: 600 }}>{inv.invoice_number}</td>
                                <td style={{ padding: '5px 10px', fontSize: 11, color: 'var(--text-3)' }}>{inv.invoice_date}</td>
                                <td style={{ padding: '5px 10px', fontSize: 11, color: inv.is_overdue ? '#dc2626' : 'var(--text-3)' }}>{inv.due_date || '—'}</td>
                                <td style={{ padding: '5px 10px', textAlign: 'right' }}>{fmtRs(inv.total_amount)}</td>
                                <td style={{ padding: '5px 10px', textAlign: 'right', color: '#16a34a' }}>{fmtRs(inv.amount_paid)}</td>
                                <td style={{ padding: '5px 10px', textAlign: 'right', fontWeight: 700, color: '#dc2626' }}>{fmtRs(inv.balance_due)}</td>
                                <td style={{ padding: '5px 10px', textAlign: 'right', fontWeight: inv.days_overdue > 0 ? 700 : 400, color: inv.days_overdue > 30 ? '#dc2626' : inv.days_overdue > 0 ? '#b45309' : 'var(--text-3)' }}>
                                  {inv.days_overdue > 0 ? `${inv.days_overdue}d` : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ))}
                </div>
              );
            })()}

            {!rwCreditData && !rwLoading && (
              <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-3)', fontSize: 13 }}>
                Select a rep (or leave All Reps) and click <strong>Load Report</strong>.
              </div>
            )}

          </div>
        </div>
      )}

      {/* ── Rep Monthly Full Summary ── */}
      {tab === 'repmonthly' && can.repmonthly && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ background: 'linear-gradient(90deg, #4c1d95 0%, #7c3aed 100%)', padding: '18px 24px 16px' }}>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: 2, marginBottom: 4 }}>NDE</div>
            <h3 style={{ margin: 0, color: '#fff', fontWeight: 800, fontSize: 17 }}>Rep Monthly Summary</h3>
            <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 2 }}>
              Sales, collection, outstanding, returns, cash settlement &amp; shortages — one complete report
            </div>
          </div>
          <div style={{ padding: '20px 24px 28px' }}>
            <RepMonthlySummary adminMode embedded />
          </div>
        </div>
      )}

      {/* ── Cash Handovers & Shortages Tab ── */}
      {tab === 'handovers' && can.handovers && (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ background: 'linear-gradient(90deg, #7c2d12 0%, #c2410c 100%)', padding: '18px 24px 16px' }}>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: 2, marginBottom: 4 }}>NDE</div>
            <h3 style={{ margin: 0, color: '#fff', fontWeight: 800, fontSize: 17 }}>Cash &amp; Cheque Handovers</h3>
            <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 2 }}>
              Rep-wise collection summary with cash shortages and daily handover detail
            </div>
          </div>

          <div style={{ padding: '20px 24px 28px' }}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', background: 'var(--bg-base)', border: '1px solid var(--border)', borderRadius: 10, padding: '14px 16px', marginBottom: 16 }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">From</label>
                <input type="date" className="form-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">To</label>
                <input type="date" className="form-input" value={endDate} onChange={e => setEndDate(e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0, minWidth: 180 }}>
                <label className="form-label">Rep</label>
                <select className="form-select" value={hoRepId} onChange={e => setHoRepId(e.target.value)}>
                  <option value="">All Reps</option>
                  {salespersons.map(sp => (
                    <option key={sp.id} value={sp.id}>{sp.full_name}{sp.rep_number ? ` (#${sp.rep_number})` : ''}</option>
                  ))}
                </select>
              </div>
              <div className="form-group" style={{ marginBottom: 0, minWidth: 140 }}>
                <label className="form-label">Status</label>
                <select className="form-select" value={hoStatus} onChange={e => setHoStatus(e.target.value)}>
                  <option value="">All</option>
                  <option value="open">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>
              <ReportToolbar
                loading={hoLoading || hoExporting}
                onLoad={loadHandoverReport}
                onExcel={() => exportHandoverReport('xlsx')}
                onPdf={() => exportHandoverReport('pdf')}
              />
            </div>

            {hoErr && <div className="alert alert-error" style={{ marginBottom: 16 }}>{hoErr}</div>}

            {hoBreakdown && (() => {
              const fmtRs = n => 'Rs ' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
              const totals = hoBreakdown.reduce((acc, row) => ({
                handovers: acc.handovers + Number(row.handover_count || 0),
                shortage: acc.shortage + Number(row.total_shortage || 0),
                shortageDays: acc.shortageDays + Number(row.shortage_count || 0),
                variance: acc.variance + Number(row.total_variance || 0),
              }), { handovers: 0, shortage: 0, shortageDays: 0, variance: 0 });
              const HO_STATUS = { open: 'Pending', approved: 'Approved', rejected: 'Rejected' };

              return (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 20 }}>
                    {[
                      { label: 'Handovers', val: totals.handovers },
                      { label: 'Shortage Days', val: totals.shortageDays, color: totals.shortageDays > 0 ? '#dc2626' : undefined },
                      { label: 'Total Shortage', val: fmtRs(totals.shortage), color: totals.shortage > 0.01 ? '#dc2626' : undefined },
                      { label: 'Net Variance', val: (totals.variance > 0 ? '+' : '') + fmtRs(totals.variance), color: totals.variance < -0.01 ? '#dc2626' : totals.variance > 0.01 ? '#16a34a' : undefined },
                    ].map(({ label, val, color }) => (
                      <div key={label} style={{ background: 'var(--bg-base)', border: '1px solid var(--border)', borderRadius: 10, padding: '12px 16px' }}>
                        <div style={{ fontSize: 10, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 4 }}>{label}</div>
                        <div style={{ fontWeight: 800, fontSize: 16, color: color || 'var(--text-1)' }}>{val}</div>
                      </div>
                    ))}
                  </div>

                  <div style={{ marginBottom: 20 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Rep-wise Summary</div>
                    <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 10 }}>
                      <table className="table" style={{ margin: 0 }}>
                        <thead>
                          <tr>
                            <th>Rep</th>
                            <th style={{ textAlign: 'center' }}>Handovers</th>
                            <th style={{ textAlign: 'right' }}>Cash (System)</th>
                            <th style={{ textAlign: 'right' }}>Cash (Actual)</th>
                            <th style={{ textAlign: 'right' }}>Variance</th>
                            <th style={{ textAlign: 'right' }}>Cash Shortage</th>
                            <th style={{ textAlign: 'right' }}>Temp Adj.</th>
                            <th style={{ textAlign: 'center' }}>Approved</th>
                            <th style={{ textAlign: 'center' }}>Pending</th>
                          </tr>
                        </thead>
                        <tbody>
                          {hoBreakdown.length === 0 ? (
                            <tr><td colSpan={9} className="table-empty">No handovers in this period</td></tr>
                          ) : hoBreakdown.map(row => {
                            const variance = Number(row.total_variance || 0);
                            const shortage = Number(row.total_shortage || 0);
                            return (
                              <tr key={row.salesperson_id}>
                                <td>
                                  <div style={{ fontWeight: 600 }}>{row.rep_name}</div>
                                  {row.rep_number && <div style={{ fontSize: 11, color: 'var(--text-3)' }}>#{row.rep_number}</div>}
                                </td>
                                <td style={{ textAlign: 'center' }}>{row.handover_count}</td>
                                <td style={{ textAlign: 'right' }} className="mono">{fmtRs(row.total_cash_system)}</td>
                                <td style={{ textAlign: 'right' }} className="mono">{fmtRs(row.total_cash_actual)}</td>
                                <td style={{ textAlign: 'right', color: variance < -0.01 ? '#dc2626' : variance > 0.01 ? '#16a34a' : undefined }} className="mono">
                                  {Math.abs(variance) < 0.01 ? '—' : `${variance > 0 ? '+' : ''}${fmtRs(variance)}`}
                                </td>
                                <td style={{ textAlign: 'right', color: shortage > 0.01 ? '#dc2626' : undefined }} className="mono">
                                  {shortage > 0.01 ? fmtRs(shortage) : '—'}
                                </td>
                                <td style={{ textAlign: 'right' }} className="mono">
                                  {Number(row.total_temp_adj) > 0.01 ? fmtRs(row.total_temp_adj) : '—'}
                                </td>
                                <td style={{ textAlign: 'center' }}>{row.approved_count}</td>
                                <td style={{ textAlign: 'center' }}>{row.pending_count}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 8 }}>Daily Detail {hoHandovers?.length ? `(${hoHandovers.length})` : ''}</div>
                    <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 10 }}>
                      <table className="table" style={{ margin: 0 }}>
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Rep</th>
                            <th style={{ textAlign: 'right' }}>Cash (System)</th>
                            <th style={{ textAlign: 'right' }}>Cash (Actual)</th>
                            <th style={{ textAlign: 'right' }}>Variance</th>
                            <th style={{ textAlign: 'right' }}>Shortage</th>
                            <th style={{ textAlign: 'center' }}>Cheques</th>
                            <th style={{ textAlign: 'center' }}>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {!hoHandovers?.length ? (
                            <tr><td colSpan={8} className="table-empty">No daily records</td></tr>
                          ) : hoHandovers.map(h => {
                            const v = Number(h.variance || 0);
                            return (
                              <tr key={h.id}>
                                <td>{fmtReportDate(h.handover_date)}</td>
                                <td>{h.rep_name}</td>
                                <td style={{ textAlign: 'right' }} className="mono">{fmtRs(h.total_cash_system)}</td>
                                <td style={{ textAlign: 'right' }} className="mono">{fmtRs(h.total_cash_actual)}</td>
                                <td style={{ textAlign: 'right', color: v < -0.01 ? '#dc2626' : v > 0.01 ? '#16a34a' : undefined }} className="mono">
                                  {Math.abs(v) < 0.01 ? '—' : `${v > 0 ? '+' : ''}${fmtRs(v)}`}
                                </td>
                                <td style={{ textAlign: 'right', color: v < -0.01 ? '#dc2626' : undefined }} className="mono">
                                  {v < -0.01 ? fmtRs(Math.abs(v)) : '—'}
                                </td>
                                <td style={{ textAlign: 'center' }}>{Number(h.cheque_count) || '—'}</td>
                                <td style={{ textAlign: 'center' }}>{HO_STATUS[h.status] || h.status}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              );
            })()}

            {!hoBreakdown && !hoLoading && (
              <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-3)', fontSize: 13 }}>
                Set date range and click <strong>Load</strong> to view rep-wise handover report with cash shortages.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Monthly Debtor Report ── */}
      {tab === 'debtormonthly' && can.debtormonthly && (() => {
        const [yr, mn] = dmYearMonth ? dmYearMonth.split('-').map(Number) : [null, null];
        const prevEnd = yr ? new Date(yr, mn - 1, 0) : null;
        const prevEndLabel = prevEnd
          ? prevEnd.toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' })
          : '';
        const monthName = yr
          ? new Date(yr, mn - 1, 1).toLocaleString('en-GB', { month: 'long', year: 'numeric' })
          : '';
        const fmtMoney = (n) => {
          const v = Number(n);
          if (!Number.isFinite(v) || v === 0) return '—';
          const abs = Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          return v < 0 ? `(${abs})` : abs;
        };
        const rows = dmData?.report || [];
        const totals = dmData?.totals;
        return (
          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ background: 'linear-gradient(90deg, #1e3a5f 0%, #1e4d8c 100%)', padding: '18px 24px 16px' }}>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.5)', textTransform: 'uppercase', letterSpacing: 2, marginBottom: 4 }}>NDE</div>
              <div style={{ color: '#fff', fontWeight: 700, fontSize: 18 }}>Debtor Details — Debtor Wise</div>
              {prevEndLabel && (
                <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, marginTop: 4 }}>As @ {prevEndLabel}</div>
              )}
            </div>

            <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Month</label>
                <input type="month" className="form-input" style={{ minWidth: 160 }}
                  value={dmYearMonth} onChange={e => setDmYearMonth(e.target.value)} />
              </div>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">Sales Rep</label>
                <select className="form-select" style={{ minWidth: 160 }} value={dmSpId} onChange={e => setDmSpId(e.target.value)}>
                  <option value="">All Reps</option>
                  {(salespersons || []).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              {dmRoutes.length > 0 && (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Route</label>
                  <select className="form-select" style={{ minWidth: 160 }} value={dmRouteId} onChange={e => setDmRouteId(e.target.value)}>
                    <option value="">All Routes</option>
                    {dmRoutes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </div>
              )}
              <button className="btn btn-primary" onClick={loadDebtorMonthly} disabled={dmLoading || !dmYearMonth}>
                {dmLoading ? 'Loading…' : 'Load Report'}
              </button>
              {dmData && (
                <>
                  <button className="btn btn-secondary" onClick={() => dmExport('xlsx')} disabled={dmLoading}>
                    Excel
                  </button>
                  <button className="btn btn-secondary" onClick={() => dmExport('pdf')} disabled={dmLoading}>
                    PDF
                  </button>
                </>
              )}
            </div>

            {dmErr && <div className="alert alert-error" style={{ margin: '14px 20px' }}>{dmErr}</div>}

            {!dmData && !dmLoading && (
              <div style={{ textAlign: 'center', padding: '48px 0', color: 'var(--text-3)', fontSize: 13 }}>
                Select a month and click <strong>Load Report</strong> to view the debtor details.
              </div>
            )}

            {dmData && (
              <div className="table-wrap">
                <table className="table" style={{ fontSize: 13 }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid var(--border)' }}>
                      <th style={{ minWidth: 200 }}>Customer</th>
                      <th style={{ textAlign: 'right', minWidth: 140 }}>
                        Outstanding{prevEndLabel ? <><br/><span style={{ fontWeight: 400, fontSize: 11, color: 'var(--text-3)' }}>as @ {prevEndLabel}</span></> : ''}
                      </th>
                      <th style={{ textAlign: 'right', minWidth: 140 }}>
                        Invoice Amount{monthName ? <><br/><span style={{ fontWeight: 400, fontSize: 11, color: 'var(--text-3)' }}>{monthName}</span></> : ''}
                      </th>
                      <th style={{ textAlign: 'right', minWidth: 140 }}>
                        Received{monthName ? <><br/><span style={{ fontWeight: 400, fontSize: 11, color: 'var(--text-3)' }}>{monthName}</span></> : ''}
                      </th>
                      <th style={{ textAlign: 'right', minWidth: 120 }}>Due Amount</th>
                      <th style={{ minWidth: 90 }}>Remark</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr><td colSpan={6} className="table-empty">No data for this period</td></tr>
                    ) : rows.map(r => (
                      <tr key={r.customer_id}>
                        <td style={{ fontWeight: 500 }}>{r.customer_name}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', color: Number(r.outstanding_prev) < 0 ? 'var(--danger)' : undefined }}>
                          {fmtMoney(r.outstanding_prev)}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>
                          {fmtMoney(r.invoice_amount)}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', color: Number(r.received_amount) > 0 ? 'var(--success)' : undefined }}>
                          {fmtMoney(r.received_amount)}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600, color: Number(r.due_amount) > 0 ? 'var(--danger)' : Number(r.due_amount) < 0 ? 'var(--success)' : undefined }}>
                          {fmtMoney(r.due_amount)}
                        </td>
                        <td>
                          {r.is_new_shop && (
                            <span className="badge badge-success" style={{ fontSize: 10 }}>New Shop</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {totals && (
                    <tfoot>
                      <tr style={{ borderTop: '2px solid var(--border)', background: 'var(--bg-base)' }}>
                        <td style={{ fontWeight: 800, fontSize: 13 }}>Grand Total</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800 }}>
                          {fmtMoney(totals.outstanding_prev)}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800 }}>
                          {fmtMoney(totals.invoice_amount)}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800 }}>
                          {fmtMoney(totals.received_amount)}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800, color: Number(totals.due_amount) > 0 ? 'var(--danger)' : undefined }}>
                          {fmtMoney(totals.due_amount)}
                        </td>
                        <td />
                      </tr>
                      {totals.new_shop_count > 0 && (
                        <tr>
                          <td colSpan={6} style={{ padding: '10px 12px', color: 'var(--text-2)', fontSize: 12 }}>
                            <span style={{ fontWeight: 700 }}>New Shops this month: </span>
                            <span style={{ fontWeight: 800, color: 'var(--success)', fontSize: 14 }}>{totals.new_shop_count}</span>
                          </td>
                        </tr>
                      )}
                    </tfoot>
                  )}
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {!tabs.length && (
        <div className="alert alert-warning">No reports are available for your role.</div>
      )}
    </Layout>
  );
}

const fthStyle = {
  padding: '7px 10px',
  background: 'var(--bg-base)',
  fontWeight: 700,
  fontSize: 11,
  textTransform: 'uppercase',
  letterSpacing: 0.5,
  borderBottom: '2px solid var(--border)',
  whiteSpace: 'nowrap',
  color: 'var(--text-2)',
};
