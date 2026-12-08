-- ============================================================
-- Migration 062: Purchase Order sequential number (PO-YYYY-NNN)
-- Replaces timestamp-based PO numbers with year-scoped sequence.
-- ============================================================

CREATE TABLE IF NOT EXISTS po_number_sequences (
  year        INTEGER PRIMARY KEY,
  last_number INTEGER NOT NULL DEFAULT 0
);
