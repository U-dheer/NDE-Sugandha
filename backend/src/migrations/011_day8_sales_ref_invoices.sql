-- ============================================================
-- Migration 011: Day 8 — Sales references & full invoices
-- ============================================================

ALTER TABLE products ADD COLUMN IF NOT EXISTS default_selling_price NUMERIC(14,2) NOT NULL DEFAULT 0
  CHECK (default_selling_price >= 0);

CREATE TABLE invoice_number_sequences (
  year         INT PRIMARY KEY,
  last_number  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sales_references (
  id                 SERIAL PRIMARY KEY,
  shop_id            INTEGER NOT NULL REFERENCES shops(id),
  salesperson_id     INTEGER NOT NULL REFERENCES salespersons(id),
  visit_date         DATE NOT NULL,
  next_visit_date    DATE NOT NULL,
  status             VARCHAR(20) NOT NULL DEFAULT 'draft'
                     CHECK (status IN ('draft', 'submitted')),
  notes              TEXT,
  created_by         INTEGER NOT NULL REFERENCES users(id),
  created_at         TIMESTAMPTZ DEFAULT NOW(),
  updated_at         TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_sales_ref_shop ON sales_references(shop_id);
CREATE INDEX idx_sales_ref_salesperson ON sales_references(salesperson_id);
CREATE INDEX idx_sales_ref_status ON sales_references(status);

CREATE TABLE sales_reference_items (
  id                      SERIAL PRIMARY KEY,
  sales_reference_id      INTEGER NOT NULL REFERENCES sales_references(id) ON DELETE CASCADE,
  product_id              INTEGER NOT NULL REFERENCES products(id),
  quantity                NUMERIC(10,3) NOT NULL CHECK (quantity > 0),
  unit_price              NUMERIC(14,2) NOT NULL CHECK (unit_price >= 0),
  extra_discount_percent  NUMERIC(5,2) NOT NULL DEFAULT 0
                            CHECK (extra_discount_percent >= 0 AND extra_discount_percent <= 100),
  created_at              TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_sales_ref_items_ref ON sales_reference_items(sales_reference_id);

ALTER TABLE customer_invoices DROP CONSTRAINT IF EXISTS customer_invoices_status_check;

ALTER TABLE customer_invoices
  ADD COLUMN IF NOT EXISTS sales_reference_id INTEGER REFERENCES sales_references(id),
  ADD COLUMN IF NOT EXISTS shop_id INTEGER REFERENCES shops(id),
  ADD COLUMN IF NOT EXISTS payment_type VARCHAR(20),
  ADD COLUMN IF NOT EXISTS invoice_date DATE,
  ADD COLUMN IF NOT EXISTS subtotal NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS vat_amount NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS total_amount NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS amount_paid NUMERIC(14,2),
  ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(6,2),
  ADD COLUMN IF NOT EXISTS edit_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS print_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_by_user_id INTEGER REFERENCES users(id);

ALTER TABLE customer_invoices DROP CONSTRAINT IF EXISTS customer_invoices_payment_type_check;
ALTER TABLE customer_invoices ADD CONSTRAINT customer_invoices_payment_type_check
  CHECK (payment_type IS NULL OR payment_type IN ('cash', 'credit', 'partial'));

ALTER TABLE customer_invoices ADD CONSTRAINT customer_invoices_status_check
  CHECK (status IN ('open', 'paid', 'cancelled', 'partial'));

CREATE INDEX IF NOT EXISTS idx_customer_invoices_sales_ref ON customer_invoices(sales_reference_id);
CREATE INDEX IF NOT EXISTS idx_customer_invoices_shop ON customer_invoices(shop_id);

CREATE TABLE invoice_line_items (
  id                         SERIAL PRIMARY KEY,
  invoice_id                 INTEGER NOT NULL REFERENCES customer_invoices(id) ON DELETE RESTRICT,
  product_id                 INTEGER NOT NULL REFERENCES products(id),
  qty                        NUMERIC(10,3) NOT NULL CHECK (qty > 0),
  unit_price                 NUMERIC(14,2) NOT NULL,
  category_discount_percent  NUMERIC(5,2) NOT NULL DEFAULT 0,
  line_discount_percent      NUMERIC(5,2) NOT NULL DEFAULT 0,
  line_total                 NUMERIC(14,2) NOT NULL,
  unit_cost_at_sale          NUMERIC(14,2) NOT NULL DEFAULT 0,
  created_at                 TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_invoice_line_items_invoice ON invoice_line_items(invoice_id);

INSERT INTO system_settings (key, value) VALUES ('vat_rate_percent', '0')
ON CONFLICT (key) DO NOTHING;

INSERT INTO system_settings (key, value) VALUES ('rep_free_discount_enabled', 'false')
ON CONFLICT (key) DO NOTHING;

-- Backfill legacy Day 6 manual invoices (no sales_reference_id)
UPDATE customer_invoices
SET
  invoice_date = COALESCE(invoice_date, due_date, (created_at AT TIME ZONE 'UTC')::date),
  payment_type = COALESCE(payment_type, CASE WHEN status = 'paid' THEN 'cash' ELSE 'credit' END),
  vat_amount = COALESCE(vat_amount, 0),
  vat_rate = COALESCE(vat_rate, 0),
  subtotal = COALESCE(subtotal, GREATEST(balance_due, 0)),
  total_amount = COALESCE(total_amount, GREATEST(balance_due, 0)),
  amount_paid = COALESCE(amount_paid, 0)
WHERE sales_reference_id IS NULL;

UPDATE customer_invoices
SET
  amount_paid = GREATEST(total_amount - balance_due, 0),
  subtotal = CASE WHEN COALESCE(subtotal, 0) = 0 AND COALESCE(total_amount, 0) > 0 THEN total_amount - COALESCE(vat_amount, 0) ELSE subtotal END
WHERE sales_reference_id IS NULL AND status = 'open' AND balance_due >= 0 AND total_amount IS NOT NULL;

UPDATE customer_invoices
SET amount_paid = total_amount, status = 'paid'
WHERE sales_reference_id IS NULL AND status = 'paid' AND balance_due = 0 AND total_amount > 0 AND COALESCE(amount_paid, 0) = 0;

UPDATE customer_invoices
SET status = 'partial'
WHERE sales_reference_id IS NULL
  AND status = 'open'
  AND balance_due > 0
  AND COALESCE(amount_paid, 0) > 0
  AND balance_due < COALESCE(total_amount, balance_due);
