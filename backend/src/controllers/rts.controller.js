const pool = require('../config/db');

async function listRts(req, res, next) {
  try {
    const { status } = req.query;
    const params = [];
    const where = [];

    if (status) {
      params.push(status);
      where.push(`rts.status = $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT rts.id, rts.rts_number, rts.status, rts.reason, rts.created_at,
              rts.supplier_id, s.name AS supplier_name, rts.grn_id, g.grn_number,
              COUNT(ri.id)::int AS item_count,
              SUM(ri.quantity) AS total_qty
       FROM return_to_supplier rts
       JOIN suppliers s ON s.id = rts.supplier_id
       JOIN grn g ON g.id = rts.grn_id
       LEFT JOIN return_to_supplier_items ri ON ri.rts_id = rts.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       GROUP BY rts.id, s.name, g.grn_number
       ORDER BY rts.created_at DESC`,
      params
    );

    return res.json({ success: true, returnsToSupplier: rows });
  } catch (err) {
    next(err);
  }
}

async function getRts(req, res, next) {
  try {
    const headerRes = await pool.query(
      `SELECT rts.*, s.name AS supplier_name, g.grn_number
       FROM return_to_supplier rts
       JOIN suppliers s ON s.id = rts.supplier_id
       JOIN grn g ON g.id = rts.grn_id
       WHERE rts.id = $1`,
      [req.params.id]
    );
    if (headerRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'RTS document not found' });
    }

    const itemsRes = await pool.query(
      `SELECT ri.id, ri.stock_batch_id, ri.quantity, ri.return_reason,
              sb.product_id, p.name AS product_name, sb.batch_no, sb.qty_available
       FROM return_to_supplier_items ri
       JOIN stock_batches sb ON sb.id = ri.stock_batch_id
       JOIN products p ON p.id = sb.product_id
       WHERE ri.rts_id = $1
       ORDER BY ri.id ASC`,
      [req.params.id]
    );

    return res.json({ success: true, rts: headerRes.rows[0], items: itemsRes.rows });
  } catch (err) {
    next(err);
  }
}

