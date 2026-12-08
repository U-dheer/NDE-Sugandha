/**
 * Apply credit note amounts to open invoices (FR-RET-06).
 */

const pool = require('../config/db');
const { recordInvoiceSettlement } = require('./invoiceSettlementLedger.service');

const SETTINGS_KEY_SETTLEMENT = 'credit_note_settlement_order';

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

async function getCreditNoteSettlementOrder(client = pool) {
  const { rows } = await client.query(`SELECT value FROM system_settings WHERE key = $1`, [
    SETTINGS_KEY_SETTLEMENT,
  ]);
  const v = rows[0]?.value ?? 'first_bill_first';
  return v === 'last_bill_first' ? 'last_bill_first' : 'first_bill_first';
}

/**
 * Apply credit note total to customer's open/partial invoices; record settlements.
 * @returns { appliedRows: { target_invoice_id, amount_applied }[], remaining: number }
 */
async function applyCreditNoteSettlements({ client, creditNoteId, customerId, totalAmount, createdBy }) {
  let remaining = round2(totalAmount);
  if (remaining <= 0) {
    return { appliedRows: [], remaining: 0 };
  }

  // Fetch credit note document number once for use in settlement ledger entries
  const { rows: cnRows } = await client.query(
    `SELECT document_number FROM credit_notes WHERE id = $1`,
    [creditNoteId]
  );
  const cnDocNumber = cnRows[0]?.document_number || `CN-${creditNoteId}`;

  const order = await getCreditNoteSettlementOrder(client);
  const orderSql =
    order === 'last_bill_first'
      ? 'ORDER BY invoice_date DESC NULLS LAST, id DESC'
      : 'ORDER BY invoice_date ASC NULLS LAST, id ASC';

  const { rows: invoices } = await client.query(
    `SELECT id, total_amount, amount_paid, balance_due, status
     FROM customer_invoices
     WHERE customer_id = $1 AND status IN ('open', 'partial') AND balance_due > 0
     ${orderSql}
     FOR UPDATE`,
    [customerId]
  );

  const appliedRows = [];
  for (const inv of invoices) {
    if (remaining <= 0) break;
    const bal = round2(parseFloat(inv.balance_due));
    const apply = round2(Math.min(remaining, bal));
    if (apply <= 0) continue;

    const prevPaid = round2(parseFloat(inv.amount_paid ?? 0));
    const newPaid = round2(prevPaid + apply);
    const newBal = round2(bal - apply);
    let newStatus = inv.status;
    if (newBal <= 0) {
      newStatus = 'paid';
    } else if (newPaid > 0) {
      newStatus = 'partial';
    } else {
      newStatus = 'open';
    }

    await client.query(
      `UPDATE customer_invoices
       SET amount_paid = $2, balance_due = $3, status = $4, updated_at = NOW()
       WHERE id = $1`,
      [inv.id, newPaid, newBal, newStatus]
    );

    await client.query(
      `INSERT INTO credit_note_settlements (credit_note_id, target_invoice_id, amount_applied)
       VALUES ($1, $2, $3)`,
      [creditNoteId, inv.id, apply]
    );

    // Record in settlement ledger so it appears in invoice detail history
    await recordInvoiceSettlement(client, {
      invoiceId: inv.id,
      amount: apply,
      paymentMethod: 'return',
      documentNo: cnDocNumber,
      createdBy: createdBy || null,
    });

    appliedRows.push({ target_invoice_id: inv.id, amount_applied: apply });
    remaining = round2(remaining - apply);
  }

  return { appliedRows, remaining };
}

module.exports = {
  getCreditNoteSettlementOrder,
  applyCreditNoteSettlements,
  SETTINGS_KEY_SETTLEMENT,
};
