const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const authorizeSubPerm = require('../middleware/authorizeSubPerm');
const validate = require('../middleware/validate');
const {
  listLoadingSheets,
  getLoadingSheet,
  createLoadingSheet,
  updateLoadingSheet,
  approveLoadingSheetHandler,
  cancelLoadingSheet,
  deleteLoadingSheet,
  exportLoadingSheetXlsx,
  getMarketingStock,
} = require('../controllers/loadingSheets.controller');

const router = Router();
const readRoles = ['admin', 'super_admin', 'warehouse', 'accountant', 'sales_rep', 'agent'];
const opsRoles = ['admin', 'super_admin', 'warehouse'];

router.use(authenticate);

router.get(
  '/',
  authorize(...readRoles),
  [query('status').optional().isIn(['draft', 'approved', 'cancelled']), query('salespersonId').optional().isInt({ min: 1 })],
  validate,
  listLoadingSheets
);

router.get('/marketing-stock', authorize(...opsRoles), getMarketingStock);

router.get('/:id', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, getLoadingSheet);

router.post(
  '/',
  authorize(...opsRoles),
  [
    body('salespersonId').isInt({ min: 1 }),
    body('vehicleNumber').optional({ nullable: true }).isString(),
    body('notes').optional({ nullable: true }).isString(),
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.quantityRequested').isFloat({ gt: 0 }),
  ],
  validate,
  createLoadingSheet
);

router.patch(
  '/:id',
  authorize(...opsRoles),
  [
    param('id').isInt({ min: 1 }),
    body('vehicleNumber').optional({ nullable: true }).isString(),
    body('notes').optional({ nullable: true }).isString(),
    body('items').optional().isArray(),
    body('items.*.productId').optional().isInt({ min: 1 }),
    body('items.*.quantityRequested').optional().isFloat({ gt: 0 }),
  ],
  validate,
  updateLoadingSheet
);

router.post('/:id/approve', authorize(...opsRoles), authorizeSubPerm('loading_sheets.approve'), [param('id').isInt({ min: 1 })], validate, approveLoadingSheetHandler);

router.patch('/:id/cancel', authorize(...opsRoles), [param('id').isInt({ min: 1 })], validate, cancelLoadingSheet);

router.delete('/:id', authorize(...opsRoles), [param('id').isInt({ min: 1 })], validate, deleteLoadingSheet);

router.get('/:id/export.xlsx', authorize(...readRoles), [param('id').isInt({ min: 1 })], validate, exportLoadingSheetXlsx);

module.exports = router;
