-- Migration 020: Allow unloadings to be created directly from rep stock balance
-- (without requiring a specific loading sheet)

-- Make loading_sheet_id nullable
ALTER TABLE unloadings ALTER COLUMN loading_sheet_id DROP NOT NULL;

-- Drop the UNIQUE constraint that prevented multiple unloadings (only one per loading sheet was enforced)
-- For loading-sheet-based unloadings this is still enforced in application logic
ALTER TABLE unloadings DROP CONSTRAINT IF EXISTS unloadings_loading_sheet_id_key;

-- Add salesperson_id for direct stock unloadings (when loading_sheet_id is NULL)
ALTER TABLE unloadings ADD COLUMN IF NOT EXISTS salesperson_id INTEGER REFERENCES salespersons(id);

CREATE INDEX IF NOT EXISTS idx_unloadings_salesperson ON unloadings(salesperson_id) WHERE salesperson_id IS NOT NULL;
