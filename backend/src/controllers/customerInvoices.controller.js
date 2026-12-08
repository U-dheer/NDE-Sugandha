const pool = require('../config/db');

async function listInvoices(req, res, next) {
  try {
    const customerId = parseInt(req.params.id, 10);
    const { status } = req.query;
    const params = [customerId];
    let where = 'customer_id = $1';
    if (status) {
      params.push(status);
      where += ` AND status = $${params.length}`;
    }
    const { rows } = await pool.query(
      `SELECT id, customer_id, invoice_number, balance_due, due_date, status,
              payment_type, invoice_date, subtotal, vat_amount, total_amount, amount_paid, vat_rate,
              shop_id, sales_reference_id, edit_count, print_count,
              created_at, updated_at
       FROM customer_invoices
       WHERE ${where}
       ORDER BY due_date DESC, id DESC`,
      params
    );
    return res.json({ success: true, invoices: rows });
  } catch (err) {
    next(err);
  }
}

async function createInvoice(req, res, next) {
  try {
    const customerId = parseInt(req.params.id, 10);
    const {
      invoiceNumber,
      balanceDue,
      dueDate,
      status,
      paymentType,
      invoiceDate,
      subtotal,
      vatAmount,
      totalAmount,
      amountPaid,
      vatRate,
    } = req.body;

    const { rows: cust } = await pool.query(`SELECT id FROM customers WHERE id = $1`, [customerId]);
    if (cust.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }

    const st = status || 'open';
    const pay = paymentType || 'credit';
    const invDt = invoiceDate || dueDate;
    const tot = totalAmount != null ? totalAmount : balanceDue;
    const sub = subtotal != null ? subtotal : tot;
    const vat = vatAmount != null ? vatAmount : 0;
    const vr = vatRate != null ? vatRate : 0;
    const paid = amountPaid != null ? amountPaid : st === 'paid' ? tot : 0;

    const { rows } = await pool.query(
      `INSERT INTO customer_invoices (
         customer_id, invoice_number, balance_due, due_date, status,
         payment_type, invoice_date, subtotal, vat_amount, total_amount, amount_paid, vat_rate
       )
       VALUES ($1, $2, $3, $4::date, $5, $6, $7::date, $8, $9, $10, $11, $12)
       RETURNING id, customer_id, invoice_number, balance_due, due_date, status,
         payment_type, invoice_date, subtotal, vat_amount, total_amount, amount_paid, vat_rate,
         created_at, updated_at`,
      [customerId, invoiceNumber.trim(), balanceDue, dueDate, st, pay, invDt, sub, vat, tot, paid, vr]
    );
    return res.status(201).json({ success: true, message: 'Invoice recorded', invoice: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: 'Invoice number already exists' });
    }
    next(err);
  }
}

async function updateInvoice(req, res, next) {
  try {
    const customerId = parseInt(req.params.id, 10);
    const invoiceId = parseInt(req.params.invoiceId, 10);
    const { balanceDue, dueDate, status } = req.body;

    const { rows } = await pool.query(
      `UPDATE customer_invoices
       SET balance_due = COALESCE($3, balance_due),
           due_date = COALESCE($4::date, due_date),
           status = COALESCE($5, status),
           updated_at = NOW()
       WHERE id = $1 AND customer_id = $2
       RETURNING id, customer_id, invoice_number, balance_due, due_date, status, created_at, updated_at`,
      [
        invoiceId,
        customerId,
        balanceDue !== undefined ? balanceDue : null,
        dueDate !== undefined ? dueDate : null,
        status !== undefined ? status : null,
      ]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Invoice not found' });
    }
    return res.json({ success: true, message: 'Invoice updated', invoice: rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = { listInvoices, createInvoice, updateInvoice };
