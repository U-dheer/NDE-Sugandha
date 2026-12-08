const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize    = require('../middleware/authorize');
const validate     = require('../middleware/validate');
const {
  getMarketingStock,
  listOrders,
  getOrder,
  createOrder,
  updateOrderStatus,
} = require('../controllers/repStockOrders.controller');

const router = Router();
router.use(authenticate);

const repRoles   = ['sales_rep', 'agent'];
const adminRoles = ['admin', 'super_admin', 'accountant', 'warehouse'];
const allRoles   = [...repRoles, ...adminRoles];

// Marketing store stock (for reps to see what's available)
router.get('/marketing-stock', authorize(...allRoles), getMarketingStock);

// List orders
router.get(
  '/',
  authorize(...allRoles),
  [
    query('userId').optional().isInt({ min: 1 }),
    query('date').optional().matches(/^\d{4}-\d{2}-\d{2}$/),
    query('status').optional().isIn(['pending', 'acknowledged', 'loaded']),
  ],
  validate,
  listOrders
);

// Create/replace today's order
router.post(
  '/',
  authorize(...repRoles),
  [
    body('items').isArray({ min: 1 }),
    body('items.*.productId').isInt({ min: 1 }),
    body('items.*.quantity').isFloat({ gt: 0 }),
    body('notes').optional({ nullable: true }).isString(),
    body('deliveryDate').optional({ nullable: true }).matches(/^\d{4}-\d{2}-\d{2}$/),
  ],
  validate,
  createOrder
);

// Get single order
router.get(
  '/:id',
  authorize(...allRoles),
  [param('id').isInt({ min: 1 })],
  validate,
  getOrder
);

// Admin update status
router.patch(
  '/:id/status',
  authorize(...adminRoles),
  [
    param('id').isInt({ min: 1 }),
    body('status').isIn(['pending', 'acknowledged', 'loaded']),
  ],
  validate,
  updateOrderStatus
);

module.exports = router;
