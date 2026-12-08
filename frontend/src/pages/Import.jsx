import { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import Layout from '../components/Layout';
import { importsApi } from '../services/day11';

const IMPORT_TYPES = [
  { value: 'customer_categories', label: 'Customer Categories', hint: 'Import first — needed before Customers' },
  { value: 'customers',           label: 'Customers',           hint: 'Requires categories to exist' },
  { value: 'routes',              label: 'Sales Routes',        hint: 'Requires salespersons to exist' },
  { value: 'shops',               label: 'Shops / Outlets',     hint: 'Requires customers & routes to exist' },
  { value: 'products',            label: 'Products',            hint: '' },
  { value: 'stock_balances',      label: 'Stock Balances',      hint: 'Requires products to exist' },
  { value: 'historical_invoices', label: 'Historical Invoices', hint: 'Requires customers to exist' },
];

const SYSTEM_FIELDS = {
  customer_categories: [
    { key: 'name',             label: 'Category Name',      required: true  },
    { key: 'discount_percent', label: 'Discount % (0–100)', required: false },
  ],
  customers: [
    { key: 'name',          label: 'Name',          required: true  },
    { key: 'category_name', label: 'Category name', required: false },
    { key: 'category_id',   label: 'Category ID',   required: false },
    { key: 'address',       label: 'Address',       required: false },
    { key: 'phone',         label: 'Phone',         required: false },
    { key: 'credit_limit',  label: 'Credit limit',  required: false },
  ],
  routes: [
    { key: 'name',             label: 'Route Name',           required: true  },
    { key: 'region',           label: 'Region',               required: false },
    { key: 'salesperson_name', label: 'Salesperson Name',     required: false },
    { key: 'salesperson_id',   label: 'Salesperson ID',       required: false },
  ],
  shops: [
    { key: 'name',          label: 'Shop / Outlet Name', required: true  },
    { key: 'customer_name', label: 'Customer Name',      required: false },
    { key: 'customer_id',   label: 'Customer ID',        required: false },
    { key: 'route_name',    label: 'Route Name',         required: false },
    { key: 'route_id',      label: 'Route ID',           required: false },
    { key: 'address',       label: 'Address',            required: false },
    { key: 'next_visit_date', label: 'Next Visit Date',  required: false },
  ],
  products: [
    { key: 'sku',                  label: 'SKU',                    required: true  },
    { key: 'name',                 label: 'Name',                   required: true  },
    { key: 'unit',                 label: 'Unit',                   required: true  },
    { key: 'category',             label: 'Category',               required: false },
    { key: 'reorder_level',        label: 'Reorder level',          required: false },
    { key: 'is_finished_good',     label: 'Finished good (Y/N)',    required: false },
    { key: 'default_selling_price',label: 'Default selling price',  required: false },
    { key: 'is_active',            label: 'Active (Y/N)',           required: false },
  ],
  stock_balances: [
    { key: 'product_sku',    label: 'Product SKU',                              required: false },
    { key: 'product_id',     label: 'Product ID',                               required: false },
    { key: 'batch_no',       label: 'Batch no.',                                required: true  },
    { key: 'store_type',     label: 'Store type (raw_material/finished_goods/marketing)', required: true },
    { key: 'qty_available',  label: 'Qty',                                      required: true  },
    { key: 'cost_price',     label: 'Cost price',                               required: true  },
    { key: 'expiry_date',    label: 'Expiry date',                              required: false },
  ],
  historical_invoices: [
    { key: 'invoice_number', label: 'Invoice number', required: true  },
    { key: 'customer_id',    label: 'Customer ID',    required: false },
    { key: 'customer_name',  label: 'Customer name',  required: false },
    { key: 'invoice_date',   label: 'Invoice date',   required: true  },
    { key: 'total_amount',   label: 'Total amount',   required: true  },
    { key: 'balance_due',    label: 'Balance due',    required: false },
    { key: 'due_date',       label: 'Due date',       required: false },
    { key: 'status',         label: 'Status',         required: false },
    { key: 'amount_paid',    label: 'Amount paid',    required: false },
  ],
  vdrex_legacy: [
    { key: 'Inv.No',           label: 'Inv.No (auto)',          required: true  },
    { key: 'Customer',         label: 'Customer (auto)',        required: true  },
    { key: 'Inv.Date',         label: 'Inv.Date (auto)',        required: true  },
    { key: 'Bill Amount',      label: 'Bill Amount (auto)',     required: true  },
    { key: 'Status',           label: 'Status: Yes/No/Cancel', required: false },
    { key: 'Received Amount',  label: 'Received Amount (auto)', required: false },
    { key: 'Received Date',    label: 'Received Date (auto)',  required: false },
  ],
};

function buildMapping(headers, importType) {
  const fields = SYSTEM_FIELDS[importType];
  const mapping = {};
  for (const f of fields) {
    const norm = f.key.toLowerCase();
    const spaced = f.key.replace(/_/g, ' ');
    const labelLo = f.label.toLowerCase();
    const j = headers.findIndex((h) => {
      const l = String(h || '').trim().toLowerCase();
      return l === norm || l === spaced || l === labelLo;
    });
    if (j >= 0) mapping[headers[j]] = f.key;
  }
  return mapping;
}

export default function Import() {
  const [step, setStep] = useState(1);
  const [importType, setImportType] = useState('customer_categories');
  const [fileName, setFileName] = useState('');
  const [sheetNames, setSheetNames] = useState([]);
  const [activeSheet, setActiveSheet] = useState('');
  const [workbook, setWorkbook] = useState(null);
  const [headers, setHeaders] = useState([]);
  const [rawRows, setRawRows] = useState([]);
  const [mapping, setMapping] = useState({});
  const [templates, setTemplates] = useState([]);
  const [templateName, setTemplateName] = useState('');
  const [validateResult, setValidateResult] = useState(null);
  const [logs, setLogs] = useState([]);
  const [partial, setPartial] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [commitResult, setCommitResult] = useState(null);

  const previewRows = useMemo(() => rawRows.slice(0, 10), [rawRows]);
  const fields = SYSTEM_FIELDS[importType] || [];

  const loadTemplates = useCallback(async () => {
    try {
      const res = await importsApi.listTemplates();
      setTemplates(res.data.templates || []);
    } catch {
      /* ignore */
    }
  }, []);

  const loadLogs = useCallback(async () => {
    try {
      const res = await importsApi.listLogs({ limit: 20 });
      setLogs(res.data.logs || []);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    loadTemplates();
    loadLogs();
  }, [loadTemplates, loadLogs]);

  const parseSheet = useCallback((wb, sheetName, currentImportType) => {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) return;
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    if (!rows.length) { setErr('Sheet is empty'); return; }
    const hdr = rows[0].map((c) => String(c ?? '').trim()).filter(Boolean);
    setHeaders(hdr);
    const data = [];
    for (let i = 1; i < rows.length; i++) {
      const line = rows[i];
      const obj = {};
      let any = false;
      hdr.forEach((h, j) => {
        const v = line[j];
        if (v !== '' && v !== undefined && v !== null) any = true;
        obj[h] = v;
      });
      if (any) data.push(obj);
    }
    setRawRows(data);
    setMapping(buildMapping(hdr, currentImportType));
    setValidateResult(null);
    setCommitResult(null);
    setStep(2);
  }, []);

  const onFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr('');
    setValidateResult(null);
    setCommitResult(null);
    setFileName(file.name);
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' }); // no cellDates — keep raw serials for vdrex
    setWorkbook(wb);
    setSheetNames(wb.SheetNames);
    // For Vdrex legacy, auto-select the "Invoice" sheet
    const preferredSheet = importType === 'vdrex_legacy'
      ? (wb.SheetNames.find(s => s.toLowerCase() === 'invoice') || wb.SheetNames[0])
      : wb.SheetNames[0];
    setActiveSheet(preferredSheet);
    parseSheet(wb, preferredSheet, importType);
  };

  const onSheetChange = (name) => {
    setActiveSheet(name);
    if (workbook) parseSheet(workbook, name, importType);
  };

  const applyImportType = (t) => {
    setImportType(t);
    if (headers.length) setMapping(buildMapping(headers, t));
    setValidateResult(null);
    setCommitResult(null);
  };

  const setMap = (systemKey, excelHeader) => {
    setMapping((m) => {
      const next = { ...m };
      for (const k of Object.keys(next)) {
        if (next[k] === systemKey) delete next[k];
      }
      if (excelHeader) next[excelHeader] = systemKey;
      return next;
    });
  };

  const runValidate = async () => {
    setBusy(true);
    setErr('');
    setValidateResult(null);
    setCommitResult(null);
    try {
      const res = await importsApi.validate({
        importType,
        rows: rawRows,
        mapping,
      });
      setValidateResult(res.data);
      setStep(3);
    } catch (ex) {
      setErr(ex.response?.data?.message || ex.message || 'Validation failed');
    } finally {
      setBusy(false);
    }
  };

  const runCommit = async () => {
    setBusy(true);
    setErr('');
    setCommitResult(null);
    try {
      const res = await importsApi.commit({
        importType,
        rows: rawRows,
        mapping,
        partial,
        originalFilename: fileName || 'import.xlsx',
      });
      setCommitResult(res.data);
      await loadLogs();
    } catch (ex) {
      const d = ex.response?.data;
      if (d?.errors) setValidateResult({ ...d, success: true });
      setErr(d?.message || ex.message || 'Commit failed');
    } finally {
      setBusy(false);
    }
  };

  const saveTemplate = async () => {
    if (!templateName.trim()) {
      setErr('Enter a template name');
      return;
    }
    setBusy(true);
    try {
      await importsApi.createTemplate({
        name: templateName.trim(),
        importType,
        mappingJson: mapping,
      });
      setTemplateName('');
      await loadTemplates();
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const loadTemplate = (tpl) => {
    if (tpl.import_type !== importType) {
      setImportType(tpl.import_type);
    }
    setMapping(tpl.mapping_json || {});
    setErr('');
  };

  const downloadErrors = async (logId) => {
    try {
      const res = await importsApi.downloadErrorsCsv(logId);
      const blob = new Blob([res.data], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `import-${logId}-errors.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      setErr('Could not download CSV');
    }
  };

  return (
    <Layout title="Data import">
      <div className="page-card" style={{ maxWidth: 1100 }}>
        <p style={{ color: 'var(--text-2)', marginBottom: 20, fontSize: 14 }}>
          Upload an Excel file (.xlsx / .xls), map columns to system fields, validate, then commit. Validation runs on the
          server; files are parsed in the browser.
        </p>

        {err && (
          <div style={{ marginBottom: 16, padding: 12, borderRadius: 8, background: 'rgba(220, 80, 80, 0.12)', color: '#f0a8a8', fontSize: 14 }}>
            {err}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginBottom: 24, flexWrap: 'wrap' }}>
          {[1, 2, 3].map((s) => (
            <span
              key={s}
              style={{
                padding: '6px 12px',
                borderRadius: 8,
                fontSize: 13,
                background: step >= s ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                color: step >= s ? 'var(--accent)' : 'var(--text-3)',
                border: '1px solid var(--border)',
              }}
            >
              {s === 1 && '1. Type & file'}
              {s === 2 && '2. Mapping'}
              {s === 3 && '3. Results'}
            </span>
          ))}
        </div>

        {/* ── Step 1: Type + File ── */}
        <section style={{ marginBottom: 28 }}>
          <h3 style={{ fontSize: 15, marginBottom: 12 }}>1. Import type</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 8, marginBottom: 8 }}>
            {IMPORT_TYPES.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => applyImportType(t.value)}
                style={{
                  padding: '10px 14px', borderRadius: 10, textAlign: 'left', cursor: 'pointer',
                  border: `2px solid ${importType === t.value ? 'var(--accent)' : 'var(--border)'}`,
                  background: importType === t.value ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  color: importType === t.value ? 'var(--accent)' : 'var(--text-1)',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 13 }}>{t.label}</div>
                {t.hint && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 2 }}>{t.hint}</div>}
              </button>
            ))}
          </div>
        </section>

        <section style={{ marginBottom: 28 }}>
          <h3 style={{ fontSize: 15, marginBottom: 12 }}>2. Excel file</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <input type="file" accept=".xlsx,.xls" onChange={onFile} />
            {fileName && <span style={{ color: 'var(--text-2)', fontSize: 13 }}>{fileName}</span>}
          </div>
          {sheetNames.length > 1 && (
            <div style={{ marginTop: 12 }}>
              <label style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, display: 'block' }}>
                Sheet — your file has {sheetNames.length} sheets. Select which one to import:
              </label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {sheetNames.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => onSheetChange(s)}
                    style={{
                      padding: '5px 14px', borderRadius: 20, fontSize: 12, fontWeight: 600, cursor: 'pointer',
                      border: `1.5px solid ${activeSheet === s ? 'var(--accent)' : 'var(--border)'}`,
                      background: activeSheet === s ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                      color: activeSheet === s ? 'var(--accent)' : 'var(--text-2)',
                    }}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 8 }}>
            {rawRows.length} data rows loaded{headers.length > 0 && ` · ${headers.length} columns`}
          </div>
        </section>

        {headers.length > 0 && (
          <section style={{ marginBottom: 28 }}>
            <h3 style={{ fontSize: 15, marginBottom: 12 }}>3. Column mapping</h3>
            {importType === 'vdrex_legacy' ? (
              <div style={{ padding: '12px 16px', background: '#d1fae5', border: '1.5px solid #6ee7b7', borderRadius: 10, fontSize: 13, color: '#065f46', marginBottom: 16 }}>
                <strong>✓ Auto-mapped</strong> — Columns are automatically matched for the Vdrex Invoice Record format.<br />
                • Dates (Excel serials) converted automatically (e.g. 44774 → 2022-08-01)<br />
                • Status: "Yes" = Paid, "No" = Unpaid, "Cancel" = skipped<br />
                • Balance due calculated as <em>Bill Amount − Received Amount</em><br />
                • <strong>Customers auto-created</strong> if they don't exist yet — no need to import customers first
              </div>
            ) : (
              <p style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 12 }}>
                Map each system field to a column from your file. Category can be ID or name for customers.
              </p>
            )}
            <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
              {fields.map((f) => (
                <label key={f.key} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13 }}>
                  <span>
                    {f.label}
                    {f.required && <span style={{ color: 'var(--danger)' }}> *</span>}
                  </span>
                  <select
                    className="input"
                    value={Object.keys(mapping).find((k) => mapping[k] === f.key) || ''}
                    onChange={(e) => setMap(f.key, e.target.value || '')}
                  >
                    <option value="">—</option>
                    {headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>

            <div style={{ marginTop: 20, display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'end' }}>
              <div>
                <div style={{ fontSize: 12, marginBottom: 4 }}>Saved templates</div>
                <select
                  className="input"
                  style={{ minWidth: 200 }}
                  onChange={(e) => {
                    const id = e.target.value;
                    const tpl = templates.find((t) => String(t.id) === id);
                    if (tpl) loadTemplate(tpl);
                  }}
                  defaultValue=""
                >
                  <option value="">Load…</option>
                  {templates
                    .filter((t) => t.import_type === importType)
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <div style={{ fontSize: 12, marginBottom: 4 }}>Save as</div>
                <input
                  className="input"
                  placeholder="Template name"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  style={{ width: 180 }}
                />
              </div>
              <button type="button" className="btn btn-secondary" onClick={saveTemplate} disabled={busy}>
                Save mapping
              </button>
            </div>
          </section>
        )}

        {previewRows.length > 0 && (
          <section style={{ marginBottom: 24 }}>
            <h3 style={{ fontSize: 15, marginBottom: 12 }}>Preview (first 10 rows)</h3>
            <div style={{ overflowX: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    {headers.map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map((row, i) => (
                    <tr key={i}>
                      {headers.map((h) => (
                        <td key={h}>{String(row[h] ?? '')}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', marginBottom: 24 }}>
          <button type="button" className="btn btn-primary" onClick={runValidate} disabled={busy || rawRows.length === 0}>
            {busy ? 'Working…' : 'Validate'}
          </button>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={partial} onChange={(e) => setPartial(e.target.checked)} />
            Partial import (skip invalid rows)
          </label>
          <button
            type="button"
            className="btn btn-primary"
            onClick={runCommit}
            disabled={busy || rawRows.length === 0}
          >
            Commit
          </button>
        </div>

        {validateResult && (
          <section style={{ marginBottom: 24 }}>
            <h3 style={{ fontSize: 15, marginBottom: 12 }}>Validation</h3>
            {validateResult.recommendReview && (
              <p style={{ color: 'var(--warning, #c9a227)', marginBottom: 12, fontSize: 13 }}>
                More than 20% of rows have issues — review recommended.
              </p>
            )}
            <p style={{ fontSize: 13, color: 'var(--text-2)' }}>
              Total rows: {validateResult.stats?.totalRows ?? '—'} · Invalid rows:{' '}
              {validateResult.stats?.invalidRows ?? validateResult.errors?.length ?? '—'}
            </p>
            {validateResult.errors?.length > 0 && (
              <div style={{ overflowX: 'auto', marginTop: 12 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Field</th>
                      <th>Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {validateResult.errors.map((e, i) => (
                      <tr key={i}>
                        <td>{(e.rowIndex ?? 0) + 1}</td>
                        <td>{e.field}</td>
                        <td>{e.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {commitResult && (
          <section style={{ marginBottom: 24 }}>
            <h3 style={{ fontSize: 15, marginBottom: 12 }}>Commit result</h3>
            <p style={{ fontSize: 14 }}>
              Imported: <strong>{commitResult.imported}</strong> · Skipped:{' '}
              <strong>{commitResult.skipped}</strong>
              {commitResult.importLogId && (
                <>
                  {' '}
                  · Log #{commitResult.importLogId}{' '}
                  <button type="button" className="btn btn-secondary" onClick={() => downloadErrors(commitResult.importLogId)}>
                    Download errors CSV
                  </button>
                </>
              )}
            </p>
          </section>
        )}

        <section>
          <h3 style={{ fontSize: 15, marginBottom: 12 }}>Recent import logs</h3>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Type</th>
                  <th>File</th>
                  <th>Imported</th>
                  <th>Skipped</th>
                  <th>When</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td>{l.id}</td>
                    <td>{l.import_type}</td>
                    <td>{l.original_filename}</td>
                    <td>{l.imported_rows}</td>
                    <td>{l.skipped_rows}</td>
                    <td>{l.completed_at ? new Date(l.completed_at).toLocaleString() : '—'}</td>
                    <td>
                      {l.skipped_rows > 0 && (
                        <button type="button" className="btn btn-secondary" onClick={() => downloadErrors(l.id)}>
                          CSV
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </Layout>
  );
}
