-- Migration 022: Category-wise billing prices per product
-- Stores a direct Rs billing price per product per customer category.
-- Used instead of the discount-% calculation at invoicing time.

CREATE TABLE IF NOT EXISTS product_category_prices (
  id            SERIAL PRIMARY KEY,
  product_id    INTEGER NOT NULL REFERENCES products(id)           ON DELETE CASCADE,
  category_id   INTEGER NOT NULL REFERENCES customer_categories(id) ON DELETE CASCADE,
  billing_price NUMERIC(12,2) NOT NULL DEFAULT 0
                CHECK (billing_price >= 0),
  updated_at    TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(product_id, category_id)
);

CREATE INDEX IF NOT EXISTS idx_pcp_product  ON product_category_prices(product_id);
CREATE INDEX IF NOT EXISTS idx_pcp_category ON product_category_prices(category_id);
