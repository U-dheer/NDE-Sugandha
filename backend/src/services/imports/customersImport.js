const pool = require('../../config/db');
const { trimStr, mapRow, parseNum } = require('./importHelpers');

function errorsForRow(rowIndex, errs) {
  return errs.map((e) => ({ rowIndex, field: e.field, message: e.message }));
}

async function validateRows(mappedRows, client = pool) {
  const { rows: cats } = await client.query(
    `SELECT id, LOWER(TRIM(name)) AS name_lower FROM customer_categories WHERE is_active IS NOT FALSE`
  );
  const catByName = new Map(cats.map((c) => [c.name_lower, c.id]));
  const catIds = new Set(cats.map((c) => c.id));

  const errors = [];
  const seenNames = new Map();

  for (let i = 0; i < mappedRows.length; i++) {
    const row = mappedRows[i] || {};
    const rowErrs = [];
    const name = trimStr(row.name);
    if (!name) rowErrs.push({ field: 'name', message: 'Name is required' });

    let categoryId = null;
    const cidRaw = row.category_id;
    const cnameRaw = row.category_name;
    if (cidRaw !== undefined && cidRaw !== null && trimStr(cidRaw) !== '') {
      const cid = parseInt(String(cidRaw).replace(/\D/g, ''), 10);
      if (!Number.isFinite(cid) || !catIds.has(cid)) {
        rowErrs.push({ field: 'category_id', message: 'Invalid category id' });
      } else {
        categoryId = cid;
      }
    } else if (trimStr(cnameRaw)) {
      const key = trimStr(cnameRaw).toLowerCase();
      if (!catByName.has(key)) {
        rowErrs.push({ field: 'category_name', message: `Unknown category "${cnameRaw}"` });
      } else {
        categoryId = catByName.get(key);
      }
    } else {
      rowErrs.push({ field: 'category_id', message: 'category_id or category_name is required' });
    }

    const creditLimit = parseNum(row.credit_limit, 0);
    if (creditLimit < 0) rowErrs.push({ field: 'credit_limit', message: 'credit_limit must be >= 0' });

    const keyName = name.toLowerCase();
    if (name && seenNames.has(keyName)) {
      rowErrs.push({ field: 'name', message: 'Duplicate name in file' });
    }
    if (name) seenNames.set(keyName, i);

    if (rowErrs.length) errors.push(...errorsForRow(i, rowErrs));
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
    const name = trimStr(row.name);
    let categoryId = null;
    const cidRaw = row.category_id;
    const cnameRaw = row.category_name;
    if (cidRaw !== undefined && trimStr(cidRaw) !== '') {
      categoryId = parseInt(String(cidRaw).replace(/\D/g, ''), 10);
    } else if (trimStr(cnameRaw)) {
      const { rows } = await client.query(
        `SELECT id FROM customer_categories WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`,
        [trimStr(cnameRaw)]
      );
      categoryId = rows[0]?.id ?? null;
    }
    const creditLimit = parseNum(row.credit_limit, 0);
    const phone = trimStr(row.phone) || null;
    const address = trimStr(row.address) || null;

    try {
      await client.query(
        `INSERT INTO customers (name, address, phone, category_id, credit_limit)
         VALUES ($1, $2, $3, $4, $5)`,
        [name, address, phone, categoryId, creditLimit]
      );
      imported += 1;
    } catch (err) {
      if (err.code === '23505') {
        rowErrors.push({ rowNumber: i + 1, fieldKey: 'name', message: 'Customer name or constraint conflict' });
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
