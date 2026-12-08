const { Router } = require('express');
const { body, param } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize    = require('../middleware/authorize');
const validate     = require('../middleware/validate');
const { getSettings, patchSettings, setUserLock } = require('../controllers/settings.controller');

const router = Router();
router.use(authenticate);
router.use(authorize('admin', 'super_admin'));

router.get('/', getSettings);

router.patch(
  '/',
  [
    body('time_lock_enabled').optional().isBoolean(),
    body('access_start').optional().matches(/^\d{2}:\d{2}$/),
    body('access_end').optional().matches(/^\d{2}:\d{2}$/),
  ],
  validate,
  patchSettings
);

router.patch(
  '/users/:id/lock',
  [param('id').isInt({ min: 1 }), body('locked').isBoolean()],
  validate,
  setUserLock
);

module.exports = router;
