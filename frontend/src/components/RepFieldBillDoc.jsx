import { fmtCsPcs } from '../utils/invoiceBillFormat';

function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

/** Normalize return / invoice line rows into the shared bill table shape. */
export function mapLineToBillItem(line) {
  const caseSize = Math.max(1, Number(line.caseSize ?? line.case_size ?? 1));
  const qty = Number(line.qty ?? line.qty_total ?? 0);
  let cs = line.cs ?? line.qtyCases ?? line.qty_cases;
  let pcs = line.pcs ?? line.qtyPieces ?? line.qty_pieces;
  if (cs == null && pcs == null && qty > 0) {
    cs = Math.floor(qty / caseSize);
    pcs = round2(qty - cs * caseSize);
  }
  const lineTotal = round2(Number(line.lineTotal ?? line.line_value ?? line.lineValue ?? 0));
  const qtyForPrice = qty > 0 ? qty : (Number(cs ?? 0) * caseSize + Number(pcs ?? 0));
  const billingFromField = Number(line.billingPrice ?? line.billing_price ?? line.unit_price ?? line.unitPrice);
  // Bill shows the effective unit price (line total ÷ qty), not raw stored unit_price before discounts.
  const billingPrice = qtyForPrice > 0 && lineTotal >= 0
    ? round2(lineTotal / qtyForPrice)
    : (Number.isFinite(billingFromField) && billingFromField >= 0 ? round2(billingFromField) : 0);

  return {
    productName: line.productName ?? line.product_name ?? 'Product',
    cs: Number(cs ?? 0),
    pcs: Number(pcs ?? 0),
    billingPrice,
    lineTotal,
    isFreeIssue: Boolean(line.isFreeIssue),
  };
}

const SETTLEMENT_HEADERS = ['Invoice #', 'Owed', 'Applied', 'Balance'];

function fmtMoney(n) {
  return Number(n).toFixed(2);
}

export function RepFieldBillSettlement({ settlementRows, includeThisBill = true }) {
  if (!settlementRows) return null;
  const showThisBillRow = includeThisBill && !settlementRows.hideThisBill;
  if (settlementRows.rows.length === 0 && !showThisBillRow) return null;

  return (
    <>
      <div className="rep-inv-rule" />
      <div className="rep-inv-settlement-block">
        <div className="rep-inv-settlement-title">Outstanding &amp; Settlement</div>
        <div className="rep-inv-settlement-grid rep-inv-settlement-head">
          {SETTLEMENT_HEADERS.map((h) => (
            <div key={h}>{h}</div>
          ))}
        </div>
        {settlementRows.rows.map((r) => (
          <div
            key={r.invoiceNo}
            className="rep-inv-settlement-grid rep-inv-settlement-row"
            style={{ opacity: r.skipped ? 0.45 : 1 }}
          >
            <div style={{ color: '#334155', fontWeight: 600 }}>{r.invoiceNo}</div>
            <div style={{ color: '#64748b' }}>{fmtMoney(r.pc)}</div>
            <div style={{ color: r.applied > 0 ? '#16a34a' : '#94a3b8' }}>{fmtMoney(r.applied)}</div>
            <div style={{ fontWeight: 700, color: r.crBalance > 0 ? '#dc2626' : '#16a34a' }}>{fmtMoney(r.crBalance)}</div>
          </div>
        ))}
        {showThisBillRow && (
          <div className="rep-inv-settlement-grid rep-inv-settlement-row rep-inv-settlement-row--this">
            <div>This Bill</div>
            <div style={{ color: '#64748b' }}>{fmtMoney(settlementRows.thisBill.pc)}</div>
            <div style={{ color: settlementRows.thisBill.applied > 0 ? '#16a34a' : '#94a3b8' }}>
              {fmtMoney(settlementRows.thisBill.applied)}
            </div>
            <div style={{ fontWeight: 700, color: settlementRows.thisBill.crBalance > 0 ? '#dc2626' : '#16a34a' }}>
              {fmtMoney(settlementRows.thisBill.crBalance)}
            </div>
          </div>
        )}
        <div className="rep-inv-settlement-grid rep-inv-settlement-total">
          <div style={{ color: '#0f172a' }}>Total</div>
          <div style={{ color: '#64748b' }}>{fmtMoney(settlementRows.totals.pc)}</div>
          <div style={{ color: '#16a34a' }}>{fmtMoney(settlementRows.totals.applied)}</div>
          <div style={{ color: settlementRows.totals.crBalance > 0 ? '#dc2626' : '#16a34a' }}>
            {fmtMoney(settlementRows.totals.crBalance)}
          </div>
        </div>
      </div>
    </>
  );
}

