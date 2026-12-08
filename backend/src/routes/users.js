const { Router } = require('express');
const { body, param } = require('express-validator');

const authenticate = require('../middleware/authenticate');
const authorize    = require('../middleware/authorize');
const validate     = require('../middleware/validate');
const {
  listUsers,
  getUser,
  listRoles,
  createUser,
  updateUser,
  resetPassword,
  getUserPermissions,
  updateUserPermissions,
  deleteUser,
  setPasscode,
  removePasscode,
} = require('../controllers/users.controller');

const router = Router();
router.use(authenticate);
router.use(authorize('admin', 'super_admin'));

router.get('/roles', listRoles);
router.get('/', listUsers);
router.get('/:id', [param('id').isInt({ min: 1 })], validate, getUser);

router.post(
  '/',
  [
    body('username').trim().notEmpty().withMessage('Username is required'),
    body('email').isEmail().withMessage('Valid email is required'),
    body('fullName').trim().notEmpty().withMessage('Full name is required'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
    body('roleId').isInt({ min: 1 }).withMessage('Role is required'),
  ],
  validate,
  createUser
);

router.patch(
  '/:id',
  [
    param('id').isInt({ min: 1 }),
    body('username').optional().trim().isLength({ min: 3 }).matches(/^[a-z0-9_]+$/).withMessage('Username must be lowercase letters, numbers or underscores (min 3 chars)'),
    body('fullName').optional().trim().notEmpty(),
    body('email').optional().isEmail(),
    body('roleId').optional().isInt({ min: 1 }),
    body('isActive').optional().isBoolean(),
  ],
  validate,
  updateUser
);

router.get('/:id/permissions', [param('id').isInt({ min: 1 })], validate, getUserPermissions);

router.put(
  '/:id/permissions',
  [
    param('id').isInt({ min: 1 }),
    body('overrides').isObject(),
  ],
  validate,
  updateUserPermissions
);

router.post(
  '/:id/reset-password',
  [
    param('id').isInt({ min: 1 }),
    body('newPassword').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  ],
  validate,
  resetPassword
);

router.delete('/:id', [param('id').isInt({ min: 1 })], validate, deleteUser);

router.post(
  '/:id/set-passcode',
  [
    param('id').isInt({ min: 1 }),
    body('passcode').matches(/^\d{6}$/).withMessage('Passcode must be exactly 6 digits'),
  ],
  validate,
  setPasscode
);

router.delete(
  '/:id/passcode',
  [param('id').isInt({ min: 1 })],
  validate,
  removePasscode
);

module.exports = router;
