/**
 * Wrist Silhouette Segmentation & Temporal Tracking Stabilizer (Bracelet 2.0).
 *
 * 1. `extractWristSilhouetteFromImage`: Measures actual skin-edge-to-skin-edge wrist width,
 *    forearm taper slope, center alignment bias, and generates a local wrist-aligned
 *    foreground occlusion mask directly from the built-in hand model or user-uploaded photo.
 *    Uses adaptive color-distance modeling anchored on the hand's actual sampled skin pixels,
 *    so it generalizes across all skin tones and studio/home lighting conditions without paid APIs.
 *
 * 2. `WristTemporalStabilizer`: Velocity-adaptive One-Euro-style low-pass filter with
 *    outlier jump rejection and graceful lost-landmark coasting/interpolation.
 */

export interface WristCoordinateFrame {
  /** Wrist center in stage percentages (0..100) */
  centerXPct: number;
  centerYPct: number;
  /** In-plane forearm roll angle in degrees */
  forearmRollDeg: number;
  /** Signed 3D axial yaw around forearm axis in degrees */
  wristYawDeg: number;
  /** Signed 3D pitch tilt toward/away from camera in degrees */
  wristPitchDeg: number;
  /** Measured or anatomical wrist width on stage in CSS pixels */
  wristWidthPx: number;
  /** Elliptical wrist depth-to-width ratio */
  depthRatio: number;
  /** Upper/lower forearm taper ratios relative to wrist center */
  topWidthRatio: number;
  bottomWidthRatio: number;
  /** Tracking landmark confidence (0..1) */
  confidence: number;
}

export interface WristSilhouetteProfile {
  /** Measured actual skin-edge-to-skin-edge wrist width in stage pixels */
  measuredWristWidthPx: number;
  /** Horizontal center correction along the wrist cross-axis in stage pixels */
  centerShiftAlongCrossPx: number;
  /** Forearm taper slope: (bottomWidth - topWidth) / (2 * bandHalfSpan) */
  taperSlope: number;
  /** Top-of-band relative half-width vs center (0.78..1.24) */
  topWidthRatio: number;
  /** Bottom-of-band relative half-width vs center (0.78..1.24) */
  bottomWidthRatio: number;
  /** Confidence in skin-vs-background boundary separation (0..1) */
  confidence: number;
  /** Local wrist-aligned alpha mask canvas (white = wrist/skin foreground, transparent = background) */
  maskCanvas: HTMLCanvasElement | null;
  /** Width of maskCanvas coverage in stage pixels at extraction time */
  patchStageW: number;
  /** Height of maskCanvas coverage in stage pixels at extraction time */
  patchStageH: number;
  /** Stage width/height at extraction time so values rescale cleanly on resize */
  stageW: number;
  stageH: number;
}

export interface ExtractWristSilhouetteParams {
  /** Source hand image (built-in studio model or user-uploaded photo) */
  image: HTMLImageElement | HTMLCanvasElement;
  /** Rendered stage dimensions in CSS pixels */
  stageW: number;
  stageH: number;
  /** CSS object-fit cover alignment fractions (default 0.5, 0.5) */
  objectPosX?: number;
  objectPosY?: number;
  /** Whether the source image is horizontally mirrored */
  mirrored?: boolean;
  /** Initial estimated wrist center in stage percentages (0..100) */
  wristXPct: number;
  wristYPct: number;
  /** Angle perpendicular to forearm in degrees (-90..+90; 0 = vertical forearm, horizontal bracelet) */
  wristAngleDeg: number;
  /** Initial anatomical wrist width estimate in stage pixels */
  estimatedWristWidthPx: number;
}

interface LabLikeColor {
  l: number;
  a: number;
  b: number;
}

function rgbToPerceptual(r: number, g: number, b: number): LabLikeColor {
  // Fast YCbCr-inspired perceptual space (luminance + warm-red/blue-yellow chroma)
  const l = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = -0.168736 * r - 0.331264 * g + 0.5 * b + 128;
  const cr = 0.5 * r - 0.418688 * g - 0.081312 * b + 128;
  return { l, a: cr, b: cb };
}

