export const LK = 'Asia/Colombo';

export function todayIsoLK() {
  return new Date().toLocaleDateString('en-CA', { timeZone: LK });
}

export function fmtMoney(n) {
  return 'Rs. ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Calendar date (YYYY-MM-DD from API) or datetime — displayed in Sri Lanka */
export function fmtDate(d) {
  if (!d) return '—';
  const s = String(d);
  const iso = /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
  if (iso) {
    return new Date(`${iso}T12:00:00+05:30`).toLocaleDateString('en-GB', {
      day: '2-digit', month: 'short', year: 'numeric', timeZone: LK,
    });
  }
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return s;
  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric', timeZone: LK,
  });
}

export function fmtDateTime(d) {
  if (!d) return '—';
  return new Date(d).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
    timeZone: LK,
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 250);
}

export function chequeImageSrc(path) {
  if (!path) return null;
  return `/api/uploads/${String(path).replace(/^\//, '')}`;
}

/** Outlet label for finance / field views — shop is the visit point, not the legal customer entity. */
export function financeOutletName(row) {
  if (!row) return '—';
  return row.shop_name || row.customer_name || '—';
}

export const CHEQUE_STATUS = {
  pending:   { cls: 'badge-warning', label: 'Pending' },
  cleared:   { cls: 'badge-success', label: 'Cleared' },
  bounced:   { cls: 'badge-danger',  label: 'Returned' },
  cancelled: { cls: 'badge-neutral', label: 'Cancelled' },
};

export function ChequeStatusBadge({ status }) {
  const s = CHEQUE_STATUS[status] || { cls: 'badge-neutral', label: status || '—' };
  return <span className={`badge ${s.cls}`}>{s.label}</span>;
}

/** Theme-aligned KPI palette (matches AdminDashboard semantic colors) */
export const FINANCE_KPI_PALETTE = [
  { top: 'var(--warning)', value: 'var(--warning-text)', glow: 'var(--warning-bg)' },
  { top: 'var(--accent)',  value: 'var(--accent-text)',  glow: 'var(--accent-dim)' },
  { top: 'var(--success)', value: 'var(--success-text)', glow: 'var(--success-bg)' },
  { top: 'var(--danger)',  value: 'var(--danger-text)',  glow: 'var(--danger-bg)' },
  { top: 'var(--info)',    value: 'var(--info-text)',    glow: 'var(--info-bg)' },
];

export const STATUS_CHART_COLORS = {
  pending: 'var(--warning)',
  cleared: 'var(--success)',
  bounced: 'var(--danger)',
};

export function FinanceBarChart({ data, valueKey = 'total', labelKey = 'weekStart', height = 140 }) {
  if (!data?.length) {
    return <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>No data</div>;
  }
  const max = Math.max(...data.map((d) => Number(d[valueKey] || 0)), 1);
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height, padding: '8px 4px 0' }}>
      {data.map((d, i) => {
        const val = Number(d[valueKey] || 0);
        const pct = Math.max(4, (val / max) * 100);
        const pal = FINANCE_KPI_PALETTE[i % FINANCE_KPI_PALETTE.length];
        return (
          <div key={d.weekKey || d.label || i} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <div
              title={fmtMoney(val)}
              style={{
                width: '100%',
                maxWidth: 48,
                height: `${pct}%`,
                minHeight: 4,
                borderRadius: 'var(--r-sm) var(--r-sm) 0 0',
                background: `linear-gradient(180deg, ${pal.top}, ${pal.value})`,
                boxShadow: `0 0 12px ${pal.glow}`,
                transition: 'height 0.6s cubic-bezier(0.16,1,0.3,1)',
              }}
            />
            <span style={{ fontSize: 10, color: 'var(--text-3)', textAlign: 'center', lineHeight: 1.2 }}>
              {d[labelKey] ? fmtDate(d[labelKey]).replace(/ \d{4}$/, '') : d.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function FinanceDonutChart({ segments, size = 140 }) {
  const total = segments.reduce((s, x) => s + Number(x.count || 0), 0);
  if (!total) {
    return (
      <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>
        No cheques on record
      </div>
    );
  }

  const r = (size - 16) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div style={{ position: 'relative', width: size, height: size, margin: '0 auto' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--bg-elevated)" strokeWidth="12" />
        {segments.filter((seg) => Number(seg.count) > 0).map((seg) => {
          const frac = Number(seg.count) / total;
          const dash = frac * circ;
          const el = (
            <circle
              key={seg.status}
              cx={cx} cy={cy} r={r}
              fill="none"
              stroke={STATUS_CHART_COLORS[seg.status] || 'var(--text-3)'}
              strokeWidth="12"
              strokeDasharray={`${dash} ${circ - dash}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${cx} ${cy})`}
              style={{ transition: 'stroke-dasharray 0.8s ease' }}
            />
          );
          offset += dash;
          return el;
        })}
      </svg>
      <div style={{
        position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', pointerEvents: 'none',
      }}>
        <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--accent-text)' }}>{total}</div>
        <div style={{ fontSize: 10, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: 1 }}>cheques</div>
      </div>
    </div>
  );
}

export function FinanceSection({ title, children }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>
        {title}
      </div>
      {children}
    </div>
  );
}

export function FinanceRow({ label, value, bold, color }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '5px 0', fontSize: 13 }}>
      <span style={{ color: 'var(--text-3)' }}>{label}</span>
      <span style={{ fontWeight: bold ? 700 : 500, color: color || 'var(--text)', textAlign: 'right' }}>{value}</span>
    </div>
  );
}
