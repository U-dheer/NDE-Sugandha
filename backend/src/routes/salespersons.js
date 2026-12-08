const { Router } = require('express');
const { body, param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const {
  listSalespersons,
  createSalesperson,
  updateSalesperson,
  getSalesperson,
  getSalespersonProfile,
} = require('../controllers/salespersons.controller');
const {
  getSalespersonKpiTargets,
  updateSalespersonKpiTargets,
  getSalespersonKpiAchievements,
  getKpiDailyMatrix,
} = require('../controllers/repKpiTargets.controller');
const { listAdminNotes, markAdminNoteRead } = require('../controllers/repNotes.controller');

const router = Router();

router.use(authenticate);

router.get(
  '/',
  authorize('admin', 'warehouse', 'accountant', 'super_admin'),
  [query('kind').optional().isIn(['agent', 'sales_rep']), query('is_active').optional().isIn(['true', 'false'])],
  validate,
  listSalespersons
);

// Admin: view messages sent by reps (must be before /:id)
router.get('/notes/admin', authorize('admin', 'accountant'), listAdminNotes);
router.patch('/notes/:id/read', authorize('admin', 'accountant'), markAdminNoteRead);

router.get(
  '/:id/profile',
  authorize('admin', 'warehouse', 'accountant'),
  [param('id').isInt({ min: 1 })],
  validate,
  getSalespersonProfile
);

router.get(
  '/:id/kpi-targets',
  authorize('admin', 'accountant'),
  [param('id').isInt({ min: 1 })],
  validate,
  getSalespersonKpiTargets
);

router.get(
  '/:id/kpi-achievements',
  authorize('admin', 'accountant'),
  [param('id').isInt({ min: 1 }), query('period').optional().isIn(['daily', 'weekly', 'monthly'])],
  validate,
  getSalespersonKpiAchievements
);

router.get(
  '/:id/kpi/daily-matrix',
  authorize('admin', 'accountant', 'sales_rep', 'agent'),
  [param('id').isInt({ min: 1 }), query('month').matches(/^\d{4}-\d{2}$/)],
  validate,
  getKpiDailyMatrix
);

router.put(
  '/:id/kpi-targets',
  authorize('admin'),
  [
    param('id').isInt({ min: 1 }),
    body('period').isIn(['daily', 'weekly', 'monthly']),
    body('targets').isArray({ min: 1 }),
    body('targets.*.kpiKey').isString().notEmpty(),
    body('targets.*.targetValue').isFloat({ min: 0 }),
  ],
  validate,
  updateSalespersonKpiTargets
);

router.get(
  '/:id',
  authorize('admin', 'warehouse', 'accountant'),
  [param('id').isInt({ min: 1 })],
  validate,
  getSalesperson
);

router.post(
  '/',
  authorize('admin'),
  [
    body('userId').isInt({ min: 1 }),
    body('kind').isIn(['agent', 'sales_rep']),
  ],
  validate,
  createSalesperson
);

router.patch(
  '/:id',
  authorize('admin'),
  [
    param('id').isInt({ min: 1 }),
    body('isActive').optional().isBoolean(),
    body('billingStore').optional().isIn(['van', 'pre']),
  ],
  validate,
  updateSalesperson
);

module.exports = router;
