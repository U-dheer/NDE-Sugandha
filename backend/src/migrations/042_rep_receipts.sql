-- Migration 042: rep_receipts table to persist receipt-only settlement transactions

CREATE TABLE IF NOT EXISTS rep_receipts (
  id                SERIAL PRIMARY KEY,
  receipt_number    VARCHAR(20)    NOT NULL,
  salesperson_id    INTEGER        NOT NULL REFERENCES salespersons(id),
  shop_id           INTEGER        NOT NULL REFERENCES shops(id),
  customer_id       INTEGER        NOT NULL REFERENCES customers(id),
  cash_amount       NUMERIC(12,2)  NOT NULL DEFAULT 0,
  return_amount     NUMERIC(12,2)  NOT NULL DEFAULT 0,
  cheque_amount     NUMERIC(12,2)  NOT NULL DEFAULT 0,
  total_applied     NUMERIC(12,2)  NOT NULL DEFAULT 0,
  change_amount     NUMERIC(12,2)  NOT NULL DEFAULT 0,
  remaining_advance NUMERIC(12,2)  NOT NULL DEFAULT 0,
  receipt_date      DATE           NOT NULL DEFAULT CURRENT_DATE,
  created_by        INTEGER        REFERENCES users(id),
  created_at        TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rep_receipts_sp_date ON rep_receipts(salesperson_id, receipt_date);
CREATE INDEX IF NOT EXISTS idx_rep_receipts_shop     ON rep_receipts(shop_id);
