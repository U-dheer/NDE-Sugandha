-- 038: HTTP idempotency keys for online rep mutations (safe retries without duplicates)

CREATE TABLE IF NOT EXISTS idempotency_keys (
  key             UUID        NOT NULL,
  user_id         INTEGER     NOT NULL REFERENCES users(id),
  method          VARCHAR(8)  NOT NULL,
  path            TEXT        NOT NULL,
  status          VARCHAR(16) NOT NULL DEFAULT 'processing',
  response_status INTEGER,
  response_body   JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (key, user_id)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_created
  ON idempotency_keys (created_at);
