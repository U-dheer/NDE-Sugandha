const pool = require('../config/db');
const { approveUnloading } = require('../services/loadingSheet.service');
const { buildExcel } = require('../utils/excelBuilder');
const { getSalespersonIdByUserId } = require('../services/invoiceGeneration.service');

/** Draft unloading: admin/warehouse, or the assigned rep (direct or loading-sheet) may edit counts. */
async function assertCanEditDraftUnloading(req, unloadingId, client = pool) {
  const { rows } = await client.query(
    `SELECT u.id, u.status,
            CASE WHEN u.loading_sheet_id IS NULL THEN u.salesperson_id ELSE ls.salesperson_id END AS effective_sp
     FROM unloadings u
     LEFT JOIN loading_sheets ls ON ls.id = u.loading_sheet_id
     WHERE u.id = $1`,
    [unloadingId]
  );
  if (!rows.length) {
    const e = new Error('Not found');
    e.statusCode = 404;
    throw e;
  }
  if (rows[0].status !== 'draft') {
    const e = new Error('Only draft unloadings can be edited');
    e.statusCode = 400;
    throw e;
  }
  const role = req.user.role;
  if (role === 'admin' || role === 'warehouse') return;
  if (role === 'sales_rep' || role === 'agent') {
    const spId = await getSalespersonIdByUserId(req.user.id, client);
    if (spId && Number(rows[0].effective_sp) === Number(spId)) return;
  }
  const e = new Error('You do not have permission to edit this unloading');
  e.statusCode = 403;
  throw e;
}

async function generateUnloadingNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `SELECT COALESCE(MAX(
       CASE WHEN unloading_number ~ ('^UNL-' || $1::text || '-[0-9]{1,6}$')
            THEN CAST(SPLIT_PART(unloading_number, '-', 3) AS INTEGER)
            ELSE 0 END
     ), 0) + 1 AS next_seq
     FROM unloadings
     WHERE EXTRACT(YEAR FROM created_at) = $1::int`,
    [year]
  );
  const seq = rows[0]?.next_seq ?? 1;
  return `UNL-${year}-${seq}`;
}

async function listUnloadings(req, res, next) {
  try {
    const { status } = req.query;
    const params = [];
    const where = [];

    if (status) {
      params.push(status);
      where.push(`u.status = $${params.length}`);
    }

    const spFilter = req.query.salespersonId;
    if (spFilter != null && req.user.role !== 'sales_rep' && req.user.role !== 'agent') {
      const sid = parseInt(String(spFilter), 10);
      if (Number.isFinite(sid)) {
        params.push(sid);
        where.push(`(
          (u.loading_sheet_id IS NULL AND u.salesperson_id = $${params.length})
          OR
          (u.loading_sheet_id IS NOT NULL AND ls.salesperson_id = $${params.length})
        )`);
      }
    }

    // sales_rep / agent can only see their own unloadings
    if (req.user.role === 'sales_rep' || req.user.role === 'agent') {
      const spId = await getSalespersonIdByUserId(req.user.id);
      if (!spId) return res.json({ success: true, unloadings: [] });
      params.push(spId);
      where.push(`(
        (u.loading_sheet_id IS NULL AND u.salesperson_id = $${params.length})
        OR
        (u.loading_sheet_id IS NOT NULL AND ls.salesperson_id = $${params.length})
      )`);
    }

    const sql = `
      SELECT u.id, u.unloading_number, u.loading_sheet_id, u.salesperson_id AS direct_salesperson_id,
             u.status, u.has_discrepancy, u.approved_at, u.created_at,
             ls.sheet_number,
             CASE WHEN u.loading_sheet_id IS NULL THEN u.salesperson_id ELSE ls.salesperson_id END AS effective_salesperson_id,
             CASE WHEN u.loading_sheet_id IS NULL THEN u_dir.full_name ELSE u_ls.full_name END AS salesperson_name
      FROM unloadings u
      LEFT JOIN loading_sheets ls ON ls.id = u.loading_sheet_id
      LEFT JOIN salespersons sp_ls ON sp_ls.id = ls.salesperson_id
      LEFT JOIN users u_ls ON u_ls.id = sp_ls.user_id
      LEFT JOIN salespersons sp_dir ON sp_dir.id = u.salesperson_id
      LEFT JOIN users u_dir ON u_dir.id = sp_dir.user_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY u.created_at DESC
    `;
    const { rows } = await pool.query(sql, params);
    return res.json({ success: true, unloadings: rows });
  } catch (err) {
    next(err);
  }
}

