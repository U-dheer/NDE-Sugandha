-- ============================================================
-- Migration 066: Pre-Invoice (Pre-Sales) Rep Stock
-- A second rep stock pool that is billed separately from Van Stock.
--
--  - store_type 'rep_pre'    : rep-owned pre-sales stock. Added DIRECTLY via a
--                              "Pre Invoice Sheet" — it does NOT deduct the
--                              marketing store. Cost = product's current
--                              marketing weighted-avg (reference only).
--  - loading_sheets.kind     : 'van' (existing loading sheet) |
--                              'pre_invoice' (new pre-sales stock sheet).
--  - salespersons.billing_store : the rep's DEFAULT billing pool ('van'|'pre').
--                              Invoices deduct from this pool unless the biller
--                              overrides it for a single invoice.
--
-- Fully additive & idempotent. Existing van flow is unchanged (defaults 'van').
-- ============================================================

-- 1. Allow 'rep_pre' store type on stock batches
ALTER TABLE stock_batches DROP CONSTRAINT IF EXISTS stock_batches_store_type_check;
ALTER TABLE stock_batches ADD CONSTRAINT stock_batches_store_type_check
  CHECK (store_type IN ('raw_material', 'finished_goods', 'marketing', 'rep', 'return_stock', 'rep_pre'));

-- Keep stock_transfers constraints in sync (future transfers to/from rep_pre)
ALTER TABLE stock_transfers DROP CONSTRAINT IF EXISTS stock_transfers_from_store_check;
ALTER TABLE stock_transfers DROP CONSTRAINT IF EXISTS stock_transfers_to_store_check;
ALTER TABLE stock_transfers ADD CONSTRAINT stock_transfers_from_store_check
  CHECK (from_store IN ('raw_material', 'finished_goods', 'marketing', 'rep', 'return_stock', 'rep_pre'));
ALTER TABLE stock_transfers ADD CONSTRAINT stock_transfers_to_store_check
  CHECK (to_store IN ('raw_material', 'finished_goods', 'marketing', 'rep', 'return_stock', 'rep_pre'));

-- 2. Loading sheet kind: distinguishes a normal van loading sheet from a
--    pre-invoice (pre-sales) stock sheet. Existing rows default to 'van'.
ALTER TABLE loading_sheets
  ADD COLUMN IF NOT EXISTS kind VARCHAR(20) NOT NULL DEFAULT 'van';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'loading_sheets_kind_check'
  ) THEN
    ALTER TABLE loading_sheets
      ADD CONSTRAINT loading_sheets_kind_check CHECK (kind IN ('van', 'pre_invoice'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_loading_sheets_kind ON loading_sheets(kind);

-- 3. Rep default billing pool. Existing reps default to 'van' (no behaviour change).
ALTER TABLE salespersons
  ADD COLUMN IF NOT EXISTS billing_store VARCHAR(10) NOT NULL DEFAULT 'van';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'salespersons_billing_store_check'
  ) THEN
    ALTER TABLE salespersons
      ADD CONSTRAINT salespersons_billing_store_check CHECK (billing_store IN ('van', 'pre'));
  END IF;
END $$;

-- 4. Index for querying rep pre-invoice stock by salesperson
CREATE INDEX IF NOT EXISTS idx_stock_batches_rep_pre_sp
  ON stock_batches(salesperson_id, product_id)
  WHERE store_type = 'rep_pre' AND qty_available > 0;
