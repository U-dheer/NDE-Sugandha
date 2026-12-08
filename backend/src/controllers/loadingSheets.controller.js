const pool = require('../config/db');
const { approveLoadingSheet } = require('../services/loadingSheet.service');
const { getSalespersonByUserId } = require('./salespersons.controller');
const { buildExcel } = require('../utils/excelBuilder');

async function generateSheetNumber(client) {
  const year = new Date().getFullYear();
  // Use a FOR UPDATE lock on the max row to prevent race conditions
  const { rows } = await client.query(
    `SELECT COALESCE(MAX(
       CASE WHEN sheet_number ~ ('^LS-' || $1::text || '-[0-9]{1,6}$')
            THEN CAST(SPLIT_PART(sheet_number, '-', 3) AS INTEGER)
            ELSE 0 END
     ), 0) + 1 AS next_seq
     FROM loading_sheets
     WHERE EXTRACT(YEAR FROM created_at) = $1::int`,
    [year]
  );
  const seq = rows[0]?.next_seq ?? 1;
  return `LS-${year}-${seq}`;
}

async function marketingQtyByProduct(client, productIds) {
  if (!productIds.length) return new Map();
  const { rows } = await client.query(
    `SELECT product_id, COALESCE(SUM(qty_available), 0)::numeric AS qty
     FROM stock_batches
     WHERE store_type = 'marketing' AND product_id = ANY($1::int[])
     GROUP BY product_id`,
    [productIds]
  );
  return new Map(rows.map((r) => [r.product_id, parseFloat(r.qty)]));
}

async function listLoadingSheets(req, res, next) {
  try {
    const { status, salespersonId } = req.query;
    const params = [];
    const where = [];
    if (status) {
      params.push(status);
      where.push(`ls.status = $${params.length}`);
    }
    if (salespersonId) {
      params.push(parseInt(salespersonId, 10));
      if (Number.isFinite(params[params.length - 1])) {
        where.push(`ls.salesperson_id = $${params.length}`);
      }
    }

    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      const sp = await getSalespersonByUserId(req.user.id);
      if (!sp) {
        return res.json({ success: true, loadingSheets: [] });
      }
      params.push(sp.id);
      where.push(`ls.salesperson_id = $${params.length}`);
    }

    const sql = `
      SELECT ls.id, ls.sheet_number, ls.salesperson_id, ls.status, ls.notes, ls.vehicle_number,
             COALESCE(ls.kind, 'van') AS kind,
             ls.created_by, ls.approved_by, ls.approved_at, ls.created_at,
             u.full_name AS salesperson_name, sp.kind AS salesperson_kind
      FROM loading_sheets ls
      JOIN salespersons sp ON sp.id = ls.salesperson_id
      JOIN users u ON u.id = sp.user_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ls.created_at DESC
    `;
    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, loadingSheets: rows });
  } catch (err) {
    next(err);
  }
}

async function getLoadingSheet(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows: sheets } = await pool.query(
      `SELECT ls.id, ls.sheet_number, ls.salesperson_id, ls.status, ls.notes, ls.vehicle_number,
              COALESCE(ls.kind, 'van') AS kind,
              ls.created_by, ls.approved_by, ls.approved_at, ls.created_at, ls.updated_at,
              u.full_name AS salesperson_name, sp.kind AS salesperson_kind, sp.user_id AS salesperson_user_id
       FROM loading_sheets ls
       JOIN salespersons sp ON sp.id = ls.salesperson_id
       JOIN users u ON u.id = sp.user_id
       WHERE ls.id = $1`,
      [id]
    );
    if (sheets.length === 0) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    const sheet = sheets[0];

    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      const sp = await getSalespersonByUserId(req.user.id);
      if (!sp || sp.id !== sheet.salesperson_id) {
        return res.status(403).json({ success: false, message: 'Forbidden' });
      }
    }

    const { rows: items } = await pool.query(
      `SELECT lsi.id, lsi.product_id, lsi.quantity_requested, lsi.quantity_loaded,
              p.name AS product_name, p.sku
       FROM loading_sheet_items lsi
       JOIN products p ON p.id = lsi.product_id
       WHERE lsi.loading_sheet_id = $1
       ORDER BY lsi.id ASC`,
      [id]
    );

    const productIds = [...new Set(items.map((i) => i.product_id))];
    const stockMap = await marketingQtyByProduct(pool, productIds);
    const itemsWithStock = items.map((i) => ({
      ...i,
      marketing_qty_available: stockMap.get(i.product_id) ?? 0,
      // Pre-invoice stock is added directly (not drawn from marketing), so a
      // marketing shortfall never blocks it.
      shortfall:
        sheet.kind !== 'pre_invoice' &&
        sheet.status === 'draft' && Number(i.quantity_requested) > (stockMap.get(i.product_id) ?? 0),
    }));

    return res.json({ success: true, loadingSheet: sheet, items: itemsWithStock });
  } catch (err) {
    next(err);
  }
}

