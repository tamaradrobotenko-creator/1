import { bp001Length } from '../lib/braceletLength';
import { arUrls, earPlan, earVisual, placeEars } from '../lib/earringSides';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Heart,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Ruler,
  Share2,
  ShoppingBag,
  SlidersHorizontal,
  SwitchCamera,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AR_TEST_PACK_ITEMS,
  PHOTO_POSE_EXAMPLE_IMAGES,
  STUDIO_MODEL_IMAGES,
  TestPackItem,
} from '../data/catalog';
import { ArLayerValidationState } from '../lib/arValidation';
import {
  CATEGORY_NAMES,
  formatProductCoating,
  formatProductDimensions,
  formatProductStone,
  formatUah,
  t,
} from '../lib/i18n';
import {
  AppLanguage,
  CatalogProduct,
  ProductCategory,
} from '../types/jewelry';
import { ThemeMode } from '../hooks/useTheme';
import { ThemeToggleButton } from './ThemeToggleButton';
import {
  ChainLengthOption,
  computeAnchoredBox,
  computeChainLengthGeometry,
  computeFaceJewelryAnchors,
  computeHandJewelryAnchors,
  computeJewelryPlacements,
  computeStudioHandMetrics,
  extractAvailableChainLengths,
  FaceJewelryAnchors,
  findClosestFingerAtStagePct,
  formatChainLengthLabel,
  getChainLengthZoneHint,
  HandJewelryAnchors,
  NormalizedLandmark,
  parseChainLengthCm,
  RingFingerId,
  RingWrapGeometry,
  STUDIO_DECOLLETE_NATURAL_H,
  STUDIO_DECOLLETE_NATURAL_W,
  STUDIO_HAND_BOX_HEIGHT_RATIO,
  STUDIO_HAND_NATURAL_H,
  STUDIO_HAND_NATURAL_W,
  STUDIO_HAND_OBJECT_POS_X,
  STUDIO_HAND_OBJECT_POS_Y,
  STUDIO_PORTRAIT_NATURAL_H,
  STUDIO_PORTRAIT_NATURAL_W,
} from '../utils/earringPlacement';
import {
  NormalizedBraceletSprite,
  normalizeBraceletSpriteFromUrl,
  NormalizedChainLengthSprite,
  NormalizedEarringSprite,
  normalizeEarringSpriteFromUrl,
  fetchSpriteBlobCached,
  NormalizedRingSprite,
  normalizeRingSpriteFromUrl,
  redrapeChainSpriteFromUrl,
} from '../utils/spriteProcessing';
import { CatalogImage } from './CatalogImage';
import { JewelryARVector } from './JewelryARVector';
import {
  renderRing3DToCanvas,
  resolveRingMetalFinishHint,
  Ring3DOverlay,
} from './Ring3DOverlay';
import {
  Bracelet3DOverlay,
  isBracelet3DWebGLAvailable,
  renderBracelet3DToCanvas,
} from './Bracelet3DOverlay';
import {
  BraceletCalibrationConfig,
  getBraceletCalibration,
  isBp001Bracelet,
  subscribeBraceletCalibration,
} from '../utils/braceletCalibration';
import {
  extractWristSilhouetteFromImage,
  WristSilhouetteProfile,
  WristTemporalStabilizer,
} from '../utils/wristGeometry';
import { RingSizeGuideModal } from './RingSizeGuideModal';

type SourceMode = 'STUDIO' | 'PHOTO';
type StudioPreset = 'PORTRAIT' | 'DECOLLETE' | 'HAND';
type EngineMode = 'OFFLINE_AR' | 'AI_PHOTOREAL';
type WearSlot = ProductCategory | 'BROOCH';
type PhotoTrackingStatus = 'analyzing' | 'ready' | 'manual' | null;

// Shared singleton for MediaPipe WASM runtime so switching modes never leaks WASM heaps
let cachedVisionPromise: Promise<{
  vision: typeof import('@mediapipe/tasks-vision');
  fileset: Awaited<
    ReturnType<
      (typeof import('@mediapipe/tasks-vision'))['FilesetResolver']['forVisionTasks']
    >
  >;
}> | null = null;

function getSharedMediaPipeVision() {
  if (!cachedVisionPromise) {
    cachedVisionPromise = (async () => {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
      );
      return { vision, fileset };
    })().catch((err) => {
      cachedVisionPromise = null;
      throw err;
    });
  }
  return cachedVisionPromise;
}

// Lazy singleton MediaPipe landmarkers so uploading/switching photos reuses compiled WASM models
let cachedHandLandmarkerPromise: Promise<
  Awaited<
    ReturnType<
      (typeof import('@mediapipe/tasks-vision'))['HandLandmarker']['createFromOptions']
    >
  >
> | null = null;
let cachedFaceLandmarkerPromise: Promise<
  Awaited<
    ReturnType<
      (typeof import('@mediapipe/tasks-vision'))['FaceLandmarker']['createFromOptions']
    >
  >
> | null = null;

function getSharedHandLandmarker() {
  if (!cachedHandLandmarkerPromise) {
    cachedHandLandmarkerPromise = (async () => {
      const { vision, fileset } = await getSharedMediaPipeVision();
      return vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
        },
        runningMode: 'IMAGE',
        numHands: 1,
        minHandDetectionConfidence: 0.2,
        minHandPresenceConfidence: 0.2,
      });
    })().catch((err) => {
      cachedHandLandmarkerPromise = null;
      throw err;
    });
  }
  return cachedHandLandmarkerPromise;
}

function getSharedFaceLandmarker() {
  if (!cachedFaceLandmarkerPromise) {
    cachedFaceLandmarkerPromise = (async () => {
      const { vision, fileset } = await getSharedMediaPipeVision();
      return vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        },
        runningMode: 'IMAGE',
        numFaces: 1,
      });
    })().catch((err) => {
      cachedFaceLandmarkerPromise = null;
      throw err;
    });
  }
  return cachedFaceLandmarkerPromise;
}

interface SlotTransform {
  x: number;
  y: number;
  scale: number;
  rotationDeg: number;
  fitOffsetX: number;
  fitOffsetY: number;
}

interface AmbientLightingState {
  /** Средняя яркость сцены в зоне крепления украшения (0..1) */
  luma: number;
  /** Теплота света окружения (-0.25 холодный .. +0.25 тёплый) */
  warmth: number;
  /** Направление света слева/справа (-1 свет справа .. +1 свет слева) */
  lightBiasX: number;
}

const DEFAULT_AMBIENT_LIGHTING: AmbientLightingState = {
  luma: 0.56,
  warmth: 0.06,
  lightBiasX: 0.18,
};

/**
 * Локальный 100% бесплатный расчёт оптики украшения (0 мс, без внешних API):
 * бережно подстраивает яркость, контраст, теплоту, мягкую контактную тень и
 * направленный металлический блик под реальный свет в кадре.
 */
function buildAdaptiveJewelryOptics(params: {
  slot: WearSlot;
  ambient: AmbientLightingState;
  contractBrightness: number;
  contractContrast: number;
  contractSaturation: number;
  smartLight: boolean;
}) {
  const {
    slot,
    ambient,
    contractBrightness,
    contractContrast,
    contractSaturation,
    smartLight,
  } = params;

  const lumaDelta = ambient.luma - 0.55;
  const isEarring = slot === 'EARRINGS';
  // Для серёг делаем более чуткую подстройку яркости под реальный свет у мочки уха,
  // чтобы в приглушённом помещении серьга не светилась как белая «наклейка»
  const lumaGain = isEarring
    ? smartLight
      ? 0.44
      : 0.32
    : smartLight
      ? 0.3
      : 0.2;
  const brightnessAdapt = Math.max(
    isEarring ? 0.78 : 0.84,
    Math.min(isEarring ? 1.14 : 1.12, 1 + lumaDelta * lumaGain + (smartLight ? 0.025 : 0))
  );
  const contrastAdapt = Math.max(
    0.96,
    Math.min(1.09, (smartLight ? 1.04 : 1.01) - lumaDelta * (isEarring ? 0.08 : 0.05))
  );
  const satAdapt = Math.max(
    0.9,
    Math.min(1.09, 1 + ambient.warmth * (smartLight ? 0.24 : 0.16) + (isEarring && lumaDelta < -0.15 ? lumaDelta * 0.12 : 0))
  );

  const ringBrightnessMult = slot === 'RINGS' ? 0.98 : 1;
  const ringContrastMult = slot === 'RINGS' ? 1.07 : 1;
  const ringSaturateMult = slot === 'RINGS' ? 1.04 : 1;

  const finalBrightness = Number(
    (
      (isEarring ? 0.98 : contractBrightness) *
      brightnessAdapt *
      ringBrightnessMult
    ).toFixed(2)
  );
  const finalContrast = Number(
    (
      (isEarring ? 1.01 : contractContrast) *
      contrastAdapt *
      ringContrastMult
    ).toFixed(2)
  );
  const finalSaturate = Number(
    (
      (isEarring ? 0.98 : contractSaturation) *
      satAdapt *
      ringSaturateMult
    ).toFixed(2)
  );

  // Мягкая подстройка цветовой температуры сцены (для серёг работает всегда, чтобы металл не спорил со светом комнаты)
  const warmSepiaPct =
    ambient.warmth > 0.035 && (smartLight || isEarring)
      ? Math.min(smartLight ? 9 : 5, Math.round(ambient.warmth * (smartLight ? 28 : 18)))
      : 0;
  const coolHueDeg =
    ambient.warmth < -0.035 && (smartLight || isEarring)
      ? Math.max(smartLight ? -5 : -3, Math.round(ambient.warmth * (smartLight ? 18 : 12)))
      : 0;

  const baseFilter = `brightness(${finalBrightness}) contrast(${finalContrast}) saturate(${finalSaturate})${
    warmSepiaPct > 0 ? ` sepia(${warmSepiaPct}%)` : ''
  }${coolHueDeg !== 0 ? ` hue-rotate(${coolHueDeg}deg)` : ''}`;

  // Смещение мягкой тени в сторону, противоположную источнику света
  const shadowOffsetX = Number(
    Math.max(-2.4, Math.min(2.4, -ambient.lightBiasX * (smartLight ? 2.6 : 1.6))).toFixed(1)
  );
  const shadowOffsetY = smartLight ? 1.7 : 1.3;

  // Деликатное краевое затенение вместо грубого чёрного drop-shadow «наклейки»
  const edgeShadowAlpha = Number(
    Math.max(
      0.05,
      Math.min(0.16, (smartLight ? 0.12 : 0.1) + (0.55 - ambient.luma) * 0.07)
    ).toFixed(2)
  );
  const contactShadowAlpha = Number(
    Math.max(
      0.16,
      Math.min(0.38, (smartLight ? 0.3 : 0.25) + (0.55 - ambient.luma) * 0.12)
    ).toFixed(2)
  );

  // Двухуровневые мягкие тени специально для серёг (прокол мочки + рассеянная тень за подвеской)
  const earPiercingShadowAlpha = Number(
    Math.max(0.18, Math.min(0.42, contactShadowAlpha * 1.15)).toFixed(2)
  );
  const earCastShadowAlpha = Number(
    Math.max(0.1, Math.min(0.26, contactShadowAlpha * 0.68)).toFixed(2)
  );
  const earAmbientShadeAlpha = Number(
    Math.max(0.08, Math.min(0.22, (smartLight ? 0.16 : 0.12) + Math.abs(ambient.lightBiasX) * 0.06)).toFixed(2)
  );

  // Направленный градиент блика для режима Умного света (маскируется строго по силуэту спрайта)
  const sheenAngleDeg = Math.round(115 - ambient.lightBiasX * 38);
  const sheenAlpha = smartLight
    ? Number(Math.max(0.08, Math.min(0.22, 0.13 + ambient.luma * 0.1)).toFixed(2))
    : 0;

  // Для колец и серёг убираем жёсткий ореол drop-shadow — объём формирует мягкая multiply-тень под украшением;
  // для цепочек тень повторяет точный контур самих звеньев без тёмного овала в пустой зоне декольте
  const isChain = slot === 'CHAINS';
  const slotEdgeAlpha =
    slot === 'RINGS'
      ? Number(Math.min(0.14, edgeShadowAlpha * 0.85).toFixed(2))
      : isEarring
        ? Number(Math.min(0.08, edgeShadowAlpha * 0.65).toFixed(2))
        : isChain
          ? Number(Math.min(0.24, edgeShadowAlpha * 1.45).toFixed(2))
          : edgeShadowAlpha;
  const slotShadowBlurPx = isEarring
    ? '1.8px'
    : isChain
      ? '1.8px'
      : slot === 'RINGS'
        ? '1.4px'
        : '1.3px';
  const slotShadowOffsetY =
    slot === 'RINGS'
      ? Number((shadowOffsetY + 0.3).toFixed(1))
      : isChain
        ? Number((shadowOffsetY + 0.4).toFixed(1))
        : shadowOffsetY;

  const earAmbientGradientCss = isEarring
    ? `linear-gradient(${Math.round(100 - ambient.lightBiasX * 32)}deg, rgba(255,248,236,${(earAmbientShadeAlpha * 0.72).toFixed(2)}) 0%, rgba(255,255,255,0) 48%, rgba(28,15,8,${earAmbientShadeAlpha.toFixed(2)}) 100%)`
    : '';

  const chainDropShadowCss = isChain
    ? ` drop-shadow(${(shadowOffsetX * 0.42).toFixed(1)}px 1.0px 0.8px rgba(32,14,5,${Math.min(0.28, slotEdgeAlpha * 1.15).toFixed(2)})) drop-shadow(${shadowOffsetX}px ${(slotShadowOffsetY + 0.9).toFixed(1)}px 2.6px rgba(36,16,6,${Math.min(0.2, slotEdgeAlpha * 0.85).toFixed(2)}))`
    : ` drop-shadow(${shadowOffsetX}px ${slotShadowOffsetY}px ${slotShadowBlurPx} rgba(24,11,5,${slotEdgeAlpha}))`;

  return {
    cssFilter: `${baseFilter}${chainDropShadowCss}`,
    canvasFilter: baseFilter,
    edgeShadowAlpha: slotEdgeAlpha,
    contactShadowAlpha,
    earPiercingShadowAlpha,
    earCastShadowAlpha,
    earAmbientShadeAlpha,
    earAmbientGradientCss,
    shadowOffsetX,
    shadowOffsetY: slotShadowOffsetY,
    sheenAngleDeg,
    sheenAlpha,
    sheenGradientCss:
      sheenAlpha > 0
        ? `linear-gradient(${sheenAngleDeg}deg, rgba(255,249,235,${sheenAlpha}) 0%, rgba(255,248,230,${(sheenAlpha * 0.35).toFixed(2)}) 30%, transparent 56%, rgba(26,14,7,${(sheenAlpha * 0.45).toFixed(2)}) 100%)`
        : '',
  };
}

// Кольца рендерятся со 100% непрозрачностью обоих плеч шинки (без градиентного «испарения» краёв),
// а 3D-объём обхвата пальца создаётся за счёт выступа ободка (1.12–1.18x), контактной тени на ширину кожи
// и деликатного цилиндрического затенения металла по самым краям сгиба.

const RING_FINGER_OPTIONS: Array<{
  id: RingFingerId;
  shortRu: string;
  fullRu: string;
  shortUa: string;
  fullUa: string;
  en: string;
}> = [
  {
    id: 'index',
    shortRu: 'Указат.',
    fullRu: 'Указательный',
    shortUa: 'Вказівн.',
    fullUa: 'Вказівний',
    en: 'Index',
  },
  {
    id: 'middle',
    shortRu: 'Средний',
    fullRu: 'Средний',
    shortUa: 'Середній',
    fullUa: 'Середній',
    en: 'Middle',
  },
  {
    id: 'ring',
    shortRu: 'Безым.',
    fullRu: 'Безымянный',
    shortUa: 'Безім.',
    fullUa: 'Безіменний',
    en: 'Ring',
  },
  {
    id: 'pinky',
    shortRu: 'Мизинец',
    fullRu: 'Мизинец',
    shortUa: 'Мізинець',
    fullUa: 'Мізинець',
    en: 'Pinky',
  },
];

/**
 * Рендерит спрайт украшения на вспомогательный Canvas с локальным «Умным светом»,
 * мягким цилиндрическим затемнением и плавным обхватом краёв пальца (для колец),
 * строго в границах альфа-канала — 100% совпадение скачанного снимка с экраном.
 */
function renderEnhancedJewelrySpriteCanvas(params: {
  spriteImg: HTMLImageElement;
  drawW: number;
  drawH: number;
  slot: WearSlot;
  optics: ReturnType<typeof buildAdaptiveJewelryOptics>;
  ringWrap?: RingWrapGeometry;
  isRedrapedChain?: boolean;
  chainDropScaleY?: number;
}): HTMLCanvasElement {
  const {
    spriteImg,
    drawW,
    drawH,
    slot,
    optics,
    ringWrap,
    isRedrapedChain,
    chainDropScaleY,
  } = params;
  const w = Math.max(2, Math.round(drawW));
  const h = Math.max(2, Math.round(drawH));
  // Учитываем devicePixelRatio (2×..3×), чтобы грани камней и металла не теряли резкость на снимке
  const dpr =
    typeof window !== 'undefined'
      ? Math.min(3, Math.max(2, window.devicePixelRatio || 2))
      : 2;
  const maxCanvasDim = 1280;
  const effDpr = Math.max(1, Math.min(dpr, maxCanvasDim / Math.max(w, h)));
  const off = document.createElement('canvas');
  off.width = Math.max(2, Math.round(w * effDpr));
  off.height = Math.max(2, Math.round(h * effDpr));
  const octx = off.getContext('2d');
  if (!octx) return off;

  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.scale(effDpr, effDpr);

  if ('filter' in octx) {
    octx.filter = optics.canvasFilter;
  }
  octx.drawImage(spriteImg, 0, 0, w, h);
  if ('filter' in octx) {
    octx.filter = 'none';
  }

  // Цилиндрическое обтекание светом и тенью по бокам для браслетов и колец (строго по силуэту)
  if (slot === 'BRACELETS' || slot === 'RINGS') {
    octx.save();
    octx.globalCompositeOperation = 'source-atop';
    const wrapGrad = octx.createLinearGradient(0, 0, w, 0);
    if (slot === 'BRACELETS') {
      wrapGrad.addColorStop(0, 'rgba(42, 22, 8, 0.28)');
      wrapGrad.addColorStop(0.1, 'rgba(42, 22, 8, 0.11)');
      wrapGrad.addColorStop(0.22, 'rgba(0, 0, 0, 0)');
      wrapGrad.addColorStop(0.78, 'rgba(0, 0, 0, 0)');
      wrapGrad.addColorStop(0.9, 'rgba(42, 22, 8, 0.11)');
      wrapGrad.addColorStop(1, 'rgba(42, 22, 8, 0.3)');
    } else {
      // Единая геометрия обхвата пальца: центр (камень/декор) 100% чистый, края мягко скруглены по цилиндру
      const clearStart = (ringWrap?.centerClearStartPct ?? 16) / 100;
      const clearEnd = (ringWrap?.centerClearEndPct ?? 84) / 100;
      const edgeA = ringWrap?.edgeShadeAlpha ?? 0.28;
      const midA = Number((edgeA * 0.36).toFixed(2));
      wrapGrad.addColorStop(0, `rgba(24, 11, 5, ${edgeA})`);
      wrapGrad.addColorStop(clearStart * 0.45, `rgba(24, 11, 5, ${midA})`);
      wrapGrad.addColorStop(clearStart, 'rgba(0, 0, 0, 0)');
      wrapGrad.addColorStop(clearEnd, 'rgba(0, 0, 0, 0)');
      wrapGrad.addColorStop(1 - clearStart * 0.45, `rgba(24, 11, 5, ${midA})`);
      wrapGrad.addColorStop(1, `rgba(24, 11, 5, ${edgeA})`);
    }
    octx.fillStyle = wrapGrad;
    octx.fillRect(0, 0, w, h);

    if (slot === 'RINGS') {
      // Деликатный фронтальный световой акцент по центру коронки/камня
      const crestGrad = octx.createLinearGradient(0, 0, w, 0);
      crestGrad.addColorStop(0, 'rgba(255, 250, 236, 0)');
      crestGrad.addColorStop(0.36, 'rgba(255, 250, 236, 0)');
      crestGrad.addColorStop(0.5, 'rgba(255, 250, 236, 0.14)');
      crestGrad.addColorStop(0.64, 'rgba(255, 250, 236, 0)');
      crestGrad.addColorStop(1, 'rgba(255, 250, 236, 0)');
      octx.fillStyle = crestGrad;
      octx.fillRect(0, 0, w, h);
    }
    octx.restore();
  }

  // Узкое фиксированное затухание самых верхних кончиков (~4–5% высоты, без растяжения от dropScaleY).
  // Для уже перерисованного redrape-спрайта не дублируем, чтобы плетение оставалось чётким до самого края.
  if (slot === 'CHAINS' && !isRedrapedChain) {
    const fadeEnd = Math.max(
      0.02,
      Math.min(0.062, 0.048 / Math.max(1, chainDropScaleY ?? 1))
    );
    octx.save();
    octx.globalCompositeOperation = 'destination-in';
    const topFadeGrad = octx.createLinearGradient(0, 0, 0, h);
    topFadeGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    topFadeGrad.addColorStop(fadeEnd * 0.45, 'rgba(0, 0, 0, 0.55)');
    topFadeGrad.addColorStop(fadeEnd, 'rgba(0, 0, 0, 1)');
    topFadeGrad.addColorStop(1, 'rgba(0, 0, 0, 1)');
    octx.fillStyle = topFadeGrad;
    octx.fillRect(0, 0, w, h);
    octx.restore();
  }

  // Деликатное направленное освещение серёг строго внутри альфы — убирает плоский эффект «наклейки» на снимке
  if (slot === 'EARRINGS' && optics.earAmbientShadeAlpha > 0) {
    const rad = ((optics.sheenAngleDeg - 105) * Math.PI) / 180;
    const halfDiag = Math.hypot(w, h) * 0.5;
    const cx = w * 0.5;
    const cy = h * 0.5;
    octx.save();
    octx.globalCompositeOperation = 'source-atop';
    const earLightGrad = octx.createLinearGradient(
      cx - Math.cos(rad) * halfDiag,
      cy - Math.sin(rad) * halfDiag,
      cx + Math.cos(rad) * halfDiag,
      cy + Math.sin(rad) * halfDiag
    );
    earLightGrad.addColorStop(
      0,
      `rgba(255, 248, 236, ${(optics.earAmbientShadeAlpha * 0.55).toFixed(2)})`
    );
    earLightGrad.addColorStop(0.48, 'rgba(255, 255, 255, 0)');
    earLightGrad.addColorStop(
      1,
      `rgba(28, 15, 8, ${(optics.earAmbientShadeAlpha * 0.8).toFixed(2)})`
    );
    octx.fillStyle = earLightGrad;
    octx.fillRect(0, 0, w, h);
    octx.restore();
  }

  // Направленный мягкий металлический блик в режиме «Умный свет» (строго внутри альфы)
  if (optics.sheenAlpha > 0) {
    const rad = ((optics.sheenAngleDeg - 90) * Math.PI) / 180;
    const halfDiag = Math.hypot(w, h) * 0.5;
    const cx = w * 0.5;
    const cy = h * 0.5;
    octx.save();
    octx.globalCompositeOperation = 'source-atop';
    const sheenGrad = octx.createLinearGradient(
      cx - Math.cos(rad) * halfDiag,
      cy - Math.sin(rad) * halfDiag,
      cx + Math.cos(rad) * halfDiag,
      cy + Math.sin(rad) * halfDiag
    );
    sheenGrad.addColorStop(0, `rgba(255, 249, 235, ${(optics.sheenAlpha * 0.85).toFixed(2)})`);
    sheenGrad.addColorStop(0.32, `rgba(255, 248, 230, ${(optics.sheenAlpha * 0.28).toFixed(2)})`);
    sheenGrad.addColorStop(0.58, 'rgba(255, 255, 255, 0)');
    sheenGrad.addColorStop(1, `rgba(26, 14, 7, ${(optics.sheenAlpha * 0.35).toFixed(2)})`);
    octx.fillStyle = sheenGrad;
    octx.fillRect(0, 0, w, h);
    octx.restore();
  }

  // Мягкое эллиптическое затухание верхних концов цепочки за контур шеи (1-в-1 с живым экраном)
  if (slot === 'CHAINS') {
    octx.save();
    octx.globalCompositeOperation = 'source-atop';
    const sideShade = octx.createLinearGradient(0, 0, w, 0);
    sideShade.addColorStop(0, 'rgba(28, 14, 6, 0.28)');
    sideShade.addColorStop(0.14, 'rgba(28, 14, 6, 0.08)');
    sideShade.addColorStop(0.28, 'rgba(0, 0, 0, 0)');
    sideShade.addColorStop(0.72, 'rgba(0, 0, 0, 0)');
    sideShade.addColorStop(0.86, 'rgba(28, 14, 6, 0.08)');
    sideShade.addColorStop(1, 'rgba(28, 14, 6, 0.28)');
    octx.fillStyle = sideShade;
    octx.fillRect(0, 0, w, h);
    octx.restore();

    octx.save();
    octx.globalCompositeOperation = 'destination-in';
    const maskCx = w * 0.5;
    const maskCy = h * 0.68;
    const maskRx = Math.max(8, w * 0.58);
    const maskRy = Math.max(8, h * 0.86);
    octx.translate(maskCx, maskCy);
    octx.scale(1, maskRy / maskRx);
    const neckMask = octx.createRadialGradient(0, 0, 0, 0, 0, maskRx);
    neckMask.addColorStop(0, 'rgba(0, 0, 0, 1)');
    neckMask.addColorStop(0.66, 'rgba(0, 0, 0, 1)');
    neckMask.addColorStop(0.84, 'rgba(0, 0, 0, 0.72)');
    neckMask.addColorStop(1, 'rgba(0, 0, 0, 0)');
    octx.fillStyle = neckMask;
    octx.beginPath();
    octx.arc(0, 0, maskRx, 0, Math.PI * 2);
    octx.fill();
    octx.restore();
  }

  // Кольцо сохраняет 100% целостность внешнего контура (без обрезки/стирания боковых дуг),
  // чтобы в 2D-fallback и на сохранённом снимке не появлялись «обрубки»
  return off;
}

const AR_SLOTS: WearSlot[] = [
  'EARRINGS',
  'CHAINS',
  'PENDANTS',
  'BROOCH',
  'RINGS',
  'BRACELETS',
];

// Справочные мм-ширины слотов теперь едины внутри computeJewelryPlacements (src/utils/earringPlacement.ts)

const UPPER_BODY_SLOTS: WearSlot[] = [
  'CHAINS',
  'PENDANTS',
  'EARRINGS',
  'BROOCH',
];

const HAND_SLOTS: WearSlot[] = ['BRACELETS', 'RINGS'];

function isUpperBodySlot(slot: WearSlot): boolean {
  return (
    slot === 'EARRINGS' ||
    slot === 'CHAINS' ||
    slot === 'PENDANTS' ||
    slot === 'BROOCH'
  );
}

function getProductWearSlot(product: CatalogProduct): WearSlot {
  if (
    product.groupIds.includes('group_brooch') ||
    /брош|brooch/i.test(
      `${product.name} ${product.silhouette} ${product.collection}`
    )
  ) {
    return 'BROOCH';
  }
  return product.category;
}

function getSlotLabel(lang: AppLanguage, slot: WearSlot): string {
  if (slot === 'BROOCH') return t(lang, 'broochCategory');
  return CATEGORY_NAMES[lang][slot];
}

function defaultPresetForSlot(slot: WearSlot): StudioPreset {
  if (slot === 'EARRINGS' || slot === 'BROOCH') return 'PORTRAIT';
  if (slot === 'CHAINS' || slot === 'PENDANTS') return 'DECOLLETE';
  return 'HAND';
}

function defaultTransformForSlot(
  slot: WearSlot,
  preset: StudioPreset,
  contractOffset?: { x: number; y: number; scale: number; rotationDeg: number },
  mode: SourceMode = 'STUDIO'
): SlotTransform {
  let base = { x: 50, y: 50, scale: 0.45 };

  if (preset === 'PORTRAIT') {
    switch (slot) {
      case 'EARRINGS':
        base = { x: 68.5, y: 40.2, scale: 0.34 };
        break;
      case 'CHAINS':
        base = { x: 49, y: 58, scale: 0.82 };
        break;
      case 'PENDANTS':
        base = { x: 49, y: 61, scale: 0.72 };
        break;
      case 'BROOCH':
        base = { x: 24, y: 63, scale: 0.34 };
        break;
      case 'BRACELETS':
        base = { x: 50, y: 67, scale: 0.62 };
        break;
      case 'RINGS':
        base = { x: 47, y: 40, scale: 0.34 };
        break;
    }
  } else if (preset === 'DECOLLETE') {
    switch (slot) {
      case 'EARRINGS':
        base = { x: 68.5, y: 26.5, scale: 0.32 };
        break;
      case 'CHAINS':
        base = { x: 51, y: 56, scale: 0.92 };
        break;
      case 'PENDANTS':
        base = { x: 51, y: 59, scale: 0.86 };
        break;
      case 'BROOCH':
        base = { x: 27, y: 66, scale: 0.36 };
        break;
      case 'BRACELETS':
        base = { x: 50, y: 67, scale: 0.62 };
        break;
      case 'RINGS':
        base = { x: 47, y: 40, scale: 0.34 };
        break;
    }
  } else {
    switch (slot) {
      case 'BRACELETS':
        base = { x: 50.5, y: 44.5, scale: 1 };
        break;
      case 'RINGS':
        base = { x: 45.5, y: 22, scale: 1 };
        break;
      case 'EARRINGS':
        base = { x: 68.5, y: 40.2, scale: 0.34 };
        break;
      case 'CHAINS':
        base = { x: 51, y: 58, scale: 0.85 };
        break;
      case 'PENDANTS':
        base = { x: 51, y: 60, scale: 0.8 };
        break;
      case 'BROOCH':
        base = { x: 26, y: 62, scale: 0.34 };
        break;
    }
  }

  // В режиме колец всегда стартуем с чистой анатомической геометрии.
  // Для цепочек, кулонов, серёг и брошей сохраняем сохранённый в админке fitOffset,
  // а product.defaultScale применяется напрямую внутри computeJewelryPlacements.
  if (slot === 'RINGS') {
    return {
      x: base.x,
      y: base.y,
      scale: 1,
      rotationDeg: 0,
      fitOffsetX: 0,
      fitOffsetY: 0,
    };
  }

  if (mode === 'PHOTO') {
    return {
      x: base.x,
      y: base.y,
      scale: base.scale,
      rotationDeg: 0,
      fitOffsetX: slot === 'CHAINS' ? (contractOffset?.x ?? 0) : 0,
      fitOffsetY: slot === 'CHAINS' ? (contractOffset?.y ?? 0) : 0,
    };
  }

  return {
    x: base.x,
    y: base.y,
    scale: base.scale,
    rotationDeg: contractOffset?.rotationDeg ?? 0,
    fitOffsetX: contractOffset?.x ?? 0,
    fitOffsetY: contractOffset?.y ?? 0,
  };
}

interface ARTryOnStudioProps {
  onDraftFidelity?: React.ComponentProps<typeof Bracelet3DOverlay>['onFidelityValidated'];
  /** Isolated model-only stage for an unpublished bracelet. */
  onDraftRender?: (status: '2D' | '3D' | 'error') => void;
  lang: AppLanguage;
  onChangeLang: (lang: AppLanguage) => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  products: CatalogProduct[];
  selectedProduct: CatalogProduct | null;
  favoriteIds: string[];
  recentlyTriedIds?: string[];
  bagCount: number;
  bagTotalUah: number;
  arValidity: Record<string, ArLayerValidationState>;
  initialTestPack?: boolean;
  onSelectProduct: (product: CatalogProduct) => void;
  onToggleFavorite: (productId: string) => void;
  onOpenProductDetail: (product: CatalogProduct) => void;
  onQuickAddToBag: (product: CatalogProduct, size?: string) => void;
  onOrderSet?: (items: Array<{ product: CatalogProduct; size?: string }>) => void;
  onRecordTriedProduct?: (productId: string) => void;
  onNotify?: (message: string) => void;
  onCameraCaptureOpenChange?: (open: boolean) => void;
}

