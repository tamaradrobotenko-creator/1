/**
 * Shared zero-runtime-dependency Smart Product Studio V9.1 core & server persistence module.
 *
 * Safe to import from BOTH Node.js (server.ts) and browser (Vite/React) because it has
 * ZERO browser/Firebase/import.meta.env runtime imports.
 *
 * Provides:
 * - Single source of truth for content-hash-based computeArApprovalHash (client & server)
 * - Durable http(s):// URL validation (rejects blob:, data:, idb:// on publish)
 * - Strict publication status & readiness validation
 * - Pre-migration V9 schema readiness probe (never strips V9 columns)
 * - Safe transactional variant reconciliation plan & rollback executor
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export type EarringPairConfig =
  | 'identical_pair'
  | 'mirrored_pair'
  | 'asymmetric_pair'
  | 'left_only'
  | 'right_only'
  | 'universal_single';

export type ArSourceMode = 'storefront' | 'technical' | 'existing_png';

export interface StudioSideCalibration {
  anchorX: number;
  anchorY: number;
  scale: number;
  rotationDeg: number;
  offsetX: number;
  offsetY: number;
}

export const DEFAULT_SIDE_CALIBRATION: StudioSideCalibration = {
  anchorX: 0.5,
  anchorY: 0.5,
  scale: 1,
  rotationDeg: 0,
  offsetX: 0,
  offsetY: 0,
};

export const V9_STUDIO_CATEGORIES = new Set([
  'bracelet',
  'earrings',
  'ring',
  'chain',
  'pendant',
  'brooch',
  'cuff',
  'cross',
  'set',
  'anklet',
]);

const CUSTOM_CATEGORY_SLUG_RE = /^[a-z0-9][a-z0-9_-]{1,48}$/;

export function isValidStudioCategorySlug(category: string): boolean {
  const c = String(category || '').trim().toLowerCase();
  return V9_STUDIO_CATEGORIES.has(c) || CUSTOM_CATEGORY_SLUG_RE.test(c);
}

export function isTemporaryDraftSku(sku: string): boolean {
  const s = String(sku || '').trim().toUpperCase();
  return !s || s.startsWith('DRAFT-') || s.startsWith('TEMP-');
}

const V9_BASE_CHECKLIST_KEYS = [
  'correctShape',
  'stoneAndDetailFidelity',
  'colorsAndSharpness',
  'cleanTransparency',
  'physicalScale',
  'naturalPlacement',
] as const;

export function isDurableHttpMediaUrl(raw: unknown): boolean {
  const val = String(raw || '').trim();
  if (!val) return false;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isSideAwareCategory(category: string): boolean {
  const c = String(category || '').trim().toLowerCase();
  return c === 'earrings' || c === 'cuff';
}

export function requiredArSides(
  category: string,
  pairConfig: EarringPairConfig | null
): { needPrimary: boolean; needLeft: boolean; needRight: boolean; canMirror: boolean } {
  if (!isSideAwareCategory(category)) {
    return { needPrimary: true, needLeft: false, needRight: false, canMirror: false };
  }
  switch (pairConfig) {
    case 'mirrored_pair':
      return { needPrimary: false, needLeft: true, needRight: true, canMirror: true };
    case 'asymmetric_pair':
      return { needPrimary: false, needLeft: true, needRight: true, canMirror: false };
    case 'left_only':
      return { needPrimary: false, needLeft: true, needRight: false, canMirror: false };
    case 'right_only':
      return { needPrimary: false, needLeft: false, needRight: true, canMirror: false };
    case 'identical_pair':
    case 'universal_single':
    default:
      return { needPrimary: true, needLeft: false, needRight: false, canMirror: false };
  }
}

export interface ArHashInput {
  category: string;
  sourceMode: ArSourceMode;
  primaryContentHash: string;
  leftContentHash: string;
  rightContentHash: string;
  pairConfig: EarringPairConfig | null;
  mirroredConfirmed: boolean;
  widthMm: string;
  heightMm: string;
  externalDiameterMm: string;
  internalDiameterMm: string;
  bailSizeMm: string;
  mainCalibration: StudioSideCalibration;
  leftCalibration: StudioSideCalibration;
  rightCalibration: StudioSideCalibration;
}

function roundCal(c?: Partial<StudioSideCalibration> | null): number[] {
  const ax = Number(c?.anchorX ?? 0.5);
  const ay = Number(c?.anchorY ?? 0.5);
  const sc = Number(c?.scale ?? 1);
  const rot = Number(c?.rotationDeg ?? 0);
  const ox = Number(c?.offsetX ?? 0);
  const oy = Number(c?.offsetY ?? 0);
  return [
    Math.round((Number.isFinite(ax) ? ax : 0.5) * 1000),
    Math.round((Number.isFinite(ay) ? ay : 0.5) * 1000),
    Math.round((Number.isFinite(sc) ? sc : 1) * 1000),
    Math.round((Number.isFinite(rot) ? rot : 0) * 10),
    Math.round((Number.isFinite(ox) ? ox : 0) * 10),
    Math.round((Number.isFinite(oy) ? oy : 0) * 10),
  ];
}

/**
 * Deterministic AR approval hash shared identically by client and server.
 * Uses byte-level content hashes of AR sprite images so converting temporary
 * data:/idb:// references into permanent Supabase Storage https:// URLs without
 * modifying pixels keeps AR approval valid, while any pixel, mask, side,
 * dimension, or calibration edit immediately invalidates approval.
 */
