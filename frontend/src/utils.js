import { useState, useEffect, useCallback } from 'react';

/**
 * Persist form state to sessionStorage so accidental navigation never loses work.
 * Returns [state, setState, clearDraft] — call clearDraft() on successful submit.
 * `initial` must be a stable reference (module-level const).
 */
export function useFormDraft(key, initial) {
  const [state, setState] = useState(() => {
    try {
      const raw = sessionStorage.getItem('draft:' + key);
      if (raw) return JSON.parse(raw);
    } catch {}
    return initial;
  });

  useEffect(() => {
    try { sessionStorage.setItem('draft:' + key, JSON.stringify(state)); } catch {}
  }, [key, state]);

  const clearDraft = useCallback(() => {
    try { sessionStorage.removeItem('draft:' + key); } catch {}
    setState(initial);
  }, [key]); // initial is always a stable module-level const at call sites

  return [state, setState, clearDraft];
}

/** Format a quantity — whole numbers show without decimals; meaningful decimals kept (up to 6dp, trailing zeros stripped). */
export function fmtQty(v) {
  if (v == null || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  if (Number.isInteger(n)) return String(n);
  const s = n.toFixed(6).replace(/\.?0+$/, '');
  return s || String(n);
}

/** Report/print date — e.g. 11 Jun 2026 */
export function fmtReportDate(val) {
  if (val == null || val === '') return '—';
  let iso;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    iso = val.toISOString().slice(0, 10);
  } else {
    const s = String(val);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) iso = s.slice(0, 10);
    else {
      const d = new Date(s);
      if (Number.isNaN(d.getTime())) return s;
      iso = d.toISOString().slice(0, 10);
    }
  }
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

const LK = 'Asia/Colombo';

/** Date-time in Sri Lanka — e.g. 2026-06-12 14:05 (24h, matches list column style). */
export function fmtDateTimeLK(d) {
  if (d == null || d === '') return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return String(d);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: LK,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}
