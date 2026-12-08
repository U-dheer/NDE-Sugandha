-- ============================================================
-- Migration 035: Passcode (PIN) login support
-- passcode_hmac: HMAC-SHA256 of the 6-digit PIN using PASSCODE_HMAC_SECRET.
-- UNIQUE ensures no two active users share the same passcode.
-- ============================================================

ALTER TABLE users ADD COLUMN passcode_hmac VARCHAR(64) UNIQUE;
