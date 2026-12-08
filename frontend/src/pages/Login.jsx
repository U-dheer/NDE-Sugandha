import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import CompanyLogo from '../components/CompanyLogo';
import { useBranding } from '../context/BrandingContext';

const PASSCODE_LENGTH = 6;
const KEYPAD = ['1','2','3','4','5','6','7','8','9','⌫','0','✕'];

const STYLES = `
  @keyframes shake {
    0%, 100% { transform: translateX(0); }
    15%       { transform: translateX(-10px); }
    30%       { transform: translateX(9px); }
    45%       { transform: translateX(-7px); }
    60%       { transform: translateX(5px); }
    75%       { transform: translateX(-3px); }
  }
  @keyframes fadeUp {
    from { opacity: 0; transform: translateY(14px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  @keyframes dotPop {
    0%   { transform: scale(0.4); }
    60%  { transform: scale(1.35); }
    100% { transform: scale(1); }
  }
  @keyframes slideDown {
    from { opacity: 0; transform: translateY(-6px); }
    to   { opacity: 1; transform: translateY(0); }
  }

  .login-wrap  { animation: fadeUp 420ms cubic-bezier(0.16,1,0.3,1) both; }
  .pin-shake   { animation: shake 0.55s cubic-bezier(0.36,0.07,0.19,0.97) both; }
  .dot-new     { animation: dotPop 200ms cubic-bezier(0.16,1,0.3,1) both; }
  .pw-panel    { animation: slideDown 200ms cubic-bezier(0.16,1,0.3,1) both; }

  .nde-tab {
    flex: 1; padding: 8px 10px;
    border-radius: 10px; border: none; cursor: pointer;
    font-size: 13px; font-weight: 600; font-family: inherit;
    letter-spacing: 0.01em;
    transition: all 200ms cubic-bezier(0.16,1,0.3,1);
  }
  .nde-tab-active   { background: #f59e0b; color: #0c1526; box-shadow: 0 2px 14px rgba(245,158,11,0.3); }
  .nde-tab-inactive { background: transparent; color: #4e6080; }
  .nde-tab-inactive:hover { color: #8494b2; background: rgba(24,38,64,0.35); }

  .key-btn {
    width: 100%; aspect-ratio: 5/3;
    border-radius: 16px;
    border: 1px solid rgba(24,38,64,0.95);
    background: rgba(17,31,53,0.75);
    color: #dde4f0;
    font-size: 24px; font-weight: 700;
    font-family: 'JetBrains Mono', 'Courier New', monospace;
    cursor: pointer; user-select: none;
    -webkit-tap-highlight-color: transparent;
    display: flex; align-items: center; justify-content: center;
    transition: background 70ms, transform 70ms, border-color 70ms, color 70ms, box-shadow 70ms;
  }
  .key-btn:hover:not(:disabled) {
    background: rgba(22,36,64,1);
    border-color: rgba(42,66,112,0.9);
  }
  .key-btn:active:not(:disabled) {
    background: rgba(245,158,11,0.2);
    border-color: rgba(245,158,11,0.45);
    color: #fbbf24;
    transform: scale(0.88);
    box-shadow: 0 0 20px rgba(245,158,11,0.1);
  }
  .key-btn-action {
    font-size: 20px; font-weight: 400;
    color: #3a5070; background: transparent; border-color: transparent;
  }
  .key-btn-action:hover:not(:disabled) {
    color: #6e87a8; background: rgba(17,31,53,0.45); border-color: rgba(24,38,64,0.5);
  }
  .key-btn-action:active:not(:disabled) { color: #dde4f0; transform: scale(0.86); }
  .key-btn:disabled { opacity: 0.3; cursor: not-allowed; }

  @media (prefers-reduced-motion: reduce) {
    .login-wrap, .pin-shake, .dot-new, .pw-panel { animation: none !important; }
  }
`;

