import api from '../../services/api';
import { isAppOffline } from '../connectivity';
import { ENTITY_TYPES } from '../db';
import { isOfflineError } from '../offlineErrors';
import { promoteChequeBlobToQueue } from './chequeQueue.repo';
import { enqueueMutation } from './syncQueue.repo';
import { enqueueAndMaybeSync } from '../syncWorker';

/**
 * Collect payment on a single invoice — API when online, outbox when offline.
 */
export async function submitInvoiceCollect(body) {
  const invoiceId = Number.parseInt(String(body.invoiceId), 10);
  const payload = {
    invoiceId,
    mode: body.mode,
    amount: Number(body.amount),
  };

  let dependencies = [];
  if (body.mode === 'cheque') {
    payload.chequeNo = body.chequeNo;
    payload.bank = body.bank;
    payload.chequeDate = body.chequeDate;
    if (body.chequeImagePath) payload.chequeImagePath = body.chequeImagePath;
  }

  if (!isAppOffline()) {
    try {
      const res = await api.post(`/invoices/${invoiceId}/collect-payment`, {
        mode: payload.mode,
        amount: payload.amount,
        ...(payload.mode === 'cheque' ? {
          chequeNo: payload.chequeNo,
          bank: payload.bank,
          chequeDate: payload.chequeDate,
          chequeImagePath: payload.chequeImagePath,
        } : {}),
      });
      return {
        mode: 'online',
        receipt_number: res.data?.receipt_number,
        amount_collected: res.data?.amount_collected,
      };
    } catch (err) {
      if (!isOfflineError(err)) throw err;
    }
  }

  if (body.mode === 'cheque' && body.chequeBlobId) {
    const queueId = await promoteChequeBlobToQueue(body.chequeBlobId);
    dependencies = [queueId];
  }

  const queueItem = await enqueueAndMaybeSync(() =>
    enqueueMutation({
      entityType: ENTITY_TYPES.invoiceCollect,
      payload,
      dependencies,
    })
  );

  return { mode: 'queued', queueItem };
}
