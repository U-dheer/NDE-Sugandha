import { createContext, useContext, useState, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';

const ToastContext = createContext(null);

const SHOW_MS = 3500;
const EXIT_MS = 380;

const STYLE = {
  success: {
    accent: '#22c55e',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 6 9 17 4 12"/>
      </svg>
    ),
  },
  error: {
    accent: 'var(--danger, #ef4444)',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
      </svg>
    ),
  },
  warning: {
    accent: 'var(--warning, #f59e0b)',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
        <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
      </svg>
    ),
  },
  info: {
    accent: 'var(--accent-text, #60a5fa)',
    icon: (
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
    ),
  },
};

function ToastItem({ t, onDismiss }) {
  const s = STYLE[t.type] || STYLE.info;
  return (
    <div style={{
      pointerEvents: 'auto',
      minWidth: 280,
      maxWidth: 380,
      background: 'var(--bg-surface, #1a1f2e)',
      border: `1px solid var(--border-light, rgba(255,255,255,0.08))`,
      borderLeft: `4px solid ${s.accent}`,
      borderRadius: 12,
      boxShadow: '0 8px 32px rgba(0,0,0,0.45)',
      overflow: 'hidden',
      animation: t.exiting
        ? `toastOut ${EXIT_MS}ms cubic-bezier(0.4,0,1,1) forwards`
        : `toastIn 280ms cubic-bezier(0.16,1,0.3,1) forwards`,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '13px 14px' }}>
        <div style={{
          width: 28, height: 28, borderRadius: 8, flexShrink: 0,
          background: `${s.accent}22`,
          color: s.accent,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          {s.icon}
        </div>
        <span style={{ flex: 1, fontSize: 13, fontWeight: 500, color: 'var(--text-1, #e2e8f0)', lineHeight: 1.4 }}>
          {t.message}
        </span>
        <button
          onClick={() => onDismiss(t.id)}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3, #64748b)', padding: 2, lineHeight: 1, flexShrink: 0 }}
          aria-label="Dismiss"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <div style={{ height: 3, background: 'var(--border, rgba(255,255,255,0.06))' }}>
        <div style={{
          height: '100%',
          background: s.accent,
          animation: `toastBar ${SHOW_MS}ms linear forwards`,
          transformOrigin: 'left',
        }} />
      </div>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts(prev => prev.map(t => t.id === id ? { ...t, exiting: true } : t));
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), EXIT_MS);
  }, []);

  const toast = useCallback((message, type = 'success') => {
    const id = ++idRef.current;
    setToasts(prev => [...prev, { id, message, type, exiting: false }]);
    setTimeout(() => dismiss(id), SHOW_MS - EXIT_MS);
  }, [dismiss]);

  return (
    <ToastContext.Provider value={toast}>
      {children}
      {createPortal(
        <>
          <style>{`
            @keyframes toastIn {
              from { opacity: 0; transform: translateX(110%) scale(0.95); }
              to   { opacity: 1; transform: translateX(0)    scale(1);    }
            }
            @keyframes toastOut {
              from { opacity: 1; transform: translateX(0)    scale(1);    }
              to   { opacity: 0; transform: translateX(110%) scale(0.95); }
            }
            @keyframes toastBar {
              from { transform: scaleX(1); }
              to   { transform: scaleX(0); }
            }
          `}</style>
          <div style={{
            position: 'fixed', top: 20, right: 20, zIndex: 9999,
            display: 'flex', flexDirection: 'column', gap: 10,
            pointerEvents: 'none',
          }}>
            {toasts.map(t => <ToastItem key={t.id} t={t} onDismiss={dismiss} />)}
          </div>
        </>,
        document.body
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within <ToastProvider>');
  return ctx;
}
