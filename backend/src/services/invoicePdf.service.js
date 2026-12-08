/**
 * Render invoice HTML and PDF (Puppeteer).
 * Set PUPPETEER_EXECUTABLE_PATH on Linux Docker (e.g. /usr/bin/chromium).
 */

const fs   = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');
const { getBrandingForDocuments } = require('./branding.service');
const { buildPuppeteerLaunchOptions } = require('../utils/puppeteerLaunch');

const TEMPLATE_PATH = path.join(__dirname, '../templates/invoice.html');
const LOGO_PATH     = path.join(__dirname, '../assets/logo.png');
const LK_TZ = 'Asia/Colombo';

let _logoDataUri = null;
function getLogoDataUri() {
  if (!_logoDataUri) {
    try {
      const buf = fs.readFileSync(LOGO_PATH);
      _logoDataUri = `data:image/png;base64,${buf.toString('base64')}`;
    } catch {
      _logoDataUri = '';
    }
  }
  return _logoDataUri;
}

function fmtDateLK(val) {
  if (!val) return '—';
  const d = val instanceof Date ? val : new Date(val);
  if (isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    timeZone: LK_TZ,
  });
}

function fmtDateTimeLK(val) {
  if (!val) return '—';
  const d = val instanceof Date ? val : new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return d.toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
    timeZone: LK_TZ,
  });
}

