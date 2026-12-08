-- Migration 045: Rep number (similar to shop_number)

CREATE SEQUENCE IF NOT EXISTS rep_number_seq START 200001 INCREMENT 1;

ALTER TABLE salespersons ADD COLUMN IF NOT EXISTS rep_number CHAR(6);

UPDATE salespersons
SET rep_number = LPAD(nextval('rep_number_seq')::text, 6, '0')
WHERE rep_number IS NULL;

ALTER TABLE salespersons ALTER COLUMN rep_number SET NOT NULL;
ALTER TABLE salespersons ADD CONSTRAINT salespersons_rep_number_unique UNIQUE (rep_number);

CREATE OR REPLACE FUNCTION assign_rep_number()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.rep_number IS NULL OR NEW.rep_number = '' THEN
    NEW.rep_number := LPAD(nextval('rep_number_seq')::text, 6, '0');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_rep_number ON salespersons;
CREATE TRIGGER trg_assign_rep_number
  BEFORE INSERT ON salespersons
  FOR EACH ROW EXECUTE FUNCTION assign_rep_number();
