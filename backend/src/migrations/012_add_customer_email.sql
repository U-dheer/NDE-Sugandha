-- Add email address to customers (needed for invoice email delivery)
ALTER TABLE customers ADD COLUMN IF NOT EXISTS email VARCHAR(255);
CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email) WHERE email IS NOT NULL;
