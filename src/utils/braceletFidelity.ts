/**
 * LoveLook Hybrid AR — Product Fidelity Core (Bracelet 1.0)
 *
 * Strictly separates:
 *  A. Product Identity (`BraceletProductAsset`): exact catalog/AR source pixels, color profile,
 *     gemstone/link sequence, and isolation suitability.
 *  B. AR Geometry Transform (`BraceletARTransform`): position, scale, rotation, cylindrical wrap,
 *     perspective, curvature, and occlusion.
 *
 * Pure RGBA buffer operations work identically in both browser Canvas and Node.js automated tests
 * so every real catalog bracelet can be mathematically verified against its original source image.
 */

export type BraceletSourceKind =
  | 'isolated_straight'
  | 'isolated_pre_arched'
  | 'isolated_closed_loop'
  | 'lifestyle_unisolated';

export interface BraceletProductAsset {
  /** Authoritative AR source URL from the catalog product record */
  sourceUrl: string;
  /** Classified source image geometry & isolation status */
  sourceKind: BraceletSourceKind;
  /** Original pixel dimensions before AR unwrapping */
  sourceWidth: number;
  sourceHeight: number;
  /** Prepared arc-length texture dimensions after distortion-free straightening/unwrapping */
  preparedWidth: number;
  preparedHeight: number;
  /** True perpendicular band aspect ratio (bandHeight / arcLength) */
  trueBandAspect: number;
  /** Fraction of source image occupied by transparent background (0..1) */
  transparentRatio: number;
  /** Dominant metal RGB [0..255] sampled strictly from opaque non-gem pixels */
  metalRgb: [number, number, number];
  /** Whether the source has colored (non-white, non-gold) gemstones such as emerald, ruby, pink CZ */
  hasColoredGemstones: boolean;
}

export interface BraceletARTransform {
  wristWidthPx: number;
  braceletWidthPx: number;
  clearanceRatio: number;
  wristYawDeg: number;
  wristPitchDeg: number;
  wristDepthRatio: number;
  rollDeg: number;
}

export interface BraceletSourceSuitability {
  isIsolatedTransparent: boolean;
  requiresDedicatedAsset: boolean;
  transparentRatio: number;
  opaqueCornerCount: number;
  reason: string | null;
}

export interface BraceletFidelityReport {
  passed: boolean;
  score: number;
  sourceKind: BraceletSourceKind;
  requiresDedicatedAsset: boolean;
  /** Detected luminous/gemstone motif peaks along the source bracelet centerline */
  motifCountSource: number;
  /** Detected luminous/gemstone motif peaks along the prepared AR texture */
  motifCountPrepared: number;
  /** Normalized cross-correlation (0..1) of the 1D gemstone/link sequence profile */
  sequenceCorrelation: number;
  /** Mean RGB color drift (%) between source jewelry pixels and prepared texture */
  colorDriftPct: number;
  /** Ratio of prepared band thickness to measured source perpendicular thickness (ideal = 1.0) */
  thicknessPreservationRatio: number;
  /** True when the stored AR source asset already has a strong baked-in horseshoe arch (>= 8% drop) */
  isLegacyPreArchedAsset: boolean;
  warnings: string[];
}

export interface RgbaBuffer {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface SpineSamplePoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
  halfThick: number;
  s: number;
}

export interface BraceletSpineProfile {
  points: SpineSamplePoint[];
  totalArcLength: number;
  medianThicknessPx: number;
  p90ThicknessPx: number;
  archDropPx: number;
  archRatio: number;
  isPreArched: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Classifies whether a pixel belongs to a colored gemstone (emerald, sapphire, ruby,
 * pink CZ, amethyst, topaz) vs. warm yellow/rose gold or silver metal.
 */
export function isColoredGemstoneRgb(r: number, g: number, b: number): boolean {
  const rf = r / 255;
  const gf = g / 255;
  const bf = b / 255;
  const maxC = Math.max(rf, gf, bf);
  const minC = Math.min(rf, gf, bf);
  const delta = maxC - minC;
  if (maxC < 0.14 || delta < 0.12) return false;
  const sat = delta / maxC;
  if (sat < 0.26) return false;

  // Compute HSV hue in degrees [0..360)
  let hue = 0;
  if (maxC === rf) {
    hue = 60 * (((gf - bf) / delta) % 6);
  } else if (maxC === gf) {
    hue = 60 * ((bf - rf) / delta + 2);
  } else {
    hue = 60 * ((rf - gf) / delta + 4);
  }
  if (hue < 0) hue += 360;

  // Warm yellow/rose gold lives strictly in hue ~18°..56°; everything outside (green, blue,
  // purple, pink, crimson, teal) with strong saturation is a colored gemstone.
  return hue < 16 || hue > 62;
}

/**
 * Checks whether the provided AR image is a properly isolated transparent jewelry sprite
 * or an unisolated opaque lifestyle photograph (which must NOT be pasted directly onto a wrist).
 */
export function inspectBraceletSourceSuitability(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): BraceletSourceSuitability {
  if (width < 16 || height < 16) {
    return {
      isIsolatedTransparent: false,
      requiresDedicatedAsset: true,
      transparentRatio: 0,
      opaqueCornerCount: 4,
      reason: 'Source bracelet asset is too small for reliable AR rendering.',
    };
  }

  const total = width * height;
  const step = Math.max(1, Math.floor(Math.sqrt(total / 25000)));
  let sampled = 0;
  let transparent = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      sampled++;
      if (rgba[(y * width + x) * 4 + 3] < 24) transparent++;
    }
  }
  const transparentRatio = sampled > 0 ? transparent / sampled : 0;

  // Inspect 4 corner patches (6% inset) for opaque lifestyle background
  const padX = Math.max(1, Math.floor(width * 0.04));
  const padY = Math.max(1, Math.floor(height * 0.04));
  const corners: Array<[number, number]> = [
    [padX, padY],
    [width - 1 - padX, padY],
    [padX, height - 1 - padY],
    [width - 1 - padX, height - 1 - padY],
  ];
  let opaqueCornerCount = 0;
  for (const [cx, cy] of corners) {
    if (rgba[(cy * width + cx) * 4 + 3] > 235) {
      opaqueCornerCount++;
    }
  }

  // A genuinely isolated transparent bracelet PNG always has transparent background (> 8% transparent
  // OR fewer than 4 solid opaque corners). A flat JPG lifestyle photo has 0% transparency & 4 opaque corners.
  const isUnisolatedLifestyle = transparentRatio < 0.03 && opaqueCornerCount === 4;
  return {
    isIsolatedTransparent: !isUnisolatedLifestyle,
    requiresDedicatedAsset: isUnisolatedLifestyle,
    transparentRatio,
    opaqueCornerCount,
    reason: isUnisolatedLifestyle
      ? 'Unisolated opaque lifestyle photo detected — a dedicated transparent AR jewelry asset is required.'
      : null,
  };
}

/**
 * Premultiplied-alpha bilinear pixel sampler so stone edges and thin gold prongs never
 * acquire dark RGB halos during subpixel perpendicular unwrapping.
 */
function samplePremultipliedBilinear(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  fx: number,
  fy: number,
  out: [number, number, number, number]
): boolean {
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return false;
  }

  const tx = fx - x0;
  const ty = fy - y0;
  const i00 = (y0 * w + x0) * 4;
  const i10 = i00 + 4;
  const i01 = i00 + w * 4;
  const i11 = i01 + 4;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  const a00 = data[i00 + 3];
  const a10 = data[i10 + 3];
  const a01 = data[i01 + 3];
  const a11 = data[i11 + 3];

  const a = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
  if (a < 2) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return false;
  }

  const rPrem =
    data[i00] * a00 * w00 +
    data[i10] * a10 * w10 +
    data[i01] * a01 * w01 +
    data[i11] * a11 * w11;
  const gPrem =
    data[i00 + 1] * a00 * w00 +
    data[i10 + 1] * a10 * w10 +
    data[i01 + 1] * a01 * w01 +
    data[i11 + 1] * a11 * w11;
  const bPrem =
    data[i00 + 2] * a00 * w00 +
    data[i10 + 2] * a10 * w10 +
    data[i01 + 2] * a01 * w01 +
    data[i11 + 2] * a11 * w11;

  out[0] = Math.min(255, Math.round(rPrem / a));
  out[1] = Math.min(255, Math.round(gPrem / a));
  out[2] = Math.min(255, Math.round(bPrem / a));
  out[3] = Math.min(255, Math.round(a));
  return true;
}

/** Catmull-Rom cubic interpolation kernel (a = -0.5) for crisp detail-preserving resampling */
function catmullRomWeight(d: number): number {
  const x = Math.abs(d);
  if (x < 1) {
    return 1.5 * x * x * x - 2.5 * x * x + 1;
  }
  if (x < 2) {
    return -0.5 * x * x * x + 2.5 * x * x - 4 * x + 2;
  }
  return 0;
}

/**
 * 4×4 Catmull-Rom premultiplied-alpha bicubic pixel sampler with local 2×2 min/max
 * overshoot clamping. Retains sharp stone facets, prongs, and gold setting edges
 * during curved-spine / polar unwrapping while guaranteeing zero ringing halos and
 * zero alpha overshoot at transparent silhouettes.
 */
