import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { customerReturnsApi } from '../services/day9';
import { productsApi } from '../services/day3';
import { useFormDraft } from '../utils';

const DRAFT_INIT = { returnType: 'credit', replacementQty: '' };

const REASONS = [
  { value: 'expired',    label: 'Expired' },
  { value: 'damaged',    label: 'Damaged' },
  { value: 'wrong_item', label: 'Wrong item' },
  { value: 'other',      label: 'Other' },
];

const STATUS_COLORS = {
  paid:      { bg: '#d1fae5', color: '#065f46' },
  partial:   { bg: '#fef3c7', color: '#92400e' },
  unpaid:    { bg: '#fee2e2', color: '#991b1b' },
  cancelled: { bg: '#f3f4f6', color: '#6b7280' },
};

function fmt(n) {
  return Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(d) {
  return d ? new Date(d).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
}

export default function ReturnNew() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [draft, setDraft, clearDraft] = useFormDraft('return-new-v2', DRAFT_INIT);
  const returnType = draft.returnType;
  const setReturnType = (v) => setDraft(d => ({ ...d, returnType: v }));
  const replacementQty = draft.replacementQty;
  const setReplacementQty = (v) => setDraft(d => ({ ...d, replacementQty: v }));

  // Invoice search
  const [searchQuery, setSearchQuery] = useState(searchParams.get('invoiceNumber') || '');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const searchRef = useRef(null);
  const dropdownRef = useRef(null);

  // Selected invoice + allocations
  const [invoice, setInvoice] = useState(null);
  const [allocations, setAllocations] = useState([]);
  const [qtyByAlloc, setQtyByAlloc] = useState({});
  const [reasonByAlloc, setReasonByAlloc] = useState({});
  const [loadingAllocs, setLoadingAllocs] = useState(false);

  // Replacement product search
  const [replSearch, setReplSearch] = useState('');
  const [replResults, setReplResults] = useState([]);
  const [replLoading, setReplLoading] = useState(false);
  const [replShowDropdown, setReplShowDropdown] = useState(false);
  const [replacementProduct, setReplacementProduct] = useState(null);

  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  // Close dropdowns on outside click
  useEffect(() => {
    const handler = (e) => {
      if (!dropdownRef.current?.contains(e.target) && !searchRef.current?.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Auto-load if invoiceId passed via URL (legacy support)
  const initialInvId = searchParams.get('invoiceId');
  useEffect(() => {
    if (initialInvId) loadAllocations(parseInt(initialInvId, 10));
  }, []); // eslint-disable-line

  const onSearchInput = async (val) => {
    setSearchQuery(val);
    if (val.trim().length < 2) { setSearchResults([]); setShowDropdown(false); return; }
    setSearchLoading(true);
    try {
      const res = await customerReturnsApi.searchInvoice(val.trim());
      setSearchResults(res.data.invoices || []);
      setShowDropdown(true);
    } catch {
      setSearchResults([]);
    } finally {
      setSearchLoading(false);
    }
  };

  const onSelectInvoice = (inv) => {
    setSearchQuery(inv.invoice_number);
    setShowDropdown(false);
    setSearchResults([]);
    loadAllocations(inv.id);
  };

  const loadAllocations = async (invoiceId) => {
    setErr('');
    setInvoice(null);
    setAllocations([]);
    setQtyByAlloc({});
    setReasonByAlloc({});
    setLoadingAllocs(true);
    try {
      const res = await customerReturnsApi.eligible(invoiceId);
      const { invoice: inv, allocations: all } = res.data;
      setInvoice(inv);
      setAllocations(all);
      const q = {}; const r = {};
      all.forEach((a) => { q[a.allocation_id] = ''; r[a.allocation_id] = 'damaged'; });
      setQtyByAlloc(q);
      setReasonByAlloc(r);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Could not load invoice');
    } finally {
      setLoadingAllocs(false);
    }
  };

  // Replacement product search
  const onReplInput = async (val) => {
    setReplSearch(val);
    setReplacementProduct(null);
    if (val.trim().length < 2) { setReplResults([]); setReplShowDropdown(false); return; }
    setReplLoading(true);
    try {
      const res = await productsApi.list({ search: val.trim(), isActive: 'true' });
      setReplResults(res.data.products || []);
      setReplShowDropdown(true);
    } catch {
      setReplResults([]);
    } finally {
      setReplLoading(false);
    }
  };

  const onSelectRepl = (p) => {
    setReplacementProduct(p);
    setReplSearch(`${p.name}${p.sku ? ` (${p.sku})` : ''}`);
    setReplShowDropdown(false);
  };

  const selectedLines = allocations.filter(a => {
    const q = parseFloat(qtyByAlloc[a.allocation_id]);
    return Number.isFinite(q) && q > 0;
  });
  const returnTotal = selectedLines.reduce((s, a) => {
    const q = parseFloat(qtyByAlloc[a.allocation_id]);
    return s + q * (a.sale_unit_price || a.unit_cost);
  }, 0);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    const lines = [];
    for (const a of allocations) {
      const q = parseFloat(qtyByAlloc[a.allocation_id]);
      if (Number.isFinite(q) && q > 0) {
        lines.push({ allocationId: a.allocation_id, qty: q, reason: reasonByAlloc[a.allocation_id] || 'damaged' });
      }
    }
    if (!lines.length) { setErr('Enter quantity on at least one line'); return; }
    const payload = { invoiceId: invoice.id, returnType, lines };
    if (returnType === 'exchange') {
      if (!replacementProduct) { setErr('Select a replacement product'); return; }
      const rq = parseFloat(replacementQty);
      if (!Number.isFinite(rq) || rq <= 0) { setErr('Replacement qty must be > 0'); return; }
      payload.replacementProductId = replacementProduct.id;
      payload.replacementQty = rq;
    }
    setBusy(true);
    try {
      const res = await customerReturnsApi.create(payload);
      clearDraft();
      navigate(`/returns/${res.data.return.id}`);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Create failed');
    } finally {
      setBusy(false);
    }
  };

  const statusStyle = invoice ? (STATUS_COLORS[invoice.status] || STATUS_COLORS.unpaid) : {};

  return (
    <Layout title="New Return">
      <div style={{ marginBottom: '12px' }}>
        <Link to="/returns" style={{ fontSize: '13px', color: 'var(--text-3)' }}>← Returns</Link>
      </div>
      {err && <p className="text-error" style={{ marginBottom: '12px' }}>{err}</p>}

      {/* Invoice Search */}
      <div className="card" style={{ marginBottom: '12px' }}>
        <h3 className="card-title">Search Invoice</h3>
        <div style={{ position: 'relative', maxWidth: '380px' }}>
          <input
            ref={searchRef}
            className="form-input"
            type="text"
            placeholder="Type invoice number e.g. INV-2026-00042"
            value={searchQuery}
            onChange={(e) => onSearchInput(e.target.value)}
            onFocus={() => searchResults.length > 0 && setShowDropdown(true)}
            style={{ width: '100%' }}
          />
          {searchLoading && (
            <span style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', fontSize: '12px', color: 'var(--text-3)' }}>
              Searching…
            </span>
          )}
          {showDropdown && searchResults.length > 0 && (
            <div ref={dropdownRef} style={{
              position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100,
              background: 'var(--surface-1)', border: '1px solid var(--border)',
              borderRadius: '6px', boxShadow: '0 4px 12px rgba(0,0,0,0.12)', maxHeight: '280px', overflowY: 'auto',
            }}>
              {searchResults.map((inv) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => onSelectInvoice(inv)}
                  style={{
                    display: 'block', width: '100%', textAlign: 'left', padding: '10px 12px',
                    background: 'none', border: 'none', borderBottom: '1px solid var(--border)',
                    cursor: 'pointer', fontSize: '13px',
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = 'var(--surface-2)'}
                  onMouseLeave={(e) => e.currentTarget.style.background = 'none'}
                >
                  <div style={{ fontWeight: 600 }}>{inv.invoice_number}</div>
                  <div style={{ color: 'var(--text-3)', fontSize: '12px' }}>
                    {inv.shop_name || inv.customer_name} · {fmtDate(inv.created_at)} · Rs {fmt(inv.total_amount)}
                    {' '}
                    <span style={{ ...STATUS_COLORS[inv.status], padding: '1px 6px', borderRadius: '10px', fontSize: '11px' }}>
                      {inv.status}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
        {loadingAllocs && <p style={{ fontSize: '13px', color: 'var(--text-3)', marginTop: '8px' }}>Loading invoice…</p>}
      </div>

      {/* Invoice Header Card */}
      {invoice && (
        <div className="card" style={{ marginBottom: '12px', borderLeft: '4px solid var(--accent)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <div style={{ fontSize: '18px', fontWeight: 700, marginBottom: '4px' }}>{invoice.invoice_number}</div>
              <div style={{ fontSize: '13px', color: 'var(--text-2)', display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                <span><strong>Shop:</strong> {invoice.shop_name || '—'}</span>
                <span><strong>Customer:</strong> {invoice.customer_name}</span>
                <span><strong>Date:</strong> {fmtDate(invoice.created_at)}</span>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <span style={{
                ...statusStyle, padding: '3px 10px', borderRadius: '12px',
                fontSize: '12px', fontWeight: 600, textTransform: 'capitalize',
              }}>
                {invoice.status}
              </span>
              <div style={{ marginTop: '6px', fontSize: '13px', color: 'var(--text-2)' }}>
                Total: <strong>Rs {fmt(invoice.total_amount)}</strong>
              </div>
              {Number(invoice.balance_due) > 0 && (
                <div style={{ fontSize: '12px', color: '#b91c1c' }}>
                  Balance due: Rs {fmt(invoice.balance_due)}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {allocations.length > 0 && (
        <form onSubmit={submit}>
          {/* Return Type */}
          <div className="card" style={{ marginBottom: '12px' }}>
            <h3 className="card-title">Return Type</h3>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px', cursor: 'pointer' }}>
              <input type="radio" name="rt" checked={returnType === 'credit'} onChange={() => setReturnType('credit')} />
              <div>
                <div style={{ fontWeight: 500 }}>Credit Note</div>
                <div style={{ fontSize: '12px', color: 'var(--text-3)' }}>Credited against outstanding invoices</div>
              </div>
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
              <input type="radio" name="rt" checked={returnType === 'exchange'} onChange={() => setReturnType('exchange')} />
              <div>
                <div style={{ fontWeight: 500 }}>Exchange</div>
                <div style={{ fontSize: '12px', color: 'var(--text-3)' }}>Replacement product issued from marketing stock</div>
              </div>
            </label>

            {returnType === 'exchange' && (
              <div style={{ marginTop: '14px', padding: '12px', background: 'var(--surface-2)', borderRadius: '6px' }}>
                <div style={{ fontWeight: 600, marginBottom: '8px', fontSize: '13px' }}>Replacement Product</div>
                <div style={{ position: 'relative', marginBottom: '10px' }}>
                  <input
                    className="form-input"
                    type="text"
                    placeholder="Search product name or SKU…"
                    value={replSearch}
                    onChange={(e) => onReplInput(e.target.value)}
                    style={{ width: '100%' }}
                  />
                  {replLoading && (
                    <span style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', fontSize: '12px', color: 'var(--text-3)' }}>
                      Searching…
                    </span>
                  )}
                  {replShowDropdown && replResults.length > 0 && (
                    <div style={{
                      position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 100,
                      background: 'var(--surface-1)', border: '1px solid var(--border)',
                      borderRadius: '6px', boxShadow: '0 4px 12px rgba(0,0,0,0.12)', maxHeight: '200px', overflowY: 'auto',
                    }}>
                      {replResults.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => onSelectRepl(p)}
                          style={{
                            display: 'block', width: '100%', textAlign: 'left', padding: '8px 12px',
                            background: 'none', border: 'none', borderBottom: '1px solid var(--border)',
                            cursor: 'pointer', fontSize: '13px',
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.background = 'var(--surface-2)'}
                          onMouseLeave={(e) => e.currentTarget.style.background = 'none'}
                        >
                          <div style={{ fontWeight: 500 }}>{p.name}</div>
                          {p.sku && <div style={{ fontSize: '11px', color: 'var(--text-3)' }}>SKU: {p.sku}</div>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                {replacementProduct && (
                  <div style={{ fontSize: '13px', color: 'var(--text-2)', marginBottom: '8px' }}>
                    Selected: <strong>{replacementProduct.name}</strong>
                    {replacementProduct.sku && ` · SKU: ${replacementProduct.sku}`}
                  </div>
                )}
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label className="form-label">Replacement Qty</label>
                  <input
                    className="form-input"
                    type="number"
                    step="0.001"
                    min="0"
                    value={replacementQty}
                    onChange={(e) => setReplacementQty(e.target.value)}
                    style={{ width: '120px' }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Return Lines */}
          <div className="card" style={{ marginBottom: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 className="card-title" style={{ margin: 0 }}>Return Lines</h3>
              {selectedLines.length > 0 && (
                <div style={{ fontSize: '13px', color: 'var(--text-2)' }}>
                  {selectedLines.length} item{selectedLines.length !== 1 ? 's' : ''} · Est. value:{' '}
                  <strong style={{ color: 'var(--text-1)' }}>Rs {fmt(returnTotal)}</strong>
                </div>
              )}
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>SKU</th>
                    <th>Batch</th>
                    <th>Expiry</th>
                    <th style={{ textAlign: 'right' }}>Unit Price</th>
                    <th style={{ textAlign: 'right' }}>Sold</th>
                    <th style={{ textAlign: 'right' }}>Returned</th>
                    <th style={{ textAlign: 'right' }}>Returnable</th>
                    <th style={{ width: '100px' }}>Return Qty</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {allocations.map((a) => {
                    const qty = parseFloat(qtyByAlloc[a.allocation_id]);
                    const hasQty = Number.isFinite(qty) && qty > 0;
                    const overLimit = hasQty && qty > a.remaining_qty + 1e-9;
                    return (
                      <tr key={a.allocation_id} style={hasQty ? { background: '#f0fdf4' } : undefined}>
                        <td style={{ fontWeight: 500 }}>{a.product_name}</td>
                        <td style={{ color: 'var(--text-3)', fontSize: '12px' }}>{a.sku || '—'}</td>
                        <td style={{ fontFamily: 'monospace', fontSize: '12px' }}>{a.batch_no}</td>
                        <td style={{ fontSize: '12px', color: 'var(--text-3)' }}>
                          {a.expiry_date ? fmtDate(a.expiry_date) : '—'}
                        </td>
                        <td style={{ textAlign: 'right', fontSize: '13px' }}>
                          Rs {fmt(a.sale_unit_price || a.unit_cost)}
                        </td>
                        <td style={{ textAlign: 'right', fontSize: '13px' }}>{a.sold_qty}</td>
                        <td style={{ textAlign: 'right', fontSize: '13px', color: a.returned_or_pending_qty > 0 ? '#b91c1c' : 'var(--text-3)' }}>
                          {a.returned_or_pending_qty > 0 ? a.returned_or_pending_qty : '—'}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 600, color: a.remaining_qty > 0 ? '#065f46' : '#9ca3af' }}>
                          {a.remaining_qty}
                        </td>
                        <td>
                          <input
                            className="form-input"
                            type="number"
                            step="0.001"
                            min="0"
                            max={a.remaining_qty}
                            value={qtyByAlloc[a.allocation_id] ?? ''}
                            onChange={(e) => setQtyByAlloc((prev) => ({ ...prev, [a.allocation_id]: e.target.value }))}
                            placeholder="0"
                            style={{ width: '80px', borderColor: overLimit ? '#ef4444' : undefined }}
                            disabled={a.remaining_qty <= 0}
                          />
                          {overLimit && (
                            <div style={{ fontSize: '10px', color: '#ef4444' }}>Max {a.remaining_qty}</div>
                          )}
                        </td>
                        <td>
                          <select
                            className="form-input"
                            value={reasonByAlloc[a.allocation_id] || 'damaged'}
                            onChange={(e) => setReasonByAlloc((prev) => ({ ...prev, [a.allocation_id]: e.target.value }))}
                            disabled={a.remaining_qty <= 0}
                          >
                            {REASONS.map((o) => (
                              <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p style={{ fontSize: '12px', color: 'var(--text-3)', marginTop: '8px' }}>
              Returns use FIFO batch allocations. Invoices created before batch tracking was enabled cannot be returned here.
            </p>
          </div>

          <button type="submit" className="btn btn-primary" disabled={busy || selectedLines.length === 0}>
            {busy ? 'Submitting…' : `Submit Return${selectedLines.length > 0 ? ` (${selectedLines.length} line${selectedLines.length !== 1 ? 's' : ''})` : ''}`}
          </button>
        </form>
      )}
    </Layout>
  );
}
