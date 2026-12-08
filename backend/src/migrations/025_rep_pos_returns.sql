-- ============================================================
-- Migration 025: Rep POS returns (no invoice / FIFO line)
-- Shop-level return with MRP × category discount; credit note
-- + advance_balance remainder for next invoice payment.
-- ============================================================

CREATE TABLE rep_pos_returns (
  id                        SERIAL PRIMARY KEY,
  shop_id                   INTEGER NOT NULL REFERENCES shops(id),
  customer_id               INTEGER NOT NULL REFERENCES customers(id),
  salesperson_id            INTEGER NOT NULL REFERENCES salespersons(id),
  created_by_user_id        INTEGER NOT NULL REFERENCES users(id),
  status                    VARCHAR(20) NOT NULL DEFAULT 'pending'
                            CHECK (status IN ('pending', 'approved', 'rejected')),
  category_discount_percent NUMERIC(7,4) NOT NULL DEFAULT 0 CHECK (category_discount_percent >= 0 AND category_discount_percent <= 100),
  total_amount              NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  return_number             VARCHAR(40) UNIQUE,
  rejection_reason          TEXT,
  reviewed_by_user_id       INTEGER REFERENCES users(id),
  reviewed_at               TIMESTAMPTZ,
  created_at                TIMESTAMPTZ DEFAULT NOW(),
  updated_at                TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE rep_pos_return_lines (
  id                          SERIAL PRIMARY KEY,
  rep_pos_return_id           INTEGER NOT NULL REFERENCES rep_pos_returns(id) ON DELETE CASCADE,
  product_id                  INTEGER NOT NULL REFERENCES products(id),
  qty_total                   NUMERIC(10,3) NOT NULL CHECK (qty_total > 0),
  mrp_applied                 NUMERIC(14,2) NOT NULL CHECK (mrp_applied >= 0),
  category_discount_percent   NUMERIC(7,4) NOT NULL DEFAULT 0,
  line_value                  NUMERIC(14,2) NOT NULL CHECK (line_value >= 0),
  reason                      VARCHAR(30) NOT NULL
                              CHECK (reason IN ('expired', 'damaged', 'wrong_item', 'other')),
  notes                       TEXT,
  created_at                  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_rep_pos_returns_shop ON rep_pos_returns(shop_id);
CREATE INDEX idx_rep_pos_returns_status ON rep_pos_returns(status);
CREATE INDEX idx_rep_pos_returns_salesperson ON rep_pos_returns(salesperson_id);
CREATE INDEX idx_rep_pos_return_lines_return ON rep_pos_return_lines(rep_pos_return_id);

-- Credit notes: allow rep POS returns (no customer_returns row)
DO $mig$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid = 'credit_notes'::regclass AND conname = 'credit_notes_return_id_key'
  ) THEN
    ALTER TABLE credit_notes DROP CONSTRAINT credit_notes_return_id_key;
  END IF;
END$mig$;

ALTER TABLE credit_notes ALTER COLUMN return_id DROP NOT NULL;

ALTER TABLE credit_notes ALTER COLUMN original_invoice_id DROP NOT NULL;

ALTER TABLE credit_notes
  ADD COLUMN IF NOT EXISTS rep_pos_return_id INTEGER REFERENCES rep_pos_returns(id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_notes_return_id_unique
  ON credit_notes(return_id) WHERE return_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_credit_notes_rep_pos_return_unique
  ON credit_notes(rep_pos_return_id) WHERE rep_pos_return_id IS NOT NULL;

ALTER TABLE credit_notes DROP CONSTRAINT IF EXISTS credit_notes_source_oneof;

ALTER TABLE credit_notes ADD CONSTRAINT credit_notes_source_oneof CHECK (
  (return_id IS NOT NULL AND rep_pos_return_id IS NULL)
  OR
  (return_id IS NULL AND rep_pos_return_id IS NOT NULL)
);
