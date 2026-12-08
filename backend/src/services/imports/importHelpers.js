/**
 * Shared helpers for Excel JSON imports (Day 11).
 * Rows arrive with Excel column keys; mapping maps Excel header -> system field key.
 */

function trimStr(v) {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function mapRow(rawRow, mapping) {
  const out = {};
  if (!rawRow || typeof rawRow !== 'object') return out;
  for (const [excelCol, systemKey] of Object.entries(mapping || {})) {
    if (rawRow[excelCol] !== undefined && rawRow[excelCol] !== null && trimStr(rawRow[excelCol]) !== '') {
      out[systemKey] = rawRow[excelCol];
    }
  }
  return out;
}

function parseNum(v, def = null) {
  if (v === null || v === undefined || v === '') return def;
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : def;
}

function parseIntSafe(v, def = null) {
  const n = parseNum(v, null);
  if (n === null) return def;
  const i = Math.floor(n);
  return Number.isFinite(i) ? i : def;
}

function parseBool(v, def = false) {
  if (v === null || v === undefined || v === '') return def;
  const s = String(v).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y'].includes(s)) return true;
  if (['0', 'false', 'no', 'n'].includes(s)) return false;
  return def;
}

function excelSerialToISO(serial) {
  // Excel serial dates: days since 1900-01-00 (with leap-year bug for 1900)
  const n = typeof serial === 'number' ? serial : parseFloat(serial);
  if (!Number.isFinite(n) || n < 1) return null;
  // Adjust for Excel's incorrect 1900 leap year
  const adjusted = n > 59 ? n - 1 : n;
  const ms = (adjusted - 25569) * 86400 * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const da = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

function parseDate(v) {
  if (v === null || v === undefined || v === '') return null;
  // Excel serial number (number >= 1 and < 200000)
  if (typeof v === 'number' && v >= 1 && v < 200000 && Number.isFinite(v)) {
    return excelSerialToISO(v);
  }
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    const y = v.getFullYear();
    const m = String(v.getMonth() + 1).padStart(2, '0');
    const d = String(v.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(v).trim();
  // Pure integer string that looks like a serial
  if (/^\d{5}$/.test(s)) {
    const iso = excelSerialToISO(parseInt(s, 10));
    if (iso) return iso;
  }
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d2 = new Date(s);
  if (!Number.isNaN(d2.getTime())) {
    const y = d2.getFullYear();
    const mo = String(d2.getMonth() + 1).padStart(2, '0');
    const da = String(d2.getDate()).padStart(2, '0');
    return `${y}-${mo}-${da}`;
  }
  return null;
}

module.exports.excelSerialToISO = excelSerialToISO;

const STORE_TYPES = new Set(['raw_material', 'finished_goods', 'marketing']);

function parseStoreType(v) {
  const s = trimStr(v).toLowerCase().replace(/\s+/g, '_');
  if (STORE_TYPES.has(s)) return s;
  if (s === 'raw' || s === 'rm') return 'raw_material';
  if (s === 'fg' || s === 'finished') return 'finished_goods';
  if (s === 'mkt' || s === 'marketing') return 'marketing';
  return null;
}

function csvEscape(cell) {
  const s = cell == null ? '' : String(cell);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsvRow(cols) {
  return cols.map(csvEscape).join(',');
}

module.exports = {
  trimStr,
  mapRow,
  parseNum,
  parseIntSafe,
  parseBool,
  parseDate,
  parseStoreType,
  toCsvRow,
  STORE_TYPES,
};
