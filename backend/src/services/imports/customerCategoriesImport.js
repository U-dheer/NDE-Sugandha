const { trimStr, parseNum } = require('./importHelpers');

function errorsForRow(rowIndex, errs) {
  return errs.map((e) => ({ rowIndex, field: e.field, message: e.message }));
}

async function validateRows(mappedRows, client) {
  const errors = [];
  const seenNames = new Map();

  for (let i = 0; i < mappedRows.length; i++) {
    const row = mappedRows[i] || {};
    const rowErrs = [];
    const name = trimStr(row.name);
    if (!name) rowErrs.push({ field: 'name', message: 'Name is required' });

    const discount = parseNum(row.discount_percent, 0);
    if (discount < 0 || discount > 100) {
      rowErrs.push({ field: 'discount_percent', message: 'Discount must be 0–100' });
    }

    if (name) {
      const key = name.toLowerCase();
      if (seenNames.has(key)) rowErrs.push({ field: 'name', message: 'Duplicate name in file' });
      else seenNames.set(key, i);
    }

    if (rowErrs.length) errors.push(...errorsForRow(i, rowErrs));
  }

  const invalidCount = new Set(errors.map((e) => e.rowIndex)).size;
  const total = mappedRows.length;
  const validRowIndices = [];
  for (let i = 0; i < mappedRows.length; i++) {
    if (!errors.some((e) => e.rowIndex === i)) validRowIndices.push(i);
  }
  return { errors, validRowIndices, stats: { totalRows: total, invalidRows: invalidCount }, recommendReview: total > 0 && invalidCount / total > 0.2 };
}

async function commitRows(mappedRows, validIndices, userId, client) {
  let imported = 0;
  const rowErrors = [];

  for (const i of validIndices) {
    const row = mappedRows[i] || {};
    const name = trimStr(row.name);
    const discount = parseNum(row.discount_percent, 0);
    try {
      await client.query(
        `INSERT INTO customer_categories (name, default_discount_percent)
         VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET default_discount_percent = EXCLUDED.default_discount_percent`,
        [name, discount]
      );
      imported += 1;
    } catch (err) {
      rowErrors.push({ rowNumber: i + 1, fieldKey: null, message: err.message });
    }
  }
  return { imported, skipped: validIndices.length - imported, rowErrors };
}

module.exports = { validateRows, commitRows };
