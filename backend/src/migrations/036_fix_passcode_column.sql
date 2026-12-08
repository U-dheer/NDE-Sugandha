-- ============================================================
-- Migration 036: Fix passcode column
-- 035 ran with passcode_hash (bcrypt); replace with
-- passcode_hmac (HMAC-SHA256, UNIQUE) for username-free lookup.
-- ============================================================

ALTER TABLE users DROP COLUMN IF EXISTS passcode_hash;
ALTER TABLE users ADD COLUMN IF NOT EXISTS passcode_hmac VARCHAR(64) UNIQUE;
