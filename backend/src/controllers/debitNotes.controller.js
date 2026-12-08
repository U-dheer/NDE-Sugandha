const pool = require('../config/db');
const { getSalespersonByUserId } = require('./salespersons.controller');
const { htmlToPdfBuffer, getLogoDataUri } = require('../services/invoicePdf.service');

function esc(s) {
  if (s == null) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB');
}

async function generateDebitNoteNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `INSERT INTO debit_note_sequences (year, last_number) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_number = debit_note_sequences.last_number + 1
     RETURNING last_number`,
    [year]
  );
  const n = rows[0].last_number;
  return `DN-${year}-${String(n).padStart(5, '0')}`;
}

async function listDebitNotes(req, res, next) {
  try {
    const params = [];
    const conditions = [];
    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      const sp = await getSalespersonByUserId(req.user.id);
      if (!sp) {
        return res.json({ success: true, debitNotes: [] });
      }
      params.push(sp.id);
      conditions.push(`EXISTS (
        SELECT 1 FROM shops sh
        JOIN sales_routes sr ON sr.id = sh.route_id
        WHERE sh.customer_id = dn.customer_id AND sr.assigned_salesperson_id = $${params.length}
      )`);
    }
    if (req.query.invoiceId) {
      const invId = parseInt(req.query.invoiceId, 10);
      if (Number.isFinite(invId)) {
        params.push(invId);
        conditions.push(`dn.invoice_id = $${params.length}`);
      }
    }
    // Admin-only filters: salesperson / route
    if (req.user.role !== 'sales_rep' && req.user.role !== 'agent') {
      if (req.query.salespersonId) {
        const spId = parseInt(req.query.salespersonId, 10);
        if (Number.isFinite(spId)) {
          params.push(spId);
          conditions.push(`EXISTS (
            SELECT 1 FROM shops sh
            JOIN sales_routes sr ON sr.id = sh.route_id
            WHERE sh.customer_id = dn.customer_id AND sr.assigned_salesperson_id = $${params.length}
          )`);
        }
      }
      if (req.query.routeId) {
        const routeId = parseInt(req.query.routeId, 10);
        if (Number.isFinite(routeId)) {
          params.push(routeId);
          conditions.push(`EXISTS (
            SELECT 1 FROM shops sh
            WHERE sh.customer_id = dn.customer_id AND sh.route_id = $${params.length}
          )`);
        }
      }
    }
    const whereSql = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT dn.id, dn.document_number, dn.amount, dn.reason, dn.notes, dn.status,
              dn.created_at, dn.approved_at,
              c.name AS customer_name,
              ci.invoice_number AS invoice_number,
              u.username AS created_by_name, ua.username AS approved_by_name
       FROM debit_notes dn
       JOIN customers c ON c.id = dn.customer_id
       LEFT JOIN customer_invoices ci ON ci.id = dn.invoice_id
       LEFT JOIN users u ON u.id = dn.created_by
       LEFT JOIN users ua ON ua.id = dn.approved_by
       ${whereSql}
       ORDER BY dn.created_at DESC`,
      params
    );
    return res.json({ success: true, debitNotes: rows });
  } catch (err) { next(err); }
}

async function createDebitNote(req, res, next) {
  const client = await pool.connect();
  try {
    const { customerId, invoiceId, amount, reason, notes } = req.body;
    await client.query('BEGIN');
    const docNum = await generateDebitNoteNumber(client);
    const { rows } = await client.query(
      `INSERT INTO debit_notes (document_number, customer_id, invoice_id, amount, reason, notes, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7)
       RETURNING *`,
      [docNum, customerId, invoiceId || null, amount, reason, notes || null, req.user.id]
    );
    await client.query('COMMIT');
    return res.status(201).json({ success: true, debitNote: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

async function approveDebitNote(req, res, next) {
  const client = await pool.connect();
  try {
    const id = parseInt(req.params.id, 10);
    await client.query('BEGIN');
    const { rows: dnRows } = await client.query(
      `SELECT * FROM debit_notes WHERE id = $1 FOR UPDATE`, [id]
    );
    if (!dnRows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Debit note not found' });
    }
    const dn = dnRows[0];
    if (dn.status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft debit notes can be approved' });
    }
    // If linked to an invoice, add the debit amount to that invoice's balance_due and total_amount
    if (dn.invoice_id) {
      const { rows: invRows } = await client.query(
        `SELECT id, status FROM customer_invoices WHERE id = $1 FOR UPDATE`,
        [dn.invoice_id]
      );
      if (invRows.length) {
        await client.query(
          `UPDATE customer_invoices
           SET balance_due   = balance_due + $1,
               total_amount  = total_amount + $1,
               status = CASE WHEN status = 'paid' THEN 'partial'
                             WHEN status = 'cancelled' THEN 'partial'
                             ELSE status END,
               updated_at = NOW()
           WHERE id = $2`,
          [dn.amount, dn.invoice_id]
        );
      }
    }
    await client.query(
      `UPDATE debit_notes SET status = 'approved', approved_by = $2, approved_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [id, req.user.id]
    );
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Debit note approved' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

