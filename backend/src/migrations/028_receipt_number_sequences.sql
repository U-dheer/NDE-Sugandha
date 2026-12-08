-- Serial numbers for printed receipts (collect payment + shop receipts settlement)

CREATE TABLE IF NOT EXISTS receipt_number_sequences (
  year         INT PRIMARY KEY,
  last_number  INTEGER NOT NULL DEFAULT 0
);