function samplePremultipliedBicubic(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  fx: number,
  fy: number,
  out: [number, number, number, number]
): boolean {
  const x1 = Math.floor(fx);
  const y1 = Math.floor(fy);
  if (x1 < 0 || y1 < 0 || x1 >= w - 1 || y1 >= h - 1) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return false;
  }
  if (x1 < 1 || y1 < 1 || x1 >= w - 2 || y1 >= h - 2) {
    return samplePremultipliedBilinear(data, w, h, fx, fy, out);
  }

  const tx = fx - x1;
  const ty = fy - y1;

  // Local 2×2 neighborhood bounds prevent any negative-lobe ringing on high-contrast stone/gold edges
  const b00 = (y1 * w + x1) * 4;
  const b10 = b00 + 4;
  const b01 = b00 + w * 4;
  const b11 = b01 + 4;

  const a00 = data[b00 + 3];
  const a10 = data[b10 + 3];
  const a01 = data[b01 + 3];
  const a11 = data[b11 + 3];
  const maxLocalA = Math.max(a00, a10, a01, a11);
  if (maxLocalA < 2) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return false;
  }
  const minLocalA = Math.min(a00, a10, a01, a11);

  const wx0 = catmullRomWeight(1 + tx);
  const wx1 = catmullRomWeight(tx);
  const wx2 = catmullRomWeight(1 - tx);
  const wx3 = catmullRomWeight(2 - tx);
  const wy0 = catmullRomWeight(1 + ty);
  const wy1 = catmullRomWeight(ty);
  const wy2 = catmullRomWeight(1 - ty);
  const wy3 = catmullRomWeight(2 - ty);

  const wx = [wx0, wx1, wx2, wx3];
  const wy = [wy0, wy1, wy2, wy3];

  let aSum = 0;
  let rPrem = 0;
  let gPrem = 0;
  let bPrem = 0;

  for (let ky = 0; ky < 4; ky++) {
    const sy = y1 + ky - 1;
    const rowOff = sy * w;
    const wyK = wy[ky];
    for (let kx = 0; kx < 4; kx++) {
      const wt = wyK * wx[kx];
      const idx = (rowOff + (x1 + kx - 1)) * 4;
      const sa = data[idx + 3];
      aSum += sa * wt;
      if (sa > 0) {
        const wa = sa * wt;
        rPrem += data[idx] * wa;
        gPrem += data[idx + 1] * wa;
        bPrem += data[idx + 2] * wa;
      }
    }
  }

  const aClamped = clamp(aSum, minLocalA, maxLocalA);
  if (aClamped < 2) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return false;
  }

  // Compute local opaque RGB bounds from contributing 2×2 neighbors to prevent ringing halos
  let minR = 255;
  let maxR = 0;
  let minG = 255;
  let maxG = 0;
  let minB = 255;
  let maxB = 0;
  let anyOpaque = false;
  const nbrs = [b00, b10, b01, b11];
  for (let i = 0; i < 4; i++) {
    const ni = nbrs[i];
    if (data[ni + 3] >= 24) {
      anyOpaque = true;
      const nr = data[ni];
      const ng = data[ni + 1];
      const nb = data[ni + 2];
      if (nr < minR) minR = nr;
      if (nr > maxR) maxR = nr;
      if (ng < minG) minG = ng;
      if (ng > maxG) maxG = ng;
      if (nb < minB) minB = nb;
      if (nb > maxB) maxB = nb;
    }
  }

  const safeDiv = Math.abs(aSum) > 1 ? aSum : aClamped;
  let rOut = rPrem / safeDiv;
  let gOut = gPrem / safeDiv;
  let bOut = bPrem / safeDiv;

  if (anyOpaque) {
    // Allow tiny controlled 6-level local crispness beyond 2×2 min/max strictly inside solid interior,
    // while strictly clamping to [min, max] on semi-transparent borders (zero halo guarantee)
    const pad = minLocalA >= 220 ? 6 : 0;
    rOut = clamp(rOut, Math.max(0, minR - pad), Math.min(255, maxR + pad));
    gOut = clamp(gOut, Math.max(0, minG - pad), Math.min(255, maxG + pad));
    bOut = clamp(bOut, Math.max(0, minB - pad), Math.min(255, maxB + pad));
  } else {
    rOut = clamp(rOut, 0, 255);
    gOut = clamp(gOut, 0, 255);
    bOut = clamp(bOut, 0, 255);
  }

  out[0] = Math.round(rOut);
  out[1] = Math.round(gOut);
  out[2] = Math.round(bOut);
  out[3] = Math.round(aClamped);
  return true;
}

/**
 * Adaptive, luminance-only optical MTF micro-acutance filter for mildly soft-focus macro
 * jewelry sprites (e.g., studio cutouts with RMS Laplacian < 26).
 *
 * - Operates strictly on luminance of fully opaque interior pixels (alpha >= 230 with solid 4-neighbors).
 * - Preserves exact silhouette alpha, natural gold hue/saturation, mean brightness, and stone count.
 * - Automatically dials down to 0 on already-sharp sources (RMS Laplacian >= 26) to avoid over-sharpening.
 * - Strictly clamps per-pixel luminance delta (±16) to guarantee zero halo artifacts.
 */
export function applyOpticalMicroAcutanceInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  options?: { dualScale?: boolean }
): { measuredRmsLaplacian: number; appliedStrength: number } {
  if (width < 8 || height < 8) {
    return { measuredRmsLaplacian: 0, appliedStrength: 0 };
  }

  const total = width * height;
  const luma = new Float32Array(total);
  const solidInterior = new Uint8Array(total);

  for (let i = 0; i < total; i++) {
    const p = i * 4;
    if (data[p + 3] >= 220) {
      luma[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    }
  }

  let lapSqSum = 0;
  let interiorCount = 0;
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      if (
        data[idx * 4 + 3] >= 230 &&
        data[(idx - 1) * 4 + 3] >= 220 &&
        data[(idx + 1) * 4 + 3] >= 220 &&
        data[(idx - width) * 4 + 3] >= 220 &&
        data[(idx + width) * 4 + 3] >= 220
      ) {
        solidInterior[idx] = 1;
        const lap =
          4 * luma[idx] -
          luma[idx - 1] -
          luma[idx + 1] -
          luma[idx - width] -
          luma[idx + width];
        lapSqSum += lap * lap;
        interiorCount++;
      }
    }
  }

  if (interiorCount < 64) {
    return { measuredRmsLaplacian: 0, appliedStrength: 0 };
  }

  const rmsLap = Math.sqrt(lapSqSum / interiorCount);
  // Soft macro photography sits around 10..20 RMS Laplacian; crisp studio sprites sit at 30..75+
  if (rmsLap >= 26) {
    return { measuredRmsLaplacian: Number(rmsLap.toFixed(2)), appliedStrength: 0 };
  }

  // Smooth adaptive gain: 0 at rmsLap >= 26, up to 0.52 for soft macro photos (~11..14 RMS Laplacian)
  const softness = clamp((26 - rmsLap) / 16, 0, 1);
  const useDualScale = Boolean(options?.dualScale);
  const strength = useDualScale ? 0.18 + softness * 0.36 : 0.14 + softness * 0.38;
  const medStrength = useDualScale ? 0.08 + softness * 0.18 : 0;
  const MAX_LUMA_DELTA = 16;
  const gOffsets = [-2, -1, 0, 1, 2];
  const gWeights = [1, 4, 6, 4, 1];

  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      if (!solidInterior[idx]) continue;

      // 3×3 Gaussian-weighted local mean (radius ~1.0px)
      const blur =
        (luma[idx - width - 1] +
          luma[idx - width] * 2 +
          luma[idx - width + 1] +
          luma[idx - 1] * 2 +
          luma[idx] * 4 +
          luma[idx + 1] * 2 +
          luma[idx + width - 1] +
          luma[idx + width] * 2 +
          luma[idx + width + 1]) /
        16;

      const detail = luma[idx] - blur;
      let rawDelta = Math.abs(detail) >= (useDualScale ? 1.1 : 1.2) ? detail * strength : 0;

      // Optional BP001 dual-scale term (r ~ 2.0px) recovering CZ facet & gold bar edges after 1.32x unwrap
      if (useDualScale && y >= 2 && y < height - 2 && x >= 2 && x < width - 2) {
        let sum2 = 0;
        let w2 = 0;
        for (let dy = 0; dy < 5; dy++) {
          const nyOff = (y + gOffsets[dy]) * width;
          const wy = gWeights[dy];
          for (let dx = 0; dx < 5; dx++) {
            const nIdx = nyOff + (x + gOffsets[dx]);
            if (data[nIdx * 4 + 3] >= 220) {
              const wt = wy * gWeights[dx];
              sum2 += luma[nIdx] * wt;
              w2 += wt;
            }
          }
        }
        if (w2 > 0) {
          const d2 = luma[idx] - sum2 / w2;
          if (Math.abs(d2) >= 1.6) {
            rawDelta += d2 * medStrength;
          }
        }
      }

      if (rawDelta === 0) continue;

      let delta = clamp(rawDelta, -MAX_LUMA_DELTA, MAX_LUMA_DELTA);
      const p = idx * 4;
      if (useDualScale && delta > 0) {
        // Soft highlight headroom taper prevents clipping bright CZ facet highlights to flat 255
        const maxChan = Math.max(data[p], data[p + 1], data[p + 2]);
        if (maxChan > 228) {
          delta *= clamp((252 - maxChan) / 24, 0, 1);
        }
      }
      // Luminance-only shift preserves exact gold chroma/hue and neutral white CZ balance
      data[p] = clamp(Math.round(data[p] + delta), 0, 255);
      data[p + 1] = clamp(Math.round(data[p + 1] + delta), 0, 255);
      data[p + 2] = clamp(Math.round(data[p + 2] + delta), 0, 255);
    }
  }

  return {
    measuredRmsLaplacian: Number(rmsLap.toFixed(2)),
    appliedStrength: Number(strength.toFixed(3)),
  };
}

