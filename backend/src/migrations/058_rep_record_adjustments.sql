-- Migration 054: audit-logged corrections for rep receipts and returns
-- (admin/accountant can record a correction without overwriting the original record)

CREATE TABLE IF NOT EXISTS rep_record_adjustments (
  id                SERIAL PRIMARY KEY,
  entity_type       VARCHAR(20)   NOT NULL CHECK (entity_type IN ('receipt', 'return')),
  entity_id         INTEGER       NOT NULL,
  adjustment_amount NUMERIC(12,2) NOT NULL,
  reason            TEXT          NOT NULL,
  created_by        INTEGER       NOT NULL REFERENCES users(id),
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rep_record_adjustments_entity ON rep_record_adjustments(entity_type, entity_id);
