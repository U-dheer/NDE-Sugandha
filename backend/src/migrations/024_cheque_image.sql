-- Cheque photo for rep invoice flow (stored file path relative to uploads/)

ALTER TABLE post_dated_cheques
  ADD COLUMN IF NOT EXISTS cheque_image_path VARCHAR(512);

COMMENT ON COLUMN post_dated_cheques.cheque_image_path IS 'Relative path under uploads/, e.g. cheque-images/uuid.jpg';
