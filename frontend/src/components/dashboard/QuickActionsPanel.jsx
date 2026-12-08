import { Link } from 'react-router-dom';
import { QUICK_ACTIONS } from './dashboardUtils';

export default function QuickActionsPanel() {
  return (
    <div className="db2-panel">
      <div className="db2-panel-head">
        <div>
          <div className="db2-panel-title">Quick Actions</div>
          <div className="db2-panel-sub">Frequently used workflow shortcuts</div>
        </div>
      </div>
      <div className="db2-actions-grid">
        {QUICK_ACTIONS.map((a) => (
          <Link key={a.to} to={a.to} className="db2-action-tile" style={{ '--act-color': a.color, '--act-bg': a.bg }}>
            <div className="db2-action-icon-wrap">{a.icon}</div>
            <div className="db2-action-body">
              <div className="db2-action-label">{a.label}</div>
              <div className="db2-action-desc">{a.desc}</div>
            </div>
            <svg className="db2-action-arrow" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" /></svg>
          </Link>
        ))}
      </div>
    </div>
  );
}