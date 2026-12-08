-- Migration 050: Add 6-digit shop number to shops

CREATE SEQUENCE IF NOT EXISTS shop_number_seq START 100001 INCREMENT 1;

ALTER TABLE shops ADD COLUMN IF NOT EXISTS shop_number CHAR(6);

UPDATE shops
SET shop_number = LPAD(nextval('shop_number_seq')::text, 6, '0')
WHERE shop_number IS NULL;

ALTER TABLE shops ALTER COLUMN shop_number SET NOT NULL;
ALTER TABLE shops ADD CONSTRAINT shops_shop_number_unique UNIQUE (shop_number);

CREATE OR REPLACE FUNCTION assign_shop_number()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.shop_number IS NULL OR NEW.shop_number = '' THEN
    NEW.shop_number := LPAD(nextval('shop_number_seq')::text, 6, '0');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_assign_shop_number ON shops;
CREATE TRIGGER trg_assign_shop_number
  BEFORE INSERT ON shops
  FOR EACH ROW EXECUTE FUNCTION assign_shop_number();
