const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listCategories,
  getCategory,
  createCategory,
  updateCategory,
  deleteCategory,
} = require('../controllers/customerCategories.controller');

const router = Router();

router.use(authenticate);

router.get(
  '/',
  [query('is_active').optional().isIn(['true', 'false'])],
  validate,
  listCategories
);

router.get('/:id', [param('id').isInt({ min: 1 })], validate, getCategory);

router.post(
  '/',
  authorize('admin', 'super_admin'),
  [
    body('name').trim().notEmpty().withMessage('Name is required'),
    body('defaultDiscountPercent').optional().isFloat({ min: 0, max: 100 }),
    body('creditLimit').optional().isFloat({ min: 0 }),
  ],
  validate,
  createCategory
);

router.patch(
  '/:id',
  authorize('admin', 'super_admin'),
  [
    param('id').isInt({ min: 1 }),
    body('name').optional().trim().notEmpty(),
    body('defaultDiscountPercent').optional().isFloat({ min: 0, max: 100 }),
    body('creditLimit').optional().isFloat({ min: 0 }),
    body('isActive').optional().isBoolean(),
  ],
  validate,
  updateCategory
);

router.delete(
  '/:id',
  authorize('admin', 'super_admin'),
  [param('id').isInt({ min: 1 })],
  validate,
  deleteCategory
);

module.exports = router;
