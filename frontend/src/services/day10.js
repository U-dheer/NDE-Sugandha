import api from './api';

const longOpts = { timeout: 120000 };

/** @param {Record<string,string|number|undefined>} params */
function clean(params) {
  return Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null)
  );
}

export const reportsApi = {
  sales: (params) => api.get('/reports/sales', { params: clean(params) }),
  salesQtyMatrix: (params) => api.get('/reports/sales/qty-matrix', { params: clean(params) }), // groupBy: 'month'|'day'
  repPerformance: (params) => api.get('/reports/rep-performance', { params: clean(params) }),
  inventoryStatus: (params) => api.get('/reports/inventory-status', { params: clean(params) }),
  creditPdc: (params) => api.get('/reports/credit-pdc', { params: clean(params) }),
  productionEfficiency: (params) => api.get('/reports/production-efficiency', { params: clean(params) }),
  distributionExpenseSummary: (params) =>
    api.get('/reports/distribution-expenses-summary', { params: clean(params) }),

  loadingsToRep:    (params) => api.get('/reports/physical/loadings-to-rep',  { params: clean(params) }),
  loadingMatrix:    (params) => api.get('/reports/physical/loading-matrix',   { params: clean(params) }),
  unloadingsReport: (params) => api.get('/reports/physical/unloadings',        { params: clean(params) }),
  dailySales:       (params) => api.get('/reports/physical/daily-sales',       { params: clean(params) }),
  stockBalance:     (params) => api.get('/reports/physical/stock-balance',     { params: clean(params) }),
  salesReturns:     (params) => api.get('/reports/physical/sales-returns',     { params: clean(params) }),
  receiptsReport:   (params) => api.get('/reports/field/receipts',             { params: clean(params) }),
  stnTransferMatrix:(params) => api.get('/reports/physical/stn-transfers',     { params: clean(params) }),

  shopsRouteWise:   (params) => api.get('/reports/shops/route-wise',           { params: clean(params) }),
  shopsCategoryWise:(params) => api.get('/reports/shops/category-wise',        { params: clean(params) }),
  shopsShopWise:    (params) => api.get('/reports/shops/shop-wise',            { params: clean(params) }),
  agingRepWise:     (params) => api.get('/reports/aging/rep-wise',             { params: clean(params) }),
  agingRouteWise:   (params) => api.get('/reports/aging/route-wise',           { params: clean(params) }),
  agingShopWise:    (params) => api.get('/reports/aging/shop-wise',            { params: clean(params) }),

  fieldDcr:             (params) => api.get('/reports/field/dcr',              { params: clean(params) }),
  fieldMonthlyInvoices: (params) => api.get('/reports/field/monthly-invoices', { params: clean(params) }),
  fieldDebtorWise:      (params) => api.get('/reports/field/debtor-wise',      { params: clean(params) }),
  fieldPreOrders:       (params) => api.get('/reports/field/pre-orders',       { params: clean(params) }),
  repMonthlySummary:        (params) => api.get('/reports/rep/monthly-summary',       { params: clean(params) }),
  debtorDetailsMonthly:     (params) => api.get('/reports/debtor-details-monthly',    { params: clean(params) }),

  download: (path, params, filename) =>
    api.get(path, {
      params: clean({ ...params, format: 'xlsx' }),
      responseType: 'blob',
      ...longOpts,
    }).then((res) => ({ data: res.data, filename: filename || 'report.xlsx' })),

  downloadPdf: (path, params, filename) =>
    api.get(path, {
      params: clean({ ...params, format: 'pdf' }),
      responseType: 'blob',
      ...longOpts,
    }).then((res) => ({ data: res.data, filename: filename || 'report.pdf' })),
};

export const adjustmentsApi = {
  list:   (params)  => api.get('/rep/adjustments', { params: clean(params) }),
  create: (payload) => api.post('/rep/adjustments', payload),
};

export const distributionExpensesApi = {
  list: (params) => api.get('/distribution-expenses', { params: clean(params) }),
  create: (payload) => api.post('/distribution-expenses', payload),
  approve: (id) => api.patch(`/distribution-expenses/${id}/approve`),
  reject: (id, rejectionReason) =>
    api.patch(`/distribution-expenses/${id}/reject`, { rejectionReason }),
};
