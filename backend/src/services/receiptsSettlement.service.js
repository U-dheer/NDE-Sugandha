const { getSalespersonIdByUserId } = require('./invoiceGeneration.service');
const { assertChequeImageStoredPath } = require('./chequeImageStorage.service');
const { nextReceiptNumber } = require('./receiptNumber.service');
const { recordInvoiceSettlement } = require('./invoiceSettlementLedger.service');
const { lkTodayIso } = require('../utils/lkTime');

function r2(x) {
  return Math.round(Number(x) * 100) / 100;
}

/**
 * Core settlement math: allocate payments to open invoices oldest-first.
 * Used for both the rep-facing flow (spId from logged-in rep) and the
 * admin-facing flow (spId resolved from the shop's assigned rep), and for
 * re-applying new amounts during an edit (existingReceiptId set).
 *
 * @param {object} params
 * @param {import('pg').PoolClient} params.client
 * @param {number} params.spId — salesperson credited with this receipt
 * @param {number} params.actorUserId — users.id of whoever is performing the action
 * @param {string} [params.actorRole]
 * @param {object} params.body
 * @param {number} [params.existingReceiptId] — when set, updates this row instead of inserting
 */
async function applyReceiptSettlement({ client, spId, actorUserId, actorRole, body, existingReceiptId = null }) {
  const shopId = parseInt(body.shopId, 10);
  const nextVisitDate = body.nextVisitDate || null;
  const pmt = body.payments || {};
  const settleInvoiceIds = body.settleInvoiceIds;
  const excludeInvoiceIds = body.excludeInvoiceIds;
  const changeDisposition = body.changeDisposition || 'change';

  const cashAmt = r2(Math.max(0, Number(pmt.cash) || 0));
  const returnAmt = r2(Math.max(0, Number(pmt.return) || 0));
  const chequeAmt = r2(Math.max(0, Number(pmt.cheque?.amount) || 0));
  const totalPaid = r2(cashAmt + returnAmt + chequeAmt);

  if (!Number.isFinite(shopId) || shopId < 1) {
    const e = new Error('Invalid shop');
    e.statusCode = 400;
    throw e;
  }
  if (nextVisitDate && !/^\d{4}-\d{2}-\d{2}$/.test(String(nextVisitDate))) {
    const e = new Error('nextVisitDate must be YYYY-MM-DD');
    e.statusCode = 400;
    throw e;
  }
  if (totalPaid <= 0) {
    const e = new Error('Enter at least one payment amount');
    e.statusCode = 400;
    throw e;
  }
  if (chequeAmt > 0) {
    if (
      !pmt.cheque?.chequeNo?.trim()
      || !pmt.cheque?.bank?.trim()
      || !pmt.cheque?.chequeDate
      || !/^\d{4}-\d{2}-\d{2}$/.test(String(pmt.cheque.chequeDate))
    ) {
      const e = new Error('Cheque number, bank, and date are required');
      e.statusCode = 400;
      throw e;
    }
  }

  const { rows: shopRows } = await client.query(
    `SELECT sh.id FROM shops sh WHERE sh.id = $1 AND sh.is_active = TRUE`,
    [shopId]
  );
  if (!shopRows.length) {
    const e = new Error('Shop not found');
    e.statusCode = 404;
    throw e;
  }

  const { rows: cr } = await client.query(
    `SELECT c.id AS cid, c.advance_balance
       FROM customers c
      WHERE c.id=(SELECT customer_id FROM shops WHERE id=$1 AND is_active=TRUE LIMIT 1)
      FOR UPDATE`,
    [shopId]
  );
  if (!cr.length) {
    const e = new Error('Shop or customer not found');
    e.statusCode = 404;
    throw e;
  }
  const cid = cr[0].cid;
  const originalAdvance = r2(Number(cr[0].advance_balance ?? 0));

  if (returnAmt > 0 && returnAmt > originalAdvance + 0.005) {
    const e = new Error(`Return amount exceeds available advance (Rs ${originalAdvance.toFixed(2)})`);
    e.statusCode = 400;
    throw e;
  }

  const returnUsed = r2(Math.min(returnAmt, originalAdvance));
  let pool = r2(returnUsed + cashAmt + chequeAmt);

  const useExcludeSemantics = Array.isArray(excludeInvoiceIds);
  let oldQuery = `SELECT id, balance_due, amount_paid FROM customer_invoices
     WHERE shop_id=$1 AND status IN ('open','partial')`;
  const oldQueryParams = [shopId];
  if (useExcludeSemantics && excludeInvoiceIds.length > 0) {
    oldQueryParams.push(excludeInvoiceIds.map(Number));
    oldQuery += ` AND id != ALL($${oldQueryParams.length})`;
  } else if (!useExcludeSemantics && Array.isArray(settleInvoiceIds) && settleInvoiceIds.length > 0) {
    oldQueryParams.push(settleInvoiceIds.map(Number));
    oldQuery += ` AND id = ANY($${oldQueryParams.length})`;
  }
  oldQuery += ' ORDER BY COALESCE(invoice_date::timestamp, created_at) ASC, id ASC FOR UPDATE';
  const { rows: old } = await client.query(oldQuery, oldQueryParams);

  let totalApplied = 0;
  const appliedInvoices = [];
  for (const inv of old) {
    if (pool <= 0) break;
    const bl = r2(Number(inv.balance_due));
    if (bl <= 0) continue;
    const pay = r2(Math.min(pool, bl));
    const newBl = r2(bl - pay);
    await client.query(
      `UPDATE customer_invoices SET balance_due=$1, amount_paid=$2, status=$3, updated_at=NOW() WHERE id=$4`,
      [newBl, r2(Number(inv.amount_paid) + pay), newBl < 0.005 ? 'paid' : 'partial', inv.id]
    );
    appliedInvoices.push({ id: inv.id, pay });
    pool = r2(pool - pay);
    totalApplied = r2(totalApplied + pay);
  }

  if (chequeAmt > 0) {
    const rawImg = pmt.cheque?.imagePath ?? null;
    let storedImg = null;
    if (rawImg != null && String(rawImg).trim()) {
      storedImg = assertChequeImageStoredPath(rawImg);
      if (!storedImg) {
        const e = new Error('Invalid cheque image — upload the photo again');
        e.statusCode = 400;
        throw e;
      }
    }
    await client.query(
      `INSERT INTO post_dated_cheques
         (customer_id, cheque_number, bank, face_amount, cheque_date, invoice_id, created_by, cheque_image_path)
       VALUES ($1,$2,$3,$4,$5::date,NULL,$6,$7)`,
      [
        cid,
        pmt.cheque.chequeNo.trim(),
        pmt.cheque.bank.trim(),
        chequeAmt,
        pmt.cheque.chequeDate,
        user.id,
        storedImg,
      ]
    );
  }

  const totalActuallyApplied = r2(returnUsed + cashAmt + chequeAmt - pool);
  const returnContrib = r2(Math.min(returnUsed, totalActuallyApplied));
  const returnExcess = r2(returnUsed - returnContrib);
  const cashExcessAmt = r2(Math.max(0, pool - returnExcess));

  let finalAdvance;
  let changeAmount = 0;
  if (changeDisposition === 'change' && cashExcessAmt > 0.001) {
    finalAdvance = r2(originalAdvance - returnUsed + returnExcess);
    changeAmount = cashExcessAmt;
  } else {
    finalAdvance = r2(originalAdvance - returnUsed + pool);
  }
  const advanceDelta = r2(finalAdvance - originalAdvance);

  // Reject receipts that have zero net effect: cash collected but all given back as change,
  // nothing applied to any invoice and no advance change. This is always a data entry mistake.
  if (totalApplied <= 0 && Math.abs(advanceDelta) < 0.005 && changeAmount > 0.005) {
    const e = new Error(
      `This receipt has no net effect — Rs ${changeAmount.toFixed(2)} was collected but immediately given back as change with no invoices settled. Please select at least one invoice to apply the payment to, or leave the amount at zero.`
    );
    e.statusCode = 400;
    throw e;
  }

  await client.query(
    'UPDATE customers SET advance_balance=$1, updated_at=NOW() WHERE id=$2',
    [finalAdvance, cid]
  );

  if (nextVisitDate) {
    await client.query(
      'UPDATE shops SET next_visit_date=$1::date, updated_at=NOW() WHERE id=$2',
      [nextVisitDate, shopId]
    );
  }

  // Determine receipt date and backdate status (new receipts only)
  let receiptDate = null;
  let backdateStatus = 'none';
  let backdateRequestedDate = null;
  if (!existingReceiptId) {
    const todayStr = lkTodayIso();
    const reqDate = body.requestedDate ? String(body.requestedDate).slice(0, 10) : null;
    if (reqDate && reqDate !== todayStr) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(reqDate)) {
        const e = new Error('requestedDate must be YYYY-MM-DD');
        e.statusCode = 400;
        throw e;
      }
      if (reqDate > todayStr) {
        const e = new Error('Receipt date cannot be in the future');
        e.statusCode = 400;
        throw e;
      }
      const diffDays = (new Date(todayStr) - new Date(reqDate)) / 86400000;
      if (diffDays > 7) {
        const e = new Error('Receipt date cannot be more than 7 days in the past');
        e.statusCode = 400;
        throw e;
      }
      receiptDate = reqDate;
      backdateStatus = 'pending';
      backdateRequestedDate = reqDate;
    } else {
      receiptDate = todayStr;
    }
  }

  let receiptId = existingReceiptId;
  let receiptNumber;
  if (existingReceiptId) {
    const { rows: existing } = await client.query(
      `SELECT receipt_number FROM rep_receipts WHERE id = $1`,
      [existingReceiptId]
    );
    receiptNumber = existing[0]?.receipt_number;
    await client.query(
      `UPDATE rep_receipts
         SET cash_amount=$1, return_amount=$2, cheque_amount=$3, total_applied=$4,
             change_amount=$5, remaining_advance=$6, advance_delta=$7, updated_at=NOW()
       WHERE id=$8`,
      [cashAmt, returnUsed, chequeAmt, totalApplied, changeAmount, finalAdvance, advanceDelta, existingReceiptId]
    );
  } else {
    receiptNumber = await nextReceiptNumber(client);
    const { rows: receiptRows } = await client.query(
      `INSERT INTO rep_receipts
         (receipt_number, salesperson_id, shop_id, customer_id,
          cash_amount, return_amount, cheque_amount, total_applied,
          change_amount, remaining_advance, advance_delta, receipt_date, created_by, created_by_role,
          backdate_status, backdate_requested_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       RETURNING id`,
      [
        receiptNumber, spId, shopId, cid,
        cashAmt, returnUsed, chequeAmt, totalApplied,
        changeAmount, finalAdvance, advanceDelta, receiptDate, actorUserId, actorRole || null,
        backdateStatus, backdateRequestedDate,
      ]
    );
    receiptId = receiptRows[0].id;
  }

  if (chequeAmt > 0) {
    const chqDateStr = String(pmt.cheque.chequeDate || '').slice(0, 10);
    const chqYear = parseInt(chqDateStr.slice(0, 4), 10);
    if (!chqDateStr || chqYear < 2020 || chqYear > 2035) {
      const e = new Error(`Invalid cheque date "${chqDateStr}" — year must be between 2020 and 2035`);
      e.statusCode = 400;
      throw e;
    }
    const rawImg = pmt.cheque?.imagePath ?? null;
    let storedImg = null;
    if (rawImg != null && String(rawImg).trim()) {
      storedImg = assertChequeImageStoredPath(rawImg);
      if (!storedImg) {
        const e = new Error('Invalid cheque image — upload the photo again');
        e.statusCode = 400;
        throw e;
      }
    }
    await client.query(
      `INSERT INTO post_dated_cheques
         (customer_id, cheque_number, bank, face_amount, cheque_date, invoice_id, created_by, cheque_image_path, receipt_id)
       VALUES ($1,$2,$3,$4,$5::date,NULL,$6,$7,$8)`,
      [
        cid,
        pmt.cheque.chequeNo.trim(),
        pmt.cheque.bank.trim(),
        chequeAmt,
        pmt.cheque.chequeDate,
        actorUserId,
        storedImg,
        receiptId,
      ]
    );
  }

  const settleMethod = chequeAmt > 0 ? 'cheque' : (returnUsed > 0 && cashAmt <= 0 ? 'return' : 'cash');
  for (const { id, pay } of appliedInvoices) {
    await recordInvoiceSettlement(client, {
      invoiceId: id,
      amount: pay,
      paymentMethod: settleMethod,
      documentNo: chequeAmt > 0 ? pmt.cheque.chequeNo.trim() : receiptNumber,
      receiptId,
      createdBy: actorUserId,
    });
  }

  return {
    receipt_id: receiptId,
    receipts_only: true,
    receipt_number: receiptNumber,
    backdate_status: backdateStatus,
    payments: { cash: cashAmt, return: returnUsed, cheque: chequeAmt },
    applied: totalApplied,
    remaining_advance: finalAdvance,
    change_amount: changeAmount,
  };
}

