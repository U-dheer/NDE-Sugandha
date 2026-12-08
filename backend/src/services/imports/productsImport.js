const pool = require('../../config/db');
const { trimStr, mapRow, parseNum, parseBool } = require('./importHelpers');

function errorsForRow(rowIndex, errs) {
  return errs.map((e) => ({ rowIndex, field: e.field, message: e.message }));
}

async function validateRows(mappedRows, client = pool) {
  const errors = [];
  const seenSku = new Map();

  for (let i = 0; i < mappedRows.length; i++) {
    const row = mappedRows[i] || {};
    const rowErrs = [];
    const sku = trimStr(row.sku).toUpperCase();
    const name = trimStr(row.name);
    const unit = trimStr(row.unit);

    if (!sku) rowErrs.push({ field: 'sku', message: 'SKU is required' });
    if (!name) rowErrs.push({ field: 'name', message: 'Name is required' });
    if (!unit) rowErrs.push({ field: 'unit', message: 'Unit is required' });

    const rl = parseNum(row.reorder_level, 0);
    if (rl < 0) rowErrs.push({ field: 'reorder_level', message: 'Must be >= 0' });

    const dsp = parseNum(row.default_selling_price, 0);
    if (dsp < 0) rowErrs.push({ field: 'default_selling_price', message: 'Must be >= 0' });

    if (sku) {
      if (seenSku.has(sku)) rowErrs.push({ field: 'sku', message: 'Duplicate SKU in file' });
      seenSku.set(sku, i);
    }

    if (rowErrs.length) errors.push(...errorsForRow(i, rowErrs));
  }

  const skusToCheck = [
    ...new Set(
      mappedRows
        .map((r, idx) => (!errors.some((e) => e.rowIndex === idx) ? trimStr(r?.sku).toUpperCase() : ''))
        .filter(Boolean)
    ),
  ];
  if (skusToCheck.length) {
    const { rows: exist } = await client.query(
      `SELECT UPPER(TRIM(sku)) AS sku FROM products WHERE UPPER(TRIM(sku)) = ANY($1::text[])`,
      [skusToCheck]
    );
    const taken = new Set(exist.map((r) => r.sku));
    for (let i = 0; i < mappedRows.length; i++) {
      if (errors.some((e) => e.rowIndex === i)) continue;
      const sku = trimStr(mappedRows[i]?.sku).toUpperCase();
      if (taken.has(sku)) errors.push({ rowIndex: i, field: 'sku', message: 'SKU already exists in database' });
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

async function commitRows(mappedRows, validIndices, userId, client) {
  let imported = 0;
  const rowErrors = [];

  for (const i of validIndices) {
    const row = mappedRows[i] || {};
    const sku = trimStr(row.sku).toUpperCase();
    const name = trimStr(row.name);
    const unit = trimStr(row.unit);
    const category = trimStr(row.category) || null;
    const reorderLevel = parseNum(row.reorder_level, 0);
    const isFinishedGood = parseBool(row.is_finished_good, false);
    const isActive = parseBool(row.is_active, true);
    const defaultSellingPrice = parseNum(row.default_selling_price, 0);

    try {
      await client.query(
        `INSERT INTO products (name, sku, category, unit, reorder_level, is_finished_good, is_active, default_selling_price)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [name, sku, category, unit, reorderLevel, isFinishedGood, isActive, defaultSellingPrice]
      );
      imported += 1;
    } catch (err) {
      if (err.code === '23505') {
        rowErrors.push({ rowNumber: i + 1, fieldKey: 'sku', message: 'SKU already exists' });
      } else {
        rowErrors.push({ rowNumber: i + 1, fieldKey: null, message: err.message || 'Insert failed' });
      }
    }
  }

  return { imported, skipped: validIndices.length - imported, rowErrors };
}

module.exports = {
  mapRow,
  validateRows,
  commitRows,
};
