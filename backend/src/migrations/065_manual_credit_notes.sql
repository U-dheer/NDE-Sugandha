-- Migration 065: Allow manually-created credit notes (not linked to a customer return)

-- 1. Drop the old source constraint that required exactly one of return_id / rep_pos_return_id.
--    The new constraint just prevents both being set simultaneously.
ALTER TABLE credit_notes DROP CONSTRAINT IF EXISTS credit_notes_source_oneof;
ALTER TABLE credit_notes ADD CONSTRAINT credit_notes_source_oneof CHECK (
  NOT (return_id IS NOT NULL AND rep_pos_return_id IS NOT NULL)
);

-- 2. Add columns needed for manual credit notes
ALTER TABLE credit_notes
  ADD COLUMN IF NOT EXISTS created_by  INTEGER REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS approved_by INTEGER REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reason      TEXT,
  ADD COLUMN IF NOT EXISTS notes       TEXT,
  ADD COLUMN IF NOT EXISTS updated_at  TIMESTAMPTZ;

-- 3. Relax status to include 'draft' (for manual notes awaiting approval)
DO $$
DECLARE
  con_name TEXT;
BEGIN
  SELECT conname INTO con_name
  FROM pg_constraint
  WHERE conrelid = 'credit_notes'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%issued%';
  IF con_name IS NOT NULL THEN
    EXECUTE 'ALTER TABLE credit_notes DROP CONSTRAINT ' || quote_ident(con_name);
  END IF;
END$$;

ALTER TABLE credit_notes ADD CONSTRAINT credit_notes_status_check
  CHECK (status IN ('issued', 'cancelled', 'draft'));
