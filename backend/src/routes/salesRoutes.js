const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { listRoutes, createRoute, updateRoute, deleteRoute } = require('../controllers/salesRoutes.controller');

const router = Router();

router.use(authenticate);

router.get(
  '/',
  authorize('admin', 'super_admin', 'warehouse', 'accountant', 'sales_rep', 'agent'),
  [query('region').optional().isString(), query('salespersonId').optional().isInt({ min: 1 })],
  validate,
  listRoutes
);

router.post(
  '/',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    body('name').trim().notEmpty(),
    body('region').optional({ nullable: true }).isString(),
    body('assignedSalespersonId').isInt({ min: 1 }),
  ],
  validate,
  createRoute
);

router.patch(
  '/:id',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    param('id').isInt({ min: 1 }),
    body('name').optional().trim().notEmpty(),
    body('region').optional({ nullable: true }).isString(),
    body('assignedSalespersonId').optional().isInt({ min: 1 }),
  ],
  validate,
  updateRoute
);

router.delete(
  '/:id',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 })],
  validate,
  deleteRoute
);

module.exports = router;
