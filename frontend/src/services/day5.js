import api from './api';

export const productionApi = {
  listBom: (params) => api.get('/production/bom', { params }),
  createBomVersion: (payload) => api.post('/production/bom', payload),

  listOrders: (params) => api.get('/production/orders', { params }),
  getOrder: (id) => api.get(`/production/orders/${id}`),
  createOrder: (payload) => api.post('/production/orders', payload),
  transitionOrder: (id, toStatus) => api.patch(`/production/orders/${id}/status`, { toStatus }),
  saveOutput: (id, payload) => api.post(`/production/orders/${id}/output`, payload),
  completeOrder: (id) => api.patch(`/production/orders/${id}/complete`),

  listMins: (params) => api.get('/production/mins', { params }),
  getMin: (id) => api.get(`/production/mins/${id}`),
  createMin: (payload) => api.post('/production/mins', payload),
  approveMin: (id) => api.patch(`/production/mins/${id}/approve`),

  listTransfers: (params) => api.get('/production/transfers', { params }),
  getTransfer: (id) => api.get(`/production/transfers/${id}`),
  createTransfer: (payload) => api.post('/production/transfers', payload),
  updateTransfer: (id, payload) => api.patch(`/production/transfers/${id}`, payload),
  approveTransfer: (id) => api.patch(`/production/transfers/${id}/approve`),
};
