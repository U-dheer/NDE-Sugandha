const { trimStr, parseDate } = require('./importHelpers');

function errorsForRow(rowIndex, errs) {
  return errs.map((e) => ({ rowIndex, field: e.field, message: e.message }));
}

async function loadLookups(client) {
  const { rows: customers } = await client.query(`SELECT id, LOWER(TRIM(name)) AS name_lower FROM customers WHERE is_active IS NOT FALSE`);
  const { rows: routes }    = await client.query(`SELECT id, LOWER(TRIM(name)) AS name_lower FROM sales_routes`);
  return {
    custByName: new Map(customers.map((c) => [c.name_lower, c.id])),
    custIds:    new Set(customers.map((c) => c.id)),
    routeByName: new Map(routes.map((r) => [r.name_lower, r.id])),
    routeIds:   new Set(routes.map((r) => r.id)),
  };
}

async function validateRows(mappedRows, client) {
  const { custByName, custIds, routeByName, routeIds } = await loadLookups(client);
  const errors = [];
  const seenKeys = new Map();

  for (let i = 0; i < mappedRows.length; i++) {
    const row = mappedRows[i] || {};
    const rowErrs = [];
    const name = trimStr(row.name);
    if (!name) rowErrs.push({ field: 'name', message: 'Shop name is required' });

    // Customer lookup
    let customerId = null;
    if (row.customer_id) {
      const id = parseInt(String(row.customer_id), 10);
      if (!Number.isFinite(id) || !custIds.has(id)) {
        rowErrs.push({ field: 'customer_id', message: `Customer ID ${row.customer_id} not found` });
      } else customerId = id;
    } else if (trimStr(row.customer_name)) {
      const key = trimStr(row.customer_name).toLowerCase();
      if (!custByName.has(key)) {
        rowErrs.push({ field: 'customer_name', message: `Customer "${row.customer_name}" not found` });
      } else customerId = custByName.get(key);
    } else {
      rowErrs.push({ field: 'customer_name', message: 'customer_name or customer_id is required' });
    }

    // Route lookup
    let routeId = null;
    if (row.route_id) {
      const id = parseInt(String(row.route_id), 10);
      if (!Number.isFinite(id) || !routeIds.has(id)) {
        rowErrs.push({ field: 'route_id', message: `Route ID ${row.route_id} not found` });
      } else routeId = id;
    } else if (trimStr(row.route_name)) {
      const key = trimStr(row.route_name).toLowerCase();
      if (!routeByName.has(key)) {
        rowErrs.push({ field: 'route_name', message: `Route "${row.route_name}" not found` });
      } else routeId = routeByName.get(key);
    } else {
      rowErrs.push({ field: 'route_name', message: 'route_name or route_id is required' });
    }

    // Duplicate check: same shop name + customer
    if (name && customerId) {
      const key = `${name.toLowerCase()}|${customerId}`;
      if (seenKeys.has(key)) rowErrs.push({ field: 'name', message: 'Duplicate shop+customer in file' });
      else seenKeys.set(key, i);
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
  const { custByName, routeByName } = await loadLookups(client);
  let imported = 0;
  const rowErrors = [];

  for (const i of validIndices) {
    const row = mappedRows[i] || {};
    const name = trimStr(row.name);
    const address = trimStr(row.address) || null;
    const nextVisit = parseDate(row.next_visit_date) || null;

    let customerId = null;
    if (row.customer_id) customerId = parseInt(String(row.customer_id), 10);
    else if (trimStr(row.customer_name)) customerId = custByName.get(trimStr(row.customer_name).toLowerCase()) ?? null;

    let routeId = null;
    if (row.route_id) routeId = parseInt(String(row.route_id), 10);
    else if (trimStr(row.route_name)) routeId = routeByName.get(trimStr(row.route_name).toLowerCase()) ?? null;

    try {
      await client.query(
        `INSERT INTO shops (name, customer_id, route_id, address, next_visit_date)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT DO NOTHING`,
        [name, customerId, routeId, address, nextVisit]
      );
      imported += 1;
    } catch (err) {
      rowErrors.push({ rowNumber: i + 1, fieldKey: null, message: err.message });
    }
  }
  return { imported, skipped: validIndices.length - imported, rowErrors };
}

module.exports = { validateRows, commitRows };