async function getUnloading(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows: u } = await pool.query(
      `SELECT u.*,
              ls.sheet_number,
              CASE WHEN u.loading_sheet_id IS NULL THEN u.salesperson_id ELSE ls.salesperson_id END AS effective_salesperson_id,
              CASE WHEN u.loading_sheet_id IS NULL THEN u_dir.full_name ELSE u_ls.full_name END AS salesperson_name
       FROM unloadings u
       LEFT JOIN loading_sheets ls ON ls.id = u.loading_sheet_id
       LEFT JOIN salespersons sp_ls ON sp_ls.id = ls.salesperson_id
       LEFT JOIN users u_ls ON u_ls.id = sp_ls.user_id
       LEFT JOIN salespersons sp_dir ON sp_dir.id = u.salesperson_id
       LEFT JOIN users u_dir ON u_dir.id = sp_dir.user_id
       WHERE u.id = $1`,
      [id]
    );
    if (u.length === 0) {
      return res.status(404).json({ success: false, message: 'Not found' });
    }
    const row = u[0];
    let can_edit_draft = false;
    if (row.status === 'draft') {
      try {
        await assertCanEditDraftUnloading(req, id);
        can_edit_draft = true;
      } catch {
        can_edit_draft = false;
      }
    }
    const { rows: items } = await pool.query(
      `SELECT ui.id, ui.product_id, ui.qty_returned, p.name AS product_name, p.sku,
              COALESCE(SUM(sb.qty_available), 0) AS rep_stock_available
       FROM unloading_items ui
       JOIN products p ON p.id = ui.product_id
       LEFT JOIN stock_batches sb ON sb.product_id = ui.product_id
         AND sb.store_type = 'rep'
         AND sb.salesperson_id = $2
         AND sb.qty_available > 0
       WHERE ui.unloading_id = $1
       GROUP BY ui.id, ui.product_id, ui.qty_returned, p.name, p.sku`,
      [id, row.effective_salesperson_id]
    );
    return res.json({ success: true, unloading: { ...row, can_edit_draft }, items });
  } catch (err) {
    next(err);
  }
}