function colorDistWeighted(c1: LabLikeColor, c2: LabLikeColor): number {
  // Weight chromaticity (a, b) much higher than luminance (l) so strongly shadowed
  // cylindrical wrist flanks still classify as skin instead of prematurely clipping into background.
  const dl = (c1.l - c2.l) * 0.34;
  const da = (c1.a - c2.a) * 1.55;
  const db = (c1.b - c2.b) * 1.45;
  return Math.hypot(dl, da, db);
}

/**
 * Extracts a wrist-aligned local patch from the rendered image, segments the actual
 * wrist skin boundaries along 5 cross-sectional stations, and returns true wrist width,
 * taper profile, and a crisp local occlusion alpha mask.
 */
export function extractWristSilhouetteFromImage(
  params: ExtractWristSilhouetteParams
): WristSilhouetteProfile | null {
  const {
    image,
    stageW,
    stageH,
    objectPosX = 0.5,
    objectPosY = 0.5,
    mirrored = false,
    wristXPct,
    wristYPct,
    wristAngleDeg,
    estimatedWristWidthPx,
  } = params;

  if (typeof document === 'undefined' || stageW < 16 || stageH < 16) {
    return null;
  }

  const natW =
    image instanceof HTMLImageElement ? image.naturalWidth : image.width;
  const natH =
    image instanceof HTMLImageElement ? image.naturalHeight : image.height;
  if (natW < 16 || natH < 16) return null;

  const safeEstW = Math.max(24, Math.min(stageW * 0.72, estimatedWristWidthPx));
  const wristStageX = (wristXPct / 100) * stageW;
  const wristStageY = (wristYPct / 100) * stageH;

  // Map stage coordinates into source image pixel coordinates (accounting for object-fit: cover)
  const coverScale = Math.max(stageW / natW, stageH / natH);
  const renderedW = natW * coverScale;
  const renderedH = natH * coverScale;
  const offsetX = (stageW - renderedW) * objectPosX;
  const offsetY = (stageH - renderedH) * objectPosY;

  const PATCH_SIZE = 128;
  // Patch spans 2.4× estimated wrist width horizontally & 1.65× vertically
  const patchStageW = safeEstW * 2.4;
  const patchStageH = safeEstW * 1.65;

  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = PATCH_SIZE;
  patchCanvas.height = PATCH_SIZE;
  const pctx = patchCanvas.getContext('2d', { willReadFrequently: true });
  if (!pctx) return null;

  const angleRad = (wristAngleDeg * Math.PI) / 180;
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);

  // Draw the wrist-aligned local patch rotated upright (so cross-wrist = X, forearm = Y)
  pctx.save();
  pctx.translate(PATCH_SIZE * 0.5, PATCH_SIZE * 0.5);
  pctx.scale(PATCH_SIZE / patchStageW, PATCH_SIZE / patchStageH);
  pctx.rotate(-angleRad);
  pctx.translate(-wristStageX, -wristStageY);
  if (mirrored) {
    pctx.translate(stageW, 0);
    pctx.scale(-1, 1);
  }
  pctx.drawImage(image, offsetX, offsetY, renderedW, renderedH);
  pctx.restore();

  let imgData: ImageData;
  try {
    imgData = pctx.getImageData(0, 0, PATCH_SIZE, PATCH_SIZE);
  } catch {
    // Tainted cross-origin image: fall back gracefully to landmark-based width
    return null;
  }

  const rgba = imgData.data;
  const pxPerStageX = PATCH_SIZE / patchStageW;
  const estHalfPatchPx = (safeEstW * 0.5) * pxPerStageX;
  const cx = PATCH_SIZE * 0.5;
  const cy = PATCH_SIZE * 0.5;

  // 1. Sample 3-zone skin prototypes (left flank, central core, right flank) inside the wrist
  // so directional studio lighting (lit left side + shadowed right side) never misclassifies shadowed skin as background.
  const sampleSkinZone = (xMin: number, xMax: number, yMin: number, yMax: number): LabLikeColor | null => {
    let sl = 0;
    let sa = 0;
    let sb = 0;
    let cnt = 0;
    const xs = Math.max(2, Math.round(xMin));
    const xe = Math.min(PATCH_SIZE - 3, Math.round(xMax));
    const ys = Math.max(2, Math.round(yMin));
    const ye = Math.min(PATCH_SIZE - 3, Math.round(yMax));
    for (let y = ys; y <= ye; y++) {
      for (let x = xs; x <= xe; x++) {
        const i = (y * PATCH_SIZE + x) * 4;
        if (rgba[i + 3] < 200) continue;
        const c = rgbToPerceptual(rgba[i], rgba[i + 1], rgba[i + 2]);
        sl += c.l;
        sa += c.a;
        sb += c.b;
        cnt++;
      }
    }
    if (cnt < 6) return null;
    return { l: sl / cnt, a: sa / cnt, b: sb / cnt };
  };

  const coreRy = Math.max(6, Math.round(PATCH_SIZE * 0.26));
  const centerSkin = sampleSkinZone(cx - estHalfPatchPx * 0.34, cx + estHalfPatchPx * 0.34, cy - coreRy, cy + coreRy);
  if (!centerSkin) return null;
  const leftFlankSkin =
    sampleSkinZone(cx - estHalfPatchPx * 0.72, cx - estHalfPatchPx * 0.28, cy - coreRy, cy + coreRy) ?? centerSkin;
  const rightFlankSkin =
    sampleSkinZone(cx + estHalfPatchPx * 0.28, cx + estHalfPatchPx * 0.72, cy - coreRy, cy + coreRy) ?? centerSkin;

  // Measure internal skin variance across the full core
  let skinVarSum = 0;
  let skinVarCnt = 0;
  const coreRx = Math.max(4, Math.round(estHalfPatchPx * 0.56));
  for (let y = Math.max(2, Math.round(cy - coreRy)); y <= Math.min(PATCH_SIZE - 3, Math.round(cy + coreRy)); y++) {
    for (let x = Math.max(2, Math.round(cx - coreRx)); x <= Math.min(PATCH_SIZE - 3, Math.round(cx + coreRx)); x++) {
      const i = (y * PATCH_SIZE + x) * 4;
      if (rgba[i + 3] < 200) continue;
      const c = rgbToPerceptual(rgba[i], rgba[i + 1], rgba[i + 2]);
      const proto = x < cx - estHalfPatchPx * 0.2 ? leftFlankSkin : x > cx + estHalfPatchPx * 0.2 ? rightFlankSkin : centerSkin;
      skinVarSum += colorDistWeighted(c, proto);
      skinVarCnt++;
    }
  }
  const skinSpread = Math.max(6, skinVarCnt > 0 ? skinVarSum / skinVarCnt : 10);

  // 2. Sample left & right outer background margins (outside 1.48× estimated wrist half-width)
  const bgMarginInner = Math.min(PATCH_SIZE * 0.46, estHalfPatchPx * 1.48);
  const sampleSideBg = (isLeft: boolean): LabLikeColor | null => {
    let bl = 0;
    let ba = 0;
    let bb = 0;
    let cnt = 0;
    const xStart = isLeft ? 2 : Math.min(PATCH_SIZE - 4, Math.round(cx + bgMarginInner));
    const xEnd = isLeft ? Math.max(3, Math.round(cx - bgMarginInner)) : PATCH_SIZE - 3;
    for (let y = Math.round(PATCH_SIZE * 0.14); y <= Math.round(PATCH_SIZE * 0.86); y += 2) {
      for (let x = xStart; x <= xEnd; x++) {
        const i = (y * PATCH_SIZE + x) * 4;
        if (rgba[i + 3] < 200) continue;
        const c = rgbToPerceptual(rgba[i], rgba[i + 1], rgba[i + 2]);
        bl += c.l;
        ba += c.a;
        bb += c.b;
        cnt++;
      }
    }
    if (cnt < 8) return null;
    return { l: bl / cnt, a: ba / cnt, b: bb / cnt };
  };

  const leftBg = sampleSideBg(true);
  const rightBg = sampleSideBg(false);
  const bgL = leftBg && rightBg ? (leftBg.l + rightBg.l) * 0.5 : (leftBg ?? rightBg)?.l ?? 120;
  const bgA = leftBg && rightBg ? (leftBg.a + rightBg.a) * 0.5 : (leftBg ?? rightBg)?.a ?? 128;
  const bgB = leftBg && rightBg ? (leftBg.b + rightBg.b) * 0.5 : (leftBg ?? rightBg)?.b ?? 128;
  const meanBg: LabLikeColor = { l: bgL, a: bgA, b: bgB };
  const skinBgSeparation = Math.max(
    colorDistWeighted(centerSkin, meanBg),
    0.5 * (colorDistWeighted(leftFlankSkin, leftBg ?? meanBg) + colorDistWeighted(rightFlankSkin, rightBg ?? meanBg))
  );

  // 3. Compute horizontal gradient + 3-zone skin-probability boundary score for each row
  const rowLeftEdges = new Float32Array(PATCH_SIZE);
  const rowRightEdges = new Float32Array(PATCH_SIZE);
  const rowValid = new Uint8Array(PATCH_SIZE);

  const minHalfSearch = Math.max(6, Math.round(estHalfPatchPx * 0.58));
  const maxHalfSearch = Math.min(
    Math.floor(PATCH_SIZE * 0.47),
    Math.round(estHalfPatchPx * 1.42)
  );

  const colorGrid = new Array<LabLikeColor>(PATCH_SIZE * PATCH_SIZE);
  for (let p = 0; p < PATCH_SIZE * PATCH_SIZE; p++) {
    const i = p * 4;
    colorGrid[p] = rgbToPerceptual(rgba[i], rgba[i + 1], rgba[i + 2]);
  }

  // Skin-vs-background probability map per pixel using nearest flank skin prototype
  const skinProb = new Float32Array(PATCH_SIZE * PATCH_SIZE);
  for (let y = 0; y < PATCH_SIZE; y++) {
    for (let x = 0; x < PATCH_SIZE; x++) {
      const p = y * PATCH_SIZE + x;
      const c = colorGrid[p];
      const sideBg = x < cx ? (leftBg ?? meanBg) : (rightBg ?? meanBg);
      const sideSkin = x < cx ? leftFlankSkin : rightFlankSkin;
      const dSkin = Math.min(colorDistWeighted(c, centerSkin), colorDistWeighted(c, sideSkin));
      const dBg = colorDistWeighted(c, sideBg);
      const rawProb = dBg / Math.max(1, dSkin + dBg);
      const skinFit = Math.exp(-Math.pow(dSkin / Math.max(18, skinSpread * 3.2), 2));
      skinProb[p] = rawProb * 0.65 + skinFit * 0.35;
    }
  }

  let totalConfidenceAcc = 0;
  let validRowCount = 0;

  for (let y = 8; y < PATCH_SIZE - 8; y++) {
    const rowOff = y * PATCH_SIZE;

    // Scan left edge (from inner wrist outward to the left)
    let bestLeftX = cx - estHalfPatchPx;
    let bestLeftScore = -1;
    for (let dx = minHalfSearch; dx <= maxHalfSearch; dx++) {
      const x = Math.round(cx - dx);
      if (x < 3 || x >= PATCH_SIZE - 3) continue;
      // Boundary signature: skin inside (x+1..x+3) transitions sharply to background outside (x-3..x-1)
      const inProb = (skinProb[rowOff + x + 1] + skinProb[rowOff + x + 2] + skinProb[rowOff + x + 3]) / 3;
      const outProb = (skinProb[rowOff + x - 1] + skinProb[rowOff + x - 2] + skinProb[rowOff + x - 3]) / 3;
      const gradL = Math.abs(colorGrid[rowOff + x + 2].l - colorGrid[rowOff + x - 2].l) / 90;
      const gradC =
        (Math.abs(colorGrid[rowOff + x + 2].a - colorGrid[rowOff + x - 2].a) +
          Math.abs(colorGrid[rowOff + x + 2].b - colorGrid[rowOff + x - 2].b)) /
        42;
      // Gentle Gaussian prior toward anatomical estimate prevents latching onto distant background edges
      const prior = Math.exp(-Math.pow((dx - estHalfPatchPx) / (estHalfPatchPx * 0.55), 2));
      const transition = Math.max(0, inProb - outProb);
      const score = (transition * 1.8 + Math.min(1.2, gradL * 0.45 + gradC * 0.75)) * (0.45 + 0.55 * prior);
      if (score > bestLeftScore) {
        bestLeftScore = score;
        bestLeftX = x;
      }
    }

    // Scan right edge (from inner wrist outward to the right)
    let bestRightX = cx + estHalfPatchPx;
    let bestRightScore = -1;
    for (let dx = minHalfSearch; dx <= maxHalfSearch; dx++) {
      const x = Math.round(cx + dx);
      if (x < 3 || x >= PATCH_SIZE - 3) continue;
      const inProb = (skinProb[rowOff + x - 1] + skinProb[rowOff + x - 2] + skinProb[rowOff + x - 3]) / 3;
      const outProb = (skinProb[rowOff + x + 1] + skinProb[rowOff + x + 2] + skinProb[rowOff + x + 3]) / 3;
      const gradL = Math.abs(colorGrid[rowOff + x - 2].l - colorGrid[rowOff + x + 2].l) / 90;
      const gradC =
        (Math.abs(colorGrid[rowOff + x - 2].a - colorGrid[rowOff + x + 2].a) +
          Math.abs(colorGrid[rowOff + x - 2].b - colorGrid[rowOff + x + 2].b)) /
        42;
      const prior = Math.exp(-Math.pow((dx - estHalfPatchPx) / (estHalfPatchPx * 0.55), 2));
      const transition = Math.max(0, inProb - outProb);
      const score = (transition * 1.8 + Math.min(1.2, gradL * 0.45 + gradC * 0.75)) * (0.45 + 0.55 * prior);
      if (score > bestRightScore) {
        bestRightScore = score;
        bestRightX = x;
      }
    }

    const rowW = bestRightX - bestLeftX;
    if (
      bestLeftScore > 0.32 &&
      bestRightScore > 0.32 &&
      rowW >= estHalfPatchPx * 1.1 &&
      rowW <= estHalfPatchPx * 2.7
    ) {
      rowLeftEdges[y] = bestLeftX;
      rowRightEdges[y] = bestRightX;
      rowValid[y] = 1;
      totalConfidenceAcc += Math.min(1, (bestLeftScore + bestRightScore) * 0.45);
      validRowCount++;
    }
  }

  if (validRowCount < 14 || skinBgSeparation < 11) {
    return null;
  }

  // 4. Robust median-smoothed linear contour fit for left & right wrist borders
  const sampleBandMedian = (
    yMinFrac: number,
    yMaxFrac: number,
    arr: Float32Array
  ): number | null => {
    const vals: number[] = [];
    const y0 = Math.max(8, Math.round(PATCH_SIZE * yMinFrac));
    const y1 = Math.min(PATCH_SIZE - 9, Math.round(PATCH_SIZE * yMaxFrac));
    for (let y = y0; y <= y1; y++) {
      if (rowValid[y]) vals.push(arr[y]);
    }
    if (vals.length < 4) return null;
    vals.sort((a, b) => a - b);
    return vals[Math.floor(vals.length * 0.5)];
  };

  const midLeft = sampleBandMedian(0.36, 0.64, rowLeftEdges);
  const midRight = sampleBandMedian(0.36, 0.64, rowRightEdges);
  if (midLeft === null || midRight === null) return null;

  const topLeft = sampleBandMedian(0.14, 0.36, rowLeftEdges) ?? midLeft;
  const topRight = sampleBandMedian(0.14, 0.36, rowRightEdges) ?? midRight;
  const botLeft = sampleBandMedian(0.64, 0.86, rowLeftEdges) ?? midLeft;
  const botRight = sampleBandMedian(0.64, 0.86, rowRightEdges) ?? midRight;

  const midWidthPatchPx = Math.max(10, midRight - midLeft);
  const topWidthPatchPx = Math.max(10, topRight - topLeft);
  const botWidthPatchPx = Math.max(10, botRight - botLeft);

  const measuredWristWidthPx = midWidthPatchPx / pxPerStageX;
  const midCenterPatchX = (midLeft + midRight) * 0.5;
  const centerShiftAlongCrossPx = (midCenterPatchX - cx) / pxPerStageX;

  // Guardrail: reject extreme outliers (> 35% off anatomical estimate)
  const widthRatioToEst = measuredWristWidthPx / safeEstW;
  if (widthRatioToEst < 0.68 || widthRatioToEst > 1.36) {
    return null;
  }

  const topWidthRatio = Math.max(
    0.8,
    Math.min(1.22, topWidthPatchPx / midWidthPatchPx)
  );
  const bottomWidthRatio = Math.max(
    0.8,
    Math.min(1.22, botWidthPatchPx / midWidthPatchPx)
  );
  const taperSlope = (bottomWidthRatio - topWidthRatio) * 0.5;

  const separationFactor = Math.min(1, (skinBgSeparation - 10) / 36);
  const avgRowConf = totalConfidenceAcc / validRowCount;
  const coverageFactor = Math.min(1, validRowCount / (PATCH_SIZE * 0.6));
  const confidence = Math.max(
    0,
    Math.min(1, separationFactor * 0.45 + avgRowConf * 0.35 + coverageFactor * 0.2)
  );

  // 5. Render smooth local foreground wrist mask canvas centered strictly on the measured wrist center
  // so shader occlusion UVs (`u = 0.5`) align pixel-accurately at any stage size, zoom, or snapshot resolution.
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = PATCH_SIZE;
  maskCanvas.height = PATCH_SIZE;
  const mctx = maskCanvas.getContext('2d');
  if (mctx) {
    const maskImg = mctx.createImageData(PATCH_SIZE, PATCH_SIZE);
    const md = maskImg.data;
    const shiftToCenter = midCenterPatchX - cx;
    for (let y = 0; y < PATCH_SIZE; y++) {
      // Smoothly interpolate fitted left/right edges across Y
      const ny = (y / (PATCH_SIZE - 1) - 0.5) * 2; // -1 (top) .. +1 (bottom)
      const interpLeft =
        ny < 0
          ? midLeft + (topLeft - midLeft) * (-ny)
          : midLeft + (botLeft - midLeft) * ny;
      const interpRight =
        ny < 0
          ? midRight + (topRight - midRight) * (-ny)
          : midRight + (botRight - midRight) * ny;

      // Blend local row detection gently with smooth global contour (prevents jagged noise)
      const edgeL =
        (rowValid[y] ? interpLeft * 0.68 + rowLeftEdges[y] * 0.32 : interpLeft) -
        shiftToCenter;
      const edgeR =
        (rowValid[y] ? interpRight * 0.68 + rowRightEdges[y] * 0.32 : interpRight) -
        shiftToCenter;

      for (let x = 0; x < PATCH_SIZE; x++) {
        // Signed distance inside wrist contour (positive = inside skin)
        const distInside = Math.min(x - edgeL, edgeR - x);
        // Smooth 1.8px subpixel edge ramp
        const alphaNorm = Math.max(0, Math.min(1, (distInside + 0.9) / 1.8));
        const aByte = Math.round(alphaNorm * 255);
        const oi = (y * PATCH_SIZE + x) * 4;
        md[oi] = 255;
        md[oi + 1] = 255;
        md[oi + 2] = 255;
        md[oi + 3] = aByte;
      }
    }
    mctx.putImageData(maskImg, 0, 0);
  }

  // Suppress unused variable warning for cosA/sinA if needed in future refinements
  void cosA;
  void sinA;

  return {
    measuredWristWidthPx,
    centerShiftAlongCrossPx,
    taperSlope,
    topWidthRatio,
    bottomWidthRatio,
    confidence,
    maskCanvas,
    patchStageW,
    patchStageH,
    stageW,
    stageH,
  };
}

