const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listSalesReferences,
  getSalesReference,
  getPreOrderAvailability,
  createSalesReference,
  patchSalesReference,
  confirmSalesReference,
  submitSalesReference,
  cancelSalesReference,
} = require('../controllers/salesReferences.controller');

const router = Router();
const writeRoles = ['admin', 'super_admin', 'accountant', 'sales_rep', 'agent'];
const readRoles = ['admin', 'super_admin', 'accountant', 'sales_rep', 'agent'];
const officeSubmitRoles = ['admin', 'super_admin', 'accountant'];

router.use(authenticate);

const itemValidators = [
  body('items').optional().isArray(),
  body('items.*.productId').optional().isInt({ min: 1 }),
  body('items.*.quantity').optional().isFloat({ gt: 0 }),
  body('items.*.unitPrice').optional().isFloat({ min: 0 }),
  body('items.*.extraDiscountPercent').optional().isFloat({ min: 0, max: 100 }),
];

router.get(
  '/',
  authorize(...readRoles),
  [query('status').optional().isIn(['draft', 'open', 'submitted', 'cancelled', 'completed'])],
  validate,
  listSalesReferences
);

router.post(
  '/',
  authorize(...writeRoles),
  [
    body('shopId').isInt({ min: 1 }),
    body('visitDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    body('nextVisitDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    body('notes').optional({ nullable: true }).isString(),
    body('salespersonId').optional().isInt({ min: 1 }),
    ...itemValidators,
  ],
  validate,
  createSalesReference
);

router.get(
  '/:id/pre-order-availability',
  authorize(...readRoles),
  [param('id').isInt({ min: 1 })],
  validate,
  getPreOrderAvailability
);

router.post(
  '/:id/confirm',
  authorize('admin', 'super_admin', 'accountant', 'sales_rep'),
  [
    param('id').isInt({ min: 1 }),
    body('deliveryDate').matches(/^\d{4}-\d{2}-\d{2}$/),
  ],
  validate,
  confirmSalesReference
);

router.get('/:id', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, getSalesReference);

router.patch(
  '/:id',
  authorize(...writeRoles),
  [
    param('id').isInt({ min: 1 }),
    body('shopId').optional().isInt({ min: 1 }),
    body('salespersonId').optional().isInt({ min: 1 }),
    body('visitDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    body('nextVisitDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    body('notes').optional({ nullable: true }).isString(),
    body('items').optional().isArray(),
    body('items.*.productId').optional().isInt({ min: 1 }),
    body('items.*.quantity').optional().isFloat({ gt: 0 }),
    body('items.*.unitPrice').optional().isFloat({ min: 0 }),
    body('items.*.extraDiscountPercent').optional().isFloat({ min: 0, max: 100 }),
  ],
  validate,
  patchSalesReference
);

router.post(
  '/:id/submit',
  authorize(...[...officeSubmitRoles, 'sales_rep', 'agent']),
  [
    param('id').isInt({ min: 1 }),
    body('paymentType').isIn(['cash', 'credit', 'partial']),
    body('amountPaid').optional().isFloat({ min: 0 }),
    body('dueDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    body('lineOverrides').optional().isArray(),
    body('lineOverrides.*.productId').optional().isInt({ min: 1 }),
    body('lineOverrides.*.quantity').optional().isFloat({ min: 0 }),
    body('customMessage').optional({ nullable: true }).isString(),
  ],
  validate,
  submitSalesReference
);

router.patch(
  '/:id/cancel',
  authorize('admin', 'super_admin', 'accountant', 'sales_rep'),
  [
    param('id').isInt({ min: 1 }),
    body('cancellationReason').optional().isString(),
    body('reason').optional().isString(),
  ],
  validate,
  cancelSalesReference
);

module.exports = router;
