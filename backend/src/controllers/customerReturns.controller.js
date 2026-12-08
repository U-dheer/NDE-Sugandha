const pool = require('../config/db');
const {
  assertInvoiceReadableForReturn,
  getEligibleAllocations,
  searchInvoicesForReturn,
  createReturnTx,
  approveReturnTx,
  rejectReturnTx,
  loadReturnBundle,
  invoiceAccessWhere,
  getSalespersonIdByUserId,
} = require('../services/customerReturn.service');

async function assertReturnReadable(req, returnId, client = pool) {
  const bundle = await loadReturnBundle(returnId, client);
  if (!bundle) {
    const err = new Error('Return not found');
    err.statusCode = 404;
    throw err;
  }
  if (req.user.role === 'admin' || req.user.role === 'super_admin' || req.user.role === 'accountant') {
    return bundle;
  }
  const spId = await getSalespersonIdByUserId(req.user.id, client);
  if (!spId || Number(bundle.salesperson_id) !== Number(spId)) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }
  return bundle;
}

async function searchInvoice(req, res, next) {
  try {
    const q = (req.query.q || '').trim();
    if (!q) return res.status(400).json({ success: false, message: 'Query required' });
    const invoices = await searchInvoicesForReturn(req.user.id, req.user.role, q);
    return res.json({ success: true, invoices });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    next(err);
  }
}

