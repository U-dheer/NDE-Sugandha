import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/Toast';
import { unloadingApi } from '../services/day7';
import {
  getUnloadingDetail,
  updateUnloadingItemsOffline,
} from '../offline/repositories/unloading.repo';
import { isTempUnloadingId } from '../offline/repositories/tempUnloading.repo';
import { ensureBrandingForPrint } from '../services/brandingApi';
import { companyLogoPrintHtml } from '../components/CompanyLogo';
import { isOfflineWarehouseEnabled } from '../offline/featureFlags';
import { useOffline } from '../context/OfflineContext';

const STATUS_BADGE = {
  draft:     { cls: 'badge-warning',  label: 'Draft' },
  approved:  { cls: 'badge-success',  label: 'Approved' },
  cancelled: { cls: 'badge-neutral',  label: 'Cancelled' },
};

function StatusDiff({ returned, available }) {
  const diff = Number(returned || 0) - Number(available || 0);
  if (diff === 0) return <span style={{ color: 'var(--success)', fontWeight: 700 }}>0</span>;
  if (diff < 0)   return <span style={{ color: 'var(--danger)',  fontWeight: 700 }}>{diff}</span>;
  return               <span style={{ color: 'var(--warning)', fontWeight: 700 }}>+{diff}</span>;
}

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

