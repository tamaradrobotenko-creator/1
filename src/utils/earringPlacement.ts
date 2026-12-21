import {
  BraceletCalibrationConfig,
  getBraceletCalibration,
} from './braceletCalibration';
import type { WristSilhouetteProfile } from './wristGeometry';

export interface Point2D {
  x: number;
  y: number;
}

export interface NormalizedLandmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export interface AnchoredBox {
  drawX: number;
  drawY: number;
  drawW: number;
  drawH: number;
}

export interface EarLobePlacement {
  /** Percent of stage width (0..100) */
  xPct: number;
  /** Percent of stage height (0..100) */
  yPct: number;
  /** Visibility after head-yaw occlusion check (with hysteresis) */
  visible: boolean;
  /** Smooth visibility fade near yaw occlusion threshold (0..1) */
  opacity: number;
  /** Roll angle in degrees (gravity-damped for hanging drop/hoop earrings) */
  rollDeg: number;
  /** Head/ear roll angle in degrees (for studs pinned rigidly in the earlobe) */
  headRollDeg: number;
  /** Horizontal perspective foreshortening when head turns (yaw: 0.60..1) */
  perspectiveScaleX: number;
  /** Subtle vertical perspective foreshortening when head tilts up/down (pitch: 0.85..1) */
  perspectiveScaleY: number;
  /** Per-ear depth scale from head yaw (closer ear slightly larger, far ear slightly smaller) */
  depthScale: number;
}

export interface StudioFaceMetrics {
  /** Exact earlobe piercing point in stage percentages (0..100) */
  earXPct: number;
  /** Exact earlobe piercing point in stage percentages (0..100) */
  earYPct: number;
  /** Anatomical pixels per millimeter on the rendered stage */
  pxPerMm: number;
  /** Gravity-damped ear tilt in degrees (for hanging earrings) */
  earRollDeg: number;
  /** Natural ear/head tilt in degrees (for studs) */
  earHeadRollDeg?: number;
  /** Subtle horizontal perspective foreshortening for angled studio portraits */
  perspectiveScaleX?: number;
  /** Subtle vertical perspective foreshortening for angled studio portraits */
  perspectiveScaleY?: number;
}

export interface StudioNeckMetrics {
  /** Base-of-neck clasp/top-drape anchor X in stage percentages (0..100) */
  neckXPct: number;
  /** Base-of-neck clasp/top-drape anchor Y in stage percentages (0..100) */
  neckYPct: number;
  /** Left side base-of-neck contour point in stage percentages (0..100) */
  leftNeckXPct: number;
  leftNeckYPct: number;
  /** Right side base-of-neck contour point in stage percentages (0..100) */
  rightNeckXPct: number;
  rightNeckYPct: number;
  /** Anatomical visible neck width at the base in pixels on the rendered stage */
  neckWidthPx: number;
  /** Natural collarbone/neck slope angle in degrees derived from left->right neck contour */
  neckAngleDeg: number;
  /** Signed 3/4 turn perspective ratio (-0.32..+0.32; negative = turned left, far left side narrower) */
  neckYaw: number;
  /** Exact jugular notch (sternum hollow between clavicles) X in stage percentages (0..100) */
  jugularXPct: number;
  /** Exact jugular notch (sternum hollow between clavicles) Y in stage percentages (0..100) */
  jugularYPct: number;
  /** Anatomical vertical distance in pixels from neck-base wrap line down to the jugular notch / clavicles */
  neckToClaviclePx: number;
  /** Normalized horizontal offset (-0.35..+0.35) shifting the bottom arc apex strictly onto the jugular notch */
  apexOffsetX: number;
  /** Maximum visible décolleté drop height in pixels so 35..55 cm chains always close cleanly on-screen */
  maxVisibleDropPx: number;
  /** Subtle horizontal foreshortening for angled studio neck */
  perspectiveScaleX: number;
  /** Décolleté hollow anchor for pendants */
  pendantXPct: number;
  pendantYPct: number;
  /** Upper-chest lapel/strap anchor for brooches */
  broochXPct: number;
  broochYPct: number;
  /** Anatomical pixels per millimeter on the rendered stage */
  pxPerMm: number;
}

export interface FaceJewelryAnchors {
  leftEar: EarLobePlacement;
  rightEar: EarLobePlacement;
  neck: {
    xPct: number;
    yPct: number;
    rollDeg: number;
    perspectiveScaleX: number;
    neckWidthPx: number;
    neckYaw?: number;
    jugularXPct?: number;
    neckToClaviclePx?: number;
  };
  pendant: { xPct: number; yPct: number; rollDeg: number; perspectiveScaleX: number };
  brooch: { xPct: number; yPct: number; rollDeg: number; perspectiveScaleX: number };
  /** Estimated pixels per millimeter on the rendered stage (yaw-compensated IPD ≈ 63 mm) */
  pxPerMm: number;
  /** Full smoothed head roll angle in degrees (-45..+45) */
  headRollDeg: number;
  /** Estimated head yaw ratio (-1 = turned left, +1 = turned right) */
  yawRatio: number;
  /** Estimated head pitch ratio (+ = chin up / looking up, - = chin down / looking down) */
  pitchRatio: number;
}

export type RingFingerId = 'ring' | 'middle' | 'index' | 'pinky';

export interface StudioFingerAnchor {
  xPct: number;
  yPct: number;
  widthPx: number;
  angleDeg: number;
}

export interface HandJewelryAnchors {
  ring: {
    xPct: number;
    yPct: number;
    rollDeg: number;
    pxPerMm: number;
    /** Ширина выбранной фаланги в пикселях на сцене для точного масштаба кольца */
    fingerWidthPx: number;
    /** Деликатное перспективное сжатие при повороте кисти боком (0.78..1) */
    perspectiveScaleX: number;
  };
  /** Координаты всех 4 пальцев на сцене (0..100%) для быстрого переключения тапом по руке */
  allFingers: Record<RingFingerId, { xPct: number; yPct: number }>;
  bracelet: {
    xPct: number;
    yPct: number;
    rollDeg: number;
    pxPerMm: number;
    wristWidthPx: number;
    /** Деликатное перспективное сжатие при повороте запястья (0.78..1) */
    perspectiveScaleX: number;
    /** Signed 3D hand yaw angle around forearm axis in degrees (-38..+38) */
    wristYawDeg?: number;
    /** Signed 3D hand pitch tilt toward/away from camera in degrees (-28..+28) */
    wristPitchDeg?: number;
    /** Anatomical elliptical wrist depth-to-width ratio (~0.62..0.72) */
    wristDepthRatio?: number;
    /** Measured upper forearm width ratio relative to wrist center */
    topWidthRatio?: number;
    /** Measured lower forearm width ratio relative to wrist center */
    bottomWidthRatio?: number;
    /** Confidence of image-based wrist silhouette measurement (0..1) */
    silhouetteConfidence?: number;
    /** Overall hand/wrist landmark tracking confidence (0..1) for temporal gating */
    landmarkConfidence?: number;
  };
}

export interface StudioHandMetrics {
  /** Fraction of stage height occupied by the shifted hand model box (0..1) */
  boxHeightRatio: number;
  /** CSS object-position Y fraction (0..1) */
  objectPosY: number;
  /** Exact wrist center in stage pixels */
  wristX: number;
  wristY: number;
  /** Exact wrist center in stage percentages (0..100) */
  wristXPct: number;
  wristYPct: number;
  /** Rendered anatomical wrist width in pixels */
  wristWidthPx: number;
  /** Angle in degrees perpendicular to the forearm */
  wristAngleDeg: number;
  /** Exact ring finger placement in stage percentages (0..100) */
  ringXPct: number;
  ringYPct: number;
  ringWidthPx: number;
  ringAngleDeg: number;
  /** Anatomical pixels per millimeter on the rendered studio hand */
  pxPerMm: number;
  /** Точные координаты, ширина и угол наклона всех 4 пальцев на студийной кисти */
  fingers: Record<RingFingerId, StudioFingerAnchor>;
}

export const STUDIO_HAND_NATURAL_W = 768;
export const STUDIO_HAND_NATURAL_H = 1376;
export const STUDIO_HAND_BOX_HEIGHT_RATIO = 1;
export const STUDIO_HAND_OBJECT_POS_X = 0.5;
export const STUDIO_HAND_OBJECT_POS_Y = 0.36;

export const STUDIO_WRIST_NATURAL_W = 896;
export const STUDIO_WRIST_NATURAL_H = 1200;
export const STUDIO_WRIST_OBJECT_POS_X = 0.5;
export const STUDIO_WRIST_OBJECT_POS_Y = 1;
export const STUDIO_WRIST_ZOOM = 1.56;

export const STUDIO_PORTRAIT_NATURAL_W = 768;
export const STUDIO_PORTRAIT_NATURAL_H = 1376;

export const STUDIO_DECOLLETE_NATURAL_W = 896;
export const STUDIO_DECOLLETE_NATURAL_H = 1200;

/**
 * Computes exact rendered earlobe piercing coordinates & physical pxPerMm on the
 * "Портрет" studio model (768x1376, full-bleed cover, object-top: 50% 0%).
 */
export function computeStudioPortraitMetrics(
  stageW: number,
  stageH: number
): StudioFaceMetrics {
  const safeW = Math.max(1, stageW);
  const safeH = Math.max(1, stageH);

  const coverScale = Math.max(
    safeW / STUDIO_PORTRAIT_NATURAL_W,
    safeH / STUDIO_PORTRAIT_NATURAL_H
  );
  const renderedW = STUDIO_PORTRAIT_NATURAL_W * coverScale;
  const renderedH = STUDIO_PORTRAIT_NATURAL_H * coverScale;
  const offsetX = (safeW - renderedW) * 0.5;
  const offsetY = 0; // object-top (50% 0%)

  // Measured piercing center on studio_model_portrait_ref_1797070990516.jpg (768x1376):
  // Lower fleshy earlobe piercing sits cleanly at (0.716, 0.318).
  const earX = offsetX + 0.716 * renderedW;
  const earY = offsetY + 0.318 * renderedH;

  return {
    earXPct: (earX / safeW) * 100,
    earYPct: (earY / safeH) * 100,
    pxPerMm: 2.45 * coverScale,
    earRollDeg: 0.6,
    earHeadRollDeg: 2.2,
    perspectiveScaleX: 0.96,
    perspectiveScaleY: 0.99,
  };
}

/**
 * Computes exact rendered earlobe piercing coordinates & physical pxPerMm on the
 * "Шея и уши" studio model (896x1200, full-bleed cover, object-top: 50% 0%).
 */
export function computeStudioDecolleteMetrics(
  stageW: number,
  stageH: number
): StudioFaceMetrics {
  const safeW = Math.max(1, stageW);
  const safeH = Math.max(1, stageH);

  const coverScale = Math.max(
    safeW / STUDIO_DECOLLETE_NATURAL_W,
    safeH / STUDIO_DECOLLETE_NATURAL_H
  );
  const renderedW = STUDIO_DECOLLETE_NATURAL_W * coverScale;
  const renderedH = STUDIO_DECOLLETE_NATURAL_H * coverScale;
  const offsetX = (safeW - renderedW) * 0.5;
  const offsetY = 0; // object-top (50% 0%)

  // Measured piercing center on studio_model_neck_1797063760711.jpg (896x1200):
  // Earlobe piercing sits cleanly at (0.506, 0.224); full ear height ≈ 191px (~59mm -> 3.24 px/mm).
  const earX = offsetX + 0.506 * renderedW;
  const earY = offsetY + 0.224 * renderedH;

  return {
    earXPct: (earX / safeW) * 100,
    earYPct: (earY / safeH) * 100,
    pxPerMm: 3.24 * coverScale,
    earRollDeg: 0,
    earHeadRollDeg: 0,
    perspectiveScaleX: 1,
    perspectiveScaleY: 1,
  };
}

/**
 * Computes exact anatomical neck/collarbone/décolleté anchor coordinates & neck width
 * on the "Шея и уши" (DECOLLETE, 896x1200) and "Портрет" (PORTRAIT, 768x1376) studio models.
 * Shared identically across STUDIO live try-on, handleDownloadSnapshot (900x1200),
 * and the Admin "Модель" sprite calibration preview.
 */
export function computeStudioNeckMetrics(
  preset: 'DECOLLETE' | 'PORTRAIT',
  stageW: number,
  stageH: number,
  objectPosY = 0
): StudioNeckMetrics {
  const safeW = Math.max(1, stageW);
  const safeH = Math.max(1, stageH);

  const isDecollete = preset === 'DECOLLETE';
  const natW = isDecollete ? STUDIO_DECOLLETE_NATURAL_W : STUDIO_PORTRAIT_NATURAL_W;
  const natH = isDecollete ? STUDIO_DECOLLETE_NATURAL_H : STUDIO_PORTRAIT_NATURAL_H;

  const coverScale = Math.max(safeW / natW, safeH / natH);
  const renderedW = natW * coverScale;
  const renderedH = natH * coverScale;
  const offsetX = (safeW - renderedW) * 0.5;
  const offsetY = (safeH - renderedH) * objectPosY;

  if (isDecollete) {
    // Pixel-measured on studio_model_neck_1797063760711.jpg (896x1200, 3/4 left profile):
    // Left (far) side of neck cylinder where chain wraps behind contour: (0.336, 0.506);
    // Right (near/back) contour of neck before trapezius flares out: (0.692, 0.478);
    // Exact jugular notch (hollow between clavicles & SCM tendons): (0.476, 0.638).
    const leftNeckX = offsetX + 0.336 * renderedW;
    const leftNeckY = offsetY + 0.506 * renderedH;
    const rightNeckX = offsetX + 0.692 * renderedW;
    const rightNeckY = offsetY + 0.478 * renderedH;
    const neckX = (leftNeckX + rightNeckX) * 0.5;
    const neckY = (leftNeckY + rightNeckY) * 0.5;
    const neckSpanPx = Math.hypot(rightNeckX - leftNeckX, rightNeckY - leftNeckY);
    const neckAngleRad = Math.atan2(rightNeckY - leftNeckY, rightNeckX - leftNeckX);
    const neckAngleDeg = (neckAngleRad * 180) / Math.PI;

    const jugularX = offsetX + 0.476 * renderedW;
    const jugularY = offsetY + 0.638 * renderedH;
    const dxJug = jugularX - neckX;
    const dyJug = jugularY - neckY;
    const localJugularDx =
      dxJug * Math.cos(neckAngleRad) + dyJug * Math.sin(neckAngleRad);
    const neckToClaviclePx = Math.max(
      neckSpanPx * 0.36,
      -dxJug * Math.sin(neckAngleRad) + dyJug * Math.cos(neckAngleRad)
    );
    const apexOffsetX = Number(
      Math.max(
        -0.34,
        Math.min(0.34, localJugularDx / Math.max(24, neckSpanPx * 0.5))
      ).toFixed(3)
    );
    // Keep 35..55 cm arcs closed cleanly inside visible décolleté above bottom viewport / UI tray
    const visibleBottomY = Math.min(offsetY + 0.89 * renderedH, safeH * 0.84);
    const maxVisibleDropPx = Math.max(
      neckToClaviclePx * 1.48,
      visibleBottomY - neckY
    );

    const pendantX = jugularX;
    const pendantY = offsetY + 0.635 * renderedH;
    const broochX = offsetX + 0.24 * renderedW;
    const broochY = offsetY + 0.68 * renderedH;

    return {
      neckXPct: (neckX / safeW) * 100,
      neckYPct: (neckY / safeH) * 100,
      leftNeckXPct: (leftNeckX / safeW) * 100,
      leftNeckYPct: (leftNeckY / safeH) * 100,
      rightNeckXPct: (rightNeckX / safeW) * 100,
      rightNeckYPct: (rightNeckY / safeH) * 100,
      neckWidthPx: neckSpanPx,
      neckAngleDeg: Number(neckAngleDeg.toFixed(2)),
      neckYaw: -0.22,
      jugularXPct: (jugularX / safeW) * 100,
      jugularYPct: (jugularY / safeH) * 100,
      neckToClaviclePx,
      apexOffsetX,
      maxVisibleDropPx,
      perspectiveScaleX: 1,
      pendantXPct: (pendantX / safeW) * 100,
      pendantYPct: (pendantY / safeH) * 100,
      broochXPct: (broochX / safeW) * 100,
      broochYPct: (broochY / safeH) * 100,
      pxPerMm: 3.24 * coverScale,
    };
  }

  // Pixel-measured on studio_model_portrait_ref_1797070990516.jpg (768x1376, gentle 3/4 left turn):
  // Left base-of-neck contour: (0.362, 0.482); Right base-of-neck contour: (0.694, 0.480);
  // Exact jugular hollow between clavicles: (0.538, 0.586).
  const leftNeckX = offsetX + 0.362 * renderedW;
  const leftNeckY = offsetY + 0.482 * renderedH;
  const rightNeckX = offsetX + 0.694 * renderedW;
  const rightNeckY = offsetY + 0.480 * renderedH;
  const neckX = (leftNeckX + rightNeckX) * 0.5;
  const neckY = (leftNeckY + rightNeckY) * 0.5;
  const neckSpanPx = Math.hypot(rightNeckX - leftNeckX, rightNeckY - leftNeckY);
  const neckAngleRad = Math.atan2(rightNeckY - leftNeckY, rightNeckX - leftNeckX);
  const neckAngleDeg = (neckAngleRad * 180) / Math.PI;

  const jugularX = offsetX + 0.538 * renderedW;
  const jugularY = offsetY + 0.586 * renderedH;
  const dxJug = jugularX - neckX;
  const dyJug = jugularY - neckY;
  const localJugularDx =
    dxJug * Math.cos(neckAngleRad) + dyJug * Math.sin(neckAngleRad);
  const neckToClaviclePx = Math.max(
    neckSpanPx * 0.38,
    -dxJug * Math.sin(neckAngleRad) + dyJug * Math.cos(neckAngleRad)
  );
  const apexOffsetX = Number(
    Math.max(
      -0.34,
      Math.min(0.34, localJugularDx / Math.max(24, neckSpanPx * 0.5))
    ).toFixed(3)
  );
  const visibleBottomY = Math.min(offsetY + 0.90 * renderedH, safeH * 0.85);
  const maxVisibleDropPx = Math.max(
    neckToClaviclePx * 1.6,
    visibleBottomY - neckY
  );

  const pendantX = jugularX;
  const pendantY = offsetY + 0.595 * renderedH;
  const broochX = offsetX + 0.22 * renderedW;
  const broochY = offsetY + 0.635 * renderedH;

  return {
    neckXPct: (neckX / safeW) * 100,
    neckYPct: (neckY / safeH) * 100,
    leftNeckXPct: (leftNeckX / safeW) * 100,
    leftNeckYPct: (leftNeckY / safeH) * 100,
    rightNeckXPct: (rightNeckX / safeW) * 100,
    rightNeckYPct: (rightNeckY / safeH) * 100,
    neckWidthPx: neckSpanPx,
    neckAngleDeg: Number(neckAngleDeg.toFixed(2)),
    neckYaw: -0.1,
    jugularXPct: (jugularX / safeW) * 100,
    jugularYPct: (jugularY / safeH) * 100,
    neckToClaviclePx,
    apexOffsetX,
    maxVisibleDropPx,
    perspectiveScaleX: 1,
    pendantXPct: (pendantX / safeW) * 100,
    pendantYPct: (pendantY / safeH) * 100,
    broochXPct: (broochX / safeW) * 100,
    broochYPct: (broochY / safeH) * 100,
    pxPerMm: 2.45 * coverScale,
  };
}

