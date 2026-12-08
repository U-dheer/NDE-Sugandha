export default function TablePagination({ total, page, rowsPerPage, onPageChange, onRowsPerPageChange }) {
  const options = [30, 50, 100];
  const totalPages = Math.ceil(total / rowsPerPage);
  const from = total === 0 ? 0 : (page - 1) * rowsPerPage + 1;
  const to   = Math.min(page * rowsPerPage, total);

  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      padding: '10px 16px', borderTop: '1px solid var(--border)',
      background: 'var(--bg-elevated)', fontSize: '13px', color: 'var(--text-2)',
    }}>
      {/* Rows per page */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span>Rows Per Page:</span>
        <select
          value={rowsPerPage}
          onChange={e => { onRowsPerPageChange(Number(e.target.value)); onPageChange(1); }}
          style={{
            background: 'var(--bg-input)', border: '1px solid var(--border-light)',
            borderRadius: 'var(--r-sm)', padding: '3px 6px', fontSize: '13px',
            color: 'var(--text)', cursor: 'pointer',
          }}
        >
          {options.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>

      {/* Page info + nav */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
        <span>{from}–{to} of {total}</span>
        <div style={{ display: 'flex', gap: '4px' }}>
          <button
            onClick={() => onPageChange(page - 1)}
            disabled={page <= 1}
            style={{
              width: '28px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'none', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)',
              cursor: page <= 1 ? 'not-allowed' : 'pointer', opacity: page <= 1 ? 0.4 : 1,
              color: 'var(--text-2)',
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <polyline points="15 18 9 12 15 6"/>
            </svg>
          </button>
          <button
            onClick={() => onPageChange(page + 1)}
            disabled={page >= totalPages}
            style={{
              width: '28px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: 'none', border: '1px solid var(--border)', borderRadius: 'var(--r-sm)',
              cursor: page >= totalPages ? 'not-allowed' : 'pointer', opacity: page >= totalPages ? 0.4 : 1,
              color: 'var(--text-2)',
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <polyline points="9 18 15 12 9 6"/>
            </svg>
          </button>
        </div>
      </div>
    </div>
  );
}
