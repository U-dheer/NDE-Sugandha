function timeAgo(iso) {
  if (!iso) return '';
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

const TONE_META = {
  success: { cls: 'db2-activity-icon--success', lineColor: 'rgba(61,255,160,0.3)' },
  warning: { cls: 'db2-activity-icon--warning', lineColor: 'rgba(255,140,0,0.3)' },
  danger:  { cls: 'db2-activity-icon--danger',  lineColor: 'rgba(255,56,100,0.3)' },
  info:    { cls: 'db2-activity-icon--info',    lineColor: 'rgba(0,212,255,0.3)' },
};

export default function ActivityFeed({ items = [] }) {
  return (
    <div className="db2-panel db2-activity-panel">
      <div className="db2-panel-head">
        <div>
          <div className="db2-panel-title">System Activity</div>
          <div className="db2-panel-sub">Latest operational events · live feed</div>
        </div>
        <span style={{
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: '9px',
          color: 'var(--nde-volt, #3dffa0)',
          display: 'flex', alignItems: 'center', gap: '5px',
          border: '1px solid rgba(61,255,160,0.2)',
          borderRadius: '20px', padding: '3px 9px',
          background: 'rgba(61,255,160,0.05)',
        }}>
          <span style={{
            width: 5, height: 5, borderRadius: '50%',
            background: 'var(--nde-volt, #3dffa0)',
            boxShadow: '0 0 6px var(--nde-volt, #3dffa0)',
            animation: 'nde-blink 1.4s ease-in-out infinite',
            display: 'inline-block',
          }} />
          LIVE
        </span>
      </div>

      {items.length === 0 ? (
        <div className="db2-empty-state">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          No recent system events
        </div>
      ) : (
        <ul className="db2-activity-list">
          {items.map((item, idx) => {
            const meta = TONE_META[item.tone] || TONE_META.info;
            return (
              <li
                key={`${item.type}-${idx}`}
                className="db2-activity-item"
                style={{ '--act-tone-color': meta.lineColor }}
              >
                <span className={`db2-activity-icon ${meta.cls}`} />
                <div className="db2-activity-body">
                  <div className="db2-activity-title">{item.title}</div>
                  {item.subtitle && <div className="db2-activity-sub">{item.subtitle}</div>}
                </div>
                <time className="db2-activity-time">{timeAgo(item.at)}</time>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