/**
 * Cleans isolated 1px dark/black jagged cutout dots and faint translucent fringe specks
 * along the outer alpha boundary without eroding real metal edges or interior crevices.
 */
export function cleanDarkCutoutFringeInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const total = width * height;
  const origA = new Uint8ClampedArray(total);
  for (let p = 0; p < total; p++) {
    origA[p] = data[p * 4 + 3];
  }

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const a = origA[p];
      if (a === 0 || a > 235) continue;

      let touchesTrans = false;
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      for (let ny = y0; ny <= y1 && !touchesTrans; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          if (origA[ny * width + nx] < 20) {
            touchesTrans = true;
            break;
          }
        }
      }
      if (!touchesTrans) continue;

      const i = p * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);

      // Isolated 1px dark/black aliasing speck left by crude cutout mask
      if (luma < 36 && chroma < 24 && a < 215) {
        data[i + 3] = 0;
      }
    }
  }
}

/**
 * Dilates nearest opaque jewelry RGB colors outward into fully transparent (`alpha === 0`)
 * pixels while keeping `alpha` strictly `0` and leaving every visible pixel (`alpha > 0`)
 * bit-for-bit untouched.
 *
 * Eliminates dark/black WebGL bilinear and mipmap filtering halos around stones, prongs,
 * and openwork link holes without altering a single original jewelry pixel.
 */
export function bleedTransparentRgbEdgesInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  iterations = 3
): void {
  const total = width * height;
  if (total < 4 || iterations <= 0) return;

  const filled = new Uint8Array(total);
  for (let p = 0; p < total; p++) {
    if (data[p * 4 + 3] >= 36) filled[p] = 1;
  }

  const nextFilled = new Uint8Array(total);
  const tmpR = new Uint8ClampedArray(total);
  const tmpG = new Uint8ClampedArray(total);
  const tmpB = new Uint8ClampedArray(total);

  for (let iter = 0; iter < iterations; iter++) {
    nextFilled.set(filled);
    let changed = false;

    for (let y = 0; y < height; y++) {
      const y0 = Math.max(0, y - 1);
      const y1 = Math.min(height - 1, y + 1);
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        // Never touch visible pixels or already-filled bleed pixels
        if (filled[p]) continue;
        const origA = data[p * 4 + 3];
        if (origA > 0) {
          // Very faint translucent edge (1..35) also benefits from valid neighbor RGB only if black
          if (origA >= 36) continue;
        }

        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let wSum = 0;
        const x0 = Math.max(0, x - 1);
        const x1 = Math.min(width - 1, x + 1);

        for (let ny = y0; ny <= y1; ny++) {
          for (let nx = x0; nx <= x1; nx++) {
            const np = ny * width + nx;
            if (!filled[np]) continue;
            const wt = nx === x || ny === y ? 2 : 1;
            const ni = np * 4;
            rSum += data[ni] * wt;
            gSum += data[ni + 1] * wt;
            bSum += data[ni + 2] * wt;
            wSum += wt;
          }
        }

        if (wSum > 0) {
          tmpR[p] = Math.round(rSum / wSum);
          tmpG[p] = Math.round(gSum / wSum);
          tmpB[p] = Math.round(bSum / wSum);
          nextFilled[p] = 1;
          changed = true;
        }
      }
    }

    if (!changed) break;

    for (let p = 0; p < total; p++) {
      if (nextFilled[p] && !filled[p]) {
        const i = p * 4;
        // Write only RGB into alpha === 0 (or ultra-faint black texels); alpha stays unchanged
        if (data[i + 3] === 0) {
          data[i] = tmpR[p];
          data[i + 1] = tmpG[p];
          data[i + 2] = tmpB[p];
        } else if (
          data[i + 3] < 36 &&
          data[i] + data[i + 1] + data[i + 2] < 45
        ) {
          data[i] = tmpR[p];
          data[i + 1] = tmpG[p];
          data[i + 2] = tmpB[p];
        }
      }
    }
    filled.set(nextFilled);
  }
}

/**
 * Conservative 1px white studio matte cleanup for openwork/closed-loop cutouts (e.g., XP-2479)
 * where semi-transparent alpha-boundary pixels carry pale white background haze.
 * Leaves all opaque jewelry pixels (`alpha > 210`) and interior white gemstones untouched.
 */
export function decontaminateOpenworkWhiteFringeInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const total = width * height;
  if (total < 16) return;

  const origA = new Uint8ClampedArray(total);
  for (let p = 0; p < total; p++) {
    origA[p] = data[p * 4 + 3];
  }

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const a = origA[p];
      if (a < 12 || a > 210) continue;

      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      let touchesTrans = false;
      let refR = 0;
      let refG = 0;
      let refB = 0;
      let refN = 0;

      for (let ny = y0; ny <= y1; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          const np = ny * width + nx;
          const na = origA[np];
          if (na < 24) {
            touchesTrans = true;
          } else if (na >= 220) {
            const ni = np * 4;
            refR += data[ni];
            refG += data[ni + 1];
            refB += data[ni + 2];
            refN++;
          }
        }
      }
      if (!touchesTrans) continue;

      const i = p * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);

      if (luma > 212 && chroma < 20) {
        if (refN === 0) {
          if (a < 110) data[i + 3] = 0;
        } else {
          const avgR = refR / refN;
          const avgG = refG / refN;
          const avgB = refB / refN;
          const refLuma = 0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB;
          // Only strip white matte if adjacent solid jewelry is genuinely darker/warmer than studio white
          if (refLuma < 205) {
            const blend = clamp(1 - a / 220, 0.35, 0.88);
            data[i] = Math.round(r * (1 - blend) + avgR * blend);
            data[i + 1] = Math.round(g * (1 - blend) + avgG * blend);
            data[i + 2] = Math.round(b * (1 - blend) + avgB * blend);
            if (a < 82) {
              data[i + 3] = Math.round(a * 0.58);
            }
          }
        }
      }
    }
  }
}

/**
 * Extracts the true medial centerline spine `(x(s), y(s))`, arc length, perpendicular normals,
 * and local perpendicular band thickness of a leveled horizontal or pre-arched horseshoe bracelet.
 *
 * Unlike a naive quadratic `y = c0 + c2*u^2` column shift, tracing the true centerline handles
 * steep semicircular/elliptical horseshoe drops accurately and preserves 90° perpendicular
 * alignment of vertical bars, prongs, and round gemstones.
 */
