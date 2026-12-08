-- ============================================================
-- Migration 063: Geofence + arrival verification for shop visits
-- ============================================================

ALTER TABLE shops
  ADD COLUMN IF NOT EXISTS geofence_radius_m INT NOT NULL DEFAULT 50;

ALTER TABLE shop_visits
  ADD COLUMN IF NOT EXISTS within_geofence    BOOLEAN,
  ADD COLUMN IF NOT EXISTS arrived_at         TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS geofence_radius_m  INT;
