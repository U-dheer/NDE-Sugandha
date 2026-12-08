const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  searchInvoice,
  getEligible,
  listReturns,
  getReturn,
  createReturn,
  approveReturn,
  rejectReturn,
  deleteReturn,
  listCreditNotes,
  getCreditNote,
  createManualCreditNote,
  approveManualCreditNote,
  cancelManualCreditNote,
} = require('../controllers/customerReturns.controller');
const { getReturnPdf } = require('../controllers/customerReturnPdf.controller');

const router = Router();

const readRoles   = ['admin', 'super_admin', 'accountant', 'warehouse', 'sales_rep', 'agent'];
const createRoles = ['admin', 'super_admin', 'accountant', 'warehouse', 'sales_rep', 'agent'];
const adminRoles  = ['admin', 'super_admin', 'accountant', 'warehouse'];

router.use(authenticate);

router.get('/credit-notes', authorize(...readRoles), listCreditNotes);

router.post(
  '/credit-notes',
  authorize('admin', 'super_admin', 'accountant'),
  [
    body('customerId').isInt({ min: 1 }),
    body('invoiceId').optional({ nullable: true }).isInt({ min: 1 }),
    body('amount').isFloat({ gt: 0 }),
    body('reason').trim().notEmpty().isLength({ max: 500 }),
    body('notes').optional({ nullable: true }).isString(),
  ],
  validate,
  createManualCreditNote
);

router.patch(
  '/credit-notes/:id/approve',
  authorize('admin', 'super_admin', 'accountant'),
  [param('id').isInt({ min: 1 })],
  validate,
  approveManualCreditNote
);

router.patch(
  '/credit-notes/:id/cancel',
  authorize('admin', 'super_admin', 'accountant'),
  [param('id').isInt({ min: 1 })],
  validate,
  cancelManualCreditNote
);

router.get(
  '/credit-notes/:id',
  authorize(...readRoles),
  [param('id').isInt({ min: 1 })],
  validate,
  getCreditNote
);

router.get(
  '/invoice-search',
  authorize(...readRoles),
  [query('q').trim().notEmpty()],
  validate,
  searchInvoice
);

router.get(
  '/invoice/:invoiceId/eligible',
  authorize(...readRoles),
  [param('invoiceId').isInt({ min: 1 })],
  validate,
  getEligible
);

router.get(
  '/',
  authorize(...readRoles),
  [query('status').optional().isIn(['pending', 'approved', 'rejected'])],
  validate,
  listReturns
);

router.post(
  '/',
  authorize(...createRoles),
  [
    body('invoiceId').isInt({ min: 1 }),
    body('returnType').isIn(['credit', 'exchange']),
    body('replacementProductId').optional({ nullable: true }).isInt({ min: 1 }),
    body('replacementQty').optional({ nullable: true }).isFloat({ min: 0 }),
    body('lines').isArray({ min: 1 }),
    body('lines.*.allocationId').isInt({ min: 1 }),
    body('lines.*.qty').isFloat({ gt: 0 }),
    body('lines.*.reason').isIn(['expired', 'damaged', 'wrong_item', 'other']),
  ],
  validate,
  createReturn
);

router.get(
  '/:id/pdf',
  authorize(...readRoles),
  [
    param('id').isInt({ min: 1 }),
    query('docType')
      .optional()
      .isIn(['credit', 'exchange', 'credit_note', 'exchange_note']),
  ],
  validate,
  getReturnPdf
);

router.get('/:id', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, getReturn);

router.patch(
  '/:id/approve',
  authorize(...adminRoles),
  [param('id').isInt({ min: 1 })],
  validate,
  approveReturn
);

router.patch(
  '/:id/reject',
  authorize(...adminRoles),
  [
    param('id').isInt({ min: 1 }),
    body('rejectionReason').trim().notEmpty().isLength({ max: 2000 }),
  ],
  validate,
  rejectReturn
);

router.delete(
  '/:id',
  authorize(...adminRoles),
  [param('id').isInt({ min: 1 })],
  validate,
  deleteReturn
);

module.exports = router;
