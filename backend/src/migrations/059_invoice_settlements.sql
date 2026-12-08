-- Migration 055: invoice_settlements — audit trail of every payment applied to an invoice.
-- Lets "Paid Details" (Date / Document No / Amount) be traced on any invoice,
-- regardless of which flow collected the payment (rep field app, receipts-only
-- settlement, or office collect-payment).

CREATE TABLE IF NOT EXISTS invoice_settlements (
  id                SERIAL PRIMARY KEY,
  invoice_id        INTEGER       NOT NULL REFERENCES customer_invoices(id),
  amount            NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_method    VARCHAR(20)   NOT NULL CHECK (payment_method IN ('cash', 'cheque', 'return', 'credit')),
  document_no       VARCHAR(60),
  paying_invoice_id INTEGER       REFERENCES customer_invoices(id),
  receipt_id        INTEGER       REFERENCES rep_receipts(id),
  settled_date      DATE          NOT NULL DEFAULT CURRENT_DATE,
  created_by        INTEGER       REFERENCES users(id),
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoice_settlements_invoice ON invoice_settlements(invoice_id);
