-- 039: Offline sync idempotency + audit

CREATE TABLE IF NOT EXISTS sync_idempotency (
  client_mutation_id UUID PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  device_id UUID,
  entity_type VARCHAR(64) NOT NULL,
  request_payload JSONB,
  result_status VARCHAR(32) NOT NULL,
  result_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sync_idempotency_user_created
  ON sync_idempotency (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS sync_audit_log (
  id BIGSERIAL PRIMARY KEY,
  client_mutation_id UUID,
  user_id INTEGER NOT NULL REFERENCES users(id),
  device_id UUID,
  entity_type VARCHAR(64) NOT NULL,
  operation VARCHAR(32) NOT NULL,
  success BOOLEAN NOT NULL,
  error_code VARCHAR(64),
  message TEXT,
  duration_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sync_audit_log_user_created
  ON sync_audit_log (user_id, created_at DESC);
