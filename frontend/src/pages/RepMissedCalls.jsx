import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import RepBottomNav from '../components/RepBottomNav';
import { missedCallsApi } from '../services/day8';
import { shopApi } from '../services/day7';

const LK = 'Asia/Colombo';

function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true, timeZone: LK,
  });
}

function todayISO() {
  return new Date().toLocaleDateString('en-CA', { timeZone: LK });
}

export default function RepMissedCalls() {
  const navigate = useNavigate();
  const [calls, setCalls]               = useState([]);
  const [loading, setLoading]           = useState(true);
  const [showAdd, setShowAdd]           = useState(false);
  const [shops, setShops]               = useState([]);
  const [shopSearch, setShopSearch]     = useState('');
  const [selShop, setSelShop]           = useState(null);
  const [shopDropOpen, setShopDropOpen] = useState(false);
  const [freeShopName, setFreeShopName] = useState('');
  const [notes, setNotes]               = useState('');
  const [calledAt, setCalledAt]         = useState(todayISO());
  const [saving, setSaving]             = useState(false);
  const [error, setError]               = useState('');
  const [filterResolved, setFilterResolved] = useState('false');

  const load = () => {
    setLoading(true);
    const params = filterResolved !== '' ? { resolved: filterResolved } : {};
    missedCallsApi.list(params)
      .then(r => setCalls(r.data.missedCalls || []))
      .catch(() => setCalls([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [filterResolved]); // eslint-disable-line

  useEffect(() => {
    shopApi.list({ is_active: 'true', limit: 500 })
      .then(r => setShops(r.data.shops || []))
      .catch(() => {});
  }, []);

  const filteredShops = shops
    .filter(s => s.name.toLowerCase().includes(shopSearch.toLowerCase()))
    .slice(0, 8);

  async function handleAdd(e) {
    e.preventDefault();
    const shopName = selShop ? selShop.name : freeShopName.trim();
    if (!shopName) { setError('Enter a shop name'); return; }
    setSaving(true); setError('');
    try {
      await missedCallsApi.create({
        shopId: selShop?.id || null,
        shopName,
        notes: notes.trim() || null,
        calledAt: calledAt || undefined,
      });
      setShowAdd(false);
      setSelShop(null); setFreeShopName(''); setNotes('');
      setShopSearch(''); setCalledAt(todayISO());
      load();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save');
    } finally { setSaving(false); }
  }

  async function handleResolve(id) {
    try {
      await missedCallsApi.resolve(id);
      setCalls(prev => prev.map(c => c.id === id ? { ...c, is_resolved: true } : c));
    } catch { /* ignore */ }
  }

  async function handleDelete(id) {
    try {
      await missedCallsApi.remove(id);
      setCalls(prev => prev.filter(c => c.id !== id));
    } catch { /* ignore */ }
  }

  const visible = filterResolved === 'false' ? calls.filter(c => !c.is_resolved)
                : filterResolved === 'true'  ? calls.filter(c => c.is_resolved)
                : calls;
  const pendingCount = calls.filter(c => !c.is_resolved).length;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg-base)', paddingBottom: 80 }}>

      {/* Header */}
      <div style={{ background: 'var(--bg-elevated)', borderBottom: '1px solid var(--border)', padding: '16px 16px 12px', position: 'sticky', top: 0, zIndex: 50 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-2)', padding: 4, display: 'flex' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>
          </button>
          <div>
            <div style={{ fontWeight: 800, fontSize: 17, color: 'var(--text-1)' }}>Missed Calls</div>
            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>{pendingCount} pending follow-up</div>
          </div>
          <button onClick={() => setShowAdd(true)}
            style={{ marginLeft: 'auto', background: '#ef4444', color: '#fff', border: 'none', borderRadius: 10, padding: '8px 14px', fontWeight: 700, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            Log Call
          </button>
        </div>

        {/* Filter tabs */}
        <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
          {[{ v: 'false', label: 'Pending' }, { v: 'true', label: 'Resolved' }, { v: '', label: 'All' }].map(({ v, label }) => (
            <button key={v} onClick={() => setFilterResolved(v)}
              style={{ flex: 1, padding: '6px 0', borderRadius: 8, border: '1px solid var(--border)', fontSize: 12, fontWeight: filterResolved === v ? 700 : 500, background: filterResolved === v ? '#ef4444' : 'var(--bg-card)', color: filterResolved === v ? '#fff' : 'var(--text-2)', cursor: 'pointer' }}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Add modal */}
      {showAdd && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 300, display: 'flex', alignItems: 'flex-end' }}>
          <div style={{ background: 'var(--bg-elevated)', borderRadius: '16px 16px 0 0', padding: 20, width: '100%', maxHeight: '85vh', overflowY: 'auto' }}>
            <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 16 }}>Log Missed Call</div>
            <form onSubmit={handleAdd} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

              {/* Shop picker */}
              <div style={{ position: 'relative' }}>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)', display: 'block', marginBottom: 4 }}>Shop *</label>
                {selShop ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '9px 12px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8 }}>
                    <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{selShop.name}</span>
                    <button type="button" onClick={() => { setSelShop(null); setShopSearch(''); }}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6b7280', fontSize: 18, lineHeight: 1, padding: 0 }}>×</button>
                  </div>
                ) : (
                  <>
                    <input
                      placeholder="Search shop or type name…"
                      value={shopSearch}
                      onChange={e => { setShopSearch(e.target.value); setFreeShopName(e.target.value); setShopDropOpen(true); }}
                      onFocus={() => setShopDropOpen(true)}
                      style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13, boxSizing: 'border-box', background: 'var(--bg-card)', color: 'var(--text-1)' }}
                    />
                    {shopDropOpen && filteredShops.length > 0 && (
                      <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, boxShadow: '0 4px 20px rgba(0,0,0,0.12)', zIndex: 100, marginTop: 2, maxHeight: 180, overflowY: 'auto' }}>
                        {filteredShops.map(s => (
                          <div key={s.id}
                            onMouseDown={() => { setSelShop(s); setShopSearch(''); setShopDropOpen(false); }}
                            style={{ padding: '9px 12px', fontSize: 13, cursor: 'pointer', borderBottom: '1px solid var(--border)' }}
                            onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                            {s.name}
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)', display: 'block', marginBottom: 4 }}>Date</label>
                <input type="date" value={calledAt} onChange={e => setCalledAt(e.target.value)}
                  style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13, boxSizing: 'border-box', background: 'var(--bg-card)', color: 'var(--text-1)' }} />
              </div>

              <div>
                <label style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-2)', display: 'block', marginBottom: 4 }}>Notes (optional)</label>
                <textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Reason, what to follow up…"
                  style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13, minHeight: 70, resize: 'vertical', boxSizing: 'border-box', background: 'var(--bg-card)', color: 'var(--text-1)' }} />
              </div>

              {error && <div style={{ color: '#ef4444', fontSize: 12 }}>{error}</div>}

              <div style={{ display: 'flex', gap: 8 }}>
                <button type="submit" disabled={saving}
                  style={{ flex: 1, padding: '11px 0', background: '#ef4444', color: '#fff', border: 'none', borderRadius: 10, fontWeight: 700, fontSize: 14, cursor: 'pointer', opacity: saving ? 0.7 : 1 }}>
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button type="button" onClick={() => { setShowAdd(false); setError(''); }}
                  style={{ flex: 1, padding: '11px 0', background: 'var(--bg-card)', color: 'var(--text-2)', border: '1px solid var(--border)', borderRadius: 10, fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* List */}
      <div style={{ padding: '16px 16px 0' }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)', fontSize: 13 }}>Loading…</div>
        ) : visible.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 48 }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>📵</div>
            <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-1)', marginBottom: 6 }}>No missed calls</div>
            <div style={{ fontSize: 13, color: 'var(--text-3)' }}>Tap "Log Call" to record one</div>
          </div>
        ) : (
          visible.map(c => (
            <div key={c.id} style={{
              background: 'var(--bg-elevated)', borderRadius: 12, padding: '12px 14px', marginBottom: 10,
              border: `1px solid ${c.is_resolved ? 'var(--border)' : '#fecaca'}`,
              opacity: c.is_resolved ? 0.65 : 1,
            }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: c.is_resolved ? '#f1f5f9' : '#fee2e2', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={c.is_resolved ? '#94a3b8' : '#ef4444'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 16.92v3a2 2 0 01-2.18 2 19.79 19.79 0 01-8.63-3.07A19.5 19.5 0 013.07 9.81 19.79 19.79 0 010 1.18 2 2 0 012 0h3a2 2 0 012 1.72c.127.96.361 1.903.7 2.81a2 2 0 01-.45 2.11L6.09 7.91a16 16 0 006 6l1.27-1.27a2 2 0 012.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0122 14z"/>
                    <line x1="1" y1="1" x2="23" y2="23"/>
                  </svg>
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-1)' }}>{c.shop_name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>{fmtDateTime(c.called_at)}</div>
                  {c.notes && <div style={{ fontSize: 12, color: 'var(--text-2)', marginTop: 4, fontStyle: 'italic' }}>{c.notes}</div>}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5, flexShrink: 0 }}>
                  {!c.is_resolved ? (
                    <button onClick={() => handleResolve(c.id)}
                      style={{ fontSize: 11, fontWeight: 700, color: '#059669', background: '#d1fae5', border: 'none', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}>
                      ✓ Done
                    </button>
                  ) : (
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#059669', background: '#d1fae5', borderRadius: 6, padding: '4px 10px' }}>✓ Done</span>
                  )}
                  <button onClick={() => handleDelete(c.id)}
                    style={{ fontSize: 11, color: '#6b7280', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}>
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <RepBottomNav active="dashboard" />
    </div>
  );
}
