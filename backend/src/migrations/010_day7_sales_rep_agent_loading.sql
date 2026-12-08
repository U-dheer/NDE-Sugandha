-- ============================================================
-- Migration 010: Day 7 — Agent & Sales Rep + Loading Sheets
-- ============================================================

CREATE TABLE salespersons (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  kind       VARCHAR(20) NOT NULL CHECK (kind IN ('agent', 'sales_rep')),
  is_active  BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_salespersons_kind ON salespersons(kind);

CREATE TABLE sales_routes (
  id                       SERIAL PRIMARY KEY,
  name                     VARCHAR(150) NOT NULL,
  region                   VARCHAR(150),
  assigned_salesperson_id  INTEGER NOT NULL REFERENCES salespersons(id),
  created_at               TIMESTAMPTZ DEFAULT NOW(),
  updated_at               TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_sales_routes_assigned ON sales_routes(assigned_salesperson_id);

CREATE TABLE shops (
  id               SERIAL PRIMARY KEY,
  name             VARCHAR(255) NOT NULL,
  customer_id      INTEGER NOT NULL REFERENCES customers(id),
  route_id         INTEGER NOT NULL REFERENCES sales_routes(id),
  next_visit_date  DATE,
  address          TEXT,
  is_active        BOOLEAN DEFAULT TRUE,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_shops_route ON shops(route_id);
CREATE INDEX idx_shops_customer ON shops(customer_id);
CREATE INDEX idx_shops_next_visit ON shops(next_visit_date) WHERE is_active = TRUE;

CREATE TABLE loading_sheets (
  id               SERIAL PRIMARY KEY,
  sheet_number     VARCHAR(50) UNIQUE NOT NULL,
  salesperson_id INTEGER NOT NULL REFERENCES salespersons(id),
  status           VARCHAR(20) NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft', 'approved', 'cancelled')),
  notes            TEXT,
  created_by       INTEGER NOT NULL REFERENCES users(id),
  approved_by      INTEGER REFERENCES users(id),
  approved_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_loading_sheets_salesperson ON loading_sheets(salesperson_id);
CREATE INDEX idx_loading_sheets_status ON loading_sheets(status);

CREATE TABLE loading_sheet_items (
  id                 SERIAL PRIMARY KEY,
  loading_sheet_id   INTEGER NOT NULL REFERENCES loading_sheets(id) ON DELETE CASCADE,
  product_id         INTEGER NOT NULL REFERENCES products(id),
  quantity_requested NUMERIC(10,3) NOT NULL CHECK (quantity_requested > 0),
  quantity_loaded    NUMERIC(10,3),
  UNIQUE (loading_sheet_id, product_id)
);

CREATE INDEX idx_loading_sheet_items_sheet ON loading_sheet_items(loading_sheet_id);

CREATE TABLE loading_sheet_allocations (
  id                     SERIAL PRIMARY KEY,
  loading_sheet_item_id  INTEGER NOT NULL REFERENCES loading_sheet_items(id) ON DELETE CASCADE,
  stock_batch_id         INTEGER NOT NULL REFERENCES stock_batches(id),
  qty                    NUMERIC(10,3) NOT NULL CHECK (qty > 0)
);

CREATE INDEX idx_loading_sheet_alloc_item ON loading_sheet_allocations(loading_sheet_item_id);
CREATE INDEX idx_loading_sheet_alloc_batch ON loading_sheet_allocations(stock_batch_id);

CREATE TABLE unloadings (
  id                 SERIAL PRIMARY KEY,
  unloading_number   VARCHAR(50) UNIQUE NOT NULL,
  loading_sheet_id   INTEGER NOT NULL UNIQUE REFERENCES loading_sheets(id),
  status             VARCHAR(20) NOT NULL DEFAULT 'draft'
                     CHECK (status IN ('draft', 'approved', 'cancelled')),
  notes              TEXT,
  has_discrepancy    BOOLEAN DEFAULT FALSE,
  created_by         INTEGER NOT NULL REFERENCES users(id),
  approved_by        INTEGER REFERENCES users(id),
  approved_at        TIMESTAMPTZ,
  created_at         TIMESTAMPTZ DEFAULT NOW(),
  updated_at         TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_unloadings_sheet ON unloadings(loading_sheet_id);
CREATE INDEX idx_unloadings_status ON unloadings(status);

CREATE TABLE unloading_items (
  id             SERIAL PRIMARY KEY,
  unloading_id   INTEGER NOT NULL REFERENCES unloadings(id) ON DELETE CASCADE,
  product_id     INTEGER NOT NULL REFERENCES products(id),
  qty_returned   NUMERIC(10,3) NOT NULL DEFAULT 0 CHECK (qty_returned >= 0),
  UNIQUE (unloading_id, product_id)
);

CREATE INDEX idx_unloading_items_unloading ON unloading_items(unloading_id);
