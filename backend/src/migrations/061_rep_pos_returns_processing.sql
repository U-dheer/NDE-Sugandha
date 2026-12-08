-- ============================================================
-- Migration 061: Rep POS Return — goods processing / disposition
-- After goods are handovered to FG Store, warehouse/admin records
-- how many units are usable (→ marketing store) vs damaged (write-off).
-- ============================================================

ALTER TABLE rep_pos_returns
  ADD COLUMN IF NOT EXISTS processing_status      VARCHAR(20)
    CHECK (processing_status IN ('processed')),
  ADD COLUMN IF NOT EXISTS processed_at           TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS processed_by_user_id   INTEGER REFERENCES users(id);

ALTER TABLE rep_pos_return_lines
  ADD COLUMN IF NOT EXISTS usable_qty   NUMERIC(10,3),
  ADD COLUMN IF NOT EXISTS damaged_qty  NUMERIC(10,3);
