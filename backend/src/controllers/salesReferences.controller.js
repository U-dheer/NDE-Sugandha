const pool = require('../config/db');
const {
  createDraftSalesReference,
  updateDraftSalesReference,
  submitSalesReferenceTx,
  confirmPreSalesOrderTx,
  getSalespersonIdByUserId,
  getRepQtyAvailableForSubmit,
} = require('../services/invoiceGeneration.service');

async function assertRefReadable(req, refId, client = pool) {
  const { rows } = await client.query(
    `SELECT sr.*, spm.kind AS salesperson_kind
     FROM sales_references sr
     LEFT JOIN salespersons spm ON spm.id = sr.salesperson_id
     WHERE sr.id = $1`,
    [refId]
  );
  if (!rows.length) {
    const err = new Error('Sales reference not found');
    err.statusCode = 404;
    throw err;
  }
  const ref = rows[0];
  if (req.user.role === 'admin' || req.user.role === 'super_admin' || req.user.role === 'accountant') {
    return ref;
  }
  if (req.user.role === 'agent') {
    if (ref.salesperson_kind === 'sales_rep') {
      return ref;
    }
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }
  const spId = await getSalespersonIdByUserId(req.user.id, client);
  if (!spId || Number(ref.salesperson_id) !== Number(spId)) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }
  return ref;
}

async function listSalesReferences(req, res, next) {
  try {
    const spId = await getSalespersonIdByUserId(req.user.id);
    const params = [];
    let where = '1=1';
    if (req.user.role === 'sales_rep') {
      if (!spId) {
        return res.json({ success: true, sales_references: [] });
      }
      params.push(spId);
      where = `sr.salesperson_id = $${params.length}`;
    } else if (req.user.role === 'agent') {
      where = `spm.kind = 'sales_rep'`;
    }
    const status = req.query.status;
    if (status) {
      params.push(status);
      where += ` AND sr.status = $${params.length}`;
    }
    const spFilter = req.query.salespersonId;
    if (spFilter != null && (req.user.role === 'admin' || req.user.role === 'super_admin' || req.user.role === 'accountant' || req.user.role === 'warehouse')) {
      const sid = parseInt(String(spFilter), 10);
      if (Number.isFinite(sid)) {
        params.push(sid);
        where += ` AND sr.salesperson_id = $${params.length}`;
      }
    }
    const shopFilter = req.query.shopId;
    if (shopFilter != null && String(shopFilter).trim() !== '') {
      const sid = parseInt(String(shopFilter), 10);
      if (Number.isFinite(sid)) {
        params.push(sid);
        where += ` AND sr.shop_id = $${params.length}`;
      }
    }
    const routeFilter = req.query.routeId;
    if (routeFilter != null && (req.user.role === 'admin' || req.user.role === 'super_admin' || req.user.role === 'accountant' || req.user.role === 'warehouse')) {
      const rid = parseInt(String(routeFilter), 10);
      if (Number.isFinite(rid)) {
        params.push(rid);
        where += ` AND sh.route_id = $${params.length}`;
      }
    }
    const { rows } = await pool.query(
      `SELECT sr.*, sh.name AS shop_name, sh.route_id,
              rt.name AS route_name,
              ('PR-' || to_char(sr.created_at AT TIME ZONE 'UTC', 'YYYY') || '-' || lpad(sr.id::text, 5, '0')) AS preorder_number,
              COALESCE(u.full_name, u.username) AS rep_name,
              (SELECT COUNT(*)::int FROM sales_reference_items sri WHERE sri.sales_reference_id = sr.id) AS line_count,
              (SELECT COALESCE(SUM(sri.quantity * sri.unit_price), 0)::numeric
                 FROM sales_reference_items sri WHERE sri.sales_reference_id = sr.id) AS total_amount,
              (SELECT COALESCE(array_agg(DISTINCT cat ORDER BY cat), ARRAY[]::text[])
                 FROM (
                   SELECT NULLIF(TRIM(p.category), '') AS cat
                     FROM sales_reference_items sri
                     JOIN products p ON p.id = sri.product_id
                    WHERE sri.sales_reference_id = sr.id
                 ) cats WHERE cat IS NOT NULL) AS product_categories
       FROM sales_references sr
       JOIN shops sh ON sh.id = sr.shop_id
       LEFT JOIN sales_routes rt ON rt.id = sh.route_id
       LEFT JOIN salespersons spm ON spm.id = sr.salesperson_id
       LEFT JOIN users u ON u.id = spm.user_id
       WHERE ${where}
       ORDER BY sr.created_at DESC
       LIMIT 200`,
      params
    );
    return res.json({ success: true, sales_references: rows });
  } catch (err) {
    next(err);
  }
}

