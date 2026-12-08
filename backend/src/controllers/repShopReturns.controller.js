const pool = require('../config/db');
const { getSalespersonIdByUserId, assertShopAccess } = require('../services/invoiceGeneration.service');
const {
  loadShopDiscount,
  createRepPosReturnTx,
  approveRepPosReturnTx,
  rejectRepPosReturnTx,
  voidRepPosReturnTx,
  processRepPosReturnTx,
} = require('../services/repPosReturn.service');
const { htmlToPdfBuffer } = require('../services/invoicePdf.service');
const { renderCreditNoteHtml } = require('../services/returnPdf.service');

async function assertRepPosReturnReadable(req, returnId, client = pool) {
  const { rows } = await client.query(`SELECT * FROM rep_pos_returns WHERE id = $1`, [returnId]);
  if (!rows.length) {
    const err = new Error('Return not found');
    err.statusCode = 404;
    throw err;
  }
  const ret = rows[0];
  if (ret.voided_at && !['admin', 'super_admin', 'accountant', 'warehouse'].includes(req.user.role)) {
    const err = new Error('Return not found');
    err.statusCode = 404;
    throw err;
  }
  if (req.user.role === 'admin' || req.user.role === 'super_admin' || req.user.role === 'accountant' || req.user.role === 'warehouse') {
    return ret;
  }
  const spId = await getSalespersonIdByUserId(req.user.id, client);
  if (!spId || Number(ret.salesperson_id) !== Number(spId)) {
    const err = new Error('Forbidden');
    err.statusCode = 403;
    throw err;
  }
  return ret;
}

/** GET /api/rep/shop-returns/catalog?shopId= — products + MRP + case_size for a shop */
async function getCatalog(req, res, next) {
  try {
    const shopId = parseInt(req.query.shopId, 10);
    if (!Number.isFinite(shopId)) {
      return res.status(400).json({ success: false, message: 'shopId is required' });
    }
    const isAdmin = ['admin', 'accountant', 'warehouse'].includes(req.user.role);
    if (!isAdmin) {
      const spId = await getSalespersonIdByUserId(req.user.id);
      if (!spId) return res.status(400).json({ success: false, message: 'No salesperson profile' });
      await assertShopAccess({ client: pool, shopId, salespersonId: spId, role: req.user.role });
    }

    const shopMeta = await loadShopDiscount(pool, shopId);
    if (!shopMeta) {
      return res.status(404).json({ success: false, message: 'Shop not found' });
    }

    const { rows: nm } = await pool.query(
      `SELECT sh.name AS shop_name, cc.name AS category_name
       FROM shops sh
       JOIN customers c ON c.id = sh.customer_id
       JOIN customer_categories cc ON cc.id = c.category_id
       WHERE sh.id = $1`,
      [shopId]
    );

    const { rows } = await pool.query(
      `SELECT p.id, p.name, p.sku,
              COALESCE(p.retail_price, p.default_selling_price, 0)::numeric AS mrp,
              COALESCE(p.case_size, 1)::numeric AS case_size
       FROM products p
       WHERE p.is_active = TRUE AND p.is_finished_good = TRUE
       ORDER BY p.sku ASC`
    );

    return res.json({
      success: true,
      shopName: nm[0]?.shop_name ?? '',
      categoryName: nm[0]?.category_name ?? '',
      category_discount_percent: Number(shopMeta.discount_percent),
      products: rows,
    });
  } catch (err) {
    next(err);
  }
}

