const { getSalespersonIdByUserId } = require('./invoiceGeneration.service');
const { assertChequeImageStoredPath } = require('./chequeImageStorage.service');
const { nextReceiptNumber } = require('./receiptNumber.service');
const { recordInvoiceSettlement } = require('./invoiceSettlementLedger.service');

function r2(x) {
  return Math.round(Number(x) * 100) / 100;
}

/**
 * Collect payment against a single open/partial invoice.
 * @param {object} params
 * @param {import('pg').PoolClient} params.client
 * @param {object} params.user req.user
 * @param {object} params.body { invoiceId, mode, amount, chequeNo?, bank?, chequeDate?, chequeImagePath? }
 */
async function collectInvoicePaymentTx({ client, user, body }) {
  const invoiceId = parseInt(body.invoiceId, 10);
  const { mode, amount, chequeNo, bank, chequeDate, chequeImagePath: rawChequeImagePath } = body;
  const collectAmount = r2(Number(amount));

  const { rows: invRows } = await client.query(
    `SELECT ci.*, sh.id AS shop_id_check FROM customer_invoices ci
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     WHERE ci.id = $1 FOR UPDATE`,
    [invoiceId]
  );
  if (!invRows.length) {
    const e = new Error('Invoice not found');
    e.statusCode = 404;
    throw e;
  }
  const inv = invRows[0];

  if (user.role === 'sales_rep' || user.role === 'agent') {
    const spId = await getSalespersonIdByUserId(user.id, client);
    const { rows: ok } = await client.query(
      `SELECT 1 FROM shops sh
       JOIN sales_routes sr ON sr.id = sh.route_id
       WHERE sh.id = $1 AND sr.assigned_salesperson_id = $2`,
      [inv.shop_id, spId]
    );
    if (!ok.length) {
      const e = new Error('Forbidden');
      e.statusCode = 403;
      throw e;
    }
  }

  if (!['open', 'partial'].includes(inv.status)) {
    const e = new Error('Invoice has no outstanding balance');
    e.statusCode = 400;
    throw e;
  }

  const balanceDue = parseFloat(inv.balance_due);
  if (!Number.isFinite(collectAmount) || collectAmount <= 0 || collectAmount > balanceDue + 0.001) {
    const e = new Error(`Amount must be between 0.01 and ${balanceDue.toFixed(2)}`);
    e.statusCode = 400;
    throw e;
  }

  if (mode === 'cheque') {
    if (!chequeNo || !String(chequeNo).trim() || !bank || !String(bank).trim() || !chequeDate) {
      const e = new Error('Cheque number, bank and date are required');
      e.statusCode = 400;
      throw e;
    }
  }

  if (mode === 'return') {
    const { rows: cRows } = await client.query(
      'SELECT advance_balance FROM customers WHERE id = $1 FOR UPDATE',
      [inv.customer_id]
    );
    const adv = r2(Number(cRows[0]?.advance_balance ?? 0));
    if (collectAmount > adv + 0.001) {
      const e = new Error(`Insufficient customer advance (available Rs ${adv.toFixed(2)})`);
      e.statusCode = 400;
      throw e;
    }
    await client.query(
      'UPDATE customers SET advance_balance = advance_balance - $1, updated_at = NOW() WHERE id = $2',
      [collectAmount, inv.customer_id]
    );
  }

  const newAmountPaid = r2(parseFloat(inv.amount_paid || 0) + collectAmount);
  const newBalanceDue = Math.max(0, r2(balanceDue - collectAmount));
  const newStatus = newBalanceDue <= 0 ? 'paid' : 'partial';

  await client.query(
    `UPDATE customer_invoices
     SET amount_paid = $2, balance_due = $3, status = $4, updated_at = NOW()
     WHERE id = $1`,
    [invoiceId, newAmountPaid, newBalanceDue, newStatus]
  );

  if (mode === 'cheque') {
    let storedChequeImage = null;
    if (rawChequeImagePath != null && String(rawChequeImagePath).trim() !== '') {
      storedChequeImage = assertChequeImageStoredPath(rawChequeImagePath);
      if (!storedChequeImage) {
        const e = new Error('Invalid cheque image — upload the photo again');
        e.statusCode = 400;
        throw e;
      }
    }
    await client.query(
      `INSERT INTO post_dated_cheques
         (customer_id, cheque_number, bank, face_amount, cheque_date, invoice_id, created_by, cheque_image_path)
       VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8)`,
      [
        inv.customer_id,
        String(chequeNo).trim(),
        String(bank).trim(),
        collectAmount,
        chequeDate,
        invoiceId,
        user.id,
        storedChequeImage,
      ]
    );
  }

  const receiptNumber = await nextReceiptNumber(client);

  await recordInvoiceSettlement(client, {
    invoiceId,
    amount: collectAmount,
    paymentMethod: mode,
    documentNo: mode === 'cheque' ? String(chequeNo).trim() : receiptNumber,
    createdBy: user.id,
  });

  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'collect_payment', 'invoice', $2, $3)`,
    [
      user.id,
      invoiceId,
      JSON.stringify({
        mode,
        amount: collectAmount,
        new_status: newStatus,
        receipt_number: receiptNumber,
      }),
    ]
  );

  return {
    invoice_id: invoiceId,
    receipt_number: receiptNumber,
    amount_collected: collectAmount,
    new_amount_paid: newAmountPaid,
    new_balance_due: newBalanceDue,
    new_status: newStatus,
  };
}

module.exports = {
  collectInvoicePaymentTx,
};