/**
 * Unified studio wrist & hand metrics — delegates directly to computeStudioHandMetrics
 * on the upright bare hand + wrist studio model (studio_model_ring_hand_1797280994433.jpg).
 */
export function computeStudioBraceletWristMetrics(
  stageW: number,
  stageH: number
): StudioHandMetrics {
  return computeStudioHandMetrics(stageW, stageH);
}

/**
 * Computes exact rendered finger & wrist coordinates on the dedicated dorsal
 * ring studio model (studio_model_ring_hand_1797280994433.jpg, 896x1200, full-bleed cover).
 * Keeps all four finger proximal phalanges (index, middle, ring, pinky) calibrated
 * with anatomical widths and natural per-finger tilt angles.
 */
export function computeStudioHandMetrics(
  stageW: number,
  stageH: number
): StudioHandMetrics {
  const safeW = Math.max(1, stageW);
  const safeH = Math.max(1, stageH);

  const coverScale = Math.max(
    safeW / STUDIO_HAND_NATURAL_W,
    safeH / STUDIO_HAND_NATURAL_H
  );
  const renderedW = STUDIO_HAND_NATURAL_W * coverScale;
  const renderedH = STUDIO_HAND_NATURAL_H * coverScale;
  const offsetX = (safeW - renderedW) * STUDIO_HAND_OBJECT_POS_X;
  const offsetY = (safeH - renderedH) * STUDIO_HAND_OBJECT_POS_Y;

  const makeFinger = (
    nx: number,
    ny: number,
    widthFrac: number,
    angleDeg: number
  ): StudioFingerAnchor => ({
    xPct: ((offsetX + nx * renderedW) / safeW) * 100,
    yPct: ((offsetY + ny * renderedH) / safeH) * 100,
    widthPx: widthFrac * renderedW,
    angleDeg,
  });

  // Pixel-measured directly on studio_model_hand_extended_1797541306128.jpg (768x1376):
  // Строгая калибровка видимой ширины кожи проксимальной фаланги каждого пальца,
  // чтобы 3D-кольцо точно соответствовало толщине пальца и никогда не задевало соседние пальцы.
  const fingers: Record<RingFingerId, StudioFingerAnchor> = {
    index: makeFinger(0.392, 0.292, 0.089, -2.6),
    middle: makeFinger(0.498, 0.288, 0.085, -0.3),
    ring: makeFinger(0.59, 0.305, 0.08, 2.9),
    pinky: makeFinger(0.691, 0.328, 0.068, 8.7),
  };

  // Exact bare wrist calibration on studio_model_hand_extended_1797541306128.jpg (768x1376):
  // Skin-edge measured wrist center sits at (0.511, 0.658) with dorsal wrist span ~27.6% of width
  // (left skin contour ≈ 0.373, right ulnar contour ≈ 0.649) and a natural -1.2° forearm lean.
  const wristX = offsetX + 0.511 * renderedW;
  const wristY = offsetY + 0.658 * renderedH;
  const wristWidthPx = 0.276 * renderedW;
  const wristAngleDeg = -1.2;

  return {
    boxHeightRatio: STUDIO_HAND_BOX_HEIGHT_RATIO,
    objectPosY: STUDIO_HAND_OBJECT_POS_Y,
    wristX,
    wristY,
    wristXPct: (wristX / safeW) * 100,
    wristYPct: (wristY / safeH) * 100,
    wristWidthPx,
    wristAngleDeg,
    ringXPct: fingers.ring.xPct,
    ringYPct: fingers.ring.yPct,
    ringWidthPx: fingers.ring.widthPx,
    ringAngleDeg: fingers.ring.angleDeg,
    // Middle finger proximal phalanx ≈ 17.5 mm on a slender female hand
    pxPerMm: fingers.middle.widthPx / 17.5,
    fingers,
  };
}

/**
 * Finds the nearest finger (index/middle/ring/pinky) to a tap point in stage percentages (0..100).
 * Returns null if the tap is too far from all finger phalanges.
 */
export function findClosestFingerAtStagePct(
  tapXPct: number,
  tapYPct: number,
  fingers: Record<RingFingerId, { xPct: number; yPct: number }>,
  maxDistancePct = 15
): RingFingerId | null {
  let bestId: RingFingerId | null = null;
  let bestDist = maxDistancePct;
  const order: RingFingerId[] = ['index', 'middle', 'ring', 'pinky'];
  for (const id of order) {
    const pt = fingers[id];
    if (!pt) continue;
    // Slight vertical generosity along the finger shaft vs tighter horizontal separation between adjacent fingers
    const dx = tapXPct - pt.xPct;
    const dy = (tapYPct - pt.yPct) * 0.72;
    const dist = Math.hypot(dx, dy);
    if (dist < bestDist) {
      bestDist = dist;
      bestId = id;
    }
  }
  return bestId;
}

export interface PoseJewelryAnchors {
  neck: {
    xPct: number;
    yPct: number;
    rollDeg: number;
    pxPerMm: number;
    perspectiveScaleX: number;
    neckWidthPx: number;
    jugularXPct?: number;
    neckToClaviclePx?: number;
  };
  pendant: { xPct: number; yPct: number; rollDeg: number; pxPerMm: number; perspectiveScaleX: number };
  brooch: { xPct: number; yPct: number; rollDeg: number; pxPerMm: number; perspectiveScaleX: number };
}

export const AVERAGE_IPD_MM = 63;
export const AVERAGE_PALM_WIDTH_MM = 82;
export const AVERAGE_SHOULDER_WIDTH_MM = 380;

/**
 * Computes exact top-left drawing coordinates so that (anchorX, anchorY) inside
 * a transparent PNG aligns precisely with (targetX, targetY) on canvas or viewport.
 */
export function computeAnchoredBox(
  targetX: number,
  targetY: number,
  drawW: number,
  drawH: number,
  anchorX: number,
  anchorY: number
): AnchoredBox {
  return {
    drawX: targetX - anchorX * drawW,
    drawY: targetY - anchorY * drawH,
    drawW,
    drawH,
  };
}

/**
 * Базовые параметры адаптивного EMA-сглаживания для видеопотока CAMERA:
 * - При микро-дрожании (рука или голова на месте) используется мягкий minAlpha,
 *   чтобы украшение стояло стабильно как приклеенное, без нервной тряски.
 * - При быстром движении коэффициент плавно растёт до maxAlpha,
 *   чтобы не было «резинового» отставания от руки или лица.
 */
export interface AdaptiveEmaConfig {
  minAlpha: number;
  maxAlpha: number;
  /** Порог шума: ниже него действует максимальное сглаживание (minAlpha) */
  lowThreshold: number;
  /** Порог быстрого движения: выше него включается быстрый отклик (maxAlpha) */
  highThreshold: number;
}

export const CAMERA_EMA_TUNING: Record<
  'position' | 'earPosition' | 'angle' | 'size',
  AdaptiveEmaConfig
> = {
  // Координаты на сцене в % (0..100): шум ~0.25%, активное движение >= 3.2% за кадр
  position: { minAlpha: 0.16, maxAlpha: 0.62, lowThreshold: 0.25, highThreshold: 3.2 },
  // Специальный профиль для мочек ушей: в покое полностью убирает дрожание (<0.16%),
  // а при повороте/наклоне головы быстро догоняет точку прокола (до 0.74) без «залипания» в стороне
  earPosition: { minAlpha: 0.18, maxAlpha: 0.74, lowThreshold: 0.16, highThreshold: 2.2 },
  // Угол поворота в градусах: шум ~0.9°, быстрый поворот кисти/головы >= 11°
  angle: { minAlpha: 0.15, maxAlpha: 0.56, lowThreshold: 0.9, highThreshold: 11 },
  // Масштаб (толщина пальца/запястья/pxPerMm): сглаживаем мягче, чтобы украшение не «дышало»
  size: { minAlpha: 0.12, maxAlpha: 0.44, lowThreshold: 0.6, highThreshold: 8 },
};

/**
 * Exponential moving average (EMA) smoothing for scalar values.
 */
export function emaNumber(
  prev: number | undefined,
  next: number,
  alpha = 0.32
): number {
  if (prev === undefined || !Number.isFinite(prev) || alpha >= 0.99) return next;
  return prev + alpha * (next - prev);
}

/**
 * Shortest-arc EMA smoothing for angles in degrees (-180..180).
 */
