-- Capture a reason when a rep shop return is cancelled/removed from admin lists.
ALTER TABLE rep_pos_returns ADD COLUMN IF NOT EXISTS void_reason TEXT;
