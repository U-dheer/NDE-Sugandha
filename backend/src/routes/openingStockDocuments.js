const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const authorizeSubPerm = require('../middleware/authorizeSubPerm');
const validate = require('../middleware/validate');
const {
  listOpeningStockDocuments,
  getOpeningStockDocument,
  createOpeningStockDocument,
  updateOpeningStockDocument,
  submitOpeningStockDocument,
  approveOpeningStockDocument,
  cancelOpeningStockDocument,
} = require('../controllers/openingStockDocuments.controller');

const router = Router();
router.use(authenticate);
router.use(authorize('admin', 'super_admin', 'warehouse'));

const itemValidators = [
  body('items').optional().isArray(),
  body('items.*.productId').isInt({ min: 1 }),
  body('items.*.qtyAvailable').isFloat({ gt: 0 }),
  body('items.*.costPrice').isFloat({ min: 0 }),
  body('items.*.batchNo').optional({ nullable: true }).isString(),
  body('items.*.expiryDate').optional({ nullable: true }).isISO8601(),
];

router.get(
  '/',
  [query('status').optional().isIn(['draft', 'pending_approval', 'approved', 'cancelled'])],
  validate,
  listOpeningStockDocuments
);

router.get('/:id', [param('id').isInt({ min: 1 })], validate, getOpeningStockDocument);

router.post(
  '/',
  [
    body('storeType').isIn(['raw_material', 'finished_goods']),
    body('notes').optional({ nullable: true }).isString(),
    body('jobNo').optional({ nullable: true }).isString(),
    ...itemValidators,
  ],
  validate,
  createOpeningStockDocument
);

router.put(
  '/:id',
  [
    param('id').isInt({ min: 1 }),
    body('storeType').isIn(['raw_material', 'finished_goods']),
    body('notes').optional({ nullable: true }).isString(),
    body('jobNo').optional({ nullable: true }).isString(),
    ...itemValidators,
  ],
  validate,
  updateOpeningStockDocument
);

router.post('/:id/submit', [param('id').isInt({ min: 1 })], validate, submitOpeningStockDocument);

router.post('/:id/approve', authorize('admin', 'super_admin', 'warehouse'), authorizeSubPerm('opening_stock.approve'), [param('id').isInt({ min: 1 })], validate, approveOpeningStockDocument);

router.post(
  '/:id/cancel',
  [param('id').isInt({ min: 1 }), body('reason').optional({ nullable: true }).isString()],
  validate,
  cancelOpeningStockDocument
);

module.exports = router;
