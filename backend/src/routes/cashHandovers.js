const { Router } = require('express');
const { body } = require('express-validator');
const authenticate = require('../middleware/authenticate');
const authorize    = require('../middleware/authorize');
const validate     = require('../middleware/validate');
const {
  getHandoverPreview,
  listRepHandovers,
  listHandoverDays,
  getRepHandoverDetail,
  submitHandover,
  resetHandover,
  listAllHandovers,
  listOutstandingHandovers,
  getHandoverDetail,
  approveHandover,
  rejectHandover,
  createTempAdjustment,
  getCollectionBreakdown,
  getHandoverReport,
} = require('../controllers/cashHandover.controller');

const router = Router();
router.use(authenticate);

// ── Rep routes (sales_rep + agent) ────────────────────────────────────────────
router.get('/rep/handovers/preview', authorize('sales_rep', 'agent'), getHandoverPreview);
router.get('/rep/handovers/days',    authorize('sales_rep', 'agent'), listHandoverDays);
router.get('/rep/handovers',         authorize('sales_rep', 'agent'), listRepHandovers);
router.get('/rep/handovers/:id',     authorize('sales_rep', 'agent'), getRepHandoverDetail);

router.post(
  '/rep/handovers',
  authorize('sales_rep', 'agent'),
  [
    body('handover_date').matches(/^\d{4}-\d{2}-\d{2}$/).withMessage('handover_date required (YYYY-MM-DD)'),
    body('invoice_cash_actual').optional({ nullable: true }).isFloat({ min: 0 }),
    body('receipt_cash_actual').optional({ nullable: true }).isFloat({ min: 0 }),
    body('rep_message').optional({ nullable: true }).isString().isLength({ max: 500 }),
    body('is_manual').optional().isBoolean(),
    body('cheque_ids').optional().isArray(),
    body('cheque_ids.*').optional().isInt({ min: 1 }),
  ],
  validate,
  submitHandover
);

router.patch('/rep/handovers/:id/reset', authorize('sales_rep', 'agent'), resetHandover);

// ── Finance / Admin routes ────────────────────────────────────────────────────
router.get('/finance/handovers',              authorize('admin', 'super_admin', 'accountant'), listAllHandovers);
router.get('/finance/handovers/breakdown',    authorize('admin', 'super_admin', 'accountant'), getCollectionBreakdown);
router.get('/finance/handovers/report',       authorize('admin', 'super_admin', 'accountant'), getHandoverReport);
router.get('/finance/handovers/outstanding',  authorize('admin', 'super_admin', 'accountant'), listOutstandingHandovers);
router.get('/finance/handovers/:id',          authorize('admin', 'super_admin', 'accountant'), getHandoverDetail);
router.patch('/finance/handovers/:id/approve', authorize('admin', 'super_admin', 'accountant'), approveHandover);

router.patch(
  '/finance/handovers/:id/reject',
  authorize('admin', 'super_admin', 'accountant'),
  [body('reason').trim().notEmpty().withMessage('Rejection reason is required')],
  validate,
  rejectHandover
);

router.post(
  '/finance/handovers/:id/temp-adjustment',
  authorize('admin', 'super_admin', 'accountant'),
  [
    body('amount').isFloat({ min: 0.01 }).withMessage('amount required'),
    body('notes').optional({ nullable: true }).isString().isLength({ max: 500 }),
  ],
  validate,
  createTempAdjustment
);

module.exports = router;