export function emaAngleDeg(
  prev: number | undefined,
  next: number,
  alpha = 0.32
): number {
  if (prev === undefined || !Number.isFinite(prev) || alpha >= 0.99) return next;
  let diff = ((next - prev + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  return prev + alpha * diff;
}

/**
 * Exponential moving average (EMA) smoothing for 2D coordinates.
 */
export function emaPoint(
  prev: Point2D | undefined,
  next: Point2D,
  alpha = 0.32
): Point2D {
  if (!prev || alpha >= 0.99) return next;
  return {
    x: emaNumber(prev.x, next.x, alpha),
    y: emaNumber(prev.y, next.y, alpha),
  };
}

/**
 * Вычисляет адаптивный коэффициент EMA в зависимости от скорости изменения величины.
 * При `baseAlpha >= 0.99` (фото, снимок, переключение пальца) сглаживание отключается полностью (alpha = 1).
 */
export function computeAdaptiveEmaAlpha(
  deltaMagnitude: number,
  baseAlpha: number,
  cfg: AdaptiveEmaConfig
): number {
  if (baseAlpha >= 0.99) return 1;
  const span = Math.max(0.0001, cfg.highThreshold - cfg.lowThreshold);
  const t = Math.max(0, Math.min(1, (deltaMagnitude - cfg.lowThreshold) / span));
  // Гладкая S-кривая (smoothstep) — нет резкого скачка при переходе от покоя к движению
  const eased = t * t * (3 - 2 * t);
  const adaptive = cfg.minAlpha + (cfg.maxAlpha - cfg.minAlpha) * eased;
  // Мягко учитываем переданный baseAlpha как масштаб чувствительности
  const scale = Math.max(0.5, Math.min(1.4, baseAlpha / 0.32));
  return Math.max(0.08, Math.min(0.88, adaptive * scale));
}

export function adaptiveEmaNumber(
  prev: number | undefined,
  next: number,
  baseAlpha: number,
  cfg: AdaptiveEmaConfig = CAMERA_EMA_TUNING.size
): number {
  if (prev === undefined || !Number.isFinite(prev) || baseAlpha >= 0.99) return next;
  const alpha = computeAdaptiveEmaAlpha(Math.abs(next - prev), baseAlpha, cfg);
  return prev + alpha * (next - prev);
}

export function adaptiveEmaAngleDeg(
  prev: number | undefined,
  next: number,
  baseAlpha: number,
  cfg: AdaptiveEmaConfig = CAMERA_EMA_TUNING.angle
): number {
  if (prev === undefined || !Number.isFinite(prev) || baseAlpha >= 0.99) return next;
  let diff = ((next - prev + 540) % 360) - 180;
  if (diff < -180) diff += 360;
  const alpha = computeAdaptiveEmaAlpha(Math.abs(diff), baseAlpha, cfg);
  return prev + alpha * diff;
}

export function adaptiveEmaPoint(
  prev: Point2D | undefined,
  next: Point2D,
  baseAlpha: number,
  cfg: AdaptiveEmaConfig = CAMERA_EMA_TUNING.position,
  snapJumpThreshold = 13
): Point2D {
  if (!prev || baseAlpha >= 0.99) return next;
  const dist = Math.hypot(next.x - prev.x, next.y - prev.y);
  // Защита от «залипания» в стороне после резкого движения или повторного захвата лица
  if (dist >= snapJumpThreshold) return next;
  const alpha = computeAdaptiveEmaAlpha(dist, baseAlpha, cfg);
  return {
    x: prev.x + alpha * (next.x - prev.x),
    y: prev.y + alpha * (next.y - prev.y),
  };
}

/**
 * Computes pixel width for a jewelry sprite from real millimeter dimensions
 * and MediaPipe-derived pxPerMm (or a sensible fallback when mm is absent).
 */
export function computeSpriteWidthPx(params: {
  widthMm?: number | null;
  heightMm?: number | null;
  pxPerMm?: number | null;
  aspectRatio?: number;
  fallbackPx: number;
  minPx?: number;
  maxPx?: number;
}): number {
  const {
    widthMm,
    heightMm,
    pxPerMm,
    aspectRatio = 1,
    fallbackPx,
    minPx = 18,
    maxPx = 420,
  } = params;

  if (!pxPerMm || !Number.isFinite(pxPerMm) || pxPerMm <= 0) {
    return fallbackPx;
  }

  let computed = fallbackPx;
  if (widthMm && widthMm > 0) {
    computed = widthMm * pxPerMm;
  } else if (heightMm && heightMm > 0) {
    const heightPx = heightMm * pxPerMm;
    computed = heightPx / Math.max(0.25, aspectRatio);
  }

  return Math.max(minPx, Math.min(maxPx, computed));
}

/**
 * Computes physically accurate single-earring pixel width strictly from real millimeter height
 * (`heightMm`, defaulting to 22 mm when omitted), single-earring aspect ratio (H / W), and
 * anatomical `pxPerMm` so 6 mm studs appear tiny and 46 mm drops appear authentically long.
 */
export function computeEarringWidthPx(params: {
  widthMm?: number | null;
  heightMm?: number | null;
  pxPerMm: number;
  /** Single-earring natural height / natural width */
  spriteAspect?: number | null;
}): number {
  const { widthMm, heightMm, pxPerMm, spriteAspect } = params;
  const safePxPerMm =
    Number.isFinite(pxPerMm) && pxPerMm > 0 ? pxPerMm : 1.8;
  const aspect =
    spriteAspect && Number.isFinite(spriteAspect) && spriteAspect > 0.2
      ? Math.max(0.35, Math.min(8, spriteAspect))
      : 1.8;

  const minHeightMm = 4;
  const maxHeightMm = 110;
  const DEFAULT_HEIGHT_MM = 22;

  let hMm = heightMm && heightMm > 0 ? heightMm : 0;
  const wMm = widthMm && widthMm > 0 ? widthMm : 0;

  // If a tall vertical drop earring (aspect >= 1.35) had widthMm & heightMm accidentally swapped, swap back
  if (aspect >= 1.35 && wMm > 0 && hMm > 0 && wMm > hMm) {
    hMm = wMm;
  }

  const effectiveHeightMm =
    hMm > 0
      ? Math.max(minHeightMm, Math.min(maxHeightMm, hMm))
      : DEFAULT_HEIGHT_MM;

  const targetHeightPx = effectiveHeightMm * safePxPerMm;
  const targetWidthPx = targetHeightPx / aspect;
  return Math.max(5, Math.min(220, targetWidthPx));
}

/**
 * Вычисляет физически точную ширину кольца на сцене (в px) строго под ширину
 * выбранного пальца (`fingerWidthPx`) с аккуратным учётом реальных размеров изделия
 * (`widthMm` / `heightMm`, либо разумных значений по умолчанию), без искажения
 * пропорций и без «залипания» на завышенном масштабе.
 *
 * Учитывает оба формата каталожных размеров:
 * - `widthMm` в 14..28 мм (внешний диаметр / ширина кольца поперёк пальца)
 * - `widthMm` в 1.2..13.9 мм (ширина шинки / декоративной части вдоль пальца — частый формат Xuping)
 */
const PER_FINGER_RING_FIT: Record<
  RingFingerId,
  { base: number; min: number; max: number }
> = {
  // Реалистичный ювелирный зазор (+2%..+6.5% на толщину металлической шинки по бокам фаланги),
  // без «раздувания» и наползания на соседние пальцы
  middle: { base: 1.055, min: 1.025, max: 1.08 },
  index: { base: 1.048, min: 1.02, max: 1.075 },
  ring: { base: 1.042, min: 1.015, max: 1.068 },
  pinky: { base: 1.018, min: 0.995, max: 1.042 },
};

export function computeRingWidthPx(params: {
  /** Визуальная ширина кожи выбранной фаланги в пикселях на сцене */
  fingerWidthPx: number;
  /** Выбранный палец (Вказівний / Середній / Безіменний / Мізинець) */
  finger?: RingFingerId;
  widthMm?: number | null;
  heightMm?: number | null;
  pxPerMm?: number | null;
  /** Реальное соотношение сторон нормализованного спрайта (H / W) */
  spriteAspect?: number | null;
}): number {
  const { fingerWidthPx, finger = 'ring', widthMm, heightMm, spriteAspect } =
    params;
  const safeFingerPx =
    Number.isFinite(fingerWidthPx) && fingerWidthPx > 0 ? fingerWidthPx : 40;

  const fit = PER_FINGER_RING_FIT[finger] ?? PER_FINGER_RING_FIT.ring;

  const wMm =
    widthMm && Number.isFinite(widthMm) && widthMm > 0 ? widthMm : 0;
  const hMm =
    heightMm && Number.isFinite(heightMm) && heightMm > 0 ? heightMm : 0;

  // Базовый коэффициент обхвата строго для выбранного пальца (аккуратная ювелирная посадка)
  let wrapFactor = fit.base;

  if (wMm >= 14 && wMm <= 30) {
    // Задан внешний диаметр / ширина кольца поперёк пальца (по умолчанию ~18.5 мм)
    const rel = wMm / 18.5;
    wrapFactor = fit.base * Math.max(0.975, Math.min(1.02, 0.88 + 0.12 * rel));
  } else if (wMm > 0 && wMm < 14) {
    // Задана ширина шинки/декора в мм (тонкое 2 мм -> аккуратнее, массивное 10 мм -> чуть шире)
    const bandPresence = Math.max(0, Math.min(1, (wMm - 2) / 9));
    wrapFactor = fit.min + 0.006 + bandPresence * (fit.max - fit.min - 0.006);
    if (hMm >= 14 && hMm <= 30) {
      const outerRel = Math.max(0.98, Math.min(1.02, hMm / 18.5));
      wrapFactor *= 0.9 + 0.1 * outerRel;
    }
  } else if (hMm >= 14 && hMm <= 30) {
    const rel = hMm / 18.5;
    wrapFactor = fit.base * Math.max(0.975, Math.min(1.02, 0.88 + 0.12 * rel));
  } else if (hMm > 0 && hMm < 14) {
    const bandPresence = Math.max(0, Math.min(1, (hMm - 2) / 9));
    wrapFactor = fit.min + 0.006 + bandPresence * (fit.max - fit.min - 0.006);
  }

  // Для высоких коронок/солитеров аккуратно сдерживаем горизонтальный размер, чтобы декор не казался громоздким
  if (spriteAspect && Number.isFinite(spriteAspect) && spriteAspect > 0.9) {
    const tallDamp = Math.max(0.955, 1 - (spriteAspect - 0.9) * 0.06);
    wrapFactor *= tallDamp;
  }

  const clampedFactor = Math.max(fit.min, Math.min(fit.max, wrapFactor));
  return Math.max(16, Math.min(180, safeFingerPx * clampedFactor));
}

export interface BraceletWidthOptions {
  /** Real bracelet length in cm (e.g. 16..21 cm) to reflect snug vs relaxed radial clearance */
  lengthCm?: number | null;
  /** Real bracelet band width/thickness in mm (e.g. 2..18 mm) */
  widthMm?: number | null;
  /** Optional internal dev calibration overrides */
  calibration?: Partial<BraceletCalibrationConfig> | null;
}

/**
 * Computes physically realistic outer bracelet width across the wrist (in px),
 * taking into account actual wrist width, bracelet circumference/diameter (`lengthCm`),
 * link thickness (`widthMm`), and internal calibration settings without stretching the design.
 */
export function computeBraceletWidthPx(
  wristWidthPx: number,
  options?: BraceletWidthOptions
): number {
  const cal = {
    ...getBraceletCalibration(),
    ...(options?.calibration ?? {}),
  };
  const safeWristPx =
    Number.isFinite(wristWidthPx) && wristWidthPx > 0
      ? wristWidthPx * cal.wristWidthMultiplier
      : 72;

  // Radial clearance relative to wrist skin based on bracelet length (16 cm snug .. 20 cm relaxed)
  const lenCm =
    options?.lengthCm && Number.isFinite(options.lengthCm) && options.lengthCm > 10
      ? Math.max(14, Math.min(23, options.lengthCm))
      : 17.5;
  const lengthClearanceDelta = Math.max(-0.018, Math.min(0.036, (lenCm - 17.5) * 0.011));

  // Thicker cuffs/links add a tiny visual outer metal thickness (~1..2.5%)
  const bandMm =
    options?.widthMm && Number.isFinite(options.widthMm) && options.widthMm > 0
      ? Math.max(1.5, Math.min(24, options.widthMm))
      : 6;
  const thicknessBoost = Math.max(0, Math.min(0.028, (bandMm - 4) * 0.0016));

  const totalClearance = Math.max(
    1.03,
    Math.min(1.16, cal.clearanceRatio + lengthClearanceDelta + thicknessBoost)
  );
  return Math.max(
    36,
    Math.min(360, safeWristPx * totalClearance * cal.braceletScale)
  );
}

/**
 * Единая анатомическая формула ширины цепочки строго под ширину основания шеи (`neckWidthPx`),
 * без искажения от толщины звена в мм (`width_mm = 1..4 мм`).
 * Края цепочки прижимаются к контуру шеи без «задирания» в пустое пространство.
 */
export function computeChainWidthPx(params: {
  neckWidthPx: number;
  /** Реальное соотношение сторон спрайта цепочки (naturalHeight / naturalWidth) */
  spriteAspect?: number | null;
  /** Сохранённый в карточке товара базовый масштаб (`default_scale`) */
  productScale?: number | null;
}): number {
  const safeNeckPx =
    Number.isFinite(params.neckWidthPx) && params.neckWidthPx > 0
      ? params.neckWidthPx
      : 120;
  const aspect =
    params.spriteAspect &&
    Number.isFinite(params.spriteAspect) &&
    params.spriteAspect > 0.2
      ? Math.max(0.35, Math.min(3.5, params.spriteAspect))
      : 0.92;

  // Широкие горизонтальные/короткие цепочки прижимаем плотнее (0.98× ширины шеи),
  // чтобы верхние концы не торчали за контур шеи; глубокие U/V-цепочки получают 1.02–1.06×.
  const aspectFit = aspect < 0.72 ? 0.98 : aspect <= 1.25 ? 1.02 : 1.06;
  const savedScale =
    params.productScale &&
    Number.isFinite(params.productScale) &&
    params.productScale > 0
      ? Math.max(0.4, Math.min(2.2, params.productScale))
      : 1;

  return Math.max(44, Math.min(460, safeNeckPx * aspectFit * savedScale));
}

/**
 * Maps a normalized media coordinate (0..1) onto the rendered cover-fitted stage (0..100%).
 * Accounts for object-cover cropping and optional horizontal mirroring (front selfie camera).
 */
export function mapMediaLandmarkToStagePct(
  nx: number,
  ny: number,
  mediaW: number,
  mediaH: number,
  stageW: number,
  stageH: number,
  mirrored: boolean
): Point2D {
  if (mediaW <= 0 || mediaH <= 0 || stageW <= 0 || stageH <= 0) {
    return {
      x: (mirrored ? 1 - nx : nx) * 100,
      y: ny * 100,
    };
  }

  const coverScale = Math.max(stageW / mediaW, stageH / mediaH);
  const renderedW = mediaW * coverScale;
  const renderedH = mediaH * coverScale;
  const offsetX = (stageW - renderedW) / 2;
  const offsetY = (stageH - renderedH) / 2;

  const mx = mirrored ? 1 - nx : nx;
  const px = mx * renderedW + offsetX;
  const py = ny * renderedH + offsetY;

  return {
    x: (px / stageW) * 100,
    y: (py / stageH) * 100,
  };
}

/**
 * Extracts earring lobe anchors, neck/pendant/brooch anchors, yaw visibility,
 * and physical pxPerMm scale from 478 MediaPipe FaceLandmarker points.
 *
 * Key FaceLandmarker indices:
 * - Iris centers: 468 (left iris), 473 (right iris) -> IPD ≈ 63 mm
 * - Left ear tragus / lower lobe region: 234 & 177
 * - Right ear tragus / lower lobe region: 454 & 401
 * - Nose tip: 1, Chin: 152
 */
export function computeFaceJewelryAnchors(params: {
  landmarks: NormalizedLandmark[];
  mediaW: number;
  mediaH: number;
  stageW: number;
  stageH: number;
  mirrored: boolean;
  prev?: FaceJewelryAnchors | null;
  alpha?: number;
}): FaceJewelryAnchors | null {
  const {
    landmarks,
    mediaW,
    mediaH,
    stageW,
    stageH,
    mirrored,
    prev,
    alpha = 0.3,
  } = params;

  if (!landmarks || landmarks.length < 468) return null;

  const toPct = (pt: NormalizedLandmark) =>
    mapMediaLandmarkToStagePct(
      pt.x,
      pt.y,
      mediaW,
      mediaH,
      stageW,
      stageH,
      mirrored
    );

  // Interpupillary distance using iris centers 468 & 473 (fallback to eye centers 33/133 & 362/263)
  const leftIris =
    landmarks[468] ??
    ({
      x: (landmarks[33].x + landmarks[133].x) / 2,
      y: (landmarks[33].y + landmarks[133].y) / 2,
      z: ((landmarks[33].z ?? 0) + (landmarks[133].z ?? 0)) / 2,
    } as NormalizedLandmark);
  const rightIris =
    landmarks[473] ??
    ({
      x: (landmarks[362].x + landmarks[263].x) / 2,
      y: (landmarks[362].y + landmarks[263].y) / 2,
      z: ((landmarks[362].z ?? 0) + (landmarks[263].z ?? 0)) / 2,
    } as NormalizedLandmark);

  const leftIrisPct = toPct(leftIris);
  const rightIrisPct = toPct(rightIris);
  const leftOuterEyePct = toPct(landmarks[33] ?? leftIris);
  const rightOuterEyePct = toPct(landmarks[263] ?? rightIris);

  // Стабильный угол наклона головы (roll): смешиваем линию зрачков (70%) и внешних уголков глаз (30%),
  // чтобы моргание не давало ложных рывков наклона
  const normalizeRoll = (rad: number) => {
    let deg = (rad * 180) / Math.PI;
    if (deg > 90) deg -= 180;
    if (deg < -90) deg += 180;
    return deg;
  };
  const irisRollDeg = normalizeRoll(
    Math.atan2(
      ((rightIrisPct.y - leftIrisPct.y) / 100) * stageH,
      ((rightIrisPct.x - leftIrisPct.x) / 100) * stageW
    )
  );
  const cornerRollDeg = normalizeRoll(
    Math.atan2(
      ((rightOuterEyePct.y - leftOuterEyePct.y) / 100) * stageH,
      ((rightOuterEyePct.x - leftOuterEyePct.x) / 100) * stageW
    )
  );
  const rawRollDeg = Math.max(
    -45,
    Math.min(45, irisRollDeg * 0.7 + cornerRollDeg * 0.3)
  );

  // Ключевые точки лица для расчёта локальной 3D-системы координат (roll / yaw / pitch)
  const forehead = landmarks[10] ?? landmarks[168] ?? leftIris;
  const nose = landmarks[1];
  const chin = landmarks[152];
  const leftTragus = landmarks[234];
  const rightTragus = landmarks[454];
  // 93 / 323 — внешний нижний контур уха под козелком; 132 / 361 (fallback 177 / 401) — нижняя граница мочки
  const leftOuterLower = landmarks[93] ?? leftTragus;
  const rightOuterLower = landmarks[323] ?? rightTragus;
  const leftEarBase = landmarks[132] ?? landmarks[177] ?? leftOuterLower;
  const rightEarBase = landmarks[361] ?? landmarks[401] ?? rightOuterLower;

  // Локальный ортонормированный базис головы в координатах кадра:
  // latU — ось «левое ухо -> правое ухо», downU — строго перпендикулярно вниз к подбородку
  const latDx = rightTragus.x - leftTragus.x;
  const latDy = rightTragus.y - leftTragus.y;
  const faceSpan = Math.max(0.02, Math.hypot(latDx, latDy));
  const latUx = latDx / faceSpan;
  const latUy = latDy / faceSpan;
  let downUx = -latUy;
  let downUy = latUx;
  if (downUy < 0) {
    downUx = -downUx;
    downUy = -downUy;
  }

  const midTragusX = (leftTragus.x + rightTragus.x) * 0.5;
  const midTragusY = (leftTragus.y + rightTragus.y) * 0.5;

  // Roll-инвариантный 3D yaw: проекция носа на локальную ось latU + 3D-глубина Z козелков (234 vs 454)
  // yawRatio > 0: голова повёрнута вправо (левое ухо ближе к камере, правое отворачивается)
  const noseProjLat =
    ((nose.x - midTragusX) * latUx + (nose.y - midTragusY) * latUy) /
    (faceSpan * 0.5);
  const hasTragusZ =
    typeof leftTragus.z === 'number' && typeof rightTragus.z === 'number';
  const depthYaw = hasTragusZ
    ? Math.max(
        -1,
        Math.min(
          1,
          ((rightTragus.z as number) - (leftTragus.z as number)) /
            Math.max(0.06, faceSpan * 0.85)
        )
      )
    : 0;
  const rawYaw = Math.max(
    -1,
    Math.min(1, hasTragusZ ? noseProjLat * 0.72 + depthYaw * 0.28 : noseProjLat)
  );
  const yawRatio = adaptiveEmaNumber(prev?.yawRatio, rawYaw, alpha, {
    minAlpha: 0.18,
    maxAlpha: 0.62,
    lowThreshold: 0.018,
    highThreshold: 0.18,
  });

  // Roll-инвариантный 3D pitch: положение носа относительно линии ушей вдоль локальной оси downU + 3D Z (лоб vs подбородок)
  // pitchRatio > 0: подбородок поднят (взгляд вверх); pitchRatio < 0: подбородок опущен (взгляд вниз)
  const faceVertSpan = Math.max(
    0.03,
    (chin.x - forehead.x) * downUx + (chin.y - forehead.y) * downUy
  );
  const earToNoseDown =
    ((nose.x - midTragusX) * downUx + (nose.y - midTragusY) * downUy) /
    faceVertSpan;
  const hasVertZ =
    typeof forehead.z === 'number' && typeof chin.z === 'number';
  const depthPitch = hasVertZ
    ? Math.max(
        -0.65,
        Math.min(
          0.65,
          ((forehead.z as number) - (chin.z as number)) /
            Math.max(0.06, faceVertSpan * 0.85)
        )
      )
    : 0;
  const rawPitchFrom2D = (0.045 - earToNoseDown) * 1.45;
  const rawPitch = Math.max(
    -0.65,
    Math.min(
      0.65,
      hasVertZ ? rawPitchFrom2D * 0.66 + depthPitch * 0.34 : rawPitchFrom2D
    )
  );
  const pitchRatio = adaptiveEmaNumber(prev?.pitchRatio, rawPitch, alpha, {
    minAlpha: 0.16,
    maxAlpha: 0.56,
    lowThreshold: 0.018,
    highThreshold: 0.16,
  });

  // Компенсация перспективного сжатия IPD при повороте головы (yaw),
  // чтобы серьги НЕ уменьшались при повороте лица вполоборота
  const ipdPx = Math.hypot(
    ((rightIrisPct.x - leftIrisPct.x) / 100) * stageW,
    ((rightIrisPct.y - leftIrisPct.y) / 100) * stageH
  );
  const yawCosComp = Math.max(
    0.74,
    Math.sqrt(Math.max(0.54, 1 - Math.min(0.68, rawYaw * rawYaw * 0.72)))
  );
  const rawPxPerMm =
    ipdPx > 12 ? ipdPx / yawCosComp / AVERAGE_IPD_MM : 1.4;

  // Экранные координаты для шеи / кулона / броши
  const nosePct = toPct(nose);
  const leftTragusPct = toPct(leftTragus);
  const rightTragusPct = toPct(rightTragus);
  const chinPct = toPct(chin);
  const eyeMidY = (leftIrisPct.y + rightIrisPct.y) / 2;
  const earMidPctX = (leftTragusPct.x + rightTragusPct.x) / 2;
  const earSpanPctX = Math.max(4, Math.abs(rightTragusPct.x - leftTragusPct.x));
  const screenTurnX = Math.max(
    -1,
    Math.min(1, (nosePct.x - earMidPctX) / (earSpanPctX * 0.52))
  );

  // Видимость дальнего уха с гистерезисом (исключает мерцание на границе поворота) + плавное затухание opacity
  const YAW_HIDE_THRESHOLD = 0.38;
  const YAW_SHOW_THRESHOLD = 0.31;
  const leftEarVisible =
    prev?.leftEar.visible === false
      ? yawRatio > -YAW_SHOW_THRESHOLD
      : yawRatio > -YAW_HIDE_THRESHOLD;
  const rightEarVisible =
    prev?.rightEar.visible === false
      ? yawRatio < YAW_SHOW_THRESHOLD
      : yawRatio < YAW_HIDE_THRESHOLD;

  const rawLeftOpacity = !leftEarVisible
    ? 0
    : yawRatio < -0.24
      ? Math.max(0, Math.min(1, (YAW_HIDE_THRESHOLD + yawRatio) / 0.14))
      : 1;
  const rawRightOpacity = !rightEarVisible
    ? 0
    : yawRatio > 0.24
      ? Math.max(0, Math.min(1, (YAW_HIDE_THRESHOLD - yawRatio) / 0.14))
      : 1;

  // Перспектива по горизонтали (yaw), по вертикали (pitch) и глубина (ближнее ухо чуть крупнее дальнего)
  const leftPerspectiveX =
    yawRatio < 0
      ? Math.max(0.6, 1 - Math.max(0, -yawRatio - 0.06) * 0.96)
      : Math.max(0.92, 1 - Math.max(0, yawRatio - 0.16) * 0.14);
  const rightPerspectiveX =
    yawRatio > 0
      ? Math.max(0.6, 1 - Math.max(0, yawRatio - 0.06) * 0.96)
      : Math.max(0.92, 1 - Math.max(0, -yawRatio - 0.16) * 0.14);
  const rawEarPerspectiveY = Math.max(
    0.85,
    Math.min(1, 1 - Math.max(0, Math.abs(pitchRatio) - 0.12) * 0.28)
  );
  const rawLeftDepthScale = Math.max(0.93, Math.min(1.07, 1 + yawRatio * 0.085));
  const rawRightDepthScale = Math.max(0.93, Math.min(1.07, 1 - yawRatio * 0.085));

  // Точная анатомическая привязка точки прокола мочки уха в локальной системе головы (latU, downU):
  // - При наклоне головы (roll) точка прокола вращается жёстко вместе с мочкой, не съезжая вбок.
  // - При повороте (yaw) ближнее ухо остаётся на внешней кромке мочки, а дальнее аккуратно прижимается к контуру.
  // - При кивке (pitch) компенсируется вертикальный сдвиг мочки относительно линии челюсти.
  const leftRawDrop =
    (leftEarBase.x - leftTragus.x) * downUx +
    (leftEarBase.y - leftTragus.y) * downUy;
  const rightRawDrop =
    (rightEarBase.x - rightTragus.x) * downUx +
    (rightEarBase.y - rightTragus.y) * downUy;

  const pitchDropShift =
    pitchRatio >= 0
      ? pitchRatio * faceSpan * 0.026
      : pitchRatio * faceSpan * 0.02;

  const leftLobeDrop =
    Math.max(faceSpan * 0.085, Math.min(faceSpan * 0.185, leftRawDrop * 0.74)) +
    pitchDropShift;
  const rightLobeDrop =
    Math.max(faceSpan * 0.085, Math.min(faceSpan * 0.185, rightRawDrop * 0.74)) +
    pitchDropShift;

  const leftOutward =
    yawRatio >= 0
      ? faceSpan * (0.042 + 0.012 * Math.min(1, yawRatio))
      : faceSpan * (0.036 * leftPerspectiveX);
  const rightOutward =
    yawRatio <= 0
      ? faceSpan * (0.042 + 0.012 * Math.min(1, -yawRatio))
      : faceSpan * (0.036 * rightPerspectiveX);

  const leftBaseX = leftTragus.x * 0.56 + leftOuterLower.x * 0.44;
  const leftBaseY = leftTragus.y * 0.56 + leftOuterLower.y * 0.44;
  const rightBaseX = rightTragus.x * 0.56 + rightOuterLower.x * 0.44;
  const rightBaseY = rightTragus.y * 0.56 + rightOuterLower.y * 0.44;

  const leftLobeNorm: NormalizedLandmark = {
    x: leftBaseX - latUx * leftOutward + downUx * leftLobeDrop,
    y: leftBaseY - latUy * leftOutward + downUy * leftLobeDrop,
  };
  const rightLobeNorm: NormalizedLandmark = {
    x: rightBaseX + latUx * rightOutward + downUx * rightLobeDrop,
    y: rightBaseY + latUy * rightOutward + downUy * rightLobeDrop,
  };

  const leftLobeRaw = toPct(leftLobeNorm);
  const rightLobeRaw = toPct(rightLobeNorm);

  // Выделенное адаптивное EMA для мочек ушей (стабильность в покое + мгновенный отклик + snap-guard при возврате)
  const leftSmoothed = adaptiveEmaPoint(
    prev?.leftEar.visible ? { x: prev.leftEar.xPct, y: prev.leftEar.yPct } : undefined,
    leftLobeRaw,
    alpha,
    CAMERA_EMA_TUNING.earPosition,
    12
  );
  const rightSmoothed = adaptiveEmaPoint(
    prev?.rightEar.visible ? { x: prev.rightEar.xPct, y: prev.rightEar.yPct } : undefined,
    rightLobeRaw,
    alpha,
    CAMERA_EMA_TUNING.earPosition,
    12
  );

  // Neck, pendant, and brooch positions:
  // Compensate for chin parallax on head yaw (chin juts ahead of throat axis)
  // and vertical chin lift/tuck on head pitch so chains follow the collarbone line naturally.
  const faceHalfHeightPct = Math.max(6, Math.abs(chinPct.y - eyeMidY));
  const neckPerspectiveScaleX = Math.max(
    0.68,
    1 - Math.max(0, Math.abs(yawRatio) - 0.05) * 0.52
  );
  const neckCenterX =
    chinPct.x * 0.78 +
    earMidPctX * 0.22 -
    screenTurnX * faceHalfHeightPct * 0.08;
  const pitchYAdjust =
    pitchRatio >= 0
      ? pitchRatio * faceHalfHeightPct * 0.34
      : pitchRatio * faceHalfHeightPct * 0.2;

  const neckRaw: Point2D = {
    x: Math.max(8, Math.min(92, neckCenterX)),
    y: Math.max(
      14,
      Math.min(88, chinPct.y + faceHalfHeightPct * 0.5 + pitchYAdjust)
    ),
  };
  const pendantRaw: Point2D = {
    x: Math.max(8, Math.min(92, neckCenterX - screenTurnX * faceHalfHeightPct * 0.03)),
    y: Math.max(
      16,
      Math.min(90, chinPct.y + faceHalfHeightPct * 0.96 + pitchYAdjust * 0.9)
    ),
  };
  const broochRaw: Point2D = {
    x: Math.max(
      10,
      Math.min(
        90,
        neckCenterX -
          faceHalfHeightPct * 0.88 * neckPerspectiveScaleX -
          screenTurnX * faceHalfHeightPct * 0.14
      )
    ),
    y: Math.max(
      18,
      Math.min(90, chinPct.y + faceHalfHeightPct * 1.32 + pitchYAdjust * 0.75)
    ),
  };

  const neckSmoothed = adaptiveEmaPoint(
    prev ? { x: prev.neck.xPct, y: prev.neck.yPct } : undefined,
    neckRaw,
    alpha
  );
  const pendantSmoothed = adaptiveEmaPoint(
    prev ? { x: prev.pendant.xPct, y: prev.pendant.yPct } : undefined,
    pendantRaw,
    alpha
  );
  const broochSmoothed = adaptiveEmaPoint(
    prev ? { x: prev.brooch.xPct, y: prev.brooch.yPct } : undefined,
    broochRaw,
    alpha
  );

  // Для угла наклона головы используем кратчайшую дугу (adaptiveEmaAngleDeg), для масштаба — плавный size-профиль
  const headRollDeg = adaptiveEmaAngleDeg(prev?.headRollDeg, rawRollDeg, alpha);
  const pxPerMm = adaptiveEmaNumber(prev?.pxPerMm, rawPxPerMm, alpha, {
    ...CAMERA_EMA_TUNING.size,
    lowThreshold: 0.04,
    highThreshold: 0.45,
  });
  const smoothedNeckScaleX = adaptiveEmaNumber(
    prev?.neck.perspectiveScaleX,
    neckPerspectiveScaleX,
    alpha,
    { minAlpha: 0.15, maxAlpha: 0.5, lowThreshold: 0.015, highThreshold: 0.14 }
  );
  const smoothedLeftPerspX = adaptiveEmaNumber(
    prev?.leftEar.perspectiveScaleX,
    leftPerspectiveX,
    alpha,
    { minAlpha: 0.18, maxAlpha: 0.56, lowThreshold: 0.015, highThreshold: 0.14 }
  );
  const smoothedRightPerspX = adaptiveEmaNumber(
    prev?.rightEar.perspectiveScaleX,
    rightPerspectiveX,
    alpha,
    { minAlpha: 0.18, maxAlpha: 0.56, lowThreshold: 0.015, highThreshold: 0.14 }
  );
  const smoothedEarPerspY = adaptiveEmaNumber(
    prev?.leftEar.perspectiveScaleY,
    rawEarPerspectiveY,
    alpha,
    { minAlpha: 0.16, maxAlpha: 0.5, lowThreshold: 0.012, highThreshold: 0.1 }
  );
  const smoothedLeftDepth = adaptiveEmaNumber(
    prev?.leftEar.depthScale,
    rawLeftDepthScale,
    alpha,
    { minAlpha: 0.16, maxAlpha: 0.48, lowThreshold: 0.008, highThreshold: 0.08 }
  );
  const smoothedRightDepth = adaptiveEmaNumber(
    prev?.rightEar.depthScale,
    rawRightDepthScale,
    alpha,
    { minAlpha: 0.16, maxAlpha: 0.48, lowThreshold: 0.008, highThreshold: 0.08 }
  );
  const smoothedLeftOpacity = adaptiveEmaNumber(
    prev?.leftEar.opacity,
    rawLeftOpacity,
    alpha,
    { minAlpha: 0.25, maxAlpha: 0.72, lowThreshold: 0.02, highThreshold: 0.25 }
  );
  const smoothedRightOpacity = adaptiveEmaNumber(
    prev?.rightEar.opacity,
    rawRightOpacity,
    alpha,
    { minAlpha: 0.25, maxAlpha: 0.72, lowThreshold: 0.02, highThreshold: 0.25 }
  );

  // Подвесные серьги удерживаются гравитацией почти вертикально, а пусеты (гвоздики) повторяют наклон ушной мочки
  const earGravityRoll = Math.max(-10, Math.min(10, headRollDeg * 0.14));
  const earStudRoll = Math.max(-28, Math.min(28, headRollDeg * 0.82));

  return {
    leftEar: {
      xPct: leftSmoothed.x,
      yPct: leftSmoothed.y,
      visible: leftEarVisible,
      opacity: leftEarVisible ? smoothedLeftOpacity : 0,
      rollDeg: earGravityRoll,
      headRollDeg: earStudRoll,
      perspectiveScaleX: smoothedLeftPerspX,
      perspectiveScaleY: smoothedEarPerspY,
      depthScale: smoothedLeftDepth,
    },
    rightEar: {
      xPct: rightSmoothed.x,
      yPct: rightSmoothed.y,
      visible: rightEarVisible,
      opacity: rightEarVisible ? smoothedRightOpacity : 0,
      rollDeg: earGravityRoll,
      headRollDeg: earStudRoll,
      perspectiveScaleX: smoothedRightPerspX,
      perspectiveScaleY: smoothedEarPerspY,
      depthScale: smoothedRightDepth,
    },
    neck: {
      xPct: neckSmoothed.x,
      yPct: neckSmoothed.y,
      rollDeg: headRollDeg * 0.55,
      perspectiveScaleX: smoothedNeckScaleX,
      neckWidthPx: Math.max(
        56,
        Math.min(stageW * 0.64, pxPerMm * 124)
      ),
      neckYaw: Math.max(-0.28, Math.min(0.28, yawRatio * 0.36)),
      jugularXPct: pendantSmoothed.x,
      neckToClaviclePx: Math.max(
        26,
        Math.min(
          stageH * 0.28,
          Math.abs((pendantSmoothed.y - neckSmoothed.y) / 100) * stageH
        )
      ),
    },
    pendant: {
      xPct: pendantSmoothed.x,
      yPct: pendantSmoothed.y,
      rollDeg: headRollDeg * 0.35,
      perspectiveScaleX: Math.max(0.74, smoothedNeckScaleX * 1.04),
    },
    brooch: {
      xPct: broochSmoothed.x,
      yPct: broochSmoothed.y,
      rollDeg: headRollDeg * 0.2,
      perspectiveScaleX: smoothedNeckScaleX,
    },
    pxPerMm,
    headRollDeg,
    yawRatio,
    pitchRatio,
  };
}

const RING_FINGER_JOINTS: Record<
  RingFingerId,
  {
    mcp: number;
    pip: number;
    neighborA: number;
    neighborB: number;
    widthRatio: number;
    knuckleWeight: number;
    seatBias: number;
  }
> = {
  // В MediaPipe HandLandmarker точка MCP — это костяшка на тыльной стороне кисти (ниже межпальцевой перепонки),
  // поэтому комфортная посадка кольца на нижней части видимой фаланги приходится на ~41–45% пути MCP -> PIP.
  // Безымянный палец (13 -> 14)
  ring: {
    mcp: 13,
    pip: 14,
    neighborA: 9,
    neighborB: 17,
    widthRatio: 0.184,
    knuckleWeight: 0.64,
    seatBias: 0.43,
  },
  // Средний палец (9 -> 10) — самый широкий
  middle: {
    mcp: 9,
    pip: 10,
    neighborA: 5,
    neighborB: 13,
    widthRatio: 0.205,
    knuckleWeight: 0.69,
    seatBias: 0.41,
  },
  // Указательный палец (5 -> 6) — чуть уже среднего
  index: {
    mcp: 5,
    pip: 6,
    neighborA: 9,
    neighborB: 9,
    widthRatio: 0.198,
    knuckleWeight: 0.67,
    seatBias: 0.42,
  },
  // Мизинец (17 -> 18) — заметно более тонкий и изящный
  pinky: {
    mcp: 17,
    pip: 18,
    neighborA: 13,
    neighborB: 13,
    widthRatio: 0.142,
    knuckleWeight: 0.51,
    seatBias: 0.45,
  },
};

/**
 * Извлекает точные якоря для кольца (по фаланге выбранного пальца) и браслета
 * (по оси и ширине запястья) из 21 точки MediaPipe HandLandmarker.
 */
export function computeHandJewelryAnchors(params: {
  landmarks: NormalizedLandmark[];
  mediaW: number;
  mediaH: number;
  stageW: number;
  stageH: number;
  mirrored: boolean;
  ringFinger?: RingFingerId;
  prev?: HandJewelryAnchors | null;
  alpha?: number;
  /** Optional image-measured wrist silhouette profile to fuse real skin edges with landmarks */
  wristSilhouette?: WristSilhouetteProfile | null;
}): HandJewelryAnchors | null {
  const {
    landmarks,
    mediaW,
    mediaH,
    stageW,
    stageH,
    mirrored,
    ringFinger = 'ring',
    prev,
    alpha = 0.34,
    wristSilhouette = null,
  } = params;

  if (!landmarks || landmarks.length < 21) return null;

  const toPct = (pt: NormalizedLandmark) =>
    mapMediaLandmarkToStagePct(
      pt.x,
      pt.y,
      mediaW,
      mediaH,
      stageW,
      stageH,
      mirrored
    );

  const distPx = (a: Point2D, b: Point2D) =>
    Math.hypot(
      ((b.x - a.x) / 100) * stageW,
      ((b.y - a.y) / 100) * stageH
    );

  // Базовая ширина ладони между костяшками указательного (5) и мизинца (17) ≈ 82 мм
  const indexMcp = toPct(landmarks[5]);
  const midMcp = toPct(landmarks[9]);
  const ringMcpPt = toPct(landmarks[13]);
  const pinkyMcp = toPct(landmarks[17]);
  const palmPx = distPx(indexMcp, pinkyMcp);
  const rawPxPerMm = palmPx > 14 ? palmPx / AVERAGE_PALM_WIDTH_MM : 1.5;

  // Оценка поворота кисти боком по глубине Z (5 vs 17) — для естественного сжатия ширины
  const palmDepthDelta = Math.abs(
    (landmarks[5].z ?? 0) - (landmarks[17].z ?? 0)
  );
  const rawHandPerspectiveX = Math.max(
    0.78,
    1 - Math.max(0, palmDepthDelta - 0.035) * 1.45
  );

  // --- 1. КОЛЬЦО: координаты всех 4 пальцев + точная ось, угол и ширина выбранной проксимальной фаланги ---
  const computeFingerSeat = (id: RingFingerId): Point2D => {
    const spec = RING_FINGER_JOINTS[id];
    const m = toPct(landmarks[spec.mcp]);
    const p = toPct(landmarks[spec.pip]);
    const wPip = spec.seatBias;
    const wMcp = 1 - wPip;
    return {
      x: m.x * wMcp + p.x * wPip,
      y: m.y * wMcp + p.y * wPip,
    };
  };

  const allFingers: Record<RingFingerId, { xPct: number; yPct: number }> = {
    index: (() => {
      const pt = computeFingerSeat('index');
      return { xPct: pt.x, yPct: pt.y };
    })(),
    middle: (() => {
      const pt = computeFingerSeat('middle');
      return { xPct: pt.x, yPct: pt.y };
    })(),
    ring: (() => {
      const pt = computeFingerSeat('ring');
      return { xPct: pt.x, yPct: pt.y };
    })(),
    pinky: (() => {
      const pt = computeFingerSeat('pinky');
      return { xPct: pt.x, yPct: pt.y };
    })(),
  };

  const fingerSpec = RING_FINGER_JOINTS[ringFinger] ?? RING_FINGER_JOINTS.ring;
  const fMcp = toPct(landmarks[fingerSpec.mcp]);
  const fPip = toPct(landmarks[fingerSpec.pip]);

  // Позиция кольца на нижней-средней части проксимальной фаланги (ближе к основанию пальца)
  const ringRaw: Point2D = {
    x: allFingers[ringFinger].xPct,
    y: allFingers[ringFinger].yPct,
  };

  // Угол строго поперёк выбранной фаланги (MCP -> PIP + 90°), нормализованный в [-90°, +90°],
  // чтобы верхняя часть кольца (камень/коронка) не переворачивалась вверх ногами
  let ringAngle =
    (Math.atan2(
      ((fPip.y - fMcp.y) / 100) * stageH,
      ((fPip.x - fMcp.x) / 100) * stageW
    ) *
      180) /
      Math.PI +
    90;
  while (ringAngle > 90) ringAngle -= 180;
  while (ringAngle < -90) ringAngle += 180;

  // Оценка реальной толщины выбранной фаланги в кадре: комбинируем расстояние между соседними
  // костяшками с анатомическим коэффициентом конкретного пальца, долей ширины ладони и длиной фаланги
  const neighborA = toPct(landmarks[fingerSpec.neighborA]);
  const neighborB = toPct(landmarks[fingerSpec.neighborB]);
  const knuckleSpanPx =
    fingerSpec.neighborA === fingerSpec.neighborB
      ? distPx(fMcp, neighborA)
      : (distPx(fMcp, neighborA) + distPx(fMcp, neighborB)) * 0.5;
  const phalanxLenPx = distPx(fMcp, fPip);
  const widthFromKnuckles = knuckleSpanPx * fingerSpec.knuckleWeight;
  const widthFromPalm = palmPx * fingerSpec.widthRatio;
  const widthFromPhalanx =
    phalanxLenPx * (ringFinger === 'pinky' ? 0.39 : 0.45);
  const blendedFingerPx =
    widthFromKnuckles * 0.42 + widthFromPalm * 0.4 + widthFromPhalanx * 0.18;

  // Физический предохранитель в CAMERA/PHOTO: реальная ширина пальца не может превышать
  // 90% расстояния до ближайшего соседнего пальца (иначе кольцо заденет соседний палец),
  // а также разумный предел относительно ширины экрана (24% stageW)
  const neighborFingerIds: Record<RingFingerId, RingFingerId[]> = {
    index: ['middle'],
    middle: ['index', 'ring'],
    ring: ['middle', 'pinky'],
    pinky: ['ring'],
  };
  let minNeighborGapPx = Infinity;
  for (const nId of neighborFingerIds[ringFinger]) {
    const nPt = allFingers[nId];
    if (!nPt) continue;
    const gapPx = distPx(ringRaw, { x: nPt.xPct, y: nPt.yPct });
    if (gapPx > 12 && gapPx < minNeighborGapPx) {
      minNeighborGapPx = gapPx;
    }
  }
  const maxSafeFingerPx = Math.min(
    165,
    Math.max(44, stageW * 0.24),
    Number.isFinite(minNeighborGapPx) ? minNeighborGapPx * 0.9 : 165
  );
  const rawFingerWidthPx = Math.max(
    14,
    Math.min(maxSafeFingerPx, blendedFingerPx)
  );

  // --- 2. БРАСЛЕТ 2.0: 3D-ориентация, анатомическая ширина запястья и слияние с силуэтом кожи ---
  const wrist = toPct(landmarks[0]);
  const thumbCmc = toPct(landmarks[1]);
  const thumbMcp = toPct(landmarks[2]);

  // Центр костяшек (указательный 5, средний 9, безымянный 13) даёт истинную ось кисть-предплечье
  // без перекоса на опущенную костяшку мизинца (17)
  const knuckleCenterX =
    indexMcp.x * 0.3 + midMcp.x * 0.45 + ringMcpPt.x * 0.25;
  const knuckleCenterY =
    indexMcp.y * 0.3 + midMcp.y * 0.45 + ringMcpPt.y * 0.25;

  const axisDxPx = ((knuckleCenterX - wrist.x) / 100) * stageW;
  const axisDyPx = ((knuckleCenterY - wrist.y) / 100) * stageH;
  const palmLenPx = Math.max(16, Math.hypot(axisDxPx, axisDyPx));
  // Unit vector along forearm->knuckles axis and perpendicular cross-wrist axis
  const axisUx = axisDxPx / palmLenPx;
  const axisUy = axisDyPx / palmLenPx;
  const crossUx = -axisUy;
  const crossUy = axisUx;

  // Сдвигаем точку браслета на ~12% ниже складки запястья в сторону предплечья
  // и слегка балансируем центр между стороной большого пальца (1) и мизинца (17)
  const radialToUlnarBiasX = (pinkyMcp.x - thumbCmc.x) * 0.025;
  const radialToUlnarBiasY = (pinkyMcp.y - thumbCmc.y) * 0.025;
  let wristShifted: Point2D = {
    x: wrist.x + (wrist.x - knuckleCenterX) * 0.12 + radialToUlnarBiasX,
    y: wrist.y + (wrist.y - knuckleCenterY) * 0.12 + radialToUlnarBiasY,
  };

  let wristAngle = (Math.atan2(axisDyPx, axisDxPx) * 180) / Math.PI + 90;
  // Нормализуем в [-90°, +90°], чтобы браслет всегда сидел в правильной ориентации поперёк запястья
  while (wristAngle > 90) wristAngle -= 180;
  while (wristAngle < -90) wristAngle += 180;

  // Signed 3D hand yaw (rotation around forearm axis) from landmarks 5 (index MCP) vs 17 (pinky MCP)
  const signedPalmDepthZ = (landmarks[5].z ?? 0) - (landmarks[17].z ?? 0);
  const mirrorSign = mirrored ? -1 : 1;
  const rawWristYawDeg = Math.max(
    -38,
    Math.min(38, signedPalmDepthZ * 310 * mirrorSign)
  );

  // Signed 3D wrist pitch (hand tilted toward/away from camera) from wrist (0) vs middle MCP (9)
  const wristToKnuckleZ = (landmarks[9].z ?? 0) - (landmarks[0].z ?? 0);
  const rawWristPitchDeg = Math.max(
    -26,
    Math.min(26, -wristToKnuckleZ * 260)
  );

  // Multi-landmark anatomical wrist width estimation (instead of relying solely on palmPx):
  // 1) Metacarpal palm width (5 <-> 17) projected perpendicular to forearm axis
  const palmSpanCrossPx = Math.abs(
    (((pinkyMcp.x - indexMcp.x) / 100) * stageW) * crossUx +
      (((pinkyMcp.y - indexMcp.y) / 100) * stageH) * crossUy
  );
  // 2) Carpal base span (thumb CMC 1 <-> pinky MCP 17) projected across wrist
  const carpalSpanCrossPx = Math.abs(
    (((pinkyMcp.x - thumbCmc.x) / 100) * stageW) * crossUx +
      (((pinkyMcp.y - thumbCmc.y) / 100) * stageH) * crossUy
  );
  // 3) Mid-base span (thumb MCP 2 <-> ring MCP 13) projected across wrist
  const midBaseCrossPx = Math.abs(
    (((ringMcpPt.x - thumbMcp.x) / 100) * stageW) * crossUx +
      (((ringMcpPt.y - thumbMcp.y) / 100) * stageH) * crossUy
  );

  // Yaw-aware elliptical wrist apparent width: turning wrist slightly narrows projected width
  // down to the wrist's minor axis (~0.66 of dorsal width), never collapsing to zero.
  const yawRad = (rawWristYawDeg * Math.PI) / 180;
  const wristDepthRatio = 0.66;
  const ellipseProjectedRatio = Math.sqrt(
    Math.cos(yawRad) * Math.cos(yawRad) +
      wristDepthRatio * wristDepthRatio * Math.sin(yawRad) * Math.sin(yawRad)
  );

  const fromPalm = Math.max(palmPx, palmSpanCrossPx) * 0.68;
  const fromCarpal = carpalSpanCrossPx > 14 ? carpalSpanCrossPx * 0.72 : fromPalm;
  const fromMidBase = midBaseCrossPx > 14 ? midBaseCrossPx * 0.78 : fromPalm;
  const anatomicalWristPx =
    (fromPalm * 0.48 + fromCarpal * 0.34 + fromMidBase * 0.18) *
    (0.86 + 0.14 * ellipseProjectedRatio);

  // Fuse real image-measured wrist skin silhouette edges when available & confident
  let rawWristWidthPx = Math.max(36, anatomicalWristPx);
  let topWidthRatio = 1.04;
  let bottomWidthRatio = 0.96;
  let silhouetteConfidence = 0;

  if (
    wristSilhouette &&
    wristSilhouette.confidence >= 0.28 &&
    wristSilhouette.measuredWristWidthPx > 20
  ) {
    const scaleFactor =
      wristSilhouette.stageW > 0 ? stageW / wristSilhouette.stageW : 1;
    const measuredW = wristSilhouette.measuredWristWidthPx * scaleFactor;
    const measuredShiftPx = wristSilhouette.centerShiftAlongCrossPx * scaleFactor;
    const blend = Math.max(0.35, Math.min(0.82, wristSilhouette.confidence * 0.9));

    rawWristWidthPx = anatomicalWristPx * (1 - blend) + measuredW * blend;
    topWidthRatio = wristSilhouette.topWidthRatio;
    bottomWidthRatio = wristSilhouette.bottomWidthRatio;
    silhouetteConfidence = wristSilhouette.confidence;

    // Gently shift wrist center onto true skin midline along the cross-wrist vector
    const clampedShift = Math.max(
      -rawWristWidthPx * 0.18,
      Math.min(rawWristWidthPx * 0.18, measuredShiftPx * blend)
    );
    const angleRad = (wristAngle * Math.PI) / 180;
    wristShifted = {
      x: wristShifted.x + ((Math.cos(angleRad) * clampedShift) / Math.max(1, stageW)) * 100,
      y: wristShifted.y + ((Math.sin(angleRad) * clampedShift) / Math.max(1, stageH)) * 100,
    };
  }

  // Адаптивное EMA-сглаживание: в покое гасит микродрожание, при движении руки догоняет без лага
  const ringSmoothed = adaptiveEmaPoint(
    prev ? { x: prev.ring.xPct, y: prev.ring.yPct } : undefined,
    ringRaw,
    alpha
  );
  const wristSmoothed = adaptiveEmaPoint(
    prev ? { x: prev.bracelet.xPct, y: prev.bracelet.yPct } : undefined,
    wristShifted,
    alpha
  );

  const pxPerMm = adaptiveEmaNumber(prev?.ring.pxPerMm, rawPxPerMm, alpha, {
    ...CAMERA_EMA_TUNING.size,
    lowThreshold: 0.04,
    highThreshold: 0.45,
  });
  const fingerWidthPx = adaptiveEmaNumber(
    prev?.ring.fingerWidthPx,
    rawFingerWidthPx,
    alpha,
    CAMERA_EMA_TUNING.size
  );
  const wristWidthPx = adaptiveEmaNumber(
    prev?.bracelet.wristWidthPx,
    rawWristWidthPx,
    alpha,
    CAMERA_EMA_TUNING.size
  );
  const perspectiveScaleX = adaptiveEmaNumber(
    prev?.bracelet.perspectiveScaleX,
    Math.min(rawHandPerspectiveX, ellipseProjectedRatio),
    alpha,
    { minAlpha: 0.14, maxAlpha: 0.48, lowThreshold: 0.015, highThreshold: 0.12 }
  );
  const wristYawDeg = adaptiveEmaNumber(
    prev?.bracelet.wristYawDeg,
    rawWristYawDeg,
    alpha,
    CAMERA_EMA_TUNING.angle
  );
  const wristPitchDeg = adaptiveEmaNumber(
    prev?.bracelet.wristPitchDeg,
    rawWristPitchDeg,
    alpha,
    CAMERA_EMA_TUNING.angle
  );

  // Compute wrist/hand landmark confidence (0..1) for temporal gating & jump protection
  const keyIndices = [0, 1, 5, 9, 13, 17];
  let inFrameScore = 0;
  let finiteZCount = 0;
  for (const idx of keyIndices) {
    const lm = landmarks[idx];
    if (
      lm &&
      Number.isFinite(lm.x) &&
      Number.isFinite(lm.y) &&
      lm.x >= 0.01 &&
      lm.x <= 0.99 &&
      lm.y >= 0.01 &&
      lm.y <= 0.99
    ) {
      // Softly penalize landmarks touching the immediate frame edge
      const margin = Math.min(lm.x, 1 - lm.x, lm.y, 1 - lm.y);
      inFrameScore += margin >= 0.04 ? 1 : 0.65;
    }
    if (lm && typeof lm.z === 'number' && Number.isFinite(lm.z)) {
      finiteZCount++;
    }
  }
  const frameRatio = inFrameScore / keyIndices.length;
  const spanRatio = palmSpanCrossPx / Math.max(12, palmLenPx);
  const geometrySanity =
    palmPx >= 24 && spanRatio >= 0.28 && spanRatio <= 1.55
      ? 1
      : palmPx >= 14
        ? 0.55
        : 0.25;
  const zQuality = finiteZCount === keyIndices.length ? 1 : 0.85;
  const landmarkConfidence = Math.max(
    0.1,
    Math.min(1, frameRatio * 0.62 + geometrySanity * 0.28 + zQuality * 0.1)
  );

  return {
    ring: {
      xPct: ringSmoothed.x,
      yPct: ringSmoothed.y,
      rollDeg: adaptiveEmaAngleDeg(prev?.ring.rollDeg, ringAngle, alpha),
      pxPerMm,
      fingerWidthPx,
      perspectiveScaleX: rawHandPerspectiveX,
    },
    allFingers,
    bracelet: {
      xPct: wristSmoothed.x,
      yPct: wristSmoothed.y,
      rollDeg: adaptiveEmaAngleDeg(prev?.bracelet.rollDeg, wristAngle, alpha),
      pxPerMm,
      wristWidthPx,
      perspectiveScaleX,
      wristYawDeg,
      wristPitchDeg,
      wristDepthRatio,
      topWidthRatio,
      bottomWidthRatio,
      silhouetteConfidence,
      landmarkConfidence,
    },
  };
}

/**
 * Extracts collarbone / necklace / brooch anchors from MediaPipe PoseLandmarker (33 landmarks).
 * Uses left shoulder (11) and right shoulder (12).
 */
export function computePoseJewelryAnchors(params: {
  landmarks: NormalizedLandmark[];
  mediaW: number;
  mediaH: number;
  stageW: number;
  stageH: number;
  mirrored: boolean;
  prev?: PoseJewelryAnchors | null;
  alpha?: number;
}): PoseJewelryAnchors | null {
  const {
    landmarks,
    mediaW,
    mediaH,
    stageW,
    stageH,
    mirrored,
    prev,
    alpha = 0.28,
  } = params;

  if (!landmarks || landmarks.length < 13) return null;

  const leftShoulder = landmarks[11];
  const rightShoulder = landmarks[12];
  if (
    (leftShoulder.visibility !== undefined && leftShoulder.visibility < 0.35) ||
    (rightShoulder.visibility !== undefined && rightShoulder.visibility < 0.35)
  ) {
    return null;
  }

  const toPct = (pt: NormalizedLandmark) =>
    mapMediaLandmarkToStagePct(
      pt.x,
      pt.y,
      mediaW,
      mediaH,
      stageW,
      stageH,
      mirrored
    );

  const ls = toPct(leftShoulder);
  const rs = toPct(rightShoulder);

  const shoulderPx = Math.hypot(
    ((rs.x - ls.x) / 100) * stageW,
    ((rs.y - ls.y) / 100) * stageH
  );
  const rawPxPerMm =
    shoulderPx > 30 ? shoulderPx / AVERAGE_SHOULDER_WIDTH_MM : 1.0;

  const shoulderAngle =
    (Math.atan2(
      ((rs.y - ls.y) / 100) * stageH,
      ((rs.x - ls.x) / 100) * stageW
    ) *
      180) /
    Math.PI;
  const clampedAngle = Math.max(-25, Math.min(25, shoulderAngle));

  const midX = (ls.x + rs.x) / 2;
  const midY = (ls.y + rs.y) / 2;
  const shoulderSpanPct = Math.abs(rs.x - ls.x);

  // Если виден нос (landmark 0 в PoseLandmarker), корректируем высоту яремной ямки под наклон головы/корпуса
  const poseNose = landmarks[0];
  let neckPitchOffset = 0;
  if (poseNose && (poseNose.visibility === undefined || poseNose.visibility > 0.35)) {
    const nosePct = toPct(poseNose);
    const noseToShoulderRatio =
      (midY - nosePct.y) / Math.max(8, shoulderSpanPct);
    // Норма ≈ 0.58; если человек наклонил голову вперёд/вверх — мягко компенсируем сдвиг цепочки
    neckPitchOffset = Math.max(
      -shoulderSpanPct * 0.06,
      Math.min(shoulderSpanPct * 0.06, (0.58 - noseToShoulderRatio) * shoulderSpanPct * 0.18)
    );
  }

  const shoulderDepthDiff = (leftShoulder.z ?? 0) - (rightShoulder.z ?? 0);
  const torsoYawShiftX = Math.max(
    -shoulderSpanPct * 0.08,
    Math.min(shoulderSpanPct * 0.08, shoulderDepthDiff * shoulderSpanPct * 0.12)
  );

  const neckRaw: Point2D = {
    x: midX + torsoYawShiftX,
    y: Math.max(12, midY - shoulderSpanPct * 0.08 + neckPitchOffset),
  };
  const pendantRaw: Point2D = {
    x: midX + torsoYawShiftX * 0.85,
    y: Math.min(90, midY + shoulderSpanPct * 0.14 + neckPitchOffset * 0.8),
  };
  const broochRaw: Point2D = {
    x: ls.x * 0.72 + midX * 0.28 + torsoYawShiftX * 0.6,
    y: Math.min(90, midY + shoulderSpanPct * 0.12 + neckPitchOffset * 0.6),
  };

  const neckSmoothed = adaptiveEmaPoint(
    prev ? { x: prev.neck.xPct, y: prev.neck.yPct } : undefined,
    neckRaw,
    alpha
  );
  const pendantSmoothed = adaptiveEmaPoint(
    prev ? { x: prev.pendant.xPct, y: prev.pendant.yPct } : undefined,
    pendantRaw,
    alpha
  );
  const broochSmoothed = adaptiveEmaPoint(
    prev ? { x: prev.brooch.xPct, y: prev.brooch.yPct } : undefined,
    broochRaw,
    alpha
  );
  const pxPerMm = adaptiveEmaNumber(prev?.neck.pxPerMm, rawPxPerMm, alpha, {
    ...CAMERA_EMA_TUNING.size,
    lowThreshold: 0.04,
    highThreshold: 0.45,
  });
  const rollDeg = adaptiveEmaAngleDeg(prev?.neck.rollDeg, clampedAngle, alpha);
  const rawPosePerspectiveX = Math.max(
    0.72,
    1 - Math.max(0, Math.abs(shoulderDepthDiff) - 0.08) * 0.65
  );
  const perspectiveScaleX = adaptiveEmaNumber(
    prev?.neck.perspectiveScaleX,
    rawPosePerspectiveX,
    alpha,
    { minAlpha: 0.14, maxAlpha: 0.48, lowThreshold: 0.015, highThreshold: 0.12 }
  );

  return {
    neck: {
      xPct: neckSmoothed.x,
      yPct: neckSmoothed.y,
      rollDeg,
      pxPerMm,
      perspectiveScaleX,
      neckWidthPx: Math.max(56, Math.min(stageW * 0.64, shoulderPx * 0.41)),
      jugularXPct: pendantSmoothed.x,
      neckToClaviclePx: Math.max(
        26,
        Math.min(
          stageH * 0.28,
          Math.max(
            shoulderPx * 0.21,
            Math.abs((pendantSmoothed.y - neckSmoothed.y) / 100) * stageH
          )
        )
      ),
    },
    pendant: {
      xPct: pendantSmoothed.x,
      yPct: pendantSmoothed.y,
      rollDeg: rollDeg * 0.35,
      pxPerMm,
      perspectiveScaleX: Math.max(0.76, perspectiveScaleX * 1.04),
    },
    brooch: {
      xPct: broochSmoothed.x,
      yPct: broochSmoothed.y,
      rollDeg: rollDeg * 0.2,
      pxPerMm,
      perspectiveScaleX,
    },
  };
}

/**
 * Detects embedded WebViews (Instagram, Telegram, Facebook, TikTok, etc.)
 * where getUserMedia camera access is commonly blocked on iOS/Android.
 */
export function isInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Instagram|FBAN|FBAV|Telegram|TGWebApp|BytedanceWebview|TikTok|Line\/|Snapchat|VKClient/i.test(
    ua
  );
}

export type PlacementSlot =
  | 'EARRINGS'
  | 'CHAINS'
  | 'PENDANTS'
  | 'BROOCH'
  | 'RINGS'
  | 'BRACELETS';

export type PlacementSourceMode = 'STUDIO' | 'PHOTO';
export type PlacementStudioPreset = 'PORTRAIT' | 'DECOLLETE' | 'HAND';

/**
 * Единые параметры обхвата пальца для кольца — используются одинаково
 * на живом экране (STUDIO / PHOTO) и при сохранении снимка (handleDownloadSnapshot).
 */
export interface RingWrapGeometry {
  /** Видимая ширина кожи выбранной фаланги в пикселях на сцене */
  fingerWidthPx: number;
  /** Итоговая базовая ширина кольца в пикселях (с учётом толщины металла) */
  ringWidthPx: number;
  /** Доля ширины кольца, лежащая непосредственно над кожей пальца (%) */
  skinSpanPct: number;
  /** Центральная зона (камень / коронка / декор), остающаяся на 100% чёткой без затемнения (%) */
  centerClearStartPct: number;
  centerClearEndPct: number;
  /** Деликатная цилиндрическая тень сгиба металла по самым краям (0..0.4, без потери альфы) */
  edgeShadeAlpha: number;
  /** Очень короткое (2.5%) мягкое сглаживание внешнего контура — убирает резкий «прямоугольник» без потери дуги */
  edgeSoftStopPct: number;
  /** Ширина мягкой контактной тени на коже строго под ободком (% от ширины кольца) */
  contactShadowWidthPct: number;
  /** Вертикальное смещение контактной тени под нижнюю кромку ободка (в долях высоты спрайта) */
  contactShadowOffsetY: number;
}

/**
 * 3D Wrist Wrap & Occlusion Geometry for Bracelet 2.0 (shared identically across
 * STUDIO hand model, PHOTO user uploads, and handleDownloadSnapshot export).
 */
export interface BraceletWrapGeometry {
  /** Measured anatomical / silhouette wrist width on stage in pixels */
  wristWidthPx: number;
  /** Final calibrated outer bracelet width in pixels */
  braceletWidthPx: number;
  /** Radial clearance ratio between bracelet inner surface and wrist skin (1.02..1.16) */
  clearanceRatio: number;
  /** Signed 3D hand yaw around forearm axis in degrees (-38..+38) */
  wristYawDeg: number;
  /** Signed 3D hand pitch tilt toward/away from camera in degrees (-28..+28) */
  wristPitchDeg: number;
  /** Elliptical wrist cross-section depth-to-width ratio (default ~0.66) */
  wristDepthRatio: number;
  /** Upper forearm taper ratio relative to wrist center */
  topWidthRatio: number;
  /** Lower forearm taper ratio relative to wrist center */
  bottomWidthRatio: number;
  /** Physical bracelet length in cm (when known) */
  braceletLengthCm?: number | null;
  /** Physical bracelet band width in mm (when known) */
  bandWidthMm?: number | null;
  /** Pixels per millimeter at the wrist plane */
  pxPerMm?: number | null;
  /** Overall hand/wrist landmark tracking confidence (0..1) */
  landmarkConfidence?: number;
}

export const STANDARD_CHAIN_LENGTHS_CM = [
  35, 40, 42, 45, 50, 55, 60, 70, 80,
] as const;

export interface ChainLengthOption {
  cm: number;
  label: string;
  /** Exact variant_size string from product_variants when mapped to a DB variant */
  variantSize?: string;
  variantId?: string;
  priceUah?: number;
  available: boolean;
  isVariant: boolean;
}

export interface ChainLengthGeometry {
  lengthCm: number;
  /** Top-arc width strictly locked to the visible neck width (never spreads onto shoulders) */
  widthPx: number;
  /** Target drape height-to-width aspect ratio matching the chosen length in cm */
  targetAspect: number;
  /** Target vertical drop height in pixels from neck sides down to the lowest arc point */
  targetHeightPx: number;
  /** Vertical drape scale multiplier relative to the 45 cm baseline (1.00 at 45 cm) */
  dropScaleY: number;
  /** Subtle vertical collar shift in stage % (choker hugs throat higher; long chains settle slightly) */
  topYShiftPct: number;
  /** Natural top-collar anchor Y (fraction 0..1 of the redraped chain height) */
  recommendedAnchorY: number;
  /** Normalized horizontal shift (-0.35..+0.35) centering the bottom arc apex strictly on the jugular notch */
  apexOffsetX: number;
}

/**
 * Extracts a numeric chain length in centimeters from a string or number
 * such as "45 см", "50", "42cm", "55 см (2 мм)", or 45.
 */
export function parseChainLengthCm(
  raw: string | number | null | undefined
): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const rounded = Math.round(raw);
    return rounded >= 28 && rounded <= 105 ? rounded : null;
  }
  if (typeof raw !== 'string') return null;
  const text = raw.trim().toLowerCase();
  if (!text) return null;

  // Prefer explicit cm / см unit match first (avoids grabbing width in mm like "2 мм")
  const explicitCm = text.match(/(\d{2,3}(?:[.,]\d)?)\s*(?:см|cm)\b/i);
  if (explicitCm) {
    const val = Math.round(Number(explicitCm[1].replace(',', '.')));
    if (val >= 28 && val <= 105) return val;
  }

  // Fallback: standalone 2-digit number in realistic chain length range (30..95)
  const standalone = text.match(/(?:^|[^\d])(\d{2,3})(?:[^\d]|$)/);
  if (standalone) {
    const val = Math.round(Number(standalone[1]));
    if (val >= 30 && val <= 95) return val;
  }
  return null;
}

