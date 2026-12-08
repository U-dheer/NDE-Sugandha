export default function Sparkline({ data = [], color = 'var(--accent)', width = 88, height = 28, className = '' }) {
  const values = (data || []).map(Number).filter((n) => Number.isFinite(n));
  if (values.length < 2) {
    return (
      <svg width={width} height={height} className={`db2-sparkline ${className}`} aria-hidden>
        <line x1="0" y1={height / 2} x2={width} y2={height / 2} stroke="var(--border-light)" strokeWidth="2" />
      </svg>
    );
  }

  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const pad = 2;
  const innerH = height - pad * 2;
  const innerW = width - pad * 2;

  const points = values.map((v, i) => {
    const x = pad + (i / (values.length - 1)) * innerW;
    const y = pad + innerH - ((v - min) / range) * innerH;
    return `${x},${y}`;
  }).join(' ');

  return (
    <svg width={width} height={height} className={`db2-sparkline ${className}`} aria-hidden>
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}