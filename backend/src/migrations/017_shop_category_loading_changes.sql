-- ============================================================
-- Migration 017: Shop/Category/Loading Sheet owner changes
-- ============================================================

-- Add credit_limit to customer_categories (owner sets limit per tier)
ALTER TABLE customer_categories
  ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(14,2) NOT NULL DEFAULT 0
    CHECK (credit_limit >= 0);

-- Add owner contact fields to shops (shop IS the customer entity)
ALTER TABLE shops
  ADD COLUMN IF NOT EXISTS owner_name VARCHAR(255),
  ADD COLUMN IF NOT EXISTS phone VARCHAR(50),
  ADD COLUMN IF NOT EXISTS email VARCHAR(255);

-- Add vehicle number to loading sheets
ALTER TABLE loading_sheets
  ADD COLUMN IF NOT EXISTS vehicle_number VARCHAR(50);
