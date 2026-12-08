import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { reportsApi } from '../services/day10';
import RepBottomNav from '../components/RepBottomNav';
import CompanyLogo from '../components/CompanyLogo';
import { RepSyncStaleBanner, RepSyncRefreshButton } from '../components/RepSyncStatusBar';
import SyncQueueBadge from '../components/SyncQueueBadge';
import OfflineEmptyState from '../components/OfflineEmptyState';
import { isOfflineError } from '../offline/offlineErrors';
import { isPushSupported, getPushStatus, enablePushNotifications, disablePushNotifications } from '../offline/pushNotifications';
import { useRepSyncRefresh } from '../offline/useRepSyncRefresh';
import { useToast } from '../components/Toast';

const LK = 'Asia/Colombo';
function todayLK() {
  return new Date().toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', timeZone: LK });
}
function timeLK() {
  return new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: LK });
}
function fmtDateShort(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', timeZone: LK });
}
function fmtMoney(n) {
  return 'Rs. ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}
function isOverdue(dateStr) {
  if (!dateStr) return false;
  return new Date(dateStr).toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10);
}
function todayISO() { return new Date().toISOString().slice(0, 10); }

export default function RepDashboard() {
  const { user } = useAuth();
  const navigate  = useNavigate();
  const showToast = useToast();
  const { syncStatus, refreshing, refresh } = useRepSyncRefresh();

  useEffect(() => {
    const onPullUpdated = (e) => {
      const p = e.detail || {};
      const parts = [];
      if (p.priceChanges) parts.push('prices');
      if (p.stockChanges) parts.push('stock');
      if (p.shopChanges) parts.push('shop credit');
      if (p.loadingSheetChanges) parts.push('loading sheets');
      if (p.unloadingChanges) parts.push('unloadings');
      if (p.poChanges) parts.push('purchase orders');
      if (parts.length) {
        showToast(`Updated ${parts.join(', ')} from server`);
      }
    };
    window.addEventListener('vdrex:pullUpdated', onPullUpdated);
    return () => window.removeEventListener('vdrex:pullUpdated', onPullUpdated);
  }, [showToast]);

  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [offlineFailed, setOfflineFailed] = useState(false);
  const [time,    setTime]    = useState(timeLK());
  const [repReturns, setRepReturns] = useState([]);
  const [agingRows,  setAgingRows]  = useState(null);
  const [todayAdvance, setTodayAdvance] = useState(null);
  const [agingExpanded, setAgingExpanded] = useState(false);

  // Reminders
  const [reminders, setReminders]         = useState([]);
  const [showAddReminder, setShowAddReminder] = useState(false);
  const [rTitle, setRTitle]               = useState('');
  const [rDate,  setRDate]                = useState(todayISO());
  const [rSaving, setRSaving]             = useState(false);

  // Push notifications
  const [pushSupported, setPushSupported] = useState(false);
  const [pushEnabled,   setPushEnabled]   = useState(false);
  const [pushLoading,   setPushLoading]   = useState(false);

  // Notes & Messages
  const [notes,         setNotes]         = useState([]);
  const [noteTab,       setNoteTab]       = useState('personal'); // personal | admin | shop
  const [showAddNote,   setShowAddNote]   = useState(false);
  const [noteContent,   setNoteContent]   = useState('');
  const [noteShopId,    setNoteShopId]    = useState('');
  const [noteSaving,    setNoteSaving]    = useState(false);

  useEffect(() => {
    api.get('/rep/dashboard')
      .then(r => setData(r.data))
      .catch((err) => {
        setOfflineFailed(isOfflineError(err));
        setData({ success: false });
      })
      .finally(() => setLoading(false));
    const t = setInterval(() => setTime(timeLK()), 30000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    api.get('/rep/shop-returns', { params: { limit: 5 } })
      .then(r => setRepReturns(r.data?.returns || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    api.get('/rep/reminders')
      .then(r => setReminders(r.data?.reminders || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    isPushSupported().then(supported => {
      setPushSupported(supported);
      if (supported) getPushStatus().then(setPushEnabled);
    });
  }, []);

  useEffect(() => {
    api.get('/rep/notes')
      .then(r => setNotes(r.data?.notes || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    reportsApi.agingShopWise({})
      .then(r => setAgingRows(r.data?.report || []))
      .catch(() => setAgingRows([]));
  }, []);

  useEffect(() => {
    api.get('/rep/cash-advances')
      .then(r => setTodayAdvance(r.data?.today || null))
      .catch(() => {});
  }, []);

  async function addReminder() {
    if (!rTitle.trim() || !rDate) return;
    setRSaving(true);
    try {
      const res = await api.post('/rep/reminders', { title: rTitle.trim(), reminderDate: rDate });
      setReminders(prev => [...prev, res.data.reminder].sort((a, b) => a.reminder_date.localeCompare(b.reminder_date)));
      setRTitle(''); setRDate(todayISO()); setShowAddReminder(false);
    } catch { /* ignore */ }
    finally { setRSaving(false); }
  }

  async function toggleReminder(id, isDone) {
    try {
      await api.patch(`/rep/reminders/${id}`, { isDone });
      setReminders(prev => prev.map(r => r.id === id ? { ...r, is_done: isDone } : r));
    } catch { /* ignore */ }
  }

  async function deleteReminder(id) {
    try {
      await api.delete(`/rep/reminders/${id}`);
      setReminders(prev => prev.filter(r => r.id !== id));
    } catch { /* ignore */ }
  }

  async function togglePush() {
    setPushLoading(true);
    try {
      if (pushEnabled) {
        await disablePushNotifications();
        setPushEnabled(false);
      } else {
        await enablePushNotifications();
        setPushEnabled(true);
      }
    } catch (err) {
      alert(err.message || 'Could not change notification setting');
    } finally {
      setPushLoading(false);
    }
  }

  async function addNote() {
    if (!noteContent.trim()) return;
    if (noteTab === 'shop' && !noteShopId) return;
    setNoteSaving(true);
    try {
      const res = await api.post('/rep/notes', {
        type: noteTab,
        content: noteContent.trim(),
        shopId: noteTab === 'shop' ? parseInt(noteShopId, 10) : undefined,
      });
      setNotes(prev => [res.data.note, ...prev]);
      setNoteContent(''); setNoteShopId(''); setShowAddNote(false);
    } catch { /* ignore */ }
    finally { setNoteSaving(false); }
  }

  async function deleteNote(id) {
    try {
      await api.delete(`/rep/notes/${id}`);
      setNotes(prev => prev.filter(n => n.id !== id));
    } catch { /* ignore */ }
  }

  const overdue  = (data?.todayShops || []).filter(s => isOverdue(s.next_visit_date));
  const dueToday = (data?.todayShops || []).filter(s => !isOverdue(s.next_visit_date));
  const sum = data?.todaySummary || {};

  const todayStr = todayISO();
  const dueReminders      = reminders.filter(r => !r.is_done && r.reminder_date <= todayStr);
  const upcomingReminders = reminders.filter(r => !r.is_done && r.reminder_date > todayStr);
  const doneReminders     = reminders.filter(r => r.is_done);

  async function handleRefreshData() {
    if (refreshing) return;
    try {
      const result = await refresh();
      if (!result) {
        showToast('Cannot refresh while offline', 'error');
        return;
      }
      showToast(
        `Data refreshed — ${result.routes} routes, ${result.shops} shops`,
        'success'
      );
    } catch {
      showToast('Refresh failed — try again', 'error');
    }
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', paddingBottom: 72 }}>

      {/* ── Header ── */}
      <div style={{
        background: 'linear-gradient(135deg, #0f2744 0%, #1a3a6b 60%, #1e4d8c 100%)',
        padding: '10px 14px 8px',
      }}>
        {/* Dashboard switch button — visible to all roles */}
        <div style={{ marginBottom: 8 }}>
          <button
            onClick={() => navigate('/dashboard')}
            style={{
              background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)',
              color: 'rgba(255,255,255,0.85)', borderRadius: 8, padding: '5px 12px',
              fontSize: 11, fontWeight: 600, cursor: 'pointer',
              display: 'inline-flex', alignItems: 'center', gap: 5,
            }}
          >
            ⊞ Main Dashboard
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <CompanyLogo size={28} style={{ marginBottom: 4 }} />
            <div style={{ color: '#fff', fontSize: 15, fontWeight: 800, marginTop: 1 }}>
              Hi, {user?.full_name?.split(' ')[0] || user?.username} 👋
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3 }}>
              <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 10 }}>{todayLK()}</div>
              {data?.repNumber && (
                <span style={{ fontSize: 9, fontWeight: 800, color: '#f5a623', background: 'rgba(245,166,35,0.15)', border: '1px solid rgba(245,166,35,0.35)', borderRadius: 4, padding: '1px 6px', fontFamily: 'monospace', letterSpacing: 1 }}>
                  REP #{data.repNumber}
                </span>
              )}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ color: '#f5a623', fontSize: 18, fontWeight: 800 }}>{time}</div>
            <div style={{ color: 'rgba(255,255,255,0.4)', fontSize: 9 }}>Sri Lanka</div>
            <RepSyncRefreshButton
              syncStatus={syncStatus}
              refreshing={refreshing}
              onRefresh={handleRefreshData}
            />
            <SyncQueueBadge />
          </div>
        </div>

        {/* Visit progress */}
        <div style={{ marginTop: 7, display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1, height: 3, background: 'rgba(255,255,255,0.15)', borderRadius: 10, overflow: 'hidden' }}>
            {(data?.todayShops || []).length > 0 && (
              <div style={{
                height: '100%',
                width: `${Math.min(100, (overdue.length / (data?.todayShops || []).length) * 100)}%`,
                background: overdue.length > 0 ? '#ef4444' : '#10b981', borderRadius: 10,
              }} />
            )}
          </div>
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.65)', whiteSpace: 'nowrap' }}>
            {(data?.todayShops || []).length} shops
            {overdue.length > 0 && <span style={{ color: '#fca5a5', marginLeft: 5 }}>· {overdue.length} overdue</span>}
          </div>
        </div>
      </div>

      <RepSyncStaleBanner
        syncStatus={syncStatus}
        refreshing={refreshing}
        onRefresh={handleRefreshData}
      />

      {/* ── 4 KPI chips ── */}
      <div style={{ padding: '7px 10px', display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 5 }}>
        {[
          { label: 'Invoices',   value: sum.invoiceCount ?? 0,       color: '#1e4d8c', sub: sum.totalInvoiced ? fmtMoney(sum.totalInvoiced) : 'Rs 0' },
          { label: 'Cash',       value: fmtMoney(sum.cashCollected), color: '#16a34a', sub: 'collected' },
          { label: 'Van Stock',  value: data?.vanStock?.productCount ?? 0, color: '#7c3aed', sub: `${data?.vanStock?.totalQty ?? 0} u` },
          { label: 'Pre-Orders', value: data?.pendingPreOrders ?? 0, color: data?.pendingPreOrders > 0 ? '#f59e0b' : '#64748b', sub: 'pending' },
        ].map(k => (
          <div key={k.label} style={{
            background: '#fff', borderRadius: 8, padding: '6px 4px',
            borderTop: `2px solid ${k.color}`, textAlign: 'center',
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}>
            <div style={{ fontSize: 9, color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.2 }}>{k.label}</div>
            <div style={{ fontSize: 14, fontWeight: 800, color: k.color, marginTop: 1, lineHeight: 1 }}>{k.value}</div>
            <div style={{ fontSize: 8, color: '#94a3b8', marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{k.sub}</div>
          </div>
        ))}
      </div>

      {/* ── Report quick actions ── */}
      <div style={{ padding: '0 10px 6px', display: 'flex', gap: 8 }}>
        <button
          onClick={() => navigate('/rep/monthly-summary')}
          style={{
            flex: 1, display: 'flex', alignItems: 'center', gap: 8,
            background: 'linear-gradient(135deg, #4c1d95 0%, #7c3aed 100%)',
            border: 'none', borderRadius: 10, padding: '9px 12px',
            cursor: 'pointer', textAlign: 'left',
          }}
        >
          <span style={{ fontSize: 18 }}>📅</span>
          <div>
            <div style={{ color: '#fff', fontWeight: 800, fontSize: 12, lineHeight: 1.2 }}>Monthly Summary</div>
            <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10, marginTop: 1 }}>Full month PDF / Excel</div>
          </div>
          <span style={{ marginLeft: 'auto', color: 'rgba(255,255,255,0.4)', fontSize: 14 }}>›</span>
        </button>
      </div>

      <div style={{ padding: '0 10px 6px', display: 'flex', gap: 8 }}>
        <button
          onClick={() => navigate('/rep/end-of-day', { state: { view: 'dcr' } })}
          style={{
            flex: 1, display: 'flex', alignItems: 'center', gap: 8,
            background: 'linear-gradient(135deg, #0f2744 0%, #1e4d8c 100%)',
            border: 'none', borderRadius: 10, padding: '9px 12px',
            cursor: 'pointer', textAlign: 'left',
          }}
        >
          <span style={{ fontSize: 18 }}>📋</span>
          <div>
            <div style={{ color: '#fff', fontWeight: 800, fontSize: 12, lineHeight: 1.2 }}>Daily Call Report</div>
            <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10, marginTop: 1 }}>Download / Print today's DCR</div>
          </div>
          <span style={{ marginLeft: 'auto', color: 'rgba(255,255,255,0.4)', fontSize: 14 }}>›</span>
        </button>
        <button
          onClick={() => navigate('/rep/end-of-day')}
          style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: 2, background: '#fff', border: '1.5px solid #e2e8f0',
            borderRadius: 10, padding: '9px 12px', cursor: 'pointer', minWidth: 60,
            boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          }}
        >
          <span style={{ fontSize: 16 }}>✅</span>
          <span style={{ fontSize: 9, fontWeight: 700, color: '#0f2744' }}>EOD</span>
        </button>
      </div>

      {/* ── Today's Float ── */}
      {todayAdvance && (
        <div style={{ padding: '0 10px 6px' }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10,
            background: 'linear-gradient(135deg, #1e3a5f 0%, #1e4d8c 100%)',
            borderRadius: 10, padding: '10px 14px',
          }}>
            <span style={{ fontSize: 18 }}>💰</span>
            <div style={{ flex: 1 }}>
              <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1 }}>Today's Opening Float</div>
              <div style={{ color: '#fff', fontWeight: 800, fontSize: 15, marginTop: 1 }}>
                Rs. {Number(todayAdvance.amount).toLocaleString('en-LK', { minimumFractionDigits: 2 })}
              </div>
              {todayAdvance.notes && <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: 10, marginTop: 1 }}>{todayAdvance.notes}</div>}
            </div>
            <span style={{
              fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 20,
              background: 'rgba(52,211,153,0.2)', color: '#34d399', border: '1px solid rgba(52,211,153,0.3)',
            }}>Issued</span>
          </div>
        </div>
      )}

      {/* ── Quick Access: Cash Handover + My Orders ── */}
      <div style={{ padding: '0 10px 6px', display: 'flex', gap: 8 }}>
        <button
          onClick={() => navigate('/rep/handover')}
          style={{
            flex: 1, display: 'flex', alignItems: 'center', gap: 10,
            background: 'linear-gradient(135deg, #064e3b 0%, #065f46 100%)',
            border: 'none', borderRadius: 10, padding: '10px 14px',
            cursor: 'pointer', textAlign: 'left',
          }}
        >
          <span style={{ fontSize: 20 }}>💵</span>
          <div style={{ flex: 1 }}>
            <div style={{ color: '#fff', fontWeight: 800, fontSize: 12, lineHeight: 1.2 }}>Cash & Cheque Handover</div>
            <div style={{ color: 'rgba(255,255,255,0.55)', fontSize: 10, marginTop: 1 }}>Submit daily collections to accounts</div>
          </div>
          <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: 14 }}>›</span>
        </button>
        <button
          onClick={() => navigate('/rep/my-orders')}
          style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: 2, background: 'linear-gradient(135deg, #065f46 0%, #059669 100%)',
            border: 'none', borderRadius: 10, padding: '10px 12px', cursor: 'pointer', minWidth: 60,
          }}
        >
          <span style={{ fontSize: 18 }}>🛒</span>
          <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', textAlign: 'center', lineHeight: 1.2 }}>My Orders</span>
        </button>
        <button
          onClick={() => navigate('/rep/return-stock')}
          style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: 2, background: 'linear-gradient(135deg, #7c2d12 0%, #c2410c 100%)',
            border: 'none', borderRadius: 10, padding: '10px 12px', cursor: 'pointer', minWidth: 60,
          }}
        >
          <span style={{ fontSize: 18 }}>↩️</span>
          <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', textAlign: 'center', lineHeight: 1.2 }}>Returns</span>
        </button>
        <button
          onClick={() => navigate('/rep/missed-calls')}
          style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            gap: 2, background: 'linear-gradient(135deg, #991b1b 0%, #ef4444 100%)',
            border: 'none', borderRadius: 10, padding: '10px 12px', cursor: 'pointer', minWidth: 60,
          }}
        >
          <span style={{ fontSize: 18 }}>📵</span>
          <span style={{ fontSize: 9, fontWeight: 800, color: '#fff', textAlign: 'center', lineHeight: 1.2 }}>Missed Calls</span>
        </button>
      </div>

      {/* ── Reminders (due + upcoming) ── */}
      {(dueReminders.length > 0 || upcomingReminders.length > 0 || showAddReminder) && (
        <Section
          title="Reminders"
          badge={dueReminders.length > 0 ? { text: `${dueReminders.length} due`, color: '#ef4444' } : null}
          action={{ label: '+ Add', onClick: () => setShowAddReminder(v => !v) }}
        >
          {/* Push notification toggle */}
          {pushSupported && (
            <button
              onClick={togglePush}
              disabled={pushLoading}
              style={{
                width: '100%', marginBottom: 8, padding: '7px 10px',
                borderRadius: 8, border: `1.5px solid ${pushEnabled ? '#16a34a' : '#e2e8f0'}`,
                background: pushEnabled ? 'rgba(22,163,74,0.08)' : '#f8fafc',
                color: pushEnabled ? '#16a34a' : '#64748b',
                fontSize: 11, fontWeight: 700, cursor: pushLoading ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
              }}
            >
              {pushLoading ? '…' : pushEnabled ? '🔔 Notifications ON — tap to turn off' : '🔕 Notifications OFF — tap to turn on'}
            </button>
          )}
          {showAddReminder && (
            <div style={{ background: '#fff', borderRadius: 8, padding: '8px 10px', marginBottom: 5, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
              <input
                placeholder="Reminder title…"
                value={rTitle}
                onChange={e => setRTitle(e.target.value)}
                style={{ width: '100%', padding: '6px 9px', borderRadius: 7, border: '1.5px solid #e2e8f0', background: '#f8fafc', color: '#0f172a', fontSize: 12, outline: 'none', marginBottom: 5, boxSizing: 'border-box' }}
              />
              <div style={{ display: 'flex', gap: 5 }}>
                <input type="date" value={rDate} onChange={e => setRDate(e.target.value)}
                  style={{ flex: 1, padding: '5px 9px', borderRadius: 7, border: '1.5px solid #e2e8f0', background: '#f8fafc', color: '#0f172a', fontSize: 12, outline: 'none' }} />
                <button onClick={addReminder} disabled={rSaving || !rTitle.trim()}
                  style={{ padding: '5px 12px', borderRadius: 7, border: 'none', background: rTitle.trim() ? '#0f2744' : '#94a3b8', color: '#fff', fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>
                  {rSaving ? '…' : 'Save'}
                </button>
                <button onClick={() => setShowAddReminder(false)}
                  style={{ padding: '5px 9px', borderRadius: 7, border: '1px solid #e2e8f0', background: 'transparent', color: '#64748b', fontSize: 12, cursor: 'pointer' }}>✕</button>
              </div>
            </div>
          )}
          {dueReminders.map(r => <MiniReminderCard key={r.id} r={r} accent="#ef4444" onToggle={toggleReminder} onDelete={deleteReminder} today={todayStr} />)}
          {upcomingReminders.slice(0, 3).map(r => <MiniReminderCard key={r.id} r={r} accent="#1e4d8c" onToggle={toggleReminder} onDelete={deleteReminder} today={todayStr} />)}
        </Section>
      )}

      {/* Add reminder button + push toggle if no reminders */}
      {dueReminders.length === 0 && upcomingReminders.length === 0 && !showAddReminder && (
        <div style={{ padding: '5px 10px 0', display: 'flex', flexDirection: 'column', gap: 5 }}>
          <button onClick={() => setShowAddReminder(true)}
            style={{
              width: '100%', padding: '6px', borderRadius: 8, border: '1.5px dashed #cbd5e1',
              background: 'transparent', color: '#64748b', fontSize: 11, fontWeight: 600, cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
            }}>
            + Add Reminder
          </button>
          {pushSupported && (
            <button
              onClick={togglePush}
              disabled={pushLoading}
              style={{
                width: '100%', padding: '6px', borderRadius: 8,
                border: `1.5px solid ${pushEnabled ? '#16a34a' : '#e2e8f0'}`,
                background: pushEnabled ? 'rgba(22,163,74,0.08)' : 'transparent',
                color: pushEnabled ? '#16a34a' : '#64748b',
                fontSize: 11, fontWeight: 600, cursor: pushLoading ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
              }}>
              {pushLoading ? '…' : pushEnabled ? '🔔 Notifications ON' : '🔕 Notifications OFF'}
            </button>
          )}
        </div>
      )}

      {/* ── Today's Journey ── */}
      <Section
        title="Today's Journey"
        action={{ label: 'All Routes →', onClick: () => navigate('/rep/routes') }}
      >
        {loading && <div style={{ textAlign: 'center', padding: 16, color: '#64748b', fontSize: 13 }}>Loading…</div>}

        {!loading && offlineFailed && (
          <div style={{ background: '#fff', borderRadius: 8, overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
            <OfflineEmptyState message="You are offline. Dashboard stats will update when you reconnect." />
          </div>
        )}

        {!loading && !offlineFailed && (data?.todayShops || []).length === 0 && (
          <div style={{ background: '#fff', borderRadius: 8, padding: '10px', textAlign: 'center', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
            <div style={{ fontSize: 18, marginBottom: 3 }}>🎉</div>
            <div style={{ fontWeight: 700, color: '#0f172a', fontSize: 12 }}>No visits today</div>
          </div>
        )}

        {overdue.length > 0 && (
          <div style={{ fontSize: 10, fontWeight: 700, color: '#ef4444', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 4 }}>⚠ Overdue</div>
        )}
        {overdue.map(s => <CompactShopCard key={s.id} shop={s} overdue navigate={navigate} />)}

        {dueToday.length > 0 && overdue.length > 0 && (
          <div style={{ fontSize: 10, fontWeight: 700, color: '#f59e0b', letterSpacing: 1, textTransform: 'uppercase', margin: '6px 0 4px' }}>Today</div>
        )}
        {dueToday.map(s => <CompactShopCard key={s.id} shop={s} overdue={false} navigate={navigate} />)}
      </Section>

      {/* ── Recent returns ── */}
      {repReturns.length > 0 && (
        <Section
          title="Recent Returns"
          action={{ label: 'All →', onClick: () => navigate('/rep/returns') }}
        >
          {repReturns.map(r => (
            <div key={r.id} style={{
              background: '#fff', borderRadius: 8, padding: '7px 10px', marginBottom: 4,
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
            }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 11, color: '#0f2744' }} className="mono">{r.return_number}</div>
                <div style={{ fontSize: 10, color: '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {r.shop_name} · {r.created_at?.slice(0, 10)}
                </div>
              </div>
              <div style={{ fontWeight: 800, fontSize: 11, flexShrink: 0, color: '#0f2744' }}>{fmtMoney(r.total_amount)}</div>
            </div>
          ))}
        </Section>
      )}

      {/* ── Today's Invoices ── */}
      {(data?.todayInvoices || []).length > 0 && (
        <Section title={`Today's Invoices (${data.todayInvoices.length})`}>
          {data.todayInvoices.map(inv => (
            <div key={inv.id} onClick={() => navigate(`/invoices/${inv.id}`)}
              style={{
                background: '#fff', borderRadius: 8, padding: '7px 10px', marginBottom: 4, cursor: 'pointer',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
              }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 11 }}>{inv.invoice_number}</div>
                <div style={{ fontSize: 10, color: '#64748b', marginTop: 1 }}>{inv.shop_name} · {inv.payment_type}</div>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <div style={{ fontWeight: 800, fontSize: 12, color: '#0f2744' }}>{fmtMoney(inv.total_amount)}</div>
                <div style={{ fontSize: 9, color: inv.status === 'paid' ? '#16a34a' : inv.status === 'partial' ? '#f59e0b' : '#ef4444', fontWeight: 700, marginTop: 1 }}>
                  {inv.status === 'paid' ? 'Paid' : inv.status === 'partial' ? 'Partial' : 'Unpaid'}
                </div>
              </div>
            </div>
          ))}
        </Section>
      )}

      {/* Done reminders (collapsed) */}
      {doneReminders.length > 0 && (
        <Section title={`Done (${doneReminders.length})`}>
          {doneReminders.slice(0, 3).map(r => (
            <MiniReminderCard key={r.id} r={r} accent="#94a3b8" done onToggle={toggleReminder} onDelete={deleteReminder} today={todayStr} />
          ))}
        </Section>
      )}

      {/* ── Outstanding Aging Report ── */}
      {agingRows !== null && (
        <Section
          title={`Outstanding Aging${agingRows.length > 0 ? ` (${agingRows.length})` : ''}`}
          badge={agingRows.length > 0 ? { text: `${agingRows.length} invoices`, color: '#1e4d8c' } : null}
          action={{ label: agingExpanded ? 'Collapse' : 'Expand', onClick: () => setAgingExpanded(v => !v) }}
        >
          {agingRows.length === 0 ? (
            <div style={{ background: '#fff', borderRadius: 8, padding: '10px', textAlign: 'center', boxShadow: '0 1px 3px rgba(0,0,0,0.06)', fontSize: 12, color: '#64748b' }}>
              No outstanding invoices
            </div>
          ) : (
            <>
              <div style={{ background: '#fff', borderRadius: 8, padding: '7px 10px', marginBottom: 4, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: '#64748b', fontWeight: 600, marginBottom: 4 }}>
                  <span>Total outstanding invoices</span>
                  <span style={{ color: '#0f2744', fontWeight: 800 }}>
                    Rs {agingRows.reduce((s, r) => s + Number(r.balance_due || 0), 0).toLocaleString('en-LK', { minimumFractionDigits: 0 })}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {[
                    { label: '0–14d', min: 0, max: 14, color: '#16a34a' },
                    { label: '15–28d', min: 15, max: 28, color: '#d97706' },
                    { label: '29–45d', min: 29, max: 45, color: '#ea580c' },
                    { label: '46+d', min: 46, max: Infinity, color: '#dc2626' },
                  ].map(b => {
                    const cnt = agingRows.filter(r => Number(r.days_old) >= b.min && Number(r.days_old) <= b.max).length;
                    return cnt > 0 ? (
                      <span key={b.label} style={{ background: b.color, color: '#fff', borderRadius: 20, padding: '2px 7px', fontSize: 9, fontWeight: 700 }}>
                        {b.label}: {cnt}
                      </span>
                    ) : null;
                  })}
                </div>
              </div>
              {agingExpanded && agingRows.map((r, i) => {
                const daysOld = Number(r.days_old || 0);
                const borderColor = daysOld >= 46 ? '#dc2626' : daysOld >= 29 ? '#ea580c' : daysOld >= 15 ? '#d97706' : '#16a34a';
                const today = new Date().toISOString().slice(0, 10);
                const overdue = r.due_date && String(r.due_date).slice(0, 10) < today;
                return (
                  <div key={i} style={{
                    background: '#fff', borderLeft: `3px solid ${borderColor}`,
                    borderRadius: 8, padding: '6px 10px', marginBottom: 3,
                    boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, fontSize: 11, color: '#0f2744', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.shop_name}</div>
                        <div style={{ fontSize: 9, color: '#64748b', marginTop: 1 }}>
                          {r.route_name} · <span className="mono">{r.invoice_number}</span>
                        </div>
                        <div style={{ fontSize: 9, color: overdue ? '#dc2626' : '#94a3b8', marginTop: 1 }}>
                          {overdue ? '⚠ ' : ''}Due: {r.due_date}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0, marginLeft: 8 }}>
                        <div style={{ fontWeight: 800, fontSize: 12, color: '#0f2744' }}>
                          {fmtMoney(r.balance_due)}
                        </div>
                        <div style={{ fontSize: 9, fontWeight: 700, color: borderColor, marginTop: 1 }}>{daysOld}d old</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </Section>
      )}

      {/* ── Messages & Notes ── */}
      <Section
        title="Messages & Notes"
        action={{ label: showAddNote ? '✕ Close' : '+ New', onClick: () => { setShowAddNote(v => !v); setNoteContent(''); setNoteShopId(''); } }}
      >
        {/* Type tabs */}
        <div style={{ display: 'flex', gap: 5, marginBottom: 8 }}>
          {[
            { key: 'personal', label: '📝 Personal' },
            { key: 'admin',    label: '📨 To Admin'  },
            { key: 'shop',     label: '🏪 Shop'      },
          ].map(t => (
            <button key={t.key} onClick={() => setNoteTab(t.key)} style={{
              flex: 1, padding: '5px 0', borderRadius: 7, border: 'none', cursor: 'pointer',
              background: noteTab === t.key ? '#0f2744' : '#f1f5f9',
              color: noteTab === t.key ? '#fff' : '#64748b',
              fontSize: 10, fontWeight: 700,
            }}>{t.label}</button>
          ))}
        </div>

        {/* Add form */}
        {showAddNote && (
          <div style={{ background: '#fff', borderRadius: 8, padding: '8px 10px', marginBottom: 8, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
            {noteTab === 'admin' && (
              <div style={{ fontSize: 10, color: '#1e4d8c', fontWeight: 600, marginBottom: 6, background: '#eff6ff', borderRadius: 5, padding: '4px 8px' }}>
                📨 This message will be visible to Admin
              </div>
            )}
            {noteTab === 'shop' && (
              <select
                value={noteShopId}
                onChange={e => setNoteShopId(e.target.value)}
                style={{ width: '100%', padding: '6px 9px', borderRadius: 7, border: '1.5px solid #e2e8f0', background: '#f8fafc', color: '#0f172a', fontSize: 12, outline: 'none', marginBottom: 5, boxSizing: 'border-box' }}
              >
                <option value="">Select shop…</option>
                {(data?.todayShops || []).map(s => (
                  <option key={s.id} value={s.id}>{s.name}{s.shop_number ? ` #${s.shop_number}` : ''}</option>
                ))}
              </select>
            )}
            <textarea
              rows={3}
              placeholder={noteTab === 'admin' ? 'Write a message to admin…' : noteTab === 'shop' ? 'Write a note about this shop…' : 'Write a personal note…'}
              value={noteContent}
              onChange={e => setNoteContent(e.target.value)}
              style={{ width: '100%', padding: '6px 9px', borderRadius: 7, border: '1.5px solid #e2e8f0', background: '#f8fafc', color: '#0f172a', fontSize: 12, outline: 'none', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5, boxSizing: 'border-box', marginBottom: 5 }}
            />
            <div style={{ display: 'flex', gap: 5 }}>
              <button
                onClick={addNote}
                disabled={noteSaving || !noteContent.trim() || (noteTab === 'shop' && !noteShopId)}
                style={{ flex: 1, padding: '6px', borderRadius: 7, border: 'none', background: noteContent.trim() ? '#0f2744' : '#94a3b8', color: '#fff', fontWeight: 700, fontSize: 11, cursor: 'pointer' }}
              >{noteSaving ? '…' : 'Save'}</button>
              <button onClick={() => setShowAddNote(false)} style={{ padding: '6px 12px', borderRadius: 7, border: '1px solid #e2e8f0', background: 'transparent', color: '#64748b', fontSize: 12, cursor: 'pointer' }}>✕</button>
            </div>
          </div>
        )}

        {/* Notes list */}
        {notes.filter(n => n.type === noteTab).length === 0 ? (
          <div style={{ textAlign: 'center', padding: '12px 0', color: '#94a3b8', fontSize: 11 }}>
            No {noteTab === 'admin' ? 'messages to admin' : noteTab === 'shop' ? 'shop notes' : 'personal notes'} yet
          </div>
        ) : (
          notes.filter(n => n.type === noteTab).map(n => (
            <div key={n.id} style={{
              background: '#fff', borderRadius: 8, padding: '8px 10px', marginBottom: 5,
              boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
              borderLeft: `3px solid ${noteTab === 'admin' ? '#1e4d8c' : noteTab === 'shop' ? '#f59e0b' : '#16a34a'}`,
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  {n.shop_name && (
                    <div style={{ fontSize: 9, fontWeight: 700, color: '#f59e0b', letterSpacing: 0.5, marginBottom: 2 }}>
                      🏪 {n.shop_name}{n.shop_number ? ` #${n.shop_number}` : ''}
                    </div>
                  )}
                  <div style={{ fontSize: 12, color: '#0f172a', lineHeight: 1.4, wordBreak: 'break-word' }}>{n.content}</div>
                  <div style={{ fontSize: 9, color: '#94a3b8', marginTop: 3 }}>
                    {new Date(n.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Colombo', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}
                    {n.type === 'admin' && (
                      <span style={{ marginLeft: 6, fontWeight: 700, color: n.is_read ? '#16a34a' : '#f59e0b' }}>
                        {n.is_read ? '✓ Read' : '⏳ Pending'}
                      </span>
                    )}
                  </div>
                </div>
                <button onClick={() => deleteNote(n.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', fontSize: 14, flexShrink: 0, padding: '0 2px' }}>✕</button>
              </div>
            </div>
          ))
        )}
      </Section>

      <RepBottomNav active="" />
    </div>
  );
}

/* ── Section wrapper ─────────────────────────────────────────── */
function Section({ title, badge, action, children }) {
  return (
    <div style={{ padding: '8px 10px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ fontWeight: 800, fontSize: 12, color: '#0f172a' }}>{title}</span>
          {badge && (
            <span style={{ background: badge.color, color: '#fff', borderRadius: 20, padding: '1px 6px', fontSize: 9, fontWeight: 700 }}>
              {badge.text}
            </span>
          )}
        </div>
        {action && (
          <button onClick={action.onClick}
            style={{ background: 'transparent', border: 'none', color: '#1e4d8c', fontSize: 11, fontWeight: 700, cursor: 'pointer', padding: 0 }}>
            {action.label}
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

/* ── Compact shop visit card ─────────────────────────────────── */
function CompactShopCard({ shop, overdue, navigate }) {
  return (
    <div style={{
      background: '#fff',
      borderLeft: `3px solid ${overdue ? '#ef4444' : '#f5a623'}`,
      borderRadius: 8, padding: '7px 10px', marginBottom: 4,
      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
    }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 12, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {shop.name}
          </div>
          {shop.shop_number && (
            <span style={{ fontSize: 9, fontWeight: 800, color: '#1e4d8c', background: 'rgba(30,77,140,0.08)', border: '1px solid rgba(30,77,140,0.18)', borderRadius: 4, padding: '1px 5px', fontFamily: 'monospace', flexShrink: 0 }}>
              #{shop.shop_number}
            </span>
          )}
        </div>
        <div style={{ fontSize: 10, color: overdue ? '#ef4444' : '#f59e0b', marginTop: 1, fontWeight: 600 }}>
          {overdue ? `⚠ ${fmtDateShort(shop.next_visit_date)}` : 'Today'}
          {shop.route_name && <span style={{ color: '#94a3b8', fontWeight: 400, marginLeft: 4 }}>· {shop.route_name}</span>}
        </div>
      </div>
      <button
        onClick={() => navigate(`/rep/routes/${shop.route_id}/shops/${shop.id}`, {
          state: { shopName: shop.name, shopAddress: shop.address, routeName: shop.route_name }
        })}
        style={{ background: '#0f2744', color: '#fff', border: 'none', borderRadius: 7, padding: '5px 10px', fontSize: 10, fontWeight: 700, cursor: 'pointer', flexShrink: 0, marginLeft: 8 }}>
        Visit →
      </button>
    </div>
  );
}

/* ── Mini reminder card ──────────────────────────────────────── */
function MiniReminderCard({ r, accent, done, onToggle, onDelete, today }) {
  const overdue = !done && r.reminder_date < today;
  return (
    <div style={{
      background: '#fff', borderLeft: `3px solid ${accent}`, borderRadius: 8,
      padding: '6px 8px', marginBottom: 4,
      display: 'flex', alignItems: 'center', gap: 7,
      opacity: done ? 0.55 : 1,
      boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
    }}>
      <button
        onClick={() => onToggle(r.id, !r.is_done)}
        style={{
          width: 16, height: 16, borderRadius: '50%',
          border: `2px solid ${done ? '#10b981' : accent}`,
          background: done ? '#10b981' : 'transparent', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', color: '#fff', fontSize: 10, padding: 0,
        }}
      >
        {done && '✓'}
      </button>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: 11, color: '#0f172a', textDecoration: done ? 'line-through' : 'none', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {r.title}
        </div>
        <div style={{ fontSize: 9, color: overdue ? '#ef4444' : '#64748b', fontWeight: overdue ? 700 : 400 }}>
          {overdue ? '⚠ ' : ''}
          {new Date(r.reminder_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Colombo' })}
        </div>
      </div>
      <button onClick={() => onDelete(r.id)}
        style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: 14, padding: '0 2px', flexShrink: 0 }}>
        ×
      </button>
    </div>
  );
}
