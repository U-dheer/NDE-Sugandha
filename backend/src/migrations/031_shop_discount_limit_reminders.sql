-- Migration 031: Per-shop invoice discount cap + Rep reminders

-- Feature 1: Admin can set a max extra-discount % that a rep can apply to this shop's invoice
ALTER TABLE shops ADD COLUMN IF NOT EXISTS max_discount_percent NUMERIC(5,2) DEFAULT NULL;

-- Feature 2: Rep reminders with due dates (self-managed on Rep Dashboard)
CREATE TABLE IF NOT EXISTS rep_reminders (
  id            SERIAL PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title         TEXT NOT NULL,
  reminder_date DATE NOT NULL,
  is_done       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rep_reminders_user ON rep_reminders(user_id);
CREATE INDEX IF NOT EXISTS idx_rep_reminders_date ON rep_reminders(reminder_date);
