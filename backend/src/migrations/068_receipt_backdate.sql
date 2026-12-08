-- Migration 068: Receipt backdate approval workflow
-- Reps can request a receipt date up to 7 days in the past.
-- Admin must approve before the receipt becomes printable.

ALTER TABLE rep_receipts
  ADD COLUMN IF NOT EXISTS backdate_status TEXT NOT NULL DEFAULT 'none'
    CHECK (backdate_status IN ('none', 'pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS backdate_requested_date DATE,
  ADD COLUMN IF NOT EXISTS backdate_approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS backdate_approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS backdate_rejection_reason TEXT;

-- Fast lookup for pending requests (admin dashboard)
CREATE INDEX IF NOT EXISTS idx_rep_receipts_backdate_pending
  ON rep_receipts(backdate_status) WHERE backdate_status = 'pending';
