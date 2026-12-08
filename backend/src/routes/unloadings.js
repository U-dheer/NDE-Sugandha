const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const authorizeSubPerm = require('../middleware/authorizeSubPerm');
const validate = require('../middleware/validate');
const {
  listUnloadings,
  getUnloading,
  createUnloading,
  updateUnloadingItems,
  approveUnloadingHandler,
  cancelUnloading,
  exportUnloadingXlsx,
  exportRepWiseReportXlsx,
} = require('../controllers/unloadings.controller');

const router = Router();
const readRoles = ['admin', 'super_admin', 'warehouse', 'accountant', 'sales_rep', 'agent'];
const opsRoles  = ['admin', 'super_admin', 'warehouse'];

router.use(authenticate);

router.get('/', authorize(...readRoles), [query('status').optional().isIn(['draft', 'approved', 'cancelled'])], validate, listUnloadings);

router.get('/:id', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, getUnloading);

router.post(
  '/',
  authorize(...opsRoles),
  [
    body('loadingSheetId').optional({ nullable: true }).isInt({ min: 1 }),
    body('salespersonId').optional({ nullable: true }).isInt({ min: 1 }),
    body('notes').optional({ nullable: true }).isString(),
    body('items').optional().isArray(),
    body('items.*.productId').optional().isInt({ min: 1 }),
    body('items.*.qtyReturned').optional().isFloat({ min: 0 }),
  ],
  validate,
  createUnloading
);

router.patch(
  '/:id/items',
  authorize(...readRoles),
  [
    param('id').isInt({ min: 1 }),
    body('items').isArray(),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.qtyReturned').isFloat({ min: 0 }),
  ],
  validate,
  updateUnloadingItems
);

router.post('/:id/approve', authorize(...opsRoles), authorizeSubPerm('unloadings.approve'), [param('id').isInt({ min: 1 })], validate, approveUnloadingHandler);

router.patch('/:id/cancel', authorize(...opsRoles), [param('id').isInt({ min: 1 })], validate, cancelUnloading);

router.get('/report/rep-wise.xlsx', authorize(...readRoles), exportRepWiseReportXlsx);

router.get('/:id/export.xlsx', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, exportUnloadingXlsx);

module.exports = router;
