import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { shopApi } from '../services/day7';
import { salesReferenceApi } from '../services/day8';
import { useToast } from '../components/Toast';
import { useAuth } from '../context/AuthContext';
import { totalQtyToCsPcs } from '../utils/repQty';

function fmtMoney(n) {
  if (!n && n !== 0) return 'Rs 0.00';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

function preorderNumberFromRef(ref) {
  if (!ref?.id || !ref?.created_at) return '';
  const y = new Date(ref.created_at).getFullYear();
  return `PR-${y}-${String(ref.id).padStart(5, '0')}`;
}

/** DD/MM/YYYY from YYYY-MM-DD */
function isoToDisplay(iso) {
  if (!iso || typeof iso !== 'string') return '—';
  const p = iso.slice(0, 10).split('-');
  if (p.length !== 3) return iso;
  const [y, m, d] = p;
  return `${d}/${m}/${y}`;
}

function formatCsPcsQty(item) {
  const caseSize = Math.max(1, parseInt(String(item.pack_case_size ?? item.case_size ?? 1), 10) || 1);
  const q = Number(item.quantity || 0);
  if (caseSize <= 1) {
    return `${round2(q)} pcs`;
  }
  const cs = Math.floor(q / caseSize);
  const pcs = round2(q - cs * caseSize);
  const pcsStr = Number.isInteger(pcs) ? String(pcs) : String(pcs);
  return `${cs}cs +${pcsStr}`;
}

function IconChevronLeft() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="15 18 9 12 15 6" />
    </svg>
  );
}

function IconPrint() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="6 9 6 2 18 2 18 9" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