export function computeArApprovalHash(input: ArHashInput): string {
  const stable = JSON.stringify({
    v: 2,
    c: String(input.category || '').trim().toLowerCase(),
    sm: String(input.sourceMode || 'storefront').trim(),
    ph: String(input.primaryContentHash || '').trim(),
    lh: String(input.leftContentHash || '').trim(),
    rh: String(input.rightContentHash || '').trim(),
    pc: String(input.pairConfig || '').trim(),
    mc: input.mirroredConfirmed ? 1 : 0,
    w: String(input.widthMm ?? '').trim(),
    h: String(input.heightMm ?? '').trim(),
    ed: String(input.externalDiameterMm ?? '').trim(),
    id: String(input.internalDiameterMm ?? '').trim(),
    bs: String(input.bailSizeMm ?? '').trim(),
    cm: roundCal(input.mainCalibration),
    cl: roundCal(input.leftCalibration),
    cr: roundCal(input.rightCalibration),
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < stable.length; i++) {
    const ch = stable.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `arv2_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}_${stable.length}`;
}

export interface PublishValidationIssue {
  code: string;
  step: number;
  messageRu: string;
  messageUa: string;
}

export interface PublishValidationResult {
  ok: boolean;
  issues: PublishValidationIssue[];
  computedArHash: string;
}

export function toFiniteNumOrNull(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export function sanitizeDurableHttpUrl(raw: unknown): string | null {
  const val = String(raw || '').trim();
  if (!val) return null;
  if (!isDurableHttpMediaUrl(val)) return null;
  return val.slice(0, 1024);
}

/**
 * Strictly validates explicit publicationStatus.
 * - Missing / empty -> defaults safely to 'draft' (NEVER auto-publishes!)
 * - 'draft' | 'published' -> accepted
 * - Any other value -> rejected (HTTP 400)
 */
export function parseExplicitPublicationStatus(
  body: Record<string, unknown>
):
  | { ok: true; status: 'draft' | 'published' }
  | { ok: false; error: string } {
  const raw =
    body.publicationStatus !== undefined
      ? body.publicationStatus
      : body.publication_status;
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, status: 'draft' };
  }
  const normalized = String(raw).trim().toLowerCase();
  if (normalized === 'draft' || normalized === 'published') {
    return { ok: true, status: normalized };
  }
  return {
    ok: false,
    error: `Недопустимый статус публикации: "${normalized}". Допустимы только "draft" или "published".`,
  };
}

function normalizeServerCalibration(raw: unknown): StudioSideCalibration {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const ax = Number(c.anchorX ?? DEFAULT_SIDE_CALIBRATION.anchorX);
  const ay = Number(c.anchorY ?? DEFAULT_SIDE_CALIBRATION.anchorY);
  const sc = Number(c.scale ?? DEFAULT_SIDE_CALIBRATION.scale);
  const rot = Number(c.rotationDeg ?? DEFAULT_SIDE_CALIBRATION.rotationDeg);
  const ox = Number(c.offsetX ?? DEFAULT_SIDE_CALIBRATION.offsetX);
  const oy = Number(c.offsetY ?? DEFAULT_SIDE_CALIBRATION.offsetY);
  return {
    anchorX: Number.isFinite(ax) ? ax : 0.5,
    anchorY: Number.isFinite(ay) ? ay : 0.5,
    scale: Number.isFinite(sc) ? sc : 1,
    rotationDeg: Number.isFinite(rot) ? rot : 0,
    offsetX: Number.isFinite(ox) ? ox : 0,
    offsetY: Number.isFinite(oy) ? oy : 0,
  };
}

export function serverComputeArApprovalHash(input: Record<string, unknown>): string {
  const cal = (input.arCalibration && typeof input.arCalibration === 'object'
    ? input.arCalibration
    : {}) as Record<string, unknown>;

  const category = String(input.category || '').trim().toLowerCase();
  const rawSourceMode = String(input.arSourceMode || 'storefront').trim();
  const sourceMode: ArSourceMode =
    rawSourceMode === 'technical' || rawSourceMode === 'existing_png'
      ? rawSourceMode
      : 'storefront';

  const rawPair = String(input.pairConfig || '').trim();
  const pairConfig: EarringPairConfig | null = isSideAwareCategory(category)
    ? ((rawPair || 'mirrored_pair') as EarringPairConfig)
    : null;

  const mainCal = normalizeServerCalibration(
    cal.main ?? {
      anchorX: input.anchorX,
      anchorY: input.anchorY,
      scale: input.defaultScale,
      rotationDeg: input.baseAngleDeg,
      offsetX: input.fitOffsetX,
      offsetY: input.fitOffsetY,
    }
  );

  return computeArApprovalHash({
    category,
    sourceMode,
    primaryContentHash: String(input.arPrimaryContentHash ?? input.primaryContentHash ?? '').trim(),
    leftContentHash: String(input.arLeftContentHash ?? input.leftContentHash ?? '').trim(),
    rightContentHash: String(input.arRightContentHash ?? input.rightContentHash ?? '').trim(),
    pairConfig,
    mirroredConfirmed: Boolean(input.arMirroredConfirmed ?? input.mirroredConfirmed),
    widthMm: String(input.widthMm ?? '').trim(),
    heightMm: String(input.heightMm ?? '').trim(),
    externalDiameterMm: String(input.externalDiameterMm ?? '').trim(),
    internalDiameterMm: String(input.internalDiameterMm ?? '').trim(),
    bailSizeMm: String(input.bailSizeMm ?? '').trim(),
    mainCalibration: mainCal,
    leftCalibration: normalizeServerCalibration(cal.left),
    rightCalibration: normalizeServerCalibration(cal.right),
  });
}

/**
 * Strict server-side publication validator (V9.1.3).
 * NOTE: Never reads `legacy_ar_exempt` or `legacyArExempt` from the client payload.
 * Legacy AR exemption may ONLY be enabled via the server-controlled `options.allowLegacyArExempt`
 * flag after authoritative DB verification.
 */
export function validateStrictPublishPayload(
  payload: Record<string, unknown>,
  options?: { allowLegacyArExempt?: boolean }
): PublishValidationResult {
  const allowLegacyArExempt = options?.allowLegacyArExempt === true;
  const issues: PublishValidationIssue[] = [];
  const category = String(payload.category || '').trim().toLowerCase();
  const nameUa = String(payload.nameUa || '').trim();
  const nameRu = String(payload.nameRu || '').trim();
  const sku = String(payload.ourSku || '').trim();
  const isSideAware = isSideAwareCategory(category);
  const pairConfig = (isSideAware
    ? String(payload.pairConfig || 'mirrored_pair').trim()
    : null) as EarringPairConfig | null;

  if (!isValidStudioCategorySlug(category)) {
    issues.push({
      code: 'category_invalid',
      step: 1,
      messageRu: 'Выберите корректную категорию товара.',
      messageUa: 'Оберіть коректну категорію товару.',
    });
  }
  if (!sku) {
    issues.push({
      code: 'sku_missing',
      step: 1,
      messageRu: 'Отсутствует артикул (SKU).',
      messageUa: 'Відсутній артикул (SKU).',
    });
  } else if (payload.skuPending === true || isTemporaryDraftSku(sku)) {
    issues.push({
      code: 'sku_not_finalized',
      step: 1,
      messageRu:
        'Артикул не подтверждён, так как не удалось загрузить список существующих артикулов. Повторите загрузку каталога перед публикацией.',
      messageUa:
        'Артикул не підтверджено, оскільки не вдалося завантажити список існуючих артикулів. Повторіть завантаження каталогу перед публікацією.',
    });
  }
  if (nameUa.length < 2 || nameRu.length < 2) {
    issues.push({
      code: 'names_missing',
      step: 1,
      messageRu: 'Укажите название товара на обоих языках (UA и RU).',
      messageUa: 'Вкажіть назву товару обома мовами (UA та RU).',
    });
  }

  // Storefront media durability validation
  const rawGallery = Array.isArray(payload.galleryImages)
    ? payload.galleryImages.map((u) => String(u || '').trim()).filter(Boolean)
    : [];
  const rawCatalogUrl = String(payload.catalogImageUrl || '').trim();
  const allStorefrontUrls = rawGallery.length > 0 ? rawGallery : rawCatalogUrl ? [rawCatalogUrl] : [];

  if (allStorefrontUrls.length === 0) {
    issues.push({
      code: 'photos_missing',
      step: 2,
      messageRu: 'Добавьте хотя бы 1 фото витрины.',
      messageUa: 'Додайте щонайменше 1 фото вітрини.',
    });
  } else {
    const nonDurablePhoto = allStorefrontUrls.find((u) => !isDurableHttpMediaUrl(u));
    if (nonDurablePhoto || (rawCatalogUrl && !isDurableHttpMediaUrl(rawCatalogUrl))) {
      issues.push({
        code: 'storefront_media_not_durable',
        step: 2,
        messageRu:
          'Не все фотографии витрины загружены в хранилище (временные blob/data ссылки запрещены при публикации).',
        messageUa:
          'Не всі фотографії вітрини завантажені у сховище (тимчасові blob/data посилання заборонені при публікації).',
      });
    }
  }

  // Variants validation (check active variants for storefront readiness, all variants for negative stock)
  const variants = Array.isArray(payload.variants)
    ? (payload.variants as Array<Record<string, unknown>>)
    : [];
  const activeVariants = variants.filter((v) => !(v.isArchived === true || v.is_archived === true));

  if (activeVariants.length === 0) {
    issues.push({
      code: 'variants_missing',
      step: 5,
      messageRu: 'Добавьте хотя бы 1 активный вариант с ценой и остатком.',
      messageUa: 'Додайте щонайменше 1 активний варіант з ціною та залишком.',
    });
  } else {
    const hasValidPrice = activeVariants.every(
      (v) => Number(v.retailPrice ?? v.retail_price ?? 0) > 0
    );
    if (!hasValidPrice) {
      issues.push({
        code: 'price_invalid',
        step: 5,
        messageRu: 'Для всех активных вариантов укажите корректную цену больше 0.',
        messageUa: 'Для всіх активних варіантів вкажіть коректну ціну більше 0.',
      });
    }
    const negativeStock = variants.some((v) => {
      const raw = v.stockQty ?? v.stock_qty;
      return raw !== undefined && raw !== null && raw !== '' && Number(raw) < 0;
    });
    if (negativeStock) {
      issues.push({
        code: 'stock_negative',
        step: 5,
        messageRu: 'Остаток не может быть отрицательным.',
        messageUa: 'Залишок не може бути відʼємним.',
      });
    }
    const seenSizes = new Set<string>();
    let hasDuplicateSize = false;
    for (const v of activeVariants) {
      const sz = String(v.variantSize ?? v.sizeValue ?? v.variant_size ?? '').trim().toLowerCase();
      if (!sz) continue;
      if (seenSizes.has(sz)) {
        hasDuplicateSize = true;
        break;
      }
      seenSizes.add(sz);
    }
    if (hasDuplicateSize) {
      issues.push({
        code: 'variant_duplicate_size',
        step: 5,
        messageRu: 'Обнаружены дублирующиеся размеры вариантов.',
        messageUa: 'Виявлено дубльовані розміри варіантів.',
      });
    }
  }

  if (category === 'ring' && (payload.ringSizeMode === 'adjustable' || payload.ringSizeMode === 'universal')) {
    const minD = toFiniteNumOrNull(payload.ringMinDiameterMm);
    const maxD = toFiniteNumOrNull(payload.ringMaxDiameterMm);
    if (minD !== null && maxD !== null && minD > maxD) {
      issues.push({
        code: 'ring_range_invalid',
        step: 5,
        messageRu: 'Минимальный диаметр кольца больше максимального.',
        messageUa: 'Мінімальний діаметр каблучки більший за максимальний.',
      });
    }
  }

  if (category === 'bracelet' || category === 'chain') {
    const minL = toFiniteNumOrNull(payload.minLengthCm);
    const maxL = toFiniteNumOrNull(payload.maxLengthCm);
    if (minL !== null && maxL !== null && minL > maxL) {
      issues.push({
        code: 'length_range_invalid',
        step: 5,
        messageRu: 'Минимальная длина больше максимальной.',
        messageUa: 'Мінімальна довжина більша за максимальну.',
      });
    }
  }

  // Required AR assets & durable URL enforcement (skipped ONLY for server-verified legacy_ar_exempt edits without new AR approval)
  const computedArHash = serverComputeArApprovalHash(payload);

  if (!allowLegacyArExempt) {
    const reqSides = requiredArSides(category, pairConfig);
    const spritePrimary = String(payload.tryonSpriteUrl || '').trim();
    const spriteLeft = String(payload.tryonSpriteLeftUrl || '').trim();
    const spriteRight = String(payload.tryonSpriteRightUrl || '').trim();
    const primaryContentHash = String(payload.arPrimaryContentHash ?? payload.primaryContentHash ?? '').trim();
    const leftContentHash = String(payload.arLeftContentHash ?? payload.leftContentHash ?? '').trim();
    const rightContentHash = String(payload.arRightContentHash ?? payload.rightContentHash ?? '').trim();

    if (reqSides.needPrimary) {
      if (!spritePrimary) {
        issues.push({
          code: 'ar_asset_missing',
          step: 4,
          messageRu: 'Для публикации требуется подготовленный AR-спрайт без фона.',
          messageUa: 'Для публікації потрібен підготовлений AR-спрайт без фону.',
        });
      } else if (!isDurableHttpMediaUrl(spritePrimary)) {
        issues.push({
          code: 'ar_media_not_durable',
          step: 4,
          messageRu: 'AR-спрайт не загружен в постоянное хранилище (временные blob/data ссылки запрещены).',
          messageUa: 'AR-спрайт не завантажено у постійне сховище (тимчасові blob/data посилання заборонені).',
        });
      }
      if (!primaryContentHash) {
        issues.push({
          code: 'ar_content_hash_missing',
          step: 4,
          messageRu: 'Отсутствует контрольный хэш AR-изображения. Подтвердите AR-актив заново.',
          messageUa: 'Відсутній контрольний хеш AR-зображення. Підтвердіть AR-актив повторно.',
        });
      }
    } else {
      if (reqSides.needLeft) {
        if (!spriteLeft) {
          issues.push({
            code: 'ar_left_missing',
            step: 4,
            messageRu: 'Требуется AR-спрайт для левой стороны.',
            messageUa: 'Потрібен AR-спрайт для лівого боку.',
          });
        } else if (!isDurableHttpMediaUrl(spriteLeft)) {
          issues.push({
            code: 'ar_media_not_durable',
            step: 4,
            messageRu: 'Левый AR-спрайт не загружен в постоянное хранилище.',
            messageUa: 'Лівий AR-спрайт не завантажено у постійне сховище.',
          });
        }
        if (!leftContentHash) {
          issues.push({
            code: 'ar_content_hash_missing',
            step: 4,
            messageRu: 'Отсутствует контрольный хэш левого AR-спрайта. Подтвердите AR-актив заново.',
            messageUa: 'Відсутній контрольний хеш лівого AR-спрайту. Підтвердіть AR-актив повторно.',
          });
        }
      }
      if (reqSides.needRight) {
        if (!spriteRight) {
          issues.push({
            code: 'ar_right_missing',
            step: 4,
            messageRu: 'Требуется AR-спрайт для правой стороны.',
            messageUa: 'Потрібен AR-спрайт для правого боку.',
          });
        } else if (!isDurableHttpMediaUrl(spriteRight)) {
          issues.push({
            code: 'ar_media_not_durable',
            step: 4,
            messageRu: 'Правый AR-спрайт не загружен в постоянное хранилище.',
            messageUa: 'Правий AR-спрайт не завантажено у постійне сховище.',
          });
        }
        if (!rightContentHash) {
          issues.push({
            code: 'ar_content_hash_missing',
            step: 4,
            messageRu: 'Отсутствует контрольный хэш правого AR-спрайта. Подтвердите AR-актив заново.',
            messageUa: 'Відсутній контрольний хеш правого AR-спрайту. Підтвердіть AR-актив повторно.',
          });
        }
      }
    }

    // Checklist validation
    const checklist =
      payload.arQualityChecklist && typeof payload.arQualityChecklist === 'object'
        ? (payload.arQualityChecklist as Record<string, unknown>)
        : {};
    const baseOk = V9_BASE_CHECKLIST_KEYS.every((k) => checklist[k] === true);
    const orientOk = !isSideAware || checklist.leftRightOrientation === true;
    if (!baseOk || !orientOk) {
      issues.push({
        code: 'ar_checklist_incomplete',
        step: 4,
        messageRu: 'Подтвердите все пункты проверки качества AR-актива.',
        messageUa: 'Підтвердіть усі пункти перевірки якості AR-активу.',
      });
    }

    // Strict server-side AR approval & non-empty hash match
    const providedHash = String(payload.arApprovedHash ?? payload.arApprovalHash ?? '').trim();
    const arStatus = String(payload.arApprovalStatus || '').trim();

    if (arStatus !== 'approved') {
      issues.push({
        code: 'ar_not_approved',
        step: 4,
        messageRu: 'AR-актив не подтверждён (нажмите «Подтвердить AR-актив»).',
        messageUa: 'AR-актив не підтверджено (натисніть «Підтвердити AR-актив»).',
      });
    } else if (!providedHash) {
      issues.push({
        code: 'ar_hash_missing',
        step: 4,
        messageRu: 'Отсутствует подпись подтверждения AR-актива. Подтвердите AR-актив в разделе 04.',
        messageUa: 'Відсутній підпис підтвердження AR-активу. Підтвердіть AR-актив у розділі 04.',
      });
    } else if (providedHash !== computedArHash) {
      issues.push({
        code: 'ar_approval_stale',
        step: 4,
        messageRu: 'AR-параметры или изображение изменились после подтверждения — подтвердите AR-актив повторно.',
        messageUa: 'AR-параметри або зображення змінилися після підтвердження — підтвердіть AR-актив повторно.',
      });
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    computedArHash,
  };
}

export function isV9MigrationMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
  const code = String(obj.code || '');
  const msg = `${String(obj.message || '')} ${String(obj.details || '')} ${String(obj.hint || '')}`.toLowerCase();
  return (
    code === '42703' ||
    code === '42P01' ||
    code === '42883' ||
    code === 'PGRST202' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache') ||
    msg.includes('could not find the function')
  );
}

export const DEFAULT_MAX_AR_ASSET_BYTES = 10 * 1024 * 1024; // 10 MB
export const DEFAULT_MAX_AR_IMAGE_DIMENSION = 8192;
export const DEFAULT_MAX_AR_IMAGE_PIXELS = 33_554_432; // ~33.5 MP

export function computeAvailableQty(stockQty: number, reservedQty: number): number {
  const s = Number.isFinite(stockQty) ? Math.max(0, Math.round(stockQty)) : 0;
  const r = Number.isFinite(reservedQty) ? Math.max(0, Math.round(reservedQty)) : 0;
  return Math.max(s - r, 0);
}

export interface AuthorizedStorageTarget {
  bucket: string;
  objectPath: string;
  normalizedUrl: string;
}

/**
 * Strictly validates that a URL points ONLY to an authorized Supabase Storage public
 * object on the configured project host and allowlisted bucket, with a safe object path.
 * Never allows arbitrary external URLs, redirects, path traversal, or non-Storage endpoints.
 */
export function parseAuthorizedSupabaseStorageUrl(
  rawUrl: unknown,
  expectedSupabaseUrl: string,
  allowedBuckets: ReadonlyArray<string>
): { ok: true; target: AuthorizedStorageTarget } | { ok: false; reason: string } {
  const raw = String(rawUrl || '').trim();
  if (!raw) return { ok: false, reason: 'URL is empty' };
  if (/(?:^|[\\/])(?:\.\.|%2e%2e|%2e\.|\.%2e)(?:[\\/?#]|$)/i.test(raw)) {
    return { ok: false, reason: 'Path traversal sequence in storage URL' };
  }

  let expected: URL;
  try {
    expected = new URL(String(expectedSupabaseUrl || '').trim());
  } catch {
    return { ok: false, reason: 'Server Supabase URL is not configured' };
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, reason: 'Malformed URL' };
  }

  if (parsed.protocol !== 'https:' && !(expected.protocol === 'http:' && parsed.protocol === 'http:')) {
    return { ok: false, reason: `Unsupported protocol: ${parsed.protocol}` };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Credentials in URL are not allowed' };
  }
  if (parsed.host.toLowerCase() !== expected.host.toLowerCase()) {
    return { ok: false, reason: 'URL host does not match authorized Supabase project' };
  }

  const prefix = '/storage/v1/object/public/';
  if (!parsed.pathname.startsWith(prefix)) {
    return { ok: false, reason: 'URL path is not a public Supabase Storage object path' };
  }

  const remainder = parsed.pathname.slice(prefix.length);
  const slashIdx = remainder.indexOf('/');
  if (slashIdx <= 0) {
    return { ok: false, reason: 'Missing storage bucket or object path' };
  }

  const bucket = remainder.slice(0, slashIdx);
  const rawObjectPath = remainder.slice(slashIdx + 1);

  const normalizedAllowed = new Set(allowedBuckets.map((b) => String(b || '').trim()).filter(Boolean));
  if (!normalizedAllowed.has(bucket)) {
    return { ok: false, reason: `Storage bucket "${bucket}" is not authorized` };
  }

  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(rawObjectPath);
  } catch {
    return { ok: false, reason: 'Invalid URL encoding in object path' };
  }

  if (
    !decodedPath ||
    decodedPath.startsWith('/') ||
    decodedPath.includes('\\') ||
    decodedPath.includes('\0') ||
    /[\r\n\t]/.test(decodedPath)
  ) {
    return { ok: false, reason: 'Unsafe storage object path' };
  }

  const segments = decodedPath.split('/');
  if (segments.some((seg) => seg === '' || seg === '.' || seg === '..')) {
    return { ok: false, reason: 'Path traversal or empty segment in storage object path' };
  }

  return {
    ok: true,
    target: {
      bucket,
      objectPath: decodedPath,
      normalizedUrl: `${expected.origin}${prefix}${bucket}/${rawObjectPath}`,
    },
  };
}

export interface InspectedImageResult {
  format: 'png' | 'webp' | 'jpeg';
  width: number;
  height: number;
  byteLength: number;
  contentHash: string;
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 8) | bytes[offset + 1]) >>> 0;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8)) >>> 0;
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16)) >>> 0;
}

