import api from './api';

export const stockApi = {
  listBatches: (params) => api.get('/stock/batches', { params }),
  createManualBatch: (data) => api.post('/stock/batches/manual', data),
  createManualBatchBulk: (data) => api.post('/stock/batches/manual/bulk', data),
  deductFifo: (payload) => api.post('/stock/deduct-fifo', payload),
  createAdjustment: (payload) => api.post('/stock/adjustments', payload),
  listAdjustments: (params) => api.get('/stock/adjustments', { params }),
  lowStockAlerts: (params) => api.get('/stock/alerts/low-stock', { params }),
  expiryAlerts: (params) => api.get('/stock/alerts/expiry', { params }),
  balanceReport: (params) => api.get('/stock/reports/balance', { params }),
  agingReport: (params) => api.get('/stock/reports/aging', { params }),
  balanceXlsxUrl: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return `/api/stock/reports/balance/export.xlsx${q ? `?${q}` : ''}`;
  },
  agingXlsxUrl: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return `/api/stock/reports/aging/export.xlsx${q ? `?${q}` : ''}`;
  },
  deleteBatch: (id, reason) => api.delete(`/stock/batches/${id}`, { data: { reason } }),
  bulkDeleteBatches: (batchIds, reason) => api.post('/stock/batches/bulk-delete', { batchIds, reason }),
  updateCostPrice: (batchIds, costPrice) => api.put('/stock/batches/cost-price', { batchIds, costPrice }),
  lowStockReport: (params) => api.get('/stock/reports/low-stock', { params }),
  lowStockXlsxUrl: (params = {}) => {
    const q = new URLSearchParams(params).toString();
    return `/api/stock/reports/low-stock/export.xlsx${q ? `?${q}` : ''}`;
  },
};

export const openingStockDocApi = {
  list: (params) => api.get('/opening-stock-documents', { params }),
  get: (id) => api.get(`/opening-stock-documents/${id}`),
  create: (data) => api.post('/opening-stock-documents', data),
  update: (id, data) => api.put(`/opening-stock-documents/${id}`, data),
  submit: (id) => api.post(`/opening-stock-documents/${id}/submit`),
  approve: (id) => api.post(`/opening-stock-documents/${id}/approve`),
  cancel: (id, reason) => api.post(`/opening-stock-documents/${id}/cancel`, { reason }),
};
