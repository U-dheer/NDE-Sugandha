/** Sri Lanka (Asia/Colombo, UTC+5:30) date/time helpers for finance & reports */

const LK_TZ = 'Asia/Colombo';

function lkTodayIso() {
  return new Date().toLocaleDateString('en-CA', { timeZone: LK_TZ });
}

function lkMonthStartIso(dateIso) {
  const d = dateIso || lkTodayIso();
  return `${String(d).slice(0, 7)}-01`;
}

/** Format timestamptz for export — date in LK */
function fmtLkDate(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleDateString('en-CA', { timeZone: LK_TZ });
}

/** Format timestamptz for export — date + time in LK */
function fmtLkDateTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: LK_TZ,
  });
}

/** SQL: compare timestamptz column to a calendar date in LK */
const LK_TS_DATE = (col) => `((${col}) AT TIME ZONE '${LK_TZ}')::date`;

module.exports = {
  LK_TZ,
  lkTodayIso,
  lkMonthStartIso,
  fmtLkDate,
  fmtLkDateTime,
  LK_TS_DATE,
};
