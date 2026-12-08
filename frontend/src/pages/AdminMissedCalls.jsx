import { useCallback, useEffect, useState } from 'react';
import Layout from '../components/Layout';
import { missedCallsApi } from '../services/day8';
import { salespersonApi } from '../services/day7';

const LK = 'Asia/Colombo';

function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true, timeZone: LK,
  });
}

export default function AdminMissedCalls() {
  const [calls, setCalls]           = useState([]);
  const [loading, setLoading]       = useState(true);
  const [reps, setReps]             = useState([]);
  const [filterRep, setFilterRep]   = useState('');
  const [filterResolved, setFilterResolved] = useState('false');
  const [dateFrom, setDateFrom]     = useState('');
  const [dateTo, setDateTo]         = useState('');

  const load = useCallback(() => {
    setLoading(true);
    const params = {};
    if (filterRep)           params.salespersonId = filterRep;
    if (filterResolved !== '') params.resolved     = filterResolved;
    if (dateFrom)             params.dateFrom      = dateFrom;
    if (dateTo)               params.dateTo        = dateTo;
    missedCallsApi.adminList(params)
      .then(r => setCalls(r.data.missedCalls || []))
      .catch(() => setCalls([]))
      .finally(() => setLoading(false));
  }, [filterRep, filterResolved, dateFrom, dateTo]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    salespersonApi.list({ is_active: 'true' })
      .then(r => setReps(r.data.salespersons || []))
      .catch(() => {});
  }, []);

  async function handleResolve(id) {
    try {
      await missedCallsApi.adminResolve(id);
      setCalls(prev => prev.map(c => c.id === id ? { ...c, is_resolved: true } : c));
    } catch { /* ignore */ }
  }

  const pendingCount  = calls.filter(c => !c.is_resolved).length;
  const resolvedCount = calls.filter(c => c.is_resolved).length;

  return (
    <Layout title="Rep Missed Calls">
      <div style={{ maxWidth: 960, margin: '0 auto', padding: '0 0 32px' }}>

        {/* Summary cards */}
        <div style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
          {[
            { label: 'Pending',  value: pendingCount,  color: '#ef4444', bg: '#fee2e2' },
            { label: 'Resolved', value: resolvedCount, color: '#059669', bg: '#d1fae5' },
            { label: 'Total',    value: calls.length,  color: '#1e4d8c', bg: '#dbeafe' },
          ].map(s => (
            <div key={s.label} style={{ flex: 1, background: s.bg, borderRadius: 12, padding: '14px 16px', textAlign: 'center' }}>
              <div style={{ fontSize: 26, fontWeight: 800, color: s.color }}>{s.value}</div>
              <div style={{ fontSize: 12, fontWeight: 600, color: s.color, opacity: 0.8, marginTop: 2 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Filters */}
        <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 12, padding: '14px 16px', marginBottom: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
            <div style={{ flex: '1 1 160px' }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', display: 'block', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.4 }}>Rep</label>
              <select value={filterRep} onChange={e => setFilterRep(e.target.value)}
                style={{ width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13, background: 'var(--bg-card)', color: 'var(--text-1)' }}>
                <option value="">All Reps</option>
                {reps.map(r => <option key={r.id} value={r.id}>{r.full_name || r.name}</option>)}
              </select>
            </div>
            <div style={{ flex: '1 1 130px' }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', display: 'block', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.4 }}>Status</label>
              <select value={filterResolved} onChange={e => setFilterResolved(e.target.value)}
                style={{ width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13, background: 'var(--bg-card)', color: 'var(--text-1)' }}>
                <option value="false">Pending</option>
                <option value="true">Resolved</option>
                <option value="">All</option>
              </select>
            </div>
            <div style={{ flex: '1 1 130px' }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', display: 'block', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.4 }}>From</label>
              <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
                style={{ width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13, background: 'var(--bg-card)', color: 'var(--text-1)', boxSizing: 'border-box' }} />
            </div>
            <div style={{ flex: '1 1 130px' }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', display: 'block', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.4 }}>To</label>
              <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
                style={{ width: '100%', padding: '7px 10px', borderRadius: 8, border: '1px solid var(--border)', fontSize: 13, background: 'var(--bg-card)', color: 'var(--text-1)', boxSizing: 'border-box' }} />
            </div>
            <button onClick={() => { setFilterRep(''); setFilterResolved('false'); setDateFrom(''); setDateTo(''); }}
              style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-2)', fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>
              Reset
            </button>
          </div>
        </div>

        {/* Table */}
        <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden' }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-3)', fontSize: 13 }}>Loading…</div>
          ) : calls.length === 0 ? (
            <div style={{ padding: 48, textAlign: 'center' }}>
              <div style={{ fontSize: 36, marginBottom: 10 }}>📵</div>
              <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text-1)', marginBottom: 6 }}>No missed calls</div>
              <div style={{ fontSize: 13, color: 'var(--text-3)' }}>Adjust filters or wait for reps to log calls</div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 600 }}>
                <thead>
                  <tr style={{ background: 'var(--bg-base)', borderBottom: '2px solid var(--border)' }}>
                    {['Rep', 'Shop', 'Date & Time', 'Notes', 'Status', ''].map(h => (
                      <th key={h} style={{ padding: '10px 14px', fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textAlign: 'left', textTransform: 'uppercase', letterSpacing: 0.4 }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {calls.map((c, i) => (
                    <tr key={c.id} style={{ borderBottom: '1px solid var(--border)', background: i % 2 === 0 ? 'transparent' : 'rgba(0,0,0,0.015)', opacity: c.is_resolved ? 0.6 : 1 }}>
                      <td style={{ padding: '11px 14px' }}>
                        <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-1)' }}>{c.rep_name || '—'}</div>
                      </td>
                      <td style={{ padding: '11px 14px' }}>
                        <div style={{ fontSize: 13, color: 'var(--text-1)', fontWeight: 600 }}>{c.shop_name}</div>
                      </td>
                      <td style={{ padding: '11px 14px' }}>
                        <div style={{ fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{fmtDateTime(c.called_at)}</div>
                      </td>
                      <td style={{ padding: '11px 14px', maxWidth: 220 }}>
                        <div style={{ fontSize: 12, color: 'var(--text-3)', fontStyle: c.notes ? 'italic' : 'normal' }}>{c.notes || '—'}</div>
                      </td>
                      <td style={{ padding: '11px 14px' }}>
                        <span style={{ display: 'inline-block', padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700,
                          background: c.is_resolved ? '#d1fae5' : '#fee2e2',
                          color:      c.is_resolved ? '#059669' : '#ef4444' }}>
                          {c.is_resolved ? 'Resolved' : 'Pending'}
                        </span>
                      </td>
                      <td style={{ padding: '11px 14px' }}>
                        {!c.is_resolved && (
                          <button onClick={() => handleResolve(c.id)}
                            style={{ fontSize: 11, fontWeight: 700, color: '#059669', background: '#d1fae5', border: 'none', borderRadius: 6, padding: '5px 10px', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                            Mark Resolved
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
