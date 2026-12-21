import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Bracelet3DAssets,
  prepareBracelet3DAssetsFromUrl,
} from '../utils/spriteProcessing';
import { BraceletFidelityReport } from '../utils/braceletFidelity';
import {
  BraceletCalibrationConfig,
  BraceletProductRenderProfile,
  getBraceletCalibration,
  resolveBraceletProductRenderProfile,
} from '../utils/braceletCalibration';
import { RingMetalFinish } from './Ring3DOverlay';

/**
 * WebGL canvas padding ratios around the bracelet width/height so 3D pitch curvature,
 * curved wrist contact shadows, beveled rim thickness, and clearance side-wraps
 * never clip at canvas borders.
 */
export const BRACELET_3D_CANVAS_PAD_X = 1.46;
export const BRACELET_3D_CANVAS_PAD_Y = 2.65;

/** Realistic smartphone portrait perspective camera for true 3D wrist cylindrical depth */
export const BRACELET_3D_CAMERA_FOV = 36;
export const BRACELET_3D_CAMERA_Z = 9.4;

export interface Bracelet3DRenderParams {
  /** Authoritative catalog product ID to isolate per-product loading state & calibration */
  productId?: string;
  /** Optional catalog SKU (e.g., BP001, BP002, XP-1792, XP-2479) for product-specific calibration */
  productSku?: string;
  /** Raw or normalized transparent PNG URL of the bracelet */
  spriteUrl: string;
  /** Saved product base angle in degrees (used for leveling before 3D un-arching) */
  savedBaseAngleDeg?: number;
  /** Final outer bracelet width on stage in CSS pixels */
  braceletWidthPx: number;
  /** Measured / anatomical wrist skin width on stage in CSS pixels */
  wristWidthPx: number;
  /** Radial clearance ratio (bracelet radius / wrist radius, typically 1.03..1.14) */
  clearanceRatio?: number;
  /** Signed 3D hand yaw around forearm axis in degrees (-38..+38) */
  wristYawDeg?: number;
  /** Signed 3D wrist pitch tilt toward/away from camera in degrees (-22..+32) */
  wristPitchDeg?: number;
  /** Elliptical wrist cross-section depth-to-width ratio (~0.62..0.82) */
  wristDepthRatio?: number;
  /** Upper forearm taper ratio relative to wrist center */
  topWidthRatio?: number;
  /** Lower forearm taper ratio relative to wrist center */
  bottomWidthRatio?: number;
  /** 2D roll angle in degrees (used to orient directional specular highlights) */
  rollDeg?: number;
  /** Physical bracelet band width in mm (used to guard realistic band height) */
  bandWidthMm?: number | null;
  /** Anatomical pixels per mm at the wrist plane */
  pxPerMm?: number | null;
  /** Metal finish hint from catalog metadata */
  metalFinishHint?: RingMetalFinish | null;
  /** Sampled ambient light direction in degrees */
  lightAngleDeg?: number;
  /** Sampled ambient scene exposure (0.75..1.35) */
  lightExposure?: number;
  /** Sampled ambient light warmth (-1..+1) */
  lightWarmth?: number;
  /** Real segmented wrist foreground mask canvas from wristGeometry (for dual-stage rear occlusion) */
  wristMaskCanvas?: HTMLCanvasElement | null;
  /** Ratio of wristMaskCanvas horizontal span to measured wrist width (typically ~2.4) */
  wristMaskWidthRatio?: number | null;
  /** Ratio of wristMaskCanvas vertical span to measured wrist width (typically ~1.65) */
  wristMaskHeightRatio?: number | null;
  /** Effective CSS zoom/scale multiplier applied above the overlay (1.0..2.4+); drives crisp WebGL backing pixelRatio */
  zoomScale?: number;
  /** Optional internal dev calibration overrides */
  calibration?: Partial<BraceletCalibrationConfig> | null;
}

export interface Bracelet3DOverlayProps extends Bracelet3DRenderParams {
  /** Adaptive optics CSS filter (brightness/contrast/saturation only — no flat drop-shadow) */
  cssFilter?: string;
  /** Fallback 2D sprite URL if WebGL is unavailable or current asset fails to prepare */
  fallback2DSpriteUrl?: string;
  /** Invoked when first 3D bracelet frame renders */
  onReady?: () => void;
  /** Invoked if WebGL is unavailable, context is lost, or current product asset falls back to 2D */
  onFallback2D?: () => void;
  /** Invoked with product fidelity validation results after preparing the AR asset */
  onFidelityValidated?: (report: BraceletFidelityReport) => void;
}

/**
 * Pure state-transition helper separating permanent WebGL initialization failure
 * from recoverable per-product asset loading failure.
 */
export function resolveBraceletOverlayRenderMode(params: {
  webglInitFailed: boolean;
  assetLoadFailed: boolean;
  assetsReady: boolean;
}): {
  keepWebGLMounted: boolean;
  showWebGLCanvas: boolean;
  show2DFallback: boolean;
} {
  const { webglInitFailed, assetLoadFailed, assetsReady } = params;
  return {
    keepWebGLMounted: !webglInitFailed,
    showWebGLCanvas: !webglInitFailed && !assetLoadFailed && assetsReady,
    show2DFallback: webglInitFailed || assetLoadFailed,
  };
}

/**
 * Computes a zoom-aware WebGL backing pixelRatio so zooming the AR stage (1.0x -> 2.4x)
 * renders native screen pixels instead of CSS-stretching a low-resolution canvas bitmap,
 * while clamping safely to GPU memory limits on mobile and software renderers.
 */
export function computeEffectiveBraceletPixelRatio(params: {
  devicePixelRatio: number;
  zoomScale: number;
  canvasCssW: number;
  canvasCssH: number;
  isSoftwareGl: boolean;
  maxTextureSize?: number;
  maxPixelRatioCap?: number;
}): number {
  const baseDpr = Math.max(1, Math.min(3.5, params.devicePixelRatio || 1));
  const safeZoom = Math.max(1, Math.min(3.5, Number.isFinite(params.zoomScale) ? params.zoomScale : 1));
  const safeMaxDim = Math.max(32, params.canvasCssW, params.canvasCssH);
  const ratioCap =
    typeof params.maxPixelRatioCap === 'number' && params.maxPixelRatioCap > 1
      ? params.maxPixelRatioCap
      : 6;
  const gpuLimit =
    typeof params.maxTextureSize === 'number' && params.maxTextureSize > 512
      ? Math.min(2048, params.maxTextureSize >> 1)
      : 2048;
  const maxBackingDim = params.isSoftwareGl ? 1024 : gpuLimit;
  const desired = params.isSoftwareGl
    ? Math.min(2, safeZoom)
    : Math.min(ratioCap, Math.max(2, baseDpr) * safeZoom);
  const dimLimited = maxBackingDim / safeMaxDim;
  const clamped = Math.max(1, Math.min(desired, dimLimited));
  // Quantize to 0.25 increments to avoid per-frame backbuffer reallocation during smooth pinch-zoom
  return Math.max(1, Math.round(clamped * 4) / 4);
}

/**
 * Computes zoom-adaptive mipmap LOD bias for the front bracelet albedo texture:
 * keeps thin high-aspect bands sharp during minification at 1.0x (-0.54) while relaxing
 * smoothly at high zoom (2.0x-2.4x -> -0.16) to avoid excessive sharpening or diagonal aliasing.
 */
export function computeBraceletTexLodBias(zoomScale: number): number {
  const safeZoom = Math.max(1, Math.min(2.4, Number.isFinite(zoomScale) ? zoomScale : 1));
  const t = (safeZoom - 1) / 1.4;
  return Number((-0.54 + t * 0.38).toFixed(3));
}

/**
 * Computes synchronized albedo & PBR (normal/roughness/metalness) mipmap LOD biases.
 * Returns exact default behavior for non-BP001 products (`opticalDetailMode = false`).
 * For BP001 (`opticalDetailMode = true`), preserves crisp stone silhouettes at 1.0x and
 * facet/prong sharpness up to 2.4x by preventing PBR maps from sampling blurrier mip levels.
 */
export function computeBraceletOpticalLodBiases(
  zoomScale: number,
  opticalDetailMode: boolean
): { albedoLodBias: number; pbrLodBias: number } {
  if (!opticalDetailMode) {
    return {
      albedoLodBias: computeBraceletTexLodBias(zoomScale),
      pbrLodBias: 0,
    };
  }
  const safeZoom = Math.max(1, Math.min(2.4, Number.isFinite(zoomScale) ? zoomScale : 1));
  const t = (safeZoom - 1) / 1.4;
  return {
    albedoLodBias: Number((-0.95 + t * 0.4).toFixed(3)),
    pbrLodBias: Number((-0.85 + t * 0.4).toFixed(3)),
  };
}

export interface BraceletPerspectiveMetrics {
  worldPerPx: number;
  wristRx: number;
  wristRz: number;
  brRx: number;
  brRz: number;
  /** Ratio of side-edge apparent scale to front-center apparent scale (< 1.0 = real perspective compression) */
  sideToFrontPerspectiveRatio: number;
  /** Projected vertical curve sag from lateral edge to front center in CSS pixels */
  frontCurveSagPx: number;
  /** Exact analytical outer silhouette half-width in CSS pixels (matches braceletWidthPx * 0.5) */
  projectedOuterHalfWidthPx: number;
  /** Exact perspective tangent horizon angle in degrees where ellipse surface turns away from camera */
  horizonAngleDeg: number;
  /** Front+side mesh angular half-span in degrees (always > horizonAngleDeg so 0% of silhouette is culled) */
  frontVisibleHalfDeg: number;
  /** Rear mesh angular start in degrees (always < horizonAngleDeg for seamless zero-gap transition) */
  rearOverlapStartDeg: number;
  /** True elliptical arc length of the visible front+side shell in world units */
  frontArcLength: number;
  /** Physical 3D band height in world units preserving 1:1 gemstone/link aspect ratio */
  bandHeightWorld: number;
  /** Resulting front gemstone/link aspect ratio (1.00 = exact catalog proportion preservation) */
  frontGemstoneAspectRatio: number;
}

/**
 * Computes exact numerical arc length along the elliptical wrist cross-section
 * `x = rx * sin(theta), z = rz * cos(theta)` between `[thetaStart, thetaEnd]`.
 */
