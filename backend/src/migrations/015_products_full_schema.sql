-- ============================================================
-- Migration 015: Products — full schema upgrade
-- Adds barcode, pricing, dates, image, brand/supplier codes
-- ============================================================

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS barcode               VARCHAR(100) UNIQUE,
  ADD COLUMN IF NOT EXISTS product_cost          NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS retail_price          NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS wholesale_price       NUMERIC(12,2),
  ADD COLUMN IF NOT EXISTS discount              NUMERIC(5,2)  DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stock                 NUMERIC(10,3) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS low_stock_alert       NUMERIC(10,3) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS brand_code            VARCHAR(100),
  ADD COLUMN IF NOT EXISTS supplier_code         VARCHAR(100),
  ADD COLUMN IF NOT EXISTS manufacture_date      DATE,
  ADD COLUMN IF NOT EXISTS expiry_date           DATE,
  ADD COLUMN IF NOT EXISTS slow_movement_flag_date DATE,
  ADD COLUMN IF NOT EXISTS image                 TEXT,
  ADD COLUMN IF NOT EXISTS units                 VARCHAR(100);

-- backfill low_stock_alert from existing reorder_level
UPDATE products SET low_stock_alert = reorder_level WHERE low_stock_alert = 0 AND reorder_level > 0;

-- index for barcode lookups
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
