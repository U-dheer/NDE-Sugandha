-- Stock Transfer Note numbers: STN-0000001, STN-0000002, … (7-digit global sequence)

CREATE SEQUENCE IF NOT EXISTS stn_number_seq START 1 INCREMENT 1;

-- Continue after existing transfers (timestamp-based or prior sequential numbers).
-- Guard: setval() rejects 0 (sequence min is 1), so only advance when data exists.
-- Empty stock_transfers -> leave sequence at its default start (first nextval = 1).
DO $$
DECLARE
  last_val bigint;
BEGIN
  last_val := GREATEST(
    (SELECT COUNT(*)::bigint FROM stock_transfers),
    COALESCE((
      SELECT MAX(CAST(SUBSTRING(transfer_number FROM 5) AS BIGINT))
      FROM stock_transfers
      WHERE transfer_number ~ '^STN-[0-9]{7}$'
    ), 0)
  );
  IF last_val > 0 THEN
    PERFORM setval('stn_number_seq', last_val, true);
  END IF;
END $$;
