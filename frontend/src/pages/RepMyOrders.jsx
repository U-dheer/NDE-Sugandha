import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { productsApi } from '../services/day3';
import RepBottomNav from '../components/RepBottomNav';

const LK = 'Asia/Colombo';

function todayISO() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: LK });
}
function tomorrowISO() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toLocaleDateString('sv-SE', { timeZone: LK });
}
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: LK });
}

const STATUS_STYLE = {
  pending:      { bg: '#fef3c7', color: '#d97706', label: 'Pending' },
  acknowledged: { bg: '#dbeafe', color: '#1e4d8c', label: 'Acknowledged' },
  loaded:       { bg: '#d1fae5', color: '#059669', label: 'Loaded ✓' },
};

export default function RepMyOrders() {
  const navigate  = useNavigate();
  const { user }  = useAuth();

  const [products,     setProducts]     = useState([]);
  const [marketingQty, setMarketingQty] = useState({});
  const [existingOrder, setExistingOrder] = useState(null);
  const [loading,      setLoading]      = useState(true);

  // form state
  const [quantities,  setQuantities]  = useState({});
  const [notes,       setNotes]       = useState('');
  const [deliveryDate, setDeliveryDate] = useState(tomorrowISO());
  const [search,      setSearch]      = useState('');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [saving,      setSaving]      = useState(false);
  const [err,         setErr]         = useState('');
  const [submitted,   setSubmitted]   = useState(false);

  useEffect(() => {
    Promise.all([
      productsApi.list({ is_active: 'true', isFinishedGood: 'true' }),
      api.get('/rep-stock-orders/marketing-stock'),
      api.get('/rep-stock-orders', { params: { date: todayISO() } }),
    ])
      .then(([pr, stk, orders]) => {
        setProducts(pr.data.products || []);
        setMarketingQty(stk.data.stock || {});
        const today = (orders.data.orders || []).find(o => o.request_date?.slice(0, 10) === todayISO());
        if (today) {
          setExistingOrder(today);
          // Pre-fill quantities from existing order
          const qMap = {};
          (today.items || []).forEach(i => { qMap[i.product_id] = String(i.quantity); });
          setQuantities(qMap);
          setNotes(today.notes || '');
          setDeliveryDate(today.delivery_date?.slice(0, 10) || tomorrowISO());
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const skuNum = (sku) => { const n = parseInt((sku || '').replace(/\D/g, ''), 10); return isNaN(n) ? Infinity : n; };

  const filtered = useMemo(() => {
    return products
      .filter(p => {
        if (inStockOnly && !(Number(marketingQty[p.id]) > 0)) return false;
        return `${p.sku} ${p.name}`.toLowerCase().includes(search.toLowerCase());
      })
      .sort((a, b) => skuNum(a.sku) - skuNum(b.sku));
  }, [products, search, inStockOnly, marketingQty]);

  const selectedItems = useMemo(() =>
    products.filter(p => parseFloat(quantities[p.id] || 0) > 0),
    [products, quantities]
  );

  function setQty(id, val) {
    setQuantities(prev => ({ ...prev, [id]: val }));
  }

  async function handleSubmit() {
    const items = selectedItems.map(p => ({
      productId: p.id,
      quantity: parseFloat(quantities[p.id]),
    }));
    if (!items.length) { setErr('Add at least one product with a quantity'); return; }
    setErr('');
    setSaving(true);
    try {
      const res = await api.post('/rep-stock-orders', {
        items,
        notes: notes.trim() || null,
        deliveryDate,
      });
      setExistingOrder(res.data.order);
      setSubmitted(true);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  function buildWhatsAppText() {
    const repName = user?.full_name || user?.username || 'Rep';
    const lines = [`*🛒 Stock Order Request*`];
    lines.push(`*Rep:* ${repName}`);
    lines.push(`*Order Date:* ${fmtDate(todayISO())}`);
    lines.push(`*Delivery Date:* ${fmtDate(deliveryDate)}`);
    lines.push('');
    lines.push('*Products:*');
    selectedItems.forEach(p => {
      const qty = parseFloat(quantities[p.id] || 0);
      lines.push(`• ${p.name} × ${qty % 1 === 0 ? qty : qty.toFixed(2)}`);
    });
    if (notes.trim()) {
      lines.push('');
      lines.push(`_Notes:_ ${notes.trim()}`);
    }
    lines.push('');
    lines.push('_NDE — Field Order_');
    return lines.join('\n');
  }

  function handleWhatsApp() {
    const text = buildWhatsAppText();
    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank');
  }

  const isLockedOrder = existingOrder && existingOrder.status !== 'pending';

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', paddingBottom: 80 }}>

      {/* Header */}
      <div style={{
        background: 'linear-gradient(135deg, #065f46 0%, #047857 60%, #059669 100%)',
        padding: '10px 14px 14px',
      }}>
        <button
          onClick={() => navigate('/rep/dashboard')}
          style={{
            background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)',
            color: 'rgba(255,255,255,0.85)', borderRadius: 8, padding: '5px 12px',
            fontSize: 11, fontWeight: 600, cursor: 'pointer', marginBottom: 10,
          }}
        >
          ← Dashboard
        </button>
        <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 10, letterSpacing: 2, textTransform: 'uppercase' }}>
          End of Day
        </div>
        <div style={{ color: '#fff', fontSize: 20, fontWeight: 800, marginTop: 2 }}>My Orders</div>
        <div style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11, marginTop: 2 }}>
          Request products from Marketing Store for tomorrow
        </div>

        {existingOrder && (
          <div style={{
            marginTop: 10, padding: '6px 10px', borderRadius: 8,
            background: 'rgba(255,255,255,0.12)', display: 'flex', alignItems: 'center', gap: 8,
          }}>
            <span style={{
              fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 20,
              background: STATUS_STYLE[existingOrder.status]?.bg || '#e2e8f0',
              color: STATUS_STYLE[existingOrder.status]?.color || '#64748b',
            }}>
              {STATUS_STYLE[existingOrder.status]?.label || existingOrder.status}
            </span>
            <span style={{ color: 'rgba(255,255,255,0.7)', fontSize: 11 }}>
              Today's order — {(existingOrder.items || []).length} products
            </span>
          </div>
        )}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 40, color: '#64748b' }}>Loading…</div>
      ) : (
        <>
          {/* Submitted success banner */}
          {submitted && (
            <div style={{
              margin: '10px 10px 0', padding: '12px 14px', borderRadius: 10,
              background: '#d1fae5', border: '1px solid #6ee7b7',
              display: 'flex', alignItems: 'center', gap: 8,
            }}>
              <span style={{ fontSize: 18 }}>✅</span>
              <div>
                <div style={{ fontWeight: 800, color: '#047857', fontSize: 13 }}>Order Submitted!</div>
                <div style={{ fontSize: 11, color: '#065f46', marginTop: 1 }}>
                  Your order for {fmtDate(deliveryDate)} has been saved.
                </div>
              </div>
            </div>
          )}

          {/* Delivery date + notes */}
          <div style={{ padding: '10px 10px 0' }}>
            <div style={{
              background: '#fff', borderRadius: 10, padding: '10px 12px',
              boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
            }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 }}>
                    Delivery Date
                  </div>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={e => setDeliveryDate(e.target.value)}
                    disabled={isLockedOrder}
                    style={{
                      width: '100%', padding: '7px 9px', borderRadius: 7, fontSize: 12,
                      border: '1.5px solid #e2e8f0', background: isLockedOrder ? '#f8fafc' : '#fff',
                      color: '#0f172a', outline: 'none', boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 }}>
                    Notes
                  </div>
                  <input
                    placeholder="Optional notes…"
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    disabled={isLockedOrder}
                    style={{
                      width: '100%', padding: '7px 9px', borderRadius: 7, fontSize: 12,
                      border: '1.5px solid #e2e8f0', background: isLockedOrder ? '#f8fafc' : '#fff',
                      color: '#0f172a', outline: 'none', boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Locked order items display */}
          {isLockedOrder && (
            <div style={{ padding: '10px 10px 0' }}>
              <div style={{
                background: '#fff', borderRadius: 10, padding: '10px 12px',
                boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
              }}>
                <div style={{ fontWeight: 800, fontSize: 12, color: '#0f172a', marginBottom: 8 }}>
                  Order Items ({(existingOrder.items || []).length})
                </div>
                {(existingOrder.items || []).map(item => (
                  <div key={item.id} style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: '6px 0', borderBottom: '1px solid #f1f5f9',
                  }}>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: '#0f172a' }}>{item.product_name}</div>
                      <div style={{ fontSize: 10, color: '#94a3b8', fontFamily: 'monospace' }}>{item.sku}</div>
                    </div>
                    <div style={{ fontWeight: 800, fontSize: 13, color: '#047857' }}>
                      × {parseFloat(item.quantity) % 1 === 0 ? parseFloat(item.quantity) : parseFloat(item.quantity).toFixed(2)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Product selection (only for pending orders) */}
          {!isLockedOrder && (
            <>
              {/* Search + filter bar */}
              <div style={{ padding: '10px 10px 0' }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    placeholder="Search products…"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    style={{
                      flex: 1, padding: '8px 12px', borderRadius: 8, fontSize: 12,
                      border: '1.5px solid #e2e8f0', background: '#fff', color: '#0f172a', outline: 'none',
                    }}
                  />
                  <button
                    onClick={() => setInStockOnly(v => !v)}
                    style={{
                      padding: '8px 10px', borderRadius: 8, fontSize: 11, fontWeight: 700,
                      border: `1.5px solid ${inStockOnly ? '#059669' : '#e2e8f0'}`,
                      background: inStockOnly ? '#d1fae5' : '#fff',
                      color: inStockOnly ? '#047857' : '#64748b', cursor: 'pointer', whiteSpace: 'nowrap',
                    }}
                  >
                    In Stock
                  </button>
                </div>
              </div>

              {/* Selected summary */}
              {selectedItems.length > 0 && (
                <div style={{ padding: '8px 10px 0' }}>
                  <div style={{
                    background: '#ecfdf5', border: '1px solid #6ee7b7',
                    borderRadius: 8, padding: '6px 10px', fontSize: 11, color: '#047857', fontWeight: 700,
                  }}>
                    {selectedItems.length} product{selectedItems.length !== 1 ? 's' : ''} selected
                  </div>
                </div>
              )}

              {/* Product list */}
              <div style={{ padding: '6px 10px 0' }}>
                {filtered.length === 0 ? (
                  <div style={{
                    background: '#fff', borderRadius: 10, padding: 20, textAlign: 'center',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                  }}>
                    <div style={{ fontSize: 24, marginBottom: 8 }}>📦</div>
                    <div style={{ fontSize: 13, color: '#64748b' }}>
                      {inStockOnly ? 'No products in stock' : 'No products found'}
                    </div>
                  </div>
                ) : filtered.map(p => {
                  const avail = Number(marketingQty[p.id]) || 0;
                  const qty   = quantities[p.id] || '';
                  const isSelected = parseFloat(qty) > 0;

                  return (
                    <div key={p.id} style={{
                      background: '#fff',
                      border: `1.5px solid ${isSelected ? '#6ee7b7' : '#f1f5f9'}`,
                      borderLeft: `4px solid ${isSelected ? '#059669' : avail > 0 ? '#94a3b8' : '#e2e8f0'}`,
                      borderRadius: 10, padding: '10px 12px', marginBottom: 6,
                      boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 12, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {p.name}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                            <span style={{ fontSize: 10, color: '#94a3b8', fontFamily: 'monospace' }}>{p.sku}</span>
                            {avail > 0 ? (
                              <span style={{ fontSize: 10, fontWeight: 700, color: '#059669', background: '#d1fae5', padding: '1px 5px', borderRadius: 4 }}>
                                STK {avail % 1 === 0 ? avail : avail.toFixed(1)}
                              </span>
                            ) : (
                              <span style={{ fontSize: 10, color: '#94a3b8' }}>No stock</span>
                            )}
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={qty}
                            placeholder="0"
                            onChange={e => setQty(p.id, e.target.value)}
                            style={{
                              width: 70, padding: '6px 8px', borderRadius: 7, textAlign: 'right',
                              border: `1.5px solid ${isSelected ? '#059669' : '#e2e8f0'}`,
                              background: isSelected ? '#f0fdf4' : '#f8fafc',
                              fontSize: 13, fontWeight: 700, color: '#0f172a', outline: 'none',
                            }}
                          />
                          <span style={{ fontSize: 11, color: '#94a3b8', width: 20 }}>pcs</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* Error */}
          {err && (
            <div style={{ margin: '8px 10px 0', padding: '8px 12px', background: '#fee2e2', borderRadius: 8, color: '#dc2626', fontSize: 12, fontWeight: 600 }}>
              {err}
            </div>
          )}

          {/* Action buttons */}
          <div style={{ padding: '10px 10px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
            {/* WhatsApp share */}
            {selectedItems.length > 0 && (
              <button
                onClick={handleWhatsApp}
                style={{
                  width: '100%', padding: '11px', borderRadius: 10, border: 'none',
                  background: 'linear-gradient(135deg, #25d366 0%, #128c7e 100%)',
                  color: '#fff', fontWeight: 800, fontSize: 14, cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
                </svg>
                Share on WhatsApp
              </button>
            )}

            {/* Submit / Update */}
            {!isLockedOrder && (
              <button
                onClick={handleSubmit}
                disabled={saving || selectedItems.length === 0}
                style={{
                  width: '100%', padding: '11px', borderRadius: 10, border: 'none',
                  background: selectedItems.length > 0 ? 'linear-gradient(135deg, #065f46 0%, #059669 100%)' : '#94a3b8',
                  color: '#fff', fontWeight: 800, fontSize: 14, cursor: selectedItems.length > 0 ? 'pointer' : 'not-allowed',
                }}
              >
                {saving ? 'Saving…' : existingOrder ? `Update Order (${selectedItems.length} products)` : `Submit Order (${selectedItems.length} products)`}
              </button>
            )}

            {isLockedOrder && (
              <div style={{
                padding: '10px 12px', borderRadius: 10, background: '#f1f5f9',
                textAlign: 'center', fontSize: 12, color: '#64748b',
              }}>
                This order has been {existingOrder.status} by the warehouse and cannot be edited.
              </div>
            )}
          </div>
        </>
      )}

      <RepBottomNav active="" />
    </div>
  );
}
