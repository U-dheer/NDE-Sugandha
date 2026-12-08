const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listReceipts,
  getReceipt,
  getShopContext,
  createReceipt,
  updateReceipt,
  cancelReceipt,
  getReceiptPdf,
} = require('../controllers/adminReceipts.controller');

const router = Router();
router.use(authenticate);
router.use(authorize('admin', 'super_admin', 'accountant'));

const paymentsBodyRules = [
  body('shopId').isInt({ min: 1 }),
  body('payments').isObject(),
  body('payments.cash').optional({ nullable: true }).isFloat({ min: 0 }),
  body('payments.return').optional({ nullable: true }).isFloat({ min: 0 }),
  body('payments.cheque').optional({ nullable: true }).isObject(),
  body('payments.cheque.amount').optional({ nullable: true }).isFloat({ min: 0.01 }),
  body('payments.cheque.chequeNo').optional({ nullable: true }).isString(),
  body('payments.cheque.bank').optional({ nullable: true }).isString(),
  body('payments.cheque.chequeDate').optional({ nullable: true }).matches(/^\d{4}-\d{2}-\d{2}$/),
  body('nextVisitDate').optional({ nullable: true }).matches(/^\d{4}-\d{2}-\d{2}$/),
  body('changeDisposition').optional().isIn(['change', 'advance']),
  body('excludeInvoiceIds').optional({ nullable: true }).isArray(),
  body('excludeInvoiceIds.*').optional().isInt({ min: 1 }),
];

router.get(
  '/',
  [
    query('startDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('shopId').optional().isInt({ min: 1 }),
    query('salespersonId').optional().isInt({ min: 1 }),
    query('status').optional().isIn(['active', 'cancelled', 'edited']),
  ],
  validate,
  listReceipts
);

router.get('/shop-context', [query('shopId').isInt({ min: 1 })], validate, getShopContext);

router.get('/:id', [param('id').isInt({ min: 1 })], validate, getReceipt);

router.get('/:id/pdf', [param('id').isInt({ min: 1 })], validate, getReceiptPdf);

router.post('/', paymentsBodyRules, validate, createReceipt);

router.patch(
  '/:id',
  [param('id').isInt({ min: 1 }), body('reason').trim().notEmpty().isLength({ max: 2000 }), ...paymentsBodyRules],
  validate,
  updateReceipt
);

router.post(
  '/:id/cancel',
  [param('id').isInt({ min: 1 }), body('reason').trim().notEmpty().isLength({ max: 2000 })],
  validate,
  cancelReceipt
);

module.exports = router;
