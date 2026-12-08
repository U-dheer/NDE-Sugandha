const pool = require('../config/db');

async function listPdcs(req, res, next) {
  try {
    const customerId = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT p.id, p.customer_id, p.cheque_number, p.bank, p.face_amount, p.cheque_date, p.status,
              p.created_by, p.created_at, p.updated_at
       FROM post_dated_cheques p
       WHERE p.customer_id = $1
       ORDER BY p.cheque_date DESC, p.id DESC`,
      [customerId]
    );
    return res.json({ success: true, pdcs: rows });
  } catch (err) {
    next(err);
  }
}

async function createPdc(req, res, next) {
  try {
    const customerId = parseInt(req.params.id, 10);
    const { chequeNumber, bank, faceAmount, chequeDate } = req.body;

    const { rows: cust } = await pool.query(`SELECT id FROM customers WHERE id = $1`, [customerId]);
    if (cust.length === 0) {
      return res.status(404).json({ success: false, message: 'Customer not found' });
    }

    const { rows } = await pool.query(
      `INSERT INTO post_dated_cheques
        (customer_id, cheque_number, bank, face_amount, cheque_date, status, created_by)
       VALUES ($1, $2, $3, $4, $5::date, 'pending', $6)
       RETURNING id, customer_id, cheque_number, bank, face_amount, cheque_date, status,
                 created_by, created_at, updated_at`,
      [customerId, chequeNumber.trim(), bank.trim(), faceAmount, chequeDate, req.user.id]
    );
    return res.status(201).json({ success: true, message: 'PDC recorded', pdc: rows[0] });
  } catch (err) {
    next(err);
  }
}

async function updatePdc(req, res, next) {
  try {
    const customerId = parseInt(req.params.id, 10);
    const pdcId = parseInt(req.params.pdcId, 10);
    const { status } = req.body;

    const { rows } = await pool.query(
      `UPDATE post_dated_cheques
       SET status = $3,
           updated_at = NOW()
       WHERE id = $1 AND customer_id = $2
       RETURNING id, customer_id, cheque_number, bank, face_amount, cheque_date, status, created_at, updated_at`,
      [pdcId, customerId, status]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'PDC not found' });
    }
    return res.json({ success: true, message: 'PDC updated', pdc: rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = { listPdcs, createPdc, updatePdc };
