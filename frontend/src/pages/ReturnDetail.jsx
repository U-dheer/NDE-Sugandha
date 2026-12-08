import { useEffect, useState, useCallback } from 'react';
import { Link, useParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { customerReturnsApi } from '../services/day9';
import { useAuth } from '../context/AuthContext';

export default function ReturnDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [busy, setBusy] = useState(false);

  const canReview = user?.role === 'admin' || user?.role === 'super_admin' || user?.role === 'accountant';

  const load = useCallback(async () => {
    const res = await customerReturnsApi.get(id);
    setData(res.data.return);
  }, [id]);

  useEffect(() => {
    (async () => {
      try {
        await load();
      } catch (ex) {
        setErr(ex.response?.data?.message || 'Load failed');
      }
    })();
  }, [load]);

  const onApprove = async () => {
    setErr('');
    setBusy(true);
    try {
      const res = await customerReturnsApi.approve(id);
      setData(res.data.return);
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Approve failed');
    } finally {
      setBusy(false);
    }
  };

  const onReject = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const res = await customerReturnsApi.reject(id, rejectReason.trim());
      setData(res.data.return);
      setRejectReason('');
    } catch (ex) {
      setErr(ex.response?.data?.message || 'Reject failed');
    } finally {
      setBusy(false);
    }
  };

  const downloadPdf = async (docType) => {
    setErr('');
    try {
      const res = await customerReturnsApi.getPdfBlob(id, docType);
      const blob = res.data;
      if (blob.type && blob.type.includes('application/json')) {
        const text = await blob.text();
        const j = JSON.parse(text);
        throw new Error(j.message || 'PDF error');
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const num =
        docType === 'exchange'
          ? data?.exchange_note?.document_number
          : data?.credit_note?.document_number;
      a.download = `${num || 'document'}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      await load();
    } catch (ex) {
      setErr(ex.message || 'PDF failed');
    }
  };

  if (!data) {
    return (
      <Layout title="Return">
        <p>{err || 'Loading…'}</p>
      </Layout>
    );
  }

  const r = data;

  return (
    <Layout title={`Return #${r.id}`}>
      <div style={{ marginBottom: '12px' }}>
        <Link to="/returns" style={{ fontSize: '13px', color: 'var(--text-3)' }}>← Returns</Link>
        {' · '}
        <Link to={`/invoices/${r.invoice_id}`} style={{ fontSize: '13px' }}>Invoice {r.invoice_number}</Link>
      </div>
      {err && <p className="text-error" style={{ marginBottom: '12px' }}>{err}</p>}

      <div className="card" style={{ marginBottom: '12px' }}>
        <p><strong>Customer:</strong> {r.customer_name}</p>
        <p><strong>Shop:</strong> {r.shop_name || '—'}</p>
        <p><strong>Type:</strong> {r.return_type}</p>
        <p><strong>Status:</strong> {r.status}</p>
        {r.rejection_reason && (
          <p><strong>Rejection reason:</strong> {r.rejection_reason}</p>
        )}
        {r.credit_note && (
          <p><strong>Credit note:</strong> {r.credit_note.document_number} (total {r.credit_note.total_amount})</p>
        )}
        {r.exchange_note && (
          <p>
            <strong>Exchange note:</strong> {r.exchange_note.document_number} — replacement product{' '}
            {r.exchange_note.replacement_product_name} × {r.exchange_note.replacement_qty}
          </p>
        )}
        {r.status === 'approved' && (
          <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {r.return_type === 'credit' && r.credit_note && (
              <button type="button" className="btn btn-secondary" onClick={() => downloadPdf('credit')}>
                Download credit note PDF
              </button>
            )}
            {r.return_type === 'exchange' && r.exchange_note && (
              <button type="button" className="btn btn-secondary" onClick={() => downloadPdf('exchange')}>
                Download exchange note PDF
              </button>
            )}
          </div>
        )}
      </div>

      {r.status === 'pending' && canReview && (
        <div className="card" style={{ marginBottom: '12px' }}>
          <h3 style={{ fontSize: '15px', marginBottom: '12px' }}>Review</h3>
          <button type="button" className="btn btn-primary" onClick={onApprove} disabled={busy} style={{ marginRight: '8px' }}>
            Approve
          </button>
          <form onSubmit={onReject} style={{ marginTop: '16px' }}>
            <div className="form-group">
              <label className="form-label">Reject with reason</label>
              <textarea
                className="form-input"
                rows={2}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Required to reject"
              />
            </div>
            <button type="submit" className="btn btn-danger" disabled={busy || !rejectReason.trim()}>
              Reject
            </button>
          </form>
        </div>
      )}

      <div className="card">
        <h3 style={{ fontSize: '15px', marginBottom: '12px' }}>Lines</h3>
        <table className="data-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Batch</th>
              <th>Qty</th>
              <th>Line value</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {(r.lines || []).map((l) => (
              <tr key={l.id}>
                <td>{l.product_name}</td>
                <td>{l.batch_no}</td>
                <td>{l.qty}</td>
                <td>{l.line_value}</td>
                <td>{l.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Layout>
  );
}
