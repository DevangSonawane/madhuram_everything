function toNumber(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

export function prMultiplier(floorNo, flatNo) {
  const floors = toNumber(floorNo)
  const flats = toNumber(flatNo)
  return floors && flats ? floors * flats : 0
}

// Total qty a row gets from the multiplier: qty per flat x (flats x floors),
// or the sample's issued qty for sample rows without a per-flat qty.
export function calculatedTotalQty(item, multiplier) {
  const qtyPerFlat = toNumber(item?.quantity)
  if (qtyPerFlat > 0) return multiplier ? qtyPerFlat * multiplier : qtyPerFlat
  return item?.source === 'Sample' ? toNumber(item?.issuedQty) : 0
}

// The API keeps no "custom" flag, so a saved row is custom when its saved
// total differs from what the multiplier would give.
export function isCustomTotalQty(quantity, savedTotalQty, multiplier) {
  const qtyPerFlat = toNumber(quantity)
  if (qtyPerFlat <= 0 || savedTotalQty === '' || savedTotalQty == null) return false
  const expected = multiplier ? qtyPerFlat * multiplier : qtyPerFlat
  return Math.abs(toNumber(savedTotalQty) - expected) > 1e-6
}
