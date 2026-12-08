/**
 * Rep "POS" returns: no invoice / FIFO allocation; MRP × category discount;
 * on finalize → credit_note + settlements + remainder → customer.advance_balance.
 *
 * Stock routing (migration 064):
 *   NEW returns (condition present) → 'return_stock' store (RPR-{id}-{lineId} batch)
 *   OLD returns (condition NULL)    → 'rep' store (backward compat — already in DB)
 *
 * Processing:
 *   NEW → admin picks action per line: marketing | dispose | raw_material
 *   OLD → admin splits usableQty / damagedQty (existing behaviour)
 */

const { getSalespersonIdByUserId, assertShopAccess } = require('./invoiceGeneration.service');
const { applyCreditNoteSettlements } = require('./creditNoteSettlement.service');

const VALID_CONDITIONS  = ['good', 'damage', 'expire'];
const VALID_DISPOSITIONS = ['marketing', 'dispose', 'raw_material'];

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

async function nextCreditNoteNumber(client) {
  const year = new Date().getFullYear();
  const { rows } = await client.query(
    `INSERT INTO credit_note_sequences (year, last_number) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_number = credit_note_sequences.last_number + 1
     RETURNING last_number`,
    [year]
  );
  const n = rows[0].last_number;
  return `CN-${year}-${String(n).padStart(5, '0')}`;
}

function computeLineValue(qtyTotal, mrp, discountPercent) {
  const d = Number(discountPercent) || 0;
  const mult = 1 - Math.min(100, Math.max(0, d)) / 100;
  return round2(Number(qtyTotal) * Number(mrp) * mult);
}

async function loadShopDiscount(client, shopId) {
  const { rows } = await client.query(
    `SELECT s.id AS shop_id, s.customer_id, c.category_id,
            COALESCE(cc.default_discount_percent, 0)::numeric AS discount_percent
     FROM shops s
     JOIN customers c ON c.id = s.customer_id
     JOIN customer_categories cc ON cc.id = c.category_id
     WHERE s.id = $1 AND s.is_active = TRUE`,
    [shopId]
  );
  return rows[0] || null;
}

async function addRepStockFromReturnLine(client, { salespersonId, productId, qty, unitCost, lineId, returnId }) {
  const batchNo = `RPR-${returnId}-${lineId}`;
  // All new returns go to return_stock (separate from rep van stock)
  await client.query(
    `INSERT INTO stock_batches (
       product_id, batch_no, store_type, qty_available, cost_price, expiry_date, grn_item_id, salesperson_id
     ) VALUES ($1, $2, 'return_stock', $3, $4, NULL, NULL, $5)`,
    [productId, batchNo, qty, round2(unitCost), salespersonId]
  );
}

/**
 * Stock in + credit note + settlements + mark approved (from pending).
 */
