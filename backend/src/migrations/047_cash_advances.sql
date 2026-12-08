-- Migration 047: Rep Cash Advances (Morning Float)

CREATE TABLE rep_float_settings (
  id             SERIAL PRIMARY KEY,
  salesperson_id INTEGER NOT NULL UNIQUE REFERENCES salespersons(id) ON DELETE CASCADE,
  float_amount   NUMERIC(14,2) NOT NULL DEFAULT 0,
  updated_by     INTEGER REFERENCES users(id),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE rep_cash_advances (
  id             SERIAL PRIMARY KEY,
  salesperson_id INTEGER NOT NULL REFERENCES salespersons(id),
  advance_date   DATE NOT NULL,
  amount         NUMERIC(14,2) NOT NULL,
  notes          TEXT,
  issued_by      INTEGER REFERENCES users(id),
  issued_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(salesperson_id, advance_date)
);

CREATE INDEX idx_rep_cash_advances_date ON rep_cash_advances(advance_date);
CREATE INDEX idx_rep_cash_advances_sp   ON rep_cash_advances(salesperson_id);