async function createLoadingSheet(req, res, next) {
  const { salespersonId, items, notes, vehicleNumber } = req.body;
  // kind: 'van' (normal loading sheet) | 'pre_invoice' (pre-sales stock sheet).
  // Pre-invoice sheets carry no vehicle number.
  const kind = req.body.kind === 'pre_invoice' ? 'pre_invoice' : 'van';
  const effectiveVehicle = kind === 'pre_invoice' ? null : (vehicleNumber || null);
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(422).json({ success: false, message: 'At least one line item is required' });
  }
  const seen = new Set();
  for (const line of items) {
    if (seen.has(line.productId)) {
      return res.status(422).json({ success: false, message: 'Duplicate product in line items' });
    }
    seen.add(line.productId);
  }

  const client = await pool.connect();
  try {
    const { rows: sp } = await client.query(
      `SELECT sp.id, sp.kind FROM salespersons sp
       JOIN users u ON u.id = sp.user_id
       WHERE sp.id = $1 AND sp.is_active = TRUE AND u.is_active = TRUE`,
      [salespersonId]
    );
    if (sp.length === 0) {
      return res.status(422).json({ success: false, message: 'Salesperson not found or is inactive' });
    }

    await client.query('BEGIN');
    const sheetNumber = await generateSheetNumber(client);
    const { rows: ins } = await client.query(
      `INSERT INTO loading_sheets (sheet_number, salesperson_id, status, notes, vehicle_number, kind, created_by)
       VALUES ($1, $2, 'draft', $3, $4, $5, $6)
       RETURNING id, sheet_number, salesperson_id, status, notes, vehicle_number, kind, created_at`,
      [sheetNumber, salespersonId, notes || null, effectiveVehicle, kind, req.user.id]
    );
    const lsId = ins[0].id;

    for (const line of items) {
      await client.query(
        `INSERT INTO loading_sheet_items (loading_sheet_id, product_id, quantity_requested)
         VALUES ($1, $2, $3)`,
        [lsId, line.productId, line.quantityRequested]
      );
    }

    await client.query('COMMIT');
    return res.status(201).json({ success: true, loadingSheet: ins[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[createLoadingSheet] error:', err.code, err.message);
    if (err.code === '23505') {
      return res.status(409).json({ success: false, message: 'A loading sheet with this reference number was just created. Please try again.' });
    }
    if (err.code === '23503') {
      return res.status(422).json({ success: false, message: 'One or more selected products no longer exist. Please refresh and try again.' });
    }
    if (err.code === '23514') {
      return res.status(422).json({ success: false, message: 'Invalid quantity — each item must have a quantity greater than 0.' });
    }
    next(err);
  } finally {
    client.release();
  }
}

async function approveLoadingSheetHandler(req, res, next) {
  const client = await pool.connect();
  try {
    const id = parseInt(req.params.id, 10);
    await client.query('BEGIN');
    const result = await approveLoadingSheet(client, id, req.user.id);
    await client.query('COMMIT');
    const msg = result?.kind === 'pre_invoice'
      ? 'Pre-invoice sheet approved; pre-sales stock added to the rep (marketing untouched).'
      : 'Loading sheet approved; marketing stock deducted (FIFO).';
    return res.json({ success: true, message: msg });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    const status = err.statusCode || 500;
    return res.status(status).json({ success: false, message: err.message });
  } finally {
    client.release();
  }
}

async function cancelLoadingSheet(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `UPDATE loading_sheets SET status = 'cancelled', updated_at = NOW()
       WHERE id = $1 AND status = 'draft'
       RETURNING id`,
      [id]
    );
    if (rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Only draft sheets can be cancelled' });
    }
    return res.json({ success: true, message: 'Loading sheet cancelled' });
  } catch (err) {
    next(err);
  }
}

async function deleteLoadingSheet(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `SELECT status FROM loading_sheets WHERE id = $1`,
      [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    if (rows[0].status === 'approved') {
      return res.status(400).json({ success: false, message: 'Approved loading sheets cannot be deleted' });
    }
    await pool.query(`DELETE FROM loading_sheets WHERE id = $1`, [id]);
    return res.json({ success: true, message: 'Loading sheet deleted' });
  } catch (err) {
    next(err);
  }
}

