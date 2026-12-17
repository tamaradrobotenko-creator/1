import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  generateRingReliefMapsFromUrl,
  RingReliefMaps,
  SpriteMetalTone,
} from '../utils/spriteProcessing';

/**
 * Коэффициент запаса WebGL-холста вокруг кольца (1.24×):
 * компактный буфер вокруг границ кольца даёт высокую чёткость (плотность пикселей)
 * и исключает обрезку контуров при небольшом 3D-наклоне.
 */
export const RING_3D_CANVAS_PAD = 1.24;

export type RingMetalFinish = Exclude<SpriteMetalTone, 'mixed'>;

export interface Ring3DRenderParams {
  /** URL чистого прозрачного PNG-спрайта кольца */
  spriteUrl: string;
  /** Полная ширина кольца в пикселях (из единого расчёта computeJewelryPlacements) */
  ringWidthPx: number;
  /** Видимая ширина выбранной фаланги пальца в пикселях */
  fingerWidthPx: number;
  /** Пропорция спрайта (height / width) */
  spriteAspect: number;
  /** Вертикальный якорь посадки ободка (0..1, обычно ~0.5) */
  anchorY: number;
  /** Угол наклона пальца в градусах (для живой игры бликов при повороте) */
  rollDeg: number;
  /** Горизонтальное перспективное сжатие кисти (0.78..1) */
  perspectiveScaleX?: number;
  /** Явный оттенок металла из карточки товара (позолота 18K / розовое золото / серебро-родий) */
  metalFinishHint?: RingMetalFinish | null;
  /** Направление света сцены в градусах (от Умного света ARTryOnStudio) */
  lightAngleDeg?: number;
  /** Экспозиция / яркость освещения сцены (0.75..1.35) */
  lightExposure?: number;
  /** Тёплый/холодный баланс освещения (-1..1) */
  lightWarmth?: number;
}

export interface Ring3DOverlayProps extends Ring3DRenderParams {
  /** CSS-фильтр адаптивной оптики (мягкая подгонка экспозиции под кадр) */
  cssFilter?: string;
  /** Вызывается при готовности первого 3D-кадра */
  onReady?: () => void;
  /** Вызывается при переходе на безопасный 2D-режим (если WebGL недоступен) */
  onFallback2D?: () => void;
}

/**
 * Единый расчёт размеров CSS/Canvas для живого `<Ring3DOverlay />` и экспорта снимка `renderRing3DToCanvas()`,
 * чтобы живой экран и сохранённый PNG совпадали до долей пикселя без растяжения.
 */
export function computeRing3DCanvasSize(
  ringWidthPx: number,
  spriteAspect: number
): {
  safeAspect: number;
  ringHeightPx: number;
  canvasW: number;
  canvasH: number;
} {
  const safeWidth = Math.max(16, Number.isFinite(ringWidthPx) ? ringWidthPx : 40);
  const safeAspect = Math.max(
    0.22,
    Math.min(1.65, Number.isFinite(spriteAspect) && spriteAspect > 0 ? spriteAspect : 0.65)
  );
  const ringHeightPx = safeWidth * safeAspect;
  const canvasW = Math.max(32, safeWidth * RING_3D_CANVAS_PAD);
  const canvasH = Math.max(
    32,
    Math.max(ringHeightPx, safeWidth * 0.42) * RING_3D_CANVAS_PAD
  );
  return { safeAspect, ringHeightPx, canvasW, canvasH };
}

/**
 * Определяет подсказку оттенка металла по текстовым полям товара (позолота 18K, родий/серебро, розовое золото).
 */
