import { useEffect, useState, useMemo, useCallback } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { salesReferenceApi } from '../services/day8';
import { listRepProducts } from '../offline/repositories/products.repo';
import { loadInvoiceDraft, saveInvoiceDraft } from '../offline/repositories/invoiceDraft.repo';
import { useOffline } from '../context/OfflineContext';
import { totalQtyToCsPcs } from '../utils/repQty';
import { OFFLINE_MSG } from '../offline/offlineErrors';

/** Virtual tab key — not a product category name */
const PREORDER_CAT = '__PREORDER__';

function qtysFromPreorderItems(items) {
  const out = {};
  (items || []).forEach((item) => {
    const caseSize = item.pack_case_size ?? item.case_size ?? 1;
    const pid = item.product_id;
    out[pid] = totalQtyToCsPcs(item.quantity, caseSize);
  });
  return out;
}

function lineQtyFromState(qtys, productId, caseSize = 1) {
  const q = qtys[productId];
  if (!q) return 0;
  return Number(q.cs || 0) * caseSize + Number(q.pcs || 0);
}

/** Pre-order lines may use products not returned by /rep/products (non–finished-good). */
function mergePreorderIntoCatalog(catalog, poItems) {
  if (!poItems?.length) return catalog;
  const byId = new Map(catalog.map((p) => [Number(p.id), p]));
  let added = false;
  poItems.forEach((item) => {
    const id = Number(item.product_id);
    if (byId.has(id)) return;
    added = true;
    const unit = Number(item.unit_price || 0);
    byId.set(id, {
      id,
      name: item.product_name || `Product #${id}`,
      sku: item.sku || '',
      category_name: item.category_name || item.category || 'Other',
      category_id: id,
      default_selling_price: unit,
      billing_price: unit,
      retail_price: 0,
      case_size: Number(item.pack_case_size || 1) || 1,
      rep_stock: 0,
    });
  });
  if (!added) return catalog;
  return [...byId.values()].sort((a, b) => String(a.sku || '').localeCompare(String(b.sku || '')));
}

