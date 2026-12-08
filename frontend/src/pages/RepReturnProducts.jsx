import { useEffect, useMemo, useState, useCallback } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { loadReturnCatalog } from '../offline/repositories/returnCatalog.repo';
import { createRepReturn } from '../offline/repositories/repReturn.repo';
import { useToast } from '../components/Toast';
import RepBottomNav from '../components/RepBottomNav';
import { ReturnDoc } from '../components/RepFieldBillDoc';
import { useOffline } from '../context/OfflineContext';
import { OFFLINE_MSG } from '../offline/offlineErrors';

function fmtMoney(n) {
  if (n == null || Number.isNaN(Number(n))) return 'Rs 0.00';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

function lineValue(qty, mrp, discountPct) {
  const d = Number(discountPct) || 0;
  const mult = 1 - Math.min(100, Math.max(0, d)) / 100;
  return round2(Number(qty) * Number(mrp) * mult);
}

export default function RepReturnProducts() {
  const { routeId, shopId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const showToast = useToast();
  const shopCtx = location.state || {};
  const { isOnline } = useOffline();

  const [step, setStep] = useState('edit'); // 'edit' | 'preview'
  const [loading, setLoading] = useState(true);
  const [catalogErr, setCatalogErr] = useState('');
  const [fromCache, setFromCache] = useState(false);

  const [shopName, setShopName] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [discountPct, setDiscountPct] = useState(0);
  const [products, setProducts] = useState([]);

  const [search, setSearch] = useState('');
  const [selProduct, setSelProduct] = useState(null);
  const [mrp, setMrp] = useState('');
  const [cs, setCs] = useState('');
  const [pcs, setPcs] = useState('');
  const [condition, setCondition] = useState('good');

  const [cart, setCart] = useState([]);
  const [repNotes, setRepNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [created, setCreated] = useState(null); // { id, return_number, total_amount }

  const loadCatalog = useCallback(() => {
    setLoading(true);
    setCatalogErr('');
    loadReturnCatalog(shopId)
      .then((d) => {
        setShopName(d.shopName || shopCtx.shopName || '');
        setCategoryName(d.categoryName || '');
        setDiscountPct(Number(d.category_discount_percent ?? shopCtx.discountPercent ?? 0));
        setProducts(d.products || []);
        setFromCache(Boolean(d.fromCache));
        if (d.cacheMiss && !(d.products || []).length) {
          setCatalogErr('');
        }
      })
      .catch(() => {
        setCatalogErr(OFFLINE_MSG);
      })
      .finally(() => setLoading(false));
  }, [shopId, shopCtx.shopName, shopCtx.discountPercent]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products.slice(0, 80);
    return products.filter(
      (p) =>
        (p.name || '').toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q)
    );
  }, [products, search]);

  const cartTotal = useMemo(
    () => round2(cart.reduce((s, l) => s + Number(l.lineTotal || 0), 0)),
    [cart]
  );

  function pickProduct(p) {
    setSelProduct(p);
    const defMrp = Number(p.mrp ?? 0);
    setMrp(defMrp > 0 ? String(defMrp) : '');
    setCs('');
    setPcs('');
    setCondition('good');
  }

  function addToCart() {
    if (!selProduct) {
      showToast('Select a product', 'error');
      return;
    }
    const caseSize = Math.max(1, Number(selProduct.case_size || 1));
    const nCs = Number(cs) || 0;
    const nPcs = Number(pcs) || 0;
    const qty = round2(nCs * caseSize + nPcs);
    if (qty <= 0) {
      showToast('Enter quantity (cases and/or pieces)', 'error');
      return;
    }
    const m = Number(mrp);
    if (!Number.isFinite(m) || m < 0) {
      showToast('Enter a valid MRP', 'error');
      return;
    }
    const lt = lineValue(qty, m, discountPct);
    setCart((c) => [
      ...c,
      {
        key: `${selProduct.id}-${Date.now()}`,
        productId: selProduct.product_id ?? selProduct.id,
        productName: selProduct.name,
        sku: selProduct.sku,
        caseSize,
        qtyCases: nCs,
        qtyPieces: nPcs,
        qty,
        mrp: m,
        lineTotal: lt,
        condition,
      },
    ]);
    setSelProduct(null);
    setMrp('');
    setCs('');
    setPcs('');
    showToast('Added to return', 'success');
  }

  function removeLine(key) {
    setCart((c) => c.filter((x) => x.key !== key));
  }

  async function createReturnInvoice() {
    if (!cart.length) {
      showToast('Add at least one line', 'error');
      return;
    }
    const note = repNotes.trim();
    if (!note) {
      showToast('Enter a reason for this return', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const lines = cart.map((l) => ({
        productId: l.productId,
        qtyCases: l.qtyCases,
        qtyPieces: l.qtyPieces,
        mrp: l.mrp,
        condition: l.condition || 'good',
      }));
      const result = await createRepReturn({
        shopId: parseInt(shopId, 10),
        repNotes: note,
        lines,
      });

      if (result.mode === 'queued') {
        setCreated({
          id: result.queueItem?.id,
          return_number: 'Pending sync',
          total_amount: cartTotal,
          rep_notes: note,
          pendingSync: true,
        });
        setStep('preview');
        showToast('Return saved — will sync when back online', 'success');
        return;
      }

      const ret = result.repReturn;
      if (!ret?.id) throw new Error('Invalid response');
      setCreated(ret);
      setStep('preview');
      showToast(
        `Return ${ret.return_number} posted — credit is available for payments${ret.documentNumber ? ` (${ret.documentNumber})` : ''}.`,
        'success'
      );
    } catch (e) {
      showToast(e.response?.data?.message || e.message || 'Failed to create return', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  function handlePrint() {
    let styleEl = document.getElementById('dynamic-page-size-style');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'dynamic-page-size-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = '@page { size: 80mm auto; margin: 2mm; }';
    document.body.setAttribute('data-paper-size', '80mm');
    window.addEventListener('afterprint', () => {
      styleEl.remove();
      document.body.removeAttribute('data-paper-size');
    }, { once: true });
    window.print();
  }

  const discountLabel =
    categoryName && discountPct > 0
      ? `${categoryName} ${round2(discountPct)}%`
      : categoryName || (discountPct > 0 ? `${round2(discountPct)}%` : '—');

  if (loading) {
    return (
      <div className="rep-wiz-page" style={{ padding: 24, textAlign: 'center' }}>
        <div className="spinner" style={{ margin: '40px auto' }} />
        <p style={{ color: 'var(--text-2)' }}>Loading…</p>
      </div>
    );
  }

  if (catalogErr) {
    return (
      <div className="rep-wiz-page" style={{ padding: 24 }}>
        <p style={{ color: '#dc2626' }}>{catalogErr}</p>
        <button type="button" className="btn btn-secondary" onClick={loadCatalog}>
          Retry
        </button>
      </div>
    );
  }

  /* ── Preview / print step ── */
  if (step === 'preview' && created) {
    return (
      <div className="rep-wiz-page">
        <div className="rep-wiz-header">
          <div className="rep-wiz-header-row">
            <button
              type="button"
              className="rep-wiz-back"
              onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}
            >
              ← Shop
            </button>
            <div style={{ fontWeight: 800, fontSize: 15 }}>Return submitted</div>
            <div style={{ width: 56 }} />
          </div>
        </div>

        <div className="rep-wiz-content">
          <div className="rep-inv-printable" id="rep-return-print-area">
            <ReturnDoc
              returnNumber={created.return_number}
              createdAt={created.created_at || new Date().toISOString()}
              shopName={shopName || shopCtx.shopName}
              shopAddress={shopCtx.shopAddress}
              routeName={shopCtx.routeName}
              discountLabel={discountLabel}
              items={cart}
              totalAmount={created.total_amount ?? cartTotal}
              repNotes={created.rep_notes ?? repNotes}
              pendingSync={Boolean(created.pendingSync)}
            />
          </div>
        </div>

        <div
          className="no-print"
          style={{
            padding: '16px 20px 100px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <button type="button" className="rep-pay-method-btn active" style={{ width: '100%', padding: 14 }} onClick={handlePrint}>
            Print view
          </button>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="btn btn-ghost"
              style={{ flex: 1, padding: 12 }}
              onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}
            >
              ← Back to shop
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ flex: 1, padding: 12 }}
              onClick={handlePrint}
            >
              Confirm to print
            </button>
          </div>
        </div>

        <style>{`
          @media print {
            .no-print { display: none !important; }
            .rep-bottom-nav { display: none !important; }
            .rep-wiz-header { display: none !important; }
          }
        `}</style>
        <RepBottomNav active="routes" />
      </div>
    );
  }

  /* ── Edit step ── */
  return (
    <div className="rep-wiz-page">
      <div className="rep-wiz-header">
        <div className="rep-wiz-header-row">
          <button
            type="button"
            className="rep-wiz-back"
            onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}
          >
            ← {shopCtx.shopName || 'Shop'}
          </button>
          <div className="rep-wiz-steps">
            <span className="rep-wiz-dot active" />
            <span className="rep-wiz-dot" />
          </div>
          <div style={{ width: 34 }} />
        </div>
        <div style={{ padding: '0 16px 12px' }}>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#fff' }}>New return</div>
          <div style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.85)' }}>
              <span style={{ opacity: 0.7 }}>‹</span> {shopName || shopCtx.shopName || 'Shop'}{' '}
              <span style={{ color: '#f5a623', fontWeight: 700 }}>/ {discountLabel}</span>
            </div>
            <div style={{ fontSize: 14, fontWeight: 800, color: '#a7f3d0' }}>TOTAL {fmtMoney(cartTotal)}</div>
          </div>
        </div>
      </div>

      <div className="rep-wiz-content" style={{ paddingBottom: 100 }}>
        {(!isOnline || fromCache) && (
          <div style={{ padding: '10px 12px', marginBottom: 12, background: '#fef3c7', borderRadius: 8, fontSize: 12, color: '#92400e' }}>
            {!isOnline
              ? products.length
                ? 'Offline — using cached product list. Return will sync when you reconnect.'
                : 'Offline — no cached products. Open this page once while online, or visit Invoice / Pre-order first to cache products.'
              : 'Using cached product list from your last online visit.'}
          </div>
        )}
        {/* Search */}
        <div style={{ position: 'relative', marginBottom: 14 }}>
          <span style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', opacity: 0.45 }}>
            <SearchIcon />
          </span>
          <input
            id="rep-ret-search"
            className="form-input"
            placeholder="Search products…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ paddingLeft: 40, borderRadius: 12 }}
          />
        </div>

        {/* Product picker list */}
        {!selProduct && (
          <div
            style={{
              maxHeight: 220,
              overflowY: 'auto',
              border: '1px solid var(--border)',
              borderRadius: 12,
              marginBottom: 14,
            }}
          >
            {filteredProducts.length === 0 ? (
              <div style={{ padding: 16, color: 'var(--text-3)' }}>No products match.</div>
            ) : (
              filteredProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => pickProduct(p)}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '12px 14px',
                    border: 'none',
                    borderBottom: '1px solid var(--border)',
                    background: 'var(--bg-elevated)',
                    cursor: 'pointer',
                    fontSize: 14,
                  }}
                >
                  <div style={{ fontWeight: 700 }}>{p.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-3)' }}>{p.sku}</div>
                </button>
              ))
            )}
          </div>
        )}

        {/* MRP + qty row */}
        {selProduct && (
          <div
            style={{
              background: 'var(--bg-elevated)',
              borderRadius: 14,
              padding: 14,
              border: '1px solid var(--border)',
              marginBottom: 14,
            }}
          >
            <div style={{ fontWeight: 800, marginBottom: 10 }}>{selProduct.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 10 }}>{selProduct.sku}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 10 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-2)', marginBottom: 4 }}>CS</div>
                <input className="form-input" type="number" inputMode="decimal" value={cs} onChange={(e) => setCs(e.target.value)} placeholder="0" />
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-2)', marginBottom: 4 }}>PCS</div>
                <input className="form-input" type="number" inputMode="decimal" value={pcs} onChange={(e) => setPcs(e.target.value)} placeholder="0" />
              </div>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-2)', marginBottom: 4 }}>MRP</div>
                <input className="form-input" type="number" inputMode="decimal" value={mrp} onChange={(e) => setMrp(e.target.value)} placeholder="0.00" />
              </div>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 10 }}>
              Line value uses shop discount: qty × MRP × (1 − {round2(discountPct)}%) ={' '}
              <strong>
                {fmtMoney(
                  lineValue(
                    round2((Number(cs) || 0) * Math.max(1, Number(selProduct.case_size || 1)) + (Number(pcs) || 0)),
                    Number(mrp) || 0,
                    discountPct
                  )
                )}
              </strong>
            </div>

            {/* Condition — required per item */}
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-2)', marginBottom: 6 }}>
                Condition <span style={{ color: '#dc2626' }}>*</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {[
                  { value: 'good',   label: 'Good',        color: '#059669', bg: condition === 'good'   ? '#d1fae5' : 'var(--bg-elevated)' },
                  { value: 'damage', label: 'Damage',      color: '#d97706', bg: condition === 'damage' ? '#fef3c7' : 'var(--bg-elevated)' },
                  { value: 'expire', label: 'Expire/Other',color: '#dc2626', bg: condition === 'expire' ? '#fee2e2' : 'var(--bg-elevated)' },
                ].map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setCondition(opt.value)}
                    style={{
                      flex: 1,
                      padding: '8px 4px',
                      borderRadius: 10,
                      border: `2px solid ${condition === opt.value ? opt.color : 'var(--border)'}`,
                      background: opt.bg,
                      color: opt.color,
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: 'pointer',
                      transition: 'all 0.15s',
                    }}
                  >
                    {condition === opt.value ? '● ' : '○ '}{opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-ghost" style={{ flex: 1 }} onClick={() => setSelProduct(null)}>
                Cancel
              </button>
              <button
                type="button"
                style={{
                  flex: 2,
                  padding: 14,
                  borderRadius: 12,
                  border: 'none',
                  background: 'linear-gradient(135deg, #047857, #10b981)',
                  color: '#fff',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
                onClick={addToCart}
              >
                Add to return invoice
              </button>
            </div>
          </div>
        )}

        {/* Cart */}
        {cart.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-2)', marginBottom: 8, letterSpacing: 0.06 }}>RETURN LINES</div>
            {cart.map((l) => (
              <div
                key={l.key}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '12px 0',
                  borderBottom: '1px solid var(--border)',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{l.productName}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                    MRP {fmtMoney(l.mrp)} · {l.qty} pcs
                    {l.condition && (
                      <span style={{
                        marginLeft: 6,
                        padding: '1px 7px',
                        borderRadius: 8,
                        fontSize: 10,
                        fontWeight: 700,
                        background: l.condition === 'good' ? '#d1fae5' : l.condition === 'damage' ? '#fef3c7' : '#fee2e2',
                        color:      l.condition === 'good' ? '#059669' : l.condition === 'damage' ? '#d97706' : '#dc2626',
                      }}>
                        {l.condition === 'good' ? 'Good' : l.condition === 'damage' ? 'Damage' : 'Expire'}
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <strong>{fmtMoney(l.lineTotal)}</strong>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeLine(l.key)}>
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginBottom: 14 }}>
          <label htmlFor="rep-ret-notes" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-2)', display: 'block', marginBottom: 6 }}>
            Reason for return (required)
          </label>
          <textarea
            id="rep-ret-notes"
            className="form-input"
            rows={4}
            placeholder="Describe damage, expiry, wrong item, or other details…"
            value={repNotes}
            onChange={(e) => setRepNotes(e.target.value)}
            style={{ borderRadius: 12, resize: 'vertical', minHeight: 88 }}
          />
        </div>

        <button
          type="button"
          disabled={submitting || !cart.length}
          style={{
            width: '100%',
            padding: 16,
            borderRadius: 14,
            border: 'none',
            background: cart.length ? 'linear-gradient(135deg, #047857, #10b981)' : '#64748b',
            color: '#fff',
            fontWeight: 800,
            fontSize: 16,
            cursor: cart.length && !submitting ? 'pointer' : 'not-allowed',
            marginBottom: 12,
          }}
          onClick={createReturnInvoice}
        >
          {submitting ? 'Creating…' : 'Create return invoice'}
        </button>
      </div>

      <RepBottomNav active="routes" />
    </div>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  );
}