/** Rep-facing: resolve spId from the logged-in rep and verify shop ownership. */
async function createReceiptsSettlementTx({ client, user, body }) {
  const shopId = parseInt(body.shopId, 10);
  if (!body.nextVisitDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(body.nextVisitDate))) {
    const e = new Error('nextVisitDate (YYYY-MM-DD) is required');
    e.statusCode = 400;
    throw e;
  }
  const spId = await getSalespersonIdByUserId(user.id, client);
  if (!spId) {
    const e = new Error('No salesperson profile');
    e.statusCode = 403;
    throw e;
  }
  const { rows: ok } = await client.query(
    `SELECT 1 FROM shops sh JOIN sales_routes sr ON sr.id = sh.route_id
     WHERE sh.id=$1 AND sh.is_active=TRUE AND sr.assigned_salesperson_id=$2`,
    [shopId, spId]
  );
  if (!ok.length) {
    const e = new Error('Forbidden');
    e.statusCode = 403;
    throw e;
  }
  return applyReceiptSettlement({ client, spId, actorUserId: user.id, actorRole: user.role, body });
}

/** Admin-facing: admin picks any shop directly; rep is resolved from the shop's assigned route. */
async function createAdminReceiptTx({ client, user, body }) {
  const shopId = parseInt(body.shopId, 10);
  const { rows } = await client.query(
    `SELECT sr.assigned_salesperson_id
       FROM shops sh JOIN sales_routes sr ON sr.id = sh.route_id
      WHERE sh.id = $1 AND sh.is_active = TRUE`,
    [shopId]
  );
  if (!rows.length) {
    const e = new Error('Shop not found');
    e.statusCode = 404;
    throw e;
  }
  const spId = rows[0].assigned_salesperson_id;
  if (!spId) {
    const e = new Error('This shop has no assigned sales rep — assign a route/rep before recording a receipt');
    e.statusCode = 400;
    throw e;
  }
  return applyReceiptSettlement({ client, spId, actorUserId: user.id, actorRole: user.role, body });
}

