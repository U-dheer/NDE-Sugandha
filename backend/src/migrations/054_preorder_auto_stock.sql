-- Migration 054: Pre-order auto stock loading schema
-- Links rep stock batches to pre-orders; adds completed status for sales references.

ALTER TABLE stock_batches
  ADD COLUMN IF NOT EXISTS preorder_id INTEGER REFERENCES sales_references(id);

CREATE INDEX IF NOT EXISTS idx_stock_batches_preorder
  ON stock_batches(preorder_id)
  WHERE preorder_id IS NOT NULL;

ALTER TABLE sales_references DROP CONSTRAINT IF EXISTS sales_references_status_check;
ALTER TABLE sales_references ADD CONSTRAINT sales_references_status_check
  CHECK (status IN ('draft', 'open', 'submitted', 'cancelled', 'completed'));