function parseImageFormatAndDimensions(
  bytes: Uint8Array
): { ok: true; format: 'png' | 'webp' | 'jpeg'; width: number; height: number } | { ok: false; reason: string } {
  // PNG: 8-byte signature + IHDR chunk (width @ 16..19, height @ 20..23)
  if (
    bytes.byteLength >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a &&
    bytes[12] === 0x49 &&
    bytes[13] === 0x48 &&
    bytes[14] === 0x44 &&
    bytes[15] === 0x52
  ) {
    const width = readUint32BE(bytes, 16);
    const height = readUint32BE(bytes, 20);
    return { ok: true, format: 'png', width, height };
  }

  // WebP: RIFF....WEBP
  if (
    bytes.byteLength >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (chunk === 'VP8X' && bytes.byteLength >= 30) {
      const width = readUint24LE(bytes, 24) + 1;
      const height = readUint24LE(bytes, 27) + 1;
      return { ok: true, format: 'webp', width, height };
    }
    if (chunk === 'VP8 ' && bytes.byteLength >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      const width = readUint16LE(bytes, 26) & 0x3fff;
      const height = readUint16LE(bytes, 28) & 0x3fff;
      return { ok: true, format: 'webp', width, height };
    }
    if (chunk === 'VP8L' && bytes.byteLength >= 25 && bytes[20] === 0x2f) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      return { ok: true, format: 'webp', width, height };
    }
    return { ok: false, reason: 'Corrupted or unsupported WebP header' };
  }

  // JPEG: FF D8 FF ... SOFn marker
  if (bytes.byteLength >= 16 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    while (offset + 4 < bytes.byteLength) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      while (offset < bytes.byteLength && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.byteLength) break;
      const marker = bytes[offset];
      offset++;
      if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > bytes.byteLength) break;
      const segLen = readUint16BE(bytes, offset);
      if (segLen < 2 || offset + segLen > bytes.byteLength) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && segLen >= 7) {
        const height = readUint16BE(bytes, offset + 3);
        const width = readUint16BE(bytes, offset + 5);
        return { ok: true, format: 'jpeg', width, height };
      }
      offset += segLen;
    }
    return { ok: false, reason: 'Corrupted JPEG header (no SOF marker found)' };
  }

  return { ok: false, reason: 'Unsupported or invalid image format (only PNG, WebP, JPEG allowed)' };
}

