const pool = require('../config/db');
const { renderInvoiceHtml, htmlToPdfBuffer } = require('../services/invoicePdf.service');
const { getSalespersonIdByUserId } = require('../services/invoiceGeneration.service');
const { sendInvoiceEmail } = require('../services/email.service');
const { collectInvoicePaymentTx } = require('../services/invoiceCollect.service');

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

async function loadInvoiceBundle(invoiceId, client = pool) {
  const { rows } = await client.query(
    `SELECT ci.*,
            c.name AS customer_name,
            sh.name AS shop_name,
            sh.address AS shop_address,
            sh.whatsapp_number AS shop_whatsapp,
            sr.name AS route_name,
            pdc.cheque_number,
            pdc.bank AS bank_name,
            pdc.cheque_image_path,
            bill_log.bill_snapshot,
            cancel_log.cancel_reason,
            cancel_log.cancelled_at,
            cancel_log.cancelled_by_name
     FROM customer_invoices ci
     JOIN customers c ON c.id = ci.customer_id
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     LEFT JOIN sales_routes sr ON sr.id = sh.route_id
     LEFT JOIN LATERAL (
       SELECT cheque_number, bank, cheque_image_path
       FROM post_dated_cheques WHERE invoice_id = ci.id ORDER BY id DESC LIMIT 1
     ) pdc ON TRUE
     LEFT JOIN LATERAL (
       SELECT details AS bill_snapshot
       FROM activity_log
       WHERE entity_type = 'invoice' AND entity_id = ci.id AND action = 'rep_invoice_created'
       ORDER BY id DESC LIMIT 1
     ) bill_log ON TRUE
     LEFT JOIN LATERAL (
       SELECT al.details->>'reason'  AS cancel_reason,
              al.created_at          AS cancelled_at,
              u.full_name            AS cancelled_by_name
       FROM activity_log al
       LEFT JOIN users u ON u.id = al.user_id
       WHERE al.action = 'invoice_cancelled' AND al.entity_id = ci.id
       ORDER BY al.id DESC LIMIT 1
     ) cancel_log ON ci.status = 'cancelled'
     WHERE ci.id = $1`,
    [invoiceId]
  );
  if (!rows.length) return null;
  const inv = rows[0];
  const { rows: lines } = await client.query(
    `SELECT ili.*, p.name AS product_name, COALESCE(p.case_size, 1) AS case_size,
            COALESCE(NULLIF(p.retail_price, 0), NULLIF(p.default_selling_price, 0), ili.unit_price)::numeric AS retail_price
     FROM invoice_line_items ili
     JOIN products p ON p.id = ili.product_id
     WHERE ili.invoice_id = $1
     ORDER BY ili.id`,
    [invoiceId]
  );

  let billSnapshot = inv.bill_snapshot;
  if (typeof billSnapshot === 'string') {
    try { billSnapshot = JSON.parse(billSnapshot); } catch { billSnapshot = null; }
  }

  const _r2 = (x) => Math.round(Number(x) * 100) / 100;
  const _snapApplied = _r2(billSnapshot?.settlementRows?.thisBill?.applied ?? -1);
  const _actualPaid  = _r2(inv.amount_paid ?? 0);
  const _needsRebuild = !billSnapshot?.settlementRows || Math.abs(_snapApplied - _actualPaid) > 0.005;

  if (_needsRebuild && inv.shop_id) {
    const { rows: siblings } = await client.query(
      `SELECT invoice_number, balance_due
         FROM customer_invoices
        WHERE shop_id = $1 AND id != $2 AND status IN ('open','partial')
          AND balance_due > 0.005
        ORDER BY COALESCE(invoice_date::timestamp, created_at) ASC, id ASC`,
      [inv.shop_id, invoiceId]
    );

    const thisBill = {
      pc: _r2(inv.total_amount),
      applied: _r2(inv.amount_paid),
      crBalance: _r2(inv.balance_due),
    };
    const rows = siblings.map((s) => ({
      invoiceNo: s.invoice_number,
      pc: _r2(s.balance_due),
      applied: 0,
      crBalance: _r2(s.balance_due),
    }));

    if (rows.length > 0 || thisBill.pc > 0) {
      billSnapshot = {
        ...(billSnapshot || {}),
        payments: billSnapshot?.payments || {},
        change_amount: billSnapshot?.change_amount ?? 0,
        settlementRows: {
          rows,
          thisBill,
          totals: {
            pc: _r2(rows.reduce((sum, r) => sum + r.pc, 0) + thisBill.pc),
            applied: _r2(rows.reduce((sum, r) => sum + r.applied, 0) + thisBill.applied),
            crBalance: _r2(rows.reduce((sum, r) => sum + r.crBalance, 0) + thisBill.crBalance),
          },
          hideThisBill: false,
        },
      };
    }
  }

  const { rows: settlements } = await client.query(
    `SELECT s.id, s.amount, s.payment_method, s.document_no, s.settled_date, s.created_at,
            pi.invoice_number AS paying_invoice_number,
            rr.receipt_number
       FROM invoice_settlements s
       LEFT JOIN customer_invoices pi ON pi.id = s.paying_invoice_id
       LEFT JOIN rep_receipts rr ON rr.id = s.receipt_id
      WHERE s.invoice_id = $1
      ORDER BY s.created_at ASC`,
    [invoiceId]
  );

  return { ...inv, lines, bill_snapshot: billSnapshot, settlements };
}

