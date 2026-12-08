-- ============================================================
-- Migration 007: Production module
-- bom, production_orders, production_output,
-- material_issue_notes, min_items
-- ============================================================

-- Bill of Materials — versioned so historical orders stay accurate
CREATE TABLE bom (
  id                  SERIAL PRIMARY KEY,
  finished_product_id INTEGER       NOT NULL REFERENCES products(id),
  raw_material_id     INTEGER       NOT NULL REFERENCES products(id),
  quantity            NUMERIC(10,3) NOT NULL CHECK (quantity > 0),
  unit                VARCHAR(50)   NOT NULL,
  version             INTEGER       NOT NULL DEFAULT 1,
  is_active           BOOLEAN       DEFAULT TRUE,
  created_at          TIMESTAMPTZ   DEFAULT NOW(),
  UNIQUE (finished_product_id, raw_material_id, version)
);

CREATE INDEX idx_bom_finished_product ON bom(finished_product_id, version);

CREATE TABLE production_orders (
  id                  SERIAL PRIMARY KEY,
  order_number        VARCHAR(50) UNIQUE NOT NULL,
  finished_product_id INTEGER       NOT NULL REFERENCES products(id),
  planned_quantity    NUMERIC(10,3) NOT NULL CHECK (planned_quantity > 0),
  actual_quantity     NUMERIC(10,3),
  status              VARCHAR(20)   NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft','approved','in_progress','complete','cancelled')),
  bom_version         INTEGER       NOT NULL DEFAULT 1,
  yield_percentage    NUMERIC(5,2),
  wastage             NUMERIC(10,3),
  planned_date        DATE,
  completed_date      DATE,
  created_by          INTEGER       NOT NULL REFERENCES users(id),
  approved_by         INTEGER       REFERENCES users(id),
  created_at          TIMESTAMPTZ   DEFAULT NOW(),
  updated_at          TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_prod_orders_status  ON production_orders(status);
CREATE INDEX idx_prod_orders_product ON production_orders(finished_product_id);

-- Actual output per pack size after production
CREATE TABLE production_output (
  id                  SERIAL PRIMARY KEY,
  production_order_id INTEGER       NOT NULL REFERENCES production_orders(id),
  pack_size           VARCHAR(50)   NOT NULL,
  quantity            NUMERIC(10,3) NOT NULL CHECK (quantity >= 0),
  created_at          TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_prod_output_order_id ON production_output(production_order_id);

-- Material Issue Notes — formal release of raw materials to production
CREATE TABLE material_issue_notes (
  id                  SERIAL PRIMARY KEY,
  min_number          VARCHAR(50) UNIQUE NOT NULL,
  production_order_id INTEGER     NOT NULL REFERENCES production_orders(id),
  status              VARCHAR(20) NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft','approved','cancelled')),
  created_by          INTEGER     NOT NULL REFERENCES users(id),
  approved_by         INTEGER     REFERENCES users(id),
  approved_at         TIMESTAMPTZ,
  created_at          TIMESTAMPTZ DEFAULT NOW(),
  updated_at          TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_min_order_id ON material_issue_notes(production_order_id);

CREATE TABLE min_items (
  id         SERIAL PRIMARY KEY,
  min_id     INTEGER       NOT NULL REFERENCES material_issue_notes(id) ON DELETE CASCADE,
  product_id INTEGER       NOT NULL REFERENCES products(id),
  batch_id   INTEGER       NOT NULL REFERENCES stock_batches(id),
  quantity   NUMERIC(10,3) NOT NULL CHECK (quantity > 0),
  created_at TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_min_items_min_id ON min_items(min_id);
