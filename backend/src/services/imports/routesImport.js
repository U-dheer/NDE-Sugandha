const { trimStr } = require('./importHelpers');

function errorsForRow(rowIndex, errs) {
  return errs.map((e) => ({ rowIndex, field: e.field, message: e.message }));
}

async function validateRows(mappedRows, client) {
  const errors = [];
  const seenNames = new Map();

  // Load salespersons for name lookup
  const { rows: spRows } = await client.query(
    `SELECT s.id, u.full_name, u.username
     FROM salespersons s JOIN users u ON u.id = s.user_id WHERE s.is_active = TRUE`
  );
  const spByName = new Map();
  for (const sp of spRows) {
    if (sp.full_name) spByName.set(sp.full_name.toLowerCase(), sp.id);
    if (sp.username) spByName.set(sp.username.toLowerCase(), sp.id);
  }
  const spIds = new Set(spRows.map((s) => s.id));

  for (let i = 0; i < mappedRows.length; i++) {
    const row = mappedRows[i] || {};
    const rowErrs = [];
    const name = trimStr(row.name);
    if (!name) rowErrs.push({ field: 'name', message: 'Route name is required' });

    // Salesperson: optional — warn if provided but not found
    const spNameRaw = trimStr(row.salesperson_name);
    const spIdRaw = row.salesperson_id;
    if (spIdRaw) {
      const id = parseInt(String(spIdRaw), 10);
      if (!Number.isFinite(id) || !spIds.has(id)) {
        rowErrs.push({ field: 'salesperson_id', message: `Salesperson ID ${spIdRaw} not found` });
      }
    } else if (spNameRaw) {
      if (!spByName.has(spNameRaw.toLowerCase())) {
        rowErrs.push({ field: 'salesperson_name', message: `Salesperson "${spNameRaw}" not found in system` });
      }
    } else {
      rowErrs.push({ field: 'salesperson_name', message: 'salesperson_name or salesperson_id is required' });
    }

    if (name) {
      const key = name.toLowerCase();
      if (seenNames.has(key)) rowErrs.push({ field: 'name', message: 'Duplicate route name in file' });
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

  const { rows: spRows } = await client.query(
    `SELECT s.id, u.full_name, u.username FROM salespersons s JOIN users u ON u.id = s.user_id WHERE s.is_active = TRUE`
  );
  const spByName = new Map();
  for (const sp of spRows) {
    if (sp.full_name) spByName.set(sp.full_name.toLowerCase(), sp.id);
    if (sp.username) spByName.set(sp.username.toLowerCase(), sp.id);
  }

  for (const i of validIndices) {
    const row = mappedRows[i] || {};
    const name = trimStr(row.name);
    const region = trimStr(row.region) || null;

    let salespersonId = null;
    if (row.salesperson_id) {
      salespersonId = parseInt(String(row.salesperson_id), 10);
    } else if (trimStr(row.salesperson_name)) {
      salespersonId = spByName.get(trimStr(row.salesperson_name).toLowerCase()) ?? null;
    }

    try {
      await client.query(
        `INSERT INTO sales_routes (name, region, assigned_salesperson_id)
         VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING`,
        [name, region, salespersonId]
      );
      imported += 1;
    } catch (err) {
      rowErrors.push({ rowNumber: i + 1, fieldKey: null, message: err.message });
    }
  }
  return { imported, skipped: validIndices.length - imported, rowErrors };
}

module.exports = { validateRows, commitRows };
