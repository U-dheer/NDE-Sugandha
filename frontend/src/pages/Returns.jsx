import { useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useConfirm } from '../components/ConfirmDialog';
import { customerReturnsApi, repShopReturnsApi } from '../services/day9';
import { salespersonApi, shopApi } from '../services/day7';
import { useAuth } from '../context/AuthContext';
import { financeOutletName, downloadBlob } from './financeShared';

const STATUS_BADGE = {
  pending:  'badge-warning',
  approved: 'badge-success',
  rejected: 'badge-neutral',
};

/** Settlement status for a rep shop return: Open (pending) vs Settled (full/part/advance-only). */
function settleStatus(r) {
  if (r.status === 'pending')  return { label: 'Open',     cls: 'badge-warning' };
  if (r.status === 'rejected') return { label: 'Rejected', cls: 'badge-neutral' };
  const total   = Number(r.total_amount || 0);
  const settled = Number(r.settled_amount || 0);
  if (settled <= 0.01)            return { label: 'Settled (Advance)', cls: 'badge-info' };
  if (settled >= total - 0.01)    return { label: 'Settled (Full)',    cls: 'badge-success' };
  return { label: 'Settled (Part)', cls: 'badge-warning' };
}

export default function Returns() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const [rows,    setRows]    = useState([]);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const [search,    setSearch]    = useState('');
  const [status,    setStatus]    = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate,   setEndDate]   = useState('');
  const [page,      setPage]      = useState(1);
  const [rpp,       setRpp]       = useState(10);
  const [rejectModal, setRejectModal] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  useEffect(() => {
    setLoading(true);
    customerReturnsApi.list({})
      .then(res => setRows(res.data.returns || []))
      .catch(ex => setError(ex.response?.data?.message || 'Failed to load'))
      .finally(() => setLoading(false));
  }, []);

  const canDelete = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant' || user?.role === 'warehouse';
  const canReviewRepShop = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant' || user?.role === 'warehouse';
  const canSeeRepShop = ['admin', 'accountant', 'warehouse', 'sales_rep', 'agent'].includes(user?.role);

  const [repShopRows, setRepShopRows] = useState([]);
  const [repShopLoading, setRepShopLoading] = useState(false);
  const [repShopErr, setRepShopErr] = useState('');
  const [repDetail, setRepDetail] = useState(null);
  const [repFilterId, setRepFilterId] = useState('');
  const [shopFilterId, setShopFilterId] = useState('');
  const [repOptions, setRepOptions] = useState([]);
  const [shopOptions, setShopOptions] = useState([]);
  const [cancelModal, setCancelModal] = useState(null);
  const [cancelReason, setCancelReason] = useState('');

  function currentMonthRange() {
    const d = new Date();
    const y = d.getFullYear(), m = d.getMonth();
    return {
      start: new Date(y, m, 1).toISOString().slice(0, 10),
      end:   new Date(y, m + 1, 0).toISOString().slice(0, 10),
    };
  }
  const _cm = currentMonthRange();
  const [repStartDate, setRepStartDate] = useState(_cm.start);
  const [repEndDate,   setRepEndDate]   = useState(_cm.end);
  const [repSearch,    setRepSearch]    = useState('');

  const refreshRepShopRows = () => {
    if (!canSeeRepShop) return Promise.resolve();
    setRepShopLoading(true);
    setRepShopErr('');
    const params = { limit: 500 };
    if (canReviewRepShop && repFilterId) params.salespersonId = repFilterId;
    if (shopFilterId) params.shopId = shopFilterId;
    if (repStartDate) params.startDate = repStartDate;
    if (repEndDate)   params.endDate   = repEndDate;
    return repShopReturnsApi
      .list(params)
      .then((res) => setRepShopRows(res.data?.returns || []))
      .catch((ex) => setRepShopErr(ex.response?.data?.message || 'Failed to load rep shop returns'))
      .finally(() => setRepShopLoading(false));
  };

  useEffect(() => {
    if (!canSeeRepShop) return;
    refreshRepShopRows();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSeeRepShop, repFilterId, shopFilterId, repStartDate, repEndDate]); // eslint-disable-line

  useEffect(() => {
    if (!canReviewRepShop) return;
    salespersonApi.list({ is_active: 'true' }).then((r) => setRepOptions(r.data.salespersons || [])).catch(() => {});
  }, [canReviewRepShop]);

  useEffect(() => {
    if (!canSeeRepShop) return;
    shopApi.list({ is_active: 'true' }).then((r) => setShopOptions(r.data.shops || [])).catch(() => {});
  }, [canSeeRepShop]);

  const onApproveRepShop = async (id) => {
    const ok = await confirm({ title: 'Approve Return', message: 'Approve this rep shop return? Stock will be added to the rep van and credit will be applied.', confirmLabel: 'Approve', variant: 'primary' });
    if (!ok) return;
    setRepShopErr('');
    try {
      await repShopReturnsApi.approve(id);
      await refreshRepShopRows();
      setRepDetail((d) => (d && d.ret?.id === id ? null : d));
    } catch (ex) {
      setRepShopErr(ex.response?.data?.message || 'Approve failed');
    }
  };

  const onRejectRepShop = (id) => {
    setRejectReason('');
    setRejectModal(id);
  };

  const onCancelRepShop = (id) => {
    setCancelReason('');
    setCancelModal(id);
  };

  const [printingPdf, setPrintingPdf] = useState(false);
  const [handoverLoading, setHandoverLoading] = useState(false);
  const [processModal, setProcessModal] = useState(null); // { returnId, returnNumber, lines: [{id, product_name, qty_total, usableQty, damagedQty}] }
  const [processLoading, setProcessLoading] = useState(false);
  const [unloadingSheetModal, setUnloadingSheetModal] = useState(false);
  const [unloadingData, setUnloadingData] = useState([]);
  const [unloadingLoading, setUnloadingLoading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const onPrintRepShop = async (id, returnNumber) => {
    setPrintingPdf(true);
    setRepShopErr('');
    try {
      const res = await repShopReturnsApi.getPdfBlob(id);
      downloadBlob(res.data, `${returnNumber || 'return'}.pdf`);
    } catch (ex) {
      setRepShopErr(ex.response?.data?.message || 'Print failed');
    } finally {
      setPrintingPdf(false);
    }
  };

  const onHandoverReturn = async (id) => {
    setHandoverLoading(true);
    setRepShopErr('');
    try {
      await repShopReturnsApi.handover(id);
      await refreshRepShopRows();
      setRepDetail(d => d && d.ret?.id === id
        ? { ...d, ret: { ...d.ret, handover_status: 'handovered', handovered_at: new Date().toISOString() } }
        : d);
    } catch (ex) {
      setRepShopErr(ex.response?.data?.message || 'Handover failed');
    } finally {
      setHandoverLoading(false);
    }
  };

  const openProcessModal = (detail) => {
    setRepShopErr('');
    const isNewFlow = (detail.lines || []).some(l => l.condition);
    setProcessModal({
      returnId: detail.ret.id,
      returnNumber: detail.ret.return_number,
      isNewFlow,
      lines: (detail.lines || []).map(l => {
        const condition = l.condition || null;
        const defaultAction = condition === 'good' ? 'marketing' : 'dispose';
        return {
          id: l.id,
          product_name: l.product_name,
          sku: l.sku,
          qty_total: Number(l.qty_total),
          condition,
          // new flow
          action: defaultAction,
          // old flow (backward compat)
          usableQty: String(l.qty_total),
          damagedQty: '0',
        };
      }),
    });
  };

  const onSubmitProcess = async () => {
    if (!processModal) return;
    setProcessLoading(true);
    setRepShopErr('');
    try {
      const lines = processModal.isNewFlow
        ? processModal.lines.map(l => ({ lineId: l.id, action: l.action }))
        : processModal.lines.map(l => ({
            lineId: l.id,
            usableQty: Number(l.usableQty) || 0,
            damagedQty: Number(l.damagedQty) || 0,
          }));
      await repShopReturnsApi.process(processModal.returnId, lines);
      setProcessModal(null);
      await refreshRepShopRows();
      setRepDetail(d =>
        d && d.ret?.id === processModal.returnId
          ? { ...d, ret: { ...d.ret, processing_status: 'processed' } }
          : d
      );
    } catch (ex) {
      setRepShopErr(ex.response?.data?.message || 'Processing failed');
    } finally {
      setProcessLoading(false);
    }
  };

  const openUnloadingSheet = async () => {
    setUnloadingSheetModal(true);
    setUnloadingLoading(true);
    try {
      const params = {};
      if (repStartDate) params.startDate = repStartDate;
      if (repEndDate)   params.endDate   = repEndDate;
      if (canReviewRepShop && repFilterId) params.salespersonId = repFilterId;
      if (shopFilterId) params.shopId = shopFilterId;
      const res = await repShopReturnsApi.getUnloadingSheet(params);
      setUnloadingData(res.data?.returns || []);
    } catch (ex) {
      setRepShopErr(ex.response?.data?.message || 'Failed to load unloading sheet');
      setUnloadingSheetModal(false);
    } finally {
      setUnloadingLoading(false);
    }
  };

  const downloadUnloadingPdf = async () => {
    setDownloadingPdf(true);
    setRepShopErr('');
    try {
      const params = {};
      if (repStartDate) params.startDate = repStartDate;
      if (repEndDate)   params.endDate   = repEndDate;
      if (canReviewRepShop && repFilterId) params.salespersonId = repFilterId;
      if (shopFilterId) params.shopId = shopFilterId;
      const res = await repShopReturnsApi.getUnloadingSheetPdf(params);
      const rangeLabel = repStartDate || repEndDate ? `${repStartDate || ''}_${repEndDate || ''}` : 'export';
      downloadBlob(res.data, `unloading-sheet-${rangeLabel}.pdf`);
    } catch (ex) {
      setRepShopErr(ex.response?.data?.message || 'PDF download failed');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const downloadUnloadingCsv = () => {
    if (!unloadingData.length) return;
    const header = ['Return #', 'Date', 'Shop', 'Rep', 'Product', 'SKU', 'Qty', 'Reason', 'Handover'];
    const csvRows = [];
    for (const r of unloadingData) {
      for (const l of (r.lines || [])) {
        csvRows.push([
          r.return_number || '',
          new Date(r.created_at).toLocaleDateString('en-GB'),
          r.shop_name || '',
          r.rep_name  || '',
          l.product_name || '',
          l.sku || '',
          l.qty_total,
          l.reason || '',
          r.handover_status === 'handovered' ? 'Handovered' : 'Open',
        ]);
      }
    }
    const csv = [header, ...csvRows]
      .map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `unloading-sheet-${repStartDate || ''}_${repEndDate || 'export'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  async function openRepShopDetail(id) {
    setRepShopErr('');
    try {
      const res = await repShopReturnsApi.get(id);
      setRepDetail({
        ret: res.data.return,
        lines: res.data.lines || [],
        settlements: res.data.settlements || [],
        advanceAdded: res.data.advanceAdded || 0,
      });
    } catch (ex) {
      setRepShopErr(ex.response?.data?.message || 'Failed to load return');
    }
  }

  const onDelete = async (id) => {
    const ok = await confirm({ title: 'Delete Return', message: 'This return record will be permanently deleted.', confirmLabel: 'Delete', variant: 'danger' });
    if (!ok) return;
    setError('');
    try {
      await customerReturnsApi.remove(id);
      const res = await customerReturnsApi.list({});
      setRows(res.data.returns || []);
    } catch (ex) {
      setError(ex.response?.data?.message || 'Delete failed');
    }
  };

  const filtered = useMemo(() =>
    rows
      .filter(r => !status || r.status === status)
      .filter(r => {
        if (!startDate && !endDate) return true;
        const d = (r.created_at || '').slice(0, 10);
        if (startDate && d < startDate) return false;
        if (endDate   && d > endDate)   return false;
        return true;
      })
      .filter(r =>
        `${r.invoice_number} ${r.shop_name || r.customer_name || ''} ${r.return_type}`.toLowerCase().includes(search.toLowerCase())
      ),
    [rows, search, status, startDate, endDate]
  );
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  function exportReturnsExcel() {
    const data = filtered.map(r => ({
      'Date':          (r.created_at || '').slice(0, 10),
      'Invoice #':     r.invoice_number || '',
      'Shop':          r.shop_name || r.customer_name || '',
      'Return Type':   r.return_type || '',
      'Status':        r.status || '',
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Returns');
    XLSX.writeFile(wb, `returns_${startDate || 'all'}_${endDate || 'all'}.xlsx`);
  }

  function printHandoverReport() {
    const dateLabel = startDate || endDate
      ? ` (${startDate || '—'} to ${endDate || '—'})`
      : '';
    const rowsHtml = filtered.map((r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${(r.created_at || '').slice(0, 10)}</td>
        <td>${r.invoice_number || ''}</td>
        <td>${r.shop_name || r.customer_name || ''}</td>
        <td style="text-transform:capitalize">${(r.return_type || '').replace('_', ' ')}</td>
        <td style="text-transform:capitalize">${r.status || ''}</td>
        <td style="width:120px">&nbsp;</td>
      </tr>`).join('');
    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html><html><head><title>Returns Handover Report</title>
      <style>
        body { font-family: Arial, sans-serif; font-size: 11px; margin: 20px; color: #111; }
        h2 { font-size: 14px; margin: 0 0 4px; }
        p  { font-size: 11px; color: #555; margin: 0 0 12px; }
        table { width: 100%; border-collapse: collapse; }
        th, td { border: 1px solid #ccc; padding: 5px 8px; text-align: left; }
        th { background: #1e3a5f; color: #fff; font-size: 10px; }
        tr:nth-child(even) td { background: #f5f5f5; }
        .sig { margin-top: 40px; display: flex; gap: 60px; }
        .sig-box { flex: 1; border-top: 1px solid #000; padding-top: 6px; font-size: 11px; }
        @media print { @page { margin: 15mm; } }
      </style></head><body>
      <h2>Returns Handover Report${dateLabel}</h2>
      <p>${filtered.length} record(s) &nbsp;·&nbsp; Printed: ${new Date().toLocaleString('en-GB')}</p>
      <table>
        <thead><tr>
          <th>#</th><th>Date</th><th>Invoice #</th><th>Shop</th><th>Type</th><th>Status</th><th>Signature</th>
        </tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="sig">
        <div class="sig-box">Prepared by: ___________________________</div>
        <div class="sig-box">Received by: ___________________________</div>
        <div class="sig-box">Date: ___________________________</div>
      </div>
      <script>window.onload = function(){ window.print(); }</script>
      </body></html>`);
    win.document.close();
  }

  return (
    <Layout title="Customer Returns">

      {/* Reject reason modal */}
      {rejectModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(11,15,26,0.8)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
          onClick={e => e.target === e.currentTarget && setRejectModal(null)}>
          <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: 18, padding: 28, width: '100%', maxWidth: 400, boxShadow: '0 32px 80px rgba(0,0,0,0.55)' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 700 }}>Reject Return</h3>
            <p style={{ fontSize: 14, color: 'var(--text-2)', margin: '0 0 16px' }}>Enter a reason for rejection (required).</p>
            <textarea className="form-textarea" rows={3} placeholder="Rejection reason…" value={rejectReason} onChange={e => setRejectReason(e.target.value)} style={{ width: '100%', boxSizing: 'border-box' }} />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
              <button className="btn btn-ghost" onClick={() => { setRejectModal(null); setRejectReason(''); }}>Cancel</button>
              <button className="btn btn-primary" disabled={!rejectReason.trim()}
                onClick={async () => {
                  const id = rejectModal;
                  const reason = rejectReason.trim();
                  setRejectModal(null); setRejectReason('');
                  setRepShopErr('');
                  try {
                    await repShopReturnsApi.reject(id, reason);
                    await refreshRepShopRows();
                    setRepDetail(d => (d && d.ret?.id === id ? null : d));
                  } catch (ex) {
                    setRepShopErr(ex.response?.data?.message || 'Reject failed');
                  }
                }}>Reject</button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel reason modal */}
      {cancelModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 200, background: 'rgba(11,15,26,0.8)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
          onClick={e => e.target === e.currentTarget && setCancelModal(null)}>
          <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: 18, padding: 28, width: '100%', maxWidth: 400, boxShadow: '0 32px 80px rgba(0,0,0,0.55)' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 700 }}>Cancel Return</h3>
            <p style={{ fontSize: 14, color: 'var(--text-2)', margin: '0 0 16px' }}>
              Remove this return from the admin list. This does not reverse van stock or customer credits already posted. Enter a reason (required).
            </p>
            <textarea className="form-textarea" rows={3} placeholder="Cancellation reason…" value={cancelReason} onChange={e => setCancelReason(e.target.value)} style={{ width: '100%', boxSizing: 'border-box' }} />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
              <button className="btn btn-ghost" onClick={() => { setCancelModal(null); setCancelReason(''); }}>Back</button>
              <button className="btn btn-danger" disabled={!cancelReason.trim()}
                onClick={async () => {
                  const id = cancelModal;
                  const reason = cancelReason.trim();
                  setCancelModal(null); setCancelReason('');
                  setRepShopErr('');
                  try {
                    await repShopReturnsApi.remove(id, reason);
                    await refreshRepShopRows();
                    setRepDetail(d => (d && d.ret?.id === id ? null : d));
                  } catch (ex) {
                    setRepShopErr(ex.response?.data?.message || 'Cancel failed');
                  }
                }}>Cancel Return</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>Customer Returns</h2>
          <p>Product return requests and credit notes</p>
        </div>
        <Link to="/returns/new" className="btn btn-primary">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          New Return
        </Link>
      </div>

      {error && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}
      {repShopErr && <div className="alert alert-error" style={{ marginBottom: 16 }}>{repShopErr}</div>}

      {canSeeRepShop && (
        <div className="card" style={{ padding: '14px 16px', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Rep shop returns (field)</h3>
            {canReviewRepShop && (
              <button className="btn btn-ghost btn-sm" onClick={openUnloadingSheet}>
                Unloading Sheet
              </button>
            )}
          </div>
          <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-2)' }}>
            New returns post immediately: credit note, invoice settlement, and any remainder on customer advance. Reps enter a free-text reason; use View/Details for full line detail. Cancel only hides the row — it does not undo stock or credits.
          </p>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12, alignItems: 'flex-end' }}>
            <div style={{ position: 'relative', flex: '1 1 200px' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
                <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
              <input className="form-input" placeholder="Search shop, rep, return #…" value={repSearch}
                onChange={e => setRepSearch(e.target.value)} style={{ paddingLeft: 32 }} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ fontSize: 11 }}>From</label>
              <input type="date" className="form-input" style={{ minWidth: 150 }} value={repStartDate}
                onChange={(e) => setRepStartDate(e.target.value)} />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label" style={{ fontSize: 11 }}>To</label>
              <input type="date" className="form-input" style={{ minWidth: 150 }} value={repEndDate}
                onChange={(e) => setRepEndDate(e.target.value)} />
            </div>
            {canReviewRepShop && (
              <select className="form-select" style={{ minWidth: 180 }} value={repFilterId}
                onChange={(e) => setRepFilterId(e.target.value)}>
                <option value="">All Reps</option>
                {repOptions.map((rp) => (
                  <option key={rp.id} value={rp.id}>{rp.full_name || rp.username}{rp.rep_number ? ` (#${rp.rep_number})` : ''}</option>
                ))}
              </select>
            )}
            <select className="form-select" style={{ minWidth: 180 }} value={shopFilterId}
              onChange={(e) => setShopFilterId(e.target.value)}>
              <option value="">All Shops</option>
              {shopOptions.map((sh) => (
                <option key={sh.id} value={sh.id}>{sh.name}</option>
              ))}
            </select>
          </div>

          {repShopLoading ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-3)' }}>
              <div className="spinner" /> Loading…
            </div>
          ) : repShopRows.length === 0 ? (
            <div style={{ fontSize: 13, color: 'var(--text-3)' }}>No rep shop returns yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Return #</th>
                    <th>Shop</th>
                    {!repFilterId && <th>Rep</th>}
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Reason</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {repShopRows
                    .filter((r) => !status || r.status === status)
                    .filter((r) =>
                      `${r.return_number || ''} ${r.shop_name || ''} ${r.rep_name || ''} ${r.products_summary || ''} ${r.rep_notes || ''}`
                        .toLowerCase()
                        .includes(repSearch.toLowerCase())
                    )
                    .map((r) => {
                      const st = settleStatus(r);
                      const isSettled = r.status === 'approved';
                      return (
                      <tr key={`rpr-${r.id}`}>
                        <td className="mono text-strong">{r.return_number}</td>
                        <td>{r.shop_name}</td>
                        {!repFilterId && <td style={{ fontSize: 13 }}>{r.rep_name || '—'}</td>}
                        <td>Rs {Number(r.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                        <td>
                          <span className={`badge ${st.cls}`}>{st.label}</span>
                          {r.status === 'approved' && (
                            <div style={{ marginTop: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span className={`badge ${r.handover_status === 'handovered' ? 'badge-success' : 'badge-neutral'}`} style={{ fontSize: 10 }}>
                                {r.handover_status === 'handovered' ? '✓ Handovered' : '○ Open'}
                              </span>
                              {r.handover_status === 'handovered' && (
                                <span className={`badge ${r.processing_status === 'processed' ? 'badge-success' : 'badge-warning'}`} style={{ fontSize: 10 }}>
                                  {r.processing_status === 'processed' ? '✓ Processed' : '⏳ Pending Process'}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td style={{ fontSize: 12, maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.rep_notes || ''}>
                          {r.rep_notes ? (String(r.rep_notes).length > 48 ? `${String(r.rep_notes).slice(0, 48)}…` : r.rep_notes) : '—'}
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => openRepShopDetail(r.id)}>
                            {isSettled ? 'Details' : 'View'}
                          </button>
                          {isSettled && (
                            <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 4 }} disabled={printingPdf}
                              onClick={() => onPrintRepShop(r.id, r.return_number)}>
                              Print
                            </button>
                          )}
                          {canReviewRepShop && isSettled && r.handover_status !== 'handovered' && (
                            <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 4 }}
                              disabled={handoverLoading} onClick={() => onHandoverReturn(r.id)}
                              title="Mark goods received at Finished Goods Store">
                              Handover
                            </button>
                          )}
                          {canReviewRepShop && r.status === 'pending' && (
                            <>
                              <button type="button" className="btn btn-primary btn-sm" style={{ marginLeft: 4 }} onClick={() => onApproveRepShop(r.id)}>
                                Approve
                              </button>
                              <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 4 }} onClick={() => onRejectRepShop(r.id)}>
                                Reject
                              </button>
                            </>
                          )}
                          {canReviewRepShop && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ marginLeft: 4, color: 'var(--danger, #b91c1c)' }}
                              onClick={() => onCancelRepShop(r.id)}
                              title="Cancel — removes from list, reason required"
                            >
                              Cancel
                            </button>
                          )}
                        </td>
                      </tr>
                    );})}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {repDetail && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15,23,42,0.45)',
            zIndex: 300,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => setRepDetail(null)}
        >
          <div
            className="card"
            role="dialog"
            aria-modal="true"
            style={{ maxWidth: 640, width: '100%', maxHeight: '90vh', overflow: 'auto', padding: 20 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Rep shop return</div>
                <h3 style={{ margin: '4px 0 0', fontSize: 20 }} className="mono">{repDetail.ret.return_number}</h3>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {repDetail.ret.status === 'approved' && (
                  <button type="button" className="btn btn-secondary btn-sm" disabled={printingPdf}
                    onClick={() => onPrintRepShop(repDetail.ret.id, repDetail.ret.credit_note_number || repDetail.ret.return_number)}>
                    {printingPdf ? 'Preparing…' : 'Print'}
                  </button>
                )}
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRepDetail(null)}>
                  Close
                </button>
              </div>
            </div>
            <div style={{ fontSize: 14, marginBottom: 6 }}>
              <strong>{repDetail.ret.shop_name}</strong>
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 4 }}>
              Rep: {repDetail.ret.created_by_name || '—'} · Created {repDetail.ret.created_at?.slice(0, 19)?.replace('T', ' ')}
            </div>
            {repDetail.ret.credit_note_number && (
              <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 12 }}>
                Credit note: <span className="mono">{repDetail.ret.credit_note_number}</span>
              </div>
            )}
            {repDetail.ret.rep_notes && (
              <div style={{ marginBottom: 14, padding: 12, background: 'var(--surface-2)', borderRadius: 8 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-2)', marginBottom: 4 }}>Reason</div>
                <div style={{ whiteSpace: 'pre-wrap', fontSize: 14 }}>{repDetail.ret.rep_notes}</div>
              </div>
            )}
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Lines</div>
            <div className="table-wrap">
              <table className="table" style={{ fontSize: 13 }}>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>SKU</th>
                    <th>Qty</th>
                    <th>MRP</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {(repDetail.lines || []).map((l) => (
                    <tr key={l.id}>
                      <td>{l.product_name}</td>
                      <td className="mono">{l.sku}</td>
                      <td>{l.qty_total}</td>
                      <td>Rs {Number(l.mrp_applied || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                      <td>Rs {Number(l.line_value || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14, fontSize: 16, fontWeight: 700 }}>
              <span>Total</span>
              <span>Rs {Number(repDetail.ret.total_amount || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
            </div>

            {repDetail.ret.status === 'approved' && (
              <div style={{ marginTop: 18 }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Settlement History</div>
                {(repDetail.settlements || []).length === 0 && !(repDetail.advanceAdded > 0.01) && (
                  <div style={{ fontSize: 13, color: 'var(--text-3)' }}>No settlement details found.</div>
                )}
                {(repDetail.settlements || []).length > 0 && (
                  <div className="table-wrap">
                    <table className="table" style={{ fontSize: 13 }}>
                      <thead>
                        <tr>
                          <th>Invoice</th>
                          <th>Invoice Date</th>
                          <th>Invoice Status</th>
                          <th style={{ textAlign: 'right' }}>Applied</th>
                        </tr>
                      </thead>
                      <tbody>
                        {repDetail.settlements.map((s, i) => (
                          <tr key={i}>
                            <td className="mono">{s.invoice_number}</td>
                            <td className="mono" style={{ fontSize: 12 }}>{s.invoice_date?.slice(0, 10)}</td>
                            <td style={{ textTransform: 'capitalize' }}>{s.invoice_status}</td>
                            <td style={{ textAlign: 'right' }}>Rs {Number(s.amount_applied || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {repDetail.advanceAdded > 0.01 && (
                  <div style={{ marginTop: 8, fontSize: 13, color: 'var(--text-2)' }}>
                    Sent to customer advance balance: <strong>Rs {Number(repDetail.advanceAdded).toLocaleString(undefined, { minimumFractionDigits: 2 })}</strong>
                  </div>
                )}
              </div>
            )}

            {canReviewRepShop && (
              <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {repDetail.ret.status === 'pending' && (
                  <>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => onApproveRepShop(repDetail.ret.id)}>
                      Approve
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => onRejectRepShop(repDetail.ret.id)}>
                      Reject
                    </button>
                  </>
                )}
                {repDetail.ret.status === 'approved' && (
                  repDetail.ret.handover_status === 'handovered' ? (
                    <>
                      <span className="badge badge-success" style={{ fontSize: 12, padding: '4px 10px' }}>✓ Handovered</span>
                      {repDetail.ret.processing_status === 'processed' ? (
                        <span className="badge badge-success" style={{ fontSize: 12, padding: '4px 10px' }}>✓ Processed</span>
                      ) : (
                        <button type="button" className="btn btn-primary btn-sm"
                          onClick={() => openProcessModal(repDetail)}
                          title="Record usable/damaged qty and move usable stock to marketing store">
                          Process Goods
                        </button>
                      )}
                    </>
                  ) : (
                    <button type="button" className="btn btn-primary btn-sm" disabled={handoverLoading}
                      onClick={() => onHandoverReturn(repDetail.ret.id)}
                      title="Mark physical goods received at Finished Goods Store">
                      {handoverLoading ? 'Saving…' : '✓ Mark Handover'}
                    </button>
                  )
                )}
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ color: '#b91c1c' }}
                  onClick={() => onCancelRepShop(repDetail.ret.id)}
                >
                  Cancel return
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Filters ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input className="form-input" placeholder="Search by Rtn No, shop or invoice…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }} style={{ paddingLeft: 32 }} />
          </div>
          <input type="date" className="form-input" style={{ flex: '0 0 150px' }} value={startDate}
            onChange={e => { setStartDate(e.target.value); setPage(1); }} title="From date" />
          <input type="date" className="form-input" style={{ flex: '0 0 150px' }} value={endDate}
            onChange={e => { setEndDate(e.target.value); setPage(1); }} title="To date" />
          <select className="form-select" style={{ flex: '0 0 160px' }} value={status}
            onChange={e => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-3)', flex: 1 }}>
            {filtered.length} record{filtered.length !== 1 ? 's' : ''}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={exportReturnsExcel}>↓ Excel</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={printHandoverReport}>↓ Handover Report</button>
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
                    <th>Invoice</th>
                    <th>Shop</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th>Created</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={6} className="table-empty">
                      {search || status ? 'No returns match your filters' : 'No returns yet'}
                    </td></tr>
                  ) : paged.map(r => (
                    <tr key={r.id}
                      onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                      <td className="mono text-strong">{r.invoice_number}</td>
                      <td>{financeOutletName(r)}</td>
                      <td style={{ textTransform: 'capitalize' }}>{r.return_type?.replace('_', ' ')}</td>
                      <td><span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span></td>
                      <td className="mono" style={{ fontSize: 12 }}>{r.created_at?.slice(0, 10)}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <Link to={`/returns/${r.id}`} className="btn btn-ghost btn-sm">View</Link>
                        {canDelete && r.status === 'pending' && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => onDelete(r.id)}
                            title="Delete return"
                            aria-label="Delete return"
                            style={{ marginLeft: 6 }}
                          >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="3 6 5 6 21 6"/>
                              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                              <path d="M10 11v6M14 11v6"/>
                              <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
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
              {search || status ? 'No returns match your filters' : 'No returns yet'}
            </div>
          ) : (
            <>
              <div className="supplier-cards">
                {paged.map(r => (
                  <div key={r.id} className="supplier-card"
                    style={{ borderLeft: `3px solid ${r.status === 'approved' ? 'var(--success)' : r.status === 'rejected' ? 'var(--danger)' : 'var(--warning)'}` }}>
                    <div className="supplier-card-header">
                      <Link to={`/returns/${r.id}`} className="supplier-card-name mono" style={{ textDecoration: 'none', color: 'inherit' }}>{r.invoice_number}</Link>
                      <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span>
                    </div>
                    <div className="supplier-card-row"><span className="label">Shop</span><span>{financeOutletName(r)}</span></div>
                    <div className="supplier-card-row"><span className="label">Type</span><span style={{ textTransform: 'capitalize' }}>{r.return_type?.replace('_', ' ')}</span></div>
                    <div className="supplier-card-row"><span className="label">Created</span><span className="mono" style={{ fontSize: 12 }}>{r.created_at?.slice(0, 10)}</span></div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <Link to={`/returns/${r.id}`} className="btn btn-ghost btn-sm">View</Link>
                      {canDelete && r.status === 'pending' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onDelete(r.id)}
                          title="Delete return"
                          aria-label="Delete return"
                        >
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <polyline points="3 6 5 6 21 6"/>
                            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
                            <path d="M10 11v6M14 11v6"/>
                            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                          </svg>
                        </button>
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
      {/* ── Process Goods Modal ── */}
      {processModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 500, background: 'rgba(11,15,26,0.8)', backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflowY: 'auto' }}
          onClick={e => e.target === e.currentTarget && !processLoading && setProcessModal(null)}>
          <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: 18, padding: 24, width: '100%', maxWidth: 660, boxShadow: '0 32px 80px rgba(0,0,0,0.55)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Process Returned Goods</h3>
                <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 3 }} className="mono">{processModal.returnNumber}</div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => setProcessModal(null)} disabled={processLoading}>Close</button>
            </div>

            {processModal.isNewFlow ? (
              /* ── NEW FLOW: condition-based ── */
              <>
                <p style={{ fontSize: 13, color: 'var(--text-2)', margin: '0 0 16px' }}>
                  Rep has marked the condition of each item. Confirm or change the destination for each line.
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {processModal.lines.map((l, idx) => {
                    const condColor = l.condition === 'good' ? '#059669' : l.condition === 'damage' ? '#d97706' : '#dc2626';
                    const condBg    = l.condition === 'good' ? '#d1fae5' : l.condition === 'damage' ? '#fef3c7' : '#fee2e2';
                    const condLabel = l.condition === 'good' ? 'Good' : l.condition === 'damage' ? 'Damage' : 'Expire/Other';
                    return (
                      <div key={l.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 14 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: 14 }}>{l.product_name}</div>
                            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>{l.sku} · Qty: <strong>{l.qty_total}</strong></div>
                          </div>
                          <span style={{ padding: '3px 10px', borderRadius: 8, fontSize: 12, fontWeight: 700, background: condBg, color: condColor }}>
                            {condLabel}
                          </span>
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                          {[
                            { value: 'marketing',   label: '→ Marketing Store', color: '#059669', bg: '#d1fae5' },
                            { value: 'dispose',     label: '✕ Dispose',         color: '#dc2626', bg: '#fee2e2' },
                            { value: 'raw_material',label: '📦 Raw Material',    color: '#7c3aed', bg: '#ede9fe' },
                          ].map(opt => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setProcessModal(prev => ({
                                ...prev,
                                lines: prev.lines.map((ln, i) => i === idx ? { ...ln, action: opt.value } : ln),
                              }))}
                              style={{
                                flex: 1, padding: '8px 4px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
                                border: `2px solid ${l.action === opt.value ? opt.color : 'var(--border)'}`,
                                background: l.action === opt.value ? opt.bg : 'var(--bg-elevated)',
                                color: l.action === opt.value ? opt.color : 'var(--text-2)',
                              }}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              /* ── OLD FLOW: usable/damaged qty (backward compat) ── */
              <>
                <p style={{ fontSize: 13, color: 'var(--text-2)', margin: '0 0 16px' }}>
                  Enter usable and damaged qty per product. Usable → marketing store, Damaged → written off.
                </p>
                <div className="table-wrap">
                  <table className="table" style={{ fontSize: 13 }}>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th style={{ textAlign: 'right' }}>Returned</th>
                        <th style={{ textAlign: 'right', width: 110 }}>Usable</th>
                        <th style={{ textAlign: 'right', width: 110 }}>Damaged</th>
                      </tr>
                    </thead>
                    <tbody>
                      {processModal.lines.map((l, idx) => {
                        const usable  = Number(l.usableQty)  || 0;
                        const damaged = Number(l.damagedQty) || 0;
                        const total   = l.qty_total;
                        const valid   = Math.abs(usable + damaged - total) < 0.001;
                        return (
                          <tr key={l.id}>
                            <td>
                              <div style={{ fontWeight: 600 }}>{l.product_name}</div>
                              <div style={{ fontSize: 11, color: 'var(--text-3)' }} className="mono">{l.sku}</div>
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 700 }}>{total}</td>
                            <td style={{ textAlign: 'right' }}>
                              <input type="number" min="0" max={total} step="1" className="form-input"
                                style={{ width: 90, textAlign: 'right', padding: '4px 8px', fontSize: 13 }}
                                value={l.usableQty}
                                onChange={e => {
                                  const v = e.target.value;
                                  const newDamaged = Math.max(0, total - (Number(v) || 0));
                                  setProcessModal(prev => ({ ...prev, lines: prev.lines.map((ln, i) => i === idx ? { ...ln, usableQty: v, damagedQty: String(newDamaged) } : ln) }));
                                }} />
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <input type="number" min="0" max={total} step="1" className="form-input"
                                style={{ width: 90, textAlign: 'right', padding: '4px 8px', fontSize: 13, borderColor: valid ? '' : 'var(--danger, #b91c1c)' }}
                                value={l.damagedQty}
                                onChange={e => {
                                  const v = e.target.value;
                                  const newUsable = Math.max(0, total - (Number(v) || 0));
                                  setProcessModal(prev => ({ ...prev, lines: prev.lines.map((ln, i) => i === idx ? { ...ln, damagedQty: v, usableQty: String(newUsable) } : ln) }));
                                }} />
                              {!valid && <div style={{ fontSize: 10, color: 'var(--danger, #b91c1c)', marginTop: 2 }}>Must sum to {total}</div>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <div style={{ marginTop: 18, display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn btn-ghost" onClick={() => setProcessModal(null)} disabled={processLoading}>Cancel</button>
              <button
                className="btn btn-primary"
                disabled={
                  processLoading ||
                  (!processModal.isNewFlow && processModal.lines.some(l => Math.abs((Number(l.usableQty) || 0) + (Number(l.damagedQty) || 0) - l.qty_total) > 0.001))
                }
                onClick={onSubmitProcess}
              >
                {processLoading ? 'Processing…' : 'Confirm Processing'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Unloading Sheet Modal ── */}
      {unloadingSheetModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 400, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '24px 16px', overflowY: 'auto' }}
          onClick={e => e.target === e.currentTarget && setUnloadingSheetModal(false)}>
          <div style={{ background: 'var(--bg-surface)', borderRadius: 16, width: '100%', maxWidth: 920, boxShadow: '0 32px 80px rgba(0,0,0,0.4)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 18 }}>Unloading Sheet</h3>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--text-2)' }}>
                  Settled returns — FG Store physical verification
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button className="btn btn-ghost btn-sm" disabled={downloadingPdf} onClick={downloadUnloadingPdf}>
                  {downloadingPdf ? <><div className="spinner" style={{ width: 12, height: 12, borderWidth: 2 }} /> PDF…</> : '↓ PDF'}
                </button>
                <button className="btn btn-ghost btn-sm" disabled={!unloadingData.length} onClick={downloadUnloadingCsv}>
                  ↓ Excel (CSV)
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setUnloadingSheetModal(false)}>Close</button>
              </div>
            </div>
            <div style={{ padding: '16px 20px' }}>
              {unloadingLoading ? (
                <div style={{ textAlign: 'center', padding: 48, color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                  <div className="spinner" /> Loading…
                </div>
              ) : unloadingData.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>
                  No settled returns found for the selected filters.
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="table" style={{ fontSize: 13 }}>
                    <thead>
                      <tr>
                        <th>Return #</th>
                        <th>Date</th>
                        <th>Shop</th>
                        <th>Rep</th>
                        <th>Product</th>
                        <th>SKU</th>
                        <th style={{ textAlign: 'right' }}>Qty</th>
                        <th>Reason</th>
                        <th>Handover</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unloadingData.flatMap((r) =>
                        (r.lines || []).map((l, idx) => (
                          <tr key={`${r.id}-${idx}`}
                            onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                            <td className="mono text-strong">{idx === 0 ? r.return_number : ''}</td>
                            <td style={{ fontSize: 12 }}>{idx === 0 ? r.created_at?.slice(0, 10) : ''}</td>
                            <td>{idx === 0 ? r.shop_name : ''}</td>
                            <td style={{ fontSize: 12 }}>{idx === 0 ? (r.rep_name || '—') : ''}</td>
                            <td>{l.product_name}</td>
                            <td className="mono" style={{ fontSize: 11 }}>{l.sku}</td>
                            <td style={{ textAlign: 'right', fontWeight: 700 }}>{Number(l.qty_total)}</td>
                            <td style={{ color: 'var(--text-2)', fontSize: 12 }}>{l.reason || '—'}</td>
                            <td>
                              {idx === 0 && (
                                <span className={`badge ${r.handover_status === 'handovered' ? 'badge-success' : 'badge-neutral'}`} style={{ fontSize: 10 }}>
                                  {r.handover_status === 'handovered' ? '✓ Done' : '○ Open'}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
