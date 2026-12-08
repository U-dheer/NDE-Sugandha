const pool = require('../../config/db');
const { trimStr, mapRow, parseNum, parseDate, parseStoreType } = require('./importHelpers');

function errorsForRow(rowIndex, errs) {
  return errs.map((e) => ({ rowIndex, field: e.field, message: e.message }));
}

async function validateRows(mappedRows, client = pool) {
  const errors = [];
  const seenKeys = new Set();

  for (let i = 0; i < mappedRows.length; i++) {
    const row = mappedRows[i] || {};
    const rowErrs = [];

    const sku = trimStr(row.product_sku).toUpperCase();
    const pid = row.product_id != null && trimStr(row.product_id) !== '' ? parseInt(String(row.product_id), 10) : null;

    if (!sku && (!pid || !Number.isFinite(pid))) {
      rowErrs.push({ field: 'product_sku', message: 'product_sku or product_id is required' });
    }

    const batchNo = trimStr(row.batch_no);
    if (!batchNo) rowErrs.push({ field: 'batch_no', message: 'batch_no is required' });

    const st = parseStoreType(row.store_type);
    if (!st) rowErrs.push({ field: 'store_type', message: 'store_type must be raw_material, finished_goods, or marketing' });

    const qty = parseNum(row.qty_available, null);
    if (qty === null || qty < 0) rowErrs.push({ field: 'qty_available', message: 'qty_available must be a number >= 0' });

    const cost = parseNum(row.cost_price, null);
    if (cost === null || cost < 0) rowErrs.push({ field: 'cost_price', message: 'cost_price must be a number >= 0' });

    const exp = row.expiry_date != null && trimStr(row.expiry_date) !== '' ? parseDate(row.expiry_date) : null;
    if (row.expiry_date != null && trimStr(row.expiry_date) !== '' && !exp) {
      rowErrs.push({ field: 'expiry_date', message: 'Invalid expiry_date' });
    }

    if (batchNo && st) {
      const idPart = sku || (pid ? String(pid) : '');
      const k = `${idPart}|${batchNo}|${st}`;
      if (idPart && seenKeys.has(k)) rowErrs.push({ field: 'batch_no', message: 'Duplicate product/batch/store in file' });
      if (idPart) seenKeys.add(k);
    }

    if (rowErrs.length) errors.push(...errorsForRow(i, rowErrs));
  }

  // Resolve product ids for rows without errors so far
  const skuList = [...new Set(mappedRows.map((r) => trimStr(r?.product_sku).toUpperCase()).filter(Boolean))];
  const skuToId = new Map();
  if (skuList.length) {
    const { rows: pr } = await client.query(
      `SELECT id, UPPER(TRIM(sku)) AS sku FROM products WHERE UPPER(TRIM(sku)) = ANY($1::text[])`,
      [skuList]
    );
    for (const p of pr) skuToId.set(p.sku, p.id);
  }

  for (let i = 0; i < mappedRows.length; i++) {
    if (errors.some((e) => e.rowIndex === i)) continue;
    const row = mappedRows[i] || {};
    const sku = trimStr(row.product_sku).toUpperCase();
    const pidRaw = row.product_id != null && trimStr(row.product_id) !== '' ? parseInt(String(row.product_id), 10) : null;
    if (sku) {
      if (!skuToId.has(sku)) {
        errors.push({ rowIndex: i, field: 'product_sku', message: `Unknown SKU "${sku}"` });
      }
    } else if (pidRaw) {
      const { rows: chk } = await client.query(`SELECT 1 FROM products WHERE id = $1`, [pidRaw]);
      if (chk.length === 0) errors.push({ rowIndex: i, field: 'product_id', message: 'Unknown product_id' });
    }
  }

  const invalidCount = new Set(errors.map((e) => e.rowIndex)).size;
  const total = mappedRows.length;
  const recommendReview = total > 0 && invalidCount / total > 0.2;

  const validRowIndices = [];
  for (let i = 0; i < mappedRows.length; i++) {
    if (!errors.some((e) => e.rowIndex === i)) validRowIndices.push(i);
  }

  return { errors, validRowIndices, stats: { totalRows: total, invalidRows: invalidCount }, recommendReview };
}

async function resolveProductId(row, client) {
  const sku = trimStr(row.product_sku).toUpperCase();
  if (sku) {
    const { rows } = await client.query(`SELECT id FROM products WHERE UPPER(TRIM(sku)) = $1 LIMIT 1`, [sku]);
    return rows[0]?.id ?? null;
  }
  const pid = row.product_id != null && trimStr(row.product_id) !== '' ? parseInt(String(row.product_id), 10) : null;
  return Number.isFinite(pid) ? pid : null;
}

async function commitRows(mappedRows, validIndices, userId, client) {
  let imported = 0;
  const rowErrors = [];

  for (const i of validIndices) {
    const row = mappedRows[i] || {};
    const productId = await resolveProductId(row, client);
    if (!productId) {
      rowErrors.push({ rowNumber: i + 1, fieldKey: 'product_sku', message: 'Could not resolve product' });
      continue;
    }
    const batchNo = trimStr(row.batch_no);
    const storeType = parseStoreType(row.store_type);
    const qty = parseNum(row.qty_available, 0);
    const cost = parseNum(row.cost_price, 0);
    const exp = row.expiry_date != null && trimStr(row.expiry_date) !== '' ? parseDate(row.expiry_date) : null;

    try {
      const { rows: existing } = await client.query(
        `SELECT id, qty_available FROM stock_batches
         WHERE product_id = $1 AND batch_no = $2 AND store_type = $3
         LIMIT 1`,
        [productId, batchNo, storeType]
      );
      if (existing.length) {
        await client.query(
          `UPDATE stock_batches
           SET qty_available = qty_available + $2::numeric,
               cost_price = $3,
               expiry_date = COALESCE($4::date, expiry_date),
               updated_at = NOW()
           WHERE id = $1`,
          [existing[0].id, qty, cost, exp]
        );
      } else {
        await client.query(
          `INSERT INTO stock_batches (product_id, batch_no, store_type, qty_available, cost_price, expiry_date, grn_item_id)
           VALUES ($1, $2, $3, $4, $5, $6::date, NULL)`,
          [productId, batchNo, storeType, qty, cost, exp]
        );
      }
      imported += 1;
    } catch (err) {
      rowErrors.push({ rowNumber: i + 1, fieldKey: null, message: err.message || 'Stock insert failed' });
    }
  }

  return { imported, skipped: validIndices.length - imported, rowErrors };
}

module.exports = {
  mapRow,
  validateRows,
  commitRows,
};
