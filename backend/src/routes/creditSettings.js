const { Router } = require('express');
const { body } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { getCreditSettings, updateCreditSettings } = require('../controllers/creditSettings.controller');

const router = Router();

router.use(authenticate);

router.get('/', authorize('admin', 'super_admin', 'accountant'), getCreditSettings);

router.patch(
  '/',
  authorize('admin', 'super_admin'),
  [
    body('invoiceOverdueGraceDays').optional().isInt({ min: 0, max: 3650 }),
    body('creditNoteSettlementOrder').optional().isIn(['first_bill_first', 'last_bill_first']),
    body('defaultMaxAdditionalDiscountPercent').optional().isFloat({ min: 0, max: 100 }),
  ],
  validate,
  updateCreditSettings
);

module.exports = router;
