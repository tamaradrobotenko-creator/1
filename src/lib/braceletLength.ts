// BP001 has a 17 cm decorated band and a separate 2 cm extension.
export function bp001Length(sku?: string | null, base?: number | null, extra?: number | null) {
  if (sku?.trim().toUpperCase() !== 'BP001') return null;
  const baseCm = base && Number.isFinite(base) && base > 0 ? base : 17;
  const extenderCm = extra != null && Number.isFinite(extra) && extra >= 0 ? extra : 2;
  return { baseCm, extenderCm, maxCm: baseCm + extenderCm };
}
