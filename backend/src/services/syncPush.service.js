const pool = require('../config/db');
const { createDraftSalesReference } = require('./invoiceGeneration.service');
const { createRepInvoiceTx } = require('./repInvoiceCreate.service');
const { createRepPosReturnTx } = require('./repPosReturn.service');
const { createReceiptsSettlementTx } = require('./receiptsSettlement.service');
const { collectInvoicePaymentTx } = require('./invoiceCollect.service');
const { createRepShopTx } = require('./repShopCreate.service');
const { createDirectUnloadingTx, updateUnloadingItemsTx } = require('./syncUnloading.service');
const { createGrnDraftTx } = require('./syncGrn.service');

const APPLIED = 'applied';
const REJECTED = 'rejected';

async function findIdempotentResult(client, clientMutationId, userId) {
  const { rows } = await client.query(
    `SELECT result_status, result_body
     FROM sync_idempotency
     WHERE client_mutation_id = $1 AND user_id = $2
     LIMIT 1`,
    [clientMutationId, userId]
  );
  if (!rows.length) return null;
  return {
    clientMutationId,
    status: rows[0].result_status,
    ...rows[0].result_body,
  };
}

async function storeIdempotentResult(client, {
  clientMutationId,
  userId,
  deviceId,
  entityType,
  requestPayload,
  resultStatus,
  resultBody,
}) {
  await client.query(
    `INSERT INTO sync_idempotency
       (client_mutation_id, user_id, device_id, entity_type, request_payload, result_status, result_body)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      clientMutationId,
      userId,
      deviceId || null,
      entityType,
      requestPayload ? JSON.stringify(requestPayload) : null,
      resultStatus,
      JSON.stringify(resultBody),
    ]
  );
}

async function writeAuditLog(client, {
  clientMutationId,
  userId,
  deviceId,
  entityType,
  success,
  errorCode,
  message,
  durationMs,
}) {
  await client.query(
    `INSERT INTO sync_audit_log
       (client_mutation_id, user_id, device_id, entity_type, operation, success, error_code, message, duration_ms)
     VALUES ($1, $2, $3, $4, 'push', $5, $6, $7, $8)`,
    [
      clientMutationId,
      userId,
      deviceId || null,
      entityType,
      success,
      errorCode || null,
      message || null,
      durationMs ?? null,
    ]
  );
}

async function applyLostCallCreate(payload, user) {
  const shopId = Number(payload?.shopId);
  if (!Number.isFinite(shopId) || shopId < 1) {
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: 'shopId is required',
    };
  }

  const { rows } = await pool.query(
    `SELECT id FROM shops WHERE id = $1 AND is_active = TRUE`,
    [shopId]
  );
  if (!rows.length) {
    return {
      status: REJECTED,
      errorCode: 'SHOP_NOT_FOUND',
      message: 'Shop not found',
    };
  }

  const notes = payload?.notes ?? null;
  await pool.query(
    `INSERT INTO activity_log (user_id, action, entity_type, entity_id, details)
     VALUES ($1, 'lost_call', 'shop', $2, $3)`,
    [user.id, shopId, notes ? JSON.stringify({ notes }) : null]
  );

  return {
    status: APPLIED,
    serverIds: { shopId },
  };
}

async function applySalesReferenceCreate(payload, user) {
  const shopId = Number(payload?.shopId);
  if (!Number.isFinite(shopId) || shopId < 1) {
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: 'shopId is required',
    };
  }
  if (!payload?.visitDate || !payload?.nextVisitDate) {
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: 'visitDate and nextVisitDate are required',
    };
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: 'At least one item is required',
    };
  }

  const items = payload.items.map((it) => {
    let productId = Number(it.productId);
    if (!Number.isFinite(productId)) {
      const match = String(it.productId ?? '').match(/_(\d+)$/);
      productId = match ? Number(match[1]) : NaN;
    }
    return {
      ...it,
      productId,
      quantity: Number(it.quantity),
      unitPrice: Number(it.unitPrice),
    };
  }).filter((it) => Number.isFinite(it.productId) && it.productId > 0);

  if (!items.length) {
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: 'Each item must have a valid productId',
    };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ref = await createDraftSalesReference({
      client,
      userId: user.id,
      role: user.role,
      shopId,
      visitDate: payload.visitDate,
      nextVisitDate: payload.nextVisitDate,
      notes: payload.notes,
      items,
    });
    await client.query('COMMIT');
    return {
      status: APPLIED,
      serverIds: { salesReferenceId: ref.id },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return {
        status: REJECTED,
        errorCode: 'VALIDATION_ERROR',
        message: err.message,
      };
    }
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: err.message || 'Failed to create pre-order',
    };
  } finally {
    client.release();
  }
}

function normalizeProductId(raw) {
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  const match = String(raw ?? '').match(/_(\d+)$/);
  return match ? Number(match[1]) : NaN;
}

async function applyRepReturnCreate(payload, user) {
  const shopId = Number(payload?.shopId);
  if (!Number.isFinite(shopId) || shopId < 1) {
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: 'shopId is required',
    };
  }

  const repNotes = payload?.repNotes != null ? String(payload.repNotes).trim() : '';
  if (!repNotes) {
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: 'Return reason is required',
    };
  }

  if (!Array.isArray(payload.lines) || payload.lines.length === 0) {
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: 'Add at least one return line',
    };
  }

  const lines = payload.lines.map((ln) => ({
    productId: normalizeProductId(ln.productId),
    qtyCases: Number(ln.qtyCases) || 0,
    qtyPieces: Number(ln.qtyPieces) || 0,
    mrp: Number(ln.mrp),
  })).filter((ln) => Number.isFinite(ln.productId) && ln.productId > 0);

  if (!lines.length) {
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: 'Each line must have a valid productId',
    };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await createRepPosReturnTx({
      client,
      userId: user.id,
      role: user.role,
      shopId,
      lines,
      repNotes,
    });
    await client.query('COMMIT');
    return {
      status: APPLIED,
      serverIds: {
        returnId: result.id,
        returnNumber: result.return_number,
        creditNoteId: result.creditNoteId,
        documentNumber: result.documentNumber,
        totalAmount: result.total_amount,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return {
        status: REJECTED,
        errorCode: err.statusCode === 409 ? 'INSUFFICIENT_STOCK' : 'VALIDATION_ERROR',
        message: err.message,
      };
    }
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: err.message || 'Failed to create return',
    };
  } finally {
    client.release();
  }
}

function mapInvoiceError(err) {
  const msg = err.message || '';
  if (/stock|insufficient|fifo/i.test(msg)) {
    return { errorCode: 'INSUFFICIENT_STOCK', message: msg };
  }
  if (/credit/i.test(msg)) {
    return { errorCode: 'CREDIT_LIMIT_EXCEEDED', message: msg };
  }
  if (err.statusCode === 409) {
    return { errorCode: 'INSUFFICIENT_STOCK', message: msg };
  }
  return { errorCode: 'VALIDATION_ERROR', message: msg || 'Failed to create invoice' };
}

async function applyRepInvoiceCreate(payload, user) {
  const shopId = Number(payload?.shopId);
  if (!Number.isFinite(shopId) || shopId < 1) {
    return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: 'shopId is required' };
  }
  if (!payload?.visitDate || !payload?.nextVisitDate) {
    return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: 'visitDate and nextVisitDate are required' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await createRepInvoiceTx({ client, user, body: payload });
    await client.query('COMMIT');
    return {
      status: APPLIED,
      serverIds: {
        invoiceId: result.invoice_id,
        invoiceNumber: result.invoice_number,
        totalAmount: result.total_amount,
        balanceDue: result.balance_due,
        status: result.status,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      const mapped = mapInvoiceError(err);
      return { status: REJECTED, ...mapped };
    }
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: err.message || 'Failed to create invoice',
    };
  } finally {
    client.release();
  }
}

async function applyReceiptsSettlementCreate(payload, user) {
  const shopId = Number(payload?.shopId);
  if (!Number.isFinite(shopId) || shopId < 1) {
    return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: 'shopId is required' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await createReceiptsSettlementTx({ client, user, body: payload });
    await client.query('COMMIT');
    return {
      status: APPLIED,
      serverIds: {
        shopId,
        receiptNumber: result.receipt_number,
        applied: result.applied,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: err.message };
    }
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: err.message || 'Failed to record receipts settlement',
    };
  } finally {
    client.release();
  }
}

async function applyInvoiceCollectCreate(payload, user) {
  const invoiceId = Number(payload?.invoiceId);
  if (!Number.isFinite(invoiceId) || invoiceId < 1) {
    return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: 'invoiceId is required' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await collectInvoicePaymentTx({ client, user, body: payload });
    await client.query('COMMIT');
    return {
      status: APPLIED,
      serverIds: {
        invoiceId: result.invoice_id,
        receiptNumber: result.receipt_number,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.statusCode) {
      return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: err.message };
    }
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: err.message || 'Failed to collect payment',
    };
  } finally {
    client.release();
  }
}

async function applyRepShopCreate(payload) {
  const name = String(payload?.name || '').trim();
  if (!name) {
    return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: 'Shop name is required' };
  }
  const categoryId = Number(payload?.categoryId);
  const routeId = Number(payload?.routeId);
  if (!Number.isFinite(categoryId) || categoryId < 1 || !Number.isFinite(routeId) || routeId < 1) {
    return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: 'categoryId and routeId are required' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const shop = await createRepShopTx({ client, body: payload });
    await client.query('COMMIT');
    return {
      status: APPLIED,
      serverIds: {
        shopId: shop.id,
        tempShopId: payload?.tempShopId || null,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: err.message || 'Failed to create shop',
    };
  } finally {
    client.release();
  }
}

async function applyUnloadingCreate(payload, user) {
  const salespersonId = Number(payload?.salespersonId);
  if (!Number.isFinite(salespersonId) || salespersonId < 1) {
    return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: 'salespersonId is required' };
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const unloading = await createDirectUnloadingTx(
      client,
      {
        salespersonId,
        notes: payload?.notes,
        items: payload?.items || [],
      },
      user.id
    );
    await client.query('COMMIT');
    return {
      status: APPLIED,
      serverIds: {
        unloadingId: unloading.id,
        tempUnloadingId: payload?.tempUnloadingId || null,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: err.message || 'Failed to create unloading',
    };
  } finally {
    client.release();
  }
}

async function applyUnloadingUpdateItems(payload, user) {
  const unloadingId = Number(payload?.unloadingId);
  if (!Number.isFinite(unloadingId) || unloadingId < 1) {
    return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: 'unloadingId is required' };
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await updateUnloadingItemsTx(client, unloadingId, payload?.items || []);
    await client.query(
      `UPDATE unloadings SET updated_at = NOW() WHERE id = $1`,
      [unloadingId]
    );
    await client.query('COMMIT');
    return { status: APPLIED, serverIds: { unloadingId } };
  } catch (err) {
    await client.query('ROLLBACK');
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: err.message || 'Failed to update unloading',
    };
  } finally {
    client.release();
  }
}

async function applyGrnCreate(payload, user) {
  const poId = Number(payload?.poId);
  if (!Number.isFinite(poId) || poId < 1) {
    return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: 'poId is required' };
  }
  if (!payload?.receivedDate) {
    return { status: REJECTED, errorCode: 'VALIDATION_ERROR', message: 'receivedDate is required' };
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const grn = await createGrnDraftTx(
      client,
      {
        poId,
        receivedDate: payload.receivedDate,
        notes: payload.notes,
        items: (payload.items || []).map((i) => ({
          productId: Number(i.productId),
          batchNo: i.batchNo,
          qtyReceived: Number(i.qtyReceived),
          qtyDamaged: Number(i.qtyDamaged || 0),
          costPrice: Number(i.costPrice),
          expiryDate: i.expiryDate,
        })),
      },
      user.id
    );
    await client.query('COMMIT');
    return {
      status: APPLIED,
      serverIds: { grnId: grn.id, grnNumber: grn.grn_number },
    };
  } catch (err) {
    await client.query('ROLLBACK');
    return {
      status: REJECTED,
      errorCode: 'VALIDATION_ERROR',
      message: err.message || 'Failed to create GRN',
    };
  } finally {
    client.release();
  }
}

const HANDLERS = {
  lost_call_create: applyLostCallCreate,
  sales_reference_create: applySalesReferenceCreate,
  rep_return_create: applyRepReturnCreate,
  rep_invoice_create: applyRepInvoiceCreate,
  receipts_settlement_create: applyReceiptsSettlementCreate,
  invoice_collect_create: applyInvoiceCollectCreate,
  rep_shop_create: applyRepShopCreate,
  unloading_create: applyUnloadingCreate,
  unloading_update_items: applyUnloadingUpdateItems,
  grn_create: applyGrnCreate,
};

/**
 * Process one queued mutation (idempotent).
 * @returns {Promise<object>} result for client
 */
async function processMutation(mutation, user, deviceId) {
  const started = Date.now();
  const clientMutationId = mutation.clientMutationId;
  const type = mutation.type;
  const payload = mutation.payload ?? {};
  const entityType = type?.replace(/_create$/, '') || type || 'unknown';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const cached = await findIdempotentResult(client, clientMutationId, user.id);
    if (cached) {
      await client.query('COMMIT');
      return cached;
    }

    const handler = HANDLERS[type];
    if (!handler) {
      const rejected = {
        clientMutationId,
        status: REJECTED,
        errorCode: 'UNKNOWN_TYPE',
        message: `Unsupported mutation type: ${type}`,
      };
      await storeIdempotentResult(client, {
        clientMutationId,
        userId: user.id,
        deviceId,
        entityType,
        requestPayload: payload,
        resultStatus: REJECTED,
        resultBody: rejected,
      });
      await writeAuditLog(client, {
        clientMutationId,
        userId: user.id,
        deviceId,
        entityType,
        success: false,
        errorCode: 'UNKNOWN_TYPE',
        message: rejected.message,
        durationMs: Date.now() - started,
      });
      await client.query('COMMIT');
      return rejected;
    }

    const outcome = await handler(payload, user);
    const result = {
      clientMutationId,
      ...outcome,
    };

    await storeIdempotentResult(client, {
      clientMutationId,
      userId: user.id,
      deviceId,
      entityType,
      requestPayload: payload,
      resultStatus: outcome.status,
      resultBody: result,
    });

    await writeAuditLog(client, {
      clientMutationId,
      userId: user.id,
      deviceId,
      entityType,
      success: outcome.status === APPLIED,
      errorCode: outcome.errorCode || null,
      message: outcome.message || null,
      durationMs: Date.now() - started,
    });

    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * @param {{ deviceId?: string, mutations: object[] }} input
 * @param {object} user req.user
 */
async function pushMutations({ deviceId, mutations }, user) {
  const results = [];
  for (const mutation of mutations) {
    if (!mutation?.clientMutationId || !mutation?.type) {
      results.push({
        clientMutationId: mutation?.clientMutationId || null,
        status: REJECTED,
        errorCode: 'VALIDATION_ERROR',
        message: 'clientMutationId and type are required',
      });
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    const result = await processMutation(mutation, user, deviceId);
    results.push(result);
  }
  return { success: true, results };
}

module.exports = {
  pushMutations,
  APPLIED,
  REJECTED,
};
