import api from '../../services/api';
import { isAppOffline } from '../connectivity';
import { ENTITY_TYPES } from '../db';
import { isOfflineError } from '../offlineErrors';
import { resolveChequeDependencies } from './chequeQueue.repo';
import { enqueueMutation } from './syncQueue.repo';
import { enqueueAndMaybeSync } from '../syncWorker';
import { normalizeShopIdForPayload, resolveTempShopDependencies } from './tempShop.repo';

function normalizeProductId(raw) {
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  const match = String(raw ?? '').match(/_(\d+)$/);
  return match ? Number(match[1]) : NaN;
}

function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function buildPayload(body) {
  const payments = body.payments || {};
  const hasCheque = Number(payments.cheque?.amount) > 0;

  return {
    shopId: normalizeShopIdForPayload(body.shopId),
    visitDate: body.visitDate,
    nextVisitDate: body.nextVisitDate,
    items: (body.items || [])
      .map((i) => ({
        productId: normalizeProductId(i.productId),
        quantity: Number(i.quantity),
        unitPrice: Number(i.unitPrice),
        extraDiscountPercent: Number(i.extraDiscountPercent) || 0,
      }))
      .filter((i) => Number.isFinite(i.productId) && i.productId > 0 && i.quantity > 0),
    payments,
    dueDate: body.dueDate,
    additionalDiscountPct: body.additionalDiscountPct,
    excludeInvoiceIds: Array.isArray(body.excludeInvoiceIds) ? body.excludeInvoiceIds : [],
    applyToNewInvoice: body.applyToNewInvoice !== false,
    changeDisposition: body.changeDisposition || 'change',
    customMessage: body.customMessage,
    customBillNumber: body.customBillNumber,
    isPreOrder: Boolean(body.isPreOrder),
    _hasCheque: hasCheque,
  };
}

/**
 * Create rep sales invoice — API when online, outbox when offline.
 * Cheque photos are stored locally and uploaded before invoice sync.
 */
export async function submitRepInvoice(body) {
  const payload = buildPayload(body);
  delete payload._hasCheque;

  if (!payload.items.length) {
    throw new Error('At least one item is required');
  }

  // Stable key so a retry (timeout/421/429/503) or a re-tap dedupes server-side
  // instead of creating a duplicate invoice. Caller passes one per submit session.
  const idempotencyKey = body.idempotencyKey || newIdempotencyKey();

  if (!isAppOffline() && typeof payload.shopId === 'number') {
    try {
      const apiPayload = { ...payload };
      if (apiPayload.payments?.cheque?.chequeBlobId) {
        const { chequeBlobId, ...chequeRest } = apiPayload.payments.cheque;
        apiPayload.payments = { ...apiPayload.payments, cheque: chequeRest };
      }
      const res = await api.post('/rep/invoice', apiPayload, { idempotencyKey });
      return {
        mode: 'online',
        invoice_id: res.data?.invoice_id,
        invoice_number: res.data?.invoice_number,
        total_amount: res.data?.total_amount,
        balance_due: res.data?.balance_due,
        status: res.data?.status,
        change_amount: res.data?.change_amount ?? 0,
      };
    } catch (err) {
      if (!isOfflineError(err)) throw err;
    }
  }

  let dependencies = [];
  const shopDep = await resolveTempShopDependencies(payload.shopId);
  payload.shopId = shopDep.shopId;
  dependencies.push(...shopDep.dependencies);

  if (payload.payments?.cheque?.chequeBlobId) {
    const resolved = await resolveChequeDependencies(payload.payments);
    payload.payments = resolved.payments;
    dependencies.push(...resolved.dependencies);
  }

  const queueItem = await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.repInvoice,
      payload,
      dependencies,
    })
  );

  return { mode: 'queued', queueItem, billTotal: body.billTotal };
}
