import { useMemo } from 'react';
import { fmtMoney } from './dashboardUtils';

/* ── Rounded-bar chart with baseline gridlines (Request-Traffic style) ── */
function BarChart({ data = [] }) {
  const values = data.map(Number).filter(Number.isFinite);
  if (!values.length) return <div className="md-chart-empty">No data yet</div>;
  const max = Math.max(...values) || 1;

  return (
    <div className="md-bars-wrap">
      <div className="md-chart-grid"><span /><span /><span /><span /></div>
      <div className="md-bars">
        {values.map((v, i) => (
          <div key={i} className="md-bar">
            <div
              className="md-bar-fill"
              data-last={i === values.length - 1}
              style={{ height: `${Math.max((v / max) * 100, 4)}%` }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Smooth area line chart with gridlines (System-Performance style) ── */
function LineChart({ data = [] }) {
  const values = data.map(Number).filter(Number.isFinite);
  if (values.length < 2) return <div className="md-chart-empty">No data yet</div>;

  const W = 340, H = 120, padX = 6, padY = 14;
  const min = Math.min(...values);
  const max = Math.max(...values) || 1;
  const range = max - min || 1;
  const iW = W - padX * 2, iH = H - padY * 2;

  const pts = values.map((v, i) => ({
    x: padX + (i / (values.length - 1)) * iW,
    y: padY + iH - ((v - min) / range) * iH,
  }));

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const cx = (pts[i - 1].x + pts[i].x) / 2;
    d += ` C ${cx.toFixed(1)} ${pts[i - 1].y.toFixed(1)} ${cx.toFixed(1)} ${pts[i].y.toFixed(1)} ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)}`;
  }
  const area = `${d} L${pts[pts.length - 1].x.toFixed(1)},${H} L${pts[0].x.toFixed(1)},${H} Z`;
  const gridY = [0, 0.25, 0.5, 0.75, 1].map((t) => padY + iH * t);
  const last = pts[pts.length - 1];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="md-line" aria-hidden>
      <defs>
        <linearGradient id="mdLineArea" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--chart-orange)" stopOpacity="0.26" />
          <stop offset="100%" stopColor="var(--chart-orange)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {gridY.map((y, i) => (
        <line key={i} x1={padX} x2={W - padX} y1={y} y2={y} className="md-grid-line" />
      ))}
      <path d={area} fill="url(#mdLineArea)" />
      <path d={d} className="md-line-path" />
      <circle cx={last.x} cy={last.y} r="3.6" className="md-line-dot" />
    </svg>
  );
}

function dayLabels(n) {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return Array.from({ length: n }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (n - 1 - i));
    return days[d.getDay()];
  });
}

function FooterStat({ label, value }) {
  return (
    <div className="md-foot-stat">
      <div className="md-foot-val">{value}</div>
      <div className="md-foot-label">{label}</div>
    </div>
  );
}

function Legend({ label }) {
  return (
    <span className="md-legend">
      <span className="md-legend-dot" />
      {label}
    </span>
  );
}

function AxisLabels({ labels, count }) {
  return (
    <div className="md-axis">
      {Array.from({ length: count || 7 }).map((_, i) => (
        <span key={i} className="md-axis-tick">{labels[i] || ''}</span>
      ))}
    </div>
  );
}

/* layout prop: "bar-only" | "line-only" | undefined (both, side-by-side) */
export default function SalesTrendPanel({ summary, layout }) {
  const salesTrend   = summary?.trends?.sales_7d    || [];
  const invoiceTrend = summary?.trends?.invoices_7d || [];
  const n = Math.max(salesTrend.length, invoiceTrend.length, 7);
  const labels = useMemo(() => dayLabels(n), [n]);

  const totalSales    = salesTrend.reduce((a, b) => a + Number(b || 0), 0);
  const peakSales     = salesTrend.length ? Math.max(...salesTrend.map(Number)) : 0;
  const totalInvoices = invoiceTrend.reduce((a, b) => a + Number(b || 0), 0);
  const peakInvoices  = invoiceTrend.length ? Math.max(...invoiceTrend.map(Number)) : 0;

  if (layout === 'bar-only') {
    return (
      <div className="db2-panel md-chart-panel">
        <div className="db2-panel-head">
          <div>
            <div className="db2-panel-title">Sales Revenue · 7-Day</div>
            <div className="db2-panel-sub">Daily invoice revenue trend</div>
          </div>
          <Legend label="Revenue" />
        </div>

        <BarChart data={salesTrend} />
        <AxisLabels labels={labels} count={Math.max(salesTrend.length, 7)} />

        <div className="md-chart-foot">
          <FooterStat label="Avg Daily"   value={salesTrend.length ? `Rs ${fmtMoney(totalSales / salesTrend.length)}` : '—'} />
          <FooterStat label="Peak Day"    value={`Rs ${fmtMoney(peakSales)}`} />
          <FooterStat label="Days Active" value={`${salesTrend.filter(v => Number(v) > 0).length} / 7`} />
        </div>
      </div>
    );
  }

  if (layout === 'line-only') {
    return (
      <div className="db2-panel md-chart-panel">
        <div className="db2-panel-head">
          <div>
            <div className="db2-panel-title">Invoice Activity · 7-Day</div>
            <div className="db2-panel-sub">Daily invoice count performance</div>
          </div>
          <Legend label="Invoices" />
        </div>

        <LineChart data={invoiceTrend} />
        <AxisLabels labels={labels} count={Math.max(invoiceTrend.length, 7)} />

        <div className="md-chart-foot">
          <FooterStat label="Avg Daily"   value={invoiceTrend.length ? Math.round(totalInvoices / invoiceTrend.length) : '—'} />
          <FooterStat label="Peak Day"    value={peakInvoices || '—'} />
          <FooterStat label="Active Days" value={`${invoiceTrend.filter(v => Number(v) > 0).length} / 7`} />
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
      <SalesTrendPanel summary={summary} layout="bar-only" />
      <SalesTrendPanel summary={summary} layout="line-only" />
    </div>
  );
}
