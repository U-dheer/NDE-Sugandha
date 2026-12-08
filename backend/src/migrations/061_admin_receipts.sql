-- Admin-facing receipts: cancellation (full reversal) and edit support.

-- Exact advance-balance delta this receipt applied at creation time, so cancel/edit
-- can reverse it relative to the customer's *current* balance (not a stale snapshot).
ALTER TABLE rep_receipts ADD COLUMN IF NOT EXISTS advance_delta NUMERIC(12,2) NOT NULL DEFAULT 0;

ALTER TABLE rep_receipts ADD COLUMN IF NOT EXISTS cancelled_at   TIMESTAMPTZ;
ALTER TABLE rep_receipts ADD COLUMN IF NOT EXISTS cancelled_by   INTEGER REFERENCES users(id);
ALTER TABLE rep_receipts ADD COLUMN IF NOT EXISTS cancel_reason  TEXT;

ALTER TABLE rep_receipts ADD COLUMN IF NOT EXISTS edited_at      TIMESTAMPTZ;
ALTER TABLE rep_receipts ADD COLUMN IF NOT EXISTS edited_by      INTEGER REFERENCES users(id);
ALTER TABLE rep_receipts ADD COLUMN IF NOT EXISTS edit_reason    TEXT;
ALTER TABLE rep_receipts ADD COLUMN IF NOT EXISTS edit_count     INTEGER NOT NULL DEFAULT 0;

ALTER TABLE rep_receipts ADD COLUMN IF NOT EXISTS created_by_role VARCHAR(20);

-- Link a receipt-collected cheque (post_dated_cheques.invoice_id IS NULL) back to its receipt,
-- so cancel/edit can find and cancel it.
ALTER TABLE post_dated_cheques ADD COLUMN IF NOT EXISTS receipt_id INTEGER REFERENCES rep_receipts(id);

CREATE INDEX IF NOT EXISTS idx_pdc_receipt ON post_dated_cheques(receipt_id) WHERE receipt_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_rep_receipts_cancelled ON rep_receipts(cancelled_at) WHERE cancelled_at IS NOT NULL;
