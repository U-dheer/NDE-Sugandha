import { useEffect, useRef, useState } from 'react';
import { useToast } from '../components/Toast';
import { salespersonApi } from '../services/day7';

const KPI_COLORS = ['#00796B', '#558B2F', '#1565C0', '#4527A0', '#BF360C', '#37474F', '#6A1F1A'];

const PERIODS = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
];

const CHART_KPIS = [
  { key: 'net_sales',           label: 'Daily Sales',      fmt: (v) => `Rs.${Number(v).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}` },
  { key: 'visits',              label: 'Visits',           fmt: (v) => v },
  { key: 'shop_invoices',       label: 'Shop Invoices',    fmt: (v) => v },
  { key: 'high_value_invoices', label: 'Inv > Rs.2,500',   fmt: (v) => v },
];

function fmtMoney(n) {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return 'Rs. ' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtNum(n) {
  if (n == null) return '—';
  return Number(n).toLocaleString();
}
function formatKpiValue(kpi) {
  const v = Number(kpi?.actual ?? 0);
  if (kpi?.valueType === 'amount') return fmtMoney(v);
  if (kpi?.valueType === 'percent') return `${v}%`;
  return fmtNum(v);
}
function formatKpiSub(kpi) {
  if (!kpi?.target || Number(kpi.target) <= 0) return 'no target set';
  const target = kpi.valueType === 'amount'
    ? fmtMoney(kpi.target)
    : kpi.valueType === 'percent' ? `${kpi.target}%` : fmtNum(kpi.target);
  return `target ${target} · ${kpi.achievementPercent}%`;
}

function CircularProgress({ percent }) {
  const r = 60, cx = 74, cy = 74, circ = 2 * Math.PI * r;
  const offset = circ - (Math.min(100, Math.max(0, percent)) / 100) * circ;
  return (
    <svg width="148" height="148" viewBox="0 0 148 148">
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="12" />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="#fff" strokeWidth="12"
        strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round"
        transform={`rotate(-90 ${cx} ${cy})`}
        style={{ transition: 'stroke-dashoffset 0.9s cubic-bezier(0.16,1,0.3,1)' }} />
      <text x={cx} y={cy - 6} textAnchor="middle" fill="#fff" fontSize="26" fontWeight="700" fontFamily="Inter,sans-serif">{percent}%</text>
      <text x={cx} y={cy + 14} textAnchor="middle" fill="rgba(255,255,255,0.72)" fontSize="10" fontFamily="Inter,sans-serif">of target</text>
    </svg>
  );
}

function KpiTileSmall({ label, value, sub, color }) {
  return (
    <div style={{
      background: color, borderRadius: 12, padding: '14px 16px',
      color: '#fff', display: 'flex', flexDirection: 'column', gap: 4,
    }}>
      <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: 0.8, textTransform: 'uppercase', opacity: 0.85 }}>{label}</span>
      <strong style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.1 }}>{value}</strong>
      {sub && <span style={{ fontSize: 11, opacity: 0.8 }}>{sub}</span>}
    </div>
  );
}

function todayMonth() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }).slice(0, 7);
}

function fmtDay(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function fmtDayOfWeek(dateStr) {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short' });
}

function isAchieved(val, target) {
  if (target > 0) return Number(val) >= target;
  return Number(val) > 0;
}

function emptyForm(definitions) {
  const map = {};
  (definitions || []).forEach((d) => { map[d.key] = ''; });
  return map;
}

function defaultWorkingDays() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const lastDay = new Date(year, month + 1, 0).getDate();
  let count = 0;
  for (let d = 1; d <= lastDay; d++) {
    const day = new Date(year, month, d).getDay();
    if (day !== 0 && day !== 6) count++;
  }
  return count;
}

function r2(n) { return Math.round(Number(n) * 100) / 100; }

