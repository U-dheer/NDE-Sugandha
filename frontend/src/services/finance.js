import api from './api';

export const financeApi = {
  dashboard:            () => api.get('/finance/dashboard'),
  listCheques:          (params) => api.get('/finance/cheques', { params }),
  getCheque:            (id) => api.get(`/finance/cheques/${id}`),
  exportCheques:        (params, format) => api.get('/finance/cheques', {
    params: { ...params, format },
    responseType: 'blob',
    timeout: 120000,
  }),
  bankingSchedule:      (params) => api.get('/finance/banking-schedule', { params }),
  listReturnCheques:    (params) => api.get('/finance/return-cheques', { params }),
  listReturnSettlements:(params) => api.get('/finance/return-settlements', { params }),
  reconciliation:       (params) => api.get('/finance/reconciliation', { params }),
  exportReconciliation: (params, format) => api.get('/finance/reconciliation', {
    params: { ...params, format },
    responseType: 'blob',
    timeout: 120000,
  }),
  handoverReport: (params) => api.get('/finance/handovers/report', { params }),
  exportHandoverReport: (params, format) => api.get('/finance/handovers/report', {
    params: { ...params, format },
    responseType: 'blob',
    timeout: 120000,
  }),
  clearCheques:         (ids) => api.post('/finance/cheques/clear', { ids }),
  bounceCheque:         (id) => api.patch(`/finance/cheques/${id}/bounce`),
  listBanks:            (params) => api.get('/finance/banks', { params }),
  createBank:           (body) => api.post('/finance/banks', body),
  updateBank:           (id, body) => api.patch(`/finance/banks/${id}`, body),
  listDeposits:         (params) => api.get('/finance/deposits', { params }),
  getDeposit:           (id) => api.get(`/finance/deposits/${id}`),
  createDeposit:        (body) => api.post('/finance/deposits', body),
};
