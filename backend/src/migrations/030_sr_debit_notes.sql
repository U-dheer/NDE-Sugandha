-- Migration 030: Sales Return sequences + Debit Notes

-- Sales Return number sequences (unloading returned to finished goods)
CREATE TABLE IF NOT EXISTS sales_return_sequences (
  year        INT PRIMARY KEY,
  last_number INTEGER NOT NULL DEFAULT 0
);

-- Debit Notes (manual adjustments that increase customer outstanding)
CREATE TABLE IF NOT EXISTS debit_note_sequences (
  year        INT PRIMARY KEY,
  last_number INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS debit_notes (
  id               SERIAL PRIMARY KEY,
  document_number  VARCHAR(40)   NOT NULL UNIQUE,
  customer_id      INTEGER       NOT NULL REFERENCES customers(id),
  invoice_id       INTEGER       REFERENCES customer_invoices(id),
  amount           NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  reason           TEXT          NOT NULL,
  notes            TEXT,
  status           VARCHAR(20)   NOT NULL DEFAULT 'draft'
                   CHECK (status IN ('draft', 'approved', 'cancelled')),
  approved_by      INTEGER       REFERENCES users(id),
  approved_at      TIMESTAMPTZ,
  created_by       INTEGER       REFERENCES users(id),
  created_at       TIMESTAMPTZ   DEFAULT NOW(),
  updated_at       TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_debit_notes_customer ON debit_notes(customer_id);
CREATE INDEX IF NOT EXISTS idx_debit_notes_status ON debit_notes(status);
