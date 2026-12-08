const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  validate: validateImport,
  commit: commitImport,
  listLogs,
  getLog,
  getErrorsCsv,
  listTemplates,
  createTemplate,
  deleteTemplate,
} = require('../controllers/imports.controller');

const router = Router();
router.use(authenticate);
router.use(authorize('admin', 'super_admin'));

router.post(
  '/validate',
  [
    body('importType').isIn(['customers', 'products', 'stock_balances', 'historical_invoices', 'customer_categories', 'routes', 'shops', 'vdrex_legacy']),
    body('rows').isArray({ min: 1 }),
    body('mapping').isObject(),
  ],
  validate,
  validateImport
);

router.post(
  '/commit',
  [
    body('importType').isIn(['customers', 'products', 'stock_balances', 'historical_invoices', 'customer_categories', 'routes', 'shops', 'vdrex_legacy']),
    body('rows').isArray({ min: 1 }),
    body('mapping').isObject(),
    body('partial').optional().isBoolean(),
    body('originalFilename').optional().isString(),
  ],
  validate,
  commitImport
);

router.get('/logs', [query('limit').optional().isInt({ min: 1, max: 200 })], validate, listLogs);
router.get('/logs/:id', [param('id').isInt({ min: 1 })], validate, getLog);
router.get('/logs/:id/errors.csv', [param('id').isInt({ min: 1 })], validate, getErrorsCsv);

router.get('/mapping-templates', listTemplates);
router.post(
  '/mapping-templates',
  [
    body('name').trim().notEmpty(),
    body('importType').isIn(['customers', 'products', 'stock_balances', 'historical_invoices', 'customer_categories', 'routes', 'shops', 'vdrex_legacy']),
    body('mappingJson').isObject(),
  ],
  validate,
  createTemplate
);
router.delete('/mapping-templates/:id', [param('id').isInt({ min: 1 })], validate, deleteTemplate);

module.exports = router;