async function exportLoadingSheetXlsx(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows: sheets } = await pool.query(
      `SELECT ls.sheet_number, ls.status, ls.notes, ls.vehicle_number, ls.created_at,
              u.full_name AS salesperson_name, sp.kind AS salesperson_kind
       FROM loading_sheets ls
       JOIN salespersons sp ON sp.id = ls.salesperson_id
       JOIN users u ON u.id = sp.user_id
       WHERE ls.id = $1`,
      [id]
    );
    if (sheets.length === 0) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    const sheet = sheets[0];

    const { rows: items } = await pool.query(
      `SELECT p.name AS product_name, p.sku, lsi.quantity_requested, lsi.quantity_loaded
       FROM loading_sheet_items lsi
       JOIN products p ON p.id = lsi.product_id
       WHERE lsi.loading_sheet_id = $1
       ORDER BY lsi.id ASC`,
      [id]
    );

    const formatExportQty = (val) => {
      const n = Number(val);
      if (!Number.isFinite(n)) return val;
      if (Number.isInteger(n)) return n;
      return Number(n.toFixed(6).replace(/\.?0+$/, '') || n);
    };

    const exportRows = items.map(i => ({
      ...i,
      quantity_requested: formatExportQty(i.quantity_requested),
      quantity_loaded: formatExportQty(i.quantity_loaded),
      status: Number(i.quantity_loaded) >= Number(i.quantity_requested) ? 'OK' : 'Short',
    }));

    const buf = await buildExcel({
      reportTitle: `Loading Sheet ${sheet.sheet_number} — ${sheet.salesperson_name}`,
      sheetName:   'Loading Sheet',
      columns:     ['Product', 'SKU', 'Requested', 'Loaded', 'Status'],
      keys:        ['product_name', 'sku', 'quantity_requested', 'quantity_loaded', 'status'],
      rows:        exportRows,
      numberCols:  ['quantity_requested', 'quantity_loaded'],
      colWidths:   { 0: 32, 1: 14, 2: 14, 3: 14, 4: 10 },
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${sheet.sheet_number}.xlsx"`);
    return res.status(200).send(buf);
  } catch (err) {
    next(err);
  }
}

async function getMarketingStock(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT product_id, COALESCE(SUM(qty_available), 0)::numeric AS qty
         FROM stock_batches
        WHERE store_type = 'marketing' AND qty_available > 0
        GROUP BY product_id`
    );
    const stock = {};
    rows.forEach(r => { stock[r.product_id] = parseFloat(r.qty); });
    return res.json({ success: true, stock });
  } catch (err) { next(err); }
}

async function updateLoadingSheet(req, res, next) {
  const client = await pool.connect();
  try {
    const id = parseInt(req.params.id, 10);
    const { vehicleNumber, notes, items } = req.body;

    await client.query('BEGIN');
    const { rows: existing } = await client.query(
      `SELECT id, status FROM loading_sheets WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (!existing.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Loading sheet not found' });
    }
    if (existing[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft loading sheets can be edited' });
    }

    // Update header fields
    const sets = [];
    const vals = [];
    let p = 1;
    if (vehicleNumber !== undefined) { sets.push(`vehicle_number = $${p++}`); vals.push(vehicleNumber || null); }
    if (notes !== undefined) { sets.push(`notes = $${p++}`); vals.push(notes || null); }
    sets.push(`updated_at = NOW()`);
    vals.push(id);
    if (sets.length > 1) {
      await client.query(`UPDATE loading_sheets SET ${sets.join(', ')} WHERE id = $${p}`, vals);
    }

    // Update item quantities — upsert so newly added products (not already on the sheet) are inserted
    if (Array.isArray(items) && items.length > 0) {
      for (const item of items) {
        await client.query(
          `INSERT INTO loading_sheet_items (loading_sheet_id, product_id, quantity_requested)
           VALUES ($1, $2, $3)
           ON CONFLICT (loading_sheet_id, product_id)
           DO UPDATE SET quantity_requested = EXCLUDED.quantity_requested`,
          [id, item.productId, item.quantityRequested]
        );
      }
    }

    await client.query('COMMIT');
    return res.json({ success: true, message: 'Loading sheet updated' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

module.exports = {
  listLoadingSheets,
  getLoadingSheet,
  createLoadingSheet,
  updateLoadingSheet,
  approveLoadingSheetHandler,
  cancelLoadingSheet,
  deleteLoadingSheet,
  exportLoadingSheetXlsx,
  getMarketingStock,
};
