import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Layout from '../components/Layout';
import { financeApi } from '../services/finance';
import { useToast } from '../components/Toast';
import {
  fmtMoney, FINANCE_KPI_PALETTE,
  FinanceBarChart, FinanceDonutChart,
} from './financeShared';

const QUICK_LINKS = [
  { to: '/finance/cheques', label: 'Cheque Register', desc: 'All PDCs — filter, clear, return', color: 'var(--accent-text)', bg: 'var(--accent-dim)' },
  { to: '/finance/banking-schedule', label: 'Banking Schedule', desc: 'Pending cheques by deposit date', color: 'var(--warning-text)', bg: 'var(--warning-bg)' },
  { to: '/finance/banking', label: 'Bank Deposits', desc: 'Create formal deposit slips', color: 'var(--success-text)', bg: 'var(--success-bg)' },
  { to: '/finance/handovers', label: 'Cash Handovers', desc: 'Approve rep collections', color: 'var(--info-text)', bg: 'var(--info-bg)' },
  { to: '/finance/return-cheques', label: 'Return Cheques', desc: 'Bounced cheque history', color: 'var(--danger-text)', bg: 'var(--danger-bg)' },
  { to: '/finance/reconciliation', label: 'Reconciliation', desc: 'Scheduled vs deposited', color: 'var(--purple-text)', bg: 'var(--purple-bg)' },
];

export default function FinanceDashboard() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [kpis, setKpis] = useState(null);
  const [statusChart, setStatusChart] = useState([]);
  const [weeklyPending, setWeeklyPending] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await financeApi.dashboard();
      setKpis(res.data.kpis);
      setStatusChart(res.data.statusChart || []);
      setWeeklyPending(res.data.weeklyPending || []);
    } catch {
      toast('Failed to load finance dashboard', 'error');
    } finally {
      setLoading(false);
    }
  }, []); // eslint-disable-line

  useEffect(() => { load(); }, [load]);

  const kpiCards = kpis ? [
    { label: 'Pending Cheques', value: `${kpis.pendingCount}`, hint: fmtMoney(kpis.pendingTotal) },
    { label: 'Due Today', value: `${kpis.dueTodayCount}`, hint: fmtMoney(kpis.dueTodayTotal) },
    { label: 'Cleared MTD', value: `${kpis.clearedMtdCount}`, hint: fmtMoney(kpis.clearedMtdTotal) },
    { label: 'Returned MTD', value: `${kpis.bouncedMtdCount}`, hint: fmtMoney(kpis.bouncedMtdTotal) },
    { label: 'Open Handovers', value: `${kpis.openHandovers}`, hint: 'Awaiting approval' },
  ] : [];

  return (
    <Layout title="Finance Dashboard">
      <div className="page-header">
        <div className="page-header-left">
          <h2>Accounts &amp; Finance</h2>
          <p style={{ fontSize: 13, color: 'var(--text-3)', margin: 0 }}>Cheque pipeline, deposits, and collection overview</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>Refresh</button>
      </div>

      {loading ? (
        <div className="card" style={{ padding: 48, textAlign: 'center', color: 'var(--text-3)' }}>Loading…</div>
      ) : (
        <>
          <section className="db2-kpi-row" style={{ marginBottom: 18 }}>
            <div className="db2-kpi-cards">
              {kpiCards.map((item, i) => {
                const pal = FINANCE_KPI_PALETTE[i % FINANCE_KPI_PALETTE.length];
                return (
                  <article key={item.label} className="db2-kpi-card" style={{ '--kpi-top': pal.top, '--kpi-value-color': pal.value, '--kpi-glow': pal.glow }}>
                    <div className="db2-kpi-top-bar" />
                    <div className="db2-kpi-glow-orb" />
                    <div className="db2-kpi-content">
                      <div className="db2-kpi-label">{item.label}</div>
                      <div className="db2-kpi-value">{item.value}</div>
                      <div className="db2-kpi-hint">{item.hint}</div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16, marginBottom: 18 }}>
            <div className="db2-panel" style={{ padding: 20 }}>
              <div className="db2-panel-title" style={{ marginBottom: 4 }}>Pending by Week</div>
              <div className="db2-panel-sub" style={{ marginBottom: 16 }}>Cheques awaiting deposit</div>
              <FinanceBarChart data={weeklyPending} />
            </div>
            <div className="db2-panel" style={{ padding: 20 }}>
              <div className="db2-panel-title" style={{ marginBottom: 4 }}>Status Mix</div>
              <div className="db2-panel-sub" style={{ marginBottom: 16 }}>All cheques by status</div>
              <FinanceDonutChart segments={statusChart} />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'center', marginTop: 16 }}>
                {statusChart.map((s) => (
                  <div key={s.status} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                    <span style={{
                      width: 8, height: 8, borderRadius: '50%',
                      background: s.status === 'pending' ? 'var(--warning)' : s.status === 'cleared' ? 'var(--success)' : 'var(--danger)',
                    }} />
                    <span style={{ color: 'var(--text-2)', textTransform: 'capitalize' }}>{s.status}</span>
                    <span className="mono" style={{ color: 'var(--text-3)' }}>({s.count})</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <div className="db2-panel" style={{ padding: 20 }}>
            <div className="db2-panel-title" style={{ marginBottom: 4 }}>Quick Actions</div>
            <div className="db2-panel-sub" style={{ marginBottom: 16 }}>Finance workflows</div>
            <div className="db2-actions-grid">
              {QUICK_LINKS.map((a) => (
                <Link key={a.to} to={a.to} className="db2-action-tile" style={{ '--act-color': a.color, '--act-bg': a.bg }}>
                  <div className="db2-action-body">
                    <div className="db2-action-label">{a.label}</div>
                    <div className="db2-action-desc">{a.desc}</div>
                  </div>
                  <svg className="db2-action-arrow" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
                </Link>
              ))}
            </div>
          </div>
        </>
      )}
    </Layout>
  );
}