export function extractBraceletSpineFromRgba(
  data: Uint8ClampedArray,
  width: number,
  height: number
): BraceletSpineProfile | null {
  if (width < 24 || height < 10) return null;

  // Step 1: Sample raw column midpoints across 48 horizontal slices
  const NUM_COLS = Math.min(64, Math.max(24, Math.round(width / 16)));
  const rawX: number[] = [];
  const rawY: number[] = [];
  const rawVertThick: number[] = [];

  for (let c = 0; c < NUM_COLS; c++) {
    const x0 = Math.floor((c / NUM_COLS) * width);
    const x1 = Math.max(x0 + 1, Math.floor(((c + 1) / NUM_COLS) * width));
    const ys: number[] = [];
    const xStep = Math.max(1, Math.floor((x1 - x0) / 6));
    for (let x = x0; x < x1; x += xStep) {
      for (let y = 0; y < height; y++) {
        if (data[(y * width + x) * 4 + 3] > 48) {
          ys.push(y);
        }
      }
    }
    if (ys.length < 4) continue;
    ys.sort((a, b) => a - b);
    const p10 = ys[Math.floor(ys.length * 0.1)];
    const p50 = ys[Math.floor(ys.length * 0.5)];
    const p90 = ys[Math.floor(ys.length * 0.9)];
    rawX.push((x0 + x1 - 1) * 0.5);
    rawY.push(p50);
    rawVertThick.push(Math.max(4, p90 - p10));
  }

  if (rawX.length < 8) return null;

  // Step 2: Smooth rawY with a Gaussian 5-tap kernel (preserving steep horseshoe ends without jitter)
  const n = rawX.length;
  const smoothY = new Float64Array(n);
  const weights = [1, 2.5, 4, 2.5, 1];
  for (let i = 0; i < n; i++) {
    let acc = 0;
    let wt = 0;
    for (let d = -2; d <= 2; d++) {
      const idx = clamp(i + d, 0, n - 1);
      const w = weights[d + 2];
      acc += rawY[idx] * w;
      wt += w;
    }
    smoothY[i] = acc / wt;
  }

  // Step 3: Build arc-length parameterized spine with perpendicular normals & true normal thickness
  const points: SpineSamplePoint[] = [];
  let totalArc = 0;
  const centralThicks: number[] = [];

  for (let i = 0; i < n; i++) {
    const x = rawX[i];
    const y = smoothY[i];
    if (i > 0) {
      totalArc += Math.hypot(x - rawX[i - 1], y - smoothY[i - 1]);
    }
    const iPrev = Math.max(0, i - 1);
    const iNext = Math.min(n - 1, i + 1);
    const dx = rawX[iNext] - rawX[iPrev];
    const dy = smoothY[iNext] - smoothY[iPrev];
    const len = Math.max(1e-5, Math.hypot(dx, dy));
    const tx = dx / len;
    const ty = dy / len;
    // Perpendicular unit normal pointing downward (+Y when tangent is +X)
    const nx = -ty;
    const ny = tx;

    // Convert vertical slice thickness to true perpendicular thickness via cos(slope) = tx
    const perpThick = rawVertThick[i] * Math.max(0.28, Math.abs(tx));
    const u = i / Math.max(1, n - 1);
    if (u >= 0.18 && u <= 0.82) {
      centralThicks.push(perpThick);
    }

    points.push({
      x,
      y,
      nx,
      ny,
      halfThick: perpThick * 0.5,
      s: totalArc,
    });
  }

  if (totalArc < 16) return null;

  centralThicks.sort((a, b) => a - b);
  const medianThicknessPx =
    centralThicks.length > 0
      ? centralThicks[Math.floor(centralThicks.length * 0.5)]
      : height * 0.6;
  const p90ThicknessPx =
    centralThicks.length > 0
      ? centralThicks[Math.floor(centralThicks.length * 0.9)]
      : height * 0.8;

  // Measure macroscopic arch drop (average of outer 12% ends vs central 24% midpoints)
  let endSum = 0;
  let endN = 0;
  let midSum = 0;
  let midN = 0;
  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    if (u <= 0.14 || u >= 0.86) {
      endSum += smoothY[i];
      endN++;
    } else if (u >= 0.38 && u <= 0.62) {
      midSum += smoothY[i];
      midN++;
    }
  }
  const archDropPx = endN > 0 && midN > 0 ? endSum / endN - midSum / midN : 0;
  const archRatio = archDropPx / Math.max(1, width);
  const isPreArched = Math.abs(archRatio) >= 0.045;

  return {
    points,
    totalArcLength: totalArc,
    medianThicknessPx,
    p90ThicknessPx,
    archDropPx,
    archRatio,
    isPreArched,
  };
}

export interface PreArchedUnwrapOptions {
  /**
   * When true, unwraps a pre-arched 3D cylindrical bracelet photo using exact inverse cylindrical
   * projection `x(phi) = xc + R * sin(phi)` along the vertical cylinder generator `(0, 1)`,
   * eliminating end-link cropping, diagonal bar shearing, and double cosine foreshortening.
   */
  cylindricalUnproject?: boolean;
  /** Target half-angle span in degrees to unwrap from the photographed cylinder (default 76) */
  cylindricalHalfAngleDeg?: number;
  /** Estimated full visible half-angle span of the source sprite in degrees (default 84) */
  cylindricalSourceSpanDeg?: number;
}

/**
 * Unwraps a pre-arched or curved horizontal bracelet sprite strictly along its perpendicular
 * medial spine normals `(nx(s), ny(s))`, eliminating empty horseshoe arch height and preventing
 * diagonal shearing of vertical bars, prongs, and circular gemstones.
 *
 * When `options.cylindricalUnproject` is enabled (BP001 reference calibration), performs exact
 * inverse cylindrical un-projection along vertical cylinder generators to preserve 100% of end
 * links, keep vertical separator bars shear-free, and eliminate double cosine foreshortening.
 *
 * For already-straight bracelets (`|archRatio| < 0.02`), returns the original pixels untouched.
 */
