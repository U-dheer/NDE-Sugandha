-- ============================================================
-- Migration 008: Day 3 RTS + status history audit
-- ============================================================

CREATE TABLE purchase_order_status_history (
  id          SERIAL PRIMARY KEY,
  po_id        INTEGER      NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  from_status  VARCHAR(20),
  to_status    VARCHAR(20)  NOT NULL
                CHECK (to_status IN ('draft','submitted','approved','cancelled')),
  changed_by   INTEGER      NOT NULL REFERENCES users(id),
  changed_at   TIMESTAMPTZ  DEFAULT NOW()
);

CREATE INDEX idx_po_status_history_po_id ON purchase_order_status_history(po_id, changed_at DESC);

CREATE TABLE grn_status_history (
  id          SERIAL PRIMARY KEY,
  grn_id       INTEGER      NOT NULL REFERENCES grn(id) ON DELETE CASCADE,
  from_status  VARCHAR(20),
  to_status    VARCHAR(20)  NOT NULL
                CHECK (to_status IN ('draft','approved','cancelled')),
  changed_by   INTEGER      NOT NULL REFERENCES users(id),
  changed_at   TIMESTAMPTZ  DEFAULT NOW()
);

CREATE INDEX idx_grn_status_history_grn_id ON grn_status_history(grn_id, changed_at DESC);

CREATE TABLE return_to_supplier (
  id            SERIAL PRIMARY KEY,
  rts_number     VARCHAR(50) UNIQUE NOT NULL,
  supplier_id    INTEGER     NOT NULL REFERENCES suppliers(id),
  grn_id         INTEGER     NOT NULL REFERENCES grn(id),
  status         VARCHAR(20) NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft','approved','cancelled')),
  reason         TEXT        NOT NULL,
  created_by     INTEGER     NOT NULL REFERENCES users(id),
  approved_by    INTEGER     REFERENCES users(id),
  approved_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_rts_supplier_id ON return_to_supplier(supplier_id);
CREATE INDEX idx_rts_grn_id      ON return_to_supplier(grn_id);
CREATE INDEX idx_rts_status      ON return_to_supplier(status);

CREATE TABLE return_to_supplier_items (
  id             SERIAL PRIMARY KEY,
  rts_id          INTEGER       NOT NULL REFERENCES return_to_supplier(id) ON DELETE CASCADE,
  stock_batch_id  INTEGER       NOT NULL REFERENCES stock_batches(id),
  quantity        NUMERIC(10,3) NOT NULL CHECK (quantity > 0),
  return_reason   TEXT          NOT NULL,
  created_at      TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_rts_items_rts_id         ON return_to_supplier_items(rts_id);
CREATE INDEX idx_rts_items_stock_batch_id ON return_to_supplier_items(stock_batch_id);
