import api from './api';

export const customerReturnsApi = {
  list: (params) => api.get('/customer-returns', { params }),
  get: (id) => api.get(`/customer-returns/${id}`),
  searchInvoice: (q) => api.get('/customer-returns/invoice-search', { params: { q } }),
  eligible: (invoiceId) => api.get(`/customer-returns/invoice/${invoiceId}/eligible`),
  create: (payload) => api.post('/customer-returns', payload),
  approve: (id) => api.patch(`/customer-returns/${id}/approve`),
  reject: (id, rejectionReason) =>
    api.patch(`/customer-returns/${id}/reject`, { rejectionReason }),
  remove: (id) => api.delete(`/customer-returns/${id}`),
  getPdfBlob: (id, docType = 'credit') =>
    api.get(`/customer-returns/${id}/pdf`, {
      params: { docType },
      responseType: 'blob',
      timeout: 120000,
    }),
};

/** Rep “shop” returns — no invoice / FIFO line; MRP × category discount */
export const repShopReturnsApi = {
  catalog: (shopId) => api.get('/rep/shop-returns/catalog', { params: { shopId } }),
  list: (params) => api.get('/rep/shop-returns', { params }),
  get: (id) => api.get(`/rep/shop-returns/${id}`),
  create: (payload) => api.post('/rep/shop-returns', payload),
  approve: (id) => api.patch(`/rep/shop-returns/${id}/approve`),
  reject: (id, rejectionReason) =>
    api.patch(`/rep/shop-returns/${id}/reject`, { rejectionReason }),
  remove: (id, reason) => api.delete(`/rep/shop-returns/${id}`, { data: { reason } }),
  getPdfBlob: (id) =>
    api.get(`/rep/shop-returns/${id}/pdf`, {
      responseType: 'blob',
      timeout: 120000,
    }),
  handover: (id) => api.patch(`/rep/shop-returns/${id}/handover`),
  process: (id, lines) => api.patch(`/rep/shop-returns/${id}/process`, { lines }),
  getUnloadingSheet: (params) => api.get('/rep/shop-returns/unloading-sheet', { params }),
  getUnloadingSheetPdf: (params) =>
    api.get('/rep/shop-returns/unloading-sheet/pdf', {
      params,
      responseType: 'blob',
      timeout: 120000,
    }),
  getReturnStock: (params) => api.get('/rep/shop-returns/return-stock', { params }),
  getDispositionPdfBlob: (id) =>
    api.get(`/rep/shop-returns/${id}/disposition-pdf`, {
      responseType: 'blob',
      timeout: 120000,
    }),
};
