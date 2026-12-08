import api from '../../services/api';
import { isAppOffline } from '../connectivity';
import { ENTITY_TYPES } from '../db';
import { isOfflineError } from '../offlineErrors';
import { resolveChequeDependencies } from './chequeQueue.repo';
import { enqueueMutation } from './syncQueue.repo';
import { enqueueAndMaybeSync } from '../syncWorker';
import { normalizeShopIdForPayload, resolveTempShopDependencies } from './tempShop.repo';

function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function buildPaymentsPayload(payments) {
  const out = {};
  const cash = Number(payments?.cash?.amount ?? payments?.cash) || 0;
  const ret = Number(payments?.return?.amount ?? payments?.return) || 0;
  const cheque = payments?.cheque;

  if (cash > 0) out.cash = cash;
  if (ret > 0) out.return = ret;
  if (cheque && Number(cheque.amount) > 0) {
    out.cheque = {
      amount: Number(cheque.amount),
      chequeNo: cheque.chequeNo,
      bank: cheque.bank,
      chequeDate: cheque.chequeDate,
      ...(cheque.imagePath ? { imagePath: cheque.imagePath } : {}),
      ...(cheque.chequeBlobId ? { chequeBlobId: cheque.chequeBlobId } : {}),
    };
  }
  return out;
}

/**
 * Receipts-only settlement — API when online, outbox when offline.
 */
export async function submitReceiptsSettlement(body) {
  const shopIdRaw = normalizeShopIdForPayload(body.shopId);
  const payments = buildPaymentsPayload(body.payments || {});

  // Stable key so a retry / re-tap dedupes server-side instead of double-posting.
  const idempotencyKey = body.idempotencyKey || newIdempotencyKey();

  if (!isAppOffline() && typeof shopIdRaw === 'number') {
    try {
      const apiPayments = { ...payments };
      if (apiPayments.cheque) {
        const { chequeBlobId, ...chequeRest } = apiPayments.cheque;
        apiPayments.cheque = chequeRest;
      }
      const res = await api.post(`/rep/shops/${shopIdRaw}/receipts-settlement`, {
        payments: apiPayments,
        nextVisitDate: body.nextVisitDate,
        changeDisposition: body.changeDisposition || 'change',
        ...(body.requestedDate ? { requestedDate: body.requestedDate } : {}),
        ...(Array.isArray(body.excludeInvoiceIds) && body.excludeInvoiceIds.length > 0 ? { excludeInvoiceIds: body.excludeInvoiceIds } : {}),
      }, { idempotencyKey });
      return {
        mode: 'online',
        receipt_number: res.data?.receipt_number,
        receipt_id: res.data?.receipt_id,
        backdate_status: res.data?.backdate_status,
        payments: res.data?.payments,
        applied: res.data?.applied ?? 0,
        remaining_advance: res.data?.remaining_advance ?? 0,
        change_amount: res.data?.change_amount ?? 0,
      };
    } catch (err) {
      if (!isOfflineError(err)) throw err;
    }
  }

  let queuePayments = payments;
  let dependencies = [];
  const shopDep = await resolveTempShopDependencies(shopIdRaw);

  if (payments.cheque?.chequeBlobId) {
    const resolved = await resolveChequeDependencies(payments);
    queuePayments = resolved.payments;
    dependencies.push(...resolved.dependencies);
  }
  dependencies.push(...shopDep.dependencies);

  const payload = {
    shopId: shopDep.shopId,
    nextVisitDate: body.nextVisitDate,
    payments: queuePayments,
    changeDisposition: body.changeDisposition || 'change',
    ...(body.requestedDate ? { requestedDate: body.requestedDate } : {}),
    ...(Array.isArray(body.excludeInvoiceIds) && body.excludeInvoiceIds.length > 0 ? { excludeInvoiceIds: body.excludeInvoiceIds } : {}),
  };

  const queueItem = await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.receiptsSettlement,
      payload,
      dependencies,
    })
  );

  return { mode: 'queued', queueItem };
}
