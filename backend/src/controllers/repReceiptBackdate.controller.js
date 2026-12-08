const pool = require('../config/db');

async function listBackdateRequests(req, res, next) {
  try {
    const { status, repId } = req.query;
    const params = [];
    let where = `rr.cancelled_at IS NULL AND rr.backdate_status != 'none'`;
    if (status) { params.push(status); where += ` AND rr.backdate_status = $${params.length}`; }
    if (repId)  { params.push(parseInt(repId, 10)); where += ` AND sp.id = $${params.length}`; }

    const { rows } = await pool.query(
      `SELECT rr.id, rr.receipt_number, rr.receipt_date, rr.backdate_requested_date,
              rr.backdate_status, rr.backdate_approved_at, rr.backdate_rejection_reason,
              rr.cash_amount, rr.cheque_amount, rr.return_amount, rr.total_applied,
              rr.created_at,
              sp.full_name AS rep_name,
              sh.name     AS shop_name,
              u_a.full_name AS approved_by_name
         FROM rep_receipts rr
         JOIN salespersons sp ON sp.id = rr.salesperson_id
         JOIN shops sh ON sh.id = rr.shop_id
         LEFT JOIN users u_a ON u_a.id = rr.backdate_approved_by
        WHERE ${where}
        ORDER BY rr.created_at DESC
        LIMIT 500`,
      params
    );
    return res.json({ success: true, requests: rows });
  } catch (err) { next(err); }
}

async function approveBackdate(req, res, next) {
  const id = parseInt(req.params.id, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `UPDATE rep_receipts
          SET backdate_status = 'approved',
              backdate_approved_by = $1,
              backdate_approved_at = NOW()
        WHERE id = $2 AND backdate_status = 'pending' AND cancelled_at IS NULL
        RETURNING receipt_number`,
      [req.user.id, id]
    );
    if (!rows.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Receipt not found or not pending' });
    }
    await client.query(
      `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
       VALUES ($1,'backdate_approved','rep_receipt',$2,'{}')`,
      [req.user.id, id]
    );
    await client.query('COMMIT');
    return res.json({ success: true, receiptNumber: rows[0].receipt_number });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

async function rejectBackdate(req, res, next) {
  const id = parseInt(req.params.id, 10);
  const reason = String(req.body.reason || '').trim();
  if (!reason) return res.status(400).json({ success: false, message: 'Rejection reason is required' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Rejection reverts receipt_date to the actual creation date (in LK time) so receipt stays usable
    const { rows } = await client.query(
      `UPDATE rep_receipts
          SET backdate_status = 'rejected',
              backdate_rejection_reason = $1,
              receipt_date = (created_at AT TIME ZONE 'Asia/Colombo')::date
        WHERE id = $2 AND backdate_status = 'pending' AND cancelled_at IS NULL
        RETURNING receipt_number`,
      [reason, id]
    );
    if (!rows.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Receipt not found or not pending' });
    }
    await client.query(
      `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
       VALUES ($1,'backdate_rejected','rep_receipt',$2,$3::jsonb)`,
      [req.user.id, id, JSON.stringify({ reason })]
    );
    await client.query('COMMIT');
    return res.json({ success: true, receiptNumber: rows[0].receipt_number });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

module.exports = { listBackdateRequests, approveBackdate, rejectBackdate };
