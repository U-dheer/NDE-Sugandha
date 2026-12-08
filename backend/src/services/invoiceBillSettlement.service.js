function r2(x) {
  return Math.round(Number(x) * 100) / 100;
}

/**
 * Build settlement table rows matching the field-sales invoice bill (RepInvoiceConfirm).
 */
function buildSettlementRows({
  previousInvoices,
  poolTotal,
  settleInvoiceIds,
  excludeInvoiceIds,
  applyToNewInvoice,
  thisBillTotal,
}) {
  // Prefer exclude-list semantics (new clients always send an array, possibly empty).
  // Falls back to legacy include-list semantics for any payload queued by an
  // older app version before this field existed.
  const useExcludeSemantics = Array.isArray(excludeInvoiceIds);
  const settleNone = !useExcludeSemantics && Array.isArray(settleInvoiceIds) && settleInvoiceIds.length === 0;
  const pool_total = r2(Number(poolTotal) || 0);

  if (pool_total <= 0 && (!previousInvoices || previousInvoices.length === 0)) {
    return null;
  }

  let pool = pool_total;
  const rows = [];

  for (const inv of previousInvoices) {
    const pc = r2(Number(inv.balance_due || 0));
    if (pc <= 0) continue;

    const isSelected = useExcludeSemantics
      ? !excludeInvoiceIds.map(Number).includes(Number(inv.id))
      : !settleNone && (
        settleInvoiceIds == null
        || (Array.isArray(settleInvoiceIds) && settleInvoiceIds.map(Number).includes(Number(inv.id)))
      );

    if (!isSelected) {
      rows.push({ invoiceNo: inv.invoice_number, pc, applied: 0, crBalance: pc, skipped: true });
      continue;
    }

    const applied = pool > 0 ? r2(Math.min(pool, pc)) : 0;
    const crBalance = r2(pc - applied);
    rows.push({ invoiceNo: inv.invoice_number, pc, applied, crBalance });
    pool = r2(pool - applied);
  }

  let thisBillPc = 0;
  let thisBillApplied = 0;
  let thisBillCr = 0;

  if (applyToNewInvoice !== false) {
    thisBillPc = r2(Number(thisBillTotal) || 0);
    thisBillApplied = pool > 0 ? r2(Math.min(pool, thisBillPc)) : 0;
    thisBillCr = r2(Math.max(0, thisBillPc - thisBillApplied));
  } else {
    thisBillPc = r2(Number(thisBillTotal) || 0);
    thisBillApplied = 0;
    thisBillCr = thisBillPc;
  }

  const totalPc = r2(rows.reduce((s, r) => s + r.pc, 0) + thisBillPc);
  const totalApplied = r2(rows.reduce((s, r) => s + r.applied, 0) + thisBillApplied);
  const totalCr = r2(rows.reduce((s, r) => s + r.crBalance, 0) + thisBillCr);

  return {
    rows,
    thisBill: { pc: thisBillPc, applied: thisBillApplied, crBalance: thisBillCr },
    totals: { pc: totalPc, applied: totalApplied, crBalance: totalCr },
    hideThisBill: false,
  };
}

module.exports = {
  r2,
  buildSettlementRows,
};
