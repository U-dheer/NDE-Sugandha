-- ============================================================
-- Migration 021: Rep field invoice flow
-- 1. case_size on products  (cs × case_size + pcs = total qty)
-- 2. invoice_id on post_dated_cheques  (links cheque → invoice)
-- ============================================================

ALTER TABLE products
  ADD COLUMN IF NOT EXISTS case_size INTEGER NOT NULL DEFAULT 1
  CHECK (case_size >= 1);

ALTER TABLE post_dated_cheques
  ADD COLUMN IF NOT EXISTS invoice_id INTEGER REFERENCES customer_invoices(id);

CREATE INDEX IF NOT EXISTS idx_pdc_invoice
  ON post_dated_cheques(invoice_id)
  WHERE invoice_id IS NOT NULL;
