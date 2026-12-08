const ExcelJS = require('exceljs');
const path    = require('path');
const fs      = require('fs');
const { getBrandingForDocuments, getLogoFilePath } = require('../services/branding.service');

// ── Brand colours ────────────────────────────────────────────────────────────
const GOLD    = 'FFB45309'; // amber-700 (matches UI accent)
const NAVY    = 'FF1E2A3A'; // deep navy
const WHITE   = 'FFFFFFFF';
const LIGHT   = 'FFF8F9FA'; // alternating row
const BORDER_COLOR = 'FFD1D5DB';

const LOGO_PATH_FALLBACK = path.join(__dirname, '../assets/nde.png');

/**
 * Build a professional styled Excel workbook.
 *
 * @param {object} options
 * @param {string}   options.reportTitle   - e.g. "Stock Balance Report"
 * @param {string}   options.sheetName     - e.g. "Balance"
 * @param {string[]} options.columns       - header labels in order
 * @param {string[]} options.keys          - row data keys matching columns
 * @param {object[]} options.rows          - data rows
 * @param {object}   [options.colWidths]   - { colIndex: width } overrides
 * @param {string[]} [options.numberCols]  - keys to format as number (2dp)
 * @param {string[]} [options.dateCols]    - keys to format as date
 * @returns {Promise<Buffer>}
 */
