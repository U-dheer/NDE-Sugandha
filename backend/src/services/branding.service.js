/**
 * Company branding — singleton profile, cache, document helpers.
 */

const fs = require('fs');
const path = require('path');
const pool = require('../config/db');
const {
  saveBrandingFile,
  getAbsolutePathFromStored,
  LOGO_BASENAME,
  FAVICON_BASENAME,
} = require('./brandingStorage.service');

const DEFAULT_PRIMARY = '#1e4d8c';
const DEFAULT_ACCENT = '#f59e0b';

let cachedProfile = null;
let cacheLoadedAt = 0;
const CACHE_TTL_MS = 60_000;

function escapeHtml(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatAddress(row) {
  const parts = [
    row.address_line1,
    row.address_line2,
    [row.city, row.postal_code].filter(Boolean).join(' '),
    row.province,
    row.country,
  ].filter(Boolean);
  return parts.join(', ');
}

function cacheVersion(updatedAt) {
  if (!updatedAt) return '';
  const d = updatedAt instanceof Date ? updatedAt : new Date(updatedAt);
  if (isNaN(d.getTime())) return '';
  return d.toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
}

function rowToApi(row) {
  const v = cacheVersion(row.updated_at);
  const logoUrl = row.logo_path
    ? `/api/branding/logo?v=${v}`
    : '/nde.png';
  const faviconUrl = row.favicon_path
    ? `/api/branding/favicon?v=${v}`
    : '/nde.png';

  return {
    legalName: row.legal_name,
    displayName: row.display_name,
    shortName: row.short_name,
    tagline: row.tagline || '',
    logoUrl,
    faviconUrl,
    primaryColor: row.primary_color || DEFAULT_PRIMARY,
    accentColor: row.accent_color || DEFAULT_ACCENT,
    address: {
      line1: row.address_line1,
      line2: row.address_line2 || '',
      city: row.city,
      province: row.province || '',
      postalCode: row.postal_code || '',
      country: row.country,
      formatted: formatAddress(row),
    },
    contact: {
      phonePrimary: row.phone_primary,
      phoneSecondary: row.phone_secondary || '',
      email: row.email || '',
      website: row.website || '',
    },
    taxId: row.tax_id || '',
    businessRegistration: row.business_registration || '',
    invoiceFooterText: row.invoice_footer_text || '',
    bankDetails: Array.isArray(row.bank_details) ? row.bank_details : [],
    updatedAt: row.updated_at instanceof Date
      ? row.updated_at.toISOString()
      : row.updated_at,
  };
}

async function loadProfileRow() {
  const { rows } = await pool.query('SELECT * FROM company_profile WHERE id = 1');
  if (!rows.length) {
    throw new Error('company_profile row missing — run migrations');
  }
  return rows[0];
}

function invalidateBrandingCache() {
  cachedProfile = null;
  cacheLoadedAt = 0;
}

async function getProfileRow() {
  const now = Date.now();
  if (cachedProfile && now - cacheLoadedAt < CACHE_TTL_MS) {
    return cachedProfile;
  }
  const row = await loadProfileRow();
  cachedProfile = row;
  cacheLoadedAt = now;
  return row;
}

async function getBranding() {
  const row = await getProfileRow();
  return rowToApi(row);
}

function buildContactBlockHtml(row) {
  const lines = [];
  if (row.phone_primary) lines.push(`Tel: ${escapeHtml(row.phone_primary)}`);
  if (row.phone_secondary) lines.push(`Tel: ${escapeHtml(row.phone_secondary)}`);
  if (row.email) lines.push(escapeHtml(row.email));
  if (row.website) lines.push(escapeHtml(row.website));
  return lines.map((l) => `<div>${l}</div>`).join('');
}

function buildAddressBlockHtml(row) {
  const formatted = formatAddress(row);
  return formatted ? `<div>${escapeHtml(formatted)}</div>` : '';
}

function buildBankDetailsBlockHtml(bankDetails) {
  if (!Array.isArray(bankDetails) || bankDetails.length === 0) return '';
  return bankDetails.map((b) => {
    const parts = [
      b.bank_name,
      b.branch ? `Branch: ${b.branch}` : null,
      b.account_name,
      b.account_number ? `A/C: ${b.account_number}` : null,
      b.swift ? `SWIFT: ${b.swift}` : null,
    ].filter(Boolean);
    return `<div>${parts.map((p) => escapeHtml(p)).join(' · ')}</div>`;
  }).join('');
}

async function getBrandingForDocuments() {
  const row = await getProfileRow();
  return {
    companyName: row.legal_name,
    displayName: row.display_name,
    shortName: row.short_name,
    tagline: row.tagline || '',
    contactBlock: buildContactBlockHtml(row),
    addressBlock: buildAddressBlockHtml(row),
    taxId: row.tax_id || '',
    footerText: row.invoice_footer_text || '',
    bankDetailsBlock: buildBankDetailsBlockHtml(row.bank_details),
    primaryColor: row.primary_color || DEFAULT_PRIMARY,
    accentColor: row.accent_color || DEFAULT_ACCENT,
    logoSrc: await getLogoDataUri(),
  };
}

function readFileAsDataUri(absPath) {
  if (!absPath || !fs.existsSync(absPath)) return null;
  const buf = fs.readFileSync(absPath);
  const ext = path.extname(absPath).toLowerCase();
  const mime = ext === '.png' ? 'image/png'
    : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
      : ext === '.webp' ? 'image/webp'
        : ext === '.gif' ? 'image/gif'
          : 'image/png';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

async function getLogoDataUri() {
  const row = await getProfileRow();
  if (row.logo_path) {
    const abs = getAbsolutePathFromStored(row.logo_path);
    const uri = readFileAsDataUri(abs);
    if (uri) return uri;
  }
  const candidates = [
    path.join(__dirname, '../assets/nde.png'),
    path.join(__dirname, '../../../frontend/public/nde.png'),
  ];
  for (const p of candidates) {
    const uri = readFileAsDataUri(p);
    if (uri) return uri;
  }
  const clientUrl = (process.env.CLIENT_URL || '').replace(/\/$/, '');
  return clientUrl ? `${clientUrl}/nde.png` : '';
}

function getLogoFilePath() {
  const row = cachedProfile;
  if (row?.logo_path) {
    const abs = getAbsolutePathFromStored(row.logo_path);
    if (abs && fs.existsSync(abs)) return abs;
  }
  const fallback = path.join(__dirname, '../assets/nde.png');
  if (fs.existsSync(fallback)) return fallback;
  const fe = path.join(__dirname, '../../../frontend/public/nde.png');
  if (fs.existsSync(fe)) return fe;
  return null;
}

function validateHexColor(value, fieldName) {
  if (!value || !/^#[0-9A-Fa-f]{6}$/.test(value)) {
    throw Object.assign(new Error(`${fieldName} must be a #RRGGBB hex color`), { status: 400 });
  }
}

function validateUpdatePayload(data) {
  const errors = [];
  if (data.legalName != null && (data.legalName.length < 2 || data.legalName.length > 200)) {
    errors.push('legalName must be 2–200 characters');
  }
  if (data.displayName != null && (data.displayName.length < 2 || data.displayName.length > 120)) {
    errors.push('displayName must be 2–120 characters');
  }
  if (data.shortName != null && !/^[a-zA-Z0-9 ]{2,40}$/.test(data.shortName)) {
    errors.push('shortName must be 2–40 alphanumeric characters or spaces');
  }
  if (data.primaryColor != null) {
    try { validateHexColor(data.primaryColor, 'primaryColor'); } catch (e) { errors.push(e.message); }
  }
  if (data.accentColor != null) {
    try { validateHexColor(data.accentColor, 'accentColor'); } catch (e) { errors.push(e.message); }
  }
  if (data.email != null && data.email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
    errors.push('email must be valid');
  }
  if (errors.length) {
    throw Object.assign(new Error(errors.join('; ')), { status: 400 });
  }
}

const FIELD_MAP = {
  legalName: 'legal_name',
  displayName: 'display_name',
  shortName: 'short_name',
  tagline: 'tagline',
  primaryColor: 'primary_color',
  accentColor: 'accent_color',
  addressLine1: 'address_line1',
  addressLine2: 'address_line2',
  city: 'city',
  province: 'province',
  postalCode: 'postal_code',
  country: 'country',
  phonePrimary: 'phone_primary',
  phoneSecondary: 'phone_secondary',
  email: 'email',
  website: 'website',
  taxId: 'tax_id',
  businessRegistration: 'business_registration',
  invoiceFooterText: 'invoice_footer_text',
};

async function updateBranding(data, userId) {
  validateUpdatePayload(data);
  const sets = [];
  const params = [];
  let idx = 1;

  for (const [camel, col] of Object.entries(FIELD_MAP)) {
    if (data[camel] !== undefined) {
      sets.push(`${col} = $${idx++}`);
      params.push(data[camel]);
    }
  }
  if (data.bankDetails !== undefined) {
    sets.push(`bank_details = $${idx++}::jsonb`);
    params.push(JSON.stringify(data.bankDetails));
  }
  if (sets.length === 0) {
    return getBranding();
  }

  sets.push(`updated_at = NOW()`);
  sets.push(`updated_by = $${idx++}`);
  params.push(userId);

  await pool.query(
    `UPDATE company_profile SET ${sets.join(', ')} WHERE id = 1`,
    params
  );
  invalidateBrandingCache();
  return getBranding();
}

async function saveLogo(file, userId) {
  if (!file?.buffer) {
    throw Object.assign(new Error('Logo file required'), { status: 400 });
  }
  const relPath = saveBrandingFile(LOGO_BASENAME, file);
  await pool.query(
    `UPDATE company_profile SET logo_path = $1, updated_at = NOW(), updated_by = $2 WHERE id = 1`,
    [relPath, userId]
  );
  invalidateBrandingCache();
  return getBranding();
}

async function saveFavicon(file, userId) {
  if (!file?.buffer) {
    throw Object.assign(new Error('Favicon file required'), { status: 400 });
  }
  const relPath = saveBrandingFile(FAVICON_BASENAME, file);
  await pool.query(
    `UPDATE company_profile SET favicon_path = $1, updated_at = NOW(), updated_by = $2 WHERE id = 1`,
    [relPath, userId]
  );
  invalidateBrandingCache();
  return getBranding();
}

async function getBrandingDelta(since) {
  const row = await loadProfileRow();
  const updatedAt = row.updated_at instanceof Date
    ? row.updated_at
    : new Date(row.updated_at);
  if (since && updatedAt <= since) {
    return null;
  }
  return {
    updatedAt: updatedAt.toISOString(),
    profile: rowToApi(row),
  };
}

async function buildWebManifest() {
  const profile = await getBranding();
  const v = cacheVersion(profile.updatedAt);
  const icon192 = `/api/branding/pwa-icon/192?v=${v}`;
  const icon512 = `/api/branding/pwa-icon/512?v=${v}`;
  return {
    name: profile.legalName,
    short_name: profile.shortName,
    description: profile.tagline || `${profile.shortName} — Field Sales`,
    theme_color: profile.primaryColor || DEFAULT_PRIMARY,
    background_color: '#0f172a',
    display: 'standalone',
    start_url: '/',
    scope: '/',
    icons: [
      { src: icon192, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: icon512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: icon512, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

module.exports = {
  getBranding,
  getBrandingForDocuments,
  getLogoDataUri,
  getLogoFilePath,
  updateBranding,
  saveLogo,
  saveFavicon,
  invalidateBrandingCache,
  getBrandingDelta,
  buildWebManifest,
  formatAddress,
};
