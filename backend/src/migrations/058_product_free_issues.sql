-- Free issue tiers per product per customer category
CREATE TABLE IF NOT EXISTS product_free_issues (
  id          SERIAL PRIMARY KEY,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES customer_categories(id) ON DELETE CASCADE,
  tier1_qty   NUMERIC(12,3),
  tier1_free  NUMERIC(12,3),
  tier2_qty   NUMERIC(12,3),
  tier2_free  NUMERIC(12,3),
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(product_id, category_id)
);

-- Track free issue lines in invoice drafts
ALTER TABLE sales_reference_items
  ADD COLUMN IF NOT EXISTS is_free_issue BOOLEAN DEFAULT FALSE;

-- Track free issue lines in posted invoices
ALTER TABLE invoice_line_items
  ADD COLUMN IF NOT EXISTS is_free_issue BOOLEAN DEFAULT FALSE;
