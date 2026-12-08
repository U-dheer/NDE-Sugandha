const { Router } = require('express');
const { body, param, query } = require('express-validator');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listCheques,
  getChequeDetail,
  getBankingSchedule,
  listReturnCheques,
  listReturnSettlements,
  clearCheques,
  bounceCheque,
  getDashboard,
  listBanks,
  createBank,
  updateBank,
  listDeposits,
  getDepositDetail,
  createDeposit,
  getReconciliation,
} = require('../controllers/financeCheques.controller');

const router = Router();
router.use(authenticate);
const finance = authorize('admin', 'super_admin', 'accountant');

router.get('/finance/dashboard', finance, getDashboard);

router.get(
  '/finance/cheques',
  finance,
  [
    query('status').optional().isIn(['pending', 'cleared', 'bounced', 'cancelled']),
    query('from').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('to').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('repId').optional().isInt({ min: 1 }),
    query('bank').optional().isString(),
    query('search').optional().isString(),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  listCheques
);

router.get(
  '/finance/cheques/:id',
  finance,
  [param('id').isInt({ min: 1 })],
  validate,
  getChequeDetail
);

router.get(
  '/finance/banking-schedule',
  finance,
  [
    query('from').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('to').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('repId').optional().isInt({ min: 1 }),
  ],
  validate,
  getBankingSchedule
);

router.get(
  '/finance/return-cheques',
  finance,
  [
    query('from').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('to').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  ],
  validate,
  listReturnCheques
);

router.get(
  '/finance/return-settlements',
  finance,
  [
    query('from').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('to').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('customerId').optional().isInt({ min: 1 }),
    query('search').optional().isString(),
  ],
  validate,
  listReturnSettlements
);

router.get(
  '/finance/reconciliation',
  finance,
  [
    query('from').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('to').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('bank').optional().isString(),
    query('repId').optional().isInt({ min: 1 }),
    query('format').optional().isIn(['json', 'pdf', 'xlsx']),
  ],
  validate,
  getReconciliation
);

router.get('/finance/banks', finance, listBanks);

router.post(
  '/finance/banks',
  finance,
  [body('name').trim().notEmpty()],
  validate,
  createBank
);

router.patch(
  '/finance/banks/:id',
  finance,
  [param('id').isInt({ min: 1 })],
  validate,
  updateBank
);

router.get(
  '/finance/deposits',
  finance,
  [
    query('from').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('to').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('bankId').optional().isInt({ min: 1 }),
  ],
  validate,
  listDeposits
);

router.get(
  '/finance/deposits/:id',
  finance,
  [param('id').isInt({ min: 1 })],
  validate,
  getDepositDetail
);

router.post(
  '/finance/deposits',
  finance,
  [
    body('bankId').isInt({ min: 1 }),
    body('depositDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    body('chequeIds').isArray({ min: 1 }),
    body('chequeIds.*').isInt({ min: 1 }),
    body('referenceNo').optional().isString(),
    body('notes').optional().isString(),
  ],
  validate,
  createDeposit
);

router.post(
  '/finance/cheques/clear',
  finance,
  [body('ids').isArray({ min: 1 }), body('ids.*').isInt({ min: 1 })],
  validate,
  clearCheques
);

router.patch(
  '/finance/cheques/:id/bounce',
  finance,
  [param('id').isInt({ min: 1 })],
  validate,
  bounceCheque
);

module.exports = router;