export default function UnloadingDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const { isOnline } = useOffline();
  const toast = useToast();

  const [unloading, setUnloading] = useState(null);
  const [items,     setItems]     = useState([]);
  const [error,     setError]     = useState('');
  const [busy,      setBusy]      = useState(false);
  const [dlXlsx,    setDlXlsx]    = useState(false);

  // Cancel confirm state
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelMsg,         setCancelMsg]         = useState('');

  // Approve confirm state
  const [showApproveConfirm, setShowApproveConfirm] = useState(false);

  const canOps = user?.role === 'admin' || user?.role === 'warehouse';
  const canApproveUnloading = user?.role === 'admin'
    || (user?.permissions || []).includes('unloadings.approve');
  const canEditDraft = Boolean(unloading?.can_edit_draft);

  const load = async () => {
    setError('');
    try {
      if (isOfflineWarehouseEnabled()) {
        const { unloading, items: lines } = await getUnloadingDetail(id);
        setUnloading(unloading);
        setItems(lines || []);
      } else {
        const res = await unloadingApi.get(id);
        setUnloading(res.data.unloading);
        setItems(res.data.items || []);
      }
    } catch (e) {
      setError(e.response?.data?.message || e.message || 'Failed to load');
      setUnloading(null);
    }
  };

  useEffect(() => { load(); }, [id]);

  const setQty = (productId, val) =>
    setItems(rows => rows.map(r => r.product_id === productId ? { ...r, qty_returned: val } : r));

  const qtyVal = (it) => (it.qty_returned == null ? '' : String(it.qty_returned));

  const saveItems = async () => {
    if (isTempUnloadingId(id)) {
      toast('This unloading is still syncing — save when online', 'warning');
      return;
    }
    setBusy(true);
    try {
      const payload = items.map(r => ({
        productId: r.product_id,
        qtyReturned: parseFloat(r.qty_returned) || 0,
      }));
      const { queued } = await updateUnloadingItemsOffline(id, payload);
      toast(queued ? 'Saved offline — will sync when online' : 'Quantities saved', 'success');
      if (!queued) await load();
    } catch (e) {
      toast(e.response?.data?.message || e.message || 'Save failed', 'error');
    } finally { setBusy(false); }
  };

  const approve = async () => {
    if (!isOnline) {
      toast('Approve requires an internet connection', 'warning');
      return;
    }
    setShowApproveConfirm(false);
    setBusy(true);
    try {
      await unloadingApi.approve(id);
      toast('Unloading approved — stock returned to marketing store', 'success');
      await load();
    } catch (e) {
      toast(e.response?.data?.message || 'Approve failed', 'error');
    } finally { setBusy(false); }
  };

  const cancel = async () => {
    setShowCancelConfirm(false);
    setBusy(true);
    try {
      await unloadingApi.cancel(id);
      toast('Unloading cancelled', 'warning');
      await load();
    } catch (e) {
      toast(e.response?.data?.message || 'Cancel failed', 'error');
    } finally { setBusy(false); }
  };

  const handlePrint = async () => {
    if (!unloading) return;
    const rows = items.map((it, i) => {
      const inStock = Number(it.rep_stock_available ?? 0);
      const count   = Number(it.qty_returned ?? 0);
      const diff    = count - inStock;
      const diffStr = diff === 0 ? '0' : diff > 0 ? `+${diff}` : String(diff);
      const diffColor = diff === 0 ? '#16a34a' : diff < 0 ? '#dc2626' : '#d97706';
      const bg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
      return `<tr style="background:${bg}">
        <td style="border:1px solid #e2e8f0;padding:5px 8px;font-weight:600">${it.product_name}</td>
        <td style="border:1px solid #e2e8f0;padding:5px 8px;color:#64748b;font-family:monospace">${it.sku}</td>
        <td style="border:1px solid #e2e8f0;padding:5px 8px;text-align:right">${inStock.toFixed(3)}</td>
        <td style="border:1px solid #e2e8f0;padding:5px 8px;text-align:right;font-weight:700">${count.toFixed(3)}</td>
        <td style="border:1px solid #e2e8f0;padding:5px 8px;text-align:right;font-weight:700;color:${diffColor}">${diffStr}</td>
      </tr>`;
    }).join('');

    const brand = await ensureBrandingForPrint();
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${unloading.unloading_number}</title>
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
          <div style="font-size:15px;font-weight:700;margin-top:3px">Unloading — <span style="font-family:monospace">${unloading.unloading_number}</span></div>
          <div style="margin-top:6px;font-size:12px;color:#475569">
            <strong>Rep:</strong> ${unloading.salesperson_name || '—'}
            &nbsp;|&nbsp;<strong>Status:</strong> ${unloading.status}
            &nbsp;|&nbsp;<strong>Date:</strong> ${new Date(unloading.created_at).toLocaleDateString('en-LK')}
            ${unloading.notes ? `&nbsp;|&nbsp;<strong>Notes:</strong> ${unloading.notes}` : ''}
          </div>
          </div>
        </div>
        <button class="no-print" onclick="window.print()" style="background:#0f172a;color:#f8fafc;border:none;padding:9px 20px;border-radius:6px;font-size:12px;cursor:pointer;font-weight:700">Print / Save PDF</button>
      </div>
      <table><thead><tr>
        <th>Product</th><th>SKU</th>
        <th style="text-align:right">In Stock (System)</th>
        <th style="text-align:right">Count (Physical)</th>
        <th style="text-align:right">Status</th>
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

  if (error && !unloading) {
    return (
      <Layout title="Unloading">
        <p className="text-danger" style={{ marginBottom: 12 }}>{error}</p>
        <Link to="/unloadings" className="btn btn-ghost btn-sm">← Unloadings</Link>
      </Layout>
    );
  }

  const isDraft     = unloading?.status === 'draft';
  const isApproved  = unloading?.status === 'approved';
  const statusInfo  = STATUS_BADGE[unloading?.status] || { cls: 'badge-neutral', label: unloading?.status };

  return (
    <Layout title={unloading?.unloading_number || 'Unloading'}>
      <div style={{ marginBottom: 12 }}>
        <Link to="/unloadings" style={{ fontSize: 13, color: 'var(--text-3)' }}>← Unloadings</Link>
      </div>

      {unloading?.pendingSync && (
        <div className="alert alert-warning" style={{ marginBottom: 14 }}>
          Saved offline — will sync when back online. Approve and edit on server are available after sync.
        </div>
      )}

      {/* ── Cancel confirm overlay ── */}
      {showCancelConfirm && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setShowCancelConfirm(false)}>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 'var(--r-lg)', padding: 28, width: 400, maxWidth: '90vw', boxShadow: 'var(--shadow-xl)' }}>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 10 }}>Cancel Unloading?</div>
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 16 }}>
              This draft unloading will be cancelled. No stock changes will occur.
            </div>
            <div className="form-group" style={{ marginBottom: 16 }}>
              <label className="form-label">Message / Reason (optional)</label>
              <textarea className="form-textarea" rows={2} value={cancelMsg}
                onChange={e => setCancelMsg(e.target.value)} placeholder="Reason for cancellation…" />
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-danger" style={{ flex: 1 }} onClick={cancel} disabled={busy}>Cancel Unloading</button>
              <button className="btn btn-ghost" onClick={() => setShowCancelConfirm(false)}>Back</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Approve confirm overlay ── */}
      {showApproveConfirm && (
        <div className="overlay" onClick={e => e.target === e.currentTarget && setShowApproveConfirm(false)}>
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 'var(--r-lg)', padding: 28, width: 400, maxWidth: '90vw', boxShadow: 'var(--shadow-xl)' }}>
            <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 10 }}>Approve Unloading?</div>
            <div style={{ background: 'var(--surface-2)', borderRadius: 'var(--r-md)', padding: '10px 14px', marginBottom: 16, fontSize: 13, color: 'var(--text-2)' }}>
              Returned quantities will be deducted from <strong>{unloading?.salesperson_name}'s</strong> stock and added back to the <strong>Marketing store</strong>. This cannot be undone.
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={approve} disabled={busy}>
                {busy ? <><div className="spinner" />Approving…</> : 'OK — Approve'}
              </button>
              <button className="btn btn-ghost" onClick={() => setShowApproveConfirm(false)}>Back</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Summary card ── */}
      {unloading && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700 }} className="mono">{unloading.unloading_number}</h2>
                <span className={`badge ${statusInfo.cls}`}>{statusInfo.label}</span>
                {unloading.has_discrepancy && (
                  <span className="badge badge-warning">Discrepancy</span>
                )}
              </div>
              <div style={{ marginTop: 8, display: 'flex', gap: 20, flexWrap: 'wrap', fontSize: 13, color: 'var(--text-2)' }}>
                {unloading.salesperson_name && <span><strong>Rep:</strong> {unloading.salesperson_name}</span>}
                {unloading.sheet_number
                  ? <span><strong>Loading Sheet:</strong> {unloading.sheet_number}</span>
                  : <span style={{ color: 'var(--text-3)', fontSize: 12 }}>Direct stock unloading</span>}
                <span><strong>Date:</strong> {new Date(unloading.created_at).toLocaleDateString('en-LK')}</span>
              </div>
              {unloading.notes && (
                <div style={{ marginTop: 6, fontSize: 13, color: 'var(--text-2)' }}>
                  <strong>Notes:</strong> {unloading.notes}
                </div>
              )}
            </div>

            {/* Action buttons */}
            {canOps && isDraft && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-end' }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                    style={{ color: 'var(--danger)', border: '1px solid var(--danger)' }}
                    onClick={() => setShowCancelConfirm(true)}>
                    Cancel Unloading
                  </button>
                </div>
                {/* Approve row */}
                {canApproveUnloading && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span style={{ fontSize: 12, color: 'var(--text-3)' }}>For Approval:</span>
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy}
                    onClick={() => setShowApproveConfirm(true)}>
                    Approve
                  </button>
                </div>
                )}
              </div>
            )}
          </div>

          {/* Print / Export strip */}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <button onClick={handlePrint} className="btn btn-ghost btn-sm">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
              Print / PDF
            </button>
            <button disabled={dlXlsx} className="btn btn-ghost btn-sm"
              onClick={async () => {
                setDlXlsx(true);
                try { await downloadFile(`/api/unloadings/${id}/export.xlsx`, `${unloading.unloading_number}.xlsx`); }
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

      {/* ── Stock count table ── */}
      <div className="card" style={{ padding: 0, overflow: 'hidden', marginBottom: 16 }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
          <span className="card-title">Stock Count</span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Product</th>
                <th>SKU</th>
                <th style={{ textAlign: 'right' }}>In Stock (System)</th>
                <th style={{ textAlign: 'right' }}>
                  Count
                  <span style={{ display: 'block', fontSize: 10, fontWeight: 400, color: 'rgba(255,255,255,0.6)', marginTop: 1 }}>physical</span>
                </th>
                <th style={{ textAlign: 'right' }}>
                  Status
                  <span style={{ display: 'block', fontSize: 10, fontWeight: 400, color: 'rgba(255,255,255,0.6)', marginTop: 1 }}>auto</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 ? (
                <tr><td colSpan={5} className="table-empty">No items</td></tr>
              ) : items.map(it => (
                <tr key={it.id}>
                  <td className="text-strong">{it.product_name}</td>
                  <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{it.sku}</td>
                  <td style={{ textAlign: 'right', color: 'var(--text-2)', fontWeight: 600 }}>
                    {Number(it.rep_stock_available ?? 0).toFixed(3)}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    {canEditDraft ? (
                      <input
                        type="number" min="0" step="0.001"
                        className="form-input"
                        style={{ width: 110, textAlign: 'right' }}
                        value={qtyVal(it)}
                        onChange={e => setQty(it.product_id, e.target.value)}
                      />
                    ) : (
                      <span style={{ fontWeight: 700 }}>{Number(it.qty_returned ?? 0).toFixed(3)}</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <StatusDiff
                      returned={it.qty_returned ?? 0}
                      available={it.rep_stock_available ?? 0}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Save button inside card footer when draft */}
        {canEditDraft && (
          <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-warning"
              disabled={busy}
              style={{ background: 'var(--warning)', color: '#000', fontWeight: 700 }}
              onClick={saveItems}>
              {busy ? <><div className="spinner" />Saving…</> : 'Save draft'}
            </button>
          </div>
        )}
      </div>

      {/* ── REP Wise Full Unloading Report note ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', fontSize: 13, color: 'var(--text-3)', borderTop: '1px solid var(--border)' }}>
        <span style={{ fontWeight: 600, color: 'var(--text-2)' }}>* Rep Wise Full Unloading Report</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={handlePrint} className="btn btn-ghost btn-sm">Print PDF</button>
          <button disabled={dlXlsx} className="btn btn-ghost btn-sm"
            onClick={async () => {
              setDlXlsx(true);
              try { await downloadFile(`/api/unloadings/${id}/export.xlsx`, `${unloading?.unloading_number}.xlsx`); }
              catch { toast('Download failed', 'error'); }
              finally { setDlXlsx(false); }
            }}>
            {dlXlsx ? '…' : 'Print Excel'}
          </button>
        </div>
      </div>
    </Layout>
  );
}
