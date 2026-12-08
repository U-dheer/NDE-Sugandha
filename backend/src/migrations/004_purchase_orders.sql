-- ============================================================
-- Migration 004: Purchase Orders
-- purchase_orders and purchase_order_items
-- Status flow: draft → submitted → approved → (cancelled)
-- ============================================================

CREATE TABLE purchase_orders (
  id          SERIAL PRIMARY KEY,
  po_number   VARCHAR(50) UNIQUE NOT NULL,
  supplier_id INTEGER     NOT NULL REFERENCES suppliers(id),
  status      VARCHAR(20) NOT NULL DEFAULT 'draft'
                CHECK (status IN ('draft','submitted','approved','cancelled')),
  notes       TEXT,
  created_by  INTEGER     NOT NULL REFERENCES users(id),
  approved_by INTEGER     REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_po_supplier_id ON purchase_orders(supplier_id);
CREATE INDEX idx_po_status      ON purchase_orders(status);
CREATE INDEX idx_po_created_by  ON purchase_orders(created_by);

CREATE TABLE purchase_order_items (
  id                  SERIAL PRIMARY KEY,
  po_id               INTEGER       NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  product_id          INTEGER       NOT NULL REFERENCES products(id),
  quantity            NUMERIC(10,3) NOT NULL CHECK (quantity > 0),
  estimated_unit_cost NUMERIC(10,2),
  created_at          TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_poi_po_id      ON purchase_order_items(po_id);
CREATE INDEX idx_poi_product_id ON purchase_order_items(product_id);