export function formatChainLengthLabel(
  cm: number,
  lang: 'RU' | 'UA' | 'EN' = 'RU'
): string {
  const clean = Math.round(cm);
  return lang === 'EN' ? `${clean} cm` : `${clean} см`;
}

export function getChainLengthZoneHint(
  cm: number,
  lang: 'RU' | 'UA' | 'EN' = 'RU'
): string {
  if (cm <= 37) {
    return lang === 'UA'
      ? 'біля основи шиї'
      : lang === 'EN'
        ? 'neck base'
        : 'у основания шеи';
  }
  if (cm <= 43) {
    return lang === 'UA'
      ? 'біля ключиць'
      : lang === 'EN'
        ? 'at collarbones'
        : 'у ключиц';
  }
  if (cm <= 47) {
    return lang === 'UA'
      ? 'трохи нижче ключиць'
      : lang === 'EN'
        ? 'just below collarbones'
        : 'чуть ниже ключиц';
  }
  if (cm <= 57) {
    return lang === 'UA'
      ? 'по грудях'
      : lang === 'EN'
        ? 'mid chest'
        : 'по груди';
  }
  return lang === 'UA'
    ? 'нижче декольте'
    : lang === 'EN'
      ? 'below neckline'
      : 'ниже линии декольте';
}

