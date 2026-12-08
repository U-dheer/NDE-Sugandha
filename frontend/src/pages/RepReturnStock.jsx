import { useEffect, useState } from 'react';
import { repShopReturnsApi } from '../services/day9';
import RepBottomNav from '../components/RepBottomNav';

const LK = 'Asia/Colombo';

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: LK });
}

const COND_MAP = {
  good:   { label: 'Good',         color: '#059669', bg: '#d1fae5' },
  damage: { label: 'Damage',       color: '#d97706', bg: '#fef3c7' },
  expire: { label: 'Expire/Other', color: '#dc2626', bg: '#fee2e2' },
};

export default function RepReturnStock() {
  const [items,   setItems]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState('');

  useEffect(() => {
    repShopReturnsApi.getReturnStock()
      .then(r => setItems(r.data?.items || []))
      .catch(ex => setError(ex.response?.data?.message || 'Failed to load return stock'))
      .finally(() => setLoading(false));
  }, []);

  // Group by return number
  const grouped = items.reduce((acc, item) => {
    const key = item.return_number || `batch-${item.batch_id}`;
    if (!acc[key]) acc[key] = { return_number: key, shop_name: item.shop_name, return_date: item.return_date, handover_status: item.handover_status, lines: [] };
    acc[key].lines.push(item);
    return acc;
  }, {});
  const groups = Object.values(grouped);

  return (
    <div className="rep-wiz-page">
      <div className="rep-wiz-header">
        <div className="rep-wiz-header-row">
          <button type="button" className="rep-wiz-back" onClick={() => history.back()}>← Back</button>
          <div style={{ fontWeight: 800, fontSize: 15 }}>My Return Stock</div>
          <div style={{ width: 56 }} />
        </div>
        <div style={{ padding: '0 16px 12px', fontSize: 13, color: 'rgba(255,255,255,0.8)' }}>
          Items collected from shops — pending handover to warehouse
        </div>
      </div>

      <div className="rep-wiz-content" style={{ paddingBottom: 100 }}>
        {loading && (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>
            <div className="spinner" style={{ margin: '0 auto 12px' }} />
            Loading…
          </div>
        )}
        {error && (
          <div className="alert alert-error" style={{ margin: 16 }}>{error}</div>
        )}

        {!loading && !error && groups.length === 0 && (
          <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>
            <div style={{ fontSize: 40, marginBottom: 12 }}>📦</div>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>No return stock</div>
            <div style={{ fontSize: 13 }}>All returned items have been handed over to the warehouse.</div>
          </div>
        )}

        {!loading && groups.map(group => (
          <div key={group.return_number} style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            borderRadius: 14,
            margin: '0 0 12px',
            overflow: 'hidden',
          }}>
            {/* Return header */}
            <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 14 }} className="mono">{group.return_number}</div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                  {group.shop_name} · {fmtDate(group.return_date)}
                </div>
              </div>
              <span style={{
                padding: '3px 10px', borderRadius: 8, fontSize: 11, fontWeight: 700,
                background: group.handover_status === 'handovered' ? '#d1fae5' : '#fef3c7',
                color:      group.handover_status === 'handovered' ? '#059669' : '#d97706',
              }}>
                {group.handover_status === 'handovered' ? '✓ Handovered' : '⏳ Pending Handover'}
              </span>
            </div>

            {/* Lines */}
            {group.lines.map(item => {
              const cond = COND_MAP[item.condition] || { label: '—', color: 'var(--text-3)', bg: 'var(--bg-elevated)' };
              return (
                <div key={item.batch_id} style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{item.product_name}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-3)' }}>{item.sku}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ padding: '2px 8px', borderRadius: 7, fontSize: 11, fontWeight: 700, background: cond.bg, color: cond.color }}>
                      {cond.label}
                    </span>
                    <div style={{ fontWeight: 800, fontSize: 15, minWidth: 32, textAlign: 'right' }}>
                      {Number(item.qty_available)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ))}

        {!loading && items.length > 0 && (
          <div style={{ padding: '8px 4px', fontSize: 12, color: 'var(--text-3)', textAlign: 'center' }}>
            {items.length} item{items.length !== 1 ? 's' : ''} in return stock — bring these to the warehouse at end of day.
          </div>
        )}
      </div>

      <RepBottomNav active="routes" />
    </div>
  );
}
