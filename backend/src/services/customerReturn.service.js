/**
 * Day 9 — Customer returns: create, approve (FG stock + credit/exchange notes), reject.
 */

const pool = require('../config/db');
const { deductStockFIFO } = require('./stockFifo.service');
const { applyCreditNoteSettlements } = require('./creditNoteSettlement.service');
const { getSalespersonIdByUserId, assertShopAccess } = require('./invoiceGeneration.service');

const FG = 'finished_goods';
const MARKETING = 'marketing';

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

function invoiceAccessWhere(role, spId) {
  if (role === 'admin' || role === 'super_admin' || role === 'accountant') {
    return { sql: 'TRUE', params: [] };
  }
  if (!spId) {
    return { sql: 'FALSE', params: [] };
  }
  return {
    sql: `EXISTS (
      SELECT 1 FROM shops sh2
      JOIN sales_routes sr ON sr.id = sh2.route_id
      WHERE sh2.id = ci.shop_id AND sr.assigned_salesperson_id = $1
    )`,
    params: [spId],
  };
}

async function assertInvoiceReadableForReturn({ userId, role, invoiceId, client = pool }) {
  const spId = await getSalespersonIdByUserId(userId, client);
  const acc = invoiceAccessWhere(role, spId);
  const { rows } = await client.query(
    `SELECT ci.*, c.name AS customer_name, sh.name AS shop_name
     FROM customer_invoices ci
     JOIN customers c ON c.id = ci.customer_id
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     WHERE ci.id = $1 AND (${acc.sql})`,
    [invoiceId, ...acc.params]
  );
  if (!rows.length) {
    const err = new Error('Invoice not found');
    err.statusCode = 404;
    throw err;
  }
  return rows[0];
}

async function nextCreditNoteNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `INSERT INTO credit_note_sequences (year, last_number) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_number = credit_note_sequences.last_number + 1
     RETURNING last_number`,
    [year]
  );
  const n = rows[0].last_number;
  return `CN-${year}-${String(n).padStart(5, '0')}`;
}

async function nextExchangeNoteNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `INSERT INTO exchange_note_sequences (year, last_number) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_number = exchange_note_sequences.last_number + 1
     RETURNING last_number`,
    [year]
  );
  const n = rows[0].last_number;
  return `EX-${year}-${String(n).padStart(5, '0')}`;
}

/**
 * Restore returned qty into finished_goods: merge by batch_no + product or insert new batch.
 */
async function addFinishedGoodsFromReturn(client, { productId, batchNo, unitCost, expiryDate, qty }) {
  const { rows: existing } = await client.query(
    `SELECT id, qty_available FROM stock_batches
     WHERE product_id = $1 AND store_type = $2 AND batch_no = $3
     FOR UPDATE`,
    [productId, FG, batchNo]
  );
  if (existing.length) {
    await client.query(
      `UPDATE stock_batches SET qty_available = qty_available + $2, updated_at = NOW() WHERE id = $1`,
      [existing[0].id, qty]
    );
    return { stockBatchId: existing[0].id };
  }
  const ins = await client.query(
    `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price, expiry_date, grn_item_id)
     VALUES ($1, $2, $3, $4, $5, $6, NULL)
     RETURNING id`,
    [productId, batchNo, FG, qty, round2(unitCost), expiryDate || null]
  );
  return { stockBatchId: ins.rows[0].id, created: true };
}

async function searchInvoicesForReturn(userId, role, q, client = pool) {
  const spId = await getSalespersonIdByUserId(userId, client);
  const acc = invoiceAccessWhere(role, spId);
  const { rows } = await client.query(
    `SELECT ci.id, ci.invoice_number, ci.created_at, ci.total_amount, ci.balance_due, ci.status,
            c.name AS customer_name, sh.name AS shop_name
     FROM customer_invoices ci
     JOIN customers c ON c.id = ci.customer_id
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     WHERE ci.invoice_number ILIKE $1 AND (${acc.sql})
     ORDER BY ci.id DESC LIMIT 10`,
    [`%${q}%`, ...acc.params]
  );
  return rows;
}

