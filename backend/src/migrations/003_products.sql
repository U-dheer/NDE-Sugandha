-- ============================================================
-- Migration 003: Products
-- Covers both raw materials and finished goods
-- ============================================================

CREATE TABLE products (
  id               SERIAL PRIMARY KEY,
  name             VARCHAR(255) NOT NULL,
  sku              VARCHAR(100) UNIQUE NOT NULL,
  category         VARCHAR(100),
  unit             VARCHAR(50)  NOT NULL,
  reorder_level    NUMERIC(10,3) DEFAULT 0,
  is_finished_good BOOLEAN      DEFAULT FALSE,
  is_active        BOOLEAN      DEFAULT TRUE,
  created_at       TIMESTAMPTZ  DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  DEFAULT NOW()
);

CREATE INDEX idx_products_sku        ON products(sku);
CREATE INDEX idx_products_category   ON products(category);
CREATE INDEX idx_products_is_active  ON products(is_active);
