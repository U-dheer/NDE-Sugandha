const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  getCatalog,
  listReturns,
  createReturn,
  getReturn,
  getReturnPdf,
  approveReturn,
  rejectReturn,
  deleteReturn,
  handoverReturn,
  processReturn,
  getReturnStock,
  getDispositionPdf,
  getUnloadingSheet,
  getUnloadingSheetPdf,
} = require('../controllers/repShopReturns.controller');

const router = Router();
router.use(authenticate);

const repAgent  = authorize('sales_rep', 'agent');
const adminAcc  = authorize('admin', 'super_admin', 'accountant', 'warehouse');
const repOrAdmin = authorize('sales_rep', 'agent', 'admin', 'super_admin', 'accountant', 'warehouse');

router.get('/catalog', repOrAdmin, [query('shopId').isInt({ min: 1 })], validate, getCatalog);

// Return stock — items currently sitting in return_stock store (rep: own; admin: all)
router.get('/return-stock', repOrAdmin, getReturnStock);

// Literal paths must come before /:id routes
router.get(
  '/unloading-sheet',
  adminAcc,
  [
    query('startDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('handoverStatus').optional().isIn(['open', 'handovered']),
  ],
  validate,
  getUnloadingSheet
);

router.get(
  '/unloading-sheet/pdf',
  adminAcc,
  [
    query('startDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('handoverStatus').optional().isIn(['open', 'handovered']),
  ],
  validate,
  getUnloadingSheetPdf
);

router.get(
  '/',
  repOrAdmin,
  [
    query('status').optional().isIn(['pending', 'approved', 'rejected']),
    query('limit').optional().isInt({ min: 1, max: 500 }),
    query('startDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('endDate').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
  ],
  validate,
  listReturns
);

router.post(
  '/',
  repOrAdmin,
  [
    body('shopId').isInt({ min: 1 }),
    body('salespersonId').optional().isInt({ min: 1 }),
    body('repNotes').trim().notEmpty().isLength({ min: 1, max: 4000 }),
    body('lines').isArray({ min: 1 }),
    body('lines.*.productId').isInt({ min: 1 }),
    body('lines.*.qtyCases').optional().isFloat({ min: 0 }),
    body('lines.*.qtyPieces').optional().isFloat({ min: 0 }),
    body('lines.*.mrp').isFloat({ min: 0 }),
    body('lines.*.condition').optional().isIn(['good', 'damage', 'expire']),
  ],
  validate,
  createReturn
);

router.get('/:id', repOrAdmin, [param('id').isInt({ min: 1 })], validate, getReturn);

router.get('/:id/pdf', repOrAdmin, [param('id').isInt({ min: 1 })], validate, getReturnPdf);

router.get('/:id/disposition-pdf', adminAcc, [param('id').isInt({ min: 1 })], validate, getDispositionPdf);

router.patch(
  '/:id/approve',
  adminAcc,
  [param('id').isInt({ min: 1 })],
  validate,
  approveReturn
);

router.patch(
  '/:id/reject',
  adminAcc,
  [
    param('id').isInt({ min: 1 }),
    body('rejectionReason').trim().notEmpty().isLength({ max: 2000 }),
  ],
  validate,
  rejectReturn
);

router.patch(
  '/:id/handover',
  adminAcc,
  [param('id').isInt({ min: 1 })],
  validate,
  handoverReturn
);

router.patch(
  '/:id/process',
  adminAcc,
  [
    param('id').isInt({ min: 1 }),
    body('lines').isArray(),
    body('lines.*.lineId').isInt({ min: 1 }),
    // New flow: action per line
    body('lines.*.action').optional().isIn(['marketing', 'dispose', 'raw_material']),
    // Old flow (backward compat): usable/damaged qty
    body('lines.*.usableQty').optional().isFloat({ min: 0 }),
    body('lines.*.damagedQty').optional().isFloat({ min: 0 }),
  ],
  validate,
  processReturn
);

router.delete(
  '/:id',
  adminAcc,
  [
    param('id').isInt({ min: 1 }),
    body('reason').trim().notEmpty().isLength({ max: 2000 }),
  ],
  validate,
  deleteReturn
);

module.exports = router;