/**
 * Reverse a receipt's effects: restore settled invoices' balances, cancel its
 * receipt-linked cheque (if still pending), and reverse the advance-balance delta.
 * Does not touch rep_receipts itself — caller marks cancelled or re-applies (edit).
 */
async function reverseReceiptEffects({ client, receiptId }) {
  const { rows: settlements } = await client.query(
    `SELECT id, invoice_id, amount FROM invoice_settlements WHERE receipt_id = $1`,
    [receiptId]
  );
  for (const s of settlements) {
    const { rows: invRows } = await client.query(
      `SELECT id, status, balance_due, amount_paid, total_amount FROM customer_invoices WHERE id = $1 FOR UPDATE`,
      [s.invoice_id]
    );
    const inv = invRows[0];
    if (inv && inv.status !== 'cancelled') {
      const newPaid = r2(Math.max(0, Number(inv.amount_paid) - Number(s.amount)));
      const newBal = r2(Math.min(Number(inv.total_amount), Number(inv.balance_due) + Number(s.amount)));
      const newStatus = newPaid <= 0.005 ? 'open' : (newBal <= 0.005 ? 'paid' : 'partial');
      await client.query(
        `UPDATE customer_invoices SET balance_due=$1, amount_paid=$2, status=$3, updated_at=NOW() WHERE id=$4`,
        [newBal, newPaid, newStatus, inv.id]
      );
    }
  }
  await client.query(`DELETE FROM invoice_settlements WHERE receipt_id = $1`, [receiptId]);

  const { rows: chequeRows } = await client.query(
    `SELECT id, status FROM post_dated_cheques WHERE receipt_id = $1`,
    [receiptId]
  );
  for (const c of chequeRows) {
    if (c.status === 'cleared' || c.status === 'bounced') {
      const e = new Error('Cannot reverse this receipt — its cheque has already been cleared/bounced by finance');
      e.statusCode = 400;
      throw e;
    }
    await client.query(
      `UPDATE post_dated_cheques SET status='cancelled', updated_at=NOW() WHERE id=$1`,
      [c.id]
    );
  }

  const { rows: recRows } = await client.query(
    `SELECT customer_id, advance_delta FROM rep_receipts WHERE id = $1 FOR UPDATE`,
    [receiptId]
  );
  const rec = recRows[0];
  if (rec && Number(rec.advance_delta) !== 0) {
    await client.query(
      `UPDATE customers SET advance_balance = advance_balance - $1, updated_at = NOW() WHERE id = $2`,
      [rec.advance_delta, rec.customer_id]
    );
  }
}