export async function sha256HexFromBytes(bytes: Uint8Array): Promise<string> {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
    const arr = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < arr.length; i++) {
      hex += arr[i].toString(16).padStart(2, '0');
    }
    return `sha256:${hex}`;
  }
  throw new Error('Web Crypto SHA-256 is unavailable in this runtime');
}

/**
 * Validates raw downloaded image bytes (size, magic bytes, header dimensions, max pixels)
 * and computes an authoritative SHA-256 content hash (`sha256:<hex>`).
 */
export async function inspectImageBytesAndComputeSha256(
  bytes: Uint8Array,
  limits?: {
    maxBytes?: number;
    maxDimension?: number;
    maxPixels?: number;
  }
): Promise<{ ok: true; image: InspectedImageResult } | { ok: false; code: string; reason: string }> {
  const maxBytes = limits?.maxBytes ?? DEFAULT_MAX_AR_ASSET_BYTES;
  const maxDim = limits?.maxDimension ?? DEFAULT_MAX_AR_IMAGE_DIMENSION;
  const maxPixels = limits?.maxPixels ?? DEFAULT_MAX_AR_IMAGE_PIXELS;

  if (!bytes || bytes.byteLength === 0) {
    return { ok: false, code: 'ar_asset_empty', reason: 'Image file is empty' };
  }
  if (bytes.byteLength > maxBytes) {
    return {
      ok: false,
      code: 'ar_asset_too_large',
      reason: `Image exceeds max size of ${Math.round(maxBytes / (1024 * 1024))} MB`,
    };
  }

  const header = parseImageFormatAndDimensions(bytes);
  if (!header.ok) {
    return { ok: false, code: 'ar_asset_invalid_format', reason: header.reason };
  }
  if (header.width < 1 || header.height < 1 || header.width > maxDim || header.height > maxDim) {
    return {
      ok: false,
      code: 'ar_asset_invalid_dimensions',
      reason: `Image dimensions ${header.width}x${header.height} exceed allowed limit (${maxDim}px)`,
    };
  }
  if (header.width * header.height > maxPixels) {
    return {
      ok: false,
      code: 'ar_asset_invalid_dimensions',
      reason: `Image pixel count (${header.width * header.height}) exceeds allowed limit`,
    };
  }

  const contentHash = await sha256HexFromBytes(bytes);
  return {
    ok: true,
    image: {
      format: header.format,
      width: header.width,
      height: header.height,
      byteLength: bytes.byteLength,
      contentHash,
    },
  };
}

