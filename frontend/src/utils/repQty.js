/**
 * Convert stored line quantity (total pieces) to cs/pcs fields for rep UI.
 * When case_size is 1, pieces must stay in PCS — not CS (floor(qty/1) = qty in CS).
 */
export function totalQtyToCsPcs(qty, caseSize) {
  const csSize = Math.max(1, Number(caseSize) || 1);
  const q = Number(qty) || 0;
  if (q <= 0) return { cs: '', pcs: '' };

  if (csSize <= 1) {
    return { cs: '', pcs: String(q) };
  }

  const cs = Math.floor(q / csSize);
  const pcs = Math.round((q - cs * csSize) * 1000) / 1000;

  if (cs === 0) {
    return { cs: '', pcs: pcs > 0 ? String(pcs) : '' };
  }
  if (pcs === 0) {
    return { cs: String(cs), pcs: '' };
  }
  return { cs: String(cs), pcs: String(pcs) };
}

/** Sum cs + pcs inputs to total pieces (for API). */
export function csPcsToTotalQty(cs, pcs, caseSize) {
  const csSize = Math.max(1, Number(caseSize) || 1);
  return Number(cs || 0) * csSize + Number(pcs || 0);
}
