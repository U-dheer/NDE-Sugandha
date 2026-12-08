const pool = require('../../config/db');
const { trimStr, mapRow, parseNum, parseDate } = require('./importHelpers');

function errorsForRow(rowIndex, errs) {
  return errs.map((e) => ({ rowIndex, field: e.field, message: e.message }));
}

async function validateRows(mappedRows, client = pool) {
  const errors = [];
  const seenInv = new Set();

  for (let i = 0; i < mappedRows.length; i++) {
    const row = mappedRows[i] || {};
    const rowErrs = [];

    const invNo = trimStr(row.invoice_number);
    if (!invNo) rowErrs.push({ field: 'invoice_number', message: 'invoice_number is required' });

    const cid = (row.customer_id != null && trimStr(row.customer_id) !== '')
      ? parseInt(String(row.customer_id), 10)
      : null;
    const cname = trimStr(row.customer_name);
    if (!cid && !cname) rowErrs.push({ field: 'customer_id', message: 'customer_id or customer_name is required' });

    const invDate = parseDate(row.invoice_date);
    if (!invDate) rowErrs.push({ field: 'invoice_date', message: 'invoice_date is required' });

    const total = parseNum(row.total_amount, null);
    if (total === null || total < 0) rowErrs.push({ field: 'total_amount', message: 'total_amount must be >= 0' });

    let bal = parseNum(row.balance_due, 0);
    if (bal < 0) rowErrs.push({ field: 'balance_due', message: 'balance_due must be >= 0' });
    if (bal > (total ?? 0)) rowErrs.push({ field: 'balance_due', message: 'balance_due cannot exceed total_amount' });

    if (invNo) {
      if (seenInv.has(invNo.toLowerCase())) rowErrs.push({ field: 'invoice_number', message: 'Duplicate invoice number in file' });
      seenInv.add(invNo.toLowerCase());
    }

    if (rowErrs.length) errors.push(...errorsForRow(i, rowErrs));
  }

  // Resolve customers
  const names = [...new Set(mappedRows.map((r) => trimStr(r?.customer_name)).filter(Boolean))];
  const nameToId = new Map();
  if (names.length) {
    const { rows } = await client.query(
      `SELECT id, LOWER(TRIM(name)) AS nk FROM customers WHERE LOWER(TRIM(name)) = ANY($1::text[])`,
      [names.map((n) => n.toLowerCase())]
    );
    for (const r of rows) nameToId.set(r.nk, r.id);
  }

  for (let i = 0; i < mappedRows.length; i++) {
    if (errors.some((e) => e.rowIndex === i)) continue;
    const row = mappedRows[i] || {};
    const cid = row.customer_id != null && trimStr(row.customer_id) !== '' ? parseInt(String(row.customer_id), 10) : null;
    const cname = trimStr(row.customer_name);
    if (cid) {
      const { rows: chk } = await client.query(`SELECT 1 FROM customers WHERE id = $1`, [cid]);
      if (chk.length === 0) errors.push({ rowIndex: i, field: 'customer_id', message: 'Unknown customer_id' });
    } else     if (cname) {
      if (!nameToId.has(cname.toLowerCase())) {
        errors.push({ rowIndex: i, field: 'customer_name', message: `Unknown customer "${cname}"` });
      }
    }
  }

  const invNums = [
    ...new Set(
      mappedRows
        .map((r, idx) => (!errors.some((e) => e.rowIndex === idx) ? trimStr(r?.invoice_number) : ''))
        .filter(Boolean)
    ),
  ];
  if (invNums.length) {
    const { rows: taken } = await client.query(
      `SELECT invoice_number FROM customer_invoices WHERE invoice_number = ANY($1::text[])`,
      [invNums]
    );
    const takenSet = new Set(taken.map((r) => r.invoice_number.toLowerCase()));
    for (let i = 0; i < mappedRows.length; i++) {
      if (errors.some((e) => e.rowIndex === i)) continue;
      const inv = trimStr(mappedRows[i]?.invoice_number);
      if (inv && takenSet.has(inv.toLowerCase())) {
        errors.push({ rowIndex: i, field: 'invoice_number', message: 'Invoice number already exists in database' });
      }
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

async function resolveCustomerId(row, client) {
  const cid = row.customer_id != null && trimStr(row.customer_id) !== '' ? parseInt(String(row.customer_id), 10) : null;
  if (cid) return cid;
  const cname = trimStr(row.customer_name);
  if (!cname) return null;
  const { rows } = await client.query(
    `SELECT id FROM customers WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`,
    [cname]
  );
  return rows[0]?.id ?? null;
}

async function commitRows(mappedRows, validIndices, userId, client) {
  let imported = 0;
  const rowErrors = [];

  for (const i of validIndices) {
    const row = mappedRows[i] || {};
    const customerId = await resolveCustomerId(row, client);
    if (!customerId) {
      rowErrors.push({ rowNumber: i + 1, fieldKey: 'customer_name', message: 'Could not resolve customer' });
      continue;
    }

    const invoiceNumber = trimStr(row.invoice_number);
    const invoiceDate = parseDate(row.invoice_date);
    const dueRaw = row.due_date != null && trimStr(row.due_date) !== '' ? parseDate(row.due_date) : null;
    const dueDate = dueRaw || invoiceDate;
    const totalAmount = parseNum(row.total_amount, 0);
    let balanceDue = parseNum(row.balance_due, 0);
    if (balanceDue > totalAmount) balanceDue = totalAmount;

    const statusRaw = trimStr(row.status).toLowerCase();
    let status = 'paid';
    if (balanceDue > 0) {
      if (statusRaw === 'partial' || (parseNum(row.amount_paid, 0) > 0 && balanceDue < totalAmount)) status = 'partial';
      else status = 'open';
    } else if (statusRaw === 'open' || statusRaw === 'partial') {
      status = balanceDue > 0 ? (balanceDue < totalAmount ? 'partial' : 'open') : 'paid';
    }

    const amountPaid = totalAmount - balanceDue;
    const paymentType = balanceDue <= 0 ? 'cash' : 'credit';

    try {
      await client.query(
        `INSERT INTO customer_invoices (
           customer_id, invoice_number, balance_due, due_date, status,
           payment_type, invoice_date, subtotal, vat_amount, total_amount, amount_paid, vat_rate,
           created_by_user_id, imported_legacy
         ) VALUES ($1, $2, $3, $4::date, $5, $6, $7::date, $8, $9, $10, $11, $12, $13, TRUE)`,
        [
          customerId,
          invoiceNumber,
          balanceDue,
          dueDate,
          status,
          paymentType,
          invoiceDate,
          totalAmount,
          0,
          totalAmount,
          amountPaid,
          0,
          userId,
        ]
      );
      imported += 1;
    } catch (err) {
      if (err.code === '23505') {
        rowErrors.push({ rowNumber: i + 1, fieldKey: 'invoice_number', message: 'Invoice number already exists' });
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
