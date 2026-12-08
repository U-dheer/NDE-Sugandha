const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listCustomers,
  getCustomer,
  getCreditSummary,
  createCustomer,
  updateCustomer,
  deactivateCustomer,
  grantCreditOverride,
  listCustomerActivity,
} = require('../controllers/customers.controller');
const { listPdcs, createPdc, updatePdc } = require('../controllers/customerPdcs.controller');
const { listInvoices, createInvoice, updateInvoice } = require('../controllers/customerInvoices.controller');

const router = Router();
const pdcRouter = Router({ mergeParams: true });
const invRouter = Router({ mergeParams: true });

const readRoles = ['admin', 'super_admin', 'accountant', 'sales_rep', 'agent'];
const writeCustomerRoles = ['admin', 'super_admin', 'accountant'];
const pdcRoles = ['admin', 'super_admin', 'accountant'];

router.use(authenticate);

router.get(
  '/',
  authorize(...readRoles),
  [
    query('search').optional().isString(),
    query('categoryId').optional().isInt({ min: 1 }),
    query('is_active').optional().isIn(['true', 'false']),
    query('overdue').optional().isIn(['true', 'false']),
  ],
  validate,
  listCustomers
);

router.get('/:id/credit-summary', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, getCreditSummary);

router.get('/:id/activity', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, listCustomerActivity);

router.get('/:id', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, getCustomer);

router.post(
  '/',
  authorize(...writeCustomerRoles),
  [
    body('name').trim().notEmpty().withMessage('Name is required'),
    body('address').optional({ nullable: true }).isString(),
    body('phone').optional({ nullable: true }).isString(),
    body('categoryId').isInt({ min: 1 }).withMessage('Valid category is required'),
    body('creditLimit').optional().isFloat({ min: 0 }),
  ],
  validate,
  createCustomer
);

router.patch(
  '/:id',
  authorize(...writeCustomerRoles),
  [
    param('id').isInt({ min: 1 }),
    body('name').optional().trim().notEmpty(),
    body('address').optional({ nullable: true }).isString(),
    body('phone').optional({ nullable: true }).isString(),
    body('categoryId').optional().isInt({ min: 1 }),
    body('creditLimit').optional().isFloat({ min: 0 }),
    body('isActive').optional().isBoolean(),
  ],
  validate,
  updateCustomer
);

router.patch(
  '/:id/deactivate',
  authorize('admin', 'super_admin'),
  [param('id').isInt({ min: 1 })],
  validate,
  deactivateCustomer
);

router.post(
  '/:id/credit-override',
  authorize('admin', 'super_admin'),
  [
    param('id').isInt({ min: 1 }),
    body('reason').trim().isLength({ min: 10 }).withMessage('Reason must be at least 10 characters'),
  ],
  validate,
  grantCreditOverride
);

pdcRouter.get('/', authorize(...pdcRoles), listPdcs);
pdcRouter.post(
  '/',
  authorize(...pdcRoles),
  [
    body('chequeNumber').trim().notEmpty(),
    body('bank').trim().notEmpty(),
    body('faceAmount').isFloat({ gt: 0 }),
    body('chequeDate').isISO8601(),
  ],
  validate,
  createPdc
);
pdcRouter.patch(
  '/:pdcId',
  authorize(...pdcRoles),
  [
    param('pdcId').isInt({ min: 1 }),
    body('status').isIn(['pending', 'cleared', 'bounced', 'cancelled']),
  ],
  validate,
  updatePdc
);

invRouter.get('/', authorize(...readRoles), listInvoices);
/** Admin-only manual AR row (Day 8 invoices use /api/sales-references + /api/invoices). */
invRouter.post(
  '/',
  authorize('admin', 'super_admin'),
  [
    body('invoiceNumber').trim().notEmpty(),
    body('balanceDue').isFloat({ min: 0 }),
    body('dueDate').isISO8601(),
    body('status').optional().isIn(['open', 'paid', 'cancelled', 'partial']),
    body('paymentType').optional().isIn(['cash', 'credit', 'partial']),
    body('invoiceDate').optional().isISO8601(),
    body('subtotal').optional().isFloat({ min: 0 }),
    body('vatAmount').optional().isFloat({ min: 0 }),
    body('totalAmount').optional().isFloat({ min: 0 }),
    body('amountPaid').optional().isFloat({ min: 0 }),
    body('vatRate').optional().isFloat({ min: 0 }),
  ],
  validate,
  createInvoice
);
invRouter.patch(
  '/:invoiceId',
  authorize(...writeCustomerRoles),
  [
    param('invoiceId').isInt({ min: 1 }),
    body('balanceDue').optional().isFloat({ min: 0 }),
    body('dueDate').optional().isISO8601(),
    body('status').optional().isIn(['open', 'paid', 'cancelled', 'partial']),
  ],
  validate,
  updateInvoice
);

router.use('/:id/pdcs', pdcRouter);
router.use('/:id/invoices', invRouter);

module.exports = router;
