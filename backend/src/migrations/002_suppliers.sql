-- ============================================================
-- Migration 002: Suppliers
-- ============================================================

CREATE TABLE suppliers (
  id             SERIAL PRIMARY KEY,
  name           VARCHAR(255) NOT NULL,
  contact_person VARCHAR(255),
  phone          VARCHAR(50),
  address        TEXT,
  payment_terms  VARCHAR(100),
  is_active      BOOLEAN     DEFAULT TRUE,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_suppliers_name      ON suppliers(name);
CREATE INDEX idx_suppliers_is_active ON suppliers(is_active);
