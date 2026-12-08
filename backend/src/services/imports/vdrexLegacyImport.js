/**
 * Vdrex Legacy Invoice Records importer.
 * Handles the exact column format of "Vdrex Invoice Record.xlsx":
 *   Inv.No | Customer | Inv.Date | Bill Amount | Status | Received Amount | Received Date | Return Value | Remark
 * Status: "Yes" = paid, "No" = open/unpaid, "Cancel" = cancelled
 * Dates: Excel serial numbers (e.g. 44774 → 2022-08-01)
 * balance_due is calculated: Bill Amount − Received Amount
 */

const pool = require('../../config/db');
const { trimStr, parseNum, parseDate } = require('./importHelpers');

// Known column aliases for the Vdrex format
const COL_INV_NO   = 'Inv.No';
const COL_CUSTOMER = 'Customer';
const COL_DATE     = 'Inv.Date';
const COL_AMOUNT   = 'Bill Amount';
const COL_STATUS   = 'Status';
const COL_RECEIVED = 'Received\r\nAmount';   // exact header from file (has \r\n)
const COL_REC_DATE = 'Received Date';

function mapVdrexRow(raw) {
  if (!raw || typeof raw !== 'object') return {};
  const get = (col) => {
    if (raw[col] !== undefined && raw[col] !== null) return raw[col];
    // fallback: case-insensitive partial match
    for (const k of Object.keys(raw)) {
      if (k.toLowerCase().replace(/\s+/g,'').includes(col.toLowerCase().replace(/\s+/g,''))) {
        if (raw[k] !== undefined && raw[k] !== null) return raw[k];
      }
    }
    return undefined;
  };

  const invNo      = trimStr(get(COL_INV_NO));
  const customer   = trimStr(get(COL_CUSTOMER));
  const invDate    = parseDate(get(COL_DATE));
  const billAmt    = parseNum(get(COL_AMOUNT), null);
  const statusRaw  = trimStr(get(COL_STATUS)).toLowerCase();
  const received   = parseNum(get(COL_RECEIVED), 0);
  const recDate    = parseDate(get(COL_REC_DATE));

  // Map status
  let status;
  if (statusRaw === 'yes') status = 'paid';
  else if (statusRaw === 'no') status = 'open';
  else if (statusRaw.includes('cancel')) status = 'cancelled';
  else status = null; // will be inferred from amounts

  const totalAmount = billAmt;
  const amountPaid  = received || 0;
  const balanceDue  = totalAmount != null ? Math.max(0, Math.round((totalAmount - amountPaid) * 100) / 100) : null;

  // Infer status from amounts if not set
  if (!status && totalAmount != null) {
    if (balanceDue <= 0) status = 'paid';
    else if (amountPaid > 0) status = 'partial';
    else status = 'open';
  }

  return {
    invoice_number: invNo ? String(invNo) : '',
    customer_name:  customer,
    invoice_date:   invDate,
    total_amount:   totalAmount,
    amount_paid:    amountPaid,
    balance_due:    balanceDue,
    due_date:       recDate || invDate,
    status,
  };
}

