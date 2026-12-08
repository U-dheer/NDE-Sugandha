-- Migration 034: optional admin dashboard monthly sales target
INSERT INTO system_settings (key, value)
VALUES ('monthly_sales_target', '')
ON CONFLICT (key) DO NOTHING;
