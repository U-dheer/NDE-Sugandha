const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const pool = require('../config/db');
const { getAbsolutePathFromStored, assertBrandingStoredPath } = require('./brandingStorage.service');

const ALLOWED_SIZES = new Set([192, 512]);
const PWA_BG = { r: 15, g: 23, b: 42, alpha: 1 };

async function resolveLogoSource() {
  const { rows } = await pool.query(
    'SELECT logo_path, updated_at FROM company_profile WHERE id = 1'
  );
  if (!rows.length) return null;

  const relPath = rows[0].logo_path;
  if (relPath) {
    const safe = assertBrandingStoredPath(relPath);
    const abs = safe ? getAbsolutePathFromStored(safe) : null;
    if (abs && fs.existsSync(abs)) {
      return { input: abs, updatedAt: rows[0].updated_at };
    }
  }

  const fallback = [
    path.join(__dirname, '../assets/nde.png'),
    path.join(__dirname, '../../../frontend/public/nde.png'),
  ].find((p) => fs.existsSync(p));

  if (!fallback) return null;
  return { input: fallback, updatedAt: rows[0].updated_at };
}

/** Square PNG at exact PWA size (192 or 512) from company logo. */
async function generatePwaIconPng(size) {
  if (!ALLOWED_SIZES.has(size)) {
    throw Object.assign(new Error('Invalid PWA icon size'), { status: 400 });
  }

  const source = await resolveLogoSource();
  if (!source) return null;

  return sharp(source.input)
    .resize(size, size, { fit: 'contain', background: PWA_BG })
    .png()
    .toBuffer();
}

module.exports = {
  ALLOWED_SIZES,
  generatePwaIconPng,
};
