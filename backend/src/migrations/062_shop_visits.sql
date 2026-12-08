-- ============================================================
-- Migration 062: Shop Visit GPS Check-in / Check-out
-- Geo-tagged visit logs for rep accountability.
-- ============================================================

CREATE TABLE IF NOT EXISTS shop_visits (
  id                 SERIAL PRIMARY KEY,
  shop_id            INT          NOT NULL REFERENCES shops(id)        ON DELETE CASCADE,
  salesperson_id     INT          NOT NULL REFERENCES salespersons(id) ON DELETE CASCADE,
  check_in_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  check_in_lat       NUMERIC(10,7),
  check_in_lng       NUMERIC(10,7),
  check_in_accuracy  NUMERIC(7,2),
  check_out_at       TIMESTAMPTZ,
  check_out_lat      NUMERIC(10,7),
  check_out_lng      NUMERIC(10,7),
  check_out_accuracy NUMERIC(7,2),
  duration_minutes   INT,
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shop_visits_shop        ON shop_visits(shop_id);
CREATE INDEX IF NOT EXISTS idx_shop_visits_salesperson ON shop_visits(salesperson_id);
CREATE INDEX IF NOT EXISTS idx_shop_visits_check_in    ON shop_visits(check_in_at);
