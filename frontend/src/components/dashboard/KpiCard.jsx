import { useEffect, useRef } from 'react';
import Sparkline from './Sparkline';
import { fmtDelta } from './dashboardUtils';

function parseNumeric(val) {
  if (val == null) return null;
  const s = String(val);
  if (s === '—') return null;
  // Extract leading prefix (e.g. "Rs "), numeric part, and trailing suffix
  const m = s.match(/^([^0-9]*)([0-9][0-9,.]*)(.*)$/);
  if (!m) return null;
  const num = parseFloat(m[2].replace(/,/g, ''));
  if (isNaN(num)) return null;
  return { prefix: m[1], num, suffix: m[3], hasDecimal: m[2].includes('.') };
}

function formatNum(n, parsed) {
  if (parsed.hasDecimal) {
    return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return Math.round(n).toLocaleString();
}

function CountUp({ value, duration = 1100 }) {
  const ref = useRef(null);
  const prevRef = useRef(null);

  useEffect(() => {
    const parsed = parseNumeric(value);
    if (!parsed || !ref.current) {
      if (ref.current) ref.current.textContent = value;
      return;
    }

    // Skip animation on tiny changes
    const prev = prevRef.current ?? 0;
    prevRef.current = parsed.num;

    let start = null;
    let raf;
    const from = prev;
    const to   = parsed.num;
    const diff = to - from;

    const easeOut = t => 1 - Math.pow(1 - t, 3);

    const animate = ts => {
      if (!start) start = ts;
      const t  = Math.min((ts - start) / duration, 1);
      const cur = from + diff * easeOut(t);
      if (ref.current) {
        ref.current.textContent = parsed.prefix + formatNum(cur, parsed) + parsed.suffix;
      }
      if (t < 1) raf = requestAnimationFrame(animate);
    };

    raf = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return <span ref={ref}>{value}</span>;
}

export default function KpiCard({ label, value, hint, delta, deltaLabel, trend = [], palette, icon, style }) {
  const deltaStr = fmtDelta(delta);
  const deltaUp  = delta != null && Number(delta) >= 0;

  return (
    <article className="db2-kpi-card" style={style}>
      <div className="db2-kpi-top-bar" />
      <div className="db2-kpi-glow-orb" />
      {icon && <div className="db2-kpi-icon">{icon}</div>}
      <div className="db2-kpi-content">
        <div className="db2-kpi-label">{label}</div>
        <div className="db2-kpi-value">
          <CountUp value={value} />
        </div>
        <div className="db2-kpi-footer">
          {deltaStr != null && (
            <span className={`db2-kpi-delta${deltaUp ? ' db2-kpi-delta--up' : ' db2-kpi-delta--down'}`}>
              {deltaUp ? '▲' : '▼'} {deltaStr}
              {deltaLabel && <span className="db2-kpi-delta-label"> {deltaLabel}</span>}
            </span>
          )}
          <Sparkline data={trend} color={palette?.stroke || 'var(--nde-cyan, #00d4ff)'} />
        </div>
        {hint && <div className="db2-kpi-hint">{hint}</div>}
      </div>
    </article>
  );
}