async function finalizeRepPosReturnTx({ client, returnId, actorUserId }) {
  const { rows: rRows } = await client.query(`SELECT * FROM rep_pos_returns WHERE id = $1 FOR UPDATE`, [returnId]);
  if (!rRows.length) {
    const err = new Error('Return not found');
    err.statusCode = 404;
    throw err;
  }
  const ret = rRows[0];
  if (ret.voided_at) {
    const err = new Error('Return is voided');
    err.statusCode = 400;
    throw err;
  }
  if (ret.status !== 'pending') {
    const err = new Error('Only pending returns can be finalized');
    err.statusCode = 400;
    throw err;
  }

  const { rows: lines } = await client.query(
    `SELECT l.*, p.name AS product_name,
            COALESCE(p.product_cost, p.retail_price, p.default_selling_price, 0)::numeric AS unit_cost_basis
     FROM rep_pos_return_lines l
     JOIN products p ON p.id = l.product_id
     WHERE l.rep_pos_return_id = $1`,
    [returnId]
  );

  for (const ln of lines) {
    const qty = parseFloat(ln.qty_total);
    const cost = Math.max(0, parseFloat(ln.unit_cost_basis) || 0);
    await addRepStockFromReturnLine(client, {
      salespersonId: ret.salesperson_id,
      productId: ln.product_id,
      qty,
      unitCost: cost,
      lineId: ln.id,
      returnId,
    });
  }

  const totalAmount = round2(lines.reduce((s, ln) => s + parseFloat(ln.line_value), 0));
  const docNo = await nextCreditNoteNumber(client);

  const { rows: cnRows } = await client.query(
    `INSERT INTO credit_notes (return_id, rep_pos_return_id, customer_id, original_invoice_id, document_number, total_amount)
     VALUES (NULL, $1, $2, NULL, $3, $4)
     RETURNING id`,
    [returnId, ret.customer_id, docNo, totalAmount]
  );
  const creditNoteId = cnRows[0].id;

  const { remaining } = await applyCreditNoteSettlements({
    client,
    creditNoteId,
    customerId: ret.customer_id,
    totalAmount,
  });

  if (remaining > 0) {
    await client.query(
      `UPDATE customers SET advance_balance = COALESCE(advance_balance, 0) + $1, updated_at = NOW() WHERE id = $2`,
      [round2(remaining), ret.customer_id]
    );
  }

  await client.query(
    `UPDATE rep_pos_returns
     SET status = 'approved', reviewed_by_user_id = $2, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [returnId, actorUserId]
  );

  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'rep_pos_return_approve', 'rep_pos_return', $2, $3::jsonb)`,
    [
      actorUserId,
      returnId,
      JSON.stringify({
        credit_note_id: creditNoteId,
        document_number: docNo,
        total_amount: totalAmount,
        remaining_to_advance: round2(remaining),
      }),
    ]
  );

  return { creditNoteId, documentNumber: docNo, totalAmount, remainingToAdvance: round2(remaining) };
}

/**
 * Create rep POS return + lines, then finalize in the same transaction (no office approval).
 * lines: [{ productId, qtyCases, qtyPieces, mrp, condition? }]
 *   condition: 'good' | 'damage' | 'expire'  (required for new UI; optional for offline backward compat)
 */
