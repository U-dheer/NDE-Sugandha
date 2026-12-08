const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listGrn,
  getGrn,
  createGrn,
  approveGrn,
  getGrnStockBatches,
} = require('../controllers/grn.controller');

const router = Router();

router.use(authenticate);

router.get(
  '/',
  [
    query('status').optional().isIn(['draft', 'approved', 'cancelled']),
    query('supplierId').optional().isInt({ min: 1 }),
  ],
  validate,
  listGrn
);

router.get('/:id/stock-batches', [param('id').isInt({ min: 1 })], validate, getGrnStockBatches);

router.get('/:id', [param('id').isInt({ min: 1 })], validate, getGrn);

router.post(
  '/',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('poId').isInt({ min: 1 }),
    body('receivedDate').isISO8601(),
    body('notes').optional({ nullable: true }).isString(),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.batchNo').optional({ nullable: true }).isString(),
    body('items.*.qtyReceived').isFloat({ min: 0 }),
    body('items.*.qtyDamaged').optional({ nullable: true }).isFloat({ min: 0 }),
    body('items.*.costPrice').isFloat({ min: 0 }),
    body('items.*.expiryDate').optional({ nullable: true }).isISO8601(),
  ],
  validate,
  createGrn
);

router.patch(
  '/:id/approve',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 })],
  validate,
  approveGrn
);

module.exports = router;