async function getEligibleAllocations(invoiceId, client = pool) {
  const { rows } = await client.query(
    `SELECT a.id AS allocation_id,
            a.invoice_line_item_id,
            a.stock_batch_id,
            a.qty AS sold_qty,
            a.unit_cost,
            a.batch_no,
            a.expiry_date,
            ili.product_id,
            ili.unit_price AS sale_unit_price,
            ili.qty AS invoice_line_qty,
            p.name AS product_name,
            p.sku
     FROM invoice_line_fifo_allocations a
     JOIN invoice_line_items ili ON ili.id = a.invoice_line_item_id
     JOIN products p ON p.id = ili.product_id
     WHERE ili.invoice_id = $1
     ORDER BY ili.id, a.id`,
    [invoiceId]
  );

  const out = [];
  for (const r of rows) {
    const { rows: used } = await client.query(
      `SELECT COALESCE(SUM(crl.qty), 0)::numeric AS u
       FROM customer_return_lines crl
       JOIN customer_returns cr ON cr.id = crl.return_id
       WHERE crl.invoice_line_fifo_allocation_id = $1
         AND cr.status IN ('pending', 'approved')`,
      [r.allocation_id]
    );
    const usedQty = parseFloat(used[0].u);
    const sold = parseFloat(r.sold_qty);
    const remaining = round2(sold - usedQty);
    out.push({
      allocation_id: r.allocation_id,
      invoice_line_item_id: r.invoice_line_item_id,
      stock_batch_id: r.stock_batch_id,
      sold_qty: sold,
      returned_or_pending_qty: usedQty,
      remaining_qty: remaining,
      unit_cost: parseFloat(r.unit_cost),
      sale_unit_price: parseFloat(r.sale_unit_price) || 0,
      invoice_line_qty: parseFloat(r.invoice_line_qty) || 0,
      batch_no: r.batch_no,
      expiry_date: r.expiry_date,
      product_id: r.product_id,
      product_name: r.product_name,
      sku: r.sku || '',
    });
  }
  return out;
}

