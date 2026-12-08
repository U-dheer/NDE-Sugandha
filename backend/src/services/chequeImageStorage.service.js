const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const UPLOAD_ROOT = path.join(__dirname, '..', '..', 'uploads');
const CHEQUE_DIR = path.join(UPLOAD_ROOT, 'cheque-images');

function ensureChequeDir() {
  fs.mkdirSync(CHEQUE_DIR, { recursive: true });
}

/** @returns {string|null} validated relative path like cheque-images/foo.jpg */
function assertChequeImageStoredPath(relPath) {
  if (relPath == null || relPath === '') return null;
  if (typeof relPath !== 'string') return null;
  const normalized = relPath.replace(/\\/g, '/').trim();
  if (!normalized.startsWith('cheque-images/')) return null;
  const rest = normalized.slice('cheque-images/'.length);
  if (!rest || rest.includes('..') || rest.includes('/') || rest.includes('\\')) return null;
  if (!/^[a-zA-Z0-9._-]+\.(jpe?g|png|gif|webp)$/i.test(rest)) return null;
  const full = path.join(UPLOAD_ROOT, 'cheque-images', rest);
  const resolved = path.resolve(full);
  const allowedRoot = path.resolve(CHEQUE_DIR);
  if (!resolved.startsWith(allowedRoot)) return null;
  if (!fs.existsSync(resolved)) return null;
  return `cheque-images/${rest}`;
}

function randomFilename(originalname) {
  const ext = path.extname(originalname || '').toLowerCase();
  const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
  const safeExt = allowed.includes(ext) ? ext : '.jpg';
  return `${crypto.randomBytes(16).toString('hex')}${safeExt}`;
}

module.exports = {
  UPLOAD_ROOT,
  CHEQUE_DIR,
  ensureChequeDir,
  assertChequeImageStoredPath,
  randomFilename,
};