async function buildExcel({ reportTitle, sheetName, columns, keys, rows, colWidths = {}, numberCols = [], dateCols = [] }) {
  const branding = await getBrandingForDocuments();
  const logoPath = getLogoFilePath() || LOGO_PATH_FALLBACK;

  const wb = new ExcelJS.Workbook();
  wb.creator  = branding.companyName;
  wb.created  = new Date();
  wb.modified = new Date();

  const ws = wb.addWorksheet(sheetName, {
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1 },
    views: [{ state: 'frozen', ySplit: 5 }],
  });

  const totalCols = columns.length;

  // ── Row 1: Logo + Company name ──────────────────────────────────────────────
  ws.addRow([]);
  if (fs.existsSync(logoPath)) {
    const ext = path.extname(logoPath).replace('.', '') || 'png';
    const imgId = wb.addImage({ filename: logoPath, extension: ext === 'jpg' ? 'jpeg' : ext });
    ws.addImage(imgId, { tl: { col: 0, row: 0 }, ext: { width: 120, height: 40 } });
  }
  ws.getRow(1).height = 44;

  const companyCell = ws.getCell(1, 2);
  companyCell.value = branding.displayName;
  companyCell.font  = { name: 'Calibri', size: 18, bold: true, color: { argb: GOLD } };
  companyCell.alignment = { vertical: 'middle' };
  ws.mergeCells(1, 2, 1, Math.max(totalCols, 4));

  // ── Row 2: ERP subtitle ──────────────────────────────────────────────────────
  ws.addRow([]);
  const subCell = ws.getCell(2, 2);
  subCell.value = `${branding.displayName} — ${branding.tagline || branding.companyName}`;
  subCell.font  = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF6B7280' } };
  subCell.alignment = { vertical: 'middle' };
  ws.getRow(2).height = 18;
  ws.mergeCells(2, 2, 2, totalCols);

  // ── Row 3: Report title + generated date ────────────────────────────────────
  ws.addRow([]);
  const titleCell = ws.getCell(3, 1);
  titleCell.value = reportTitle;
  titleCell.font  = { name: 'Calibri', size: 13, bold: true, color: { argb: NAVY } };
  titleCell.alignment = { vertical: 'middle' };
  ws.mergeCells(3, 1, 3, Math.floor(totalCols / 2));

  const dateCell = ws.getCell(3, Math.floor(totalCols / 2) + 1);
  dateCell.value = `Generated: ${new Date().toLocaleString('en-LK', { dateStyle: 'long', timeStyle: 'short' })}`;
  dateCell.font  = { name: 'Calibri', size: 9, color: { argb: 'FF9CA3AF' } };
  dateCell.alignment = { vertical: 'middle', horizontal: 'right' };
  ws.mergeCells(3, Math.floor(totalCols / 2) + 1, 3, totalCols);
  ws.getRow(3).height = 22;

  // ── Row 4: Spacer ────────────────────────────────────────────────────────────
  ws.addRow([]);
  ws.getRow(4).height = 6;

  // ── Row 5: Header row ────────────────────────────────────────────────────────
  const headerRow = ws.addRow(columns);
  headerRow.height = 28;
  headerRow.eachCell(cell => {
    cell.fill      = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    cell.font      = { name: 'Calibri', size: 10, bold: true, color: { argb: WHITE } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: false };
    cell.border    = {
      top:    { style: 'thin', color: { argb: BORDER_COLOR } },
      bottom: { style: 'medium', color: { argb: GOLD } },
      left:   { style: 'thin', color: { argb: BORDER_COLOR } },
      right:  { style: 'thin', color: { argb: BORDER_COLOR } },
    };
  });

  // ── Data rows ────────────────────────────────────────────────────────────────
  rows.forEach((row, rowIdx) => {
    const values = keys.map(k => {
      const v = row[k];
      if (v === null || v === undefined) return '';
      if (dateCols.includes(k) && v) return String(v).slice(0, 10);
      if (numberCols.includes(k))    return v === '' ? '' : Number(v);
      return v;
    });

    const dataRow = ws.addRow(values);
    dataRow.height = 22;
    const isAlt = rowIdx % 2 === 1;

    dataRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
      const key = keys[colNum - 1];

      cell.fill = {
        type: 'pattern', pattern: 'solid',
        fgColor: { argb: isAlt ? LIGHT : WHITE },
      };
      cell.font      = { name: 'Calibri', size: 10, color: { argb: NAVY } };
      cell.alignment = { vertical: 'middle', horizontal: numberCols.includes(key) ? 'right' : 'left' };
      cell.border    = {
        top:    { style: 'hair', color: { argb: BORDER_COLOR } },
        bottom: { style: 'hair', color: { argb: BORDER_COLOR } },
        left:   { style: 'thin', color: { argb: BORDER_COLOR } },
        right:  { style: 'thin', color: { argb: BORDER_COLOR } },
      };

      if (numberCols.includes(key) && typeof cell.value === 'number') {
        cell.numFmt = '#,##0.00';
      }
    });
  });

  // ── Total row ────────────────────────────────────────────────────────────────
  if (rows.length > 0) {
    const totals = keys.map((k, i) => {
      if (i === 0)                   return `Total: ${rows.length} rows`;
      if (numberCols.includes(k))    return rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
      return '';
    });
    const totalRow = ws.addRow(totals);
    totalRow.height = 24;
    totalRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
      const key = keys[colNum - 1];
      cell.fill   = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF3CD' } };
      cell.font   = { name: 'Calibri', size: 10, bold: true, color: { argb: NAVY } };
      cell.border = {
        top:    { style: 'medium', color: { argb: GOLD } },
        bottom: { style: 'thin',   color: { argb: BORDER_COLOR } },
        left:   { style: 'thin',   color: { argb: BORDER_COLOR } },
        right:  { style: 'thin',   color: { argb: BORDER_COLOR } },
      };
      cell.alignment = { vertical: 'middle', horizontal: numberCols.includes(key) ? 'right' : 'left' };
      if (numberCols.includes(key) && typeof cell.value === 'number') {
        cell.numFmt = '#,##0.00';
      }
    });
  }

  // ── Column widths ─────────────────────────────────────────────────────────────
  ws.columns.forEach((col, idx) => {
    if (colWidths[idx] !== undefined) {
      col.width = colWidths[idx];
      return;
    }
    // Auto-fit: measure header + sample data
    let max = String(columns[idx] || '').length + 2;
    rows.slice(0, 50).forEach(row => {
      const v = String(row[keys[idx]] ?? '');
      if (v.length > max) max = v.length;
    });
    col.width = Math.min(Math.max(max + 2, 10), 40);
  });

  return wb.xlsx.writeBuffer();
}

module.exports = { buildExcel };
