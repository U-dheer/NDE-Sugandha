/**
 * Stricter limits for authentication endpoints (Day 12 hardening).
 * Login: count failed attempts only (skipSuccessfulRequests).
 */

const rateLimit = require('express-rate-limit');

const login = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many login attempts. Please try again later.' },
});

const refresh = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many token refresh attempts. Please try again later.' },
});

module.exports = { login, refresh };
