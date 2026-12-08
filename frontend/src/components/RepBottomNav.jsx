import { useNavigate } from 'react-router-dom';

const NAV = [
  {
    key: 'routes',
    label: 'Routes',
    path: '/rep/routes',
    color: '#1e4d8c',
    Icon: ({ active }) => (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
        stroke={active ? '#1e4d8c' : '#94a3b8'} strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round">
        <rect x="1" y="3" width="15" height="13"/>
        <polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/>
        <circle cx="5.5" cy="18.5" r="2.5"/>
        <circle cx="18.5" cy="18.5" r="2.5"/>
      </svg>
    ),
  },
  {
    key: 'invoices',
    label: 'Invoices',
    path: '/rep/invoices',
    color: '#7c3aed',
    Icon: ({ active }) => (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
        stroke={active ? '#7c3aed' : '#94a3b8'} strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
        <polyline points="14 2 14 8 20 8"/>
        <line x1="16" y1="13" x2="8" y2="13"/>
        <line x1="16" y1="17" x2="8" y2="17"/>
        <polyline points="10 9 9 9 8 9"/>
      </svg>
    ),
  },
  {
    key: 'stock',
    label: 'My Stock',
    path: '/rep/my-stock',
    color: '#f59e0b',
    Icon: ({ active }) => (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
        stroke={active ? '#f59e0b' : '#94a3b8'} strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round">
        <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
        <polyline points="3.27 6.96 12 12.01 20.73 6.96"/>
        <line x1="12" y1="22.08" x2="12" y2="12"/>
      </svg>
    ),
  },
  {
    key: 'eod',
    label: 'End of Day',
    path: '/rep/end-of-day',
    color: '#16a34a',
    Icon: ({ active }) => (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
        stroke={active ? '#16a34a' : '#94a3b8'} strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round">
        <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
        <polyline points="22 4 12 14.01 9 11.01"/>
      </svg>
    ),
  },
  {
    key: 'reports',
    label: 'Reports',
    path: '/rep/reports',
    color: '#db2777',
    Icon: ({ active }) => (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none"
        stroke={active ? '#db2777' : '#94a3b8'} strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="20" x2="18" y2="10"/>
        <line x1="12" y1="20" x2="12" y2="4"/>
        <line x1="6"  y1="20" x2="6"  y2="14"/>
      </svg>
    ),
  },
];

export default function RepBottomNav({ active }) {
  const navigate = useNavigate();
  return (
    <div
      className="rep-bottom-nav"
      style={{
      position: 'fixed', bottom: 0, left: 0, right: 0,
      height: 64,
      background: 'rgba(255,255,255,0.97)',
      backdropFilter: 'blur(24px)',
      WebkitBackdropFilter: 'blur(24px)',
      borderTop: '1px solid rgba(0,0,0,0.07)',
      display: 'flex',
      boxShadow: '0 -6px 32px rgba(0,0,0,0.09)',
      zIndex: 200,
    }}
    >
      {NAV.map(({ key, label, path, color, Icon }) => {
        const isActive = active === key;
        return (
          <button
            key={key}
            onClick={() => navigate(path)}
            style={{
              flex: 1,
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              padding: '6px 4px 8px',
              position: 'relative',
              WebkitTapHighlightColor: 'transparent',
              outline: 'none',
            }}
          >
            {/* Active indicator bar */}
            {isActive && (
              <div style={{
                position: 'absolute',
                top: 0, left: '22%', right: '22%',
                height: 3,
                borderRadius: '0 0 4px 4px',
                background: color,
              }} />
            )}

            {/* Icon pill */}
            <div style={{
              width: 40, height: 26,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              borderRadius: 10,
              background: isActive ? `${color}18` : 'transparent',
              transition: 'background 0.18s',
            }}>
              <Icon active={isActive} />
            </div>

            {/* Label */}
            <span style={{
              fontSize: 10,
              fontWeight: isActive ? 700 : 500,
              color: isActive ? color : '#94a3b8',
              letterSpacing: 0.2,
              lineHeight: 1,
            }}>
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
