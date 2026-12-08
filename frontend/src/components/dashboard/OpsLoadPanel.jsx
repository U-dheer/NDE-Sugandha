const METRICS = [
  { key: 'warehouse_utilization', label: 'Warehouse fill',    color: 'var(--chart-orange)', hint: 'SKUs above reorder level' },
  { key: 'procurement_pipeline',  label: 'Procurement load',  color: 'var(--chart-blue)',   hint: 'Draft GRNs in pipeline' },
  { key: 'route_activity',        label: 'Route activity',    color: 'var(--chart-green)',  hint: 'Shops not overdue' },
  { key: 'invoice_throughput',    label: 'Invoice throughput', color: 'var(--chart-amber)', hint: 'Today vs 7-day avg' },
];

/* ── Radial gauge ring (System-Overview style) ── */
function GaugeRing({ pct, color }) {
  const R = 26;
  const C = 2 * Math.PI * R;
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));

  return (
    <svg viewBox="0 0 64 64" className="md-gauge-ring">
      <circle cx="32" cy="32" r={R} className="md-gauge-track" />
      <circle
        cx="32" cy="32" r={R}
        className="md-gauge-arc"
        style={{ stroke: color }}
        strokeDasharray={C}
        strokeDashoffset={C - (clamped / 100) * C}
        transform="rotate(-90 32 32)"
      />
      <text x="32" y="32" className="md-gauge-num" dominantBaseline="central" textAnchor="middle">
        {clamped}%
      </text>
    </svg>
  );
}

export default function OpsLoadPanel({ opsLoad }) {
  const data = opsLoad || {};

  return (
    <div className="db2-panel md-gauges-panel">
      <div className="db2-panel-head">
        <div>
          <div className="db2-panel-title">Operations Load</div>
          <div className="db2-panel-sub">Real-time resource utilization signals</div>
        </div>
      </div>

      <div className="md-gauges">
        {METRICS.map((m) => (
          <div key={m.key} className="md-gauge">
            <GaugeRing pct={data[m.key] ?? 0} color={m.color} />
            <div className="md-gauge-label">{m.label}</div>
            <div className="md-gauge-hint">{m.hint}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