async function createReturnTx({
  client,
  userId,
  role,
  invoiceId,
  returnType,
  replacementProductId,
  replacementQty,
  lines,
}) {
  const inv = await assertInvoiceReadableForReturn({ userId, role, invoiceId, client });
  if (inv.status === 'cancelled') {
    const err = new Error('Cannot return against a cancelled invoice');
    err.statusCode = 400;
    throw err;
  }

  const spId = await getSalespersonIdByUserId(userId, client);
  if (!spId && role !== 'admin' && role !== 'super_admin' && role !== 'accountant') {
    const err = new Error('No salesperson profile for this user');
    err.statusCode = 400;
    throw err;
  }

  const shopId = inv.shop_id;
  if (shopId) {
    const sid =
      role === 'admin' || role === 'super_admin' || role === 'accountant'
        ? spId || (await getSalespersonIdByUserId(userId, client))
        : spId;
    await assertShopAccess({ client, shopId, salespersonId: sid, role });
  }

  if (!['credit', 'exchange'].includes(returnType)) {
    const err = new Error('returnType must be credit or exchange');
    err.statusCode = 400;
    throw err;
  }

  if (returnType === 'exchange') {
    const rp = replacementProductId != null ? Number(replacementProductId) : null;
    const rq = replacementQty != null ? Number(replacementQty) : null;
    if (!rp || !Number.isFinite(rq) || rq <= 0) {
      const err = new Error('Exchange returns require replacementProductId and replacementQty > 0');
      err.statusCode = 400;
      throw err;
    }
  } else if (replacementProductId != null || replacementQty != null) {
    const err = new Error('Replacement fields only apply to exchange returns');
    err.statusCode = 400;
    throw err;
  }

  let salespersonIdForRow = spId;
  if (role === 'admin' || role === 'super_admin' || role === 'accountant') {
    if (inv.sales_reference_id) {
      const { rows: sr } = await client.query(
        `SELECT salesperson_id FROM sales_references WHERE id = $1`,
        [inv.sales_reference_id]
      );
      salespersonIdForRow = sr[0]?.salesperson_id ?? spId;
    } else if (shopId) {
      const { rows: sh } = await client.query(
        `SELECT sr.assigned_salesperson_id
         FROM shops s
         JOIN sales_routes sr ON sr.id = s.route_id
         WHERE s.id = $1`,
        [shopId]
      );
      salespersonIdForRow = sh[0]?.assigned_salesperson_id ?? spId;
    }
  }

  if (!salespersonIdForRow) {
    const err = new Error('Could not resolve salesperson for this return');
    err.statusCode = 400;
    throw err;
  }

  if (!lines?.length) {
    const err = new Error('At least one return line is required');
    err.statusCode = 400;
    throw err;
  }

  const eligible = await getEligibleAllocations(invoiceId, client);
  const eligMap = new Map(eligible.map((e) => [e.allocation_id, e]));

  let totalValue = 0;
  const normalizedLines = [];

  for (const ln of lines) {
    const allocId = Number(ln.allocationId);
    const qty = Number(ln.qty);
    const reason = ln.reason;
    const notes = ln.notes != null ? String(ln.notes).trim() : null;

    if (!Number.isFinite(allocId) || !Number.isFinite(qty) || qty <= 0) {
      const err = new Error('Each line needs allocationId and qty > 0');
      err.statusCode = 400;
      throw err;
    }
    if (!['expired', 'damaged', 'wrong_item', 'other'].includes(reason)) {
      const err = new Error('Invalid return reason');
      err.statusCode = 400;
      throw err;
    }

    const e = eligMap.get(allocId);
    if (!e) {
      const err = new Error(`Allocation ${allocId} is not on this invoice or has no FIFO data`);
      err.statusCode = 400;
      throw err;
    }
    if (qty > e.remaining_qty + 1e-9) {
      const err = new Error(`Qty exceeds returnable amount for allocation ${allocId}`);
      err.statusCode = 400;
      throw err;
    }

    const lineValue = round2(qty * parseFloat(e.unit_cost));
    totalValue += lineValue;
    normalizedLines.push({
      allocation_id: allocId,
      qty,
      reason,
      notes,
      line_value: lineValue,
    });
  }

  totalValue = round2(totalValue);

  const { rows: retRows } = await client.query(
    `INSERT INTO customer_returns (
       customer_id, shop_id, invoice_id, salesperson_id, created_by_user_id,
       status, return_type, replacement_product_id, replacement_qty
     ) VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8)
     RETURNING *`,
    [
      inv.customer_id,
      shopId,
      invoiceId,
      salespersonIdForRow,
      userId,
      returnType,
      returnType === 'exchange' ? Number(replacementProductId) : null,
      returnType === 'exchange' ? Number(replacementQty) : null,
    ]
  );
  const ret = retRows[0];

  for (const nl of normalizedLines) {
    await client.query(
      `INSERT INTO customer_return_lines (return_id, invoice_line_fifo_allocation_id, qty, reason, notes, line_value)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [ret.id, nl.allocation_id, nl.qty, nl.reason, nl.notes, nl.line_value]
    );
  }

  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'return_create', 'customer_return', $2, $3::jsonb)`,
    [userId, ret.id, JSON.stringify({ invoice_id: invoiceId, total_value: totalValue })]
  );

  return { return: ret, totalValue };
}

async function approveReturnTx({ client, returnId, reviewerUserId }) {
  const { rows: rRows } = await client.query(
    `SELECT * FROM customer_returns WHERE id = $1 FOR UPDATE`,
    [returnId]
  );
  if (!rRows.length) {
    const err = new Error('Return not found');
    err.statusCode = 404;
    throw err;
  }
  const ret = rRows[0];
  if (ret.status !== 'pending') {
    const err = new Error('Only pending returns can be approved');
    err.statusCode = 400;
    throw err;
  }

  const { rows: lines } = await client.query(
    `SELECT crl.*, a.unit_cost, a.batch_no, a.expiry_date, ili.product_id
     FROM customer_return_lines crl
     JOIN invoice_line_fifo_allocations a ON a.id = crl.invoice_line_fifo_allocation_id
     JOIN invoice_line_items ili ON ili.id = a.invoice_line_item_id
     WHERE crl.return_id = $1`,
    [returnId]
  );

  for (const ln of lines) {
    await addFinishedGoodsFromReturn(client, {
      productId: ln.product_id,
      batchNo: ln.batch_no,
      unitCost: parseFloat(ln.unit_cost),
      expiryDate: ln.expiry_date,
      qty: parseFloat(ln.qty),
    });
  }

  if (ret.return_type === 'exchange') {
    const { rows: pr } = await client.query(
      `SELECT id, is_active FROM products WHERE id = $1`,
      [ret.replacement_product_id]
    );
    if (!pr.length || !pr[0].is_active) {
      const err = new Error('Replacement product not found or inactive');
      err.statusCode = 400;
      throw err;
    }
    await deductStockFIFO({
      productId: ret.replacement_product_id,
      qtyNeeded: parseFloat(ret.replacement_qty),
      storeType: MARKETING,
      client,
    });

    const docNo = await nextExchangeNoteNumber(client);
    await client.query(
      `INSERT INTO exchange_notes (return_id, document_number, replacement_product_id, replacement_qty)
       VALUES ($1, $2, $3, $4)`,
      [returnId, docNo, ret.replacement_product_id, ret.replacement_qty]
    );
  } else {
    const totalAmount = round2(lines.reduce((s, ln) => s + parseFloat(ln.line_value), 0));

    const docNo = await nextCreditNoteNumber(client);
    const { rows: cnRows } = await client.query(
      `INSERT INTO credit_notes (return_id, customer_id, original_invoice_id, document_number, total_amount)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [returnId, ret.customer_id, ret.invoice_id, docNo, totalAmount]
    );
    const creditNoteId = cnRows[0].id;

    await applyCreditNoteSettlements({
      client,
      creditNoteId,
      customerId: ret.customer_id,
      totalAmount,
    });
  }

  await client.query(
    `UPDATE customer_returns
     SET status = 'approved', reviewed_by_user_id = $2, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [returnId, reviewerUserId]
  );

  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'return_approve', 'customer_return', $2, $3::jsonb)`,
    [reviewerUserId, returnId, JSON.stringify({ return_type: ret.return_type })]
  );

  return { returnId };
}

async function rejectReturnTx({ client, returnId, reviewerUserId, rejectionReason }) {
  const reason = (rejectionReason || '').trim();
  if (!reason) {
    const err = new Error('rejectionReason is required');
    err.statusCode = 400;
    throw err;
  }

  const { rows: rRows } = await client.query(
    `SELECT * FROM customer_returns WHERE id = $1 FOR UPDATE`,
    [returnId]
  );
  if (!rRows.length) {
    const err = new Error('Return not found');
    err.statusCode = 404;
    throw err;
  }
  if (rRows[0].status !== 'pending') {
    const err = new Error('Only pending returns can be rejected');
    err.statusCode = 400;
    throw err;
  }

  await client.query(
    `UPDATE customer_returns
     SET status = 'rejected',
         rejection_reason = $2,
         reviewed_by_user_id = $3,
         reviewed_at = NOW(),
         updated_at = NOW()
     WHERE id = $1`,
    [returnId, reason, reviewerUserId]
  );

  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'return_reject', 'customer_return', $2, $3::jsonb)`,
    [reviewerUserId, returnId, JSON.stringify({ reason })]
  );
}