async function assertInvoiceReadable(req, invoiceId, client = pool) {
  const inv = await loadInvoiceBundle(invoiceId, client);
  if (!inv) {
    const err = new Error('Invoice not found');
    err.statusCode = 404;
    throw err;
  }
  if (req.user.role === 'admin' || req.user.role === 'super_admin' || req.user.role === 'accountant') {
    return inv;
  }
  const spId = await getSalespersonIdByUserId(req.user.id, client);
  // If rep has no salesperson record, deny access cleanly
  if (!spId) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }
  // Check invoice belongs to one of this rep's shops — use $2 for spId (not $1 which is invoiceId)
  const { rows: ok } = await client.query(
    `SELECT 1 FROM customer_invoices ci
     WHERE ci.id = $1
       AND EXISTS (
         SELECT 1 FROM shops sh2
         JOIN sales_routes sr ON sr.id = sh2.route_id
         WHERE sh2.id = ci.shop_id AND sr.assigned_salesperson_id = $2
       )`,
    [invoiceId, spId]
  );
  if (!ok.length) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }
  return inv;
}

async function listInvoices(req, res, next) {
  try {
    const role = req.user.role;
    const spId = await getSalespersonIdByUserId(req.user.id);

    // Rep with no salesperson record — return empty list immediately
    if ((role === 'sales_rep' || role === 'agent') && !spId) {
      return res.json({ success: true, invoices: [] });
    }

    const params = [];
    let whereClause;

    if (role === 'admin' || role === 'super_admin' || role === 'accountant') {
      whereClause = 'TRUE';
    } else {
      // Rep: scope to their own shops via route assignment — $1 = spId
      params.push(spId);
      whereClause = `EXISTS (
        SELECT 1 FROM shops sh2
        JOIN sales_routes sr ON sr.id = sh2.route_id
        WHERE sh2.id = ci.shop_id AND sr.assigned_salesperson_id = $1
      )`;
    }

    let sql = `
      SELECT ci.id, ci.invoice_number, ci.customer_id, ci.balance_due, ci.due_date, ci.status,
              ci.invoice_date, ci.total_amount, ci.amount_paid, ci.payment_type, ci.shop_id,
              ci.sales_reference_id, ci.created_at,
              ci.imported_legacy, ci.is_remark_invoice, ci.custom_message,
              c.name AS customer_name, sh.name AS shop_name,
              sr.id AS route_id, sr.name AS route_name,
              sp.id AS salesperson_id, u_sp.full_name AS salesperson_name,
              pdc.cheque_image_path
       FROM customer_invoices ci
       JOIN customers c ON c.id = ci.customer_id
       LEFT JOIN shops sh ON sh.id = ci.shop_id
       LEFT JOIN sales_routes sr ON sr.id = sh.route_id
       LEFT JOIN salespersons sp ON sp.id = sr.assigned_salesperson_id
       LEFT JOIN users u_sp ON u_sp.id = sp.user_id
       LEFT JOIN LATERAL (
         SELECT cheque_image_path FROM post_dated_cheques WHERE invoice_id = ci.id ORDER BY id DESC LIMIT 1
       ) pdc ON TRUE
       WHERE (${whereClause})`;

    if (req.query.customerId) {
      const cid = parseInt(req.query.customerId, 10);
      if (Number.isFinite(cid)) {
        params.push(cid);
        sql += ` AND ci.customer_id = $${params.length}`;
      }
    }
    if (req.query.status) {
      params.push(req.query.status);
      sql += ` AND ci.status = $${params.length}`;
    }
    if (req.query.shopId) {
      params.push(parseInt(req.query.shopId, 10));
      sql += ` AND ci.shop_id = $${params.length}`;
    }
    if (req.query.salespersonId) {
      const spId = parseInt(req.query.salespersonId, 10);
      if (Number.isFinite(spId)) {
        params.push(spId);
        sql += ` AND (
          sr.assigned_salesperson_id = $${params.length}
          OR ci.created_by_user_id = (SELECT user_id FROM salespersons WHERE id = $${params.length})
          OR EXISTS (
            SELECT 1 FROM sales_references sref
            WHERE sref.id = ci.sales_reference_id AND sref.salesperson_id = $${params.length}
          )
        )`;
      }
    }
    if (req.query.routeId) {
      const routeId = parseInt(req.query.routeId, 10);
      if (Number.isFinite(routeId)) {
        params.push(routeId);
        sql += ` AND sh.route_id = $${params.length}`;
      }
    }
    if (req.query.invoiceDate) {
      params.push(req.query.invoiceDate);
      sql += ` AND ci.invoice_date::date = $${params.length}::date`;
    } else if (req.query.dateFrom || req.query.dateTo) {
      if (req.query.dateFrom) {
        params.push(req.query.dateFrom);
        sql += ` AND ci.invoice_date::date >= $${params.length}::date`;
      }
      if (req.query.dateTo) {
        params.push(req.query.dateTo);
        sql += ` AND ci.invoice_date::date <= $${params.length}::date`;
      }
    }
    sql += ` ORDER BY ci.created_at DESC`;
    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, invoices: rows });
  } catch (err) {
    next(err);
  }
}

