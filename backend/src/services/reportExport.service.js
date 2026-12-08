/**
 * PDF / Excel helpers for reports (FR-RPT-08).
 */

const XLSX = require('xlsx');
const { htmlToPdfBuffer, getLogoDataUri } = require('./invoicePdf.service');

const LK_TZ = 'Asia/Colombo';

function escapeHtml(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function generatedAtLK() {
  return new Date().toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
    timeZone: LK_TZ,
  });
}

function tableHtml(columns, rows) {
  const header = columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
  const body = rows
    .map((row) => {
      const cls = row._isTotal ? ' class="total-row"' : '';
      const cells = columns.map((c) => `<td>${escapeHtml(row[c.key])}</td>`).join('');
      return `<tr${cls}>${cells}</tr>`;
    })
    .join('');
  return `<table class="rpt-table"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`;
}

const REPORT_STYLE = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  @media print { * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11px; color: #222; background: #fff; }

  .rpt-header {
    padding: 20px 32px 16px;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    border-bottom: 3px solid #000;
  }
  .rpt-brand { display: flex; align-items: flex-start; gap: 14px; }
  .rpt-logo { width: 64px; height: auto; display: block; filter: grayscale(100%) contrast(1.1); }
  .rpt-brand-name { font-size: 17px; font-weight: 900; letter-spacing: -0.3px; color: #000; line-height: 1.1; }
  .rpt-brand-sub { font-size: 9px; color: #555; margin-top: 2px; letter-spacing: 1.2px; text-transform: uppercase; }
  .rpt-title-block { text-align: right; }
  .rpt-title-label { font-size: 18px; font-weight: 900; letter-spacing: -0.5px; color: #000; }
  .rpt-title-period { font-size: 11px; font-weight: 700; color: #333; margin-top: 3px; }
  .rpt-generated { font-size: 9px; color: #777; margin-top: 3px; }

  .rpt-body { padding: 18px 32px 8px; }
  .rpt-section-title { font-size: 12px; font-weight: 800; color: #000; margin: 18px 0 8px; text-transform: uppercase; letter-spacing: 0.4px; }
  .rpt-section-title:first-child { margin-top: 0; }

  table.rpt-table { width: 100%; border-collapse: collapse; border: 1.5px solid #000; margin-bottom: 4px; }
  table.rpt-table thead tr { background: #000; color: #fff; }
  table.rpt-table thead th {
    padding: 7px 9px; font-size: 9.5px; font-weight: 700; letter-spacing: 0.4px;
    text-transform: uppercase; text-align: left; border: none;
  }
  table.rpt-table tbody tr { border-bottom: 1px solid #ddd; }
  table.rpt-table tbody tr:nth-child(even) { background: #f7f7f7; }
  table.rpt-table tbody tr:last-child { border-bottom: none; }
  table.rpt-table tbody td { padding: 6px 9px; font-size: 10.5px; color: #222; border: none; border-right: 1px solid #e5e5e5; }
  table.rpt-table tbody td:last-child { border-right: none; }
  table.rpt-table tbody tr.total-row { background: #e8e8e8 !important; border-top: 2px solid #000; }
  table.rpt-table tbody tr.total-row td { font-weight: 700; font-size: 10.5px; }
`;

function reportDocument(title, bodyHtml) {
  const pipeIdx = title.indexOf(' | ');
  const mainTitle  = pipeIdx >= 0 ? title.slice(0, pipeIdx) : title;
  const periodLine = pipeIdx >= 0 ? title.slice(pipeIdx + 3) : null;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>${escapeHtml(mainTitle)}</title>
<style>${REPORT_STYLE}</style></head><body>
<div class="rpt-header">
  <div class="rpt-brand">
    <img src="${getLogoDataUri()}" alt="NDE" class="rpt-logo"/>
    <div>
      <div class="rpt-brand-name">NDE</div>
      <div class="rpt-brand-sub">ERP System</div>
    </div>
  </div>
  <div class="rpt-title-block">
    <div class="rpt-title-label">${escapeHtml(mainTitle)}</div>
    ${periodLine ? `<div class="rpt-title-period">${escapeHtml(periodLine)}</div>` : ''}
    <div class="rpt-generated">Generated: ${generatedAtLK()}</div>
  </div>
</div>
<div class="rpt-body">
${bodyHtml}
</div>
</body></html>`;
}

const FOOTER_TEMPLATE = `
<div style="width:100%; font-family: Arial, Helvetica, sans-serif; font-size:8.5px; color:#666; padding: 0 32px; display:flex; justify-content:space-between; align-items:center;">
  <span>NDE — Computer-generated report</span>
  <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
</div>`;

async function buildPdfTable(title, columns, rows) {
  const html = reportDocument(title, tableHtml(columns, rows));
  return htmlToPdfBuffer(html, {
    margin: { top: '0mm', bottom: '14mm', left: '0mm', right: '0mm' },
    displayHeaderFooter: true,
    footerTemplate: FOOTER_TEMPLATE,
  });
}

async function buildPdfTables(title, sections, { suffixHtml = '' } = {}) {
  const sectionHtml = sections
    .map(({ subtitle, columns, rows }) => `<div class="rpt-section-title">${escapeHtml(subtitle)}</div>${tableHtml(columns, rows)}`)
    .join('');
  const html = reportDocument(title, sectionHtml + suffixHtml);
  return htmlToPdfBuffer(html, {
    margin: { top: '0mm', bottom: '14mm', left: '0mm', right: '0mm' },
    displayHeaderFooter: true,
    footerTemplate: FOOTER_TEMPLATE,
  });
}

function buildXlsxBuffer(sheets) {
  const wb = XLSX.utils.book_new();
  for (const { name, columns, rows } of sheets) {
    const aoa = [columns.map((c) => c.label)];
    for (const row of rows) {
      aoa.push(columns.map((c) => row[c.key]));
    }
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
  }
  return XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' });
}

module.exports = { buildPdfTable, buildPdfTables, buildXlsxBuffer };