export default function RepKpiTargetsPanel({ salespersonId, readOnly = false }) {
  const toast = useToast();
  const [view, setView] = useState('dashboard'); // 'dashboard' | 'targets' | 'chart'

  /* ── Targets state ─────────────────────────────── */
  const [period, setPeriod] = useState('monthly');
  const [definitions, setDefinitions] = useState([]);
  const [allTargets, setAllTargets] = useState({ daily: {}, weekly: {}, monthly: {} });
  const [form, setForm] = useState({});
  const [workingDays, setWorkingDays] = useState(defaultWorkingDays);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  /* ── KPI Dashboard state ────────────────────────── */
  const [dashPeriod, setDashPeriod] = useState('daily');
  const [dashData, setDashData] = useState(null);
  const [dashLoading, setDashLoading] = useState(false);

  /* ── Chart state ───────────────────────────────── */
  const [chartMonth, setChartMonth] = useState(todayMonth());
  const [chartData, setChartData] = useState(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState('');
  const printRef = useRef(null);

  useEffect(() => {
    setLoading(true);
    setError('');
    salespersonApi.getKpiTargets(salespersonId)
      .then((res) => {
        const defs = res.data?.definitions || [];
        const targets = res.data?.targets || {};
        setDefinitions(defs);
        setAllTargets(targets);
        const current = targets[period] || {};
        const next = emptyForm(defs);
        defs.forEach((d) => {
          next[d.key] = current[d.key] != null && current[d.key] !== '' ? String(current[d.key]) : '';
        });
        setForm(next);
      })
      .catch((err) => setError(err.response?.data?.message || 'Failed to load KPI targets'))
      .finally(() => setLoading(false));
  }, [salespersonId]);

  useEffect(() => {
    const current = allTargets[period] || {};
    const next = emptyForm(definitions);
    definitions.forEach((d) => {
      next[d.key] = current[d.key] != null && current[d.key] !== '' ? String(current[d.key]) : '';
    });
    setForm(next);
  }, [period, allTargets, definitions]);

  const onSave = async (e) => {
    e.preventDefault();
    if (readOnly) return;
    setSaving(true);
    try {
      const targets = definitions.map((d) => ({
        kpiKey: d.key,
        targetValue: form[d.key] === '' ? 0 : Number(form[d.key]),
      }));
      const res = await salespersonApi.saveKpiTargets(salespersonId, { period, targets });
      setAllTargets(res.data?.targets || allTargets);
      toast('KPI targets saved', 'success');
    } catch (err) {
      toast(err.response?.data?.message || 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const onSaveAll = async (e) => {
    e.preventDefault();
    if (readOnly) return;
    const wd = Math.max(1, Number(workingDays) || 1);
    setSaving(true);
    try {
      const monthly = definitions.map((d) => ({
        kpiKey: d.key,
        targetValue: form[d.key] === '' ? 0 : Number(form[d.key]),
      }));
      await salespersonApi.saveKpiTargets(salespersonId, { period: 'monthly', targets: monthly });

      const daily = definitions.map((d) => ({
        kpiKey: d.key,
        targetValue: form[d.key] === '' ? 0 : r2(Number(form[d.key]) / wd),
      }));
      await salespersonApi.saveKpiTargets(salespersonId, { period: 'daily', targets: daily });

      const weekly = definitions.map((d) => ({
        kpiKey: d.key,
        targetValue: form[d.key] === '' ? 0 : r2((Number(form[d.key]) / wd) * 5),
      }));
      await salespersonApi.saveKpiTargets(salespersonId, { period: 'weekly', targets: weekly });

      const res = await salespersonApi.getKpiTargets(salespersonId);
      const defs = res.data?.definitions || [];
      setDefinitions(defs);
      setAllTargets(res.data?.targets || allTargets);
      toast(`Monthly targets saved · Daily = Monthly ÷ ${wd} · Weekly = Daily × 5`, 'success');
    } catch (err) {
      toast(err.response?.data?.message || 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const loadDash = (pd) => {
    const p = pd || dashPeriod;
    setDashLoading(true);
    salespersonApi.getKpiAchievements(salespersonId, { period: p })
      .then((res) => setDashData(res.data))
      .catch(() => setDashData(null))
      .finally(() => setDashLoading(false));
  };

  useEffect(() => {
    if (view === 'dashboard') loadDash(dashPeriod);
  }, [view, salespersonId, dashPeriod]);

  const loadChart = async () => {
    setChartLoading(true);
    setChartError('');
    try {
      const res = await salespersonApi.getKpiDailyMatrix(salespersonId, chartMonth);
      setChartData(res.data);
    } catch (err) {
      setChartError(err.response?.data?.message || 'Failed to load chart data');
    } finally {
      setChartLoading(false);
    }
  };

  useEffect(() => {
    if (view === 'chart') loadChart();
  }, [view, salespersonId]);

  const handlePrint = () => {
    const content = printRef.current;
    if (!content) return;
    const win = window.open('', '_blank', 'width=900,height=700');
    win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"/>
      <title>KPI Achievement Chart</title>
      <style>
        * { margin:0; padding:0; box-sizing:border-box; }
        body { font-family: Arial, sans-serif; font-size: 11px; color: #111; background:#fff; padding: 20px; }
        h2 { font-size: 16px; margin-bottom: 4px; }
        .sub { font-size: 11px; color: #555; margin-bottom: 14px; }
        table { width:100%; border-collapse: collapse; }
        th { background: #111; color: #fff; padding: 6px 8px; font-size: 10px; text-transform: uppercase; text-align: center; border: 1px solid #333; }
        th.date-col { text-align: left; }
        td { padding: 5px 8px; border: 1px solid #ccc; text-align: center; font-size: 11px; }
        td.date-cell { text-align: left; color: #333; font-size: 10px; }
        td.achieved { background: #bbf7d0; color: #064e3b; font-weight: 700; }
        td.not-achieved { background: #fee2e2; color: #991b1b; }
        td.no-activity { background: #f3f4f6; color: #9ca3af; }
        tr.no-activity-row td { background: #f9fafb; color: #9ca3af; }
        tfoot td { font-weight: 700; background: #f0fdf4; border-top: 2px solid #111; font-size: 11px; }
        tfoot td.achieved-count { color: #065f46; }
        tfoot td.no-target { color: #6b7280; }
      </style></head><body>
      ${content.innerHTML}
      </body></html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); win.close(); }, 400);
  };

  const inputSuffix = (valueType) => {
    if (valueType === 'percent') return '%';
    if (valueType === 'amount') return 'LKR';
    return '';
  };

  if (loading) return <div className="table-empty" style={{ padding: 32 }}>Loading KPI targets…</div>;
  if (error) return <div className="alert alert-error">{error}</div>;

  return (
    <div className="card" style={{ padding: 20 }}>
      {/* View toggle */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>KPI Targets</h3>
        <div style={{ display: 'flex', gap: 6 }}>
          {[{ v: 'dashboard', l: 'KPI Dashboard' }, { v: 'targets', l: 'Targets' }, { v: 'chart', l: 'Achievement Chart' }].map(opt => (
            <button key={opt.v} type="button"
              onClick={() => setView(opt.v)}
              style={{
                padding: '6px 14px', borderRadius: 8, border: '1px solid var(--border)',
                background: view === opt.v ? 'var(--primary)' : 'var(--bg-elevated)',
                color: view === opt.v ? '#fff' : 'var(--text-2)',
                fontWeight: view === opt.v ? 700 : 400, fontSize: 13, cursor: 'pointer',
              }}>{opt.l}</button>
          ))}
        </div>
      </div>

      {/* ── KPI DASHBOARD VIEW ──────────────────────── */}
      {view === 'dashboard' && (
        <div>
          {/* Period selector */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
            {[{ k: 'daily', l: 'Daily Achievements' }, { k: 'weekly', l: 'Weekly Achievements' }, { k: 'monthly', l: 'Monthly Achievements' }].map(opt => (
              <button key={opt.k} type="button"
                onClick={() => setDashPeriod(opt.k)}
                style={{
                  flex: 1, padding: '9px 6px', borderRadius: 8, border: 'none', cursor: 'pointer',
                  fontWeight: dashPeriod === opt.k ? 700 : 500, fontSize: 12,
                  background: dashPeriod === opt.k ? '#00796B' : 'var(--bg-elevated)',
                  color: dashPeriod === opt.k ? '#fff' : 'var(--text-2)',
                  transition: 'all 0.15s',
                }}>{opt.l}</button>
            ))}
          </div>

          {dashLoading && <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>Loading…</div>}

          {!dashLoading && dashData && (() => {
            const primary = dashData.primary;
            const achievePct = primary?.achievementPercent ?? 0;
            const targetValue = Number(primary?.target ?? 0);
            const achievementValue = Number(primary?.actual ?? 0);
            const periodLabel = dashPeriod === 'daily' ? 'Today' : dashPeriod === 'weekly' ? 'This Week' : (() => {
              const d = new Date(); return d.toLocaleString('en-US', { month: 'long', year: 'numeric' });
            })();
            const kpiTiles = (dashData.kpis || [])
              .filter(k => !primary || k.key !== primary.key)
              .map((k, i) => ({ label: k.label, value: formatKpiValue(k), sub: formatKpiSub(k), color: KPI_COLORS[i % KPI_COLORS.length] }));

            return (
              <>
                {/* Target vs Achievement card */}
                <div style={{
                  background: 'linear-gradient(135deg, #004D40 0%, #00796B 100%)',
                  borderRadius: 16, padding: '20px 16px', color: '#fff', marginBottom: 14,
                }}>
                  <div style={{ textAlign: 'center', fontSize: 13, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 12, opacity: 0.9 }}>
                    Target vs Achievement · {periodLabel}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
                    <CircularProgress percent={achievePct} />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', background: 'rgba(0,0,0,0.2)', borderRadius: 12, padding: '12px 16px', gap: 8 }}>
                    <div style={{ flex: 1, textAlign: 'center' }}>
                      <div style={{ fontSize: 20, fontWeight: 800 }}>{targetValue > 0 ? fmtNum(Math.round(targetValue)) : '—'}</div>
                      <div style={{ fontSize: 10, opacity: 0.7, textTransform: 'uppercase', letterSpacing: 0.5 }}>Target ({primary?.label || 'Net Sales'})</div>
                    </div>
                    <div style={{ fontSize: 13, opacity: 0.7 }}>Vs</div>
                    <div style={{ flex: 1, textAlign: 'center' }}>
                      <div style={{ fontSize: 20, fontWeight: 800, color: '#a7f3d0' }}>{fmtNum(Math.round(achievementValue))}</div>
                      <div style={{ fontSize: 10, opacity: 0.7, textTransform: 'uppercase', letterSpacing: 0.5 }}>Achievement</div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'center', marginTop: 10, fontSize: 12, opacity: 0.8 }}>
                    {primary?.label || 'Net Sales'} &nbsp;
                    <strong style={{ fontSize: 14 }}>{primary?.valueType === 'amount' ? fmtMoney(achievementValue) : formatKpiValue(primary)}</strong>
                  </div>
                </div>

                {/* KPI tiles grid */}
                {kpiTiles.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {kpiTiles.map(k => <KpiTileSmall key={k.label} {...k} />)}
                  </div>
                )}
              </>
            );
          })()}

          {!dashLoading && !dashData && (
            <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-3)' }}>Failed to load KPI data.</div>
          )}
        </div>
      )}

      {/* ── TARGETS VIEW ─────────────────────────────── */}
      {view === 'targets' && (() => {
        const wd = Math.max(1, Number(workingDays) || 1);
        const isMonthly = period === 'monthly';
        return (
          <>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: 'var(--text-3)' }}>
              Set targets per period. On the Monthly tab, enter working days to auto-calculate daily and weekly targets.
            </p>
            <div className="sp-tab-bar" style={{ marginBottom: 18 }}>
              {PERIODS.map((p) => (
                <button key={p.key} type="button" className={`sp-tab ${period === p.key ? 'active' : ''}`} onClick={() => setPeriod(p.key)}>
                  {p.label}
                </button>
              ))}
            </div>

            {/* Working days selector — monthly tab only */}
            {isMonthly && (
              <div style={{
                background: 'var(--bg-elevated)', border: '1.5px solid var(--accent,#1565C0)',
                borderRadius: 12, padding: '14px 16px', marginBottom: 16,
                display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 14,
              }}>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 2 }}>Working Days This Month</div>
                  <div style={{ fontSize: 11, color: 'var(--text-3)' }}>
                    Daily = Monthly ÷ {wd} &nbsp;·&nbsp; Weekly = Daily × 5 &nbsp;(≈ {r2(5 / wd * 100).toFixed(0)}% of monthly)
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="number" min="1" max="31" step="1"
                    className="form-input"
                    value={workingDays}
                    onChange={(e) => setWorkingDays(e.target.value)}
                    style={{ width: 80, fontWeight: 700, fontSize: 15, textAlign: 'center' }}
                    disabled={readOnly}
                  />
                  <span style={{ fontSize: 12, color: 'var(--text-3)' }}>days</span>
                </div>
              </div>
            )}

            <form onSubmit={isMonthly ? onSaveAll : onSave}>
              <div style={{ display: 'grid', gap: 12 }}>
                {definitions.map((d) => {
                  const monthlyVal = Number(form[d.key]) || 0;
                  const dailyCalc = isMonthly && monthlyVal > 0 ? r2(monthlyVal / wd) : null;
                  const weeklyCalc = dailyCalc != null ? r2(dailyCalc * 5) : null;
                  const suffix = inputSuffix(d.valueType);
                  const fmtCalc = (v) => d.valueType === 'amount'
                    ? `Rs.${Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                    : d.valueType === 'percent' ? `${v}%` : String(v);
                  return (
                    <div key={d.key} style={{
                      padding: '12px 14px',
                      border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg-elevated)',
                    }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(180px,1fr) minmax(140px,220px)', gap: 12, alignItems: 'center' }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: 13 }}>{d.label}</div>
                          {d.hint && <div style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 3 }}>{d.hint}</div>}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <input type="number" min="0" step={d.valueType === 'count' ? '1' : '0.01'}
                            className="form-input" value={form[d.key] ?? ''} disabled={readOnly}
                            onChange={(e) => setForm((prev) => ({ ...prev, [d.key]: e.target.value }))}
                            placeholder="0" />
                          <span style={{ fontSize: 12, color: 'var(--text-3)', minWidth: 32 }}>{suffix}</span>
                        </div>
                      </div>
                      {isMonthly && dailyCalc != null && (
                        <div style={{
                          display: 'flex', gap: 16, marginTop: 8, paddingTop: 8,
                          borderTop: '1px dashed var(--border)',
                        }}>
                          <div style={{ display: 'flex', align: 'center', gap: 6, fontSize: 12, color: 'var(--text-2)' }}>
                            <span style={{ background: '#dbeafe', color: '#1d4ed8', borderRadius: 6, padding: '2px 7px', fontWeight: 700, fontSize: 11 }}>Daily</span>
                            <span style={{ fontWeight: 600, color: 'var(--text-1)' }}>{fmtCalc(dailyCalc)}</span>
                          </div>
                          <div style={{ display: 'flex', align: 'center', gap: 6, fontSize: 12, color: 'var(--text-2)' }}>
                            <span style={{ background: '#d1fae5', color: '#065f46', borderRadius: 6, padding: '2px 7px', fontWeight: 700, fontSize: 11 }}>Weekly</span>
                            <span style={{ fontWeight: 600, color: 'var(--text-1)' }}>{fmtCalc(weeklyCalc)}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              {!readOnly && (
                <div style={{ marginTop: 18, display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                  {isMonthly ? (
                    <>
                      <button type="button" className="btn btn-secondary" disabled={saving}
                        onClick={onSave}>
                        {saving ? '…' : 'Save Monthly Only'}
                      </button>
                      <button type="submit" className="btn btn-primary" disabled={saving}>
                        {saving ? 'Saving…' : `Save Monthly + Auto Daily & Weekly (÷${wd})`}
                      </button>
                    </>
                  ) : (
                    <button type="submit" className="btn btn-primary" disabled={saving}>
                      {saving ? 'Saving…' : `Save ${PERIODS.find((p) => p.key === period)?.label} Targets`}
                    </button>
                  )}
                </div>
              )}
            </form>
          </>
        );
      })()}

      {/* ── ACHIEVEMENT CHART VIEW ────────────────────── */}
      {view === 'chart' && (
        <div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
            <input type="month" value={chartMonth}
              onChange={(e) => setChartMonth(e.target.value)}
              className="form-input" style={{ width: 160 }} />
            <button type="button" className="btn btn-primary" onClick={loadChart} disabled={chartLoading} style={{ minWidth: 80 }}>
              {chartLoading ? 'Loading…' : 'Load'}
            </button>
            {chartData && (
              <button type="button" className="btn btn-secondary" onClick={handlePrint}
                style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/>
                  <rect x="6" y="14" width="12" height="8"/>
                </svg>
                Print
              </button>
            )}
          </div>

          {chartError && <div className="alert alert-error" style={{ marginBottom: 12 }}>{chartError}</div>}

          {chartData && (
            <div ref={printRef}>
              <div style={{ marginBottom: 10 }}>
                <div style={{ fontWeight: 800, fontSize: 15 }}>KPI Achievement — {chartMonth.replace('-', '/')}</div>
                <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                  Daily targets: {CHART_KPIS.map(k => {
                    const t = chartData.dailyTargets[k.key];
                    return t > 0 ? `${k.label} ≥ ${k.key === 'net_sales' ? `Rs.${t.toLocaleString()}` : t}` : null;
                  }).filter(Boolean).join(' · ')}
                </div>
              </div>
              <AchievementGrid data={chartData} />
            </div>
          )}

          {!chartData && !chartLoading && !chartError && (
            <div style={{ textAlign: 'center', padding: '40px 0', color: 'var(--text-3)' }}>
              Select a month and click Load to view the achievement chart.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AchievementGrid({ data }) {
  const { days, dailyTargets } = data;

  const totals = CHART_KPIS.map((k) => ({
    key: k.key,
    count: days.filter((d) => isAchieved(d[k.key], dailyTargets[k.key])).length,
    hasTarget: dailyTargets[k.key] > 0,
  }));

  const successDays = days.filter((d) =>
    CHART_KPIS.filter(k => dailyTargets[k.key] > 0).every(k => isAchieved(d[k.key], dailyTargets[k.key]))
  ).length;

  const activeDays = days.filter(d =>
    CHART_KPIS.some(k => Number(d[k.key]) > 0)
  ).length;

  const thStyle = {
    padding: '8px 10px', fontSize: 11, fontWeight: 700, textAlign: 'center',
    textTransform: 'uppercase', letterSpacing: 0.5,
    background: '#1e293b', color: '#fff',
    border: '1px solid #334155',
  };

  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', minWidth: 480 }}>
        <colgroup>
          <col style={{ width: 80 }} />
          {CHART_KPIS.map(k => <col key={k.key} />)}
        </colgroup>
        <thead>
          <tr>
            <th style={{ ...thStyle, textAlign: 'left' }}>Date</th>
            {CHART_KPIS.map((k) => (
              <th key={k.key} style={thStyle}>
                <div>{k.label}</div>
                {dailyTargets[k.key] > 0 && (
                  <div style={{ fontWeight: 400, fontSize: 10, opacity: 0.8, marginTop: 2 }}>
                    Target: {k.key === 'net_sales' ? `Rs.${dailyTargets[k.key].toLocaleString()}` : dailyTargets[k.key]}
                  </div>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {days.map((day) => {
            const noActivity = CHART_KPIS.every(k => Number(day[k.key]) === 0);
            const dow = fmtDayOfWeek(day.date);
            return (
              <tr key={day.date} style={{ borderBottom: '1px solid var(--border)' }}>
                <td style={{
                  padding: '5px 8px', fontSize: 11,
                  color: noActivity ? '#9ca3af' : 'var(--text-1)',
                  fontWeight: 600,
                  background: noActivity ? 'var(--bg-base)' : 'var(--bg-elevated)',
                }}>
                  <span style={{ fontFamily: 'monospace' }}>{fmtDay(day.date)}</span>
                  <span style={{ fontSize: 10, color: 'var(--text-3)', marginLeft: 4 }}>{dow}</span>
                </td>
                {CHART_KPIS.map((k) => {
                  if (noActivity) {
                    return <td key={k.key} style={{ padding: '5px 8px', textAlign: 'center', fontSize: 11, color: '#9ca3af', background: 'var(--bg-base)' }}>—</td>;
                  }
                  const val = day[k.key];
                  const achieved = isAchieved(val, dailyTargets[k.key]);
                  const hasTarget = dailyTargets[k.key] > 0;
                  return (
                    <td key={k.key} style={{
                      padding: '5px 8px', textAlign: 'center', fontSize: 11, fontWeight: achieved ? 700 : 400,
                      background: achieved ? '#d1fae5' : (hasTarget ? '#fee2e2' : 'var(--bg-elevated)'),
                      color: achieved ? '#065f46' : (hasTarget ? '#991b1b' : 'var(--text-2)'),
                    }}>
                      {k.fmt(val)}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr style={{ borderTop: '2px solid var(--border)' }}>
            <td style={{ padding: '8px 8px', fontSize: 11, fontWeight: 700, color: 'var(--text-1)', background: 'var(--bg-base)' }}>
              <div>Achieved</div>
              <div style={{ fontSize: 10, color: 'var(--text-3)', fontWeight: 400 }}>{activeDays}/{days.length} active</div>
            </td>
            {totals.map((t) => (
              <td key={t.key} style={{
                padding: '8px 8px', textAlign: 'center', fontWeight: 800,
                background: t.count > 0 ? '#d1fae5' : 'var(--bg-base)',
                color: t.count > 0 ? '#065f46' : '#6b7280',
                fontSize: 13,
              }}>
                {t.hasTarget || t.count > 0 ? (
                  <div>
                    <span style={{ fontSize: 16 }}>{t.count}</span>
                    <span style={{ fontSize: 11, fontWeight: 400, color: '#059669' }}>/{days.length}</span>
                  </div>
                ) : '—'}
              </td>
            ))}
          </tr>
          <tr>
            <td style={{ padding: '4px 8px', fontSize: 10, color: 'var(--text-3)', background: 'var(--bg-base)', fontWeight: 600 }}>
              All KPIs met:
            </td>
            <td colSpan={CHART_KPIS.length} style={{
              padding: '4px 10px', fontSize: 11, background: successDays > 0 ? '#ecfdf5' : 'var(--bg-base)',
              color: successDays > 0 ? '#065f46' : '#6b7280', fontWeight: successDays > 0 ? 700 : 400,
            }}>
              {successDays} day{successDays !== 1 ? 's' : ''} where all KPI targets were met
            </td>
          </tr>
        </tfoot>
      </table>

      {/* Legend */}
      <div style={{ display: 'flex', gap: 16, marginTop: 10, fontSize: 11, color: 'var(--text-3)', flexWrap: 'wrap' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 12, height: 12, background: '#d1fae5', borderRadius: 2, display: 'inline-block' }} /> Target achieved
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 12, height: 12, background: '#fee2e2', borderRadius: 2, display: 'inline-block' }} /> Below target
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 12, height: 12, background: 'var(--bg-base)', border: '1px solid var(--border)', borderRadius: 2, display: 'inline-block' }} /> No activity / no target
        </span>
      </div>
    </div>
  );
}