async function getSalesReference(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const ref = await assertRefReadable(req, id);
    if (ref.created_at && ref.id) {
      const y = new Date(ref.created_at).getFullYear();
      ref.preorder_number = `PR-${y}-${String(ref.id).padStart(5, '0')}`;
    }
    const { rows: items } = await pool.query(
      `SELECT sri.*, p.name AS product_name, p.sku, p.category AS category_name,
              COALESCE(p.case_size, 1)::int AS pack_case_size
       FROM sales_reference_items sri
       JOIN products p ON p.id = sri.product_id
       WHERE sri.sales_reference_id = $1
       ORDER BY sri.id`,
      [id]
    );
    const { rows: invRows } = await pool.query(
      `SELECT id, invoice_number, status, total_amount FROM customer_invoices WHERE sales_reference_id = $1`,
      [id]
    );
    return res.json({
      success: true,
      sales_reference: ref,
      items,
      invoice: invRows[0] || null,
    });
  } catch (err) {
    next(err);
  }
}

async function getPreOrderAvailability(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const ref = await assertRefReadable(req, id);
    if (ref.status !== 'open') {
      return res.status(400).json({
        success: false,
        message: 'Stock availability is only calculated for open (confirmed) pre-sales orders',
      });
    }
    const { rows: items } = await pool.query(
      `SELECT sri.product_id, sri.quantity AS preorder_qty, sri.unit_price, sri.extra_discount_percent,
              p.name AS product_name, p.sku
       FROM sales_reference_items sri
       JOIN products p ON p.id = sri.product_id
       WHERE sri.sales_reference_id = $1
       ORDER BY sri.id`,
      [id]
    );
    let linesWithVanStock = 0;
    let linesNoVanStock = 0;
    const lines = [];
    for (const row of items) {
      const preorderQty = parseFloat(row.preorder_qty);
      const repAvail = await getRepQtyAvailableForSubmit(pool, ref.salesperson_id, row.product_id);
      const invoiceQty = Math.min(preorderQty, repAvail);
      if (repAvail <= 0) linesNoVanStock += 1;
      else linesWithVanStock += 1;
      lines.push({
        product_id: row.product_id,
        product_name: row.product_name,
        sku: row.sku,
        preorder_qty: preorderQty,
        rep_stock: repAvail,
        suggested_invoice_qty: invoiceQty,
        not_in_stock_qty: round2(Math.max(0, preorderQty - repAvail)),
      });
    }
    return res.json({
      success: true,
      summary: {
        line_count: items.length,
        lines_with_rep_stock: linesWithVanStock,
        lines_no_rep_stock: linesNoVanStock,
      },
      lines,
    });
  } catch (err) {
    next(err);
  }
}

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

