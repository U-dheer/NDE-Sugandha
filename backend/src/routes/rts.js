const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listRts,
  getRts,
  createRts,
  approveRts,
  printRts,
} = require('../controllers/rts.controller');

const router = Router();

router.use(authenticate);

router.get(
  '/',
  [query('status').optional().isIn(['draft', 'approved', 'cancelled'])],
  validate,
  listRts
);

router.get('/:id', [param('id').isInt({ min: 1 })], validate, getRts);

router.post(
  '/',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('supplierId').isInt({ min: 1 }),
    body('grnId').isInt({ min: 1 }),
    body('reason').trim().notEmpty(),
    body('items').isArray({ min: 1 }),
    body('items.*.stockBatchId').isInt({ min: 1 }),
    body('items.*.quantity').isFloat({ gt: 0 }),
    body('items.*.returnReason').trim().notEmpty(),
  ],
  validate,
  createRts
);

router.patch(
  '/:id/approve',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 })],
  validate,
  approveRts
);

router.get('/:id/print', [param('id').isInt({ min: 1 })], validate, printRts);

module.exports = router;