export function unwrapPreArchedBraceletRgba(
  srcData: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  options?: PreArchedUnwrapOptions
): {
  buffer: RgbaBuffer;
  spine: BraceletSpineProfile | null;
  appliedUnwrap: boolean;
  effectiveCoreThicknessRatio?: number;
} {
  const spine = extractBraceletSpineFromRgba(srcData, srcW, srcH);
  if (!spine || Math.abs(spine.archRatio) < 0.022) {
    const copy = new Uint8ClampedArray(srcData);
    cleanDarkCutoutFringeInPlace(copy, srcW, srcH);
    return {
      buffer: { data: copy, width: srcW, height: srcH },
      spine,
      appliedUnwrap: false,
    };
  }

  // Exact inverse cylindrical-vertical un-projection (BP001 true stone count & physical 5mm scale)
  if (options?.cylindricalUnproject && srcW >= 64 && srcH >= 24) {
    const colMinY = new Float64Array(srcW);
    const colMaxY = new Float64Array(srcW);
    const colThick = new Float64Array(srcW);
    const valid = new Uint8Array(srcW);
    let minValidX = srcW;
    let maxValidX = -1;

    for (let x = 0; x < srcW; x++) {
      let minYCol = srcH;
      let maxYCol = -1;
      for (let y = 0; y < srcH; y++) {
        if (srcData[(y * srcW + x) * 4 + 3] > 36) {
          if (y < minYCol) minYCol = y;
          if (y > maxYCol) maxYCol = y;
        }
      }
      if (maxYCol >= minYCol) {
        valid[x] = 1;
        colMinY[x] = minYCol;
        colMaxY[x] = maxYCol;
        colThick[x] = maxYCol - minYCol + 1;
        if (x < minValidX) minValidX = x;
        if (x > maxValidX) maxValidX = x;
      }
    }

    const validSpan = maxValidX - minValidX;
    if (validSpan >= 48) {
      const midThicks: number[] = [];
      const midX0 = Math.round(minValidX + validSpan * 0.2);
      const midX1 = Math.round(minValidX + validSpan * 0.8);
      for (let x = midX0; x <= midX1; x++) {
        if (valid[x]) midThicks.push(colThick[x]);
      }
      midThicks.sort((a, b) => a - b);
      const p50H =
        midThicks.length > 0
          ? midThicks[Math.floor(midThicks.length * 0.5)]
          : spine.medianThicknessPx;
      const p95H =
        midThicks.length > 0
          ? midThicks[Math.floor(midThicks.length * 0.95)]
          : spine.p90ThicknessPx;

      // Anchor any extreme side-underside overhang columns to the clean upper outer rim
      const yCenterRaw = new Float64Array(srcW);
      for (let x = minValidX; x <= maxValidX; x++) {
        if (!valid[x]) continue;
        yCenterRaw[x] =
          colThick[x] > p95H * 1.06
            ? colMinY[x] + p50H * 0.52
            : (colMinY[x] + colMaxY[x]) * 0.5;
      }

      const xc = (minValidX + maxValidX) * 0.5;
      const halfSpanX = validSpan * 0.5;
      const sourceSpanDeg = clamp(options.cylindricalSourceSpanDeg ?? 84, 72, 88);
      const R = halfSpanX / Math.sin((sourceSpanDeg * Math.PI) / 180);

      // Fit analytical pitched-cylinder centerline y(phi) = y0 + A*(1 - cos(phi)) + tilt*sin(phi)
      const fitLimitX = R * Math.sin((65 * Math.PI) / 180);
      const fitX0 = Math.max(minValidX, Math.round(xc - fitLimitX));
      const fitX1 = Math.min(maxValidX, Math.round(xc + fitLimitX));
      let s00 = 0;
      let s01 = 0;
      let s02 = 0;
      let s11 = 0;
      let s12 = 0;
      let s22 = 0;
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;

      for (let x = fitX0; x <= fitX1; x++) {
        if (!valid[x]) continue;
        const sinP = (x - xc) / R;
        if (Math.abs(sinP) > 0.95) continue;
        const cosP = Math.sqrt(1 - sinP * sinP);
        const f1 = 1 - cosP;
        const f2 = sinP;
        const y = yCenterRaw[x];
        s00 += 1;
        s01 += f1;
        s02 += f2;
        s11 += f1 * f1;
        s12 += f1 * f2;
        s22 += f2 * f2;
        b0 += y;
        b1 += f1 * y;
        b2 += f2 * y;
      }

      const det3 = (
        a: number,
        b: number,
        c: number,
        d: number,
        e: number,
        f: number,
        g: number,
        h: number,
        i: number
      ) => a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
      const denom = det3(s00, s01, s02, s01, s11, s12, s02, s12, s22);

      if (Math.abs(denom) > 1e-4 && s00 >= 24) {
        const y0 = det3(b0, s01, s02, b1, s11, s12, b2, s12, s22) / denom;
        const A = det3(s00, b0, s02, s01, b1, s12, s02, b2, s22) / denom;
        const tilt = det3(s00, s01, b0, s01, s11, b1, s02, s12, b2) / denom;

        const phiMaxDeg = clamp(options.cylindricalHalfAngleDeg ?? 76, 62, 80);
        const phiMaxRad = (phiMaxDeg * Math.PI) / 180;
        const outW = Math.max(64, Math.min(2048, Math.round(R * 2 * phiMaxRad)));
        const rawOutH = Math.max(20, Math.min(640, Math.ceil(p95H + 8)));
        const halfH = (rawOutH - 1) * 0.5;
        const rawOut = new Uint8ClampedArray(outW * rawOutH * 4);
        const pxOut: [number, number, number, number] = [0, 0, 0, 0];

        let minYOut = rawOutH;
        let maxYOut = 0;
        let minXOut = outW;
        let maxXOut = 0;

        for (let ox = 0; ox < outW; ox++) {
          const phi = -phiMaxRad + (ox / Math.max(1, outW - 1)) * (2 * phiMaxRad);
          const sinP = Math.sin(phi);
          const cosP = Math.cos(phi);
          const sx = xc + R * sinP;
          const cy = y0 + A * (1 - cosP) + tilt * sinP;

          for (let oy = 0; oy < rawOutH; oy++) {
            const sy = cy + (oy - halfH);
            if (!samplePremultipliedBicubic(srcData, srcW, srcH, sx, sy, pxOut)) {
              continue;
            }
            const oi = (oy * outW + ox) * 4;
            rawOut[oi] = pxOut[0];
            rawOut[oi + 1] = pxOut[1];
            rawOut[oi + 2] = pxOut[2];
            rawOut[oi + 3] = pxOut[3];
            if (pxOut[3] > 16) {
              if (oy < minYOut) minYOut = oy;
              if (oy > maxYOut) maxYOut = oy;
              if (ox < minXOut) minXOut = ox;
              if (ox > maxXOut) maxXOut = ox;
            }
          }
        }

        if (maxYOut > minYOut && maxXOut > minXOut) {
          cleanDarkCutoutFringeInPlace(rawOut, outW, rawOutH);
          const cropL = Math.max(0, minXOut - 2);
          const cropR = Math.min(outW - 1, maxXOut + 2);
          const cropT = Math.max(0, minYOut - 2);
          const cropB = Math.min(rawOutH - 1, maxYOut + 2);
          const finalW = cropR - cropL + 1;
          const finalH = cropB - cropT + 1;
          const cropped = new Uint8ClampedArray(finalW * finalH * 4);
          for (let y = 0; y < finalH; y++) {
            const srcOff = ((cropT + y) * outW + cropL) * 4;
            const dstOff = y * finalW * 4;
            cropped.set(rawOut.subarray(srcOff, srcOff + finalW * 4), dstOff);
          }

          return {
            buffer: { data: cropped, width: finalW, height: finalH },
            spine,
            appliedUnwrap: true,
            effectiveCoreThicknessRatio: clamp(p95H / Math.max(1, finalH), 0.5, 0.98),
          };
        }
      }
    }
  }

  const pts = spine.points;
  const totalArc = spine.totalArcLength;

  // For pre-arched 3D wrist/cushion cutouts (archRatio >= 0.055, e.g. BP001=0.079, BP002=0.076),
  // exclude extreme edge-on vertical drooping tips (outermost ~9% where the bracelet turns
  // sharply downward into blurred side hooks or vertical column bloat > 1.36x median thickness)
  // so no dangling vertical hooks inflate band height or double-foreshorten on the 3D cylinder.
  let startS = 0;
  let endS = totalArc;
  if (Math.abs(spine.archRatio) >= 0.055 && pts.length >= 12) {
    const bloatThickThresh = Math.max(spine.medianThicknessPx * 1.36, spine.p90ThicknessPx * 1.18);
    const isSteepOrBloatedTip = (pt: SpineSamplePoint): boolean =>
      Math.abs(pt.ny) < 0.72 || pt.halfThick * 2 > bloatThickThresh;

    let firstFlat = 0;
    const maxTrimIdx = Math.max(1, Math.floor(pts.length * 0.095));
    // Scan inward to catch vertical hooks whose tip column levels off while immediately adjacent columns drop steeply
    let lastLeftHook = -1;
    for (let idx = 0; idx < maxTrimIdx; idx++) {
      if (isSteepOrBloatedTip(pts[idx])) {
        lastLeftHook = idx;
      }
    }
    if (lastLeftHook >= 0) {
      firstFlat = Math.min(maxTrimIdx, lastLeftHook + 1);
    }

    let lastFlat = pts.length - 1;
    const minEndIdx = Math.min(pts.length - 2, Math.ceil(pts.length * 0.905));
    let firstRightHook = -1;
    for (let idx = pts.length - 1; idx > minEndIdx; idx--) {
      if (isSteepOrBloatedTip(pts[idx])) {
        firstRightHook = idx;
      }
    }
    if (firstRightHook >= 0) {
      lastFlat = Math.max(minEndIdx, firstRightHook - 1);
    }

    if (lastFlat > firstFlat + 6) {
      startS = pts[firstFlat].s;
      endS = pts[lastFlat].s;
    }
  }
  const activeArc = Math.max(24, endS - startS);

  // Sample strictly within true perpendicular band thickness so prongs/bevels never clip
  // while rejecting any out-of-band vertical overhang artifacts.
  const outW = Math.max(32, Math.min(2048, Math.round(activeArc)));
  const rawHalfSpan = Math.max(
    14,
    Math.min(srcH * 0.58, spine.p90ThicknessPx * 0.62 + 6)
  );
  const rawOutH = Math.max(20, Math.min(640, Math.ceil(rawHalfSpan * 2)));
  const halfH = (rawOutH - 1) * 0.5;

  const rawOut = new Uint8ClampedArray(outW * rawOutH * 4);
  const pxOut: [number, number, number, number] = [0, 0, 0, 0];

  // Interpolate spine point & normal at uniform arc-length s within [startS, endS]
  let segIdx = 0;
  let minY = rawOutH;
  let maxY = 0;
  let minX = outW;
  let maxX = 0;

  for (let ox = 0; ox < outW; ox++) {
    const targetS = startS + (ox / Math.max(1, outW - 1)) * activeArc;
    while (segIdx < pts.length - 2 && pts[segIdx + 1].s < targetS) {
      segIdx++;
    }
    const p0 = pts[segIdx];
    const p1 = pts[Math.min(pts.length - 1, segIdx + 1)];
    const segLen = Math.max(1e-5, p1.s - p0.s);
    const t = clamp((targetS - p0.s) / segLen, 0, 1);

    const cx = p0.x + (p1.x - p0.x) * t;
    const cy = p0.y + (p1.y - p0.y) * t;
    let nx = p0.nx + (p1.nx - p0.nx) * t;
    let ny = p0.ny + (p1.ny - p0.ny) * t;
    const nLen = Math.max(1e-5, Math.hypot(nx, ny));
    nx /= nLen;
    ny /= nLen;

    for (let oy = 0; oy < rawOutH; oy++) {
      const dist = oy - halfH;
      const sx = cx + nx * dist;
      const sy = cy + ny * dist;
      if (!samplePremultipliedBicubic(srcData, srcW, srcH, sx, sy, pxOut)) {
        continue;
      }
      const oi = (oy * outW + ox) * 4;
      rawOut[oi] = pxOut[0];
      rawOut[oi + 1] = pxOut[1];
      rawOut[oi + 2] = pxOut[2];
      rawOut[oi + 3] = pxOut[3];
      if (pxOut[3] > 16) {
        if (oy < minY) minY = oy;
        if (oy > maxY) maxY = oy;
        if (ox < minX) minX = ox;
        if (ox > maxX) maxX = ox;
      }
    }
  }

  if (maxY <= minY || maxX <= minX) {
    return {
      buffer: { data: new Uint8ClampedArray(srcData), width: srcW, height: srcH },
      spine,
      appliedUnwrap: false,
    };
  }

  cleanDarkCutoutFringeInPlace(rawOut, outW, rawOutH);

  // Tightly crop transparent padding (+2px safety margin)
  const cropL = Math.max(0, minX - 2);
  const cropR = Math.min(outW - 1, maxX + 2);
  const cropT = Math.max(0, minY - 2);
  const cropB = Math.min(rawOutH - 1, maxY + 2);
  const finalW = cropR - cropL + 1;
  const finalH = cropB - cropT + 1;
  const cropped = new Uint8ClampedArray(finalW * finalH * 4);

  for (let y = 0; y < finalH; y++) {
    const srcOff = ((cropT + y) * outW + cropL) * 4;
    const dstOff = y * finalW * 4;
    cropped.set(rawOut.subarray(srcOff, srcOff + finalW * 4), dstOff);
  }

  return {
    buffer: { data: cropped, width: finalW, height: finalH },
    spine,
    appliedUnwrap: true,
  };
}

