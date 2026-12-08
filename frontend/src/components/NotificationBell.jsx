import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { notificationsApi } from '../services/day11';
import { useOffline } from '../context/OfflineContext';

const POLL_MS = 5 * 60 * 1000;
const LK_TZ   = 'Asia/Colombo';

function fmtLK(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
    timeZone: LK_TZ,
  });
}

function relativeTime(iso) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins  = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days  = Math.floor(diff / 86400000);
  if (mins < 1)   return 'Just now';
  if (mins < 60)  return `${mins}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7)   return `${days}d ago`;
  return fmtLK(iso);
}

const TYPE_CONFIG = {
  overdue_invoice: { color: '#ef4444', icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg> },
  low_stock:       { color: '#f59e0b', icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg> },
  expiry_batch:    { color: '#f59e0b', icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg> },
  visit_reminder:  { color: '#3b82f6', icon: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></svg> },
};

function linkFor(n) {
  const p = n.payload_json || {};
  if (n.type === 'overdue_invoice' && p.invoiceId) return `/invoices/${p.invoiceId}`;
  if (n.type === 'visit_reminder'  && p.shopId)    return `/shops`;
  if (n.type === 'low_stock' || n.type === 'expiry_batch') return '/inventory-stock';
  return null;
}

export default function NotificationBell() {
  const { isOnline } = useOffline();
  const [open,   setOpen]   = useState(false);
  const [unread, setUnread] = useState(0);
  const [items,  setItems]  = useState([]);
  const wrapRef = useRef(null);

  const refreshCount = async () => {
    try {
      const res = await notificationsApi.unreadCount();
      setUnread(res.data.unreadCount ?? 0);
    } catch { /* ignore */ }
  };

  const loadList = async () => {
    try {
      const res = await notificationsApi.list({ limit: 30 });
      setItems(res.data.notifications || []);
    } catch { /* ignore */ }
  };

  useEffect(() => {
    if (!isOnline) return undefined;
    refreshCount();
    const t = setInterval(refreshCount, POLL_MS);
    return () => clearInterval(t);
  }, [isOnline]);

  useEffect(() => {
    if (!open || !isOnline) return;
    refreshCount();
    loadList();
  }, [open, isOnline]);

  useEffect(() => {
    const onDoc = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('click', onDoc);
    return () => document.removeEventListener('click', onDoc);
  }, []);

  const onMarkRead = async (id, e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await notificationsApi.markRead(id);
      setItems(prev => prev.map(n => n.id === id ? { ...n, read_at: new Date().toISOString() } : n));
      refreshCount();
    } catch { /* ignore */ }
  };

  const onReadAll = async (e) => {
    e.stopPropagation();
    try {
      await notificationsApi.readAll();
      setItems(prev => prev.map(n => ({ ...n, read_at: n.read_at || new Date().toISOString() })));
      setUnread(0);
    } catch { /* ignore */ }
  };

  return (
    <div className="notif-bell-wrap" ref={wrapRef}>
      <button type="button" className="notif-bell-btn" aria-label="Notifications"
        onClick={(e) => { e.stopPropagation(); setOpen(v => !v); }}>
        <svg viewBox="0 0 24 24" width={22} height={22} fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/>
          <path d="M13.73 21a2 2 0 01-3.46 0"/>
        </svg>
        {unread > 0 && <span className="notif-badge">{unread > 99 ? '99+' : unread}</span>}
      </button>

      {open && (
        <div className="notif-dropdown" onClick={(e) => e.stopPropagation()}>
          {/* Header */}
          <div className="notif-dropdown-head">
            <span>Notifications {unread > 0 && <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent)', marginLeft: 4 }}>({unread} new)</span>}</span>
            {unread > 0 && (
              <button type="button" className="notif-link-btn" onClick={onReadAll}>
                Mark all read
              </button>
            )}
          </div>

          {/* List */}
          <div className="notif-list">
            {items.length === 0 && (
              <div className="notif-empty">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.3"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 01-3.46 0"/></svg>
                <span>All caught up!</span>
              </div>
            )}
            {items.map((n) => {
              const href     = linkFor(n);
              const unreadRow = !n.read_at;
              const cfg      = TYPE_CONFIG[n.type] || { color: '#94a3b8', icon: null };

              const inner = (
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  {/* Type icon dot */}
                  <div style={{
                    width: 28, height: 28, borderRadius: '50%', flexShrink: 0,
                    background: `${cfg.color}18`, color: cfg.color,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    marginTop: 1,
                  }}>
                    {cfg.icon}
                  </div>

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="notif-title" style={{ fontWeight: unreadRow ? 700 : 500 }}>
                      {n.title}
                    </div>
                    {n.body && (
                      <div className="notif-body" style={{ marginTop: 2 }}>
                        {n.body}
                      </div>
                    )}
                    <div className="notif-meta" style={{ marginTop: 4, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span title={fmtLK(n.created_at)} style={{ color: 'var(--text-3)', fontSize: 11 }}>
                        {relativeTime(n.created_at)}
                        <span style={{ marginLeft: 4, opacity: 0.6 }}>· {fmtLK(n.created_at)}</span>
                      </span>
                      {unreadRow && (
                        <button type="button" className="notif-link-btn" style={{ fontSize: 11, whiteSpace: 'nowrap' }}
                          onClick={(e) => onMarkRead(n.id, e)}>
                          Mark read
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Unread dot */}
                  {unreadRow && (
                    <div style={{ width: 7, height: 7, borderRadius: '50%', background: cfg.color, flexShrink: 0, marginTop: 5 }} />
                  )}
                </div>
              );

              return (
                <div key={n.id} className={`notif-item${unreadRow ? ' unread' : ''}`}
                  style={{ borderLeft: unreadRow ? `2px solid ${cfg.color}` : '2px solid transparent' }}>
                  {href ? (
                    <Link to={href} className="notif-item-link" onClick={() => { setOpen(false); refreshCount(); }}>
                      {inner}
                    </Link>
                  ) : (
                    <div className="notif-item-link">{inner}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