export type TrustedStorageDownloader = (
  bucket: string,
  objectPath: string
) => Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: string }>;

export interface ServerArVerificationResult {
  ok: boolean;
  issues: PublishValidationIssue[];
  verifiedHashes: {
    primary: string;
    left: string;
    right: string;
  };
  computedArHash: string;
}

/**
 * Independently verifies approved AR assets on the server by reading their actual
 * bytes through the trusted Supabase Storage SDK (NEVER fetching arbitrary URLs),
 * validating image format/dimensions/size, computing SHA-256 over the real bytes,
 * comparing against the client-submitted content hashes, and recomputing the full
 * AR approval hash from the server-computed byte hashes.
 */
export async function verifyApprovedArAssetsOnServer(params: {
  payload: Record<string, unknown>;
  expectedSupabaseUrl: string;
  allowedBuckets: ReadonlyArray<string>;
  downloadObject: TrustedStorageDownloader;
  maxBytes?: number;
}): Promise<ServerArVerificationResult> {
  const { payload, expectedSupabaseUrl, allowedBuckets, downloadObject, maxBytes } = params;
  const issues: PublishValidationIssue[] = [];

  const category = String(payload.category || '').trim().toLowerCase();
  const isSideAware = isSideAwareCategory(category);
  const pairConfig = (isSideAware
    ? String(payload.pairConfig || 'mirrored_pair').trim()
    : null) as EarringPairConfig | null;
  const reqSides = requiredArSides(category, pairConfig);

  const sideSpecs: Array<{
    key: 'primary' | 'left' | 'right';
    required: boolean;
    url: string;
    claimedHash: string;
    labelRu: string;
    labelUa: string;
  }> = [
    {
      key: 'primary',
      required: reqSides.needPrimary,
      url: String(payload.tryonSpriteUrl || '').trim(),
      claimedHash: String(payload.arPrimaryContentHash ?? payload.primaryContentHash ?? '').trim(),
      labelRu: 'основной AR-спрайт',
      labelUa: 'основний AR-спрайт',
    },
    {
      key: 'left',
      required: reqSides.needLeft,
      url: String(payload.tryonSpriteLeftUrl || '').trim(),
      claimedHash: String(payload.arLeftContentHash ?? payload.leftContentHash ?? '').trim(),
      labelRu: 'левый AR-спрайт',
      labelUa: 'лівий AR-спрайт',
    },
    {
      key: 'right',
      required: reqSides.needRight,
      url: String(payload.tryonSpriteRightUrl || '').trim(),
      claimedHash: String(payload.arRightContentHash ?? payload.rightContentHash ?? '').trim(),
      labelRu: 'правый AR-спрайт',
      labelUa: 'правий AR-спрайт',
    },
  ];

  const verifiedHashes = { primary: '', left: '', right: '' };

  for (const spec of sideSpecs) {
    if (!spec.url) {
      if (spec.required) {
        issues.push({
          code: `ar_${spec.key}_missing`,
          step: 4,
          messageRu: `Отсутствует обязательный ${spec.labelRu}.`,
          messageUa: `Відсутній обов’язковий ${spec.labelUa}.`,
        });
      }
      continue;
    }

    const parsedTarget = parseAuthorizedSupabaseStorageUrl(
      spec.url,
      expectedSupabaseUrl,
      allowedBuckets
    );
    if (!parsedTarget.ok) {
      issues.push({
        code: 'ar_asset_untrusted_url',
        step: 4,
        messageRu: `Недопустимый источник для ${spec.labelRu}: разрешены только файлы из защищённого хранилища LoveLook.`,
        messageUa: `Неприпустиме джерело для ${spec.labelUa}: дозволені лише файли із захищеного сховища LoveLook.`,
      });
      continue;
    }

    const dl = await downloadObject(parsedTarget.target.bucket, parsedTarget.target.objectPath);
    if (!dl.ok) {
      issues.push({
        code: 'ar_asset_inaccessible',
        step: 4,
        messageRu: `Не удалось проверить ${spec.labelRu} в хранилище (файл отсутствует или недоступен).`,
        messageUa: `Не вдалося перевірити ${spec.labelUa} у сховищі (файл відсутній або недоступний).`,
      });
      continue;
    }

    const inspected = await inspectImageBytesAndComputeSha256(dl.bytes, { maxBytes });
    if (!inspected.ok) {
      issues.push({
        code: inspected.code,
        step: 4,
        messageRu: `Файл для ${spec.labelRu} не прошёл проверку формата/размера: ${inspected.reason}.`,
        messageUa: `Файл для ${spec.labelUa} не пройшов перевірку формату/розміру: ${inspected.reason}.`,
      });
      continue;
    }

    verifiedHashes[spec.key] = inspected.image.contentHash;

    if (spec.required && (!spec.claimedHash || spec.claimedHash !== inspected.image.contentHash)) {
      issues.push({
        code: 'ar_asset_content_mismatch',
        step: 4,
        messageRu: `Содержимое файла (${spec.labelRu}) не совпадает с подтверждённой версией. Подтвердите AR-актив повторно в разделе 04.`,
        messageUa: `Вміст файлу (${spec.labelUa}) не збігається з підтвердженою версією. Підтвердіть AR-актив повторно у розділі 04.`,
      });
    }
  }

  // Recompute approval hash using ONLY server-computed byte hashes
  const computedArHash = serverComputeArApprovalHash({
    ...payload,
    arPrimaryContentHash: verifiedHashes.primary,
    arLeftContentHash: verifiedHashes.left,
    arRightContentHash: verifiedHashes.right,
  });

  const providedHash = String(payload.arApprovedHash ?? payload.arApprovalHash ?? '').trim();
  if (issues.length === 0 && (!providedHash || providedHash !== computedArHash)) {
    issues.push({
      code: 'ar_approval_stale',
      step: 4,
      messageRu: 'Серверная проверка выявила несоответствие подписи AR-актива. Подтвердите AR-актив повторно в разделе 04.',
      messageUa: 'Серверна перевірка виявила невідповідність підпису AR-активу. Підтвердіть AR-актив повторно у розділі 04.',
    });
  }

  return {
    ok: issues.length === 0,
    issues,
    verifiedHashes,
    computedArHash,
  };
}

