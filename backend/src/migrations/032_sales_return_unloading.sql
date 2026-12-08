-- Migration 032: Sales Return Unloading (SRU) — goods physically returned from shops to warehouse

CREATE TABLE IF NOT EXISTS sru_sequences (
  year        INTEGER PRIMARY KEY,
  last_number INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sales_return_unloadings (
  id             SERIAL PRIMARY KEY,
  sru_number     VARCHAR(40) NOT NULL UNIQUE,
  salesperson_id INTEGER NOT NULL REFERENCES salespersons(id),
  status         VARCHAR(20) NOT NULL DEFAULT 'draft'
                 CHECK (status IN ('draft', 'approved', 'cancelled')),
  notes          TEXT,
  approved_by    INTEGER REFERENCES users(id),
  approved_at    TIMESTAMPTZ,
  created_by     INTEGER REFERENCES users(id),
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sales_return_unloading_items (
  id           SERIAL PRIMARY KEY,
  sru_id       INTEGER NOT NULL REFERENCES sales_return_unloadings(id) ON DELETE CASCADE,
  product_id   INTEGER NOT NULL REFERENCES products(id),
  qty_returned NUMERIC(10,3) NOT NULL CHECK (qty_returned > 0),
  reason       TEXT
);

CREATE INDEX IF NOT EXISTS idx_sru_salesperson ON sales_return_unloadings(salesperson_id);
CREATE INDEX IF NOT EXISTS idx_sru_status      ON sales_return_unloadings(status);
CREATE INDEX IF NOT EXISTS idx_sru_items_sru   ON sales_return_unloading_items(sru_id);
