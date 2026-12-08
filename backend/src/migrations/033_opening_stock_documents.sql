-- Opening stock as draft documents with approval before batches are created.

CREATE TABLE opening_stock_documents (
  id              SERIAL PRIMARY KEY,
  status          VARCHAR(32) NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft', 'pending_approval', 'approved', 'cancelled')),
  store_type      VARCHAR(32) NOT NULL
                    CHECK (store_type IN ('raw_material', 'finished_goods')),
  notes           TEXT,
  job_no          VARCHAR(255),
  created_by      INTEGER NOT NULL REFERENCES users(id),
  submitted_at    TIMESTAMPTZ,
  approved_at     TIMESTAMPTZ,
  approved_by     INTEGER REFERENCES users(id),
  cancelled_at    TIMESTAMPTZ,
  cancelled_by    INTEGER REFERENCES users(id),
  cancel_reason   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE opening_stock_document_items (
  id           SERIAL PRIMARY KEY,
  document_id  INTEGER NOT NULL REFERENCES opening_stock_documents(id) ON DELETE CASCADE,
  product_id   INTEGER NOT NULL REFERENCES products(id),
  batch_no     VARCHAR(255),
  qty_available NUMERIC(18, 4) NOT NULL CHECK (qty_available > 0),
  cost_price   NUMERIC(18, 4) NOT NULL CHECK (cost_price >= 0),
  expiry_date  DATE,
  line_order   SMALLINT NOT NULL DEFAULT 0
);

CREATE INDEX idx_opening_stock_documents_status ON opening_stock_documents(status);
CREATE INDEX idx_opening_stock_documents_created ON opening_stock_documents(created_at DESC);
CREATE INDEX idx_opening_stock_document_items_doc ON opening_stock_document_items(document_id);
