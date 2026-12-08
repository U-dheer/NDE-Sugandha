import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { useToast } from '../components/Toast';
import { openingStockDocApi } from '../services/day4';

const STATUS_BADGE = {
  draft: 'badge-neutral',
  pending_approval: 'badge-warning',
  approved: 'badge-success',
  cancelled: 'badge-danger',
};

const STATUS_LABEL = {
  draft: 'Draft',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  cancelled: 'Cancelled',
};

export default function OpeningStockList() {
  const toast = useToast();
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await openingStockDocApi.list(filter ? { status: filter } : {});
      setDocs(res.data.documents || []);
    } catch (e) {
      toast(e.response?.data?.message || 'Failed to load opening stock', 'error');
    } finally {
      setLoading(false);
    }
  }, [filter, toast]);

  useEffect(() => { load(); }, [load]);

  return (
    <Layout title="Opening Stock">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Opening Stock</h2>
          <p>Draft entries, submit for approval, then approve to post batches to stock.</p>
        </div>
        <div className="page-header-actions">
          <Link to="/opening-stock/new" className="btn btn-primary">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            New opening stock
          </Link>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16, padding: 14 }}>
        <div className="form-group" style={{ marginBottom: 0, maxWidth: 220 }}>
          <label className="form-label">Status</label>
          <select className="form-select" value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="">All</option>
            <option value="draft">Draft</option>
            <option value="pending_approval">Pending approval</option>
            <option value="approved">Approved</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>
      </div>

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Status</th>
                <th>Store</th>
                <th>Job / OS no.</th>
                <th>Lines</th>
                <th>Created</th>
                <th style={{ width: 120 }} />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="table-empty"><div className="spinner" style={{ margin: '0 auto' }} /></td></tr>
              ) : docs.length === 0 ? (
                <tr><td colSpan={7} className="table-empty">No opening stock documents yet.</td></tr>
              ) : docs.map(d => (
                <tr key={d.id}>
                  <td className="mono">#{d.id}</td>
                  <td>
                    <span className={`badge ${STATUS_BADGE[d.status] || 'badge-neutral'}`}>{STATUS_LABEL[d.status] || d.status}</span>
                  </td>
                  <td style={{ textTransform: 'capitalize' }}>{(d.store_type || '').replace(/_/g, ' ')}</td>
                  <td>{d.job_no || <span className="text-muted">—</span>}</td>
                  <td>{d.item_count ?? 0}</td>
                  <td style={{ fontSize: 12, color: 'var(--text-3)' }}>{d.created_at ? new Date(d.created_at).toLocaleString('en-GB') : '—'}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <Link to={`/opening-stock/${d.id}`} className="btn btn-ghost btn-sm">Open</Link>
                      {(d.status === 'pending_approval' || d.status === 'approved') && (
                        <Link to={`/opening-stock/${d.id}/print`} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm">Print</Link>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p style={{ fontSize: 13, color: 'var(--text-3)', marginTop: 16 }}>
        Stock batches for raw and finished goods are created only after you <strong>approve</strong> a pending document. Use <Link to="/inventory-stock">Stock Batches</Link> to view on-hand inventory.
      </p>
    </Layout>
  );
}
