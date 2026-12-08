function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

/** Map a server invoice bundle into the props InvoiceDoc expects. */
export function mapInvoiceToDocProps(inv) {
  if (!inv) return null;

  const snap = inv.bill_snapshot || null;
  const pay = snap?.payments || {};

  const lines = inv.lines || [];
  const items = lines.map((l) => {
    const caseSize = Math.max(1, Number(l.case_size || 1));
    const qty = Number(l.qty || 0);
    const cs = Math.floor(qty / caseSize);
    const pcs = round2(qty - cs * caseSize);
    const billingPrice = qty > 0 ? round2(Number(l.line_total || 0) / qty) : round2(Number(l.unit_price || 0));
    const mrp = Number(l.retail_price || billingPrice);
    return {
      productName: l.product_name,
      cs,
      pcs,
      qty,
      mrp,
      discountPerUnit: round2(Math.max(0, mrp - billingPrice)),
      billingPrice,
      lineTotal: round2(Number(l.line_total || 0)),
    };
  });

  const total = Number(inv.total_amount || 0);
  const balanceDue = Number(inv.balance_due || 0);
  const amountPaidOnInvoice = round2(Number(inv.amount_paid ?? Math.max(0, total - balanceDue)));

  const cashFromSnap = Number(pay.cash || 0);
  const returnFromSnap = Number(pay.return || 0);
  const chequeFromSnap = Number(pay.cheque || 0);
  const hasPaymentSnap = cashFromSnap > 0 || returnFromSnap > 0 || chequeFromSnap > 0;

  let cashAmt = 0;
  let returnAmt = 0;
  let chequeAmt = 0;

  if (hasPaymentSnap) {
    cashAmt = cashFromSnap;
    returnAmt = returnFromSnap;
    chequeAmt = chequeFromSnap;
  } else if (amountPaidOnInvoice > 0) {
    // Derive breakdown from actual settlement records (handles post-creation settlements like return credits)
    const settlementsArr = inv.settlements || [];
    if (settlementsArr.length > 0) {
      settlementsArr.forEach((s) => {
        const amt = round2(Number(s.amount || 0));
        if (s.payment_method === 'cheque') chequeAmt = round2(chequeAmt + amt);
        else if (s.payment_method === 'return' || s.payment_method === 'credit') returnAmt = round2(returnAmt + amt);
        else cashAmt = round2(cashAmt + amt);
      });
    } else {
      if (inv.payment_type === 'cheque') chequeAmt = amountPaidOnInvoice;
      else cashAmt = amountPaidOnInvoice;
    }
  }

  const settlementRows = snap?.settlementRows ?? null;

  return {
    done: {
      invoiceNumber: inv.invoice_number,
      createdAt: inv.created_at || inv.invoice_date,
      totalAmount: total,
      balanceDue,
      status: inv.status,
      change_amount: Number(snap?.change_amount || 0),
    },
    draft: {
      shopName: inv.shop_name || inv.customer_name || '',
      shopAddress: inv.shop_address || '',
      routeName: inv.route_name || '',
    },
    customBillNumber: inv.custom_bill_number || '',
    items,
    addDiscPct: 0,
    billTotalBase: Number(inv.subtotal || total),
    discountSaved: 0,
    cashAmt,
    returnAmt,
    chequeAmt,
    chequeNo: pay.chequeNo || inv.cheque_number || '',
    bank: pay.bank || inv.bank_name || '',
    settlementRows,
    customMessage: inv.custom_message || '',
    nextVisit: null,
    balanceDue,
    isReprint: true,
  };
}

export function printRepFieldBill(paperSize = '80mm') {
  const pageRules = {
    '80mm': 'size: 80mm auto; margin: 2mm;',
    '88mm': 'size: 88mm auto; margin: 2mm;',
    a4: 'size: A4; margin: 12mm;',
  };
  let styleEl = document.getElementById('dynamic-page-size-style');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'dynamic-page-size-style';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = `@page { ${pageRules[paperSize] || pageRules['80mm']} }`;
  document.body.setAttribute('data-paper-size', paperSize);
  window.addEventListener(
    'afterprint',
    () => {
      styleEl.remove();
      document.body.removeAttribute('data-paper-size');
    },
    { once: true },
  );
  window.print();
}
