-- ============================================================
-- Migration 064: Return Stock Store
-- When a sales rep collects a return from a shop, the items go
-- to a dedicated 'return_stock' holding area (not rep van stock).
-- Rep marks each item as good / damage / expire at return time.
-- Admin then processes: good → marketing, damage/expire → dispose or raw_material.
-- ============================================================

-- 1. Extend store_type to include 'return_stock'
ALTER TABLE stock_batches DROP CONSTRAINT IF EXISTS stock_batches_store_type_check;
ALTER TABLE stock_batches ADD CONSTRAINT stock_batches_store_type_check
  CHECK (store_type IN ('raw_material', 'finished_goods', 'marketing', 'rep', 'return_stock'));

-- 2. Extend stock_transfers constraints
ALTER TABLE stock_transfers DROP CONSTRAINT IF EXISTS stock_transfers_from_store_check;
ALTER TABLE stock_transfers DROP CONSTRAINT IF EXISTS stock_transfers_to_store_check;
ALTER TABLE stock_transfers ADD CONSTRAINT stock_transfers_from_store_check
  CHECK (from_store IN ('raw_material', 'finished_goods', 'marketing', 'rep', 'return_stock'));
ALTER TABLE stock_transfers ADD CONSTRAINT stock_transfers_to_store_check
  CHECK (to_store IN ('raw_material', 'finished_goods', 'marketing', 'rep', 'return_stock'));

-- 3. Add condition column to rep_pos_return_lines (nullable — old rows keep NULL)
ALTER TABLE rep_pos_return_lines
  ADD COLUMN IF NOT EXISTS condition   VARCHAR(10)
    CHECK (condition   IN ('good', 'damage', 'expire')),
  ADD COLUMN IF NOT EXISTS disposition VARCHAR(20)
    CHECK (disposition IN ('marketing', 'dispose', 'raw_material'));

-- 4. Index for querying return_stock by salesperson
CREATE INDEX IF NOT EXISTS idx_stock_batches_return_stock_sp
  ON stock_batches(salesperson_id, product_id)
  WHERE store_type = 'return_stock' AND qty_available > 0;
