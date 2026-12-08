/**
 * Credit note & exchange note HTML for Puppeteer PDF.
 */

const fs = require('fs');
const path = require('path');
const { getBrandingForDocuments } = require('./branding.service');

const CREDIT_TEMPLATE = path.join(__dirname, '../templates/credit-note.html');
const EXCHANGE_TEMPLATE = path.join(__dirname, '../templates/exchange-note.html');

function escapeHtml(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSettlementRows(rows) {
  if (!rows?.length) {
    return '<tr><td colspan="3">No open invoices to apply; amount recorded as credit note total.</td></tr>';
  }
  return rows
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.invoice_number)}</td><td class="right">${escapeHtml(
          String(r.amount_applied)
        )}</td></tr>`
    )
    .join('');
}

function buildReturnLineRows(lines) {
  return (lines || [])
    .map(
      (l) =>
        `<tr><td>${escapeHtml(l.product_name)}</td><td>${escapeHtml(l.batch_no)}</td><td class="right">${escapeHtml(
          String(l.qty)
        )}</td><td class="right">${escapeHtml(String(l.line_value))}</td><td>${escapeHtml(l.reason)}</td></tr>`
    )
    .join('');
}

async function applyBrandingToTemplate(html) {
  const branding = await getBrandingForDocuments();
  for (const [k, v] of Object.entries(branding)) {
    html = html.split(`{{${k}}}`).join(v != null ? String(v) : '');
  }
  return html;
}

async function renderCreditNoteHtml(payload) {
  let html = fs.readFileSync(CREDIT_TEMPLATE, 'utf8');
  const map = {
    documentNumber: payload.document_number,
    documentDate: payload.document_date,
    customerName: payload.customer_name,
    originalInvoiceNumber: payload.original_invoice_number,
    totalAmount: payload.total_amount,
    lineRows: buildReturnLineRows(payload.lines),
    settlementRows: buildSettlementRows(payload.settlements),
  };
  for (const [k, v] of Object.entries(map)) {
    html = html.split(`{{${k}}}`).join(v != null ? String(v) : '');
  }
  return applyBrandingToTemplate(html);
}

async function renderExchangeNoteHtml(payload) {
  let html = fs.readFileSync(EXCHANGE_TEMPLATE, 'utf8');
  const map = {
    documentNumber: payload.document_number,
    documentDate: payload.document_date,
    customerName: payload.customer_name,
    originalInvoiceNumber: payload.original_invoice_number,
    replacementProductName: payload.replacement_product_name,
    replacementQty: payload.replacement_qty,
    lineRows: buildReturnLineRows(payload.lines),
  };
  for (const [k, v] of Object.entries(map)) {
    html = html.split(`{{${k}}}`).join(v != null ? String(v) : '');
  }
  return applyBrandingToTemplate(html);
}

module.exports = { renderCreditNoteHtml, renderExchangeNoteHtml };
