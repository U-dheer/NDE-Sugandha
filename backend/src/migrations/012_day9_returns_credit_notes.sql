-- ============================================================
-- Migration 012: Day 9 — Returns, FIFO allocations, credit/exchange notes
-- ============================================================

-- FIFO snapshot per invoice line (for batch-level returns)
CREATE TABLE invoice_line_fifo_allocations (
  id                   SERIAL PRIMARY KEY,
  invoice_line_item_id INTEGER       NOT NULL REFERENCES invoice_line_items(id) ON DELETE CASCADE,
  stock_batch_id       INTEGER       NOT NULL REFERENCES stock_batches(id),
  qty                  NUMERIC(10,3) NOT NULL CHECK (qty > 0),
  unit_cost            NUMERIC(14,2) NOT NULL CHECK (unit_cost >= 0),
  batch_no             VARCHAR(100)  NOT NULL,
  expiry_date          DATE,
  created_at           TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_inv_line_fifo_line ON invoice_line_fifo_allocations(invoice_line_item_id);
CREATE INDEX idx_inv_line_fifo_batch ON invoice_line_fifo_allocations(stock_batch_id);

INSERT INTO system_settings (key, value) VALUES ('credit_note_settlement_order', 'first_bill_first')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE credit_note_sequences (
  year        INT PRIMARY KEY,
  last_number INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE exchange_note_sequences (
  year        INT PRIMARY KEY,
  last_number INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE customer_returns (
  id                      SERIAL PRIMARY KEY,
  customer_id             INTEGER       NOT NULL REFERENCES customers(id),
  shop_id                 INTEGER       REFERENCES shops(id),
  invoice_id              INTEGER       NOT NULL REFERENCES customer_invoices(id),
  salesperson_id        INTEGER       NOT NULL REFERENCES salespersons(id),
  created_by_user_id      INTEGER       NOT NULL REFERENCES users(id),
  status                  VARCHAR(20)   NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'approved', 'rejected')),
  return_type             VARCHAR(20)   NOT NULL
                          CHECK (return_type IN ('credit', 'exchange')),
  replacement_product_id  INTEGER       REFERENCES products(id),
  replacement_qty         NUMERIC(10,3) CHECK (replacement_qty IS NULL OR replacement_qty > 0),
  rejection_reason        TEXT,
  reviewed_by_user_id     INTEGER       REFERENCES users(id),
  reviewed_at             TIMESTAMPTZ,
  created_at              TIMESTAMPTZ   DEFAULT NOW(),
  updated_at              TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_customer_returns_customer ON customer_returns(customer_id);
CREATE INDEX idx_customer_returns_invoice ON customer_returns(invoice_id);
CREATE INDEX idx_customer_returns_status ON customer_returns(status);
CREATE INDEX idx_customer_returns_salesperson ON customer_returns(salesperson_id);

CREATE TABLE customer_return_lines (
  id                            SERIAL PRIMARY KEY,
  return_id                     INTEGER       NOT NULL REFERENCES customer_returns(id) ON DELETE CASCADE,
  invoice_line_fifo_allocation_id INTEGER     NOT NULL REFERENCES invoice_line_fifo_allocations(id),
  qty                           NUMERIC(10,3) NOT NULL CHECK (qty > 0),
  reason                        VARCHAR(30)   NOT NULL
                                CHECK (reason IN ('expired', 'damaged', 'wrong_item', 'other')),
  notes                         TEXT,
  line_value                    NUMERIC(14,2) NOT NULL CHECK (line_value >= 0),
  created_at                    TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_crl_return ON customer_return_lines(return_id);
CREATE INDEX idx_crl_alloc ON customer_return_lines(invoice_line_fifo_allocation_id);

CREATE TABLE credit_notes (
  id                   SERIAL PRIMARY KEY,
  return_id            INTEGER       NOT NULL UNIQUE REFERENCES customer_returns(id),
  customer_id          INTEGER       NOT NULL REFERENCES customers(id),
  original_invoice_id  INTEGER       NOT NULL REFERENCES customer_invoices(id),
  document_number      VARCHAR(40)   NOT NULL UNIQUE,
  total_amount         NUMERIC(14,2) NOT NULL CHECK (total_amount >= 0),
  status               VARCHAR(20)   NOT NULL DEFAULT 'issued'
                       CHECK (status IN ('issued', 'cancelled')),
  print_count          INTEGER       NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_credit_notes_customer ON credit_notes(customer_id);

CREATE TABLE credit_note_settlements (
  id                 SERIAL PRIMARY KEY,
  credit_note_id     INTEGER       NOT NULL REFERENCES credit_notes(id) ON DELETE CASCADE,
  target_invoice_id  INTEGER       NOT NULL REFERENCES customer_invoices(id),
  amount_applied     NUMERIC(14,2) NOT NULL CHECK (amount_applied > 0),
  created_at         TIMESTAMPTZ     DEFAULT NOW()
);

CREATE INDEX idx_cns_cn ON credit_note_settlements(credit_note_id);
CREATE INDEX idx_cns_inv ON credit_note_settlements(target_invoice_id);

CREATE TABLE exchange_notes (
  id                    SERIAL PRIMARY KEY,
  return_id             INTEGER       NOT NULL UNIQUE REFERENCES customer_returns(id),
  document_number       VARCHAR(40)   NOT NULL UNIQUE,
  replacement_product_id INTEGER      NOT NULL REFERENCES products(id),
  replacement_qty       NUMERIC(10,3) NOT NULL CHECK (replacement_qty > 0),
  print_count           INTEGER       NOT NULL DEFAULT 0,
  created_at            TIMESTAMPTZ   DEFAULT NOW()
);
