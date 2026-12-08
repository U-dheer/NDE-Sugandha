import api from './api';

export const productCategoriesApi = {
  list:   ()           => api.get('/product-categories'),
  create: (data)       => api.post('/product-categories', data),
  update: (id, data)   => api.put(`/product-categories/${id}`, data),
  delete: (id)         => api.delete(`/product-categories/${id}`),
};

export const productsApi = {
  list:         (params)       => api.get('/products', { params }),
  get:          (id)           => api.get(`/products/${id}`),
  create:       (data)         => api.post('/products', data),
  update:       (id, data)     => api.put(`/products/${id}`, data),
  deactivate:   (id)           => api.patch(`/products/${id}/deactivate`),
  reactivate:   (id)           => api.patch(`/products/${id}/reactivate`),
  delete:       (id)           => api.delete(`/products/${id}`),
  getPrices:       (id)              => api.get(`/products/${id}/prices`),
  updatePrices:    (id, prices)      => api.put(`/products/${id}/prices`, { prices }),
  getFreeIssues:   (id)              => api.get(`/products/${id}/free-issues`),
  updateFreeIssues:(id, freeIssues)  => api.put(`/products/${id}/free-issues`, { freeIssues }),
};

export const supplierApi = {
  list: (params) => api.get('/suppliers', { params }),
  get: (id) => api.get(`/suppliers/${id}`),
  create: (payload) => api.post('/suppliers', payload),
  update: (id, payload) => api.put(`/suppliers/${id}`, payload),
  deactivate:  (id) => api.patch(`/suppliers/${id}/deactivate`),
  reactivate:  (id) => api.patch(`/suppliers/${id}/reactivate`),
  delete:      (id) => api.delete(`/suppliers/${id}`),
};

export const poApi = {
  list: (params) => api.get('/purchase-orders', { params }),
  get: (id) => api.get(`/purchase-orders/${id}`),
  create: (payload) => api.post('/purchase-orders', payload),
  update: (id, payload) => api.put(`/purchase-orders/${id}`, payload),
  transition: (id, toStatus) => api.patch(`/purchase-orders/${id}/status`, { toStatus }),
  delete:     (id)           => api.delete(`/purchase-orders/${id}`),
  getPdfBlob: (id)           => api.get(`/purchase-orders/${id}/pdf`, { responseType: 'blob', timeout: 60000 }),
};

export const grnApi = {
  list: (params) => api.get('/grn', { params }),
  get: (id) => api.get(`/grn/${id}`),
  create: (payload) => api.post('/grn', payload),
  approve: (id) => api.patch(`/grn/${id}/approve`),
  stockBatches: (id) => api.get(`/grn/${id}/stock-batches`),
};

export const rtsApi = {
  list: (params) => api.get('/rts', { params }),
  get: (id) => api.get(`/rts/${id}`),
  create: (payload) => api.post('/rts', payload),
  approve: (id) => api.patch(`/rts/${id}/approve`),
  printUrl: (id) => `/api/rts/${id}/print`,
};
