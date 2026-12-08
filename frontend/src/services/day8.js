import api from './api';

export const salesReferenceApi = {
  list: (params) => api.get('/sales-references', { params: params || {} }),
  get: (id) => api.get(`/sales-references/${id}`),
  create: (payload) => api.post('/sales-references', payload),
  update: (id, payload) => api.patch(`/sales-references/${id}`, payload),
  cancel: (id, payload) => api.patch(`/sales-references/${id}/cancel`, payload || {}),
  submit: (id, payload) => api.post(`/sales-references/${id}/submit`, payload),
  confirm: (id, payload) => api.post(`/sales-references/${id}/confirm`, payload),
  preOrderAvailability: (id) => api.get(`/sales-references/${id}/pre-order-availability`),
};

export const invoiceApi = {
  list: (params) => api.get('/invoices', { params }),
  get: (id) => api.get(`/invoices/${id}`),
  createRemark: (payload) => api.post('/invoices/remark', payload),
  patch: (id, payload) => api.patch(`/invoices/${id}`, payload),
  cancel: (id, payload) => api.patch(`/invoices/${id}/cancel`, payload || {}),
  getPdfBlob: (id, params) =>
    api.get(`/invoices/${id}/pdf`, { params, responseType: 'blob', timeout: 120000 }),
};

export const repReceiptsApi = {
  get: (id) => api.get(`/rep/receipts/${id}`),
};

export const missedCallsApi = {
  list:         (params) => api.get('/rep/missed-calls', { params }),
  create:       (data)   => api.post('/rep/missed-calls', data),
  resolve:      (id)     => api.patch(`/rep/missed-calls/${id}/resolve`),
  remove:       (id)     => api.delete(`/rep/missed-calls/${id}`),
  adminList:    (params) => api.get('/rep/admin/missed-calls', { params }),
  adminResolve: (id)     => api.patch(`/rep/admin/missed-calls/${id}/resolve`),
};

export const backdateApi = {
  adminList:    (params) => api.get('/rep/admin/backdate-requests', { params }),
  adminApprove: (id)     => api.post(`/rep/admin/backdate-requests/${id}/approve`),
  adminReject:  (id, reason) => api.post(`/rep/admin/backdate-requests/${id}/reject`, { reason }),
};

/** Admin-facing receipts — list/create/edit/cancel any rep's receipt, same settlement logic as the rep app. */
export const adminReceiptsApi = {
  list: (params) => api.get('/admin/receipts', { params }),
  get: (id) => api.get(`/admin/receipts/${id}`),
  shopContext: (shopId) => api.get('/admin/receipts/shop-context', { params: { shopId } }),
  create: (payload) => api.post('/admin/receipts', payload),
  update: (id, payload) => api.patch(`/admin/receipts/${id}`, payload),
  cancel: (id, reason) => api.post(`/admin/receipts/${id}/cancel`, { reason }),
  getPdfBlob: (id) =>
    api.get(`/admin/receipts/${id}/pdf`, { responseType: 'blob', timeout: 120000 }),
};
