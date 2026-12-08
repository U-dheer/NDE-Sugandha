const LEGEND = [
  { key: 'stock',   label: 'Stock alerts',     color: 'var(--chart-red)' },
  { key: 'expiry',  label: 'Expiry batches',   color: 'var(--chart-amber)' },
  { key: 'visits',  label: 'Overdue visits',   color: 'var(--chart-orange)' },
  { key: 'grns',    label: 'Draft GRNs',       color: 'var(--chart-blue)' },
  { key: 'overdue', label: 'Overdue accounts', color: 'var(--purple)' },
];

function computeHealth({ lowStock, expiry, visits, grns, overdue }) {
  const issues =
    (Number(lowStock) || 0) + (Number(expiry) || 0) + (Number(visits) || 0) +
    (Number(grns) || 0) + (Number(overdue) || 0);
  const penalty = Math.min(issues * 4, 60);
  return Math.max(40, 100 - penalty);
}

/* ── Clean SVG donut (Services-Health style) ── */
function Donut({ segments, total, score, tone }) {
  const R = 54;
  const cx = 70, cy = 70;
  let acc = 0;
  const toneColor =
    tone === 'success' ? 'var(--chart-green)' :
    tone === 'warning' ? 'var(--chart-orange)' : 'var(--chart-red)';

  return (
    <div className="md-donut-wrap">
      <svg viewBox="0 0 140 140" className="md-donut">
        <circle cx={cx} cy={cy} r={R} className="md-donut-track" />
        <g transform="rotate(-90 70 70)">
          {total > 0 ? segments.map((s) => {
            if (!s.value) return null;
            const pct = (s.value / total) * 100;
            const el = (
              <circle
                key={s.key}
                cx={cx} cy={cy} r={R}
                className="md-donut-seg"
                pathLength="100"
                strokeDasharray={`${pct} ${100 - pct}`}
                strokeDashoffset={-acc}
                style={{ stroke: s.color }}
              />
            );
            acc += pct;
            return el;
          }) : (
            <circle cx={cx} cy={cy} r={R} className="md-donut-seg" pathLength="100"
              strokeDasharray="100 0" style={{ stroke: 'var(--chart-green)' }} />
          )}
        </g>
      </svg>
      <div className="md-donut-center">
        <div className="md-donut-val" style={{ color: toneColor }}>{score}%</div>
        <div className="md-donut-sub">Health score</div>
      </div>
    </div>
  );
}

export default function HealthGauge({ stats, summary }) {
  const counts = {
    stock:   summary?.low_stock_product_count ?? stats.lowStockAlerts ?? 0,
    expiry:  summary?.expiry_batch_count      ?? stats.expiryAlerts   ?? 0,
    visits:  stats.pendingShopVisits ?? 0,
    grns:    summary?.draft_grn_count         ?? stats.pendingGrns    ?? 0,
    overdue: stats.overdueCustomers ?? 0,
  };

  const score = computeHealth({
    lowStock: counts.stock, expiry: counts.expiry, visits: counts.visits,
    grns: counts.grns, overdue: counts.overdue,
  });
  const tone = score >= 85 ? 'success' : score >= 65 ? 'warning' : 'danger';

  const total = LEGEND.reduce((a, l) => a + (Number(counts[l.key]) || 0), 0);
  const segments = LEGEND.map((l) => ({ key: l.key, color: l.color, value: Number(counts[l.key]) || 0 }));

  return (
    <div className="db2-panel md-donut-panel">
      <div className="db2-panel-head">
        <div>
          <div className="db2-panel-title">Operations Health</div>
          <div className="db2-panel-sub">Live NDE signals · computed score</div>
        </div>
      </div>

      <div className="md-donut-layout">
        <Donut segments={segments} total={total} score={score} tone={tone} />

        <ul className="md-legend-list">
          {LEGEND.map((item) => (
            <li key={item.key} className="md-legend-row">
              <span className="md-legend-swatch" style={{ background: item.color }} />
              <span className="md-legend-name">{item.label}</span>
              <strong className="md-legend-count">{counts[item.key] ?? 0}</strong>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
