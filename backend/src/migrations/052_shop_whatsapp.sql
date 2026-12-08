-- Migration 052: WhatsApp number on shops
ALTER TABLE shops ADD COLUMN IF NOT EXISTS whatsapp_number VARCHAR(30);
