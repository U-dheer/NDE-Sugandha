import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Layout from '../components/Layout';
import { useConfirm } from '../components/ConfirmDialog';
import { useToast } from '../components/Toast';
import { salesReturnUnloadingApi } from '../services/day7';

const STATUS_BADGE = {
  draft:     'badge-warning',
  approved:  'badge-success',
  cancelled: 'badge-neutral',
};

function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}
function fmtQty(n) {
  const v = Number(n);
  return v % 1 === 0 ? v.toString() : v.toFixed(3).replace(/\.?0+$/, '');
}

export default function SalesReturnUnloadingDetail() {
  const { id }   = useParams();
  const navigate = useNavigate();
  const toast    = useToast();
  const confirm  = useConfirm();

  const [sru,     setSru]     = useState(null);
  const [items,   setItems]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [acting,  setActing]  = useState(false);

  const load = () => {
    setLoading(true);
    salesReturnUnloadingApi.get(id)
      .then(r => { setSru(r.data.sru); setItems(r.data.items || []); })
      .catch(() => toast('Failed to load', 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [id]);

  const handleApprove = async () => {
    const ok = await confirm({
      title: 'Approve SRU',
      message: 'Approve this SRU? Products will be added to Finished Goods stock.',
      confirmLabel: 'Approve',
      variant: 'primary',
    });
    if (!ok) return;
    setActing(true);
    try {
      const res = await salesReturnUnloadingApi.approve(id);
      toast(res.data.message || 'Approved', 'success');
      load();
    } catch (err) {
      toast(err.response?.data?.message || 'Approve failed', 'error');
    } finally { setActing(false); }
  };

  const handleCancel = async () => {
    const ok = await confirm({
      title: 'Cancel SRU',
      message: 'Cancel this SRU? This cannot be undone.',
      confirmLabel: 'Cancel SRU',
      variant: 'danger',
    });
    if (!ok) return;
    setActing(true);
    try {
      await salesReturnUnloadingApi.cancel(id);
      toast('SRU cancelled', 'success');
      load();
    } catch (err) {
      toast(err.response?.data?.message || 'Cancel failed', 'error');
    } finally { setActing(false); }
  };

  if (loading) {
    return <Layout title="Sales Return Unloading"><div style={{ padding: 40, textAlign: 'center', color: 'var(--text-3)' }}>Loading…</div></Layout>;
  }
  if (!sru) {
    return <Layout title="Sales Return Unloading"><div style={{ padding: 40, color: 'var(--text-3)' }}>SRU not found.</div></Layout>;
  }

  return (
    <Layout title={`SRU ${sru.sru_number}`}>

      {/* Back + header */}
      <div className="page-header">
        <div className="page-header-left">
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/sales-return-unloadings')} style={{ marginBottom: 6 }}>
            ← Back
          </button>
          <h2 className="mono" style={{ margin: 0 }}>{sru.sru_number}</h2>
          <p>Sales Return Unloading · {fmtDate(sru.created_at)}</p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
          <span className={`badge ${STATUS_BADGE[sru.status] || 'badge-neutral'}`} style={{ fontSize: 13, padding: '5px 14px' }}>
            {sru.status}
          </span>
          {sru.status === 'draft' && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-primary" disabled={acting} onClick={handleApprove}>
                {acting ? <><div className="spinner" />Processing…</> : '✓ Approve'}
              </button>
              <button className="btn btn-ghost" disabled={acting} onClick={handleCancel}>Cancel SRU</button>
            </div>
          )}
        </div>
      </div>

      {/* Meta info */}
      <div className="card" style={{ marginBottom: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 16, padding: '16px 20px' }}>
        <div><div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>Salesperson</div><div style={{ fontWeight: 600 }}>{sru.salesperson_name}</div></div>
        <div><div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>Created By</div><div style={{ fontWeight: 600 }}>{sru.created_by_name || '—'}</div></div>
        {sru.approved_by_name && <div><div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>Approved By</div><div style={{ fontWeight: 600 }}>{sru.approved_by_name}</div></div>}
        {sru.approved_at && <div><div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>Approved At</div><div style={{ fontWeight: 600 }}>{fmtDate(sru.approved_at)}</div></div>}
        {sru.notes && <div style={{ gridColumn: '1 / -1' }}><div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>Notes</div><div style={{ fontWeight: 600 }}>{sru.notes}</div></div>}
      </div>

      {/* Items table */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--border)', fontWeight: 700, fontSize: 14 }}>Return Items</div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Product</th>
                <th>SKU</th>
                <th>Qty Returned</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {items.length === 0 && (
                <tr><td colSpan={5} className="table-empty">No items</td></tr>
              )}
              {items.map((it, i) => (
                <tr key={it.id}
                  onMouseEnter={e => e.currentTarget.style.background = 'var(--surface-2)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                  <td>{i + 1}</td>
                  <td className="text-strong">{it.product_name}</td>
                  <td className="mono" style={{ fontSize: 12 }}>{it.sku}</td>
                  <td><strong>{fmtQty(it.qty_returned)}</strong></td>
                  <td style={{ color: 'var(--text-2)' }}>{it.reason || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {sru.status === 'approved' && (
        <div className="alert alert-success" style={{ marginTop: 16 }}>
          Products have been added to Finished Goods stock.
        </div>
      )}
    </Layout>
  );
}
