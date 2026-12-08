import { useEffect, useRef } from 'react';
import { fmtMoney } from './dashboardUtils';

function AnimatedDonut({ pct }) {
  const circleRef = useRef(null);

  const R    = 54;
  const CIRC = 2 * Math.PI * R;
  const targetDash = (pct / 100) * CIRC;
  const color = pct >= 100 ? '#3dffa0' : '#ff8c00';

  useEffect(() => {
    const el = circleRef.current;
    if (!el) return;
    el.style.strokeDashoffset = CIRC;
    const t = setTimeout(() => {
      el.style.transition = 'stroke-dashoffset 1.2s cubic-bezier(0.16,1,0.3,1)';
      el.style.strokeDashoffset = CIRC - targetDash;
    }, 120);
    return () => clearTimeout(t);
  }, [pct, CIRC, targetDash]);

  return (
    <div className="db2-donut-wrap">
      <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden>
        {/* Outer glow ring */}
        <circle cx="75" cy="75" r={R + 8} fill="none"
          stroke={`${color}10`} strokeWidth="18" />
        {/* Track */}
        <circle cx="75" cy="75" r={R} fill="none"
          stroke="rgba(255,140,0,0.09)" strokeWidth="11" />
        {/* Filled arc */}
        <circle
          ref={circleRef}
          cx="75" cy="75" r={R}
          fill="none"
          stroke={color}
          strokeWidth="11"
          strokeDasharray={CIRC}
          strokeDashoffset={CIRC}
          strokeLinecap="round"
          transform="rotate(-90 75 75)"
          style={{ filter: `drop-shadow(0 0 8px ${color}80)` }}
        />
        {/* Center dot pulse */}
        <circle cx="75" cy="75" r="6" fill={`${color}30`} />
        <circle cx="75" cy="75" r="3" fill={color} style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
      </svg>

      <div className="db2-donut-center">
        <div className="db2-donut-pct" style={{ color, textShadow: `0 0 20px ${color}60` }}>
          {pct}%
        </div>
        <div className="db2-donut-sub">of target</div>
      </div>
    </div>
  );
}

export default function TargetPanel({ summary }) {
  const achievement  = summary?.sales_mtd  != null ? Number(summary.sales_mtd)  : 0;
  const targetValue  = summary?.sales_target ?? 100000;
  const targetPercent = Math.max(0, Math.min(100, Math.round((achievement / targetValue) * 100)));
  const configured   = summary?.sales_target_configured;

  const color = targetPercent >= 100 ? '#3dffa0' : '#ff8c00';

  return (
    <div className="db2-panel db2-target-panel">
      <div className="db2-panel-head" style={{ marginBottom: 20 }}>
        <div>
          <div className="db2-panel-title">Target vs Achievement</div>
          <div className="db2-panel-sub">
            {configured ? 'Configured monthly target' : 'Auto benchmark · MTD momentum'}
          </div>
        </div>
        <div
          className="db2-target-badge"
          style={{
            background: `${color}14`,
            color,
            borderColor: `${color}35`,
          }}
        >
          {targetPercent}%
        </div>
      </div>

      <AnimatedDonut pct={targetPercent} />

      <div className="db2-target-rows">
        <div className="db2-target-row">
          <span>Sales MTD</span>
          <strong style={{ color: 'var(--nde-amber, #ff8c00)' }}>Rs {fmtMoney(achievement)}</strong>
        </div>
        <div className="db2-target-row">
          <span>Benchmark Target</span>
          <strong>Rs {fmtMoney(targetValue)}</strong>
        </div>
        <div className="db2-target-row db2-target-row--status">
          <span>Status</span>
          <strong style={{ color }}>
            {targetPercent >= 100 ? '✓ Target reached' : `${100 - targetPercent}% remaining`}
          </strong>
        </div>
      </div>

      <svg className="db2-target-wave" viewBox="0 0 400 24" preserveAspectRatio="none" aria-hidden>
        <path
          d="M0,12 Q50,2 100,12 T200,12 T300,12 T400,12 V24 H0 Z"
          fill={`url(#waveGradNDE)`} opacity="1"
        />
        <defs>
          <linearGradient id="waveGradNDE" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%"   stopColor={color} stopOpacity="0.3" />
            <stop offset="50%"  stopColor={color} stopOpacity="0.5" />
            <stop offset="100%" stopColor={color} stopOpacity="0.3" />
          </linearGradient>
        </defs>
      </svg>
    </div>
  );
}
