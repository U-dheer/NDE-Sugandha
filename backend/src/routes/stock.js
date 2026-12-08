const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listStockBatches,
  createManualBatch,
  createManualBatchBulk,
  deductFifo,
  createStockAdjustment,
  listStockAdjustments,
  getLowStockAlerts,
  getExpiryAlerts,
  reportBalance,
  reportAging,
  exportBalanceXlsx,
  exportAgingXlsx,
  reportLowStock,
  exportLowStockXlsx,
  deleteBatch,
  deleteGroupBatches,
  updateCostPrice,
} = require('../controllers/stock.controller');

const router = Router();
router.use(authenticate);

router.get(
  '/batches',
  [
    query('productId').optional().isInt({ min: 1 }),
    query('category').optional().isString(),
    query('storeType').optional().isIn(['raw_material', 'finished_goods', 'marketing', 'rep']),
    query('salespersonId').optional().isInt({ min: 1 }),
    query('expiryWithinDays').optional().isInt({ min: 1 }),
  ],
  validate,
  listStockBatches
);

router.post(
  '/batches/manual',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('productId').isInt({ min: 1 }),
    body('storeType').isIn(['raw_material', 'finished_goods', 'marketing', 'rep']),
    body('qtyAvailable').isFloat({ gt: 0 }),
    body('costPrice').isFloat({ min: 0 }),
    body('batchNo').optional({ nullable: true }).isString(),
    body('expiryDate').optional({ nullable: true }).isISO8601(),
  ],
  validate,
  createManualBatch
);

router.post(
  '/batches/manual/bulk',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('storeType').isIn(['raw_material', 'finished_goods']),
    body('notes').optional({ nullable: true }).isString(),
    body('jobNo').optional({ nullable: true }).isString(),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.qtyAvailable').isFloat({ gt: 0 }),
    body('items.*.costPrice').isFloat({ min: 0 }),
    body('items.*.batchNo').optional({ nullable: true }).isString(),
    body('items.*.expiryDate').optional({ nullable: true }).isISO8601(),
  ],
  validate,
  createManualBatchBulk
);

router.post(
  '/deduct-fifo',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('productId').isInt({ min: 1 }),
    body('qtyNeeded').isFloat({ gt: 0 }),
    body('storeType').optional().isIn(['raw_material', 'finished_goods', 'marketing']),
  ],
  validate,
  deductFifo
);

router.post(
  '/adjustments',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('productId').isInt({ min: 1 }),
    body('batchId').optional({ nullable: true }).isInt({ min: 1 }),
    body('adjustmentType').isIn(['loss', 'damage', 'correction']),
    body('quantity').isFloat({ gt: 0 }),
    body('reason').isString().isLength({ min: 3 }),
  ],
  validate,
  createStockAdjustment
);

router.get(
  '/adjustments',
  [
    query('productId').optional().isInt({ min: 1 }),
    query('adjustmentType').optional().isIn(['loss', 'damage', 'correction']),
  ],
  validate,
  listStockAdjustments
);

router.get('/alerts/low-stock', getLowStockAlerts);
router.get('/alerts/expiry', getExpiryAlerts);

const dateRangeValidation = [
  query('category').optional().isString(),
  query('storeType').optional().isIn(['raw_material', 'finished_goods', 'marketing']),
  query('startDate').optional().isDate().withMessage('startDate must be YYYY-MM-DD'),
  query('endDate').optional().isDate().withMessage('endDate must be YYYY-MM-DD'),
];

router.delete(
  '/batches/:id',
  authorize('admin', 'super_admin'),
  [
    param('id').isInt({ min: 1 }),
    body('reason').isString().isLength({ min: 3 }).withMessage('A reason of at least 3 characters is required'),
  ],
  validate,
  deleteBatch
);

router.post(
  '/batches/bulk-delete',
  authorize('admin', 'super_admin'),
  [
    body('batchIds').isArray({ min: 1 }),
    body('reason').isString().isLength({ min: 3 }),
  ],
  validate,
  deleteGroupBatches
);

router.put(
  '/batches/cost-price',
  authorize('admin', 'super_admin'),
  [
    body('batchIds').isArray({ min: 1 }),
    body('costPrice').isFloat({ min: 0 }),
  ],
  validate,
  updateCostPrice
);

router.get('/reports/balance', dateRangeValidation, validate, reportBalance);
router.get('/reports/aging', dateRangeValidation, validate, reportAging);
router.get('/reports/balance/export.xlsx', dateRangeValidation, validate, exportBalanceXlsx);
router.get('/reports/aging/export.xlsx', dateRangeValidation, validate, exportAgingXlsx);

const lowStockValidation = [
  query('storeType').optional().isIn(['raw_material', 'finished_goods', 'marketing', 'rep']),
  query('category').optional().isString(),
];
router.get('/reports/low-stock', lowStockValidation, validate, reportLowStock);
router.get('/reports/low-stock/export.xlsx', lowStockValidation, validate, exportLowStockXlsx);

module.exports = router;
