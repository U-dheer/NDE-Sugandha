const pool = require('../config/db');
const { insertOpeningStockBatches, toIsoDateOnly } = require('../services/openingStockBulk.service');

async function replaceDocumentItems(client, documentId, items) {
  await client.query('DELETE FROM opening_stock_document_items WHERE document_id = $1', [documentId]);
  let lineOrder = 0;
  for (const row of items) {
    await client.query(
      `INSERT INTO opening_stock_document_items
        (document_id, product_id, batch_no, qty_available, cost_price, expiry_date, line_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        documentId,
        row.productId,
        row.batchNo?.trim() || null,
        row.qtyAvailable,
        row.costPrice,
        row.expiryDate || null,
        lineOrder,
      ]
    );
    lineOrder += 1;
  }
}

async function listOpeningStockDocuments(req, res, next) {
  try {
    const { status } = req.query;
    const params = [];
    let where = '1=1';
    if (status) {
      params.push(status);
      where += ` AND d.status = $${params.length}`;
    }
    const { rows } = await pool.query(
      `SELECT d.*,
              uc.full_name AS created_by_name,
              ua.full_name AS approved_by_name,
              (SELECT COUNT(*)::int FROM opening_stock_document_items i WHERE i.document_id = d.id) AS item_count
       FROM opening_stock_documents d
       JOIN users uc ON uc.id = d.created_by
       LEFT JOIN users ua ON ua.id = d.approved_by
       WHERE ${where}
       ORDER BY d.created_at DESC`,
      params
    );
    return res.json({ success: true, documents: rows });
  } catch (err) {
    next(err);
  }
}

async function getOpeningStockDocument(req, res, next) {
  try {
    const id = Number(req.params.id);
    const docRes = await pool.query(
      `SELECT d.*,
              uc.full_name AS created_by_name,
              ua.full_name AS approved_by_name,
              ux.full_name AS cancelled_by_name
       FROM opening_stock_documents d
       JOIN users uc ON uc.id = d.created_by
       LEFT JOIN users ua ON ua.id = d.approved_by
       LEFT JOIN users ux ON ux.id = d.cancelled_by
       WHERE d.id = $1`,
      [id]
    );
    if (docRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Opening stock document not found' });
    }
    const itemsRes = await pool.query(
      `SELECT i.id, i.product_id, i.batch_no, i.qty_available, i.cost_price, i.expiry_date, i.line_order,
              p.name AS product_name, p.sku AS product_sku, p.unit AS product_unit
       FROM opening_stock_document_items i
       JOIN products p ON p.id = i.product_id
       WHERE i.document_id = $1
       ORDER BY i.line_order ASC, i.id ASC`,
      [id]
    );
    return res.json({ success: true, document: docRes.rows[0], items: itemsRes.rows });
  } catch (err) {
    next(err);
  }
}

async function createOpeningStockDocument(req, res, next) {
  const client = await pool.connect();
  try {
    const { storeType, notes, jobNo, items = [] } = req.body;
    await client.query('BEGIN');
    const ins = await client.query(
      `INSERT INTO opening_stock_documents (status, store_type, notes, job_no, created_by)
       VALUES ('draft', $1, $2, $3, $4)
       RETURNING *`,
      [storeType, notes?.trim() || null, jobNo?.trim() || null, req.user.id]
    );
    const doc = ins.rows[0];
    if (Array.isArray(items) && items.length > 0) {
      await replaceDocumentItems(client, doc.id, items);
    }
    await client.query('COMMIT');
    return res.status(201).json({ success: true, document: doc });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function updateOpeningStockDocument(req, res, next) {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    const { storeType, notes, jobNo, items = [] } = req.body;

    await client.query('BEGIN');
    const lock = await client.query(
      `SELECT * FROM opening_stock_documents WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (lock.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Opening stock document not found' });
    }
    if (lock.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft documents can be edited' });
    }

    await client.query(
      `UPDATE opening_stock_documents
       SET store_type = $1, notes = $2, job_no = $3, updated_at = NOW()
       WHERE id = $4`,
      [storeType, notes?.trim() || null, jobNo?.trim() || null, id]
    );
    await replaceDocumentItems(client, id, Array.isArray(items) ? items : []);

    const { rows } = await client.query(`SELECT * FROM opening_stock_documents WHERE id = $1`, [id]);
    await client.query('COMMIT');
    return res.json({ success: true, document: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function submitOpeningStockDocument(req, res, next) {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    await client.query('BEGIN');
    const lock = await client.query(
      `SELECT * FROM opening_stock_documents WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (lock.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Opening stock document not found' });
    }
    if (lock.rows[0].status !== 'draft') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft documents can be submitted' });
    }

    const cnt = await client.query(
      `SELECT COUNT(*)::int AS c FROM opening_stock_document_items WHERE document_id = $1`,
      [id]
    );
    if (Number(cnt.rows[0].c) < 1) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Add at least one line item before submitting for approval' });
    }

    await client.query(
      `UPDATE opening_stock_documents
       SET status = 'pending_approval', submitted_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [id]
    );
    const { rows } = await client.query(`SELECT * FROM opening_stock_documents WHERE id = $1`, [id]);
    await client.query('COMMIT');
    return res.json({ success: true, document: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function approveOpeningStockDocument(req, res, next) {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    await client.query('BEGIN');
    const lock = await client.query(
      `SELECT * FROM opening_stock_documents WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (lock.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Opening stock document not found' });
    }
    const doc = lock.rows[0];
    if (doc.status !== 'pending_approval') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only pending documents can be approved' });
    }

    const itemsRes = await client.query(
      `SELECT product_id, batch_no, qty_available, cost_price, expiry_date
       FROM opening_stock_document_items
       WHERE document_id = $1
       ORDER BY line_order ASC, id ASC`,
      [id]
    );
    const items = itemsRes.rows.map((r) => ({
      productId: Number(r.product_id),
      batchNo: r.batch_no,
      qtyAvailable: Number(r.qty_available),
      costPrice: Number(r.cost_price),
      expiryDate: toIsoDateOnly(r.expiry_date),
    }));

    let created;
    try {
      created = await insertOpeningStockBatches(client, { storeType: doc.store_type, items });
    } catch (e) {
      await client.query('ROLLBACK');
      if (e.statusCode === 404) {
        return res.status(404).json({ success: false, message: e.message });
      }
      throw e;
    }

    await client.query(
      `UPDATE opening_stock_documents
       SET status = 'approved', approved_at = NOW(), approved_by = $2, updated_at = NOW()
       WHERE id = $1`,
      [id, req.user.id]
    );

    await client.query(
      `INSERT INTO activity_log (action, entity_type, entity_id, user_id, details)
       VALUES ('opening_stock_approved', 'opening_stock_document', $1, $2, $3)`,
      [
        id,
        req.user.id,
        JSON.stringify({
          storeType: doc.store_type,
          notes: doc.notes,
          jobNo: doc.job_no,
          batchCount: created.length,
          firstStockBatchId: created[0]?.id,
        }),
      ]
    );

    await client.query('COMMIT');
    return res.json({
      success: true,
      message: `${created.length} stock batch${created.length !== 1 ? 'es' : ''} created`,
      batches: created,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

async function cancelOpeningStockDocument(req, res, next) {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    const reason = (req.body?.reason || '').trim() || null;

    await client.query('BEGIN');
    const lock = await client.query(
      `SELECT * FROM opening_stock_documents WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (lock.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Opening stock document not found' });
    }
    const doc = lock.rows[0];
    if (doc.status !== 'draft' && doc.status !== 'pending_approval') {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Only draft or pending documents can be cancelled' });
    }

    await client.query(
      `UPDATE opening_stock_documents
       SET status = 'cancelled',
           cancelled_at = NOW(),
           cancelled_by = $2,
           cancel_reason = $3,
           updated_at = NOW()
       WHERE id = $1`,
      [id, req.user.id, reason]
    );

    const { rows } = await client.query(`SELECT * FROM opening_stock_documents WHERE id = $1`, [id]);
    await client.query('COMMIT');
    return res.json({ success: true, document: rows[0] });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

module.exports = {
  listOpeningStockDocuments,
  getOpeningStockDocument,
  createOpeningStockDocument,
  updateOpeningStockDocument,
  submitOpeningStockDocument,
  approveOpeningStockDocument,
  cancelOpeningStockDocument,
};
