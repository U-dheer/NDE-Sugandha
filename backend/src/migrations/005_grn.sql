-- ============================================================
-- Migration 005: Goods Received Notes (GRN)
-- grn and grn_items
-- GRN must be linked to an approved PO
-- qty_damaged is recorded but does NOT add to usable stock
-- ============================================================

CREATE TABLE grn (
  id            SERIAL PRIMARY KEY,
  grn_number    VARCHAR(50) UNIQUE NOT NULL,
  po_id         INTEGER     NOT NULL REFERENCES purchase_orders(id),
  status        VARCHAR(20) NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft','approved','cancelled')),
  received_date DATE        NOT NULL,
  notes         TEXT,
  created_by    INTEGER     NOT NULL REFERENCES users(id),
  approved_by   INTEGER     REFERENCES users(id),
  approved_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_grn_po_id  ON grn(po_id);
CREATE INDEX idx_grn_status ON grn(status);

CREATE TABLE grn_items (
  id           SERIAL PRIMARY KEY,
  grn_id       INTEGER       NOT NULL REFERENCES grn(id) ON DELETE CASCADE,
  product_id   INTEGER       NOT NULL REFERENCES products(id),
  batch_no     VARCHAR(100),
  qty_received NUMERIC(10,3) NOT NULL CHECK (qty_received >= 0),
  qty_damaged  NUMERIC(10,3) NOT NULL DEFAULT 0 CHECK (qty_damaged >= 0),
  cost_price   NUMERIC(10,2) NOT NULL CHECK (cost_price >= 0),
  expiry_date  DATE,
  created_at   TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_grn_items_grn_id     ON grn_items(grn_id);
CREATE INDEX idx_grn_items_product_id ON grn_items(product_id);
