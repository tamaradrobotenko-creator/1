/**
 * Internal calibration parameters for LoveLook Hybrid AR — Bracelet 3.0.
 *
 * Technical development & QA tuning controls only — never exposed in customer UI.
 * Configurable via localStorage (`lovelook_bracelet_ar_calibration_v3`) or
 * `window.__LOVELOOK_BRACELET_CALIBRATION__.set({ ... })` in DevTools.
 */

export interface BraceletCalibrationConfig {
  /** Multiplier applied to measured wrist width (0.75..1.30, default 1.00) */
  wristWidthMultiplier: number;
  /** Overall bracelet visual scale multiplier (0.75..1.35, default 1.00) */
  braceletScale: number;
  /** Horizontal position offset along wrist cross-axis in stage % (-8..+8, default 0) */
  positionOffsetX: number;
  /** Vertical position offset along forearm axis in stage % (-8..+8, default 0) */
  positionOffsetY: number;
  /** Additional rotation angle offset in degrees (-25..+25, default 0) */
  rotationOffsetDeg: number;
  /** Wrist occluder elliptical Z-depth ratio (0.45..0.95, default 0.74) */
  occlusionDepth: number;
  /** Contact shadow opacity intensity multiplier (0..2.0, default 1.0) */
  shadowIntensity: number;
  /** Radial clearance ratio between bracelet inner ring and wrist skin (1.02..1.16, default 1.085) */
  clearanceRatio: number;
  /** Soft front-wrap horizon bias in degrees (70..102, default 82; dynamically anchored to camera horizon) */
  frontWrapHalfDeg: number;
  /** Natural camera pitch angle looking onto the dorsal wrist in degrees (-22..+32, default 24) */
  pitchOffsetDeg: number;
  /** Studio environment reflection intensity multiplier (0.4..1.8, default 1.0) */
  envIntensity: number;
  /** Rear-band cavity darkness multiplier when peeking at side clearance (0.25..0.85, default 0.48) */
  rearShade: number;
  /** Cylindrical side-wrap lighting falloff strength (0..1.5, default 1.05) */
  sideShadeStrength: number;
}

export const DEFAULT_BRACELET_CALIBRATION: Readonly<BraceletCalibrationConfig> = {
  wristWidthMultiplier: 1.0,
  braceletScale: 1.0,
  positionOffsetX: 0,
  positionOffsetY: 0,
  rotationOffsetDeg: 0,
  occlusionDepth: 0.74,
  shadowIntensity: 1.0,
  clearanceRatio: 1.085,
  frontWrapHalfDeg: 82,
  pitchOffsetDeg: 24,
  envIntensity: 1.0,
  rearShade: 0.48,
  sideShadeStrength: 1.05,
};

const STORAGE_KEY = 'lovelook_bracelet_ar_calibration_v3';

type CalibrationListener = (config: BraceletCalibrationConfig) => void;
const listeners = new Set<CalibrationListener>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sanitizeCalibration(
  partial: Partial<BraceletCalibrationConfig> | null | undefined,
  base: BraceletCalibrationConfig = { ...DEFAULT_BRACELET_CALIBRATION }
): BraceletCalibrationConfig {
  if (!partial || typeof partial !== 'object') return { ...base };
  const num = (
    key: keyof BraceletCalibrationConfig,
    min: number,
    max: number
  ): number => {
    const raw = partial[key];
    return typeof raw === 'number' && Number.isFinite(raw)
      ? clamp(raw, min, max)
      : base[key];
  };

  return {
    wristWidthMultiplier: num('wristWidthMultiplier', 0.75, 1.3),
    braceletScale: num('braceletScale', 0.75, 1.35),
    positionOffsetX: num('positionOffsetX', -8, 8),
    positionOffsetY: num('positionOffsetY', -8, 8),
    rotationOffsetDeg: num('rotationOffsetDeg', -25, 25),
    occlusionDepth: num('occlusionDepth', 0.45, 0.95),
    shadowIntensity: num('shadowIntensity', 0, 2.0),
    clearanceRatio: num('clearanceRatio', 1.02, 1.16),
    frontWrapHalfDeg: num('frontWrapHalfDeg', 70, 102),
    pitchOffsetDeg: num('pitchOffsetDeg', -22, 32),
    envIntensity: num('envIntensity', 0.4, 1.8),
    rearShade: num('rearShade', 0.25, 0.85),
    sideShadeStrength: num('sideShadeStrength', 0, 1.5),
  };
}

