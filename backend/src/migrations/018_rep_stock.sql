-- ============================================================
-- Migration 018: Per-Rep Stock Store
-- Each salesperson/agent gets their own stock bucket.
-- Loading sheet approval moves stock: marketing → rep store.
-- Invoice FIFO deducts from rep store.
-- Unloading returns rep store → marketing.
-- ============================================================

-- Drop and re-add the CHECK constraint to allow 'rep' store type
ALTER TABLE stock_batches DROP CONSTRAINT IF EXISTS stock_batches_store_type_check;
ALTER TABLE stock_batches ADD CONSTRAINT stock_batches_store_type_check
  CHECK (store_type IN ('raw_material', 'finished_goods', 'marketing', 'rep'));

-- Track which salesperson owns this rep stock batch
ALTER TABLE stock_batches
  ADD COLUMN IF NOT EXISTS salesperson_id INTEGER REFERENCES salespersons(id);

CREATE INDEX IF NOT EXISTS idx_stock_batches_salesperson
  ON stock_batches(salesperson_id) WHERE store_type = 'rep';

-- Also relax the stock_transfers store constraints to allow 'rep' in future
ALTER TABLE stock_transfers DROP CONSTRAINT IF EXISTS stock_transfers_from_store_check;
ALTER TABLE stock_transfers DROP CONSTRAINT IF EXISTS stock_transfers_to_store_check;
ALTER TABLE stock_transfers ADD CONSTRAINT stock_transfers_from_store_check
  CHECK (from_store IN ('raw_material', 'finished_goods', 'marketing', 'rep'));
ALTER TABLE stock_transfers ADD CONSTRAINT stock_transfers_to_store_check
  CHECK (to_store IN ('raw_material', 'finished_goods', 'marketing', 'rep'));