/** GET /api/rep/shop-returns — list rep POS returns (rep: own only; admin: all) */
async function listReturns(req, res, next) {
  try {
    const status = req.query.status;
    const limitRaw = parseInt(String(req.query.limit || '200'), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 200;

    const spId = await getSalespersonIdByUserId(req.user.id);
    const params = [];
    let sql = `
      SELECT r.id, r.return_number, r.shop_id, r.salesperson_id, r.status, r.total_amount, r.created_at,
             r.rep_notes, r.handover_status, r.handovered_at, r.processing_status,
             sh.name AS shop_name,
             COALESCE(u.full_name, u.username) AS rep_name,
             (SELECT LEFT(string_agg(p.name || ' (' || l.line_value::text || ')', ', ' ORDER BY l.id), 400)
              FROM rep_pos_return_lines l
              JOIN products p ON p.id = l.product_id
              WHERE l.rep_pos_return_id = r.id) AS products_summary,
             (SELECT json_agg(json_build_object(
                'product_name', p.name,
                'qty_total', l.qty_total,
                'mrp', l.mrp_applied,
                'line_value', l.line_value
              ) ORDER BY l.id)
              FROM rep_pos_return_lines l
              JOIN products p ON p.id = l.product_id
              WHERE l.rep_pos_return_id = r.id) AS stock_lines,
             (SELECT COALESCE(SUM(cns.amount_applied), 0)
              FROM credit_notes cn
              JOIN credit_note_settlements cns ON cns.credit_note_id = cn.id
              WHERE cn.rep_pos_return_id = r.id) AS settled_amount,
             EXISTS (
               SELECT 1 FROM credit_notes cn
               JOIN credit_note_settlements cns ON cns.credit_note_id = cn.id
               WHERE cn.rep_pos_return_id = r.id
             ) AS has_settlements
      FROM rep_pos_returns r
      JOIN shops sh ON sh.id = r.shop_id
      LEFT JOIN users u ON u.id = r.created_by_user_id
      WHERE r.voided_at IS NULL`;
    if (status) {
      params.push(status);
      sql += ` AND r.status = $${params.length}`;
    }
    const shopQ = req.query.shopId;
    if (shopQ != null && String(shopQ).trim() !== '') {
      const sid = parseInt(String(shopQ), 10);
      if (Number.isFinite(sid)) {
        params.push(sid);
        sql += ` AND r.shop_id = $${params.length}`;
      }
    }
    const { startDate, endDate } = req.query;
    if (startDate) {
      params.push(startDate);
      sql += ` AND DATE(r.created_at AT TIME ZONE 'Asia/Colombo') >= $${params.length}::date`;
    }
    if (endDate) {
      params.push(endDate);
      sql += ` AND DATE(r.created_at AT TIME ZONE 'Asia/Colombo') <= $${params.length}::date`;
    }
    if (req.user.role !== 'admin' && req.user.role !== 'super_admin' && req.user.role !== 'accountant' && req.user.role !== 'warehouse') {
      if (!spId) return res.json({ success: true, returns: [] });
      params.push(spId);
      sql += ` AND r.salesperson_id = $${params.length}`;
    } else if (req.query.salespersonId != null) {
      const sid = parseInt(String(req.query.salespersonId), 10);
      if (Number.isFinite(sid)) {
        params.push(sid);
        sql += ` AND r.salesperson_id = $${params.length}`;
      }
    }
    params.push(limit);
    sql += ` ORDER BY r.created_at DESC LIMIT $${params.length}`;
    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, returns: rows });
  } catch (err) {
    next(err);
  }
}

