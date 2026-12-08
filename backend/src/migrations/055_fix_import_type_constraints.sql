-- Migration 055: Expand import_type CHECK constraints

ALTER TABLE import_logs
  DROP CONSTRAINT IF EXISTS import_logs_import_type_check;

ALTER TABLE import_logs
  ADD CONSTRAINT import_logs_import_type_check
  CHECK (import_type IN (
    'customers', 'products', 'stock_balances', 'historical_invoices',
    'customer_categories', 'routes', 'shops', 'vdrex_legacy'
  ));

CREATE TABLE IF NOT EXISTS import_mapping_templates (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name         VARCHAR(200)  NOT NULL,
  import_type  VARCHAR(40)   NOT NULL
               CHECK (import_type IN (
                 'customers', 'products', 'stock_balances', 'historical_invoices',
                 'customer_categories', 'routes', 'shops', 'vdrex_legacy'
               )),
  mapping_json JSONB         NOT NULL,
  created_at   TIMESTAMPTZ   DEFAULT NOW(),
  updated_at   TIMESTAMPTZ   DEFAULT NOW(),
  UNIQUE (user_id, name, import_type)
);

CREATE INDEX IF NOT EXISTS idx_import_templates_user ON import_mapping_templates(user_id);

ALTER TABLE import_mapping_templates
  DROP CONSTRAINT IF EXISTS import_mapping_templates_import_type_check;

ALTER TABLE import_mapping_templates
  ADD CONSTRAINT import_mapping_templates_import_type_check
  CHECK (import_type IN (
    'customers', 'products', 'stock_balances', 'historical_invoices',
    'customer_categories', 'routes', 'shops', 'vdrex_legacy'
  ));
