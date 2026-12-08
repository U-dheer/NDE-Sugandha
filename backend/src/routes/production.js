const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const authorizeSubPerm = require('../middleware/authorizeSubPerm');
const validate = require('../middleware/validate');
const {
  listBom,
  createBomVersion,
  listProductionOrders,
  getProductionOrder,
  createProductionOrder,
  transitionProductionOrder,
  listMins,
  getMin,
  createMin,
  approveMin,
  saveProductionOutput,
  completeProductionOrder,
  listStockTransfers,
  getStockTransfer,
  createStockTransfer,
  updateStockTransfer,
  approveStockTransfer,
} = require('../controllers/production.controller');

const router = Router();
router.use(authenticate);

router.get('/bom', [query('finishedProductId').optional().isInt({ min: 1 })], validate, listBom);
router.post(
  '/bom',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('finishedProductId').isInt({ min: 1 }),
    body('items').isArray({ min: 1 }),
    body('items.*.rawMaterialId').isInt({ min: 1 }),
    body('items.*.quantity').isFloat({ gt: 0 }),
    body('items.*.unit').isString().isLength({ min: 1 }),
  ],
  validate,
  createBomVersion
);

router.get(
  '/orders',
  [
    query('status').optional().isIn(['draft', 'approved', 'in_progress', 'complete', 'cancelled']),
    query('finishedProductId').optional().isInt({ min: 1 }),
  ],
  validate,
  listProductionOrders
);
router.get('/orders/:id', [param('id').isInt({ min: 1 })], validate, getProductionOrder);
router.post(
  '/orders',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('finishedProductId').isInt({ min: 1 }),
    body('plannedQuantity').isFloat({ gt: 0 }),
    body('plannedDate').optional({ nullable: true }).isISO8601(),
  ],
  validate,
  createProductionOrder
);
router.patch(
  '/orders/:id/status',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    param('id').isInt({ min: 1 }),
    body('toStatus').isIn(['approved', 'in_progress', 'cancelled']),
  ],
  validate,
  transitionProductionOrder
);
router.post(
  '/orders/:id/output',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    param('id').isInt({ min: 1 }),
    body('output').isArray({ min: 1 }),
    body('output.*.packSize').isString().isLength({ min: 1 }),
    body('output.*.quantity').isFloat({ min: 0 }),
  ],
  validate,
  saveProductionOutput
);
router.patch(
  '/orders/:id/complete',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 })],
  validate,
  completeProductionOrder
);

router.get(
  '/mins',
  [
    query('status').optional().isIn(['draft', 'approved', 'cancelled']),
    query('productionOrderId').optional().isInt({ min: 1 }),
  ],
  validate,
  listMins
);
router.get('/mins/:id', [param('id').isInt({ min: 1 })], validate, getMin);
router.post(
  '/mins',
  authorize('admin', 'super_admin', 'warehouse'),
  [body('productionOrderId').isInt({ min: 1 })],
  validate,
  createMin
);
router.patch(
  '/mins/:id/approve',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 })],
  validate,
  approveMin
);

router.get('/transfers', [query('status').optional().isIn(['draft', 'approved', 'cancelled'])], validate, listStockTransfers);
router.get('/transfers/:id', [param('id').isInt({ min: 1 })], validate, getStockTransfer);
router.post(
  '/transfers',
  authorizeSubPerm('stock_transfers.create'),
  [
    body('fromStore').isIn(['raw_material', 'finished_goods', 'marketing']),
    body('toStore').isIn(['raw_material', 'finished_goods', 'marketing']),
    body('notes').optional({ nullable: true }).isString(),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.batchId').isInt({ min: 1 }),
    body('items.*.quantity').isFloat({ gt: 0 }),
  ],
  validate,
  createStockTransfer
);
router.patch(
  '/transfers/:id',
  authorizeSubPerm('stock_transfers.create'),
  [
    param('id').isInt({ min: 1 }),
    body('fromStore').isIn(['raw_material', 'finished_goods', 'marketing']),
    body('toStore').isIn(['raw_material', 'finished_goods', 'marketing']),
    body('notes').optional({ nullable: true }).isString(),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.batchId').isInt({ min: 1 }),
    body('items.*.quantity').isFloat({ gt: 0 }),
  ],
  validate,
  updateStockTransfer
);
router.patch(
  '/transfers/:id/approve',
  authorizeSubPerm('stock_transfers.approve'),
  [param('id').isInt({ min: 1 })],
  validate,
  approveStockTransfer
);

module.exports = router;