let activeConfig: BraceletCalibrationConfig | null = null;

function loadFromStorage(): BraceletCalibrationConfig {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_BRACELET_CALIBRATION };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_BRACELET_CALIBRATION };
    const parsed = JSON.parse(raw) as Partial<BraceletCalibrationConfig>;
    return sanitizeCalibration(parsed);
  } catch {
    return { ...DEFAULT_BRACELET_CALIBRATION };
  }
}

export function getBraceletCalibration(): BraceletCalibrationConfig {
  if (!activeConfig) {
    activeConfig = loadFromStorage();
  }
  return { ...activeConfig };
}

export function setBraceletCalibration(
  patch: Partial<BraceletCalibrationConfig>
): BraceletCalibrationConfig {
  const current = getBraceletCalibration();
  const next = sanitizeCalibration(patch, current);
  activeConfig = next;

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore private-mode storage quota errors
    }
  }

  for (const listener of listeners) {
    try {
      listener({ ...next });
    } catch {
      // Isolate listener errors
    }
  }
  return { ...next };
}

export function resetBraceletCalibration(): BraceletCalibrationConfig {
  const next = { ...DEFAULT_BRACELET_CALIBRATION };
  activeConfig = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  for (const listener of listeners) {
    try {
      listener({ ...next });
    } catch {
      // Isolate listener errors
    }
  }
  return { ...next };
}