async function getInvoice(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const inv = await assertInvoiceReadable(req, id);
    return res.json({ success: true, invoice: inv });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
}

async function patchInvoice(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    const inv = await assertInvoiceReadable(req, id, client);
    if (inv.status === 'cancelled') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Cancelled invoice cannot be edited' });
    }

    const { dueDate, amountPaid, status } = req.body;
    const changes = {};
    if (dueDate !== undefined) changes.dueDate = dueDate;
    if (amountPaid !== undefined) changes.amountPaid = amountPaid;
    if (status !== undefined) changes.status = status;

    if (req.user.role !== 'admin') {
      if (changes.amountPaid !== undefined || changes.status !== undefined) {
        await client.query('ROLLBACK');
        return res.status(403).json({ success: false, message: 'Only administrators can change amount paid or status' });
      }
    }

    if (Object.keys(changes).length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'No valid fields to update' });
    }

    let nextDue = inv.due_date;
    let nextPaid = parseFloat(inv.amount_paid ?? 0) || 0;
    let nextStatus = inv.status;
    let nextBalance = parseFloat(inv.balance_due ?? 0) || 0;
    const total = parseFloat(inv.total_amount ?? 0) || 0;

    if (changes.dueDate !== undefined) {
      nextDue = changes.dueDate;
    }
    if (req.user.role === 'admin' && changes.amountPaid !== undefined) {
      nextPaid = roundMoney(changes.amountPaid);
      if (!Number.isFinite(nextPaid) || nextPaid < 0 || nextPaid > total) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Invalid amount paid' });
      }
      nextBalance = roundMoney(total - nextPaid);
      if (nextBalance <= 0) {
        nextStatus = 'paid';
        nextBalance = 0;
      } else if (nextPaid > 0) {
        nextStatus = 'partial';
      } else {
        nextStatus = 'open';
      }
    }
    if (req.user.role === 'admin' && changes.status !== undefined) {
      const allowed = ['open', 'paid', 'partial', 'cancelled'];
      if (!allowed.includes(changes.status)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Invalid status' });
      }
      nextStatus = changes.status;
    }

    const before = {
      due_date: inv.due_date,
      amount_paid: inv.amount_paid ?? 0,
      balance_due: inv.balance_due ?? 0,
      status: inv.status,
    };
    const after = {
      due_date: nextDue,
      amount_paid: nextPaid,
      balance_due: nextBalance,
      status: nextStatus,
    };

    await client.query(
      `UPDATE customer_invoices
       SET due_date = $2::date,
           amount_paid = $3,
           balance_due = $4,
           status = $5,
           edit_count = edit_count + 1,
           updated_at = NOW()
       WHERE id = $1`,
      [id, nextDue, nextPaid, nextBalance, nextStatus]
    );

    await client.query(
      `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
       VALUES ($1, 'invoice_update', 'invoice', $2, $3::jsonb)`,
      [req.user.id, id, JSON.stringify({ before, after })]
    );

    await client.query('COMMIT');
    const fresh = await loadInvoiceBundle(id);
    return res.json({ success: true, invoice: fresh });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

