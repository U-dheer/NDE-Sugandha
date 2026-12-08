import { useEffect, useState, useCallback } from 'react';
import api from '../services/api';
import { useToast } from '../components/Toast';
import PrinterSetupPanel from '../components/PrinterSetupPanel';

function Toggle({ checked, onChange, label, color = 'var(--accent)' }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', userSelect: 'none' }}>
      <div
        onClick={() => onChange(!checked)}
        style={{
          width: 44, height: 24, borderRadius: 12, position: 'relative', flexShrink: 0,
          background: checked ? color : 'var(--surface-3, #334155)',
          transition: 'background 0.2s',
          cursor: 'pointer',
        }}
      >
        <div style={{
          position: 'absolute', top: 3, left: checked ? 23 : 3,
          width: 18, height: 18, borderRadius: '50%', background: '#fff',
          boxShadow: '0 1px 4px rgba(0,0,0,0.3)',
          transition: 'left 0.2s',
        }} />
      </div>
      <span style={{ fontSize: 14, color: 'var(--text-1)', fontWeight: 500 }}>{label}</span>
    </label>
  );
}

function SectionTitle({ icon, title, subtitle }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <span style={{ fontSize: 20 }}>{icon}</span>
        <span style={{ fontSize: 17, fontWeight: 700, color: 'var(--text-1)' }}>{title}</span>
      </div>
      {subtitle && <div style={{ fontSize: 13, color: 'var(--text-3)', paddingLeft: 30 }}>{subtitle}</div>}
    </div>
  );
}