async function createSalesReference(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ref = await createDraftSalesReference({
      client,
      userId: req.user.id,
      role: req.user.role,
      shopId: req.body.shopId,
      visitDate: req.body.visitDate,
      nextVisitDate: req.body.nextVisitDate,
      notes: req.body.notes,
      items: req.body.items || [],
      salespersonId: req.body.salespersonId,
    });
    await client.query('COMMIT');
    return res.status(201).json({ success: true, sales_reference: ref });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message,
        details: err.details,
      });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function patchSalesReference(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    await assertRefReadable(req, id, client);
    const ref = await updateDraftSalesReference({
      client,
      userId: req.user.id,
      role: req.user.role,
      salesReferenceId: id,
      shopId: req.body.shopId,
      visitDate: req.body.visitDate,
      nextVisitDate: req.body.nextVisitDate,
      notes: Object.prototype.hasOwnProperty.call(req.body, 'notes') ? req.body.notes : undefined,
      items: req.body.items,
      salespersonId: req.body.salespersonId,
    });
    await client.query('COMMIT');
    return res.json({ success: true, sales_reference: ref });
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

async function confirmSalesReference(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    await assertRefReadable(req, id, client);
    const out = await confirmPreSalesOrderTx({
      client,
      userId: req.user.id,
      role: req.user.role,
      salesReferenceId: id,
      deliveryDate: req.body.deliveryDate,
    });
    await client.query('COMMIT');
    return res.json({ success: true, ...out });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message,
        details: err.details,
      });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function submitSalesReference(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    await assertRefReadable(req, id, client);
    const result = await submitSalesReferenceTx({
      client,
      userId: req.user.id,
      role: req.user.role,
      salesReferenceId: id,
      paymentType: req.body.paymentType,
      amountPaid: req.body.amountPaid,
      dueDate: req.body.dueDate,
      lineOverrides: req.body.lineOverrides,
      customMessage: req.body.customMessage || null,
      billingStore: req.body.billingStore, // 'van' | 'pre' override; else rep default
    });
    await client.query('COMMIT');
    return res.json({
      success: true,
      message: 'Invoice generated',
      invoice_id: result.invoiceId,
      invoice_number: result.invoiceNumber,
      total_amount: result.totalAmount,
      balance_due: result.balanceDue,
      status: result.status,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message,
        details: err.details,
      });
    }
    next(err);
  } finally {
    client.release();
  }
}

const REP_CANCEL_WINDOW_H = 24; // reps may only cancel within 24 h of creation

async function cancelSalesReference(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    const ref = await assertRefReadable(req, id, client);

    if (req.user.role === 'agent') {
      await client.query('ROLLBACK');
      return res.status(403).json({
        success: false,
        message: 'Agents cannot cancel pre-orders — contact the sales rep',
      });
    }

    if (ref.status === 'submitted') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Invoiced pre-sales order cannot be cancelled' });
    }
    if (ref.status === 'cancelled') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Sales reference already cancelled' });
    }

    const { rows: inv } = await client.query(
      `SELECT id FROM customer_invoices WHERE sales_reference_id = $1 LIMIT 1`,
      [id]
    );
    if (inv.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Cannot cancel a pre-sales order that already has an invoice' });
    }

    const isAdmin = req.user.role === 'admin' || req.user.role === 'super_admin' || req.user.role === 'accountant';

    // Reps can only cancel within the time window
    if (!isAdmin) {
      const ageHours = (Date.now() - new Date(ref.created_at).getTime()) / 3600000;
      if (ageHours > REP_CANCEL_WINDOW_H) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          success: false,
          message: `Pre-orders older than ${REP_CANCEL_WINDOW_H} hours can only be cancelled by office staff`,
        });
      }
    }

    // Require a reason (confirmed pre-orders always; drafts only for admin)
    const cancellationReason = (req.body?.cancellationReason || req.body?.reason || '').trim();
    if (ref.status === 'open' && cancellationReason.length < 10) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        message: 'Cancellation reason is required (minimum 10 characters)',
      });
    }

    const creditReleased = parseFloat(ref.credit_reserved_amount) || 0;

    // Cancel and release credit hold
    await client.query(
      `UPDATE sales_references
       SET status = 'cancelled',
           credit_reserved_amount = 0,
           cancellation_reason = $2,
           updated_at = NOW()
       WHERE id = $1`,
      [id, cancellationReason || null]
    );

    // Get shop name for the log
    const { rows: shopRows } = await client.query(
      `SELECT sh.name AS shop_name FROM shops sh WHERE sh.id = $1`,
      [ref.shop_id]
    );

    // Log every cancellation
    await client.query(
      `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
       VALUES ($1, 'preorder_cancelled', 'sales_reference', $2, $3)`,
      [req.user.id, id, JSON.stringify({
        reason:         cancellationReason || null,
        shop_name:      shopRows[0]?.shop_name || null,
        prior_status:   ref.status,
        credit_released: creditReleased,
        cancelled_by_role: req.user.role,
      })]
    );

    await client.query('COMMIT');
    return res.json({
      success: true,
      message: 'Pre-sales order cancelled',
      credit_released: creditReleased,
    });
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

module.exports = {
  listSalesReferences,
  getSalesReference,
  getPreOrderAvailability,
  createSalesReference,
  patchSalesReference,
  confirmSalesReference,
  submitSalesReference,
  cancelSalesReference,
};
