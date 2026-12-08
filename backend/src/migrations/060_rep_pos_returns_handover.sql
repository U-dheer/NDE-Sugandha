ALTER TABLE rep_pos_returns
  ADD COLUMN IF NOT EXISTS handover_status VARCHAR(20) NOT NULL DEFAULT 'open'
    CHECK (handover_status IN ('open', 'handovered'));

ALTER TABLE rep_pos_returns
  ADD COLUMN IF NOT EXISTS handovered_at TIMESTAMPTZ;

ALTER TABLE rep_pos_returns
  ADD COLUMN IF NOT EXISTS handovered_by_user_id INTEGER REFERENCES users(id);
