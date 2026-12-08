import api from './api';

export const customerCategoryApi = {
  list: (params) => api.get('/customer-categories', { params }),
  get: (id) => api.get(`/customer-categories/${id}`),
  create: (payload) => api.post('/customer-categories', {
    name: payload.name,
    defaultDiscountPercent: payload.defaultDiscountPercent,
    creditLimit: payload.creditLimit,
  }),
  update: (id, payload) => api.patch(`/customer-categories/${id}`, {
    name: payload.name,
    defaultDiscountPercent: payload.defaultDiscountPercent,
    creditLimit: payload.creditLimit,
    isActive: payload.isActive,
  }),
  remove: (id) => api.delete(`/customer-categories/${id}`),
};

export const customerApi = {
  list: (params) => api.get('/customers', { params }),
  get: (id) => api.get(`/customers/${id}`),
  creditSummary: (id) => api.get(`/customers/${id}/credit-summary`),
  create: (payload) => api.post('/customers', {
    name: payload.name,
    address: payload.address,
    phone: payload.phone,
    email: payload.email,
    categoryId: payload.categoryId,
    creditLimit: payload.creditLimit,
  }),
  update: (id, payload) => api.patch(`/customers/${id}`, {
    name: payload.name,
    address: payload.address,
    phone: payload.phone,
    email: payload.email,
    categoryId: payload.categoryId,
    creditLimit: payload.creditLimit,
    isActive: payload.isActive,
  }),
  deactivate: (id) => api.patch(`/customers/${id}/deactivate`),
  grantCreditOverride: (id, reason) => api.post(`/customers/${id}/credit-override`, { reason }),
  activity: (id) => api.get(`/customers/${id}/activity`),
};

export const customerPdcApi = {
  list: (customerId) => api.get(`/customers/${customerId}/pdcs`),
  create: (customerId, payload) => api.post(`/customers/${customerId}/pdcs`, {
    chequeNumber: payload.chequeNumber,
    bank: payload.bank,
    faceAmount: payload.faceAmount,
    chequeDate: payload.chequeDate,
  }),
  update: (customerId, pdcId, payload) => api.patch(`/customers/${customerId}/pdcs/${pdcId}`, {
    status: payload.status,
  }),
};

export const customerInvoiceApi = {
  list: (customerId, params) => api.get(`/customers/${customerId}/invoices`, { params }),
  create: (customerId, payload) => api.post(`/customers/${customerId}/invoices`, {
    invoiceNumber: payload.invoiceNumber,
    balanceDue: payload.balanceDue,
    dueDate: payload.dueDate,
    status: payload.status,
  }),
  update: (customerId, invoiceId, payload) => api.patch(`/customers/${customerId}/invoices/${invoiceId}`, {
    balanceDue: payload.balanceDue,
    dueDate: payload.dueDate,
    status: payload.status,
  }),
};

export const creditSettingsApi = {
  get: () => api.get('/system/credit-settings'),
  update: (payload) =>
    api.patch(
      '/system/credit-settings',
      typeof payload === 'number' ? { invoiceOverdueGraceDays: payload } : payload
    ),
};
