const pool = require('../config/db');
const { htmlToPdfBuffer, getLogoDataUri } = require('../services/invoicePdf.service');

async function nextPoNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `INSERT INTO po_number_sequences (year, last_number) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_number = po_number_sequences.last_number + 1
     RETURNING last_number`,
    [year]
  );
  return `PO-${year}-${String(rows[0].last_number).padStart(3, '0')}`;
}

const NEXT_STATUS = {
  draft: ['submitted', 'cancelled'],
  submitted: ['approved', 'cancelled'],
  approved: [],
  cancelled: [],
};

async function listPurchaseOrders(req, res, next) {
  try {
    const { status, supplierId, startDate, endDate } = req.query;
    const params = [];
    const where = [];

    if (status) {
      params.push(status);
      where.push(`po.status = $${params.length}`);
    }
    if (supplierId) {
      params.push(Number(supplierId));
      where.push(`po.supplier_id = $${params.length}`);
    }
    if (startDate) {
      params.push(startDate);
      where.push(`po.created_at::date >= $${params.length}`);
    }
    if (endDate) {
      params.push(endDate);
      where.push(`po.created_at::date <= $${params.length}`);
    }

    const { rows } = await pool.query(
      `SELECT po.id, po.po_number, po.supplier_id, s.name AS supplier_name,
              po.status, po.notes, po.created_at,
              COUNT(poi.id)::int AS item_count,
              SUM(poi.quantity * COALESCE(poi.estimated_unit_cost, 0)) AS total_value
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN purchase_order_items poi ON poi.po_id = po.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       GROUP BY po.id, s.name
       ORDER BY po.created_at DESC`,
      params
    );

    return res.json({ success: true, purchaseOrders: rows });
  } catch (err) {
    next(err);
  }
}

