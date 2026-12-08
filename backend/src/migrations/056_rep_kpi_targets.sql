-- Admin-configured KPI targets per salesperson (daily / weekly / monthly)

CREATE TABLE IF NOT EXISTS rep_kpi_targets (
  id              SERIAL PRIMARY KEY,
  salesperson_id  INTEGER NOT NULL REFERENCES salespersons(id) ON DELETE CASCADE,
  period          VARCHAR(10) NOT NULL CHECK (period IN ('daily', 'weekly', 'monthly')),
  kpi_key         VARCHAR(50) NOT NULL,
  target_value    NUMERIC(14, 4) NOT NULL DEFAULT 0,
  updated_by      INTEGER REFERENCES users(id),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (salesperson_id, period, kpi_key)
);

CREATE INDEX IF NOT EXISTS idx_rep_kpi_targets_sp ON rep_kpi_targets(salesperson_id);