/** Admin-facing: cancel a receipt (full reversal) — requires a reason. */
async function cancelReceiptTx({ client, receiptId, actorUserId, reason }) {
  const r = (reason || '').trim();
  if (!r) {
    const e = new Error('Cancellation reason is required');
    e.statusCode = 400;
    throw e;
  }
  const { rows } = await client.query(
    `SELECT id, cancelled_at FROM rep_receipts WHERE id = $1 FOR UPDATE`,
    [receiptId]
  );
  if (!rows.length) {
    const e = new Error('Receipt not found');
    e.statusCode = 404;
    throw e;
  }
  if (rows[0].cancelled_at) {
    const e = new Error('Receipt is already cancelled');
    e.statusCode = 400;
    throw e;
  }
  await reverseReceiptEffects({ client, receiptId });
  await client.query(
    `UPDATE rep_receipts SET cancelled_at=NOW(), cancelled_by=$1, cancel_reason=$2 WHERE id=$3`,
    [actorUserId, r, receiptId]
  );
  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'receipt_cancelled', 'rep_receipt', $2, $3::jsonb)`,
    [actorUserId, receiptId, JSON.stringify({ reason: r })]
  );
}

/** Admin-facing: edit a receipt's amounts in place — requires a reason, keeps the same receipt number. */
async function editReceiptTx({ client, receiptId, actorUserId, actorRole, reason, body }) {
  const r = (reason || '').trim();
  if (!r) {
    const e = new Error('Edit reason is required');
    e.statusCode = 400;
    throw e;
  }
  const { rows } = await client.query(
    `SELECT id, shop_id, salesperson_id, cancelled_at, edit_count FROM rep_receipts WHERE id = $1 FOR UPDATE`,
    [receiptId]
  );
  if (!rows.length) {
    const e = new Error('Receipt not found');
    e.statusCode = 404;
    throw e;
  }
  const existing = rows[0];
  if (existing.cancelled_at) {
    const e = new Error('Cannot edit a cancelled receipt');
    e.statusCode = 400;
    throw e;
  }

  await reverseReceiptEffects({ client, receiptId });

  const result = await applyReceiptSettlement({
    client,
    spId: existing.salesperson_id,
    actorUserId,
    actorRole,
    body: { ...body, shopId: existing.shop_id },
    existingReceiptId: receiptId,
  });

  await client.query(
    `UPDATE rep_receipts SET edited_at=NOW(), edited_by=$1, edit_reason=$2, edit_count=edit_count+1 WHERE id=$3`,
    [actorUserId, r, receiptId]
  );
  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'receipt_edited', 'rep_receipt', $2, $3::jsonb)`,
    [actorUserId, receiptId, JSON.stringify({ reason: r })]
  );

  return result;
}

module.exports = {
  createReceiptsSettlementTx,
  createAdminReceiptTx,
  cancelReceiptTx,
  editReceiptTx,
};
