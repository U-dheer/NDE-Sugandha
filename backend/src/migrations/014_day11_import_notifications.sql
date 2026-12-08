-- ============================================================
-- Migration 014: Day 11 — Excel import logs + user notifications
-- ============================================================

CREATE TABLE import_logs (
  id                 SERIAL PRIMARY KEY,
  user_id            INTEGER       NOT NULL REFERENCES users(id),
  import_type        VARCHAR(40)   NOT NULL
                     CHECK (import_type IN ('customers', 'products', 'stock_balances', 'historical_invoices')),
  original_filename  VARCHAR(500)  NOT NULL,
  status             VARCHAR(20)   NOT NULL DEFAULT 'completed'
                     CHECK (status IN ('validated_only', 'completed', 'failed')),
  total_rows         INTEGER       NOT NULL DEFAULT 0,
  imported_rows      INTEGER       NOT NULL DEFAULT 0,
  skipped_rows       INTEGER       NOT NULL DEFAULT 0,
  recommend_review   BOOLEAN       NOT NULL DEFAULT FALSE,
  summary_json       JSONB,
  started_at         TIMESTAMPTZ   DEFAULT NOW(),
  completed_at       TIMESTAMPTZ
);

CREATE INDEX idx_import_logs_user ON import_logs(user_id);
CREATE INDEX idx_import_logs_type ON import_logs(import_type);

CREATE TABLE import_log_row_errors (
  id            SERIAL PRIMARY KEY,
  import_log_id INTEGER       NOT NULL REFERENCES import_logs(id) ON DELETE CASCADE,
  row_number    INTEGER       NOT NULL,
  field_key     VARCHAR(100),
  message       TEXT          NOT NULL
);

CREATE INDEX idx_import_log_errors_log ON import_log_row_errors(import_log_id);

CREATE TABLE import_mapping_templates (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         VARCHAR(200)  NOT NULL,
  import_type  VARCHAR(40)   NOT NULL
               CHECK (import_type IN ('customers', 'products', 'stock_balances', 'historical_invoices')),
  mapping_json JSONB         NOT NULL,
  created_at   TIMESTAMPTZ   DEFAULT NOW(),
  updated_at   TIMESTAMPTZ   DEFAULT NOW(),
  UNIQUE (user_id, name, import_type)
);

CREATE INDEX idx_import_templates_user ON import_mapping_templates(user_id);

CREATE TABLE user_notifications (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type         VARCHAR(40)   NOT NULL
               CHECK (type IN ('low_stock', 'overdue_invoice', 'visit_reminder', 'expiry_batch')),
  title        VARCHAR(500)  NOT NULL,
  body         TEXT,
  payload_json JSONB,
  dedupe_key   VARCHAR(200)  NOT NULL,
  read_at      TIMESTAMPTZ,
  created_at   TIMESTAMPTZ     DEFAULT NOW()
);

CREATE INDEX idx_user_notif_user ON user_notifications(user_id);
CREATE INDEX idx_user_notif_read ON user_notifications(user_id, read_at);
CREATE INDEX idx_user_notif_created ON user_notifications(created_at DESC);

CREATE UNIQUE INDEX idx_user_notif_unread_dedupe
  ON user_notifications (user_id, dedupe_key)
  WHERE read_at IS NULL;

ALTER TABLE customer_invoices
  ADD COLUMN IF NOT EXISTS imported_legacy BOOLEAN NOT NULL DEFAULT FALSE;
