const { Router } = require('express');
const { body, param } = require('express-validator');
const authenticate = require('../middleware/authenticate');
const authorize    = require('../middleware/authorize');
const validate     = require('../middleware/validate');
const {
  listProductCategories, createProductCategory,
  updateProductCategory, deleteProductCategory,
} = require('../controllers/productCategories.controller');

const router = Router();
router.use(authenticate);

router.get('/', listProductCategories);

router.post(
  '/',
  authorize('admin', 'super_admin', 'warehouse'),
  [body('name').trim().notEmpty().withMessage('Category name is required'),
   body('description').optional({ nullable: true }).isString()],
  validate,
  createProductCategory
);

router.put(
  '/:id',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 }),
   body('name').trim().notEmpty().withMessage('Category name is required'),
   body('description').optional({ nullable: true }).isString(),
   body('isActive').optional().isBoolean()],
  validate,
  updateProductCategory
);

router.delete(
  '/:id',
  authorize('admin', 'super_admin'),
  [param('id').isInt({ min: 1 })],
  validate,
  deleteProductCategory
);

module.exports = router;
