const pool = require('../config/db');
const {
  createAdminReceiptTx,
  cancelReceiptTx,
  editReceiptTx,
} = require('../services/receiptsSettlement.service');
const { htmlToPdfBuffer } = require('../services/invoicePdf.service');

function r2(x) { return Math.round(Number(x) * 100) / 100; }

function statusOf(r) {
  if (r.cancelled_at) return 'cancelled';
  if (r.edited_at) return 'edited';
  return 'active';
}

/** GET /api/admin/receipts — list across all reps/shops, with filters */
async function listReceipts(req, res, next) {
  try {
    const { startDate, endDate, shopId, salespersonId, status } = req.query;
    const params = [];
    const where = [];

    if (startDate) { params.push(startDate); where.push(`rr.receipt_date >= $${params.length}`); }
    if (endDate)   { params.push(endDate);   where.push(`rr.receipt_date <= $${params.length}`); }
    if (shopId)    { params.push(parseInt(shopId, 10)); where.push(`rr.shop_id = $${params.length}`); }
    if (salespersonId) { params.push(parseInt(salespersonId, 10)); where.push(`rr.salesperson_id = $${params.length}`); }
    if (status === 'active')    where.push(`rr.cancelled_at IS NULL`);
    if (status === 'cancelled') where.push(`rr.cancelled_at IS NOT NULL`);
    if (status === 'edited')    where.push(`rr.edited_at IS NOT NULL AND rr.cancelled_at IS NULL`);

    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const { rows } = await pool.query(
      `SELECT rr.id, rr.receipt_number, rr.receipt_date, rr.cash_amount, rr.return_amount, rr.cheque_amount,
              rr.total_applied, rr.change_amount, rr.remaining_advance,
              rr.cancelled_at, rr.cancel_reason, rr.edited_at, rr.edit_count,
              sh.id AS shop_id, sh.name AS shop_name,
              sp.id AS salesperson_id, sp.rep_number, COALESCE(u.full_name, u.username) AS rep_name,
              (SELECT COUNT(*)::int FROM invoice_settlements s WHERE s.receipt_id = rr.id) AS settled_invoice_count,
              (SELECT COUNT(*)::int FROM post_dated_cheques pdc WHERE pdc.receipt_id = rr.id) AS cheque_count
         FROM rep_receipts rr
         JOIN shops sh ON sh.id = rr.shop_id
         JOIN salespersons sp ON sp.id = rr.salesperson_id
         JOIN users u ON u.id = sp.user_id
         ${whereClause}
        ORDER BY rr.receipt_date DESC, rr.id DESC
        LIMIT 500`,
      params
    );

    return res.json({
      success: true,
      receipts: rows.map((r) => ({ ...r, status: statusOf(r) })),
    });
  } catch (err) { next(err); }
}

/** GET /api/admin/receipts/:id — full detail incl. settlement history + cheque */
async function getReceipt(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT rr.*, sh.name AS shop_name, c.name AS customer_name,
              COALESCE(u.full_name, u.username) AS rep_name, sp.rep_number,
              COALESCE(cu.full_name, cu.username) AS created_by_name,
              COALESCE(eu.full_name, eu.username) AS edited_by_name,
              COALESCE(xu.full_name, xu.username) AS cancelled_by_name
         FROM rep_receipts rr
         JOIN shops sh ON sh.id = rr.shop_id
         JOIN customers c ON c.id = rr.customer_id
         JOIN salespersons sp ON sp.id = rr.salesperson_id
         JOIN users u ON u.id = sp.user_id
         LEFT JOIN users cu ON cu.id = rr.created_by
         LEFT JOIN users eu ON eu.id = rr.edited_by
         LEFT JOIN users xu ON xu.id = rr.cancelled_by
        WHERE rr.id = $1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Receipt not found' });
    const receipt = rows[0];

    const { rows: settlements } = await pool.query(
      `SELECT s.id, s.invoice_id, s.amount, s.payment_method, s.document_no, s.settled_date,
              ci.invoice_number
         FROM invoice_settlements s
         JOIN customer_invoices ci ON ci.id = s.invoice_id
        WHERE s.receipt_id = $1
        ORDER BY s.id ASC`,
      [id]
    );

    const { rows: cheques } = await pool.query(
      `SELECT id, cheque_number, bank, face_amount, cheque_date, status
         FROM post_dated_cheques
        WHERE receipt_id = $1`,
      [id]
    );

    return res.json({
      success: true,
      receipt: { ...receipt, status: statusOf(receipt) },
      settlements,
      cheques,
    });
  } catch (err) { next(err); }
}