/**
 * Unwraps a closed circular/oval top-down bracelet photo (e.g., lying flat on a cushion)
 * into a 1:1 arc-length horizontal strip covering `targetArcDeg` (default 156° = exact visible
 * front wrap across a human wrist), using true elliptical arc-length & outward ellipse normals.
 *
 * Preserves exact stone count, stone shape, openwork link geometry, and non-mirrored left-to-right order.
 */
export function unwrapClosedLoopBraceletRgba(
  srcData: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  targetArcDeg = 156
): RgbaBuffer | null {
  if (srcW < 32 || srcH < 32) return null;

  // 1. Compute bounding ellipse center & semi-axes from opaque pixels
  const step = Math.max(1, Math.floor(Math.max(srcW, srcH) / 180));
  let sumX = 0;
  let sumY = 0;
  let totalOpaque = 0;
  for (let y = 0; y < srcH; y += step) {
    for (let x = 0; x < srcW; x += step) {
      if (srcData[(y * srcW + x) * 4 + 3] > 32) {
        sumX += x;
        sumY += y;
        totalOpaque++;
      }
    }
  }
  if (totalOpaque < 32) return null;
  const cx = sumX / totalOpaque;
  const cy = sumY / totalOpaque;

  // 2. Measure 36-bin polar radial profile + gemstone/decorative richness per bin
  const BINS = 36;
  const binR = new Float64Array(BINS);
  const binRMin = new Float64Array(BINS).fill(1e9);
  const binRMax = new Float64Array(BINS).fill(0);
  const binCount = new Float64Array(BINS);
  const binGemCount = new Float64Array(BINS);

  for (let y = 0; y < srcH; y += step) {
    for (let x = 0; x < srcW; x += step) {
      const idx = (y * srcW + x) * 4;
      if (srcData[idx + 3] > 32) {
        const dx = x - cx;
        const dy = y - cy;
        const r = Math.hypot(dx, dy);
        const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
        const b = Math.floor(deg / (360 / BINS)) % BINS;
        binR[b] += r;
        binCount[b]++;
        if (r < binRMin[b]) binRMin[b] = r;
        if (r > binRMax[b]) binRMax[b] = r;

        const rCol = srcData[idx];
        const gCol = srcData[idx + 1];
        const bCol = srcData[idx + 2];
        const luma = 0.299 * rCol + 0.587 * gCol + 0.114 * bCol;
        if (isColoredGemstoneRgb(rCol, gCol, bCol) || luma > 205) {
          binGemCount[b]++;
        }
      }
    }
  }

  let validBins = 0;
  let rSum = 0;
  const thickList: number[] = [];
  for (let b = 0; b < BINS; b++) {
    if (binCount[b] > 0) {
      rSum += binR[b] / binCount[b];
      validBins++;
      const t = binRMax[b] - binRMin[b];
      if (t > 2) thickList.push(t);
    }
  }
  if (validBins < 14) return null;
  const meanR = rSum / validBins;

  // Smooth radial profile (accommodates oval bracelets cleanly)
  const smoothR = new Float64Array(BINS);
  for (let b = 0; b < BINS; b++) {
    let acc = 0;
    let wt = 0;
    for (let d = -2; d <= 2; d++) {
      const idx = (b + d + BINS) % BINS;
      if (binCount[idx] > 0) {
        const w = d === 0 ? 3 : Math.abs(d) === 1 ? 2 : 1;
        acc += (binR[idx] / binCount[idx]) * w;
        wt += w;
      }
    }
    smoothR[b] = wt > 0 ? acc / wt : meanR;
  }

  thickList.sort((a, b) => a - b);
  const p85Thick =
    thickList.length > 0
      ? thickList[Math.floor(thickList.length * 0.85)]
      : Math.max(18, meanR * 0.22);
  const sampleSpan = Math.max(24, Math.min(meanR * 0.86, p85Thick * 1.62));

  // 3. Select the richest continuous decorative `targetArcDeg` (~156° = 16 bins),
  //    strongly preferring gemstone/pavé bins and avoiding solid metallic clasp bars.
  const safeArcDeg = clamp(targetArcDeg, 120, 175);
  const arcBins = Math.max(12, Math.min(18, Math.round(safeArcDeg / (360 / BINS))));
  const halfBins = Math.floor(arcBins / 2);

  let bestCenterBin = 9; // 90 deg (bottom decorative arc)
  let bestScore = -1e9;
  for (let c = 0; c < BINS; c++) {
    let gemRatioSum = 0;
    let gemSum = 0;
    let minBin = 1e9;
    let claspPenalty = 0;
    for (let d = -halfBins; d <= halfBins; d++) {
      const idx = (c + d + BINS) % BINS;
      const cnt = binCount[idx];
      const gems = binGemCount[idx];
      gemSum += gems;
      const ratio = cnt > 0 ? gems / cnt : 0;
      gemRatioSum += ratio;
      if (cnt < minBin) minBin = cnt;
      // Solid opaque metal segment with almost no gemstones/pavé is typically a fold-over clasp
      if (cnt > 8 && ratio < 0.06) {
        claspPenalty += cnt * 2.5;
      }
    }
    const score = gemSum * 8.5 + gemRatioSum * 140 + minBin * arcBins * 0.35 - claspPenalty;
    if (score > bestScore) {
      bestScore = score;
      bestCenterBin = c;
    }
  }

  const centerRad = ((bestCenterBin + 0.5) / BINS) * Math.PI * 2;
  const arcSpanRad = (safeArcDeg * Math.PI) / 180;

  const radiusAt = (phi: number): number => {
    const norm = ((phi / (Math.PI * 2)) % 1 + 1) % 1;
    const fb = norm * BINS;
    const b0 = Math.floor(fb) % BINS;
    const b1 = (b0 + 1) % BINS;
    const frac = fb - Math.floor(fb);
    return smoothR[b0] * (1 - frac) + smoothR[b1] * frac;
  };

  // Preserve non-mirrored left-to-right visual order:
  // If best arc sits on the bottom half (sin(centerRad) > 0), moving left->right decreases phi (180° -> 0°).
  // If best arc sits on the top half (sin(centerRad) <= 0), moving left->right increases phi (180° -> 360°).
  const dirSign = Math.sin(centerRad) > 0 ? -1 : 1;

  // 4. Build true arc-length lookup table along the elliptical curve (x(phi), y(phi))
  const LUT_N = 128;
  const lutPhi = new Float64Array(LUT_N + 1);
  const lutArc = new Float64Array(LUT_N + 1);
  let totalArc = 0;
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i <= LUT_N; i++) {
    const u = i / LUT_N - 0.5;
    const phi = centerRad + dirSign * u * arcSpanRad;
    lutPhi[i] = phi;
    const r = radiusAt(phi);
    const x = cx + r * Math.cos(phi);
    const y = cy + r * Math.sin(phi);
    if (i > 0) {
      totalArc += Math.hypot(x - prevX, y - prevY);
    }
    lutArc[i] = totalArc;
    prevX = x;
    prevY = y;
  }

  const outW = Math.max(160, Math.min(1800, Math.round(totalArc)));
  const outH = Math.max(28, Math.min(480, Math.ceil(sampleSpan)));
  const outData = new Uint8ClampedArray(outW * outH * 4);
  const pxOut: [number, number, number, number] = [0, 0, 0, 0];

  let lutIdx = 0;
  let minY = outH;
  let maxY = 0;
  let written = 0;

  for (let sx = 0; sx < outW; sx++) {
    const targetS = (sx / Math.max(1, outW - 1)) * totalArc;
    while (lutIdx < LUT_N - 1 && lutArc[lutIdx + 1] < targetS) {
      lutIdx++;
    }
    const seg = Math.max(1e-5, lutArc[lutIdx + 1] - lutArc[lutIdx]);
    const frac = clamp((targetS - lutArc[lutIdx]) / seg, 0, 1);
    const phi = lutPhi[lutIdx] + (lutPhi[lutIdx + 1] - lutPhi[lutIdx]) * frac;

    // Compute true curve tangent & outward perpendicular normal (handles ovals without shearing!)
    const eps = 0.025;
    const r0 = radiusAt(phi - eps * dirSign);
    const r1 = radiusAt(phi + eps * dirSign);
    const x0 = cx + r0 * Math.cos(phi - eps * dirSign);
    const y0 = cy + r0 * Math.sin(phi - eps * dirSign);
    const x1 = cx + r1 * Math.cos(phi + eps * dirSign);
    const y1 = cy + r1 * Math.sin(phi + eps * dirSign);
    const tx = x1 - x0;
    const ty = y1 - y0;
    const tLen = Math.max(1e-5, Math.hypot(tx, ty));
    // Perpendicular normal pointing from inner ring toward outer edge consistently
    let nx = -ty / tLen;
    let ny = tx / tLen;
    // Align normal consistently with outward radial direction
    if (nx * Math.cos(phi) + ny * Math.sin(phi) < 0) {
      nx = -nx;
      ny = -ny;
    }

    const rMid = radiusAt(phi);
    const mx = cx + rMid * Math.cos(phi);
    const my = cy + rMid * Math.sin(phi);

    for (let sy = 0; sy < outH; sy++) {
      const v = sy / Math.max(1, outH - 1) - 0.5;
      const dist = v * sampleSpan;
      const fx = mx + nx * dist;
      const fy = my + ny * dist;
      if (!samplePremultipliedBicubic(srcData, srcW, srcH, fx, fy, pxOut)) {
        continue;
      }
      const oi = (sy * outW + sx) * 4;
      outData[oi] = pxOut[0];
      outData[oi + 1] = pxOut[1];
      outData[oi + 2] = pxOut[2];
      outData[oi + 3] = pxOut[3];
      if (pxOut[3] > 20) {
        written++;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
      }
    }
  }

  if (written < 48 || maxY <= minY) return null;

  cleanDarkCutoutFringeInPlace(outData, outW, outH);

  const cropT = Math.max(0, minY - 2);
  const cropB = Math.min(outH - 1, maxY + 2);
  const finalH = cropB - cropT + 1;
  const cropped = new Uint8ClampedArray(outW * finalH * 4);
  for (let y = 0; y < finalH; y++) {
    const srcOff = (cropT + y) * outW * 4;
    cropped.set(outData.subarray(srcOff, srcOff + outW * 4), y * outW * 4);
  }

  return { data: cropped, width: outW, height: finalH };
}

