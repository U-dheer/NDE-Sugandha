const { Router } = require('express');
const { param, query } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const validate = require('../middleware/validate');
const {
  list,
  countUnread,
  patchRead,
  readAll,
} = require('../controllers/notifications.controller');

const router = Router();
router.use(authenticate);

router.get(
  '/',
  [
    query('limit').optional().isInt({ min: 1, max: 100 }),
    query('offset').optional().isInt({ min: 0 }),
    query('unread').optional().isIn(['true', 'false', '0', '1']),
  ],
  validate,
  list
);

router.get('/unread-count', countUnread);

router.patch('/:id/read', [param('id').isInt({ min: 1 })], validate, patchRead);
router.post('/read-all', readAll);

module.exports = router;
