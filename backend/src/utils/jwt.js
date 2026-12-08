/**
 * JWT utility — sign and verify access + refresh tokens.
 *
 * Access token:  short-lived (8h), carries user id / username / role
 * Refresh token: long-lived (7d), carries user id only
 */

const jwt = require('jsonwebtoken');

const ACCESS_SECRET   = process.env.JWT_SECRET;
const REFRESH_SECRET  = process.env.JWT_REFRESH_SECRET;
const ACCESS_EXPIRY   = process.env.JWT_EXPIRES_IN          || '8h';
const REFRESH_EXPIRY  = process.env.JWT_REFRESH_EXPIRES_IN  || '7d';

function signAccessToken(payload) {
  return jwt.sign(payload, ACCESS_SECRET, { expiresIn: ACCESS_EXPIRY });
}

function signRefreshToken(payload) {
  return jwt.sign(payload, REFRESH_SECRET, { expiresIn: REFRESH_EXPIRY });
}

/** @throws {JsonWebTokenError | TokenExpiredError} */
function verifyAccessToken(token) {
  return jwt.verify(token, ACCESS_SECRET);
}

/** @throws {JsonWebTokenError | TokenExpiredError} */
function verifyRefreshToken(token) {
  return jwt.verify(token, REFRESH_SECRET);
}

module.exports = { signAccessToken, signRefreshToken, verifyAccessToken, verifyRefreshToken };
