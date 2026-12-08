import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { openingStockDocApi } from '../services/day4';
import CompanyLogo from '../components/CompanyLogo';
import { useBranding } from '../context/BrandingContext';

const STATUS_LABEL = {
  draft: 'Draft',
  pending_approval: 'Pending approval',
  approved: 'Approved',
  cancelled: 'Cancelled',
};

export default function OpeningStockPrint() {
  const { id } = useParams();
  const { branding } = useBranding();
  const [doc, setDoc] = useState(null);
  const [items, setItems] = useState([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const res = await openingStockDocApi.get(id);
        setDoc(res.data.document);
        setItems(res.data.items || []);
      } catch (e) {
        setErr(e.response?.data?.message || 'Failed to load');
      }
    })();
  }, [id]);

  if (err) {
    return (
      <div style={{ padding: 40, fontFamily: 'system-ui', maxWidth: 560, margin: '0 auto' }}>
        <p>{err}</p>
        <Link to="/opening-stock">Back</Link>
      </div>
    );
  }

  if (!doc) {
    return <div style={{ padding: 40, textAlign: 'center' }}>Loading…</div>;
  }

  if (doc.status === 'draft' || doc.status === 'cancelled') {
    return (
      <div style={{ padding: 40, fontFamily: 'system-ui', maxWidth: 560, margin: '0 auto' }}>
        <p>Print view is available for documents that are <strong>pending approval</strong> or <strong>approved</strong>.</p>
        <Link to={`/opening-stock/${id}`}>← Back to document</Link>
      </div>
    );
  }

  const totalQty = items.reduce((s, it) => s + Number(it.qty_available || 0), 0);
  const totalVal = items.reduce((s, it) => s + Number(it.qty_available || 0) * Number(it.cost_price || 0), 0);

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', color: '#0f172a', padding: 24, maxWidth: 900, margin: '0 auto' }}>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
        }
      `}</style>

      <div className="no-print" style={{ marginBottom: 20, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => window.print()} style={{ background: '#0f2744', color: '#fff', border: 'none', padding: '10px 22px', borderRadius: 8, fontWeight: 700, cursor: 'pointer' }}>
          Print / Save PDF
        </button>
        <Link to={`/opening-stock/${id}`} style={{ alignSelf: 'center' }}>← Back to document</Link>
      </div>

      <header style={{ borderBottom: '2px solid #0f2744', paddingBottom: 16, marginBottom: 20, display: 'flex', alignItems: 'flex-start', gap: 14 }}>
        <CompanyLogo size={48} />
        <div>
        <div style={{ fontSize: 11, letterSpacing: 2, color: '#64748b', textTransform: 'uppercase' }}>{branding.tagline || branding.legalName}</div>
        <h1 style={{ margin: '8px 0 0', fontSize: 22, fontWeight: 800 }}>Opening Stock</h1>
        <div style={{ marginTop: 10, fontSize: 13, color: '#334155' }}>
          <strong>Document #{doc.id}</strong>
          {' · '}
          <span style={{ textTransform: 'capitalize' }}>{(doc.store_type || '').replace(/_/g, ' ')}</span>
          {' · '}
          {STATUS_LABEL[doc.status] || doc.status}
        </div>
        {doc.job_no && <div style={{ marginTop: 6, fontSize: 13 }}>OS / Job no.: <strong>{doc.job_no}</strong></div>}
        {doc.notes && <div style={{ marginTop: 6, fontSize: 13 }}>Notes: {doc.notes}</div>}
        <div style={{ marginTop: 8, fontSize: 12, color: '#64748b' }}>
          Created: {doc.created_at ? new Date(doc.created_at).toLocaleString('en-GB') : '—'}
          {doc.approved_at && (
            <> · Approved: {new Date(doc.approved_at).toLocaleString('en-GB')}</>
          )}
        </div>
        </div>
      </header>

      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead>
          <tr style={{ background: '#0f2744', color: '#f8fafc' }}>
            <th style={{ border: '1px solid #1e293b', padding: '8px 10px', textAlign: 'left' }}>#</th>
            <th style={{ border: '1px solid #1e293b', padding: '8px 10px', textAlign: 'left' }}>Product</th>
            <th style={{ border: '1px solid #1e293b', padding: '8px 10px', textAlign: 'left' }}>SKU</th>
            <th style={{ border: '1px solid #1e293b', padding: '8px 10px', textAlign: 'right' }}>Qty</th>
            <th style={{ border: '1px solid #1e293b', padding: '8px 10px', textAlign: 'right' }}>Cost</th>
            <th style={{ border: '1px solid #1e293b', padding: '8px 10px', textAlign: 'right' }}>Line value</th>
            <th style={{ border: '1px solid #1e293b', padding: '8px 10px' }}>Batch</th>
            <th style={{ border: '1px solid #1e293b', padding: '8px 10px' }}>Expiry</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => {
            const line = Number(it.qty_available) * Number(it.cost_price);
            return (
              <tr key={it.id || i} style={{ background: i % 2 === 0 ? '#fff' : '#f8fafc' }}>
                <td style={{ border: '1px solid #e2e8f0', padding: '6px 10px' }}>{i + 1}</td>
                <td style={{ border: '1px solid #e2e8f0', padding: '6px 10px', fontWeight: 600 }}>{it.product_name}</td>
                <td style={{ border: '1px solid #e2e8f0', padding: '6px 10px', fontFamily: 'monospace', fontSize: 11 }}>{it.product_sku}</td>
                <td style={{ border: '1px solid #e2e8f0', padding: '6px 10px', textAlign: 'right' }}>{it.qty_available} {it.product_unit || ''}</td>
                <td style={{ border: '1px solid #e2e8f0', padding: '6px 10px', textAlign: 'right' }}>Rs. {Number(it.cost_price).toFixed(2)}</td>
                <td style={{ border: '1px solid #e2e8f0', padding: '6px 10px', textAlign: 'right', fontWeight: 700 }}>Rs. {line.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</td>
                <td style={{ border: '1px solid #e2e8f0', padding: '6px 10px', fontSize: 11 }}>{it.batch_no || 'Auto'}</td>
                <td style={{ border: '1px solid #e2e8f0', padding: '6px 10px', fontSize: 11 }}>{it.expiry_date ? String(it.expiry_date).slice(0, 10) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div style={{ marginTop: 18, display: 'flex', justifyContent: 'space-between', fontSize: 13, borderTop: '1px solid #e2e8f0', paddingTop: 14 }}>
        <span>Total lines: <strong>{items.length}</strong></span>
        <span>Total qty: <strong>{totalQty.toLocaleString('en-LK')}</strong></span>
        <span style={{ fontWeight: 800 }}>Total value: Rs. {totalVal.toLocaleString('en-LK', { minimumFractionDigits: 2 })}</span>
      </div>
    </div>
  );
}
