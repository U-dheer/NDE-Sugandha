const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const SEARCH_PATHS = [
  path.join(ROOT, 'frontend', 'src'),
  path.join(ROOT, 'backend', 'src'),
  path.join(ROOT, 'frontend', 'index.html'),
];

const IGNORE_DIR_PARTS = [
  path.join('frontend', 'public'),
  path.join('docs'),
  path.join('backups'),
  'node_modules',
];

const ALLOWED_PATH_PARTS = [
  path.join('frontend', 'src', 'components', 'dashboard'),
  path.join('frontend', 'src', 'pages', 'AdminDashboard.jsx'),
];

const BRAND_REGEX = /\b(NDE|Niolla Distributed Engine)\b/g;

function isIgnored(filePath) {
  return IGNORE_DIR_PARTS.some((p) => filePath.includes(p));
}

function isAllowed(filePath) {
  return ALLOWED_PATH_PARTS.some((p) => filePath.includes(p));
}

function walkDir(dir, fileList = []) {
  if (!fs.existsSync(dir)) return fileList;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (isIgnored(full)) continue;
    if (e.isDirectory()) {
      walkDir(full, fileList);
    } else {
      fileList.push(full);
    }
  }
  return fileList;
}

function checkFile(file) {
  const ext = path.extname(file).toLowerCase();
  if (!['.js', '.jsx', '.ts', '.tsx', '.html', '.md'].includes(ext)) return [];
  if (isAllowed(file)) return [];
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split(/\r?\n/);
  const issues = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.includes('nde.png')) continue; // allow asset fallback references
    const m = line.match(BRAND_REGEX);
    if (m) {
      issues.push({ file, line: i + 1, text: line.trim() });
    }
  }
  return issues;
}

function main() {
  const allFiles = [];
  for (const p of SEARCH_PATHS) {
    const stat = fs.existsSync(p) && fs.statSync(p);
    if (!stat) continue;
    if (stat.isFile()) {
      allFiles.push(p);
    } else {
      walkDir(p, allFiles);
    }
  }

  const issues = [];
  for (const f of allFiles) {
    const rel = path.relative(ROOT, f);
    if (isIgnored(rel)) continue;
    const found = checkFile(f);
    for (const it of found) issues.push({ ...it, file: path.relative(ROOT, it.file) });
  }

  if (issues.length === 0) {
    console.log('No unintended NDE occurrences found.');
    process.exit(0);
  }

  console.error('Unintended NDE occurrences found:');
  for (const it of issues) {
    console.error(`- ${it.file}:${it.line}: ${it.text}`);
  }
  process.exit(1);
}

if (require.main === module) main();
