import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useConfirm } from '../components/ConfirmDialog';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { unloadingApi } from '../services/day7';
import { ensureBrandingForPrint } from '../services/brandingApi';
import { companyLogoPrintHtml } from '../components/CompanyLogo';
import { listUnloadings } from '../offline/repositories/unloading.repo';
import { isOfflineWarehouseEnabled } from '../offline/featureFlags';
import { useOffline } from '../context/OfflineContext';

const STATUS_BADGE = {
  draft:     'badge-warning',
  approved:  'badge-success',
  cancelled: 'badge-neutral',
};

async function downloadFile(url, filename) {
  const token = sessionStorage.getItem('token');
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error('Download failed');
  const blob = await res.blob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function Unloadings() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const canOps = user?.role === 'admin' || user?.role === 'warehouse';
  const { isOnline } = useOffline();

  function canEditDraftRow(r) {
    if (r.status !== 'draft') return false;
    if (user?.role === 'admin' || user?.role === 'warehouse') return true;
    if ((user?.role === 'sales_rep' || user?.role === 'agent')
      && user?.salespersonId != null
      && Number(r.effective_salesperson_id) === Number(user.salespersonId)) return true;
    return false;
  }

  const [rows,    setRows]    = useState([]);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const [search,  setSearch]  = useState('');
  const [status,  setStatus]  = useState('');
  const [page,    setPage]    = useState(1);
  const [rpp,     setRpp]     = useState(10);
  const [dlRep,   setDlRep]   = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      if (isOfflineWarehouseEnabled()) {
        const { unloadings, fromCache } = await listUnloadings();
        setRows(unloadings);
        const offlineNow =
          !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
        if (!unloadings.length && (fromCache || offlineNow)) {
          setError(
            offlineNow
              ? 'No cached unloadings — open Unloadings once while online, then try offline again'
              : ''
          );
        }
      } else {
        const res = await unloadingApi.list({});
        setRows(res.data.unloadings || []);
      }
    } catch (e) {
      const offlineNow =
        !isOnline || (typeof navigator !== 'undefined' && !navigator.onLine);
      const msg = offlineNow
        ? 'No cached unloadings — open Unloadings once while online, then try offline again'
        : (e.response?.data?.message || e.message || 'Failed to load');
      setError(msg);
      setRows([]);
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const onDelete = async (id) => {
    const ok = await confirm({ title: 'Cancel Unloading', message: 'This draft unloading will be cancelled. This cannot be undone.', confirmLabel: 'Cancel Unloading', variant: 'warning' });
    if (!ok) return;
    setError('');
    try {
      await unloadingApi.cancel(id);
      toast('Unloading cancelled', 'warning');
      await load();
    } catch (e) {
      setError(e.response?.data?.message || 'Failed');
    }
  };

  const filtered = useMemo(() =>
    rows
      .filter(r => !status || r.status === status)
      .filter(r => {
        const q = search.toLowerCase();
        return `${r.unloading_number} ${r.sheet_number || ''} ${r.salesperson_name || ''}`.toLowerCase().includes(q);
      }),
    [rows, search, status]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  const handlePrintReport = async () => {
    const approved = rows.filter(r => r.status === 'approved');
    // Group by rep
    const repMap = new Map();
    for (const r of approved) {
      const rep = r.salesperson_name || 'Unknown';
      if (!repMap.has(rep)) repMap.set(rep, []);
      repMap.get(rep).push(r);
    }

    let tableRows = '';
    let i = 0;
    for (const [rep, unls] of repMap) {
      tableRows += `<tr><td colspan="4" style="background:#1e293b;color:#f8fafc;font-weight:700;padding:7px 10px;font-size:12px">${rep}</td></tr>`;
      for (const u of unls) {
        const bg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
        const date = new Date(u.created_at).toLocaleDateString('en-LK');
        const sheet = u.sheet_number || 'Direct Stock';
        tableRows += `<tr style="background:${bg}">
          <td style="border:1px solid #e2e8f0;padding:5px 10px;font-family:monospace">${u.unloading_number}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 10px;color:#64748b">${sheet}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 10px">${date}</td>
          <td style="border:1px solid #e2e8f0;padding:5px 10px;text-align:center">
            <span style="background:#dcfce7;color:#16a34a;padding:2px 10px;border-radius:10px;font-size:10px;font-weight:700">Approved</span>
          </td>
        </tr>`;
        i++;
      }
    }

    const brand = await ensureBrandingForPrint();
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Rep Wise Unloading Report</title>
      <style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:Arial,sans-serif;font-size:12px;color:#0f172a;padding:24px}
      table{width:100%;border-collapse:collapse;margin-top:14px}
      th{background:#0f172a;color:#f8fafc;border:1px solid #1e293b;padding:7px 8px;text-align:left;font-size:11px;font-weight:700}
      @media print{.no-print{display:none!important}body{padding:12px}}</style>
      </head><body>
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px;padding-bottom:14px;border-bottom:2px solid #0f172a">
        <div style="display:flex;align-items:flex-start;gap:14px">
          ${companyLogoPrintHtml(44, brand)}
          <div>
          <div style="font-size:18px;font-weight:800">${brand.legalName || brand.displayName}</div>
          <div style="font-size:14px;font-weight:700;margin-top:3px;color:#1e40af">Rep Wise Full Unloading Report</div>
          <div style="font-size:11px;color:#64748b;margin-top:5px">Printed: ${new Date().toLocaleString('en-LK')} &nbsp;|&nbsp; Approved Unloadings: ${approved.length}</div>
          </div>
        </div>
        <button class="no-print" onclick="window.print()" style="background:#0f172a;color:#f8fafc;border:none;padding:9px 20px;border-radius:6px;font-size:12px;cursor:pointer;font-weight:700">Print / Save PDF</button>
      </div>
      <table><thead><tr>
        <th>Unloading #</th><th>Loading Sheet</th><th>Date</th><th>Status</th>
      </tr></thead><tbody>${tableRows}</tbody></table>
      <div style="margin-top:14px;font-size:11px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:10px">
        Total Approved Unloadings: ${approved.length} &nbsp;|&nbsp; Printed: ${new Date().toLocaleString('en-LK')}
      </div>
      </body></html>`;

    const w = window.open('', '_blank', 'width=900,height=650');
    w.document.write(html);
    w.document.close();
    w.focus();
  };

  return (
    <Layout title="Unloadings">

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Unloadings</h2>
          <p>End-of-day stock returns from sales reps</p>
        </div>
        <div className="page-header-actions">
          {canOps && (
            <button onClick={() => navigate('/unloadings/new')} className="btn btn-primary">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              New Unloading
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}

      {/* ── Filters ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div className="page-filter-row">
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input className="form-input" placeholder="Search by unloading #, rep or sheet…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          <select className="form-select" style={{ flex: '0 0 160px' }} value={status}
            onChange={e => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="approved">Approved</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      {/* ── Desktop table ── */}
      <div className="card hide-mobile" style={{ padding: 0, overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <div className="spinner" /> Loading…
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Unloading #</th>
                    <th>Sales Rep</th>
                    <th>Loading Sheet</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={5} className="table-empty">
                      {search || status ? 'No unloadings match your filters' : 'No unloadings yet'}
                    </td></tr>
                  ) : paged.map(r => (
                    <tr key={r.id}>
                      <td>
                        <Link to={`/unloadings/${r.id}`} className="mono text-strong" style={{ color: 'var(--accent-text)' }}>
                          {r.unloading_number}
                        </Link>
                      </td>
                      <td style={{ fontWeight: 600 }}>{r.salesperson_name || <span className="text-muted">—</span>}</td>
                      <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>
                        {r.sheet_number || <span style={{ color: 'var(--text-3)', fontSize: 11 }}>Direct Stock</span>}
                      </td>
                      <td>
                        <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>
                          {r.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <Link to={`/unloadings/${r.id}`} className="btn btn-ghost btn-sm">
                          {canEditDraftRow(r) ? 'Edit draft' : 'Open'}
                        </Link>
                        {r.status === 'draft' && canOps && (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDelete(r.id)}
                            style={{ marginLeft: 6, color: 'var(--danger)' }}
                            title="Cancel unloading">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                              <polyline points="3 6 5 6 21 6"/>
                              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                              <path d="M10 11v6M14 11v6"/>
                            </svg>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination total={filtered.length} page={page} rowsPerPage={rpp}
              onPageChange={setPage} onRowsPerPageChange={r => { setRpp(r); setPage(1); }} />
          </>
        )}
      </div>

      {/* ── Mobile cards ── */}
      <div className="show-mobile">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {loading ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <div className="spinner" /> Loading…
            </div>
          ) : paged.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-3)', padding: 32 }}>
              {search || status ? 'No unloadings match your filters' : 'No unloadings yet'}
            </div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(r => (
                  <div key={r.id} className="supplier-card"
                    style={{ borderLeft: `3px solid ${r.status === 'approved' ? 'var(--success)' : r.status === 'cancelled' ? 'var(--text-3)' : 'var(--warning)'}` }}>
                    <div className="supplier-card-header">
                      <Link to={`/unloadings/${r.id}`} className="supplier-card-name mono" style={{ textDecoration: 'none', color: 'inherit' }}>{r.unloading_number}</Link>
                      <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span>
                    </div>
                    {r.salesperson_name && <div className="supplier-card-row"><span className="label">Rep</span><span style={{ fontWeight: 600 }}>{r.salesperson_name}</span></div>}
                    <div className="supplier-card-row">
                      <span className="label">Loading Sheet</span>
                      <span className="mono">{r.sheet_number || 'Direct Stock'}</span>
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <Link to={`/unloadings/${r.id}`} className="btn btn-ghost btn-sm">
                        {canEditDraftRow(r) ? 'Edit draft' : 'Open'}
                      </Link>
                      {r.status === 'draft' && canOps && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onDelete(r.id)} style={{ color: 'var(--danger)' }}>Cancel</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {filtered.length > rpp && (
                <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                  <TablePagination total={filtered.length} page={page} rowsPerPage={rpp}
                    onPageChange={setPage} onRowsPerPageChange={r => { setRpp(r); setPage(1); }} />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ── Rep Wise Full Unloading Report ── */}
      <div style={{ marginTop: 24, padding: '14px 0', borderTop: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-2)' }}>* Rep Wise Full Unloading Report</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={handlePrintReport} className="btn btn-ghost btn-sm">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
            Print PDF
          </button>
          <button disabled={dlRep} className="btn btn-ghost btn-sm"
            onClick={async () => {
              setDlRep(true);
              try { await downloadFile('/api/unloadings/report/rep-wise.xlsx', 'rep-wise-unloading-report.xlsx'); }
              catch { toast('Download failed', 'error'); }
              finally { setDlRep(false); }
            }}>
            {dlRep ? <><div className="spinner" />…</> : (
              <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>Export Excel</>
            )}
          </button>
        </div>
      </div>

    </Layout>
  );
}