export default function Login() {
  const [mode, setMode]       = useState('passcode');

  // Passcode state
  const [digits, setDigits]   = useState('');
  const [pcError, setPcError] = useState('');
  const [pcLoading, setPcLoading] = useState(false);
  const [shake, setShake]     = useState(false);

  // Password state
  const [pwForm, setPwForm]   = useState({ username: '', password: '' });
  const [pwError, setPwError] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [showPass, setShowPass]   = useState(false);

  const { login, loginWithPasscode } = useAuth();
  const { branding } = useBranding();
  const navigate   = useNavigate();
  const location   = useLocation();
  const from       = location.state?.from?.pathname || '/dashboard';

  const submittingRef = useRef(false);
  const shakeTimer    = useRef(null);

  const triggerShake = useCallback(() => {
    clearTimeout(shakeTimer.current);
    setShake(false);
    requestAnimationFrame(() => {
      setShake(true);
      shakeTimer.current = setTimeout(() => setShake(false), 600);
    });
  }, []);

  // Auto-submit when all digits entered
  useEffect(() => {
    if (digits.length !== PASSCODE_LENGTH || submittingRef.current) return;
    submittingRef.current = true;

    (async () => {
      setPcLoading(true);
      setPcError('');
      try {
        await loginWithPasscode(digits);
        navigate(from, { replace: true });
      } catch (err) {
        setPcError(err.response?.data?.message || 'Invalid passcode. Please try again.');
        setDigits('');
        triggerShake();
      } finally {
        setPcLoading(false);
        submittingRef.current = false;
      }
    })();
  }, [digits, loginWithPasscode, navigate, from, triggerShake]);

  const handleKey = useCallback((key) => {
    if (pcLoading) return;
    if (key === '⌫') {
      setDigits(d => d.slice(0, -1));
    } else if (key === '✕') {
      setDigits('');
      setPcError('');
    } else {
      setDigits(d => d.length < PASSCODE_LENGTH ? d + key : d);
      setPcError('');
    }
  }, [pcLoading]);

  // Physical keyboard → passcode pad
  useEffect(() => {
    if (mode !== 'passcode') return;
    const onKey = (e) => {
      if (e.key >= '0' && e.key <= '9') { e.preventDefault(); handleKey(e.key); }
      else if (e.key === 'Backspace')    { e.preventDefault(); handleKey('⌫'); }
      else if (e.key === 'Escape' || e.key === 'Delete') { e.preventDefault(); handleKey('✕'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, handleKey]);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    if (!pwForm.username.trim() || !pwForm.password) {
      setPwError('Please enter your username and password.');
      return;
    }
    setPwLoading(true);
    setPwError('');
    try {
      await login(pwForm.username.trim(), pwForm.password);
      navigate(from, { replace: true });
    } catch (err) {
      setPwError(err.response?.data?.message || 'Login failed. Please check your credentials.');
    } finally {
      setPwLoading(false);
    }
  };

  const switchMode = (m) => {
    setMode(m);
    setPcError('');
    setPwError('');
    setDigits('');
  };

  return (
    <>
      <style>{STYLES}</style>
      <div style={{
        minHeight: '100vh',
        background: 'var(--bg)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        position: 'relative',
        overflow: 'hidden',
      }}>

        {/* Ambient glow — top right */}
        <div style={{
          position: 'absolute', top: '-200px', right: '-160px',
          width: '700px', height: '700px', borderRadius: '50%',
          background: 'radial-gradient(circle at center, rgba(245,158,11,0.065) 0%, transparent 65%)',
          pointerEvents: 'none',
        }} />
        {/* Ambient glow — bottom left */}
        <div style={{
          position: 'absolute', bottom: '-200px', left: '-160px',
          width: '600px', height: '600px', borderRadius: '50%',
          background: 'radial-gradient(circle at center, rgba(59,130,246,0.04) 0%, transparent 65%)',
          pointerEvents: 'none',
        }} />
        {/* Grid texture */}
        <div style={{
          position: 'absolute', inset: 0, opacity: 0.015,
          backgroundImage: 'linear-gradient(rgba(221,228,240,1) 1px, transparent 1px), linear-gradient(90deg,rgba(221,228,240,1) 1px, transparent 1px)',
          backgroundSize: '52px 52px',
          pointerEvents: 'none',
        }} />

        <div style={{ width: '100%', maxWidth: '340px', position: 'relative' }} className="login-wrap">

          {/* ── Brand ── */}
          <div style={{ textAlign: 'center', marginBottom: '28px' }}>
            <div style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              width: 68, height: 68, borderRadius: '20px',
              background: 'linear-gradient(135deg, rgba(245,158,11,0.14) 0%, rgba(245,158,11,0.05) 100%)',
              border: '1px solid rgba(245,158,11,0.2)',
              marginBottom: 14,
              boxShadow: '0 8px 30px rgba(245,158,11,0.1)',
            }}>
              <CompanyLogo size={40} variant="login" />
            </div>
            <h1 style={{
              fontSize: '20px', fontWeight: 800,
              color: 'var(--text)', letterSpacing: '-0.4px',
              margin: 0, lineHeight: 1.25,
            }}>
              {branding.displayName}
            </h1>
            <p style={{ color: 'var(--text-3)', fontSize: '12px', marginTop: 5, letterSpacing: '0.03em' }}>
              {branding.tagline || branding.legalName}
            </p>
          </div>

          {/* ── Card ── */}
          <div style={{
            background: 'linear-gradient(160deg, rgba(12,21,38,0.97) 0%, rgba(9,17,32,0.99) 100%)',
            border: '1px solid rgba(24,38,64,0.95)',
            borderRadius: '24px',
            padding: '22px',
            boxShadow: '0 32px 80px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.025)',
            backdropFilter: 'blur(24px)',
          }}>

            {/* Tab switcher */}
            <div style={{
              display: 'flex', gap: '3px',
              background: 'rgba(7,12,24,0.7)',
              borderRadius: '13px', padding: '3px',
              marginBottom: '22px',
              border: '1px solid rgba(24,38,64,0.8)',
            }}>
              <button type="button" className={`nde-tab ${mode === 'passcode' ? 'nde-tab-active' : 'nde-tab-inactive'}`}
                onClick={() => switchMode('passcode')}>
                # Passcode
              </button>
              <button type="button" className={`nde-tab ${mode === 'password' ? 'nde-tab-active' : 'nde-tab-inactive'}`}
                onClick={() => switchMode('password')}>
                &#9679; Password
              </button>
            </div>

            {/* ═══════════════ PASSCODE PANEL ═══════════════ */}
            {mode === 'passcode' && (
              <div>
                {/* Heading */}
                <p style={{
                  textAlign: 'center', fontSize: 13, fontWeight: 600,
                  color: 'var(--text-3)', marginBottom: 18,
                  letterSpacing: '0.04em', textTransform: 'uppercase',
                }}>
                  Enter Passcode
                </p>

                {/* 6-dot indicator */}
                <div
                  className={shake ? 'pin-shake' : ''}
                  style={{ display: 'flex', justifyContent: 'center', gap: 15, marginBottom: 22 }}
                >
                  {Array.from({ length: PASSCODE_LENGTH }, (_, i) => {
                    const filled = i < digits.length;
                    const isNew  = filled && i === digits.length - 1;
                    return (
                      <div
                        key={i}
                        className={isNew ? 'dot-new' : ''}
                        style={{
                          width: 15, height: 15, borderRadius: '50%',
                          border: `2px solid ${filled ? '#f59e0b' : 'rgba(30,50,84,0.9)'}`,
                          background: filled
                            ? 'linear-gradient(135deg, #fcd34d, #f59e0b)'
                            : 'transparent',
                          boxShadow: filled ? '0 0 12px rgba(245,158,11,0.6)' : 'none',
                          transition: 'border-color 90ms, background 90ms, box-shadow 110ms',
                        }}
                      />
                    );
                  })}
                </div>

                {/* Keypad */}
                <div style={{
                  display: 'grid', gridTemplateColumns: 'repeat(3,1fr)',
                  gap: 8, marginBottom: 14,
                }}>
                  {KEYPAD.map((key) => {
                    const isAction = key === '⌫' || key === '✕';
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`key-btn${isAction ? ' key-btn-action' : ''}`}
                        onClick={() => handleKey(key)}
                        disabled={pcLoading}
                        aria-label={key === '⌫' ? 'Backspace' : key === '✕' ? 'Clear' : key}
                      >
                        {key}
                      </button>
                    );
                  })}
                </div>

                {/* Error */}
                {pcError && (
                  <div className="alert alert-error" style={{ padding: '8px 12px', fontSize: 13, marginBottom: 0 }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={{ flexShrink: 0 }}>
                      <circle cx="12" cy="12" r="10"/>
                      <line x1="15" y1="9" x2="9" y2="15"/>
                      <line x1="9" y1="9" x2="15" y2="15"/>
                    </svg>
                    <span>{pcError}</span>
                  </div>
                )}

                {pcLoading && (
                  <div style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    gap: 8, padding: '10px 0', color: 'var(--text-3)', fontSize: 13,
                  }}>
                    <div className="spinner" /> Verifying…
                  </div>
                )}
              </div>
            )}

            {/* ═══════════════ PASSWORD PANEL ═══════════════ */}
            {mode === 'password' && (
              <form onSubmit={handlePasswordSubmit} noValidate className="pw-panel"
                style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>

                <div className="form-group">
                  <label style={{
                    display: 'block', marginBottom: 6, fontSize: 11, fontWeight: 700,
                    letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-3)',
                  }}>Username</label>
                  <input
                    className="form-input"
                    type="text"
                    autoComplete="username"
                    autoFocus
                    placeholder="Enter your username"
                    value={pwForm.username}
                    onChange={e => { setPwForm(p => ({ ...p, username: e.target.value })); if (pwError) setPwError(''); }}
                    disabled={pwLoading}
                  />
                </div>

                <div className="form-group">
                  <label style={{
                    display: 'block', marginBottom: 6, fontSize: 11, fontWeight: 700,
                    letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--text-3)',
                  }}>Password</label>
                  <div style={{ position: 'relative' }}>
                    <input
                      className="form-input"
                      type={showPass ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={pwForm.password}
                      onChange={e => { setPwForm(p => ({ ...p, password: e.target.value })); if (pwError) setPwError(''); }}
                      disabled={pwLoading}
                      style={{ paddingRight: 56 }}
                    />
                    <button type="button" onClick={() => setShowPass(v => !v)} tabIndex={-1}
                      style={{
                        position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                        background: 'none', border: 'none', cursor: 'pointer',
                        color: 'var(--text-3)', fontSize: 12, fontWeight: 600, fontFamily: 'inherit',
                      }}>
                      {showPass ? 'Hide' : 'Show'}
                    </button>
                  </div>
                </div>

                {pwError && (
                  <div className="alert alert-error" style={{ padding: '8px 12px', fontSize: 13 }}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" style={{ flexShrink: 0 }}>
                      <circle cx="12" cy="12" r="10"/>
                      <line x1="15" y1="9" x2="9" y2="15"/>
                      <line x1="9" y1="9" x2="15" y2="15"/>
                    </svg>
                    <span>{pwError}</span>
                  </div>
                )}

                <button type="submit" disabled={pwLoading} className="btn btn-primary btn-lg"
                  style={{ width: '100%', marginTop: 2 }}>
                  {pwLoading ? (
                    <><div className="spinner" /> Signing in…</>
                  ) : (
                    <>Sign In
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                        <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>
                      </svg>
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          <p style={{
            textAlign: 'center', color: 'var(--text-3)',
            fontSize: '11.5px', marginTop: 18, letterSpacing: '0.01em',
          }}>
            &copy; 2026 NIOLLA Technology Solutions. All rights reserved.
          </p>
        </div>
      </div>
    </>
  );
}
