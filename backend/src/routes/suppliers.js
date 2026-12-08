const { Router } = require('express');
const { body, query, param } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listSuppliers,
  getSupplier,
  createSupplier,
  updateSupplier,
  deactivateSupplier,
  reactivateSupplier,
  deleteSupplier,
} = require('../controllers/suppliers.controller');

const router = Router();

router.use(authenticate);

router.get(
  '/',
  [
    query('is_active').optional().isIn(['true', 'false']),
  ],
  validate,
  listSuppliers
);

router.get('/:id', [param('id').isInt({ min: 1 })], validate, getSupplier);

router.post(
  '/',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('name').trim().notEmpty().withMessage('Supplier name is required'),
    body('contactPerson').optional({ nullable: true }).isString(),
    body('phone').optional({ nullable: true }).isString(),
    body('address').optional({ nullable: true }).isString(),
    body('paymentTerms').optional({ nullable: true }).isString(),
  ],
  validate,
  createSupplier
);

router.put(
  '/:id',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    param('id').isInt({ min: 1 }),
    body('name').trim().notEmpty().withMessage('Supplier name is required'),
    body('contactPerson').optional({ nullable: true }).isString(),
    body('phone').optional({ nullable: true }).isString(),
    body('address').optional({ nullable: true }).isString(),
    body('paymentTerms').optional({ nullable: true }).isString(),
    body('isActive').optional().isBoolean(),
  ],
  validate,
  updateSupplier
);

router.patch(
  '/:id/deactivate',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 })],
  validate,
  deactivateSupplier
);

router.patch(
  '/:id/reactivate',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 })],
  validate,
  reactivateSupplier
);

router.delete(
  '/:id',
  authorize('admin', 'super_admin'),
  [param('id').isInt({ min: 1 })],
  validate,
  deleteSupplier
);

module.exports = router;
