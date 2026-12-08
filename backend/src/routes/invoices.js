const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listInvoices,
  createRemarkInvoice,
  getInvoice,
  patchInvoice,
  cancelInvoice,
  getInvoicePdf,
  emailInvoice,
  collectPayment,
  getShopTopProducts,
} = require('../controllers/invoices.controller');

const router = Router();

const readRoles = ['admin', 'super_admin', 'accountant', 'sales_rep', 'agent'];
const patchRoles = ['admin', 'super_admin', 'accountant', 'sales_rep', 'agent'];

router.use(authenticate);

router.get(
  '/',
  authorize(...readRoles),
  [query('status').optional().isIn(['open', 'paid', 'cancelled', 'partial']), query('shopId').optional().isInt({ min: 1 }), query('salespersonId').optional().isInt({ min: 1 })],
  validate,
  listInvoices
);

router.post(
  '/remark',
  authorize('admin', 'super_admin'),
  [
    body('shopId').isInt({ min: 1 }),
    body('invoiceNumber').trim().notEmpty(),
    body('invoiceDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    body('dueDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    body('totalAmount').isFloat({ min: 0 }),
    body('amountPaid').optional().isFloat({ min: 0 }),
    body('status').optional().isIn(['open', 'paid', 'cancelled', 'partial']),
    body('remark').optional().isString(),
  ],
  validate,
  createRemarkInvoice
);

router.get('/shop-top-products', authorize(...readRoles), [query('shopId').isInt({ min: 1 })], validate, getShopTopProducts);

router.get('/:id/pdf', authorize(...readRoles), [param('id').isInt({ min: 1 }), query('reprint').optional().isIn(['true', '1', 'false', '0'])], validate, getInvoicePdf);

router.patch('/:id/cancel', authorize('admin', 'super_admin'), [param('id').isInt({ min: 1 })], validate, cancelInvoice);

router.get('/:id', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, getInvoice);

router.patch(
  '/:id',
  authorize(...patchRoles),
  [
    param('id').isInt({ min: 1 }),
    body('dueDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    body('amountPaid').optional().isFloat({ min: 0 }),
    body('status').optional().isIn(['open', 'paid', 'partial', 'cancelled']),
  ],
  validate,
  patchInvoice
);

router.post('/:id/email', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, emailInvoice);

router.post(
  '/:id/collect-payment',
  authorize(...patchRoles),
  [
    param('id').isInt({ min: 1 }),
    body('mode').isIn(['cash', 'cheque', 'return']),
    body('amount').isFloat({ min: 0.01 }),
    body('chequeNo').optional({ nullable: true }).isString(),
    body('bank').optional({ nullable: true }).isString(),
    body('chequeDate').optional({ nullable: true }).matches(/^\d{4}-\d{2}-\d{2}$/),
    body('chequeImagePath').optional({ nullable: true }).isString(),
  ],
  validate,
  collectPayment
);

module.exports = router;