export default function SystemSettings() {
  const { showToast } = useToast();

  const [settings, setSettings]       = useState({ time_lock_enabled: 'false', access_start: '08:00', access_end: '18:00' });
  const [users,    setUsers]           = useState([]);
  const [loading,  setLoading]         = useState(true);
  const [saving,   setSaving]          = useState(false);
  const [lockingId, setLockingId]      = useState(null);
  const [localStart, setLocalStart]    = useState('08:00');
  const [localEnd,   setLocalEnd]      = useState('18:00');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/settings');
      setSettings(data.settings || {});
      setUsers(data.users || []);
      setLocalStart(data.settings?.access_start || '08:00');
      setLocalEnd(data.settings?.access_end   || '18:00');
    } catch {
      showToast('Failed to load settings', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function toggleTimeLock(val) {
    setSaving(true);
    try {
      await api.patch('/settings', { time_lock_enabled: val });
      setSettings(s => ({ ...s, time_lock_enabled: String(val) }));
      showToast(val ? 'Time restriction enabled' : 'Time restriction disabled', 'success');
    } catch {
      showToast('Failed to update setting', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function saveTimeWindow() {
    setSaving(true);
    try {
      await api.patch('/settings', { access_start: localStart, access_end: localEnd });
      setSettings(s => ({ ...s, access_start: localStart, access_end: localEnd }));
      showToast('Access window saved', 'success');
    } catch {
      showToast('Failed to save window', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function toggleUserLock(user) {
    setLockingId(user.id);
    const newLocked = !user.is_locked;
    try {
      await api.patch(`/settings/users/${user.id}/lock`, { locked: newLocked });
      setUsers(prev => prev.map(u => u.id === user.id ? { ...u, is_locked: newLocked } : u));
      showToast(newLocked ? `${user.full_name} locked` : `${user.full_name} unlocked`, newLocked ? 'warning' : 'success');
    } catch {
      showToast('Failed to update user lock', 'error');
    } finally {
      setLockingId(null);
    }
  }

  const timeLockEnabled = settings.time_lock_enabled === 'true';
  const lockedCount     = users.filter(u => u.is_locked).length;

  function fmt12(t) {
    if (!t) return t;
    const [h, m] = t.split(':').map(Number);
    const suffix = h >= 12 ? 'PM' : 'AM';
    return `${(h % 12) || 12}:${String(m).padStart(2, '0')} ${suffix}`;
  }

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-3)' }}>Loading settings…</div>
    );
  }

  return (
    <div style={{ padding: '0 0 40px' }}>

      {/* ── Time Restriction Panel ── */}
      <div style={{
        background: 'var(--surface)', border: '1px solid var(--border)',
        borderRadius: 14, padding: 24, marginBottom: 24,
      }}>
        <SectionTitle
          icon="🕐"
          title="Access Time Window"
          subtitle="Restrict when sales reps and agents can log into the system. Admin and accountant accounts are never blocked."
        />

        <div style={{
          background: timeLockEnabled ? 'rgba(245,158,11,0.06)' : 'var(--surface-2, rgba(0,0,0,0.15))',
          border: `1px solid ${timeLockEnabled ? 'rgba(245,158,11,0.2)' : 'var(--border)'}`,
          borderRadius: 12, padding: '20px 20px',
          transition: 'all 0.2s',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16, marginBottom: timeLockEnabled ? 20 : 0 }}>
            <Toggle
              checked={timeLockEnabled}
              onChange={toggleTimeLock}
              label={timeLockEnabled ? 'Time restriction is ON' : 'Time restriction is OFF'}
              color="#f59e0b"
            />
            {timeLockEnabled && (
              <span style={{
                fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 20,
                background: 'rgba(245,158,11,0.15)', color: '#f59e0b',
                border: '1px solid rgba(245,158,11,0.3)',
              }}>
                ACTIVE · {fmt12(settings.access_start)} – {fmt12(settings.access_end)}
              </span>
            )}
          </div>

          {timeLockEnabled && (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-3)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Open Time (reps can login)
                </label>
                <input
                  type="time"
                  value={localStart}
                  onChange={e => setLocalStart(e.target.value)}
                  style={{
                    background: 'var(--bg-input)', border: '1px solid var(--border)',
                    borderRadius: 8, padding: '9px 12px', fontSize: 15, fontWeight: 600,
                    color: 'var(--text-1)', outline: 'none', cursor: 'pointer',
                  }}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', paddingBottom: 10, color: 'var(--text-3)', fontSize: 20, fontWeight: 300 }}>→</div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-3)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Close Time (system locks)
                </label>
                <input
                  type="time"
                  value={localEnd}
                  onChange={e => setLocalEnd(e.target.value)}
                  style={{
                    background: 'var(--bg-input)', border: '1px solid var(--border)',
                    borderRadius: 8, padding: '9px 12px', fontSize: 15, fontWeight: 600,
                    color: 'var(--text-1)', outline: 'none', cursor: 'pointer',
                  }}
                />
              </div>
              <button
                onClick={saveTimeWindow}
                disabled={saving}
                className="btn btn-primary"
                style={{ paddingBottom: 10, height: 40 }}
              >
                {saving ? 'Saving…' : 'Save Window'}
              </button>
            </div>
          )}
        </div>

        {timeLockEnabled && (
          <div style={{ marginTop: 12, padding: '10px 14px', background: 'var(--surface-2, rgba(0,0,0,0.2))', borderRadius: 8, fontSize: 12, color: 'var(--text-3)', lineHeight: 1.6 }}>
            <strong style={{ color: 'var(--text-2)' }}>How it works:</strong> Reps can only make API requests between <strong style={{ color: 'var(--text-1)' }}>{fmt12(settings.access_start)}</strong> and <strong style={{ color: 'var(--text-1)' }}>{fmt12(settings.access_end)}</strong> (Sri Lanka time).
            Outside that window they will see a lock screen. If close time is earlier than open time, the window is treated as overnight.
          </div>
        )}
      </div>

      {/* ── Bluetooth Printer Panel ── */}
      <div style={{
        background: 'var(--surface)', border: '1px solid var(--border)',
        borderRadius: 14, padding: 24, marginBottom: 24,
      }}>
        <SectionTitle
          icon="🖨️"
          title="Bluetooth Printer"
          subtitle="Link a Bluetooth thermal printer. Each device must be paired separately — link the printer on the device you will print from."
        />
        <PrinterSetupPanel />
      </div>

      {/* ── Rep Access Panel ── */}
      <div style={{
        background: 'var(--surface)', border: '1px solid var(--border)',
        borderRadius: 14, padding: 24,
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
          <SectionTitle
            icon="👥"
            title="Rep Access Control"
            subtitle="Manually lock or unlock a sales rep or agent. Locked users are immediately signed out."
          />
          {lockedCount > 0 && (
            <span style={{
              fontSize: 12, fontWeight: 700, padding: '4px 12px', borderRadius: 20,
              background: 'rgba(239,68,68,0.1)', color: '#ef4444',
              border: '1px solid rgba(239,68,68,0.25)', whiteSpace: 'nowrap',
            }}>
              {lockedCount} locked
            </span>
          )}
        </div>

        {users.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-3)', fontSize: 14 }}>
            No sales reps or agents found.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {users.map(u => {
              const isLocking = lockingId === u.id;
              return (
                <div key={u.id} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '14px 18px',
                  background: u.is_locked ? 'rgba(239,68,68,0.05)' : 'var(--surface-2, rgba(255,255,255,0.03))',
                  border: `1px solid ${u.is_locked ? 'rgba(239,68,68,0.2)' : 'var(--border)'}`,
                  borderRadius: 10, flexWrap: 'wrap', gap: 12,
                  transition: 'all 0.2s',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                    <div style={{
                      width: 38, height: 38, borderRadius: '50%', flexShrink: 0,
                      background: u.is_locked ? 'rgba(239,68,68,0.15)' : 'rgba(99,102,241,0.15)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 16,
                    }}>
                      {u.is_locked ? '🔒' : '👤'}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-1)', marginBottom: 2 }}>
                        {u.full_name || u.username}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="mono">@{u.username}</span>
                        <span style={{
                          padding: '1px 7px', borderRadius: 10,
                          background: u.role === 'sales_rep' ? 'rgba(59,130,246,0.12)' : 'rgba(16,185,129,0.12)',
                          color: u.role === 'sales_rep' ? '#93c5fd' : '#6ee7b7',
                          fontWeight: 600, fontSize: 10, textTransform: 'uppercase',
                        }}>
                          {u.role === 'sales_rep' ? 'Rep' : 'Agent'}
                        </span>
                        {!u.is_active && (
                          <span style={{
                            padding: '1px 7px', borderRadius: 10,
                            background: 'rgba(100,100,100,0.2)', color: 'var(--text-3)',
                            fontWeight: 600, fontSize: 10,
                          }}>INACTIVE</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                    {u.is_locked && (
                      <span style={{
                        fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20,
                        background: 'rgba(239,68,68,0.1)', color: '#ef4444',
                        border: '1px solid rgba(239,68,68,0.25)',
                      }}>
                        LOCKED
                      </span>
                    )}
                    <button
                      onClick={() => toggleUserLock(u)}
                      disabled={isLocking}
                      style={{
                        padding: '7px 18px', borderRadius: 8, fontSize: 13, fontWeight: 600,
                        cursor: isLocking ? 'not-allowed' : 'pointer',
                        border: `1px solid ${u.is_locked ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.4)'}`,
                        background: u.is_locked ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.1)',
                        color: u.is_locked ? '#6ee7b7' : '#fca5a5',
                        opacity: isLocking ? 0.5 : 1,
                        transition: 'all 0.15s',
                      }}
                    >
                      {isLocking ? '…' : u.is_locked ? '🔓 Unlock' : '🔒 Lock'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