async function cancelDebitNote(req, res, next) {
  const client = await pool.connect();
  try {
    const id = parseInt(req.params.id, 10);
    await client.query('BEGIN');
    const { rows: dnRows } = await client.query(
      `SELECT * FROM debit_notes WHERE id = $1 FOR UPDATE`, [id]
    );
    if (!dnRows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Debit note not found' });
    }
    const dn = dnRows[0];
    if (dn.status === 'cancelled') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Already cancelled' });
    }
    // If it was approved and linked to an invoice, reverse the balance adjustment
    if (dn.status === 'approved' && dn.invoice_id) {
      const { rows: invRows } = await client.query(
        `SELECT id, balance_due, amount_paid, total_amount FROM customer_invoices WHERE id = $1 FOR UPDATE`,
        [dn.invoice_id]
      );
      if (invRows.length) {
        const inv = invRows[0];
        const newBalance = Math.max(0, Number(inv.balance_due) - Number(dn.amount));
        const newTotal   = Math.max(0, Number(inv.total_amount) - Number(dn.amount));
        const newStatus  = newBalance <= 0 ? 'paid'
                         : Number(inv.amount_paid) > 0 ? 'partial'
                         : 'open';
        await client.query(
          `UPDATE customer_invoices SET balance_due=$1, total_amount=$2, status=$3, updated_at=NOW() WHERE id=$4`,
          [newBalance, newTotal, newStatus, dn.invoice_id]
        );
      }
    }
    await client.query(
      `UPDATE debit_notes SET status='cancelled', updated_at=NOW() WHERE id=$1`, [id]
    );
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Debit note cancelled' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally { client.release(); }
}

async function getDebitNote(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT dn.id, dn.document_number, dn.amount, dn.reason, dn.notes, dn.status,
              dn.created_at, dn.approved_at,
              c.name AS customer_name,
              ci.invoice_number AS invoice_number,
              u.username AS created_by_name, ua.username AS approved_by_name
       FROM debit_notes dn
       JOIN customers c ON c.id = dn.customer_id
       LEFT JOIN customer_invoices ci ON ci.id = dn.invoice_id
       LEFT JOIN users u ON u.id = dn.created_by
       LEFT JOIN users ua ON ua.id = dn.approved_by
       WHERE dn.id = $1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Not found' });
    return res.json({ success: true, debitNote: rows[0] });
  } catch (err) { next(err); }
}

