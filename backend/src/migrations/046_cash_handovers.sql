-- Migration 046: Rep Cash & Cheque Handover

CREATE TABLE rep_cash_handovers (
  id                        SERIAL PRIMARY KEY,
  salesperson_id            INTEGER NOT NULL REFERENCES salespersons(id),
  handover_date             DATE    NOT NULL,

  invoice_cash_system       NUMERIC(14,2) NOT NULL DEFAULT 0,
  receipt_cash_system       NUMERIC(14,2) NOT NULL DEFAULT 0,
  invoice_cheque_system     NUMERIC(14,2) NOT NULL DEFAULT 0,
  receipt_cheque_system     NUMERIC(14,2) NOT NULL DEFAULT 0,

  invoice_cash_actual       NUMERIC(14,2) NOT NULL DEFAULT 0,
  receipt_cash_actual       NUMERIC(14,2) NOT NULL DEFAULT 0,

  total_cash_system         NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_cash_actual         NUMERIC(14,2) NOT NULL DEFAULT 0,
  total_cheque_system       NUMERIC(14,2) NOT NULL DEFAULT 0,
  variance                  NUMERIC(14,2) NOT NULL DEFAULT 0,

  status                    VARCHAR(20)   NOT NULL DEFAULT 'open',
  is_manual                 BOOLEAN       NOT NULL DEFAULT FALSE,

  rep_message               TEXT,
  rejection_reason          TEXT,

  temp_adj_amount           NUMERIC(14,2),
  temp_adj_notes            TEXT,
  temp_adj_by               INTEGER REFERENCES users(id),
  temp_adj_at               TIMESTAMPTZ,

  submitted_by              INTEGER REFERENCES users(id),
  submitted_at              TIMESTAMPTZ,
  reviewed_by               INTEGER REFERENCES users(id),
  reviewed_at               TIMESTAMPTZ,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE(salesperson_id, handover_date)
);

CREATE TABLE handover_cheques (
  id           SERIAL  PRIMARY KEY,
  handover_id  INTEGER NOT NULL REFERENCES rep_cash_handovers(id) ON DELETE CASCADE,
  cheque_id    INTEGER NOT NULL REFERENCES post_dated_cheques(id),
  included     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(handover_id, cheque_id)
);

CREATE INDEX idx_handovers_sp_date  ON rep_cash_handovers(salesperson_id, handover_date DESC);
CREATE INDEX idx_handovers_status   ON rep_cash_handovers(status);
CREATE INDEX idx_handover_cheques_h ON handover_cheques(handover_id);
