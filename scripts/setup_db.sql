-- ============================================================
-- Niolla Distributed Engine (NDE) — Database Setup
-- Run this once in pgAdmin (Query Tool) connected as postgres
-- or via:  psql -U postgres -f scripts/setup_db.sql
-- ============================================================

-- 1. Create the application user
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'NDE_USER') THEN
    CREATE USER NDE_USER WITH PASSWORD 'MyStr0ngP@ssword';
  ELSE
    ALTER USER NDE_USER WITH PASSWORD 'MyStr0ngP@ssword';
  END IF;
END
$$;

-- 2. Create the database (must be run outside a transaction block)
-- If the database already exists this will error — that's fine, just skip it.
CREATE DATABASE NDE_DB OWNER NDE_USER;

-- 3. Grant all privileges on the database
GRANT ALL PRIVILEGES ON DATABASE NDE_DB TO NDE_USER;
