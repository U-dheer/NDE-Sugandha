const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize    = require('../middleware/authorize');
const validate     = require('../middleware/validate');
const {
  listSrus, getSru, createSru, updateSruItems, approveSru, cancelSru,
} = require('../controllers/salesReturnUnloadings.controller');

const router = Router();
router.use(authenticate);
router.use(authorize('admin', 'super_admin', 'warehouse'));

router.get(
  '/',
  [query('status').optional().isIn(['draft', 'approved', 'cancelled'])],
  validate,
  listSrus
);

router.get(
  '/:id',
  [param('id').isInt({ min: 1 })],
  validate,
  getSru
);

router.post(
  '/',
  [
    body('salespersonId').isInt({ min: 1 }),
    body('notes').optional({ nullable: true }).isString(),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.qtyReturned').isFloat({ gt: 0 }),
    body('items.*.reason').optional({ nullable: true }).isString(),
  ],
  validate,
  createSru
);

router.patch(
  '/:id',
  [
    param('id').isInt({ min: 1 }),
    body('notes').optional({ nullable: true }).isString(),
    body('items').optional().isArray(),
    body('items.*.productId').optional().isInt({ min: 1 }),
    body('items.*.qtyReturned').optional().isFloat({ gt: 0 }),
    body('items.*.reason').optional({ nullable: true }).isString(),
  ],
  validate,
  updateSruItems
);

router.post(
  '/:id/approve',
  [param('id').isInt({ min: 1 })],
  validate,
  approveSru
);

router.patch(
  '/:id/cancel',
  [param('id').isInt({ min: 1 })],
  validate,
  cancelSru
);

module.exports = router;