export function resolveRingMetalFinishHint(product: {
  coating?: string;
  coatingRu?: string;
  coatingUa?: string;
  defaultMetal?: string;
  name?: string;
}): RingMetalFinish | null {
  const joined = [
    product.coating,
    product.coatingRu,
    product.coatingUa,
    product.defaultMetal,
    product.name,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (
    /родий|родій|rhodium|серебр|сріб|silver|white_gold|platinum|біле|белое/.test(
      joined
    )
  ) {
    return 'silver';
  }
  if (/розов|рожев|rose_gold|rose|червон|красн|585/.test(joined)) {
    return 'rose_gold';
  }
  if (/18k|позолот|золот|gold/.test(joined)) {
    return 'yellow_gold';
  }
  return null;
}

// --- Проверка доступности WebGL и программного рендерера (SwiftShader / llvmpipe) ---
let cachedWebGLSupport: boolean | null = null;
let cachedSoftwareGl: boolean | null = null;

function probeWebGLCapabilities(): { supported: boolean; isSoftware: boolean } {
  if (cachedWebGLSupport !== null && cachedSoftwareGl !== null) {
    return { supported: cachedWebGLSupport, isSoftware: cachedSoftwareGl };
  }
  if (typeof document === 'undefined') {
    cachedWebGLSupport = false;
    cachedSoftwareGl = true;
    return { supported: false, isSoftware: true };
  }
  try {
    const probe = document.createElement('canvas');
    const gl =
      (probe.getContext('webgl2') as WebGL2RenderingContext | null) ||
      (probe.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) {
      cachedWebGLSupport = false;
      cachedSoftwareGl = true;
      return { supported: false, isSoftware: true };
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedWebGLSupport = true;
    cachedSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(
      gpu
    );
  } catch {
    cachedWebGLSupport = false;
    cachedSoftwareGl = true;
  }
  return { supported: cachedWebGLSupport, isSoftware: cachedSoftwareGl };
}

export function isRing3DWebGLAvailable(): boolean {
  return probeWebGLCapabilities().supported;
}

/**
 * Создаёт единую цельную 3D-поверхность кольца с мягким цилиндрическим огибанием фаланги (~86°).
 *
 * Ключевые преимущества:
 * - Левый и правый края лежат строго на плоскости Z = 0 в точках ±targetHalfW,
 *   благодаря чему реальная ширина кольца на экране совпадает с `ringWidthPx` до доли пикселя.
 * - Центр кольца плавно выступает вперёд к камере, создавая естественный объёмный изгиб
 *   и мягкое затухание света по краям — БЕЗ дублирующей синтетической шинки,
 *   БЕЗ жёсткого окклюдера, обрезающего края, и БЕЗ искажения контуров камней.
 */
function createSingleCurvedRingGeometry(
  targetHalfW: number,
  height: number,
  arcRadians = (86 * Math.PI) / 180,
  segsU = 64,
  segsV = 36
): { geometry: THREE.BufferGeometry; centerBulgeZ: number } {
  const geo = new THREE.BufferGeometry();
  const vertCount = (segsU + 1) * (segsV + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  const halfArc = arcRadians * 0.5;
  const sinHalf = Math.max(0.25, Math.sin(halfArc));
  const cosHalf = Math.cos(halfArc);
  // Радиус цилиндра подобран так, чтобы крайние точки (theta = ±halfArc) имели X = ±targetHalfW и Z = 0
  const radius = targetHalfW / sinHalf;
  const zOffset = -radius * cosHalf;
  const centerBulgeZ = radius * (1 - cosHalf);
  const halfH = height * 0.5;

  let vIdx = 0;
  for (let iv = 0; iv <= segsV; iv++) {
    const v = iv / segsV; // 0 (низ) -> 1 (верх)
    const y = (v - 0.5) * 2 * halfH;
    const vNorm = (v - 0.5) * 2;

    for (let iu = 0; iu <= segsU; iu++) {
      const u = iu / segsU; // 0 (левый край) -> 1 (правый край)
      const theta = (u - 0.5) * 2 * halfArc;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Полная целостность всех верхних и боковых дуг кольца: 100% пикселей спрайта видны и плавно изогнуты
      const x = radius * sinT;
      const z = radius * cosT + zOffset;

      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = y;
      positions[vIdx * 3 + 2] = z;

      normals[vIdx * 3] = sinT;
      normals[vIdx * 3 + 1] = vNorm * 0.04;
      normals[vIdx * 3 + 2] = cosT;

      uvs[vIdx * 2] = u;
      uvs[vIdx * 2 + 1] = v;
      vIdx++;
    }
  }

  const rowStride = segsU + 1;
  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * rowStride + iu;
      const b = a + 1;
      const c = (iv + 1) * rowStride + iu;
      const d = c + 1;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeTangents();
  return { geometry: geo, centerBulgeZ };
}

/**
 * Единый движок аккуратного 3D-рендера кольца в Three.js (строго ОДИН цельный слой).
 * Используется и в живом компоненте <Ring3DOverlay />, и в экспорте снимка renderRing3DToCanvas(),
 * обеспечивая 100% совпадение экрана примерки и сохранённого PNG.
 */
interface SingleLayerRingEngine {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  ringGroup: THREE.Group;
  applyMaps: (maps: RingReliefMaps, hint?: RingMetalFinish | null) => void;
  updateGeometryAndPose: (
    params: Ring3DRenderParams,
    maps: RingReliefMaps | null,
    canvasCssW: number,
    canvasCssH: number
  ) => void;
  renderNow: () => void;
  dispose: () => void;
}

function createSingleLayerRingEngine(
  canvas: HTMLCanvasElement
): SingleLayerRingEngine | null {
  const { supported, isSoftware: isSoftwareGl } = probeWebGLCapabilities();
  if (!supported) return null;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: !isSoftwareGl,
      preserveDrawingBuffer: true, // Нужно для стабильного сохранения снимка
      powerPreference: 'high-performance',
    });
  } catch {
    return null;
  }

  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setClearColor(0x000000, 0);
  // Учитываем полный devicePixelRatio (до 3× на Retina/смартфонах и минимум 2× на обычных экранах),
  // чтобы грани камней и металла кольца на пальце оставались такими же резкими, как в каталоге
  const targetDpr = isSoftwareGl
    ? 1
    : Math.min(3, Math.max(2, window.devicePixelRatio || 2));
  renderer.setPixelRatio(targetDpr);

  const scene = new THREE.Scene();

  // Студийная процедурная карта окружения (RoomEnvironment) для естественных бликов металла и камней
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envTarget.texture;
  pmremGenerator.dispose();

  // Телефото-камера (FOV 12°, Z = 30) — полностью исключает перспективное «раздувание» кольца
  const CAMERA_FOV = 12;
  const CAMERA_Z = 30;
  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, 0.5, 100);
  camera.position.set(0, 0, CAMERA_Z);
  camera.lookAt(0, 0, 0);

  // Мягкий ювелирный 3-точечный свет, бережно сохраняющий натуральный цвет позолоты/родия с фото
  const hemiLight = new THREE.HemisphereLight(0xffffff, 0xc8a78c, 1.32);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff9ee, 1.32);
  keyLight.position.set(4.5, 5.8, 12.0);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0xf4f7ff, 0.58);
  rimLight.position.set(-5.6, 2.8, 8.0);
  scene.add(rimLight);

  const ringGroup = new THREE.Group();
  scene.add(ringGroup);

  // СТРОГО ОДИН ЦЕЛЬНЫЙ 3D-МЕШ КОЛЬЦА (без синтетической дублирующей шинки и без обрезающего окклюдера)
  const initialSurface = createSingleCurvedRingGeometry(1, 0.65);
  let surfaceGeo: THREE.BufferGeometry = initialSurface.geometry;
  const surfaceMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    // Сбалансированная металличность и деликатный рельеф сохраняют 100% чёткости граней камней и цвета золота с фото
    metalness: 0.18,
    roughness: 0.44,
    bumpScale: 0.008,
    normalScale: new THREE.Vector2(0.24, 0.24),
    // Плавный антиалиасинг прозрачных краёв и ажурных прорезей без зубчатой обрезки
    transparent: true,
    alphaTest: 0.02,
    depthWrite: false,
    side: THREE.FrontSide,
    envMapIntensity: 0.62,
  });
  const surfaceMesh = new THREE.Mesh(surfaceGeo, surfaceMat);
  surfaceMesh.visible = false;
  ringGroup.add(surfaceMesh);

  let activeTextures: THREE.CanvasTexture[] = [];
  let lastMapsRef: RingReliefMaps | null = null;
  let lastGeoSig = '';
  let lastCanvasW = 0;
  let lastCanvasH = 0;

  const disposeTextures = () => {
    for (const tex of activeTextures) tex.dispose();
    activeTextures = [];
  };

  const applyMaps = (maps: RingReliefMaps, _hint?: RingMetalFinish | null) => {
    if (lastMapsRef === maps) return;
    lastMapsRef = maps;
    disposeTextures();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const albedoTex = new THREE.CanvasTexture(maps.albedoCanvas);
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.magFilter = THREE.LinearFilter;
    albedoTex.minFilter = THREE.LinearMipmapLinearFilter;
    albedoTex.anisotropy = maxAniso;
    albedoTex.needsUpdate = true;

    const heightTex = new THREE.CanvasTexture(maps.heightCanvas);
    heightTex.anisotropy = maxAniso;
    heightTex.needsUpdate = true;

    const normalTex = new THREE.CanvasTexture(maps.normalCanvas);
    normalTex.anisotropy = maxAniso;
    normalTex.needsUpdate = true;

    const roughnessTex = new THREE.CanvasTexture(maps.roughnessCanvas);
    roughnessTex.anisotropy = maxAniso;
    roughnessTex.needsUpdate = true;

    const metalnessTex = new THREE.CanvasTexture(maps.metalnessCanvas);
    metalnessTex.anisotropy = maxAniso;
    metalnessTex.needsUpdate = true;

    activeTextures = [albedoTex, heightTex, normalTex, roughnessTex, metalnessTex];

    surfaceMat.map = albedoTex;
    surfaceMat.bumpMap = heightTex;
    surfaceMat.normalMap = normalTex;
    surfaceMat.roughnessMap = roughnessTex;
    surfaceMat.metalnessMap = metalnessTex;
    surfaceMat.needsUpdate = true;
    surfaceMesh.visible = true;
  };

  const updateGeometryAndPose = (
    params: Ring3DRenderParams,
    maps: RingReliefMaps | null,
    canvasCssW: number,
    canvasCssH: number
  ) => {
    const safeW = Math.max(24, Math.round(canvasCssW));
    const safeH = Math.max(24, Math.round(canvasCssH));

    if (safeW !== lastCanvasW || safeH !== lastCanvasH) {
      lastCanvasW = safeW;
      lastCanvasH = safeH;
      renderer.setSize(safeW, safeH, false);
      camera.aspect = safeW / safeH;
      camera.updateProjectionMatrix();
    }

    // 1. Перевод пикселей в мировые координаты на плоскости Z = 0
    const visibleWorldH =
      2 * CAMERA_Z * Math.tan(THREE.MathUtils.degToRad(CAMERA_FOV * 0.5));
    const visibleWorldW = visibleWorldH * (safeW / safeH);
    const worldPerPxAtZ0 = visibleWorldW / safeW;

    const effectiveAspect = maps?.aspect ?? params.spriteAspect ?? 0.65;
    const clampedAspect = Math.max(0.22, Math.min(1.65, effectiveAspect));

    // Точная полуширина кольца строго по рассчитанному `ringWidthPx` (без искусственного раздутия)
    const targetHalfW = Math.max(0.12, params.ringWidthPx * 0.5 * worldPerPxAtZ0);
    const arcRad = (86 * Math.PI) / 180;
    const estCenterBulgeZ =
      (targetHalfW / Math.sin(arcRad * 0.5)) * (1 - Math.cos(arcRad * 0.5));
    // Компенсируем среднее приближение выпуклой части к камере, сохраняя природный aspect ratio
    const frontPlaneComp = (CAMERA_Z - estCenterBulgeZ * 0.58) / CAMERA_Z;
    const surfaceHeightW =
      params.ringWidthPx * clampedAspect * worldPerPxAtZ0 * frontPlaneComp;

    const geoSig = `${targetHalfW.toFixed(3)}|${surfaceHeightW.toFixed(3)}`;
    if (geoSig !== lastGeoSig) {
      lastGeoSig = geoSig;
      const built = createSingleCurvedRingGeometry(
        targetHalfW,
        surfaceHeightW,
        arcRad,
        isSoftwareGl ? 40 : 64,
        isSoftwareGl ? 24 : 36
      );
      surfaceMesh.geometry.dispose();
      surfaceMesh.geometry = built.geometry;
      surfaceGeo = built.geometry;
      surfaceMat.bumpScale = targetHalfW * 0.008;
    }

    // Едва заметный живой 3D-доворот по углу кисти (без деформации и без срезания дуг)
    const perspX = Math.max(0.75, Math.min(1, params.perspectiveScaleX ?? 1));
    const yawMagnitude = Math.acos(perspX) * 0.2;
    const rollRad = THREE.MathUtils.degToRad(params.rollDeg || 0);
    const dynamicYaw =
      Math.sin(rollRad) * 0.06 + (params.rollDeg >= 0 ? yawMagnitude : -yawMagnitude);
    ringGroup.rotation.set(0.04, dynamicYaw, 0);

    // Адаптивное освещение и блик в тон сцене
    const lightAngleRad = THREE.MathUtils.degToRad(
      (params.lightAngleDeg ?? -32) + (params.rollDeg || 0) * 0.7
    );
    keyLight.position.set(
      Math.cos(lightAngleRad) * 6.2,
      5.0 + Math.sin(lightAngleRad) * 1.6,
      12.0
    );
    rimLight.position.set(-Math.cos(lightAngleRad) * 5.6, 2.8, 8.0);

    const exposure = Math.max(
      0.88,
      Math.min(1.24, (params.lightExposure ?? 1.04) * 0.98)
    );
    renderer.toneMappingExposure = exposure;

    const warmth = Math.max(-1, Math.min(1, params.lightWarmth ?? 0.1));
    keyLight.color.setRGB(1, 0.97 + warmth * 0.018, 0.93 - warmth * 0.045);
  };

  const renderNow = () => {
    renderer.render(scene, camera);
  };

  const dispose = () => {
    disposeTextures();
    surfaceGeo.dispose();
    surfaceMat.dispose();
    envTarget.dispose();
    renderer.dispose();
  };

  return {
    renderer,
    scene,
    camera,
    ringGroup,
    applyMaps,
    updateGeometryAndPose,
    renderNow,
    dispose,
  };
}