async function createRepPosReturnTx({
  client,
  userId,
  role,
  shopId,
  lines,
  repNotes,
  targetSalespersonId,   // admin can specify which rep owns this return
}) {
  const notesHeader = repNotes != null ? String(repNotes).trim() : '';
  if (!notesHeader) {
    const err = new Error('Return reason is required');
    err.statusCode = 400;
    throw err;
  }
  const notesDb = notesHeader.slice(0, 4000);

  const isAdmin = ['admin', 'accountant', 'warehouse'].includes(role);
  let sid;

  if (isAdmin && targetSalespersonId) {
    sid = Number(targetSalespersonId);
    const { rows: spCheck } = await client.query(
      `SELECT id FROM salespersons WHERE id = $1`, [sid]
    );
    if (!spCheck.length) {
      const err = new Error('Salesperson not found'); err.statusCode = 400; throw err;
    }
  } else {
    const spId = await getSalespersonIdByUserId(userId, client);
    if (!spId && !isAdmin) {
      const err = new Error('No salesperson profile for this user');
      err.statusCode = 400; throw err;
    }
    sid = spId;
  }

  if (!sid) {
    const err = new Error('Salesperson is required for this return');
    err.statusCode = 400; throw err;
  }

  await assertShopAccess({ client, shopId, salespersonId: sid, role });

  const shopRow = await loadShopDiscount(client, shopId);
  if (!shopRow) {
    const err = new Error('Shop not found');
    err.statusCode = 404;
    throw err;
  }
  const discountPct = parseFloat(shopRow.discount_percent ?? 0);

  if (!Array.isArray(lines) || lines.length === 0) {
    const err = new Error('Add at least one return line');
    err.statusCode = 400;
    throw err;
  }

  const normalized = [];
  let total = 0;

  for (const ln of lines) {
    const pid = Number(ln.productId);
    const qtyCases = Number(ln.qtyCases) || 0;
    const qtyPieces = Number(ln.qtyPieces) || 0;
    const mrp = Number(ln.mrp);
    const condition = VALID_CONDITIONS.includes(ln.condition) ? ln.condition : null;

    if (!Number.isFinite(pid) || pid < 1) {
      const err = new Error('Invalid productId');
      err.statusCode = 400;
      throw err;
    }
    if (!Number.isFinite(mrp) || mrp < 0) {
      const err = new Error('Invalid MRP');
      err.statusCode = 400;
      throw err;
    }

    const { rows: pr } = await client.query(
      `SELECT id, name, COALESCE(case_size, 1)::numeric AS case_size, is_active
       FROM products WHERE id = $1`,
      [pid]
    );
    if (!pr.length || !pr[0].is_active) {
      const err = new Error(`Product ${pid} not found or inactive`);
      err.statusCode = 400;
      throw err;
    }
    const caseSize = Math.max(1, parseFloat(pr[0].case_size));
    const qtyTotal = round2(qtyCases * caseSize + qtyPieces);
    if (qtyTotal <= 0) {
      const err = new Error(`Product ${pr[0].name}: quantity must be greater than 0`);
      err.statusCode = 400;
      throw err;
    }

    const lineVal = computeLineValue(qtyTotal, mrp, discountPct);
    total = round2(total + lineVal);
    normalized.push({
      product_id: pid,
      qty_total: qtyTotal,
      mrp_applied: round2(mrp),
      category_discount_percent: discountPct,
      line_value: lineVal,
      reason: 'other',
      notes: null,
      condition,
    });
  }

  const { rows: ins } = await client.query(
    `INSERT INTO rep_pos_returns (
       shop_id, customer_id, salesperson_id, created_by_user_id,
       status, category_discount_percent, total_amount, rep_notes
     ) VALUES ($1,$2,$3,$4,'pending',$5,$6,$7)
     RETURNING id, created_at`,
    [shopId, shopRow.customer_id, sid, userId, discountPct, total, notesDb]
  );
  const retId = ins[0].id;
  const y = new Date(ins[0].created_at).getFullYear();
  const returnNumber = `RPR-${y}-${String(retId).padStart(6, '0')}`;
  await client.query(`UPDATE rep_pos_returns SET return_number = $1 WHERE id = $2`, [returnNumber, retId]);

  for (const nl of normalized) {
    await client.query(
      `INSERT INTO rep_pos_return_lines (
         rep_pos_return_id, product_id, qty_total, mrp_applied,
         category_discount_percent, line_value, reason, notes, condition
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        retId,
        nl.product_id,
        nl.qty_total,
        nl.mrp_applied,
        nl.category_discount_percent,
        nl.line_value,
        nl.reason,
        nl.notes,
        nl.condition,
      ]
    );
  }

  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'rep_pos_return_create', 'rep_pos_return', $2, $3::jsonb)`,
    [userId, retId, JSON.stringify({ shop_id: shopId, total_amount: total, return_number: returnNumber })]
  );

  const fin = await finalizeRepPosReturnTx({ client, returnId: retId, actorUserId: userId });

  return {
    id: retId,
    return_number: returnNumber,
    total_amount: total,
    category_discount_percent: discountPct,
    status: 'approved',
    rep_notes: notesDb,
    ...fin,
  };
}

/**
 * Legacy / manual office approval of a still-pending return.
 */
async function approveRepPosReturnTx({ client, returnId, reviewerUserId }) {
  return finalizeRepPosReturnTx({ client, returnId, actorUserId: reviewerUserId });
}

async function rejectRepPosReturnTx({ client, returnId, reviewerUserId, rejectionReason }) {
  const reason = (rejectionReason || '').trim();
  if (!reason) {
    const err = new Error('rejectionReason is required');
    err.statusCode = 400;
    throw err;
  }
  const { rows } = await client.query(`SELECT status, voided_at FROM rep_pos_returns WHERE id = $1 FOR UPDATE`, [returnId]);
  if (!rows.length) {
    const err = new Error('Return not found');
    err.statusCode = 404;
    throw err;
  }
  if (rows[0].voided_at) {
    const err = new Error('Return is voided');
    err.statusCode = 400;
    throw err;
  }
  if (rows[0].status !== 'pending') {
    const err = new Error('Only pending returns can be rejected');
    err.statusCode = 400;
    throw err;
  }
  await client.query(
    `UPDATE rep_pos_returns
     SET status = 'rejected', rejection_reason = $2, reviewed_by_user_id = $3, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [returnId, reason, reviewerUserId]
  );
}

/**
 * Process returned goods after handover.
 *
 * NEW flow (line.condition IS NOT NULL):
 *   lines = [{ lineId, action: 'marketing'|'dispose'|'raw_material' }]
 *   action defaults: good→marketing, damage/expire→dispose
 *
 * OLD flow (line.condition IS NULL — backward compat):
 *   lines = [{ lineId, usableQty, damagedQty }]
 *   usable→marketing, damaged→stock_adjustments write-off
 */
async function processRepPosReturnTx({ client, returnId, actorUserId, lines }) {
  const { rows: rRows } = await client.query(
    `SELECT * FROM rep_pos_returns WHERE id = $1 FOR UPDATE`,
    [returnId]
  );
  if (!rRows.length) {
    const err = new Error('Return not found'); err.statusCode = 404; throw err;
  }
  const ret = rRows[0];
  if (ret.voided_at) {
    const err = new Error('Return is voided'); err.statusCode = 400; throw err;
  }
  if (ret.handover_status !== 'handovered') {
    const err = new Error('Return must be handovered before processing'); err.statusCode = 400; throw err;
  }
  if (ret.processing_status === 'processed') {
    const err = new Error('Return is already processed'); err.statusCode = 400; throw err;
  }

  const { rows: dbLines } = await client.query(
    `SELECT l.*, p.name AS product_name,
            COALESCE(p.product_cost, p.retail_price, p.default_selling_price, 0)::numeric AS unit_cost
     FROM rep_pos_return_lines l
     JOIN products p ON p.id = l.product_id
     WHERE l.rep_pos_return_id = $1`,
    [returnId]
  );

  const inputMap = new Map((lines || []).map(l => [Number(l.lineId), l]));

  for (const dbLine of dbLines) {
    const batchNo = `RPR-${returnId}-${dbLine.id}`;

    // Find batch — new returns in return_stock, old in rep store
    const { rows: bRows } = await client.query(
      `SELECT id, qty_available, store_type FROM stock_batches
       WHERE batch_no = $1 AND store_type IN ('rep', 'return_stock')`,
      [batchNo]
    );
    const batch   = bRows[0] || null;
    const batchId = batch?.id || null;

    if (dbLine.condition) {
      // ── NEW FLOW ─────────────────────────────────────────────
      const input = inputMap.get(Number(dbLine.id)) || {};
      const defaultAction = dbLine.condition === 'good' ? 'marketing' : 'dispose';
      const action = VALID_DISPOSITIONS.includes(input.action) ? input.action : defaultAction;

      const qty      = Number(dbLine.qty_total);
      const unitCost = round2(Number(dbLine.unit_cost) || 0);

      // Zero out the return_stock batch
      if (batchId) {
        await client.query(
          `UPDATE stock_batches SET qty_available = 0, updated_at = NOW() WHERE id = $1`,
          [batchId]
        );
      }

      if (action === 'marketing') {
        const mktBatchNo = `MKT-RPR-${returnId}-${dbLine.id}`;
        await client.query(
          `INSERT INTO stock_batches
             (product_id, batch_no, store_type, qty_available, cost_price, expiry_date, grn_item_id, salesperson_id)
           VALUES ($1, $2, 'marketing', $3, $4, NULL, NULL, NULL)`,
          [dbLine.product_id, mktBatchNo, qty, unitCost]
        );
      } else if (action === 'raw_material') {
        const rawBatchNo = `RAW-RPR-${returnId}-${dbLine.id}`;
        await client.query(
          `INSERT INTO stock_batches
             (product_id, batch_no, store_type, qty_available, cost_price, expiry_date, grn_item_id, salesperson_id)
           VALUES ($1, $2, 'raw_material', $3, $4, NULL, NULL, NULL)`,
          [dbLine.product_id, rawBatchNo, qty, unitCost]
        );
      } else {
        // dispose — write off to stock_adjustments
        await client.query(
          `INSERT INTO stock_adjustments (product_id, batch_id, adjustment_type, quantity, reason, created_by)
           VALUES ($1, $2, 'damage', $3, $4, $5)`,
          [
            dbLine.product_id,
            batchId,
            qty,
            `Disposed — ${ret.return_number || `RPR #${returnId}`} line ${dbLine.id} (${dbLine.condition})`,
            actorUserId,
          ]
        );
      }

      await client.query(
        `UPDATE rep_pos_return_lines SET disposition = $1 WHERE id = $2`,
        [action, dbLine.id]
      );

    } else {
      // ── OLD FLOW (backward compat) ────────────────────────────
      const input      = inputMap.get(Number(dbLine.id)) || {};
      const usableQty  = Math.max(0, Number(input.usableQty)  || 0);
      const damagedQty = Math.max(0, Number(input.damagedQty) || 0);
      const qtyTotal   = Number(dbLine.qty_total);

      if (Math.abs(usableQty + damagedQty - qtyTotal) > 0.001) {
        const err = new Error(
          `${dbLine.product_name}: usable (${usableQty}) + damaged (${damagedQty}) must equal returned qty (${qtyTotal})`
        );
        err.statusCode = 400; throw err;
      }

      if (batchId) {
        await client.query(
          `UPDATE stock_batches SET qty_available = 0, updated_at = NOW() WHERE id = $1`,
          [batchId]
        );
      }

      if (usableQty > 0 && batch && Number(batch.qty_available) > 0) {
        const mktBatchNo = `MKT-RPR-${returnId}-${dbLine.id}`;
        const unitCost = round2(Number(dbLine.unit_cost) || 0);
        await client.query(
          `INSERT INTO stock_batches
             (product_id, batch_no, store_type, qty_available, cost_price, expiry_date, grn_item_id, salesperson_id)
           VALUES ($1, $2, 'marketing', $3, $4, NULL, NULL, NULL)`,
          [dbLine.product_id, mktBatchNo, usableQty, unitCost]
        );
      }

      if (damagedQty > 0) {
        await client.query(
          `INSERT INTO stock_adjustments (product_id, batch_id, adjustment_type, quantity, reason, created_by)
           VALUES ($1, $2, 'damage', $3, $4, $5)`,
          [
            dbLine.product_id,
            batchId,
            damagedQty,
            `Damaged goods — ${ret.return_number || `RPR #${returnId}`} line ${dbLine.id}`,
            actorUserId,
          ]
        );
      }

      await client.query(
        `UPDATE rep_pos_return_lines SET usable_qty = $1, damaged_qty = $2 WHERE id = $3`,
        [usableQty, damagedQty, dbLine.id]
      );
    }
  }

  await client.query(
    `UPDATE rep_pos_returns
     SET processing_status = 'processed', processed_at = NOW(), processed_by_user_id = $2, updated_at = NOW()
     WHERE id = $1`,
    [returnId, actorUserId]
  );

  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'rep_pos_return_process', 'rep_pos_return', $2, $3::jsonb)`,
    [actorUserId, returnId, JSON.stringify({ return_number: ret.return_number })]
  );
}

/**
 * Soft-remove from lists. Does not reverse stock, credit notes, or advance balance.
 */
async function voidRepPosReturnTx({ client, returnId, actorUserId, voidReason }) {
  const reason = (voidReason || '').trim();
  if (!reason) {
    const err = new Error('voidReason is required');
    err.statusCode = 400;
    throw err;
  }
  const { rows } = await client.query(
    `UPDATE rep_pos_returns
     SET voided_at = NOW(), voided_by_user_id = $2, void_reason = $3, updated_at = NOW()
     WHERE id = $1 AND voided_at IS NULL
     RETURNING id, status`,
    [returnId, actorUserId, reason]
  );
  if (!rows.length) {
    const err = new Error('Return not found or already removed');
    err.statusCode = 404;
    throw err;
  }
  await client.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'rep_pos_return_void', 'rep_pos_return', $2, $3::jsonb)`,
    [actorUserId, returnId, JSON.stringify({ prior_status: rows[0].status, reason })]
  );
}

module.exports = {
  round2,
  computeLineValue,
  loadShopDiscount,
  createRepPosReturnTx,
  finalizeRepPosReturnTx,
  approveRepPosReturnTx,
  rejectRepPosReturnTx,
  voidRepPosReturnTx,
  processRepPosReturnTx,
};
