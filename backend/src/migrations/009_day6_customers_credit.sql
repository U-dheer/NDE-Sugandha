-- ============================================================
-- Migration 009: Day 6 — Customer Management & Credit Control
-- ============================================================

CREATE TABLE customer_categories (
  id                       SERIAL PRIMARY KEY,
  name                     VARCHAR(100) NOT NULL UNIQUE,
  default_discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0
                            CHECK (default_discount_percent >= 0 AND default_discount_percent <= 100),
  is_active                BOOLEAN DEFAULT TRUE,
  created_at               TIMESTAMPTZ DEFAULT NOW(),
  updated_at               TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_customer_categories_active ON customer_categories(is_active);

CREATE TABLE customers (
  id           SERIAL PRIMARY KEY,
  name         VARCHAR(255) NOT NULL,
  address      TEXT,
  phone        VARCHAR(50),
  category_id  INTEGER NOT NULL REFERENCES customer_categories(id),
  credit_limit NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  is_active    BOOLEAN DEFAULT TRUE,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_customers_category_id ON customers(category_id);
CREATE INDEX idx_customers_name ON customers(name);
CREATE INDEX idx_customers_active ON customers(is_active);

-- Minimal AR ledger for outstanding / overdue (Day 8 extends)
CREATE TABLE customer_invoices (
  id             SERIAL PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  invoice_number VARCHAR(50) NOT NULL,
  balance_due    NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (balance_due >= 0),
  due_date       DATE NOT NULL,
  status         VARCHAR(20) NOT NULL DEFAULT 'open'
                 CHECK (status IN ('open', 'paid', 'cancelled')),
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (invoice_number)
);

CREATE INDEX idx_customer_invoices_customer ON customer_invoices(customer_id);
CREATE INDEX idx_customer_invoices_status ON customer_invoices(customer_id, status);
CREATE INDEX idx_customer_invoices_due ON customer_invoices(due_date);

CREATE TABLE system_settings (
  key        VARCHAR(100) PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

INSERT INTO system_settings (key, value) VALUES ('invoice_overdue_grace_days', '0')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE post_dated_cheques (
  id             SERIAL PRIMARY KEY,
  customer_id    INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  cheque_number  VARCHAR(80) NOT NULL,
  bank           VARCHAR(255) NOT NULL,
  face_amount    NUMERIC(14,2) NOT NULL CHECK (face_amount > 0),
  cheque_date    DATE NOT NULL,
  status         VARCHAR(20) NOT NULL DEFAULT 'pending'
                 CHECK (status IN ('pending', 'cleared', 'bounced', 'cancelled')),
  created_by     INTEGER REFERENCES users(id),
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_pdc_customer ON post_dated_cheques(customer_id);
CREATE INDEX idx_pdc_customer_status ON post_dated_cheques(customer_id, status);

CREATE TABLE credit_overrides (
  id          SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  admin_user_id INTEGER NOT NULL REFERENCES users(id),
  reason      TEXT NOT NULL,
  valid_on    DATE NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (customer_id, valid_on)
);

CREATE INDEX idx_credit_overrides_customer ON credit_overrides(customer_id);
CREATE INDEX idx_credit_overrides_valid ON credit_overrides(valid_on);

CREATE TABLE activity_log (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id),
  action      VARCHAR(100) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id   INTEGER,
  details     JSONB,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_activity_log_entity ON activity_log(entity_type, entity_id);
CREATE INDEX idx_activity_log_created ON activity_log(created_at DESC);