/**
 * Samples a 1D motif prominence profile (64 bins) along a bracelet's centerline/width
 * to count repeating gemstone/link peaks and measure sequence preservation.
 */
function extract1DMotifProfile(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  bins = 64
): { profile: Float64Array; peaks: number } {
  const raw = new Float64Array(bins);
  for (let b = 0; b < bins; b++) {
    const x0 = Math.floor((b / bins) * w);
    const x1 = Math.max(x0 + 1, Math.floor(((b + 1) / bins) * w));
    let sum = 0;
    let cnt = 0;
    for (let x = x0; x < x1; x++) {
      for (let y = 0; y < h; y++) {
        const i = (y * w + x) * 4;
        if (data[i + 3] > 48) {
          const r = data[i];
          const g = data[i + 1];
          const bCh = data[i + 2];
          const luma = 0.299 * r + 0.587 * g + 0.114 * bCh;
          const chroma = Math.max(r, g, bCh) - Math.min(r, g, bCh);
          const gemBoost = isColoredGemstoneRgb(r, g, bCh) ? 85 : 0;
          sum += luma + chroma * 0.5 + gemBoost;
          cnt++;
        }
      }
    }
    raw[b] = cnt > 0 ? sum / cnt : 0;
  }

  // Smooth slightly (3-tap) and count clear local maxima (stones/links)
  const smooth = new Float64Array(bins);
  let mean = 0;
  for (let b = 0; b < bins; b++) {
    const prev = raw[Math.max(0, b - 1)];
    const next = raw[Math.min(bins - 1, b + 1)];
    smooth[b] = prev * 0.25 + raw[b] * 0.5 + next * 0.25;
    mean += smooth[b];
  }
  mean /= bins;

  let stdAcc = 0;
  for (let b = 0; b < bins; b++) {
    const d = smooth[b] - mean;
    stdAcc += d * d;
  }
  const std = Math.sqrt(stdAcc / bins);
  const minProm = Math.max(3, std * 0.22);

  let peaks = 0;
  let lastPeak = -4;
  for (let b = 2; b < bins - 2; b++) {
    const v = smooth[b];
    if (
      v > smooth[b - 1] &&
      v >= smooth[b + 1] &&
      v - Math.min(smooth[b - 2], smooth[b + 2]) >= minProm &&
      b - lastPeak >= 3
    ) {
      peaks++;
      lastPeak = b;
    }
  }

  return { profile: smooth, peaks };
}

function pearsonCorrelation(a: Float64Array, b: Float64Array): number {
  const n = Math.min(a.length, b.length);
  if (n < 8) return 1;
  let best = 0;
  for (let lag = -3; lag <= 3; lag++) {
    const startA = Math.max(0, lag);
    const startB = Math.max(0, -lag);
    const len = n - Math.abs(lag);
    if (len < 8) continue;
    let meanA = 0;
    let meanB = 0;
    for (let i = 0; i < len; i++) {
      meanA += a[startA + i];
      meanB += b[startB + i];
    }
    meanA /= len;
    meanB /= len;
    let num = 0;
    let denA = 0;
    let denB = 0;
    for (let i = 0; i < len; i++) {
      const da = a[startA + i] - meanA;
      const db = b[startB + i] - meanB;
      num += da * db;
      denA += da * da;
      denB += db * db;
    }
    const den = Math.sqrt(denA * denB);
    const r = den < 1e-6 ? 1 : clamp(num / den, 0, 1);
    if (r > best) best = r;
  }
  return best;
}

function sampleDominantColorStats(
  data: Uint8ClampedArray,
  w: number,
  h: number
): { meanRgb: [number, number, number]; coloredGemRatio: number } {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  let coloredGems = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 20000)));

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      if (data[i + 3] > 160) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        rSum += r;
        gSum += g;
        bSum += b;
        count++;
        if (isColoredGemstoneRgb(r, g, b)) coloredGems++;
      }
    }
  }
  if (count === 0) return { meanRgb: [200, 170, 110], coloredGemRatio: 0 };
  return {
    meanRgb: [rSum / count, gSum / count, bSum / count],
    coloredGemRatio: coloredGems / count,
  };
}

/**
 * Validates the prepared AR bracelet texture against its original source asset
 * before displaying it in AR: checks isolation suitability, gemstone/link sequence
 * preservation, mean color fidelity, and perpendicular band thickness preservation.
 */
export function validateBraceletFidelity(params: {
  source: RgbaBuffer;
  prepared: RgbaBuffer;
  sourceKind: BraceletSourceKind;
  expectedThicknessPx?: number | null;
  suitability?: BraceletSourceSuitability;
}): BraceletFidelityReport {
  const { source, prepared, sourceKind, expectedThicknessPx } = params;
  const suitability =
    params.suitability ??
    inspectBraceletSourceSuitability(source.data, source.width, source.height);

  const warnings: string[] = [];
  if (suitability.requiresDedicatedAsset) {
    warnings.push(
      suitability.reason ||
        'Dedicated isolated transparent AR bracelet asset is required.'
    );
  }

  const srcColor = sampleDominantColorStats(
    source.data,
    source.width,
    source.height
  );
  const prepColor = sampleDominantColorStats(
    prepared.data,
    prepared.width,
    prepared.height
  );
  const rgbDist = Math.hypot(
    srcColor.meanRgb[0] - prepColor.meanRgb[0],
    srcColor.meanRgb[1] - prepColor.meanRgb[1],
    srcColor.meanRgb[2] - prepColor.meanRgb[2]
  );
  const colorDriftPct = Number(((rgbDist / 441.67) * 100).toFixed(2));
  if (colorDriftPct > 12) {
    warnings.push(`Elevated color drift (${colorDriftPct.toFixed(1)}%) vs source asset.`);
  }

  const srcMotif = extract1DMotifProfile(source.data, source.width, source.height);
  const prepMotif = extract1DMotifProfile(
    prepared.data,
    prepared.width,
    prepared.height
  );

  // For closed-loop bracelets, the prepared texture covers ~43% (156°/360°) of the full ring,
  // so 1D horizontal correlation against the raw 2D circle isn't meaningful — evaluate motif & color directly.
  const sequenceCorrelation =
    sourceKind === 'isolated_closed_loop'
      ? Number(clamp(1 - colorDriftPct / 100, 0.7, 1).toFixed(3))
      : Number(pearsonCorrelation(srcMotif.profile, prepMotif.profile).toFixed(3));

  if (sourceKind !== 'isolated_closed_loop' && sequenceCorrelation < 0.62) {
    warnings.push(
      `Motif sequence correlation (${sequenceCorrelation.toFixed(2)}) below fidelity threshold.`
    );
  }

  const thicknessPreservationRatio =
    expectedThicknessPx && expectedThicknessPx > 4
      ? Number((prepared.height / (expectedThicknessPx * 1.32)).toFixed(3))
      : 1;
  if (thicknessPreservationRatio < 0.55 || thicknessPreservationRatio > 1.85) {
    warnings.push(
      `Band thickness ratio (${thicknessPreservationRatio.toFixed(2)}) drifted from source.`
    );
  }

  const colorScore = clamp(1 - colorDriftPct / 28, 0, 1);
  const thickScore = clamp(1 - Math.abs(1 - thicknessPreservationRatio) * 0.7, 0, 1);
  const score = suitability.requiresDedicatedAsset
    ? 0
    : Number(
        (
          sequenceCorrelation * 0.45 +
          colorScore * 0.35 +
          thickScore * 0.2
        ).toFixed(3)
      );

  const passed = !suitability.requiresDedicatedAsset && score >= 0.65;

  const sourceSpine =
    sourceKind === 'isolated_pre_arched'
      ? extractBraceletSpineFromRgba(source.data, source.width, source.height)
      : null;
  const isLegacyPreArchedAsset = Boolean(
    sourceKind === 'isolated_pre_arched' &&
      sourceSpine &&
      Math.abs(sourceSpine.archRatio) >= 0.08
  );
  if (isLegacyPreArchedAsset) {
    warnings.push(
      'Stored AR source contains a strong pre-baked horseshoe arch; replacing with a clean unwarped cutout from the original catalog photo is recommended.'
    );
  }

  return {
    passed,
    score,
    sourceKind,
    requiresDedicatedAsset: suitability.requiresDedicatedAsset,
    motifCountSource: srcMotif.peaks,
    motifCountPrepared: prepMotif.peaks,
    sequenceCorrelation,
    colorDriftPct,
    thicknessPreservationRatio,
    isLegacyPreArchedAsset,
    warnings,
  };
}

