export function fmtMoney(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function fmtDelta(pct) {
  if (pct == null || Number.isNaN(Number(pct))) return null;
  const n = Number(pct);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n}%`;
}

export const KPI_PALETTE = [
  { top: '#ff9400', value: '#ffb84d', glow: 'rgba(255,148,0,0.12)', stroke: '#ff9400' },
  { top: '#ffb700', value: '#ffd166', glow: 'rgba(255,183,0,0.12)', stroke: '#ffb700' },
  { top: '#ff7c00', value: '#ffaa44', glow: 'rgba(255,124,0,0.12)', stroke: '#ff7c00' },
  { top: '#ff5500', value: '#ff8855', glow: 'rgba(255,85,0,0.12)',  stroke: '#ff5500' },
];

export const QUICK_ACTIONS = [
  {
    to: '/invoices', label: 'Sales Invoice', desc: 'Create and review invoices', color: '#f59e0b', bg: 'rgba(245,158,11,0.1)',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><line x1="10" y1="9" x2="8" y2="9"/></svg>,
  },
  {
    to: '/returns', label: 'Returns', desc: 'Process customer returns', color: '#ef4444', bg: 'rgba(239,68,68,0.1)',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 102.13-9.36L1 10"/></svg>,
  },
  {
    to: '/order-management', label: 'Order management', desc: 'Pre-sales orders, credit hold, invoicing', color: '#0d9488', bg: 'rgba(13,148,136,0.1)',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/><path d="M9 12h6M9 16h6"/></svg>,
  },
  {
    to: '/sales-references', label: 'Sales Reference', desc: 'Manage pre-orders & visits', color: '#3b82f6', bg: 'rgba(59,130,246,0.1)',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M16 4h2a2 2 0 012 2v14a2 2 0 01-2 2H6a2 2 0 01-2-2V6a2 2 0 012-2h2"/><rect x="8" y="2" width="8" height="4" rx="1"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="14" y2="17"/></svg>,
  },
  {
    to: '/shops', label: 'Outlets', desc: 'Track shops and routes', color: '#8b5cf6', bg: 'rgba(139,92,246,0.1)',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
  },
  {
    to: '/loading-sheets', label: 'Loading Sheets', desc: 'Prepare daily vehicle loads', color: '#10b981', bg: 'rgba(16,185,129,0.1)',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>,
  },
  {
    to: '/users', label: 'User Management', desc: 'Manage system users & roles', color: '#f97316', bg: 'rgba(249,115,22,0.1)',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/></svg>,
  },
  {
    to: '/admin/rep-report', label: 'Rep Reports', desc: 'Daily invoices, pre-orders, returns per rep', color: '#0891b2', bg: 'rgba(8,145,178,0.1)',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>,
  },
  {
    to: '/reporting?tab=field', label: 'Daily Collection', desc: 'Print landscape collection report per rep', color: '#f5a623', bg: 'rgba(245,166,35,0.1)',
    icon: <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>,
  },
];