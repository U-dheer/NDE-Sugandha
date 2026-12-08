-- Migration 049: Finance bank accounts + formal deposit slips

CREATE TABLE finance_banks (
  id             SERIAL PRIMARY KEY,
  name           VARCHAR(255) NOT NULL,
  account_number VARCHAR(80),
  branch         VARCHAR(255),
  is_active      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE bank_deposits (
  id             SERIAL PRIMARY KEY,
  deposit_number VARCHAR(40) NOT NULL UNIQUE,
  bank_id        INTEGER NOT NULL REFERENCES finance_banks(id),
  deposit_date   DATE NOT NULL,
  reference_no   VARCHAR(80),
  total_amount   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  notes          TEXT,
  created_by     INTEGER REFERENCES users(id),
  created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE bank_deposit_items (
  id         SERIAL PRIMARY KEY,
  deposit_id INTEGER NOT NULL REFERENCES bank_deposits(id) ON DELETE CASCADE,
  pdc_id     INTEGER NOT NULL UNIQUE REFERENCES post_dated_cheques(id),
  amount     NUMERIC(14,2) NOT NULL CHECK (amount > 0)
);

ALTER TABLE post_dated_cheques
  ADD COLUMN IF NOT EXISTS bank_deposit_id INTEGER REFERENCES bank_deposits(id);

CREATE INDEX IF NOT EXISTS idx_finance_banks_active ON finance_banks(is_active);
CREATE INDEX IF NOT EXISTS idx_bank_deposits_date ON bank_deposits(deposit_date DESC);
CREATE INDEX IF NOT EXISTS idx_bank_deposits_bank ON bank_deposits(bank_id);
CREATE INDEX IF NOT EXISTS idx_pdc_bank_deposit ON post_dated_cheques(bank_deposit_id);
