const { Router } = require('express');
const { body }   = require('express-validator');

const { login, loginWithPasscode, refresh, logout, me } = require('../controllers/auth.controller');
const authenticate = require('../middleware/authenticate');
const validate     = require('../middleware/validate');
const { login: loginLimiter, refresh: refreshLimiter } = require('../middleware/authRateLimit');

const router = Router();

// POST /api/auth/login
router.post(
  '/login',
  loginLimiter,
  [
    body('username').trim().notEmpty().withMessage('Username is required'),
    body('password').notEmpty().withMessage('Password is required'),
  ],
  validate,
  login
);

// POST /api/auth/login-passcode
router.post(
  '/login-passcode',
  loginLimiter,
  [
    body('passcode').trim().matches(/^\d{6}$/).withMessage('Passcode must be exactly 6 digits'),
  ],
  validate,
  loginWithPasscode
);

// POST /api/auth/refresh
router.post('/refresh', refreshLimiter, refresh);

// POST /api/auth/logout
router.post('/logout', logout);

// GET /api/auth/me  (protected)
router.get('/me', authenticate, me);

module.exports = router;
