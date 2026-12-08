-- ============================================================
-- Migration 019: Per-user permission overrides
-- By default each user gets their role's default permissions.
-- Admin can grant extras or revoke defaults on a per-user basis.
-- ============================================================

CREATE TABLE user_permissions (
  user_id   INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  module    VARCHAR(100) NOT NULL,
  allowed   BOOLEAN      NOT NULL DEFAULT TRUE,
  PRIMARY KEY (user_id, module)
);

CREATE INDEX idx_user_permissions_user ON user_permissions(user_id);
