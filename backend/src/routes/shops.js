const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { listShops, listPendingVisits, getShop, createShop, updateShop, deleteShop, getDashboardSummary, recordLostCall, listShopMessages, createShopMessage, deleteShopMessage, parseLocation } = require('../controllers/shops.controller');
const { listShopVisitLog } = require('../controllers/repVisit.controller');

const router = Router();
const readRoles = ['admin', 'super_admin', 'warehouse', 'accountant', 'sales_rep', 'agent'];

router.use(authenticate);

router.get('/pending-visits', authorize('admin', 'super_admin', 'warehouse', 'accountant'), listPendingVisits);

router.get(
  '/:id/dashboard-summary',
  authorize(...readRoles),
  [param('id').isInt({ min: 1 })],
  validate,
  getDashboardSummary
);

router.get(
  '/',
  authorize(...readRoles),
  [
    query('search').optional().isString(),
    query('routeId').optional().isInt({ min: 1 }),
    query('is_active').optional().isIn(['true', 'false']),
    query('pendingVisit').optional().isIn(['true', 'false']),
  ],
  validate,
  listShops
);

router.get(
  '/:id',
  authorize(...readRoles),
  [param('id').isInt({ min: 1 })],
  validate,
  getShop
);

// GET /api/shops/:id/visit-log — geo-tagged accountability log for a shop (owners/admins)
router.get(
  '/:id/visit-log',
  authorize(...readRoles),
  [param('id').isInt({ min: 1 })],
  validate,
  listShopVisitLog
);

router.post(
  '/',
  authorize('admin', 'super_admin', 'warehouse', 'sales_rep', 'agent'),
  [
    body('name').trim().notEmpty().withMessage('Shop name is required'),
    body('ownerName').optional({ nullable: true }).isString(),
    body('phone').optional({ nullable: true }).isString(),
    body('whatsappNumber').optional({ nullable: true }).isString(),
    body('email').optional({ nullable: true }).isEmail(),
    body('categoryId').isInt({ min: 1 }).withMessage('Category is required'),
    body('creditLimit').optional().isFloat({ min: 0 }),
    body('maxDiscountPercent').optional({ nullable: true }).isFloat({ min: 0, max: 100 }),
    body('routeId').isInt({ min: 1 }).withMessage('Route is required'),
    body('nextVisitDate').optional({ nullable: true }).isISO8601(),
    body('address').optional({ nullable: true }).isString(),
    body('latitude').optional({ nullable: true }).isFloat({ min: -90, max: 90 }),
    body('longitude').optional({ nullable: true }).isFloat({ min: -180, max: 180 }),
  ],
  validate,
  createShop
);

router.post(
  '/parse-location',
  authorize('admin', 'super_admin', 'warehouse', 'sales_rep', 'agent'),
  [body('url').isString().notEmpty()],
  validate,
  parseLocation
);

router.patch(
  '/:id',
  authorize('admin', 'super_admin', 'warehouse'),
  [
    param('id').isInt({ min: 1 }),
    body('name').optional().trim().notEmpty(),
    body('ownerName').optional({ nullable: true }).isString(),
    body('phone').optional({ nullable: true }).isString(),
    body('whatsappNumber').optional({ nullable: true }).isString(),
    body('email').optional({ nullable: true }).isEmail(),
    body('categoryId').optional().isInt({ min: 1 }),
    body('creditLimit').optional().isFloat({ min: 0 }),
    body('maxDiscountPercent').optional({ nullable: true }).isFloat({ min: 0, max: 100 }),
    body('routeId').optional().isInt({ min: 1 }),
    body('nextVisitDate').optional({ nullable: true }).isISO8601(),
    body('address').optional({ nullable: true }).isString(),
    body('isActive').optional().isBoolean(),
    body('latitude').optional({ nullable: true }).isFloat({ min: -90, max: 90 }),
    body('longitude').optional({ nullable: true }).isFloat({ min: -180, max: 180 }),
  ],
  validate,
  updateShop
);

router.delete(
  '/:id',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 })],
  validate,
  deleteShop
);

router.post(
  '/:id/lost-call',
  authorize(...readRoles),
  [param('id').isInt({ min: 1 }), body('notes').optional({ nullable: true }).isString()],
  validate,
  recordLostCall
);

// Shop messages / reminders
router.get(
  '/:id/messages',
  authorize(...readRoles),
  [param('id').isInt({ min: 1 })],
  validate,
  listShopMessages
);

router.post(
  '/:id/messages',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 }), body('message').isString().notEmpty()],
  validate,
  createShopMessage
);

router.delete(
  '/:id/messages/:msgId',
  authorize('admin', 'super_admin', 'warehouse'),
  [param('id').isInt({ min: 1 }), param('msgId').isInt({ min: 1 })],
  validate,
  deleteShopMessage
);

module.exports = router;