/**
 * Аккуратный однослойный 3D-компонент примерки колец для LoveLook (Three.js + процедурные карты нормалей).
 *
 * Гарантирует:
 * - Строго ОДИН цельный слой кольца (без дублирующей синтетической шинки и без обрезанных «обрубков»)
 * - Точный масштаб под ширину выбранного пальца без перспективного раздувания
 * - Автоматический безопасный fallback на 2D-спрайт, если WebGL недоступен или потерял контекст.
 */
export const Ring3DOverlay: React.FC<Ring3DOverlayProps> = (props) => {
  const {
    spriteUrl,
    ringWidthPx,
    fingerWidthPx,
    spriteAspect,
    anchorY,
    rollDeg,
    perspectiveScaleX = 1,
    metalFinishHint = null,
    lightAngleDeg = -32,
    lightExposure = 1.04,
    lightWarmth = 0.1,
    cssFilter,
    onReady,
    onFallback2D,
  } = props;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<SingleLayerRingEngine | null>(null);
  const mapsRef = useRef<RingReliefMaps | null>(null);
  const latestPropsRef = useRef(props);
  latestPropsRef.current = props;

  const [webglFailed, setWebglFailed] = useState<boolean>(
    () => !isRing3DWebGLAvailable()
  );
  const [mapsReady, setMapsReady] = useState(false);
  const [resolvedAspect, setResolvedAspect] = useState<number>(
    () => spriteAspect || 0.65
  );

  const renderSchedulerRef = useRef<{
    busy: boolean;
    dirty: boolean;
    frameId: number;
    request: () => void;
    cancel: () => void;
  } | null>(null);

  useEffect(() => {
    if (spriteAspect && Number.isFinite(spriteAspect) && !mapsRef.current) {
      setResolvedAspect(spriteAspect);
    }
  }, [spriteAspect]);

  useEffect(() => {
    if (webglFailed) {
      onFallback2D?.();
    }
  }, [webglFailed, onFallback2D]);

  const { ringHeightPx, canvasW: canvasCssW, canvasH: canvasCssH } =
    computeRing3DCanvasSize(ringWidthPx, resolvedAspect);

  // 1. Инициализация WebGL-сцены и защита от потери контекста
  useEffect(() => {
    if (webglFailed) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    const engine = createSingleLayerRingEngine(canvas);
    if (!engine) {
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      setWebglFailed(true);
      return;
    }
    engineRef.current = engine;

    const { isSoftware: isSoftwareGl } = probeWebGLCapabilities();
    const scheduler = {
      busy: false,
      dirty: false,
      frameId: 0,
      cancel: () => {
        cancelAnimationFrame(scheduler.frameId);
        window.clearTimeout(scheduler.frameId);
        scheduler.busy = false;
        scheduler.dirty = false;
      },
      request: () => {
        if (scheduler.busy) {
          scheduler.dirty = true;
          return;
        }
        scheduler.busy = true;
        scheduler.frameId = requestAnimationFrame(() => {
          scheduler.dirty = false;
          const eng = engineRef.current;
          const p = latestPropsRef.current;
          const maps = mapsRef.current;
          if (eng && maps) {
            const asp = maps.aspect || p.spriteAspect || 0.65;
            const size = computeRing3DCanvasSize(p.ringWidthPx, asp);
            eng.applyMaps(maps, p.metalFinishHint);
            eng.updateGeometryAndPose(p, maps, size.canvasW, size.canvasH);
            eng.renderNow();
          }
          const done = () => {
            scheduler.busy = false;
            if (scheduler.dirty) scheduler.request();
          };
          if (isSoftwareGl && eng) {
            const gl = eng.renderer.getContext() as WebGL2RenderingContext;
            if (gl && typeof gl.fenceSync === 'function') {
              const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
              gl.flush();
              const poll = () => {
                const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
                if (status === gl.UNSIGNALED) {
                  scheduler.frameId = window.setTimeout(poll, 6);
                } else {
                  if (sync) gl.deleteSync(sync);
                  scheduler.frameId = window.setTimeout(done, 48);
                }
              };
              scheduler.frameId = window.setTimeout(poll, 6);
              return;
            }
          }
          done();
        });
      },
    };
    renderSchedulerRef.current = scheduler;

    return () => {
      canvas.removeEventListener('webglcontextlost', handleContextLost, false);
      scheduler.cancel();
      renderSchedulerRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, [webglFailed]);

  // 2. Загрузка и кеширование карт рельефа при смене товара
  useEffect(() => {
    if (!spriteUrl || webglFailed) return;
    let cancelled = false;
    setMapsReady(false);

    void generateRingReliefMapsFromUrl(spriteUrl, 1024).then((maps) => {
      if (cancelled) return;
      if (!maps) {
        setWebglFailed(true);
        return;
      }
      mapsRef.current = maps;
      if (maps.aspect && Number.isFinite(maps.aspect)) {
        setResolvedAspect(maps.aspect);
      }
      setMapsReady(true);
      renderSchedulerRef.current?.request();
      latestPropsRef.current.onReady?.();
    });

    return () => {
      cancelled = true;
    };
  }, [spriteUrl, webglFailed]);

  // 3. Обновление геометрии, угла и освещения без пересоздания WebGL-контекста
  useEffect(() => {
    if (webglFailed || !mapsReady) return;
    renderSchedulerRef.current?.request();
  }, [
    webglFailed,
    mapsReady,
    ringWidthPx,
    fingerWidthPx,
    resolvedAspect,
    anchorY,
    rollDeg,
    perspectiveScaleX,
    metalFinishHint,
    lightAngleDeg,
    lightExposure,
    lightWarmth,
  ]);

  // Безопасный однослойный 2D-fallback с мягким цилиндрическим затемнением краёв (без обрезки альфы)
  if (webglFailed) {
    return (
      <div className="relative w-full pointer-events-none">
        <img
          src={spriteUrl}
          alt=""
          referrerPolicy="no-referrer"
          style={{ filter: cssFilter }}
          className="relative block w-full h-auto pointer-events-none"
        />
        <div
          aria-hidden="true"
          style={{
            background:
              'linear-gradient(90deg, rgba(36,18,7,0.22) 0%, rgba(36,18,7,0.07) 12%, transparent 24%, transparent 76%, rgba(36,18,7,0.07) 88%, rgba(36,18,7,0.22) 100%)',
            mixBlendMode: 'multiply',
            WebkitMaskImage: `url("${spriteUrl}")`,
            maskImage: `url("${spriteUrl}")`,
            WebkitMaskSize: '100% 100%',
            maskSize: '100% 100%',
            WebkitMaskRepeat: 'no-repeat',
            maskRepeat: 'no-repeat',
          }}
          className="pointer-events-none absolute inset-0"
        />
      </div>
    );
  }

  return (
    <div
      style={{
        width: `${ringWidthPx.toFixed(1)}px`,
        height: `${ringHeightPx.toFixed(1)}px`,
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
          opacity: mapsReady ? 1 : 0,
          filter: cssFilter,
        }}
        className="pointer-events-none block transition-opacity duration-150"
      />
    </div>
  );
};

// --- Общий offscreen-рендерер для 1-в-1 экспорта снимка в handleDownloadSnapshot ---
let snapshotEngineSingleton: {
  canvas: HTMLCanvasElement;
  engine: SingleLayerRingEngine;
} | null = null;

function getOrCreateSnapshotEngine(): {
  canvas: HTMLCanvasElement;
  engine: SingleLayerRingEngine;
} | null {
  if (!isRing3DWebGLAvailable()) return null;
  if (snapshotEngineSingleton) return snapshotEngineSingleton;
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const engine = createSingleLayerRingEngine(canvas);
  if (!engine) return null;
  snapshotEngineSingleton = { canvas, engine };
  return snapshotEngineSingleton;
}

export interface RenderedRing3DSnapshot {
  /** Готовый прозрачный Canvas с отрендеренным 3D-кольцом */
  canvas: HTMLCanvasElement;
  /** Точная ширина области отрисовки на снимке (с учётом RING_3D_CANVAS_PAD) */
  drawW: number;
  /** Точная высота области отрисовки на снимке */
  drawH: number;
}

/**
 * Рендерит то же самое цельное однослойное 3D-кольцо в отдельный HTMLCanvasElement для `handleDownloadSnapshot`.
 * Возвращает `null`, если WebGL недоступен — тогда `ARTryOnStudio` безопасно переключится на 2D-отрисовку.
 */
export async function renderRing3DToCanvas(
  params: Ring3DRenderParams
): Promise<RenderedRing3DSnapshot | null> {
  if (!isRing3DWebGLAvailable()) return null;
  try {
    const maps = await generateRingReliefMapsFromUrl(params.spriteUrl, 1024);
    if (!maps) return null;

    const holder = getOrCreateSnapshotEngine();
    if (!holder) return null;

    const size = computeRing3DCanvasSize(
      params.ringWidthPx,
      maps.aspect || params.spriteAspect || 0.65
    );
    const outW = Math.max(48, Math.round(size.canvasW));
    const outH = Math.max(48, Math.round(size.canvasH));

    // Высокочёткий суперсэмплинг с учётом devicePixelRatio (до 3× / 1024px) для кристальной резкости на снимке
    const { isSoftware } = probeWebGLCapabilities();
    const deviceScale =
      typeof window !== 'undefined'
        ? Math.min(3, Math.max(2, window.devicePixelRatio || 2))
        : 2;
    const superSample = isSoftware
      ? 1
      : Math.min(deviceScale, 1024 / Math.max(outW, outH));
    const dpr = Math.max(1, superSample);
    holder.engine.renderer.setPixelRatio(dpr);

    holder.engine.applyMaps(maps, params.metalFinishHint);
    holder.engine.updateGeometryAndPose(params, maps, outW, outH);
    holder.engine.renderNow();

    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.round(outW * dpr);
    outCanvas.height = Math.round(outH * dpr);
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return null;
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(holder.canvas, 0, 0, outCanvas.width, outCanvas.height);

    return {
      canvas: outCanvas,
      drawW: size.canvasW,
      drawH: size.canvasH,
    };
  } catch {
    return null;
  }
}