/** POST /api/rep/shop-returns */
async function createReturn(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await createRepPosReturnTx({
      client,
      userId: req.user.id,
      role: req.user.role,
      shopId: parseInt(req.body.shopId, 10),
      lines: req.body.lines,
      repNotes: req.body.repNotes,
      targetSalespersonId: req.body.salespersonId,
    });
    await client.query('COMMIT');
    return res.status(201).json({ success: true, return: result });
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

/** GET /api/rep/shop-returns/:id */
async function getReturn(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    await assertRepPosReturnReadable(req, id);
    const { rows: h } = await pool.query(
      `SELECT r.*, sh.name AS shop_name,
              COALESCE(cu.full_name, cu.username) AS created_by_name,
              COALESCE(ru.full_name, ru.username) AS reviewed_by_name,
              COALESCE(vu.full_name, vu.username) AS voided_by_name,
              cn.document_number AS credit_note_number,
              cn.id AS credit_note_id
       FROM rep_pos_returns r
       JOIN shops sh ON sh.id = r.shop_id
       LEFT JOIN users cu ON cu.id = r.created_by_user_id
       LEFT JOIN users ru ON ru.id = r.reviewed_by_user_id
       LEFT JOIN users vu ON vu.id = r.voided_by_user_id
       LEFT JOIN credit_notes cn ON cn.rep_pos_return_id = r.id
       WHERE r.id = $1`,
      [id]
    );
    const { rows: lines } = await pool.query(
      `SELECT l.id, l.product_id, l.qty_total, l.mrp_applied, l.category_discount_percent,
              l.line_value, l.reason, l.notes, p.name AS product_name, p.sku,
              COALESCE(p.case_size, 1) AS case_size
       FROM rep_pos_return_lines l
       JOIN products p ON p.id = l.product_id
       WHERE l.rep_pos_return_id = $1
       ORDER BY l.id`,
      [id]
    );

    // Settlement: which invoices were cleared by this return's credit note
    const { rows: settlements } = await pool.query(
      `SELECT cns.amount_applied,
              ci.invoice_number, ci.total_amount, ci.status AS invoice_status,
              ci.invoice_date
       FROM credit_notes cn
       JOIN credit_note_settlements cns ON cns.credit_note_id = cn.id
       JOIN customer_invoices ci ON ci.id = cns.target_invoice_id
       WHERE cn.rep_pos_return_id = $1
       ORDER BY ci.invoice_date ASC NULLS LAST, ci.id ASC`,
      [id]
    );

    // How much went to advance (total_amount - sum of settlements)
    const ret = h[0];
    const totalSettled = settlements.reduce((s, r) => s + Number(r.amount_applied), 0);
    const advanceAdded = Math.max(0, Math.round((Number(ret.total_amount) - totalSettled) * 100) / 100);

    return res.json({ success: true, return: ret, lines, settlements, advanceAdded });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
}

/** GET /api/rep/shop-returns/:id/pdf — proper PDF (Puppeteer-rendered), credit note + settlement history */
async function getReturnPdf(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const ret = await assertRepPosReturnReadable(req, id);
    if (ret.status !== 'approved') {
      return res.status(400).json({ success: false, message: 'PDF is available only for approved (settled) returns' });
    }

    const { rows: h } = await pool.query(
      `SELECT r.*, sh.name AS shop_name, cn.document_number AS credit_note_number, cn.id AS credit_note_id
       FROM rep_pos_returns r
       JOIN shops sh ON sh.id = r.shop_id
       LEFT JOIN credit_notes cn ON cn.rep_pos_return_id = r.id
       WHERE r.id = $1`,
      [id]
    );
    const header = h[0];
    if (!header?.credit_note_id) {
      return res.status(404).json({ success: false, message: 'Credit note not found for this return' });
    }

    const { rows: lines } = await pool.query(
      `SELECT l.qty_total, l.mrp_applied, l.line_value, l.reason, p.name AS product_name, p.sku
       FROM rep_pos_return_lines l
       JOIN products p ON p.id = l.product_id
       WHERE l.rep_pos_return_id = $1
       ORDER BY l.id`,
      [id]
    );

    const { rows: settlements } = await pool.query(
      `SELECT cns.amount_applied, ci.invoice_number
       FROM credit_note_settlements cns
       JOIN customer_invoices ci ON ci.id = cns.target_invoice_id
       WHERE cns.credit_note_id = $1
       ORDER BY cns.id`,
      [header.credit_note_id]
    );

    const docDate = header.reviewed_at
      ? new Date(header.reviewed_at).toISOString().slice(0, 10)
      : new Date(header.created_at).toISOString().slice(0, 10);

    const html = renderCreditNoteHtml({
      document_number: header.credit_note_number,
      document_date: docDate,
      customer_name: header.shop_name,
      original_invoice_number: '—',
      total_amount: header.total_amount,
      lines: lines.map((l) => ({
        product_name: l.product_name,
        batch_no: l.sku,
        qty: l.qty_total,
        line_value: l.line_value,
        reason: l.reason || header.rep_notes || '',
      })),
      settlements: settlements.map((s) => ({
        invoice_number: s.invoice_number,
        amount_applied: s.amount_applied,
      })),
    });

    const pdf = await htmlToPdfBuffer(html);
    await pool.query(`UPDATE credit_notes SET print_count = print_count + 1 WHERE id = $1`, [header.credit_note_id]);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${header.credit_note_number}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, message: err.message });
    }
    next(err);
  }
}

