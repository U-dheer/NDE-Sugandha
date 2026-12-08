-- Migration 044: Add custom_bill_number to customer_invoices
ALTER TABLE customer_invoices
  ADD COLUMN IF NOT EXISTS custom_bill_number VARCHAR(100) DEFAULT NULL;