async function createRts(req, res, next) {
  const client = await pool.connect();
  try {
    const { supplierId, grnId, reason, items } = req.body;
    await client.query('BEGIN');

    const grnRes = await client.query(
      `SELECT g.id, g.status, po.supplier_id
       FROM grn g
       JOIN purchase_orders po ON po.id = g.po_id
       WHERE g.id = $1`,
      [grnId]
    );

    if (grnRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'GRN not found' });
    }
    if (grnRes.rows[0].status !== 'approved') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'RTS can only be created against an approved GRN' });
    }
    if (Number(grnRes.rows[0].supplier_id) !== Number(supplierId)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Supplier does not match GRN supplier' });
    }

    const rtsNumber = `RTS-${Date.now()}`;
    const rtsRes = await client.query(
      `INSERT INTO return_to_supplier (rts_number, supplier_id, grn_id, status, reason, created_by)
       VALUES ($1, $2, $3, 'draft', $4, $5)
       RETURNING id, rts_number, supplier_id, grn_id, status, reason, created_at`,
      [rtsNumber, supplierId, grnId, reason.trim(), req.user.id]
    );

    for (const item of items) {
      const batchRes = await client.query(
        `SELECT id, qty_available
         FROM stock_batches
         WHERE id = $1 AND store_type = 'raw_material'
         FOR UPDATE`,
        [item.stockBatchId]
      );
      if (batchRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Invalid stock batch selected' });
      }
      if (Number(item.quantity) > Number(batchRes.rows[0].qty_available)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Return quantity exceeds available stock' });
      }

      await client.query(
        `INSERT INTO return_to_supplier_items (rts_id, stock_batch_id, quantity, return_reason)
         VALUES ($1, $2, $3, $4)`,
        [rtsRes.rows[0].id, item.stockBatchId, item.quantity, item.returnReason.trim()]
      );
    }

    await client.query('COMMIT');
    return res.status(201).json({ success: true, message: 'RTS draft created', rts: rtsRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function approveRts(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const rtsRes = await client.query(
      `SELECT id, status
       FROM return_to_supplier
       WHERE id = $1
       FOR UPDATE`,
      [req.params.id]
    );

    if (rtsRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'RTS not found' });
    }
    if (rtsRes.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft RTS can be approved' });
    }

    const itemsRes = await client.query(
      `SELECT stock_batch_id, quantity
       FROM return_to_supplier_items
       WHERE rts_id = $1`,
      [req.params.id]
    );

    for (const item of itemsRes.rows) {
      const batchRes = await client.query(
        `SELECT qty_available
         FROM stock_batches
         WHERE id = $1
         FOR UPDATE`,
        [item.stock_batch_id]
      );

      if (batchRes.rows.length === 0 || Number(batchRes.rows[0].qty_available) < Number(item.quantity)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Insufficient stock in one or more RTS batches' });
      }

      await client.query(
        `UPDATE stock_batches
         SET qty_available = qty_available - $2, updated_at = NOW()
         WHERE id = $1`,
        [item.stock_batch_id, item.quantity]
      );
    }

    await client.query(
      `UPDATE return_to_supplier
       SET status = 'approved', approved_by = $2, approved_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [req.params.id, req.user.id]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: 'RTS approved and stock deducted' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function printRts(req, res, next) {
  try {
    const headerRes = await pool.query(
      `SELECT rts.*, s.name AS supplier_name, s.phone AS supplier_phone,
              s.address AS supplier_address, g.grn_number
       FROM return_to_supplier rts
       JOIN suppliers s ON s.id = rts.supplier_id
       JOIN grn g ON g.id = rts.grn_id
       WHERE rts.id = $1`,
      [req.params.id]
    );
    if (headerRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'RTS document not found' });
    }

    const itemsRes = await pool.query(
      `SELECT ri.quantity, ri.return_reason,
              sb.batch_no, p.name AS product_name, p.unit
       FROM return_to_supplier_items ri
       JOIN stock_batches sb ON sb.id = ri.stock_batch_id
       JOIN products p ON p.id = sb.product_id
       WHERE ri.rts_id = $1
       ORDER BY ri.id ASC`,
      [req.params.id]
    );

    const rts = headerRes.rows[0];
    const items = itemsRes.rows;

    const itemRows = items.map((i) => `
      <tr>
        <td>${i.product_name}</td>
        <td>${i.batch_no || '—'}</td>
        <td>${i.quantity} ${i.unit || ''}</td>
        <td>${i.return_reason}</td>
      </tr>`).join('');

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>RTS ${rts.rts_number}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, sans-serif; font-size: 13px; color: #111; padding: 32px; }
    h1 { font-size: 20px; margin-bottom: 4px; }
    .subtitle { color: #555; margin-bottom: 24px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; }
    .block p { margin-bottom: 4px; }
    .block strong { display: inline-block; width: 110px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; }
    th, td { border: 1px solid #ccc; padding: 8px 10px; text-align: left; }
    th { background: #f3f4f6; }
    .reason-box { background: #fef9c3; border: 1px solid #eab308; padding: 10px 14px; border-radius: 4px; margin-bottom: 24px; }
    .signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; margin-top: 48px; }
    .sig-line { border-top: 1px solid #666; padding-top: 6px; text-align: center; color: #555; font-size: 12px; }
    @media print { body { padding: 16px; } button { display: none; } }
  </style>
</head>
<body>
  <h1>Return to Supplier</h1>
  <p class="subtitle">Document No: <strong>${rts.rts_number}</strong> &nbsp;|&nbsp; Status: <strong>${rts.status.toUpperCase()}</strong></p>

  <div class="grid">
    <div class="block">
      <p><strong>Supplier:</strong> ${rts.supplier_name}</p>
      <p><strong>Phone:</strong> ${rts.supplier_phone || '—'}</p>
      <p><strong>Address:</strong> ${rts.supplier_address || '—'}</p>
    </div>
    <div class="block">
      <p><strong>GRN Ref:</strong> ${rts.grn_number}</p>
      <p><strong>Created:</strong> ${new Date(rts.created_at).toLocaleDateString()}</p>
      ${rts.approved_at ? `<p><strong>Approved:</strong> ${new Date(rts.approved_at).toLocaleDateString()}</p>` : ''}
    </div>
  </div>

  <div class="reason-box"><strong>Return Summary:</strong> ${rts.reason}</div>

  <table>
    <thead>
      <tr><th>Product</th><th>Batch No</th><th>Quantity</th><th>Return Reason</th></tr>
    </thead>
    <tbody>${itemRows}</tbody>
  </table>

  <div class="signatures">
    <div class="sig-line">Prepared by / Date</div>
    <div class="sig-line">Supplier Acknowledgement / Date</div>
  </div>

  <script>window.onload = () => window.print();</script>
</body>
</html>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listRts,
  getRts,
  createRts,
  approveRts,
  printRts,
};