export const ARTryOnStudio: React.FC<ARTryOnStudioProps> = ({
  lang,
  onChangeLang,
  theme = 'dark',
  onToggleTheme,
  products,
  selectedProduct,
  favoriteIds,
  recentlyTriedIds = [],
  bagCount,
  bagTotalUah,
  arValidity,
  initialTestPack = false,
  onDraftRender,
  onDraftFidelity,
  onSelectProduct,
  onToggleFavorite,
  onOpenProductDetail,
  onQuickAddToBag,
  onOrderSet,
  onRecordTriedProduct,
  onNotify,
  onCameraCaptureOpenChange,
}) => {
  const [engineMode] = useState<EngineMode>('OFFLINE_AR');
  const [ringFinger, setRingFinger] = useState<RingFingerId>('ring');
  const ringFingerRef = useRef<RingFingerId>('ring');
  ringFingerRef.current = ringFinger;
  const [testPackMode, setTestPackMode] = useState(initialTestPack);
  const [selectedTestItem, setSelectedTestItem] = useState<TestPackItem>(
    AR_TEST_PACK_ITEMS[0]
  );
  const [slotFilter, setSlotFilter] = useState<WearSlot | null>(() =>
    selectedProduct ? getProductWearSlot(selectedProduct) : 'EARRINGS'
  );
  // Фильтр "Недавние" в карусели примерки для быстрого возврата к просмотренным украшениям
  const [showRecentOnly, setShowRecentOnly] = useState(false);
  const [snapshotBusy, setSnapshotBusy] = useState(false);
  const [dismissedPairingKey, setDismissedPairingKey] = useState<string | null>(
    null
  );
  const [bottomTrayHidden, setBottomTrayHidden] = useState(false);
  // Компактная карточка по умолчанию — максимум обзора модели/фото/камеры, раскрытие по тапу
  const [productCardCollapsed, setProductCardCollapsed] = useState<boolean>(true);
  const trayTouchStartYRef = useRef<number | null>(null);

  // Persistent multi-piece worn slots on the model (earrings + chain + pendant + brooch, and rings + bracelets)
  const [wornSlots, setWornSlots] = useState<
    Partial<Record<WearSlot, CatalogProduct>>
  >({});
  // Слоты, которые пользователь ОСОЗНАННО добавил в комплект (например, через «Додайте до комплекту»),
  // чтобы дефолтные стартовые серьги никогда не «залипали» в «На моделі» при переходе к кольцам.
  const intentionalSetSlotsRef = useRef<Set<WearSlot>>(new Set());
  const [slotTransforms, setSlotTransforms] = useState<
    Record<string, SlotTransform>
  >({});
  const [selectedSizeByProduct, setSelectedSizeByProduct] = useState<
    Record<string, string>
  >({});
  const [selectedChainLengthByProduct, setSelectedChainLengthByProduct] =
    useState<Record<string, number>>({});

  useEffect(() => {
    if (initialTestPack) setTestPackMode(true);
  }, [initialTestPack]);

  const publishedProducts = useMemo(
    () => products.filter((p) => p.published),
    [products]
  );

  // Недавно примерянные товары в порядке от последнего к более раннему
  const recentlyTriedProducts = useMemo(() => {
    if (recentlyTriedIds.length === 0) return [];
    const byId = new Map(publishedProducts.map((p) => [p.id, p]));
    return recentlyTriedIds
      .map((id) => byId.get(id))
      .filter((item): item is CatalogProduct => Boolean(item));
  }, [publishedProducts, recentlyTriedIds]);

  const carouselProducts = useMemo(() => {
    if (showRecentOnly && recentlyTriedProducts.length > 0) {
      return recentlyTriedProducts;
    }
    const base = publishedProducts.filter(
      (p) => !slotFilter || getProductWearSlot(p) === slotFilter
    );
    return [...base].sort((a, b) => {
      const av = arValidity[a.id] === 'valid' ? 1 : 0;
      const bv = arValidity[b.id] === 'valid' ? 1 : 0;
      return bv - av;
    });
  }, [
    publishedProducts,
    slotFilter,
    arValidity,
    showRecentOnly,
    recentlyTriedProducts,
  ]);

  const activeCatalogProduct = useMemo(() => {
    if (selectedProduct) return selectedProduct;
    const firstValidEarring = carouselProducts.find(
      (p) =>
        getProductWearSlot(p) === 'EARRINGS' && arValidity[p.id] === 'valid'
    );
    if (firstValidEarring) return firstValidEarring;
    const firstValid = carouselProducts.find((p) => arValidity[p.id] === 'valid');
    return firstValid ?? carouselProducts[0] ?? null;
  }, [selectedProduct, carouselProducts, arValidity]);

  const activeProductVariants = activeCatalogProduct?.variants ?? [];
  const activeSelectedVariant = useMemo(() => {
    if (!activeCatalogProduct || activeProductVariants.length === 0) return null;
    const chosenSize = selectedSizeByProduct[activeCatalogProduct.id];
    if (chosenSize) {
      const exact = activeProductVariants.find(
        (v) => v.variant_size === chosenSize
      );
      if (exact) return exact;
    }
    return (
      activeProductVariants.find((v) => v.available_qty > 0) ??
      activeProductVariants[0]
    );
  }, [activeCatalogProduct, activeProductVariants, selectedSizeByProduct]);

  const activeDisplayPriceUah = activeSelectedVariant
    ? Math.round(activeSelectedVariant.retail_price)
    : (activeCatalogProduct?.priceUah ?? 0);

  const isActiveProductBuyable = activeSelectedVariant
    ? activeSelectedVariant.available_qty > 0
    : Boolean(activeCatalogProduct?.inStock);

  const getResolvedChainLengthCm = useCallback(
    (product: CatalogProduct | null | undefined): number => {
      if (!product) return 45;
      const explicit = selectedChainLengthByProduct[product.id];
      if (explicit && Number.isFinite(explicit)) return explicit;
      const fromSelectedSize = parseChainLengthCm(
        selectedSizeByProduct[product.id]
      );
      if (fromSelectedSize !== null) return fromSelectedSize;
      return extractAvailableChainLengths(product, lang).defaultCm;
    },
    [selectedChainLengthByProduct, selectedSizeByProduct, lang]
  );

  // Цепочка для селектора длины: либо активная в карусели, либо надетая сейчас в комплекте «На моделі»
  const activeChainControlProduct = useMemo(() => {
    if (activeCatalogProduct && getProductWearSlot(activeCatalogProduct) === 'CHAINS') {
      return activeCatalogProduct;
    }
    return wornSlots.CHAINS ?? null;
  }, [activeCatalogProduct, wornSlots.CHAINS]);

  const activeChainLengthMeta = useMemo(() => {
    if (!activeChainControlProduct) {
      return null;
    }
    const extracted = extractAvailableChainLengths(activeChainControlProduct, lang);
    const selectedCm = getResolvedChainLengthCm(activeChainControlProduct);
    return {
      ...extracted,
      product: activeChainControlProduct,
      selectedCm,
      zoneHint: getChainLengthZoneHint(selectedCm, lang),
    };
  }, [activeChainControlProduct, lang, getResolvedChainLengthCm]);

  const handleSelectChainLength = useCallback(
    (product: CatalogProduct, option: ChainLengthOption) => {
      setSelectedChainLengthByProduct((prev) => ({
        ...prev,
        [product.id]: option.cm,
      }));
      const sizeStr =
        option.variantSize || formatChainLengthLabel(option.cm, lang);
      setSelectedSizeByProduct((prev) => ({
        ...prev,
        [product.id]: sizeStr,
      }));
    },
    [lang]
  );

  const activeCartSizeToPass = useMemo(() => {
    if (!activeCatalogProduct) return undefined;
    if (activeSelectedVariant?.variant_size) {
      return activeSelectedVariant.variant_size;
    }
    const chosen = selectedSizeByProduct[activeCatalogProduct.id];
    if (chosen) return chosen;
    if (getProductWearSlot(activeCatalogProduct) === 'CHAINS') {
      return formatChainLengthLabel(
        getResolvedChainLengthCm(activeCatalogProduct),
        lang
      );
    }
    return undefined;
  }, [
    activeCatalogProduct,
    activeSelectedVariant,
    selectedSizeByProduct,
    getResolvedChainLengthCm,
    lang,
  ]);

  const activeSlot: WearSlot = testPackMode
    ? selectedTestItem.category
    : activeCatalogProduct
      ? getProductWearSlot(activeCatalogProduct)
      : (slotFilter ?? 'EARRINGS');

  const [sourceMode, setSourceMode] = useState<SourceMode>('STUDIO');
  const [studioPreset, setStudioPreset] = useState<StudioPreset>(() =>
    defaultPresetForSlot(activeSlot)
  );
  const [uploadedPhoto, setUploadedPhoto] = useState<string | null>(null);
  const uploadedPhotoObjectUrlRef = useRef<string | null>(null);
  const [photoTrackingStatus, setPhotoTrackingStatus] =
    useState<PhotoTrackingStatus>(null);

  const [cleanView, setCleanView] = useState(false);
  const [fitPanelOpen, setFitPanelOpen] = useState(false);
  const [photoExampleModalOpen, setPhotoExampleModalOpen] = useState(false);
  const [showPhotoSilhouette, setShowPhotoSilhouette] = useState(true);
  const [cameraCaptureOpen, setCameraCaptureOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('user');
  const [cameraResolvedFacing, setCameraResolvedFacing] = useState<'user' | 'environment'>('user');
  const [cameraStreamReady, setCameraStreamReady] = useState(false);
  const [cameraCaptureError, setCameraCaptureError] = useState<string | null>(null);
  const [showCameraSilhouette, setShowCameraSilhouette] = useState(true);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraSessionIdRef = useRef<number>(0);
  const cameraCapturingRef = useRef(false);

  const isPhotoPrepState = sourceMode === 'PHOTO' && !uploadedPhoto;
  const effectivePhotoGuideSlot: WearSlot = slotFilter ?? activeSlot;
  const isPhotoGuideHandCategory =
    effectivePhotoGuideSlot === 'RINGS' || effectivePhotoGuideSlot === 'BRACELETS';
  const [photoGuideTab, setPhotoGuideTab] = useState<'NECK' | 'HAND'>(() =>
    effectivePhotoGuideSlot === 'RINGS' || effectivePhotoGuideSlot === 'BRACELETS'
      ? 'HAND'
      : 'NECK'
  );
  useEffect(() => {
    setPhotoGuideTab(isPhotoGuideHandCategory ? 'HAND' : 'NECK');
  }, [isPhotoGuideHandCategory]);
  const requestCameraStreamRef = useRef<
    ((targetFacing: 'user' | 'environment') => Promise<void>) | null
  >(null);
  const handleSelectPhotoGuideTab = useCallback(
    (nextTab: 'NECK' | 'HAND') => {
      setPhotoGuideTab(nextTab);
      const nextFacing: 'user' | 'environment' =
        nextTab === 'HAND' ? 'environment' : 'user';
      setCameraFacing(nextFacing);
      // Only switch active camera facing when a live stream is already running;
      // never request camera permission automatically on tab toggle.
      if (cameraCaptureOpen && cameraStreamRef.current) {
        void requestCameraStreamRef.current?.(nextFacing);
      }
    },
    [cameraCaptureOpen]
  );
  const photoGuideAccentSlot: WearSlot | undefined =
    photoGuideTab === (isPhotoGuideHandCategory ? 'HAND' : 'NECK')
      ? effectivePhotoGuideSlot
      : undefined;
  const photoExampleThumbSrc =
    photoGuideTab === 'HAND'
      ? PHOTO_POSE_EXAMPLE_IMAGES.HAND
      : PHOTO_POSE_EXAMPLE_IMAGES.NECK;
  const photoModalPreviewSrc = photoExampleThumbSrc;

  const renderPoseSilhouetteSvg = useCallback(
    (
      mode: 'NECK' | 'HAND',
      slotForAccent?: WearSlot,
      className = 'w-[84%] max-w-[350px] h-auto max-h-[82%]'
    ) => {
      if (mode === 'HAND') {
        return (
          <svg
            viewBox="0 0 360 480"
            fill="none"
            className={className}
          >
            {/* Open upright hand with gently separated fingers & clearly visible wrist (matches PHOTO_POSE_EXAMPLE_IMAGES.HAND) */}
            <path
              d="M134 472 L134 402 C112 366, 98 326, 94 282 C88 248, 80 212, 88 188 C95 176, 112 192, 116 218 C118 230, 121 240, 126 244 L120 104 C120 82, 146 80, 149 102 L156 226 L164 78 C165 58, 195 58, 195 78 L198 224 L206 106 C208 86, 234 88, 232 108 L228 246 L254 160 C258 144, 279 150, 274 168 L258 286 C254 328, 244 368, 230 402 L230 472"
              stroke="#F5E7C4"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="6 5"
            />
            {/* Delicate wrist framing reference line so the wrist stays visible in shot */}
            <path
              d="M136 408 Q182 418 228 408"
              stroke="#F5E7C4"
              strokeWidth="1.15"
              strokeDasharray="3 5"
              strokeLinecap="round"
              opacity="0.65"
            />
            {slotForAccent === 'RINGS' && (
              <ellipse
                cx="217"
                cy="184"
                rx="13.5"
                ry="4.8"
                transform="rotate(3 217 184)"
                stroke="#E5C57B"
                strokeWidth="1.7"
              />
            )}
            {slotForAccent === 'BRACELETS' && (
              <path
                d="M130 422 Q182 438 234 422"
                stroke="#E5C57B"
                strokeWidth="2"
                strokeLinecap="round"
              />
            )}
          </svg>
        );
      }
      return (
        <svg
          viewBox="0 0 768 1376"
          preserveAspectRatio="xMidYMin slice"
          fill="none"
          className={className}
        >
          {/* Three-quarter portrait contour locked 1:1 to STUDIO_MODEL_IMAGES.PORTRAIT (768x1376, object-top):
              slightly turned head, one clearly exposed ear & earlobe piercing (550, 438),
              open neck (278..533, 662), clavicles & jugular notch (413, 806). */}
          {/* 3/4 head, forehead, far cheek, chin & graceful near jawline up to exposed ear */}
          <path
            d="M522 444 C492 524, 424 584, 344 602 C312 609, 294 610, 276 602 C238 584, 212 518, 198 446 C188 398, 186 356, 194 316 C188 278, 192 214, 224 156 C264 88, 336 60, 412 62 C508 64, 578 122, 598 208 C606 246, 606 282, 600 314"
            stroke="#F5E7C4"
            strokeWidth="3.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="12 10"
          />
          {/* Exposed ear outer helix & fleshy earlobe */}
          <path
            d="M540 342 C558 314, 594 302, 606 326 C614 344, 606 382, 590 412 C578 434, 562 452, 544 452 C532 452, 524 446, 522 440"
            stroke="#F5E7C4"
            strokeWidth="3.0"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="9 7"
          />
          {/* Subtle inner ear antihelix line for instant ear orientation */}
          <path
            d="M552 358 C572 342, 588 358, 574 390 C567 406, 558 416, 544 416"
            stroke="#F5E7C4"
            strokeWidth="2.1"
            strokeLinecap="round"
            opacity="0.7"
          />
          {/* Earring piercing landmark ring & center dot on exposed earlobe (550, 438) */}
          <circle
            cx="550"
            cy="438"
            r="9.5"
            stroke="#E5C57B"
            strokeWidth="2.8"
            opacity={slotForAccent === 'EARRINGS' ? 1 : 0.88}
          />
          <circle
            cx="550"
            cy="438"
            r="2.8"
            fill="#E5C57B"
            opacity={slotForAccent === 'EARRINGS' ? 1 : 0.9}
          />
          {slotForAccent === 'EARRINGS' && (
            <circle
              cx="550"
              cy="438"
              r="17"
              stroke="#E5C57B"
              strokeWidth="2"
              strokeDasharray="5 5"
              opacity="0.65"
            />
          )}
          {/* Open neck & gently angled shoulders */}
          <path
            d="M294 608 C290 644, 282 664, 266 682 C232 710, 166 724, 84 740 C40 749, 16 764, 4 794 M528 486 C522 558, 524 624, 536 668 C562 712, 632 752, 724 788 C746 797, 758 808, 766 822"
            stroke="#F5E7C4"
            strokeWidth="3.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="12 10"
          />
          {/* Clavicles / collarbones & jugular hollow */}
          <path
            d="M192 758 Q304 794 378 808 M642 794 Q534 818 450 812 M386 812 Q413 830 442 814"
            stroke="#F5E7C4"
            strokeWidth="2.5"
            strokeLinecap="round"
            opacity="0.82"
          />
          {(slotForAccent === 'CHAINS' || slotForAccent === 'PENDANTS') && (
            <path
              d="M278 668 Q413 886 534 668"
              stroke="#E5C57B"
              strokeWidth="3.1"
              strokeDasharray="9 8"
              strokeLinecap="round"
            />
          )}
          {slotForAccent === 'BROOCH' && (
            <path
              d="M184 848 L200 868 L184 888 L168 868 Z"
              stroke="#E5C57B"
              strokeWidth="2.9"
              strokeLinejoin="round"
            />
          )}
        </svg>
      );
    },
    []
  );
  const [ringSizeModalOpen, setRingSizeModalOpen] = useState(false);

  // Stage zoom & pan state (0.62x..2.4x on hand model, 1.0x..2.4x elsewhere)
  const [stageZoom, setStageZoom] = useState(1);
  const [stagePan, setStagePan] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [isStageGesturing, setIsStageGesturing] = useState(false);
  const stageZoomRef = useRef(1);
  const stagePanRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const userAdjustedStageViewRef = useRef(false);
  const activeStagePointersRef = useRef<
    Map<number, { x: number; y: number; time: number }>
  >(new Map());
  const stagePinchRef = useRef<{
    startDist: number;
    startZoom: number;
    startPanX: number;
    startPanY: number;
    startMidX: number;
    startMidY: number;
  } | null>(null);
  const stagePanGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  } | null>(null);
  const lastStageTapRef = useRef<{
    time: number;
    x: number;
    y: number;
  } | null>(null);
  const singleStageTapRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    time: number;
    moved: boolean;
  } | null>(null);

  // Test-pack transform state
  const [testTransform, setTestTransform] = useState<SlotTransform>(() =>
    defaultTransformForSlot(selectedTestItem.category, 'PORTRAIT')
  );
  const [draggingSlot, setDraggingSlot] = useState<WearSlot | 'TEST' | null>(
    null
  );

  // MediaPipe anchors for Uploaded Photo mode
  const [faceAnchors, setFaceAnchors] = useState<FaceJewelryAnchors | null>(
    null
  );
  const [handAnchors, setHandAnchors] = useState<HandJewelryAnchors | null>(
    null
  );
  const faceAnchorsRef = useRef<FaceJewelryAnchors | null>(null);
  const handAnchorsRef = useRef<HandJewelryAnchors | null>(null);
  const activeSlotRef = useRef<WearSlot>(activeSlot);
  activeSlotRef.current = activeSlot;
  const lastTrackedLandmarksRef = useRef<{
    face?: { landmarks: NormalizedLandmark[]; mediaW: number; mediaH: number; mirrored: boolean };
    hand?: {
      landmarks: NormalizedLandmark[];
      mediaW: number;
      mediaH: number;
      mirrored: boolean;
      wristSilhouette?: WristSilhouetteProfile | null;
    };
  }>({});
  const wristStabilizerRef = useRef<WristTemporalStabilizer>(
    new WristTemporalStabilizer()
  );
  const [studioWristSilhouette, setStudioWristSilhouette] =
    useState<WristSilhouetteProfile | null>(null);
  const [braceletCal, setBraceletCal] = useState<BraceletCalibrationConfig>(() =>
    getBraceletCalibration()
  );
  const [ambientLighting, setAmbientLighting] = useState<AmbientLightingState>(
    DEFAULT_AMBIENT_LIGHTING
  );
  const ambientCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const studioBgImgRef = useRef<HTMLImageElement | null>(null);
  const photoBgImgRef = useRef<HTMLImageElement | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 390, height: 700 });
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraFileInputRef = useRef<HTMLInputElement | null>(null);
  const initializedDefaultWornRef = useRef(false);
  const lastAppliedSelectedIdRef = useRef<string | null>(null);

  // Auto-normalized 2D fallback bracelet sprites (runs ONLY when WebGL 3D is unavailable or a product triggers 2D fallback — never double-warps 3D pipeline)
  const [normalizedBracelets, setNormalizedBracelets] = useState<
    Record<string, NormalizedBraceletSprite | null>
  >({});
  const normalizedBraceletsRef = useRef(normalizedBracelets);
  normalizedBraceletsRef.current = normalizedBracelets;
  const [bracelet2DFallbackActive, setBracelet2DFallbackActive] =
    useState(false);

  const wornBracelet = wornSlots.BRACELETS;

  // Reset per-product 2D fallback flag whenever user selects a different bracelet
  useEffect(() => {
    setBracelet2DFallbackActive(false);
  }, [wornBracelet?.id, wornBracelet?.tryonSpriteUrl]);

  useEffect(() => {
    const needs2DFallback =
      !isBracelet3DWebGLAvailable() || bracelet2DFallbackActive;
    if (!needs2DFallback) return;

    const targets: CatalogProduct[] = [];
    if (wornBracelet) targets.push(wornBracelet);
    if (
      activeCatalogProduct &&
      getProductWearSlot(activeCatalogProduct) === 'BRACELETS' &&
      activeCatalogProduct.id !== wornBracelet?.id
    ) {
      targets.push(activeCatalogProduct);
    }
    if (targets.length === 0) return;

    let cancelled = false;
    for (const prod of targets) {
      const rawUrl =
        prod.tryonSpriteUrl || prod.arContract?.layers?.primary || '';
      if (!rawUrl) continue;
      const savedAngle = Math.round(prod.baseAngleDeg || 0);
      const cacheKey = `${prod.id}|${rawUrl}|${savedAngle}`;
      if (
        Object.prototype.hasOwnProperty.call(
          normalizedBraceletsRef.current,
          cacheKey
        )
      ) {
        continue;
      }
      void normalizeBraceletSpriteFromUrl(rawUrl, savedAngle).then((res) => {
        if (cancelled) return;
        setNormalizedBracelets((prev) =>
          Object.prototype.hasOwnProperty.call(prev, cacheKey)
            ? prev
            : { ...prev, [cacheKey]: res }
        );
      });
    }
    return () => {
      cancelled = true;
    };
  }, [wornBracelet, activeCatalogProduct, bracelet2DFallbackActive]);

  const getResolvedBraceletVisual = useCallback(
    (product: CatalogProduct, rawSpriteUrl: string) => {
      const savedAngle = Math.round(product.baseAngleDeg || 0);
      const cacheKey = `${product.id}|${rawSpriteUrl}|${savedAngle}`;
      const hasEntry = Object.prototype.hasOwnProperty.call(
        normalizedBracelets,
        cacheKey
      );
      const norm = hasEntry ? normalizedBracelets[cacheKey] : undefined;
      if (norm?.blobUrl) {
        return {
          spriteUrl: norm.blobUrl,
          anchorX: 0.5,
          anchorY: 0.5,
          effectiveBaseAngleDeg: 0,
          isPending: false,
        };
      }
      return {
        spriteUrl: rawSpriteUrl,
        anchorX:
          product.anchorX ?? product.arContract?.anchors?.attachPoint?.x ?? 0.5,
        anchorY:
          product.anchorY ?? product.arContract?.anchors?.attachPoint?.y ?? 0.5,
        effectiveBaseAngleDeg: savedAngle,
        isPending: !hasEntry && Boolean(rawSpriteUrl),
      };
    },
    [normalizedBracelets]
  );

  // Auto-normalized earring sprites (extractSingleEarring on-the-fly + in-memory cache so even legacy pair PNGs show 1 earring)
  const [normalizedEarrings, setNormalizedEarrings] = useState<
    Record<string, NormalizedEarringSprite | null>
  >({});
  const normalizedEarringsRef = useRef(normalizedEarrings);
  normalizedEarringsRef.current = normalizedEarrings;
  const isStudioMountedRef = useRef(true);

  useEffect(() => {
    isStudioMountedRef.current = true;
    return () => {
      isStudioMountedRef.current = false;
    };
  }, []);

  const [studioEar, setStudioEar] = useState<'L' | 'R'>('L');
  const wornPlan = wornSlots.EARRINGS && earPlan(wornSlots.EARRINGS);
  const wornEarring = wornSlots.EARRINGS;
  useEffect(() => {
    const targets: CatalogProduct[] = [];
    if (wornEarring) targets.push(wornEarring);
    if (
      activeCatalogProduct &&
      getProductWearSlot(activeCatalogProduct) === 'EARRINGS' &&
      activeCatalogProduct.id !== wornEarring?.id
    ) {
      targets.push(activeCatalogProduct);
    }
    if (targets.length === 0) return;

    for (const prod of targets) {
      if (earPlan(prod)) continue;
      const rawUrl =
        prod.tryonSpriteUrl || prod.arContract?.layers?.primary || '';
      if (!rawUrl) continue;
      if (
        Object.prototype.hasOwnProperty.call(
          normalizedEarringsRef.current,
          rawUrl
        )
      ) {
        continue;
      }
      void normalizeEarringSpriteFromUrl(rawUrl).then((res) => {
        if (!isStudioMountedRef.current) return;
        setNormalizedEarrings((prev) =>
          Object.prototype.hasOwnProperty.call(prev, rawUrl)
            ? prev
            : { ...prev, [rawUrl]: res }
        );
      });
    }
  }, [wornEarring, activeCatalogProduct]);

  const getResolvedEarringVisual = useCallback(
    (
      product: CatalogProduct,
      rawSpriteUrl: string,
      side: 'L' | 'R' = 'L'
    ) => {
      const prepared = earVisual(product, side);
      if (prepared) return prepared;
      const hasEntry = Object.prototype.hasOwnProperty.call(
        normalizedEarrings,
        rawSpriteUrl
      );
      const norm = hasEntry ? normalizedEarrings[rawSpriteUrl] : undefined;
      if (norm) {
        const sideInfo = side === 'L' ? norm.left : norm.right;
        const hasValidCustomSingleAnchor =
          !norm.isPair &&
          typeof product.anchorX === 'number' &&
          typeof product.anchorY === 'number' &&
          product.anchorX >= 0.25 &&
          product.anchorX <= 0.75 &&
          product.anchorY >= 0.04 &&
          product.anchorY <= 0.5 &&
          (Math.abs(product.anchorX - 0.5) > 0.02 ||
            Math.abs(product.anchorY - 0.15) > 0.02);
        const resolvedAnchorX = hasValidCustomSingleAnchor
          ? product.anchorX!
          : sideInfo.anchorX;
        const resolvedAnchorY = hasValidCustomSingleAnchor
          ? product.anchorY!
          : sideInfo.anchorY;
        const isStud =
          sideInfo.aspect < 1.22 ||
          (product.heightMm > 0 && product.heightMm <= 13);
        return {
          spriteUrl: sideInfo.blobUrl,
          anchorX: resolvedAnchorX,
          anchorY: resolvedAnchorY,
          spriteAspect: sideInfo.aspect,
          mirrorX: side === 'R' && norm.mirrorRight,
          isStud,
          isPending: false,
        };
      }
      const fallbackAspect =
        product.widthMm > 0 && product.heightMm > 0
          ? Math.max(0.4, Math.min(7, product.heightMm / product.widthMm))
          : 1.85;
      return {
        spriteUrl: rawSpriteUrl,
        anchorX:
          product.anchorX ?? product.arContract?.anchors?.attachPoint?.x ?? 0.5,
        anchorY:
          product.anchorY ?? product.arContract?.anchors?.attachPoint?.y ?? 0.14,
        spriteAspect: fallbackAspect,
        mirrorX: side === 'R',
        isStud:
          fallbackAspect < 1.25 ||
          (product.heightMm > 0 && product.heightMm <= 13),
        isPending: !hasEntry && Boolean(rawSpriteUrl),
      };
    },
    [normalizedEarrings]
  );

  // Auto-normalized ring sprites (softly removes protruding 3/4 rear back-shank arch on the fly)
  const [normalizedRings, setNormalizedRings] = useState<
    Record<string, NormalizedRingSprite | null>
  >({});
  const normalizedRingsRef = useRef(normalizedRings);
  normalizedRingsRef.current = normalizedRings;

  const wornRing = wornSlots.RINGS;
  useEffect(() => {
    const targets: CatalogProduct[] = [];
    if (wornRing) targets.push(wornRing);
    if (
      activeCatalogProduct &&
      getProductWearSlot(activeCatalogProduct) === 'RINGS' &&
      activeCatalogProduct.id !== wornRing?.id
    ) {
      targets.push(activeCatalogProduct);
    }
    if (targets.length === 0) return;

    for (const prod of targets) {
      const rawUrl =
        prod.tryonSpriteUrl || prod.arContract?.layers?.primary || '';
      if (!rawUrl) continue;
      if (
        Object.prototype.hasOwnProperty.call(normalizedRingsRef.current, rawUrl)
      ) {
        continue;
      }
      void normalizeRingSpriteFromUrl(rawUrl).then((res) => {
        if (!isStudioMountedRef.current) return;
        setNormalizedRings((prev) =>
          Object.prototype.hasOwnProperty.call(prev, rawUrl)
            ? prev
            : { ...prev, [rawUrl]: res }
        );
      });
    }
  }, [wornRing, activeCatalogProduct]);

  const getResolvedRingVisual = useCallback(
    (product: CatalogProduct, rawSpriteUrl: string) => {
      const hasEntry = Object.prototype.hasOwnProperty.call(
        normalizedRings,
        rawSpriteUrl
      );
      const norm = hasEntry ? normalizedRings[rawSpriteUrl] : undefined;
      if (norm?.blobUrl) {
        return {
          spriteUrl: norm.blobUrl,
          anchorX: norm.anchorX,
          anchorY: norm.anchorY,
          spriteAspect: norm.aspect,
          isPending: false,
        };
      }
      const fallbackAspect =
        product.widthMm > 0 && product.heightMm > 0
          ? Math.max(0.35, Math.min(2.2, product.heightMm / product.widthMm))
          : 0.72;
      return {
        spriteUrl: rawSpriteUrl,
        // Строго по горизонтальному центру шинки (0.5), чтобы выступ металла слева и справа от пальца был симметричным
        anchorX: 0.5,
        anchorY:
          product.anchorY ?? product.arContract?.anchors?.attachPoint?.y ?? 0.5,
        spriteAspect: fallbackAspect,
        isPending: !hasEntry && Boolean(rawSpriteUrl),
      };
    },
    [normalizedRings]
  );

  // Auto-redraped chain sprites per (url, targetAspect) so 35..80 cm lengths deepen realistically
  // down the chest while keeping top ends locked to the sides of the neck and preserving link thickness.
  const [normalizedChains, setNormalizedChains] = useState<
    Record<string, NormalizedChainLengthSprite | null>
  >({});
  const normalizedChainsRef = useRef(normalizedChains);
  normalizedChainsRef.current = normalizedChains;

  const wornChain = wornSlots.CHAINS;
  const wornChainLengthCm = wornChain ? getResolvedChainLengthCm(wornChain) : 45;
  const activeChainLengthCm =
    activeCatalogProduct && getProductWearSlot(activeCatalogProduct) === 'CHAINS'
      ? getResolvedChainLengthCm(activeCatalogProduct)
      : 45;

  const activeChainNeckYaw = useMemo(() => {
    if (sourceMode === 'PHOTO') {
      return Math.max(
        -0.28,
        Math.min(
          0.28,
          faceAnchors?.neck.neckYaw ?? (faceAnchors?.yawRatio ?? 0) * 0.36
        )
      );
    }
    if (studioPreset === 'DECOLLETE') return -0.22;
    if (studioPreset === 'PORTRAIT') return -0.12;
    return 0;
  }, [sourceMode, studioPreset, faceAnchors]);

  useEffect(() => {
    const targets: Array<{ prod: CatalogProduct; lengthCm: number }> = [];
    if (wornChain) targets.push({ prod: wornChain, lengthCm: wornChainLengthCm });
    if (
      activeCatalogProduct &&
      getProductWearSlot(activeCatalogProduct) === 'CHAINS' &&
      activeCatalogProduct.id !== wornChain?.id
    ) {
      targets.push({ prod: activeCatalogProduct, lengthCm: activeChainLengthCm });
    }
    if (targets.length === 0) return;

    const stageW = stageSize.width || 390;
    const stageH = stageSize.height || 700;

    for (const { prod, lengthCm } of targets) {
      const rawUrl =
        prod.tryonSpriteUrl || prod.arContract?.layers?.primary || '';
      if (!rawUrl) continue;
      const defaultTr = defaultTransformForSlot(
        'CHAINS',
        studioPreset,
        prod.arContract?.fitOffset,
        sourceMode
      );
      const previewPlacements = computeJewelryPlacements({
        slot: 'CHAINS',
        sourceMode,
        studioPreset,
        useBraceletWristModel: false,
        stageW,
        stageH,
        ringFinger: 'ring',
        transform: defaultTr,
        defaultSlotScale: defaultTr.scale,
        product: {
          source: prod.source,
          widthMm: prod.widthMm,
          heightMm: prod.heightMm,
          baseAngleDeg: prod.baseAngleDeg,
          defaultScale: prod.defaultScale,
          chainLengthCm: lengthCm,
        },
        anchors: {
          face: faceAnchors,
        },
      });
      const inst = previewPlacements[0];
      const targetAspect =
        inst?.chainTargetAspect ??
        computeChainLengthGeometry({
          lengthCm,
          neckWidthPx: 140,
          productScale: prod.defaultScale,
        }).targetAspect;
      const clampedYaw = Math.max(
        -0.34,
        Math.min(0.34, inst?.chainNeckYaw ?? activeChainNeckYaw)
      );
      const clampedApex = Math.max(
        -0.35,
        Math.min(0.35, inst?.chainApexOffsetX ?? 0)
      );
      const cacheKey = `${rawUrl}|${Math.round(targetAspect * 100)}|${Math.round(clampedYaw * 100)}|${Math.round(clampedApex * 100)}`;
      if (
        Object.prototype.hasOwnProperty.call(
          normalizedChainsRef.current,
          cacheKey
        )
      ) {
        continue;
      }
      void redrapeChainSpriteFromUrl(
        rawUrl,
        targetAspect,
        lengthCm,
        clampedYaw,
        clampedApex
      ).then((res) => {
        if (!isStudioMountedRef.current) return;
        setNormalizedChains((prev) =>
          Object.prototype.hasOwnProperty.call(prev, cacheKey)
            ? prev
            : { ...prev, [cacheKey]: res }
        );
      });
    }
  }, [
    wornChain,
    wornChainLengthCm,
    activeCatalogProduct,
    activeChainLengthCm,
    activeChainNeckYaw,
    sourceMode,
    studioPreset,
    faceAnchors,
    stageSize.width,
    stageSize.height,
  ]);

  const getResolvedChainVisual = useCallback(
    (
      product: CatalogProduct,
      rawSpriteUrl: string,
      targetAspect: number,
      lengthCm: number,
      neckYaw = 0,
      apexOffsetX = 0
    ) => {
      const clampedYaw = Math.max(-0.34, Math.min(0.34, Number.isFinite(neckYaw) ? neckYaw : 0));
      const clampedApex = Math.max(
        -0.35,
        Math.min(0.35, Number.isFinite(apexOffsetX) ? apexOffsetX : 0)
      );
      const cacheKey = `${rawSpriteUrl}|${Math.round(targetAspect * 100)}|${Math.round(clampedYaw * 100)}|${Math.round(clampedApex * 100)}`;
      const hasEntry = Object.prototype.hasOwnProperty.call(
        normalizedChains,
        cacheKey
      );
      const norm = hasEntry ? normalizedChains[cacheKey] : undefined;
      if (norm?.blobUrl) {
        return {
          spriteUrl: norm.blobUrl,
          anchorX: product.anchorX ?? norm.anchorX ?? 0.5,
          anchorY: norm.anchorY,
          spriteAspect: norm.aspect,
          lengthCm: norm.lengthCm,
          isRedraped: true,
          isPending: false,
        };
      }
      return {
        spriteUrl: rawSpriteUrl,
        anchorX:
          product.anchorX ?? product.arContract?.anchors?.attachPoint?.x ?? 0.5,
        anchorY: Number(
          Math.max(0.014, Math.min(0.055, 0.028 / Math.max(0.5, targetAspect))).toFixed(3)
        ),
        spriteAspect: targetAspect,
        lengthCm,
        isRedraped: false,
        isPending: false,
      };
    },
    [normalizedChains]
  );

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const syncSize = () => {
      const w = el.clientWidth || 390;
      const h = el.clientHeight || 700;
      setStageSize((prev) =>
        prev.width === w && prev.height === h ? prev : { width: w, height: h }
      );
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const dragStateRef = useRef<{
    target: WearSlot | 'TEST';
    mode: 'position' | 'fitOffset';
    clientX: number;
    clientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const getTransformKey = useCallback(
    (
      slot: WearSlot,
      preset: StudioPreset = studioPreset,
      productId?: string | null
    ) => {
      const scope = sourceMode === 'STUDIO' ? preset : sourceMode;
      return `${scope}:${slot}:${productId || 'default'}`;
    },
    [sourceMode, studioPreset]
  );

  const getSlotTransform = useCallback(
    (
      slot: WearSlot,
      product?: CatalogProduct | null,
      preset: StudioPreset = studioPreset
    ): SlotTransform => {
      const key = getTransformKey(slot, preset, product?.id);
      const existing = slotTransforms[key];
      if (existing) return existing;
      return defaultTransformForSlot(
        slot,
        preset,
        product?.arContract?.fitOffset,
        sourceMode
      );
    },
    [getTransformKey, slotTransforms, studioPreset, sourceMode]
  );

  // Сбрасываем любые сохранённые ручные сдвиги, повороты и зависшие коэффициенты масштаба для колец
  // при смене пальца или выборе другого кольца — гарантирует чистую посадку строго по оси фаланги.
  const clearRingManualTransforms = useCallback(() => {
    setSlotTransforms((prev) => {
      let changed = false;
      const next: Record<string, SlotTransform> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (k.includes(':RINGS:') || k.startsWith('RINGS__')) {
          changed = true;
          continue;
        }
        next[k] = v;
      }
      return changed ? next : prev;
    });
  }, []);

  // Helper: при смене зоны тела (верх <-> кисть) или переключении между Кольцами и Браслетами
  // очищаем несовместимые старые слоты (особенно стартовые дефолтные серьги), сохраняя другие зоны
  // только если пользователь осознанно добавил их в комплект.
  const applyWornSlotCleanly = useCallback(
    (
      prev: Partial<Record<WearSlot, CatalogProduct>>,
      nextSlot: WearSlot,
      nextProd: CatalogProduct,
      options?: { preserveIntentionalCrossZone?: boolean }
    ): Partial<Record<WearSlot, CatalogProduct>> => {
      const preserveCross = Boolean(options?.preserveIntentionalCrossZone);
      const intentional = intentionalSetSlotsRef.current;

      if (isUpperBodySlot(nextSlot)) {
        const next: Partial<Record<WearSlot, CatalogProduct>> = {};
        for (const s of UPPER_BODY_SLOTS) {
          if (prev[s]) next[s] = prev[s];
        }
        if (preserveCross) {
          for (const s of HAND_SLOTS) {
            if (prev[s] && intentional.has(s)) next[s] = prev[s];
          }
        }
        next[nextSlot] = nextProd;
        return next;
      }

      // Для колец и браслетов сохраняем оба слота кисти вместе (кольца + браслет на одной модели руки)
      // (и осознанно собранные в комплект слоты, но никогда — стартовые «Сережки» по умолчанию)
      const next: Partial<Record<WearSlot, CatalogProduct>> = {};
      for (const s of HAND_SLOTS) {
        if (prev[s]) next[s] = prev[s];
      }
      if (preserveCross) {
        for (const s of UPPER_BODY_SLOTS) {
          if (prev[s] && intentional.has(s)) next[s] = prev[s];
        }
      }
      next[nextSlot] = nextProd;
      return next;
    },
    []
  );

  // Auto-wear the initial default item once when catalog loads on startup (never overwrites user selection)
  useEffect(() => {
    if (initializedDefaultWornRef.current) return;
    if (!activeCatalogProduct) return;
    initializedDefaultWornRef.current = true;
    const slot = getProductWearSlot(activeCatalogProduct);
    setWornSlots((prev) =>
      Object.keys(prev).length > 0
        ? prev
        : applyWornSlotCleanly(prev, slot, activeCatalogProduct)
    );
  }, [activeCatalogProduct, applyWornSlotCleanly]);

  // When a product is explicitly selected (from Catalog, Details, or Carousel), put it into its slot
  // while keeping compatible same-zone slots intact and clearing incompatible stale slots!
  useEffect(() => {
    if (!selectedProduct) return;
    if (lastAppliedSelectedIdRef.current === selectedProduct.id) return;
    lastAppliedSelectedIdRef.current = selectedProduct.id;

    const slot = getProductWearSlot(selectedProduct);
    if (slot === 'RINGS') {
      clearRingManualTransforms();
    }
    setWornSlots((prev) =>
      applyWornSlotCleanly(prev, slot, selectedProduct, {
        preserveIntentionalCrossZone: true,
      })
    );
    setSlotFilter(slot);

    // Keep user on PORTRAIT or DECOLLETE when layering upper-body pieces (earrings, chain, pendant, brooch),
    // only switch preset if moving between upper-body and hand!
    setStudioPreset((prevPreset) => {
      if (isUpperBodySlot(slot)) {
        return prevPreset === 'HAND' ? defaultPresetForSlot(slot) : prevPreset;
      }
      return 'HAND';
    });
  }, [selectedProduct, applyWornSlotCleanly, clearRingManualTransforms]);

  // Update test-pack transform & preset when test item changes
  useEffect(() => {
    if (!testPackMode) return;
    const preset = defaultPresetForSlot(selectedTestItem.category);
    setStudioPreset(preset);
    setTestTransform(defaultTransformForSlot(selectedTestItem.category, preset));
  }, [testPackMode, selectedTestItem]);

  // Preload studio model photos once on mount so switching Portrait / Decollete / Hand is instant
  useEffect(() => {
    const urls = [
      STUDIO_MODEL_IMAGES.PORTRAIT,
      STUDIO_MODEL_IMAGES.DECOLLETE,
      STUDIO_MODEL_IMAGES.HAND,
    ];
    urls.forEach((src) => {
      if (!src) return;
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    });
  }, []);

  // Warm the shared sprite blob cache during idle time for the next 3 carousel products
  useEffect(() => {
    const upcomingUrls = carouselProducts
      .slice(0, 4)
      .map((p) => p.tryonSpriteUrl || p.arContract?.layers?.primary || '')
      .filter(Boolean);
    if (upcomingUrls.length === 0) return;

    let cancelled = false;
    const warm = () => {
      if (cancelled) return;
      upcomingUrls.forEach((url) => {
        void fetchSpriteBlobCached(url);
      });
    };

    const idleWindow = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof idleWindow.requestIdleCallback === 'function') {
      const idleId = idleWindow.requestIdleCallback(warm, { timeout: 1200 });
      return () => {
        cancelled = true;
        idleWindow.cancelIdleCallback?.(idleId);
      };
    }
    const timer = window.setTimeout(warm, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [carouselProducts]);

  useEffect(() => {
    return subscribeBraceletCalibration((nextCal) => {
      setBraceletCal(nextCal);
    });
  }, []);

  const refreshStudioWristSilhouette = useCallback(
    (imgEl: HTMLImageElement | null, stageW: number, stageH: number) => {
      if (!imgEl || !imgEl.complete || imgEl.naturalWidth < 16 || stageW < 32 || stageH < 32) {
        return;
      }
      const metrics = computeStudioHandMetrics(stageW, stageH);
      const profile = extractWristSilhouetteFromImage({
        image: imgEl,
        stageW,
        stageH,
        objectPosX: STUDIO_HAND_OBJECT_POS_X,
        objectPosY: STUDIO_HAND_OBJECT_POS_Y,
        mirrored: false,
        wristXPct: metrics.wristXPct,
        wristYPct: metrics.wristYPct,
        wristAngleDeg: metrics.wristAngleDeg,
        estimatedWristWidthPx: metrics.wristWidthPx,
      });
      if (profile) {
        setStudioWristSilhouette(profile);
      }
    },
    []
  );

  useEffect(() => {
    if (sourceMode !== 'STUDIO' || studioPreset !== 'HAND') return;
    const imgEl = studioBgImgRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
      refreshStudioWristSilhouette(imgEl, stageSize.width, stageSize.height);
    }
  }, [sourceMode, studioPreset, stageSize.width, stageSize.height, refreshStudioWristSilhouette]);

  const clearTrackedAnchors = useCallback(() => {
    faceAnchorsRef.current = null;
    handAnchorsRef.current = null;
    lastTrackedLandmarksRef.current = {};
    wristStabilizerRef.current.reset();
    setFaceAnchors(null);
    setHandAnchors(null);
  }, []);

  const sampleAmbientFromSource = useCallback(
    (
      source: HTMLImageElement | null,
      anchorXPct = 50,
      anchorYPct = 42,
      mirrored = false
    ) => {
      if (!source) return;
      try {
        const srcW = source.naturalWidth;
        const srcH = source.naturalHeight;
        if (srcW < 8 || srcH < 8) return;

        let sampleCanvas = ambientCanvasRef.current;
        if (!sampleCanvas) {
          sampleCanvas = document.createElement('canvas');
          sampleCanvas.width = 12;
          sampleCanvas.height = 12;
          ambientCanvasRef.current = sampleCanvas;
        }
        const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        const normX = Math.max(0.08, Math.min(0.92, anchorXPct / 100));
        const srcNormX = mirrored ? 1 - normX : normX;
        const normY = Math.max(0.08, Math.min(0.92, anchorYPct / 100));
        const cropW = Math.max(8, Math.round(srcW * 0.14));
        const cropH = Math.max(8, Math.round(srcH * 0.14));
        const sx = Math.max(
          0,
          Math.min(srcW - cropW, Math.round(srcNormX * srcW - cropW / 2))
        );
        const sy = Math.max(
          0,
          Math.min(srcH - cropH, Math.round(normY * srcH - cropH / 2))
        );

        ctx.drawImage(source, sx, sy, cropW, cropH, 0, 0, 12, 12);
        const { data } = ctx.getImageData(0, 0, 12, 12);
        let lumaSum = 0;
        let warmthSum = 0;
        let leftLumaSum = 0;
        let rightLumaSum = 0;
        const pixelCount = data.length / 4;
        for (let py = 0; py < 12; py++) {
          for (let px = 0; px < 12; px++) {
            const idx = (py * 12 + px) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
            lumaSum += lum;
            warmthSum += (r - b) / 255;
            const screenX = mirrored ? 11 - px : px;
            if (screenX < 6) leftLumaSum += lum;
            else rightLumaSum += lum;
          }
        }
        const halfPixels = pixelCount / 2;
        const rawLuma = Math.max(0.15, Math.min(0.9, lumaSum / pixelCount));
        const rawWarmth = Math.max(-0.25, Math.min(0.25, warmthSum / pixelCount));
        const rawLightBiasX = Math.max(
          -1,
          Math.min(1, ((leftLumaSum - rightLumaSum) / halfPixels) * 3.4)
        );
        setAmbientLighting((prev) => ({
          luma: Number((prev.luma + 0.35 * (rawLuma - prev.luma)).toFixed(3)),
          warmth: Number((prev.warmth + 0.35 * (rawWarmth - prev.warmth)).toFixed(3)),
          lightBiasX: Number(
            (prev.lightBiasX + 0.35 * (rawLightBiasX - prev.lightBiasX)).toFixed(3)
          ),
        }));
      } catch {
        // External cross-origin images without CORS gracefully retain studio defaults
      }
    },
    []
  );

  const photoTrackingKind: 'HAND' | 'FACE' =
    photoGuideTab === 'HAND' ? 'HAND' : 'FACE';

  // MediaPipe single-image detection when user uploads a PHOTO
  // Loads ONLY the single required model (Hand OR Face) on a 640px canvas to avoid mobile OOM crashes
  useEffect(() => {
    if (sourceMode !== 'PHOTO' || !uploadedPhoto) return;
    let cancelled = false;

    const analyzePhoto = async () => {
      const detCanvas = document.createElement('canvas');
      let paddedCanvas: HTMLCanvasElement | null = null;
      try {
        clearTrackedAnchors();
        setPhotoTrackingStatus('analyzing');

        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('Photo load failed'));
          img.src = uploadedPhoto;
        });
        if (cancelled) return;

        const stage = stageRef.current;
        const stageW = stage?.clientWidth || 390;
        const stageH = stage?.clientHeight || 700;
        const mediaW = img.naturalWidth || stageW;
        const mediaH = img.naturalHeight || stageH;

        // Compact 640px detection canvas keeps mobile WebView RAM tiny
        const maxDetDim = 640;
        const detScale = Math.min(1, maxDetDim / Math.max(mediaW, mediaH));
        const detW = Math.max(1, Math.round(mediaW * detScale));
        const detH = Math.max(1, Math.round(mediaH * detScale));
        detCanvas.width = detW;
        detCanvas.height = detH;
        const detCtx = detCanvas.getContext('2d');
        detCtx?.drawImage(img, 0, 0, detW, detH);

        let detectedAny = false;

        if (photoTrackingKind === 'HAND') {
          const handLm = await getSharedHandLandmarker();
          if (cancelled) return;
          let detectedHandLm = handLm.detect(detCanvas).landmarks?.[0] ?? null;

          // Close-up hands whose fingers touch the photo edge benefit from outer padding
          if (!detectedHandLm || detectedHandLm.length < 21) {
            const padFrac = 0.2;
            const padX = Math.round(detW * padFrac);
            const padY = Math.round(detH * padFrac);
            paddedCanvas = document.createElement('canvas');
            paddedCanvas.width = detW + padX * 2;
            paddedCanvas.height = detH + padY * 2;
            const pCtx = paddedCanvas.getContext('2d');
            if (pCtx) {
              pCtx.fillStyle = '#18161a';
              pCtx.fillRect(0, 0, paddedCanvas.width, paddedCanvas.height);
              pCtx.drawImage(detCanvas, padX, padY);
              const paddedRes = handLm.detect(paddedCanvas).landmarks?.[0];
              if (paddedRes && paddedRes.length >= 21) {
                const invScaleX = paddedCanvas.width / detW;
                const invScaleY = paddedCanvas.height / detH;
                const offX = padX / paddedCanvas.width;
                const offY = padY / paddedCanvas.height;
                detectedHandLm = paddedRes.map((pt) => ({
                  ...pt,
                  x: (pt.x - offX) * invScaleX,
                  y: (pt.y - offY) * invScaleY,
                }));
              }
            }
          }

          if (!cancelled && detectedHandLm && detectedHandLm.length >= 21) {
            const seedHand = computeHandJewelryAnchors({
              landmarks: detectedHandLm,
              mediaW,
              mediaH,
              stageW,
              stageH,
              mirrored: false,
              ringFinger: ringFingerRef.current,
              alpha: 1,
            });
            if (seedHand) {
              const photoWristSilhouette = extractWristSilhouetteFromImage({
                image: img,
                stageW,
                stageH,
                objectPosX: 0.5,
                objectPosY: 0.5,
                mirrored: false,
                wristXPct: seedHand.bracelet.xPct,
                wristYPct: seedHand.bracelet.yPct,
                wristAngleDeg: seedHand.bracelet.rollDeg,
                estimatedWristWidthPx: seedHand.bracelet.wristWidthPx,
              });
              const fusedHand =
                computeHandJewelryAnchors({
                  landmarks: detectedHandLm,
                  mediaW,
                  mediaH,
                  stageW,
                  stageH,
                  mirrored: false,
                  ringFinger: ringFingerRef.current,
                  alpha: 1,
                  wristSilhouette: photoWristSilhouette,
                }) ?? seedHand;

              const stabilized = wristStabilizerRef.current.update(
                {
                  xPct: fusedHand.bracelet.xPct,
                  yPct: fusedHand.bracelet.yPct,
                  rollDeg: fusedHand.bracelet.rollDeg,
                  yawDeg: fusedHand.bracelet.wristYawDeg ?? 0,
                  pitchDeg: fusedHand.bracelet.wristPitchDeg ?? 0,
                  wristWidthPx: fusedHand.bracelet.wristWidthPx,
                  perspectiveScaleX: fusedHand.bracelet.perspectiveScaleX,
                  confidence: fusedHand.bracelet.landmarkConfidence ?? 0.9,
                },
                true
              );

              const computedHand: HandJewelryAnchors = {
                ...fusedHand,
                bracelet: {
                  ...fusedHand.bracelet,
                  xPct: stabilized.xPct,
                  yPct: stabilized.yPct,
                  rollDeg: stabilized.rollDeg,
                  wristYawDeg: stabilized.yawDeg,
                  wristPitchDeg: stabilized.pitchDeg,
                  wristWidthPx: stabilized.wristWidthPx,
                  perspectiveScaleX: stabilized.perspectiveScaleX,
                },
              };

              lastTrackedLandmarksRef.current.hand = {
                landmarks: detectedHandLm,
                mediaW,
                mediaH,
                mirrored: false,
                wristSilhouette: photoWristSilhouette,
              };
              handAnchorsRef.current = computedHand;
              setHandAnchors(computedHand);
              sampleAmbientFromSource(
                img,
                computedHand.bracelet.xPct,
                computedHand.bracelet.yPct,
                false
              );
              detectedAny = true;
            }
          }
        } else {
          const faceLm = await getSharedFaceLandmarker();
          if (cancelled) return;
          const faceRes = faceLm.detect(detCanvas);
          if (!cancelled && faceRes.faceLandmarks?.[0]?.length) {
            const computedFace = computeFaceJewelryAnchors({
              landmarks: faceRes.faceLandmarks[0],
              mediaW,
              mediaH,
              stageW,
              stageH,
              mirrored: false,
              alpha: 1,
            });
            if (computedFace) {
              lastTrackedLandmarksRef.current.face = {
                landmarks: faceRes.faceLandmarks[0],
                mediaW,
                mediaH,
                mirrored: false,
              };
              faceAnchorsRef.current = computedFace;
              setFaceAnchors(computedFace);
              // Для серёг замеряем освещение прямо у видимой мочки уха, для колье — в зоне шеи
              const photoAmbientTarget =
                activeSlotRef.current === 'EARRINGS'
                  ? computedFace.leftEar.visible
                    ? computedFace.leftEar
                    : computedFace.rightEar.visible
                      ? computedFace.rightEar
                      : computedFace.neck
                  : computedFace.neck;
              sampleAmbientFromSource(
                img,
                photoAmbientTarget.xPct,
                photoAmbientTarget.yPct,
                false
              );
              detectedAny = true;
            }
          }
        }

        if (!cancelled) {
          setPhotoTrackingStatus(detectedAny ? 'ready' : 'manual');
        }
      } catch {
        if (!cancelled) setPhotoTrackingStatus('manual');
      } finally {
        detCanvas.width = 0;
        detCanvas.height = 0;
        if (paddedCanvas) {
          paddedCanvas.width = 0;
          paddedCanvas.height = 0;
        }
      }
    };

    void analyzePhoto();
    return () => {
      cancelled = true;
    };
  }, [
    sourceMode,
    uploadedPhoto,
    photoTrackingKind,
    clearTrackedAnchors,
    sampleAmbientFromSource,
  ]);

  useEffect(() => {
    return () => {
      if (uploadedPhotoObjectUrlRef.current) {
        URL.revokeObjectURL(uploadedPhotoObjectUrlRef.current);
        uploadedPhotoObjectUrlRef.current = null;
      }
    };
  }, []);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      // Resize huge 12-48MP mobile photos to max 1280px JPEG ObjectURL (~200KB instead of 60MB bitmap)
      const bitmap = await createImageBitmap(file);
      let nextUrl: string | null = null;
      try {
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
        const w = Math.max(1, Math.round(bitmap.width * scale));
        const h = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(bitmap, 0, 0, w, h);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.88)
        );
        canvas.width = 0;
        canvas.height = 0;
        nextUrl = URL.createObjectURL(blob || file);
      } finally {
        bitmap.close();
      }

      if (uploadedPhotoObjectUrlRef.current) {
        URL.revokeObjectURL(uploadedPhotoObjectUrlRef.current);
      }
      uploadedPhotoObjectUrlRef.current = nextUrl;
      setUploadedPhoto(nextUrl);
      setSourceMode('PHOTO');
      setPhotoExampleModalOpen(false);
      setShowPhotoSilhouette(false);
    } catch {
      const fallbackUrl = URL.createObjectURL(file);
      if (uploadedPhotoObjectUrlRef.current) {
        URL.revokeObjectURL(uploadedPhotoObjectUrlRef.current);
      }
      uploadedPhotoObjectUrlRef.current = fallbackUrl;
      setUploadedPhoto(fallbackUrl);
      setSourceMode('PHOTO');
      setPhotoExampleModalOpen(false);
      setShowPhotoSilhouette(false);
    }
  };

  const stopCameraStream = useCallback(() => {
    cameraSessionIdRef.current += 1;
    const stream = cameraStreamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore track stop error
        }
      });
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
    setCameraStreamReady(false);
  }, []);

  const closeCameraCapture = useCallback(() => {
    stopCameraStream();
    setCameraCaptureOpen(false);
    setCameraCaptureError(null);
  }, [stopCameraStream]);

  // Bind an already-acquired MediaStream as soon as the portal <video> mounts
  const attachCameraVideoRef = useCallback((videoEl: HTMLVideoElement | null) => {
    cameraVideoRef.current = videoEl;
    if (!videoEl) return;
    const activeStream = cameraStreamRef.current;
    if (activeStream && videoEl.srcObject !== activeStream) {
      videoEl.srcObject = activeStream;
      void videoEl.play().catch(() => {
        // autoplay may resolve on metadata load
      });
    }
  }, []);

  // Request getUserMedia strictly inside direct user click handlers (never in a mount/render useEffect)
  const requestCameraStream = useCallback(
    async (targetFacing: 'user' | 'environment') => {
      const sessionId = ++cameraSessionIdRef.current;
      setCameraStreamReady(false);
      setCameraCaptureError(null);
      setCameraFacing(targetFacing);
      setCameraResolvedFacing(targetFacing);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (sessionId === cameraSessionIdRef.current) {
          setCameraCaptureError(t(lang, 'photoCaptureDeniedError'));
        }
        return;
      }

      // Stop any existing stream before opening a new facingMode
      if (cameraStreamRef.current) {
        cameraStreamRef.current.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // ignore
          }
        });
        cameraStreamRef.current = null;
      }

      let stream: MediaStream | null = null;
      const attempts: MediaStreamConstraints[] = [
        {
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 1706 },
          },
          audio: false,
        },
        {
          video: { facingMode: { ideal: targetFacing } },
          audio: false,
        },
        {
          video: true,
          audio: false,
        },
      ];

      for (const constraints of attempts) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints);
          break;
        } catch (err) {
          const errName =
            err && typeof err === 'object' && 'name' in err
              ? String((err as { name?: unknown }).name || '')
              : '';
          // Stop immediately on permission denial or missing hardware; only fall back on constraint mismatch
          if (
            errName === 'NotAllowedError' ||
            errName === 'PermissionDeniedError' ||
            errName === 'SecurityError' ||
            errName === 'NotFoundError' ||
            errName === 'DevicesNotFoundError'
          ) {
            break;
          }
        }
      }

      if (!stream) {
        if (sessionId === cameraSessionIdRef.current) {
          setCameraCaptureError(t(lang, 'photoCaptureDeniedError'));
        }
        return;
      }

      if (sessionId !== cameraSessionIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      cameraStreamRef.current = stream;
      const trackFacing = stream.getVideoTracks()[0]?.getSettings?.().facingMode;
      const resolvedFacing: 'user' | 'environment' =
        trackFacing === 'environment'
          ? 'environment'
          : trackFacing === 'user'
            ? 'user'
            : targetFacing;
      setCameraResolvedFacing(resolvedFacing);

      const video = cameraVideoRef.current;
      if (video) {
        video.srcObject = stream;
        try {
          await video.play();
        } catch {
          // autoplay may resolve on metadata load
        }
      }
      if (sessionId === cameraSessionIdRef.current) {
        setCameraStreamReady(true);
      }
    },
    [lang]
  );

  useEffect(() => {
    requestCameraStreamRef.current = requestCameraStream;
  }, [requestCameraStream]);

  const openCameraCapture = useCallback(
    (facingOverride?: 'user' | 'environment') => {
      const targetFacing: 'user' | 'environment' =
        facingOverride ?? (photoGuideTab === 'HAND' ? 'environment' : 'user');
      cameraCapturingRef.current = false;
      setFitPanelOpen(false);
      setPhotoExampleModalOpen(false);
      setSourceMode('PHOTO');
      setShowCameraSilhouette(true);
      setCameraCaptureOpen(true);
      // Request camera directly inside the user's click gesture
      void requestCameraStream(targetFacing);
    },
    [photoGuideTab, requestCameraStream]
  );

  // Notify App shell when full-screen photo viewfinder opens/closes so bottom nav hides cleanly
  useEffect(() => {
    onCameraCaptureOpenChange?.(cameraCaptureOpen);
    return () => {
      onCameraCaptureOpenChange?.(false);
    };
  }, [cameraCaptureOpen, onCameraCaptureOpenChange]);

  // Stop camera automatically if user leaves PHOTO mode or unmounts
  useEffect(() => {
    if (sourceMode !== 'PHOTO' && cameraCaptureOpen) {
      closeCameraCapture();
    }
  }, [sourceMode, cameraCaptureOpen, closeCameraCapture]);

  // Release camera tracks immediately if viewfinder closes, app backgrounds, or component unmounts
  useEffect(() => {
    if (!cameraCaptureOpen) {
      stopCameraStream();
      return;
    }
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        closeCameraCapture();
      }
    };
    const handlePageHide = () => {
      stopCameraStream();
    };
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', handlePageHide);
      stopCameraStream();
    };
  }, [cameraCaptureOpen, closeCameraCapture, stopCameraStream]);

  // Capture clean static frame from viewfinder (NEVER includes SVG pose silhouette) and return to 2D PHOTO try-on
  const handleCameraShutterCapture = useCallback(async () => {
    if (cameraCapturingRef.current) return;
    const video = cameraVideoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    cameraCapturingRef.current = true;

    try {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.max(1, Math.round(video.videoWidth * scale));
      const h = Math.max(1, Math.round(video.videoHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      if (cameraResolvedFacing === 'user') {
        ctx.save();
        ctx.translate(w, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, w, h);
        ctx.restore();
      } else {
        ctx.drawImage(video, 0, 0, w, h);
      }

      // Immediately release live camera tracks once the static frame is drawn
      stopCameraStream();

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
      );
      canvas.width = 0;
      canvas.height = 0;
      if (!blob) return;

      const nextUrl = URL.createObjectURL(blob);
      if (uploadedPhotoObjectUrlRef.current) {
        URL.revokeObjectURL(uploadedPhotoObjectUrlRef.current);
      }
      uploadedPhotoObjectUrlRef.current = nextUrl;

      closeCameraCapture();
      setPhotoExampleModalOpen(false);
      setShowPhotoSilhouette(false);
      setUploadedPhoto(nextUrl);
      setSourceMode('PHOTO');
    } finally {
      cameraCapturingRef.current = false;
    }
  }, [cameraResolvedFacing, closeCameraCapture, stopCameraStream]);

  const isStudioHandMode = sourceMode === 'STUDIO' && studioPreset === 'HAND';
  const focusBraceletOnHand =
    isStudioHandMode &&
    (activeSlot === 'BRACELETS' ||
      (slotFilter === 'BRACELETS' && activeSlot !== 'RINGS'));
  const stageMinZoom = isStudioHandMode ? 0.62 : 1;

  // Determine which worn slots are rendered together on the current model view
  const activeViewSlots: WearSlot[] = useMemo(() => {
    if (sourceMode === 'STUDIO') {
      if (studioPreset === 'HAND') {
        return HAND_SLOTS;
      }
      return UPPER_BODY_SLOTS;
    }
    return isUpperBodySlot(activeSlot) ? UPPER_BODY_SLOTS : HAND_SLOTS;
  }, [sourceMode, studioPreset, activeSlot]);

  const visibleWornEntries = useMemo(() => {
    return activeViewSlots
      .map((slot) => {
        const product = wornSlots[slot];
        if (!product) return null;
        return { slot, product };
      })
      .filter(
        (entry): entry is { slot: WearSlot; product: CatalogProduct } =>
          entry !== null
      );
  }, [activeViewSlots, wornSlots]);

  const wornProductIds = useMemo(() => {
    const set = new Set<string>();
    Object.values(wornSlots).forEach((p) => {
      if (p) set.add(p.id);
    });
    return set;
  }, [wornSlots]);

  const isActiveProductWorn = Boolean(
    activeCatalogProduct &&
      wornSlots[getProductWearSlot(activeCatalogProduct)]?.id ===
        activeCatalogProduct.id
  );

  const handleToggleWearProduct = (product: CatalogProduct) => {
    const slot = getProductWearSlot(product);
    const willWear = wornSlots[slot]?.id !== product.id;
    setWornSlots((prev) => {
      if (prev[slot]?.id === product.id) {
        const next = { ...prev };
        delete next[slot];
        intentionalSetSlotsRef.current.delete(slot);
        return next;
      }
      const hadOtherSlots = Object.keys(prev).some((s) => s !== slot);
      if (hadOtherSlots) {
        for (const existingSlot of Object.keys(prev) as WearSlot[]) {
          intentionalSetSlotsRef.current.add(existingSlot);
        }
        intentionalSetSlotsRef.current.add(slot);
      }
      return applyWornSlotCleanly(prev, slot, product, {
        preserveIntentionalCrossZone: hadOtherSlots,
      });
    });
    if (willWear) {
      onRecordTriedProduct?.(product.id);
    }
  };

  const handleRemoveSlot = (slot: WearSlot) => {
    intentionalSetSlotsRef.current.delete(slot);
    if (wornSlots[slot]?.id === lastAppliedSelectedIdRef.current) {
      lastAppliedSelectedIdRef.current = null;
    }
    setWornSlots((prev) => {
      const next = { ...prev };
      delete next[slot];
      return next;
    });
  };

  const handleSelectProductFromCarousel = (prod: CatalogProduct) => {
    const slot = getProductWearSlot(prod);
    lastAppliedSelectedIdRef.current = prod.id;
    if (slot === 'RINGS') {
      clearRingManualTransforms();
    }
    onSelectProduct(prod);
    onRecordTriedProduct?.(prod.id);
    setWornSlots((prev) =>
      applyWornSlotCleanly(prev, slot, prod, {
        preserveIntentionalCrossZone: true,
      })
    );
    setStudioPreset((prevPreset) => {
      if (isUpperBodySlot(slot)) {
        return prevPreset === 'HAND' ? defaultPresetForSlot(slot) : prevPreset;
      }
      return 'HAND';
    });
  };

  const getDefaultStageView = useCallback((): {
    zoom: number;
    pan: { x: number; y: number };
  } => {
    if (!isStudioHandMode) {
      return { zoom: 1, pan: { x: 0, y: 0 } };
    }
    const w = stageRef.current?.clientWidth || stageSize.width || 390;
    const h = stageRef.current?.clientHeight || stageSize.height || 700;
    const handMetrics = computeStudioHandMetrics(w, h);
    const coverScale = Math.max(
      w / STUDIO_HAND_NATURAL_W,
      h / STUDIO_HAND_NATURAL_H
    );
    const renderedH = STUDIO_HAND_NATURAL_H * coverScale;
    const offsetY = (h - renderedH) * STUDIO_HAND_OBJECT_POS_Y;
    const bottomEdgeY = offsetY + renderedH;

    if (focusBraceletOnHand) {
      // Центрируем запястье в открытой зоне экрана (~51% высоты) и подбираем минимальный
      // зум так, чтобы предплечье на фото доходило до самого низа экрана (100%) без обрезки и размытия
      const targetWristY = h * 0.51;
      const distWristToBottom = Math.max(120, bottomEdgeY - handMetrics.wristY);
      const minFullBleedZoom = (h - targetWristY) / distWristToBottom;
      const zoom = Number(
        Math.max(1.2, Math.min(1.52, minFullBleedZoom + 0.02)).toFixed(3)
      );
      const wristYAtZeroPan = h * 0.5 + (handMetrics.wristY - h * 0.5) * zoom;
      const liftY = Math.round(targetWristY - wristYAtZeroPan);
      return { zoom, pan: { x: 0, y: liftY } };
    }

    // Для колец — комфортный крупный план пальцев; при отдалении «−» видна вся рука с браслетом
    const ringZoom = 1.24;
    const maxTopPanY = Math.round((h * (ringZoom - 1)) / 2);
    return { zoom: ringZoom, pan: { x: 0, y: maxTopPanY } };
  }, [focusBraceletOnHand, isStudioHandMode, stageSize.height, stageSize.width]);

  const clampStagePan = useCallback(
    (panX: number, panY: number, zoom: number) => {
      const w = stageRef.current?.clientWidth || stageSize.width || 390;
      const h = stageRef.current?.clientHeight || stageSize.height || 700;

      if (isStudioHandMode) {
        const maxX = zoom > 1.01 ? Math.max(0, (w * (zoom - 1)) / 2) : 0;
        const handMetrics = computeStudioHandMetrics(w, h);
        const wristYAtZeroPan = h * 0.5 + (handMetrics.wristY - h * 0.5) * zoom;
        const minYForWrist = Math.round(h * 0.48 - wristYAtZeroPan);
        const minY = Math.min(-(h * Math.max(0, zoom - 1)) / 2, minYForWrist);
        const maxY =
          zoom >= 1
            ? Math.max(0, (h * (zoom - 1)) / 2)
            : Math.round(h * 0.04);
        return {
          x: Math.max(-maxX, Math.min(maxX, panX)),
          y: Math.max(minY, Math.min(maxY, panY)),
        };
      }

      if (zoom <= 1.01) return { x: 0, y: 0 };
      const maxX = Math.max(0, (w * (zoom - 1)) / 2);
      const maxY = Math.max(0, (h * (zoom - 1)) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, panX)),
        y: Math.max(-maxY, Math.min(maxY, panY)),
      };
    },
    [isStudioHandMode, stageSize.height, stageSize.width]
  );

  const applyStageZoom = useCallback(
    (nextZoomRaw: number, focalClientX?: number, focalClientY?: number) => {
      const clamped = Math.max(stageMinZoom, Math.min(2.4, nextZoomRaw));
      const nextZoom =
        Math.abs(clamped - 1) <= 0.03 ? 1 : Number(clamped.toFixed(3));
      const prevZoom = stageZoomRef.current;
      const prevPan = stagePanRef.current;

      userAdjustedStageViewRef.current = true;

      let nextPan = { x: 0, y: 0 };
      const hasFocal =
        typeof focalClientX === 'number' &&
        typeof focalClientY === 'number' &&
        Boolean(stageRef.current);

      if (hasFocal && stageRef.current) {
        const ratio = nextZoom / prevZoom;
        const rect = stageRef.current.getBoundingClientRect();
        const cx = focalClientX - (rect.left + rect.width / 2);
        const cy = focalClientY - (rect.top + rect.height / 2);
        nextPan = clampStagePan(
          cx - (cx - prevPan.x) * ratio,
          cy - (cy - prevPan.y) * ratio,
          nextZoom
        );
      } else if (isStudioHandMode) {
        const w = stageRef.current?.clientWidth || stageSize.width || 390;
        const h = stageRef.current?.clientHeight || stageSize.height || 700;
        if (nextZoom <= 1.02) {
          // При отдалении (1.0× и ниже) показываем общий образ руки: пальцы с кольцами + запястье с браслетом
          const handMetrics = computeStudioHandMetrics(w, h);
          const wristYAtZeroPan =
            h * 0.5 + (handMetrics.wristY - h * 0.5) * nextZoom;
          const targetFullLookPanY =
            nextZoom < 0.98
              ? Math.round(h * 0.58 - wristYAtZeroPan)
              : Math.min(0, Math.round(h * 0.6 - wristYAtZeroPan));
          nextPan = clampStagePan(0, targetFullLookPanY, nextZoom);
        } else {
          const ratio = nextZoom / prevZoom;
          const def = getDefaultStageView();
          const basePanY = prevZoom <= 1.02 ? def.pan.y * (nextZoom / def.zoom) : prevPan.y * ratio;
          nextPan = clampStagePan(prevPan.x * ratio, basePanY, nextZoom);
        }
      } else if (nextZoom > 1) {
        const ratio = nextZoom / prevZoom;
        nextPan = clampStagePan(
          prevPan.x * ratio,
          prevPan.y * ratio,
          nextZoom
        );
      }

      stageZoomRef.current = nextZoom;
      stagePanRef.current = nextPan;
      setStageZoom(nextZoom);
      setStagePan(nextPan);
    },
    [
      clampStagePan,
      getDefaultStageView,
      isStudioHandMode,
      stageMinZoom,
      stageSize.height,
      stageSize.width,
    ]
  );

  const resetStageZoom = useCallback(() => {
    const def = getDefaultStageView();
    userAdjustedStageViewRef.current = false;
    stageZoomRef.current = def.zoom;
    stagePanRef.current = def.pan;
    stagePinchRef.current = null;
    stagePanGestureRef.current = null;
    activeStagePointersRef.current.clear();
    setStageZoom(def.zoom);
    setStagePan(def.pan);
    setIsStageGesturing(false);
  }, [getDefaultStageView]);

  // При смене режима, модели, переходе между кольцами и браслетами или смене пальца
  // плавно приводим камеру в оптимальное положение (для браслетов — поднимаем запястье в центр)
  useEffect(() => {
    resetStageZoom();
  }, [
    sourceMode,
    studioPreset,
    focusBraceletOnHand,
    ringFinger,
    resetStageZoom,
  ]);

  // Когда реальная высота сцены уточняется после ресайза, сохраняем точное центрирование кисти/запястья
  useEffect(() => {
    if (!isStudioHandMode || userAdjustedStageViewRef.current) return;
    const def = getDefaultStageView();
    stageZoomRef.current = def.zoom;
    stagePanRef.current = def.pan;
    setStageZoom(def.zoom);
    setStagePan(def.pan);
  }, [isStudioHandMode, getDefaultStageView]);

  // Защита от «зависших» touch-поинтеров на мобильном браузере (blur / сворачивание / системный жест)
  useEffect(() => {
    const clearStalePointers = () => {
      activeStagePointersRef.current.clear();
      stagePinchRef.current = null;
      stagePanGestureRef.current = null;
      singleStageTapRef.current = null;
      setIsStageGesturing(false);
    };
    window.addEventListener('blur', clearStalePointers);
    window.addEventListener('pointercancel', clearStalePointers);
    const handleVisibility = () => {
      if (document.hidden) clearStalePointers();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('blur', clearStalePointers);
      window.removeEventListener('pointercancel', clearStalePointers);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const handleStagePointerDownCapture = (
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl?.closest(
        'button, input, select, textarea, a, label, [role="button"]'
      )
    ) {
      return;
    }

    const now = Date.now();
    // Удаляем «зависшие» поинтеры старше 3.5 сек, чтобы одиночное касание не срабатывало как pinch-зум
    for (const [id, pt] of activeStagePointersRef.current.entries()) {
      if (now - pt.time > 3500) {
        activeStagePointersRef.current.delete(id);
      }
    }

    activeStagePointersRef.current.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      time: now,
    });

    if (activeStagePointersRef.current.size === 2) {
      const pts = Array.from(activeStagePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      // Начинаем pinch только при реальном разведении двух пальцев (>= 24px), без резкого скачка зума
      if (dist < 24) return;

      // Cancel any active jewelry drag so 2-finger pinch always takes priority
      dragStateRef.current = null;
      setDraggingSlot(null);
      stagePanGestureRef.current = null;
      userAdjustedStageViewRef.current = true;

      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      stagePinchRef.current = {
        startDist: dist,
        startZoom: stageZoomRef.current,
        startPanX: stagePanRef.current.x,
        startPanY: stagePanRef.current.y,
        startMidX: midX,
        startMidY: midY,
      };
      setIsStageGesturing(true);
    }
  };

  const selectRingFinger = useCallback(
    (nextFinger: RingFingerId) => {
      setRingFinger(nextFinger);
      // При переключении пальца полностью очищаем ручные сдвиги, повороты и зависшие коэффициенты масштаба кольца,
      // чтобы кольцо мгновенно легло строго по оси и ширине нового пальца
      clearRingManualTransforms();
    },
    [clearRingManualTransforms]
  );

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeStagePointersRef.current.size >= 2) {
      singleStageTapRef.current = null;
      return;
    }

    // Для колец не перехватываем двойной тап в зум, чтобы касания по пальцам переключали палец без скачка масштаба
    const now = Date.now();
    const allowDoubleTapZoom = testPackMode || activeSlot !== 'RINGS';
    const lastTap = lastStageTapRef.current;
    if (
      allowDoubleTapZoom &&
      lastTap &&
      now - lastTap.time < 300 &&
      Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30
    ) {
      lastStageTapRef.current = null;
      singleStageTapRef.current = null;
      if (Math.abs(stageZoomRef.current - 1) > 0.05) {
        resetStageZoom();
      } else {
        applyStageZoom(2.0, e.clientX, e.clientY);
      }
      return;
    }
    lastStageTapRef.current = allowDoubleTapZoom
      ? { time: now, x: e.clientX, y: e.clientY }
      : null;

    if (
      (isStudioHandMode || stageZoomRef.current <= 1.05) &&
      !testPackMode &&
      activeSlot === 'RINGS'
    ) {
      singleStageTapRef.current = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        time: now,
        moved: false,
      };
    } else {
      singleStageTapRef.current = null;
    }

    if (stageZoomRef.current > 1.02 || isStudioHandMode) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
      stagePanGestureRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: stagePanRef.current.x,
        startPanY: stagePanRef.current.y,
        moved: false,
      };
    }
  };

  const handleStagePointerMoveCapture = (
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (
      singleStageTapRef.current &&
      singleStageTapRef.current.pointerId === e.pointerId &&
      Math.hypot(
        e.clientX - singleStageTapRef.current.x,
        e.clientY - singleStageTapRef.current.y
      ) > 10
    ) {
      singleStageTapRef.current.moved = true;
    }

    if (activeStagePointersRef.current.has(e.pointerId)) {
      activeStagePointersRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        time: Date.now(),
      });
    }

    if (stagePinchRef.current && activeStagePointersRef.current.size >= 2) {
      singleStageTapRef.current = null;
      const pts = Array.from(activeStagePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;

      const { startDist, startZoom, startPanX, startPanY, startMidX, startMidY } =
        stagePinchRef.current;
      const rawZoom = startZoom * (dist / startDist);
      const nextZoom = Math.max(stageMinZoom, Math.min(2.4, rawZoom));
      const snappedZoom = Math.abs(nextZoom - 1) <= 0.025 ? 1 : nextZoom;

      let nextPan = { x: 0, y: 0 };
      if ((snappedZoom > 1 || isStudioHandMode) && stageRef.current) {
        const rect = stageRef.current.getBoundingClientRect();
        const startRelX = startMidX - (rect.left + rect.width / 2);
        const startRelY = startMidY - (rect.top + rect.height / 2);
        const ratio = snappedZoom / startZoom;
        const panX =
          startRelX - (startRelX - startPanX) * ratio + (midX - startMidX);
        const panY =
          startRelY - (startRelY - startPanY) * ratio + (midY - startMidY);
        nextPan = clampStagePan(panX, panY, snappedZoom);
      }

      stageZoomRef.current = snappedZoom;
      stagePanRef.current = nextPan;
      setStageZoom(snappedZoom);
      setStagePan(nextPan);
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stagePinchRef.current) return;
    const panGesture = stagePanGestureRef.current;
    if (!panGesture || panGesture.pointerId !== e.pointerId) return;

    const dx = e.clientX - panGesture.startX;
    const dy = e.clientY - panGesture.startY;
    if (!panGesture.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      panGesture.moved = true;
      userAdjustedStageViewRef.current = true;
      setIsStageGesturing(true);
    }

    const nextPan = clampStagePan(
      panGesture.startPanX + dx,
      panGesture.startPanY + dy,
      stageZoomRef.current
    );
    stagePanRef.current = nextPan;
    setStagePan(nextPan);
  };

  const handleStagePointerEndCapture = (
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    const tap = singleStageTapRef.current;
    if (tap && tap.pointerId === e.pointerId) {
      singleStageTapRef.current = null;
      if (
        e.type === 'pointerup' &&
        !tap.moved &&
        !stagePinchRef.current &&
        !dragStateRef.current &&
        (isStudioHandMode || stageZoomRef.current <= 1.05) &&
        Date.now() - tap.time < 320 &&
        !testPackMode &&
        activeSlot === 'RINGS' &&
        stageRef.current
      ) {
        const rect = stageRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const z = Math.max(0.5, stageZoomRef.current);
          const localX =
            (e.clientX - rect.left - rect.width / 2 - stagePanRef.current.x) /
              z +
            rect.width / 2;
          const localY =
            (e.clientY - rect.top - rect.height / 2 - stagePanRef.current.y) /
              z +
            rect.height / 2;
          const tapXPct = (localX / rect.width) * 100;
          const tapYPct = (localY / rect.height) * 100;
          if (sourceMode === 'STUDIO' && studioPreset === 'HAND') {
            const metrics = computeStudioHandMetrics(rect.width, rect.height);
            const hit = findClosestFingerAtStagePct(tapXPct, tapYPct, metrics.fingers, 14);
            if (hit && hit !== ringFingerRef.current) {
              selectRingFinger(hit);
            }
          } else if (
            sourceMode === 'PHOTO' &&
            handAnchorsRef.current?.allFingers
          ) {
            const hit = findClosestFingerAtStagePct(
              tapXPct,
              tapYPct,
              handAnchorsRef.current.allFingers,
              15
            );
            if (hit && hit !== ringFingerRef.current) {
              selectRingFinger(hit);
            }
          }
        }
      }
    }

    activeStagePointersRef.current.delete(e.pointerId);
    if (activeStagePointersRef.current.size < 2) {
      stagePinchRef.current = null;
    }
    if (stagePanGestureRef.current?.pointerId === e.pointerId) {
      stagePanGestureRef.current = null;
    }
    if (activeStagePointersRef.current.size === 0) {
      setIsStageGesturing(false);
    }
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) < 1) return;
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    applyStageZoom(stageZoomRef.current * factor, e.clientX, e.clientY);
  };

  const handleLayerPointerDown = (
    target: WearSlot | 'TEST',
    product: CatalogProduct | null,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    // Allow 2-finger pinch gestures to bubble to the stage container
    if (activeStagePointersRef.current.size >= 2 || !e.isPrimary) return;

    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingSlot(target);

    if (target !== 'TEST' && product) {
      lastAppliedSelectedIdRef.current = product.id;
      onSelectProduct(product);
    }

    const current =
      target === 'TEST'
        ? testTransform
        : getSlotTransform(target, product, studioPreset);

    const useFitOffsetDrag =
      target !== 'TEST' &&
      (sourceMode !== 'STUDIO' ||
        (studioPreset === 'HAND' &&
          (target === 'BRACELETS' || target === 'RINGS')) ||
        ((studioPreset === 'PORTRAIT' || studioPreset === 'DECOLLETE') &&
          (target === 'EARRINGS' ||
            target === 'CHAINS' ||
            target === 'PENDANTS' ||
            target === 'BROOCH')));

    dragStateRef.current = {
      target,
      mode: useFitOffsetDrag ? 'fitOffset' : 'position',
      clientX: e.clientX,
      clientY: e.clientY,
      origX: useFitOffsetDrag ? current.fitOffsetX : current.x,
      origY: useFitOffsetDrag ? current.fitOffsetY : current.y,
    };
  };

  const handleLayerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stagePinchRef.current || !dragStateRef.current || !stageRef.current) return;
    const { target, mode, clientX, clientY, origX, origY } = dragStateRef.current;
    const rect = stageRef.current.getBoundingClientRect();
    const zoomFactor = Math.max(0.5, stageZoomRef.current);
    const dx = ((e.clientX - clientX) / (rect.width * zoomFactor)) * 100;
    const dy = ((e.clientY - clientY) / (rect.height * zoomFactor)) * 100;

    if (target === 'TEST') {
      const nextX = Math.max(8, Math.min(92, origX + dx));
      const nextY = Math.max(8, Math.min(88, origY + dy));
      setTestTransform((prev) => ({ ...prev, x: nextX, y: nextY }));
      return;
    }

    const prod = wornSlots[target];
    const key = getTransformKey(target, studioPreset, prod?.id);
    setSlotTransforms((prev) => {
      const base =
        prev[key] ??
        defaultTransformForSlot(
          target,
          studioPreset,
          prod?.arContract?.fitOffset,
          sourceMode
        );
      if (mode === 'fitOffset') {
        const nextOffX = Number(Math.max(-35, Math.min(35, origX + dx)).toFixed(1));
        const nextOffY = Number(Math.max(-35, Math.min(35, origY + dy)).toFixed(1));
        return {
          ...prev,
          [key]: { ...base, fitOffsetX: nextOffX, fitOffsetY: nextOffY },
        };
      }
      const nextX = Math.max(8, Math.min(92, origX + dx));
      const nextY = Math.max(8, Math.min(88, origY + dy));
      return {
        ...prev,
        [key]: { ...base, x: nextX, y: nextY },
      };
    });
  };

  const handleLayerPointerUp = () => {
    dragStateRef.current = null;
    setDraggingSlot(null);
  };

  const smartLightEnabled = engineMode === 'AI_PHOTOREAL';

  // Мгновенно пересчитываем якоря фото (кисть и лицо) при переключении пальца или изменении размеров сцены
  useEffect(() => {
    const rawHand = lastTrackedLandmarksRef.current.hand;
    if (rawHand) {
      const recomputedHand = computeHandJewelryAnchors({
        landmarks: rawHand.landmarks,
        mediaW: rawHand.mediaW,
        mediaH: rawHand.mediaH,
        stageW: stageSize.width,
        stageH: stageSize.height,
        mirrored: rawHand.mirrored,
        ringFinger,
        alpha: 1,
        wristSilhouette: rawHand.wristSilhouette,
      });
      if (recomputedHand) {
        const stabilized = wristStabilizerRef.current.update(
          {
            xPct: recomputedHand.bracelet.xPct,
            yPct: recomputedHand.bracelet.yPct,
            rollDeg: recomputedHand.bracelet.rollDeg,
            yawDeg: recomputedHand.bracelet.wristYawDeg ?? 0,
            pitchDeg: recomputedHand.bracelet.wristPitchDeg ?? 0,
            wristWidthPx: recomputedHand.bracelet.wristWidthPx,
            perspectiveScaleX: recomputedHand.bracelet.perspectiveScaleX,
            confidence: recomputedHand.bracelet.landmarkConfidence ?? 0.9,
          },
          true
        );
        const stabilizedHand: HandJewelryAnchors = {
          ...recomputedHand,
          bracelet: {
            ...recomputedHand.bracelet,
            xPct: stabilized.xPct,
            yPct: stabilized.yPct,
            rollDeg: stabilized.rollDeg,
            wristYawDeg: stabilized.yawDeg,
            wristPitchDeg: stabilized.pitchDeg,
            wristWidthPx: stabilized.wristWidthPx,
            perspectiveScaleX: stabilized.perspectiveScaleX,
          },
        };
        handAnchorsRef.current = stabilizedHand;
        setHandAnchors(stabilizedHand);
      }
    }
    const rawFace = lastTrackedLandmarksRef.current.face;
    if (rawFace) {
      const recomputedFace = computeFaceJewelryAnchors({
        landmarks: rawFace.landmarks,
        mediaW: rawFace.mediaW,
        mediaH: rawFace.mediaH,
        stageW: stageSize.width,
        stageH: stageSize.height,
        mirrored: rawFace.mirrored,
        alpha: 1,
      });
      if (recomputedFace) {
        faceAnchorsRef.current = recomputedFace;
        setFaceAnchors(recomputedFace);
      }
    }
  }, [ringFinger, stageSize.width, stageSize.height]);

  const allWornSetEntries = useMemo(() => {
    const list: Array<{
      slot: WearSlot;
      product: CatalogProduct;
      selectedSize?: string;
      unitPrice: number;
      available: boolean;
    }> = [];
    for (const slot of AR_SLOTS) {
      const product = wornSlots[slot];
      if (!product) continue;
      const variants = product.variants ?? [];
      const chosenSize = selectedSizeByProduct[product.id];
      const variant =
        (chosenSize
          ? variants.find((v) => v.variant_size === chosenSize)
          : null) ??
        variants.find((v) => v.available_qty > 0) ??
        variants[0] ??
        null;
      const resolvedSelectedSize =
        variant?.variant_size ??
        chosenSize ??
        (slot === 'CHAINS'
          ? formatChainLengthLabel(getResolvedChainLengthCm(product), lang)
          : product.sizes[0]);
      list.push({
        slot,
        product,
        selectedSize: resolvedSelectedSize,
        unitPrice: variant ? Math.round(variant.retail_price) : product.priceUah,
        available: variant ? variant.available_qty > 0 : product.inStock,
      });
    }
    return list;
  }, [wornSlots, selectedSizeByProduct, getResolvedChainLengthCm, lang]);

  const wornSetTotalUah = useMemo(
    () => allWornSetEntries.reduce((sum, item) => sum + item.unitPrice, 0),
    [allWornSetEntries]
  );

  const buyableWornSetEntries = useMemo(
    () => allWornSetEntries.filter((item) => item.available),
    [allWornSetEntries]
  );

  // Фиксируем активное украшение в истории «Недавно примеряли» при первом открытии студии
  const lastRecordedActiveRef = useRef<string | null>(null);
  useEffect(() => {
    if (testPackMode || !activeCatalogProduct) return;
    if (lastRecordedActiveRef.current === activeCatalogProduct.id) return;
    lastRecordedActiveRef.current = activeCatalogProduct.id;
    onRecordTriedProduct?.(activeCatalogProduct.id);
  }, [activeCatalogProduct, testPackMode, onRecordTriedProduct]);

  // Умная подсказка для сборки комплекта: подбираем сочетающееся украшение
  // из другой категории (с приоритетом на ту же зону кадра и схожее покрытие металла)
  const suggestedPairing = useMemo<{
    product: CatalogProduct;
    slot: WearSlot;
  } | null>(() => {
    if (testPackMode || !activeCatalogProduct) return null;
    const baseSlot = getProductWearSlot(activeCatalogProduct);
    const complementaryOrder: Record<WearSlot, WearSlot[]> = {
      EARRINGS: ['PENDANTS', 'CHAINS', 'RINGS', 'BRACELETS'],
      CHAINS: ['PENDANTS', 'EARRINGS', 'BRACELETS', 'RINGS'],
      PENDANTS: ['CHAINS', 'EARRINGS', 'RINGS', 'BRACELETS'],
      BROOCH: ['EARRINGS', 'CHAINS', 'PENDANTS', 'RINGS'],
      RINGS: ['BRACELETS', 'EARRINGS', 'CHAINS', 'PENDANTS'],
      BRACELETS: ['RINGS', 'EARRINGS', 'CHAINS', 'PENDANTS'],
    };

    const baseCoating = (activeCatalogProduct.coating || '').toLowerCase().trim();
    const preferredSlots = complementaryOrder[baseSlot].filter(
      (slot) => !wornSlots[slot]
    );
    if (preferredSlots.length === 0) return null;

    for (const targetSlot of preferredSlots) {
      const candidates = publishedProducts.filter(
        (p) =>
          p.id !== activeCatalogProduct.id &&
          getProductWearSlot(p) === targetSlot &&
          p.inStock &&
          arValidity[p.id] === 'valid'
      );
      if (candidates.length === 0) continue;

      // Сначала ищем совпадение по покрытию/металлу (например, позолота 18K -> позолота 18K)
      const matchingMetal = baseCoating
        ? candidates.find(
            (p) => (p.coating || '').toLowerCase().trim() === baseCoating
          )
        : null;
      return {
        product: matchingMetal ?? candidates[0],
        slot: targetSlot,
      };
    }
    return null;
  }, [testPackMode, activeCatalogProduct, wornSlots, publishedProducts, arValidity]);

  const suggestedPairingKey = suggestedPairing
    ? `${activeCatalogProduct?.id ?? ''}:${suggestedPairing.product.id}`
    : null;

  const handleApplySuggestedPairing = (pair: {
    product: CatalogProduct;
    slot: WearSlot;
  }) => {
    // Добавляем рекомендованное изделие в комплект, помечая оба слота как осознанно выбранные в набор
    setWornSlots((prev) => {
      for (const existingSlot of Object.keys(prev) as WearSlot[]) {
        intentionalSetSlotsRef.current.add(existingSlot);
      }
      intentionalSetSlotsRef.current.add(pair.slot);
      return { ...prev, [pair.slot]: pair.product };
    });
    onRecordTriedProduct?.(pair.product.id);
    // Переключаем студийный ракурс только если добавленное изделие в другой зоне тела
    setStudioPreset((prevPreset) => {
      if (isUpperBodySlot(pair.slot)) {
        return prevPreset === 'HAND'
          ? defaultPresetForSlot(pair.slot)
          : prevPreset;
      }
      return 'HAND';
    });
    onNotify?.(
      lang === 'UA'
        ? `Додано до образу: ${pair.product.name}`
        : `Добавлено к образу: ${pair.product.name}`
    );
  };

  const activeFitTransform = useMemo(() => {
    if (testPackMode) return testTransform;
    return getSlotTransform(activeSlot, activeCatalogProduct, studioPreset);
  }, [
    testPackMode,
    testTransform,
    getSlotTransform,
    activeSlot,
    activeCatalogProduct,
    studioPreset,
  ]);

  const defaultFitBaseScale = useMemo(() => {
    if (testPackMode) {
      return Math.max(
        0.1,
        defaultTransformForSlot(selectedTestItem.category, studioPreset).scale
      );
    }
    return Math.max(
      0.1,
      defaultTransformForSlot(
        activeSlot,
        studioPreset,
        activeCatalogProduct?.arContract?.fitOffset,
        sourceMode
      ).scale
    );
  }, [
    testPackMode,
    selectedTestItem.category,
    studioPreset,
    activeSlot,
    activeCatalogProduct,
    sourceMode,
  ]);

  const activeSizePercent = Math.max(
    45,
    Math.min(
      185,
      Math.round((activeFitTransform.scale / defaultFitBaseScale) * 100)
    )
  );

  // Показывает, применял ли клиент ручные правки («Подправить») для текущего украшения
  const hasActiveManualFit = useMemo(() => {
    if (testPackMode) return false;
    const key = getTransformKey(
      activeSlot,
      studioPreset,
      activeCatalogProduct?.id
    );
    const saved = slotTransforms[key];
    if (!saved) return false;
    const base = defaultTransformForSlot(
      activeSlot,
      studioPreset,
      activeCatalogProduct?.arContract?.fitOffset,
      sourceMode
    );
    return (
      Math.abs(saved.scale - base.scale) > 0.005 ||
      Math.abs(saved.fitOffsetX - base.fitOffsetX) > 0.05 ||
      Math.abs(saved.fitOffsetY - base.fitOffsetY) > 0.05 ||
      Math.abs(saved.rotationDeg - base.rotationDeg) > 0.2
    );
  }, [
    testPackMode,
    getTransformKey,
    activeSlot,
    studioPreset,
    activeCatalogProduct,
    slotTransforms,
    sourceMode,
  ]);

  const updateActiveFitTransform = (
    patch: Partial<
      Pick<SlotTransform, 'fitOffsetX' | 'fitOffsetY' | 'scale' | 'rotationDeg'>
    >
  ) => {
    if (testPackMode) {
      setTestTransform((prev) => ({ ...prev, ...patch }));
      return;
    }
    const key = getTransformKey(
      activeSlot,
      studioPreset,
      activeCatalogProduct?.id
    );
    setSlotTransforms((prev) => {
      const base =
        prev[key] ??
        defaultTransformForSlot(
          activeSlot,
          studioPreset,
          activeCatalogProduct?.arContract?.fitOffset,
          sourceMode
        );
      return {
        ...prev,
        [key]: { ...base, ...patch },
      };
    });
  };

  const resetActiveFitTransform = () => {
    resetStageZoom();
    if (testPackMode) {
      setTestTransform(defaultTransformForSlot(selectedTestItem.category, studioPreset));
      return;
    }
    const key = getTransformKey(
      activeSlot,
      studioPreset,
      activeCatalogProduct?.id
    );
    setSlotTransforms((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  // Единая точка расчёта геометрии для STUDIO, PHOTO и экспорта снимка (handleDownloadSnapshot):
  // делегирует всю математику в `computeJewelryPlacements` из `src/utils/earringPlacement.ts`.
  const resolveSlotInstances = useCallback(
    (
      slot: WearSlot,
      product: CatalogProduct,
      tr: SlotTransform,
      stageW: number,
      stageH: number,
      anchorOverride?: {
        face?: FaceJewelryAnchors | null;
        hand?: HandJewelryAnchors | null;
      },
      spriteMetaOverride?: {
        ringAspect?: number | null;
        earringLeftAspect?: number | null;
        earringRightAspect?: number | null;
        braceletBaseAngleDeg?: number | null;
      }
    ) => {
      const rawSpriteUrl =
        arUrls(product)[0];
      const activeFace =
        anchorOverride && 'face' in anchorOverride
          ? anchorOverride.face
          : faceAnchors;
      const activeHand =
        anchorOverride && 'hand' in anchorOverride
          ? anchorOverride.hand
          : handAnchors;

      const defaultSlotScale = defaultTransformForSlot(
        slot,
        studioPreset,
        product.arContract?.fitOffset,
        sourceMode
      ).scale;

      const resolvedRingAspect =
        spriteMetaOverride?.ringAspect !== undefined
          ? spriteMetaOverride.ringAspect
          : slot === 'RINGS'
            ? getResolvedRingVisual(product, rawSpriteUrl).spriteAspect
            : null;
      const resolvedEarringLeftAspect =
        spriteMetaOverride?.earringLeftAspect !== undefined
          ? spriteMetaOverride.earringLeftAspect
          : slot === 'EARRINGS'
            ? getResolvedEarringVisual(product, rawSpriteUrl, 'L').spriteAspect
            : null;
      const resolvedEarringRightAspect =
        spriteMetaOverride?.earringRightAspect !== undefined
          ? spriteMetaOverride.earringRightAspect
          : slot === 'EARRINGS'
            ? getResolvedEarringVisual(product, rawSpriteUrl, 'R').spriteAspect
            : null;
      const bracelet3DEnabled = isBracelet3DWebGLAvailable();
      const resolvedBraceletBaseAngle =
        spriteMetaOverride?.braceletBaseAngleDeg !== undefined
          ? spriteMetaOverride.braceletBaseAngleDeg
          : slot === 'BRACELETS'
            ? bracelet3DEnabled
              ? 0
              : getResolvedBraceletVisual(product, rawSpriteUrl)
                  .effectiveBaseAngleDeg
            : 0;

      const resolvedChainLengthCm =
        slot === 'CHAINS' ? getResolvedChainLengthCm(product) : undefined;
      const resolvedBraceletLengthCm =
        slot === 'BRACELETS'
          ? (() => {
              const chosenSize = selectedSizeByProduct[product.id];
              const variant = product.variants?.find(v => v.variant_size === chosenSize);
              const bp = bp001Length(product.ourSku, variant?.base_length_cm ?? product.lengthCm);
              if (bp) return bp.baseCm;
              const match = chosenSize?.match(/(\d+(?:[.,]\d+)?)/);
              if (match) {
                const parsed = Number.parseFloat(match[1].replace(',', '.'));
                if (Number.isFinite(parsed) && parsed >= 13 && parsed <= 25) {
                  return parsed;
                }
              }
              return product.lengthCm ?? null;
            })()
          : undefined;

      const plan = earPlan(product);
      const referenceRight = plan?.R && (!plan.L || studioEar === 'R');
      const placements = computeJewelryPlacements({
        slot,
        sourceMode,
        studioPreset,
        useBraceletWristModel: false,
        stageW,
        stageH,
        ringFinger,
        transform: tr,
        defaultSlotScale,
        product: {
          source: product.source,
          widthMm: product.widthMm,
          heightMm: product.heightMm,
          lengthCm: resolvedBraceletLengthCm,
          baseAngleDeg: product.baseAngleDeg,
          defaultScale: product.defaultScale,
          chainLengthCm: resolvedChainLengthCm,
        },
        spriteMeta: {
          ringAspect: resolvedRingAspect,
          earringLeftAspect: referenceRight && (sourceMode === 'STUDIO' || !activeFace)
            ? resolvedEarringRightAspect : resolvedEarringLeftAspect,
          earringRightAspect: resolvedEarringRightAspect,
          braceletBaseAngleDeg: resolvedBraceletBaseAngle,
        },
        anchors: {
          face: activeFace,
          hand: activeHand,
        },
        studioWristSilhouette,
        braceletCalibration: braceletCal,
      });
      // The fixed HAND photo is off-center at the BP001 band line.
      // Use wrist-relative corrections in both preview and snapshot coordinates.
      if (slot === 'BRACELETS' && sourceMode === 'STUDIO' && studioPreset === 'HAND' &&
          isBp001Bracelet({ productSku: product.ourSku, productId: product.id })) {
        for (const item of placements) {
          const wrap = item.braceletWrap;
          if (!wrap || stageW <= 0) continue;
          item.xPct += 3.5 * wrap.wristWidthPx / stageW;
          item.widthPx *= 0.94;
          wrap.braceletWidthPx = item.widthPx;
          wrap.wristWidthPx *= 0.94;
        }
      }
      return plan ? placeEars(product, placements, studioEar, stageSize.width || stageW, stageSize.height || stageH) : placements;
    },
    [
      studioEar, stageSize.width, stageSize.height,
      sourceMode,
      faceAnchors,
      handAnchors,
      studioPreset,
      ringFinger,
      selectedSizeByProduct,
      studioWristSilhouette,
      braceletCal,
      getResolvedBraceletVisual,
      getResolvedEarringVisual,
      getResolvedRingVisual,
      getResolvedChainLengthCm,
    ]
  );

  // Общий рендер фирменного снимка 900x1200 с бейджем LoveLook, названием и ценой.
  // Используется и для скачивания PNG, и для кнопки «Поделиться» (Web Share API).
  const renderBrandedSnapshot = async (): Promise<{
    canvas: HTMLCanvasElement;
    blob: Blob | null;
    dataUrl: string;
    fileName: string;
    shareTitle: string;
    shareText: string;
    shareUrl: string;
  } | null> => {
    const width = 900;
    const height = 1200;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    // Вспомогательная функция для аккуратного скруглённого прямоугольника на Canvas
    const drawRoundedRect = (
      x: number,
      y: number,
      w: number,
      h: number,
      r: number
    ) => {
      const radius = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    };

    // Обрезка длинного текста с многоточием под доступную ширину
    const fitEllipsisText = (text: string, maxWidth: number): string => {
      if (ctx.measureText(text).width <= maxWidth) return text;
      let trimmed = text;
      while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
        trimmed = trimmed.slice(0, -1);
      }
      return `${trimmed.trimEnd()}…`;
    };

    const drawCoverImage = async (
      src: string,
      boxHeightRatio = 1,
      objectPosY = 0.5,
      objectPosX = 0.5,
      zoom = 1
    ) => {
      await new Promise<void>((resolve) => {
        const bg = new Image();
        bg.crossOrigin = 'anonymous';
        bg.onload = () => {
          const boxH = height * boxHeightRatio;
          const sc = Math.max(width / bg.width, boxH / bg.height) * zoom;
          const drawW = bg.width * sc;
          const drawH = bg.height * sc;
          ctx.save();
          ctx.fillStyle = '#0A0A0D';
          ctx.fillRect(0, 0, width, height);
          ctx.beginPath();
          ctx.rect(0, 0, width, boxH);
          ctx.clip();
          ctx.drawImage(
            bg,
            (width - drawW) * objectPosX,
            (boxH - drawH) * objectPosY,
            drawW,
            drawH
          );
          ctx.restore();
          if (boxHeightRatio < 1) {
            const fadeH = height * 0.14;
            const grad = ctx.createLinearGradient(0, boxH - fadeH, 0, boxH);
            grad.addColorStop(0, 'rgba(10,10,13,0)');
            grad.addColorStop(1, 'rgba(10,10,13,1)');
            ctx.fillStyle = grad;
            ctx.fillRect(0, boxH - fadeH, width, fadeH);
          }
          resolve();
        };
        bg.onerror = () => resolve();
        bg.src = src;
      });
    };

    if (sourceMode === 'PHOTO' && uploadedPhoto) {
      await drawCoverImage(uploadedPhoto);
    } else if (studioPreset === 'HAND') {
      await drawCoverImage(
        STUDIO_MODEL_IMAGES.HAND,
        STUDIO_HAND_BOX_HEIGHT_RATIO,
        STUDIO_HAND_OBJECT_POS_Y,
        STUDIO_HAND_OBJECT_POS_X
      );
    } else {
      await drawCoverImage(STUDIO_MODEL_IMAGES[studioPreset], 1, 0);
    }

    // Пересчитываем трекинг-якоря точно под 900x1200, чтобы скачанный снимок
    // в режиме «Фото» совпадал с экраном пиксель в пиксель.
    const rawTracked = lastTrackedLandmarksRef.current;
    const snapFace =
      sourceMode === 'PHOTO' && rawTracked.face
        ? computeFaceJewelryAnchors({
            landmarks: rawTracked.face.landmarks,
            mediaW: rawTracked.face.mediaW,
            mediaH: rawTracked.face.mediaH,
            stageW: width,
            stageH: height,
            mirrored: rawTracked.face.mirrored,
            alpha: 1,
          })
        : null;
    const snapHand =
      sourceMode === 'PHOTO' && rawTracked.hand
        ? computeHandJewelryAnchors({
            landmarks: rawTracked.hand.landmarks,
            mediaW: rawTracked.hand.mediaW,
            mediaH: rawTracked.hand.mediaH,
            stageW: width,
            stageH: height,
            mirrored: rawTracked.hand.mirrored,
            ringFinger: ringFingerRef.current,
            alpha: 1,
            wristSilhouette: rawTracked.hand.wristSilhouette,
          })
        : null;

    const hasSnapshotAnchors = Boolean(snapFace || snapHand);
    const snapStageW =
      sourceMode === 'STUDIO' || hasSnapshotAnchors ? width : stageSize.width;
    const snapStageH =
      sourceMode === 'STUDIO' || hasSnapshotAnchors ? height : stageSize.height;
    const snapAnchorOverride =
      sourceMode === 'PHOTO'
        ? {
            face: snapFace ?? faceAnchors,
            hand: snapHand ?? handAnchors,
          }
        : undefined;

    if (!testPackMode) {
      for (const { slot, product } of visibleWornEntries) {
        const contract = product.arContract;
        const rawPrimaryUrl =
          arUrls(product)[0];
        if (arValidity[product.id] !== 'valid' || !rawPrimaryUrl) continue;
        const braceletVisual =
          slot === 'BRACELETS'
            ? getResolvedBraceletVisual(product, rawPrimaryUrl)
            : null;
        let ringVisual =
          slot === 'RINGS'
            ? getResolvedRingVisual(product, rawPrimaryUrl)
            : null;
        if (slot === 'RINGS' && ringVisual?.isPending) {
          const normRing = await normalizeRingSpriteFromUrl(rawPrimaryUrl);
          if (normRing?.blobUrl) {
            ringVisual = {
              spriteUrl: normRing.blobUrl,
              anchorX: normRing.anchorX,
              anchorY: normRing.anchorY,
              spriteAspect: normRing.aspect,
              isPending: false,
            };
          }
        }
        // Гарантируем, что на снимке серьга уже нормализована (выделена одна серьга + точный anchorX/anchorY прокола)
        let snapNormEarring: NormalizedEarringSprite | null = null;
        if (
          slot === 'EARRINGS' &&
          getResolvedEarringVisual(product, rawPrimaryUrl, 'L').isPending
        ) {
          snapNormEarring = await normalizeEarringSpriteFromUrl(rawPrimaryUrl);
        }
        const rawTr = getSlotTransform(slot, product, studioPreset);

        // Если клиент в STUDIO или PHOTO воспользовался кнопкой «Підправити» (ручной сдвиг X/Y в % экрана),
        // точно переводим этот сдвиг из пропорций живого экрана в пропорции снимка 900x1200 (object-cover),
        // чтобы ручная правка на сохранённом снимке попала ровно в ту же точку пальца/кожи!
        let snapTr = rawTr;
        if (rawTr.fitOffsetX !== 0 || rawTr.fitOffsetY !== 0) {
          let mW = 0;
          let mH = 0;
          let boxHeightRatio = 1;
          if (sourceMode === 'STUDIO') {
            if (studioPreset === 'HAND') {
              mW = STUDIO_HAND_NATURAL_W;
              mH = STUDIO_HAND_NATURAL_H;
              boxHeightRatio = STUDIO_HAND_BOX_HEIGHT_RATIO;
            } else if (studioPreset === 'DECOLLETE') {
              mW = STUDIO_DECOLLETE_NATURAL_W;
              mH = STUDIO_DECOLLETE_NATURAL_H;
            } else {
              mW = STUDIO_PORTRAIT_NATURAL_W;
              mH = STUDIO_PORTRAIT_NATURAL_H;
            }
          } else if (hasSnapshotAnchors) {
            const refTracked = rawTracked.hand ?? rawTracked.face;
            mW = refTracked?.mediaW || photoBgImgRef.current?.naturalWidth || width;
            mH = refTracked?.mediaH || photoBgImgRef.current?.naturalHeight || height;
          }

          if (mW > 0 && mH > 0 && stageSize.width > 0 && stageSize.height > 0) {
            const liveCover = Math.max(
              stageSize.width / mW,
              (stageSize.height * boxHeightRatio) / mH
            );
            const snapCover = Math.max(
              width / mW,
              (height * boxHeightRatio) / mH
            );
            if (liveCover > 0 && snapCover > 0) {
              const ratioX = (stageSize.width / width) * (snapCover / liveCover);
              const ratioY = (stageSize.height / height) * (snapCover / liveCover);
              snapTr = {
                ...rawTr,
                fitOffsetX: Number((rawTr.fitOffsetX * ratioX).toFixed(2)),
                fitOffsetY: Number((rawTr.fitOffsetY * ratioY).toFixed(2)),
              };
            }
          }
        }

        const placements = resolveSlotInstances(
          slot,
          product,
          snapTr,
          snapStageW,
          snapStageH,
          snapAnchorOverride,
          slot === 'RINGS'
            ? { ringAspect: ringVisual?.spriteAspect ?? null }
            : slot === 'EARRINGS' && snapNormEarring
              ? {
                  earringLeftAspect: snapNormEarring.left.aspect,
                  earringRightAspect: snapNormEarring.right.aspect,
                }
              : undefined
        );
        // Для колец всегда рендерим строго один экземпляр без дублей
        const placementsToRender =
          slot === 'RINGS' ? placements.slice(0, 1) : placements;

        const optics = buildAdaptiveJewelryOptics({
          slot,
          ambient: ambientLighting,
          contractBrightness: contract.optics.brightness,
          contractContrast: contract.optics.contrast,
          contractSaturation: contract.optics.saturation,
          smartLight: smartLightEnabled,
        });

        for (const inst of placementsToRender) {
          const snapChainSprite =
            slot === 'CHAINS' && inst.chainTargetAspect
              ? await redrapeChainSpriteFromUrl(
                  rawPrimaryUrl,
                  inst.chainTargetAspect,
                  inst.chainLengthCm ?? getResolvedChainLengthCm(product),
                  inst.chainNeckYaw ?? 0,
                  inst.chainApexOffsetX ?? 0
                )
              : null;
          const earringVisual =
            slot === 'EARRINGS'
              ? snapNormEarring
                ? (() => {
                    const side = inst.side ?? 'L';
                    const sideInfo =
                      side === 'L' ? snapNormEarring.left : snapNormEarring.right;
                    return {
                      spriteUrl: sideInfo.blobUrl,
                      anchorX: sideInfo.anchorX,
                      anchorY: sideInfo.anchorY,
                      spriteAspect: sideInfo.aspect,
                      mirrorX: side === 'R' && snapNormEarring.mirrorRight,
                      isStud:
                        sideInfo.aspect < 1.22 ||
                        (product.heightMm > 0 && product.heightMm <= 13),
                      isPending: false,
                    };
                  })()
                : getResolvedEarringVisual(
                    product,
                    rawPrimaryUrl,
                    inst.side ?? 'L'
                  )
              : null;
          const primaryUrl =
            braceletVisual?.spriteUrl ||
            ringVisual?.spriteUrl ||
            earringVisual?.spriteUrl ||
            snapChainSprite?.blobUrl ||
            rawPrimaryUrl;
          const defaultAnchorY =
            slot === 'RINGS' || slot === 'BRACELETS' ? 0.5 : 0.15;
          const anchorX =
            braceletVisual?.anchorX ??
            ringVisual?.anchorX ??
            earringVisual?.anchorX ??
            product.anchorX ??
            contract.anchors.attachPoint.x ??
            0.5;
          const anchorY =
            braceletVisual?.anchorY ??
            ringVisual?.anchorY ??
            earringVisual?.anchorY ??
            snapChainSprite?.anchorY ??
            inst.chainAnchorY ??
            product.anchorY ??
            contract.anchors.attachPoint.y ??
            defaultAnchorY;

          // Для категории колец предварительно рендерим гибридное 3D-кольцо (Three.js + карты рельефа + окклюдер пальца),
          // чтобы сохранённый снимок 1-в-1 совпадал с объёмной картинкой на живом экране.
          const snapDrawW = (inst.widthPx / snapStageW) * width * inst.scale;
          const snapFingerWidthPx =
            ((inst.ringWrap?.fingerWidthPx ?? inst.widthPx * 0.95) /
              snapStageW) *
            width *
            inst.scale;
          const ring3dSnapshot =
            slot === 'RINGS'
              ? await renderRing3DToCanvas({
                  spriteUrl: primaryUrl,
                  ringWidthPx: snapDrawW,
                  fingerWidthPx: snapFingerWidthPx,
                  spriteAspect: ringVisual?.spriteAspect ?? 0.65,
                  anchorY,
                  rollDeg: inst.rollDeg,
                  perspectiveScaleX: inst.perspectiveScaleX ?? 1,
                  metalFinishHint: resolveRingMetalFinishHint(product),
                  lightAngleDeg: -ambientLighting.lightBiasX * 55 - 24,
                  lightExposure:
                    1.02 +
                    (ambientLighting.luma - 0.55) * 0.42 +
                    (smartLightEnabled ? 0.06 : 0),
                  lightWarmth: ambientLighting.warmth * 2.2,
                }).catch(() => null)
              : null;

          const snapWristWidthPx =
            ((inst.braceletWrap?.wristWidthPx ?? inst.widthPx / 1.055) /
              snapStageW) *
            width *
            inst.scale;
          const snapBraceletPxPerMm = inst.braceletWrap?.pxPerMm
            ? (inst.braceletWrap.pxPerMm / snapStageW) * width * inst.scale
            : null;
          const snapWristSilhouette =
            sourceMode === 'PHOTO'
              ? (rawTracked.hand?.wristSilhouette ?? null)
              : studioPreset === 'HAND'
                ? studioWristSilhouette
                : null;
          const snapUseMask =
            snapWristSilhouette &&
            snapWristSilhouette.confidence >= 0.28 &&
            snapWristSilhouette.maskCanvas &&
            snapWristSilhouette.measuredWristWidthPx > 16 &&
            Math.abs(snapTr.fitOffsetX) < 4 &&
            Math.abs(snapTr.fitOffsetY) < 6;
          const bracelet3dSnapshot =
            slot === 'BRACELETS'
              ? await renderBracelet3DToCanvas({
                  productId: product.id,
                  productSku: product.ourSku,
                  spriteUrl: rawPrimaryUrl,
                  savedBaseAngleDeg: product.baseAngleDeg ?? 0,
                  braceletWidthPx: snapDrawW,
                  wristWidthPx: snapWristWidthPx,
                  clearanceRatio: inst.braceletWrap?.clearanceRatio,
                  wristYawDeg: inst.braceletWrap?.wristYawDeg ?? 0,
                  wristPitchDeg: inst.braceletWrap?.wristPitchDeg,
                  wristDepthRatio: inst.braceletWrap?.wristDepthRatio,
                  topWidthRatio: inst.braceletWrap?.topWidthRatio,
                  bottomWidthRatio: inst.braceletWrap?.bottomWidthRatio,
                  rollDeg: inst.rollDeg,
                  bandWidthMm: product.widthMm,
                  pxPerMm: snapBraceletPxPerMm,
                  metalFinishHint: resolveRingMetalFinishHint(product),
                  lightAngleDeg: -ambientLighting.lightBiasX * 55 - 24,
                  lightExposure:
                    1.02 +
                    (ambientLighting.luma - 0.55) * 0.42 +
                    (smartLightEnabled ? 0.06 : 0),
                  lightWarmth: ambientLighting.warmth * 2.2,
                  wristMaskCanvas: snapUseMask
                    ? snapWristSilhouette.maskCanvas
                    : null,
                  wristMaskWidthRatio: snapUseMask
                    ? snapWristSilhouette.patchStageW /
                      snapWristSilhouette.measuredWristWidthPx
                    : null,
                  wristMaskHeightRatio: snapUseMask
                    ? snapWristSilhouette.patchStageH /
                      snapWristSilhouette.measuredWristWidthPx
                    : null,
                  calibration: braceletCal,
                }).catch(() => null)
              : null;

          await new Promise<void>((resolve) => {
            const layerImg = new Image();
            layerImg.crossOrigin = 'anonymous';
            layerImg.onload = () => {
              const drawW = snapDrawW;
              // Для цепочек сохраняем точную глубину свисания (`chainDropScaleY`) даже при fallback без redrape-canvas
              const rawNaturalH =
                (layerImg.naturalHeight / (layerImg.naturalWidth || 1)) * drawW;
              const drawH =
                slot === 'CHAINS' && !snapChainSprite && inst.chainDropScaleY
                  ? rawNaturalH * inst.chainDropScaleY
                  : rawNaturalH;
              const targetX = (inst.xPct / 100) * width;
              const targetY = (inst.yPct / 100) * height;
              const box = computeAnchoredBox(
                0,
                0,
                drawW,
                drawH,
                anchorX,
                anchorY
              );

              ctx.save();
              ctx.globalAlpha = inst.opacity ?? 1;
              ctx.translate(targetX, targetY);
              // Для пусет (гвоздиков) применяем наклон головы/мочки, для подвесок — гравитацию
              const finalRotDeg =
                slot === 'EARRINGS' && earringVisual?.isStud
                  ? (inst.headRollDeg ?? inst.rollDeg)
                  : inst.rollDeg;
              ctx.rotate((finalRotDeg * Math.PI) / 180);
              const flipX =
                slot === 'BRACELETS' && bracelet3dSnapshot
                  ? 1
                  : (inst.perspectiveScaleX ?? 1) *
                    (earringVisual?.mirrorX ? -1 : 1);
              const scaleY =
                slot === 'BRACELETS' && bracelet3dSnapshot
                  ? 1
                  : (inst.perspectiveScaleY ?? 1);
              if (flipX !== 1 || scaleY !== 1) {
                ctx.scale(flipX, scaleY);
              }

              // Мягкая локальная контактная тень строго в зоне соприкосновения с кожей
              if (slot === 'EARRINGS') {
                // 1. Плотная микро-тень в точке прокола мочки (multiply, без резкого контура «наклейки»)
                ctx.save();
                ctx.globalCompositeOperation = 'multiply';
                const contactRadius = Math.max(7, Math.min(16, drawW * 0.34));
                const contactCx = optics.shadowOffsetX * 0.55;
                const contactCy = 1.6;
                const contactGrad = ctx.createRadialGradient(
                  contactCx,
                  contactCy,
                  0,
                  contactCx,
                  contactCy,
                  contactRadius
                );
                contactGrad.addColorStop(
                  0,
                  `rgba(32, 15, 7, ${optics.earPiercingShadowAlpha})`
                );
                contactGrad.addColorStop(
                  0.52,
                  `rgba(32, 15, 7, ${(optics.earPiercingShadowAlpha * 0.36).toFixed(2)})`
                );
                contactGrad.addColorStop(1, 'rgba(32, 15, 7, 0)');
                ctx.fillStyle = contactGrad;
                ctx.beginPath();
                ctx.arc(contactCx, contactCy, contactRadius, 0, Math.PI * 2);
                ctx.fill();

                // 2. Мягкая рассеянная тень за подвеской (или деликатный ободок тени под пусетой)
                const castCx =
                  box.drawX + drawW * 0.5 + optics.shadowOffsetX * (earringVisual?.isStud ? 0.9 : 1.6);
                const castCy = earringVisual?.isStud
                  ? box.drawY + drawH * 0.56 + optics.shadowOffsetY * 0.9
                  : box.drawY + drawH * 0.54 + optics.shadowOffsetY * 1.5;
                const castRx = Math.max(8, drawW * (earringVisual?.isStud ? 0.54 : 0.44));
                const castRy = Math.max(8, drawH * (earringVisual?.isStud ? 0.5 : 0.42));
                ctx.save();
                ctx.translate(castCx, castCy);
                ctx.scale(1, castRy / castRx);
                const castGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, castRx);
                castGrad.addColorStop(
                  0,
                  `rgba(30, 14, 7, ${optics.earCastShadowAlpha})`
                );
                castGrad.addColorStop(
                  0.58,
                  `rgba(30, 14, 7, ${(optics.earCastShadowAlpha * 0.35).toFixed(2)})`
                );
                castGrad.addColorStop(1, 'rgba(30, 14, 7, 0)');
                ctx.fillStyle = castGrad;
                ctx.beginPath();
                ctx.arc(0, 0, castRx, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
                ctx.restore();
              } else if (slot === 'RINGS') {
                // Двухуровневая мягкая контактная multiply-тень строго под нижней кромкой ободка на коже пальца
                // (1-в-1 совпадает с живым экраном STUDIO / PHOTO и убирает ощущение «парящего» кольца)
                const shadowWidthRatio =
                  (inst.ringWrap?.contactShadowWidthPct ?? 86) / 100;
                const shadowOffsetY =
                  inst.ringWrap?.contactShadowOffsetY ?? 0.28;
                const creaseAlpha = Math.min(0.46, optics.contactShadowAlpha * 1.48);
                const castAlpha = Math.min(0.3, optics.contactShadowAlpha * 0.96);

                ctx.save();
                ctx.globalCompositeOperation = 'multiply';

                // 1. Плотная контактная линия-щель вплотную под нижней границей ободка
                const creaseCx = box.drawX + drawW * 0.5 + optics.shadowOffsetX * 0.35;
                const creaseCy =
                  box.drawY +
                  drawH * Math.min(0.92, anchorY + shadowOffsetY) +
                  optics.shadowOffsetY * 0.5;
                const creaseRadius = Math.max(8, drawW * (shadowWidthRatio * 0.47));
                ctx.save();
                ctx.translate(creaseCx, creaseCy);
                ctx.scale(1, 0.16);
                const creaseGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, creaseRadius);
                creaseGrad.addColorStop(
                  0,
                  `rgba(28, 12, 5, ${creaseAlpha.toFixed(2)})`
                );
                creaseGrad.addColorStop(
                  0.62,
                  `rgba(28, 12, 5, ${(creaseAlpha * 0.45).toFixed(2)})`
                );
                creaseGrad.addColorStop(1, 'rgba(28, 12, 5, 0)');
                ctx.fillStyle = creaseGrad;
                ctx.beginPath();
                ctx.arc(0, 0, creaseRadius, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();

                // 2. Мягкая рассеянная тень на коже чуть ниже нижней кромки кольца
                const castCx = box.drawX + drawW * 0.5 + optics.shadowOffsetX * 0.55;
                const castCy =
                  box.drawY +
                  drawH * Math.min(0.98, anchorY + shadowOffsetY + 0.08) +
                  optics.shadowOffsetY * 0.95;
                const castRadius = Math.max(9, drawW * (shadowWidthRatio * 0.5));
                ctx.save();
                ctx.translate(castCx, castCy);
                ctx.scale(1, 0.28);
                const castGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, castRadius);
                castGrad.addColorStop(
                  0,
                  `rgba(32, 15, 7, ${castAlpha.toFixed(2)})`
                );
                castGrad.addColorStop(
                  0.55,
                  `rgba(32, 15, 7, ${(castAlpha * 0.38).toFixed(2)})`
                );
                castGrad.addColorStop(1, 'rgba(32, 15, 7, 0)');
                ctx.fillStyle = castGrad;
                ctx.beginPath();
                ctx.arc(0, 0, castRadius, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();

                ctx.restore();
              } else if (slot !== 'CHAINS' && !(slot === 'BRACELETS' && bracelet3dSnapshot)) {
                const cx = box.drawX + drawW * 0.5 + optics.shadowOffsetX * 0.8;
                const cy =
                  box.drawY +
                  drawH * 0.53 +
                  optics.shadowOffsetY * 0.7;
                const radius = Math.max(14, drawW * 0.44);
                ctx.save();
                ctx.translate(cx, cy);
                ctx.scale(1, slot === 'BROOCH' ? 0.68 : 0.36);
                const skinContactGrad = ctx.createRadialGradient(
                  0,
                  0,
                  0,
                  0,
                  0,
                  radius
                );
                skinContactGrad.addColorStop(
                  0,
                  `rgba(26, 13, 6, ${(optics.contactShadowAlpha * 0.62).toFixed(2)})`
                );
                skinContactGrad.addColorStop(
                  0.55,
                  `rgba(26, 13, 6, ${(optics.contactShadowAlpha * 0.2).toFixed(2)})`
                );
                skinContactGrad.addColorStop(1, 'rgba(26, 13, 6, 0)');
                ctx.fillStyle = skinContactGrad;
                ctx.beginPath();
                ctx.arc(0, 0, radius, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
              }

              if (slot === 'RINGS' && ring3dSnapshot) {
                // Отрисовываем откалиброванный 3D-рендер кольца строго по центру рамки (1-в-1 с Ring3DOverlay)
                ctx.save();
                ctx.filter = optics.canvasFilter;
                ctx.shadowColor = `rgba(24, 11, 5, ${optics.edgeShadowAlpha})`;
                ctx.shadowBlur = 1.6;
                ctx.shadowOffsetX = optics.shadowOffsetX;
                ctx.shadowOffsetY = optics.shadowOffsetY;

                const centerX = box.drawX + box.drawW * 0.5;
                const centerY = box.drawY + box.drawH * 0.5;
                ctx.drawImage(
                  ring3dSnapshot.canvas,
                  centerX - ring3dSnapshot.drawW * 0.5,
                  centerY - ring3dSnapshot.drawH * 0.5,
                  ring3dSnapshot.drawW,
                  ring3dSnapshot.drawH
                );
                ctx.restore();
              } else if (slot === 'BRACELETS' && bracelet3dSnapshot) {
                // Bracelet 3D already integrates adaptive lightExposure & warmth natively in PBR
                // (omitting redundant canvas filter preserves 18K gold hue and CZ highlight headroom)
                ctx.save();
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(
                  bracelet3dSnapshot.canvas,
                  -bracelet3dSnapshot.drawW * 0.5,
                  -bracelet3dSnapshot.drawH * 0.5,
                  bracelet3dSnapshot.drawW,
                  bracelet3dSnapshot.drawH
                );
                ctx.restore();
              } else {
                // Спрайт с локальным Умным светом + едиными параметрами обхвата `inst.ringWrap`
                const enhancedSprite = renderEnhancedJewelrySpriteCanvas({
                  spriteImg: layerImg,
                  drawW: box.drawW,
                  drawH: box.drawH,
                  slot,
                  optics,
                  ringWrap: inst.ringWrap,
                  isRedrapedChain: Boolean(snapChainSprite?.blobUrl),
                  chainDropScaleY: inst.chainDropScaleY,
                });

                if (slot === 'CHAINS') {
                  // Two-layer link-hugging warm skin cast shadow (diffused ambient + tight contact crease)
                  ctx.save();
                  ctx.shadowColor = `rgba(36, 16, 6, ${Math.min(0.2, optics.edgeShadowAlpha * 0.85).toFixed(2)})`;
                  ctx.shadowBlur = 3.2;
                  ctx.shadowOffsetX = optics.shadowOffsetX;
                  ctx.shadowOffsetY = optics.shadowOffsetY + 1.0;
                  ctx.drawImage(
                    enhancedSprite,
                    box.drawX,
                    box.drawY,
                    box.drawW,
                    box.drawH
                  );
                  ctx.restore();

                  ctx.shadowColor = `rgba(32, 14, 5, ${Math.min(0.28, optics.edgeShadowAlpha * 1.15).toFixed(2)})`;
                  ctx.shadowBlur = 1.0;
                  ctx.shadowOffsetX = optics.shadowOffsetX * 0.42;
                  ctx.shadowOffsetY = 1.0;
                } else {
                  ctx.shadowColor = `rgba(24, 11, 5, ${optics.edgeShadowAlpha})`;
                  ctx.shadowBlur = slot === 'EARRINGS' ? 1.8 : 2.4;
                  ctx.shadowOffsetX = optics.shadowOffsetX;
                  ctx.shadowOffsetY = optics.shadowOffsetY;
                }

                ctx.drawImage(
                  enhancedSprite,
                  box.drawX,
                  box.drawY,
                  box.drawW,
                  box.drawH
                );
              }
              ctx.restore();
              resolve();
            };
            layerImg.onerror = () => resolve();
            layerImg.src = primaryUrl;
          });
        }
      }
    }

    // --- ФИРМЕННЫЙ ОВЕРЛЕЙ LOVELOOK НА СНИМКЕ ---
    // 1. Аккуратный верхний левый бейдж LoveLook AR
    ctx.save();
    drawRoundedRect(30, 30, 262, 54, 27);
    ctx.fillStyle = 'rgba(11, 11, 15, 0.72)';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = 'rgba(229, 197, 123, 0.52)';
    ctx.stroke();

    ctx.fillStyle = '#E5C57B';
    ctx.font = '600 24px Georgia, "Times New Roman", serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('LoveLook', 52, 58);

    ctx.fillStyle = 'rgba(245, 242, 236, 0.72)';
    ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(lang === 'UA' ? 'AR ПРИМІРКА' : 'AR ПРИМЕРКА', 174, 58);
    ctx.restore();

    // 2. Нижняя полупрозрачная карточка с названием изделия / комплекта и ценой
    const isMultiSet = !testPackMode && allWornSetEntries.length >= 2;
    const snapTitle = testPackMode
      ? selectedTestItem.name
      : isMultiSet
        ? lang === 'UA'
          ? `Комплект LoveLook · ${allWornSetEntries.length} прикраси`
          : `Комплект LoveLook · ${allWornSetEntries.length} украш.`
        : (activeCatalogProduct?.name ?? 'LoveLook Jewelry');

    const snapChainLengthTag =
      !testPackMode && activeCatalogProduct && getProductWearSlot(activeCatalogProduct) === 'CHAINS'
        ? `${lang === 'UA' ? 'Довжина' : lang === 'EN' ? 'Length' : 'Длина'} ${formatChainLengthLabel(
            getResolvedChainLengthCm(activeCatalogProduct),
            lang
          )}`
        : '';

    const snapSubtitle = testPackMode
      ? 'LoveLook AR Studio'
      : isMultiSet
        ? allWornSetEntries
            .map((e) =>
              e.slot === 'CHAINS' && e.selectedSize
                ? `${e.product.name} (${e.selectedSize})`
                : e.product.name
            )
            .join(' · ')
        : activeCatalogProduct
          ? [
              snapChainLengthTag,
              formatProductCoating(activeCatalogProduct, lang, true),
              formatProductStone(activeCatalogProduct, lang, false),
              formatProductDimensions(activeCatalogProduct, lang, true),
            ]
              .filter(Boolean)
              .join(' • ')
          : '';

    const snapPriceLabel = testPackMode
      ? ''
      : isMultiSet
        ? formatUah(wornSetTotalUah)
        : activeCatalogProduct
          ? formatUah(activeDisplayPriceUah)
          : '';

    // Мягкий нижний градиент, чтобы карточка гармонично вписывалась в кадр
    ctx.save();
    const bottomFade = ctx.createLinearGradient(0, height - 210, 0, height);
    bottomFade.addColorStop(0, 'rgba(10, 10, 13, 0)');
    bottomFade.addColorStop(1, 'rgba(10, 10, 13, 0.78)');
    ctx.fillStyle = bottomFade;
    ctx.fillRect(0, height - 210, width, 210);

    const cardX = 30;
    const cardY = height - 134;
    const cardW = width - 60;
    const cardH = 104;
    drawRoundedRect(cardX, cardY, cardW, cardH, 24);
    ctx.fillStyle = 'rgba(13, 13, 18, 0.84)';
    ctx.fill();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = 'rgba(229, 197, 123, 0.34)';
    ctx.stroke();

    // Правая колонка с ценой
    let priceWidth = 0;
    if (snapPriceLabel) {
      ctx.font = '700 28px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      priceWidth = ctx.measureText(snapPriceLabel).width;
      ctx.fillStyle = '#E5C57B';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(snapPriceLabel, cardX + cardW - 26, cardY + 42);

      ctx.font = '500 13px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillStyle = 'rgba(218, 212, 202, 0.72)';
      ctx.fillText(
        isMultiSet
          ? lang === 'UA'
            ? 'За весь набір'
            : 'За весь комплект'
          : 'LoveLook Boutique',
        cardX + cardW - 26,
        cardY + 72
      );
    }

    // Левая колонка с названием и деталями (с защитой от переполнения ширины)
    const textMaxW = cardW - (priceWidth > 0 ? priceWidth + 80 : 52);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#F5F2EC';
    ctx.font = '600 25px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(fitEllipsisText(snapTitle, textMaxW), cardX + 26, cardY + 40);

    if (snapSubtitle) {
      ctx.fillStyle = 'rgba(210, 194, 162, 0.88)';
      ctx.font = '500 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(
        fitEllipsisText(snapSubtitle, textMaxW),
        cardX + 26,
        cardY + 72
      );
    }
    ctx.restore();

    const dataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );

    const fileName = `lovelook-tryon-${Date.now()}.png`;
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : '';
    const shareTitle = `${snapTitle} — LoveLook`;
    const shareText = snapPriceLabel
      ? lang === 'UA'
        ? `Приміряла у LoveLook: ${snapTitle} (${snapPriceLabel}). Як тобі?`
        : `Примерила в LoveLook: ${snapTitle} (${snapPriceLabel}). Как тебе?`
      : `LoveLook AR: ${snapTitle}`;

    return { canvas, blob, dataUrl, fileName, shareTitle, shareText, shareUrl };
  };

  const triggerPngDownload = (dataUrl: string, fileName: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    a.click();
  };

  const handleDownloadSnapshot = async () => {
    if (snapshotBusy) return;
    setSnapshotBusy(true);
    try {
      const rendered = await renderBrandedSnapshot();
      if (!rendered) return;
      triggerPngDownload(rendered.dataUrl, rendered.fileName);
      onNotify?.(
        lang === 'UA'
          ? 'Знімок LoveLook збережено'
          : 'Снимок LoveLook сохранён'
      );
    } finally {
      setSnapshotBusy(false);
    }
  };

  // Быстрый «Поделиться»: Web Share API с файлом -> Web Share со ссылкой -> fallback скачивание + копирование ссылки
  const handleShareSnapshot = async () => {
    if (snapshotBusy) return;
    setSnapshotBusy(true);
    try {
      const rendered = await renderBrandedSnapshot();
      if (!rendered) return;

      const nav = typeof navigator !== 'undefined' ? navigator : null;
      const shareFile = rendered.blob
        ? new File([rendered.blob], rendered.fileName, { type: 'image/png' })
        : null;

      // 1. Предпочитаем нативный Web Share с изображением (отлично работает на iOS/Android PWA)
      if (
        nav &&
        typeof nav.share === 'function' &&
        shareFile &&
        typeof nav.canShare === 'function' &&
        nav.canShare({ files: [shareFile] })
      ) {
        try {
          await nav.share({
            files: [shareFile],
            title: rendered.shareTitle,
            text: rendered.shareText,
            url: rendered.shareUrl || undefined,
          });
          onNotify?.(
            lang === 'UA'
              ? 'Образ LoveLook надіслано'
              : 'Образ LoveLook отправлен'
          );
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          // Продолжаем к следующему fallback-сценарию
        }
      }

      // 2. Fallback: Web Share со ссылкой и подписью + сохраняем фото на устройство
      if (nav && typeof nav.share === 'function') {
        try {
          triggerPngDownload(rendered.dataUrl, rendered.fileName);
          await nav.share({
            title: rendered.shareTitle,
            text: rendered.shareText,
            url: rendered.shareUrl || undefined,
          });
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
        }
      }

      // 3. Десктопный / iframe fallback: скачиваем фирменный PNG и копируем текст со ссылкой в буфер обмена
      triggerPngDownload(rendered.dataUrl, rendered.fileName);
      let copied = false;
      try {
        const clipboardText = rendered.shareUrl
          ? `${rendered.shareText}\n${rendered.shareUrl}`
          : rendered.shareText;
        if (nav?.clipboard?.writeText) {
          await nav.clipboard.writeText(clipboardText);
          copied = true;
        }
      } catch {
        copied = false;
      }

      onNotify?.(
        copied
          ? lang === 'UA'
            ? 'Знімок збережено, посилання скопійовано!'
            : 'Снимок сохранён, ссылка скопирована!'
          : lang === 'UA'
            ? 'Знімок збережено — можна надіслати друзям'
            : 'Снимок сохранён — можно отправить друзьям'
      );
    } finally {
      setSnapshotBusy(false);
    }
  };

  return (
    <div className={onDraftRender ? "relative h-full w-full overflow-hidden select-none" : "relative w-full h-[calc(100dvh-54px)] md:h-[calc(100vh-5.5rem)] md:max-w-[540px] md:mx-auto md:my-2 md:rounded-[32px] md:border md:border-[#DDD4C4] dark:md:border-[#24232C] md:shadow-xl dark:md:shadow-none overflow-hidden bg-[#0A0A0D] select-none"}>
      {/* Full-Bleed Live Stage */}
      <div
        ref={stageRef}
        onPointerDownCapture={handleStagePointerDownCapture}
        onPointerMoveCapture={handleStagePointerMoveCapture}
        onPointerUpCapture={handleStagePointerEndCapture}
        onPointerCancelCapture={handleStagePointerEndCapture}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onWheel={handleStageWheel}
        style={
          isStudioHandMode
            ? {
                background:
                  'radial-gradient(ellipse at 50% 38%, #9B8A78 0%, #897867 56%, #6F6051 100%)',
              }
            : undefined
        }
        className={`absolute inset-0 w-full h-full touch-none ${
          stageZoom > 1.02 || isStudioHandMode
            ? 'cursor-grab active:cursor-grabbing'
            : ''
        }`}
      >
        {/* Zoomable & Pannable Scene Container (Background + AR Layers locked together) */}
        <div
          style={{
            transform: `translate3d(${stagePan.x}px, ${stagePan.y}px, 0) scale(${stageZoom})`,
            transformOrigin: '50% 50%',
          }}
          className={`absolute inset-0 w-full h-full will-change-transform ${
            isStageGesturing ? '' : 'transition-transform duration-300 ease-out'
          }`}
        >
        {/* Background: Uploaded User Photo (or dimmed reference backdrop while waiting for user photo) */}
        {sourceMode === 'PHOTO' && uploadedPhoto && (
          <img
            ref={photoBgImgRef}
            src={uploadedPhoto}
            alt="User try-on photo"
            referrerPolicy="no-referrer"
            onLoad={(e) => sampleAmbientFromSource(e.currentTarget, 50, 44, false)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        {sourceMode === 'PHOTO' && !uploadedPhoto && (
          <div className="absolute inset-0 w-full h-full overflow-hidden">
            <img
              src={photoExampleThumbSrc}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className={`w-full h-full object-cover transition-opacity duration-200 ${
                photoGuideTab === 'NECK'
                  ? 'object-top opacity-32'
                  : 'object-center opacity-25 blur-[1px]'
              }`}
            />
            <div className="absolute inset-0 bg-gradient-to-b from-black/52 via-black/38 to-[#0A0A0D]/88" />
          </div>
        )}

        {/* Background: Photorealistic Editorial Studio Model */}
        {sourceMode === 'STUDIO' &&
          (studioPreset === 'HAND' ? (
            <img
              ref={studioBgImgRef}
              src={STUDIO_MODEL_IMAGES.HAND}
              alt="HAND"
              onError={() => onDraftRender?.('error')}
              decoding="async"
              fetchPriority="high"
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                sampleAmbientFromSource(e.currentTarget, 55, 36, false);
                refreshStudioWristSilhouette(
                  e.currentTarget,
                  stageRef.current?.clientWidth || stageSize.width,
                  stageRef.current?.clientHeight || stageSize.height
                );
              }}
              style={{
                objectPosition: `${Math.round(STUDIO_HAND_OBJECT_POS_X * 100)}% ${Math.round(STUDIO_HAND_OBJECT_POS_Y * 100)}%`,
              }}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <img
              ref={studioBgImgRef}
              src={STUDIO_MODEL_IMAGES[studioPreset]}
              alt={studioPreset}
              decoding="async"
              fetchPriority="high"
              referrerPolicy="no-referrer"
              onLoad={(e) =>
                sampleAmbientFromSource(
                  e.currentTarget,
                  studioPreset === 'DECOLLETE' ? 50.6 : 71.6,
                  studioPreset === 'DECOLLETE' ? 22.4 : 31.8,
                  false
                )
              }
              className="absolute inset-0 w-full h-full object-cover object-top"
            />
          ))}

        {/* AR Jewelry Overlay Layers (Exact anchor_x / anchor_y + MediaPipe dual-ear & mm scaling) */}
        {sourceMode === 'PHOTO' && !uploadedPhoto ? null : testPackMode ? (
          <div
            onPointerDown={(e) => handleLayerPointerDown('TEST', null, e)}
            onPointerMove={handleLayerPointerMove}
            onPointerUp={handleLayerPointerUp}
            onPointerCancel={handleLayerPointerUp}
            style={{
              left: `${testTransform.x + testTransform.fitOffsetX}%`,
              top: `${testTransform.y + testTransform.fitOffsetY}%`,
              transform: `translate(-50%, -50%) scale(${testTransform.scale}) rotate(${testTransform.rotationDeg}deg)`,
            }}
            className="absolute z-10 cursor-grab active:cursor-grabbing"
          >
            <div
              className={
                selectedTestItem.category === 'EARRINGS' ||
                selectedTestItem.category === 'PENDANTS'
                  ? 'll-pendulum-sway'
                  : undefined
              }
            >
              <JewelryARVector
                styleType={selectedTestItem.vectorStyle}
                finish={selectedTestItem.finish}
                className="w-40 h-40 sm:w-48 sm:h-48"
              />
            </div>
          </div>
        ) : (
          visibleWornEntries.flatMap(({ slot, product }) => {
            const contract = product.arContract;
            const rawSpriteSrc =
              arUrls(product)[0];
            const validLayer =
              arValidity[product.id] === 'valid' && Boolean(rawSpriteSrc);
            if (!validLayer || !contract) return [];

            const isBraceletSlot = slot === 'BRACELETS';
            const isEarringSlot = slot === 'EARRINGS';
            const isRingSlot = slot === 'RINGS';
            const braceletVisual = isBraceletSlot
              ? getResolvedBraceletVisual(product, rawSpriteSrc)
              : null;
            const ringVisual = isRingSlot
              ? getResolvedRingVisual(product, rawSpriteSrc)
              : null;

            const tr = getSlotTransform(slot, product, studioPreset);

            const placements = resolveSlotInstances(
              slot,
              product,
              tr,
              stageSize.width,
              stageSize.height
            );

            const baseOcclusionMask =
              isBraceletSlot || isEarringSlot || isRingSlot || slot === 'CHAINS'
                ? undefined
                : contract.occlusion.mode === 'neck_edges'
                  ? `linear-gradient(90deg, transparent 0%, black ${Math.round(
                      contract.occlusion.edgeFade * 100
                    )}%, black ${
                      100 - Math.round(contract.occlusion.edgeFade * 100)
                    }%, transparent 100%)`
                  : undefined;

            const isDraggingThis = draggingSlot === slot;

            // Для колец гарантируем строго один экземпляр — никакого наложения дублей
            const placementsToRender = isRingSlot
              ? placements.slice(0, 1)
              : placements;

            return placementsToRender.map((inst) => {
              const earringVisual = isEarringSlot
                ? getResolvedEarringVisual(
                    product,
                    rawSpriteSrc,
                    inst.side ?? 'L'
                  )
                : null;
              const chainVisual =
                slot === 'CHAINS' && inst.chainTargetAspect
                  ? getResolvedChainVisual(
                      product,
                      rawSpriteSrc,
                      inst.chainTargetAspect,
                      inst.chainLengthCm ?? getResolvedChainLengthCm(product),
                      inst.chainNeckYaw ?? 0,
                      inst.chainApexOffsetX ?? 0
                    )
                  : null;
              const spriteSrc =
                braceletVisual?.spriteUrl ||
                ringVisual?.spriteUrl ||
                earringVisual?.spriteUrl ||
                chainVisual?.spriteUrl ||
                rawSpriteSrc;
              const useBracelet3D = isBraceletSlot && isBracelet3DWebGLAvailable() && !(onDraftRender && bracelet2DFallbackActive);
              const isLayerPending =
                (!useBracelet3D && Boolean(braceletVisual?.isPending)) ||
                Boolean(ringVisual?.isPending) ||
                Boolean(earringVisual?.isPending);
              const defaultAnchorY =
                slot === 'RINGS' || slot === 'BRACELETS' ? 0.5 : 0.15;
              const anchorX = useBracelet3D
                ? 0.5
                : (braceletVisual?.anchorX ??
                  ringVisual?.anchorX ??
                  earringVisual?.anchorX ??
                  chainVisual?.anchorX ??
                  product.anchorX ??
                  contract.anchors.attachPoint.x ??
                  0.5);
              const anchorY = useBracelet3D
                ? 0.5
                : (braceletVisual?.anchorY ??
                  ringVisual?.anchorY ??
                  earringVisual?.anchorY ??
                  chainVisual?.anchorY ??
                  inst.chainAnchorY ??
                  product.anchorY ??
                  contract.anchors.attachPoint.y ??
                  defaultAnchorY);

              // GPU-composited pendulum sway amplitude (0 when studs or non-pendulum pieces)
              const earringSwayGain =
                isEarringSlot && !earringVisual?.isStud
                  ? Math.max(
                      0.65,
                      Math.min(1, ((earringVisual?.spriteAspect ?? 1.8) - 0.8) * 0.35)
                    )
                  : 0;
              const swayAmpDeg = isEarringSlot
                ? earringVisual?.isStud
                  ? 0
                  : 1.1 * earringSwayGain
                : contract.physics?.enabled && contract.physics.mode === 'PENDULUM'
                  ? 1.1
                  : 0;
              const baseRotDeg =
                isEarringSlot && earringVisual?.isStud
                  ? (inst.headRollDeg ?? inst.rollDeg)
                  : inst.rollDeg;

              const optics = buildAdaptiveJewelryOptics({
                slot,
                ambient: ambientLighting,
                contractBrightness: contract.optics.brightness,
                contractContrast: contract.optics.contrast,
                contractSaturation: contract.optics.saturation,
                smartLight: smartLightEnabled,
              });
              const opticsFilter = optics.cssFilter;

              const scaleXFactor = useBracelet3D
                ? 1
                : (inst.perspectiveScaleX ?? 1) *
                  (earringVisual?.mirrorX ? -1 : 1);
              // Immediate zero-latency vertical drape (`chainDropScaleY`) when raw sprite is shown;
              // once crisp redraped PNG is ready, aspect is baked in so vertical scale stays 1.0.
              const chainFallbackDropY =
                slot === 'CHAINS' && !chainVisual?.isRedraped
                  ? (inst.chainDropScaleY ?? 1)
                  : 1;
              const scaleYFactor = useBracelet3D
                ? 1
                : (inst.perspectiveScaleY ?? 1) * chainFallbackDropY;
              // Narrow fixed 4–5% top-tip feather ONLY when raw sprite is shown (redraped canvas already bakes it
              // with non-stretching height so chain links stay sharp right up to the neck/shoulder edge).
              const chainRawFadePct = Number(
                Math.max(2.0, Math.min(6.2, 4.8 / Math.max(1, chainFallbackDropY))).toFixed(2)
              );
              const occlusionMask =
                slot === 'CHAINS'
                  ? chainVisual?.isRedraped
                    ? undefined
                    : `linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.55) ${(chainRawFadePct * 0.45).toFixed(2)}%, black ${chainRawFadePct}%, black 100%)`
                  : baseOcclusionMask;
              const layerOpacity = isLayerPending ? 0 : (inst.opacity ?? 1);

              return (
                <div
                  key={
                    isRingSlot
                      ? 'RINGS_3D_STAGE'
                      : useBracelet3D
                        ? 'BRACELETS_3D_STAGE'
                        : `${slot}_${product.id}_${inst.keySuffix}`
                  }
                  onPointerDown={(e) => handleLayerPointerDown(slot, product, e)}
                  onPointerMove={handleLayerPointerMove}
                  onPointerUp={handleLayerPointerUp}
                  onPointerCancel={handleLayerPointerUp}
                  style={{
                    left: `${inst.xPct}%`,
                    top: `${inst.yPct}%`,
                    width: `${inst.widthPx.toFixed(1)}px`,
                    transformOrigin: `${anchorX * 100}% ${anchorY * 100}%`,
                    transform: `translate(${-anchorX * 100}%, ${-anchorY * 100}%) rotate(${baseRotDeg.toFixed(2)}deg) scale(${(inst.scale * scaleXFactor).toFixed(4)}, ${(inst.scale * scaleYFactor).toFixed(4)})`,
                    opacity: layerOpacity,
                  }}
                  className={`absolute z-10 cursor-grab active:cursor-grabbing transition-[opacity,box-shadow] duration-150 ${
                    isDraggingThis
                      ? 'drop-shadow-[0_0_14px_rgba(229,197,123,0.58)]'
                      : ''
                  }`}
                >
                  {/* Двухуровневая мягкая multiply-тень строго за мочкой и подвеской (без эффекта «наклейки») */}
                  {isEarringSlot ? (
                    <>
                      {/* 1. Контактная микро-тень в точке прокола мочки уха */}
                      <div
                        aria-hidden="true"
                        style={{
                          left: `${anchorX * 100}%`,
                          top: `${anchorY * 100}%`,
                          transform: `translate(calc(-50% + ${(optics.shadowOffsetX * 0.55).toFixed(1)}px), -34%)`,
                          width: `${Math.max(9, Math.min(16, inst.widthPx * 0.34)).toFixed(1)}px`,
                          height: `${Math.max(9, Math.min(16, inst.widthPx * 0.34)).toFixed(1)}px`,
                          background: `radial-gradient(circle, rgba(32,15,7,${optics.earPiercingShadowAlpha}) 0%, rgba(32,15,7,${(optics.earPiercingShadowAlpha * 0.36).toFixed(2)}) 52%, transparent 78%)`,
                          mixBlendMode: 'multiply',
                          filter: 'blur(1.2px)',
                        }}
                        className="pointer-events-none absolute rounded-full"
                      />
                      {/* 2. Мягкая рассеянная падающая тень позади серьги (направление зависит от света сцены) */}
                      <div
                        aria-hidden="true"
                        style={{
                          left: '50%',
                          top: earringVisual?.isStud ? '56%' : '54%',
                          transform: `translate(calc(-50% + ${(optics.shadowOffsetX * (earringVisual?.isStud ? 0.9 : 1.6)).toFixed(1)}px), calc(-50% + ${(optics.shadowOffsetY * (earringVisual?.isStud ? 0.9 : 1.5)).toFixed(1)}px))`,
                          width: earringVisual?.isStud ? '96%' : '82%',
                          height: earringVisual?.isStud ? '90%' : '76%',
                          background: `radial-gradient(ellipse at center, rgba(30,14,7,${optics.earCastShadowAlpha}) 0%, rgba(30,14,7,${(optics.earCastShadowAlpha * 0.35).toFixed(2)}) 58%, transparent 82%)`,
                          mixBlendMode: 'multiply',
                          filter: earringVisual?.isStud ? 'blur(1.6px)' : 'blur(3px)',
                        }}
                        className="pointer-events-none absolute rounded-full"
                      />
                    </>
                  ) : isBraceletSlot && !useBracelet3D ? (
                    /* 2D fallback contact shadow (3D Bracelet 2.0 renders curved wrist-hugging shadows inside WebGL) */
                    <>
                      <div
                        aria-hidden="true"
                        style={{
                          left: '50%',
                          top: '59%',
                          transform: `translate(calc(-50% + ${(optics.shadowOffsetX * 0.45).toFixed(1)}px), calc(-50% + ${(optics.shadowOffsetY * 0.6).toFixed(1)}px))`,
                          width: '94%',
                          height: '22%',
                          background: `radial-gradient(ellipse at center, rgba(30,14,7,${Math.min(0.34, optics.contactShadowAlpha * 1.05).toFixed(2)}) 0%, rgba(30,14,7,${Math.min(0.16, optics.contactShadowAlpha * 0.5).toFixed(2)}) 52%, transparent 82%)`,
                          mixBlendMode: 'multiply',
                          filter: 'blur(2.2px)',
                        }}
                        className="pointer-events-none absolute rounded-full"
                      />
                      <div
                        aria-hidden="true"
                        style={{
                          left: '50%',
                          top: '67%',
                          transform: `translate(calc(-50% + ${(optics.shadowOffsetX * 0.65).toFixed(1)}px), calc(-50% + ${(optics.shadowOffsetY * 0.9).toFixed(1)}px))`,
                          width: '82%',
                          height: '30%',
                          background: `radial-gradient(ellipse at center, rgba(30,14,7,${Math.min(0.18, optics.contactShadowAlpha * 0.58).toFixed(2)}) 0%, transparent 78%)`,
                          mixBlendMode: 'multiply',
                          filter: 'blur(4px)',
                        }}
                        className="pointer-events-none absolute rounded-full"
                      />
                    </>
                  ) : isBraceletSlot && useBracelet3D ? null : isRingSlot ? (
                    /* Двухуровневая мягкая контактная тень под нижней границей ободка строго на ширину кожи пальца (1-в-1 со снимком) */
                    <>
                      {/* 1. Плотная контактная тень прилегания металла к коже под нижней кромкой */}
                      <div
                        aria-hidden="true"
                        style={{
                          left: '50%',
                          top: `${(Math.min(0.92, anchorY + (inst.ringWrap?.contactShadowOffsetY ?? 0.28)) * 100).toFixed(1)}%`,
                          transform: `translate(calc(-50% + ${(optics.shadowOffsetX * 0.35).toFixed(1)}px), calc(-50% + ${(optics.shadowOffsetY * 0.5).toFixed(1)}px))`,
                          width: `${((inst.ringWrap?.contactShadowWidthPct ?? 86) * 0.94).toFixed(1)}%`,
                          height: '16%',
                          background: `radial-gradient(ellipse at center, rgba(28,12,5,${Math.min(0.46, optics.contactShadowAlpha * 1.48).toFixed(2)}) 0%, rgba(28,12,5,${Math.min(0.21, optics.contactShadowAlpha * 0.66).toFixed(2)}) 62%, transparent 86%)`,
                          mixBlendMode: 'multiply',
                          filter: 'blur(1.2px)',
                        }}
                        className="pointer-events-none absolute rounded-full"
                      />
                      {/* 2. Мягкая рассеянная падающая тень на коже чуть ниже нижней кромки кольца */}
                      <div
                        aria-hidden="true"
                        style={{
                          left: '50%',
                          top: `${(Math.min(0.98, anchorY + (inst.ringWrap?.contactShadowOffsetY ?? 0.28) + 0.08) * 100).toFixed(1)}%`,
                          transform: `translate(calc(-50% + ${(optics.shadowOffsetX * 0.55).toFixed(1)}px), calc(-50% + ${(optics.shadowOffsetY * 0.95).toFixed(1)}px))`,
                          width: `${(inst.ringWrap?.contactShadowWidthPct ?? 86).toFixed(1)}%`,
                          height: '28%',
                          background: `radial-gradient(ellipse at center, rgba(32,15,7,${Math.min(0.3, optics.contactShadowAlpha * 0.96).toFixed(2)}) 0%, rgba(32,15,7,${Math.min(0.12, optics.contactShadowAlpha * 0.36).toFixed(2)}) 55%, transparent 84%)`,
                          mixBlendMode: 'multiply',
                          filter: 'blur(2.8px)',
                        }}
                        className="pointer-events-none absolute rounded-full"
                      />
                    </>
                  ) : slot !== 'CHAINS' ? (
                    <div
                      aria-hidden="true"
                      style={{
                        left: '50%',
                        top: '53%',
                        transform: `translate(calc(-50% + ${(optics.shadowOffsetX * 0.8).toFixed(1)}px), calc(-50% + ${(optics.shadowOffsetY * 0.7).toFixed(1)}px))`,
                        width: '78%',
                        height: slot === 'BROOCH' ? '64%' : '36%',
                        background: `radial-gradient(ellipse at center, rgba(26,13,6,${(optics.contactShadowAlpha * 0.62).toFixed(2)}) 0%, rgba(26,13,6,${(optics.contactShadowAlpha * 0.2).toFixed(2)}) 54%, transparent 78%)`,
                        mixBlendMode: 'multiply',
                        filter: 'blur(2px)',
                      }}
                      className="pointer-events-none absolute rounded-full"
                    />
                  ) : null}

                  {!isRingSlot && !useBracelet3D && contract.layers.back && (
                    <img
                      src={contract.layers.back}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="absolute inset-0 w-full h-auto pointer-events-none opacity-80"
                    />
                  )}

                  {isRingSlot ? (
                    <div className="relative w-full">
                      {/* Строго один аккуратный 3D-слой кольца (Three.js) с безопасным 2D-fallback при отсутствии WebGL */}
                      <Ring3DOverlay
                        spriteUrl={spriteSrc}
                        ringWidthPx={inst.widthPx}
                        fingerWidthPx={
                          inst.ringWrap?.fingerWidthPx ?? inst.widthPx * 0.95
                        }
                        spriteAspect={ringVisual?.spriteAspect ?? 0.65}
                        anchorY={anchorY}
                        rollDeg={inst.rollDeg}
                        perspectiveScaleX={inst.perspectiveScaleX ?? 1}
                        metalFinishHint={resolveRingMetalFinishHint(product)}
                        lightAngleDeg={-ambientLighting.lightBiasX * 55 - 24}
                        lightExposure={
                          1.02 +
                          (ambientLighting.luma - 0.55) * 0.42 +
                          (smartLightEnabled ? 0.06 : 0)
                        }
                        lightWarmth={ambientLighting.warmth * 2.2}
                        cssFilter={opticsFilter}
                      />
                    </div>
                  ) : useBracelet3D ? (() => {
                    const liveWristSilhouette =
                      sourceMode === 'PHOTO'
                        ? (lastTrackedLandmarksRef.current.hand?.wristSilhouette ?? null)
                        : studioPreset === 'HAND'
                          ? studioWristSilhouette
                          : null;
                    const liveUseMask =
                      liveWristSilhouette &&
                      liveWristSilhouette.confidence >= 0.28 &&
                      liveWristSilhouette.maskCanvas &&
                      liveWristSilhouette.measuredWristWidthPx > 16 &&
                      Math.abs(tr.fitOffsetX) < 4 &&
                      Math.abs(tr.fitOffsetY) < 6;
                    return (
                      <div className="relative w-full">
                        {/* LoveLook Hybrid AR — Bracelet 2.1: true 3D elliptical wrap + dual-stage wrist occlusion */}
                        <Bracelet3DOverlay
                          productId={product.id}
                          productSku={product.ourSku}
                          spriteUrl={rawSpriteSrc}
                          savedBaseAngleDeg={product.baseAngleDeg ?? 0}
                          braceletWidthPx={inst.widthPx}
                          wristWidthPx={
                            inst.braceletWrap?.wristWidthPx ?? inst.widthPx / 1.055
                          }
                          clearanceRatio={inst.braceletWrap?.clearanceRatio}
                          wristYawDeg={inst.braceletWrap?.wristYawDeg ?? 0}
                          wristPitchDeg={inst.braceletWrap?.wristPitchDeg}
                          wristDepthRatio={inst.braceletWrap?.wristDepthRatio}
                          topWidthRatio={inst.braceletWrap?.topWidthRatio}
                          bottomWidthRatio={inst.braceletWrap?.bottomWidthRatio}
                          rollDeg={inst.rollDeg}
                          bandWidthMm={product.widthMm}
                          pxPerMm={inst.braceletWrap?.pxPerMm}
                          metalFinishHint={resolveRingMetalFinishHint(product)}
                          lightAngleDeg={-ambientLighting.lightBiasX * 55 - 24}
                          lightExposure={
                            1.02 +
                            (ambientLighting.luma - 0.55) * 0.42 +
                            (smartLightEnabled ? 0.06 : 0)
                          }
                          lightWarmth={ambientLighting.warmth * 2.2}
                          wristMaskCanvas={
                            liveUseMask ? liveWristSilhouette.maskCanvas : null
                          }
                          wristMaskWidthRatio={
                            liveUseMask
                              ? liveWristSilhouette.patchStageW /
                                liveWristSilhouette.measuredWristWidthPx
                              : null
                          }
                          wristMaskHeightRatio={
                            liveUseMask
                              ? liveWristSilhouette.patchStageH /
                                liveWristSilhouette.measuredWristWidthPx
                              : null
                          }
                          zoomScale={Math.max(1, stageZoom) * Math.max(1, inst.scale)}
                          calibration={braceletCal}
                          fallback2DSpriteUrl={braceletVisual?.spriteUrl || rawSpriteSrc}
                          onFidelityValidated={onDraftFidelity}
                          onReady={() => onDraftRender?.('3D')}
                          onFallback2D={() => setBracelet2DFallbackActive(true)}
                        />
                      </div>
                    );
                  })() : (
                    <div
                      className={`relative w-full ${swayAmpDeg > 0 ? 'll-pendulum-sway' : ''}`}
                      style={
                        swayAmpDeg > 0
                          ? ({
                              transformOrigin: `${anchorX * 100}% ${anchorY * 100}%`,
                              '--ll-sway-deg': `${swayAmpDeg.toFixed(2)}deg`,
                            } as React.CSSProperties)
                          : undefined
                      }
                    >
                      <img
                        src={spriteSrc}
                        onLoad={() => onDraftRender?.('2D')}
                        onError={() => onDraftRender?.('error')}
                        alt={product.name}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        style={{
                          filter: opticsFilter,
                          ...(!isBraceletSlot && !isEarringSlot && occlusionMask
                            ? {
                                WebkitMaskImage: occlusionMask,
                                maskImage: occlusionMask,
                              }
                            : {}),
                        }}
                        className="relative block w-full h-auto pointer-events-none"
                      />

                      {/* Soft cylindrical edge-wrap light rolloff on bracelet outer rims */}
                      {isBraceletSlot && (
                        <div
                          aria-hidden="true"
                          style={{
                            background:
                              'linear-gradient(90deg, rgba(42,22,8,0.28) 0%, rgba(42,22,8,0.11) 10%, transparent 22%, transparent 78%, rgba(42,22,8,0.11) 90%, rgba(42,22,8,0.3) 100%)',
                            mixBlendMode: 'multiply',
                            WebkitMaskImage: `url("${spriteSrc}")`,
                            maskImage: `url("${spriteSrc}")`,
                            WebkitMaskSize: '100% 100%',
                            maskSize: '100% 100%',
                            WebkitMaskRepeat: 'no-repeat',
                            maskRepeat: 'no-repeat',
                          }}
                          className="pointer-events-none absolute inset-0"
                        />
                      )}

                      {/* Деликатное направленное освещение серёг строго по силуэту (убирает эффект «наклейки») */}
                      {isEarringSlot && optics.earAmbientGradientCss && (
                        <div
                          aria-hidden="true"
                          style={{
                            background: optics.earAmbientGradientCss,
                            mixBlendMode: 'soft-light',
                            WebkitMaskImage: `url("${spriteSrc}")`,
                            maskImage: `url("${spriteSrc}")`,
                            WebkitMaskSize: '100% 100%',
                            maskSize: '100% 100%',
                            WebkitMaskRepeat: 'no-repeat',
                            maskRepeat: 'no-repeat',
                          }}
                          className="pointer-events-none absolute inset-0"
                        />
                      )}

                      {/* Local zero-latency Smart Light directional metallic sheen (masked strictly to sprite silhouette) */}
                      {optics.sheenAlpha > 0 && (
                        <div
                          aria-hidden="true"
                          style={{
                            background: optics.sheenGradientCss,
                            mixBlendMode: 'soft-light',
                            WebkitMaskImage: `url("${spriteSrc}")`,
                            maskImage: `url("${spriteSrc}")`,
                            WebkitMaskSize: '100% 100%',
                            maskSize: '100% 100%',
                            WebkitMaskRepeat: 'no-repeat',
                            maskRepeat: 'no-repeat',
                          }}
                          className="pointer-events-none absolute inset-0"
                        />
                      )}
                    </div>
                  )}

                  {!isRingSlot && !useBracelet3D && contract.layers.secondary && (
                    <img
                      src={contract.layers.secondary}
                      alt=""
                      referrerPolicy="no-referrer"
                      style={{ filter: opticsFilter }}
                      className="absolute inset-0 w-full h-auto pointer-events-none"
                    />
                  )}
                </div>
              );
            });
          })
        )}
        </div>

        {/* Subtle Semi-Transparent Pose Silhouette Overlay in PHOTO mode (DOM-only, never exported in snapshots) */}
        {sourceMode === 'PHOTO' && showPhotoSilhouette && !cleanView && !cameraCaptureOpen && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center overflow-hidden transition-opacity duration-200"
            style={{ opacity: uploadedPhoto ? 0.26 : 0.62 }}
          >
            {renderPoseSilhouetteSvg(
              photoGuideTab,
              photoGuideAccentSlot,
              photoGuideTab === 'NECK'
                ? 'w-full h-full'
                : 'w-[84%] max-w-[350px] h-auto max-h-[74%]'
            )}
          </div>
        )}

        {/* Single Clean Action Dock + Pose Hint when PHOTO stage has no photo yet (catalog tray is hidden until photo is ready) */}
        {isPhotoPrepState && !cleanView && !cameraCaptureOpen && (
          <div className="absolute inset-x-4 bottom-5 z-20 flex flex-col items-center gap-2.5 pointer-events-none">
            <p className="max-w-[320px] px-3.5 py-1.5 rounded-2xl bg-black/58 backdrop-blur-md border border-[#E5C57B]/25 text-[11px] leading-snug text-center text-[#F5E7C4]/95 shadow-lg">
              {t(
                lang,
                photoGuideTab === 'HAND'
                  ? 'photoGuideHandPoseCaption'
                  : 'photoGuideNeckPoseCaption'
              )}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pointer-events-auto">
              <button
                type="button"
                onClick={() => openCameraCapture()}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-full bg-[#E5C57B] hover:bg-[#EDD28F] text-[#14120E] text-xs font-semibold shadow-xl transition-colors"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>{t(lang, 'photoCaptureTakeCta')}</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-full bg-black/72 hover:bg-black/86 backdrop-blur-md border border-white/22 text-[#F5F2EC] text-xs font-medium shadow-xl transition-colors"
              >
                <ImageIcon className="w-4 h-4 text-[#E5C57B] shrink-0" />
                <span>{t(lang, 'photoCaptureGalleryCta')}</span>
              </button>
            </div>
          </div>
        )}

        {!onDraftRender && <>
        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/52 via-black/14 to-transparent" />
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t transition-all duration-200 ${
            bottomTrayHidden || cleanView || isPhotoPrepState
              ? 'h-20 from-black/55 via-black/14 to-transparent'
              : productCardCollapsed
                ? 'h-32 from-black/75 via-black/22 to-transparent'
                : 'h-48 from-black/82 via-black/32 to-transparent'
          }`}
        />
        </>}
      </div>

      {/* Floating Compact Stage Zoom Controls (Right Side) */}
      {!cameraCaptureOpen && !isPhotoPrepState && (
      <div
        className={`absolute right-2 z-20 flex flex-col items-center gap-1 pointer-events-auto transition-all duration-200 ${
          cleanView
            ? 'top-11'
            : !testPackMode && activeSlot === 'RINGS'
              ? 'top-[128px]'
              : !testPackMode &&
                  activeChainLengthMeta &&
                  (sourceMode === 'PHOTO' || studioPreset !== 'HAND')
                ? 'top-[150px]'
                : 'top-[102px]'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            const cur = stageZoomRef.current;
            const step = isStudioHandMode && cur < 0.98 ? 0.3 : 0.35;
            const next =
              isStudioHandMode && cur < 0.98 && cur + step >= 0.94
                ? 1
                : cur + step;
            applyStageZoom(next);
          }}
          disabled={stageZoom >= 2.39}
          aria-label={lang === 'UA' ? 'Збільшити' : 'Увеличить'}
          title={lang === 'UA' ? 'Збільшити' : 'Увеличить'}
          className="w-7 h-7 rounded-full bg-black/52 backdrop-blur-md border border-white/15 flex items-center justify-center text-[#F5F2EC] hover:border-[#E5C57B] hover:text-[#E5C57B] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>

        {Math.abs(stageZoom - getDefaultStageView().zoom) > 0.04 && (
          <button
            type="button"
            onClick={resetStageZoom}
            aria-label={lang === 'UA' ? 'Скинути масштаб' : 'Сбросить масштаб'}
            title={lang === 'UA' ? 'Скинути масштаб' : 'Сбросить масштаб'}
            className="px-1.5 py-0.5 rounded-full bg-[#E5C57B] text-[#14120E] text-[9px] font-bold tabular-nums leading-tight shadow-sm hover:bg-[#F0D594] transition-colors"
          >
            {stageZoom.toFixed(1)}×
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            const cur = stageZoomRef.current;
            const step = isStudioHandMode && cur <= 1.05 ? 0.24 : 0.35;
            const next =
              cur > 1.05 && cur - step <= 1.08 ? 1 : cur - step;
            applyStageZoom(next);
          }}
          disabled={stageZoom <= stageMinZoom + 0.02}
          aria-label={lang === 'UA' ? 'Зменшити' : 'Уменьшить'}
          title={lang === 'UA' ? 'Зменшити' : 'Уменьшить'}
          className="w-7 h-7 rounded-full bg-black/52 backdrop-blur-md border border-white/15 flex items-center justify-center text-[#F5F2EC] hover:border-[#E5C57B] hover:text-[#E5C57B] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
      </div>
      )}

      {!onDraftRender && <>
      {/* Hidden File Inputs for Gallery Upload & Native Mobile Camera Capture */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handlePhotoUpload}
        className="hidden"
      />
      <input
        ref={cameraFileInputRef}
        type="file"
        accept="image/*"
        capture={photoGuideTab === 'HAND' ? 'environment' : 'user'}
        onChange={handlePhotoUpload}
        className="hidden"
      />

      {/* TOP FLOATING GLASS CONTROLS — Ultra-compact layout to maximize visible stage */}
      {!cameraCaptureOpen && (
      <div className="relative z-20 px-2 pt-1.5 pb-0.5 space-y-1 pointer-events-none">
        {/* Row 1: Light mode + RU|UA + compact action icons */}
        <div className="flex items-center justify-between gap-1">
          {!cleanView ? (
            <div className="flex items-center gap-1 pointer-events-auto min-w-0">
              {/* Brand Wordmark LoveLook */}
              <span className="inline-flex items-center h-[23px] px-2.5 rounded-full bg-black/52 backdrop-blur-md border border-[#E5C57B]/30 font-serif text-[13px] leading-none font-semibold tracking-tight text-[#E5C57B] whitespace-nowrap shrink-0 select-none">
                LoveLook
              </span>

              {/* Language Switcher UA | RU */}
              <div className="inline-flex items-center p-0.5 rounded-full bg-black/55 backdrop-blur-md border border-white/15">
                {(['UA', 'RU'] as AppLanguage[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => onChangeLang(code)}
                    className={`px-1.5 py-0.5 rounded-full text-[9px] leading-tight font-semibold transition-colors ${
                      lang === code
                        ? 'bg-[#E5C57B] text-[#14120E]'
                        : 'text-[#ECE8E1]'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>

              {/* Mobile Theme Toggle (Sun / Moon) — visible when App header is hidden on mobile AR */}
              {onToggleTheme && (
                <ThemeToggleButton
                  theme={theme}
                  onToggle={onToggleTheme}
                  lang={lang}
                  variant="arGlass"
                  className="md:hidden"
                />
              )}
            </div>
          ) : (
            <div />
          )}

          {/* Top-right compact circular glass buttons: Photo, Snapshot, Share, Fit, Clean View */}
          <div className="flex items-center gap-1 pointer-events-auto shrink-0">
            {!cleanView && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setFitPanelOpen((v) => {
                      const next = !v;
                      if (next) setPhotoExampleModalOpen(false);
                      return next;
                    })
                  }
                  aria-label={
                    lang === 'UA'
                      ? 'Підправити посадку'
                      : lang === 'EN'
                        ? 'Adjust fit'
                        : 'Подправить посадку'
                  }
                  title={
                    lang === 'UA'
                      ? 'Підправити вручну (необов’язково)'
                      : lang === 'EN'
                        ? 'Optional manual adjustment'
                        : 'Подправить вручную (необязательно)'
                  }
                  className={`inline-flex items-center gap-1 h-6 px-2 rounded-full text-[9.5px] font-medium backdrop-blur-md border transition-colors ${
                    fitPanelOpen
                      ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
                      : hasActiveManualFit
                        ? 'bg-black/60 text-[#F5E7C4] border-[#E5C57B]/75 hover:border-[#E5C57B]'
                        : 'bg-black/55 text-[#F5F2EC] border-white/18 hover:border-[#E5C57B]'
                  }`}
                >
                  <SlidersHorizontal className="w-2.5 h-2.5 shrink-0" />
                  <span>
                    {lang === 'UA'
                      ? 'Підправити'
                      : lang === 'EN'
                        ? 'Adjust'
                        : 'Подправить'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={snapshotBusy || (sourceMode === 'PHOTO' && !uploadedPhoto)}
                  onClick={() => void handleDownloadSnapshot()}
                  aria-label={t(lang, 'arSnapshot')}
                  title={t(lang, 'arSnapshot')}
                  className="w-6 h-6 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center text-[#E5C57B] hover:border-[#E5C57B] disabled:opacity-45"
                >
                  <Camera className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={snapshotBusy || (sourceMode === 'PHOTO' && !uploadedPhoto)}
                  onClick={() => void handleShareSnapshot()}
                  aria-label={lang === 'UA' ? 'Поділитися образом' : 'Поделиться образом'}
                  title={lang === 'UA' ? 'Поділитися' : 'Поделиться'}
                  className="w-6 h-6 rounded-full bg-black/55 backdrop-blur-md border border-[#E5C57B]/35 flex items-center justify-center text-[#F5E7C4] hover:border-[#E5C57B] disabled:opacity-45"
                >
                  <Share2 className="w-3 h-3" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setCleanView((v) => !v)}
              aria-label={t(lang, 'arCleanView')}
              className="w-6 h-6 rounded-full bg-black/55 backdrop-blur-md border border-white/22 flex items-center justify-center text-[#F5F2EC] hover:border-[#E5C57B]"
            >
              {cleanView ? (
                <Eye className="w-3 h-3" />
              ) : (
                <EyeOff className="w-3 h-3" />
              )}
            </button>
          </div>
        </div>

        {/* Row 2: Compact Source Mode segmented bar (Модель | Фото) + contextual presets */}
        {!cleanView && (
          <div className="flex flex-col gap-1 pointer-events-auto">
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  clearTrackedAnchors();
                  setPhotoTrackingStatus(null);
                  setPhotoExampleModalOpen(false);
                  setSourceMode('STUDIO');
                }}
                className={`h-[25px] px-2 rounded-full text-[10.5px] font-semibold backdrop-blur-md border transition-colors ${
                  sourceMode === 'STUDIO'
                    ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B]'
                    : 'bg-black/48 text-[#F5F2EC] border-white/14 hover:border-[#E5C57B]/60'
                }`}
              >
                {t(lang, 'arStudioModel')}
              </button>
              {wornPlan?.L && wornPlan.R && (sourceMode === 'STUDIO' || wornPlan.single || !faceAnchors) && (
                <button type="button" className="px-3 py-2 rounded-full bg-black/60 text-white"
                  onClick={() => setStudioEar(prev => prev === 'L' ? 'R' : 'L')}>
                  {lang === 'RU' ? (studioEar === 'L' ? 'Левое ухо ⇄' : 'Правое ухо ⇄')
                    : lang === 'EN' ? (studioEar === 'L' ? 'Left ear ⇄' : 'Right ear ⇄')
                    : studioEar === 'L' ? 'Ліве вухо ⇄' : 'Праве вухо ⇄'}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  if (sourceMode === 'STUDIO') {
                    setSourceMode('PHOTO');
                    if (!uploadedPhoto) {
                      setFitPanelOpen(false);
                      setShowPhotoSilhouette(true);
                    }
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                className={`inline-flex items-center justify-center gap-1 h-[25px] px-2 rounded-full text-[10.5px] font-semibold backdrop-blur-md border transition-colors ${
                  sourceMode === 'PHOTO'
                    ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B]'
                    : 'bg-black/48 text-[#F5F2EC] border-white/14 hover:border-[#E5C57B]/60'
                }`}
              >
                <ImageIcon className="w-2.5 h-2.5" />
                <span>{t(lang, 'arUserPhoto')}</span>
              </button>
            </div>

            {sourceMode === 'STUDIO' ? (
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    ['PORTRAIT', t(lang, 'modelPortrait')],
                    ['DECOLLETE', t(lang, 'modelDecollete')],
                    ['HAND', t(lang, 'modelHand')],
                  ] as const
                ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setStudioPreset(id);
                        if (
                          !testPackMode &&
                          id === 'HAND' &&
                          isUpperBodySlot(activeSlot) &&
                          !wornSlots.RINGS &&
                          !wornSlots.BRACELETS
                        ) {
                          const ringCandidates = publishedProducts
                            .filter((p) => getProductWearSlot(p) === 'RINGS')
                            .sort(
                              (a, b) =>
                                (arValidity[b.id] === 'valid' ? 1 : 0) -
                                (arValidity[a.id] === 'valid' ? 1 : 0)
                            );
                          setSlotFilter('RINGS');
                          if (ringCandidates[0]) {
                            handleSelectProductFromCarousel(ringCandidates[0]);
                          } else {
                            setWornSlots((prev) => {
                              const cleaned: Partial<Record<WearSlot, CatalogProduct>> = {};
                              for (const s of UPPER_BODY_SLOTS) {
                                if (prev[s] && intentionalSetSlotsRef.current.has(s)) {
                                  cleaned[s] = prev[s];
                                }
                              }
                              return cleaned;
                            });
                          }
                        }
                      }}
                      className={`h-[21px] w-full px-1.5 rounded-full text-[9px] font-medium backdrop-blur-md border transition-colors text-center truncate ${
                        studioPreset === id
                          ? 'bg-[#E7DAC6]/88 text-[#1A1612] border-white/40 font-semibold'
                          : 'bg-black/42 text-[#F5F2EC]/90 border-white/12'
                      }`}
                    >
                      {label}
                    </button>
                ))}
              </div>
            ) : isPhotoPrepState ? (
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                {/* Manual 1-click pose contour switcher: Neck / Ears vs Hand */}
                <div className="inline-flex items-center p-0.5 rounded-full bg-black/58 backdrop-blur-md border border-white/15 shrink-0">
                  <button
                    type="button"
                    aria-pressed={photoGuideTab === 'NECK'}
                    onClick={() => handleSelectPhotoGuideTab('NECK')}
                    className={`h-[21px] px-2 rounded-full text-[9.5px] font-semibold transition-colors whitespace-nowrap ${
                      photoGuideTab === 'NECK'
                        ? 'bg-[#E5C57B] text-[#14120E]'
                        : 'text-[#DCD7CF] hover:text-white'
                    }`}
                  >
                    {t(lang, 'photoGuideNeckShort')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={photoGuideTab === 'HAND'}
                    onClick={() => handleSelectPhotoGuideTab('HAND')}
                    className={`h-[21px] px-2 rounded-full text-[9.5px] font-semibold transition-colors whitespace-nowrap ${
                      photoGuideTab === 'HAND'
                        ? 'bg-[#E5C57B] text-[#14120E]'
                        : 'text-[#DCD7CF] hover:text-white'
                    }`}
                  >
                    {t(lang, 'photoGuideHandShort')}
                  </button>
                </div>

                {/* Right side: Outline visibility toggle + Visual Example thumbnail (wraps cleanly, never clipped) */}
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    aria-pressed={showPhotoSilhouette}
                    aria-label={
                      showPhotoSilhouette
                        ? t(lang, 'photoGuideOutlineHideAria')
                        : t(lang, 'photoGuideOutlineShowAria')
                    }
                    onClick={() => setShowPhotoSilhouette((v) => !v)}
                    className={`inline-flex items-center gap-1 h-[24px] px-2 rounded-full backdrop-blur-md border text-[9.5px] transition-colors shrink-0 ${
                      showPhotoSilhouette
                        ? 'bg-[#E5C57B]/20 text-[#F5E7C4] border-[#E5C57B]/60 font-medium'
                        : 'bg-black/55 text-[#C8C3BC] border-white/14 hover:border-[#E5C57B]/50 hover:text-[#F5F2EC]'
                    }`}
                  >
                    {showPhotoSilhouette ? (
                      <EyeOff className="w-2.5 h-2.5 text-[#E5C57B] shrink-0" />
                    ) : (
                      <Eye className="w-2.5 h-2.5 text-[#E5C57B] shrink-0" />
                    )}
                    <span className="whitespace-nowrap">
                      {showPhotoSilhouette
                        ? t(lang, 'photoGuideOutlineHide')
                        : t(lang, 'photoGuideOutlineShow')}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFitPanelOpen(false);
                      setPhotoExampleModalOpen(true);
                    }}
                    aria-label={t(lang, 'photoGuideExampleTitle')}
                    className="inline-flex items-center gap-1 h-[24px] pl-0.5 pr-2 rounded-full bg-black/60 backdrop-blur-md border border-[#E5C57B]/45 hover:border-[#E5C57B] text-[9.5px] text-[#F5E7C4] transition-colors shrink-0"
                  >
                    <img
                      src={photoExampleThumbSrc}
                      alt=""
                      referrerPolicy="no-referrer"
                      className={`w-[18px] h-[18px] rounded-full object-cover border border-[#E5C57B]/50 shrink-0 ${
                        photoGuideTab === 'NECK' ? 'object-top' : 'object-center'
                      }`}
                    />
                    <span className="whitespace-nowrap">{t(lang, 'photoGuideExampleBtn')}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-1">
                {/* Retake / replace photo controls once a photo is loaded */}
                <button
                  type="button"
                  onClick={() => openCameraCapture()}
                  className="inline-flex items-center gap-1 h-[24px] px-2.5 rounded-full bg-[#E5C57B] hover:bg-[#EDD28F] text-[#14120E] text-[9.5px] font-semibold transition-colors shrink-0"
                >
                  <Camera className="w-2.5 h-2.5 shrink-0" />
                  <span>{t(lang, 'photoCaptureTakeCta')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 h-[24px] px-2 rounded-full bg-black/52 backdrop-blur-md border border-white/14 text-[9.5px] text-[#F5F2EC] hover:border-[#E5C57B]/60 shrink-0"
                >
                  <ImageIcon className="w-2.5 h-2.5 text-[#E5C57B]" />
                  <span>{t(lang, 'photoCaptureGalleryShort')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFitPanelOpen(false);
                    setPhotoExampleModalOpen(true);
                  }}
                  aria-label={t(lang, 'photoGuideExampleTitle')}
                  className="inline-flex items-center gap-1 h-[24px] pl-0.5 pr-2 rounded-full bg-black/58 backdrop-blur-md border border-[#E5C57B]/40 hover:border-[#E5C57B] text-[9.5px] text-[#F5E7C4] transition-colors shrink-0"
                >
                  <img
                    src={photoExampleThumbSrc}
                    alt=""
                    referrerPolicy="no-referrer"
                    className={`w-[18px] h-[18px] rounded-full object-cover border border-[#E5C57B]/50 shrink-0 ${
                      photoGuideTab === 'NECK' ? 'object-top' : 'object-center'
                    }`}
                  />
                  <span>{t(lang, 'photoGuideExampleBtn')}</span>
                </button>

                {photoTrackingStatus && (
                  <span className="px-2 py-0.5 rounded-full bg-black/52 backdrop-blur-md border border-white/14 text-[9px] text-[#77C9B2] whitespace-nowrap shrink-0">
                    {photoTrackingStatus === 'analyzing'
                      ? lang === 'UA'
                        ? 'Аналіз фото…'
                        : lang === 'EN'
                          ? 'Analyzing photo…'
                          : 'Анализ фото…'
                      : photoTrackingStatus === 'ready'
                        ? lang === 'UA'
                          ? 'Фото AR готове'
                          : lang === 'EN'
                            ? 'Photo AR ready'
                            : 'Фото AR готово'
                        : lang === 'UA'
                          ? 'Ручна посадка'
                          : lang === 'EN'
                            ? 'Manual fit'
                            : 'Ручная посадка'}
                  </span>
                )}
              </div>
            )}

            {/* Компактный переключатель пальцев для примерки колец в режимах «Модель» и «Фото» */}
            {!testPackMode && activeSlot === 'RINGS' && !isPhotoPrepState && (
              <div
                role="group"
                aria-label={
                  lang === 'UA'
                    ? 'Вибір пальця для примірки каблучки'
                    : lang === 'EN'
                      ? 'Select finger for ring try-on'
                      : 'Выбор пальца для примерки кольца'
                }
                className="grid grid-cols-4 gap-1"
              >
                {RING_FINGER_OPTIONS.map((f) => {
                  const isActiveFinger = ringFinger === f.id;
                  const shortLabel =
                    lang === 'UA'
                      ? f.shortUa
                      : lang === 'EN'
                        ? f.en
                        : f.shortRu;
                  const fullLabel =
                    lang === 'UA'
                      ? f.fullUa
                      : lang === 'EN'
                        ? f.en
                        : f.fullRu;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      title={fullLabel}
                      aria-pressed={isActiveFinger}
                      onClick={() => selectRingFinger(f.id)}
                      className={`h-[22px] w-full px-1 rounded-full text-[9.5px] font-medium backdrop-blur-md border transition-colors whitespace-nowrap truncate ${
                        isActiveFinger
                          ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
                          : 'bg-black/48 text-[#F5F2EC]/90 border-white/14 hover:border-[#E5C57B]/65'
                      }`}
                    >
                      <span className="sm:hidden">{shortLabel}</span>
                      <span className="hidden sm:inline">{fullLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Выбор длины цепочки (из вариантов товара или стандартных 35..80 см) — работает и для активной цепочки, и когда цепочка надета в комплекте «На моделі» */}
            {!testPackMode &&
              activeChainLengthMeta &&
              (sourceMode === 'PHOTO' || studioPreset !== 'HAND') && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 px-1">
                    <span className="text-[9.5px] font-semibold text-[#E5C57B] drop-shadow truncate">
                      {lang === 'UA'
                        ? `${activeSlot === 'CHAINS' ? 'Довжина' : 'Ланцюжок'}: ${formatChainLengthLabel(activeChainLengthMeta.selectedCm, lang)}`
                        : lang === 'EN'
                          ? `${activeSlot === 'CHAINS' ? 'Length' : 'Chain'}: ${formatChainLengthLabel(activeChainLengthMeta.selectedCm, lang)}`
                          : `${activeSlot === 'CHAINS' ? 'Длина' : 'Цепочка'}: ${formatChainLengthLabel(activeChainLengthMeta.selectedCm, lang)}`}
                    </span>
                    <span className="text-[9px] text-[#E7DAC6]/90 bg-black/50 backdrop-blur-md px-2 py-0.5 rounded-full border border-white/12 truncate">
                      {activeChainLengthMeta.zoneHint}
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label={
                      lang === 'UA'
                        ? 'Вибір довжини ланцюжка'
                        : lang === 'EN'
                          ? 'Select chain length'
                          : 'Выбор длины цепочки'
                    }
                    className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5"
                  >
                    {activeChainLengthMeta.options.map((opt) => {
                      const isActiveLen =
                        activeChainLengthMeta.selectedCm === opt.cm;
                      return (
                        <button
                          key={`chain_len_${opt.cm}`}
                          type="button"
                          aria-pressed={isActiveLen}
                          onClick={() =>
                            handleSelectChainLength(
                              activeChainLengthMeta.product,
                              opt
                            )
                          }
                          className={`h-[22px] px-2 rounded-full text-[9.5px] font-medium backdrop-blur-md border transition-colors whitespace-nowrap shrink-0 ${
                            isActiveLen
                              ? opt.available
                                ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold shadow-sm'
                                : 'bg-[#3E2922] text-[#FBE0D6] border-[#D99E89] font-semibold'
                              : !opt.available
                                ? 'bg-black/38 text-white/40 border-white/10 line-through'
                                : 'bg-black/50 text-[#F5F2EC]/92 border-white/16 hover:border-[#E5C57B]/70'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

            {/* Floating Per-Product Proportional Micro-Fit Adjustment Sliders */}
            {fitPanelOpen && (
              <div className="rounded-2xl bg-[#0B0B0F]/94 border border-white/15 px-3 py-2.5 space-y-2 shadow-2xl">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] font-semibold text-[#E5C57B] block truncate">
                      {t(lang, 'arFit')} · {getSlotLabel(lang, activeSlot)}
                    </span>
                    {!testPackMode && activeCatalogProduct && (
                      <span className="text-[9px] text-[#ABA69E] block truncate">
                        {activeCatalogProduct.name}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={resetActiveFitTransform}
                      className="inline-flex items-center gap-1 text-[9.5px] text-[#CEC9C0] hover:text-[#E5C57B]"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      <span>
                        {hasActiveManualFit
                          ? lang === 'UA'
                            ? 'Автопосадка'
                            : lang === 'EN'
                              ? 'Auto fit'
                              : 'Автопосадка'
                          : lang === 'UA'
                            ? 'Скинути'
                            : lang === 'EN'
                              ? 'Reset'
                              : 'Сбросить'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFitPanelOpen(false)}
                      aria-label={lang === 'UA' ? 'Закрити' : 'Закрыть'}
                      className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[#F5F2EC] flex items-center justify-center transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Выбор пальца для примерки кольца во всех режимах */}
                {activeSlot === 'RINGS' && (
                  <div className="flex items-center gap-1 pt-0.5">
                    <span className="w-14 text-[10px] text-[#C8C3BC] shrink-0">
                      {lang === 'UA' ? 'Палець' : lang === 'EN' ? 'Finger' : 'Палец'}
                    </span>
                    <div className="grid grid-cols-4 gap-1 flex-1">
                      {RING_FINGER_OPTIONS.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => selectRingFinger(f.id)}
                          className={`h-[22px] px-1 rounded-md text-[9px] font-semibold border transition-colors whitespace-nowrap truncate ${
                            ringFinger === f.id
                              ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B]'
                              : 'bg-white/5 text-[#D8D3CA] border-white/15 hover:border-[#E5C57B]/60'
                          }`}
                        >
                          {lang === 'UA'
                            ? f.shortUa
                            : lang === 'EN'
                              ? f.en
                              : f.shortRu}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-1.5 text-[10px]">
                  {/* Proportional Size (100% = calibrated physical scale, uniform X/Y) */}
                  <div className="flex items-center gap-1.5">
                    <span className="w-14 text-[#C8C3BC] shrink-0">
                      {lang === 'UA' ? 'Розмір' : 'Размер'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const nextPct = Math.max(45, activeSizePercent - 5);
                        updateActiveFitTransform({
                          scale: Number(((nextPct / 100) * defaultFitBaseScale).toFixed(4)),
                        });
                      }}
                      className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[#F5F2EC] font-bold flex items-center justify-center shrink-0"
                      aria-label="-5%"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={45}
                      max={185}
                      step={2}
                      value={activeSizePercent}
                      onChange={(e) => {
                        const nextPct = parseFloat(e.target.value);
                        updateActiveFitTransform({
                          scale: Number(((nextPct / 100) * defaultFitBaseScale).toFixed(4)),
                        });
                      }}
                      className="flex-1 accent-[#E5C57B] h-1.5"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const nextPct = Math.min(185, activeSizePercent + 5);
                        updateActiveFitTransform({
                          scale: Number(((nextPct / 100) * defaultFitBaseScale).toFixed(4)),
                        });
                      }}
                      className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[#F5F2EC] font-bold flex items-center justify-center shrink-0"
                      aria-label="+5%"
                    >
                      +
                    </button>
                    <span className="w-10 text-right tabular-nums text-[#F5F2EC]">
                      {activeSizePercent}%
                    </span>
                  </div>

                  {/* Horizontal fine offset */}
                  <div className="flex items-center gap-1.5">
                    <span className="w-14 text-[#C8C3BC] shrink-0">
                      {lang === 'UA' ? 'Зсув X' : 'Сдвиг X'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFitTransform({
                          fitOffsetX: Number(
                            Math.max(-35, activeFitTransform.fitOffsetX - 0.5).toFixed(1)
                          ),
                        })
                      }
                      className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[#F5F2EC] font-bold flex items-center justify-center shrink-0"
                      aria-label="X -0.5"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={-35}
                      max={35}
                      step={0.5}
                      value={activeFitTransform.fitOffsetX}
                      onChange={(e) =>
                        updateActiveFitTransform({
                          fitOffsetX: parseFloat(e.target.value),
                        })
                      }
                      className="flex-1 accent-[#E5C57B] h-1.5"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFitTransform({
                          fitOffsetX: Number(
                            Math.min(35, activeFitTransform.fitOffsetX + 0.5).toFixed(1)
                          ),
                        })
                      }
                      className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[#F5F2EC] font-bold flex items-center justify-center shrink-0"
                      aria-label="X +0.5"
                    >
                      +
                    </button>
                    <span className="w-10 text-right tabular-nums text-[#F5F2EC]">
                      {activeFitTransform.fitOffsetX > 0 ? '+' : ''}
                      {activeFitTransform.fitOffsetX.toFixed(1)}
                    </span>
                  </div>

                  {/* Vertical fine offset */}
                  <div className="flex items-center gap-1.5">
                    <span className="w-14 text-[#C8C3BC] shrink-0">
                      {lang === 'UA' ? 'Зсув Y' : 'Сдвиг Y'}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFitTransform({
                          fitOffsetY: Number(
                            Math.max(-35, activeFitTransform.fitOffsetY - 0.5).toFixed(1)
                          ),
                        })
                      }
                      className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[#F5F2EC] font-bold flex items-center justify-center shrink-0"
                      aria-label="Y -0.5"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={-35}
                      max={35}
                      step={0.5}
                      value={activeFitTransform.fitOffsetY}
                      onChange={(e) =>
                        updateActiveFitTransform({
                          fitOffsetY: parseFloat(e.target.value),
                        })
                      }
                      className="flex-1 accent-[#E5C57B] h-1.5"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFitTransform({
                          fitOffsetY: Number(
                            Math.min(35, activeFitTransform.fitOffsetY + 0.5).toFixed(1)
                          ),
                        })
                      }
                      className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[#F5F2EC] font-bold flex items-center justify-center shrink-0"
                      aria-label="Y +0.5"
                    >
                      +
                    </button>
                    <span className="w-10 text-right tabular-nums text-[#F5F2EC]">
                      {activeFitTransform.fitOffsetY > 0 ? '+' : ''}
                      {activeFitTransform.fitOffsetY.toFixed(1)}
                    </span>
                  </div>

                  {/* Fine tilt rotation */}
                  <div className="flex items-center gap-1.5">
                    <span className="w-14 text-[#C8C3BC] shrink-0">
                      Поворот
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFitTransform({
                          rotationDeg: Math.max(-180, Math.round(activeFitTransform.rotationDeg) - 2),
                        })
                      }
                      className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[#F5F2EC] font-bold flex items-center justify-center shrink-0"
                      aria-label="-2 deg"
                    >
                      −
                    </button>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={Math.round(activeFitTransform.rotationDeg)}
                      onChange={(e) =>
                        updateActiveFitTransform({
                          rotationDeg: parseFloat(e.target.value),
                        })
                      }
                      className="flex-1 accent-[#E5C57B] h-1.5"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateActiveFitTransform({
                          rotationDeg: Math.min(180, Math.round(activeFitTransform.rotationDeg) + 2),
                        })
                      }
                      className="w-5 h-5 rounded-full bg-white/10 hover:bg-white/20 text-[#F5F2EC] font-bold flex items-center justify-center shrink-0"
                      aria-label="+2 deg"
                    >
                      +
                    </button>
                    <span className="w-10 text-right tabular-nums text-[#F5F2EC]">
                      {activeFitTransform.rotationDeg > 0 ? '+' : ''}
                      {Math.round(activeFitTransform.rotationDeg)}°
                    </span>
                  </div>
                </div>
              </div>
            )}

            {testPackMode && (
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={() => setTestPackMode(false)}
                  className="inline-flex items-center gap-1 h-[24px] px-2.5 rounded-full bg-[#17362E]/90 border border-[#77C9B2] text-[9.5px] font-medium text-[#C5F4E6] whitespace-nowrap shrink-0"
                >
                  <span>{t(lang, 'arTestPack')}</span>
                  <X className="w-2.5 h-2.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      )}

      {/* BOTTOM FLOATING GLASS SHEET + CATEGORY CHIPS + COMPACT SQUARE CAROUSEL */}
      {!cleanView && !cameraCaptureOpen && !isPhotoPrepState &&
        (bottomTrayHidden ? (
          <div className="absolute inset-x-0 bottom-2.5 z-20 flex flex-col items-center gap-1.5 px-3 pointer-events-none">
            {/* Even when minimized, show compact removable chips if multiple items are worn */}
            {!testPackMode && visibleWornEntries.length > 0 && (
              <div className="pointer-events-auto flex items-center gap-1 max-w-full overflow-x-auto no-scrollbar">
                {visibleWornEntries.map(({ slot, product }) => (
                  <span
                    key={slot}
                    className="inline-flex items-center gap-1 h-[22px] pl-2 pr-1 rounded-full bg-black/72 backdrop-blur-md border border-[#E5C57B]/45 text-[9.5px] font-medium text-[#F5E7C4] whitespace-nowrap shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        lastAppliedSelectedIdRef.current = product.id;
                        onSelectProduct(product);
                      }}
                      className="hover:text-[#E5C57B]"
                    >
                      {getSlotLabel(lang, slot)}
                      {slot === 'CHAINS'
                        ? ` · ${formatChainLengthLabel(getResolvedChainLengthCm(product), lang)}`
                        : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveSlot(slot)}
                      aria-label={`${t(lang, 'removeFromModel')} ${getSlotLabel(lang, slot)}`}
                      className="w-4 h-4 rounded-full flex items-center justify-center text-[#CEC9C0] hover:bg-white/15 hover:text-white"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div
              onTouchStart={(e) => {
                trayTouchStartYRef.current = e.touches[0]?.clientY ?? null;
              }}
              onTouchEnd={(e) => {
                const startY = trayTouchStartYRef.current;
                const endY = e.changedTouches[0]?.clientY ?? null;
                trayTouchStartYRef.current = null;
                if (startY !== null && endY !== null && startY - endY > 20) {
                  setBottomTrayHidden(false);
                }
              }}
              className="pointer-events-auto inline-flex items-center gap-2 max-w-[94%] h-[36px] pl-3 pr-1.5 rounded-full bg-[#0B0B0F]/88 backdrop-blur-xl border border-white/18 text-[#F5F2EC] shadow-xl hover:border-[#E5C57B] transition-colors"
            >
              <button
                type="button"
                onClick={() => setBottomTrayHidden(false)}
                aria-label={t(lang, 'showBottomTray')}
                className="inline-flex items-center gap-1.5 min-w-0 flex-1"
              >
                <ChevronUp className="w-3.5 h-3.5 text-[#E5C57B] shrink-0" />
                <span className="text-[11px] font-medium truncate">
                  {testPackMode
                    ? selectedTestItem.name
                    : (activeCatalogProduct?.name ?? t(lang, 'showBottomTray'))}
                </span>
                {!testPackMode && activeCatalogProduct && (
                  <>
                    <span className="text-[11px] text-white/35 shrink-0">•</span>
                    <span className="text-[11px] font-semibold text-[#E5C57B] tabular-nums whitespace-nowrap shrink-0">
                      {formatUah(activeDisplayPriceUah)}
                    </span>
                  </>
                )}
              </button>
              {!testPackMode && activeCatalogProduct && (
                <button
                  type="button"
                  disabled={!isActiveProductBuyable}
                  onClick={() =>
                    onQuickAddToBag(
                      activeCatalogProduct,
                      activeSelectedVariant?.variant_size
                    )
                  }
                  className="inline-flex items-center gap-1 h-[26px] px-3 rounded-full bg-[#E5C57B] text-[#14120E] text-[10.5px] font-semibold hover:bg-[#EED28E] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                >
                  <ShoppingBag className="w-3 h-3" />
                  <span>
                    {isActiveProductBuyable
                      ? t(lang, 'buy')
                      : t(lang, 'outOfStock')}
                  </span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div
            className="absolute inset-x-0 bottom-0 z-20 px-2 pb-1.5 space-y-1"
            onTouchStart={(e) => {
              trayTouchStartYRef.current = e.touches[0]?.clientY ?? null;
            }}
            onTouchEnd={(e) => {
              const startY = trayTouchStartYRef.current;
              const endY = e.changedTouches[0]?.clientY ?? null;
              trayTouchStartYRef.current = null;
              if (startY !== null && endY !== null && endY - startY > 36) {
                setBottomTrayHidden(true);
              }
            }}
          >
            {/* Worn-on-Model Multi-Piece Set Builder Strip — shown ONLY when 2+ items form a set */}
            {!testPackMode && allWornSetEntries.length >= 2 && (
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1">
                  <span className="text-[9px] font-medium text-[#E7DAC6]/85 bg-black/55 backdrop-blur-md px-1.5 h-[20px] inline-flex items-center rounded-full border border-white/12 whitespace-nowrap shrink-0">
                    {t(lang, 'onModelLabel')}:
                  </span>
                  {allWornSetEntries.map(({ slot, product }) => {
                    const isSelected = activeCatalogProduct?.id === product.id;
                    return (
                      <span
                        key={slot}
                        className={`inline-flex items-center gap-1 h-[22px] pl-2 pr-1 rounded-full backdrop-blur-md border text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-[#2B2212]/90 border-[#E5C57B] text-[#F8E3BA]'
                            : 'bg-black/62 border-white/18 text-[#ECE8E1]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            lastAppliedSelectedIdRef.current = product.id;
                            onSelectProduct(product);
                            setSlotFilter(slot);
                          }}
                          className="truncate max-w-[96px]"
                        >
                          {getSlotLabel(lang, slot)}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveSlot(slot)}
                          aria-label={`${t(lang, 'removeFromModel')} ${getSlotLabel(lang, slot)}`}
                          className="w-4 h-4 rounded-full flex items-center justify-center text-[#CEC9C0] hover:bg-white/15 hover:text-white"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    );
                  })}
                </div>

                {onOrderSet && allWornSetEntries.length >= 2 && (
                  <button
                    type="button"
                    disabled={buyableWornSetEntries.length === 0}
                    onClick={() =>
                      onOrderSet(
                        buyableWornSetEntries.map((entry) => ({
                          product: entry.product,
                          size: entry.selectedSize,
                        }))
                      )
                    }
                    className="inline-flex items-center gap-1 h-[24px] px-2.5 rounded-full bg-[#E5C57B] text-[#14120E] text-[10px] font-bold whitespace-nowrap shrink-0 shadow-lg hover:bg-[#EED28E] disabled:opacity-40 transition-colors"
                  >
                    <ShoppingBag className="w-2.5 h-2.5" />
                    <span>
                      {lang === 'UA'
                        ? `Комплект (${allWornSetEntries.length})`
                        : `Комплект (${allWornSetEntries.length})`}{' '}
                      · {formatUah(wornSetTotalUah)}
                    </span>
                  </button>
                )}
              </div>
            )}

            {/* Умная подсказка «Дополните комплект» — 1 клик, чтобы примерить пару из другой категории */}
            {!testPackMode &&
              !productCardCollapsed &&
              suggestedPairing &&
              suggestedPairingKey !== dismissedPairingKey && (
                <div className="rounded-full bg-[#121118]/88 backdrop-blur-xl border border-[#E5C57B]/35 pl-1.5 pr-1.5 py-1 flex items-center justify-between gap-2 shadow-lg">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <img
                      src={
                        suggestedPairing.product.photoUrl ||
                        suggestedPairing.product.tryonSpriteUrl ||
                        undefined
                      }
                      alt={suggestedPairing.product.name}
                      className="w-6 h-6 rounded-full object-cover bg-[#1C1A22] border border-white/15 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-[9.5px] text-[#E5C57B] font-semibold leading-tight truncate">
                        {lang === 'UA' ? 'Додайте до комплекту:' : 'К этому образу подойдёт:'}{' '}
                        <span className="text-[#F5F2EC] font-medium">
                          {suggestedPairing.product.name}
                        </span>
                      </p>
                      <p className="text-[8.5px] text-[#B8B2A6] tabular-nums leading-tight">
                        {getSlotLabel(lang, suggestedPairing.slot)} ·{' '}
                        {formatUah(suggestedPairing.product.priceUah)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        handleApplySuggestedPairing(suggestedPairing)
                      }
                      className="inline-flex items-center gap-1 h-[22px] px-2.5 rounded-full bg-[#E5C57B]/20 border border-[#E5C57B]/65 text-[#F8E3BA] text-[9.5px] font-semibold hover:bg-[#E5C57B] hover:text-[#14120E] transition-colors whitespace-nowrap"
                    >
                      <Plus className="w-2.5 h-2.5" />
                      <span>
                        {lang === 'UA' ? 'Приміряти' : 'Примерить'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDismissedPairingKey(suggestedPairingKey)}
                      aria-label={lang === 'UA' ? 'Приховати підказку' : 'Скрыть подсказку'}
                      className="w-5 h-5 rounded-full flex items-center justify-center text-[#ABA69E] hover:text-white hover:bg-white/10"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}

            {/* Active Product Glass Card — compact 1-line pill by default, tap to expand */}
            {!testPackMode && activeCatalogProduct && (
              productCardCollapsed ? (
                <div className="rounded-full bg-[#0B0B0F]/84 backdrop-blur-xl border border-white/14 pl-2 pr-1 py-0.5 shadow-xl flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => setProductCardCollapsed(false)}
                    aria-label={t(lang, 'showBottomTray')}
                    className="flex items-center gap-1.5 min-w-0 flex-1 text-left py-0.5"
                  >
                    <ChevronUp className="w-3.5 h-3.5 text-[#E5C57B] shrink-0" />
                    <span className="text-[11px] font-semibold text-[#F5F2EC] truncate">
                      {activeCatalogProduct.name}
                    </span>
                    <span className="text-[10px] text-white/35 shrink-0">•</span>
                    <span className="text-[11px] font-semibold text-[#E5C57B] tabular-nums whitespace-nowrap shrink-0">
                      {formatUah(activeDisplayPriceUah)}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenProductDetail(activeCatalogProduct)}
                    className="h-[24px] px-2 rounded-full bg-white/8 border border-white/15 text-[10px] font-medium text-[#ECE8E1] hover:border-[#E5C57B] transition-colors whitespace-nowrap shrink-0"
                  >
                    {t(lang, 'details')}
                  </button>
                  <button
                    type="button"
                    disabled={!isActiveProductBuyable}
                    onClick={() =>
                      onQuickAddToBag(
                        activeCatalogProduct,
                        activeCartSizeToPass
                      )
                    }
                    className="inline-flex items-center gap-1 h-[24px] px-2.5 rounded-full bg-[#E5C57B] text-[#14120E] text-[10px] font-semibold hover:bg-[#EED28E] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                  >
                    <ShoppingBag className="w-2.5 h-2.5" />
                    <span>
                      {isActiveProductBuyable
                        ? t(lang, 'buy')
                        : t(lang, 'outOfStock')}
                    </span>
                  </button>
                </div>
              ) : (
              <div className="rounded-[18px] bg-[#0B0B0F]/86 backdrop-blur-xl border border-white/12 px-3 pt-1.5 pb-2 shadow-2xl">
                {/* Top Handle & Collapse Card to Compact 1-Line Bar Button */}
                <div className="flex items-center justify-between mb-1 gap-2">
                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                    <p className="text-[9px] tracking-[0.06em] text-[#B8A47C] uppercase truncate">
                      {[
                        formatProductCoating(activeCatalogProduct, lang, true),
                        formatProductStone(activeCatalogProduct, lang, false),
                        formatProductDimensions(
                          activeCatalogProduct,
                          lang,
                          true
                        ),
                      ]
                        .filter(Boolean)
                        .join(' • ')}
                    </p>
                    {!isActiveProductBuyable && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#3E2922] border border-[#D99E89]/60 text-[8.5px] font-semibold text-[#FBE0D6] whitespace-nowrap shrink-0">
                        {t(lang, 'outOfStock')}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setProductCardCollapsed(true)}
                    aria-label={t(lang, 'hideBottomTray')}
                    className="py-1 px-2 -my-1 flex items-center justify-center shrink-0"
                  >
                    <span className="w-8 h-1 rounded-full bg-white/35 hover:bg-[#E5C57B] transition-colors" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setProductCardCollapsed(true)}
                    aria-label={t(lang, 'hideBottomTray')}
                    title={t(lang, 'hideBottomTray')}
                    className="inline-flex items-center justify-center w-6 h-6 -mr-1 rounded-full text-[#CEC9C0] hover:text-[#E5C57B] hover:bg-white/10 transition-colors shrink-0"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-start justify-between gap-2.5">
                  <p className="text-[13px] font-semibold text-[#F5F2EC] truncate leading-snug">
                    {activeCatalogProduct.name}
                  </p>
                  <div className="text-right shrink-0">
                    <p className="text-[13px] font-semibold text-[#E5C57B] tabular-nums leading-tight">
                      {formatUah(activeDisplayPriceUah)}
                    </p>
                    {allWornSetEntries.length > 1 ? (
                      <p className="text-[9px] text-[#66BBA0] tabular-nums mt-0.5">
                        {lang === 'UA' ? 'Набір' : 'Набор'} ({allWornSetEntries.length}):{' '}
                        {formatUah(wornSetTotalUah)}
                      </p>
                    ) : bagCount > 0 ? (
                      <p className="text-[9px] text-[#66BBA0] tabular-nums mt-0.5">
                        {t(lang, 'lookLabel')} ({bagCount}):{' '}
                        {formatUah(bagTotalUah)}
                      </p>
                    ) : null}
                  </div>
                </div>

                {/* Grouped Variant Size Selector + Ring Size Measurement Guide */}
                {(activeProductVariants.length > 0 ||
                  activeCatalogProduct.category === 'RINGS') && (
                  <div className="mt-1.5 flex items-center justify-between gap-1.5">
                    {activeProductVariants.length > 0 ? (
                      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1">
                        {activeProductVariants.map((variant) => {
                          const isChosen =
                            activeSelectedVariant?.variant_id === variant.variant_id;
                          const outOfStock = variant.available_qty <= 0;
                          return (
                            <button
                              key={variant.variant_id}
                              type="button"
                              onClick={() => {
                                setSelectedSizeByProduct((prev) => ({
                                  ...prev,
                                  [activeCatalogProduct.id]: variant.variant_size,
                                }));
                                const parsedCm = parseChainLengthCm(
                                  variant.variant_size
                                );
                                if (
                                  getProductWearSlot(activeCatalogProduct) ===
                                    'CHAINS' &&
                                  parsedCm !== null
                                ) {
                                  setSelectedChainLengthByProduct((prev) => ({
                                    ...prev,
                                    [activeCatalogProduct.id]: parsedCm,
                                  }));
                                }
                              }}
                              className={`h-[22px] px-2 rounded-full text-[9.5px] font-medium border whitespace-nowrap shrink-0 transition-colors ${
                                isChosen
                                  ? outOfStock
                                    ? 'bg-[#3E2922] border-[#D99E89] text-[#FBE0D6]'
                                    : 'bg-[#E5C57B] border-[#E5C57B] text-[#14120E] font-semibold'
                                  : outOfStock
                                    ? 'bg-black/35 border-white/10 text-white/40 line-through'
                                    : 'bg-black/45 border-white/20 text-[#ECE8E1] hover:border-[#E5C57B]/70'
                              }`}
                            >
                              {variant.variant_size}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <span className="text-[10px] text-[#ABA69E]">
                        {lang === 'UA'
                          ? 'Не знаєте свій розмір?'
                          : lang === 'EN'
                            ? 'Unsure of your size?'
                            : 'Не знаете свой размер?'}
                      </span>
                    )}

                    {activeCatalogProduct.category === 'RINGS' && (
                      <button
                        type="button"
                        onClick={() => setRingSizeModalOpen(true)}
                        className="inline-flex items-center gap-1 h-[22px] px-2 rounded-full bg-[#E5C57B]/12 border border-[#E5C57B]/40 text-[9.5px] font-medium text-[#E5C57B] hover:bg-[#E5C57B]/22 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Ruler className="w-2.5 h-2.5 shrink-0" />
                        <span>
                          {lang === 'UA'
                            ? 'Як виміряти розмір?'
                            : lang === 'EN'
                              ? 'How to measure size?'
                              : 'Как измерить размер?'}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                <div className="mt-1.5 flex items-center justify-between gap-1.5">
                  {/* Keep / Remove from Model toggle button */}
                  <button
                    type="button"
                    onClick={() =>
                      handleToggleWearProduct(activeCatalogProduct)
                    }
                    className={`inline-flex items-center gap-1 h-[28px] px-2.5 rounded-full text-[10.5px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                      isActiveProductWorn
                        ? 'bg-[#2B1B1A]/85 border-[#D99E89]/55 text-[#FBE0D6] hover:border-[#F2B8B5]'
                        : 'bg-[#17362E]/90 border-[#77C9B2]/70 text-[#C5F4E6] hover:border-[#77C9B2]'
                    }`}
                  >
                    {isActiveProductWorn ? (
                      <>
                        <X className="w-3 h-3" />
                        <span>{t(lang, 'removeFromModel')}</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3 h-3" />
                        <span>{t(lang, 'wearOnModel')}</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleFavorite(activeCatalogProduct.id)}
                      aria-label={t(lang, 'navFavorites')}
                      className={`h-[28px] w-[28px] flex items-center justify-center rounded-full transition-colors ${
                        favoriteIds.includes(activeCatalogProduct.id)
                          ? 'text-[#E59D8A]'
                          : 'text-[#F5F2EC] hover:text-[#E5C57B]'
                      }`}
                    >
                      <Heart
                        className={`w-4 h-4 ${
                          favoriteIds.includes(activeCatalogProduct.id)
                            ? 'fill-current'
                            : ''
                        }`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenProductDetail(activeCatalogProduct)}
                      className="h-[28px] px-3 rounded-full bg-black/45 border border-white/25 text-[11px] font-medium text-[#F5F2EC] hover:border-[#E5C57B] transition-colors"
                    >
                      {t(lang, 'details')}
                    </button>

                    <button
                      type="button"
                      disabled={!isActiveProductBuyable}
                      onClick={() =>
                        onQuickAddToBag(
                          activeCatalogProduct,
                          activeCartSizeToPass
                        )
                      }
                      className="inline-flex items-center gap-1 h-[28px] px-3.5 rounded-full bg-[#E5C57B] text-[#14120E] text-[11px] font-semibold hover:bg-[#EED28E] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <ShoppingBag className="w-3 h-3" />
                      <span>
                        {isActiveProductBuyable
                          ? t(lang, 'buy')
                          : t(lang, 'outOfStock')}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
              )
            )}

            {/* Collapse pill when in Test-Pack mode */}
            {testPackMode && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setBottomTrayHidden(true)}
                  aria-label={t(lang, 'hideBottomTray')}
                  className="inline-flex items-center gap-1 h-[22px] px-3 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-[10px] text-[#ECE8E1]"
                >
                  <ChevronDown className="w-3 h-3 text-[#E5C57B]" />
                  <span>{t(lang, 'hideBottomTray')}</span>
                </button>
              </div>
            )}

            {/* Category Chips Row (Недавние + Серьги, Цепочки, Кулоны, Броши, Кольца, Браслеты) */}
            {!testPackMode && (
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                {recentlyTriedProducts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowRecentOnly((v) => !v)}
                    className={`inline-flex items-center gap-1 h-[23px] px-2 rounded-full text-[9.5px] font-medium backdrop-blur-md border transition-colors whitespace-nowrap shrink-0 ${
                      showRecentOnly
                        ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
                        : 'bg-[#17161F]/88 text-[#F5E7C4] border-[#E5C57B]/35 hover:border-[#E5C57B]'
                    }`}
                  >
                    <Clock className="w-2.5 h-2.5" />
                    <span>
                      {lang === 'UA' ? 'Нещодавні' : 'Недавние'} (
                      {recentlyTriedProducts.length})
                    </span>
                    {showRecentOnly && <X className="w-2.5 h-2.5" />}
                  </button>
                )}

                {AR_SLOTS.map((slot) => {
                  const active = !showRecentOnly && slotFilter === slot;
                  const isWorn = Boolean(wornSlots[slot]);
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => {
                        setShowRecentOnly(false);
                        const nextSlot = active ? null : slot;
                        setSlotFilter(nextSlot);
                        if (nextSlot) {
                          setStudioPreset((prevPreset) => {
                            if (isUpperBodySlot(nextSlot)) {
                              return prevPreset === 'HAND'
                                ? defaultPresetForSlot(nextSlot)
                                : prevPreset;
                            }
                            return 'HAND';
                          });
                          const alreadyWorn = wornSlots[nextSlot];
                          if (alreadyWorn) {
                            lastAppliedSelectedIdRef.current = alreadyWorn.id;
                            onSelectProduct(alreadyWorn);
                            setWornSlots((prev) =>
                              applyWornSlotCleanly(prev, nextSlot, alreadyWorn, {
                                preserveIntentionalCrossZone: true,
                              })
                            );
                          } else {
                            const candidates = publishedProducts
                              .filter((p) => getProductWearSlot(p) === nextSlot)
                              .sort(
                                (a, b) =>
                                  (arValidity[b.id] === 'valid' ? 1 : 0) -
                                  (arValidity[a.id] === 'valid' ? 1 : 0)
                              );
                            if (candidates[0]) {
                              handleSelectProductFromCarousel(candidates[0]);
                            } else {
                              // Даже если в категории ещё нет товаров — очищаем несовместимые дефолтные слоты
                              setWornSlots((prev) => {
                                const cleaned: Partial<Record<WearSlot, CatalogProduct>> = {};
                                if (isUpperBodySlot(nextSlot)) {
                                  for (const s of UPPER_BODY_SLOTS) {
                                    if (prev[s]) cleaned[s] = prev[s];
                                  }
                                  return cleaned;
                                }
                                // При переходе к Кольцам/Браслетам оставляем только осознанно добавленные в комплект слоты
                                for (const s of UPPER_BODY_SLOTS) {
                                  if (prev[s] && intentionalSetSlotsRef.current.has(s)) {
                                    cleaned[s] = prev[s];
                                  }
                                }
                                return cleaned;
                              });
                            }
                          }
                        }
                      }}
                      className={`inline-flex items-center gap-1 h-[23px] px-2 rounded-full text-[10px] font-medium backdrop-blur-md border transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
                          : isWorn
                            ? 'bg-[#261E10]/90 text-[#F8E3BA] border-[#E5C57B]/70'
                            : 'bg-[#101016]/85 text-[#ECE8E1] border-white/14 hover:border-[#E5C57B]/60'
                      }`}
                    >
                      {isWorn && !active && (
                        <Check className="w-2.5 h-2.5 text-[#E5C57B]" />
                      )}
                      <span>{getSlotLabel(lang, slot)}</span>
                      {active && <X className="w-2.5 h-2.5" />}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Compact Square Thumbnail Carousel */}
            <div className="flex gap-1 overflow-x-auto no-scrollbar">
              {testPackMode
                ? AR_TEST_PACK_ITEMS.map((item) => {
                    const active = item.id === selectedTestItem.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedTestItem(item)}
                        className={`w-[92px] p-1.5 rounded-[12px] backdrop-blur-md border text-left shrink-0 transition-colors ${
                          active
                            ? 'bg-[#17362E]/90 border-[#77C9B2] text-[#C5F4E6]'
                            : 'bg-[#101016]/88 border-white/12 text-[#ECE8E1]'
                        }`}
                      >
                        <p className="text-[9.5px] font-medium line-clamp-2 leading-snug">
                          {item.name}
                        </p>
                      </button>
                    );
                  })
                : carouselProducts.map((prod) => {
                    const active = prod.id === activeCatalogProduct?.id;
                    const isWorn = wornProductIds.has(prod.id);
                    return (
                      <button
                        key={prod.id}
                        type="button"
                        onClick={() => handleSelectProductFromCarousel(prod)}
                        className={`relative w-[72px] p-1 rounded-[12px] backdrop-blur-md border text-center shrink-0 transition-all ${
                          active
                            ? 'bg-[#191610]/92 border-[#E5C57B] shadow-md shadow-black/40'
                            : isWorn
                              ? 'bg-[#17140E]/90 border-[#E5C57B]/55'
                              : 'bg-[#101016]/82 border-white/12 hover:border-white/30'
                        }`}
                      >
                        {isWorn && (
                          <span
                            aria-label={t(lang, 'onModelLabel')}
                            className="absolute top-0.5 right-0.5 z-10 w-3.5 h-3.5 rounded-full bg-[#E5C57B] text-[#14120E] flex items-center justify-center shadow"
                          >
                            <Check className="w-2 h-2 stroke-[3]" />
                          </span>
                        )}
                        <div className="w-9 h-9 mx-auto rounded-[8px] bg-[#070709] overflow-hidden mb-0.5">
                          <CatalogImage
                            src={prod.photoUrl}
                            alt={prod.name}
                            compact
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <p className="text-[8.5px] font-medium text-[#ECE8E1] truncate leading-tight">
                          {prod.name}
                        </p>
                        <p className="text-[9px] font-semibold text-[#E5C57B] tabular-nums leading-tight">
                          {formatUah(prod.priceUah)}
                        </p>
                      </button>
                    );
                  })}
            </div>
          </div>
        ))}

      {/* Интерактивная инструкция по измерению размера пальца (RU/UA) */}
      {!testPackMode && activeCatalogProduct?.category === 'RINGS' && (
        <RingSizeGuideModal
          open={ringSizeModalOpen}
          lang={lang}
          onClose={() => setRingSizeModalOpen(false)}
          availableSizes={activeCatalogProduct.sizes}
          selectedSize={activeSelectedVariant?.variant_size}
          onSelectSize={(sz) =>
            setSelectedSizeByProduct((prev) => ({
              ...prev,
              [activeCatalogProduct.id]: sz,
            }))
          }
        />
      )}

      {/* Full-Screen In-App Static Photo Capture Viewfinder via Portal (covers entire viewport above all chrome/nav) */}
      {sourceMode === 'PHOTO' &&
        cameraCaptureOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t(lang, 'photoCaptureTitle')}
            className="fixed inset-0 z-[120] bg-[#08080B] flex flex-col select-none"
          >
            {/* Live camera viewfinder area */}
            <div className="relative flex-1 w-full overflow-hidden bg-black flex items-center justify-center">
              <video
                ref={attachCameraVideoRef}
                autoPlay
                playsInline
                muted
                className={`w-full h-full object-cover ${
                  cameraResolvedFacing === 'user' ? '-scale-x-100' : ''
                }`}
              />

              {/* Subtle semi-transparent SVG pose silhouette over viewfinder (never captured into photo) */}
              {showCameraSilhouette && !cameraCaptureError && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden opacity-55"
                >
                  {renderPoseSilhouetteSvg(
                    photoGuideTab,
                    photoGuideAccentSlot,
                    photoGuideTab === 'NECK'
                      ? 'w-full max-w-[500px] h-full'
                      : 'w-[82%] max-w-[350px] h-auto max-h-[76%]'
                  )}
                </div>
              )}

              {/* Loading indicator while stream connects */}
              {!cameraStreamReady && !cameraCaptureError && (
                <div className="absolute inset-0 flex items-center justify-center bg-black/55">
                  <span className="px-3.5 py-2 rounded-full bg-black/75 border border-white/15 text-xs text-[#F5E7C4]">
                    {t(lang, 'photoCaptureLoading')}
                  </span>
                </div>
              )}

              {/* Camera unavailable / denied fallback */}
              {cameraCaptureError && (
                <div className="absolute inset-0 flex items-center justify-center p-6 bg-black/85">
                  <div className="max-w-xs w-full rounded-[24px] bg-[#16141B] border border-[#E5C57B]/35 p-5 text-center space-y-3">
                    <p className="text-xs leading-relaxed text-[#ECE8E1]">
                      {cameraCaptureError}
                    </p>
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          closeCameraCapture();
                          cameraFileInputRef.current?.click();
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-full bg-[#E5C57B] hover:bg-[#EDD28F] text-[#14120E] text-xs font-semibold transition-colors"
                      >
                        <Camera className="w-4 h-4 shrink-0" />
                        <span>{t(lang, 'photoCaptureNativeCamera')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void requestCameraStream(cameraFacing)}
                        className="w-full inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full bg-white/10 hover:bg-white/16 border border-[#E5C57B]/35 text-[#F5E7C4] text-xs font-medium transition-colors"
                      >
                        <Camera className="w-3.5 h-3.5 text-[#E5C57B] shrink-0" />
                        <span>{t(lang, 'photoCaptureRetryCamera')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          closeCameraCapture();
                          fileInputRef.current?.click();
                        }}
                        className="w-full inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full bg-white/10 hover:bg-white/16 border border-white/16 text-[#F5F2EC] text-xs font-medium transition-colors"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-[#E5C57B] shrink-0" />
                        <span>{t(lang, 'photoCaptureGalleryCta')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Top viewfinder controls: Close + Outline toggle + 1-click Pose Contour Switcher */}
              <div className="absolute top-3 inset-x-3 space-y-2 z-10 pointer-events-none">
                <div className="flex items-center justify-between gap-2 pointer-events-auto">
                  <button
                    type="button"
                    onClick={closeCameraCapture}
                    aria-label={t(lang, 'closeAction')}
                    className="w-9 h-9 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-[#F5F2EC] flex items-center justify-center hover:border-[#E5C57B] transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    aria-pressed={showCameraSilhouette}
                    aria-label={
                      showCameraSilhouette
                        ? t(lang, 'photoGuideOutlineHideAria')
                        : t(lang, 'photoGuideOutlineShowAria')
                    }
                    onClick={() => setShowCameraSilhouette((v) => !v)}
                    className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-full backdrop-blur-md border text-[11px] font-medium transition-colors shrink-0 ${
                      showCameraSilhouette
                        ? 'bg-[#E5C57B]/22 text-[#F5E7C4] border-[#E5C57B]/65'
                        : 'bg-black/60 text-[#DCD7CF] border-white/15 hover:border-[#E5C57B]/50'
                    }`}
                  >
                    {showCameraSilhouette ? (
                      <EyeOff className="w-3.5 h-3.5 text-[#E5C57B]" />
                    ) : (
                      <Eye className="w-3.5 h-3.5 text-[#E5C57B]" />
                    )}
                    <span>
                      {showCameraSilhouette
                        ? t(lang, 'photoGuideOutlineHide')
                        : t(lang, 'photoGuideOutlineShow')}
                    </span>
                  </button>
                </div>

                {/* Compact manual 1-click pose contour switcher inside viewfinder */}
                <div className="flex justify-center pointer-events-auto">
                  <div className="inline-flex items-center p-0.5 rounded-full bg-black/62 backdrop-blur-md border border-white/15 shadow-lg">
                    <button
                      type="button"
                      aria-pressed={photoGuideTab === 'NECK'}
                      onClick={() => handleSelectPhotoGuideTab('NECK')}
                      className={`h-7 px-3 rounded-full text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        photoGuideTab === 'NECK'
                          ? 'bg-[#E5C57B] text-[#14120E]'
                          : 'text-[#DCD7CF] hover:text-white'
                      }`}
                    >
                      {t(lang, 'photoGuideNeckShort')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={photoGuideTab === 'HAND'}
                      onClick={() => handleSelectPhotoGuideTab('HAND')}
                      className={`h-7 px-3 rounded-full text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        photoGuideTab === 'HAND'
                          ? 'bg-[#E5C57B] text-[#14120E]'
                          : 'text-[#DCD7CF] hover:text-white'
                      }`}
                    >
                      {t(lang, 'photoGuideHandShort')}
                    </button>
                  </div>
                </div>
              </div>

              {/* Compact visual example thumbnail in bottom-left corner of viewfinder (same angle as silhouette) */}
              <button
                type="button"
                onClick={() => setPhotoExampleModalOpen(true)}
                aria-label={t(lang, 'photoGuideExampleTitle')}
                className="absolute bottom-4 left-3.5 z-10 group flex flex-col items-center gap-1 rounded-2xl p-1 bg-black/62 backdrop-blur-md border border-[#E5C57B]/45 hover:border-[#E5C57B] transition-colors shadow-xl"
              >
                <img
                  src={photoExampleThumbSrc}
                  alt={t(lang, 'photoGuideExampleTitle')}
                  referrerPolicy="no-referrer"
                  className={`w-12 h-16 rounded-xl object-cover ${
                    photoGuideTab === 'NECK' ? 'object-top' : 'object-center'
                  }`}
                />
                <span className="text-[9px] font-medium text-[#F5E7C4] px-1">
                  {t(lang, 'photoGuideExampleBtn')}
                </span>
              </button>

              {/* Pose guidance hint under contour inside camera viewfinder */}
              {showCameraSilhouette && !cameraCaptureError && (
                <div className="pointer-events-none absolute bottom-4 left-[76px] right-3.5 z-10 flex justify-center">
                  <p className="max-w-[280px] px-3 py-1.5 rounded-2xl bg-black/58 backdrop-blur-md border border-[#E5C57B]/25 text-[10.5px] leading-snug text-center text-[#F5E7C4]/95 shadow-lg">
                    {t(
                      lang,
                      photoGuideTab === 'HAND'
                        ? 'photoGuideHandPoseCaption'
                        : 'photoGuideNeckPoseCaption'
                    )}
                  </p>
                </div>
              )}
            </div>

            {/* Bottom shutter bar: Gallery | Centered Shutter | Single Flip Camera */}
            <div className="bg-[#0B0B0F] border-t border-white/10 px-5 pt-3.5 pb-5 pb-safe grid grid-cols-3 items-center gap-3">
              <div className="flex justify-start">
                <button
                  type="button"
                  onClick={() => {
                    closeCameraCapture();
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-full bg-white/8 hover:bg-white/14 border border-white/14 text-xs text-[#F5F2EC] transition-colors"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#E5C57B] shrink-0" />
                  <span className="truncate max-w-[96px]">
                    {t(lang, 'photoCaptureGalleryShort')}
                  </span>
                </button>
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  disabled={!cameraStreamReady || Boolean(cameraCaptureError)}
                  onClick={() => void handleCameraShutterCapture()}
                  aria-label={t(lang, 'photoCaptureShutterAria')}
                  className="w-[66px] h-[66px] rounded-full border-[3px] border-[#E5C57B] p-1 flex items-center justify-center disabled:opacity-40 active:scale-95 transition-transform"
                >
                  <span className="w-full h-full rounded-full bg-[#F5F2EC] hover:bg-[#F5E7C4] transition-colors" />
                </button>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!cameraStreamReady || Boolean(cameraCaptureError)}
                  onClick={() => {
                    const nextFacing: 'user' | 'environment' =
                      cameraFacing === 'user' ? 'environment' : 'user';
                    void requestCameraStream(nextFacing);
                  }}
                  aria-label={t(lang, 'photoCaptureFlipCamera')}
                  title={t(lang, 'photoCaptureFlipCamera')}
                  className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-white/10 hover:bg-white/16 border border-[#E5C57B]/40 hover:border-[#E5C57B] text-[#F5F2EC] disabled:opacity-40 transition-colors"
                >
                  <SwitchCamera className="w-[18px] h-[18px]" />
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Visual Pose Example Lightbox Modal via Portal (sits above camera viewfinder) */}
      {sourceMode === 'PHOTO' &&
        photoExampleModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t(lang, 'photoGuideExampleTitle')}
            className="fixed inset-0 z-[130] bg-black/70 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 select-none"
            onClick={() => setPhotoExampleModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[340px] rounded-[26px] bg-white dark:bg-[#141319] border border-[#DFC68E] dark:border-[#E5C57B]/35 p-3 space-y-2.5 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-xs font-semibold text-[#6E4F12] dark:text-[#F5E7C4] truncate">
                  {t(lang, 'photoGuideExampleTitle')}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="inline-flex items-center p-0.5 rounded-full bg-[#F2EDE4] dark:bg-white/8 border border-[#E2D9CB] dark:border-white/12">
                    {(['UA', 'RU'] as AppLanguage[]).map((code) => (
                      <button
                        key={`example_lang_${code}`}
                        type="button"
                        onClick={() => onChangeLang(code)}
                        className={`px-1.5 py-0.5 rounded-full text-[9px] leading-tight font-semibold transition-colors ${
                          lang === code
                            ? 'bg-[#E5C57B] text-[#14120E]'
                            : 'text-[#5D5863] dark:text-[#DCD7CF] hover:text-[#18161B] dark:hover:text-white'
                        }`}
                      >
                        {code}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPhotoExampleModalOpen(false)}
                    aria-label={t(lang, 'closeAction')}
                    className="w-6 h-6 rounded-full bg-[#F2EDE4] hover:bg-[#E7DFCF] dark:bg-white/10 dark:hover:bg-white/20 text-[#18161B] dark:text-[#F5F2EC] flex items-center justify-center transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Category switcher: Neck & Ears vs Hand & Wrist */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPhotoGuideTab('NECK')}
                  className={`h-7 px-2 rounded-xl text-[10.5px] font-medium border transition-colors truncate ${
                    photoGuideTab === 'NECK'
                      ? 'bg-[#F6ECD5] dark:bg-[#E5C57B]/18 text-[#6E4F12] dark:text-[#F5E7C4] border-[#C9A353] dark:border-[#E5C57B]/65 font-semibold'
                      : 'bg-[#FAF7F2] dark:bg-white/5 text-[#5D5863] dark:text-[#ABA69E] border-[#E5DDD0] dark:border-white/10 hover:text-[#18161B] dark:hover:text-[#F5F2EC]'
                  }`}
                >
                  {t(lang, 'photoGuideNeckTab')}
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoGuideTab('HAND')}
                  className={`h-7 px-2 rounded-xl text-[10.5px] font-medium border transition-colors truncate ${
                    photoGuideTab === 'HAND'
                      ? 'bg-[#F6ECD5] dark:bg-[#E5C57B]/18 text-[#6E4F12] dark:text-[#F5E7C4] border-[#C9A353] dark:border-[#E5C57B]/65 font-semibold'
                      : 'bg-[#FAF7F2] dark:bg-white/5 text-[#5D5863] dark:text-[#ABA69E] border-[#E5DDD0] dark:border-white/10 hover:text-[#18161B] dark:hover:text-[#F5F2EC]'
                  }`}
                >
                  {t(lang, 'photoGuideHandTab')}
                </button>
              </div>

              {/* Clean full visual reference photo with exact matching silhouette overlay */}
              <div className="relative aspect-[3/4] w-full rounded-2xl overflow-hidden bg-[#0A0A0D] border border-[#E5DDD0] dark:border-white/10">
                <img
                  src={photoModalPreviewSrc}
                  alt={t(lang, 'photoGuideExampleTitle')}
                  referrerPolicy="no-referrer"
                  className={`w-full h-full object-cover ${
                    photoGuideTab === 'NECK' ? 'object-top' : 'object-center'
                  }`}
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-65">
                  {renderPoseSilhouetteSvg(
                    photoGuideTab,
                    photoGuideTab === (isPhotoGuideHandCategory ? 'HAND' : 'NECK')
                      ? effectivePhotoGuideSlot
                      : undefined,
                    'w-full h-full'
                  )}
                </div>
              </div>

              <p className="text-[11px] leading-snug text-center text-[#4E4954] dark:text-[#DCD7CF] px-1">
                {t(
                  lang,
                  photoGuideTab === 'HAND'
                    ? 'photoGuideHandPoseCaption'
                    : 'photoGuideNeckPoseCaption'
                )}
              </p>

              {/* Direct action buttons: Take photo | Gallery */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPhotoExampleModalOpen(false);
                    if (!cameraCaptureOpen) {
                      openCameraCapture(
                        photoGuideTab === 'HAND' ? 'environment' : 'user'
                      );
                    }
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-full bg-[#E5C57B] hover:bg-[#EDD28F] text-[#14120E] text-xs font-semibold transition-colors"
                >
                  <Camera className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    {t(lang, 'photoCaptureTakeCta')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPhotoExampleModalOpen(false);
                    closeCameraCapture();
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center justify-center gap-1 h-9 px-3 rounded-full bg-[#F2EDE4] hover:bg-[#E7DFCF] dark:bg-white/10 dark:hover:bg-white/16 border border-[#E2D9CB] dark:border-white/15 text-[#18161B] dark:text-[#F5F2EC] text-xs font-medium transition-colors shrink-0"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#8F6A20] dark:text-[#E5C57B]" />
                  <span>{t(lang, 'photoCaptureGalleryShort')}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
      </>}
    </div>
  );
};