/**
 * Verifies that mandatory V9.1.2 database schema objects exist before performing
 * remote Studio draft saves, revision saves, or publications.
 */
export async function checkV9SchemaReady(
  client: SupabaseClient
): Promise<{ ready: boolean; missingItems: string[] }> {
  const missingItems: string[] = [];

  const prodProbe = await client
    .from('products')
    .select('id, publication_status, ar_approval_status, ar_approved_hash, version, legacy_ar_exempt')
    .limit(1);
  if (prodProbe.error && isV9MigrationMissingError(prodProbe.error)) {
    missingItems.push('products.publication_status / ar_approval_status / ar_approved_hash / version / legacy_ar_exempt');
  }

  const varProbe = await client
    .from('product_variants')
    .select('id, is_archived')
    .limit(1);
  if (varProbe.error && isV9MigrationMissingError(varProbe.error)) {
    missingItems.push('product_variants.is_archived');
  }

  const privProbe = await client
    .from('product_studio_private')
    .select('product_id')
    .limit(1);
  if (privProbe.error && isV9MigrationMissingError(privProbe.error)) {
    missingItems.push('public.product_studio_private');
  }

  const revProbe = await client
    .from('product_draft_revisions')
    .select('product_id, base_version, revision_version')
    .limit(1);
  if (revProbe.error && isV9MigrationMissingError(revProbe.error)) {
    missingItems.push('public.product_draft_revisions (base_version / revision_version)');
  }

  return {
    ready: missingItems.length === 0,
    missingItems,
  };
}

