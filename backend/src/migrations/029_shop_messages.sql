-- Migration 029: Shop messages / reminders + enable rep additional discount

CREATE TABLE IF NOT EXISTS shop_messages (
  id          SERIAL PRIMARY KEY,
  shop_id     INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  message     TEXT NOT NULL,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_by  INTEGER REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shop_messages_shop_id ON shop_messages(shop_id);

-- Enable rep additional discount feature by default
INSERT INTO system_settings (key, value)
VALUES ('rep_free_discount_enabled', 'true')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
