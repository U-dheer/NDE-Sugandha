-- Pre-sales orders: reserve customer credit when status = open; release on cancel or after invoice.

ALTER TABLE sales_references DROP CONSTRAINT IF EXISTS sales_references_status_check;

ALTER TABLE sales_references
  ADD CONSTRAINT sales_references_status_check
  CHECK (status IN ('draft', 'open', 'submitted', 'cancelled'));

ALTER TABLE sales_references
  ADD COLUMN IF NOT EXISTS delivery_date DATE,
  ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS credit_reserved_amount NUMERIC(14,2) NOT NULL DEFAULT 0
    CHECK (credit_reserved_amount >= 0),
  ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;

UPDATE sales_references SET credit_reserved_amount = 0 WHERE credit_reserved_amount IS NULL;

CREATE INDEX IF NOT EXISTS idx_sales_ref_open_credit ON sales_references(shop_id, status)
  WHERE status = 'open';