export function RepFieldBillNote({ label = 'Note', text }) {
  if (!text?.trim()) return null;
  return (
    <>
      <div className="rep-inv-rule" />
      <div className="rep-inv-note-block">
        <div className="rep-inv-note-label">{label}</div>
        {text.trim()}
      </div>
    </>
  );
}

export function RepFieldBillItemsTable({ items = [] }) {  const rows = items.map(mapLineToBillItem);
  return (
    <table className="rep-inv-table">
      <thead>
        <tr>
          <th className="rep-inv-th-item">Item</th>
          <th className="rep-inv-th-num rep-inv-th-unit">Unit Price</th>
          <th className="rep-inv-th-num">Amount</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((it, i) => (
          <tr key={i} style={it.isFreeIssue ? { color: '#15803d' } : {}}>
            <td className="rep-inv-td-item">
              <div className="rep-inv-item-name">{it.productName}</div>
              <div className="rep-inv-item-qty">
                {fmtCsPcs(it.cs, it.pcs)}
                {!it.isFreeIssue && ` × Rs ${it.billingPrice.toFixed(2)}`}
                {it.isFreeIssue && ' — FREE'}
              </div>
            </td>
            <td className="rep-inv-td-num rep-inv-td-amount">Rs {it.lineTotal.toFixed(2)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function fmtDateTime(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Asia/Colombo',
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  });
}

export function ReturnDoc({
  returnNumber,
  createdAt,
  shopName,
  shopAddress,
  routeName,
  items = [],
  totalAmount,
  repNotes,
  pendingSync,
  discountLabel,
}) {
  const total = round2(Number(totalAmount || 0));

  return (
    <div className="rep-inv-doc">
      <div className="rep-inv-header">
        <div>
          <img src="/logo.png" alt="NDE" className="rep-inv-logo" />
          <div className="rep-inv-company-sub">Field Sales Return</div>
          <div className="rep-inv-company-addr">9C, Maharagammedda, Menikhinna</div>
          <div className="rep-inv-company-addr">Hot Line: (75) 361 7751</div>
        </div>
        <div className="rep-inv-header-right">
          <div className="rep-inv-number">{returnNumber || '—'}</div>
          <div className="rep-inv-date-val">{fmtDateTime(createdAt || new Date().toISOString())}</div>
        </div>
      </div>

      <div className="rep-inv-rule" />

      <div className="rep-inv-billto">
        <div className="rep-inv-label">RETURN FROM</div>
        <div className="rep-inv-shop">{shopName || '—'}</div>
        {shopAddress && <div className="rep-inv-addr">{shopAddress}</div>}
        {routeName && <div className="rep-inv-addr">Route: {routeName}</div>}
        {discountLabel && <div className="rep-inv-addr">Discount: {discountLabel}</div>}
      </div>

      <div className="rep-inv-rule" />

      <RepFieldBillItemsTable items={items} />

      <div className="rep-inv-rule" />

      <div className="rep-inv-totals">
        <div className="rep-inv-total-row rep-inv-paid">
          <span>Return Credit</span>
          <strong>Rs {total.toFixed(2)}</strong>
        </div>
        {pendingSync && (
          <div className="rep-inv-total-row rep-inv-status-note" style={{ color: '#f59e0b' }}>
            <span>Status</span>
            <span>Pending sync</span>
          </div>
        )}
      </div>

      <RepFieldBillNote label="Reason" text={repNotes} />

      <div className="rep-inv-rule" />

      <div className="rep-inv-footer">
        <span>{pendingSync ? 'Will post when online' : 'Credit applied to shop account'}</span>
        <span style={{ fontWeight: 700 }}>Thank You</span>
      </div>
    </div>
  );
}
