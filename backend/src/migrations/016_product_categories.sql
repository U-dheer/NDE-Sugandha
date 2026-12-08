-- ============================================================
-- Migration 016: Product Categories
-- ============================================================

CREATE TABLE IF NOT EXISTS product_categories (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(100) NOT NULL UNIQUE,
  description TEXT,
  is_active   BOOLEAN      DEFAULT TRUE,
  created_at  TIMESTAMPTZ  DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_categories_name ON product_categories(name);

-- seed default categories
INSERT INTO product_categories (name) VALUES
  ('Spices'), ('Dry Food'), ('Powder'), ('Seeds'),
  ('Chilli'), ('Curry'), ('Other')
ON CONFLICT (name) DO NOTHING;