/**
 * Extracts selectable chain length options for AR try-on and cart checkout.
 * Uses product_variants lengths when available, and falls back to standard lengths
 * (35, 40, 42, 45, 50, 55, 60, 70, 80 см) so shoppers can always compare chest drape.
 */
export function extractAvailableChainLengths(
  product: {
    lengthCm?: number | null;
    sizes?: string[];
    name?: string;
    priceUah?: number;
    inStock?: boolean;
    variants?: Array<{
      variant_id: string;
      variant_size: string;
      retail_price: number;
      available_qty: number;
    }>;
  } | null | undefined,
  lang: 'RU' | 'UA' | 'EN' = 'RU'
): { options: ChainLengthOption[]; defaultCm: number; hasDbVariants: boolean } {
  const variantOptions: ChainLengthOption[] = [];
  const seenCm = new Set<number>();

  if (product?.variants && product.variants.length > 0) {
    for (const v of product.variants) {
      const parsed = parseChainLengthCm(v.variant_size);
      if (parsed !== null && !seenCm.has(parsed)) {
        seenCm.add(parsed);
        variantOptions.push({
          cm: parsed,
          label: formatChainLengthLabel(parsed, lang),
          variantSize: v.variant_size,
          variantId: v.variant_id,
          priceUah: Math.round(v.retail_price),
          available: v.available_qty > 0,
          isVariant: true,
        });
      }
    }
  }

  if (variantOptions.length >= 2) {
    variantOptions.sort((a, b) => a.cm - b.cm);
    const firstAvailable = variantOptions.find((o) => o.available) ?? variantOptions[0];
    return {
      options: variantOptions,
      defaultCm: firstAvailable.cm,
      hasDbVariants: true,
    };
  }

  // Extract any length hints from product.lengthCm, product.sizes, or product name
  const hintedCms: number[] = [];
  if (product?.lengthCm) {
    const c = parseChainLengthCm(product.lengthCm);
    if (c !== null) hintedCms.push(c);
  }
  if (product?.sizes) {
    for (const s of product.sizes) {
      const c = parseChainLengthCm(s);
      if (c !== null) hintedCms.push(c);
    }
  }
  if (product?.name) {
    const nameMatch = product.name.match(/(\d{2})\s*(?:см|cm)\b/i);
    if (nameMatch) {
      const c = parseChainLengthCm(Number(nameMatch[1]));
      if (c !== null) hintedCms.push(c);
    }
  }

  const singleVariant = variantOptions[0] ?? null;
  const mergedSet = new Set<number>(STANDARD_CHAIN_LENGTHS_CM);
  for (const c of hintedCms) mergedSet.add(c);
  if (singleVariant) mergedSet.add(singleVariant.cm);

  const options: ChainLengthOption[] = Array.from(mergedSet)
    .sort((a, b) => a - b)
    .map((cm) => {
      if (singleVariant && singleVariant.cm === cm) {
        return singleVariant;
      }
      return {
        cm,
        label: formatChainLengthLabel(cm, lang),
        variantSize: formatChainLengthLabel(cm, lang),
        priceUah: product?.priceUah,
        available: product?.inStock ?? true,
        isVariant: false,
      };
    });

  const defaultCm = singleVariant?.cm ?? hintedCms[0] ?? 45;
  return {
    options,
    defaultCm,
    hasDbVariants: variantOptions.length > 0,
  };
}