/** GET /api/admin/receipts/shop-context?shopId= — open invoices + advance, for the New/Edit Receipt form */
async function getShopContext(req, res, next) {
  try {
    const shopId = parseInt(req.query.shopId, 10);
    if (!Number.isFinite(shopId)) return res.status(400).json({ success: false, message: 'shopId is required' });

    const { rows: shopRows } = await pool.query(
      `SELECT sh.id, sh.name, c.advance_balance
         FROM shops sh JOIN customers c ON c.id = sh.customer_id
        WHERE sh.id = $1 AND sh.is_active = TRUE`,
      [shopId]
    );
    if (!shopRows.length) return res.status(404).json({ success: false, message: 'Shop not found' });

    const { rows: invoices } = await pool.query(
      `SELECT id, invoice_number, invoice_date, balance_due
         FROM customer_invoices
        WHERE shop_id = $1 AND status IN ('open', 'partial')
        ORDER BY COALESCE(invoice_date::timestamp, created_at) ASC, id ASC`,
      [shopId]
    );

    return res.json({
      success: true,
      shop_name: shopRows[0].name,
      advance_balance: r2(shopRows[0].advance_balance),
      open_invoices: invoices,
    });
  } catch (err) { next(err); }
}

/** POST /api/admin/receipts */
async function createReceipt(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await createAdminReceiptTx({ client, user: req.user, body: req.body });
    await client.query('COMMIT');
    return res.status(201).json({ success: true, ...result });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    next(err);
  } finally {
    client.release();
  }
}

/** PATCH /api/admin/receipts/:id */
async function updateReceipt(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    const result = await editReceiptTx({
      client,
      receiptId: id,
      actorUserId: req.user.id,
      actorRole: req.user.role,
      reason: req.body.reason,
      body: req.body,
    });
    await client.query('COMMIT');
    return res.json({ success: true, ...result });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    next(err);
  } finally {
    client.release();
  }
}

/** POST /api/admin/receipts/:id/cancel */
async function cancelReceipt(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    await cancelReceiptTx({ client, receiptId: id, actorUserId: req.user.id, reason: req.body.reason });
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Receipt cancelled' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    next(err);
  } finally {
    client.release();
  }
}

/** GET /api/admin/receipts/:id/pdf — proper PDF (Puppeteer), not a screenshot */
async function getReceiptPdf(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT rr.*, sh.name AS shop_name, c.name AS customer_name,
              COALESCE(u.full_name, u.username) AS rep_name
         FROM rep_receipts rr
         JOIN shops sh ON sh.id = rr.shop_id
         JOIN customers c ON c.id = rr.customer_id
         JOIN salespersons sp ON sp.id = rr.salesperson_id
         JOIN users u ON u.id = sp.user_id
        WHERE rr.id = $1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Receipt not found' });
    const r = rows[0];

    const { rows: settlements } = await pool.query(
      `SELECT s.amount, ci.invoice_number
         FROM invoice_settlements s
         JOIN customer_invoices ci ON ci.id = s.invoice_id
        WHERE s.receipt_id = $1
        ORDER BY s.id ASC`,
      [id]
    );

    const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const rowsHtml = settlements.length
      ? settlements.map((s) => `<tr><td>${esc(s.invoice_number)}</td><td class="right">Rs ${Number(s.amount).toFixed(2)}</td></tr>`).join('')
      : '<tr><td colspan="2">No invoices applied — recorded as advance.</td></tr>';

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8" />
      <style>
        body { font-family: system-ui, sans-serif; font-size: 12px; color: #222; margin: 24px; }
        h1 { font-size: 20px; margin: 0 0 8px; }
        .meta { margin-bottom: 16px; color: #444; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; }
        th, td { border: 1px solid #ccc; padding: 6px 8px; text-align: left; }
        th { background: #f5f5f5; }
        .right { text-align: right; }
        .badge { color: #b91c1c; font-weight: 700; }
      </style></head><body>
      <h1>Receipt ${esc(r.receipt_number)}</h1>
      ${r.cancelled_at ? '<p class="badge">CANCELLED</p>' : ''}
      <div class="meta">
        <div><strong>Date:</strong> ${esc(String(r.receipt_date).slice(0, 10))}</div>
        <div><strong>Shop:</strong> ${esc(r.shop_name)}</div>
        <div><strong>Customer:</strong> ${esc(r.customer_name)}</div>
        <div><strong>Sales rep:</strong> ${esc(r.rep_name)}</div>
        <div><strong>Cash:</strong> Rs ${Number(r.cash_amount).toFixed(2)}</div>
        <div><strong>Cheque:</strong> Rs ${Number(r.cheque_amount).toFixed(2)}</div>
        <div><strong>Return (advance used):</strong> Rs ${Number(r.return_amount).toFixed(2)}</div>
        <div><strong>Total applied:</strong> Rs ${Number(r.total_applied).toFixed(2)}</div>
        <div><strong>Change given:</strong> Rs ${Number(r.change_amount).toFixed(2)}</div>
        <div><strong>Remaining advance balance:</strong> Rs ${Number(r.remaining_advance).toFixed(2)}</div>
      </div>
      <h2 style="font-size:14px;margin:20px 0 8px;">Applied to invoices</h2>
      <table><thead><tr><th>Invoice</th><th class="right">Amount applied</th></tr></thead>
      <tbody>${rowsHtml}</tbody></table>
      </body></html>`;

    const pdf = await htmlToPdfBuffer(html);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${r.receipt_number}.pdf"`);
    return res.send(pdf);
  } catch (err) { next(err); }
}

module.exports = {
  listReceipts,
  getReceipt,
  getShopContext,
  createReceipt,
  updateReceipt,
  cancelReceipt,
  getReceiptPdf,
};
