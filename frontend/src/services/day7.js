import api from './api';

export const salespersonApi = {
  list: (params) => api.get('/salespersons', { params }),
  get: (id) => api.get(`/salespersons/${id}`),
  getProfile: (id) => api.get(`/salespersons/${id}/profile`),
  getKpiTargets: (id) => api.get(`/salespersons/${id}/kpi-targets`),
  saveKpiTargets: (id, payload) => api.put(`/salespersons/${id}/kpi-targets`, payload),
  getKpiAchievements: (id, params) => api.get(`/salespersons/${id}/kpi-achievements`, { params }),
  getKpiDailyMatrix: (id, month) => api.get(`/salespersons/${id}/kpi/daily-matrix`, { params: { month } }),
  create: (payload) => api.post('/salespersons', payload),
  update: (id, payload) => api.patch(`/salespersons/${id}`, payload),
  listAdminNotes: (params) => api.get('/salespersons/notes/admin', { params }),
  markNoteRead: (id) => api.patch(`/salespersons/notes/${id}/read`),
};

export const salesRouteApi = {
  list: (params) => api.get('/sales-routes', { params }),
  create: (payload) => api.post('/sales-routes', payload),
  update: (id, payload) => api.patch(`/sales-routes/${id}`, payload),
  remove: (id) => api.delete(`/sales-routes/${id}`),
};

export const shopApi = {
  list: (params) => api.get('/shops', { params }),
  get: (id) => api.get(`/shops/${id}`),
  pendingVisits: () => api.get('/shops/pending-visits'),
  create: (payload) => api.post('/shops', payload),
  update: (id, payload) => api.patch(`/shops/${id}`, payload),
  remove: (id) => api.delete(`/shops/${id}`),
  lostCall: (id, notes) => api.post(`/shops/${id}/lost-call`, { notes: notes || null }),
  getMessages: (id) => api.get(`/shops/${id}/messages`),
  createMessage: (id, message) => api.post(`/shops/${id}/messages`, { message }),
  deleteMessage: (id, msgId) => api.delete(`/shops/${id}/messages/${msgId}`),
  visitLog: (id) => api.get(`/shops/${id}/visit-log`),
};

export const loadingSheetApi = {
  list: (params) => api.get('/loading-sheets', { params }),
  get: (id) => api.get(`/loading-sheets/${id}`),
  create: (payload) => api.post('/loading-sheets', payload),
  update: (id, payload) => api.patch(`/loading-sheets/${id}`, payload),
  approve: (id) => api.post(`/loading-sheets/${id}/approve`),
  cancel: (id) => api.patch(`/loading-sheets/${id}/cancel`),
  remove: (id) => api.delete(`/loading-sheets/${id}`),
  exportXlsxUrl: (id) => `/api/loading-sheets/${id}/export.xlsx`,
  getMarketingStock: () => api.get('/loading-sheets/marketing-stock'),
};

export const unloadingApi = {
  list: (params) => api.get('/unloadings', { params }),
  get: (id) => api.get(`/unloadings/${id}`),
  create: (payload) => api.post('/unloadings', payload),
  updateItems: (id, items) => api.patch(`/unloadings/${id}/items`, { items }),
  approve: (id) => api.post(`/unloadings/${id}/approve`),
  cancel: (id) => api.patch(`/unloadings/${id}/cancel`),
};

export const salesReturnUnloadingApi = {
  list: (params) => api.get('/sales-return-unloadings', { params }),
  get: (id) => api.get(`/sales-return-unloadings/${id}`),
  create: (payload) => api.post('/sales-return-unloadings', payload),
  update: (id, payload) => api.patch(`/sales-return-unloadings/${id}`, payload),
  approve: (id) => api.post(`/sales-return-unloadings/${id}/approve`),
  cancel: (id) => api.patch(`/sales-return-unloadings/${id}/cancel`),
};

export const repReminderApi = {
  list: () => api.get('/rep/reminders'),
  create: (title, reminderDate) => api.post('/rep/reminders', { title, reminderDate }),
  update: (id, payload) => api.patch(`/rep/reminders/${id}`, payload),
  remove: (id) => api.delete(`/rep/reminders/${id}`),
};

export const repApi = {
  priceList: (params) => api.get('/rep/products', { params }),
  checkIn: (shopId, payload) => api.post(`/rep/shops/${shopId}/check-in`, payload),
  checkOut: (shopId, payload) => api.post(`/rep/shops/${shopId}/check-out`, payload),
  listVisits: (params) => api.get('/rep/visits', { params }),
  kpiAchievements: (params) => api.get('/rep/kpi-achievements', { params }),
};

// Owners / admins: view any rep's geo-tagged visits (optionally filtered)
export const adminVisitsApi = {
  list: (params) => api.get('/admin/visits', { params }),
};