/**
 * Anatomical drape depth expressed in multiples of `neckToClaviclePx`
 * (the vertical distance from the base-of-neck wrap line down to the jugular notch / clavicles):
 * - 35 cm (0.78×): hugs lower neck just above the jugular notch (choker)
 * - 40 cm (1.04×): rests directly on the jugular notch / collarbones
 * - 42 cm (1.16×): sits just at the lower rim of the collarbones
 * - 45 cm (1.36×): classic princess U-arc on bare décolleté skin below clavicles
 * - 50 cm (1.66×): graceful deeper U/V arc across upper décolleté
 * - 55 cm (1.96×): mid-décolleté closed U/V arc, always clearly visible and closed
 * - 60..80 cm: lower chest / opera lengths smoothly bounded inside the viewport
 */
const CHAIN_LENGTH_CLAVICLE_RATIO_CURVE: ReadonlyArray<readonly [number, number]> = [
  [35, 0.78],
  [40, 1.04],
  [42, 1.16],
  [45, 1.36],
  [50, 1.66],
  [55, 1.96],
  [60, 2.24],
  [70, 2.68],
  [80, 3.08],
];

function interpolateChainClavicleRatio(lengthCm: number): number {
  const clamped = Math.max(32, Math.min(90, lengthCm));
  const curve = CHAIN_LENGTH_CLAVICLE_RATIO_CURVE;
  if (clamped <= curve[0][0]) {
    const slope = (curve[1][1] - curve[0][1]) / (curve[1][0] - curve[0][0]);
    return Math.max(0.62, curve[0][1] + (clamped - curve[0][0]) * slope);
  }
  const last = curve[curve.length - 1];
  const prev = curve[curve.length - 2];
  if (clamped >= last[0]) {
    const slope = (last[1] - prev[1]) / (last[0] - prev[0]);
    return Math.min(3.45, last[1] + (clamped - last[0]) * slope);
  }
  for (let i = 0; i < curve.length - 1; i++) {
    const [cm0, r0] = curve[i];
    const [cm1, r1] = curve[i + 1];
    if (clamped >= cm0 && clamped <= cm1) {
      const t = (clamped - cm0) / Math.max(1, cm1 - cm0);
      return r0 + (r1 - r0) * t;
    }
  }
  return 1.36;
}

/**
 * Computes physically realistic chain placement geometry for a chosen length in cm:
 * - Upper arc width (`widthPx`) stays strictly locked to `neckWidthPx` so the upper ends
 *   wrap cleanly behind the left and right sides of the neck without flaring onto shoulders.
 * - Vertical chest drape scales proportionally to `neckToClaviclePx` (neck height to jugular notch)
 *   and is smoothly bounded by `maxVisibleDropPx` so even 50–55 cm chains form a closed U/V arc
 *   cleanly inside the décolleté region instead of exiting the bottom of the screen.
 */
