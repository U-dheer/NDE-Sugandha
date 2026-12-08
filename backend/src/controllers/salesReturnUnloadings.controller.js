const pool = require('../config/db');

const FINISHED_GOODS = 'finished_goods';

async function generateSruNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `INSERT INTO sru_sequences (year, last_number) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_number = sru_sequences.last_number + 1
     RETURNING last_number`,
    [year]
  );
  const n = rows[0].last_number;
  return `SRU-${year}-${String(n).padStart(5, '0')}`;
}

async function listSrus(req, res, next) {
  try {
    const { status } = req.query;
    const where = [];
    const params = [];

    if (status) {
      params.push(status);
      where.push(`sru.status = $${params.length}`);
    }
    if (req.query.salespersonId != null) {
      const sid = parseInt(String(req.query.salespersonId), 10);
      if (Number.isFinite(sid)) {
        params.push(sid);
        where.push(`sru.salesperson_id = $${params.length}`);
      }
    }

    const { rows } = await pool.query(
      `SELECT sru.id, sru.sru_number, sru.status, sru.notes, sru.created_at, sru.approved_at,
              sp.id AS salesperson_id, u.full_name AS salesperson_name,
              COUNT(i.id)::int AS item_count
       FROM sales_return_unloadings sru
       JOIN salespersons sp ON sp.id = sru.salesperson_id
       JOIN users u ON u.id = sp.user_id
       LEFT JOIN sales_return_unloading_items i ON i.sru_id = sru.id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       GROUP BY sru.id, sp.id, u.full_name
       ORDER BY sru.created_at DESC`,
      params
    );
    return res.json({ success: true, srus: rows });
  } catch (err) {
    next(err);
  }
}

async function getSru(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rows: sru } = await pool.query(
      `SELECT sru.id, sru.sru_number, sru.status, sru.notes, sru.created_at, sru.approved_at,
              sp.id AS salesperson_id, u.full_name AS salesperson_name,
              ab.full_name AS approved_by_name, cb.full_name AS created_by_name
       FROM sales_return_unloadings sru
       JOIN salespersons sp ON sp.id = sru.salesperson_id
       JOIN users u ON u.id = sp.user_id
       LEFT JOIN users ab ON ab.id = sru.approved_by
       LEFT JOIN users cb ON cb.id = sru.created_by
       WHERE sru.id = $1`,
      [id]
    );
    if (!sru.length) return res.status(404).json({ success: false, message: 'SRU not found' });

    const { rows: items } = await pool.query(
      `SELECT i.id, i.product_id, i.qty_returned, i.reason,
              p.name AS product_name, p.sku
       FROM sales_return_unloading_items i
       JOIN products p ON p.id = i.product_id
       WHERE i.sru_id = $1
       ORDER BY p.name ASC`,
      [id]
    );
    return res.json({ success: true, sru: sru[0], items });
  } catch (err) {
    next(err);
  }
}

async function createSru(req, res, next) {
  const { salespersonId, notes, items } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ success: false, message: 'At least one item is required' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Validate salesperson exists
    const { rows: sp } = await client.query(
      `SELECT id FROM salespersons WHERE id = $1 AND is_active = TRUE`,
      [salespersonId]
    );
    if (!sp.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Salesperson not found' });
    }

    const sruNumber = await generateSruNumber(client);
    const { rows: ins } = await client.query(
      `INSERT INTO sales_return_unloadings (sru_number, salesperson_id, status, notes, created_by)
       VALUES ($1, $2, 'draft', $3, $4)
       RETURNING id, sru_number, status, created_at`,
      [sruNumber, salespersonId, notes || null, req.user.id]
    );
    const sruId = ins[0].id;

    for (const item of items) {
      const qty = Number(item.qtyReturned);
      if (!qty || qty <= 0) continue;
      await client.query(
        `INSERT INTO sales_return_unloading_items (sru_id, product_id, qty_returned, reason)
         VALUES ($1, $2, $3, $4)`,
        [sruId, item.productId, qty, item.reason || null]
      );
    }

    await client.query('COMMIT');
    return res.status(201).json({ success: true, sru: ins[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function updateSruItems(req, res, next) {
  const id = parseInt(req.params.id, 10);
  const { items, notes } = req.body;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: sru } = await client.query(
      `SELECT id, status FROM sales_return_unloadings WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (!sru.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'SRU not found' });
    }
    if (sru[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft SRUs can be edited' });
    }

    if (notes !== undefined) {
      await client.query(`UPDATE sales_return_unloadings SET notes = $2 WHERE id = $1`, [id, notes || null]);
    }

    if (Array.isArray(items)) {
      await client.query(`DELETE FROM sales_return_unloading_items WHERE sru_id = $1`, [id]);
      for (const item of items) {
        const qty = Number(item.qtyReturned);
        if (!qty || qty <= 0) continue;
        await client.query(
          `INSERT INTO sales_return_unloading_items (sru_id, product_id, qty_returned, reason)
           VALUES ($1, $2, $3, $4)`,
          [id, item.productId, qty, item.reason || null]
        );
      }
    }

    await client.query('COMMIT');
    return res.json({ success: true, message: 'SRU updated' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function approveSru(req, res, next) {
  const id = parseInt(req.params.id, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: sru } = await client.query(
      `SELECT id, sru_number, status FROM sales_return_unloadings WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (!sru.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'SRU not found' });
    }
    if (sru[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft SRUs can be approved' });
    }

    const { rows: items } = await client.query(
      `SELECT i.product_id, i.qty_returned,
              COALESCE(p.product_cost, p.default_selling_price, 0)::numeric AS unit_cost
       FROM sales_return_unloading_items i
       JOIN products p ON p.id = i.product_id
       WHERE i.sru_id = $1`,
      [id]
    );
    if (!items.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'SRU has no items' });
    }

    // Add each returned product to finished_goods stock with actual product cost
    for (const item of items) {
      const batchNo = `${sru[0].sru_number}-P${item.product_id}`;
      await client.query(
        `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price)
         VALUES ($1, $2, $3, $4, $5)`,
        [item.product_id, batchNo, FINISHED_GOODS, item.qty_returned, item.unit_cost]
      );
    }

    await client.query(
      `UPDATE sales_return_unloadings
       SET status = 'approved', approved_by = $2, approved_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [id, req.user.id]
    );

    await client.query('COMMIT');
    return res.json({
      success: true,
      message: `SRU ${sru[0].sru_number} approved — ${items.length} product(s) added to Finished Goods stock.`,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function cancelSru(req, res, next) {
  try {
    const id = parseInt(req.params.id, 10);
    const { rowCount } = await pool.query(
      `UPDATE sales_return_unloadings SET status = 'cancelled', updated_at = NOW()
       WHERE id = $1 AND status = 'draft'`,
      [id]
    );
    if (!rowCount) return res.status(400).json({ success: false, message: 'Only draft SRUs can be cancelled' });
    return res.json({ success: true, message: 'SRU cancelled' });
  } catch (err) {
    next(err);
  }
}

module.exports = { listSrus, getSru, createSru, updateSruItems, approveSru, cancelSru };
