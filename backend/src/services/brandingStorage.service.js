const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { UPLOAD_ROOT } = require('./chequeImageStorage.service');

const BRANDING_DIR = path.join(UPLOAD_ROOT, 'branding');
const LOGO_BASENAME = 'logo';
const FAVICON_BASENAME = 'favicon';

function ensureBrandingDir() {
  fs.mkdirSync(BRANDING_DIR, { recursive: true });
}

function brandingFilePath(basename, ext) {
  return path.join(BRANDING_DIR, `${basename}${ext}`);
}

function assertBrandingStoredPath(relPath) {
  if (relPath == null || relPath === '') return null;
  if (typeof relPath !== 'string') return null;
  const normalized = relPath.replace(/\\/g, '/').trim();
  if (!normalized.startsWith('branding/')) return null;
  const rest = normalized.slice('branding/'.length);
  if (!rest || rest.includes('..') || rest.includes('/') || rest.includes('\\')) return null;
  if (!/^(logo|favicon)\.(jpe?g|png|gif|webp|ico)$/i.test(rest)) return null;
  const full = path.join(UPLOAD_ROOT, 'branding', rest);
  const resolved = path.resolve(full);
  const allowedRoot = path.resolve(BRANDING_DIR);
  if (!resolved.startsWith(allowedRoot)) return null;
  if (!fs.existsSync(resolved)) return null;
  return `branding/${rest}`;
}

function extFromMimetype(mimetype) {
  const map = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/x-icon': '.ico',
    'image/vnd.microsoft.icon': '.ico',
  };
  return map[mimetype] || '.png';
}

function removeExistingBrandingFiles(basename) {
  const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.ico'];
  for (const ext of allowed) {
    const p = brandingFilePath(basename, ext);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  }
}

function saveBrandingFile(basename, file) {
  ensureBrandingDir();
  const ext = extFromMimetype(file.mimetype);
  removeExistingBrandingFiles(basename);
  const dest = brandingFilePath(basename, ext);
  fs.writeFileSync(dest, file.buffer);
  return `branding/${basename}${ext}`;
}

function getAbsolutePathFromStored(relPath) {
  const safe = assertBrandingStoredPath(relPath);
  if (!safe) return null;
  return path.join(UPLOAD_ROOT, safe);
}

module.exports = {
  BRANDING_DIR,
  LOGO_BASENAME,
  FAVICON_BASENAME,
  ensureBrandingDir,
  assertBrandingStoredPath,
  saveBrandingFile,
  getAbsolutePathFromStored,
};
