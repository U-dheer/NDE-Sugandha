import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import Layout from '../components/Layout';
import { useAuth } from '../context/AuthContext';
import {
  customerApi,
  customerPdcApi,
  customerInvoiceApi,
  creditSettingsApi,
} from '../services/day6';

function money(n) {
  if (n == null || Number.isNaN(n)) return '—';
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function CustomerDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [invoices, setInvoices] = useState([]);
  const [pdcs, setPdcs] = useState([]);
  const [activity, setActivity] = useState([]);
  const [graceDays, setGraceDays] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [overrideErr, setOverrideErr] = useState('');
  const [savingOverride, setSavingOverride] = useState(false);
  const [invForm, setInvForm] = useState({ invoiceNumber: '', balanceDue: '', dueDate: '' });
  const [pdcForm, setPdcForm] = useState({ chequeNumber: '', bank: '', faceAmount: '', chequeDate: '' });
  const [formErr, setFormErr] = useState('');

  const isAdmin = user?.role === 'admin';
  const canWrite = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant';

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [custRes, invRes, pdcRes, actRes] = await Promise.all([
        customerApi.get(id),
        customerInvoiceApi.list(id),
        customerPdcApi.list(id),
        customerApi.activity(id),
      ]);
      setData(custRes.data);
      setInvoices(invRes.data.invoices || []);
      setPdcs(pdcRes.data.pdcs || []);
      setActivity(actRes.data.activity || []);
      if (user?.role === 'admin') {
        try {
          const g = await creditSettingsApi.get();
          setGraceDays(g.data.settings?.invoice_overdue_grace_days ?? 0);
        } catch {
          setGraceDays(null);
        }
      } else {
        setGraceDays(null);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load customer');
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadAll(); }, [id, user?.role]);

  const credit = data?.credit;
  const customer = data?.customer;
  const limit = credit?.credit_limit ?? 0;
  const available = credit?.available_credit ?? 0;
  const pct = limit > 0 ? Math.min(100, Math.max(0, (available / limit) * 100)) : 0;

  const submitOverride = async (e) => {
    e.preventDefault();
    setSavingOverride(true);
    setOverrideErr('');
    try {
      await customerApi.grantCreditOverride(id, overrideReason.trim());
      setOverrideOpen(false);
      setOverrideReason('');
      await loadAll();
    } catch (err) {
      setOverrideErr(err.response?.data?.message || err.response?.data?.errors?.[0]?.message || 'Failed');
    } finally {
      setSavingOverride(false);
    }
  };

  const addInvoice = async (e) => {
    e.preventDefault();
    setFormErr('');
    try {
      await customerInvoiceApi.create(id, {
        invoiceNumber: invForm.invoiceNumber.trim(),
        balanceDue: parseFloat(invForm.balanceDue),
        dueDate: invForm.dueDate,
      });
      setInvForm({ invoiceNumber: '', balanceDue: '', dueDate: '' });
      await loadAll();
    } catch (err) {
      setFormErr(err.response?.data?.message || 'Could not add invoice');
    }
  };

  const addPdc = async (e) => {
    e.preventDefault();
    setFormErr('');
    try {
      await customerPdcApi.create(id, {
        chequeNumber: pdcForm.chequeNumber.trim(),
        bank: pdcForm.bank.trim(),
        faceAmount: parseFloat(pdcForm.faceAmount),
        chequeDate: pdcForm.chequeDate,
      });
      setPdcForm({ chequeNumber: '', bank: '', faceAmount: '', chequeDate: '' });
      await loadAll();
    } catch (err) {
      setFormErr(err.response?.data?.message || 'Could not add PDC');
    }
  };

  const markPdcCleared = async (pdcId) => {
    try {
      await customerPdcApi.update(id, pdcId, { status: 'cleared' });
      await loadAll();
    } catch (err) {
      setFormErr(err.response?.data?.message || 'Update failed');
    }
  };

  const markInvoicePaid = async (invoiceId) => {
    try {
      await customerInvoiceApi.update(id, invoiceId, { status: 'paid', balanceDue: 0 });
      await loadAll();
    } catch (err) {
      setFormErr(err.response?.data?.message || 'Update failed');
    }
  };

  if (loading && !customer) {
    return (
      <Layout title="Customer">
        <p style={{ color: 'var(--text-3)' }}>Loading…</p>
      </Layout>
    );
  }

  if (error || !customer) {
    return (
      <Layout title="Customer">
        <p className="text-danger">{error || 'Not found'}</p>
        <button type="button" className="btn btn-secondary" onClick={() => navigate('/customers')}>Back to list</button>
      </Layout>
    );
  }

  return (
    <Layout title={customer.name}>
      <div style={{ marginBottom: '16px' }}>
        <Link to="/customers" style={{ fontSize: '13px', color: 'var(--text-3)' }}>← Customers</Link>
      </div>

      <div className="card" style={{ marginBottom: '16px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '12px', alignItems: 'flex-start' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 700 }}>{customer.name}</h2>
            <p style={{ margin: '6px 0 0', fontSize: '13px', color: 'var(--text-2)' }}>
              {customer.category_name}
              {' · '}
              Default discount {customer.default_discount_percent}%
            </p>
            {credit?.is_overdue && (
              <span style={{
                display: 'inline-block',
                marginTop: '10px',
                fontSize: '11px',
                fontWeight: 700,
                textTransform: 'uppercase',
                padding: '4px 10px',
                borderRadius: '6px',
                background: 'var(--danger-bg)',
                color: 'var(--danger)',
              }}
              >
                Overdue — review open invoices
              </span>
            )}
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {isAdmin && (
              <button type="button" className="btn btn-secondary" onClick={() => setOverrideOpen(true)}>
                Grant credit override (today)
              </button>
            )}
          </div>
        </div>
      </div>

      {isAdmin && graceDays != null && (
        <div className="card" style={{ marginBottom: '16px', padding: '12px 16px', fontSize: '13px', color: 'var(--text-2)' }}>
          Overdue rule: today must be after due date + <strong>{graceDays}</strong> grace day(s) for an open invoice to count as overdue.
          {' '}
          <Link to="/customer-categories" style={{ color: 'var(--accent-text)' }}>Edit grace days</Link>
        </div>
      )}

      <div className="card" style={{ marginBottom: '16px' }}>
        <h3 className="card-title" style={{ marginBottom: '16px' }}>Available credit</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '12px', marginBottom: '16px' }}>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase' }}>Credit limit</div>
            <div style={{ fontSize: '18px', fontWeight: 700 }}>{money(limit)}</div>
          </div>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase' }}>Outstanding</div>
            <div style={{ fontSize: '18px', fontWeight: 700 }}>{money(credit?.outstanding_balance)}</div>
          </div>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase' }}>Pending PDC</div>
            <div style={{ fontSize: '18px', fontWeight: 700 }}>{money(credit?.pending_pdc_total)}</div>
          </div>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--text-3)', textTransform: 'uppercase' }}>Available</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: available < 0 ? 'var(--danger)' : 'var(--success)' }}>{money(available)}</div>
          </div>
        </div>
        <div style={{ height: '12px', background: 'var(--bg-hover)', borderRadius: '6px', overflow: 'hidden' }}>
          <div
            style={{
              height: '100%',
              width: `${pct}%`,
              background: pct > 30 ? 'var(--success)' : pct > 10 ? 'var(--warning)' : 'var(--danger)',
              transition: 'width 0.3s ease',
            }}
          />
        </div>
        <p style={{ margin: '8px 0 0', fontSize: '12px', color: 'var(--text-3)' }}>
          Gauge: available credit as % of limit. {credit?.has_active_override_today && (
            <strong style={{ color: 'var(--accent-text)' }}> Admin override active for today.</strong>
          )}
        </p>
      </div>

      {formErr && <p className="text-danger" style={{ marginBottom: '12px' }}>{formErr}</p>}

      {canWrite && (
        <div className="card" style={{ marginBottom: '16px' }}>
          <h3 className="card-title">Add open invoice (ledger)</h3>
          <form onSubmit={addInvoice} style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Invoice #</label>
              <input className="form-input" value={invForm.invoiceNumber} onChange={(e) => setInvForm((p) => ({ ...p, invoiceNumber: e.target.value }))} required />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Balance due</label>
              <input type="number" min="0" step="0.01" className="form-input" value={invForm.balanceDue} onChange={(e) => setInvForm((p) => ({ ...p, balanceDue: e.target.value }))} required />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Due date</label>
              <input type="date" className="form-input" value={invForm.dueDate} onChange={(e) => setInvForm((p) => ({ ...p, dueDate: e.target.value }))} required />
            </div>
            <button type="submit" className="btn btn-primary btn-sm">Add invoice</button>
          </form>
        </div>
      )}

      <div className="card" style={{ marginBottom: '16px' }}>
        <h3 className="card-title">Open invoices</h3>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Invoice #</th>
                <th>Balance</th>
                <th>Due</th>
                <th>Status</th>
                {canWrite && <th />}
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td>{inv.invoice_number}</td>
                  <td>{money(inv.balance_due)}</td>
                  <td>{inv.due_date}</td>
                  <td>{inv.status}</td>
                  {canWrite && (
                    <td>
                      {inv.status === 'open' && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => markInvoicePaid(inv.id)}>Mark paid</button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {invoices.length === 0 && (
                <tr><td colSpan={canWrite ? 5 : 4} style={{ color: 'var(--text-3)' }}>No invoices</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginBottom: '16px' }}>
        <h3 className="card-title">Post-dated cheques</h3>
        {canWrite && (
          <form onSubmit={addPdc} style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'flex-end', marginBottom: '16px' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Cheque #</label>
              <input className="form-input" value={pdcForm.chequeNumber} onChange={(e) => setPdcForm((p) => ({ ...p, chequeNumber: e.target.value }))} required />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Bank</label>
              <input className="form-input" value={pdcForm.bank} onChange={(e) => setPdcForm((p) => ({ ...p, bank: e.target.value }))} required />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Amount</label>
              <input type="number" min="0.01" step="0.01" className="form-input" value={pdcForm.faceAmount} onChange={(e) => setPdcForm((p) => ({ ...p, faceAmount: e.target.value }))} required />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label className="form-label">Cheque date</label>
              <input type="date" className="form-input" value={pdcForm.chequeDate} onChange={(e) => setPdcForm((p) => ({ ...p, chequeDate: e.target.value }))} required />
            </div>
            <button type="submit" className="btn btn-primary btn-sm">Add PDC</button>
          </form>
        )}
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Bank</th>
                <th>Amount</th>
                <th>Date</th>
                <th>Status</th>
                {canWrite && <th />}
              </tr>
            </thead>
            <tbody>
              {pdcs.map((p) => (
                <tr key={p.id}>
                  <td>{p.cheque_number}</td>
                  <td>{p.bank}</td>
                  <td>{money(p.face_amount)}</td>
                  <td>{p.cheque_date}</td>
                  <td>{p.status}</td>
                  {canWrite && (
                    <td>
                      {p.status === 'pending' && (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => markPdcCleared(p.id)}>Clear</button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
              {pdcs.length === 0 && (
                <tr><td colSpan={canWrite ? 6 : 5} style={{ color: 'var(--text-3)' }}>No PDCs</td></tr>
              )}
            </tbody>
          </table>
      </div>

      <div className="card">
        <h3 className="card-title">Activity (audit)</h3>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Action</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {activity.map((a) => (
                <tr key={a.id}>
                  <td style={{ whiteSpace: 'nowrap', fontSize: '12px' }}>{new Date(a.created_at).toLocaleString()}</td>
                  <td>{a.action}</td>
                  <td style={{ fontSize: '12px', color: 'var(--text-2)' }}>
                    {a.details ? JSON.stringify(a.details) : '—'}
                  </td>
                </tr>
              ))}
              {activity.length === 0 && (
                <tr><td colSpan={3} style={{ color: 'var(--text-3)' }}>No entries</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {overrideOpen && (
        <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) setOverrideOpen(false); }}>
          <div className="drawer" style={{ maxWidth: '420px' }}>
            <div className="drawer-header">
              <span className="drawer-title">Credit override</span>
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setOverrideOpen(false)} aria-label="Close">×</button>
            </div>
            <form onSubmit={submitOverride}>
              <div className="drawer-body">
                <p style={{ fontSize: '13px', color: 'var(--text-2)', marginBottom: '12px' }}>
                  One-time permission for credit sales today. Expires at midnight. Minimum 10 characters.
                </p>
                <div className="form-group">
                  <label className="form-label">Reason</label>
                  <textarea
                    className="form-input"
                    rows={4}
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    required
                    minLength={10}
                  />
                </div>
                {overrideErr && <p className="text-danger" style={{ fontSize: '13px' }}>{overrideErr}</p>}
              </div>
              <div className="drawer-footer">
                <button type="button" className="btn btn-ghost" onClick={() => setOverrideOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={savingOverride || overrideReason.trim().length < 10}>
                  {savingOverride ? 'Saving…' : 'Grant override'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Layout>
  );
}
