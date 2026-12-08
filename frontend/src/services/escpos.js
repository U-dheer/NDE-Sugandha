// ESC/POS receipt builder for thermal printers
import { getCachedBrandingAsync } from './brandingApi';
import { DEFAULT_BRANDING } from '../config/branding';
import { fmtCsPcs } from '../utils/invoiceBillFormat';

let _receiptBranding = null;

export async function preloadReceiptBranding() {
  _receiptBranding = await getCachedBrandingAsync();
  return _receiptBranding;
}

function receiptBranding() {
  return _receiptBranding || DEFAULT_BRANDING;
}
const ESC = 0x1B;
const GS  = 0x1D;
const LF  = 0x0A;

const INIT        = [ESC, 0x40];
const ALIGN_L     = [ESC, 0x61, 0x00];
const ALIGN_C     = [ESC, 0x61, 0x01];
const BOLD_ON     = [ESC, 0x45, 0x01];
const BOLD_OFF    = [ESC, 0x45, 0x00];
const SIZE_NORMAL = [GS,  0x21, 0x00];
const SIZE_DOUBLE = [GS,  0x21, 0x11];
const FEED3       = [ESC, 0x64, 0x03];
const CUT         = [GS,  0x56, 0x42, 0x10];

function enc(str) { return Array.from(new TextEncoder().encode(String(str ?? ''))); }
function ln(str = '') { return [...enc(str), LF]; }

function pad(str, len, align = 'left') {
  str = String(str ?? '');
  if (str.length > len) return str.slice(0, len);
  const gap = len - str.length;
  if (align === 'right')  return ' '.repeat(gap) + str;
  if (align === 'center') { const l = Math.floor(gap / 2); return ' '.repeat(l) + str + ' '.repeat(gap - l); }
  return str + ' '.repeat(gap);
}

export const PAPER_80 = 48;
export const PAPER_58 = 32;

export function getSavedPaperWidth() {
  return parseInt(localStorage.getItem('bt_paper_width') || '48', 10) || 48;
}

export function buildInvoiceReceipt(invoice, width = PAPER_80) {
  const {
    invoiceNumber, date, shopName, shopAddress, repName,
    items = [],
    subtotal, discountAmt, total, balanceDue,
    cashAmt, returnAmt, chequeAmt, chequeNo,
    customMessage,
  } = invoice;

  const DIV = '-'.repeat(width);
  const HDV = '='.repeat(width);

  const buf = [];
  const a = (...b) => buf.push(...b.flat());

  a(INIT, ALIGN_C);

  const branding = receiptBranding();

  // Company header
  a(SIZE_DOUBLE, BOLD_ON);
  a(ln(branding.displayName || branding.shortName));
  a(SIZE_NORMAL, BOLD_OFF);
  a(ln(branding.shortName));
  a(ln(''));
  a(ln(HDV));

  // Invoice meta
  a(ALIGN_L);
  a(ln(`Invoice : ${invoiceNumber || ''}`));
  a(ln(`Date    : ${date || ''}`));
  a(ln(`Shop    : ${shopName || ''}`));
  if (shopAddress) a(ln(`Address : ${String(shopAddress).slice(0, width - 10)}`));
  if (repName)     a(ln(`Rep     : ${repName}`));
  a(ln(DIV));

  const nameW  = Math.floor(width * 0.52);
  const priceW = Math.floor(width * 0.24);
  const amtW   = width - nameW - priceW;

  a(BOLD_ON);
  a(ln(
    pad('ITEM', nameW)
    + pad('UNIT PRICE', priceW, 'right')
    + pad('AMT', amtW, 'right')
  ));
  a(BOLD_OFF);
  a(ln(DIV));

  for (const it of items) {
    const name = String(it.productName || it.product_name || it.name || '').slice(0, width);
    const qtyLabel = (it.cs != null || it.pcs != null)
      ? fmtCsPcs(it.cs, it.pcs)
      : String(it.qty ?? it.quantity ?? 0);
    const billing = Number(it.billingPrice ?? it.unit_price ?? it.unitPrice ?? 0);
    const priceS = `Rs ${billing.toFixed(2)}`;
    const amt = Number(it.lineTotal || it.line_total || it.total || 0);

    a(ln(name.slice(0, nameW)));
    a(ln(pad(`  ${qtyLabel}`, nameW) + pad(priceS, priceW, 'right') + pad(amt.toFixed(2), amtW, 'right')));
  }

  a(ln(DIV));

  function tl(label, value, bold = false) {
    const lw  = width - 16;
    const row = pad(label, lw) + pad(String(value), 16, 'right');
    if (bold) a(BOLD_ON);
    a(ln(row));
    if (bold) a(BOLD_OFF);
  }

  const disc_ = Number(discountAmt || 0);
  const tot_  = Number(total || 0);
  const bal_  = Number(balanceDue || 0);
  const cash_ = Number(cashAmt || 0);
  const ret_  = Number(returnAmt || 0);
  const cheq_ = Number(chequeAmt || 0);

  if (disc_ > 0.01) {
    tl('Subtotal :', `Rs ${Number(subtotal || 0).toFixed(2)}`);
    tl('Discount :', `-Rs ${disc_.toFixed(2)}`);
  }

  a(ln(HDV));
  tl('TOTAL :', `Rs ${tot_.toFixed(2)}`, true);
  a(ln(HDV));

  if (cash_ > 0)  tl('Cash :', `Rs ${cash_.toFixed(2)}`);
  if (ret_ > 0)   tl('Return :', `Rs ${ret_.toFixed(2)}`);
  if (cheq_ > 0)  tl(`Cheque${chequeNo ? ' #' + chequeNo : ''} :`, `Rs ${cheq_.toFixed(2)}`);

  if (bal_ > 0.01) tl('Balance Due :', `Rs ${bal_.toFixed(2)}`, true);
  else             tl('Status :', 'PAID', true);

  if (customMessage?.trim()) {
    a(ln(DIV));
    const msg = customMessage.trim();
    a(BOLD_ON);
    a(ln('Note:'));
    a(BOLD_OFF);
    for (let i = 0; i < msg.length; i += width) a(ln(msg.slice(i, i + width)));
  }

  a(ln(HDV));
  a(ALIGN_C);
  a(ln(''));
  a(ln('Thank you for your business!'));
  a(ln(''));
  a(FEED3, CUT);

  return new Uint8Array(buf);
}
