-- 040: Rep notes (personal, to-admin, shop-linked)

CREATE TABLE IF NOT EXISTS rep_notes (
  id         BIGSERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       VARCHAR(20) NOT NULL CHECK (type IN ('personal', 'admin', 'shop')),
  shop_id    INTEGER REFERENCES shops(id) ON DELETE SET NULL,
  content    TEXT NOT NULL,
  is_read    BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rep_notes_user ON rep_notes(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rep_notes_admin ON rep_notes(type, is_read) WHERE type = 'admin';
