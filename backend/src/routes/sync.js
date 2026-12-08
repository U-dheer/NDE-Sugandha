const { Router } = require('express');
const { body, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const validate = require('../middleware/validate');
const { syncPush, syncPull } = require('../controllers/sync.controller');

const router = Router();

router.use(authenticate);
router.use(authorize('sales_rep', 'agent', 'admin', 'super_admin', 'warehouse'));

router.post(
  '/push',
  [
    body('deviceId').optional({ nullable: true }).isUUID(),
    body('mutations').isArray({ min: 1, max: 20 }),
    body('mutations.*.clientMutationId').isUUID(),
    body('mutations.*.type').isString().notEmpty(),
    body('mutations.*.createdAt').optional().isISO8601(),
    body('mutations.*.payload').optional().isObject(),
  ],
  validate,
  syncPush
);

router.get(
  '/pull',
  [
    query('since').optional().isISO8601(),
    query('deviceId').optional().isUUID(),
  ],
  validate,
  syncPull
);

module.exports = router;