export function computeChainLengthGeometry(params: {
  lengthCm?: number | null;
  neckWidthPx: number;
  spriteAspect?: number | null;
  productScale?: number | null;
  neckToClaviclePx?: number | null;
  maxVisibleDropPx?: number | null;
  apexOffsetX?: number | null;
}): ChainLengthGeometry {
  const lengthCm =
    params.lengthCm && Number.isFinite(params.lengthCm)
      ? Math.max(32, Math.min(90, Math.round(params.lengthCm)))
      : 45;

  // Keep top arc width strictly hugging the visible neck contour (leftNeck -> rightNeck)
  const safeNeck = Math.max(48, params.neckWidthPx);
  const scaleMul =
    params.productScale && Number.isFinite(params.productScale) && params.productScale > 0
      ? Math.max(0.55, Math.min(1.65, params.productScale))
      : 1;
  const collarHugFactor = lengthCm <= 38 ? 1.01 : 1.04;
  const widthPx = Math.max(
    64,
    Math.min(410, safeNeck * collarHugFactor * scaleMul)
  );

  const claviclePx =
    params.neckToClaviclePx &&
    Number.isFinite(params.neckToClaviclePx) &&
    params.neckToClaviclePx > 14
      ? params.neckToClaviclePx
      : safeNeck * 0.5;
  const clavicleRatio = interpolateChainClavicleRatio(lengthCm);
  let targetHeightPx = claviclePx * clavicleRatio;

  // Keep 35..55 cm chains strictly closed inside the visible décolleté area while preserving
  // clear monotonic length progression (35 < 40 < 42 < 45 < 50 < 55 < 60 < 70 < 80).
  if (
    params.maxVisibleDropPx &&
    Number.isFinite(params.maxVisibleDropPx) &&
    params.maxVisibleDropPx > 40
  ) {
    const cap55 = params.maxVisibleDropPx * 0.96;
    const raw55 = claviclePx * interpolateChainClavicleRatio(55);
    if (raw55 > cap55 && raw55 > 1) {
      // Smoothly scale the excess below the choker zone so 35..40 cm stay exact at the jugular notch
      // and 45..55 cm compress gently to close inside the visible décolleté without clipping off-screen.
      const chokerPx = claviclePx * 0.78;
      const compression = Math.max(
        0.48,
        (cap55 - chokerPx) / Math.max(1, raw55 - chokerPx)
      );
      if (targetHeightPx > chokerPx) {
        targetHeightPx = chokerPx + (targetHeightPx - chokerPx) * compression;
      }
    }
    const hardCap =
      lengthCm <= 55
        ? params.maxVisibleDropPx * 0.98
        : params.maxVisibleDropPx * 1.12;
    targetHeightPx = Math.min(hardCap, targetHeightPx);
  }

  const targetAspect = Number(
    Math.max(0.36, Math.min(1.95, targetHeightPx / Math.max(36, widthPx))).toFixed(3)
  );
  const clampedTargetHeightPx = widthPx * targetAspect;
  const baselineAspect =
    params.spriteAspect && Number.isFinite(params.spriteAspect) && params.spriteAspect > 0.25
      ? Math.max(0.45, Math.min(1.45, params.spriteAspect))
      : 0.72;
  const dropScaleY = Number(
    Math.max(0.42, Math.min(2.6, targetAspect / baselineAspect)).toFixed(3)
  );

  // Choker hugs slightly higher around throat base; longer chains settle subtly under gravity
  const topYShiftPct =
    lengthCm <= 38
      ? -0.75
      : lengthCm <= 42
        ? -0.25
        : lengthCm >= 60
          ? 0.25
          : 0;

  // Anchor right at the neck-wrap contour line so upper tips tuck behind both sides of the neck
  const recommendedAnchorY = Number(
    Math.max(0.014, Math.min(0.055, 0.028 / Math.max(0.5, targetAspect))).toFixed(3)
  );

  const apexOffsetX = Number(
    Math.max(
      -0.35,
      Math.min(0.35, Number.isFinite(params.apexOffsetX ?? 0) ? (params.apexOffsetX ?? 0) : 0)
    ).toFixed(3)
  );

  return {
    lengthCm,
    widthPx,
    targetAspect,
    targetHeightPx: clampedTargetHeightPx,
    dropScaleY,
    topYShiftPct,
    recommendedAnchorY,
    apexOffsetX,
  };
}

export interface JewelryPlacementInstance {
  keySuffix: string;
  xPct: number;
  yPct: number;
  rollDeg: number;
  /** Угол наклона ушной мочки / головы (для пусет-гвоздиков, повторяющих наклон головы) */
  headRollDeg?: number;
  widthPx: number;
  scale: number;
  side?: 'L' | 'R';
  perspectiveScaleX?: number;
  perspectiveScaleY?: number;
  /** Плавная прозрачность (0..1) при уходе дальнего уха в тень поворота */
  opacity?: number;
  /** Геометрия обхвата пальца (заполняется для RINGS) */
  ringWrap?: RingWrapGeometry;
  /** 3D-геометрия обхвата и окклюзии запястья (заполняется для BRACELETS 2.0) */
  braceletWrap?: BraceletWrapGeometry;
  /** Выбранная длина цепочки в см (заполняется для CHAINS) */
  chainLengthCm?: number;
  /** Целевое соотношение высоты свисания к ширине шеи (заполняется для CHAINS) */
  chainTargetAspect?: number;
  /** Коэффициент вертикального провисания дуги вниз по груди (относительно базовой 45 см) */
  chainDropScaleY?: number;
  /** Угол поворота шеи в 3/4 (-0.32..+0.32; отрицательный = дальняя левая сторона короче) */
  chainNeckYaw?: number;
  /** Горизонтальное смещение нижней точки дуги (-0.35..+0.35) строго к ярёмной впадине */
  chainApexOffsetX?: number;
  /** Рекомендуемый anchorY верхнего края дуги на шее после перерисовки длины */
  chainAnchorY?: number;
}

export interface ComputeJewelryPlacementsParams {
  slot: PlacementSlot;
  sourceMode: PlacementSourceMode;
  studioPreset: PlacementStudioPreset;
  useBraceletWristModel: boolean;
  stageW: number;
  stageH: number;
  /** Выбранный палец (Вказівний / Середній / Безіменний / Мізинець) */
  ringFinger: RingFingerId;
  /** Пользовательский/слотовый трансформ (ручной сдвиг, масштаб и поворот) */
  transform: {
    x: number;
    y: number;
    scale: number;
    rotationDeg: number;
    fitOffsetX: number;
    fitOffsetY: number;
  };
  /** Базовый масштаб слота по умолчанию (чтобы ползунок «Размер» работал от честных 100%) */
  defaultSlotScale: number;
  /** Параметры товара из каталога */
  product: {
    source?: string;
    widthMm?: number | null;
    heightMm?: number | null;
    lengthCm?: number | null;
    baseAngleDeg?: number | null;
    defaultScale?: number | null;
    /** Выбранная или базовая длина цепочки в см (35..80) */
    chainLengthCm?: number | null;
  };
  /** Фактические пропорции/углы нормализованных спрайтов (из кеша или свежей загрузки) */
  spriteMeta?: {
    ringAspect?: number | null;
    earringLeftAspect?: number | null;
    earringRightAspect?: number | null;
    braceletBaseAngleDeg?: number | null;
    chainAspect?: number | null;
  };
  /** Актуальные якоря MediaPipe (для PHOTO и экспорта снимка) */
  anchors?: {
    face?: FaceJewelryAnchors | null;
    hand?: HandJewelryAnchors | null;
    pose?: PoseJewelryAnchors | null;
  };
  /** Optional silhouette profile for the studio hand model */
  studioWristSilhouette?: WristSilhouetteProfile | null;
  /** Optional internal bracelet calibration overrides */
  braceletCalibration?: Partial<BraceletCalibrationConfig> | null;
}

const UNIFIED_SLOT_REFERENCE_WIDTH_MM: Record<PlacementSlot, number> = {
  EARRINGS: 18,
  RINGS: 18,
  PENDANTS: 22,
  BROOCH: 35,
  BRACELETS: 65,
  CHAINS: 135,
};

/**
 * Рассчитывает единые параметры обхвата пальца для кольца на основе реальной ширины фаланги
 * и итоговой ширины кольца. Центральные 68% (камень и оправа) всегда остаются 100% чёткими,
 * по крайним 2.5% снимается резкий прямоугольный срез, а мягкая контактная тень ложится
 * строго на ширину кожи под ободком.
 */
export function computeRingWrapGeometry(
  fingerWidthPx: number,
  ringWidthPx: number
): RingWrapGeometry {
  const safeFinger = Math.max(12, fingerWidthPx);
  const safeRing = Math.max(14, ringWidthPx);
  const skinSpanPct = Number(
    Math.max(88, Math.min(97.5, (safeFinger / safeRing) * 100)).toFixed(1)
  );
  // Мягкая контактная тень строго в пределах ширины кожи фаланги (не выступает за края пальца)
  const contactShadowWidthPct = Number(
    Math.max(82, Math.min(94, skinSpanPct * 0.96)).toFixed(1)
  );

  return {
    fingerWidthPx: safeFinger,
    ringWidthPx: safeRing,
    skinSpanPct,
    centerClearStartPct: 16,
    centerClearEndPct: 84,
    edgeShadeAlpha: 0.24,
    edgeSoftStopPct: 2.5,
    contactShadowWidthPct,
    // Позиционируем контактную тень вплотную под нижней кромкой переднего ободка на коже пальца
    contactShadowOffsetY: 0.28,
  };
}

/**
 * ЕДИНАЯ функция расчёта позиции (xPct, yPct), угла наклона (rollDeg), масштаба (widthPx, scale)
 * и параметров обхвата (ringWrap) для всех украшений и всех режимов:
 * STUDIO («Модель»), PHOTO («Фото») и экспорта снимка (`handleDownloadSnapshot`).
 *
 * Гарантирует 100% совпадение живого предпросмотра и сохранённого PNG без расхождений.
 */
