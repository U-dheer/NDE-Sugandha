-- Migration 041: Add custom_message field to customer_invoices
ALTER TABLE customer_invoices
  ADD COLUMN IF NOT EXISTS custom_message TEXT;
