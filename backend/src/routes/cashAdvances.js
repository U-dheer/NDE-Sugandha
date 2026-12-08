const { Router } = require('express');
const { body } = require('express-validator');
const authenticate = require('../middleware/authenticate');
const authorize    = require('../middleware/authorize');
const validate     = require('../middleware/validate');
const {
  listFloatSettings,
  updateFloatSetting,
  bulkSetFloat,
  listAdvances,
  issueAdvance,
  issueAdvanceBulk,
  getRepAdvances,
} = require('../controllers/cashAdvance.controller');

const router = Router();
router.use(authenticate);

// ── Rep routes ────────────────────────────────────────────────────────────────
router.get('/rep/cash-advances', authorize('sales_rep', 'agent'), getRepAdvances);

// ── Admin / Accountant: Float Settings ───────────────────────────────────────
router.get('/finance/float-settings', authorize('admin', 'super_admin', 'accountant'), listFloatSettings);

router.patch(
  '/finance/float-settings/:repId',
  authorize('admin', 'super_admin', 'accountant'),
  [body('float_amount').isFloat({ min: 0 }).withMessage('float_amount must be >= 0')],
  validate,
  updateFloatSetting
);

router.post(
  '/finance/float-settings/bulk',
  authorize('admin', 'super_admin', 'accountant'),
  [body('float_amount').isFloat({ min: 0 }).withMessage('float_amount must be >= 0')],
  validate,
  bulkSetFloat
);

// ── Admin / Accountant: Cash Advances ────────────────────────────────────────
router.get('/finance/cash-advances', authorize('admin', 'super_admin', 'accountant'), listAdvances);

router.post(
  '/finance/cash-advances',
  authorize('admin', 'super_admin', 'accountant'),
  [
    body('salesperson_id').isInt({ min: 1 }),
    body('advance_date').matches(/^\d{4}-\d{2}-\d{2}$/),
    body('amount').isFloat({ min: 0.01 }),
    body('notes').optional({ nullable: true }).isString().isLength({ max: 500 }),
  ],
  validate,
  issueAdvance
);

router.post(
  '/finance/cash-advances/bulk',
  authorize('admin', 'super_admin', 'accountant'),
  [
    body('advance_date').matches(/^\d{4}-\d{2}-\d{2}$/),
  ],
  validate,
  issueAdvanceBulk
);

module.exports = router;