export function subscribeBraceletCalibration(
  listener: CalibrationListener
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export interface BraceletCalibrationDevApi {
  get: () => BraceletCalibrationConfig;
  set: (patch: Partial<BraceletCalibrationConfig>) => BraceletCalibrationConfig;
  reset: () => BraceletCalibrationConfig;
  defaults: Readonly<BraceletCalibrationConfig>;
}

declare global {
  interface Window {
    __LOVELOOK_BRACELET_CALIBRATION__?: BraceletCalibrationDevApi;
  }
}

// Expose internal DevTools API without rendering any customer-facing technical UI
if (typeof window !== 'undefined' && !window.__LOVELOOK_BRACELET_CALIBRATION__) {
  window.__LOVELOOK_BRACELET_CALIBRATION__ = {
    get: getBraceletCalibration,
    set: setBraceletCalibration,
    reset: resetBraceletCalibration,
    defaults: DEFAULT_BRACELET_CALIBRATION,
  };
}

export interface BraceletProductRenderProfile {
  profileKey: string;
  /** Preferred radial clearance ratio when caller does not force a tighter value */
  clearanceRatio: number;
  /** Blend weight toward profile.clearanceRatio vs caller rawClearance (default 0.35) */
  clearanceBlendWeight: number;
  /** Multiplier on rendered outer bracelet width to hug wrist contour without floating endpoints (default 1.0) */
  outerWidthScale: number;
  /** Optional anatomical elliptical wrist depth ratio override (null = use caller/calibration default) */
  depthRatioOverride: number | null;
  /** Optional additive natural wrist pitch boost in degrees (default 0) */
  pitchBoostDeg: number;
  /** Cross-sectional 3D dome prominence (fraction of wrist radius) */
  radialDomeBump: number;
  /** Tangent-space micro-relief normal scale for stones, prongs, and metal bevels */
  normalStrength: number;
  /** Bump scale multiplier relative to brRx */
  bumpFactor: number;
  /** Material metalness multiplier (multiplies per-pixel metalnessMap: gold ~0.88, gems ~0.04) */
  metalnessScale: number;
  /** Material roughness multiplier (multiplies per-pixel roughnessMap: gems ~0.09, gold ~0.22) */
  roughnessScale: number;
  /** Clearcoat strength for crisp specular reflections on stone crowns & polished metal */
  clearcoat: number;
  /** Clearcoat roughness (lower = sharper crystal/gold specular glint) */
  clearcoatRoughness: number;
  /** Physical dielectric IOR (1.5 default, 2.16 for cubic zirconia) */
  ior: number;
  /** Physical specular intensity multiplier (default 1.0) */
  specularIntensity: number;
  /** Studio environment map reflection strength */
  envMapIntensity: number;
  /** Multiplier for cylindrical flank rolloff shading */
  sideShadeMultiplier: number;
  /** Cylindrical side-wrap lighting falloff depth at grazing flanks (default 0.28) */
  sideWrapFalloff: number;
  /** Subtle grazing-angle silhouette alpha softening past the wrist horizon (0 = off) */
  edgeSilhouetteFade: number;
  /** Source-grounded CZ micro-facet contrast & crystal brilliance intensity (0 = off, 1 = full) */
  czOpticalClarity: number;
  /** Contact shadow opacity multiplier relative to base calibration */
  shadowOpacityScale: number;
  /** Contact shadow vertical band tightness multiplier (1.0 = default, < 1 = tighter crease directly beneath band) */
  contactShadowTightness: number;
  /** Contact shadow vertical offset relative to effectiveCoreH (default -0.34) */
  contactShadowOffsetY: number;
  /** Weight for blending physical bandWidthMm height against arc-length sprite height (0..0.55) */
  physicalWidthBlend: number;
  /** Whether to apply conservative openwork white-matte fringe decontamination */
  decontaminateWhiteFringe: boolean;
  /** When true, unwraps pre-arched cylindrical sprites with exact inverse sin(phi) vertical generator projection (BP001 only) */
  useCylindricalUnproject: boolean;
  /** Unwrapped cylinder half-angle in degrees when useCylindricalUnproject is enabled (null = default) */
  cylindricalUnwrapHalfDeg: number | null;
  /** Enables BP001-only optical clarity: dual-scale MTF, 2-pass CZ facet mask, facet-mapped clearcoat normal, and synchronized PBR LOD bias */
  opticalDetailMode: boolean;
  /** Maximum zoom-aware WebGL backing pixelRatio cap (default 6, 8 for BP001 high-zoom clarity) */
  maxPixelRatioCap: number;
}

const DEFAULT_PRODUCT_PROFILE: BraceletProductRenderProfile = {
  profileKey: 'default',
  clearanceRatio: 1.06,
  clearanceBlendWeight: 0.35,
  outerWidthScale: 1.0,
  depthRatioOverride: null,
  pitchBoostDeg: 0,
  radialDomeBump: 0.036,
  normalStrength: 0.4,
  bumpFactor: 0.0038,
  metalnessScale: 0.4,
  roughnessScale: 0.84,
  clearcoat: 0.46,
  clearcoatRoughness: 0.09,
  ior: 1.5,
  specularIntensity: 1.0,
  envMapIntensity: 0.78,
  sideShadeMultiplier: 1.0,
  sideWrapFalloff: 0.28,
  edgeSilhouetteFade: 0,
  czOpticalClarity: 0,
  shadowOpacityScale: 1.0,
  contactShadowTightness: 1.0,
  contactShadowOffsetY: -0.34,
  physicalWidthBlend: 0.24,
  decontaminateWhiteFringe: false,
  useCylindricalUnproject: false,
  cylindricalUnwrapHalfDeg: null,
  opticalDetailMode: false,
  maxPixelRatioCap: 6,
};

const PRODUCT_SPECIFIC_PROFILES: Record<string, BraceletProductRenderProfile> = {
  // BP001: 5mm 18K gold channel-bar white CZ tennis bracelet (Phase 11–12 true scale & optical fidelity calibration)
  BP001: {
    profileKey: 'BP001',
    clearanceRatio: 1.038,
    clearanceBlendWeight: 0.85,
    outerWidthScale: 0.948,
    depthRatioOverride: 0.78,
    pitchBoostDeg: 4.5,
    radialDomeBump: 0.044,
    normalStrength: 0.62,
    bumpFactor: 0.0048,
    metalnessScale: 0.44,
    roughnessScale: 0.78,
    clearcoat: 0.22,
    clearcoatRoughness: 0.09,
    ior: 2.16,
    specularIntensity: 1.18,
    envMapIntensity: 0.84,
    sideShadeMultiplier: 1.08,
    sideWrapFalloff: 0.44,
    edgeSilhouetteFade: 0.22,
    czOpticalClarity: 1.0,
    shadowOpacityScale: 0.9,
    contactShadowTightness: 0.72,
    contactShadowOffsetY: -0.44,
    physicalWidthBlend: 0.18,
    decontaminateWhiteFringe: false,
    useCylindricalUnproject: true,
    cylindricalUnwrapHalfDeg: 76,
    opticalDetailMode: true,
    maxPixelRatioCap: 8,
  },
  // BP002: 5mm 14K gold prong-set green emerald tennis bracelet
  BP002: {
    profileKey: 'BP002',
    clearanceRatio: 1.054,
    clearanceBlendWeight: 0.35,
    outerWidthScale: 1.0,
    depthRatioOverride: null,
    pitchBoostDeg: 0,
    radialDomeBump: 0.038,
    normalStrength: 0.45,
    bumpFactor: 0.0042,
    metalnessScale: 0.34,
    roughnessScale: 0.78,
    clearcoat: 0.56,
    clearcoatRoughness: 0.07,
    ior: 1.5,
    specularIntensity: 1.0,
    envMapIntensity: 0.78,
    sideShadeMultiplier: 1.02,
    sideWrapFalloff: 0.28,
    edgeSilhouetteFade: 0,
    czOpticalClarity: 0,
    shadowOpacityScale: 0.96,
    contactShadowTightness: 1.0,
    contactShadowOffsetY: -0.34,
    physicalWidthBlend: 0.28,
    decontaminateWhiteFringe: false,
    useCylindricalUnproject: false,
    cylindricalUnwrapHalfDeg: null,
    opticalDetailMode: false,
    maxPixelRatioCap: 6,
  },
  // XP-1792: 7mm bold statement emerald-cut white CZ & pave teardrop link bracelet
  'XP-1792': {
    profileKey: 'XP-1792',
    clearanceRatio: 1.068,
    clearanceBlendWeight: 0.35,
    outerWidthScale: 1.0,
    depthRatioOverride: null,
    pitchBoostDeg: 0,
    radialDomeBump: 0.044,
    normalStrength: 0.44,
    bumpFactor: 0.0044,
    metalnessScale: 0.41,
    roughnessScale: 0.84,
    clearcoat: 0.48,
    clearcoatRoughness: 0.085,
    ior: 1.5,
    specularIntensity: 1.0,
    envMapIntensity: 0.8,
    sideShadeMultiplier: 1.05,
    sideWrapFalloff: 0.28,
    edgeSilhouetteFade: 0,
    czOpticalClarity: 0,
    shadowOpacityScale: 1.04,
    contactShadowTightness: 1.0,
    contactShadowOffsetY: -0.34,
    physicalWidthBlend: 0.32,
    decontaminateWhiteFringe: false,
    useCylindricalUnproject: false,
    cylindricalUnwrapHalfDeg: null,
    opticalDetailMode: false,
    maxPixelRatioCap: 6,
  },
  // XP-2479: 5mm delicate openwork marquise & pink oval CZ link bracelet
  'XP-2479': {
    profileKey: 'XP-2479',
    clearanceRatio: 1.048,
    clearanceBlendWeight: 0.35,
    outerWidthScale: 1.0,
    depthRatioOverride: null,
    pitchBoostDeg: 0,
    radialDomeBump: 0.028,
    normalStrength: 0.36,
    bumpFactor: 0.0032,
    metalnessScale: 0.36,
    roughnessScale: 0.8,
    clearcoat: 0.52,
    clearcoatRoughness: 0.08,
    ior: 1.5,
    specularIntensity: 1.0,
    envMapIntensity: 0.76,
    sideShadeMultiplier: 0.95,
    sideWrapFalloff: 0.28,
    edgeSilhouetteFade: 0,
    czOpticalClarity: 0,
    shadowOpacityScale: 0.84,
    contactShadowTightness: 1.0,
    contactShadowOffsetY: -0.34,
    physicalWidthBlend: 0.24,
    decontaminateWhiteFringe: true,
    useCylindricalUnproject: false,
    cylindricalUnwrapHalfDeg: null,
    opticalDetailMode: false,
    maxPixelRatioCap: 6,
  },
};

const PRODUCT_ID_TO_SKU: Record<string, string> = {
  'fdf0e82e-2f65-4a2a-840b-8e77340d97bb': 'BP001',
  'e70dc59c-1190-4ff8-9347-2a257075346e': 'BP002',
  'a656e98f-b7ac-4538-89f7-9f81b5eb0d0a': 'XP-1792',
  '4efe86cb-749c-4d89-a7cd-5b846c9bd65d': 'XP-2479',
};

export const BP001_PRODUCT_ID = 'fdf0e82e-2f65-4a2a-840b-8e77340d97bb';

export function isBp001Bracelet(input?: {
  productId?: string | null;
  productSku?: string | null;
  spriteUrl?: string | null;
  profileKey?: string | null;
}): boolean {
  if (!input) return false;
  if ((input.profileKey || '').trim().toUpperCase() === 'BP001') return true;
  if ((input.productSku || '').trim().toUpperCase() === 'BP001') return true;
  const cleanId = (input.productId || '')
    .trim()
    .replace(/^sb_/i, '')
    .toLowerCase();
  if (cleanId === BP001_PRODUCT_ID) return true;
  if ((input.spriteUrl || '').toUpperCase().includes('BP001')) return true;
  return false;
}

/**
 * Resolves calibrated 3D rendering parameters for a specific bracelet product
 * while preserving full compatibility with any future catalog bracelet via metadata inference.
 */
export function resolveBraceletProductRenderProfile(input?: {
  productId?: string | null;
  productSku?: string | null;
  spriteUrl?: string | null;
  bandWidthMm?: number | null;
  hasColoredGemstones?: boolean;
  isClosedLoopSource?: boolean;
}): BraceletProductRenderProfile {
  if (!input) return { ...DEFAULT_PRODUCT_PROFILE };

  const skuUpper = (input.productSku || '').trim().toUpperCase();
  if (skuUpper && PRODUCT_SPECIFIC_PROFILES[skuUpper]) {
    return { ...PRODUCT_SPECIFIC_PROFILES[skuUpper] };
  }

  const cleanId = (input.productId || '')
    .trim()
    .replace(/^sb_/i, '')
    .toLowerCase();
  const mappedSku = cleanId ? PRODUCT_ID_TO_SKU[cleanId] : undefined;
  if (mappedSku && PRODUCT_SPECIFIC_PROFILES[mappedSku]) {
    return { ...PRODUCT_SPECIFIC_PROFILES[mappedSku] };
  }

  const urlUpper = (input.spriteUrl || '').toUpperCase();
  for (const key of Object.keys(PRODUCT_SPECIFIC_PROFILES)) {
    if (urlUpper.includes(key)) {
      return { ...PRODUCT_SPECIFIC_PROFILES[key] };
    }
  }

  // Metadata-driven profile for all other / newly uploaded bracelets
  const profile = { ...DEFAULT_PRODUCT_PROFILE };
  if (input.hasColoredGemstones) {
    profile.metalnessScale = 0.35;
    profile.roughnessScale = 0.78;
    profile.clearcoat = 0.54;
    profile.clearcoatRoughness = 0.075;
  }
  if (typeof input.bandWidthMm === 'number' && input.bandWidthMm > 0) {
    if (input.bandWidthMm >= 6.5) {
      profile.radialDomeBump = 0.042;
      profile.clearanceRatio = 1.068;
      profile.shadowOpacityScale = 1.05;
    } else if (input.bandWidthMm <= 4.2) {
      profile.radialDomeBump = 0.026;
      profile.clearanceRatio = 1.046;
      profile.shadowOpacityScale = 0.85;
    }
  }
  if (input.isClosedLoopSource) {
    profile.decontaminateWhiteFringe = true;
  }
  return profile;
}