async function validateRows(rawRows) {
  const errors = [];
  const seenInv = new Set();
  const mapped = rawRows.map((r) => mapVdrexRow(r));

  for (let i = 0; i < mapped.length; i++) {
    const row = mapped[i];
    const rowErrs = [];

    // Skip completely empty rows
    if (!row.invoice_number && !row.customer_name && row.total_amount == null) continue;

    if (!row.invoice_number) rowErrs.push({ field: 'Inv.No', message: 'Invoice number is required' });
    if (!row.invoice_date)   rowErrs.push({ field: 'Inv.Date', message: 'Invoice date is required or invalid' });
    if (row.total_amount == null || row.total_amount < 0) rowErrs.push({ field: 'Bill Amount', message: 'Bill amount must be >= 0' });

    if (row.invoice_number) {
      if (seenInv.has(row.invoice_number.toLowerCase())) {
        rowErrs.push({ field: 'Inv.No', message: 'Duplicate invoice number in file' });
      }
      seenInv.add(row.invoice_number.toLowerCase());
    }

    if (rowErrs.length) errors.push(...rowErrs.map((e) => ({ rowIndex: i, ...e })));
  }

  // NOTE: Customer validation removed — unknown customers are auto-created during import.

  // Check for existing invoice numbers (chunked for very large files)
  const invNums = [...new Set(
    mapped.filter((_, i) => !errors.some((e) => e.rowIndex === i))
          .map((r) => r.invoice_number).filter(Boolean)
  )];
  const CHUNK = 500;
  const takenSet = new Set();
  for (let c = 0; c < invNums.length; c += CHUNK) {
    const slice = invNums.slice(c, c + CHUNK);
    const { rows: taken } = await pool.query(
      `SELECT invoice_number FROM customer_invoices WHERE invoice_number = ANY($1::text[])`,
      [slice]
    );
    taken.forEach((r) => takenSet.add(r.invoice_number.toLowerCase()));
  }
  if (takenSet.size) {
    for (let i = 0; i < mapped.length; i++) {
      if (errors.some((e) => e.rowIndex === i)) continue;
      if (mapped[i].invoice_number && takenSet.has(mapped[i].invoice_number.toLowerCase())) {
        errors.push({ rowIndex: i, field: 'Inv.No', message: 'Invoice number already exists in database' });
      }
    }
  }

  const invalidCount = new Set(errors.map((e) => e.rowIndex)).size;
  const total = mapped.filter((r) => r.invoice_number || r.customer_name || r.total_amount != null).length;
  const validRowIndices = mapped
    .map((_, i) => i)
    .filter((i) => {
      const r = mapped[i];
      if (!r.invoice_number && !r.customer_name && r.total_amount == null) return false;
      return !errors.some((e) => e.rowIndex === i);
    });

  return {
    errors,
    validRowIndices,
    _mapped: mapped,
    stats: { totalRows: total, invalidRows: invalidCount },
    recommendReview: total > 0 && invalidCount / total > 0.2,
  };
}

const INSERT_BATCH_SIZE = 80;

async function resolveCustomerIds(client, uniqueNames) {
  const nameToId = new Map();
  if (!uniqueNames.length) return nameToId;

  const trimmed = uniqueNames.map((n) => n.trim()).filter(Boolean);
  const keys = trimmed.map((n) => n.toLowerCase());

  const { rows: existing } = await client.query(
    `SELECT id, LOWER(TRIM(name)) AS k FROM customers WHERE LOWER(TRIM(name)) = ANY($1::text[])`,
    [keys]
  );
  existing.forEach((r) => nameToId.set(r.k, r.id));

  for (const name of trimmed) {
    const key = name.toLowerCase();
    if (nameToId.has(key)) continue;
    const { rows: created } = await client.query(
      `INSERT INTO customers (name, credit_limit, advance_balance, is_active, created_at, updated_at)
       VALUES ($1, 0, 0, TRUE, NOW(), NOW()) RETURNING id`,
      [name]
    );
    nameToId.set(key, created[0].id);
  }
  return nameToId;
}

