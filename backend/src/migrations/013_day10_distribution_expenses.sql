-- ============================================================
-- Migration 013: Day 10 — Distribution expenses + report settings
-- ============================================================

CREATE TABLE distribution_expenses (
  id                    SERIAL PRIMARY KEY,
  salesperson_id      INTEGER       NOT NULL REFERENCES salespersons(id),
  route_id              INTEGER       NOT NULL REFERENCES sales_routes(id),
  expense_date          DATE          NOT NULL,
  expense_type          VARCHAR(40)   NOT NULL
                          CHECK (expense_type IN ('fuel', 'parking', 'vehicle_maintenance', 'other')),
  amount                NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  notes                 TEXT,
  status                VARCHAR(20)   NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('draft', 'pending', 'approved', 'rejected')),
  rejection_reason      TEXT,
  created_by_user_id    INTEGER       NOT NULL REFERENCES users(id),
  reviewed_by_user_id   INTEGER       REFERENCES users(id),
  reviewed_at           TIMESTAMPTZ,
  created_at            TIMESTAMPTZ   DEFAULT NOW(),
  updated_at            TIMESTAMPTZ   DEFAULT NOW()
);

CREATE INDEX idx_dist_exp_salesperson ON distribution_expenses(salesperson_id);
CREATE INDEX idx_dist_exp_route ON distribution_expenses(route_id);
CREATE INDEX idx_dist_exp_date ON distribution_expenses(expense_date);
CREATE INDEX idx_dist_exp_status ON distribution_expenses(status);

INSERT INTO system_settings (key, value) VALUES ('production_yield_alert_threshold_percent', '85')
ON CONFLICT (key) DO NOTHING;
