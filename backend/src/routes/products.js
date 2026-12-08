const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize    = require('../middleware/authorize');
const validate     = require('../middleware/validate');
const {
  listProducts, getProduct, createProduct, updateProduct, deactivateProduct, reactivateProduct, deleteProduct,
  getProductPrices, updateProductPrices, getProductFreeIssues, updateProductFreeIssues,
} = require('../controllers/products.controller');

const router = Router();
router.use(authenticate);

router.get(
  '/',
  [
    query('isActive').optional().isIn(['true', 'false']),
    query('isFinishedGood').optional().isIn(['true', 'false']),
  ],
  validate,
  listProducts
);

router.get('/:id', [param('id').isInt({ min: 1 })], validate, getProduct);

const productBody = [
  body('name').trim().notEmpty().withMessage('Product name is required'),
  body('sku').trim().notEmpty().withMessage('SKU is required'),
  body('unit').trim().notEmpty().withMessage('Unit is required'),
  body('barcode').optional({ nullable: true }).isString(),
  body('category').optional({ nullable: true }).isString(),
  body('units').optional({ nullable: true }).isString(),
  body('productCost').optional({ nullable: true }).isFloat({ min: 0 }),
  body('retailPrice').optional({ nullable: true }).isFloat({ min: 0 }),
  body('wholesalePrice').optional({ nullable: true }).isFloat({ min: 0 }),
  body('discount').optional().isFloat({ min: 0 }),
  body('stock').optional().isFloat({ min: 0 }),
  body('lowStockAlert').optional().isFloat({ min: 0 }),
  body('reorderLevel').optional().isFloat({ min: 0 }),
  body('brandCode').optional({ nullable: true }).isString(),
  body('supplierCode').optional({ nullable: true }).isString(),
  body('manufactureDate').optional({ nullable: true }).isISO8601(),
  body('expiryDate').optional({ nullable: true }).isISO8601(),
  body('slowMovementFlagDate').optional({ nullable: true }).isISO8601(),
  body('image').optional({ nullable: true }).isString(),
  body('isFinishedGood').optional().isBoolean(),
];

router.post('/', authorize('admin', 'super_admin', 'warehouse'), productBody, validate, createProduct);

router.put(
  '/:id',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 }), ...productBody, body('isActive').optional().isBoolean()],
  validate,
  updateProduct
);

router.patch(
  '/:id/deactivate',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 })],
  validate,
  deactivateProduct
);

router.patch(
  '/:id/reactivate',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 })],
  validate,
  reactivateProduct
);

router.delete(
  '/:id',
  authorize('admin', 'super_admin'),
  [param('id').isInt({ min: 1 })],
  validate,
  deleteProduct
);

router.get(
  '/:id/prices',
  [param('id').isInt({ min: 1 })],
  validate,
  getProductPrices
);

router.put(
  '/:id/prices',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    param('id').isInt({ min: 1 }),
    body('prices').isArray(),
    body('prices.*.categoryId').isInt({ min: 1 }),
    body('prices.*.billingPrice').isFloat({ min: 0 }),
  ],
  validate,
  updateProductPrices
);

router.get(
  '/:id/free-issues',
  [param('id').isInt({ min: 1 })],
  validate,
  getProductFreeIssues
);

router.put(
  '/:id/free-issues',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    param('id').isInt({ min: 1 }),
    body('freeIssues').isArray(),
    body('freeIssues.*.categoryId').isInt({ min: 1 }),
  ],
  validate,
  updateProductFreeIssues
);

module.exports = router;