/**
 * Velocity-adaptive One-Euro-style low-pass filter for stable wrist tracking.
 * Eliminates visual jitter at rest, responds swiftly during hand motion, rejects sudden
 * landmark spikes, and smoothly coasts/interpolates if tracking is briefly interrupted.
 */
export interface WristPoseSample {
  xPct: number;
  yPct: number;
  rollDeg: number;
  yawDeg: number;
  pitchDeg: number;
  wristWidthPx: number;
  perspectiveScaleX: number;
  /** Optional landmark confidence (0..1); low-confidence frames damp/coast instead of jumping */
  confidence?: number;
  timestampMs?: number;
}

class OneEuroScalar {
  private prevValue: number | null = null;
  private prevDeriv = 0;
  private prevTimeMs = 0;

  constructor(
    private minCutoff: number,
    private beta: number,
    private dCutoff = 1.0
  ) {}

  private alpha(cutoff: number, dtSec: number): number {
    const tau = 1 / (2 * Math.PI * Math.max(0.001, cutoff));
    return 1 / (1 + tau / Math.max(0.001, dtSec));
  }

  filter(value: number, timeMs: number, isAngleDeg = false): number {
    if (this.prevValue === null || !Number.isFinite(this.prevValue)) {
      this.prevValue = value;
      this.prevDeriv = 0;
      this.prevTimeMs = timeMs;
      return value;
    }

    const dtSec = Math.max(0.004, Math.min(0.25, (timeMs - this.prevTimeMs) / 1000));
    this.prevTimeMs = timeMs;

    let delta = value - this.prevValue;
    if (isAngleDeg) {
      delta = ((delta + 540) % 360) - 180;
      if (delta < -180) delta += 360;
    }

    const rawDeriv = delta / dtSec;
    const aD = this.alpha(this.dCutoff, dtSec);
    const smoothDeriv = this.prevDeriv + aD * (rawDeriv - this.prevDeriv);
    this.prevDeriv = smoothDeriv;

    const cutoff = this.minCutoff + this.beta * Math.abs(smoothDeriv);
    const a = this.alpha(cutoff, dtSec);
    const next = this.prevValue + a * delta;
    this.prevValue = next;
    return next;
  }