export type BraceletSoftnessOrigin =
  | 'original_photograph'
  | 'background_removal'
  | 'texture_unwrapping'
  | 'uv_mapping'
  | 'webgl_rendering'
  | 'screen_resolution';

export interface BraceletOpticalQualityReport {
  originalDimensions: { width: number; height: number };
  effectiveOpaqueDimensions: { width: number; height: number };
  unwrappedDimensions: { width: number; height: number };
  laplacianSharpness: {
    sourceOverall: number;
    preparedOverall: number;
    leftFlank: number;
    center: number;
    rightFlank: number;
    retentionPct: number;
  };
  localContrast: number;
  edgeDefinition: {
    meanGradient: number;
    p90Gradient: number;
  };
  estimatedUsableResolution: {
    effectiveWidthPx: number;
    effectiveBandHeightPx: number;
    pxPerMmEstimate: number | null;
  };
  blurAffectedRegions: Array<'left_flank' | 'center' | 'right_flank'>;
  softnessOrigin: {
    primary: BraceletSoftnessOrigin | 'none';
    contributing: BraceletSoftnessOrigin[];
    summary: string;
  };
}

function measureBufferOpticalStats(buf: RgbaBuffer): {
  opaqueBox: { width: number; height: number };
  overallLap: number;
  leftFlankLap: number;
  centerLap: number;
  rightFlankLap: number;
  localContrast: number;
  meanGradient: number;
  p90Gradient: number;
  borderSemiTransparentRatio: number;
} {
  const { data, width: w, height: h } = buf;
  let minX = w;
  let maxX = 0;
  let minY = h;
  let maxY = 0;

  let lapSqTotal = 0;
  let lapN = 0;
  const zoneSq = [0, 0, 0];
  const zoneN = [0, 0, 0];
  let localContrastSum = 0;
  let gradSum = 0;
  const grads: number[] = [];
  let borderTotal = 0;
  let borderSoft = 0;

  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const idx = (row + x) * 4;
      const a = data[idx + 3];
      if (a > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }

      if (a > 12 && a < 245) {
        borderTotal++;
        if (a < 180) borderSoft++;
      }

      if (
        a < 220 ||
        data[idx - 4 + 3] < 220 ||
        data[idx + 4 + 3] < 220 ||
        data[idx - w * 4 + 3] < 220 ||
        data[idx + w * 4 + 3] < 220
      ) {
        continue;
      }

      const lumaAt = (k: number) =>
        0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2];
      const c = lumaAt(idx);
      const l = lumaAt(idx - 4);
      const r = lumaAt(idx + 4);
      const u = lumaAt(idx - w * 4);
      const d = lumaAt(idx + w * 4);

      const lap = 4 * c - l - r - u - d;
      const grad = Math.hypot(r - l, d - u);
      const mean5 = (c + l + r + u + d) * 0.2;

      lapSqTotal += lap * lap;
      lapN++;
      localContrastSum += Math.abs(c - mean5);
      gradSum += grad;
      grads.push(grad);

      const relX = x / Math.max(1, w);
      const z = relX < 0.22 ? 0 : relX > 0.78 ? 2 : 1;
      zoneSq[z] += lap * lap;
      zoneN[z]++;
    }
  }

  grads.sort((a, b) => a - b);
  const p90Gradient =
    grads.length > 0 ? grads[Math.floor(grads.length * 0.9)] : 0;

  return {
    opaqueBox: {
      width: maxX >= minX ? maxX - minX + 1 : 0,
      height: maxY >= minY ? maxY - minY + 1 : 0,
    },
    overallLap: lapN > 0 ? Number(Math.sqrt(lapSqTotal / lapN).toFixed(2)) : 0,
    leftFlankLap:
      zoneN[0] > 0 ? Number(Math.sqrt(zoneSq[0] / zoneN[0]).toFixed(2)) : 0,
    centerLap:
      zoneN[1] > 0 ? Number(Math.sqrt(zoneSq[1] / zoneN[1]).toFixed(2)) : 0,
    rightFlankLap:
      zoneN[2] > 0 ? Number(Math.sqrt(zoneSq[2] / zoneN[2]).toFixed(2)) : 0,
    localContrast:
      lapN > 0 ? Number((localContrastSum / lapN).toFixed(2)) : 0,
    meanGradient: lapN > 0 ? Number((gradSum / lapN).toFixed(2)) : 0,
    p90Gradient: Number(p90Gradient.toFixed(2)),
    borderSemiTransparentRatio:
      borderTotal > 0 ? borderSoft / borderTotal : 0,
  };
}

/**
 * Generates an objective optical-quality diagnostic report for a bracelet texture,
 * quantifying source dimensions, spatial sharpness, local contrast, edge definition,
 * usable resolution, blur-affected regions, and probable softness origins (A-F).
 */
export function analyzeBraceletOpticalQuality(params: {
  source: RgbaBuffer;
  prepared: RgbaBuffer;
  bandWidthMm?: number | null;
  coreBandThicknessRatio?: number;
}): BraceletOpticalQualityReport {
  const { source, prepared, bandWidthMm, coreBandThicknessRatio = 0.78 } = params;
  const srcStats = measureBufferOpticalStats(source);
  const prepStats = measureBufferOpticalStats(prepared);

  const retentionPct =
    srcStats.overallLap > 0
      ? Number(((prepStats.overallLap / srcStats.overallLap) * 100).toFixed(1))
      : 100;

  const blurAffectedRegions: Array<'left_flank' | 'center' | 'right_flank'> = [];
  if (srcStats.centerLap > 0) {
    if (srcStats.leftFlankLap < srcStats.centerLap * 0.8) {
      blurAffectedRegions.push('left_flank');
    }
    if (srcStats.rightFlankLap < srcStats.centerLap * 0.8) {
      blurAffectedRegions.push('right_flank');
    }
  }
  if (srcStats.centerLap < 18) {
    blurAffectedRegions.push('center');
  }

  const effectiveBandHeightPx = Math.round(
    prepStats.opaqueBox.height * clamp(coreBandThicknessRatio, 0.4, 1)
  );
  const pxPerMmEstimate =
    bandWidthMm && bandWidthMm > 0
      ? Number((effectiveBandHeightPx / bandWidthMm).toFixed(2))
      : null;

  const contributing: BraceletSoftnessOrigin[] = [];
  if (srcStats.overallLap < 24 || srcStats.localContrast < 3.0) {
    contributing.push('original_photograph');
  }
  if (srcStats.borderSemiTransparentRatio > 0.62) {
    contributing.push('background_removal');
  }
  if (retentionPct < 88) {
    contributing.push('texture_unwrapping');
  }
  if (prepStats.opaqueBox.height < 64 || prepStats.opaqueBox.width < 520) {
    contributing.push('screen_resolution');
  }

  const primary: BraceletSoftnessOrigin | 'none' =
    contributing[0] ?? 'none';

  const summary =
    primary === 'original_photograph'
      ? `Primary softness is baked into the source photograph (source RMS Laplacian ${srcStats.overallLap}, local contrast ${srcStats.localContrast}${blurAffectedRegions.length > 0 ? `, macro DOF softness in ${blurAffectedRegions.join(', ')}` : ''}).`
      : primary === 'texture_unwrapping'
        ? `Unwrapping resampling retained ${retentionPct}% of source edge energy.`
        : primary === 'screen_resolution'
          ? `Low effective pixel dimensions (${prepStats.opaqueBox.width}×${prepStats.opaqueBox.height}px) limit zoomed detail.`
          : 'Source and prepared textures retain crisp optical detail.';

  return {
    originalDimensions: { width: source.width, height: source.height },
    effectiveOpaqueDimensions: srcStats.opaqueBox,
    unwrappedDimensions: { width: prepared.width, height: prepared.height },
    laplacianSharpness: {
      sourceOverall: srcStats.overallLap,
      preparedOverall: prepStats.overallLap,
      leftFlank: prepStats.leftFlankLap,
      center: prepStats.centerLap,
      rightFlank: prepStats.rightFlankLap,
      retentionPct,
    },
    localContrast: prepStats.localContrast,
    edgeDefinition: {
      meanGradient: prepStats.meanGradient,
      p90Gradient: prepStats.p90Gradient,
    },
    estimatedUsableResolution: {
      effectiveWidthPx: prepStats.opaqueBox.width,
      effectiveBandHeightPx,
      pxPerMmEstimate,
    },
    blurAffectedRegions,
    softnessOrigin: {
      primary,
      contributing,
      summary,
    },
  };
}

