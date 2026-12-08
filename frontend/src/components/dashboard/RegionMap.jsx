import { fmtMoney } from './dashboardUtils';

const PIN_POSITIONS = [
  { top: '18%', left: '22%' },
  { top: '42%', left: '48%' },
  { top: '28%', left: '72%' },
  { top: '62%', left: '35%' },
  { top: '55%', left: '68%' },
  { top: '72%', left: '52%' },
];

export default function RegionMap({ regions = [] }) {
  const items = regions.slice(0, 6);

  return (
    <div className="db2-panel db2-region-panel">
      <div className="db2-panel-head">
        <div>
          <div className="db2-panel-title">Distribution Coverage</div>
          <div className="db2-panel-sub">Regional outlets and MTD sales</div>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="db2-empty-state">No route regions configured yet.</div>
      ) : (
        <>
          <div className="db2-region-map" aria-hidden>
            <div className="db2-region-map-grid" />
            {items.map((r, i) => {
              const pos = PIN_POSITIONS[i % PIN_POSITIONS.length];
              return (
                <div
                  key={r.region}
                  className="db2-region-pin"
                  style={{ top: pos.top, left: pos.left }}
                  title={`${r.region}: ${r.shop_count} outlets`}
                >
                  <span className="db2-region-pin-dot" />
                </div>
              );
            })}
          </div>
          <ul className="db2-region-list">
            {items.map((r) => (
              <li key={r.region} className="db2-region-item">
                <span className="db2-region-name">{r.region}</span>
                <span className="db2-region-meta">{r.shop_count} outlets</span>
                <strong>Rs {fmtMoney(r.sales_mtd)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}