async function getDebitNotePdf(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT dn.id, dn.document_number, dn.amount, dn.reason, dn.notes, dn.status,
              dn.created_at, dn.approved_at,
              c.name AS customer_name,
              ci.invoice_number AS invoice_number,
              u.username AS created_by_name, ua.username AS approved_by_name
       FROM debit_notes dn
       JOIN customers c ON c.id = dn.customer_id
       LEFT JOIN customer_invoices ci ON ci.id = dn.invoice_id
       LEFT JOIN users u ON u.id = dn.created_by
       LEFT JOIN users ua ON ua.id = dn.approved_by
       WHERE dn.id = $1`,
      [id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Not found' });
    const dn = rows[0];
    const logoDataUri = getLogoDataUri();
    const statusColor = dn.status === 'approved' ? '#dc2626'
                      : dn.status === 'cancelled' ? '#6b7280'
                      : '#d97706';

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  body { font-family: Arial, sans-serif; margin: 0; padding: 32px; color: #1e293b; font-size: 13px; }
  .header { display: flex; align-items: center; margin-bottom: 24px; border-bottom: 3px solid #1e3a5f; padding-bottom: 16px; }
  .logo { width: 70px; height: 70px; object-fit: contain; margin-right: 20px; }
  .co-name { font-size: 20px; font-weight: 700; color: #1e3a5f; }
  .co-sub { font-size: 11px; color: #64748b; margin-top: 4px; }
  .doc-title { text-align: right; margin-left: auto; }
  .doc-title h1 { font-size: 26px; font-weight: 800; color: ${statusColor}; margin: 0; letter-spacing: 2px; }
  .doc-title .doc-num { font-size: 14px; font-weight: 700; color: #374151; margin-top: 4px; }
  .doc-title .doc-date { font-size: 12px; color: #6b7280; margin-top: 2px; }
  .status-badge { display: inline-block; padding: 3px 12px; border-radius: 12px; font-size: 11px; font-weight: 700;
    background: ${statusColor}20; color: ${statusColor}; text-transform: uppercase; letter-spacing: 1px; margin-top: 6px; }
  .info-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 24px; }
  .info-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; }
  .info-label { font-size: 10px; font-weight: 700; color: #94a3b8; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 6px; }
  .info-value { font-size: 14px; font-weight: 600; color: #1e293b; }
  .info-sub { font-size: 11px; color: #64748b; margin-top: 2px; }
  .amount-box { background: #fef2f2; border: 2px solid #fecaca; border-radius: 8px; padding: 20px; text-align: center; margin-bottom: 24px; }
  .amount-label { font-size: 12px; font-weight: 700; color: #dc2626; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 6px; }
  .amount-value { font-size: 36px; font-weight: 800; color: #dc2626; }
  .reason-box { background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 14px; margin-bottom: 16px; }
  .reason-label { font-size: 10px; font-weight: 700; color: #92400e; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 6px; }
  .reason-text { font-size: 13px; color: #1e293b; line-height: 1.5; }
  .sig-row { display: flex; gap: 24px; margin-top: 48px; }
  .sig-box { flex: 1; border-top: 1px solid #94a3b8; padding-top: 8px; text-align: center; font-size: 11px; color: #6b7280; }
  .footer { margin-top: 32px; border-top: 1px solid #e2e8f0; padding-top: 12px; text-align: center; font-size: 10px; color: #94a3b8; }
</style></head><body>
<div class="header">
  ${logoDataUri ? `<img class="logo" src="${logoDataUri}" alt="Logo"/>` : ''}
  <div>
    <div class="co-name">NDE</div>
    <div class="co-sub">NDE Village, Weeraketiya Road, Beliatta</div>
    <div class="co-sub">Tel: 0474930497 | Email: NDEfoods@gmail.com</div>
  </div>
  <div class="doc-title">
    <h1>DEBIT NOTE</h1>
    <div class="doc-num">${esc(dn.document_number)}</div>
    <div class="doc-date">Date: ${fmtDate(dn.created_at)}</div>
    <div><span class="status-badge">${esc(dn.status)}</span></div>
  </div>
</div>

<div class="info-grid">
  <div class="info-box">
    <div class="info-label">Customer</div>
    <div class="info-value">${esc(dn.customer_name)}</div>
  </div>
  <div class="info-box">
    <div class="info-label">Linked Invoice</div>
    <div class="info-value">${esc(dn.invoice_number) || '—'}</div>
    ${dn.approved_at ? `<div class="info-sub">Approved: ${fmtDate(dn.approved_at)}</div>` : ''}
  </div>
</div>

<div class="amount-box">
  <div class="amount-label">Debit Amount</div>
  <div class="amount-value">Rs. ${Number(dn.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</div>
</div>

<div class="reason-box">
  <div class="reason-label">Reason</div>
  <div class="reason-text">${esc(dn.reason)}</div>
</div>

${dn.notes ? `<div class="reason-box" style="background:#f0fdf4;border-color:#bbf7d0">
  <div class="reason-label" style="color:#166534">Notes</div>
  <div class="reason-text">${esc(dn.notes)}</div>
</div>` : ''}

<div style="font-size:11px;color:#6b7280;margin-top:8px;">
  Created by: ${esc(dn.created_by_name) || '—'}
  ${dn.approved_by_name ? ` &nbsp;|&nbsp; Approved by: ${esc(dn.approved_by_name)}` : ''}
</div>

<div class="sig-row">
  <div class="sig-box">Prepared By</div>
  <div class="sig-box">Authorized By</div>
  <div class="sig-box">Acknowledged By (Customer)</div>
</div>

<div class="footer">
  NDE &mdash; ${esc(dn.document_number)} &mdash; Printed ${new Date().toLocaleDateString('en-GB')}
</div>
</body></html>`;

    const pdfBuf = await htmlToPdfBuffer(html, { format: 'A4', margin: { top: '10mm', bottom: '10mm', left: '10mm', right: '10mm' } });
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${dn.document_number}.pdf"` });
    return res.send(pdfBuf);
  } catch (err) { next(err); }
}

module.exports = { listDebitNotes, createDebitNote, approveDebitNote, cancelDebitNote, getDebitNote, getDebitNotePdf };