async function getEligible(req, res, next) {
  try {
    const invoiceId = parseInt(req.params.invoiceId, 10);
    const inv = await assertInvoiceReadableForReturn({
      userId: req.user.id,
      role: req.user.role,
      invoiceId,
    });
    const allocations = await getEligibleAllocations(invoiceId);
    if (!allocations.length) {
      return res.status(400).json({
        success: false,
        message:
          'This invoice has no FIFO batch allocations. Returns are only supported for invoices created after batch allocation tracking was enabled.',
        allocations: [],
      });
    }
    return res.json({
      success: true,
      invoice: {
        id: inv.id,
        invoice_number: inv.invoice_number,
        shop_name: inv.shop_name,
        customer_name: inv.customer_name,
        created_at: inv.created_at,
        total_amount: inv.total_amount,
        balance_due: inv.balance_due,
        status: inv.status,
      },
      allocations,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
}

async function listReturns(req, res, next) {
  try {
    const spId = await getSalespersonIdByUserId(req.user.id);
    const acc = invoiceAccessWhere(req.user.role, spId);
    const params = [];
    let sql = `
      SELECT cr.id, cr.customer_id, cr.shop_id, cr.invoice_id, cr.salesperson_id, cr.status,
             cr.return_type, cr.created_at, cr.reviewed_at,
             c.name AS customer_name, sh.name AS shop_name, inv.invoice_number
      FROM customer_returns cr
      JOIN customers c ON c.id = cr.customer_id
      LEFT JOIN shops sh ON sh.id = cr.shop_id
      JOIN customer_invoices inv ON inv.id = cr.invoice_id
      WHERE TRUE`;
    if (req.user.role !== 'admin' && req.user.role !== 'super_admin' && req.user.role !== 'accountant') {
      if (!spId) {
        return res.json({ success: true, returns: [] });
      }
      params.push(spId);
      sql += ` AND cr.salesperson_id = $${params.length}`;
    } else if (req.query.salespersonId != null) {
      const sid = parseInt(String(req.query.salespersonId), 10);
      if (Number.isFinite(sid)) {
        params.push(sid);
        sql += ` AND cr.salesperson_id = $${params.length}`;
      }
    }
    if (req.query.status) {
      params.push(req.query.status);
      sql += ` AND cr.status = $${params.length}`;
    }
    sql += ` ORDER BY cr.created_at DESC LIMIT 500`;
    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, returns: rows });
  } catch (err) {
    next(err);
  }
}

async function getReturn(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const bundle = await assertReturnReadable(req, id);
    return res.json({ success: true, return: bundle });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
}

async function createReturn(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { invoiceId, returnType, replacementProductId, replacementQty, lines } = req.body;
    const result = await createReturnTx({
      client,
      userId: req.user.id,
      role: req.user.role,
      invoiceId: Number(invoiceId),
      returnType,
      replacementProductId,
      replacementQty,
      lines,
    });
    await client.query('COMMIT');
    const bundle = await loadReturnBundle(result.return.id);
    return res.status(201).json({ success: true, return: bundle, totalValue: result.totalValue });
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

async function approveReturn(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    await assertReturnReadable(req, id, client);
    await approveReturnTx({ client, returnId: id, reviewerUserId: req.user.id });
    await client.query('COMMIT');
    const bundle = await loadReturnBundle(id);
    return res.json({ success: true, return: bundle });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.message && err.message.includes('Insufficient stock')) {
      return res.status(400).json({ success: false, message: err.message });
    }
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function rejectReturn(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    await assertReturnReadable(req, id, client);
    await rejectReturnTx({
      client,
      returnId: id,
      reviewerUserId: req.user.id,
      rejectionReason: req.body.rejectionReason,
    });
    await client.query('COMMIT');
    const bundle = await loadReturnBundle(id);
    return res.json({ success: true, return: bundle });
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

async function deleteReturn(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    await assertReturnReadable(req, id, client);
    const { rows } = await client.query(
      `DELETE FROM customer_returns
       WHERE id = $1 AND status = 'pending'
       RETURNING id`,
      [id]
    );
    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only pending returns can be deleted' });
    }
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Return deleted' });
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

async function listCreditNotes(req, res, next) {
  try {
    const params = [];
    let whereSql = '';
    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      const spId = await getSalespersonIdByUserId(req.user.id);
      if (!spId) {
        return res.json({ success: true, creditNotes: [] });
      }
      params.push(spId);
      // Reps see only return-linked credit notes for their salesperson
      whereSql = 'WHERE cr.salesperson_id = $1';
    }
    const { rows } = await pool.query(
      `SELECT cn.id, cn.document_number, cn.total_amount, cn.status, cn.created_at, cn.print_count,
              cn.reason, cn.notes,
              cn.original_invoice_id AS invoice_id,
              (cn.return_id IS NULL AND cn.rep_pos_return_id IS NULL) AS is_manual,
              c.name AS customer_name,
              ci.invoice_number AS original_invoice_number,
              su.full_name AS salesperson_name,
              cr.return_type,
              mc.username AS created_by_name,
              ua.username AS approved_by_name,
              cn.approved_at
       FROM credit_notes cn
       LEFT JOIN customer_returns cr ON cr.id = cn.return_id
       JOIN customers c ON c.id = cn.customer_id
       LEFT JOIN customer_invoices ci ON ci.id = cn.original_invoice_id
       LEFT JOIN salespersons s2 ON s2.id = cr.salesperson_id
       LEFT JOIN users su ON su.id = s2.user_id
       LEFT JOIN users mc ON mc.id = cn.created_by
       LEFT JOIN users ua ON ua.id = cn.approved_by
       ${whereSql}
       ORDER BY cn.created_at DESC`,
      params
    );
    return res.json({ success: true, creditNotes: rows });
  } catch (err) { next(err); }
}

async function createManualCreditNote(req, res, next) {
  const client = await pool.connect();
  try {
    const { customerId, invoiceId, amount, reason, notes } = req.body;
    await client.query('BEGIN');
    const year = new Date().getFullYear();
    const { rows: seqRows } = await client.query(
      `INSERT INTO credit_note_sequences (year, last_number) VALUES ($1, 1)
       ON CONFLICT (year) DO UPDATE SET last_number = credit_note_sequences.last_number + 1
       RETURNING last_number`,
      [year]
    );
    const n = seqRows[0].last_number;
    const docNum = `CN-${year}-${String(n).padStart(5, '0')}`;
    const { rows } = await client.query(
      `INSERT INTO credit_notes
         (document_number, customer_id, original_invoice_id, total_amount, status, reason, notes, created_by)
       VALUES ($1, $2, $3, $4, 'draft', $5, $6, $7)
       RETURNING id, document_number, total_amount, status, created_at`,
      [docNum, customerId, invoiceId || null, amount, reason, notes || null, req.user.id]
    );
    await client.query('COMMIT');
    return res.status(201).json({ success: true, creditNote: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

async function approveManualCreditNote(req, res, next) {
  const client = await pool.connect();
  try {
    const id = parseInt(req.params.id, 10);
    await client.query('BEGIN');
    const { rows: cnRows } = await client.query(
      `SELECT * FROM credit_notes
       WHERE id = $1 AND return_id IS NULL AND rep_pos_return_id IS NULL
       FOR UPDATE`,
      [id]
    );
    if (!cnRows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Manual credit note not found' });
    }
    const cn = cnRows[0];
    if (cn.status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft credit notes can be approved' });
    }
    if (cn.original_invoice_id) {
      // Apply credit to the linked invoice
      await client.query(
        `UPDATE customer_invoices
         SET amount_paid  = amount_paid + $1,
             balance_due  = GREATEST(0, balance_due - $1),
             status = CASE
               WHEN GREATEST(0, balance_due - $1) <= 0.005 THEN 'paid'
               WHEN amount_paid + $1 > 0 THEN 'partial'
               ELSE status END,
             updated_at = NOW()
         WHERE id = $2`,
        [cn.total_amount, cn.original_invoice_id]
      );
      // Record the credit note settlement so it appears in invoice Paid Details
      await client.query(
        `INSERT INTO invoice_settlements
           (invoice_id, amount, payment_method, document_no, settled_date, created_by)
         VALUES ($1, $2, 'credit', $3, CURRENT_DATE, $4)`,
        [cn.original_invoice_id, cn.total_amount, cn.document_number, req.user.id]
      );
    } else {
      // No invoice — add to customer advance balance
      await client.query(
        `UPDATE customers SET advance_balance = advance_balance + $1 WHERE id = $2`,
        [cn.total_amount, cn.customer_id]
      );
    }
    await client.query(
      `UPDATE credit_notes
       SET status = 'issued', approved_by = $2, approved_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [id, req.user.id]
    );
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Credit note approved' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

async function cancelManualCreditNote(req, res, next) {
  const client = await pool.connect();
  try {
    const id = parseInt(req.params.id, 10);
    await client.query('BEGIN');
    const { rows: cnRows } = await client.query(
      `SELECT * FROM credit_notes
       WHERE id = $1 AND return_id IS NULL AND rep_pos_return_id IS NULL
       FOR UPDATE`,
      [id]
    );
    if (!cnRows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Manual credit note not found' });
    }
    const cn = cnRows[0];
    if (cn.status === 'cancelled') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Already cancelled' });
    }
    if (cn.status === 'issued') {
      // Reverse the applied credit
      if (cn.original_invoice_id) {
        const { rows: invRows } = await client.query(
          `SELECT id, balance_due, amount_paid, total_amount FROM customer_invoices WHERE id = $1 FOR UPDATE`,
          [cn.original_invoice_id]
        );
        if (invRows.length) {
          const inv = invRows[0];
          const newPaid    = Math.max(0, Number(inv.amount_paid) - Number(cn.total_amount));
          const newBalance = Math.min(Number(inv.total_amount), Number(inv.balance_due) + Number(cn.total_amount));
          const newStatus  = newBalance <= 0.005 ? 'paid'
                           : newPaid > 0 ? 'partial' : 'open';
          await client.query(
            `UPDATE customer_invoices
             SET amount_paid = $1, balance_due = $2, status = $3, updated_at = NOW()
             WHERE id = $4`,
            [newPaid, newBalance, newStatus, cn.original_invoice_id]
          );
          // Remove the settlement record created on approval
          await client.query(
            `DELETE FROM invoice_settlements
             WHERE invoice_id = $1 AND document_no = $2 AND payment_method = 'credit'`,
            [cn.original_invoice_id, cn.document_number]
          );
        }
      } else {
        await client.query(
          `UPDATE customers SET advance_balance = GREATEST(0, advance_balance - $1) WHERE id = $2`,
          [cn.total_amount, cn.customer_id]
        );
      }
    }
    await client.query(
      `UPDATE credit_notes SET status = 'cancelled', updated_at = NOW() WHERE id = $1`, [id]
    );
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Credit note cancelled' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

async function getCreditNote(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);

    const { rows: cnRows } = await pool.query(
      `SELECT cn.id, cn.document_number, cn.total_amount, cn.status, cn.created_at, cn.print_count,
              cn.reason, cn.notes,
              cn.original_invoice_id AS invoice_id,
              (cn.return_id IS NULL AND cn.rep_pos_return_id IS NULL) AS is_manual,
              c.name AS customer_name,
              ci.invoice_number AS original_invoice_number,
              su.full_name AS salesperson_name,
              cr.return_type,
              mc.username AS created_by_name,
              ua.username AS approved_by_name,
              cn.approved_at
       FROM credit_notes cn
       LEFT JOIN customer_returns cr ON cr.id = cn.return_id
       JOIN customers c ON c.id = cn.customer_id
       LEFT JOIN customer_invoices ci ON ci.id = cn.original_invoice_id
       LEFT JOIN salespersons s2 ON s2.id = cr.salesperson_id
       LEFT JOIN users su ON su.id = s2.user_id
       LEFT JOIN users mc ON mc.id = cn.created_by
       LEFT JOIN users ua ON ua.id = cn.approved_by
       WHERE cn.id = $1`,
      [id]
    );
    if (!cnRows.length) return res.status(404).json({ success: false, message: 'Credit note not found' });

    const { rows: settlements } = await pool.query(
      `SELECT cns.target_invoice_id AS invoice_id,
              ci.invoice_number,
              ci.total_amount AS invoice_total,
              cns.amount_applied
       FROM credit_note_settlements cns
       JOIN customer_invoices ci ON ci.id = cns.target_invoice_id
       WHERE cns.credit_note_id = $1
       ORDER BY cns.id ASC`,
      [id]
    );

    return res.json({ success: true, creditNote: cnRows[0], settlements });
  } catch (err) { next(err); }
}

module.exports = {
  searchInvoice,
  getEligible,
  listReturns,
  getReturn,
  createReturn,
  approveReturn,
  rejectReturn,
  deleteReturn,
  assertReturnReadable,
  listCreditNotes,
  getCreditNote,
  createManualCreditNote,
  approveManualCreditNote,
  cancelManualCreditNote,
};
