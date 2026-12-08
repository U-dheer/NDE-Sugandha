const pool = require('../config/db');

function r2(x) {
  return Math.round(Number(x) * 100) / 100;
}

async function getPdcForUpdate(client, pdcId) {
  const { rows } = await client.query(
    `SELECT pdc.*, ci.amount_paid AS inv_amount_paid, ci.balance_due AS inv_balance_due,
            ci.status AS inv_status, ci.total_amount AS inv_total
     FROM post_dated_cheques pdc
     LEFT JOIN customer_invoices ci ON ci.id = pdc.invoice_id
     WHERE pdc.id = $1
     FOR UPDATE OF pdc`,
    [pdcId]
  );
  if (!rows.length) {
    const e = new Error('Cheque not found');
    e.statusCode = 404;
    throw e;
  }
  return rows[0];
}

/**
 * Mark PDC cleared. Payment was already applied at collection time — do not double-count.
 * If linked invoice is fully settled, ensure status is paid.
 */
async function clearPdcTx({ client, pdcId, userId }) {
  const pdc = await getPdcForUpdate(client, pdcId);
  if (pdc.status !== 'pending') {
    const e = new Error(`Cheque is already ${pdc.status}`);
    e.statusCode = 400;
    throw e;
  }

  const { rows: updated } = await client.query(
    `UPDATE post_dated_cheques
     SET status = 'cleared', cleared_at = NOW(), cleared_by = $2, updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [pdcId, userId]
  );

  if (pdc.invoice_id) {
    const { rows: invRows } = await client.query(
      `SELECT id, balance_due, status FROM customer_invoices WHERE id = $1 FOR UPDATE`,
      [pdc.invoice_id]
    );
    if (invRows.length) {
      const inv = invRows[0];
      const bal = r2(Number(inv.balance_due));
      if (bal <= 0.005 && inv.status !== 'paid') {
        await client.query(
          `UPDATE customer_invoices SET status = 'paid', updated_at = NOW() WHERE id = $1`,
          [pdc.invoice_id]
        );
      }
    }
  }

  return updated[0];
}

/**
 * Mark PDC bounced. Reverse cheque amount on linked invoice when invoice_id is set.
 */
async function bouncePdcTx({ client, pdcId, userId }) {
  const pdc = await getPdcForUpdate(client, pdcId);
  if (pdc.status !== 'pending') {
    const e = new Error(`Cheque is already ${pdc.status}`);
    e.statusCode = 400;
    throw e;
  }

  const face = r2(Number(pdc.face_amount));

  if (pdc.invoice_id) {
    const { rows: invRows } = await client.query(
      `SELECT id, amount_paid, balance_due, total_amount, status
       FROM customer_invoices WHERE id = $1 FOR UPDATE`,
      [pdc.invoice_id]
    );
    if (invRows.length) {
      const inv = invRows[0];
      const newPaid = r2(Math.max(0, Number(inv.amount_paid) - face));
      const newBal = r2(Number(inv.balance_due) + face);
      const total = r2(Number(inv.total_amount || 0));
      const cappedBal = total > 0 ? r2(Math.min(newBal, total)) : newBal;
      let newStatus = 'open';
      if (cappedBal <= 0.005) newStatus = 'paid';
      else if (newPaid > 0.005) newStatus = 'partial';

      await client.query(
        `UPDATE customer_invoices
         SET amount_paid = $2, balance_due = $3, status = $4, updated_at = NOW()
         WHERE id = $1`,
        [pdc.invoice_id, newPaid, cappedBal, newStatus]
      );
    }
  }

  const { rows: updated } = await client.query(
    `UPDATE post_dated_cheques
     SET status = 'bounced', bounced_at = NOW(), bounced_by = $2, updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [pdcId, userId]
  );
  return updated[0];
}

async function clearPdcs(ids, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const results = [];
    for (const id of ids) {
      results.push(await clearPdcTx({ client, pdcId: parseInt(id, 10), userId }));
    }
    await client.query('COMMIT');
    return results;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function bouncePdc(pdcId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const row = await bouncePdcTx({ client, pdcId: parseInt(pdcId, 10), userId });
    await client.query('COMMIT');
    return row;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { clearPdcTx, bouncePdcTx, clearPdcs, bouncePdc };