export class OptimisticConcurrencyError extends Error {
  readonly code: 'edit_conflict' | 'revision_conflict';
  readonly expectedVersion: number | null;
  readonly currentVersion: number | null;

  constructor(
    code: 'edit_conflict' | 'revision_conflict',
    expectedVersion: number | null,
    currentVersion: number | null
  ) {
    super(
      `${code}: expected version ${String(expectedVersion)} does not match current version ${String(currentVersion)}`
    );
    this.name = 'OptimisticConcurrencyError';
    this.code = code;
    this.expectedVersion = expectedVersion;
    this.currentVersion = currentVersion;
  }
}

/**
 * Exact integer optimistic version check (ZERO timestamp tolerance).
 */
export function assertExactProductVersion(
  expectedVersion: number | null | undefined,
  currentVersion: number
): void {
  if (expectedVersion === null || expectedVersion === undefined) return;
  if (!Number.isInteger(expectedVersion) || expectedVersion !== currentVersion) {
    throw new OptimisticConcurrencyError('edit_conflict', expectedVersion, currentVersion);
  }
}

/**
 * Exact integer optimistic revision check (detects concurrent draft revision overwrites).
 */
export function assertExactRevisionVersion(
  expectedRevisionVersion: number | null | undefined,
  existingRevisionVersion: number | null
): void {
  if (existingRevisionVersion !== null) {
    if (
      expectedRevisionVersion === null ||
      expectedRevisionVersion === undefined ||
      expectedRevisionVersion !== existingRevisionVersion
    ) {
      throw new OptimisticConcurrencyError(
        'revision_conflict',
        expectedRevisionVersion ?? null,
        existingRevisionVersion
      );
    }
    return;
  }
  if (expectedRevisionVersion !== null && expectedRevisionVersion !== undefined && expectedRevisionVersion > 0) {
    throw new OptimisticConcurrencyError('revision_conflict', expectedRevisionVersion, null);
  }
}

// =============================================================================
// Transactional Variant Reconciliation Engine (mirrors save_product_with_variants_v9)
// =============================================================================

export class StockBelowReservedError extends Error {
  readonly code = 'stock_below_reserved';
  readonly variantSize: string;
  readonly requestedStock: number;
  readonly reservedQty: number;

  constructor(variantSize: string, requestedStock: number, reservedQty: number) {
    super(
      `stock_below_reserved: stock_qty (${requestedStock}) cannot be less than reserved_qty (${reservedQty}) for variant "${variantSize}"`
    );
    this.name = 'StockBelowReservedError';
    this.variantSize = variantSize;
    this.requestedStock = requestedStock;
    this.reservedQty = reservedQty;
  }
}

export interface ExistingVariantRecord {
  id: string;
  product_id: string;
  variant_size: string;
  variant_sku: string;
  retail_price: number;
  stock_qty: number;
  reserved_qty: number;
  is_archived?: boolean;
  length_mode?: string;
  base_length_cm?: number | null;
  extender_cm?: number | null;
}

export interface IncomingVariantInput {
  id?: string | null;
  variantSize: string;
  variantSku: string;
  retailPrice: number;
  stockQty?: number | null;
  /** When false on an existing variant, stockQty is ignored and authoritative DB stock_qty is preserved. */
  stockDirty?: boolean;
  isArchived?: boolean;
  lengthMode?: 'fixed' | 'adjustable';
  baseLengthCm?: number | null;
  extenderCm?: number | null;
}