async function getPurchaseOrder(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT po.*,
              s.name AS supplier_name,
              s.contact_person,
              s.phone
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       WHERE po.id = $1`,
      [req.params.id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Purchase order not found' });
    }

    const { rows: items } = await pool.query(
      `SELECT poi.id, poi.product_id, p.name AS product_name, p.unit, poi.quantity, poi.estimated_unit_cost
       FROM purchase_order_items poi
       JOIN products p ON p.id = poi.product_id
       WHERE poi.po_id = $1
       ORDER BY poi.id ASC`,
      [req.params.id]
    );

    const { rows: history } = await pool.query(
      `SELECT from_status, to_status, changed_by, changed_at
       FROM purchase_order_status_history
       WHERE po_id = $1
       ORDER BY changed_at DESC`,
      [req.params.id]
    );

    const { rows: grnRows } = await pool.query(
      `SELECT id, grn_number, status, received_date, created_at
       FROM grn
       WHERE po_id = $1
       ORDER BY created_at DESC`,
      [req.params.id]
    );

    return res.json({ success: true, purchaseOrder: rows[0], items, history, grns: grnRows });
  } catch (err) {
    next(err);
  }
}

async function createPurchaseOrder(req, res, next) {
  const client = await pool.connect();
  try {
    const { supplierId, notes, items } = req.body;
    await client.query('BEGIN');

    const poNumber = await nextPoNumber(client);
    const poRes = await client.query(
      `INSERT INTO purchase_orders (po_number, supplier_id, status, notes, created_by)
       VALUES ($1, $2, 'draft', $3, $4)
       RETURNING id, po_number, supplier_id, status, notes, created_by, created_at`,
      [poNumber, supplierId, notes || null, req.user.id]
    );

    const po = poRes.rows[0];
    for (const item of items) {
      await client.query(
        `INSERT INTO purchase_order_items (po_id, product_id, quantity, estimated_unit_cost)
         VALUES ($1, $2, $3, $4)`,
        [po.id, item.productId, item.quantity, item.estimatedUnitCost || null]
      );
    }

    await client.query(
      `INSERT INTO purchase_order_status_history (po_id, from_status, to_status, changed_by)
       VALUES ($1, $2, $3, $4)`,
      [po.id, null, 'draft', req.user.id]
    );

    await client.query('COMMIT');
    return res.status(201).json({ success: true, message: 'Purchase order created', purchaseOrder: po });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function updatePurchaseOrder(req, res, next) {
  const client = await pool.connect();
  try {
    const { supplierId, notes, items } = req.body;
    await client.query('BEGIN');

    const current = await client.query('SELECT id, status FROM purchase_orders WHERE id = $1', [req.params.id]);
    if (current.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Purchase order not found' });
    }
    if (current.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft purchase orders can be edited' });
    }

    const poRes = await client.query(
      `UPDATE purchase_orders
       SET supplier_id = $2, notes = $3, updated_at = NOW()
       WHERE id = $1
       RETURNING id, po_number, supplier_id, status, notes, updated_at`,
      [req.params.id, supplierId, notes || null]
    );

    await client.query('DELETE FROM purchase_order_items WHERE po_id = $1', [req.params.id]);
    for (const item of items) {
      await client.query(
        `INSERT INTO purchase_order_items (po_id, product_id, quantity, estimated_unit_cost)
         VALUES ($1, $2, $3, $4)`,
        [req.params.id, item.productId, item.quantity, item.estimatedUnitCost || null]
      );
    }

    await client.query('COMMIT');
    return res.json({ success: true, message: 'Purchase order updated', purchaseOrder: poRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function transitionPurchaseOrder(req, res, next) {
  const client = await pool.connect();
  try {
    const { toStatus } = req.body;
    await client.query('BEGIN');

    const poRes = await client.query('SELECT id, status FROM purchase_orders WHERE id = $1', [req.params.id]);
    if (poRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Purchase order not found' });
    }

    const fromStatus = poRes.rows[0].status;
    if (!NEXT_STATUS[fromStatus]?.includes(toStatus)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: `Invalid status transition: ${fromStatus} -> ${toStatus}` });
    }

    const updateSql = toStatus === 'approved'
      ? `UPDATE purchase_orders SET status = $2, approved_by = $3, approved_at = NOW(), updated_at = NOW() WHERE id = $1 RETURNING *`
      : `UPDATE purchase_orders SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *`;
    const params = toStatus === 'approved'
      ? [req.params.id, toStatus, req.user.id]
      : [req.params.id, toStatus];

    const updated = await client.query(updateSql, params);
    await client.query(
      `INSERT INTO purchase_order_status_history (po_id, from_status, to_status, changed_by)
       VALUES ($1, $2, $3, $4)`,
      [req.params.id, fromStatus, toStatus, req.user.id]
    );

    await client.query('COMMIT');
    return res.json({ success: true, message: 'Purchase order status updated', purchaseOrder: updated.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

async function deletePurchaseOrder(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, status FROM purchase_orders WHERE id = $1`, [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, message: 'Purchase order not found' });
    if (!['draft', 'cancelled'].includes(rows[0].status)) {
      return res.status(409).json({ success: false, message: 'Only draft or cancelled orders can be deleted.' });
    }
    await pool.query(`DELETE FROM purchase_orders WHERE id = $1`, [req.params.id]);
    return res.json({ success: true, message: 'Purchase order deleted' });
  } catch (err) { next(err); }
}

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** GET /purchase-orders/:id/pdf */
async function getPurchaseOrderPdf(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT po.*, s.name AS supplier_name, s.contact_person, s.phone, s.email
         FROM purchase_orders po
         JOIN suppliers s ON s.id = po.supplier_id
        WHERE po.id = $1`,
      [req.params.id]
    );
    if (!rows.length) return res.status(404).json({ success: false, message: 'Purchase order not found' });
    const po = rows[0];

    const { rows: items } = await pool.query(
      `SELECT poi.id, p.name AS product_name, p.sku, p.unit,
              poi.quantity, poi.estimated_unit_cost
         FROM purchase_order_items poi
         JOIN products p ON p.id = poi.product_id
        WHERE poi.po_id = $1
        ORDER BY poi.id ASC`,
      [req.params.id]
    );

    const grandTotal = items.reduce((s, i) => s + Number(i.quantity) * (Number(i.estimated_unit_cost) || 0), 0);
    const r2f = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fmtDate = (v) => v ? new Date(v).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
    const logoSrc = getLogoDataUri();

    const statusColor = { draft: '#94a3b8', submitted: '#3b82f6', approved: '#16a34a', cancelled: '#ef4444' }[po.status] || '#94a3b8';

    const itemRows = items.map((i, idx) => {
      const lineTotal = Number(i.quantity) * (Number(i.estimated_unit_cost) || 0);
      return `<tr style="background:${idx % 2 === 0 ? '#fff' : '#f8fafc'}">
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0">${esc(i.product_name)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;font-size:11px" class="mono">${esc(i.sku || '—')}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right" class="mono">${r2f(i.quantity)}${i.unit ? ' ' + esc(i.unit) : ''}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right" class="mono">${i.estimated_unit_cost != null ? 'Rs. ' + r2f(i.estimated_unit_cost) : '—'}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700" class="mono">${i.estimated_unit_cost != null ? 'Rs. ' + r2f(lineTotal) : '—'}</td>
      </tr>`;
    }).join('');

    const generatedAt = new Date().toLocaleString('en-GB', {
      timeZone: 'Asia/Colombo', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true,
    });

    const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Purchase Order ${esc(po.po_number)}</title>
<style>
@page{size:A4;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#1e293b;background:#fff}
.mono{font-family:'Courier New',monospace}
.page{padding:30px 36px 28px}
.header{display:flex;justify-content:space-between;align-items:flex-start;padding-bottom:20px;border-bottom:3px solid #1e293b;margin-bottom:22px}
.brand{display:flex;align-items:center;gap:14px}
.logo{width:60px;height:auto}
.brand-name{font-size:18px;font-weight:900;color:#1e293b;line-height:1.1}
.brand-sub{font-size:9px;color:#64748b;letter-spacing:1.2px;text-transform:uppercase;margin-top:2px}
.doc-title{text-align:right}
.doc-label{font-size:22px;font-weight:900;letter-spacing:-0.5px;color:#1e293b}
.doc-number{font-size:13px;font-weight:700;color:#3b82f6;margin-top:4px}
.doc-gen{font-size:9px;color:#94a3b8;margin-top:3px}
.meta-grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:24px}
.meta-block{}
.meta-label{font-size:9px;font-weight:700;color:#94a3b8;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:4px}
.meta-value{font-size:12px;font-weight:600;color:#1e293b}
.meta-sub{font-size:11px;color:#64748b;margin-top:1px}
.status-badge{display:inline-block;padding:3px 10px;border-radius:99px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;color:#fff;background:${statusColor}}
table.items{width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:6px;overflow:hidden}
table.items thead tr{background:#1e293b;color:#fff}
table.items thead th{padding:9px 12px;font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;text-align:left}
table.items thead th.r{text-align:right}
.total-row{background:#f0f7ff !important}
.total-row td{font-weight:700;font-size:13px;color:#1e3a5f;border-top:2px solid #1e293b !important}
.sigs{display:grid;grid-template-columns:1fr 1fr 1fr;gap:48px;margin-top:40px}
.sig{border-top:1px solid #94a3b8;padding-top:6px;font-size:9.5px;color:#64748b;text-align:center}
.footer{margin-top:20px;font-size:8.5px;color:#94a3b8;border-top:1px solid #e2e8f0;padding-top:8px;text-align:center}
</style></head>
<body><div class="page">
<div class="header">
  <div class="brand">
    <img src="${logoSrc}" alt="NDE" class="logo"/>
    <div>
      <div class="brand-name">NDE</div>
      <div class="brand-sub">ERP System</div>
    </div>
  </div>
  <div class="doc-title">
    <div class="doc-label">PURCHASE ORDER</div>
    <div class="doc-number">${esc(po.po_number)}</div>
    <div class="doc-gen">Generated: ${generatedAt}</div>
  </div>
</div>

<div class="meta-grid">
  <div class="meta-block">
    <div class="meta-label">Supplier</div>
    <div class="meta-value">${esc(po.supplier_name)}</div>
    ${po.contact_person ? `<div class="meta-sub">${esc(po.contact_person)}</div>` : ''}
    ${po.phone ? `<div class="meta-sub">${esc(po.phone)}</div>` : ''}
    ${po.email ? `<div class="meta-sub">${esc(po.email)}</div>` : ''}
  </div>
  <div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:14px">
      <div class="meta-block">
        <div class="meta-label">PO Date</div>
        <div class="meta-value">${fmtDate(po.created_at)}</div>
      </div>
      <div class="meta-block">
        <div class="meta-label">Status</div>
        <div><span class="status-badge">${esc(po.status)}</span></div>
      </div>
      ${po.approved_at ? `
      <div class="meta-block">
        <div class="meta-label">Approved On</div>
        <div class="meta-value">${fmtDate(po.approved_at)}</div>
      </div>` : ''}
    </div>
    ${po.notes ? `<div style="margin-top:12px;padding:8px 12px;background:#f8fafc;border-left:3px solid #3b82f6;border-radius:3px;font-size:11px;color:#475569;font-style:italic">${esc(po.notes)}</div>` : ''}
  </div>
</div>

<table class="items">
  <thead><tr>
    <th>Product</th>
    <th>SKU</th>
    <th class="r">Qty</th>
    <th class="r">Unit Cost</th>
    <th class="r">Total</th>
  </tr></thead>
  <tbody>
    ${itemRows}
    <tr class="total-row">
      <td colspan="4" style="padding:10px 12px;text-align:right;font-size:12px;font-weight:700;color:#475569">Grand Total</td>
      <td style="padding:10px 12px;text-align:right" class="mono">Rs. ${r2f(grandTotal)}</td>
    </tr>
  </tbody>
</table>

<div class="sigs">
  <div class="sig">Prepared By</div>
  <div class="sig">Approved By</div>
  <div class="sig">Received By</div>
</div>

<div class="footer">9C, Maharagammedda, Menikhinna &middot; Hot Line: (75) 361 7751 &middot; Computer-generated document</div>
</div></body></html>`;

    const pdf = await htmlToPdfBuffer(html, {
      margin: { top: '0mm', bottom: '0mm', left: '0mm', right: '0mm' },
    });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${po.po_number}.pdf"`);
    return res.send(pdf);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listPurchaseOrders,
  getPurchaseOrder,
  createPurchaseOrder,
  updatePurchaseOrder,
  transitionPurchaseOrder,
  deletePurchaseOrder,
  getPurchaseOrderPdf,
};