  reset(value?: number, timeMs = 0): void {
    this.prevValue = value ?? null;
    this.prevDeriv = 0;
    this.prevTimeMs = timeMs;
  }
}

export class WristTemporalStabilizer {
  private xFilter = new OneEuroScalar(1.35, 0.045, 1.0);
  private yFilter = new OneEuroScalar(1.35, 0.045, 1.0);
  private rollFilter = new OneEuroScalar(1.1, 0.032, 1.0);
  private yawFilter = new OneEuroScalar(0.95, 0.025, 1.0);
  private pitchFilter = new OneEuroScalar(0.95, 0.025, 1.0);
  private widthFilter = new OneEuroScalar(0.85, 0.02, 1.0);
  private perspFilter = new OneEuroScalar(0.95, 0.02, 1.0);

  private lastOutput: WristPoseSample | null = null;
  private velX = 0;
  private velY = 0;
  private lastTimestampMs = 0;
  private missingFrames = 0;
  private readonly maxCoastFrames = 8;

  reset(): void {
    this.xFilter.reset();
    this.yFilter.reset();
    this.rollFilter.reset();
    this.yawFilter.reset();
    this.pitchFilter.reset();
    this.widthFilter.reset();
    this.perspFilter.reset();
    this.lastOutput = null;
    this.velX = 0;
    this.velY = 0;
    this.lastTimestampMs = 0;
    this.missingFrames = 0;
  }

