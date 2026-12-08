const { Router } = require('express');
const { body, param } = require('express-validator');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { query: qv } = require('express-validator');
const { listDebitNotes, createDebitNote, approveDebitNote, cancelDebitNote, getDebitNote, getDebitNotePdf } = require('../controllers/debitNotes.controller');

const router = Router();
router.use(authenticate);

const readRoles  = ['admin', 'super_admin', 'accountant', 'warehouse', 'sales_rep', 'agent'];
const writeRoles = ['admin', 'super_admin', 'accountant'];

router.get('/', authorize(...readRoles), [
  qv('invoiceId').optional().isInt({ min: 1 }),
  qv('salespersonId').optional().isInt({ min: 1 }),
  qv('routeId').optional().isInt({ min: 1 }),
], validate, listDebitNotes);
router.get('/:id/pdf', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, getDebitNotePdf);
router.get('/:id',     authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, getDebitNote);

router.post(
  '/',
  authorize(...writeRoles),
  [
    body('customerId').isInt({ min: 1 }),
    body('invoiceId').optional({ nullable: true }).isInt({ min: 1 }),
    body('amount').isFloat({ gt: 0 }),
    body('reason').trim().notEmpty().isLength({ max: 500 }),
    body('notes').optional({ nullable: true }).isString(),
  ],
  validate,
  createDebitNote
);

router.patch('/:id/approve', authorize(...writeRoles), [param('id').isInt({ min: 1 })], validate, approveDebitNote);
router.patch('/:id/cancel',  authorize(...writeRoles), [param('id').isInt({ min: 1 })], validate, cancelDebitNote);

module.exports = router;
