const { Router } = require('express');
const { body } = require('express-validator');
const authenticate = require('../middleware/authenticate');
const validate     = require('../middleware/validate');
const { getVapidPublicKey, subscribe, unsubscribe, getStatus } = require('../controllers/push.controller');

const router = Router();
router.use(authenticate);

router.get('/vapid-public-key', getVapidPublicKey);
router.get('/status', getStatus);

router.post(
  '/subscribe',
  [
    body('endpoint').isString().notEmpty(),
    body('keys.p256dh').isString().notEmpty(),
    body('keys.auth').isString().notEmpty(),
  ],
  validate,
  subscribe
);

router.post(
  '/unsubscribe',
  [body('endpoint').isString().notEmpty()],
  validate,
  unsubscribe
);

module.exports = router;