function roundMoney(x) {
  return Math.round(Number(x) * 100) / 100;
}

async function cancelInvoice(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    const inv = await assertInvoiceReadable(req, id, client);
    await client.query(
      `UPDATE customer_invoices
       SET status = 'cancelled', updated_at = NOW(), edit_count = edit_count + 1
       WHERE id = $1`,
      [id]
    );
    const cancelReason = (req.body && req.body.reason) ? String(req.body.reason).trim() : '';
    await client.query(
      `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
       VALUES ($1, 'invoice_cancelled', 'invoice', $2, $3::jsonb)`,
      [req.user.id, id, JSON.stringify({ previous_status: inv.status, reason: cancelReason })]
    );
    await client.query('COMMIT');
    const fresh = await loadInvoiceBundle(id);
    return res.json({ success: true, invoice: fresh });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function getInvoicePdf(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const inv = await assertInvoiceReadable(req, id);

    const { rows: creditBills } = await pool.query(
      `SELECT invoice_number,
              invoice_date::date::text AS invoice_date,
              total_amount, amount_paid, balance_due,
              due_date::date::text AS due_date,
              status
       FROM customer_invoices
       WHERE shop_id = $1 AND id != $2 AND status IN ('open', 'partial')
       ORDER BY invoice_date ASC, id ASC`,
      [inv.shop_id, id]
    );

    const payload = {
      invoice_number: inv.invoice_number,
      invoice_date: inv.invoice_date,
      due_date: inv.due_date,
      customer_name: inv.customer_name,
      shop_name: inv.shop_name,
      route_name: inv.route_name,
      rep_name: inv.salesperson_name || '',
      rep_code: inv.salesperson_id ? `SP-${String(inv.salesperson_id).padStart(3, '0')}` : '',
      payment_type: inv.payment_type,
      status: inv.status,
      subtotal: inv.subtotal,
      vat_amount: inv.vat_amount,
      vat_rate: inv.vat_rate,
      total_amount: inv.total_amount,
      amount_paid: inv.amount_paid,
      balance_due: inv.balance_due,
      lines: inv.lines,
      custom_message: inv.custom_message || '',
      credit_bills: creditBills,
      is_reprint: req.query.reprint === 'true' || req.query.reprint === '1',
    };
    const html = await renderInvoiceHtml(payload);
    const pdf = await htmlToPdfBuffer(html);
    await pool.query(
      `UPDATE customer_invoices SET print_count = print_count + 1, updated_at = NOW() WHERE id = $1`,
      [id]
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${inv.invoice_number}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
}

async function emailInvoice(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const inv = await assertInvoiceReadable(req, id);

    const { rows: custRows } = await pool.query(
      `SELECT name, email FROM customers WHERE id = $1`,
      [inv.customer_id]
    );
    const customer = custRows[0];
    if (!customer?.email) {
      return res.status(422).json({
        success: false,
        message: 'Customer does not have an email address on file.',
      });
    }

    const html = await renderInvoiceHtml({
      invoice_number: inv.invoice_number,
      invoice_date: inv.invoice_date,
      due_date: inv.due_date,
      customer_name: inv.customer_name,
      shop_name: inv.shop_name,
      payment_type: inv.payment_type,
      status: inv.status,
      subtotal: inv.subtotal,
      vat_amount: inv.vat_amount,
      vat_rate: inv.vat_rate,
      total_amount: inv.total_amount,
      amount_paid: inv.amount_paid,
      balance_due: inv.balance_due,
      lines: inv.lines,
      custom_message: inv.custom_message || '',
    });
    const pdfBuffer = await htmlToPdfBuffer(html);

    await sendInvoiceEmail({
      toEmail: customer.email,
      toName: customer.name,
      invoiceNumber: inv.invoice_number,
      pdfBuffer,
    });

    await pool.query(
      `UPDATE customer_invoices SET print_count = print_count + 1, updated_at = NOW() WHERE id = $1`,
      [id]
    );

    return res.json({ success: true, message: `Invoice ${inv.invoice_number} emailed to ${customer.email}` });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
}

async function collectPayment(req, res, next) {
  const invoiceId = parseInt(req.params.id, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await collectInvoicePaymentTx({
      client,
      user: req.user,
      body: { ...req.body, invoiceId },
    });
    await client.query('COMMIT');
    return res.json({ success: true, ...result });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

function r2(x) {
  return Math.round(Number(x) * 100) / 100;
}

/** Admin: record an old / historical invoice (no line items, no stock). */
async function createRemarkInvoice(req, res, next) {
  try {
    const shopId = parseInt(req.body.shopId, 10);
    const invoiceNumber = String(req.body.invoiceNumber || '').trim();
    const invoiceDate = req.body.invoiceDate;
    const dueDate = req.body.dueDate || invoiceDate;
    const totalAmount = r2(req.body.totalAmount);
    const amountPaid = req.body.amountPaid != null ? r2(req.body.amountPaid) : 0;
    const remark = String(req.body.remark || '').trim();

    if (!Number.isFinite(shopId)) {
      return res.status(400).json({ success: false, message: 'Shop is required' });
    }
    if (!invoiceNumber) {
      return res.status(400).json({ success: false, message: 'Invoice number is required' });
    }
    if (!invoiceDate) {
      return res.status(400).json({ success: false, message: 'Invoice date is required' });
    }
    if (!Number.isFinite(totalAmount) || totalAmount < 0) {
      return res.status(400).json({ success: false, message: 'Total amount must be zero or greater' });
    }
    if (amountPaid < 0 || amountPaid > totalAmount + 0.01) {
      return res.status(400).json({ success: false, message: 'Amount paid cannot exceed total' });
    }

    const balanceDue = r2(Math.max(0, totalAmount - amountPaid));
    let status = req.body.status;
    if (!status) {
      if (balanceDue <= 0) status = 'paid';
      else if (amountPaid > 0) status = 'partial';
      else status = 'open';
    }
    const paymentType = balanceDue <= 0 ? 'cash' : amountPaid > 0 ? 'partial' : 'credit';

    const { rows: shopRows } = await pool.query(
      `SELECT s.id, s.customer_id, c.name AS customer_name, s.name AS shop_name
         FROM shops s
         JOIN customers c ON c.id = s.customer_id
        WHERE s.id = $1 AND s.is_active = TRUE`,
      [shopId]
    );
    if (!shopRows.length) {
      return res.status(404).json({ success: false, message: 'Shop not found' });
    }
    const shop = shopRows[0];

    const customMessage = remark
      ? `Remark invoice: ${remark}`
      : 'Remark invoice (manual entry)';

    const { rows } = await pool.query(
      `INSERT INTO customer_invoices (
         customer_id, shop_id, invoice_number, balance_due, due_date, status,
         payment_type, invoice_date, subtotal, vat_amount, total_amount, amount_paid, vat_rate,
         created_by_user_id, is_remark_invoice, custom_message
       ) VALUES ($1, $2, $3, $4, $5::date, $6, $7, $8::date, $9, 0, $9, $10, 0, $11, TRUE, $12)
       RETURNING id, invoice_number, customer_id, shop_id, balance_due, due_date, status,
         invoice_date, total_amount, amount_paid, is_remark_invoice, custom_message, created_at`,
      [
        shop.customer_id,
        shopId,
        invoiceNumber,
        balanceDue,
        dueDate,
        status,
        paymentType,
        invoiceDate,
        totalAmount,
        amountPaid,
        req.user.id,
        customMessage,
      ]
    );

    const inv = rows[0];
    return res.status(201).json({
      success: true,
      message: 'Remark invoice recorded',
      invoice: {
        ...inv,
        customer_name: shop.customer_name,
        shop_name: shop.shop_name,
      },
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: 'Invoice number already exists' });
    }
    next(err);
  }
}

async function getShopTopProducts(req, res, next) {
  try {
    const shopId = parseInt(req.query.shopId, 10);
    if (!shopId) return res.status(400).json({ success: false, message: 'shopId required' });
    const { rows } = await pool.query(`
      SELECT
        p.id          AS product_id,
        p.name        AS product_name,
        COUNT(DISTINCT ili.invoice_id)::int  AS order_count,
        SUM(ili.quantity)::numeric           AS total_qty,
        SUM(ili.line_total)::numeric         AS total_value
      FROM invoice_line_items ili
      JOIN customer_invoices ci ON ci.id = ili.invoice_id
      JOIN products p ON p.id = ili.product_id
      WHERE ci.shop_id = $1 AND ci.status != 'cancelled'
      GROUP BY p.id, p.name
      ORDER BY total_value DESC
      LIMIT 20
    `, [shopId]);
    return res.json({ success: true, products: rows });
  } catch (err) { next(err); }
}

module.exports = {
  listInvoices,
  createRemarkInvoice,
  getInvoice,
  patchInvoice,
  cancelInvoice,
  getInvoicePdf,
  emailInvoice,
  collectPayment,
  getShopTopProducts,
};
