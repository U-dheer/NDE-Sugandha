function round2(x) {
  return Math.round(Number(x) * 100) / 100;
}

/** e.g. "2cs", "1pcs", or "2cs + 1pcs" — omits zero parts (not "0cs + 1pcs"). */
export function fmtCsPcs(cs, pcs) {
  const c = Number(cs || 0);
  const p = Number(pcs || 0);
  const parts = [];
  if (c > 0) parts.push(`${c}cs`);
  if (p > 0) {
    const pcsLabel = Number.isInteger(p) ? String(p) : String(round2(p));
    parts.push(`${pcsLabel}pcs`);
  }
  if (parts.length === 0) return '0pcs';
  return parts.join(' + ');
}

export function resolveItemMrpDiscount(it) {
  const billing = round2(Number(it.billingPrice ?? it.unit_price ?? it.unitPrice ?? 0));
  let mrp = round2(Number(it.mrp ?? it.retail_price ?? it.unitPrice ?? billing));
  if (it.discountPerUnit != null && Number.isFinite(Number(it.discountPerUnit))) {
    return { mrp, discount: round2(Number(it.discountPerUnit)), billing };
  }
  if (mrp < billing) mrp = billing;
  return { mrp, discount: round2(Math.max(0, mrp - billing)), billing };
}

export function fmtUnitPriceBreakdown(it) {
  const { mrp, discount, billing } = resolveItemMrpDiscount(it);
  if (discount > 0.001) {
    return {
      calc: `Rs ${mrp.toFixed(2)} - Rs ${discount.toFixed(2)}`,
      price: `Rs ${billing.toFixed(2)}`,
    };
  }
  return { calc: null, price: `Rs ${billing.toFixed(2)}` };
}
