/**
 * ConfirmDialog — global confirmation popup
 *
 * Usage anywhere in the app:
 *   const confirm = useConfirm();
 *   const ok = await confirm({
 *     title:        'Deactivate Supplier',
 *     message:      'This will remove them from active lists.',
 *     confirmLabel: 'Deactivate',
 *     variant:      'danger',   // 'danger' | 'warning' | 'primary'
 *   });
 *   if (!ok) return;
 */

import { createContext, useContext, useState, useCallback, useRef } from 'react';

const ConfirmContext = createContext(null);

const VARIANT = {
  danger: {
    iconBg:   'var(--danger-bg)',
    iconColor:'var(--danger)',
    btnClass: 'btn-danger-solid',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/>
        <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
      </svg>
    ),
  },
  warning: {
    iconBg:   'var(--warning-bg)',
    iconColor:'var(--warning)',
    btnClass: 'btn-warning-solid',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
    ),
  },
  primary: {
    iconBg:   'var(--accent-dim)',
    iconColor:'var(--accent-text)',
    btnClass: 'btn-primary',
    icon: (
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
    ),
  },
};

export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const resolveRef = useRef(null);

  const confirm = useCallback(({ title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', variant = 'danger' }) => {
    return new Promise((resolve) => {
      resolveRef.current = resolve;
      setState({ title, message, confirmLabel, cancelLabel, variant });
    });
  }, []);

  const handleConfirm = () => {
    setState(null);
    resolveRef.current?.(true);
  };

  const handleCancel = () => {
    setState(null);
    resolveRef.current?.(false);
  };

  const v = state ? (VARIANT[state.variant] || VARIANT.danger) : null;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {state && (
        <div
          style={{
            position: 'fixed', inset: 0, zIndex: 200,
            background: 'rgba(11, 15, 26, 0.80)',
            backdropFilter: 'blur(6px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '24px',
            animation: 'cdFadeIn 180ms cubic-bezier(0.16,1,0.3,1)',
          }}
          onClick={(e) => { if (e.target === e.currentTarget) handleCancel(); }}
        >
          <style>{`
            @keyframes cdFadeIn { from { opacity: 0; } to { opacity: 1; } }
            @keyframes cdSlideUp { from { opacity: 0; transform: scale(0.93) translateY(12px); } to { opacity: 1; transform: scale(1) translateY(0); } }
            .cd-confirm-btn {
              display: inline-flex; align-items: center; justify-content: center; gap: 7px;
              padding: 9px 20px;
              border-radius: 10px;
              font-size: 13.5px; font-weight: 700;
              font-family: inherit;
              cursor: pointer;
              border: 1px solid transparent;
              transition: background 150ms, transform 100ms;
              line-height: 1.4;
            }
            .cd-confirm-btn:active { transform: scale(0.96); }
            .btn-danger-solid  { background: var(--danger); color: #fff; border-color: var(--danger); }
            .btn-danger-solid:hover  { background: #e05050; }
            .btn-warning-solid { background: var(--warning); color: #0b0f1a; border-color: var(--warning); }
            .btn-warning-solid:hover { background: #e8a810; }
          `}</style>

          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="cd-title"
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-light)',
              borderRadius: '18px',
              padding: '28px',
              width: '100%',
              maxWidth: '400px',
              boxShadow: '0 32px 80px rgba(0,0,0,0.55)',
              animation: 'cdSlideUp 220ms cubic-bezier(0.16,1,0.3,1)',
            }}
          >
            {/* Icon */}
            <div style={{
              width: '52px', height: '52px',
              borderRadius: '14px',
              background: v.iconBg,
              color: v.iconColor,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              marginBottom: '18px',
            }}>
              {v.icon}
            </div>

            {/* Title */}
            <h3
              id="cd-title"
              style={{
                fontSize: '17px', fontWeight: '700',
                color: 'var(--text)',
                letterSpacing: '-0.3px',
                margin: '0 0 8px',
              }}
            >
              {state.title}
            </h3>

            {/* Message */}
            <p style={{
              fontSize: '14px',
              color: 'var(--text-2)',
              lineHeight: '1.55',
              margin: '0 0 26px',
            }}>
              {state.message}
            </p>

            {/* Actions */}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button
                onClick={handleCancel}
                className="cd-confirm-btn"
                style={{
                  background: 'var(--bg-hover)',
                  color: 'var(--text-2)',
                  borderColor: 'var(--border-light)',
                }}
                autoFocus
              >
                {state.cancelLabel}
              </button>
              <button
                onClick={handleConfirm}
                className={`cd-confirm-btn ${v.btnClass}`}
              >
                {state.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within <ConfirmProvider>');
  return ctx;
}
