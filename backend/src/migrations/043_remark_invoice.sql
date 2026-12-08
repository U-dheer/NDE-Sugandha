-- Manual / historical invoices entered by admin (shown as "Remark" in UI)
ALTER TABLE customer_invoices
  ADD COLUMN IF NOT EXISTS is_remark_invoice BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_customer_invoices_remark
  ON customer_invoices(is_remark_invoice)
  WHERE is_remark_invoice = TRUE;
