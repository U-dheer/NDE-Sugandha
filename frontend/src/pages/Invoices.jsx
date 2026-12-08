import { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import TablePagination from '../components/TablePagination';
import { useConfirm } from '../components/ConfirmDialog';
import { invoiceApi, adminReceiptsApi } from '../services/day8';
import { importsApi } from '../services/day11';
import { shopApi, salespersonApi, salesRouteApi } from '../services/day7';
import { useAuth } from '../context/AuthContext';
import { downloadBlob } from './financeShared';

const STATUS_BADGE = {
  open:      'badge-warning',
  partial:   'badge-warning',
  paid:      'badge-success',
  cancelled: 'badge-neutral',
};

// Columns from the Excel file that match what the invoices table shows
const PREVIEW_COL_DEFS = [
  { label: 'Invoice #', test: (h) => h.toLowerCase() === 'inv.no' },
  { label: 'Customer',  test: (h) => h.toLowerCase() === 'customer' },
  { label: 'Date',      test: (h) => h.toLowerCase().replace(/\s+/g,'') === 'inv.date' },
  { label: 'Total',     test: (h) => h.toLowerCase() === 'bill amount' },
  { label: 'Status',    test: (h) => h.toLowerCase() === 'status' },
  { label: 'Received',  test: (h) => h.toLowerCase().replace(/[\s\n\r]+/g,' ').trim() === 'received amount' },
  { label: 'Balance',   test: (h) => h.toLowerCase().includes('return value') || h.toLowerCase().includes('balance') },
];

function findPreviewCols(headers) {
  const cols = [];
  for (const def of PREVIEW_COL_DEFS) {
    const header = headers.find((h) => def.test(h));
    if (header) cols.push({ header, label: def.label });
  }
  return cols;
}

const IMPORT_BATCH_SIZE = 100;

function fmtExcelDate(v) {
  if (v == null || v === '') return '—';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const n = Number(v);
  if (!isNaN(n) && n > 1000) {
    return new Date(Date.UTC(1899, 11, 30) + n * 86400000).toISOString().slice(0, 10);
  }
  return String(v);
}

export default function Invoices() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const [mainTab, setMainTab] = useState('invoices'); // 'invoices' | 'receipts'
  const [rows,    setRows]    = useState([]);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const [search,  setSearch]  = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const searchRef = useRef(null);
  const [status,  setStatus]  = useState('');
  const [typeFilter, setTypeFilter] = useState(''); // '' | 'remark' | 'new'
  const [spFilter, setSpFilter] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [salespersons, setSalespersons] = useState([]);
  const [routes, setRoutes] = useState([]);
  const [page,    setPage]    = useState(1);
  const [rpp,     setRpp]     = useState(30);
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const headerCheckRef = useRef(null);

  // Remark invoice (manual old invoice)
  const [remarkOpen, setRemarkOpen] = useState(false);
  const [shops, setShops] = useState([]);
  const [remarkBusy, setRemarkBusy] = useState(false);
  const [remarkErr, setRemarkErr] = useState('');
  const [remarkForm, setRemarkForm] = useState({
    shopId: '',
    invoiceNumber: '',
    invoiceDate: new Date().toISOString().slice(0, 10),
    dueDate: new Date().toISOString().slice(0, 10),
    totalAmount: '',
    amountPaid: '',
    status: '',
    remark: '',
  });

  // Delete reason modal
  const [deleteModal, setDeleteModal] = useState({ open: false, ids: [], reason: '', bulk: false, busy: false });

  // Import modal
  const [importOpen,       setImportOpen]       = useState(false);
  const [importFileName,   setImportFileName]   = useState('');
  const [importRawRows,    setImportRawRows]     = useState([]);
  const [importPreviewCols,setImportPreviewCols] = useState([]);
  const [importValidation, setImportValidation] = useState(null);
  const [importResult,     setImportResult]     = useState(null);
  const [importBusy,       setImportBusy]       = useState(false);
  const [importProgress, setImportProgress]   = useState(null);
  const [importErr,        setImportErr]        = useState('');
  const fileInputRef = useRef(null);

  const closeImport = () => {
    if (importBusy) return;
    setImportOpen(false);
    setImportFileName('');
    setImportRawRows([]);
    setImportPreviewCols([]);
    setImportValidation(null);
    setImportResult(null);
    setImportProgress(null);
    setImportErr('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const onImportFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportErr('');
    setImportValidation(null);
    setImportResult(null);
    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const wb = XLSX.read(ev.target.result, { type: 'array' });
      // Auto-select "Invoice" sheet (or first sheet)
      const sheetName = wb.SheetNames.find((s) => s.toLowerCase() === 'invoice') || wb.SheetNames[0];
      const sheet = wb.Sheets[sheetName];
      const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      if (!raw.length) { setImportErr('Sheet is empty'); return; }
      const headers = raw[0].map((c) => String(c ?? '').trim());
      const dataRows = [];
      for (let i = 1; i < raw.length; i++) {
        const line = raw[i];
        const obj = {};
        let any = false;
        headers.forEach((h, j) => {
          const v = line[j];
          if (v !== '' && v !== undefined && v !== null) any = true;
          obj[h] = v;
        });
        if (any) dataRows.push(obj);
      }
      setImportRawRows(dataRows);
      setImportPreviewCols(findPreviewCols(headers));
    };
    reader.readAsArrayBuffer(file);
  };

  const reloadInvoices = async () => {
    const params = {};
    if (dateFilter) params.invoiceDate = dateFilter;
    const res = await invoiceApi.list(params);
    setRows(res.data.invoices || []);
  };

  const runImportValidate = async () => {
    setImportBusy(true);
    setImportErr('');
    setImportValidation(null);
    setImportResult(null);
    try {
      const res = await importsApi.validate({ importType: 'vdrex_legacy', rows: importRawRows, mapping: {} });
      setImportValidation(res.data);
    } catch (ex) {
      setImportErr(ex.response?.data?.message || ex.message || 'Validation failed');
    } finally {
      setImportBusy(false);
    }
  };

  const runImportCommit = async () => {
    const validIndices = importValidation?.validRowIndices;
    const rowsToImport = validIndices?.length
      ? validIndices.map((i) => importRawRows[i])
      : importRawRows;

    if (!rowsToImport.length) {
      setImportErr('No rows to import. Run Validate first or fix your file.');
      return;
    }

    if (!importValidation?.validRowIndices?.length && importRawRows.length > 50) {
      const ok = await confirm({
        title: 'Import without validation?',
        message: `You have ${importRawRows.length} rows and have not validated yet. Validate first is recommended. Import anyway in small batches?`,
        confirmLabel: 'Import anyway',
        variant: 'warning',
      });
      if (!ok) return;
    }

    setImportBusy(true);
    setImportErr('');
    setImportResult(null);
    setImportProgress({ done: 0, total: rowsToImport.length, imported: 0 });

    let totalImported = 0;
    let totalSkipped = 0;

    try {
      for (let start = 0; start < rowsToImport.length; start += IMPORT_BATCH_SIZE) {
        const chunk = rowsToImport.slice(start, start + IMPORT_BATCH_SIZE);
        setImportProgress({
          done: start,
          total: rowsToImport.length,
          imported: totalImported,
          batch: Math.floor(start / IMPORT_BATCH_SIZE) + 1,
          batchTotal: Math.ceil(rowsToImport.length / IMPORT_BATCH_SIZE),
        });

        const res = await importsApi.commit({
          importType: 'vdrex_legacy',
          rows: chunk,
          mapping: {},
          partial: true,
          originalFilename: importFileName || 'import.xlsx',
        });

        totalImported += res.data?.imported ?? 0;
        totalSkipped += res.data?.skipped ?? 0;
      }

      setImportProgress(null);
      setImportResult({ imported: totalImported, skipped: totalSkipped });
      await reloadInvoices();
    } catch (ex) {
      setImportProgress(null);
      const partialMsg = totalImported > 0
        ? ` Imported ${totalImported} before it stopped.`
        : '';
      setImportErr((ex.response?.data?.message || ex.message || 'Import failed') + partialMsg);
      if (totalImported > 0) {
        setImportResult({ imported: totalImported, skipped: totalSkipped });
        await reloadInvoices();
      }
    } finally {
      setImportBusy(false);
    }
  };

  const isAdminLevel = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant';

  useEffect(() => {
    setLoading(true);
    const params = {};
    if (dateFilter) params.invoiceDate = dateFilter;
    invoiceApi.list(params)
      .then(res => setRows(res.data.invoices || []))
      .catch(ex => setError(ex.response?.data?.message || 'Failed to load'))
      .finally(() => setLoading(false));
  }, [dateFilter]);

  useEffect(() => {
    if (isAdminLevel) {
      Promise.all([
        salespersonApi.list({ limit: 200 }),
        salesRouteApi.list({}),
      ])
        .then(([spRes, routeRes]) => {
          setSalespersons(spRes.data?.salespersons || spRes.data || []);
          setRoutes(routeRes.data?.routes || []);
        })
        .catch(() => {});
    }
  }, [isAdminLevel]);

  const routeOptions = useMemo(() => {
    if (!spFilter) return routes;
    return routes.filter((r) => String(r.assigned_salesperson_id) === spFilter);
  }, [routes, spFilter]);

  useEffect(() => {
    if (routeFilter && !routeOptions.some((r) => String(r.id) === routeFilter)) {
      setRouteFilter('');
    }
  }, [spFilter, routeOptions, routeFilter]);

  const canDelete = user?.role === 'admin';

  // ── Receipts tab (admin-facing; same settlement logic as the rep app) ──────
  const [receiptRows, setReceiptRows] = useState([]);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptErr, setReceiptErr] = useState('');
  const [receiptShops, setReceiptShops] = useState([]);
  const [receiptStartDate, setReceiptStartDate] = useState('');
  const [receiptEndDate, setReceiptEndDate] = useState('');
  const [receiptShopFilter, setReceiptShopFilter] = useState('');
  const [receiptRepFilter, setReceiptRepFilter] = useState('');
  const [receiptStatusFilter, setReceiptStatusFilter] = useState('');
  const [receiptSearch, setReceiptSearch] = useState('');

  const [receiptDetail, setReceiptDetail] = useState(null);
  const [receiptDetailLoading, setReceiptDetailLoading] = useState(false);
  const [printingReceiptPdf, setPrintingReceiptPdf] = useState(false);

  const [receiptFormOpen, setReceiptFormOpen] = useState(false);
  const [receiptEditTarget, setReceiptEditTarget] = useState(null); // receipt row, or null = creating new
  const [receiptFormShopId, setReceiptFormShopId] = useState('');
  const [receiptShopContext, setReceiptShopContext] = useState(null);
  const [receiptForm, setReceiptForm] = useState({
    cash: '', returnAmt: '', chequeOn: false, chequeAmt: '', chequeNo: '', chequeBank: '', chequeDate: '',
    nextVisitDate: '', changeDisposition: 'change', excludedInvoiceIds: [], reason: '',
  });
  const [receiptFormBusy, setReceiptFormBusy] = useState(false);
  const [receiptFormErr, setReceiptFormErr] = useState('');

  const [receiptCancelId, setReceiptCancelId] = useState(null);
  const [receiptCancelReason, setReceiptCancelReason] = useState('');
  const [receiptCancelBusy, setReceiptCancelBusy] = useState(false);

  const refreshReceipts = () => {
    setReceiptLoading(true);
    setReceiptErr('');
    const params = {};
    if (receiptStartDate) params.startDate = receiptStartDate;
    if (receiptEndDate) params.endDate = receiptEndDate;
    if (receiptShopFilter) params.shopId = receiptShopFilter;
    if (receiptRepFilter) params.salespersonId = receiptRepFilter;
    if (receiptStatusFilter) params.status = receiptStatusFilter;
    return adminReceiptsApi.list(params)
      .then((res) => setReceiptRows(res.data?.receipts || []))
      .catch((ex) => setReceiptErr(ex.response?.data?.message || 'Failed to load receipts'))
      .finally(() => setReceiptLoading(false));
  };

  useEffect(() => {
    if (mainTab !== 'receipts') return;
    refreshReceipts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainTab, receiptStartDate, receiptEndDate, receiptShopFilter, receiptRepFilter, receiptStatusFilter]);

  useEffect(() => {
    if (mainTab !== 'receipts') return;
    shopApi.list({ is_active: 'true' }).then((r) => setReceiptShops(r.data?.shops || [])).catch(() => {});
  }, [mainTab]);

  const filteredReceiptRows = useMemo(() => {
    const q = receiptSearch.trim().toLowerCase();
    if (!q) return receiptRows;
    return receiptRows.filter(r =>
      (r.receipt_number || '').toLowerCase().includes(q) ||
      (r.shop_name || '').toLowerCase().includes(q)
    );
  }, [receiptRows, receiptSearch]);

  function exportReceiptsExcel() {
    const data = filteredReceiptRows.map(r => ({
      'Receipt #': r.receipt_number,
      'Date': receiptFmtDate(r.receipt_date),
      'Shop': r.shop_name,
      'Sales Rep': r.rep_name || '',
      'Amount (Rs.)': Number(r.total_applied),
      'Invoices Settled': r.settled_invoice_count || 0,
      'Status': r.status,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Receipts');
    XLSX.writeFile(wb, `receipts_export_${new Date().toISOString().slice(0, 10)}.xlsx`);
  }

  function exportReceiptsPdf() {
    const rows = filteredReceiptRows.map(r => `
      <tr>
        <td>${r.receipt_number || ''}</td>
        <td>${receiptFmtDate(r.receipt_date)}</td>
        <td>${r.shop_name || ''}</td>
        <td>${r.rep_name || ''}</td>
        <td style="text-align:right">Rs.${Number(r.total_applied).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
        <td>${r.status || ''}</td>
      </tr>`).join('');
    const dateLabel = (receiptStartDate || receiptEndDate)
      ? ` (${receiptStartDate || '—'} to ${receiptEndDate || '—'})`
      : '';
    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html><html><head><title>Receipts Export</title>
      <style>
        body { font-family: Arial, sans-serif; font-size: 12px; margin: 24px; }
        h2 { font-size: 15px; margin-bottom: 8px; }
        table { width: 100%; border-collapse: collapse; }
        th, td { border: 1px solid #ccc; padding: 6px 10px; text-align: left; }
        th { background: #1e3a5f; color: #fff; font-size: 11px; }
        tr:nth-child(even) { background: #f5f5f5; }
        @media print { @page { margin: 15mm; } }
      </style></head><body>
      <h2>Receipts Export${dateLabel}</h2>
      <p style="color:#666;font-size:11px;margin-bottom:10px">${filteredReceiptRows.length} record(s)</p>
      <table><thead><tr>
        <th>Receipt #</th><th>Date</th><th>Shop</th><th>Sales Rep</th><th>Amount</th><th>Status</th>
      </tr></thead><tbody>${rows}</tbody></table>
      <script>window.onload = function(){ window.print(); }</script>
      </body></html>`);
    win.document.close();
  }

  function resetReceiptForm() {
    setReceiptFormShopId('');
    setReceiptShopContext(null);
    setReceiptForm({
      cash: '', returnAmt: '', chequeOn: false, chequeAmt: '', chequeNo: '', chequeBank: '', chequeDate: new Date().toISOString().slice(0, 10),
      nextVisitDate: '', changeDisposition: 'change', excludedInvoiceIds: [], reason: '',
    });
    setReceiptFormErr('');
  }

  function openNewReceipt() {
    setReceiptEditTarget(null);
    resetReceiptForm();
    setReceiptFormOpen(true);
  }

  async function openEditReceipt(r) {
    setReceiptEditTarget(r);
    resetReceiptForm();
    setReceiptFormShopId(String(r.shop_id));
    setReceiptForm((f) => ({
      ...f,
      cash: r.cash_amount ? String(r.cash_amount) : '',
      returnAmt: r.return_amount ? String(r.return_amount) : '',
      chequeOn: Number(r.cheque_amount) > 0,
      chequeAmt: r.cheque_amount ? String(r.cheque_amount) : '',
    }));
    setReceiptFormOpen(true);
    try {
      const res = await adminReceiptsApi.shopContext(r.shop_id);
      setReceiptShopContext(res.data);
    } catch { /* ignore — amounts still editable without invoice list */ }
  }

  function closeReceiptForm() {
    if (receiptFormBusy) return;
    setReceiptFormOpen(false);
    setReceiptEditTarget(null);
    resetReceiptForm();
  }

  async function onReceiptShopChange(shopId) {
    setReceiptFormShopId(shopId);
    setReceiptShopContext(null);
    setReceiptForm((f) => ({ ...f, excludedInvoiceIds: [] }));
    if (!shopId) return;
    try {
      const res = await adminReceiptsApi.shopContext(shopId);
      setReceiptShopContext(res.data);
    } catch (ex) {
      setReceiptFormErr(ex.response?.data?.message || 'Failed to load shop details');
    }
  }

  function toggleExcludeInvoice(id) {
    setReceiptForm((f) => ({
      ...f,
      excludedInvoiceIds: f.excludedInvoiceIds.includes(id)
        ? f.excludedInvoiceIds.filter((x) => x !== id)
        : [...f.excludedInvoiceIds, id],
    }));
  }

  async function submitReceiptForm() {
    setReceiptFormErr('');
    const isEdit = !!receiptEditTarget;
    if (isEdit && !receiptForm.reason.trim()) {
      setReceiptFormErr('Edit reason is required');
      return;
    }
    if (!isEdit && !receiptFormShopId) {
      setReceiptFormErr('Select a shop');
      return;
    }
    const payments = {
      cash: parseFloat(receiptForm.cash) || 0,
      return: parseFloat(receiptForm.returnAmt) || 0,
    };
    if (receiptForm.chequeOn) {
      payments.cheque = {
        amount: parseFloat(receiptForm.chequeAmt) || 0,
        chequeNo: receiptForm.chequeNo,
        bank: receiptForm.chequeBank,
        chequeDate: receiptForm.chequeDate,
      };
    }
    const body = {
      shopId: parseInt(isEdit ? receiptEditTarget.shop_id : receiptFormShopId, 10),
      payments,
      changeDisposition: receiptForm.changeDisposition,
      ...(receiptForm.nextVisitDate ? { nextVisitDate: receiptForm.nextVisitDate } : {}),
      ...(!isEdit ? { excludeInvoiceIds: receiptForm.excludedInvoiceIds } : {}),
    };
    setReceiptFormBusy(true);
    try {
      if (isEdit) {
        await adminReceiptsApi.update(receiptEditTarget.id, { ...body, reason: receiptForm.reason.trim() });
      } else {
        await adminReceiptsApi.create(body);
      }
      closeReceiptForm();
      await refreshReceipts();
    } catch (ex) {
      setReceiptFormErr(ex.response?.data?.message || (isEdit ? 'Edit failed' : 'Create failed'));
    } finally {
      setReceiptFormBusy(false);
    }
  }

  async function openReceiptDetail(id) {
    setReceiptDetailLoading(true);
    setReceiptDetail(null);
    setReceiptErr('');
    try {
      const res = await adminReceiptsApi.get(id);
      setReceiptDetail(res.data);
    } catch (ex) {
      setReceiptErr(ex.response?.data?.message || 'Failed to load receipt');
    } finally {
      setReceiptDetailLoading(false);
    }
  }

  async function onPrintReceipt(id, receiptNumber) {
    setPrintingReceiptPdf(true);
    setReceiptErr('');
    try {
      const res = await adminReceiptsApi.getPdfBlob(id);
      downloadBlob(res.data, `${receiptNumber || 'receipt'}.pdf`);
    } catch (ex) {
      setReceiptErr(ex.response?.data?.message || 'Print failed');
    } finally {
      setPrintingReceiptPdf(false);
    }
  }

  function onCancelReceipt(id) {
    setReceiptCancelReason('');
    setReceiptCancelId(id);
  }

  async function submitCancelReceipt() {
    if (!receiptCancelReason.trim()) return;
    setReceiptCancelBusy(true);
    try {
      await adminReceiptsApi.cancel(receiptCancelId, receiptCancelReason.trim());
      setReceiptCancelId(null);
      setReceiptCancelReason('');
      setReceiptDetail((d) => (d && d.receipt?.id === receiptCancelId ? null : d));
      await refreshReceipts();
    } catch (ex) {
      setReceiptErr(ex.response?.data?.message || 'Cancel failed');
    } finally {
      setReceiptCancelBusy(false);
    }
  }

  const receiptFmt = (n) => 'Rs ' + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const receiptFmtDate = (v) => {
    if (!v) return '—';
    try {
      return new Date(String(v).slice(0, 10) + 'T00:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch { return String(v).slice(0, 10); }
  };
  const RECEIPT_STATUS_BADGE = {
    active:    'badge-success',
    edited:    'badge-warning',
    cancelled: 'badge-neutral',
  };

  const onDelete = (id) => {
    setDeleteModal({ open: true, ids: [id], reason: '', bulk: false, busy: false });
  };

  const onBulkDelete = () => {
    const ids = selectedIds.filter((id) => {
      const r = rows.find((x) => x.id === id);
      return r && r.status !== 'cancelled';
    });
    if (!ids.length) return;
    setDeleteModal({ open: true, ids, reason: '', bulk: true, busy: false });
  };

  const submitDelete = async () => {
    const { ids, reason } = deleteModal;
    if (reason.trim().length < 8) return;
    setDeleteModal(d => ({ ...d, busy: true }));
    setError('');
    try {
      const results = await Promise.allSettled(ids.map((id) => invoiceApi.cancel(id, { reason: reason.trim() })));
      const failed = results.filter((r) => r.status === 'rejected').length;
      if (failed > 0) {
        setError(failed === ids.length
          ? 'Could not delete selected invoices'
          : `${failed} of ${ids.length} invoice(s) could not be deleted`);
      }
      setSelectedIds(prev => prev.filter(x => !ids.includes(x)));
      await reloadInvoices();
    } catch (ex) {
      setError(ex.response?.data?.message || 'Delete failed');
    } finally {
      setDeleteModal({ open: false, ids: [], reason: '', bulk: false, busy: false });
    }
  };

  const onBulkPrint = async () => {
    if (!selectedIds.length) return;
    setBulkBusy(true);
    setError('');
    try {
      const results = await Promise.all(selectedIds.map(id => invoiceApi.get(id)));
      const invoices = results.map(r => r.data?.invoice).filter(Boolean);
      const lk = 'Asia/Colombo';
      const fmtD = (d) => d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: lk }) : '—';
      const fmtMoney = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const esc = (s) => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

      const invoiceHtmls = invoices.map((inv) => {
        const lines = (inv.lines || []).map(l => {
          const unit = Number(l.unit_price || 0);
          const qty  = Number(l.qty || 0);
          const total = Number(l.line_total || qty * unit || 0);
          return `<tr>
            <td style="padding:4px 6px;border-bottom:1px solid #e5e7eb;font-size:11px">${esc(l.product_name)}</td>
            <td style="padding:4px 6px;border-bottom:1px solid #e5e7eb;font-size:11px;text-align:center">${qty}</td>
            <td style="padding:4px 6px;border-bottom:1px solid #e5e7eb;font-size:11px;text-align:right">${fmtMoney(unit)}</td>
            <td style="padding:4px 6px;border-bottom:1px solid #e5e7eb;font-size:11px;text-align:right;font-weight:600">${fmtMoney(total)}</td>
          </tr>`;
        }).join('');

        const balance = Number(inv.balance_due || 0);
        const paid = Number(inv.amount_paid || 0);
        return `
          <div style="page-break-after:always;max-width:740px;margin:0 auto;padding:16px 20px;font-family:Arial,sans-serif">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:2px solid #1e4d8c;padding-bottom:10px;margin-bottom:12px">
              <div>
                <div style="font-size:18px;font-weight:800;color:#1e4d8c">NDE</div>
                <div style="font-size:11px;color:#64748b">Field Sales Invoice &nbsp;|&nbsp; 9C, Maharagammedda, Menikhinna</div>
              </div>
              <div style="text-align:right">
                <div style="font-size:15px;font-weight:800;font-family:monospace">${esc(inv.invoice_number)}</div>
                ${inv.custom_bill_number ? `<div style="font-size:11px;color:#64748b">Ref: ${esc(inv.custom_bill_number)}</div>` : ''}
                <div style="font-size:11px;color:#64748b">${fmtD(inv.invoice_date || inv.created_at)}</div>
              </div>
            </div>
            <div style="display:flex;justify-content:space-between;margin-bottom:12px">
              <div>
                <div style="font-size:9px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em">Bill To</div>
                <div style="font-size:13px;font-weight:700">${esc(inv.shop_name || inv.customer_name || '')}</div>
                ${inv.shop_address ? `<div style="font-size:11px;color:#64748b">${esc(inv.shop_address)}</div>` : ''}
                ${inv.route_name ? `<div style="font-size:11px;color:#64748b">Route: ${esc(inv.route_name)}</div>` : ''}
              </div>
              ${inv.salesperson_name ? `<div style="text-align:right">
                <div style="font-size:9px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em">Sales Rep</div>
                <div style="font-size:12px;font-weight:700">${esc(inv.salesperson_name)}</div>
                ${inv.salesperson_id ? `<div style="font-size:10px;color:#64748b">SP-${String(inv.salesperson_id).padStart(3,'0')}</div>` : ''}
              </div>` : ''}
            </div>
            <table style="width:100%;border-collapse:collapse;margin-bottom:12px">
              <thead>
                <tr style="border-bottom:2px solid #1e293b">
                  <th style="padding:5px 6px;font-size:10px;color:#1e293b;text-align:left;font-weight:700;text-decoration:underline">ITEM</th>
                  <th style="padding:5px 6px;font-size:10px;color:#1e293b;text-align:center;font-weight:700;text-decoration:underline;width:60px">QTY</th>
                  <th style="padding:5px 6px;font-size:10px;color:#1e293b;text-align:right;font-weight:700;text-decoration:underline;width:100px">UNIT PRICE</th>
                  <th style="padding:5px 6px;font-size:10px;color:#1e293b;text-align:right;font-weight:700;text-decoration:underline;width:100px">AMOUNT</th>
                </tr>
              </thead>
              <tbody>${lines}</tbody>
            </table>
            <div style="display:flex;justify-content:flex-end">
              <table style="border-collapse:collapse;min-width:220px">
                <tr><td style="padding:3px 8px;font-size:12px;color:#64748b">Net Total</td><td style="padding:3px 8px;font-size:12px;font-weight:700;text-align:right">${fmtMoney(inv.total_amount)}</td></tr>
                ${paid > 0 ? `<tr><td style="padding:3px 8px;font-size:12px;color:#059669">Paid</td><td style="padding:3px 8px;font-size:12px;color:#059669;text-align:right">${fmtMoney(paid)}</td></tr>` : ''}
                <tr style="border-top:2px solid #1e4d8c"><td style="padding:5px 8px;font-size:13px;font-weight:800">Balance Due</td><td style="padding:5px 8px;font-size:13px;font-weight:800;text-align:right;color:${balance > 0.01 ? '#dc2626' : '#059669'}">${fmtMoney(balance)}</td></tr>
              </table>
            </div>
            <div style="margin-top:16px;font-size:9px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:6px">
              Cheques in favour of 'VDREX LANKA' &nbsp;|&nbsp; Hot Line: (75) 361 7751
            </div>
          </div>`;
      }).join('');

      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Bulk Invoice Print</title>
        <style>
          @page { size: A4; margin: 10mm; }
          * { box-sizing: border-box; margin: 0; padding: 0; }
          body { background: #fff; }
          @media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
        </style>
      </head><body>${invoiceHtmls}</body></html>`;

      const win = window.open('', '_blank', 'width=900,height=700');
      if (!win) { setError('Pop-up blocked — allow pop-ups and try again'); return; }
      win.document.write(html);
      win.document.close();
      win.addEventListener('load', () => { win.focus(); win.print(); });
    } catch (ex) {
      setError(ex.response?.data?.message || 'Failed to load invoices for printing');
    } finally {
      setBulkBusy(false);
    }
  };

  const openRemarkModal = () => {
    setRemarkErr('');
    setRemarkForm({
      shopId: '',
      invoiceNumber: '',
      invoiceDate: new Date().toISOString().slice(0, 10),
      dueDate: new Date().toISOString().slice(0, 10),
      totalAmount: '',
      amountPaid: '',
      status: '',
      remark: '',
    });
    setRemarkOpen(true);
    shopApi.list({ limit: 500 })
      .then(res => setShops(res.data?.shops || []))
      .catch(() => setShops([]));
  };

  const closeRemark = () => {
    setRemarkOpen(false);
    setRemarkErr('');
    setRemarkBusy(false);
  };

  const onRemarkField = (key, val) => setRemarkForm(f => ({ ...f, [key]: val }));

  const submitRemark = async () => {
    setRemarkBusy(true);
    setRemarkErr('');
    try {
      const total = parseFloat(remarkForm.totalAmount);
      const paid = remarkForm.amountPaid === '' ? 0 : parseFloat(remarkForm.amountPaid);
      if (!remarkForm.shopId) throw new Error('Select a shop');
      if (!remarkForm.invoiceNumber.trim()) throw new Error('Invoice number is required');
      if (!Number.isFinite(total) || total < 0) throw new Error('Enter a valid total amount');

      await invoiceApi.createRemark({
        shopId: parseInt(remarkForm.shopId, 10),
        invoiceNumber: remarkForm.invoiceNumber.trim(),
        invoiceDate: remarkForm.invoiceDate,
        dueDate: remarkForm.dueDate || remarkForm.invoiceDate,
        totalAmount: total,
        amountPaid: Number.isFinite(paid) ? paid : 0,
        ...(remarkForm.status ? { status: remarkForm.status } : {}),
        ...(remarkForm.remark.trim() ? { remark: remarkForm.remark.trim() } : {}),
      });
      const listRes = await invoiceApi.list({});
      setRows(listRes.data.invoices || []);
      closeRemark();
    } catch (ex) {
      setRemarkErr(ex.response?.data?.message || ex.message || 'Could not save remark invoice');
    } finally {
      setRemarkBusy(false);
    }
  };

  const filtered = useMemo(() => {
    const dateStr = dateFilter || '';
    return rows
      .filter(r => !status || r.status === status)
      .filter(r => typeFilter !== 'remark' || r.is_remark_invoice)
      .filter(r => typeFilter !== 'new'    || !r.is_remark_invoice)
      .filter(r => !spFilter || String(r.salesperson_id) === spFilter)
      .filter(r => !routeFilter || String(r.route_id) === routeFilter)
      .filter(r => {
        if (!dateStr) return true;
        const d = (r.invoice_date || r.due_date || '').slice(0, 10);
        return d === dateStr;
      })
      .filter(r =>
        `${r.invoice_number} ${r.customer_name} ${r.shop_name || ''} ${r.salesperson_name || ''} ${r.custom_message || ''}`.toLowerCase().includes(search.toLowerCase())
      );
  }, [rows, search, dateFilter, status, typeFilter, spFilter, routeFilter]);

  const suggestions = useMemo(() => {
    if (!search || search.length < 2) return [];
    const q = search.toLowerCase();
    const invNums = [];
    const shopNames = [];
    const seenShops = new Set();
    for (const r of rows) {
      if (invNums.length < 5 && r.invoice_number?.toLowerCase().includes(q)) {
        invNums.push({ type: 'inv', value: r.invoice_number });
      }
      if (shopNames.length < 5 && r.shop_name && !seenShops.has(r.shop_name) && r.shop_name.toLowerCase().includes(q)) {
        seenShops.add(r.shop_name);
        shopNames.push({ type: 'shop', value: r.shop_name });
      }
      if (invNums.length >= 5 && shopNames.length >= 5) break;
    }
    return [...invNums, ...shopNames].slice(0, 8);
  }, [rows, search]);
  const paged = filtered.slice((page - 1) * rpp, page * rpp);

  const selectableFiltered = useMemo(
    () => filtered.filter((r) => r.status !== 'cancelled'),
    [filtered]
  );
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected = selectableFiltered.length > 0
    && selectableFiltered.every((r) => selectedSet.has(r.id));
  const someSelected = selectedIds.length > 0;

  useEffect(() => {
    setSelectedIds([]);
    setPage(1);
  }, [search, dateFilter, status, typeFilter, spFilter, routeFilter]);

  useEffect(() => {
    const el = headerCheckRef.current;
    if (el) {
      el.indeterminate = someSelected && !allFilteredSelected;
    }
  }, [someSelected, allFilteredSelected]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(selectableFiltered.map((r) => r.id));
    }
  };

  const fmt = (v) => v != null ? Number(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';

  const fmtDate = (v) => {
    if (!v) return '—';
    try {
      return new Date(v).toLocaleDateString('en-LK', {
        timeZone: 'Asia/Colombo',
        year: 'numeric',
        month: 'short',
        day: '2-digit',
      });
    } catch {
      return String(v).slice(0, 10);
    }
  };

  const chequeThumb = (path) => {
    if (!path) return <span style={{ color: 'var(--text-3)' }}>—</span>;
    const src = `/api/uploads/${String(path).replace(/^\//, '')}`;
    return (
      <a href={src} target="_blank" rel="noopener noreferrer" title="View cheque image" onClick={(e) => e.stopPropagation()}>
        <img src={src} alt="" style={{ width: 44, height: 44, objectFit: 'cover', borderRadius: 6, display: 'block', border: '1px solid var(--border)' }} />
      </a>
    );
  };

  return (
    <Layout title="Invoices">

      {/* ── Page header ── */}
      <div className="page-header">
        <div className="page-header-left">
          <h2>{mainTab === 'receipts' ? 'Receipts' : 'Invoices'}</h2>
          <p>{mainTab === 'receipts' ? 'Payments collected against shop invoices' : 'Sales invoices and payment status'}</p>
        </div>
        <div className="page-header-right" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {mainTab === 'invoices' && canDelete && (
            <>
              <button type="button" className="btn btn-primary" onClick={openRemarkModal}>
                + Remark invoice
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setImportOpen(true)}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                  strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 6 }}>
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="17 8 12 3 7 8"/>
                  <line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
                Import Excel
              </button>
            </>
          )}
          {mainTab === 'receipts' && isAdminLevel && (
            <button type="button" className="btn btn-primary" onClick={openNewReceipt}>
              + New Receipt
            </button>
          )}
        </div>
      </div>

      {isAdminLevel && (
        <div style={{ display: 'flex', gap: 2, marginBottom: 14 }} className="tabs">
          {[{ id: 'invoices', label: 'Invoices' }, { id: 'receipts', label: 'Receipts' }].map((t) => (
            <button key={t.id} type="button" onClick={() => setMainTab(t.id)}
              style={{
                padding: '8px 18px', borderRadius: '8px 8px 0 0', border: 'none', cursor: 'pointer',
                fontSize: 13, fontWeight: 600,
                background: mainTab === t.id ? 'var(--bg-elevated)' : 'transparent',
                color: mainTab === t.id ? 'var(--accent)' : 'var(--text-3)',
              }}>
              {t.label}
            </button>
          ))}
        </div>
      )}

      {error && mainTab === 'invoices' && <div className="alert alert-error" style={{ marginBottom: 16 }}>{error}</div>}
      {receiptErr && mainTab === 'receipts' && <div className="alert alert-error" style={{ marginBottom: 16 }}>{receiptErr}</div>}

      {mainTab === 'invoices' && (
      <>
      {/* ── Filters ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {/* Search with suggestions */}
          <div style={{ position: 'relative', flex: '1 1 220px' }} ref={searchRef}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', opacity: 0.4, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input className="form-input" placeholder="Search invoice #, customer or shop…" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); setShowSuggestions(true); }}
              onFocus={() => setShowSuggestions(true)}
              onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
              style={{ paddingLeft: 32 }} />
            {showSuggestions && suggestions.length > 0 && (
              <div style={{
                position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100,
                background: 'var(--bg-surface)', border: '1px solid var(--border)',
                borderRadius: 10, boxShadow: 'var(--shadow-md)', marginTop: 4, overflow: 'hidden',
              }}>
                {suggestions.map((s, i) => (
                  <button key={i} type="button" onMouseDown={() => { setSearch(s.value); setShowSuggestions(false); setPage(1); }}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, width: '100%',
                      padding: '8px 12px', background: 'none', border: 'none', cursor: 'pointer',
                      textAlign: 'left', fontSize: 13, color: 'var(--text-1)',
                      borderBottom: i < suggestions.length - 1 ? '1px solid var(--border)' : 'none',
                    }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'none'}
                  >
                    <span style={{ fontSize: 11, padding: '1px 7px', borderRadius: 10, fontWeight: 600,
                      background: s.type === 'inv' ? 'rgba(30,77,140,0.12)' : 'rgba(34,197,94,0.12)',
                      color: s.type === 'inv' ? '#1e4d8c' : '#15803d', flexShrink: 0 }}>
                      {s.type === 'inv' ? 'INV' : 'SHOP'}
                    </span>
                    {s.value}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Date filter */}
          <div style={{ position: 'relative', flex: '0 0 200px', display: 'flex', alignItems: 'center', gap: 4 }}>
            <input type="date" className="form-input" value={dateFilter}
              onChange={e => { setDateFilter(e.target.value); setPage(1); }}
              style={{ flex: 1, fontSize: 13 }} />
            {dateFilter && (
              <button type="button" onClick={() => { setDateFilter(''); setPage(1); }}
                title="Clear date filter"
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)', fontSize: 16, lineHeight: 1, padding: '0 2px', flexShrink: 0 }}>
                ✕
              </button>
            )}
          </div>

          <select className="form-select" style={{ flex: '0 0 160px' }} value={status}
            onChange={e => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All statuses</option>
            <option value="open">Open</option>
            <option value="partial">Partial</option>
            <option value="paid">Paid</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
            {[
              { value: '',       label: 'All' },
              { value: 'new',    label: 'New', title: 'System invoices only' },
              { value: 'remark', label: 'Old / Remark', title: 'Manually recorded old invoices' },
            ].map(opt => (
              <button
                key={opt.value}
                type="button"
                title={opt.title}
                onClick={() => { setTypeFilter(opt.value); setPage(1); }}
                style={{
                  padding: '4px 12px', borderRadius: 20, fontSize: 12, fontWeight: 600,
                  border: '2px solid', cursor: 'pointer',
                  borderColor: typeFilter === opt.value ? 'var(--primary)' : 'var(--border)',
                  background:  typeFilter === opt.value ? 'var(--primary)' : 'transparent',
                  color:       typeFilter === opt.value ? '#fff' : 'var(--text-2)',
                  whiteSpace: 'nowrap',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {isAdminLevel && (
            <>
              <select className="form-select" style={{ flex: '0 0 180px' }} value={spFilter}
                onChange={e => { setSpFilter(e.target.value); setPage(1); }}>
                <option value="">All sales reps</option>
                {salespersons.map(sp => (
                  <option key={sp.id} value={String(sp.id)}>{sp.full_name || sp.username}</option>
                ))}
              </select>
              <select className="form-select" style={{ flex: '0 0 180px' }} value={routeFilter}
                onChange={e => { setRouteFilter(e.target.value); setPage(1); }}>
                <option value="">All routes</option>
                {routeOptions.map(rt => (
                  <option key={rt.id} value={String(rt.id)}>{rt.name}{rt.region ? ` (${rt.region})` : ''}</option>
                ))}
              </select>
            </>
          )}
        </div>
        {canDelete && !loading && selectableFiltered.length > 0 && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 12, marginTop: 12, paddingTop: 12,
            borderTop: '1px solid var(--border)', flexWrap: 'wrap',
          }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 600, userSelect: 'none' }}>
              <input
                ref={headerCheckRef}
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAll}
                style={{ width: 16, height: 16, cursor: 'pointer' }}
              />
              Select all ({selectableFiltered.length})
            </label>
            {someSelected && (
              <span style={{ fontSize: 13, color: 'var(--text-2)' }}>
                {selectedIds.length} selected
              </span>
            )}
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={!someSelected || bulkBusy}
              onClick={onBulkPrint}
              style={{ marginLeft: 'auto' }}
            >
              {bulkBusy ? 'Loading…' : `Print selected${someSelected ? ` (${selectedIds.length})` : ''}`}
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={!someSelected || bulkBusy}
              onClick={onBulkDelete}
            >
              {bulkBusy ? 'Deleting…' : `Delete selected${someSelected ? ` (${selectedIds.length})` : ''}`}
            </button>
          </div>
        )}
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
                    {canDelete && (
                      <th style={{ width: 40, paddingLeft: 14 }}>
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectAll}
                          title="Select all matching invoices"
                          style={{ width: 16, height: 16, cursor: 'pointer' }}
                        />
                      </th>
                    )}
                    <th>Invoice #</th>
                    <th>Type</th>
                    <th>Customer</th>
                    <th>Shop</th>
                    <th>Sales Rep</th>
                    <th>Date</th>
                    <th style={{ textAlign: 'right' }}>Total</th>
                    <th style={{ textAlign: 'right' }}>Balance</th>
                    <th>Status</th>
                    <th>Cheque</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {paged.length === 0 ? (
                    <tr><td colSpan={canDelete ? 12 : 11} className="table-empty">
                      {search || status || typeFilter || spFilter || routeFilter || dateFilter ? 'No invoices match your filters' : 'No invoices yet'}
                    </td></tr>
                  ) : paged.map(r => {
                    const isSelected = selectedSet.has(r.id);
                    const canSelect = canDelete && r.status !== 'cancelled';
                    return (
                    <tr key={r.id}
                      style={{ background: isSelected ? 'rgba(220, 80, 80, 0.06)' : undefined }}
                      onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = 'var(--surface-2)'; }}
                      onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = 'transparent'; }}>
                      {canDelete && (
                        <td style={{ paddingLeft: 14, verticalAlign: 'middle' }}>
                          {canSelect ? (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelect(r.id)}
                              onClick={(e) => e.stopPropagation()}
                              style={{ width: 16, height: 16, cursor: 'pointer' }}
                            />
                          ) : (
                            <span style={{ color: 'var(--text-3)', fontSize: 11 }} title="Already cancelled">—</span>
                          )}
                        </td>
                      )}
                      <td><Link to={`/invoices/${r.id}`} className="mono text-strong" style={{ color: 'var(--accent-text)' }}>{r.invoice_number}</Link></td>
                      <td>
                        {r.is_remark_invoice ? (
                          <span className="badge" style={{ background: 'rgba(124,58,237,0.15)', color: '#7c3aed', fontWeight: 700 }} title={r.custom_message || ''}>Remark</span>
                        ) : r.imported_legacy ? (
                          <span className="badge badge-neutral" style={{ fontSize: 10 }}>Legacy</span>
                        ) : (
                          <span style={{ color: 'var(--text-3)', fontSize: 12 }}>Sales</span>
                        )}
                      </td>
                      <td>{r.customer_name}</td>
                      <td>{r.shop_name || <span style={{ color: 'var(--text-3)' }}>—</span>}</td>
                      <td style={{ fontSize: 12 }}>{r.salesperson_name || <span style={{ color: 'var(--text-3)' }}>—</span>}</td>
                      <td className="mono" style={{ fontSize: 12 }}>{fmtDate(r.invoice_date || r.due_date)}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{fmt(r.total_amount)}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: r.balance_due > 0 ? 700 : 400 }}>{fmt(r.balance_due)}</td>
                      <td><span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span></td>
                      <td style={{ verticalAlign: 'middle' }}>{chequeThumb(r.cheque_image_path)}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <Link to={`/invoices/${r.id}`} className="btn btn-ghost btn-sm">View</Link>
                        {canDelete && r.status !== 'cancelled' && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => onDelete(r.id)}
                            title="Delete invoice"
                            aria-label="Delete invoice"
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
                    );
                  })}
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
              {search || status || typeFilter || spFilter || routeFilter || dateFilter ? 'No invoices match your filters' : 'No invoices yet'}
            </div>
          ) : (
            <>
              {canDelete && selectableFiltered.length > 0 && (
                <div className="card" style={{ padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      style={{ width: 16, height: 16 }}
                    />
                    Select all ({selectableFiltered.length})
                  </label>
                  {someSelected && (
                    <button type="button" className="btn btn-danger btn-sm" disabled={bulkBusy} onClick={onBulkDelete}>
                      {bulkBusy ? 'Deleting…' : `Delete (${selectedIds.length})`}
                    </button>
                  )}
                </div>
              )}
              <div className="supplier-cards">
                {paged.map(r => {
                  const isSelected = selectedSet.has(r.id);
                  const canSelect = canDelete && r.status !== 'cancelled';
                  return (
                  <div key={r.id} className="supplier-card"
                    style={{
                      borderLeft: `3px solid ${r.status === 'paid' ? 'var(--success)' : r.status === 'cancelled' ? 'var(--text-3)' : 'var(--warning)'}`,
                      outline: isSelected ? '2px solid rgba(220, 80, 80, 0.35)' : undefined,
                    }}>
                    <div className="supplier-card-header">
                      {canSelect && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelect(r.id)}
                          style={{ width: 16, height: 16, marginRight: 8, flexShrink: 0 }}
                        />
                      )}
                      <Link to={`/invoices/${r.id}`} className="supplier-card-name mono" style={{ textDecoration: 'none', color: 'inherit', flex: 1 }}>{r.invoice_number}</Link>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        {r.is_remark_invoice && (
                          <span className="badge" style={{ background: 'rgba(124,58,237,0.15)', color: '#7c3aed', fontWeight: 700 }}>Remark</span>
                        )}
                        <span className={`badge ${STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span>
                      </div>
                    </div>
                    <div className="supplier-card-row"><span className="label">Customer</span><span>{r.customer_name}</span></div>
                    {r.shop_name && <div className="supplier-card-row"><span className="label">Shop</span><span>{r.shop_name}</span></div>}
                    {r.salesperson_name && <div className="supplier-card-row"><span className="label">Sales Rep</span><span>{r.salesperson_name}</span></div>}
                    <div className="supplier-card-row"><span className="label">Date</span><span className="mono">{fmtDate(r.invoice_date || r.due_date)}</span></div>
                    <div className="supplier-card-row"><span className="label">Total</span><span className="mono">{fmt(r.total_amount)}</span></div>
                    <div className="supplier-card-row"><span className="label">Balance</span><span className="mono" style={{ fontWeight: r.balance_due > 0 ? 700 : 400 }}>{fmt(r.balance_due)}</span></div>
                    {r.cheque_image_path && (
                      <div className="supplier-card-row"><span className="label">Cheque</span><span>{chequeThumb(r.cheque_image_path)}</span></div>
                    )}
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <Link to={`/invoices/${r.id}`} className="btn btn-ghost btn-sm">View</Link>
                      {canDelete && r.status !== 'cancelled' && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onDelete(r.id)}
                          title="Delete invoice"
                          aria-label="Delete invoice"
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
                  );
                })}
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
      {/* ── Remark invoice modal ── */}
      {remarkOpen && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) closeRemark(); }}>
          <div className="modal" style={{ maxWidth: 520, width: '95%' }}>
            <div className="modal-header">
              <h3 className="modal-title">Add remark invoice</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeRemark} style={{ marginLeft: 'auto' }}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 16, lineHeight: 1.5 }}>
                Record an old invoice from before the system. It appears in the list as a <strong>Remark</strong> invoice
                (no product lines, no stock movement).
              </p>
              {remarkErr && (
                <div className="alert alert-error" style={{ marginBottom: 12 }}>{remarkErr}</div>
              )}
              <div className="form-group">
                <label className="form-label">Shop *</label>
                <select className="form-select" value={remarkForm.shopId} onChange={e => onRemarkField('shopId', e.target.value)}>
                  <option value="">— Select shop —</option>
                  {shops.map(s => (
                    <option key={s.id} value={s.id}>{s.name} {s.customer_name ? `(${s.customer_name})` : ''}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Invoice number *</label>
                <input className="form-input" placeholder="e.g. INV-OLD-0042" value={remarkForm.invoiceNumber}
                  onChange={e => onRemarkField('invoiceNumber', e.target.value)} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Invoice date *</label>
                  <input type="date" className="form-input" value={remarkForm.invoiceDate}
                    onChange={e => onRemarkField('invoiceDate', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Due date *</label>
                  <input type="date" className="form-input" value={remarkForm.dueDate}
                    onChange={e => onRemarkField('dueDate', e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Total amount (Rs) *</label>
                  <input type="number" min="0" step="0.01" className="form-input" value={remarkForm.totalAmount}
                    onChange={e => onRemarkField('totalAmount', e.target.value)} />
                </div>
                <div className="form-group">
                  <label className="form-label">Already paid (Rs)</label>
                  <input type="number" min="0" step="0.01" className="form-input" placeholder="0" value={remarkForm.amountPaid}
                    onChange={e => onRemarkField('amountPaid', e.target.value)} />
                </div>
              </div>
              <div className="form-group">
                <label className="form-label">Status</label>
                <select className="form-select" value={remarkForm.status} onChange={e => onRemarkField('status', e.target.value)}>
                  <option value="">Auto (from total &amp; paid)</option>
                  <option value="open">Open</option>
                  <option value="partial">Partial</option>
                  <option value="paid">Paid</option>
                </select>
              </div>
              <div className="form-group">
                <label className="form-label">Remark / notes</label>
                <textarea className="form-input" rows={2} placeholder="e.g. Old bill from 2023 paper records"
                  value={remarkForm.remark} onChange={e => onRemarkField('remark', e.target.value)} />
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={closeRemark} disabled={remarkBusy}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={submitRemark} disabled={remarkBusy}>
                {remarkBusy ? 'Saving…' : 'Save remark invoice'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Import modal ── */}
      {importOpen && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) closeImport(); }}>
          <div className="modal" style={{ maxWidth: 860, width: '95%', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header">
              <h3 className="modal-title">Import Invoices from Excel</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeImport} style={{ marginLeft: 'auto' }}>✕</button>
            </div>

            <div className="modal-body" style={{ overflowY: 'auto', flex: 1 }}>
              {importErr && (
                <div style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 8, background: 'rgba(220,80,80,0.12)', color: '#f0a8a8', fontSize: 13 }}>
                  {importErr}
                </div>
              )}

              {/* File upload */}
              <div style={{ marginBottom: 20 }}>
                <label style={{ fontWeight: 600, fontSize: 13, display: 'block', marginBottom: 8 }}>
                  Select Excel file (.xlsx)
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <input ref={fileInputRef} type="file" accept=".xlsx,.xls" onChange={onImportFile} />
                  {importFileName && <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{importFileName}</span>}
                </div>
                <p style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 6 }}>
                  The "Invoice" sheet will be read automatically. Customers not in the system will be created.
                  Large files are imported in batches of {IMPORT_BATCH_SIZE} rows — click <strong>Validate</strong> first, then <strong>Import</strong>.
                </p>
              </div>

              {importProgress && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                    <span style={{ fontWeight: 600, color: 'var(--text-2)' }}>
                      Importing batch {importProgress.batch} of {importProgress.batchTotal}…
                    </span>
                    <span style={{ color: 'var(--text-3)' }}>
                      {Math.min(importProgress.done + IMPORT_BATCH_SIZE, importProgress.total)} / {importProgress.total}
                    </span>
                  </div>
                  <div style={{ height: 8, background: 'var(--border)', borderRadius: 4, overflow: 'hidden' }}>
                    <div style={{
                      height: '100%',
                      width: `${importProgress.total ? Math.min(100, Math.round((importProgress.done / importProgress.total) * 100)) : 0}%`,
                      background: 'var(--accent)',
                      transition: 'width 0.2s ease',
                    }} />
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 4 }}>
                    {importProgress.imported} invoices saved so far
                  </div>
                </div>
              )}

              {/* Preview */}
              {importRawRows.length > 0 && importPreviewCols.length > 0 && (
                <div style={{ marginBottom: 20 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
                    Preview — {importRawRows.length} rows found (showing first 10)
                  </div>
                  <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                    <table className="table">
                      <thead>
                        <tr>
                          {importPreviewCols.map((c) => <th key={c.header}>{c.label}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {importRawRows.slice(0, 10).map((row, i) => (
                          <tr key={i}>
                            {importPreviewCols.map((c) => {
                              const v = row[c.header];
                              const display = (c.label === 'Date')
                                ? fmtExcelDate(v)
                                : (v == null || v === '') ? '—' : String(v);
                              return <td key={c.header} style={{ fontSize: 12 }}>{display}</td>;
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Validation result */}
              {importValidation && (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Validation</div>
                  <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 8 }}>
                    Total: {importValidation.stats?.totalRows ?? '—'} rows ·{' '}
                    Valid: {importValidation.validRowIndices?.length ?? '—'} ·{' '}
                    Invalid: {importValidation.stats?.invalidRows ?? '—'}
                  </p>
                  {importValidation.errors?.length > 0 && (
                    <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                      <table className="table">
                        <thead><tr><th>Row</th><th>Field</th><th>Issue</th></tr></thead>
                        <tbody>
                          {importValidation.errors.slice(0, 50).map((e, i) => (
                            <tr key={i}>
                              <td style={{ fontSize: 12 }}>{(e.rowIndex ?? 0) + 2}</td>
                              <td style={{ fontSize: 12 }}>{e.field}</td>
                              <td style={{ fontSize: 12 }}>{e.message}</td>
                            </tr>
                          ))}
                          {importValidation.errors.length > 50 && (
                            <tr><td colSpan={3} style={{ textAlign: 'center', color: 'var(--text-3)', fontSize: 12 }}>
                              …and {importValidation.errors.length - 50} more
                            </td></tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Commit result */}
              {importResult && (
                <div style={{ padding: '12px 16px', background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.3)', borderRadius: 8, fontSize: 13 }}>
                  Imported <strong>{importResult.imported}</strong> invoices
                  {importResult.skipped > 0 && <>, skipped <strong>{importResult.skipped}</strong> rows with issues</>}.
                </div>
              )}
            </div>

            <div className="modal-footer" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={closeImport} disabled={importBusy}>
                {importResult ? 'Close' : 'Cancel'}
              </button>
              {importRawRows.length > 0 && !importResult && (
                <>
                  <button type="button" className="btn btn-secondary" onClick={runImportValidate} disabled={importBusy}>
                    {importBusy ? 'Working…' : 'Validate'}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={runImportCommit} disabled={importBusy}>
                    {importBusy
                      ? 'Importing…'
                      : `Import ${importValidation?.validRowIndices?.length ?? importRawRows.length} rows`}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      </>
      )}

      {mainTab === 'receipts' && (
      <>
      {/* ── Receipts filters ── */}
      <div className="card" style={{ padding: '12px 16px', marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          <input type="text" className="form-input" style={{ flex: '1 1 220px' }} value={receiptSearch}
            onChange={(e) => setReceiptSearch(e.target.value)}
            placeholder="Search receipt # or shop name…" />
          <input type="date" className="form-input" style={{ flex: '0 0 150px' }} value={receiptStartDate}
            onChange={(e) => setReceiptStartDate(e.target.value)} title="From date" />
          <input type="date" className="form-input" style={{ flex: '0 0 150px' }} value={receiptEndDate}
            onChange={(e) => setReceiptEndDate(e.target.value)} title="To date" />
          <select className="form-select" style={{ flex: '0 0 190px' }} value={receiptShopFilter}
            onChange={(e) => setReceiptShopFilter(e.target.value)}>
            <option value="">All Shops</option>
            {receiptShops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select className="form-select" style={{ flex: '0 0 170px' }} value={receiptRepFilter}
            onChange={(e) => setReceiptRepFilter(e.target.value)}>
            <option value="">All Sales Reps</option>
            {salespersons.map((sp) => <option key={sp.id} value={sp.id}>{sp.full_name || sp.username}</option>)}
          </select>
          <select className="form-select" style={{ flex: '0 0 150px' }} value={receiptStatusFilter}
            onChange={(e) => setReceiptStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="edited">Edited</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-3)', flex: 1 }}>
            {filteredReceiptRows.length} record{filteredReceiptRows.length !== 1 ? 's' : ''}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={exportReceiptsExcel}>
            ↓ Excel
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={exportReceiptsPdf}>
            ↓ PDF
          </button>
        </div>
      </div>

      {/* ── Receipts table ── */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {receiptLoading ? (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <div className="spinner" /> Loading…
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Receipt #</th>
                  <th>Date</th>
                  <th>Shop</th>
                  <th>Sales Rep</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th>Settled Details</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredReceiptRows.length === 0 ? (
                  <tr><td colSpan={8} className="table-empty">No receipts found</td></tr>
                ) : filteredReceiptRows.map((r) => (
                  <tr key={r.id}>
                    <td className="mono text-strong">{r.receipt_number}</td>
                    <td className="mono" style={{ fontSize: 12 }}>{receiptFmtDate(r.receipt_date)}</td>
                    <td>{r.shop_name}</td>
                    <td style={{ fontSize: 13 }}>{r.rep_name}{r.rep_number ? ` (#${r.rep_number})` : ''}</td>
                    <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{receiptFmt(r.total_applied)}</td>
                    <td style={{ fontSize: 12 }}>
                      {r.settled_invoice_count > 0
                        ? <span className="badge badge-info">{r.settled_invoice_count} invoice{r.settled_invoice_count > 1 ? 's' : ''}</span>
                        : <span className="text-muted">Advance only</span>}
                      {r.cheque_count > 0 && <span className="badge badge-neutral" style={{ marginLeft: 4 }}>Cheque</span>}
                    </td>
                    <td><span className={`badge ${RECEIPT_STATUS_BADGE[r.status] || 'badge-neutral'}`} style={{ textTransform: 'capitalize' }}>{r.status}</span></td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => openReceiptDetail(r.id)}>View</button>
                      {r.status !== 'cancelled' && (
                        <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 4 }} disabled={printingReceiptPdf}
                          onClick={() => onPrintReceipt(r.id, r.receipt_number)}>
                          Print
                        </button>
                      )}
                      {isAdminLevel && r.status !== 'cancelled' && (
                        <>
                          <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 4 }} onClick={() => openEditReceipt(r)}>
                            Edit
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 4, color: 'var(--danger, #b91c1c)' }}
                            onClick={() => onCancelReceipt(r.id)}>
                            Cancel
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── New / Edit Receipt modal ── */}
      {receiptFormOpen && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) closeReceiptForm(); }}>
          <div className="modal" style={{ maxWidth: 560, width: '95%', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header">
              <h3 className="modal-title">{receiptEditTarget ? `Edit Receipt ${receiptEditTarget.receipt_number}` : 'New Receipt'}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeReceiptForm} style={{ marginLeft: 'auto' }}>✕</button>
            </div>
            <div className="modal-body" style={{ overflowY: 'auto', flex: 1 }}>
              {receiptFormErr && <div className="alert alert-error" style={{ marginBottom: 12 }}>{receiptFormErr}</div>}

              {!receiptEditTarget && (
                <div className="form-group">
                  <label className="form-label">Shop *</label>
                  <select className="form-select" value={receiptFormShopId} onChange={(e) => onReceiptShopChange(e.target.value)}>
                    <option value="">— Select shop —</option>
                    {receiptShops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
              )}
              {receiptEditTarget && (
                <div className="form-group">
                  <label className="form-label">Shop</label>
                  <input className="form-input" value={receiptEditTarget.shop_name} disabled />
                </div>
              )}

              {receiptShopContext && (
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 12 }}>
                  Customer advance balance: <strong>{receiptFmt(receiptShopContext.advance_balance)}</strong>
                </div>
              )}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="form-group">
                  <label className="form-label">Cash (Rs)</label>
                  <input type="number" min="0" step="0.01" className="form-input" value={receiptForm.cash}
                    onChange={(e) => setReceiptForm((f) => ({ ...f, cash: e.target.value }))} />
                </div>
                <div className="form-group">
                  <label className="form-label">Return from advance (Rs)</label>
                  <input type="number" min="0" step="0.01" className="form-input" value={receiptForm.returnAmt}
                    onChange={(e) => setReceiptForm((f) => ({ ...f, returnAmt: e.target.value }))} />
                </div>
              </div>

              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={receiptForm.chequeOn}
                    onChange={(e) => setReceiptForm((f) => ({ ...f, chequeOn: e.target.checked }))} />
                  <span className="form-label" style={{ margin: 0 }}>Cheque</span>
                </label>
              </div>
              {receiptForm.chequeOn && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
                  <div className="form-group">
                    <label className="form-label">Cheque amount (Rs) *</label>
                    <input type="number" min="0.01" step="0.01" className="form-input" value={receiptForm.chequeAmt}
                      onChange={(e) => setReceiptForm((f) => ({ ...f, chequeAmt: e.target.value }))} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Cheque number *</label>
                    <input className="form-input" value={receiptForm.chequeNo}
                      onChange={(e) => setReceiptForm((f) => ({ ...f, chequeNo: e.target.value }))} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Bank *</label>
                    <input className="form-input" value={receiptForm.chequeBank}
                      onChange={(e) => setReceiptForm((f) => ({ ...f, chequeBank: e.target.value }))} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Cheque date *</label>
                    <input type="date" className="form-input" min="2020-01-01" max="2035-12-31" value={receiptForm.chequeDate}
                      onChange={(e) => setReceiptForm((f) => ({ ...f, chequeDate: e.target.value }))} />
                  </div>
                </div>
              )}

              <div className="form-group">
                <label className="form-label">If excess cash is paid</label>
                <select className="form-select" value={receiptForm.changeDisposition}
                  onChange={(e) => setReceiptForm((f) => ({ ...f, changeDisposition: e.target.value }))}>
                  <option value="change">Give change back</option>
                  <option value="advance">Keep as customer advance</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Next visit date (optional)</label>
                <input type="date" className="form-input" value={receiptForm.nextVisitDate}
                  onChange={(e) => setReceiptForm((f) => ({ ...f, nextVisitDate: e.target.value }))} />
              </div>

              {!receiptEditTarget && receiptShopContext?.open_invoices?.length > 0 && (
                <div className="form-group">
                  <label className="form-label">Open invoices (uncheck to exclude from this settlement)</label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 160, overflowY: 'auto' }}>
                    {receiptShopContext.open_invoices.map((inv) => (
                      <label key={inv.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, padding: '4px 8px', border: '1px solid var(--border)', borderRadius: 6 }}>
                        <input type="checkbox" checked={!receiptForm.excludedInvoiceIds.includes(inv.id)}
                          onChange={() => toggleExcludeInvoice(inv.id)} />
                        <span className="mono">{inv.invoice_number}</span>
                        <span style={{ marginLeft: 'auto', color: 'var(--text-3)' }}>{receiptFmt(inv.balance_due)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {receiptEditTarget && (
                <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 14 }}>
                  Editing re-applies these amounts to currently open invoices oldest-first. The original settlement is reversed first.
                </p>
              )}

              {receiptEditTarget && (
                <div className="form-group">
                  <label className="form-label">Edit reason *</label>
                  <textarea className="form-input" rows={2} value={receiptForm.reason}
                    onChange={(e) => setReceiptForm((f) => ({ ...f, reason: e.target.value }))} />
                </div>
              )}
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={closeReceiptForm} disabled={receiptFormBusy}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={submitReceiptForm} disabled={receiptFormBusy}>
                {receiptFormBusy ? 'Saving…' : (receiptEditTarget ? 'Save changes' : 'Create receipt')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Cancel receipt modal ── */}
      {receiptCancelId && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setReceiptCancelId(null); }}>
          <div className="modal" style={{ maxWidth: 420, width: '95%' }}>
            <div className="modal-header">
              <h3 className="modal-title">Cancel Receipt</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReceiptCancelId(null)} style={{ marginLeft: 'auto' }}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 14, lineHeight: 1.5 }}>
                This restores the balances of any invoices this receipt settled, reverses the customer's advance balance change, and cancels its cheque (if still pending). Enter a reason (required).
              </p>
              <textarea className="form-textarea" rows={3} placeholder="Cancellation reason…" value={receiptCancelReason}
                onChange={(e) => setReceiptCancelReason(e.target.value)} style={{ width: '100%', boxSizing: 'border-box' }} />
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setReceiptCancelId(null)} disabled={receiptCancelBusy}>Back</button>
              <button type="button" className="btn btn-danger" disabled={receiptCancelBusy || !receiptCancelReason.trim()} onClick={submitCancelReceipt}>
                {receiptCancelBusy ? 'Cancelling…' : 'Cancel Receipt'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Receipt detail (View) modal ── */}
      {(receiptDetail || receiptDetailLoading) && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setReceiptDetail(null)}
        >
          <div className="card" role="dialog" aria-modal="true" style={{ maxWidth: 600, width: '100%', maxHeight: '90vh', overflow: 'auto', padding: 20 }}
            onClick={(e) => e.stopPropagation()}>
            {receiptDetailLoading ? (
              <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-3)' }}>Loading…</div>
            ) : receiptDetail && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 }}>
                  <div>
                    <div style={{ fontSize: 12, color: 'var(--text-3)' }}>Receipt</div>
                    <h3 style={{ margin: '4px 0 0', fontSize: 20 }} className="mono">{receiptDetail.receipt.receipt_number}</h3>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReceiptDetail(null)}>Close</button>
                </div>
                <div style={{ fontSize: 14, marginBottom: 6 }}><strong>{receiptDetail.receipt.shop_name}</strong></div>
                <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 4 }}>
                  Rep: {receiptDetail.receipt.rep_name} · Date: {receiptFmtDate(receiptDetail.receipt.receipt_date)}
                </div>
                {receiptDetail.receipt.cancelled_at && (
                  <div style={{ marginTop: 10, padding: 10, background: 'rgba(239,68,68,0.08)', borderRadius: 8, fontSize: 13 }}>
                    <strong>Cancelled</strong> by {receiptDetail.receipt.cancelled_by_name || '—'}: {receiptDetail.receipt.cancel_reason}
                  </div>
                )}
                {receiptDetail.receipt.edited_at && !receiptDetail.receipt.cancelled_at && (
                  <div style={{ marginTop: 10, padding: 10, background: 'rgba(245,158,11,0.08)', borderRadius: 8, fontSize: 13 }}>
                    Last edited by {receiptDetail.receipt.edited_by_name || '—'}: {receiptDetail.receipt.edit_reason}
                  </div>
                )}

                <div style={{ marginTop: 14, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
                  <div>Cash <strong>{receiptFmt(receiptDetail.receipt.cash_amount)}</strong></div>
                  <div>Cheque <strong>{receiptFmt(receiptDetail.receipt.cheque_amount)}</strong></div>
                  <div>Return (advance used) <strong>{receiptFmt(receiptDetail.receipt.return_amount)}</strong></div>
                  <div>Change given <strong>{receiptFmt(receiptDetail.receipt.change_amount)}</strong></div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14, fontSize: 16, fontWeight: 700 }}>
                  <span>Total Applied</span>
                  <span>{receiptFmt(receiptDetail.receipt.total_applied)}</span>
                </div>

                <div style={{ fontSize: 12, fontWeight: 700, margin: '16px 0 8px' }}>Settled Details</div>
                <div className="table-wrap">
                  <table className="table" style={{ fontSize: 13 }}>
                    <thead><tr><th>Invoice</th><th>Method</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
                    <tbody>
                      {(receiptDetail.settlements || []).length === 0 ? (
                        <tr><td colSpan={3} style={{ color: 'var(--text-3)' }}>No invoices applied — recorded as advance.</td></tr>
                      ) : receiptDetail.settlements.map((s) => (
                        <tr key={s.id}>
                          <td className="mono">{s.invoice_number}</td>
                          <td style={{ textTransform: 'capitalize' }}>{s.payment_method}</td>
                          <td style={{ textAlign: 'right' }}>{receiptFmt(s.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {(receiptDetail.cheques || []).length > 0 && (
                  <>
                    <div style={{ fontSize: 12, fontWeight: 700, margin: '16px 0 8px' }}>Cheque</div>
                    {receiptDetail.cheques.map((c) => (
                      <div key={c.id} style={{ fontSize: 13, marginBottom: 4 }}>
                        {c.cheque_number} · {c.bank} · {receiptFmtDate(c.cheque_date)} · {receiptFmt(c.face_amount)} · <span style={{ textTransform: 'capitalize' }}>{c.status}</span>
                      </div>
                    ))}
                  </>
                )}

                {!receiptDetail.receipt.cancelled_at && (
                  <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="btn btn-secondary btn-sm" disabled={printingReceiptPdf}
                      onClick={() => onPrintReceipt(receiptDetail.receipt.id, receiptDetail.receipt.receipt_number)}>
                      {printingReceiptPdf ? 'Preparing…' : 'Print'}
                    </button>
                    {isAdminLevel && (
                      <>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setReceiptDetail(null); openEditReceipt(receiptDetail.receipt); }}>
                          Edit
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" style={{ color: '#b91c1c' }}
                          onClick={() => onCancelReceipt(receiptDetail.receipt.id)}>
                          Cancel receipt
                        </button>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
      </>
      )}

      {/* ── Delete reason modal ── */}
      {deleteModal.open && (
        <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget && !deleteModal.busy) setDeleteModal(d => ({ ...d, open: false })); }}>
          <div className="modal" style={{ maxWidth: 420, width: '95%' }}>
            <div className="modal-header">
              <h3 className="modal-title" style={{ color: 'var(--danger)' }}>
                {deleteModal.bulk
                  ? `Delete ${deleteModal.ids.length} invoice${deleteModal.ids.length !== 1 ? 's' : ''}`
                  : 'Delete Invoice'}
              </h3>
              <button type="button" className="btn btn-ghost btn-sm"
                onClick={() => setDeleteModal(d => ({ ...d, open: false }))} disabled={deleteModal.busy}
                style={{ marginLeft: 'auto' }}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 14, lineHeight: 1.5 }}>
                This will cancel the invoice{deleteModal.bulk && 's'}. This cannot be undone.
                Enter a reason (minimum 8 characters) to confirm.
              </p>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">
                  Reason <span style={{ color: 'var(--danger)' }}>*</span>
                  <span style={{ fontWeight: 400, color: 'var(--text-3)', marginLeft: 8 }}>
                    ({deleteModal.reason.trim().length}/8 min)
                  </span>
                </label>
                <textarea className="form-input" rows={3}
                  placeholder="Describe why this invoice is being deleted…"
                  value={deleteModal.reason}
                  onChange={(e) => setDeleteModal(d => ({ ...d, reason: e.target.value }))}
                  style={{ width: '100%', boxSizing: 'border-box' }} />
              </div>
            </div>
            <div className="modal-footer" style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary"
                onClick={() => setDeleteModal(d => ({ ...d, open: false }))} disabled={deleteModal.busy}>
                Cancel
              </button>
              <button type="button" className="btn btn-danger"
                disabled={deleteModal.busy || deleteModal.reason.trim().length < 8}
                onClick={submitDelete}>
                {deleteModal.busy ? 'Deleting…' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Layout>
  );
}
