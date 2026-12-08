const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listExpenses,
  createExpense,
  approveExpense,
  rejectExpense,
} = require('../controllers/distributionExpenses.controller');

const router = Router();

router.use(authenticate);

router.get(
  '/',
  authorize('admin', 'super_admin', 'accountant', 'sales_rep', 'agent'),
  [
    query('startDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('routeId').optional().isInt({ min: 1 }),
    query('salespersonId').optional().isInt({ min: 1 }),
    query('status').optional().isIn(['draft', 'pending', 'approved', 'rejected']),
  ],
  validate,
  listExpenses
);

router.post(
  '/',
  authorize('sales_rep', 'agent', 'admin', 'super_admin', 'accountant'),
  [
    body('routeId').isInt({ min: 1 }),
    body('expenseDate').matches(/^\d{4}-\d{2}-\d{2}$/),
    body('expenseType').isIn(['fuel', 'parking', 'vehicle_maintenance', 'other']),
    body('amount').isFloat({ min: 0 }),
    body('notes').optional().isString(),
    body('salespersonId').optional().isInt({ min: 1 }),
  ],
  validate,
  createExpense
);

router.patch(
  '/:id/approve',
  authorize('admin', 'super_admin', 'accountant'),
  [param('id').isInt({ min: 1 })],
  validate,
  approveExpense
);

router.patch(
  '/:id/reject',
  authorize('admin', 'super_admin', 'accountant'),
  [
    param('id').isInt({ min: 1 }),
    body('rejectionReason').trim().notEmpty().isLength({ max: 2000 }),
  ],
  validate,
  rejectExpense
);

module.exports = router;