export default function RepPreOrderConfirm() {
  const { routeId, shopId, refId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const showToast = useToast();
  const { user } = useAuth();
  const canConfirm = user?.role === 'sales_rep';
  const shopCtx = location.state || {};
  const shopName = shopCtx.shopName || 'Shop';

  const [ref, setRef] = useState(null);
  const [items, setItems] = useState([]);
  const [credit, setCredit] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [submitting, setSubmitting] = useState(false);

  const toPreorderEdit = () => navigate(`/rep/routes/${routeId}/shops/${shopId}/preorder`, { state: shopCtx });

  useEffect(() => {
    const idNum = parseInt(refId, 10);
    if (!refId || refId === 'undefined' || Number.isNaN(idNum)) {
      setErr('Invalid order link. Go back and create the order again.');
      setLoading(false);
      return;
    }
    let cancelled = false;
    Promise.all([salesReferenceApi.get(String(idNum)), shopApi.get(shopId)])
      .then(([rRef, rShop]) => {
        if (cancelled) return;
        setRef(rRef.data?.sales_reference ?? null);
        setItems(rRef.data?.items ?? []);
        setCredit(rShop.data?.credit ?? null);
      })
      .catch((e) => setErr(e.response?.data?.message || 'Failed to load order'))
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refId, shopId]);

  const orderTotal = useMemo(
    () => round2(items.reduce((s, i) => s + round2(Number(i.unit_price || 0) * Number(i.quantity || 0)), 0)),
    [items]
  );

  const avail = Number(credit?.available_credit ?? 0);
  const aclAfter = round2(Math.max(0, avail - orderTotal));

  const cardHeadDate = useMemo(() => {
    if (!ref) return '';
    const raw = ref.visit_date || ref.created_at;
    if (!raw) return '';
    return new Date(raw).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
  }, [ref]);

  const preorderNo = ref ? ref.preorder_number || preorderNumberFromRef(ref) : '';

  async function handleConfirm() {
    if (!deliveryDate) {
      showToast('Choose a delivery date', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await salesReferenceApi.confirm(String(ref.id), { deliveryDate });

      // Pre-fill the invoice draft with the pre-order quantities
      const qtys = {};
      items.forEach((item) => {
        qtys[item.product_id] = totalQtyToCsPcs(
          item.quantity,
          item.pack_case_size ?? item.case_size ?? 1
        );
      });
      sessionStorage.setItem(
        `rep-invoice-draft-${shopId}`,
        JSON.stringify({
          shopId,
          routeId,
          qtys,
          salesReferenceId: ref.id,
          preorderNumber: preorderNo,
          ...shopCtx,
        })
      );

      showToast('Pre-order confirmed!', 'success');
      navigate(`/rep/routes/${routeId}/shops/${shopId}/invoice`, {
        state: { ...shopCtx, fromPreorder: true, preorderId: ref.id },
      });
    } catch (e) {
      showToast(e.response?.data?.message || 'Could not confirm order', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="rep-po-confirm">
        <header className="rep-po-confirm__header">
          <div className="rep-po-confirm__header-row">
            <button type="button" className="rep-po-confirm__back" onClick={() => navigate(-1)}>
              <IconChevronLeft /> Edit
            </button>
            <div style={{ width: 40 }} />
          </div>
        </header>
        <div className="rep-po-confirm__center-msg">Loading…</div>
      </div>
    );
  }

  if (err || !ref) {
    return (
      <div className="rep-po-confirm">
        <header className="rep-po-confirm__header">
          <div className="rep-po-confirm__header-row">
            <button type="button" className="rep-po-confirm__back" onClick={() => navigate(-1)}>
              <IconChevronLeft /> Back
            </button>
            <div style={{ width: 40 }} />
          </div>
        </header>
        <div className="rep-po-confirm__center-msg" style={{ color: '#b91c1c', fontWeight: 600 }}>
          {err || 'Order not found'}
        </div>
      </div>
    );
  }

  if (ref.status !== 'draft') {
    return (
      <div className="rep-po-confirm">
        <header className="rep-po-confirm__header">
          <div className="rep-po-confirm__header-row">
            <button type="button" className="rep-po-confirm__back" onClick={() => navigate(`/rep/routes/${routeId}/shops/${shopId}`, { state: shopCtx })}>
              <IconChevronLeft /> Shop
            </button>
            <div style={{ width: 40 }} />
          </div>
          <div className="rep-po-confirm__shop-title">{shopName}</div>
        </header>
        <main className="rep-po-confirm__main">
          <article className="rep-po-confirm__card">
            <p style={{ fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
              {ref.status === 'open'
                ? 'This pre-order is already confirmed. Go visit the shop and create an invoice when ready.'
                : ref.status === 'completed'
                ? 'All stock from this pre-order has been invoiced. Nothing left to do.'
                : `This order is already ${ref.status}.`}
            </p>
          </article>
        </main>
      </div>
    );
  }

  return (
    <div className="rep-po-confirm">
      <header className="rep-po-confirm__header no-print">
        <div className="rep-po-confirm__header-row">
          <button type="button" className="rep-po-confirm__back" onClick={toPreorderEdit}>
            <IconChevronLeft /> Edit
          </button>
          <div className="rep-po-confirm__steps" aria-hidden>
            <span className="rep-po-confirm__step rep-po-confirm__step--on" />
            <span className="rep-po-confirm__step rep-po-confirm__step--on" />
          </div>
          <button type="button" className="rep-po-confirm__print" onClick={() => window.print()} aria-label="Print order preview">
            <IconPrint />
          </button>
        </div>
      </header>

      <main className="rep-po-confirm__main">
        <article className="rep-po-confirm__card" id="rep-preorder-print">
          <div className="rep-po-confirm__card-head">
            <span className="rep-po-confirm__label-preview">ORDER PREVIEW</span>
            <span className="rep-po-confirm__head-date">{cardHeadDate}</span>
          </div>
          <div className="rep-po-confirm__meta-line">
            {preorderNo} · This order {fmtMoney(orderTotal)} · ACL after (est.) {fmtMoney(aclAfter)}
          </div>

          <hr className="rep-po-confirm__hr" />

          <div className="rep-po-confirm__sec">ITEMS</div>
          {items.map((item) => (
            <div key={item.id} className="rep-po-confirm__line">
              <div>
                <div className="rep-po-confirm__line-name">{item.product_name}</div>
                <div className="rep-po-confirm__line-sub">
                  {formatCsPcsQty(item)} × {fmtMoney(item.unit_price)}
                </div>
              </div>
              <div className="rep-po-confirm__line-amt">{fmtMoney(round2(Number(item.unit_price || 0) * Number(item.quantity || 0)))}</div>
            </div>
          ))}

          <hr className="rep-po-confirm__hr" />

          <div className="rep-po-confirm__net">
            <span>Net Total</span>
            <span>{fmtMoney(orderTotal)}</span>
          </div>

          <div className="rep-po-confirm__delivery">
            <div className="rep-po-confirm__delivery-label">Delivery date</div>
            <div className="rep-po-confirm__delivery-date">{isoToDisplay(deliveryDate)}</div>
            <input
              type="date"
              className="rep-po-confirm__date-input"
              value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)}
              aria-label="Change delivery date"
            />
          </div>
        </article>

        <p className="rep-po-confirm__fine">
          Confirming saves this pre-order. No stock is moved. When you visit the shop, create an invoice normally — stock will be deducted from your van at that point.
        </p>
      </main>

      <footer className="rep-po-confirm__footer no-print">
        <div className="rep-po-confirm__footer-inner">
          <button type="button" className="rep-po-confirm__btn-edit" onClick={toPreorderEdit}>
            <IconChevronLeft /> Edit
          </button>
          <button type="button" className="rep-po-confirm__btn-confirm" disabled={submitting || !canConfirm} onClick={handleConfirm}>
            <IconCheck /> {submitting ? 'Saving…' : canConfirm ? 'Confirm' : 'Rep confirms only'}
          </button>
        </div>
      </footer>
    </div>
  );
}
