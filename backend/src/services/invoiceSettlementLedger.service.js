function r2(x) {
  return Math.round(Number(x) * 100) / 100;
}

/**
 * Record one payment-application event against an invoice, so it can later
 * be traced (Date / Document No / Amount) regardless of which flow collected it.
 * @param {import('pg').PoolClient} client
 * @param {object} p
 * @param {number} p.invoiceId — the invoice whose balance was reduced
 * @param {number} p.amount
 * @param {'cash'|'cheque'|'return'|'credit'} p.paymentMethod
 * @param {string} [p.documentNo] — cheque number, receipt number, or paying invoice number
 * @param {number} [p.payingInvoiceId] — the new bill whose payment cleared this invoice (if different)
 * @param {number} [p.receiptId] — rep_receipts.id, when collected via receipts-only settlement
 * @param {number} [p.createdBy] — users.id
 */
async function recordInvoiceSettlement(client, {
  invoiceId, amount, paymentMethod, documentNo, payingInvoiceId, receiptId, createdBy,
}) {
  const amt = r2(amount);
  if (!Number.isFinite(amt) || amt <= 0) return;
  await client.query(
    `INSERT INTO invoice_settlements
       (invoice_id, amount, payment_method, document_no, paying_invoice_id, receipt_id, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [invoiceId, amt, paymentMethod, documentNo || null, payingInvoiceId || null, receiptId || null, createdBy || null]
  );
}

module.exports = { recordInvoiceSettlement };
