import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { loadingSheetApi } from '../services/day7';
import { companyLogoPrintHtml } from '../components/CompanyLogo';
import { ensureBrandingForPrint } from '../services/brandingApi';
import { getLoadingSheet } from '../offline/repositories/loadingSheets.repo';
import { useOffline } from '../context/OfflineContext';
import { isOfflineWarehouseEnabled } from '../offline/featureFlags';
import { fmtQty, fmtReportDate } from '../utils';

const STATUS_BADGE = {
  draft:     'badge-warning',
  approved:  'badge-success',
  cancelled: 'badge-neutral',
};

export default function LoadingSheetDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const confirm = useConfirm();
  const [sheet, setSheet] = useState(null);
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [busy,  setBusy]  = useState(false);
  const [dlXlsx, setDlXlsx] = useState(false);

  const canOps = user?.role === 'admin' || user?.role === 'warehouse';
  const canApproveLoading = user?.role === 'admin'
    || (user?.permissions || []).includes('loading_sheets.approve');
  const { isOnline } = useOffline();
  const toast  = useToast();
  const useWhCache = isOfflineWarehouseEnabled() && (user?.role === 'warehouse' || user?.role === 'admin');

  const load = async () => {
    setError('');
    try {
      if (useWhCache) {
        const { loadingSheet, items: lines } = await getLoadingSheet(id);
        setSheet(loadingSheet);
        setItems(lines || []);
      } else {
        const res = await loadingSheetApi.get(id);
        setSheet(res.data.loadingSheet);
        setItems(res.data.items || []);
      }
    } catch (e) {
      setError(e.response?.data?.message || e.message || 'Failed to load');
      setSheet(null);
    }
  };

  useEffect(() => { load(); }, [id]);

  const approve = async () => {
    if (!isOnline) {
      setError('Approve requires an internet connection (stock is deducted on the server).');
      return;
    }
    const ok = await confirm({
      title: 'Approve Loading Sheet',
      message: 'Marketing stock will be deducted (FIFO) for all items. This cannot be undone.',
      confirmLabel: 'Approve',
      variant: 'default',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await loadingSheetApi.approve(id);
      toast('Loading sheet approved — stock deducted', 'success');
      await load();
    } catch (e) {
      setError(e.response?.data?.message || 'Approve failed');
    } finally { setBusy(false); }
  };

  const cancel = async () => {
    const ok = await confirm({
      title: 'Cancel Loading Sheet',
      message: 'This draft will be cancelled.',
      confirmLabel: 'Cancel Sheet',
      variant: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await loadingSheetApi.cancel(id);
      toast('Loading sheet cancelled', 'warning');
      await load();
    } catch (e) {
      setError(e.response?.data?.message || 'Cancel failed');
    } finally { setBusy(false); }
  };

  const deleteSheet = async () => {
    const ok = await confirm({
      title: 'Delete Loading Sheet',
      message: 'This will permanently delete the loading sheet. This cannot be undone.',
      confirmLabel: 'Delete',
      variant: 'danger',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await loadingSheetApi.remove(id);
      toast('Loading sheet deleted', 'success');
      navigate('/loading-sheets');
    } catch (e) {
      setError(e.response?.data?.message || 'Delete failed');
      setBusy(false);
    }
  };

  const downloadFile = async (url, filename) => {
    const token = sessionStorage.getItem('token');
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error('Download failed');
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handlePrint = async () => {
    if (!sheet) return;
    const rows = items.map((it, i) => {
      const loaded = it.quantity_loaded != null ? fmtQty(it.quantity_loaded) : '—';
      const isShort = it.shortfall;
      const bg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
      const statusBadge = isShort
        ? '<span style="background:#fee2e2;color:#dc2626;padding:2px 10px;border-radius:10px;font-size:10px;font-weight:700">Short</span>'
        : '<span style="background:#dcfce7;color:#16a34a;padding:2px 10px;border-radius:10px;font-size:10px;font-weight:700">OK</span>';
      return `<tr style="background:${bg}">
        <td style="border:1px solid #e2e8f0;padding:5px 8px;font-weight:600">${it.product_name}</td>
        <td style="border:1px solid #e2e8f0;padding:5px 8px;color:#64748b;font-family:monospace">${it.sku}</td>
        <td style="border:1px solid #e2e8f0;padding:5px 8px;text-align:right">${fmtQty(it.quantity_requested)}</td>
        <td style="border:1px solid #e2e8f0;padding:5px 8px;text-align:right;font-weight:700">${loaded}</td>
        <td style="border:1px solid #e2e8f0;padding:5px 8px;text-align:center">${statusBadge}</td>
      </tr>`;
    }).join('');

    const sheetDate = sheet.approved_at || sheet.created_at;
    const brand = await ensureBrandingForPrint();
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${sheet.sheet_number}</title>
      <style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:Arial,sans-serif;font-size:12px;color:#0f172a;padding:24px}
      table{width:100%;border-collapse:collapse;margin-top:14px}
      th{background:#0f172a;color:#f8fafc;border:1px solid #1e293b;padding:7px 8px;text-align:left;font-size:11px;font-weight:700}
      @media print{.no-print{display:none!important}body{padding:12px}}</style>
      </head><body>
      <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:16px;padding-bottom:14px;border-bottom:2px solid #0f172a">
        <div style="display:flex;align-items:flex-start;gap:14px">
          ${companyLogoPrintHtml(44, brand)}
          <div>
          <div style="font-size:18px;font-weight:800;letter-spacing:-0.5px">${brand.legalName || brand.displayName}</div>
          <div style="font-size:15px;font-weight:700;margin-top:3px">Loading Sheet — <span style="font-family:monospace">${sheet.sheet_number}</span></div>
          <div style="margin-top:6px;font-size:12px;color:#475569">
            <strong>Rep:</strong> ${sheet.salesperson_name}
            &nbsp;|&nbsp;<strong>Status:</strong> ${sheet.status}
            &nbsp;|&nbsp;<strong>Date:</strong> ${fmtReportDate(sheetDate)}
            ${sheet.vehicle_number ? `&nbsp;|&nbsp;<strong>Vehicle:</strong> ${sheet.vehicle_number}` : ''}
          </div>
          ${sheet.notes ? `<div style="margin-top:4px;font-size:12px;color:#475569"><strong>Notes:</strong> ${sheet.notes}</div>` : ''}
          </div>
        </div>
        <button class="no-print" onclick="window.print()" style="background:#0f172a;color:#f8fafc;border:none;padding:9px 20px;border-radius:6px;font-size:12px;cursor:pointer;font-weight:700">Print / Save PDF</button>
      </div>
      <table><thead><tr>
        <th>Product</th><th>SKU</th>
        <th style="text-align:right">Requested</th>
        <th style="text-align:right">Loaded</th>
        <th style="text-align:center">Status</th>
      </tr></thead><tbody>${rows}</tbody></table>
      <div style="margin-top:14px;font-size:11px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:10px">
        Total Items: ${items.length} &nbsp;|&nbsp; Printed: ${new Date().toLocaleString('en-LK')}
      </div>
      </body></html>`;

    const w = window.open('', '_blank', 'width=900,height=650');
    w.document.write(html);
    w.document.close();
    w.focus();
  };

  if (error && !sheet) {
    return (
      <Layout title="Loading Sheet">
        <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>
        <Link to="/loading-sheets" className="btn btn-ghost">← Back</Link>
      </Layout>
    );
  }

  const shortfallCount = items.filter(i => i.shortfall).length;

  return (
    <Layout title={sheet?.sheet_number || 'Loading Sheet'}>
      <div style={{ marginBottom: 12 }}>
        <Link to="/loading-sheets" style={{ fontSize: 13, color: 'var(--text-3)' }}>← Loading Sheets</Link>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 14 }}>{error}</div>}

      {/* ── Summary card ── */}
      {sheet && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }} className="mono">{sheet.sheet_number}</h2>
                <span className={`badge ${STATUS_BADGE[sheet.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{sheet.status}</span>
              </div>
              <div style={{ marginTop: 8, display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 13, color: 'var(--text-2)' }}>
                <span><strong>Rep:</strong> {sheet.salesperson_name}</span>
                {sheet.vehicle_number && <span><strong>Vehicle:</strong> <span className="mono">{sheet.vehicle_number}</span></span>}
                {sheet.notes && <span><strong>Notes:</strong> {sheet.notes}</span>}
              </div>
            </div>
            {canOps && sheet.status === 'draft' && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {canApproveLoading && (
                  <button type="button" className="btn btn-primary" disabled={busy} onClick={approve}>
                    {busy ? <><div className="spinner" />…</> : 'Approve'}
                  </button>
                )}
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                  onClick={() => navigate(`/loading-sheets/${id}/edit`)}>
                  Edit
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                  style={{ color: 'var(--danger)', border: '1px solid var(--danger)' }} onClick={cancel}>
                  Cancel Draft
                </button>
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                  style={{ color: 'var(--danger)' }} onClick={deleteSheet}>
                  Delete
                </button>
              </div>
            )}
            {canOps && sheet.status === 'cancelled' && (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                style={{ color: 'var(--danger)' }} onClick={deleteSheet}>
                Delete
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <button onClick={handlePrint} className="btn btn-ghost btn-sm">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
              Print / PDF
            </button>
            <button disabled={dlXlsx} className="btn btn-ghost btn-sm"
              onClick={async () => {
                setDlXlsx(true);
                try { await downloadFile(loadingSheetApi.exportXlsxUrl(id), `${sheet.sheet_number}.xlsx`); }
                catch { toast('Download failed', 'error'); }
                finally { setDlXlsx(false); }
              }}>
              {dlXlsx ? <><div className="spinner" />Downloading…</> : (
                <><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>Export Excel</>
              )}
            </button>
          </div>
        </div>
      )}

      {/* ── Lines table ── */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="card-title">Product Lines & Marketing Availability</span>
          {shortfallCount > 0 && (
            <span className="badge badge-danger">{shortfallCount} shortfall{shortfallCount !== 1 ? 's' : ''}</span>
          )}
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Product</th>
                <th>SKU</th>
                <th style={{ textAlign: 'right' }}>Requested</th>
                <th style={{ textAlign: 'right' }}>Marketing Qty</th>
                <th style={{ textAlign: 'right' }}>Loaded</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr><td colSpan={6} className="table-empty">No items on this sheet</td></tr>
              ) : items.map(it => (
                <tr key={it.id}>
                  <td className="text-strong">{it.product_name}</td>
                  <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{it.sku}</td>
                  <td style={{ textAlign: 'right' }}>{fmtQty(it.quantity_requested)}</td>
                  <td style={{ textAlign: 'right' }}>{fmtQty(it.marketing_qty_available)}</td>
                  <td style={{ textAlign: 'right' }}>{it.quantity_loaded != null ? fmtQty(it.quantity_loaded) : <span style={{ color: 'var(--text-3)' }}>—</span>}</td>
                  <td>
                    {it.shortfall
                      ? <span className="badge badge-danger">Short</span>
                      : <span className="badge badge-success">OK</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Layout>
  );
}
