const { Router } = require('express');
const { query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  getSalesQtyMatrix,
  getSalesReport,
  getRepPerformance,
  getInventoryStatus,
  getCreditPdc,
  getProductionEfficiency,
  getExpenseAggregate,
  getLoadingsToRep,
  getLoadingMatrix,
  getUnloadingsReport,
  getDailySales,
  getStockBalance,
  getSalesReturns,
  getStnTransferMatrix,
  getShopsRouteWise,
  getShopsCategoryWise,
  getShopsShopWise,
  getAgingRepWise,
  getAgingRouteWise,
  getAgingShopWise,
  getFieldDcr,
  getFieldMonthlyInvoices,
  getFieldDebtorWise,
  getFieldPreOrders,
  getRepMonthlySummary,
  getReceiptsReport,
  getDebtorDetailsMonthly,
} = require('../controllers/reports.controller');

const router = Router();

const finance = ['admin', 'super_admin', 'accountant', 'sales_rep', 'agent'];
const invWarehouse = ['admin', 'super_admin', 'accountant', 'warehouse', 'sales_rep', 'agent'];
const productionWh = ['admin', 'super_admin', 'accountant', 'warehouse'];

router.use(authenticate);

router.get(
  '/sales',
  authorize(...finance),
  [
    query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('groupBy').optional().isIn(['day', 'month', 'year']),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getSalesReport
);

router.get(
  '/sales/qty-matrix',
  authorize(...finance),
  [
    query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('salespersonId').optional().isInt({ min: 1 }),
    query('groupBy').optional().isIn(['month', 'day']),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getSalesQtyMatrix
);

router.get(
  '/rep-performance',
  authorize('admin', 'super_admin', 'accountant', 'sales_rep', 'agent'),
  [
    query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getRepPerformance
);

router.get(
  '/inventory-status',
  authorize(...invWarehouse),
  [query('storeType').optional().isIn(['raw_material', 'finished_goods', 'marketing']), query('format').optional().isIn(['json', 'pdf', 'xlsx'])],
  validate,
  getInventoryStatus
);

router.get(
  '/credit-pdc',
  authorize('admin', 'super_admin', 'accountant', 'sales_rep', 'agent'),
  [
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
    query('salespersonId').optional().isInt({ min: 1 }),
    query('routeId').optional().isInt({ min: 1 }),
    query('shopId').optional().isInt({ min: 1 }),
  ],
  validate,
  getCreditPdc
);

router.get(
  '/production-efficiency',
  authorize(...productionWh),
  [
    query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getProductionEfficiency
);

router.get(
  '/distribution-expenses-summary',
  authorize('admin', 'super_admin', 'accountant', 'sales_rep', 'agent'),
  [
    query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getExpenseAggregate
);

const dateRange = [
  query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
  query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
  query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  query('salespersonId').optional().isInt({ min: 1 }),
];

const shopDateRange = [
  query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
  query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
  query('format').optional().isIn(['json', 'pdf', 'xlsx']),
];

router.get('/shops/route-wise',    authorize(...finance), shopDateRange, validate, getShopsRouteWise);
router.get('/shops/category-wise', authorize(...finance), shopDateRange, validate, getShopsCategoryWise);
router.get('/shops/shop-wise',     authorize(...finance), shopDateRange, validate, getShopsShopWise);
router.get('/aging/rep-wise',      authorize(...finance), [query('format').optional().isIn(['json', 'pdf', 'xlsx'])], validate, getAgingRepWise);
router.get('/aging/route-wise',    authorize(...finance), [query('format').optional().isIn(['json', 'pdf', 'xlsx'])], validate, getAgingRouteWise);
router.get('/aging/shop-wise',     authorize(...finance), [query('bucket').optional().isIn(['all', '0_14', '15_28', '29_45', '46_plus']), query('format').optional().isIn(['json', 'xlsx']), query('salespersonId').optional().isInt({ min: 1 }), query('routeId').optional().isInt({ min: 1 }), query('shopId').optional().isInt({ min: 1 })], validate, getAgingShopWise);

router.get('/physical/loadings-to-rep',   authorize(...invWarehouse), dateRange, validate, getLoadingsToRep);
router.get('/physical/loading-matrix',    authorize(...invWarehouse), dateRange, validate, getLoadingMatrix);
router.get('/physical/unloadings',        authorize(...invWarehouse), dateRange, validate, getUnloadingsReport);
router.get('/physical/daily-sales',       authorize(...invWarehouse), dateRange, validate, getDailySales);
router.get('/physical/stock-balance',     authorize(...invWarehouse), dateRange, validate, getStockBalance);
router.get('/physical/sales-returns',     authorize(...invWarehouse), dateRange, validate, getSalesReturns);
router.get('/field/receipts',             authorize(...finance),      dateRange, validate, getReceiptsReport);
router.get('/physical/stn-transfers',     authorize(...productionWh), dateRange, validate, getStnTransferMatrix);

// ── Field Reports ──────────────────────────────────────────────────────────
router.get(
  '/field/dcr',
  authorize(...finance),
  [
    query('date').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('salespersonId').optional().isInt({ min: 1 }),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getFieldDcr,
);

router.get(
  '/field/monthly-invoices',
  authorize(...finance),
  [
    query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('salespersonId').optional().isInt({ min: 1 }),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getFieldMonthlyInvoices,
);

router.get(
  '/field/debtor-wise',
  authorize(...finance),
  [
    query('salespersonId').optional().isInt({ min: 1 }),
    query('routeId').optional().isInt({ min: 1 }),
    query('shopId').optional().isInt({ min: 1 }),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getFieldDebtorWise,
);

router.get(
  '/field/pre-orders',
  authorize(...finance),
  [
    query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('salespersonId').optional().isInt({ min: 1 }),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getFieldPreOrders,
);

router.get(
  '/rep/monthly-summary',
  authorize(...finance),
  [
    query('startDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    query('salespersonId').optional().isInt({ min: 1 }),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getRepMonthlySummary,
);

router.get(
  '/debtor-details-monthly',
  authorize('admin', 'super_admin', 'accountant'),
  [
    query('yearMonth').matches(/^\d{4}-\d{2}$/),
    query('salespersonId').optional().isInt({ min: 1 }),
    query('routeId').optional().isInt({ min: 1 }),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getDebtorDetailsMonthly,
);

module.exports = router;