async function commitRows(rawRows, validIndices, userId, client) {
  const mapped = rawRows.map((r) => mapVdrexRow(r));
  const rowErrors = [];
  const pending = [];

  for (const i of validIndices) {
    const row = mapped[i];
    if (!row.invoice_number && !row.customer_name && row.total_amount == null) continue;

    if (!row.customer_name?.trim()) {
      rowErrors.push({ rowNumber: i + 1, fieldKey: 'Customer', message: 'Customer name missing' });
      continue;
    }

    const status = row.status || (row.balance_due <= 0 ? 'paid' : row.amount_paid > 0 ? 'partial' : 'open');
    if (status === 'cancelled') {
      rowErrors.push({ rowNumber: i + 1, fieldKey: 'Status', message: 'Skipped — cancelled invoice' });
      continue;
    }

    const paymentType = row.balance_due <= 0 ? 'cash' : row.amount_paid > 0 ? 'partial' : 'credit';
    pending.push({
      rowNumber: i + 1,
      customerKey: row.customer_name.trim().toLowerCase(),
      customerName: row.customer_name.trim(),
      invoice_number: row.invoice_number,
      balance_due: row.balance_due ?? 0,
      due_date: row.due_date || row.invoice_date,
      status,
      payment_type: paymentType,
      invoice_date: row.invoice_date,
      total_amount: row.total_amount ?? 0,
      amount_paid: row.amount_paid ?? 0,
    });
  }

  const nameToId = await resolveCustomerIds(
    client,
    [...new Set(pending.map((p) => p.customerName))]
  );

  let imported = 0;

  for (let b = 0; b < pending.length; b += INSERT_BATCH_SIZE) {
    const batch = pending.slice(b, b + INSERT_BATCH_SIZE);
    const values = [];
    const params = [];
    let p = 1;

    for (const item of batch) {
      const customerId = nameToId.get(item.customerKey);
      if (!customerId) {
        rowErrors.push({ rowNumber: item.rowNumber, fieldKey: 'Customer', message: 'Customer name missing' });
        continue;
      }
      values.push(
        `($${p},$${p + 1},$${p + 2},$${p + 3}::date,$${p + 4},$${p + 5},$${p + 6}::date,$${p + 7},0,$${p + 7},$${p + 8},0,$${p + 9},TRUE)`
      );
      params.push(
        customerId,
        item.invoice_number,
        item.balance_due,
        item.due_date,
        item.status,
        item.payment_type,
        item.invoice_date,
        item.total_amount,
        item.amount_paid,
        userId
      );
      p += 10;
    }

    if (!values.length) continue;

    try {
      const { rowCount } = await client.query(
        `INSERT INTO customer_invoices (
           customer_id, invoice_number, balance_due, due_date, status,
           payment_type, invoice_date, subtotal, vat_amount, total_amount, amount_paid, vat_rate,
           created_by_user_id, imported_legacy
         ) VALUES ${values.join(', ')}
         ON CONFLICT (invoice_number) DO NOTHING`,
        params
      );
      imported += rowCount || 0;
      const skippedDupes = values.length - (rowCount || 0);
      if (skippedDupes > 0) {
        rowErrors.push({
          rowNumber: batch[0].rowNumber,
          fieldKey: 'Inv.No',
          message: `${skippedDupes} invoice(s) in batch skipped — already in database`,
        });
      }
    } catch (err) {
      for (const item of batch) {
        const customerId = nameToId.get(item.customerKey);
        if (!customerId) continue;
        try {
          const ins = await client.query(
            `INSERT INTO customer_invoices (
               customer_id, invoice_number, balance_due, due_date, status,
               payment_type, invoice_date, subtotal, vat_amount, total_amount, amount_paid, vat_rate,
               created_by_user_id, imported_legacy
             ) VALUES ($1,$2,$3,$4::date,$5,$6,$7::date,$8,0,$8,$9,0,$10,TRUE)
             ON CONFLICT (invoice_number) DO NOTHING`,
            [
              customerId,
              item.invoice_number,
              item.balance_due,
              item.due_date,
              item.status,
              item.payment_type,
              item.invoice_date,
              item.total_amount,
              item.amount_paid,
              userId,
            ]
          );
          imported += ins.rowCount || 0;
        } catch (rowErr) {
          rowErrors.push({
            rowNumber: item.rowNumber,
            fieldKey: 'Inv.No',
            message: rowErr.message || 'Insert failed',
          });
        }
      }
    }
  }

  const attempted = pending.length;
  return { imported, skipped: attempted - imported, rowErrors };
}

// Auto-mapping: tells the frontend which Excel columns map to which fields
const AUTO_MAPPING = {
  'Inv.No':           'invoice_number',
  'Customer':         'customer_name',
  'Inv.Date':         'invoice_date',
  'Bill Amount':      'total_amount',
  'Status':           'status',
  'Received\r\nAmount': 'amount_paid',
  'Received Date':    'due_date',
};

module.exports = { mapRow: (r, _mapping) => r, validateRows, commitRows, AUTO_MAPPING };
