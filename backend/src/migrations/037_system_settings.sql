-- 037: Time-lock settings + per-user lock (admin can lock field reps)
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT FALSE;

INSERT INTO system_settings (key, value) VALUES
  ('time_lock_enabled', 'false'),
  ('access_start',      '08:00'),
  ('access_end',        '18:00')
ON CONFLICT (key) DO NOTHING;
