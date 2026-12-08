import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import { salesReferenceApi, invoiceApi } from '../services/day8';

function preorderNumber(ref) {
  if (!ref?.id || !ref?.created_at) return `PR-${ref.id}`;
  const y = new Date(ref.created_at).getFullYear();
  return `PR-${y}-${String(ref.id).padStart(5, '0')}`;
}

function fmtMoney(n) {
  if (n == null || Number.isNaN(Number(n))) return 'Rs 0.00';
  return 'Rs ' + Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(d) {
  if (!d) return '—';
  return String(d).slice(0, 10);
}

export default function OrderManagement() {
  const { user } = useAuth();
  const isOffice = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant';
  const canBill = isOffice || user?.role === 'agent';
  const canCancel = user?.role !== 'agent';

  const [statusFilter, setStatusFilter] = useState('open');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [availLoading, setAvailLoading] = useState(false);

  const [view, setView] = useState(null);

  const [invoiceModal, setInvoiceModal] = useState(null);
  const [payMode, setPayMode] = useState('credit');
  const [dueDate, setDueDate] = useState(() => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  const [chequeAmt, setChequeAmt] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [missModal, setMissModal] = useState(null);
  const [missReason, setMissReason] = useState('');
  const [missSubmitting, setMissSubmitting] = useState(false);

  const load = () => {
    setLoading(true);
    setErr('');
    salesReferenceApi
      .list({ status: statusFilter || undefined })
      .then((r) => setRows(r.data?.sales_references || []))
      .catch((e) => setErr(e.response?.data?.message || 'Failed to load orders'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [statusFilter]);

  const selected = useMemo(() => rows.find((r) => r.id === selectedId) || null, [rows, selectedId]);

  useEffect(() => {
    if (!selectedId || !selected || selected.status !== 'open') {
      setAvailability(null);
      return;
    }
    setAvailLoading(true);
    salesReferenceApi
      .preOrderAvailability(selectedId)
      .then((r) => setAvailability(r.data))
      .catch(() => setAvailability(null))
      .finally(() => setAvailLoading(false));
  }, [selectedId, selected?.status]);

  async function openView(row) {
    setErr('');
    try {
      const res = await salesReferenceApi.get(row.id);
      const ref = res.data?.sales_reference;
      const items = res.data?.items || [];
      const inv = res.data?.invoice;
      let invFull = null;
      if (inv?.id) {
        const ir = await invoiceApi.get(inv.id);
        invFull = ir.data?.invoice ?? null;
      }
      setView({ ref, items, invoice: inv, invoiceFull: invFull });
    } catch (e) {
      setErr(e.response?.data?.message || 'Failed to load details');
    }
  }

  function closeView() {
    setView(null);
  }

  function openInvoiceModal(row) {
    if (!canBill) return;
    setPayMode('credit');
    setDueDate(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
    setChequeAmt('');
    setInvoiceModal(row);
  }

  async function submitInvoice() {
    if (!invoiceModal) return;
    const id = invoiceModal.id;
    let lineOverrides = (availability?.lines || []).map((l) => ({
      productId: l.product_id,
      quantity: l.suggested_invoice_qty,
    }));
    if (!lineOverrides.length) {
      setErr('Load availability first (select the order row).');
      return;
    }
    lineOverrides = lineOverrides.filter((l) => l.quantity > 0);
    if (!lineOverrides.length) {
      setErr('No quantities to invoice — rep has no stock on any line.');
      return;
    }

    let paymentType = payMode;
    let amountPaid;
    if (payMode === 'cheque') {
      paymentType = 'partial';
      amountPaid = Number(chequeAmt);
      if (!Number.isFinite(amountPaid) || amountPaid <= 0) {
        setErr('Enter a valid cheque amount');
        return;
      }
    }

    setSubmitting(true);
    setErr('');
    try {
      await salesReferenceApi.submit(id, {
        paymentType,
        dueDate,
        amountPaid,
        lineOverrides,
      });
      setInvoiceModal(null);
      setSelectedId(null);
      setAvailability(null);
      load();
    } catch (e) {
      setErr(e.response?.data?.message || 'Invoice failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function submitMissOrder() {
    if (!missModal) return;
    const reason = missReason.trim();
    if (reason.length < 16) {
      setErr('Reason must be longer than 15 characters.');
      return;
    }
    setMissSubmitting(true);
    setErr('');
    try {
      await salesReferenceApi.cancel(missModal.id, { cancellationReason: reason });
      setMissModal(null);
      setMissReason('');
      setSelectedId(null);
      setAvailability(null);
      load();
    } catch (e) {
      setErr(e.response?.data?.message || 'Cancel failed');
    } finally {
      setMissSubmitting(false);
    }
  }

  const notInvoicedRows = useMemo(() => {
    if (!view || !['submitted', 'completed'].includes(view.ref.status) || !view.invoiceFull?.lines) return [];
    const invLines = view.invoiceFull.lines;
    return (view.items || []).map((it) => {
      const invQ = invLines
        .filter((l) => Number(l.product_id) === Number(it.product_id))
        .reduce((s, l) => s + Number(l.qty || 0), 0);
      const short = Math.max(0, Number(it.quantity) - invQ);
      return { ...it, invoiced_qty: invQ, not_invoiced_qty: short };
    });
  }, [view]);

  const invoicedLineCount = useMemo(() => {
    if (!notInvoicedRows.length) return 0;
    return notInvoicedRows.filter((r) => r.invoiced_qty > 0).length;
  }, [notInvoicedRows]);

  return (
    <Layout title="Order management">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Pre-sales orders</h2>
          <p>Reserve credit on confirm; invoice from rep stock or mark miss order — credit adjusts automatically.</p>
        </div>
        <Link to="/sales-references" className="btn btn-ghost btn-sm">
          All billing references
        </Link>
      </div>

      {err && (
        <div className="alert alert-error" style={{ marginBottom: 14 }}>
          {err}
        </div>
      )}

      <div className="card" style={{ padding: 12, marginBottom: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {['open', 'completed', 'submitted', 'cancelled', 'draft'].map((s) => (
          <button
            key={s}
            type="button"
            className={`btn btn-sm${statusFilter === s ? ' btn-primary' : ' btn-ghost'}`}
            onClick={() => {
              setStatusFilter(s);
              setSelectedId(null);
            }}
          >
            {s.charAt(0).toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 360px', gap: 16, alignItems: 'start' }}>
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {loading ? (
            <div style={{ padding: 40, textAlign: 'center' }}>Loading…</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: 36 }} />
                    <th>Order</th>
                    <th>Shop</th>
                    <th>Rep</th>
                    <th>Lines</th>
                    <th>Reserved</th>
                    <th>Delivery</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="table-empty">
                        No orders
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => (
                      <tr
                        key={r.id}
                        style={{
                          background: selectedId === r.id ? 'var(--surface-2)' : undefined,
                          cursor: 'pointer',
                        }}
                        onClick={() => setSelectedId(r.id === selectedId ? null : r.id)}
                      >
                        <td>{selectedId === r.id ? '✓' : ''}</td>
                        <td className="mono text-strong">{r.preorder_number || `PR-${r.id}`}</td>
                        <td>{r.shop_name}</td>
                        <td>{r.rep_name || '—'}</td>
                        <td>{r.line_count ?? '—'}</td>
                        <td>{fmtMoney(r.credit_reserved_amount)}</td>
                        <td className="mono">{fmtDate(r.delivery_date)}</td>
                        <td style={{ textTransform: 'capitalize' }}>{r.status}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); openView(r); }}>
                            View
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card" style={{ padding: 16 }}>
          {!selected ? (
            <div style={{ color: 'var(--text-3)', fontSize: 14 }}>Select an order to see van stock and actions.</div>
          ) : (
            <>
              <div style={{ fontWeight: 800, marginBottom: 8 }}>{selected.preorder_number || `PR-${selected.id}`}</div>
              <div style={{ fontSize: 13, color: 'var(--text-2)', marginBottom: 12 }}>{selected.shop_name}</div>

              {selected.status === 'open' && (
                <>
                  {availLoading ? (
                    <div style={{ color: 'var(--text-3)' }}>Checking rep stock…</div>
                  ) : availability?.summary ? (
                    <div style={{ marginBottom: 14, fontSize: 14 }}>
                      <span style={{ color: '#16a34a', fontWeight: 700 }}>{availability.summary.lines_with_rep_stock}</span>
                      {' '}
                      with rep stock ·
                      <span style={{ color: '#dc2626', fontWeight: 700, marginLeft: 6 }}>{availability.summary.lines_no_rep_stock}</span>
                      {' '}
                      no van stock
                    </div>
                  ) : null}

                  {canBill && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <button type="button" className="btn btn-primary" onClick={() => openInvoiceModal(selected)}>
                        Go for invoice (available items)
                      </button>
                      {isOffice && (
                        <button
                          type="button"
                          className="btn btn-warning"
                          style={{ background: '#facc15', color: '#422006', border: 'none' }}
                          onClick={() => setMissModal(selected)}
                        >
                          Mark as miss order
                        </button>
                      )}
                    </div>
                  )}
                  {!canBill && <div style={{ fontSize: 13, color: 'var(--text-3)' }}>Office login required to invoice or cancel.</div>}
                </>
              )}

              {selected.status !== 'open' && (
                <div style={{ fontSize: 13, color: 'var(--text-3)' }}>Use View for details on completed or cancelled orders.</div>
              )}
            </>
          )}
        </div>
      </div>

      {invoiceModal && (
        <div className="modal-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={() => !submitting && setInvoiceModal(null)}>
          <div className="card" style={{ maxWidth: 420, width: '100%', padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Create invoice</h3>
            <p style={{ fontSize: 13, color: 'var(--text-2)' }}>Uses suggested quantities from rep van stock. Credit check releases the pre-order hold first.</p>
            <div style={{ marginTop: 12 }}>
              <label className="form-label">Payment</label>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                {['credit', 'cash', 'cheque'].map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`btn btn-sm${payMode === m ? ' btn-primary' : ' btn-ghost'}`}
                    onClick={() => setPayMode(m)}
                  >
                    {m === 'cheque' ? 'Cheque' : m.charAt(0).toUpperCase() + m.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            {(payMode === 'credit' || payMode === 'cheque') && (
              <div style={{ marginTop: 12 }}>
                <label className="form-label">Due date</label>
                <input type="date" className="form-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} style={{ marginTop: 6 }} />
              </div>
            )}
            {payMode === 'cheque' && (
              <div style={{ marginTop: 12 }}>
                <label className="form-label">Cheque amount (Rs)</label>
                <input type="number" className="form-input" value={chequeAmt} onChange={(e) => setChequeAmt(e.target.value)} style={{ marginTop: 6 }} />
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
              <button type="button" className="btn btn-ghost" disabled={submitting} onClick={() => setInvoiceModal(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={submitting} onClick={submitInvoice}>
                {submitting ? 'Working…' : 'Create invoice'}
              </button>
            </div>
          </div>
        </div>
      )}

      {missModal && (
        <div className="modal-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={() => !missSubmitting && setMissModal(null)}>
          <div className="card" style={{ maxWidth: 440, width: '100%', padding: 20 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Mark as miss order</h3>
            <p style={{ fontSize: 13, color: 'var(--text-2)' }}>Credit reserved for this order will be released. Reason must be longer than 15 characters.</p>
            <textarea
              className="form-input"
              rows={4}
              value={missReason}
              onChange={(e) => setMissReason(e.target.value)}
              placeholder="Explain why this order cannot be fulfilled…"
              style={{ marginTop: 10, width: '100%', resize: 'vertical' }}
            />
            <div style={{ fontSize: 12, color: missReason.trim().length < 16 ? '#dc2626' : 'var(--text-3)', marginTop: 6 }}>
              {missReason.trim().length}/16+ characters
            </div>
            <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
              <button type="button" className="btn btn-ghost" disabled={missSubmitting} onClick={() => setMissModal(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-warning" disabled={missSubmitting} onClick={submitMissOrder} style={{ background: '#facc15', color: '#422006', border: 'none' }}>
                {missSubmitting ? 'Saving…' : 'Confirm miss order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {view && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 350, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, overflow: 'auto' }} onClick={closeView}>
          <div className="card" style={{ maxWidth: 720, width: '100%', padding: 22, maxHeight: '90vh', overflow: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <h3 style={{ margin: 0 }}>Order detail</h3>
                <div className="mono" style={{ marginTop: 6 }}>
                  {preorderNumber(view.ref)} · {view.ref.status}
                </div>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeView}>
                Close
              </button>
            </div>

            {view.ref.status === 'cancelled' && view.ref.cancellation_reason && (
              <div style={{ marginTop: 14, padding: 12, background: '#fef2f2', borderRadius: 8 }}>
                <strong>Cancellation reason</strong>
                <div style={{ marginTop: 6, whiteSpace: 'pre-wrap' }}>{view.ref.cancellation_reason}</div>
              </div>
            )}

            {['submitted', 'completed'].includes(view.ref.status) && view.invoice && (
              <div style={{ marginTop: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>Invoice:</span>
                  <Link to={`/invoices/${view.invoice.id}`} style={{ fontWeight: 800, fontSize: 15, color: 'var(--accent-text)' }}>
                    {view.invoice.invoice_number}
                  </Link>
                  {view.invoiceFull?.status && (
                    <span style={{
                      fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10, textTransform: 'capitalize',
                      background: view.invoiceFull.status === 'paid' ? '#d1fae5' : view.invoiceFull.status === 'partial' ? '#fef3c7' : '#fee2e2',
                      color: view.invoiceFull.status === 'paid' ? '#065f46' : view.invoiceFull.status === 'partial' ? '#92400e' : '#991b1b',
                    }}>{view.invoiceFull.status}</span>
                  )}
                </div>
                {view.invoiceFull && (
                  <div style={{ display: 'flex', gap: 20, marginTop: 8, flexWrap: 'wrap', fontSize: 13, color: 'var(--text-2)' }}>
                    <span>Date: <strong>{fmtDate(view.invoiceFull.invoice_date)}</strong></span>
                    <span>Total: <strong>{fmtMoney(view.invoiceFull.total_amount)}</strong></span>
                    <span>Paid: <strong style={{ color: '#16a34a' }}>{fmtMoney(view.invoiceFull.amount_paid)}</strong></span>
                    {Number(view.invoiceFull.balance_due) > 0 && (
                      <span>Balance: <strong style={{ color: '#dc2626' }}>{fmtMoney(view.invoiceFull.balance_due)}</strong></span>
                    )}
                  </div>
                )}
              </div>
            )}

            <div style={{ marginTop: 16, fontWeight: 700 }}>Pre-order lines</div>
            <table className="table" style={{ fontSize: 13, marginTop: 8 }}>
              <thead>
                <tr>
                  <th>Product</th>
                  <th style={{ textAlign: 'right' }}>Pre Qty</th>
                  {['submitted', 'completed'].includes(view.ref.status) && view.invoiceFull?.lines ? (
                    <>
                      <th style={{ textAlign: 'right' }}>Invoiced</th>
                      <th style={{ textAlign: 'right' }}>Short</th>
                    </>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {(['submitted', 'completed'].includes(view.ref.status) && notInvoicedRows.length ? notInvoicedRows : view.items || []).map((row, idx) => (
                  <tr key={row.id || idx}>
                    <td>{row.product_name}</td>
                    <td style={{ textAlign: 'right' }}>{row.quantity}</td>
                    {['submitted', 'completed'].includes(view.ref.status) && view.invoiceFull?.lines ? (
                      <>
                        <td style={{ textAlign: 'right', color: row.invoiced_qty > 0 ? '#16a34a' : 'var(--text-3)' }}>
                          {row.invoiced_qty ?? '—'}
                        </td>
                        <td style={{ textAlign: 'right', color: row.not_invoiced_qty > 0 ? '#dc2626' : 'var(--text-3)' }}>
                          {row.not_invoiced_qty > 0 ? row.not_invoiced_qty : '—'}
                        </td>
                      </>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Invoice lines detail — shown for submitted orders */}
            {['submitted', 'completed'].includes(view.ref.status) && view.invoiceFull?.lines?.length > 0 && (
              <div style={{ marginTop: 18 }}>
                <div style={{ fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
                  Invoice Lines
                  <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-3)' }}>
                    — actual quantities billed
                  </span>
                </div>
                <table className="table" style={{ fontSize: 13 }}>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th style={{ textAlign: 'right' }}>Qty</th>
                      <th style={{ textAlign: 'right' }}>Unit Price</th>
                      <th style={{ textAlign: 'right' }}>Disc %</th>
                      <th style={{ textAlign: 'right' }}>Line Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.invoiceFull.lines.map((l, i) => (
                      <tr key={l.id || i}>
                        <td style={{ fontWeight: 500 }}>{l.product_name}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{l.qty}</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{fmtMoney(l.unit_price)}</td>
                        <td style={{ textAlign: 'right', color: 'var(--text-3)' }}>
                          {l.category_discount_percent > 0 ? `${l.category_discount_percent}%` : '—'}
                        </td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{fmtMoney(l.line_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    {view.invoiceFull.subtotal !== view.invoiceFull.total_amount && (
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'right', color: 'var(--text-2)', fontSize: 12 }}>Subtotal</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{fmtMoney(view.invoiceFull.subtotal)}</td>
                      </tr>
                    )}
                    <tr style={{ borderTop: '2px solid var(--border)' }}>
                      <td colSpan={4} style={{ textAlign: 'right', fontWeight: 700 }}>Total</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 800 }}>{fmtMoney(view.invoiceFull.total_amount)}</td>
                    </tr>
                    {Number(view.invoiceFull.amount_paid) > 0 && (
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'right', color: '#16a34a', fontWeight: 600, fontSize: 12 }}>Paid</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#16a34a', fontWeight: 700 }}>{fmtMoney(view.invoiceFull.amount_paid)}</td>
                      </tr>
                    )}
                    {Number(view.invoiceFull.balance_due) > 0 && (
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'right', color: '#dc2626', fontWeight: 600, fontSize: 12 }}>Balance Due</td>
                        <td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#dc2626', fontWeight: 700 }}>{fmtMoney(view.invoiceFull.balance_due)}</td>
                      </tr>
                    )}
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <style>{`
        @media (max-width: 900px) {
          .hide-mobile-grid { display: block !important; }
          .hide-mobile-grid > div:last-child { margin-top: 16px; }
        }
      `}</style>
    </Layout>
  );
}
