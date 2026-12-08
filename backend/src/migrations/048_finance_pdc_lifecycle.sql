-- Migration 048: Finance PDC lifecycle audit columns (clear / bounce)

ALTER TABLE post_dated_cheques
  ADD COLUMN IF NOT EXISTS cleared_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cleared_by  INTEGER REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS bounced_at  TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS bounced_by  INTEGER REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_pdc_status_date ON post_dated_cheques(status, cheque_date);
