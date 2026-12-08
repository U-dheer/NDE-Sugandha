const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listPurchaseOrders,
  getPurchaseOrder,
  createPurchaseOrder,
  updatePurchaseOrder,
  transitionPurchaseOrder,
  deletePurchaseOrder,
  getPurchaseOrderPdf,
} = require('../controllers/purchaseOrders.controller');

const router = Router();

router.use(authenticate);

router.get(
  '/',
  [
    query('status').optional().isIn(['draft', 'submitted', 'approved', 'cancelled']),
    query('supplierId').optional().isInt({ min: 1 }),
    query('startDate').optional().isISO8601(),
    query('endDate').optional().isISO8601(),
  ],
  validate,
  listPurchaseOrders
);

router.get('/:id/pdf', [param('id').isInt({ min: 1 })], validate, getPurchaseOrderPdf);

router.get('/:id', [param('id').isInt({ min: 1 })], validate, getPurchaseOrder);

router.post(
  '/',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('supplierId').isInt({ min: 1 }),
    body('notes').optional({ nullable: true }).isString(),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.quantity').isFloat({ gt: 0 }),
    body('items.*.estimatedUnitCost').optional({ nullable: true }).isFloat({ min: 0 }),
  ],
  validate,
  createPurchaseOrder
);

router.put(
  '/:id',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    param('id').isInt({ min: 1 }),
    body('supplierId').isInt({ min: 1 }),
    body('notes').optional({ nullable: true }).isString(),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.quantity').isFloat({ gt: 0 }),
    body('items.*.estimatedUnitCost').optional({ nullable: true }).isFloat({ min: 0 }),
  ],
  validate,
  updatePurchaseOrder
);

router.delete(
  '/:id',
  authorize('admin', 'super_admin'),
  [param('id').isInt({ min: 1 })],
  validate,
  deletePurchaseOrder
);

router.patch(
  '/:id/status',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    param('id').isInt({ min: 1 }),
    body('toStatus').isIn(['submitted', 'approved', 'cancelled']),
  ],
  validate,
  transitionPurchaseOrder
);

module.exports = router;