async function createUnloading(req, res, next) {
  const { loadingSheetId, salespersonId, items, notes } = req.body;

  // ── Direct stock unloading (from rep's current stock balance) ──
  if (!loadingSheetId && salespersonId) {
    const { rows: repStock } = await pool.query(
      `SELECT sb.product_id, SUM(sb.qty_available)::numeric AS total_qty
       FROM stock_batches sb
       WHERE sb.store_type = 'rep' AND sb.salesperson_id = $1 AND sb.qty_available > 0
       GROUP BY sb.product_id`,
      [salespersonId]
    );
    if (repStock.length === 0) {
      return res.status(400).json({ success: false, message: 'This rep has no stock to unload' });
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const num = await generateUnloadingNumber(client);
      const { rows: ins } = await client.query(
        `INSERT INTO unloadings (unloading_number, salesperson_id, status, notes, created_by)
         VALUES ($1, $2, 'draft', $3, $4)
         RETURNING id, unloading_number, salesperson_id, status, created_at`,
        [num, salespersonId, notes || null, req.user.id]
      );
      const uid = ins[0].id;
      const byProduct = new Map((items || []).map((x) => [x.productId, x.qtyReturned]));
      for (const stock of repStock) {
        const ret = byProduct.has(stock.product_id) ? Number(byProduct.get(stock.product_id)) : Number(stock.total_qty);
        await client.query(
          `INSERT INTO unloading_items (unloading_id, product_id, qty_returned) VALUES ($1, $2, $3)`,
          [uid, stock.product_id, ret]
        );
      }
      await client.query('COMMIT');
      return res.status(201).json({ success: true, unloading: ins[0] });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      next(err);
    } finally {
      client.release();
    }
    return;
  }

  // ── Loading-sheet-based unloading (existing flow) ──
  const { rows: ls } = await pool.query(`SELECT id, status FROM loading_sheets WHERE id = $1`, [loadingSheetId]);
  if (ls.length === 0) {
    return res.status(404).json({ success: false, message: 'Loading sheet not found' });
  }
  if (ls[0].status !== 'approved') {
    return res.status(400).json({ success: false, message: 'Loading sheet must be approved first' });
  }

  const { rows: existing } = await pool.query(`SELECT id FROM unloadings WHERE loading_sheet_id = $1`, [loadingSheetId]);
  if (existing.length > 0) {
    return res.status(409).json({
      success: false,
      message: 'An unloading already exists for this loading sheet',
      unloadingId: existing[0].id,
    });
  }

  const { rows: litems } = await pool.query(
    `SELECT product_id, quantity_loaded FROM loading_sheet_items WHERE loading_sheet_id = $1`,
    [loadingSheetId]
  );
  if (litems.length === 0) {
    return res.status(400).json({ success: false, message: 'Loading sheet has no items' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const num = await generateUnloadingNumber(client);
    const { rows: ins } = await client.query(
      `INSERT INTO unloadings (unloading_number, loading_sheet_id, status, notes, created_by)
       VALUES ($1, $2, 'draft', $3, $4)
       RETURNING id, unloading_number, loading_sheet_id, status, created_at`,
      [num, loadingSheetId, notes || null, req.user.id]
    );
    const uid = ins[0].id;
    const byProduct = new Map((items || []).map((x) => [x.productId, x.qtyReturned]));
    for (const li of litems) {
      const ret = byProduct.has(li.product_id) ? Number(byProduct.get(li.product_id)) : 0;
      await client.query(
        `INSERT INTO unloading_items (unloading_id, product_id, qty_returned) VALUES ($1, $2, $3)`,
        [uid, li.product_id, ret]
      );
    }
    await client.query('COMMIT');
    return res.status(201).json({ success: true, unloading: ins[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function updateUnloadingItems(req, res, next) {
  const id = parseInt(req.params.id, 10);
  const { items } = req.body;

  try {
    await assertCanEditDraftUnloading(req, id);
  } catch (err) {
    const st = err.statusCode || 500;
    return res.status(st).json({ success: false, message: err.message });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const line of items || []) {
      await client.query(
        `UPDATE unloading_items SET qty_returned = $3
         WHERE unloading_id = $1 AND product_id = $2`,
        [id, line.productId, line.qtyReturned]
      );
    }
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Unloading items updated' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function approveUnloadingHandler(req, res, next) {
  const client = await pool.connect();
  try {
    const id = parseInt(req.params.id, 10);
    await client.query('BEGIN');
    await approveUnloading(client, id, req.user.id);
    await client.query('COMMIT');
    return res.json({ success: true, message: 'Unloading approved; returned stock added to finished goods store with SR serial numbers.' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    const status = err.statusCode || 500;
    return res.status(status).json({ success: false, message: err.message });
  } finally {
    client.release();
  }
}

async function cancelUnloading(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows } = await pool.query(
      `UPDATE unloadings SET status = 'cancelled', updated_at = NOW()
       WHERE id = $1 AND status = 'draft' RETURNING id`,
      [id]
    );
    if (rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Only draft unloadings can be cancelled' });
    }
    return res.json({ success: true, message: 'Unloading cancelled' });
  } catch (err) {
    next(err);
  }
}

async function exportRepWiseReportXlsx(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT
         CASE WHEN u.loading_sheet_id IS NULL THEN u_dir.full_name ELSE u_ls.full_name END AS rep_name,
         u.unloading_number, u.status, u.created_at,
         ls.sheet_number,
         p.name AS product_name, p.sku, ui.qty_returned AS count_physical
       FROM unloadings u
       LEFT JOIN loading_sheets ls ON ls.id = u.loading_sheet_id
       LEFT JOIN salespersons sp_ls ON sp_ls.id = ls.salesperson_id
       LEFT JOIN users u_ls ON u_ls.id = sp_ls.user_id
       LEFT JOIN salespersons sp_dir ON sp_dir.id = u.salesperson_id
       LEFT JOIN users u_dir ON u_dir.id = sp_dir.user_id
       JOIN unloading_items ui ON ui.unloading_id = u.id
       JOIN products p ON p.id = ui.product_id
       ORDER BY rep_name ASC, u.created_at DESC, p.name ASC`
    );

    const buf = await buildExcel({
      reportTitle: 'Rep Wise Full Unloading Report',
      sheetName:   'Unloading Report',
      columns:     ['Rep', 'Unloading #', 'Status', 'Date', 'Product', 'SKU', 'Count (Returned)'],
      keys:        ['rep_name', 'unloading_number', 'status', 'created_at', 'product_name', 'sku', 'count_physical'],
      rows,
      numberCols:  ['count_physical'],
      dateCols:    ['created_at'],
      colWidths:   { 0: 22, 1: 16, 2: 12, 3: 14, 4: 30, 5: 12, 6: 16 },
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="rep-wise-unloading-report.xlsx"');
    return res.status(200).send(buf);
  } catch (err) {
    next(err);
  }
}

async function exportUnloadingXlsx(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows: u } = await pool.query(
      `SELECT u.unloading_number, u.status, u.created_at, u.notes,
              CASE WHEN u.loading_sheet_id IS NULL THEN u_dir.full_name ELSE u_ls.full_name END AS salesperson_name,
              ls.sheet_number
       FROM unloadings u
       LEFT JOIN loading_sheets ls ON ls.id = u.loading_sheet_id
       LEFT JOIN salespersons sp_ls ON sp_ls.id = ls.salesperson_id
       LEFT JOIN users u_ls ON u_ls.id = sp_ls.user_id
       LEFT JOIN salespersons sp_dir ON sp_dir.id = u.salesperson_id
       LEFT JOIN users u_dir ON u_dir.id = sp_dir.user_id
       WHERE u.id = $1`,
      [id]
    );
    if (u.length === 0) return res.status(404).json({ success: false, message: 'Not found' });

    const unl = u[0];
    const { rows: items } = await pool.query(
      `SELECT p.name AS product_name, p.sku, ui.qty_returned AS count_physical,
              COALESCE(SUM(sb.qty_available), 0)::numeric AS in_stock_system
       FROM unloading_items ui
       JOIN products p ON p.id = ui.product_id
       LEFT JOIN stock_batches sb ON sb.product_id = ui.product_id AND sb.store_type = 'rep'
         AND sb.qty_available > 0
       WHERE ui.unloading_id = $1
       GROUP BY p.name, p.sku, ui.qty_returned`,
      [id]
    );

    const exportRows = items.map(i => ({
      ...i,
      status: (Number(i.count_physical) - Number(i.in_stock_system)).toFixed(3),
    }));

    const buf = await buildExcel({
      reportTitle: `Unloading ${unl.unloading_number} — ${unl.salesperson_name || ''}`,
      sheetName:   'Unloading',
      columns:     ['Product', 'SKU', 'In Stock (System)', 'Count (Physical)', 'Status'],
      keys:        ['product_name', 'sku', 'in_stock_system', 'count_physical', 'status'],
      rows:        exportRows,
      numberCols:  ['in_stock_system', 'count_physical'],
      colWidths:   { 0: 32, 1: 12, 2: 18, 3: 18, 4: 12 },
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${unl.unloading_number}.xlsx"`);
    return res.status(200).send(buf);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listUnloadings,
  getUnloading,
  createUnloading,
  updateUnloadingItems,
  approveUnloadingHandler,
  cancelUnloading,
  exportUnloadingXlsx,
  exportRepWiseReportXlsx,
};