/** PATCH /api/rep/shop-returns/:id/approve */
async function approveReturn(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    const out = await approveRepPosReturnTx({ client, returnId: id, reviewerUserId: req.user.id });
    await client.query('COMMIT');
    return res.json({ success: true, ...out });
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

/** PATCH /api/rep/shop-returns/:id/reject */
async function rejectReturn(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    await rejectRepPosReturnTx({
      client,
      returnId: id,
      reviewerUserId: req.user.id,
      rejectionReason: req.body.rejectionReason,
    });
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Return rejected' });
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

/** DELETE /api/rep/shop-returns/:id — soft-remove from lists (does not reverse stock or credits) */
async function deleteReturn(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    await assertRepPosReturnReadable(req, id, client);
    await voidRepPosReturnTx({ client, returnId: id, actorUserId: req.user.id, voidReason: req.body.reason });
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Return removed from list' });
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

/** PATCH /api/rep/shop-returns/:id/process */
async function processReturn(req, res, next) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = parseInt(req.params.id, 10);
    await processRepPosReturnTx({
      client,
      returnId: id,
      actorUserId: req.user.id,
      lines: req.body.lines || [],
    });
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Return processed' });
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

/**
 * GET /api/rep/shop-returns/return-stock
 * Rep sees own return_stock batches; admin sees all (optionally filtered by salespersonId).
 * Returns items that are still sitting in return_stock (qty_available > 0, not yet processed).
 */
async function getReturnStock(req, res, next) {
  try {
    const isAdmin = ['admin', 'accountant', 'warehouse'].includes(req.user.role);
    const spId = await getSalespersonIdByUserId(req.user.id);

    if (!isAdmin && !spId) {
      return res.json({ success: true, items: [] });
    }

    const params = [];
    let sql = `
      SELECT sb.id AS batch_id, sb.batch_no, sb.qty_available, sb.product_id, sb.created_at,
             sb.salesperson_id,
             p.name AS product_name, p.sku,
             l.condition, l.rep_pos_return_id, l.qty_total AS line_qty,
             r.return_number, r.created_at AS return_date, r.handover_status,
             sh.name AS shop_name,
             COALESCE(u.full_name, u.username) AS rep_name
      FROM stock_batches sb
      JOIN products p ON p.id = sb.product_id
      JOIN rep_pos_return_lines l
        ON sb.batch_no = 'RPR-' || l.rep_pos_return_id || '-' || l.id
      JOIN rep_pos_returns r ON r.id = l.rep_pos_return_id
      JOIN shops sh ON sh.id = r.shop_id
      LEFT JOIN salespersons sp ON sp.id = sb.salesperson_id
      LEFT JOIN users u ON u.id = sp.user_id
      WHERE sb.store_type = 'return_stock'
        AND sb.qty_available > 0
        AND r.voided_at IS NULL`;

    if (!isAdmin) {
      params.push(spId);
      sql += ` AND sb.salesperson_id = $${params.length}`;
    } else if (req.query.salespersonId) {
      const sid = parseInt(req.query.salespersonId, 10);
      if (Number.isFinite(sid)) {
        params.push(sid);
        sql += ` AND sb.salesperson_id = $${params.length}`;
      }
    }

    if (req.query.startDate) {
      params.push(req.query.startDate);
      sql += ` AND r.created_at::date >= $${params.length}::date`;
    }
    if (req.query.endDate) {
      params.push(req.query.endDate);
      sql += ` AND r.created_at::date <= $${params.length}::date`;
    }

    sql += ` ORDER BY sb.created_at DESC`;

    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, items: rows });
  } catch (err) {
    next(err);
  }
}

/** PATCH /api/rep/shop-returns/:id/handover — mark physical goods received at FG store */
async function handoverReturn(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `UPDATE rep_pos_returns
       SET handover_status = 'handovered', handovered_at = NOW(), handovered_by_user_id = $2, updated_at = NOW()
       WHERE id = $1 AND status = 'approved' AND handover_status = 'open' AND voided_at IS NULL
       RETURNING id, handover_status, handovered_at`,
      [id, req.user.id]
    );
    if (!rows.length) {
      return res.status(400).json({ success: false, message: 'Return not found or already handovered (must be an approved return)' });
    }
    return res.json({ success: true, handoverStatus: rows[0].handover_status, handoveredAt: rows[0].handovered_at });
  } catch (err) {
    next(err);
  }
}

function escHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fmtDateSheet(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo',
  });
}

function buildUnloadingSheetHtml(returns, { periodLabel = '', repLabel = '', shopLabel = '' } = {}) {
  const totalLines = returns.reduce((s, r) => s + (r.lines || []).length, 0);
  const rows = returns.flatMap((r) =>
    (r.lines || []).map((l, idx) => `
      <tr>
        <td class="mono">${idx === 0 ? escHtml(r.return_number) : ''}</td>
        <td>${idx === 0 ? fmtDateSheet(r.created_at) : ''}</td>
        <td>${idx === 0 ? escHtml(r.shop_name) : ''}</td>
        <td>${idx === 0 ? escHtml(r.rep_name) : ''}</td>
        <td><b>${escHtml(l.product_name)}</b></td>
        <td class="mono">${escHtml(l.sku)}</td>
        <td class="right">${Number(l.qty_total)}</td>
        <td>${escHtml(l.reason)}</td>
        <td class="center">${r.handover_status === 'handovered' ? '&#10003;' : '&#9633;'}</td>
      </tr>
    `)
  );
  const generatedAt = new Date().toLocaleString('en-GB', {
    timeZone: 'Asia/Colombo', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  });
  const metaBits = [
    periodLabel ? `<div class="mi"><div class="ml">Period</div><div class="mv">${escHtml(periodLabel)}</div></div>` : '',
    repLabel    ? `<div class="mi"><div class="ml">Salesperson</div><div class="mv">${escHtml(repLabel)}</div></div>` : '',
    shopLabel   ? `<div class="mi"><div class="ml">Shop</div><div class="mv">${escHtml(shopLabel)}</div></div>` : '',
    `<div class="mi"><div class="ml">Returns</div><div class="mv">${returns.length}</div></div>`,
    `<div class="mi"><div class="ml">Lines</div><div class="mv">${totalLines}</div></div>`,
  ].filter(Boolean).join('');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Unloading Sheet</title>
<style>
@page{size:A4 landscape;margin:13mm 15mm}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:10px;color:#1a1a1a}
.hdr{display:flex;justify-content:space-between;border-bottom:2px solid #1e4d8c;padding-bottom:9px;margin-bottom:9px}
.co{font-size:16px;font-weight:800;color:#1e4d8c}.dt{font-size:12px;font-weight:700;color:#334155}.ds{font-size:9px;color:#64748b}
.mg{display:flex;gap:20px;margin-bottom:10px}
.ml{font-size:8px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em}.mv{font-size:11px;font-weight:700;color:#334155}
table{width:100%;border-collapse:collapse}
th{background:#1e4d8c;color:#fff;padding:6px 7px;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;text-align:left}
td{padding:5px 7px;border-bottom:1px solid #e2e8f0;font-size:9.5px}
tr:nth-child(even) td{background:#f8fafc}
.mono{font-family:'Courier New',monospace}.right{text-align:right;font-weight:700}.center{text-align:center}
.sb{display:grid;grid-template-columns:1fr 1fr 1fr;gap:60px;margin-top:30px}
.sl{border-top:1px solid #94a3b8;padding-top:4px;font-size:9px;color:#64748b;text-align:center}
.ft{margin-top:14px;font-size:8.5px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:6px}
</style></head><body>
<div class="hdr">
<div><div class="co">NDE</div><div class="dt">Sales Return Unloading Sheet</div><div class="ds">Finished Goods Store — Physical Verification Form</div></div>
<div style="text-align:right;font-size:9px;color:#64748b">Generated: ${generatedAt}</div>
</div>
<div class="mg">${metaBits}</div>
<table><thead><tr>
<th>Return #</th><th>Date</th><th>Shop</th><th>Rep</th><th>Product</th><th>SKU</th><th style="text-align:right">Qty</th><th>Reason</th><th style="text-align:center;width:30px">&#10003;</th>
</tr></thead><tbody>
${rows.length ? rows.join('') : '<tr><td colspan="9" style="text-align:center;padding:18px;color:#94a3b8">No settled returns found for the selected filters.</td></tr>'}
</tbody></table>
<div class="sb"><div class="sl">Received By (FG Store)</div><div class="sl">Verified By</div><div class="sl">Date</div></div>
<div class="ft">9C, Maharagammedda, Menikhinna &middot; Hot Line: (75) 361 7751</div>
</body></html>`;
}

async function fetchUnloadingData(query) {
  const params = [];
  const conds = [`r.voided_at IS NULL`, `r.status = 'approved'`];
  if (query.salespersonId) {
    const sid = parseInt(query.salespersonId, 10);
    if (Number.isFinite(sid)) { params.push(sid); conds.push(`r.salesperson_id = $${params.length}`); }
  }
  if (query.shopId) {
    const sid = parseInt(query.shopId, 10);
    if (Number.isFinite(sid)) { params.push(sid); conds.push(`r.shop_id = $${params.length}`); }
  }
  if (query.startDate) { params.push(query.startDate); conds.push(`DATE(r.created_at AT TIME ZONE 'Asia/Colombo') >= $${params.length}::date`); }
  if (query.endDate)   { params.push(query.endDate);   conds.push(`DATE(r.created_at AT TIME ZONE 'Asia/Colombo') <= $${params.length}::date`); }
  if (query.handoverStatus) { params.push(query.handoverStatus); conds.push(`r.handover_status = $${params.length}`); }

  const { rows: returns } = await pool.query(
    `SELECT r.id, r.return_number, r.shop_id, r.total_amount, r.created_at,
            r.handover_status, r.handovered_at, r.reviewed_at,
            sh.name AS shop_name,
            COALESCE(u.full_name, u.username) AS rep_name
     FROM rep_pos_returns r
     JOIN shops sh ON sh.id = r.shop_id
     LEFT JOIN users u ON u.id = r.created_by_user_id
     WHERE ${conds.join(' AND ')}
     ORDER BY r.created_at DESC`,
    params
  );
  if (!returns.length) return [];

  const { rows: lines } = await pool.query(
    `SELECT l.rep_pos_return_id, l.qty_total, l.reason,
            p.name AS product_name, p.sku
     FROM rep_pos_return_lines l
     JOIN products p ON p.id = l.product_id
     WHERE l.rep_pos_return_id = ANY($1)
     ORDER BY l.rep_pos_return_id, l.id`,
    [returns.map(r => r.id)]
  );
  const byId = {};
  lines.forEach(l => { if (!byId[l.rep_pos_return_id]) byId[l.rep_pos_return_id] = []; byId[l.rep_pos_return_id].push(l); });
  return returns.map(r => ({ ...r, lines: byId[r.id] || [] }));
}

/** GET /api/rep/shop-returns/unloading-sheet */
async function getUnloadingSheet(req, res, next) {
  try {
    const result = await fetchUnloadingData(req.query);
    return res.json({ success: true, returns: result });
  } catch (err) {
    next(err);
  }
}

/** GET /api/rep/shop-returns/:id/disposition-pdf — printable disposition record for a processed return */
async function getDispositionPdf(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) return res.status(400).json({ success: false, message: 'Invalid id' });

    await assertRepPosReturnReadable(req, id);

    const { rows: hRows } = await pool.query(
      `SELECT r.id, r.return_number, r.created_at, r.total_amount, r.status,
              r.processing_status, r.processed_at,
              sh.name AS shop_name,
              COALESCE(cu.full_name, cu.username) AS rep_name,
              COALESCE(pu.full_name, pu.username) AS processed_by_name
       FROM rep_pos_returns r
       JOIN shops sh ON sh.id = r.shop_id
       LEFT JOIN users cu ON cu.id = r.created_by_user_id
       LEFT JOIN users pu ON pu.id = r.processed_by_user_id
       WHERE r.id = $1`,
      [id]
    );
    if (!hRows.length) return res.status(404).json({ success: false, message: 'Return not found' });
    const hdr = hRows[0];

    const { rows: lines } = await pool.query(
      `SELECT l.id, l.qty_total, l.mrp_applied, l.line_value, l.reason,
              l.condition, l.disposition,
              p.name AS product_name, p.sku
       FROM rep_pos_return_lines l
       JOIN products p ON p.id = l.product_id
       WHERE l.rep_pos_return_id = $1
       ORDER BY l.id`,
      [id]
    );

    const DISP_LABELS = { marketing: 'Marketing', raw_material: 'Raw Material', dispose: 'Dispose' };
    const COND_LABELS = { good: 'Good', damage: 'Damage', expire: 'Expire' };
    const COND_COLOR  = { good: '#059669', damage: '#d97706', expire: '#dc2626' };
    const DISP_COLOR  = { marketing: '#2563eb', raw_material: '#7c3aed', dispose: '#dc2626' };

    const fmtD = (iso) => {
      if (!iso) return '—';
      return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo' });
    };
    const fmtMoney = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const generatedAt = new Date().toLocaleString('en-GB', {
      timeZone: 'Asia/Colombo', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true,
    });

    const lineRows = lines.map((l) => {
      const condLabel = COND_LABELS[l.condition] || (l.condition || '—');
      const condColor = COND_COLOR[l.condition] || '#64748b';
      const dispLabel = DISP_LABELS[l.disposition] || (l.disposition ? l.disposition : '<i style="color:#94a3b8">Pending</i>');
      const dispColor = DISP_COLOR[l.disposition] || '#94a3b8';
      return `
        <tr>
          <td><b>${escHtml(l.product_name)}</b></td>
          <td class="mono">${escHtml(l.sku)}</td>
          <td class="right">${Number(l.qty_total)}</td>
          <td style="color:${condColor};font-weight:700">${escHtml(condLabel)}</td>
          <td style="color:${DISP_COLOR[l.disposition] || '#94a3b8'};font-weight:700">${l.disposition ? escHtml(DISP_LABELS[l.disposition] || l.disposition) : '<i style="font-weight:400;color:#94a3b8">Pending</i>'}</td>
          <td style="color:#64748b;font-size:9px">${escHtml(l.reason || '—')}</td>
        </tr>`;
    }).join('');

    const condSummary = ['good', 'damage', 'expire'].map(c => {
      const count = lines.filter(l => l.condition === c).length;
      if (!count) return '';
      return `<span style="display:inline-block;margin-right:10px;font-size:9px;font-weight:700;color:${COND_COLOR[c]}">${COND_LABELS[c]}: ${count} line(s)</span>`;
    }).join('');

    const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Disposition Report — ${escHtml(hdr.return_number)}</title>
<style>
@page{size:A4;margin:14mm 16mm}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:10px;color:#1a1a1a}
.hdr{display:flex;justify-content:space-between;border-bottom:2px solid #1e4d8c;padding-bottom:10px;margin-bottom:12px}
.co{font-size:17px;font-weight:800;color:#1e4d8c}.dt{font-size:13px;font-weight:700;color:#334155}.ds{font-size:9px;color:#64748b;margin-top:2px}
.meta{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;padding:10px 12px}
.ml{font-size:8px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em;margin-bottom:2px}
.mv{font-size:11px;font-weight:700;color:#334155}
table{width:100%;border-collapse:collapse;margin-bottom:16px}
th{background:#1e4d8c;color:#fff;padding:6px 7px;font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;text-align:left}
td{padding:5px 7px;border-bottom:1px solid #e2e8f0;font-size:9.5px;vertical-align:middle}
tr:nth-child(even) td{background:#f8fafc}
.mono{font-family:'Courier New',monospace;font-size:9px}.right{text-align:right;font-weight:700}
.sb{display:grid;grid-template-columns:1fr 1fr 1fr;gap:50px;margin-top:36px}
.sl{border-top:1px solid #94a3b8;padding-top:4px;font-size:9px;color:#64748b;text-align:center}
.ft{margin-top:12px;font-size:8.5px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:6px;display:flex;justify-content:space-between}
.badge{display:inline-block;padding:2px 8px;border-radius:4px;font-size:9px;font-weight:700}
.status-ok{background:#d1fae5;color:#059669}.status-pending{background:#fef3c7;color:#d97706}
</style></head><body>
<div class="hdr">
  <div>
    <div class="co">NDE</div>
    <div class="dt">Return Disposition Report</div>
    <div class="ds">Internal Record — Authorized Disposition of Returned Goods</div>
  </div>
  <div style="text-align:right;font-size:9px;color:#64748b">
    Generated: ${generatedAt}<br>
    <span class="badge ${hdr.processing_status === 'processed' ? 'status-ok' : 'status-pending'}">
      ${hdr.processing_status === 'processed' ? 'Processed' : 'Pending Processing'}
    </span>
  </div>
</div>
<div class="meta">
  <div><div class="ml">Return #</div><div class="mv" style="font-family:'Courier New',monospace">${escHtml(hdr.return_number)}</div></div>
  <div><div class="ml">Date</div><div class="mv">${fmtD(hdr.created_at)}</div></div>
  <div><div class="ml">Shop</div><div class="mv">${escHtml(hdr.shop_name)}</div></div>
  <div><div class="ml">Salesperson</div><div class="mv">${escHtml(hdr.rep_name || '—')}</div></div>
  <div><div class="ml">Total Value</div><div class="mv">${fmtMoney(hdr.total_amount)}</div></div>
  <div><div class="ml">Items</div><div class="mv">${lines.length}</div></div>
  <div><div class="ml">Processed Date</div><div class="mv">${fmtD(hdr.processed_at)}</div></div>
  <div><div class="ml">Processed By</div><div class="mv">${escHtml(hdr.processed_by_name || '—')}</div></div>
</div>
<div style="margin-bottom:10px">${condSummary}</div>
<table>
  <thead><tr>
    <th>Product</th><th>SKU</th><th style="text-align:right">Qty</th>
    <th>Condition</th><th>Disposition</th><th>Reason / Notes</th>
  </tr></thead>
  <tbody>${lineRows || '<tr><td colspan="6" style="text-align:center;padding:16px;color:#94a3b8">No lines found</td></tr>'}</tbody>
</table>
<div class="sb">
  <div class="sl">Prepared By</div>
  <div class="sl">Authorized By (Warehouse)</div>
  <div class="sl">Date</div>
</div>
<div class="ft">
  <span>9C, Maharagammedda, Menikhinna &middot; Hot Line: (75) 361 7751</span>
  <span>Return: ${escHtml(hdr.return_number)} &middot; Generated: ${generatedAt}</span>
</div>
</body></html>`;

    const pdf = await htmlToPdfBuffer(html, { margin: { top: '0mm', bottom: '0mm', left: '0mm', right: '0mm' } });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="disposition-${escHtml(hdr.return_number)}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ success: false, message: err.message });
    next(err);
  }
}

/** GET /api/rep/shop-returns/unloading-sheet/pdf */
async function getUnloadingSheetPdf(req, res, next) {
  try {
    const result = await fetchUnloadingData(req.query);
    const periodLabel = (req.query.startDate && req.query.endDate)
      ? `${req.query.startDate} to ${req.query.endDate}`
      : (req.query.startDate || req.query.endDate || '');

    const html = buildUnloadingSheetHtml(result, { periodLabel });
    const pdf  = await htmlToPdfBuffer(html, { margin: { top: '0mm', bottom: '0mm', left: '0mm', right: '0mm' } });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="unloading-sheet-${Date.now()}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getCatalog,
  listReturns,
  createReturn,
  getReturn,
  getReturnPdf,
  approveReturn,
  rejectReturn,
  deleteReturn,
  handoverReturn,
  processReturn,
  getReturnStock,
  getDispositionPdf,
  getUnloadingSheet,
  getUnloadingSheetPdf,
};