export function computeEllipticalArcLength(
  rx: number,
  rz: number,
  thetaStart: number,
  thetaEnd: number,
  steps = 64
): number {
  const n = Math.max(8, Math.round(steps));
  let total = 0;
  let prevX = rx * Math.sin(thetaStart);
  let prevZ = rz * Math.cos(thetaStart);
  for (let i = 1; i <= n; i++) {
    const th = thetaStart + ((thetaEnd - thetaStart) * i) / n;
    const x = rx * Math.sin(th);
    const z = rz * Math.cos(th);
    total += Math.hypot(x - prevX, z - prevZ);
    prevX = x;
    prevZ = z;
  }
  return total;
}

/**
 * Computes exact perspective-compensated 3D elliptical semi-axes, dynamic camera horizon angle,
 * gap-free rear overlap angles, and 1:1 arc-length band height so the bracelet physically wraps
 * around the 3D wrist cylinder right to the exact silhouette turn with zero culling cutoff or distortion.
 */
export function computeBraceletPerspectiveMetrics(params: {
  braceletWidthPx: number;
  wristWidthPx: number;
  clearanceRatio: number;
  depthRatio: number;
  pitchDeg: number;
  canvasW: number;
  canvasH: number;
  bandAspect?: number;
  frontWrapBiasDeg?: number;
}): BraceletPerspectiveMetrics {
  const safeW = Math.max(32, params.canvasW);
  const safeH = Math.max(32, params.canvasH);
  const safeBraceletPx = Math.max(28, params.braceletWidthPx);
  const safeClearance = Math.max(1.02, Math.min(1.16, params.clearanceRatio));
  const safeDepth = Math.max(0.45, Math.min(0.95, params.depthRatio));
  const clampedAspect = Math.max(
    0.045,
    Math.min(0.62, params.bandAspect && params.bandAspect > 0 ? params.bandAspect : 0.16)
  );

  const visibleWorldH =
    2 * BRACELET_3D_CAMERA_Z * Math.tan((BRACELET_3D_CAMERA_FOV * 0.5 * Math.PI) / 180);
  const visibleWorldW = visibleWorldH * (safeW / safeH);
  const worldPerPx = visibleWorldW / safeW;

  // Solve tangent-projection equation: brRx / sqrt(1 - (brRx * depth / Z)^2) = desiredHalfW
  const desiredHalfW = safeBraceletPx * 0.5 * worldPerPx;
  const k = (desiredHalfW * safeDepth) / BRACELET_3D_CAMERA_Z;
  const brRx = desiredHalfW / Math.sqrt(1 + k * k);
  const brRz = brRx * safeDepth;

  const wristRx = brRx / safeClearance;
  const wristRz = wristRx * safeDepth;

  // Dynamic camera horizon tangent angle: where elliptical cylinder surface normal becomes perpendicular to view ray
  const cosHorizon = Math.min(0.85, Math.max(0.05, brRz / BRACELET_3D_CAMERA_Z));
  const thetaHorizonRad = Math.acos(cosHorizon);
  const horizonAngleDeg = (thetaHorizonRad * 180) / Math.PI;

  // Front+side shell covers 100% of visible surface up to and slightly past horizon -> ZERO back-face culling cutoff
  const userBiasDeg =
    typeof params.frontWrapBiasDeg === 'number' && Number.isFinite(params.frontWrapBiasDeg)
      ? (params.frontWrapBiasDeg - 82) * 0.45
      : 0;
  const frontVisibleHalfDeg = Math.max(
    horizonAngleDeg + 1.8,
    Math.min(88, horizonAngleDeg + 3.5 + userBiasDeg)
  );
  const frontHalfRad = (frontVisibleHalfDeg * Math.PI) / 180;

  // Rear shell starts strictly BEFORE horizonAngleDeg -> seamless 11+ degree overlap with zero silhouette gap
  const rearOverlapStartDeg = Math.max(56, horizonAngleDeg - 8.5);

  const frontArcLength = computeEllipticalArcLength(brRx, brRz, -frontHalfRad, frontHalfRad, 64);
  // Exact 1:1 physical gemstone/link proportion mapping along arc length
  const bandHeightWorld = frontArcLength * clampedAspect;
  const frontGemstoneAspectRatio =
    bandHeightWorld / Math.max(1e-5, frontArcLength * clampedAspect);

  const pitchRad = (params.pitchDeg * Math.PI) / 180;
  const frontZ = brRz * Math.cos(pitchRad);
  const frontScale = BRACELET_3D_CAMERA_Z / Math.max(2, BRACELET_3D_CAMERA_Z - frontZ);
  const sideToFrontPerspectiveRatio = 1 / frontScale;
  const frontCurveSagPx =
    (brRz * Math.sin(Math.abs(pitchRad)) * frontScale) / Math.max(1e-5, worldPerPx);

  const sinTangent = Math.min(0.95, brRz / BRACELET_3D_CAMERA_Z);
  const projectedOuterHalfWidthPx =
    brRx / Math.sqrt(Math.max(0.05, 1 - sinTangent * sinTangent)) / Math.max(1e-5, worldPerPx);

  return {
    worldPerPx,
    wristRx,
    wristRz,
    brRx,
    brRz,
    sideToFrontPerspectiveRatio,
    frontCurveSagPx,
    projectedOuterHalfWidthPx,
    horizonAngleDeg,
    frontVisibleHalfDeg,
    rearOverlapStartDeg,
    frontArcLength,
    bandHeightWorld,
    frontGemstoneAspectRatio,
  };
}

// --- Software WebGL & capability probe (cached once per session) ---
let cachedBraceletWebGLSupport: boolean | null = null;
let cachedBraceletSoftwareGl: boolean | null = null;

function probeWebGL(): { supported: boolean; isSoftware: boolean } {
  if (cachedBraceletWebGLSupport !== null && cachedBraceletSoftwareGl !== null) {
    return {
      supported: cachedBraceletWebGLSupport,
      isSoftware: cachedBraceletSoftwareGl,
    };
  }
  if (typeof document === 'undefined') {
    cachedBraceletWebGLSupport = false;
    cachedBraceletSoftwareGl = true;
    return { supported: false, isSoftware: true };
  }
  try {
    const probe = document.createElement('canvas');
    const gl =
      (probe.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (probe.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) {
      cachedBraceletWebGLSupport = false;
      cachedBraceletSoftwareGl = true;
      return { supported: false, isSoftware: true };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedBraceletWebGLSupport = true;
    cachedBraceletSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(
      gpu
    );
  } catch {
    cachedBraceletWebGLSupport = false;
    cachedBraceletSoftwareGl = true;
  }
  return {
    supported: cachedBraceletWebGLSupport,
    isSoftware: cachedBraceletSoftwareGl,
  };
}

export function isBracelet3DWebGLAvailable(): boolean {
  return probeWebGL().supported;
}

/**
 * Computes consistent logical box & WebGL canvas dimensions for both live `<Bracelet3DOverlay />`
 * and offscreen `renderBracelet3DToCanvas()` snapshot export.
 */
export function computeBracelet3DCanvasSize(
  braceletWidthPx: number,
  bandAspect: number
): {
  safeAspect: number;
  bandHeightPx: number;
  canvasW: number;
  canvasH: number;
} {
  const safeW = Math.max(28, Number.isFinite(braceletWidthPx) ? braceletWidthPx : 96);
  const safeAspect = Math.max(
    0.045,
    Math.min(0.62, Number.isFinite(bandAspect) && bandAspect > 0 ? bandAspect : 0.16)
  );
  const bandHeightPx = Math.max(10, safeW * safeAspect);
  const canvasW = Math.max(52, safeW * BRACELET_3D_CANVAS_PAD_X);
  const canvasH = Math.max(
    64,
    Math.max(bandHeightPx * BRACELET_3D_CANVAS_PAD_Y, safeW * 0.92)
  );
  return { safeAspect, bandHeightPx, canvasW, canvasH };
}

/**
 * Builds a procedural soft curved contact-shadow texture that hugs the wrist skin
 * directly beneath the bracelet band (warm skin-toned tight contact crease + soft falloff,
 * zero harsh dark outlines).
 */
function createContactShadowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Vertical profile: clean zero-halo upper region + tight warm skin-contact crease directly
  // beneath the bracelet's lower gallery rim, tapering smoothly downward into skin.
  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, 'rgba(38, 19, 10, 0)');
  vGrad.addColorStop(0.24, 'rgba(38, 19, 10, 0)');
  vGrad.addColorStop(0.38, 'rgba(34, 15, 7, 0.28)');
  vGrad.addColorStop(0.49, 'rgba(28, 12, 6, 0.74)');
  vGrad.addColorStop(0.62, 'rgba(34, 15, 8, 0.34)');
  vGrad.addColorStop(0.82, 'rgba(38, 18, 9, 0.08)');
  vGrad.addColorStop(1.0, 'rgba(38, 18, 9, 0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  // Smooth lateral tapering toward wrist contour edges so shadow blends organically into skin
  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, w, 0);
  hGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0)');
  hGrad.addColorStop(0.09, 'rgba(0, 0, 0, 0.58)');
  hGrad.addColorStop(0.22, 'rgba(0, 0, 0, 1)');
  hGrad.addColorStop(0.78, 'rgba(0, 0, 0, 1)');
  hGrad.addColorStop(0.91, 'rgba(0, 0, 0, 0.58)');
  hGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Clean, tight two-zone contact shadow specifically calibrated for BP001 (5mm 18K gold + white CZ):
 * completely clear above the upper rim (zero dark upper outline), crisp warm-umber contact crease
 * directly under the lower gold gallery edge, and airy skin-blended lateral falloff.
 */
function createBp001ContactShadowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const vGrad = ctx.createLinearGradient(0, 0, 0, h);
  vGrad.addColorStop(0.0, 'rgba(46, 25, 14, 0)');
  vGrad.addColorStop(0.42, 'rgba(46, 25, 14, 0)');
  vGrad.addColorStop(0.51, 'rgba(40, 21, 11, 0.34)');
  vGrad.addColorStop(0.58, 'rgba(34, 17, 9, 0.64)');
  vGrad.addColorStop(0.68, 'rgba(42, 22, 12, 0.26)');
  vGrad.addColorStop(0.84, 'rgba(48, 26, 15, 0.05)');
  vGrad.addColorStop(1.0, 'rgba(48, 26, 15, 0)');
  ctx.fillStyle = vGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.globalCompositeOperation = 'destination-in';
  const hGrad = ctx.createLinearGradient(0, 0, w, 0);
  hGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0)');
  hGrad.addColorStop(0.12, 'rgba(0, 0, 0, 0.48)');
  hGrad.addColorStop(0.26, 'rgba(0, 0, 0, 1)');
  hGrad.addColorStop(0.74, 'rgba(0, 0, 0, 1)');
  hGrad.addColorStop(0.88, 'rgba(0, 0, 0, 0.48)');
  hGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = hGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 1×1 transparent placeholder texture when no segmented wrist mask is supplied */
