const pool = require('../config/db');
const { clearPdcTx } = require('./pdcLifecycle.service');
const { handoverWarningsForIds } = require('./financeCheques.service');
function r2(x) {
  return Math.round(Number(x) * 100) / 100;
}

async function nextDepositNumber(client, depositDate) {
  const d = String(depositDate).slice(0, 10).replace(/-/g, '');
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS cnt FROM bank_deposits WHERE deposit_date = $1::date`,
    [depositDate]
  );
  const seq = (rows[0].cnt || 0) + 1;
  return `BD-${d}-${String(seq).padStart(3, '0')}`;
}

const DEPOSIT_SELECT = `
  SELECT bd.id, bd.deposit_number, bd.deposit_date, bd.reference_no, bd.total_amount,
         bd.notes, bd.created_at,
         fb.id AS bank_id, fb.name AS bank_name, fb.account_number, fb.branch,
         u.full_name AS created_by_name
  FROM bank_deposits bd
  JOIN finance_banks fb ON fb.id = bd.bank_id
  LEFT JOIN users u ON u.id = bd.created_by
`;

async function listDeposits(query) {
  const p = [];
  let extra = '';
  if (query.from) {
    p.push(query.from);
    extra += ` AND bd.deposit_date >= $${p.length}::date`;
  }
  if (query.to) {
    p.push(query.to);
    extra += ` AND bd.deposit_date <= $${p.length}::date`;
  }
  if (query.bankId) {
    p.push(parseInt(query.bankId, 10));
    extra += ` AND bd.bank_id = $${p.length}`;
  }

  const { rows } = await pool.query(
    `${DEPOSIT_SELECT}
     WHERE 1=1 ${extra}
     ORDER BY bd.deposit_date DESC, bd.id DESC
     LIMIT 500`,
    p
  );
  return rows.map((r) => ({ ...r, total_amount: r2(r.total_amount) }));
}

async function getDepositDetail(id) {
  const { rows } = await pool.query(`${DEPOSIT_SELECT} WHERE bd.id = $1`, [id]);
  if (!rows.length) {
    const e = new Error('Deposit not found');
    e.statusCode = 404;
    throw e;
  }
  const deposit = { ...rows[0], total_amount: r2(rows[0].total_amount) };

  const { rows: items } = await pool.query(
    `SELECT bdi.id, bdi.amount, bdi.pdc_id,
            pdc.cheque_number, pdc.bank, pdc.cheque_date, pdc.face_amount,
            c.name AS customer_name,
            sh.name AS shop_name
     FROM bank_deposit_items bdi
     JOIN post_dated_cheques pdc ON pdc.id = bdi.pdc_id
     JOIN customers c ON c.id = pdc.customer_id
     LEFT JOIN customer_invoices ci ON ci.id = pdc.invoice_id
     LEFT JOIN shops sh ON sh.id = ci.shop_id
     WHERE bdi.deposit_id = $1
     ORDER BY pdc.cheque_date, pdc.id`,
    [id]
  );

  return { deposit, items: items.map((i) => ({ ...i, amount: r2(i.amount) })) };
}

async function createDeposit({ bankId, depositDate, referenceNo, notes, chequeIds, userId }) {
  const ids = [...new Set(chequeIds.map((x) => parseInt(x, 10)).filter((x) => x > 0))];
  if (!ids.length) {
    const e = new Error('Select at least one cheque');
    e.statusCode = 400;
    throw e;
  }

  const warnings = await handoverWarningsForIds(ids);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: bankRows } = await client.query(
      `SELECT id FROM finance_banks WHERE id = $1 AND is_active = TRUE`,
      [bankId]
    );
    if (!bankRows.length) {
      const e = new Error('Bank account not found or inactive');
      e.statusCode = 400;
      throw e;
    }

    const depositNumber = await nextDepositNumber(client, depositDate);
    let total = 0;
    const cleared = [];

    for (const pdcId of ids) {
      const row = await clearPdcTx({ client, pdcId, userId });
      total += Number(row.face_amount);
      cleared.push(row);
    }

    total = r2(total);
    const { rows: depRows } = await client.query(
      `INSERT INTO bank_deposits (deposit_number, bank_id, deposit_date, reference_no, total_amount, notes, created_by)
       VALUES ($1, $2, $3::date, $4, $5, $6, $7)
       RETURNING id`,
      [depositNumber, bankId, depositDate, referenceNo?.trim() || null, total, notes?.trim() || null, userId]
    );
    const depositId = depRows[0].id;

    for (const row of cleared) {
      await client.query(
        `UPDATE post_dated_cheques SET bank_deposit_id = $2 WHERE id = $1`,
        [row.id, depositId]
      );
      await client.query(
        `INSERT INTO bank_deposit_items (deposit_id, pdc_id, amount) VALUES ($1, $2, $3)`,
        [depositId, row.id, row.face_amount]
      );
    }

    await client.query('COMMIT');
    const detail = await getDepositDetail(depositId);
    return { ...detail, warnings };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { listDeposits, getDepositDetail, createDeposit };