function fmtMoney(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '0.00';
  return num.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function escapeHtml(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusClass(status) {
  const map = { paid: 'status-paid', partial: 'status-partial', open: 'status-open', cancelled: 'status-cancelled' };
  return map[status] || 'status-open';
}

function statusLabel(status) {
  const map = { paid: 'Paid', partial: 'Partially Paid', open: 'Unpaid', cancelled: 'Cancelled' };
  return map[status] || status;
}

function buildLineRows(lines) {
  return lines.map((l, i) => {
    const disc = Number(l.category_discount_percent || 0) + Number(l.line_discount_percent || 0);
    return `<tr>
      <td>${i + 1}</td>
      <td class="product-name">${escapeHtml(l.product_name)}</td>
      <td class="r">${escapeHtml(String(l.qty))}</td>
      <td class="r">${fmtMoney(l.unit_price)}</td>
      <td class="r">${disc > 0 ? disc.toFixed(2) + '%' : '—'}</td>
      <td class="r line-total">${fmtMoney(l.line_total)}</td>
    </tr>`;
  }).join('');
}

function buildCreditBillsRows(bills) {
  const today = new Date().toISOString().slice(0, 10);
  return bills.map(b => {
    const overdue = b.due_date && String(b.due_date).slice(0, 10) < today;
    return `<tr${overdue ? ' class="credit-overdue"' : ''}>
      <td class="mono">${escapeHtml(b.invoice_number)}</td>
      <td class="c">${fmtDateLK(b.invoice_date)}</td>
      <td class="c${overdue ? ' overdue-date' : ''}">${fmtDateLK(b.due_date)}</td>
      <td class="r">${fmtMoney(b.total_amount)}</td>
      <td class="r">${fmtMoney(b.amount_paid)}</td>
      <td class="r credit-bal">${fmtMoney(b.balance_due)}</td>
    </tr>`;
  }).join('');
}

function buildPaymentNote(payload) {
  const type = payload.payment_type;
  if (type === 'cheque' && payload.cheque_no) {
    return `Cheque #${escapeHtml(payload.cheque_no)} · ${escapeHtml(payload.bank || '')} · Date: ${fmtDateLK(payload.cheque_date)}`;
  }
  if (type === 'credit') {
    return `Credit payment — Due by ${fmtDateLK(payload.due_date)}`;
  }
  return '';
}

function getLogoDataUri() {
  // Kept for backward compatibility — prefer branding.service
  const { getLogoDataUri: getBrandingLogo } = require('./branding.service');
  return getBrandingLogo();
}

async function renderInvoiceHtml(payload) {
  let html = fs.readFileSync(TEMPLATE_PATH, 'utf8');

  const paymentNote = buildPaymentNote(payload);
  const branding = await getBrandingForDocuments();

  const customMessage = escapeHtml(payload.custom_message || '');

  const bills = payload.credit_bills || [];
  const creditBillRows = bills.length ? buildCreditBillsRows(bills) : '';
  const creditBillsTotal = bills.reduce((s, b) => s + Number(b.balance_due || 0), 0);

  const map = {
    logoDataUri:   getLogoDataUri(),
    invoiceNumber: escapeHtml(payload.invoice_number),
    invoiceDate:   fmtDateLK(payload.invoice_date),
    dueDate:       fmtDateLK(payload.due_date),
    customerName:  escapeHtml(payload.customer_name),
    shopName:      escapeHtml(payload.shop_name || ''),
    routeName:     escapeHtml(payload.route_name || ''),
    repName:       escapeHtml(payload.rep_name || ''),
    repCode:       escapeHtml(payload.rep_code || ''),
    paymentType:   escapeHtml(payload.payment_type || '—'),
    status:        escapeHtml(payload.status),
    statusClass:   statusClass(payload.status),
    statusLabel:   statusLabel(payload.status),
    subtotal:      fmtMoney(payload.subtotal),
    vatAmount:     fmtMoney(payload.vat_amount),
    vatRate:       String(payload.vat_rate ?? 0),
    totalAmount:   fmtMoney(payload.total_amount),
    amountPaid:    fmtMoney(payload.amount_paid),
    balanceDue:    fmtMoney(payload.balance_due),
    lineRows:      buildLineRows(payload.lines || []),
    printedAt:        fmtDateTimeLK(new Date()),
    paymentNote:      paymentNote,
    customMessage,
    creditBillRows,
    creditBillsTotal: fmtMoney(creditBillsTotal),
    isReprint: payload.is_reprint ? 'true' : '',
    ...branding,
  };

  // Simple template substitution
  for (const [k, v] of Object.entries(map)) {
    html = html.split(`{{${k}}}`).join(v != null ? String(v) : '');
  }

  // Handle {{#shopName}}...{{/shopName}} conditional block
  if (map.shopName) {
    html = html.replace(/\{\{#shopName\}\}([\s\S]*?)\{\{\/shopName\}\}/g, '$1');
  } else {
    html = html.replace(/\{\{#shopName\}\}[\s\S]*?\{\{\/shopName\}\}/g, '');
  }

  // Handle {{#paymentNote}}...{{/paymentNote}} conditional block
  if (paymentNote) {
    html = html.replace(/\{\{#paymentNote\}\}([\s\S]*?)\{\{\/paymentNote\}\}/g, '$1');
  } else {
    html = html.replace(/\{\{#paymentNote\}\}[\s\S]*?\{\{\/paymentNote\}\}/g, '');
  }

  // Handle {{#customMessage}}...{{/customMessage}} conditional block
  if (customMessage) {
    html = html.replace(/\{\{#customMessage\}\}([\s\S]*?)\{\{\/customMessage\}\}/g, '$1');
  } else {
    html = html.replace(/\{\{#customMessage\}\}[\s\S]*?\{\{\/customMessage\}\}/g, '');
  }

  // Handle {{#creditBills}}...{{/creditBills}} conditional block
  if (bills.length > 0) {
    html = html.replace(/\{\{#creditBills\}\}([\s\S]*?)\{\{\/creditBills\}\}/g, '$1');
  } else {
    html = html.replace(/\{\{#creditBills\}\}[\s\S]*?\{\{\/creditBills\}\}/g, '');
  }

  // Handle {{#isReprint}}...{{/isReprint}} conditional block
  if (map.isReprint) {
    html = html.replace(/\{\{#isReprint\}\}([\s\S]*?)\{\{\/isReprint\}\}/g, '$1');
  } else {
    html = html.replace(/\{\{#isReprint\}\}[\s\S]*?\{\{\/isReprint\}\}/g, '');
  }

  return html;
}

// Serialise all Puppeteer launches: only one Chromium at a time to prevent OOM kills
let _pdfQueue = Promise.resolve();

async function htmlToPdfBuffer(html, opts = {}) {
  const prev = _pdfQueue;
  let releaseLock;
  _pdfQueue = new Promise((resolve) => { releaseLock = resolve; });
  await prev;

  const execPath = process.env.PUPPETEER_EXECUTABLE_PATH;
  const launchOpts = {
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  };
  if (execPath) launchOpts.executablePath = execPath;

  const browser = await puppeteer.launch(launchOpts);
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdfOpts = {
      format: 'A4',
      printBackground: true,
      margin: opts.margin || { top: '0mm', bottom: '12mm', left: '0mm', right: '0mm' },
    };
    if (opts.displayHeaderFooter) {
      pdfOpts.displayHeaderFooter = true;
      pdfOpts.headerTemplate = opts.headerTemplate || '<span></span>';
      pdfOpts.footerTemplate = opts.footerTemplate || '<span></span>';
    }
    const buf = await page.pdf(pdfOpts);
    return Buffer.from(buf);
  } finally {
    await browser.close();
    releaseLock();
  }
}

module.exports = { renderInvoiceHtml, htmlToPdfBuffer, getLogoDataUri };
