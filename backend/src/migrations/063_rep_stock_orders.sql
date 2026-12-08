-- 063_rep_stock_orders.sql
-- Reps request products from the marketing store at end of day for next-day loading.

CREATE TABLE IF NOT EXISTS rep_stock_orders (
  id            SERIAL PRIMARY KEY,
  rep_user_id   INTEGER NOT NULL REFERENCES users(id),
  request_date  DATE    NOT NULL,
  delivery_date DATE,
  notes         TEXT,
  status        VARCHAR(20) NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'acknowledged', 'loaded')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rep_stock_order_items (
  id         SERIAL PRIMARY KEY,
  order_id   INTEGER NOT NULL REFERENCES rep_stock_orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity   NUMERIC(10,2) NOT NULL CHECK (quantity > 0)
);

CREATE INDEX IF NOT EXISTS rep_stock_orders_rep_date
  ON rep_stock_orders (rep_user_id, request_date);
