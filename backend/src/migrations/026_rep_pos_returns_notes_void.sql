-- Free-text return reason (header) and soft-delete for admin UI lists.
ALTER TABLE rep_pos_returns ADD COLUMN IF NOT EXISTS rep_notes TEXT;
ALTER TABLE rep_pos_returns ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ;
ALTER TABLE rep_pos_returns ADD COLUMN IF NOT EXISTS voided_by_user_id INTEGER REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_rep_pos_returns_voided_at ON rep_pos_returns(voided_at) WHERE voided_at IS NOT NULL;
