import { useEffect, useState, useCallback, useRef } from 'react';
import Layout from '../components/Layout';
import { salespersonApi } from '../services/day7';
import api from '../services/api';

const LK = 'Asia/Colombo';
function todayISO() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: LK });
}
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: LK });
}

const STATUS_STYLE = {
  pending:      { bg: '#fef3c7', color: '#d97706', label: 'Pending' },
  acknowledged: { bg: '#dbeafe', color: '#1e4d8c', label: 'Acknowledged' },
  loaded:       { bg: '#d1fae5', color: '#059669', label: 'Loaded' },
};

export default function RepStockOrdersAdmin() {
  const [date,        setDate]        = useState(todayISO());
  const [repId,       setRepId]       = useState('');
  const [reps,        setReps]        = useState([]);
  const [orders,      setOrders]      = useState([]);
  const [loading,     setLoading]     = useState(false);
  const [expandedId,  setExpandedId]  = useState(null);
  const [updatingId,  setUpdatingId]  = useState(null);
  const printRef = useRef(null);

  // Load reps once
  useEffect(() => {
    salespersonApi.list({ is_active: 'true' })
      .then(r => setReps(r.data?.salespersons || []))
      .catch(() => {});
  }, []);

  const fetchOrders = useCallback(() => {
    setLoading(true);
    const params = {};
    if (date)  params.date   = date;
    if (repId) params.userId = repId;
    api.get('/rep-stock-orders', { params })
      .then(r => setOrders(r.data?.orders || []))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  }, [date, repId]);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);

  async function updateStatus(id, status) {
    setUpdatingId(id);
    try {
      await api.patch(`/rep-stock-orders/${id}/status`, { status });
      setOrders(prev => prev.map(o => o.id === id ? { ...o, status } : o));
    } catch { /* ignore */ }
    finally { setUpdatingId(null); }
  }

  function handlePrint() {
    window.print();
  }

  // Aggregate all items across orders for summary view
  const itemSummary = {};
  orders.forEach(order => {
    (order.items || []).forEach(item => {
      const key = item.product_id;
      if (!itemSummary[key]) itemSummary[key] = { name: item.product_name, sku: item.sku, total: 0, reps: [] };
      itemSummary[key].total += parseFloat(item.quantity);
      itemSummary[key].reps.push(order.rep_name);
    });
  });
  const summaryRows = Object.values(itemSummary).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Layout title="Rep Stock Orders">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .print-only { display: block !important; }
          body { background: white; }
          .card { box-shadow: none !important; border: 1px solid #e2e8f0 !important; }
        }
        .print-only { display: none; }
      `}</style>

      {/* Filters */}
      <div className="card no-print" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 160 }}>
            <label className="form-label">Date</label>
            <input
              type="date"
              className="form-input"
              value={date}
              onChange={e => setDate(e.target.value)}
            />
          </div>
          <div className="form-group" style={{ marginBottom: 0, minWidth: 200, flex: 1 }}>
            <label className="form-label">Rep</label>
            <select className="form-select" value={repId} onChange={e => setRepId(e.target.value)}>
              <option value="">All Reps</option>
              {reps.map(r => (
                <option key={r.id} value={r.user_id}>{r.full_name}</option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary no-print" onClick={fetchOrders} disabled={loading}>
            {loading ? 'Loading…' : 'Refresh'}
          </button>
          <button
            className="btn btn-ghost no-print"
            onClick={handlePrint}
            disabled={orders.length === 0}
          >
            🖨 Print
          </button>
        </div>
      </div>

      {/* Print Header */}
      <div className="print-only" style={{ marginBottom: 16 }}>
        <div style={{ fontWeight: 800, fontSize: 18, color: '#0f2744' }}>Rep Stock Order Requests</div>
        <div style={{ fontSize: 13, color: '#64748b', marginTop: 4 }}>
          Date: {fmtDate(date)} {repId ? `· Rep: ${reps.find(r => String(r.user_id) === String(repId))?.full_name || ''}` : '· All Reps'}
        </div>
      </div>

      {loading && (
        <div className="card" style={{ textAlign: 'center', padding: 32, color: 'var(--text-3)' }}>Loading…</div>
      )}

      {!loading && orders.length === 0 && (
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <div style={{ fontSize: 32, marginBottom: 10 }}>📋</div>
          <div style={{ fontWeight: 700, color: 'var(--text-1)' }}>No orders found</div>
          <div style={{ fontSize: 13, color: 'var(--text-3)', marginTop: 6 }}>
            No reps have submitted stock orders for this date / filter.
          </div>
        </div>
      )}

      {!loading && orders.length > 0 && (
        <>
          {/* Combined Summary for Print */}
          {summaryRows.length > 0 && (
            <div className="card" style={{ marginBottom: 16 }}>
              <div className="card-title" style={{ marginBottom: 12 }}>
                Combined Order Summary ({summaryRows.length} products)
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th style={{ width: 90 }}>SKU</th>
                      <th>Product</th>
                      <th style={{ textAlign: 'right', width: 100 }}>Total Qty</th>
                      <th className="no-print">Requested By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summaryRows.map(row => (
                      <tr key={row.sku}>
                        <td className="mono" style={{ fontSize: 12, color: 'var(--text-3)' }}>{row.sku}</td>
                        <td className="text-strong">{row.name}</td>
                        <td style={{ textAlign: 'right', fontWeight: 800, fontSize: 15, color: '#059669' }}>
                          {row.total % 1 === 0 ? row.total : row.total.toFixed(2)}
                        </td>
                        <td className="no-print" style={{ fontSize: 12, color: 'var(--text-3)' }}>
                          {[...new Set(row.reps)].join(', ')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Individual Orders */}
          <div className="card-title no-print" style={{ marginBottom: 8, fontSize: 13 }}>
            Individual Orders ({orders.length})
          </div>

          {orders.map(order => {
            const st = STATUS_STYLE[order.status] || { bg: '#f1f5f9', color: '#64748b', label: order.status };
            const isExpanded = expandedId === order.id;
            const items = order.items || [];

            return (
              <div key={order.id} className="card" style={{ marginBottom: 10 }}>
                {/* Order header */}
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, cursor: 'pointer' }}
                  onClick={() => setExpandedId(isExpanded ? null : order.id)}
                  className="no-print"
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 800, fontSize: 14, color: 'var(--text-1)' }}>
                        {order.rep_name}
                      </span>
                      {order.rep_number && (
                        <span className="mono" style={{ fontSize: 11, color: 'var(--text-3)', background: 'var(--surface-2)', padding: '1px 6px', borderRadius: 4 }}>
                          REP #{order.rep_number}
                        </span>
                      )}
                      <span style={{
                        fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 20,
                        background: st.bg, color: st.color,
                      }}>{st.label}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 4 }}>
                      Order date: {fmtDate(order.request_date)} · Delivery: {fmtDate(order.delivery_date)} · {items.length} products
                      {order.notes && <span style={{ marginLeft: 8, fontStyle: 'italic' }}>"{ order.notes}"</span>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'center' }}>
                    {/* Status actions */}
                    {order.status === 'pending' && (
                      <button
                        className="btn btn-sm"
                        style={{ background: '#dbeafe', color: '#1e4d8c', border: 'none', fontSize: 11 }}
                        onClick={e => { e.stopPropagation(); updateStatus(order.id, 'acknowledged'); }}
                        disabled={updatingId === order.id}
                      >
                        {updatingId === order.id ? '…' : '✓ Acknowledge'}
                      </button>
                    )}
                    {order.status === 'acknowledged' && (
                      <button
                        className="btn btn-sm"
                        style={{ background: '#d1fae5', color: '#059669', border: 'none', fontSize: 11 }}
                        onClick={e => { e.stopPropagation(); updateStatus(order.id, 'loaded'); }}
                        disabled={updatingId === order.id}
                      >
                        {updatingId === order.id ? '…' : '📦 Mark Loaded'}
                      </button>
                    )}
                    <span style={{ color: 'var(--text-3)', fontSize: 16 }}>{isExpanded ? '▲' : '▼'}</span>
                  </div>
                </div>

                {/* Print version of order header (always visible) */}
                <div className="print-only" style={{ marginBottom: 8 }}>
                  <div style={{ fontWeight: 800, fontSize: 14 }}>
                    {order.rep_name} {order.rep_number ? `(REP #${order.rep_number})` : ''}
                    <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 600, color: st.color }}>
                      [{st.label}]
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: '#64748b' }}>
                    Delivery: {fmtDate(order.delivery_date)}
                    {order.notes ? ` · Notes: ${order.notes}` : ''}
                  </div>
                </div>

                {/* Items */}
                {(isExpanded || true) && items.length > 0 && (
                  <div style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 10 }} className={isExpanded ? '' : 'no-print'}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                      <thead>
                        <tr>
                          <th style={{ textAlign: 'left', color: 'var(--text-3)', fontWeight: 600, fontSize: 11, paddingBottom: 4, paddingRight: 12, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                            SKU
                          </th>
                          <th style={{ textAlign: 'left', color: 'var(--text-3)', fontWeight: 600, fontSize: 11, paddingBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                            Product
                          </th>
                          <th style={{ textAlign: 'right', color: 'var(--text-3)', fontWeight: 600, fontSize: 11, paddingBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                            Qty
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((item, i) => (
                          <tr key={item.id} style={{ borderTop: i > 0 ? '1px solid var(--border)' : 'none' }}>
                            <td className="mono" style={{ color: 'var(--text-3)', fontSize: 11, padding: '5px 12px 5px 0', verticalAlign: 'middle' }}>{item.sku}</td>
                            <td style={{ color: 'var(--text-1)', fontWeight: 600, padding: '5px 0', verticalAlign: 'middle' }}>{item.product_name}</td>
                            <td style={{ textAlign: 'right', fontWeight: 800, color: '#059669', fontSize: 14, padding: '5px 0', verticalAlign: 'middle' }}>
                              {parseFloat(item.quantity) % 1 === 0
                                ? parseFloat(item.quantity)
                                : parseFloat(item.quantity).toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Print items (always show on print) */}
                {items.length > 0 && (
                  <div className="print-only" style={{ marginTop: 6 }}>
                    {items.map((item, i) => (
                      <div key={item.id} style={{
                        display: 'flex', justifyContent: 'space-between', padding: '3px 0',
                        borderBottom: i < items.length - 1 ? '1px dashed #e2e8f0' : 'none',
                        fontSize: 12,
                      }}>
                        <span style={{ color: '#0f172a' }}>{item.product_name} <span style={{ color: '#94a3b8', fontSize: 10 }}>{item.sku}</span></span>
                        <span style={{ fontWeight: 800, color: '#059669' }}>
                          × {parseFloat(item.quantity) % 1 === 0 ? parseFloat(item.quantity) : parseFloat(item.quantity).toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </>
      )}
    </Layout>
  );
}