function createFallbackMaskTexture(): THREE.DataTexture {
  const data = new Uint8Array([0, 0, 0, 0]);
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds a tapered 3D elliptical wrist cylinder geometry for hardware Z-buffer occlusion.
 * Matches the wrist's real width, anatomical elliptical depth, and measured forearm taper.
 */
function createWristOccluderGeometry(
  wristRx: number,
  wristRz: number,
  height: number,
  topScale: number,
  bottomScale: number,
  radialSegs = 48,
  heightSegs = 8
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const vertCount = (radialSegs + 1) * (heightSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const halfH = height * 0.5;
  let vIdx = 0;
  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs; // 0 (bottom forearm) -> 1 (top toward hand)
    const y = (v - 0.5) * 2 * halfH;
    const taper =
      v < 0.5
        ? bottomScale + (1 - bottomScale) * (v * 2)
        : 1 + (topScale - 1) * ((v - 0.5) * 2);

    const rx = wristRx * taper;
    const rz = wristRz * taper;

    for (let ix = 0; ix <= radialSegs; ix++) {
      const theta = (ix / radialSegs) * Math.PI * 2;
      positions[vIdx * 3] = rx * Math.sin(theta);
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = rz * Math.cos(theta);
      vIdx++;
    }
  }

  const stride = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = (iy + 1) * stride + ix;
      const d = c + 1;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an elliptical 3D curved bracelet band spanning `[thetaStart, thetaEnd]` with:
 * - TRUE ARC-LENGTH UV PARAMETERIZATION so gemstones, links, and decorative motifs preserve
 *   their exact catalog proportions without horizontal stretching at the curved wrist sides.
 * - `aWrapAngle` and `aCrossV` vertex attributes for physically grounded cylindrical side-wrap
 *   shading, top-bevel highlights, and warm skin-bounce without harsh artificial outlines.
 */
function createEllipticalBandGeometry(params: {
  rx: number;
  rz: number;
  bandHeight: number;
  thetaStart: number;
  thetaEnd: number;
  segsU: number;
  segsV: number;
  radialThicknessBump?: number;
}): THREE.BufferGeometry {
  const {
    rx,
    rz,
    bandHeight,
    thetaStart,
    thetaEnd,
    segsU,
    segsV,
    radialThicknessBump = 0,
  } = params;

  const geo = new THREE.BufferGeometry();
  const vertCount = (segsU + 1) * (segsV + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const wrapAngles = new Float32Array(vertCount);
  const crossVs = new Float32Array(vertCount);
  const indices: number[] = [];

  // Cumulative elliptical arc length along theta -> uniform physical texture mapping
  const thetas = new Float32Array(segsU + 1);
  const cumArc = new Float32Array(segsU + 1);
  let totalArc = 0;
  for (let iu = 0; iu <= segsU; iu++) {
    const t = iu / segsU;
    const th = thetaStart + (thetaEnd - thetaStart) * t;
    thetas[iu] = th;
    if (iu > 0) {
      const prevTh = thetas[iu - 1];
      const dx = rx * (Math.sin(th) - Math.sin(prevTh));
      const dz = rz * (Math.cos(th) - Math.cos(prevTh));
      totalArc += Math.hypot(dx, dz);
    }
    cumArc[iu] = totalArc;
  }
  const safeTotalArc = Math.max(1e-5, totalArc);
  const halfH = bandHeight * 0.5;
  const maxAbsTheta = Math.max(0.4, Math.abs(thetaStart), Math.abs(thetaEnd));

  let vIdx = 0;
  for (let iv = 0; iv <= segsV; iv++) {
    const v = iv / segsV; // 0 (bottom) -> 1 (top)
    const vNorm = (v - 0.5) * 2; // -1..+1
    const y = vNorm * halfH;
    // Pillowed 3D cross-sectional crown gives raised stone/setting dimensionality & metallic edge bevels
    const crownProfile = Math.pow(Math.max(0, 1 - vNorm * vNorm), 0.72);
    const dome = 1 + radialThicknessBump * crownProfile;

    for (let iu = 0; iu <= segsU; iu++) {
      const th = thetas[iu];
      const sinT = Math.sin(th);
      const cosT = Math.cos(th);

      positions[vIdx * 3] = rx * dome * sinT;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = rz * dome * cosT;

      uvs[vIdx * 2] = cumArc[iu] / safeTotalArc;
      uvs[vIdx * 2 + 1] = v;
      wrapAngles[vIdx] = Math.min(1, Math.abs(th) / maxAbsTheta);
      crossVs[vIdx] = vNorm;
      vIdx++;
    }
  }

  const stride = segsU + 1;
  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = (iv + 1) * stride + iu;
      const d = c + 1;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aWrapAngle', new THREE.BufferAttribute(wrapAngles, 1));
  geo.setAttribute('aCrossV', new THREE.BufferAttribute(crossVs, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeTangents();
  return geo;
}

/**
 * Builds solid 3D top and bottom beveled metallic rims connecting the outer bracelet surface
 * `(rxOuter, rzOuter)` to the inner radial wall `(rxInner, rzInner)` across `[thetaStart, thetaEnd]`.
 * Gives the bracelet authentic physical thickness when viewed at natural wrist pitch angles
 * while inheriting the exact sprite's alpha cutouts and metal color along top/bottom edges.
 */
function createBevelEdgeRimGeometry(params: {
  rxOuter: number;
  rzOuter: number;
  rxInner: number;
  rzInner: number;
  bandHeight: number;
  thetaStart: number;
  thetaEnd: number;
  segsU: number;
}): THREE.BufferGeometry {
  const {
    rxOuter,
    rzOuter,
    rxInner,
    rzInner,
    bandHeight,
    thetaStart,
    thetaEnd,
    segsU,
  } = params;

  const geo = new THREE.BufferGeometry();
  const halfH = bandHeight * 0.5;
  const cols = segsU + 1;

  // Precompute arc-length UVs identical to createEllipticalBandGeometry so edges align seamlessly
  const thetas = new Float32Array(cols);
  const cumArc = new Float32Array(cols);
  let totalArc = 0;
  for (let iu = 0; iu <= segsU; iu++) {
    const th = thetaStart + (thetaEnd - thetaStart) * (iu / segsU);
    thetas[iu] = th;
    if (iu > 0) {
      const prevTh = thetas[iu - 1];
      totalArc += Math.hypot(
        rxOuter * (Math.sin(th) - Math.sin(prevTh)),
        rzOuter * (Math.cos(th) - Math.cos(prevTh))
      );
    }
    cumArc[iu] = totalArc;
  }
  const safeTotalArc = Math.max(1e-5, totalArc);

  // Two strips: top rim (2 rows) + bottom rim (2 rows) = 4 rows * cols vertices
  const vertCount = 4 * cols;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const writeRow = (
    rowIdx: number,
    rx: number,
    rz: number,
    y: number,
    uvV: number
  ) => {
    const base = rowIdx * cols;
    for (let iu = 0; iu <= segsU; iu++) {
      const th = thetas[iu];
      const idx = base + iu;
      positions[idx * 3] = rx * Math.sin(th);
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = rz * Math.cos(th);
      uvs[idx * 2] = cumArc[iu] / safeTotalArc;
      uvs[idx * 2 + 1] = uvV;
    }
  };

  // Top rim: outer -> inner (facing +Y upward toward elevated camera)
  writeRow(0, rxOuter, rzOuter, halfH, 0.94);
  writeRow(1, rxInner, rzInner, halfH * 0.94, 0.86);
  // Bottom rim: inner -> outer (facing -Y downward toward wrist)
  writeRow(2, rxInner, rzInner, -halfH * 0.94, 0.14);
  writeRow(3, rxOuter, rzOuter, -halfH, 0.06);

  for (let iu = 0; iu < segsU; iu++) {
    // Top strip (row 0 outer -> row 1 inner)
    const t0 = iu;
    const t1 = iu + 1;
    const t2 = cols + iu;
    const t3 = cols + iu + 1;
    indices.push(t0, t1, t3);
    indices.push(t0, t3, t2);

    // Bottom strip (row 2 inner -> row 3 outer)
    const b0 = 2 * cols + iu;
    const b1 = 2 * cols + iu + 1;
    const b2 = 3 * cols + iu;
    const b3 = 3 * cols + iu + 1;
    indices.push(b0, b1, b3);
    indices.push(b0, b3, b2);
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface Bracelet3DEngine {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  applyAssets: (
    assets: Bracelet3DAssets,
    hint?: RingMetalFinish | null,
    profile?: BraceletProductRenderProfile
  ) => void;
  clearAssets: () => void;
  updatePoseAndGeometry: (
    params: Bracelet3DRenderParams,
    assets: Bracelet3DAssets | null,
    canvasCssW: number,
    canvasCssH: number
  ) => void;
  renderNow: () => void;
  dispose: () => void;
}

function createBracelet3DEngine(
  canvas: HTMLCanvasElement
): Bracelet3DEngine | null {
  const { supported, isSoftware: isSoftwareGl } = probeWebGL();
  if (!supported) return null;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: !isSoftwareGl,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Color-faithful sRGB output (NoToneMapping prevents ACES desaturation/hue-shift of real catalog gold & gemstones)
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 0);
  renderer.sortObjects = true;

  const targetDpr = isSoftwareGl
    ? 1
    : Math.min(3, Math.max(2, window.devicePixelRatio || 2));
  renderer.setPixelRatio(targetDpr);

  const scene = new THREE.Scene();

  // Procedural Studio Environment Map (RoomEnvironment) for subtle specular gleam without washing out catalog albedo
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envTarget.texture;
  pmremGenerator.dispose();

  // Realistic portrait/smartphone perspective camera (FOV 36°, Z = 9.4) for genuine cylindrical depth
  const camera = new THREE.PerspectiveCamera(
    BRACELET_3D_CAMERA_FOV,
    1,
    0.5,
    100
  );
  camera.position.set(0, 0, BRACELET_3D_CAMERA_Z);
  camera.lookAt(0, 0, 0);

  // Photometric-unity 3-point studio jewelry lighting rig: reproduces exact catalog 18K gold
  // & white CZ tonal values at theta = 0 without clipping facets while sculpting 3D form curvature.
  const hemiLight = new THREE.HemisphereLight(0xfffdf9, 0xd8c6b7, 0.54);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfffaf2, 0.72);
  keyLight.position.set(4.2, 5.4, 9.8);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xf3f7ff, 0.24);
  rimLight.position.set(-5.6, 2.8, 5.8);
  scene.add(rimLight);

  // Shared live shader uniforms for real wrist-silhouette mask occlusion & cylindrical side shading
  const fallbackMaskTex = createFallbackMaskTexture();
  const maskUniforms = {
    uWristMask: { value: fallbackMaskTex as THREE.Texture },
    uHasWristMask: { value: 0 },
    uMaskScale: { value: new THREE.Vector2(0.5, 0.5) },
  };
  const wrapShadeUniforms = {
    uSideShade: { value: 1.0 },
    uSideWrapFalloff: { value: 0.28 },
    uEdgeFade: { value: 0.0 },
    uCzOpticalClarity: { value: 0.0 },
    uLightWarmth: { value: 0.06 },
    uTexLodBias: { value: -0.54 },
    uPbrLodBias: { value: 0.0 },
  };

  // Helper: attach wrist-silhouette foreground occlusion (discard rear pixels behind real wrist skin)
  const attachRearSkinMaskOcclusion = (mat: THREE.Material) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWristMask = maskUniforms.uWristMask;
      shader.uniforms.uHasWristMask = maskUniforms.uHasWristMask;
      shader.uniforms.uMaskScale = maskUniforms.uMaskScale;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec4 vMaskClipPos;`
        )
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vMaskClipPos = gl_Position;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uWristMask;
          uniform float uHasWristMask;
          uniform vec2 uMaskScale;
          varying vec4 vMaskClipPos;`
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          if (uHasWristMask > 0.5) {
            vec2 ndc = vMaskClipPos.xy / max(0.0001, vMaskClipPos.w);
            vec2 mUv = vec2(0.5 + ndc.x * uMaskScale.x, 0.5 + ndc.y * uMaskScale.y);
            if (mUv.x >= 0.0 && mUv.x <= 1.0 && mUv.y >= 0.0 && mUv.y <= 1.0) {
              float wristSkin = texture2D(uWristMask, mUv).a;
              if (wristSkin > 0.54) discard;
              diffuseColor.a *= smoothstep(0.54, 0.34, wristSkin);
            }
          }`
        );
    };
    mat.customProgramCacheKey = () => 'bracelet30_rear_skin_mask_v1';
  };

  // Rigid assembly containing wrist occluder + curved contact shadow + rear, inner-wall, bevel-rim, and front/side bracelet sections
  const wristAssembly = new THREE.Group();
  scene.add(wristAssembly);

  // --- LAYER 0: Hardware Z-buffer Depth-Only Wrist Occluder (3D hand occlusion) ---
  let occluderGeo = createWristOccluderGeometry(1, 0.72, 2.4, 1.04, 0.96, 40, 6);
  const occluderMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  const occluderMesh = new THREE.Mesh(occluderGeo, occluderMat);
  occluderMesh.renderOrder = 0;
  wristAssembly.add(occluderMesh);

  // --- LAYER 1: Wrist-Hugging Curved Contact Shadow (masked strictly to wrist skin) ---
  const shadowTex = createContactShadowTexture();
  const bp001ShadowTex = createBp001ContactShadowTexture();
  let shadowGeo = createEllipticalBandGeometry({
    rx: 1.006,
    rz: 0.724,
    bandHeight: 0.34,
    thetaStart: (-86 * Math.PI) / 180,
    thetaEnd: (86 * Math.PI) / 180,
    segsU: 32,
    segsV: 4,
  });
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    opacity: 0.46,
    depthTest: true,
    depthWrite: false,
    side: THREE.FrontSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  shadowMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWristMask = maskUniforms.uWristMask;
    shader.uniforms.uHasWristMask = maskUniforms.uHasWristMask;
    shader.uniforms.uMaskScale = maskUniforms.uMaskScale;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vMaskClipPos;`
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vMaskClipPos = gl_Position;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uWristMask;
        uniform float uHasWristMask;
        uniform vec2 uMaskScale;
        varying vec4 vMaskClipPos;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        if (uHasWristMask > 0.5) {
          vec2 ndc = vMaskClipPos.xy / max(0.0001, vMaskClipPos.w);
          vec2 mUv = vec2(0.5 + ndc.x * uMaskScale.x, 0.5 + ndc.y * uMaskScale.y);
          if (mUv.x >= 0.0 && mUv.x <= 1.0 && mUv.y >= 0.0 && mUv.y <= 1.0) {
            float wristSkin = texture2D(uWristMask, mUv).a;
            diffuseColor.a *= smoothstep(0.18, 0.68, wristSkin);
          } else {
            diffuseColor.a = 0.0;
          }
        }`
      );
  };
  shadowMat.customProgramCacheKey = () => 'bracelet30_shadow_skin_mask_v1';
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.renderOrder = 1;
  shadowMesh.visible = false;
  wristAssembly.add(shadowMesh);

  // --- LAYER 2: Rear Bracelet Section (curves behind wrist; dual-occluded by Layer 0 Z-buffer + real wrist skin mask) ---
  let rearGeo = createEllipticalBandGeometry({
    rx: 1.055,
    rz: 0.76,
    bandHeight: 0.28,
    thetaStart: (90 * Math.PI) / 180,
    thetaEnd: (270 * Math.PI) / 180,
    segsU: 32,
    segsV: 10,
  });
  const rearMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0.5, 0.47, 0.44),
    metalness: 0.3,
    roughness: 0.46,
    transparent: true,
    alphaTest: 0.14,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    envMapIntensity: 0.42,
  });
  attachRearSkinMaskOcclusion(rearMat);
  const rearMesh = new THREE.Mesh(rearGeo, rearMat);
  rearMesh.renderOrder = 2;
  rearMesh.visible = false;
  wristAssembly.add(rearMesh);

  // --- LAYER 3: Inner Back-Wall Volume (shows physical inner metal cavity at clearance edges behind wrist) ---
  let innerWallGeo = createEllipticalBandGeometry({
    rx: 1.01,
    rz: 0.727,
    bandHeight: 0.27,
    thetaStart: (76 * Math.PI) / 180,
    thetaEnd: (284 * Math.PI) / 180,
    segsU: 28,
    segsV: 8,
  });
  const innerWallMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0.42, 0.38, 0.35),
    metalness: 0.32,
    roughness: 0.46,
    transparent: true,
    alphaTest: 0.08,
    depthTest: true,
    depthWrite: true,
    side: THREE.BackSide,
    envMapIntensity: 0.3,
  });
  attachRearSkinMaskOcclusion(innerWallMat);
  const innerWallMesh = new THREE.Mesh(innerWallGeo, innerWallMat);
  innerWallMesh.renderOrder = 3;
  innerWallMesh.visible = false;
  wristAssembly.add(innerWallMesh);

  // --- LAYER 4: Solid 3D Top & Bottom Bevel Thickness Rims (catches directional highlights at natural wrist pitch) ---
  let bevelRimGeo = createBevelEdgeRimGeometry({
    rxOuter: 1.055,
    rzOuter: 0.76,
    rxInner: 1.012,
    rzInner: 0.729,
    bandHeight: 0.28,
    thetaStart: (-96 * Math.PI) / 180,
    thetaEnd: (96 * Math.PI) / 180,
    segsU: 56,
  });
  const bevelRimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0.92, 0.9, 0.88),
    metalness: 0.42,
    roughness: 0.28,
    transparent: true,
    alphaTest: 0.14,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
    envMapIntensity: 0.92,
  });
  const bevelRimMesh = new THREE.Mesh(bevelRimGeo, bevelRimMat);
  bevelRimMesh.renderOrder = 4;
  bevelRimMesh.visible = false;
  wristAssembly.add(bevelRimMesh);

  // --- LAYER 5: Front & Curving Side Bracelet Band (color-faithful PBR preserving 100% of original gemstones & links) ---
  let frontGeo = createEllipticalBandGeometry({
    rx: 1.085,
    rz: 0.80,
    bandHeight: 0.24,
    thetaStart: (-79 * Math.PI) / 180,
    thetaEnd: (79 * Math.PI) / 180,
    segsU: 68,
    segsV: 24,
    radialThicknessBump: 0.012,
  });
  const frontMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0.4,
    roughness: 0.84,
    clearcoat: 0.48,
    clearcoatRoughness: 0.085,
    bumpScale: 0.0038,
    normalScale: new THREE.Vector2(0.4, 0.4),
    transparent: true,
    alphaTest: 0.12,
    depthTest: true,
    depthWrite: true,
    side: THREE.FrontSide,
    envMapIntensity: 0.78,
  });
  frontMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSideShade = wrapShadeUniforms.uSideShade;
    shader.uniforms.uSideWrapFalloff = wrapShadeUniforms.uSideWrapFalloff;
    shader.uniforms.uEdgeFade = wrapShadeUniforms.uEdgeFade;
    shader.uniforms.uCzOpticalClarity = wrapShadeUniforms.uCzOpticalClarity;
    shader.uniforms.uLightWarmth = wrapShadeUniforms.uLightWarmth;
    shader.uniforms.uTexLodBias = wrapShadeUniforms.uTexLodBias;
    shader.uniforms.uPbrLodBias = wrapShadeUniforms.uPbrLodBias;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aWrapAngle;
        attribute float aCrossV;
        varying float vWrapAngle;
        varying float vCrossV;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vWrapAngle = aWrapAngle;
        vCrossV = aCrossV;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSideShade;
        uniform float uSideWrapFalloff;
        uniform float uEdgeFade;
        uniform float uCzOpticalClarity;
        uniform float uLightWarmth;
        uniform float uTexLodBias;
        uniform float uPbrLodBias;
        varying float vWrapAngle;
        varying float vCrossV;`
      )
      .replace(
        '#include <map_fragment>',
        `float bpCzMask = 0.0;
        float bpGoldMask = 0.0;
        #ifdef USE_MAP
          vec4 sampledDiffuseColor = texture2D( map, vMapUv, uTexLodBias );
          #ifdef DECODE_VIDEO_TEXTURE
            sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
          #endif
          diffuseColor *= sampledDiffuseColor;
          if (uCzOpticalClarity > 0.001) {
            float aMax = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
            float aMin = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
            float aSat = aMax > 0.001 ? (aMax - aMin) / aMax : 0.0;
            float aLuma = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            // Strictly isolate real white/neutral CZ stone pixels (linear sat < 0.26) while keeping 18K gold (linear sat > 0.50) untouched
            bpCzMask = uCzOpticalClarity * smoothstep(0.26, 0.12, aSat) * smoothstep(0.14, 0.34, aLuma);
            bpGoldMask = uCzOpticalClarity * (1.0 - bpCzMask) * smoothstep(0.28, 0.52, aSat) * smoothstep(0.06, 0.16, aLuma);
            if (bpCzMask > 0.001) {
              // Reveal authentic cut-stone internal facet depth via zero-shift micro-contrast around mid-table luminance
              float facetPivot = 0.55;
              float facetGain = 1.0 + 0.28 * bpCzMask;
              vec3 contrastedCz = clamp(vec3(facetPivot) + (diffuseColor.rgb - vec3(facetPivot)) * facetGain, 0.03, 1.0);
              // Subtle cool optical crystal neutrality strictly in shaded internal CZ facets
              float shadeFacet = smoothstep(0.62, 0.22, aLuma) * bpCzMask;
              contrastedCz *= mix(vec3(1.0), vec3(0.965, 0.99, 1.025), shadeFacet * 0.52);
              diffuseColor.rgb = mix(diffuseColor.rgb, contrastedCz, bpCzMask);
            }
          }
          if (uEdgeFade > 0.001) {
            diffuseColor.a *= 1.0 - smoothstep(0.93, 1.0, vWrapAngle) * uEdgeFade;
          }
        #endif`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness;
        #ifdef USE_ROUGHNESSMAP
          vec4 texelRoughness = uPbrLodBias < -0.001
            ? texture2D( roughnessMap, vRoughnessMapUv, uPbrLodBias )
            : texture2D( roughnessMap, vRoughnessMapUv );
          roughnessFactor *= texelRoughness.g;
        #endif`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `float metalnessFactor = metalness;
        #ifdef USE_METALNESSMAP
          vec4 texelMetalness = uPbrLodBias < -0.001
            ? texture2D( metalnessMap, vMetalnessMapUv, uPbrLodBias )
            : texture2D( metalnessMap, vMetalnessMapUv );
          metalnessFactor *= texelMetalness.b;
        #endif`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#ifdef USE_NORMALMAP_OBJECTSPACE
          normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
          #ifdef FLIP_SIDED
            normal = - normal;
          #endif
          #ifdef DOUBLE_SIDED
            normal = normal * faceDirection;
          #endif
          normal = normalize( normalMatrix * normal );
        #elif defined( USE_NORMALMAP_TANGENTSPACE )
          vec3 mapN = (uPbrLodBias < -0.001
            ? texture2D( normalMap, vNormalMapUv, uPbrLodBias ).xyz
            : texture2D( normalMap, vNormalMapUv ).xyz) * 2.0 - 1.0;
          #if defined( USE_PACKED_NORMALMAP )
            mapN = vec3( mapN.xy, sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) ) );
          #endif
          mapN.xy *= normalScale;
          normal = normalize( tbn * mapN );
        #elif defined( USE_BUMPMAP )
          normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
        #endif`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        // Natural 3D cylindrical form rolloff on curving left/right side sections turning away from camera
        float sideTurn = smoothstep(0.28, 1.0, vWrapAngle);
        float sideRoll = 1.0 - sideTurn * sideTurn * uSideWrapFalloff * uSideShade;
        // Subtle lower-rim skin-contact AO & warm skin bounce (zero artificial dark outline)
        float bottomRim = smoothstep(-0.24, -1.0, vCrossV);
        float contactAo = 1.0 - bottomRim * 0.16 * uSideShade;
        vec3 skinBounce = vec3(1.035 + uLightWarmth * 0.02, 0.985, 0.94 - uLightWarmth * 0.02);
        reflectedLight.directDiffuse *= sideRoll * contactAo;
        reflectedLight.indirectDiffuse *= mix(vec3(1.0), skinBounce, bottomRim * 0.48) * (0.88 + 0.12 * sideRoll) * contactAo;
        // Preserve crisp front stone brilliance & subtle metallic crown reflection along curved top bevel
        float topBevel = smoothstep(0.42, 0.96, vCrossV);
        reflectedLight.directSpecular *= (1.0 - sideTurn * 0.14 * uSideShade) * (1.0 + topBevel * 0.12);
        reflectedLight.indirectSpecular *= (1.0 - sideTurn * 0.16 * uSideShade) * (1.0 + topBevel * 0.08);
        if (bpCzMask > 0.001) {
          // High-IOR CZ crystal brilliance: restrain chalky diffuse scatter while sharpening neutral-white crown glints
          reflectedLight.directDiffuse *= mix(1.0, 0.9, bpCzMask);
          reflectedLight.indirectDiffuse *= mix(1.0, 0.92, bpCzMask);
          vec3 czSpecTint = mix(vec3(1.0), vec3(0.985, 0.995, 1.02), bpCzMask * 0.45);
          reflectedLight.directSpecular *= mix(1.0, 1.38, bpCzMask) * czSpecTint;
          reflectedLight.indirectSpecular *= mix(1.0, 1.24, bpCzMask) * czSpecTint;
        }
        if (bpGoldMask > 0.001) {
          // Subtle satin specular definition on 18K gold channel separators without altering hue
          reflectedLight.directSpecular *= 1.0 + bpGoldMask * 0.14;
        }`
      )
      .replace(
        '#include <tonemapping_fragment>',
        `#include <tonemapping_fragment>
        // C1-smooth hue-preserving optical highlight shoulder above 0.78 linear:
        // keeps 100% exact 18K gold & gemstone hues below 0.78 while smoothly compressing
        // bright CZ facet highlights so white stones keep internal structure instead of clipping flat white.
        float peakChan = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
        if (peakChan > 0.78) {
          float excess = peakChan - 0.78;
          float compressed = 0.78 + 0.22 * (excess / (0.22 + excess));
          gl_FragColor.rgb *= compressed / peakChan;
        }`
      );
  };
  frontMat.customProgramCacheKey = () => 'bracelet30_front_cyl_wrap_v6';
  const frontMesh = new THREE.Mesh(frontGeo, frontMat);
  frontMesh.renderOrder = 5;
  frontMesh.visible = false;
  wristAssembly.add(frontMesh);

  let activeTextures: THREE.CanvasTexture[] = [];
  let activeMaskTexture: THREE.CanvasTexture | null = null;
  let lastMaskCanvasRef: HTMLCanvasElement | null = null;
  let lastAssetsRef: Bracelet3DAssets | null = null;
  let lastGeoSig = '';
  let lastCanvasW = 0;
  let lastCanvasH = 0;
  let lastPixelRatio = targetDpr;

  const disposeActiveTextures = () => {
    for (const tex of activeTextures) tex.dispose();
    activeTextures = [];
  };

  const syncWristMaskTexture = (maskCanvas: HTMLCanvasElement | null | undefined) => {
    if (!maskCanvas) {
      if (activeMaskTexture) {
        activeMaskTexture.dispose();
        activeMaskTexture = null;
      }
      lastMaskCanvasRef = null;
      maskUniforms.uWristMask.value = fallbackMaskTex;
      maskUniforms.uHasWristMask.value = 0;
      return;
    }
    if (maskCanvas !== lastMaskCanvasRef) {
      if (activeMaskTexture) {
        activeMaskTexture.dispose();
      }
      const nextMask = new THREE.CanvasTexture(maskCanvas);
      nextMask.minFilter = THREE.LinearFilter;
      nextMask.magFilter = THREE.LinearFilter;
      nextMask.wrapS = THREE.ClampToEdgeWrapping;
      nextMask.wrapT = THREE.ClampToEdgeWrapping;
      nextMask.needsUpdate = true;
      activeMaskTexture = nextMask;
      lastMaskCanvasRef = maskCanvas;
      maskUniforms.uWristMask.value = nextMask;
    }
    maskUniforms.uHasWristMask.value = 1;
  };

  const clearAssets = () => {
    lastAssetsRef = null;
    disposeActiveTextures();
    frontMat.map = null;
    frontMat.bumpMap = null;
    frontMat.normalMap = null;
    frontMat.clearcoatNormalMap = null;
    frontMat.roughnessMap = null;
    frontMat.metalnessMap = null;
    frontMat.needsUpdate = true;
    bevelRimMat.map = null;
    bevelRimMat.needsUpdate = true;
    rearMat.map = null;
    rearMat.needsUpdate = true;
    innerWallMat.map = null;
    innerWallMat.needsUpdate = true;
    frontMesh.visible = false;
    bevelRimMesh.visible = false;
    innerWallMesh.visible = false;
    rearMesh.visible = false;
    shadowMesh.visible = false;
    renderer.clear();
  };

  const applyAssets = (
    assets: Bracelet3DAssets,
    hint?: RingMetalFinish | null,
    profile?: BraceletProductRenderProfile
  ) => {
    const p = profile ?? resolveBraceletProductRenderProfile({
      spriteUrl: assets.productAsset.sourceUrl,
      hasColoredGemstones: assets.productAsset.hasColoredGemstones,
      isClosedLoopSource: assets.detectedShape === 'closed_circle',
    });
    const finish = hint ?? assets.maps.detectedMetalTone;
    if (finish === 'silver') {
      frontMat.metalness = Math.min(0.54, p.metalnessScale + 0.06);
      frontMat.roughness = Math.max(0.68, p.roughnessScale - 0.06);
      frontMat.clearcoat = Math.min(0.64, p.clearcoat + 0.05);
      frontMat.clearcoatRoughness = Math.max(0.06, p.clearcoatRoughness - 0.01);
      bevelRimMat.metalness = 0.34;
      bevelRimMat.roughness = 0.26;
    } else if (finish === 'rose_gold') {
      frontMat.metalness = Math.max(0.28, p.metalnessScale - 0.03);
      frontMat.roughness = Math.min(0.92, p.roughnessScale + 0.03);
      frontMat.clearcoat = p.clearcoat;
      frontMat.clearcoatRoughness = p.clearcoatRoughness;
      bevelRimMat.metalness = 0.28;
      bevelRimMat.roughness = 0.3;
    } else {
      frontMat.metalness = p.metalnessScale;
      frontMat.roughness = p.roughnessScale;
      frontMat.clearcoat = p.clearcoat;
      frontMat.clearcoatRoughness = p.clearcoatRoughness;
      bevelRimMat.metalness = 0.3;
      bevelRimMat.roughness = 0.28;
    }
    frontMat.ior = p.ior;
    frontMat.specularIntensity = p.specularIntensity;
    frontMat.normalScale.set(p.normalStrength, p.normalStrength);

    // Never paste an unisolated opaque lifestyle photo onto the user's wrist
    if (assets.fidelity?.requiresDedicatedAsset) {
      frontMesh.visible = false;
      bevelRimMesh.visible = false;
      innerWallMesh.visible = false;
      rearMesh.visible = false;
      shadowMesh.visible = false;
      return;
    }

    if (lastAssetsRef === assets) return;
    lastAssetsRef = assets;
    disposeActiveTextures();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const configureColorTexture = (canvas: HTMLCanvasElement): THREE.CanvasTexture => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = true;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.anisotropy = maxAniso;
      tex.needsUpdate = true;
      return tex;
    };

    const configureDataTexture = (canvas: HTMLCanvasElement): THREE.CanvasTexture => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.NoColorSpace;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.generateMipmaps = true;
      tex.magFilter = THREE.LinearFilter;
      // LinearMipmapNearest avoids trilinear cross-mip blurring between stone dielectric & gold prong boundaries
      tex.minFilter = THREE.LinearMipmapNearestFilter;
      tex.anisotropy = maxAniso;
      tex.needsUpdate = true;
      return tex;
    };

    const albedoTex = configureColorTexture(assets.maps.albedoCanvas);
    const heightTex = configureDataTexture(assets.maps.heightCanvas);
    const normalTex = configureDataTexture(assets.maps.normalCanvas);
    const roughnessTex = configureDataTexture(assets.maps.roughnessCanvas);
    const metalnessTex = configureDataTexture(assets.maps.metalnessCanvas);
    const rearTex = configureColorTexture(assets.rearBandCanvas);

    activeTextures = [
      albedoTex,
      heightTex,
      normalTex,
      roughnessTex,
      metalnessTex,
      rearTex,
    ];

    frontMat.map = albedoTex;
    frontMat.bumpMap = heightTex;
    frontMat.normalMap = normalTex;
    frontMat.clearcoatNormalMap = p.opticalDetailMode ? normalTex : null;
    if (p.opticalDetailMode) {
      frontMat.clearcoatNormalScale.set(p.normalStrength * 0.72, p.normalStrength * 0.72);
    }
    frontMat.roughnessMap = roughnessTex;
    frontMat.metalnessMap = metalnessTex;
    frontMat.needsUpdate = true;

    bevelRimMat.map = albedoTex;
    bevelRimMat.needsUpdate = true;

    rearMat.map = rearTex;
    rearMat.needsUpdate = true;

    innerWallMat.map = rearTex;
    innerWallMat.needsUpdate = true;

    frontMesh.visible = true;
    // Keep bevelRimMesh hidden so non-uniform gemstone outlines & openwork links never acquire doubled rim edges
    bevelRimMesh.visible = false;
    innerWallMesh.visible = true;
    rearMesh.visible = true;
    shadowMesh.visible = true;
  };

  const updatePoseAndGeometry = (
    params: Bracelet3DRenderParams,
    assets: Bracelet3DAssets | null,
    canvasCssW: number,
    canvasCssH: number
  ) => {
    const safeW = Math.max(32, Math.round(canvasCssW));
    const safeH = Math.max(32, Math.round(canvasCssH));
    const cal = {
      ...getBraceletCalibration(),
      ...(params.calibration ?? {}),
    };
    const profile = resolveBraceletProductRenderProfile({
      productId: params.productId,
      productSku: params.productSku,
      spriteUrl: params.spriteUrl,
      bandWidthMm: params.bandWidthMm,
      hasColoredGemstones: assets?.productAsset.hasColoredGemstones,
      isClosedLoopSource: assets?.detectedShape === 'closed_circle',
    });
    const desiredPixelRatio = computeEffectiveBraceletPixelRatio({
      devicePixelRatio: typeof window !== 'undefined' ? window.devicePixelRatio || 2 : 2,
      zoomScale: params.zoomScale ?? 1,
      canvasCssW: safeW,
      canvasCssH: safeH,
      isSoftwareGl,
      maxTextureSize: renderer.capabilities.maxTextureSize,
      maxPixelRatioCap: profile.maxPixelRatioCap,
    });

    if (
      safeW !== lastCanvasW ||
      safeH !== lastCanvasH ||
      Math.abs(desiredPixelRatio - lastPixelRatio) >= 0.01
    ) {
      lastCanvasW = safeW;
      lastCanvasH = safeH;
      lastPixelRatio = desiredPixelRatio;
      renderer.setPixelRatio(desiredPixelRatio);
      renderer.setSize(safeW, safeH, false);
      camera.aspect = safeW / safeH;
      camera.updateProjectionMatrix();
    }

    const safeWristPx = Math.max(24, params.wristWidthPx || params.braceletWidthPx / 1.065);
    const safeBraceletPx = Math.max(
      28,
      (params.braceletWidthPx || safeWristPx * profile.clearanceRatio) *
        profile.outerWidthScale
    );
    const rawClearance =
      profile.outerWidthScale < 0.999
        ? safeBraceletPx / safeWristPx
        : (params.clearanceRatio ?? safeBraceletPx / safeWristPx);
    // Blend gently toward the product's calibrated snug clearance without overriding extreme user adjustments
    const clearanceBlend = profile.clearanceBlendWeight;
    const clearance = Math.max(
      1.025,
      Math.min(
        1.15,
        rawClearance * (1 - clearanceBlend) + profile.clearanceRatio * clearanceBlend
      )
    );
    const depthRatio = Math.max(
      0.45,
      Math.min(
        0.95,
        profile.depthRatioOverride ?? (params.wristDepthRatio ?? cal.occlusionDepth)
      )
    );
    const topTaper = Math.max(0.8, Math.min(1.22, params.topWidthRatio ?? 1.04));
    const botTaper = Math.max(0.8, Math.min(1.22, params.bottomWidthRatio ?? 0.96));
    const pitchDeg = Math.max(
      -22,
      Math.min(32, (params.wristPitchDeg ?? cal.pitchOffsetDeg) + profile.pitchBoostDeg)
    );
    const yawDeg = Math.max(-34, Math.min(34, (params.wristYawDeg ?? 0) * 0.58));
    const rawBandAspect = assets?.bandAspect ?? 0.16;
    const clampedAspect = Math.max(0.045, Math.min(0.62, rawBandAspect));

    // Exact perspective-compensated elliptical wrist & bracelet radii + dynamic horizon coverage
    const persp = computeBraceletPerspectiveMetrics({
      braceletWidthPx: safeBraceletPx,
      wristWidthPx: safeWristPx,
      clearanceRatio: clearance,
      depthRatio,
      pitchDeg,
      canvasW: safeW,
      canvasH: safeH,
      bandAspect: clampedAspect,
      frontWrapBiasDeg: cal.frontWrapHalfDeg,
    });
    const {
      worldPerPx,
      wristRx,
      wristRz,
      brRx,
      brRz,
      frontVisibleHalfDeg,
      rearOverlapStartDeg,
      bandHeightWorld,
    } = persp;

    const pitchRad = THREE.MathUtils.degToRad(pitchDeg);
    let bandHeightW = bandHeightWorld;

    // Respect physical band width (mm) smoothly while preserving 1:1 gemstone & link aspect ratio
    if (
      params.bandWidthMm &&
      params.bandWidthMm > 0 &&
      params.pxPerMm &&
      params.pxPerMm > 0.4
    ) {
      const frontZ = brRz * Math.cos(pitchRad);
      const frontComp =
        Math.max(0.65, (BRACELET_3D_CAMERA_Z - frontZ) / BRACELET_3D_CAMERA_Z);
      const physicalBandPx = params.bandWidthMm * params.pxPerMm;
      const coreRatio = assets?.coreBandThicknessRatio ?? 0.76;
      const physicalTotalH =
        (physicalBandPx / Math.max(0.4, coreRatio)) * worldPerPx * frontComp;
      const minH = bandHeightWorld * 0.82;
      const maxH = bandHeightWorld * 1.15;
      const wBlend = profile.physicalWidthBlend;
      bandHeightW = Math.max(
        minH,
        Math.min(maxH, bandHeightWorld * (1 - wBlend) + physicalTotalH * wBlend)
      );
    }

    // Dynamic horizon-aligned angular spans: 0% texture cropped by back-face culling, 0° gap to rear loop
    const frontHalfRad = THREE.MathUtils.degToRad(frontVisibleHalfDeg);
    const rearOverlapStart = THREE.MathUtils.degToRad(rearOverlapStartDeg);
    const rearOverlapEnd = Math.PI * 2 - rearOverlapStart;
    // Slightly inset rear shell (0.992) so frontMesh owns 100% of visible silhouette with zero coplanar Z-fighting
    const rearInset = 0.992;
    const innerInset = 0.942;
    const occHeight = Math.max(bandHeightW * 4.8, wristRx * 4.2);
    const effectiveCoreH = bandHeightW * Math.max(0.55, Math.min(1, assets?.coreBandThicknessRatio ?? 0.78));
    const shadowHeight =
      Math.min(
        wristRx * 0.44,
        Math.max(effectiveCoreH * 1.48, bandHeightW * 0.85)
      ) * profile.contactShadowTightness;

    // Quantized geometry signature prevents unnecessary per-frame BufferGeometry churn on sub-pixel jitter
    const geoSig = [
      (Math.round(wristRx * 40) / 40).toFixed(3),
      (Math.round(wristRz * 40) / 40).toFixed(3),
      (Math.round(brRx * 40) / 40).toFixed(3),
      (Math.round(brRz * 40) / 40).toFixed(3),
      (Math.round(bandHeightW * 40) / 40).toFixed(3),
      (Math.round(shadowHeight * 40) / 40).toFixed(3),
      topTaper.toFixed(2),
      botTaper.toFixed(2),
      (Math.round(frontVisibleHalfDeg * 2) / 2).toFixed(1),
      profile.radialDomeBump.toFixed(3),
    ].join('|');

    if (geoSig !== lastGeoSig) {
      lastGeoSig = geoSig;
      const segsU = isSoftwareGl ? 44 : 76;
      const segsV = isSoftwareGl ? 14 : 24;

      const nextOcc = createWristOccluderGeometry(
        wristRx,
        wristRz,
        occHeight,
        topTaper,
        botTaper,
        isSoftwareGl ? 32 : 48,
        8
      );
      occluderMesh.geometry.dispose();
      occluderMesh.geometry = nextOcc;
      occluderGeo = nextOcc;

      const shadowHalfRad = Math.min(frontHalfRad, THREE.MathUtils.degToRad(82));
      const nextShadow = createEllipticalBandGeometry({
        rx: wristRx * 1.005,
        rz: wristRz * 1.005,
        bandHeight: shadowHeight,
        thetaStart: -shadowHalfRad,
        thetaEnd: shadowHalfRad,
        segsU: isSoftwareGl ? 24 : 36,
        segsV: 4,
      });
      shadowMesh.geometry.dispose();
      shadowMesh.geometry = nextShadow;
      shadowGeo = nextShadow;

      const nextRear = createEllipticalBandGeometry({
        rx: brRx * rearInset,
        rz: brRz * rearInset,
        bandHeight: bandHeightW * 0.96,
        thetaStart: rearOverlapStart,
        thetaEnd: rearOverlapEnd,
        segsU: isSoftwareGl ? 26 : 42,
        segsV: 10,
      });
      rearMesh.geometry.dispose();
      rearMesh.geometry = nextRear;
      rearGeo = nextRear;

      const nextInnerWall = createEllipticalBandGeometry({
        rx: brRx * innerInset,
        rz: brRz * innerInset,
        bandHeight: bandHeightW * 0.94,
        thetaStart: rearOverlapStart - THREE.MathUtils.degToRad(6),
        thetaEnd: rearOverlapEnd + THREE.MathUtils.degToRad(6),
        segsU: isSoftwareGl ? 24 : 36,
        segsV: 6,
      });
      innerWallMesh.geometry.dispose();
      innerWallMesh.geometry = nextInnerWall;
      innerWallGeo = nextInnerWall;

      const nextBevel = createBevelEdgeRimGeometry({
        rxOuter: brRx,
        rzOuter: brRz,
        rxInner: brRx * innerInset,
        rzInner: brRz * innerInset,
        bandHeight: bandHeightW,
        thetaStart: -frontHalfRad,
        thetaEnd: frontHalfRad,
        segsU: isSoftwareGl ? 36 : 60,
      });
      bevelRimMesh.geometry.dispose();
      bevelRimMesh.geometry = nextBevel;
      bevelRimGeo = nextBevel;

      const nextFront = createEllipticalBandGeometry({
        rx: brRx,
        rz: brRz,
        bandHeight: bandHeightW,
        thetaStart: -frontHalfRad,
        thetaEnd: frontHalfRad,
        segsU,
        segsV,
        radialThicknessBump: profile.radialDomeBump,
      });
      frontMesh.geometry.dispose();
      frontMesh.geometry = nextFront;
      frontGeo = nextFront;

      frontMat.bumpScale = brRx * profile.bumpFactor;
    }

    // Orient rigid 3D wrist+bracelet assembly to match hand yaw & natural viewing pitch
    wristAssembly.rotation.set(pitchRad, THREE.MathUtils.degToRad(yawDeg), 0);
    // Compensate vertical centroid shift from pitch so front center stays locked on calibrated anchor (xPct, yPct)
    wristAssembly.position.set(0, brRz * Math.sin(pitchRad) * 0.52, 0);

    // Sync real segmented wrist foreground mask & exact screen-to-mask UV scale
    syncWristMaskTexture(params.wristMaskCanvas);
    if (params.wristMaskCanvas) {
      const maskWRatio = Math.max(1.2, Math.min(4.5, params.wristMaskWidthRatio ?? 2.4));
      const maskHRatio = Math.max(0.9, Math.min(3.5, params.wristMaskHeightRatio ?? 1.65));
      const scaledPatchW = safeWristPx * maskWRatio;
      const scaledPatchH = safeWristPx * maskHRatio;
      maskUniforms.uMaskScale.value.set(
        (safeW * 0.5) / Math.max(16, scaledPatchW),
        (safeH * 0.5) / Math.max(16, scaledPatchH)
      );
    }

    const desiredShadowTex =
      profile.contactShadowTightness < 0.99 ? bp001ShadowTex : shadowTex;
    if (shadowMat.map !== desiredShadowTex) {
      shadowMat.map = desiredShadowTex;
      shadowMat.needsUpdate = true;
    }

    // Position curved contact shadow directly beneath the bracelet's lower gallery rim opposite the key light
    const lightAngleRad = THREE.MathUtils.degToRad(
      (params.lightAngleDeg ?? -28) + (params.rollDeg || 0) * 0.55
    );
    const lightBiasX = Math.cos(lightAngleRad);
    shadowMesh.position.set(
      -lightBiasX * wristRx * 0.024,
      effectiveCoreH * profile.contactShadowOffsetY,
      0
    );
    const lumaShadowBoost = Math.max(
      0.7,
      Math.min(1.22, 1.12 - ((params.lightExposure ?? 1.04) - 0.9) * 0.38)
    );
    shadowMat.opacity = Math.max(
      0,
      Math.min(
        0.66,
        0.38 * cal.shadowIntensity * profile.shadowOpacityScale * lumaShadowBoost
      )
    );

    // Rear cavity & cylindrical side-wrap shading calibration
    const rShade = Math.max(0.25, Math.min(0.85, cal.rearShade));
    rearMat.color.setRGB(rShade, rShade * 0.96, rShade * 0.92);
    innerWallMat.color.setRGB(rShade * 0.84, rShade * 0.8, rShade * 0.76);
    wrapShadeUniforms.uSideShade.value = Math.max(
      0,
      Math.min(1.5, cal.sideShadeStrength * profile.sideShadeMultiplier)
    );
    wrapShadeUniforms.uSideWrapFalloff.value = profile.sideWrapFalloff;
    wrapShadeUniforms.uEdgeFade.value = profile.edgeSilhouetteFade;
    wrapShadeUniforms.uCzOpticalClarity.value = profile.czOpticalClarity;

    // Zoom-adaptive synchronized mipmap LOD biases keep stone silhouettes crisp at 1.0x and facet/prong detail sharp at 2.4x
    const lodBiases = computeBraceletOpticalLodBiases(
      params.zoomScale ?? 1,
      profile.opticalDetailMode
    );
    wrapShadeUniforms.uTexLodBias.value = lodBiases.albedoLodBias;
    wrapShadeUniforms.uPbrLodBias.value = lodBiases.pbrLodBias;

    // Studio environment reflection & adaptive 3-point lighting matching without shifting catalog hues
    frontMat.ior = profile.ior;
    frontMat.specularIntensity = profile.specularIntensity;
    frontMat.envMapIntensity = profile.envMapIntensity * 0.86 * cal.envIntensity;
    frontMat.normalScale.set(profile.normalStrength, profile.normalStrength);
    if (profile.opticalDetailMode && frontMat.clearcoatNormalMap) {
      frontMat.clearcoatNormalScale.set(
        profile.normalStrength * 0.72,
        profile.normalStrength * 0.72
      );
    }
    bevelRimMat.envMapIntensity = 0.44 * cal.envIntensity;
    keyLight.position.set(
      Math.cos(lightAngleRad) * 6.2,
      5.4 + Math.sin(lightAngleRad) * 1.8,
      9.8
    );
    rimLight.position.set(-Math.cos(lightAngleRad) * 5.8, 2.8, 5.8);

    const lightScale = Math.max(
      0.88,
      Math.min(1.12, params.lightExposure ?? 1.0)
    );
    hemiLight.intensity = 0.54 * lightScale;
    keyLight.intensity = 0.72 * lightScale;
    rimLight.intensity = 0.24 * lightScale;

    const warmth = Math.max(-1, Math.min(1, params.lightWarmth ?? 0.04));
    wrapShadeUniforms.uLightWarmth.value = warmth;
    keyLight.color.setRGB(1, 0.988 + warmth * 0.01, 0.97 - warmth * 0.02);
  };

  const renderNow = () => {
    renderer.render(scene, camera);
  };

  const dispose = () => {
    disposeActiveTextures();
    if (activeMaskTexture) {
      activeMaskTexture.dispose();
      activeMaskTexture = null;
    }
    fallbackMaskTex.dispose();
    shadowTex.dispose();
    bp001ShadowTex.dispose();
    occluderGeo.dispose();
    occluderMat.dispose();
    shadowGeo.dispose();
    shadowMat.dispose();
    rearGeo.dispose();
    rearMat.dispose();
    innerWallGeo.dispose();
    innerWallMat.dispose();
    bevelRimGeo.dispose();
    bevelRimMat.dispose();
    frontGeo.dispose();
    frontMat.dispose();
    envTarget.dispose();
    renderer.dispose();
  };

  return {
    renderer,
    scene,
    camera,
    applyAssets,
    clearAssets,
    updatePoseAndGeometry,
    renderNow,
    dispose,
  };
}

/**
 * LoveLook Hybrid AR — Bracelet 3.0 3D WebGL Overlay.
 *
 * Renders the bracelet physically wrapped around a 3D elliptical wrist cylinder with:
 * - Smartphone portrait perspective camera (FOV 36°, Z = 9.4) delivering natural front-to-side perspective compression
 * - Dynamic horizon-aligned cylindrical shell (`frontMesh` up to horizon + 3.5°, `rearMesh` overlapping from horizon - 8.5°)
 *   eliminating GPU back-face culling cutoff and lateral silhouette gaps
 * - True 1:1 arc-length UV projection preserving original gemstone shapes, metal color, and link structure
 * - Dual-stage rear occlusion: hardware Z-buffer 3D wrist occluder + image-based wrist skin segmentation mask
 * - Skin-masked curved contact shadow & adaptive studio PBR lighting
 */
export const Bracelet3DOverlay: React.FC<Bracelet3DOverlayProps> = (props) => {
  const {
    productId,
    productSku,
    spriteUrl,
    savedBaseAngleDeg = 0,
    braceletWidthPx,
    wristWidthPx,
    clearanceRatio,
    wristYawDeg = 0,
    wristPitchDeg,
    wristDepthRatio,
    topWidthRatio,
    bottomWidthRatio,
    rollDeg = 0,
    bandWidthMm,
    pxPerMm,
    metalFinishHint = null,
    lightAngleDeg = -28,
    lightExposure = 1.04,
    lightWarmth = 0.08,
    wristMaskCanvas = null,
    wristMaskWidthRatio = null,
    wristMaskHeightRatio = null,
    zoomScale = 1,
    calibration,
    cssFilter,
    fallback2DSpriteUrl,
    onReady,
    onFallback2D,
  } = props;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<Bracelet3DEngine | null>(null);
  const assetsRef = useRef<Bracelet3DAssets | null>(null);
  const assetLoadSeqRef = useRef<number>(0);
  const latestPropsRef = useRef(props);
  latestPropsRef.current = props;

  // Strictly separate permanent WebGL init/context failure from recoverable per-product asset failure
  const [webglInitFailed, setWebglInitFailed] = useState<boolean>(
    () => !isBracelet3DWebGLAvailable()
  );
  const [assetLoadFailed, setAssetLoadFailed] = useState<boolean>(false);
  const [assetsReady, setAssetsReady] = useState(false);
  const [resolvedAspect, setResolvedAspect] = useState<number>(0.16);

  const renderSchedulerRef = useRef<{
    request: () => void;
    cancel: () => void;
  } | null>(null);

  const { bandHeightPx, canvasW: canvasCssW, canvasH: canvasCssH } =
    computeBracelet3DCanvasSize(braceletWidthPx, resolvedAspect);

  // 1. Initialize dedicated Three.js WebGL engine once and clean up strictly on unmount
  useEffect(() => {
    if (webglInitFailed) {
      onFallback2D?.();
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = createBracelet3DEngine(canvas);
    if (!engine) {
      setWebglInitFailed(true);
      onFallback2D?.();
      return;
    }
    engineRef.current = engine;

    const handleContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglInitFailed(true);
      latestPropsRef.current.onFallback2D?.();
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    const { isSoftware: isSoftwareGl } = probeWebGL();
    let frameId = 0;
    let busy = false;
    let dirty = false;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = engine.renderer.getContext() as WebGL2RenderingContext | null;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 50);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 45);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const scheduler = {
      cancel: () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
      },
      request: () => {
        if (disposed) return;
        if (busy) {
          dirty = true;
          return;
        }
        busy = true;
        frameId = requestAnimationFrame(() => {
          if (disposed) return;
          dirty = false;
          const p = latestPropsRef.current;
          const assets = assetsRef.current;
          if (
            assets &&
            engineRef.current &&
            assets.productAsset.sourceUrl === (p.spriteUrl || '').trim()
          ) {
            const size = computeBracelet3DCanvasSize(
              p.braceletWidthPx,
              assets.bandAspect
            );
            const profile = resolveBraceletProductRenderProfile({
              productId: p.productId,
              productSku: p.productSku,
              spriteUrl: p.spriteUrl,
              bandWidthMm: p.bandWidthMm,
              hasColoredGemstones: assets.productAsset.hasColoredGemstones,
              isClosedLoopSource: assets.detectedShape === 'closed_circle',
            });
            engineRef.current.applyAssets(assets, p.metalFinishHint, profile);
            engineRef.current.updatePoseAndGeometry(
              p,
              assets,
              size.canvasW,
              size.canvasH
            );
            engineRef.current.renderNow();
          }
          const done = () => {
            busy = false;
            if (dirty && !disposed) {
              scheduler.request();
            }
          };
          if (isSoftwareGl) {
            afterDraw(done);
          } else {
            done();
          }
        });
      },
    };
    renderSchedulerRef.current = scheduler;

    return () => {
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      scheduler.cancel();
      renderSchedulerRef.current = null;
      assetsRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, [webglInitFailed]);

  // 2. Prepare & cache 3D textures + PBR relief maps whenever the selected bracelet changes
  useEffect(() => {
    const seq = ++assetLoadSeqRef.current;
    // Immediately clear stale asset ref & GPU textures so previous bracelet can never leak into next product
    assetsRef.current = null;
    engineRef.current?.clearAssets();
    setAssetsReady(false);
    setAssetLoadFailed(false);

    const trimmedUrl = (spriteUrl || '').trim();
    if (!trimmedUrl || webglInitFailed) return;

    let cancelled = false;

    const maxTexDim = Math.min(
      2048,
      engineRef.current?.renderer.capabilities.maxTextureSize || 2048
    );
    void prepareBracelet3DAssetsFromUrl(trimmedUrl, savedBaseAngleDeg, maxTexDim, {
      productId,
      productSku,
    }).then(
      (assets) => {
        if (cancelled || assetLoadSeqRef.current !== seq) return;
        if (!assets || assets.productAsset.sourceUrl !== trimmedUrl) {
          // Per-product asset load failure: fall back to 2D for THIS product only without disabling WebGL
          setAssetLoadFailed(true);
          latestPropsRef.current.onFallback2D?.();
          return;
        }
        assetsRef.current = assets;
        setResolvedAspect(assets.bandAspect);
        setAssetLoadFailed(false);
        setAssetsReady(true);
        latestPropsRef.current.onFidelityValidated?.(assets.fidelity);
        renderSchedulerRef.current?.request();
        latestPropsRef.current.onReady?.();
      }
    );

    return () => {
      cancelled = true;
    };
  }, [productId, productSku, spriteUrl, savedBaseAngleDeg, webglInitFailed]);

  // 3. Re-render on pose, geometry, mask, lighting, or calibration updates without recreating WebGL context
  useEffect(() => {
    if (webglInitFailed || assetLoadFailed || !assetsReady) return;
    renderSchedulerRef.current?.request();
  }, [
    webglInitFailed,
    assetLoadFailed,
    assetsReady,
    productId,
    productSku,
    braceletWidthPx,
    wristWidthPx,
    clearanceRatio,
    wristYawDeg,
    wristPitchDeg,
    wristDepthRatio,
    topWidthRatio,
    bottomWidthRatio,
    rollDeg,
    bandWidthMm,
    pxPerMm,
    metalFinishHint,
    lightAngleDeg,
    lightExposure,
    lightWarmth,
    wristMaskCanvas,
    wristMaskWidthRatio,
    wristMaskHeightRatio,
    zoomScale,
    calibration,
  ]);

  const renderMode = resolveBraceletOverlayRenderMode({
    webglInitFailed,
    assetLoadFailed,
    assetsReady,
  });

  // Safe 2D fallback when WebGL initialization failed (context unavailable or lost)
  if (!renderMode.keepWebGLMounted) {
    const src2D = fallback2DSpriteUrl || spriteUrl;
    return (
      <div className="relative w-full pointer-events-none">
        <img
          src={src2D}
          alt=""
          referrerPolicy="no-referrer"
          style={{ filter: cssFilter }}
          className="relative block w-full h-auto pointer-events-none"
        />
      </div>
    );
  }

  return (
    <div
      style={{
        width: `${braceletWidthPx.toFixed(1)}px`,
        height: `${bandHeightPx.toFixed(1)}px`,
      }}
      className="relative pointer-events-none"
    >
      <canvas
        ref={canvasRef}
        style={{
          position: 'absolute',
          left: '50%',
          top: '50%',
          width: `${canvasCssW.toFixed(1)}px`,
          height: `${canvasCssH.toFixed(1)}px`,
          transform: 'translate(-50%, -50%)',
          opacity: renderMode.showWebGLCanvas ? 1 : 0,
          filter: cssFilter,
        }}
        className="pointer-events-none block transition-opacity duration-150"
      />
      {renderMode.show2DFallback && (fallback2DSpriteUrl || spriteUrl) && (
        <img
          src={fallback2DSpriteUrl || spriteUrl}
          alt=""
          referrerPolicy="no-referrer"
          style={{ filter: cssFilter }}
          className="relative block w-full h-auto pointer-events-none"
        />
      )}
    </div>
  );
};

// --- Shared offscreen renderer for 1-to-1 snapshot export in handleDownloadSnapshot ---
let braceletSnapshotSingleton: {
  canvas: HTMLCanvasElement;
  engine: Bracelet3DEngine;
} | null = null;

function getOrCreateBraceletSnapshotEngine(): {
  canvas: HTMLCanvasElement;
  engine: Bracelet3DEngine;
} | null {
  if (!isBracelet3DWebGLAvailable()) return null;
  if (braceletSnapshotSingleton) return braceletSnapshotSingleton;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const engine = createBracelet3DEngine(canvas);
  if (!engine) return null;
  braceletSnapshotSingleton = { canvas, engine };
  return braceletSnapshotSingleton;
}

export interface RenderedBracelet3DSnapshot {
  canvas: HTMLCanvasElement;
  drawW: number;
  drawH: number;
}

/**
 * Renders the exact same 3D wrist-wrapped & dual-occluded bracelet onto an offscreen canvas
 * for `handleDownloadSnapshot`, ensuring 1-to-1 visual fidelity between live try-on and saved PNG.
 */
export async function renderBracelet3DToCanvas(
  params: Bracelet3DRenderParams
): Promise<RenderedBracelet3DSnapshot | null> {
  if (!isBracelet3DWebGLAvailable()) return null;
  try {
    const assets = await prepareBracelet3DAssetsFromUrl(
      params.spriteUrl,
      params.savedBaseAngleDeg ?? 0,
      2048,
      {
        productId: params.productId,
        productSku: params.productSku,
      }
    );
    if (!assets) return null;

    const holder = getOrCreateBraceletSnapshotEngine();
    if (!holder) return null;

    const size = computeBracelet3DCanvasSize(
      params.braceletWidthPx,
      assets.bandAspect
    );
    const outW = Math.max(48, Math.round(size.canvasW));
    const outH = Math.max(48, Math.round(size.canvasH));

    const snapProfile = resolveBraceletProductRenderProfile({
      productId: params.productId,
      productSku: params.productSku,
      spriteUrl: params.spriteUrl,
      bandWidthMm: params.bandWidthMm,
      hasColoredGemstones: assets.productAsset.hasColoredGemstones,
      isClosedLoopSource: assets.detectedShape === 'closed_circle',
    });
    holder.engine.applyAssets(assets, params.metalFinishHint, snapProfile);
    const minSnapZoom = snapProfile.opticalDetailMode ? 2.0 : 1.5;
    holder.engine.updatePoseAndGeometry(
      { ...params, zoomScale: Math.max(minSnapZoom, params.zoomScale ?? minSnapZoom) },
      assets,
      outW,
      outH
    );
    holder.engine.renderNow();

    // Exact 1:1 native pixel copy from WebGL backbuffer (zero intermediate canvas resampling)
    const outCanvas = document.createElement('canvas');
    outCanvas.width = holder.canvas.width;
    outCanvas.height = holder.canvas.height;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return null;
    outCtx.imageSmoothingEnabled = false;
    outCtx.drawImage(holder.canvas, 0, 0);

    return {
      canvas: outCanvas,
      drawW: size.canvasW,
      drawH: size.canvasH,
    };
  } catch {
    return null;
  }
}