async function loadReturnBundle(returnId, client = pool) {
  const { rows: r } = await client.query(
    `SELECT cr.*,
            c.name AS customer_name,
            sh.name AS shop_name,
            inv.invoice_number,
            sp.id AS salesperson_row_id
     FROM customer_returns cr
     JOIN customers c ON c.id = cr.customer_id
     LEFT JOIN shops sh ON sh.id = cr.shop_id
     JOIN customer_invoices inv ON inv.id = cr.invoice_id
     JOIN salespersons sp ON sp.id = cr.salesperson_id
     WHERE cr.id = $1`,
    [returnId]
  );
  if (!r.length) return null;
  const ret = r[0];

  const { rows: linesFixed } = await client.query(
    `SELECT crl.id, crl.qty, crl.reason, crl.notes, crl.line_value,
            a.batch_no, a.unit_cost, a.expiry_date,
            ili.product_id, p.name AS product_name
     FROM customer_return_lines crl
     JOIN invoice_line_fifo_allocations a ON a.id = crl.invoice_line_fifo_allocation_id
     JOIN invoice_line_items ili ON ili.id = a.invoice_line_item_id
     JOIN products p ON p.id = ili.product_id
     WHERE crl.return_id = $1`,
    [returnId]
  );

  let creditNote = null;
  let exchangeNote = null;
  if (ret.return_type === 'credit') {
    const { rows: cn } = await client.query(`SELECT * FROM credit_notes WHERE return_id = $1`, [returnId]);
    creditNote = cn[0] || null;
  } else {
    const { rows: ex } = await client.query(
      `SELECT en.*, p.name AS replacement_product_name
       FROM exchange_notes en
       JOIN products p ON p.id = en.replacement_product_id
       WHERE en.return_id = $1`,
      [returnId]
    );
    exchangeNote = ex[0] || null;
  }

  return { ...ret, lines: linesFixed, credit_note: creditNote, exchange_note: exchangeNote };
}


module.exports = {
  assertInvoiceReadableForReturn,
  getEligibleAllocations,
  searchInvoicesForReturn,
  createReturnTx,
  approveReturnTx,
  rejectReturnTx,
  loadReturnBundle,
  invoiceAccessWhere,
  getSalespersonIdByUserId,
};
