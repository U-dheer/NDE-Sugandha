-- Migration 023: track customer advance (overpayment) credit balance
ALTER TABLE customers
  ADD COLUMN IF NOT EXISTS advance_balance NUMERIC(14,2) NOT NULL DEFAULT 0;
