-- Migration 067: Rep missed calls log

CREATE TABLE rep_missed_calls (
  id             BIGSERIAL PRIMARY KEY,
  salesperson_id INTEGER NOT NULL REFERENCES salespersons(id) ON DELETE CASCADE,
  shop_id        INTEGER REFERENCES shops(id) ON DELETE SET NULL,
  shop_name      TEXT NOT NULL,
  called_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes          TEXT,
  is_resolved    BOOLEAN NOT NULL DEFAULT FALSE,
  resolved_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_rep_missed_calls_sp ON rep_missed_calls(salesperson_id, called_at DESC);
CREATE INDEX idx_rep_missed_calls_unresolved ON rep_missed_calls(is_resolved) WHERE is_resolved = FALSE;
