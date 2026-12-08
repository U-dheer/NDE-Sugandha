import { useEffect, useState, useMemo, useCallback } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { listRepProducts } from '../offline/repositories/products.repo';
import { createPreOrder } from '../offline/repositories/preOrder.repo';
import { getShopDetail } from '../offline/repositories/shops.repo';
import { useToast } from '../components/Toast';
import { useOffline } from '../context/OfflineContext';
import OfflineEmptyState from '../components/OfflineEmptyState';
import { isOfflineError } from '../offline/offlineErrors';

function fmtMoney(n) {
  if (!n && n !== 0) return 'Rs 0.00';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function round2(x) { return Math.round(Number(x) * 100) / 100; }

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

export default function RepPreOrder() {
  const { routeId, shopId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const showToast = useToast();
  const { isOnline } = useOffline();

  const shopCtx = location.state || {};
  const discountPct = Number(shopCtx.discountPercent || 0);

  const [products, setProducts]   = useState([]);
  const [loading, setLoading]     = useState(true);
  const [loadErr, setLoadErr]     = useState('');
  const [productsFromCache, setProductsFromCache] = useState(false);
  const [credit, setCredit]       = useState(null);
  const [search, setSearch]       = useState('');
  const [activeCat, setActiveCat] = useState('ALL');
  const [qtys, setQtys]           = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    listRepProducts(shopId, { preOrder: true })
      .then(({ products: list, fromCache }) => {
        setProducts(list);
        setProductsFromCache(fromCache);
      })
      .catch((e) => {
        setLoadErr(isOfflineError(e) ? 'Products not available offline — sync while online first.' : (e.response?.data?.message || 'Failed to load products'));
      })
      .finally(() => setLoading(false));
    getShopDetail(shopId)
      .then((r) => setCredit(r.credit ?? null))
      .catch(() => setCredit(null));
  }, [shopId]);

  const categories = useMemo(() => {
    const seen = new Set();
    const cats = [];
    products.forEach(p => {
      if (!seen.has(p.category_name)) {
        seen.add(p.category_name);
        cats.push({ id: p.category_id, name: p.category_name });
      }
    });
    return cats;
  }, [products]);

  const filtered = useMemo(() => {
    return products.filter(p => {
      if (activeCat !== 'ALL' && p.category_name !== activeCat) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
      }
      return true;
    });
  }, [products, activeCat, search]);

  const setCs  = useCallback((id, val) => setQtys(q => ({ ...q, [id]: { ...q[id], cs:  val } })), []);
  const setPcs = useCallback((id, val) => setQtys(q => ({ ...q, [id]: { ...q[id], pcs: val } })), []);

  const handlePcsBlur = useCallback((id, caseSize) => {
    setQtys(q => {
      const pcsVal = Math.floor(Number(q[id]?.pcs || 0));
      const cs = Number(q[id]?.cs || 0);
      if (caseSize <= 1 || pcsVal < caseSize) return q;
      const addCs = Math.floor(pcsVal / caseSize);
      const remPcs = pcsVal % caseSize;
      return { ...q, [id]: { cs: String(cs + addCs), pcs: remPcs === 0 ? '' : String(remPcs) } };
    });
  }, []);

  const selectedItems = useMemo(() => {
    return products.map(p => {
      const q = qtys[p.id];
      if (!q) return null;
      const cs = Number(q.cs || 0);
      const pcs = Number(q.pcs || 0);
      const caseSize = Number(p.case_size || 1);
      const qty = round2(cs * caseSize + pcs);
      if (qty <= 0) return null;
      const billingPrice = Number(p.billing_price) > 0
        ? round2(Number(p.billing_price))
        : round2(Number(p.default_selling_price) * (1 - discountPct / 100));
      return {
        productId:  p.product_id ?? p.id,
        quantity:   qty,
        unitPrice:  Number(p.default_selling_price),
        billingPrice,
        lineTotal:  round2(qty * billingPrice),
        productName: p.name,
      };
    }).filter(Boolean);
  }, [qtys, products, discountPct]);

  const orderTotal = useMemo(() => round2(selectedItems.reduce((s, i) => s + i.lineTotal, 0)), [selectedItems]);
  const availCredit = Number(credit?.available_credit ?? shopCtx.availableCredit ?? 0);
  const aclAfter = round2(Math.max(0, availCredit - orderTotal));

  async function handleSave() {
    if (!selectedItems.length) {
      showToast('Add at least one product to the pre-order', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const today = todayStr();
      const nextVisit = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
      const result = await createPreOrder({
        shopId: parseInt(shopId, 10),
        visitDate: today,
        nextVisitDate: nextVisit,
        items: selectedItems.map(i => ({
          productId: i.productId,
          quantity: i.quantity,
          unitPrice: i.billingPrice,
        })),
      });

      if (result.mode === 'queued') {
        showToast('Pre-order saved — will sync when back online', 'success');
        navigate(`/rep/routes/${routeId}/shops/${shopId}/presales-hub`, { state: shopCtx });
        return;
      }

      const refId = result.salesReference?.id;
      if (refId == null) {
        showToast('Order saved but reference id was missing — open the shop and try again.', 'error');
        return;
      }
      showToast('Pre-order saved — review and confirm', 'success');
      navigate(`/rep/routes/${routeId}/shops/${shopId}/preorder/${refId}/confirm`, { state: shopCtx });
    } catch (e) {
      showToast(e.response?.data?.message || 'Failed to save pre-order', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rep-wiz-page">
      <div className="rep-wiz-header">
        <div className="rep-wiz-header-row">
          <button className="rep-wiz-back" onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}>
            <ChevronLeft /> {shopCtx.shopName || 'Shop'}
          </button>
          <span style={{ fontWeight: 700, fontSize: 15 }}>Pre-Sales Order</span>
          <button className="rep-wiz-search-btn" onClick={() => document.getElementById('preorder-search')?.focus()}>
            <SearchIcon />
          </button>
        </div>
        <div style={{ padding: '6px 16px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.65)', fontWeight: 600 }}>This order</div>
            <div style={{ fontSize: 16, fontWeight: 800, color: '#f5a623' }}>{fmtMoney(orderTotal)}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.65)', fontWeight: 600 }}>ACL after (est.)</div>
            <div style={{ fontSize: 15, fontWeight: 800, color: '#a7f3d0' }}>{fmtMoney(aclAfter)}</div>
          </div>
        </div>
        <div style={{ padding: '0 16px 10px' }}>
          <div style={{ display: 'flex', background: 'var(--card-bg,#fff)', borderRadius: 8, border: '1px solid var(--border,#e5e7eb)', padding: '6px 10px', gap: 6, alignItems: 'center' }}>
            <SearchIcon />
            <input id="preorder-search" type="text" placeholder="Search products…" value={search} onChange={e => setSearch(e.target.value)} style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', fontSize: 13 }} />
            {search && <button onClick={() => setSearch('')} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}><XIcon /></button>}
          </div>
        </div>
      </div>

      <div className="rep-cat-tabs">
        <button className={`rep-cat-tab${activeCat === 'ALL' ? ' active' : ''}`} onClick={() => setActiveCat('ALL')}>All</button>
        {categories.map(c => (
          <button key={c.id} className={`rep-cat-tab${activeCat === c.name ? ' active' : ''}`} onClick={() => setActiveCat(c.name)}>
            {c.name}
          </button>
        ))}
      </div>

      <div className="rep-wiz-content">
        {loading && <div className="rep-list-empty">Loading products…</div>}
        {!loading && loadErr && !products.length && (
          <OfflineEmptyState message={loadErr} />
        )}
        {!loading && !loadErr && productsFromCache && products.length > 0 && !isOnline && (
          <div style={{ padding: '8px 12px', marginBottom: 8, background: '#fef3c7', borderRadius: 8, fontSize: 12, color: '#92400e', fontWeight: 600 }}>
            Showing cached products — prices may be stale until you sync online.
          </div>
        )}
        {!loading && !loadErr && filtered.length === 0 && products.length === 0 && (
          <div className="rep-list-empty">No products available.</div>
        )}
        {!loading && !loadErr && filtered.length === 0 && products.length > 0 && (
          <div className="rep-list-empty">No products match your search.</div>
        )}

        {filtered.map(p => {
          const q = qtys[p.id] || { cs: '', pcs: '' };
          const billingPrice = Number(p.billing_price) > 0
            ? round2(Number(p.billing_price))
            : round2(Number(p.default_selling_price) * (1 - discountPct / 100));
          const cs  = Number(q.cs  || 0);
          const pcs = Number(q.pcs || 0);
          const qty = cs * Number(p.case_size || 1) + pcs;
          const hasQty = qty > 0;

          const mrp = Number(p.retail_price || 0);
          return (
            <div key={p.id} className={`rep-product-card${hasQty ? ' has-qty' : ''}`}>
              <div className="rep-product-top">
                <div className="rep-product-name">{p.name}</div>
                <div style={{ textAlign: 'right' }}>
                  <div className="rep-product-price">{fmtMoney(billingPrice)}</div>
                  {mrp > 0 && (
                    <div style={{ fontSize: 10, color: '#0369a1', fontWeight: 600, marginTop: 1 }}>
                      MRP {fmtMoney(mrp)}
                    </div>
                  )}
                </div>
              </div>
              <div className="rep-product-meta">
                <span className="rep-product-sku">{p.sku}</span>
                {hasQty && <span className="rep-product-line-total">{fmtMoney(round2(qty * billingPrice))}</span>}
              </div>
              <div className="rep-qty-row">
                <div className="rep-qty-field">
                  <label>cs ({p.case_size || 1})</label>
                  <input type="number" inputMode="numeric" min="0" step="1" value={q.cs} placeholder="0"
                    onChange={e => setCs(p.id, e.target.value)} className="rep-qty-input" />
                </div>
                <div className="rep-qty-field">
                  <label>pcs</label>
                  <input type="number" inputMode="decimal" min="0" step="1" value={q.pcs} placeholder="0"
                    onChange={e => setPcs(p.id, e.target.value)}
                    onBlur={() => handlePcsBlur(p.id, Number(p.case_size || 1))}
                    className="rep-qty-input" />
                </div>
                {hasQty && <span className="rep-qty-total">= {qty} pcs</span>}
              </div>
            </div>
          );
        })}
        <div style={{ height: 80 }} />
      </div>

      <div className="rep-wiz-footer">
        <div className="rep-wiz-footer-summary">
          {selectedItems.length} item{selectedItems.length !== 1 ? 's' : ''} · {fmtMoney(orderTotal)}
        </div>
        <button
          className="rep-wiz-next-btn"
          style={{ background: '#00897B' }}
          disabled={selectedItems.length === 0 || submitting}
          onClick={handleSave}
        >
          {submitting ? 'Saving…' : 'Create order'}
        </button>
      </div>
    </div>
  );
}

function ChevronLeft()  { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function SearchIcon()   { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>; }
function XIcon()        { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>; }
