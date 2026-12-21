import type { CatalogProduct } from '../types/jewelry';
import type { JewelryPlacementInstance } from '../utils/earringPlacement';

type Ear = 'L' | 'R';
type Plan = { L?: string; R?: string; single?: boolean; shared?: boolean };

export function earPlan(p: CatalogProduct): Plan | null {
  if (p.category !== 'EARRINGS') return null;
  const L = p.tryonSpriteLeftUrl?.trim() || '';
  const R = p.tryonSpriteRightUrl?.trim() || '';
  const main = p.tryonSpriteUrl || p.arContract?.layers?.primary || '';
  switch (p.pairConfig?.toLowerCase()) {
    case 'left_only': return { L };
    case 'right_only': return { R };
    case 'asymmetric_pair':
    case 'mirrored_pair': return { L, R };
    case 'identical_pair': return { L: main, R: main, shared: true };
    case 'universal_single': return { L: main, R: main, shared: true, single: true };
    default: return main ? null : { L, R };
  }
}

export function arUrls(p: CatalogProduct) {
  const plan = earPlan(p);
  return plan ? [...new Set([plan.L, plan.R].filter((v): v is string => v !== undefined))]
    : [p.tryonSpriteUrl || p.arContract?.layers?.primary || ''];
}

export function calibration(raw: unknown) {
  const c = (raw || {}) as Record<string, unknown>;
  function read(key: string, min: number, max: number, fallback: number) {
    const v = c[key];
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
  }
  return {
    anchorX: read('anchorX', 0, 1, .5), anchorY: read('anchorY', 0, 1, .5),
    offsetX: read('offsetX', -80, 80, 0), offsetY: read('offsetY', -80, 80, 0),
    scale: read('scale', .4, 1.8, 1), rotationDeg: read('rotationDeg', -180, 180, 0),
  };
}

const aspects = new Map<string, number>();
export function hasAspect(url: string) { return aspects.has(url); }
export async function measureEar(url: string) {
  if (hasAspect(url)) return true;
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) return false;
    aspects.set(url, img.naturalHeight / img.naturalWidth);
    return true;
  } catch { return false; }
}

export function earVisual(p: CatalogProduct, side: Ear) {
  const plan = earPlan(p);
  if (!plan) return null;
  const spriteUrl = plan[side] || '';
  const spriteAspect = aspects.get(spriteUrl) || 1;
  const raw = p.earringCalibration?.[plan.shared ? 'main' : side === 'L' ? 'left' : 'right'];
  const { anchorX, anchorY } = calibration(raw ?? {anchorX: p.anchorX, anchorY: p.anchorY ?? .14});
  return { spriteUrl, spriteAspect, anchorX, anchorY, mirrorX: false,
    isStud: spriteAspect < 1.22 || (p.heightMm > 0 && p.heightMm <= 13), isPending: false };
}

export function placeEars(p: CatalogProduct, items: JewelryPlacementInstance[], preferred: Ear,
  width: number, height: number) {
  const plan = earPlan(p);
  if (!plan) return items;
  if (arUrls(p).includes('')) return [];
  const chosen = plan[preferred] ? preferred : plan.L ? 'L' : 'R';
  return items.flatMap((item): JewelryPlacementInstance[] => {
    const reference = item.keySuffix === 'SE' || item.keySuffix === 'SEF';
    const side = reference ? chosen : item.side;
    if (!side || !plan[side] || (plan.single && side !== chosen)) return [];
    // Shared sprites already receive the primary transform from the catalog.
    if (plan.shared) return [{ ...item, side }];
    const c = calibration(p.earringCalibration?.[side === 'L' ? 'left' : 'right']);
    return [{ ...item, side, scale: item.scale * c.scale,
      rollDeg: item.rollDeg + c.rotationDeg,
      headRollDeg: item.headRollDeg == null ? undefined : item.headRollDeg + c.rotationDeg,
      xPct: item.xPct + c.offsetX * 100 / Math.max(1, width),
      yPct: item.yPct + c.offsetY * 100 / Math.max(1, height) }];
  });
}