  /**
   * Filters a newly detected wrist sample. Pass `instant = true` for static photos or resize.
   */
  update(sample: WristPoseSample, instant = false): WristPoseSample {
    const now = sample.timestampMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const conf =
      typeof sample.confidence === 'number' && Number.isFinite(sample.confidence)
        ? Math.max(0, Math.min(1, sample.confidence))
        : 1;

    // Gate out very low-confidence landmark frames by coasting smoothly instead of jumping
    if (!instant && this.lastOutput && conf < 0.25) {
      return this.predictOnLostFrame(now) ?? this.lastOutput;
    }
    this.missingFrames = 0;

    if (instant || !this.lastOutput) {
      this.xFilter.reset(sample.xPct, now);
      this.yFilter.reset(sample.yPct, now);
      this.rollFilter.reset(sample.rollDeg, now);
      this.yawFilter.reset(sample.yawDeg, now);
      this.pitchFilter.reset(sample.pitchDeg, now);
      this.widthFilter.reset(sample.wristWidthPx, now);
      this.perspFilter.reset(sample.perspectiveScaleX, now);
      this.velX = 0;
      this.velY = 0;
      this.lastTimestampMs = now;
      this.lastOutput = { ...sample, confidence: conf, timestampMs: now };
      return this.lastOutput;
    }

    // Reject single-frame wild landmark teleportation (> 28% stage jump or > 38% sudden scale spike in < 80ms)
    const dtMs = Math.max(1, now - this.lastTimestampMs);
    const jumpDist = Math.hypot(
      sample.xPct - this.lastOutput.xPct,
      sample.yPct - this.lastOutput.yPct
    );
    const widthJumpRatio =
      Math.abs(sample.wristWidthPx - this.lastOutput.wristWidthPx) /
      Math.max(12, this.lastOutput.wristWidthPx);
    if ((jumpDist > 28 || widthJumpRatio > 0.38) && dtMs < 80) {
      return this.lastOutput;
    }

    // Blend measurement gently toward previous output when confidence is moderate (0.25..0.7)
    const trust = conf >= 0.7 ? 1 : 0.35 + ((conf - 0.25) / 0.45) * 0.65;
    const blendVal = (prev: number, next: number) => prev + (next - prev) * trust;

    const xPct = this.xFilter.filter(blendVal(this.lastOutput.xPct, sample.xPct), now);
    const yPct = this.yFilter.filter(blendVal(this.lastOutput.yPct, sample.yPct), now);
    const rollDeg = this.rollFilter.filter(sample.rollDeg, now, true);
    const yawDeg = this.yawFilter.filter(blendVal(this.lastOutput.yawDeg, sample.yawDeg), now);
    const pitchDeg = this.pitchFilter.filter(blendVal(this.lastOutput.pitchDeg, sample.pitchDeg), now);
    const wristWidthPx = this.widthFilter.filter(
      blendVal(this.lastOutput.wristWidthPx, sample.wristWidthPx),
      now
    );
    const perspectiveScaleX = this.perspFilter.filter(
      blendVal(this.lastOutput.perspectiveScaleX, sample.perspectiveScaleX),
      now
    );

    const dtSec = Math.max(0.008, Math.min(0.2, dtMs / 1000));
    this.velX = this.velX * 0.65 + ((xPct - this.lastOutput.xPct) / dtSec) * 0.35;
    this.velY = this.velY * 0.65 + ((yPct - this.lastOutput.yPct) / dtSec) * 0.35;
    this.lastTimestampMs = now;

    this.lastOutput = {
      xPct,
      yPct,
      rollDeg,
      yawDeg,
      pitchDeg,
      wristWidthPx,
      perspectiveScaleX,
      confidence: conf,
      timestampMs: now,
    };
    return this.lastOutput;
  }

  /**
   * Smoothly predicts/coasts pose when hand landmarks drop temporarily during fast movement.
   */
  predictOnLostFrame(timestampMs?: number): WristPoseSample | null {
    if (!this.lastOutput || this.missingFrames >= this.maxCoastFrames) {
      return null;
    }
    this.missingFrames++;
    const now = timestampMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const dtSec = Math.max(0.008, Math.min(0.05, (now - this.lastTimestampMs) / 1000));
    const decay = Math.pow(0.68, this.missingFrames);
    this.lastTimestampMs = now;

    this.lastOutput = {
      ...this.lastOutput,
      xPct: Math.max(4, Math.min(96, this.lastOutput.xPct + this.velX * dtSec * decay)),
      yPct: Math.max(4, Math.min(96, this.lastOutput.yPct + this.velY * dtSec * decay)),
      timestampMs: now,
    };
    return this.lastOutput;
  }
}