export function computeJewelryPlacements(
  params: ComputeJewelryPlacementsParams
): JewelryPlacementInstance[] {
  const {
    slot,
    sourceMode,
    studioPreset,
    useBraceletWristModel,
    stageW,
    stageH,
    ringFinger,
    transform: tr,
    defaultSlotScale,
    product,
    spriteMeta,
    anchors,
    studioWristSilhouette,
    braceletCalibration,
  } = params;

  const activeFaceAnchors = anchors?.face ?? null;
  const activeHandAnchors = anchors?.hand ?? null;
  const activePoseAnchors = anchors?.pose ?? null;
  const useTrackedMedia = sourceMode === 'PHOTO';
  const brCal = {
    ...getBraceletCalibration(),
    ...(braceletCalibration ?? {}),
  };

  const safeDefaultScale = Math.max(0.1, defaultSlotScale || 1);
  const userScaleRatio = tr.scale / safeDefaultScale;
  const savedProductScale =
    product.defaultScale &&
    Number.isFinite(product.defaultScale) &&
    product.defaultScale > 0
      ? Math.max(0.4, Math.min(2.2, product.defaultScale))
      : 1;
  const baseWidthPx = Math.min(192, Math.max(150, stageW * 0.42));
  const widthMmScale =
    slot !== 'CHAINS' &&
    product.source === 'supabase' &&
    product.widthMm &&
    product.widthMm > 0
      ? Math.max(
          0.45,
          Math.min(2.2, product.widthMm / UNIFIED_SLOT_REFERENCE_WIDTH_MM[slot])
        )
      : 1;

  const instances: JewelryPlacementInstance[] = [];

  // --- 1. РЕЖИМ С ТРЕКИНГОМ MEDIAPIPE ПО ФОТО КЛИЕНТА (PHOTO) ---
  if (useTrackedMedia) {
    if (slot === 'EARRINGS' && activeFaceAnchors) {
      const earringWidthL =
        computeEarringWidthPx({
          widthMm: product.widthMm,
          heightMm: product.heightMm,
          pxPerMm: activeFaceAnchors.pxPerMm,
          spriteAspect: spriteMeta?.earringLeftAspect,
        }) * activeFaceAnchors.leftEar.depthScale;
      const earringWidthR =
        computeEarringWidthPx({
          widthMm: product.widthMm,
          heightMm: product.heightMm,
          pxPerMm: activeFaceAnchors.pxPerMm,
          spriteAspect: spriteMeta?.earringRightAspect,
        }) * activeFaceAnchors.rightEar.depthScale;

      if (
        activeFaceAnchors.leftEar.visible &&
        activeFaceAnchors.leftEar.opacity > 0.03
      ) {
        instances.push({
          keySuffix: 'L',
          xPct: activeFaceAnchors.leftEar.xPct + tr.fitOffsetX,
          yPct: activeFaceAnchors.leftEar.yPct + tr.fitOffsetY,
          rollDeg: activeFaceAnchors.leftEar.rollDeg + tr.rotationDeg,
          headRollDeg: activeFaceAnchors.leftEar.headRollDeg + tr.rotationDeg,
          widthPx: earringWidthL,
          scale: userScaleRatio,
          side: 'L',
          perspectiveScaleX: activeFaceAnchors.leftEar.perspectiveScaleX,
          perspectiveScaleY: activeFaceAnchors.leftEar.perspectiveScaleY,
          opacity: activeFaceAnchors.leftEar.opacity,
        });
      }
      if (
        activeFaceAnchors.rightEar.visible &&
        activeFaceAnchors.rightEar.opacity > 0.03
      ) {
        instances.push({
          keySuffix: 'R',
          xPct: activeFaceAnchors.rightEar.xPct + tr.fitOffsetX,
          yPct: activeFaceAnchors.rightEar.yPct + tr.fitOffsetY,
          rollDeg: activeFaceAnchors.rightEar.rollDeg + tr.rotationDeg,
          headRollDeg: activeFaceAnchors.rightEar.headRollDeg + tr.rotationDeg,
          widthPx: earringWidthR,
          scale: userScaleRatio,
          side: 'R',
          perspectiveScaleX: activeFaceAnchors.rightEar.perspectiveScaleX,
          perspectiveScaleY: activeFaceAnchors.rightEar.perspectiveScaleY,
          opacity: activeFaceAnchors.rightEar.opacity,
        });
      }
      return instances;
    }

    if (
      (slot === 'CHAINS' || slot === 'PENDANTS' || slot === 'BROOCH') &&
      (activePoseAnchors || activeFaceAnchors)
    ) {
      const faceAnchor =
        slot === 'CHAINS'
          ? activeFaceAnchors?.neck
          : slot === 'PENDANTS'
            ? activeFaceAnchors?.pendant
            : activeFaceAnchors?.brooch;
      const poseAnchor =
        slot === 'CHAINS'
          ? activePoseAnchors?.neck
          : slot === 'PENDANTS'
            ? activePoseAnchors?.pendant
            : activePoseAnchors?.brooch;

      const anchor =
        faceAnchor && poseAnchor
          ? {
              xPct: faceAnchor.xPct * 0.65 + poseAnchor.xPct * 0.35,
              yPct: faceAnchor.yPct * 0.6 + poseAnchor.yPct * 0.4,
              rollDeg: faceAnchor.rollDeg * 0.6 + poseAnchor.rollDeg * 0.4,
              perspectiveScaleX:
                faceAnchor.perspectiveScaleX * 0.72 +
                poseAnchor.perspectiveScaleX * 0.28,
            }
          : (faceAnchor ?? poseAnchor)!;

      const pxPerMm =
        activeFaceAnchors?.pxPerMm ?? activePoseAnchors?.neck.pxPerMm ?? null;
      const neckWidthPx =
        activeFaceAnchors?.neck.neckWidthPx && activePoseAnchors?.neck.neckWidthPx
          ? activeFaceAnchors.neck.neckWidthPx * 0.65 +
            activePoseAnchors.neck.neckWidthPx * 0.35
          : (activeFaceAnchors?.neck.neckWidthPx ??
              activePoseAnchors?.neck.neckWidthPx ??
              Math.max(88, Math.min(260, stageW * 0.34)));

      const itemBaseAngle = product.baseAngleDeg ?? 0;

      if (slot === 'CHAINS') {
        const neckToClaviclePx =
          activeFaceAnchors?.neck.neckToClaviclePx && activePoseAnchors?.neck.neckToClaviclePx
            ? activeFaceAnchors.neck.neckToClaviclePx * 0.55 +
              activePoseAnchors.neck.neckToClaviclePx * 0.45
            : (activePoseAnchors?.neck.neckToClaviclePx ??
                activeFaceAnchors?.neck.neckToClaviclePx ??
                neckWidthPx * 0.5);
        const jugularXPct =
          activePoseAnchors?.neck.jugularXPct ??
          activeFaceAnchors?.neck.jugularXPct ??
          anchor.xPct;
        const rollRad = ((anchor.rollDeg - itemBaseAngle) * Math.PI) / 180;
        const dxJugPx = ((jugularXPct - anchor.xPct) / 100) * stageW;
        const localJugDx =
          dxJugPx * Math.cos(rollRad) + neckToClaviclePx * Math.sin(rollRad);
        const detectedNeckYaw =
          activeFaceAnchors?.neck.neckYaw ??
          Math.max(-0.32, Math.min(0.32, (activeFaceAnchors?.yawRatio ?? 0) * 0.42));
        const photoApexOffsetX = Math.max(
          -0.32,
          Math.min(
            0.32,
            localJugDx / Math.max(24, neckWidthPx * 0.5) - detectedNeckYaw * 0.18
          )
        );
        const maxVisibleDropPx = Math.max(
          neckToClaviclePx * 1.5,
          stageH * 0.87 - (anchor.yPct / 100) * stageH
        );
        const chainGeom = computeChainLengthGeometry({
          lengthCm: product.chainLengthCm,
          neckWidthPx,
          spriteAspect: spriteMeta?.chainAspect,
          productScale: savedProductScale,
          neckToClaviclePx,
          maxVisibleDropPx,
          apexOffsetX: photoApexOffsetX,
        });
        instances.push({
          keySuffix: 'M',
          xPct: anchor.xPct + tr.fitOffsetX,
          yPct: anchor.yPct + chainGeom.topYShiftPct + tr.fitOffsetY,
          rollDeg: anchor.rollDeg - itemBaseAngle + tr.rotationDeg,
          widthPx: chainGeom.widthPx,
          scale: userScaleRatio,
          perspectiveScaleX: anchor.perspectiveScaleX ?? 1,
          chainLengthCm: chainGeom.lengthCm,
          chainTargetAspect: chainGeom.targetAspect,
          chainDropScaleY: chainGeom.dropScaleY,
          chainNeckYaw: detectedNeckYaw,
          chainApexOffsetX: chainGeom.apexOffsetX,
          chainAnchorY: chainGeom.recommendedAnchorY,
        });
        return instances;
      }

      const resolvedWidthPx =
        computeSpriteWidthPx({
          widthMm: product.widthMm,
          heightMm: product.heightMm,
          pxPerMm,
          fallbackPx: baseWidthPx * safeDefaultScale * widthMmScale,
          minPx: 28,
          maxPx: 340,
        }) * savedProductScale;

      instances.push({
        keySuffix: 'M',
        xPct: anchor.xPct + tr.fitOffsetX,
        yPct: anchor.yPct + tr.fitOffsetY,
        rollDeg: anchor.rollDeg - itemBaseAngle + tr.rotationDeg,
        widthPx: resolvedWidthPx,
        scale: userScaleRatio,
        perspectiveScaleX: anchor.perspectiveScaleX ?? 1,
      });
      return instances;
    }

    if ((slot === 'RINGS' || slot === 'BRACELETS') && activeHandAnchors) {
      if (slot === 'BRACELETS') {
        const braceletAnchor = activeHandAnchors.bracelet;
        const baseAngle = spriteMeta?.braceletBaseAngleDeg ?? 0;
        const effectiveWristW = braceletAnchor.wristWidthPx * brCal.wristWidthMultiplier;
        const braceletWidthPx = computeBraceletWidthPx(braceletAnchor.wristWidthPx, {
          lengthCm: product.lengthCm,
          widthMm: product.widthMm,
          calibration: brCal,
        });
        const clearanceRatio = Math.max(
          1.03,
          Math.min(1.16, braceletWidthPx / Math.max(24, effectiveWristW))
        );
        instances.push({
          keySuffix: 'HB',
          xPct: braceletAnchor.xPct + tr.fitOffsetX + brCal.positionOffsetX,
          yPct: braceletAnchor.yPct + tr.fitOffsetY + brCal.positionOffsetY,
          rollDeg:
            braceletAnchor.rollDeg - baseAngle + tr.rotationDeg + brCal.rotationOffsetDeg,
          widthPx: braceletWidthPx,
          scale: userScaleRatio,
          perspectiveScaleX: braceletAnchor.perspectiveScaleX,
          braceletWrap: {
            wristWidthPx: effectiveWristW,
            braceletWidthPx,
            clearanceRatio,
            wristYawDeg: braceletAnchor.wristYawDeg ?? 0,
            wristPitchDeg: (braceletAnchor.wristPitchDeg ?? 0) + brCal.pitchOffsetDeg,
            wristDepthRatio: brCal.occlusionDepth,
            topWidthRatio: braceletAnchor.topWidthRatio ?? 1.04,
            bottomWidthRatio: braceletAnchor.bottomWidthRatio ?? 0.96,
            braceletLengthCm: product.lengthCm,
            bandWidthMm: product.widthMm,
            pxPerMm: braceletAnchor.pxPerMm,
            landmarkConfidence: braceletAnchor.landmarkConfidence ?? 0.9,
          },
        });
        return instances;
      }

      // КОЛЬЦО в PHOTO: 1-в-1 те же формулы масштаба, угла, посадки и ограничений, что в STUDIO
      const ringAnchor = activeHandAnchors.ring;
      const calibratedRingWidthPx = computeRingWidthPx({
        fingerWidthPx: ringAnchor.fingerWidthPx,
        finger: ringFinger,
        widthMm: product.widthMm,
        heightMm: product.heightMm,
        pxPerMm: ringAnchor.pxPerMm,
        spriteAspect: spriteMeta?.ringAspect,
      });
      const ringBaseAngle = product.baseAngleDeg ?? 0;
      const ringWrap = computeRingWrapGeometry(
        ringAnchor.fingerWidthPx,
        calibratedRingWidthPx
      );

      instances.push({
        keySuffix: `HR_${ringFinger}`,
        xPct: ringAnchor.xPct + tr.fitOffsetX,
        yPct: ringAnchor.yPct + tr.fitOffsetY,
        rollDeg: ringAnchor.rollDeg - ringBaseAngle + tr.rotationDeg,
        widthPx: calibratedRingWidthPx,
        scale: userScaleRatio,
        perspectiveScaleX: ringAnchor.perspectiveScaleX,
        ringWrap,
      });
      return instances;
    }
  }

  // --- 2. СТУДИЙНАЯ МОДЕЛЬ «КИСТЬ И ЗАПЯСТЬЕ» (STUDIO + HAND) ---
  if (!useTrackedMedia && studioPreset === 'HAND') {
    const handMetrics = useBraceletWristModel
      ? computeStudioBraceletWristMetrics(stageW, stageH)
      : computeStudioHandMetrics(stageW, stageH);

    if (slot === 'BRACELETS') {
      const baseAngle = spriteMeta?.braceletBaseAngleDeg ?? 0;
      let baseWristWidthPx = handMetrics.wristWidthPx;
      let studioCenterShiftXPct = 0;
      let topWidthRatio = 1.05;
      let bottomWidthRatio = 0.97;

      if (
        studioWristSilhouette &&
        studioWristSilhouette.confidence >= 0.3 &&
        studioWristSilhouette.measuredWristWidthPx > 20
      ) {
        const scaleFactor =
          studioWristSilhouette.stageW > 0
            ? stageW / studioWristSilhouette.stageW
            : 1;
        const rawMeasuredW = studioWristSilhouette.measuredWristWidthPx * scaleFactor;
        // Shadow-robust studio guardrail: directional shadows on studio wrist flanks must never
        // shrink the measured wrist narrower than 95% of anatomical studio width.
        const measuredW = Math.max(
          handMetrics.wristWidthPx * 0.95,
          Math.min(handMetrics.wristWidthPx * 1.08, rawMeasuredW)
        );
        const blend = Math.min(0.65, studioWristSilhouette.confidence * 0.72);
        baseWristWidthPx = handMetrics.wristWidthPx * (1 - blend) + measuredW * blend;
        studioCenterShiftXPct = Math.max(
          -1.5,
          Math.min(
            1.5,
            ((studioWristSilhouette.centerShiftAlongCrossPx * scaleFactor * blend) /
              Math.max(1, stageW)) *
              100
          )
        );
        topWidthRatio = studioWristSilhouette.topWidthRatio;
        bottomWidthRatio = studioWristSilhouette.bottomWidthRatio;
      }

      const effectiveWristW = baseWristWidthPx * brCal.wristWidthMultiplier;
      const braceletWidthPx = computeBraceletWidthPx(baseWristWidthPx, {
        lengthCm: product.lengthCm,
        widthMm: product.widthMm,
        calibration: brCal,
      });
      const clearanceRatio = Math.max(
        1.03,
        Math.min(1.16, braceletWidthPx / Math.max(24, effectiveWristW))
      );

      instances.push({
        keySuffix: 'SW',
        xPct:
          handMetrics.wristXPct +
          studioCenterShiftXPct +
          tr.fitOffsetX +
          brCal.positionOffsetX,
        yPct: handMetrics.wristYPct + tr.fitOffsetY + brCal.positionOffsetY,
        rollDeg:
          handMetrics.wristAngleDeg - baseAngle + tr.rotationDeg + brCal.rotationOffsetDeg,
        widthPx: braceletWidthPx,
        scale: userScaleRatio,
        braceletWrap: {
          wristWidthPx: effectiveWristW,
          braceletWidthPx,
          clearanceRatio,
          wristYawDeg: -2.5,
          wristPitchDeg: brCal.pitchOffsetDeg,
          wristDepthRatio: brCal.occlusionDepth,
          topWidthRatio,
          bottomWidthRatio,
          braceletLengthCm: product.lengthCm,
          bandWidthMm: product.widthMm,
          pxPerMm: handMetrics.pxPerMm,
          landmarkConfidence: 1.0,
        },
      });
      return instances;
    }

    if (slot === 'RINGS') {
      // КОЛЬЦО на студийной кисти: единая геометрия оси, угла, ширины фаланги и обхвата
      const ringBaseAngle = product.baseAngleDeg ?? 0;
      const fingerAnchor =
        handMetrics.fingers[ringFinger] ?? handMetrics.fingers.ring;
      const calibratedRingWidthPx = computeRingWidthPx({
        fingerWidthPx: fingerAnchor.widthPx,
        finger: ringFinger,
        widthMm: product.widthMm,
        heightMm: product.heightMm,
        pxPerMm: handMetrics.pxPerMm,
        spriteAspect: spriteMeta?.ringAspect,
      });
      const ringWrap = computeRingWrapGeometry(
        fingerAnchor.widthPx,
        calibratedRingWidthPx
      );

      instances.push({
        keySuffix: `SR_${ringFinger}`,
        xPct: fingerAnchor.xPct + tr.fitOffsetX,
        yPct: fingerAnchor.yPct + tr.fitOffsetY,
        rollDeg: fingerAnchor.angleDeg - ringBaseAngle + tr.rotationDeg,
        widthPx: calibratedRingWidthPx,
        scale: userScaleRatio,
        ringWrap,
      });
      return instances;
    }
  }

  // --- 3. СТУДИЙНЫЕ МОДЕЛИ «ПОРТРЕТ» И «ШЕЯ И УШИ» (EARRINGS) ---
  if (
    !useTrackedMedia &&
    slot === 'EARRINGS' &&
    (studioPreset === 'PORTRAIT' || studioPreset === 'DECOLLETE')
  ) {
    const faceMetrics =
      studioPreset === 'DECOLLETE'
        ? computeStudioDecolleteMetrics(stageW, stageH)
        : computeStudioPortraitMetrics(stageW, stageH);
    const earringWidthPx = computeEarringWidthPx({
      widthMm: product.widthMm,
      heightMm: product.heightMm,
      pxPerMm: faceMetrics.pxPerMm,
      spriteAspect: spriteMeta?.earringLeftAspect,
    });
    instances.push({
      keySuffix: 'SE',
      xPct: faceMetrics.earXPct + tr.fitOffsetX,
      yPct: faceMetrics.earYPct + tr.fitOffsetY,
      rollDeg: faceMetrics.earRollDeg - (product.baseAngleDeg ?? 0) + tr.rotationDeg,
      headRollDeg:
        (faceMetrics.earHeadRollDeg ?? faceMetrics.earRollDeg) -
        (product.baseAngleDeg ?? 0) +
        tr.rotationDeg,
      widthPx: earringWidthPx * savedProductScale,
      scale: userScaleRatio,
      side: 'L',
      perspectiveScaleX: faceMetrics.perspectiveScaleX ?? 1,
      perspectiveScaleY: faceMetrics.perspectiveScaleY ?? 1,
      opacity: 1,
    });
    return instances;
  }

  // --- 3B. СТУДИЙНЫЕ МОДЕЛИ «ШЕЯ И УШИ» И «ПОРТРЕТ» (CHAINS, PENDANTS, BROOCH) ---
  if (
    !useTrackedMedia &&
    (slot === 'CHAINS' || slot === 'PENDANTS' || slot === 'BROOCH') &&
    (studioPreset === 'DECOLLETE' || studioPreset === 'PORTRAIT')
  ) {
    const neckMetrics = computeStudioNeckMetrics(studioPreset, stageW, stageH, 0);
    const itemBaseAngle = product.baseAngleDeg ?? 0;

    if (slot === 'CHAINS') {
      const chainGeom = computeChainLengthGeometry({
        lengthCm: product.chainLengthCm,
        neckWidthPx: neckMetrics.neckWidthPx,
        spriteAspect: spriteMeta?.chainAspect,
        productScale: savedProductScale,
        neckToClaviclePx: neckMetrics.neckToClaviclePx,
        maxVisibleDropPx: neckMetrics.maxVisibleDropPx,
        apexOffsetX: neckMetrics.apexOffsetX,
      });
      instances.push({
        keySuffix: 'SC',
        xPct: neckMetrics.neckXPct + tr.fitOffsetX,
        yPct: neckMetrics.neckYPct + chainGeom.topYShiftPct + tr.fitOffsetY,
        rollDeg: neckMetrics.neckAngleDeg - itemBaseAngle + tr.rotationDeg,
        widthPx: chainGeom.widthPx,
        scale: userScaleRatio,
        perspectiveScaleX: neckMetrics.perspectiveScaleX,
        chainLengthCm: chainGeom.lengthCm,
        chainTargetAspect: chainGeom.targetAspect,
        chainDropScaleY: chainGeom.dropScaleY,
        chainNeckYaw: neckMetrics.neckYaw,
        chainApexOffsetX: chainGeom.apexOffsetX,
        chainAnchorY: chainGeom.recommendedAnchorY,
      });
      return instances;
    }

    if (slot === 'PENDANTS') {
      const pendantWidthPx =
        computeSpriteWidthPx({
          widthMm: product.widthMm,
          heightMm: product.heightMm,
          pxPerMm: neckMetrics.pxPerMm,
          fallbackPx: neckMetrics.neckWidthPx * 0.42,
          minPx: 26,
          maxPx: 220,
        }) * savedProductScale;
      instances.push({
        keySuffix: 'SP',
        xPct: neckMetrics.pendantXPct + tr.fitOffsetX,
        yPct: neckMetrics.pendantYPct + tr.fitOffsetY,
        rollDeg: neckMetrics.neckAngleDeg * 0.35 - itemBaseAngle + tr.rotationDeg,
        widthPx: pendantWidthPx,
        scale: userScaleRatio,
        perspectiveScaleX: neckMetrics.perspectiveScaleX,
      });
      return instances;
    }

    const broochWidthPx =
      computeSpriteWidthPx({
        widthMm: product.widthMm,
        heightMm: product.heightMm,
        pxPerMm: neckMetrics.pxPerMm,
        fallbackPx: neckMetrics.neckWidthPx * 0.48,
        minPx: 28,
        maxPx: 240,
      }) * savedProductScale;
    instances.push({
      keySuffix: 'SBR',
      xPct: neckMetrics.broochXPct + tr.fitOffsetX,
      yPct: neckMetrics.broochYPct + tr.fitOffsetY,
      rollDeg: -itemBaseAngle + tr.rotationDeg,
      widthPx: broochWidthPx,
      scale: userScaleRatio,
    });
    return instances;
  }

  // --- 4. FALLBACK (до захвата MediaPipe или для прочих слотов) ---
  if (slot === 'EARRINGS') {
    const fallbackMetrics = computeStudioPortraitMetrics(stageW, stageH);
    const earringWidthPx = computeEarringWidthPx({
      widthMm: product.widthMm,
      heightMm: product.heightMm,
      pxPerMm: fallbackMetrics.pxPerMm,
      spriteAspect: spriteMeta?.earringLeftAspect,
    });
    instances.push({
      keySuffix: 'SEF',
      xPct: tr.x + tr.fitOffsetX,
      yPct: tr.y + tr.fitOffsetY,
      rollDeg: tr.rotationDeg,
      headRollDeg: tr.rotationDeg,
      widthPx: earringWidthPx,
      scale: userScaleRatio,
      side: 'L',
      perspectiveScaleX: 1,
      perspectiveScaleY: 1,
      opacity: 1,
    });
    return instances;
  }

  if (slot === 'RINGS') {
    const fallbackHand = computeStudioHandMetrics(stageW, stageH);
    const fingerAnchor =
      fallbackHand.fingers[ringFinger] ?? fallbackHand.fingers.ring;
    const calibratedRingWidthPx = computeRingWidthPx({
      fingerWidthPx: fingerAnchor.widthPx,
      finger: ringFinger,
      widthMm: product.widthMm,
      heightMm: product.heightMm,
      pxPerMm: fallbackHand.pxPerMm,
      spriteAspect: spriteMeta?.ringAspect,
    });
    const ringWrap = computeRingWrapGeometry(
      fingerAnchor.widthPx,
      calibratedRingWidthPx
    );
    instances.push({
      keySuffix: `SRF_${ringFinger}`,
      xPct: tr.x + tr.fitOffsetX,
      yPct: tr.y + tr.fitOffsetY,
      rollDeg: tr.rotationDeg - (product.baseAngleDeg ?? 0),
      widthPx: calibratedRingWidthPx,
      scale: userScaleRatio,
      ringWrap,
    });
    return instances;
  }

  const fallbackBaseAngle =
    slot === 'BRACELETS'
      ? (spriteMeta?.braceletBaseAngleDeg ?? 0)
      : (product.baseAngleDeg ?? 0);
  if (slot === 'CHAINS') {
    const fallbackNeckPx = Math.max(100, Math.min(280, stageW * 0.36));
    const chainGeom = computeChainLengthGeometry({
      lengthCm: product.chainLengthCm,
      neckWidthPx: fallbackNeckPx,
      spriteAspect: spriteMeta?.chainAspect,
      productScale: savedProductScale,
      neckToClaviclePx: fallbackNeckPx * 0.5,
      maxVisibleDropPx: Math.max(110, stageH * 0.86 - (tr.y / 100) * stageH),
      apexOffsetX: 0,
    });
    instances.push({
      keySuffix: 'S',
      xPct: tr.x + tr.fitOffsetX,
      yPct: tr.y + chainGeom.topYShiftPct + tr.fitOffsetY,
      rollDeg: tr.rotationDeg - fallbackBaseAngle,
      widthPx: chainGeom.widthPx,
      scale: userScaleRatio,
      chainLengthCm: chainGeom.lengthCm,
      chainTargetAspect: chainGeom.targetAspect,
      chainDropScaleY: chainGeom.dropScaleY,
      chainNeckYaw: 0,
      chainApexOffsetX: 0,
      chainAnchorY: chainGeom.recommendedAnchorY,
    });
    return instances;
  }
  const fallbackWidthPx = baseWidthPx * savedProductScale * widthMmScale;
  instances.push({
    keySuffix: 'S',
    xPct: tr.x + tr.fitOffsetX,
    yPct: tr.y + tr.fitOffsetY,
    rollDeg: tr.rotationDeg - fallbackBaseAngle,
    widthPx: fallbackWidthPx,
    scale: userScaleRatio,
  });
  return instances;
}