export interface VariantReconciliationPlan {
  toUpdate: Array<{
    id: string;
    variant_size: string;
    variant_sku: string;
    retail_price: number;
    stock_qty: number;
    reserved_qty: number;
    is_archived: boolean;
    length_mode: 'fixed' | 'adjustable';
    base_length_cm: number | null;
    extender_cm: number | null;
  }>;
  toInsert: Array<{
    product_id: string;
    variant_size: string;
    variant_sku: string;
    retail_price: number;
    stock_qty: number;
    reserved_qty: number;
    is_archived: boolean;
    length_mode: 'fixed' | 'adjustable';
    base_length_cm: number | null;
    extender_cm: number | null;
  }>;
  toArchiveIds: string[];
  toDeleteIds: string[];
  protectedIds: string[];
}

export function buildSafeVariantReconciliationPlan(params: {
  productId: string;
  existingVariants: ExistingVariantRecord[];
  incomingVariants: IncomingVariantInput[];
  referencedOrderVariantIds?: ReadonlySet<string>;
  allowDeleteObsolete?: boolean;
}): VariantReconciliationPlan {
  const { productId, existingVariants, incomingVariants } = params;
  const byId = new Map<string, ExistingVariantRecord>();
  const bySize = new Map<string, ExistingVariantRecord>();

  for (const ev of existingVariants) {
    byId.set(ev.id, ev);
    bySize.set(ev.variant_size.trim().toLowerCase(), ev);
  }

  const keptIds = new Set<string>();
  const toUpdate: VariantReconciliationPlan['toUpdate'] = [];
  const toInsert: VariantReconciliationPlan['toInsert'] = [];

  for (const inc of incomingVariants) {
    const cleanSize = inc.variantSize.trim();
    const matchById = inc.id && byId.has(inc.id) ? byId.get(inc.id)! : null;
    const matchBySize = !matchById ? bySize.get(cleanSize.toLowerCase()) || null : null;
    const matched = matchById || matchBySize;

    const cleanPrice = Math.max(0, Number(inc.retailPrice) || 0);
    const hasExplicitStock =
      inc.stockDirty !== false &&
      inc.stockQty !== undefined &&
      inc.stockQty !== null &&
      Number.isFinite(Number(inc.stockQty));
    const lengthMode: 'fixed' | 'adjustable' = inc.lengthMode === 'adjustable' ? 'adjustable' : 'fixed';

    if (matched && !keptIds.has(matched.id)) {
      keptIds.add(matched.id);
      const reserved = Math.max(0, Math.round(Number(matched.reserved_qty) || 0));
      const requestedStock = hasExplicitStock
        ? Math.round(Number(inc.stockQty))
        : Math.max(0, Math.round(Number(matched.stock_qty) || 0));

      if (requestedStock < 0) {
        throw new Error(`Negative stock_qty (${requestedStock}) for variant "${cleanSize}"`);
      }
      if (requestedStock < reserved) {
        throw new StockBelowReservedError(cleanSize, requestedStock, reserved);
      }

      toUpdate.push({
        id: matched.id,
        variant_size: cleanSize,
        variant_sku: inc.variantSku.trim(),
        retail_price: cleanPrice,
        stock_qty: requestedStock,
        reserved_qty: reserved,
        is_archived: Boolean(inc.isArchived),
        length_mode: lengthMode,
        base_length_cm: inc.baseLengthCm ?? null,
        extender_cm: inc.extenderCm ?? null,
      });
    } else {
      const requestedStock = hasExplicitStock ? Math.round(Number(inc.stockQty)) : 0;
      if (requestedStock < 0) {
        throw new Error(`Negative stock_qty (${requestedStock}) for variant "${cleanSize}"`);
      }
      toInsert.push({
        product_id: productId,
        variant_size: cleanSize,
        variant_sku: inc.variantSku.trim(),
        retail_price: cleanPrice,
        stock_qty: requestedStock,
        reserved_qty: 0,
        is_archived: Boolean(inc.isArchived),
        length_mode: lengthMode,
        base_length_cm: inc.baseLengthCm ?? null,
        extender_cm: inc.extenderCm ?? null,
      });
    }
  }

  // Omitted existing variants are NEVER deleted and NEVER have their stock_qty mutated.
  // They are archived cleanly so UUIDs, historical orders, reservations, and physical stock remain intact.
  const toArchiveIds: string[] = [];
  for (const ev of existingVariants) {
    if (keptIds.has(ev.id)) continue;
    toArchiveIds.push(ev.id);
  }

  return {
    toUpdate,
    toInsert,
    toArchiveIds,
    toDeleteIds: [],
    protectedIds: [...toArchiveIds],
  };
}

export interface TransactionalStoreAdapter<TProduct> {
  snapshot(): { product: TProduct | null; variants: ExistingVariantRecord[] };
  restore(snap: { product: TProduct | null; variants: ExistingVariantRecord[] }): void;
  saveProduct(product: TProduct): Promise<string>;
  updateVariant(row: VariantReconciliationPlan['toUpdate'][number]): Promise<void>;
  insertVariant(row: VariantReconciliationPlan['toInsert'][number]): Promise<string>;
  archiveVariant(id: string): Promise<void>;
  deleteVariant?(id: string): Promise<void>;
}

export async function executeAtomicProductAndVariantsSave<TProduct>(params: {
  adapter: TransactionalStoreAdapter<TProduct>;
  product: TProduct;
  incomingVariants: IncomingVariantInput[];
  referencedOrderVariantIds?: ReadonlySet<string>;
  allowDeleteObsolete?: boolean;
}): Promise<
  | { ok: true; productId: string; plan: VariantReconciliationPlan }
  | { ok: false; error: string; code?: string; rolledBack: boolean }
> {
  const before = params.adapter.snapshot();
  try {
    const productId = await params.adapter.saveProduct(params.product);
    const plan = buildSafeVariantReconciliationPlan({
      productId,
      existingVariants: before.variants,
      incomingVariants: params.incomingVariants,
      referencedOrderVariantIds: params.referencedOrderVariantIds,
      allowDeleteObsolete: params.allowDeleteObsolete,
    });

    for (const u of plan.toUpdate) {
      await params.adapter.updateVariant(u);
    }
    for (const ins of plan.toInsert) {
      await params.adapter.insertVariant(ins);
    }
    for (const archId of plan.toArchiveIds) {
      await params.adapter.archiveVariant(archId);
    }

    return { ok: true, productId, plan };
  } catch (err) {
    params.adapter.restore(before);
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      code: err instanceof StockBelowReservedError ? err.code : undefined,
      rolledBack: true,
    };
  }
}