function fmtMoney(n) {
  if (!n && n !== 0) return 'Rs 0.00';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function round2(x) { return Math.round(Number(x) * 100) / 100; }

/**
 * Greedy-round free issue calculation.
 * Tiers sorted highest threshold first; each round deducts the matched tier's qty from remaining.
 */
function calcFreeIssue(purchasedQty, freeIssue) {
  if (!freeIssue) return 0;
  const tiers = [
    { qty: Number(freeIssue.tier1Qty || 0), free: Number(freeIssue.tier1Free || 0) },
    { qty: Number(freeIssue.tier2Qty || 0), free: Number(freeIssue.tier2Free || 0) },
  ]
    .filter(t => t.qty > 0 && t.free > 0)
    .sort((a, b) => b.qty - a.qty);
  if (tiers.length === 0) return 0;
  let remaining = purchasedQty;
  let totalFree = 0;
  while (remaining > 0) {
    const match = tiers.find(t => remaining >= t.qty);
    if (!match) break;
    totalFree += match.free;
    remaining -= match.qty;
  }
  return totalFree;
}

/** Product discount (set in admin Products tab) takes priority — applied on MRP. Falls back to category price then shop discount. */
function calcBillingPrice(p, shopDiscountPct) {
  const prodDiscount = Number(p.discount || 0);
  if (prodDiscount > 0) {
    const mrp = Number(p.retail_price || p.default_selling_price || 0);
    return round2(mrp * (1 - prodDiscount / 100));
  }
  if (Number(p.billing_price) > 0) return round2(Number(p.billing_price));
  return round2(Number(p.default_selling_price) * (1 - shopDiscountPct / 100));
}

export default function RepInvoiceProducts() {
  const { routeId, shopId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const shopCtx = location.state || {};
  const { isOnline } = useOffline();

  const [products, setProducts]   = useState([]);
  const [loading, setLoading]     = useState(true);
  const [loadErr, setLoadErr]     = useState('');
  const [fromCache, setFromCache] = useState(false);
  const [search, setSearch]       = useState('');
  const [activeCat, setActiveCat] = useState(() =>
    shopCtx.fromPreorder ? PREORDER_CAT : 'ALL'
  );
  const [inStockOnly, setInStockOnly] = useState(true);
  const [qtys, setQtys]           = useState({});
  const [openPreorder, setOpenPreorder] = useState(null);

  const [systemDiscountCap, setSystemDiscountCap] = useState(5);

  const discountPct   = Number(shopCtx.discountPercent || 0);
  const creditLimit   = Number(shopCtx.creditLimit || 0);
  const outstanding   = Number(shopCtx.outstandingBalance || 0);
  const availCredit   = Number(shopCtx.availableCredit ?? (creditLimit - outstanding));
  // Per-shop cap takes priority; fall back to system default
  const maxDiscCap = shopCtx.maxDiscountPercent != null
    ? Number(shopCtx.maxDiscountPercent)
    : systemDiscountCap;

  // Restore draft if navigating back from Step 2
  useEffect(() => {
    loadInvoiceDraft(shopId).then((draft) => {
      if (!draft) return;
      if (draft.receiptsOnly) {
        const { receiptsOnly: _r, ...rest } = draft;
        saveInvoiceDraft(shopId, rest);
        if (rest.qtys) setQtys(rest.qtys);
      } else if (draft.qtys) {
        setQtys(draft.qtys);
      }
    }).catch(() => {});
  }, [shopId]);

  useEffect(() => {
    setLoading(true);
    setLoadErr('');
    listRepProducts(shopId, { preOrder: false })
      .then((r) => {
        setProducts(r.products ?? []);
        setFromCache(Boolean(r.fromCache));
        if (r.systemDiscountCap != null) setSystemDiscountCap(Number(r.systemDiscountCap));
      })
      .catch(() => setLoadErr(OFFLINE_MSG))
      .finally(() => setLoading(false));
  }, [shopId]);

  // Open / draft pre-order for this shop — online only
  useEffect(() => {
    if (!isOnline) return undefined;
    let cancelled = false;
    salesReferenceApi
      .list({ shopId, limit: 50 })
      .then((r) => {
        const refs = r.data?.sales_references || [];
        const match = refs.find((x) => x.status === 'open')
          || refs.find((x) => x.status === 'draft');
        if (!match) return null;
        return salesReferenceApi.get(String(match.id));
      })
      .then((detail) => {
        if (cancelled || !detail) return;
        const ref = detail.data?.sales_reference;
        const poItems = detail.data?.items || [];
        if (!ref || poItems.length === 0) return;
        setOpenPreorder({ ref, items: poItems });
        const fromPo = qtysFromPreorderItems(poItems);
        setQtys((prev) => ({ ...fromPo, ...prev }));
        setProducts((prev) => mergePreorderIntoCatalog(prev, poItems));
        if (shopCtx.fromPreorder) setActiveCat(PREORDER_CAT);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [shopId, shopCtx.fromPreorder, isOnline]);

  const preorderProductIds = useMemo(
    () => new Set((openPreorder?.items || []).map((i) => Number(i.product_id))),
    [openPreorder]
  );

  const hasPreorderTab = Boolean(openPreorder?.items?.length);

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
    return products.filter((p) => {
      const pid = Number(p.id);
      const onPreorder = preorderProductIds.has(pid);
      const lineQty = lineQtyFromState(qtys, p.id, Number(p.case_size || 1));
      const hasQty = lineQty > 0;

      if (activeCat === PREORDER_CAT) {
        if (!onPreorder) return false;
      } else if (activeCat !== 'ALL' && p.category_name !== activeCat) {
        return false;
      }

      // Keep pre-order lines and anything with qty entered — even when out of van stock
      if (inStockOnly && Number(p.rep_stock || 0) <= 0 && !hasQty && !onPreorder) {
        return false;
      }

      if (search.trim()) {
        const q = search.toLowerCase();
        return p.name.toLowerCase().includes(q) || (p.sku || '').toLowerCase().includes(q);
      }
      return true;
    });
  }, [products, activeCat, search, inStockOnly, qtys, preorderProductIds]);

  const billTotal = useMemo(() => {
    let total = 0;
    products.forEach(p => {
      const q = qtys[p.id];
      if (!q) return;
      const cs  = Number(q.cs  || 0);
      const pcs = Number(q.pcs || 0);
      const caseSize = Number(p.case_size || 1);
      const qty = cs * caseSize + pcs;
      if (qty <= 0) return;
      const billingPrice = calcBillingPrice(p, discountPct);
      total += round2(qty * billingPrice);
    });
    return round2(total);
  }, [qtys, products, discountPct]);

  const selectedItems = useMemo(() => {
    const result = [];
    products.forEach(p => {
      const q = qtys[p.id];
      if (!q) return;
      const cs  = Number(q.cs  || 0);
      const pcs = Number(q.pcs || 0);
      const caseSize = Number(p.case_size || 1);
      const qty = round2(cs * caseSize + pcs);
      if (qty <= 0) return;
      const billingPrice = calcBillingPrice(p, discountPct);
      const mrp = round2(Number(p.retail_price) > 0 ? Number(p.retail_price) : Number(p.default_selling_price));
      const discountPerUnit = round2(Math.max(0, mrp - billingPrice));
      result.push({
        productId:   p.product_id ?? p.id,
        productName: p.name,
        sku:         p.sku,
        cs, pcs, caseSize,
        qty,
        mrp,
        discountPerUnit,
        unitPrice:   Number(p.default_selling_price),
        billingPrice,
        extraDiscountPercent: 0,
        lineTotal:   round2(qty * billingPrice),
        isFreeIssue: false,
      });
      // Append free issue line if applicable
      const freeQty = calcFreeIssue(qty, p.free_issue);
      if (freeQty > 0) {
        result.push({
          productId:   p.product_id ?? p.id,
          productName: p.name + ' (Free Issue)',
          sku:         p.sku,
          cs: 0, pcs: freeQty, caseSize: 1,
          qty: freeQty,
          mrp: 0,
          discountPerUnit: 0,
          unitPrice: 0,
          billingPrice: 0,
          extraDiscountPercent: 0,
          lineTotal: 0,
          isFreeIssue: true,
        });
      }
    });
    return result;
  }, [qtys, products, discountPct]);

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

  async function handleNext() {
    const draft = {
      shopId, routeId,
      shopName:     shopCtx.shopName,
      shopAddress:  shopCtx.shopAddress,
      shopWhatsApp: shopCtx.shopWhatsApp || null,
      routeName:    shopCtx.routeName,
      routeRegion:  shopCtx.routeRegion,
      discountPercent: discountPct,
      creditLimit, outstanding,
      availableCredit: availCredit,
      customerId:  shopCtx.customerId,
      qtys,
      items: selectedItems,
      billTotal,
      billTotalBase: billTotal,
      maxDiscountPercent: maxDiscCap,
      additionalDiscountPct: 0,
      ...(openPreorder?.ref?.id
        ? {
            salesReferenceId: openPreorder.ref.id,
            preorderNumber: openPreorder.ref.preorder_number,
          }
        : {}),
    };
    await saveInvoiceDraft(shopId, draft);
    navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice/payment`, { state: shopCtx });
  }

  const creditUsedPct = creditLimit > 0
    ? Math.min(100, Math.round(((outstanding + billTotal) / creditLimit) * 100))
    : 0;
  const aclAfterBill = round2(availCredit - billTotal);

  return (
    <div className="rep-wiz-page">

      {/* ── Sticky header ── */}
      <div className="rep-wiz-header">
        <div className="rep-wiz-header-row">
          <button className="rep-wiz-back" onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}>
            <ChevronLeft /> {shopCtx.shopName || 'Shop'}
          </button>
          <div className="rep-wiz-steps"><span className="rep-wiz-dot active"/><span className="rep-wiz-dot"/><span className="rep-wiz-dot"/></div>
          <button className="rep-wiz-search-btn" onClick={() => document.getElementById('prod-search')?.focus()}>
            <SearchIcon />
          </button>
        </div>
        <div className="rep-wiz-bill-bar">
          <div className="rep-wiz-bill-total">
            <span>This Bill</span>
            <strong>{fmtMoney(billTotal)}</strong>
          </div>
          <div className="rep-wiz-acl">
            <span>ACL after</span>
            <strong className={aclAfterBill < 0 ? 'text-danger' : ''}>{fmtMoney(Math.max(0, aclAfterBill))}</strong>
          </div>
        </div>
        <div className="rep-wiz-credit-track">
          <div className="rep-wiz-credit-fill" style={{ width: `${creditUsedPct}%`, background: creditUsedPct > 90 ? '#ef4444' : creditUsedPct > 70 ? '#f59e0b' : '#10b981' }} />
        </div>

        {/* Search */}
        <div className="rep-wiz-search">
          <SearchIcon />
          <input id="prod-search" type="text" placeholder="Search products…" value={search} onChange={e => setSearch(e.target.value)} />
          {search && <button className="rep-wiz-search-clear" onClick={() => setSearch('')}><XIcon /></button>}
        </div>
      </div>

      {(!isOnline || fromCache) && (
        <div style={{ margin: '8px 14px 0', padding: '10px 12px', background: '#fef3c7', borderRadius: 8, fontSize: 12, color: '#92400e' }}>
          {!isOnline
            ? 'Offline — using cached products and van stock. Invoice will sync when you reconnect.'
            : 'Using cached product list from your last online visit.'}
        </div>
      )}

      {hasPreorderTab && (
        <div
          style={{
            margin: '0 14px',
            padding: '8px 12px',
            borderRadius: 10,
            background: 'linear-gradient(90deg, #ecfdf5 0%, #d1fae5 100%)',
            border: '1px solid #6ee7b7',
            fontSize: 12,
            color: '#065f46',
            fontWeight: 600,
          }}
        >
          Pre-order{' '}
          <span className="mono" style={{ fontWeight: 800 }}>
            {openPreorder.ref.preorder_number || `PR-${openPreorder.ref.id}`}
          </span>
          {' '}— {openPreorder.items.length} line{openPreorder.items.length !== 1 ? 's' : ''} loaded. Use the{' '}
          <strong>Pre-order</strong> tab below to review.
        </div>
      )}

      {/* ── Category tabs + In Stock toggle ── */}
      <div className="rep-cat-tabs" style={{ justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', flex: 1 }}>
          <button className={`rep-cat-tab${activeCat === 'ALL' ? ' active' : ''}`} onClick={() => setActiveCat('ALL')}>All</button>
          {hasPreorderTab && (
            <button
              type="button"
              className={`rep-cat-tab${activeCat === PREORDER_CAT ? ' active' : ''}`}
              onClick={() => setActiveCat(PREORDER_CAT)}
              style={activeCat === PREORDER_CAT ? { background: '#7c3aed', borderColor: '#7c3aed' } : undefined}
            >
              Pre-order ({openPreorder.items.length})
            </button>
          )}
          {categories.map(c => (
            <button key={c.id} className={`rep-cat-tab${activeCat === c.name ? ' active' : ''}`} onClick={() => setActiveCat(c.name)}>
              {c.name}
            </button>
          ))}
        </div>
        <button
          onClick={() => setInStockOnly(v => !v)}
          style={{
            flexShrink: 0, marginLeft: 8,
            padding: '4px 10px', borderRadius: 20, fontSize: 12, fontWeight: 600,
            border: `1.5px solid ${inStockOnly ? '#10b981' : '#ccc'}`,
            background: inStockOnly ? '#10b981' : 'transparent',
            color: inStockOnly ? '#fff' : '#888',
            cursor: 'pointer', whiteSpace: 'nowrap',
          }}
        >
          {inStockOnly ? '● In Stock' : '○ In Stock'}
        </button>
      </div>

      {/* ── Product list ── */}
      <div className="rep-wiz-content">
        {loading && <div className="rep-list-empty">Loading products…</div>}
        {!loading && loadErr && <div className="rep-list-empty" style={{ color: '#ef4444' }}>{loadErr}</div>}
        {!loading && !loadErr && filtered.length === 0 && (
          <div className="rep-list-empty">
            {activeCat === PREORDER_CAT
              ? 'No pre-order lines match finished goods on your van list. Check product setup with admin.'
              : products.length === 0
                ? 'No finished goods found. Ask admin to mark products as "Finished Good" in the Products page.'
                : 'No products match your search.'}
          </div>
        )}

        {filtered.map(p => {
          const q = qtys[p.id] || { cs: '', pcs: '' };
          const billingPrice = calcBillingPrice(p, discountPct);
          const cs  = Number(q.cs  || 0);
          const pcs = Number(q.pcs || 0);
          const qty = cs * Number(p.case_size || 1) + pcs;
          const hasQty = qty > 0;
          const onPreorder = preorderProductIds.has(Number(p.id));
          const freeQty = hasQty ? calcFreeIssue(qty, p.free_issue) : 0;

          return (
            <div key={p.id} className={`rep-product-card${hasQty ? ' has-qty' : ''}${onPreorder ? ' has-preorder' : ''}`}>
              <div className="rep-product-top">
                <div className="rep-product-name">
                  {p.name}
                  {onPreorder && (
                    <span style={{
                      marginLeft: 6, fontSize: 9, fontWeight: 800, textTransform: 'uppercase',
                      letterSpacing: 0.5, color: '#7c3aed', background: '#ede9fe',
                      padding: '2px 6px', borderRadius: 4, verticalAlign: 'middle',
                    }}>
                      Pre-order
                    </span>
                  )}
                  {Number(p.retail_price) > 0 && (
                    <span className="rep-product-mrp">MRP {Number(p.retail_price).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}</span>
                  )}
                </div>
                <div className="rep-product-price">{fmtMoney(billingPrice)}</div>
              </div>
              <div className="rep-product-meta">
                <span className="rep-product-sku">{p.sku}</span>
                <span className="rep-product-stk" style={Number(p.rep_stock || 0) <= 0 && onPreorder ? { color: '#d97706' } : undefined}>
                  STK {Number(p.rep_stock || 0).toFixed(1)}
                  {Number(p.rep_stock || 0) <= 0 && onPreorder ? ' · order anyway' : ''}
                </span>
              </div>
              {inStockOnly || onPreorder ? (
                <>
                <div className="rep-qty-row">
                  <div className="rep-qty-field">
                    <label>cs ({p.case_size || 1})</label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      step="1"
                      value={q.cs}
                      placeholder="0"
                      onChange={e => setCs(p.id, e.target.value)}
                      className="rep-qty-input"
                    />
                  </div>
                  <div className="rep-qty-field">
                    <label>pcs</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="1"
                      value={q.pcs}
                      placeholder="0"
                      onChange={e => setPcs(p.id, e.target.value)}
                      onBlur={() => handlePcsBlur(p.id, Number(p.case_size || 1))}
                      className="rep-qty-input"
                    />
                  </div>
                  {hasQty && <span className="rep-qty-total">= {qty} pcs</span>}
                  {hasQty && <span className="rep-qty-divider" />}
                  {hasQty && (
                    <span className="rep-qty-line-total">
                      {round2(qty * billingPrice).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  )}
                </div>
                {freeQty > 0 && (
                  <div style={{
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                    marginTop: 4, padding: '3px 10px', borderRadius: 20,
                    background: '#dcfce7', border: '1px solid #86efac',
                    fontSize: 12, fontWeight: 700, color: '#15803d',
                  }}>
                    FREE: +{freeQty} pcs
                  </div>
                )}
                </>
              ) : (
                <div style={{ padding: '4px 0 2px', fontSize: 11, color: '#94a3b8', fontStyle: 'italic' }}>
                  Enable "In Stock" to add this product
                </div>
              )}
            </div>
          );
        })}
        <div style={{ height: 80 }} />
      </div>

      {/* ── Sticky footer ── */}
      <div className="rep-wiz-footer">
        <div className="rep-wiz-footer-summary">
          {selectedItems.length} item{selectedItems.length !== 1 ? 's' : ''} · {fmtMoney(billTotal)}
        </div>
        <button
          className="rep-wiz-next-btn"
          disabled={selectedItems.length === 0}
          onClick={handleNext}
        >
          Payment <ChevronRight />
        </button>
      </div>
    </div>
  );
}

function ChevronLeft()  { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>; }
function ChevronRight() { return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6"/></svg>; }
function SearchIcon()   { return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>; }
function XIcon()        { return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>; }
