-- Super admin role + singleton company_profile for white-label branding

INSERT INTO roles (name, description)
VALUES ('super_admin', 'Platform installer — company branding and instance setup')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS company_profile (
  id                    SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  legal_name            VARCHAR(200) NOT NULL,
  display_name          VARCHAR(120) NOT NULL,
  short_name            VARCHAR(40)  NOT NULL,
  tagline               VARCHAR(200),
  logo_path             VARCHAR(500),
  favicon_path          VARCHAR(500),
  primary_color         CHAR(7) NOT NULL DEFAULT '#1e4d8c',
  accent_color          CHAR(7) NOT NULL DEFAULT '#f59e0b',
  address_line1         VARCHAR(200) NOT NULL,
  address_line2         VARCHAR(200),
  city                  VARCHAR(100) NOT NULL,
  province              VARCHAR(100),
  postal_code           VARCHAR(20),
  country               VARCHAR(100) NOT NULL DEFAULT 'Sri Lanka',
  phone_primary         VARCHAR(30) NOT NULL,
  phone_secondary       VARCHAR(30),
  email                 VARCHAR(200),
  website               VARCHAR(300),
  tax_id                VARCHAR(50),
  business_registration VARCHAR(50),
  invoice_footer_text   TEXT,
  bank_details          JSONB NOT NULL DEFAULT '[]',
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by            INTEGER REFERENCES users(id)
);

INSERT INTO company_profile (
  legal_name, display_name, short_name, tagline,
  address_line1, city, country, phone_primary, email
) VALUES (
  'Niolla Distributed Engine (NDE)',
  'NDE',
  'NDE',
  'Niolla Distributed Engine',
  'Sri Lanka',
  'Colombo',
  'Sri Lanka',
  '+94',
  'info@niolla.com'
) ON CONFLICT (id) DO NOTHING;
