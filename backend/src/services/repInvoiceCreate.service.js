/**
 * Rep field invoice create — shared by HTTP controller and sync push.
 */

const {
  createDraftSalesReference,
  submitSalesReferenceTx,
} = require('./invoiceGeneration.service');
const { SETTINGS_KEY_DISCOUNT_CAP, DEFAULT_DISCOUNT_CAP } = require('../controllers/creditSettings.controller');
const { assertChequeImageStoredPath } = require('./chequeImageStorage.service');
const { buildSettlementRows, r2 } = require('./invoiceBillSettlement.service');
const { recordInvoiceSettlement } = require('./invoiceSettlementLedger.service');

function normalizeProductId(raw) {
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  const match = String(raw ?? '').match(/_(\d+)$/);
  return match ? Number(match[1]) : NaN;
}

/**
 * @param {object} params
 * @param {import('pg').PoolClient} params.client
 * @param {object} params.user — { id, role }
 * @param {object} params.body — same shape as POST /rep/invoice
 */
async function createRepInvoiceTx({ client, user, body }) {
  const {
    shopId,
    visitDate,
    nextVisitDate,
    items,
    payments: rawPayments,
    dueDate,
    additionalDiscountPct,
    settleInvoiceIds,
    excludeInvoiceIds,
    applyToNewInvoice = true,
    changeDisposition = 'change',
    customMessage,
    customBillNumber,
    isPreOrder,
    billingStore, // 'van' | 'pre' — per-invoice pool override; else rep default
  } = body;

  const sid = parseInt(shopId, 10);
  if (!Number.isFinite(sid) || sid < 1) {
    const err = new Error('shopId is required');
    err.statusCode = 400;
    throw err;
  }

  const normalizedItems = (items || [])
    .map((i) => ({
      productId: normalizeProductId(i.productId),
      quantity: Number(i.quantity),
      unitPrice: i.isFreeIssue ? 0 : Number(i.unitPrice),
      extraDiscountPercent: i.isFreeIssue ? 0 : (Number(i.extraDiscountPercent) || 0),
      isFreeIssue: Boolean(i.isFreeIssue),
    }))
    .filter((i) => Number.isFinite(i.productId) && i.productId > 0 && i.quantity > 0);

  if (!normalizedItems.length) {
    const err = new Error('At least one item is required');
    err.statusCode = 400;
    throw err;
  }

  const pmt = rawPayments || {};
  const cashAmt = r2(Math.max(0, Number(pmt.cash) || 0));
  const returnAmt = r2(Math.max(0, Number(pmt.return) || 0));
  const chequeAmt = r2(Math.max(0, Number(pmt.cheque?.amount) || 0));
  const totalPaid = r2(cashAmt + returnAmt + chequeAmt);

  if (chequeAmt > 0) {
    if (!pmt.cheque?.chequeNo?.trim() || !pmt.cheque?.bank?.trim() || !pmt.cheque?.chequeDate) {
      const err = new Error('Cheque number, bank, and date are required');
      err.statusCode = 400;
      throw err;
    }
  }

  const discPct = Number(additionalDiscountPct) || 0;
  if (discPct > 0) {
    const { rows: shopCapRows } = await client.query(
      `SELECT max_discount_percent FROM shops WHERE id = $1`,
      [sid]
    );
    const shopCap = shopCapRows[0]?.max_discount_percent != null
      ? Number(shopCapRows[0].max_discount_percent)
      : null;

    let maxCap = shopCap;
    if (maxCap === null) {
      const { rows: capRows } = await client.query(
        `SELECT value FROM system_settings WHERE key = $1`,
        [SETTINGS_KEY_DISCOUNT_CAP]
      );
      maxCap = capRows.length ? parseFloat(capRows[0].value) : DEFAULT_DISCOUNT_CAP;
    }

    if (discPct > maxCap) {
      const err = new Error(`Maximum allowed additional discount is ${maxCap}%`);
      err.statusCode = 400;
      throw err;
    }
  }

  const itemsWithDiscount = normalizedItems.map((i) => ({
    ...i,
    extraDiscountPercent: discPct > 0 ? discPct : i.extraDiscountPercent,
  }));

  let effectiveDueDate = dueDate;
  if (!effectiveDueDate) {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    effectiveDueDate = d.toISOString().slice(0, 10);
  }

  let cid = null;
  let originalAdvance = 0;
  if (totalPaid > 0) {
    const { rows: crPre } = await client.query(
      `SELECT c.id AS cid, c.advance_balance
         FROM shops s JOIN customers c ON c.id = s.customer_id
        WHERE s.id = $1 FOR UPDATE`,
      [sid]
    );
    cid = crPre[0]?.cid;
    originalAdvance = r2(Number(crPre[0]?.advance_balance ?? 0));
  }

  const ref = await createDraftSalesReference({
    client,
    userId: user.id,
    role: user.role,
    shopId: sid,
    visitDate,
    nextVisitDate,
    items: itemsWithDiscount,
  });

  const backendPaymentType = totalPaid > 0 ? 'partial' : 'credit';
  const amountPaidForService = totalPaid > 0 ? totalPaid : undefined;

  const result = await submitSalesReferenceTx({
    client,
    userId: user.id,
    role: user.role,
    salesReferenceId: ref.id,
    paymentType: backendPaymentType,
    amountPaid: amountPaidForService,
    dueDate: effectiveDueDate,
    customMessage: customMessage || null,
    customBillNumber: customBillNumber?.trim() || null,
    isPreOrder: Boolean(isPreOrder),
    billingStore: billingStore === 'pre' || billingStore === 'van' ? billingStore : undefined,
    repFieldSale: true,
  });

  let finalBalance = result.balanceDue;
  let finalStatus = result.status;
  let changeAmount = 0;
  let totalForNew = 0;
  let returnUsed = 0;

  const { rows: previousOpenInvoices } = await client.query(
    `SELECT id, invoice_number, balance_due, amount_paid
       FROM customer_invoices
      WHERE shop_id = $1 AND status IN ('open','partial') AND id != $2
      ORDER BY COALESCE(invoice_date::timestamp, created_at) ASC, id ASC`,
    [sid, result.invoiceId]
  );

  if (totalPaid > 0) {
    returnUsed = r2(Math.min(returnAmt, originalAdvance));
    let pool = r2(returnUsed + cashAmt + chequeAmt);

    // Prefer exclude-list semantics (new clients always send an array, possibly empty).
    // Falls back to legacy include-list semantics for any payload queued by an
    // older app version before this field existed.
    const useExcludeSemantics = Array.isArray(excludeInvoiceIds);
    const settleNone = !useExcludeSemantics && Array.isArray(settleInvoiceIds) && settleInvoiceIds.length === 0;
    if (pool > 0 && !settleNone) {
      let oldQuery = `SELECT id, invoice_number, balance_due, amount_paid FROM customer_invoices
          WHERE shop_id = $1 AND status IN ('open','partial') AND id != $2`;
      const oldParams = [sid, result.invoiceId];
      if (useExcludeSemantics && excludeInvoiceIds.length > 0) {
        oldParams.push(excludeInvoiceIds.map(Number));
        oldQuery += ` AND id != ALL($${oldParams.length})`;
      } else if (!useExcludeSemantics && Array.isArray(settleInvoiceIds) && settleInvoiceIds.length > 0) {
        oldParams.push(settleInvoiceIds.map(Number));
        oldQuery += ` AND id = ANY($${oldParams.length})`;
      }
      oldQuery += ` ORDER BY COALESCE(invoice_date::timestamp, created_at) ASC, id ASC FOR UPDATE`;

      const { rows: old } = await client.query(oldQuery, oldParams);
      const settleMethod = chequeAmt > 0 ? 'cheque' : (returnUsed > 0 && cashAmt <= 0 ? 'return' : 'cash');
      const settleDocNo = chequeAmt > 0 ? String(pmt.cheque.chequeNo).trim() : result.invoiceNumber;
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
        await recordInvoiceSettlement(client, {
          invoiceId: inv.id,
          amount: pay,
          paymentMethod: settleMethod,
          documentNo: settleDocNo,
          payingInvoiceId: result.invoiceId,
          createdBy: user.id,
        });
        pool = r2(pool - pay);
      }
    }

    totalForNew = applyToNewInvoice ? r2(Math.min(pool, result.totalAmount)) : 0;
    pool = r2(pool - totalForNew);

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
          const e = new Error('Invalid cheque image — upload the photo again from the payment step');
          e.statusCode = 400;
          throw e;
        }
      }
      const { rows: sRow } = await client.query(
        `SELECT customer_id FROM shops WHERE id=$1`,
        [sid]
      );
      if (sRow.length) {
        await client.query(
          `INSERT INTO post_dated_cheques
             (customer_id, cheque_number, bank, face_amount, cheque_date, invoice_id, created_by, cheque_image_path)
           VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8)`,
          [
            sRow[0].customer_id,
            pmt.cheque.chequeNo,
            pmt.cheque.bank,
            chequeAmt,
            pmt.cheque.chequeDate,
            result.invoiceId,
            user.id,
            storedImg,
          ]
        );
      }
    }

    finalBalance = r2(Math.max(0, result.totalAmount - totalForNew));
    finalStatus = finalBalance < 0.005 ? 'paid' : (totalForNew > 0.001 ? 'partial' : 'open');
    const invoicePaymentType = totalForNew <= 0 ? 'credit' : chequeAmt > 0 ? 'partial' : 'cash';

    await client.query(
      `UPDATE customer_invoices
          SET balance_due=$1, amount_paid=$2, status=$3, payment_type=$4, updated_at=NOW()
        WHERE id=$5`,
      [finalBalance, totalForNew, finalStatus, invoicePaymentType, result.invoiceId]
    );

    if (totalForNew > 0) {
      await recordInvoiceSettlement(client, {
        invoiceId: result.invoiceId,
        amount: totalForNew,
        paymentMethod: chequeAmt > 0 ? 'cheque' : (returnUsed > 0 && cashAmt <= 0 ? 'return' : 'cash'),
        documentNo: chequeAmt > 0 ? String(pmt.cheque.chequeNo).trim() : null,
        createdBy: user.id,
      });
    }

    const totalApplied = r2(returnUsed + cashAmt - pool);
    const returnContrib = r2(Math.min(returnUsed, totalApplied));
    const returnExcess = r2(returnUsed - returnContrib);
    const cashExcessAmt = r2(pool - returnExcess);

    let finalAdvance;
    if (changeDisposition === 'change' && cashExcessAmt > 0.001) {
      finalAdvance = r2(originalAdvance - returnUsed + returnExcess);
      changeAmount = cashExcessAmt;
    } else {
      finalAdvance = r2(originalAdvance - returnUsed + pool);
    }

    if (cid) {
      await client.query(
        `UPDATE customers SET advance_balance=$1, updated_at=NOW() WHERE id=$2`,
        [finalAdvance, cid]
      );
    }
  }

  const settlementRows = buildSettlementRows({
    previousInvoices: previousOpenInvoices,
    poolTotal: totalPaid > 0 ? r2(returnUsed + cashAmt + chequeAmt) : 0,
    settleInvoiceIds,
    excludeInvoiceIds,
    applyToNewInvoice,
    thisBillTotal: result.totalAmount,
  });

  if (settlementRows && totalPaid > 0) {
    settlementRows.thisBill = {
      pc: r2(result.totalAmount),
      applied: r2(totalForNew),
      crBalance: r2(finalBalance),
    };
    settlementRows.totals = {
      pc: r2(settlementRows.rows.reduce((s, r) => s + r.pc, 0) + settlementRows.thisBill.pc),
      applied: r2(settlementRows.rows.reduce((s, r) => s + r.applied, 0) + settlementRows.thisBill.applied),
      crBalance: r2(settlementRows.rows.reduce((s, r) => s + r.crBalance, 0) + settlementRows.thisBill.crBalance),
    };
  } else if (settlementRows && totalPaid <= 0) {
    settlementRows.thisBill = {
      pc: r2(result.totalAmount),
      applied: r2(Math.max(0, result.totalAmount - finalBalance)),
      crBalance: r2(finalBalance),
    };
    settlementRows.totals = {
      pc: r2(settlementRows.rows.reduce((s, r) => s + r.pc, 0) + settlementRows.thisBill.pc),
      applied: r2(settlementRows.rows.reduce((s, r) => s + r.applied, 0) + settlementRows.thisBill.applied),
      crBalance: r2(settlementRows.rows.reduce((s, r) => s + r.crBalance, 0) + settlementRows.thisBill.crBalance),
    };
  }

  const billSnapshot = {
    payments: {
      cash: cashAmt,
      return: returnAmt,
      returnUsed,
      cheque: chequeAmt,
      chequeNo: pmt.cheque?.chequeNo?.trim() || '',
      bank: pmt.cheque?.bank?.trim() || '',
    },
    change_amount: changeAmount,
    settlementRows,
  };

  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'rep_invoice_created', 'invoice', $2, $3::jsonb)`,
    [user.id, result.invoiceId, JSON.stringify(billSnapshot)]
  );

  return {
    invoice_id: result.invoiceId,
    invoice_number: result.invoiceNumber,
    total_amount: result.totalAmount,
    balance_due: finalBalance,
    status: finalStatus,
    change_amount: changeAmount,
  };
}

module.exports = {
  r2,
  normalizeProductId,
  createRepInvoiceTx,
};
