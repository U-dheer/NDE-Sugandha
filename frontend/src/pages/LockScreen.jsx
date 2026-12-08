import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import CompanyLogo from '../components/CompanyLogo';
import { useBranding } from '../context/BrandingContext';

export default function LockScreen() {
  const navigate = useNavigate();
  const { branding } = useBranding();
  const [info, setInfo] = useState({ code: 'LOCKED', message: 'System is locked.', access_start: null, access_end: null });

  useEffect(() => {
    try {
      const raw = localStorage.getItem('system_lock');
      if (raw) setInfo(JSON.parse(raw));
    } catch {}
  }, []);

  const isTimeLock   = info.code === 'TIME_RESTRICTED';
  const isAccountLock = info.code === 'ACCOUNT_LOCKED';

  function fmt12(t) {
    if (!t) return t;
    const [h, m] = t.split(':').map(Number);
    const suffix = h >= 12 ? 'PM' : 'AM';
    const h12    = ((h % 12) || 12);
    return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
  }

  return (
    <div style={{
      minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'var(--bg, #0f172a)', fontFamily: 'system-ui, sans-serif',
      padding: 24,
    }}>
      <div style={{
        maxWidth: 420, width: '100%', textAlign: 'center',
        background: 'var(--surface, #1e293b)',
        border: '1px solid var(--border, rgba(255,255,255,0.08))',
        borderRadius: 20, padding: '48px 32px', boxShadow: '0 25px 60px rgba(0,0,0,0.5)',
      }}>

        {/* Logo */}
        <CompanyLogo size={80} variant="login" style={{ margin: '0 auto 24px' }} />

        {/* Icon */}
        <div style={{
          width: 80, height: 80, borderRadius: '50%', margin: '0 auto 24px',
          background: isAccountLock ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.12)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          border: `2px solid ${isAccountLock ? 'rgba(239,68,68,0.3)' : 'rgba(245,158,11,0.3)'}`,
        }}>
          {isAccountLock ? (
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none"
              stroke={isAccountLock ? '#ef4444' : '#f59e0b'} strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
            </svg>
          ) : (
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none"
              stroke="#f59e0b" strokeWidth="1.8"
              strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <polyline points="12 6 12 12 16 14"/>
            </svg>
          )}
        </div>

        {/* Title */}
        <div style={{
          fontSize: 22, fontWeight: 700,
          color: isAccountLock ? '#ef4444' : '#f59e0b',
          marginBottom: 12,
        }}>
          {isAccountLock ? 'Account Locked' : 'System Closed'}
        </div>

        {/* Message */}
        <div style={{ fontSize: 15, color: 'var(--text-2, #94a3b8)', lineHeight: 1.6, marginBottom: 24 }}>
          {info.message}
        </div>

        {/* Time window badge */}
        {isTimeLock && info.access_start && info.access_end && (
          <div style={{
            display: 'inline-flex', alignItems: 'center', gap: 8,
            background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)',
            borderRadius: 40, padding: '8px 20px', fontSize: 15, fontWeight: 600,
            color: '#fbbf24', marginBottom: 24,
          }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
            </svg>
            {fmt12(info.access_start)} — {fmt12(info.access_end)}
          </div>
        )}

        <div style={{ fontSize: 13, color: 'var(--text-3, #475569)' }}>
          {isAccountLock
            ? 'Please contact your system administrator for assistance.'
            : 'The system will be available again within the access window above.'}
        </div>

        {/* Back to login */}
        <button
          onClick={() => { localStorage.removeItem('system_lock'); navigate('/login'); }}
          style={{
            marginTop: 28, width: '100%', padding: '12px 24px',
            background: 'transparent',
            border: '1px solid var(--border, rgba(255,255,255,0.15))',
            borderRadius: 10, color: 'var(--text-2, #94a3b8)',
            fontSize: 14, fontWeight: 500, cursor: 'pointer',
            transition: 'border-color 0.2s, color 0.2s',
          }}
          onMouseEnter={e => { e.currentTarget.style.borderColor = 'rgba(255,255,255,0.35)'; e.currentTarget.style.color = '#e2e8f0'; }}
          onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border, rgba(255,255,255,0.15))'; e.currentTarget.style.color = 'var(--text-2, #94a3b8)'; }}
        >
          ← Back to Login
        </button>

        {/* NDE branding */}
        <div style={{
          marginTop: 40, paddingTop: 24,
          borderTop: '1px solid var(--border, rgba(255,255,255,0.08))',
          fontSize: 12, color: 'var(--text-3, #475569)', display: 'flex',
          alignItems: 'center', justifyContent: 'center', gap: 8,
        }}>
          <span>{branding.legalName}</span>
        </div>
      </div>
    </div>
  );
}
