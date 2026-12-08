-- ============================================================
-- Migration 006: Stock management
-- stock_batches, stock_adjustments, stock_transfers, stock_transfer_items
-- FIFO deduction uses created_at ordering on stock_batches
-- ============================================================

CREATE TABLE stock_batches (
  id           SERIAL PRIMARY KEY,
  product_id   INTEGER       NOT NULL REFERENCES products(id),
  batch_no     VARCHAR(100)  NOT NULL,
  store_type   VARCHAR(50)   NOT NULL
                 CHECK (store_type IN ('raw_material','finished_goods','marketing')),
  qty_available NUMERIC(10,3) NOT NULL DEFAULT 0,
  cost_price    NUMERIC(10,2) NOT NULL,
  expiry_date   DATE,
  grn_item_id   INTEGER       REFERENCES grn_items(id),
  created_at    TIMESTAMPTZ   DEFAULT NOW(),
  updated_at    TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_stock_batches_product_id  ON stock_batches(product_id);
CREATE INDEX idx_stock_batches_store_type  ON stock_batches(store_type);
CREATE INDEX idx_stock_batches_expiry      ON stock_batches(expiry_date);
-- FIFO ordering relies on this index
CREATE INDEX idx_stock_batches_fifo        ON stock_batches(product_id, store_type, created_at)
  WHERE qty_available > 0;

-- Immutable audit log — no DELETE allowed at application layer
CREATE TABLE stock_adjustments (
  id              SERIAL PRIMARY KEY,
  product_id      INTEGER       NOT NULL REFERENCES products(id),
  batch_id        INTEGER       REFERENCES stock_batches(id),
  adjustment_type VARCHAR(20)   NOT NULL
                    CHECK (adjustment_type IN ('loss','damage','correction')),
  quantity        NUMERIC(10,3) NOT NULL,
  reason          TEXT          NOT NULL,
  created_by      INTEGER       NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_stock_adj_product_id ON stock_adjustments(product_id);
CREATE INDEX idx_stock_adj_batch_id   ON stock_adjustments(batch_id);

CREATE TABLE stock_transfers (
  id              SERIAL PRIMARY KEY,
  transfer_number VARCHAR(50) UNIQUE NOT NULL,
  from_store      VARCHAR(50) NOT NULL
                    CHECK (from_store IN ('raw_material','finished_goods','marketing')),
  to_store        VARCHAR(50) NOT NULL
                    CHECK (to_store IN ('raw_material','finished_goods','marketing')),
  status          VARCHAR(20) NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft','approved','cancelled')),
  notes           TEXT,
  created_by      INTEGER     NOT NULL REFERENCES users(id),
  approved_by     INTEGER     REFERENCES users(id),
  approved_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE stock_transfer_items (
  id          SERIAL PRIMARY KEY,
  transfer_id INTEGER       NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  product_id  INTEGER       NOT NULL REFERENCES products(id),
  batch_id    INTEGER       NOT NULL REFERENCES stock_batches(id),
  quantity    NUMERIC(10,3) NOT NULL CHECK (quantity > 0),
  created_at  TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_sti_transfer_id ON stock_transfer_items(transfer_id);
CREATE INDEX idx_sti_batch_id    ON stock_transfer_items(batch_id);
