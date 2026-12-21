import { bp001Length } from '../lib/braceletLength';
import { CatalogProduct as SupabaseCatalogProduct } from '../hooks/useCatalog';
import {
  AppLanguage,
  CatalogProduct,
  GemstoneType,
  MetalType,
  ProductCategory,
} from '../types/jewelry';
import { createDefaultArContract } from './firestoreService';
import { localizeJewelryText, localizeVariantSize } from './i18n';
import { parseVariantAdjustableLength } from './productSubgroups';
import { getProductCalibrationLocal } from '../utils/spriteCalibration';

function normalizeAssetUrlKey(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed, 'https://lovelook.local');
    return `${parsed.origin}${parsed.pathname}`.toLowerCase();
  } catch {
    return trimmed.split('?')[0].split('#')[0].toLowerCase();
  }
}

/**
 * Returns true if a URL corresponds to a transparent virtual try-on PNG / `Фото_Примерка` asset
 * so it is strictly excluded from the product card gallery/carousel.
 */
export function isTryOnAssetUrl(
  candidateUrl: string | null | undefined,
  excludedTryOnUrls: Array<string | null | undefined> = []
): boolean {
  const raw = (candidateUrl || '').trim();
  if (!raw) return true;
  const candidateKey = normalizeAssetUrlKey(raw);

  for (const ex of excludedTryOnUrls) {
    const exTrimmed = (ex || '').trim();
    if (!exTrimmed) continue;
    if (exTrimmed === raw || normalizeAssetUrlKey(exTrimmed) === candidateKey) {
      return true;
    }
  }

  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    // keep raw string
  }
  const lower = decoded.toLowerCase();
  return (
    /\/sprites\//i.test(lower) ||
    /(?:^|[/_-])(tryon|try-on|sprite|ar_sprite|foto_primerka|photo_primerka)(?:[/_.-]|$)/i.test(lower) ||
    /_ar_\d+\.png(?:\?|$)/i.test(lower) ||
    /фото[\s_-]*примерк|фото[\s_-]*примірк/i.test(lower)
  );
}

export const MAX_DISPLAY_PHOTOS = 5;

/**
 * Builds a deduplicated product card gallery array (max 5 display photos) starting with the main photo,
 * strictly excluding transparent virtual try-on PNGs (`Фото_Примерка` / try-on sprites).
 */
export function filterProductGalleryImages(params: {
  primaryPhotoUrl?: string | null;
  galleryImages?: Array<string | null | undefined> | null;
  tryOnUrls?: Array<string | null | undefined>;
  maxPhotos?: number;
}): string[] {
  const excluded = params.tryOnUrls ?? [];
  const limit = params.maxPhotos ?? MAX_DISPLAY_PHOTOS;
  const seen = new Set<string>();
  const result: string[] = [];

  const pushIfValid = (raw: string | null | undefined) => {
    if (result.length >= limit) return;
    const trimmed = (raw || '').trim();
    if (!trimmed) return;
    if (isTryOnAssetUrl(trimmed, excluded)) return;
    const key = normalizeAssetUrlKey(trimmed);
    if (seen.has(key)) return;
    seen.add(key);
    result.push(trimmed);
  };

  pushIfValid(params.primaryPhotoUrl);
  if (Array.isArray(params.galleryImages)) {
    for (const img of params.galleryImages) {
      pushIfValid(img);
    }
  }

  // Fallback only if product has zero non-try-on photos at all
  if (result.length === 0 && params.primaryPhotoUrl?.trim()) {
    const primaryTrimmed = params.primaryPhotoUrl.trim();
    if (!isTryOnAssetUrl(primaryTrimmed, excluded)) {
      result.push(primaryTrimmed);
    }
  }

  return result.slice(0, limit);
}

function resolveCategoryAndGroups(rawCategory: string): {
  category: ProductCategory;
  groupIds: string[];
} {
  const norm = (rawCategory || '').trim().toLowerCase();
  const dynamicGroupId = norm ? `cat_${norm}` : '';
  const withDynamic = (base: string[]) =>
    dynamicGroupId && !base.includes(dynamicGroupId) ? [...base, dynamicGroupId] : base;

  if (
    norm.includes('brooch') ||
    norm.includes('брош') ||
    norm.includes('булавк')
  ) {
    return { category: 'PENDANTS', groupIds: withDynamic(['group_brooch']) };
  }
  if (
    norm.includes('earring') ||
    norm.includes('серьг') ||
    norm.includes('сереж') ||
    norm.includes('пусет') ||
    norm.includes('конго')
  ) {
    return { category: 'EARRINGS', groupIds: withDynamic(['group_earrings']) };
  }
  if (
    norm.includes('ring') ||
    norm.includes('кольц') ||
    norm.includes('каблуч')
  ) {
    return { category: 'RINGS', groupIds: withDynamic(['group_rings']) };
  }
  if (norm.includes('bracelet') || norm.includes('браслет')) {
    return { category: 'BRACELETS', groupIds: withDynamic(['group_bracelets']) };
  }
  if (
    norm.includes('chain') ||
    norm.includes('цепоч') ||
    norm.includes('ланцюж') ||
    norm.includes('колье') ||
    norm.includes('кольє')
  ) {
    return { category: 'CHAINS', groupIds: withDynamic(['group_chains']) };
  }
  if (
    norm.includes('pendant') ||
    norm.includes('кулон') ||
    norm.includes('подвес') ||
    norm.includes('підвіс')
  ) {
    return { category: 'PENDANTS', groupIds: withDynamic(['group_pendants']) };
  }

  return {
    category: 'EARRINGS',
    groupIds: dynamicGroupId ? [dynamicGroupId] : ['group_earrings'],
  };
}

function resolveMetal(coating: string | null): MetalType {
  const norm = (coating || '').toLowerCase();
  if (norm.includes('род') || norm.includes('rhod') || norm.includes('бел') || norm.includes('біл')) {
    return 'WHITE_GOLD_750';
  }
  if (norm.includes('роз') || norm.includes('rose')) {
    return 'ROSE_GOLD_585';
  }
  if (norm.includes('серебр') || norm.includes('сріб') || norm.includes('silver')) {
    return 'SILVER_925';
  }
  return 'YELLOW_GOLD_585';
}

function resolveGemstone(insertStone: string | null): GemstoneType {
  const norm = (insertStone || '').trim().toLowerCase();
  if (!norm || /без\s*камн|без\s*встав|нет|none|-/.test(norm)) {
    return 'NONE';
  }
  if (/жемчуг|перл|pearl|перламутр/.test(norm)) return 'PEARL';
  if (/изумруд|смарагд|emerald|зел[её]н/.test(norm)) return 'EMERALD';
  if (/сапфир|сапфір|sapphire|син[иій]/.test(norm)) return 'SAPPHIRE';
  if (/рубин|руб[іи]н|ruby|красн|червон/.test(norm)) return 'RUBY';
  if (/цитрин|citrine|янтар|бурштин/.test(norm)) return 'CITRINE';
  return 'DIAMOND';
}

export function mapSupabaseProductToApp(
  item: SupabaseCatalogProduct,
  lang: AppLanguage
): CatalogProduct {
  const { category, groupIds } = resolveCategoryAndGroups(item.category);
  const metal = resolveMetal(item.coating);

  const variants = item.variants ?? [];
  const firstAvailable = variants.find((v) => v.available_qty > 0);
  const primaryVariant = firstAvailable ?? variants[0];
  const totalAvailable = variants.reduce(
    (sum, v) => sum + Math.max(0, Number(v.available_qty) || 0),
    0
  );

  const widthMm =
    item.width_mm !== null && Number.isFinite(Number(item.width_mm))
      ? Number(item.width_mm)
      : 0;
  const heightMm =
    item.height_mm !== null && Number.isFinite(Number(item.height_mm))
      ? Number(item.height_mm)
      : 0;
  const weightGrams =
    item.weight_g !== null && Number.isFinite(Number(item.weight_g))
      ? Number(item.weight_g)
      : 0;
  const resolvedBaseLenCm = (() => {
    if (
      item.base_length_cm !== undefined &&
      item.base_length_cm !== null &&
      Number.isFinite(Number(item.base_length_cm)) &&
      Number(item.base_length_cm) > 0
    ) {
      return Number(item.base_length_cm);
    }
    if (category === 'BRACELETS' || category === 'CHAINS') {
      const fromPrimary =
        primaryVariant?.base_length_cm ??
        parseVariantAdjustableLength(primaryVariant?.variant_size).baseCm;
      if (typeof fromPrimary === 'number' && Number.isFinite(fromPrimary) && fromPrimary > 0) {
        return fromPrimary;
      }
    }
    return 0;
  })();
  const insertStoneRu = (item.insert_stone || '').trim();
  const insertStoneUa =
    (item.insert_stone_ua || '').trim() ||
    localizeJewelryText(insertStoneRu, 'UA');
  const materialRu = (item.material || '').trim();
  const materialUa =
    (item.material_ua || '').trim() || localizeJewelryText(materialRu, 'UA');
  const coatingRu = (item.coating || '').trim();
  const coatingUa =
    (item.coating_ua || '').trim() || localizeJewelryText(coatingRu, 'UA');

  const localizedCoating =
    lang === 'UA'
      ? coatingUa || localizeJewelryText(coatingRu, 'UA')
      : localizeJewelryText(coatingRu, 'RU');
  const localizedMaterial =
    lang === 'UA'
      ? materialUa || localizeJewelryText(materialRu, 'UA')
      : localizeJewelryText(materialRu, 'RU');
  const localizedStone =
    lang === 'UA'
      ? insertStoneUa || localizeJewelryText(insertStoneRu, 'UA')
      : localizeJewelryText(insertStoneRu, 'RU');

  const gemstone = resolveGemstone(insertStoneRu || insertStoneUa);
  const localCal = getProductCalibrationLocal(item.our_sku);
  const anchorX = Number.isFinite(item.anchor_x)
    ? item.anchor_x
    : (localCal?.anchorX ?? 0.5);
  const anchorY = Number.isFinite(item.anchor_y)
    ? item.anchor_y
    : (localCal?.anchorY ?? (category === 'CHAINS' ? 0.14 : 0.15));
  const rawDbScale =
    Number.isFinite(item.default_scale) && item.default_scale > 0
      ? item.default_scale
      : null;
  const defaultScale =
    rawDbScale !== null && (Math.abs(rawDbScale - 1) > 0.005 || !localCal?.defaultScale)
      ? rawDbScale
      : (localCal?.defaultScale ?? rawDbScale ?? 1);
  const rawDbAngle = Number.isFinite(Number(item.base_angle_deg))
    ? Number(item.base_angle_deg)
    : 0;
  const baseAngleDeg =
    Math.abs(rawDbAngle) > 0.5 || localCal?.baseAngleDeg === undefined
      ? rawDbAngle
      : localCal.baseAngleDeg;
  const fitOffsetX =
    typeof item.fit_offset_x === 'number' && Number.isFinite(item.fit_offset_x)
      ? item.fit_offset_x
      : (localCal?.fitOffsetX ?? 0);
  const fitOffsetY =
    typeof item.fit_offset_y === 'number' && Number.isFinite(item.fit_offset_y)
      ? item.fit_offset_y
      : (localCal?.fitOffsetY ?? 0);

  const spriteUrl = item.tryon_sprite_url || '';
  const galleryImages = filterProductGalleryImages({
    primaryPhotoUrl: item.catalog_image_url,
    galleryImages: item.gallery_images,
    tryOnUrls: [spriteUrl, item.tryon_sprite_left_url, item.tryon_sprite_right_url],
  });
  const photoUrl = galleryImages[0] || item.catalog_image_url || '';

  const baseContract = createDefaultArContract(category, {
    sizeMm: {
      width: widthMm || 20,
      height: heightMm || 20,
    },
    layers: {
      primary: spriteUrl,
      secondary: '',
      back: '',
      specularMask: '',
    },
    anchors: {
      attachPoint: { x: anchorX, y: anchorY },
      pivotPoint: { x: anchorX, y: anchorY },
    },
    fitOffset: {
      x: fitOffsetX,
      y: fitOffsetY,
      scale: defaultScale,
      rotationDeg: 0,
    },
  });

  const displayName =
    lang === 'UA'
      ? item.name_ua || localizeJewelryText(item.name_ru, 'UA') || item.our_sku
      : item.name_ru || localizeJewelryText(item.name_ua, 'RU') || item.our_sku;

  const rawDesc =
    lang === 'UA'
      ? (item.description_ua || '').trim() ||
        localizeJewelryText(item.description_ru, 'UA')
      : (item.description_ru || '').trim() ||
        localizeJewelryText(item.description_ua, 'RU');

  const fallbackDesc = localizedCoating
    ? lang === 'UA'
      ? `Покриття: ${localizedCoating}`
      : lang === 'EN'
        ? `Coating: ${localizedCoating}`
        : `Покрытие: ${localizedCoating}`
    : '';

  const localizedVariants = variants.map((v) => ({
    ...v,
    variant_size: localizeVariantSize(v.variant_size, lang),
  }));

  return {
    id: `sb_${item.product_id}`,
    ourSku: item.our_sku,
    name: displayName,
    nameRu: (item.name_ru || '').trim() || undefined,
    nameUa: (item.name_ua || '').trim() || undefined,
    collection: localizedCoating || 'Xuping 18K',
    category,
    rawCategory: (item.category || '').trim().toLowerCase() || undefined,
    subgroupSlug: (item.subgroup_slug || '').trim() || undefined,
    subgroupNameUa: (item.subgroup_name_ua || '').trim() || undefined,
    subgroupNameRu: (item.subgroup_name_ru || '').trim() || undefined,
    claspType: (item.clasp_type || '').trim() || undefined,
    priceUah: primaryVariant ? Math.round(primaryVariant.retail_price) : 0,
    defaultMetal: metal,
    availableMetals: [metal],
    gemstone,
    stoneColors:
      Array.isArray(item.stone_colors) && item.stone_colors.length > 0
        ? item.stone_colors
        : undefined,
    coating: localizedCoating || undefined,
    coatingRu: coatingRu || undefined,
    coatingUa: coatingUa || undefined,
    material: localizedMaterial || undefined,
    materialRu: materialRu || undefined,
    materialUa: materialUa || undefined,
    insertStone: localizedStone || undefined,
    insertStoneRu: insertStoneRu || undefined,
    insertStoneUa: insertStoneUa || undefined,
    weightGrams,
    sizes: localizedVariants.map((v) => v.variant_size).filter(Boolean),
    lengthCm: (category === 'BRACELETS' && bp001Length(item.our_sku, primaryVariant?.base_length_cm ?? item.base_length_cm)?.baseCm) || resolvedBaseLenCm,
    widthMm,
    heightMm: category === 'BRACELETS' || category === 'CHAINS' ? 0 : heightMm,
    description: rawDesc || fallbackDesc,
    descriptionRu: (item.description_ru || '').trim() || undefined,
    descriptionUa: (item.description_ua || '').trim() || undefined,
    silhouette: '',
    newArrival: false,
    bestseller: false,
    published: true,
    inStock: variants.length > 0 ? totalAvailable > 0 : true,
    stockCount: totalAvailable,
    photoUrl,
    galleryImages,
    rating: 4.9,
    reviewsCount: 0,
    groupIds,
    contractVersion: 2,
    arContract: baseContract,
    tryonSpriteUrl: item.tryon_sprite_url,
    anchorX,
    anchorY,
    defaultScale,
    baseAngleDeg,
    variants: localizedVariants,
    source: 'supabase',
    publicationStatus: item.publication_status === 'draft' ? 'draft' : 'published',
    constructionTypeId: (item.construction_type_id || '').trim() || undefined,
    constructionTypeUa: (item.construction_type_ua || '').trim() || undefined,
    constructionTypeRu: (item.construction_type_ru || '').trim() || undefined,
    fasteningTypeId: (item.fastening_type_id || '').trim() || undefined,
    fasteningTypeUa: (item.fastening_type_ua || '').trim() || undefined,
    fasteningTypeRu: (item.fastening_type_ru || '').trim() || undefined,
    earringCalibration: item.ar_calibration,
    pairConfig: (item.pair_config || '').trim() || undefined,
    ringSizeMode: (item.ring_size_mode || '').trim() || undefined,
    ringSizingStandard:
      item.ring_sizing_standard === 'supplier_table' ? 'supplier_table' : undefined,
    ringMinDiameterMm:
      item.ring_min_diameter_mm !== undefined && item.ring_min_diameter_mm !== null && Number.isFinite(Number(item.ring_min_diameter_mm))
        ? Number(item.ring_min_diameter_mm)
        : undefined,
    ringMaxDiameterMm:
      item.ring_max_diameter_mm !== undefined && item.ring_max_diameter_mm !== null && Number.isFinite(Number(item.ring_max_diameter_mm))
        ? Number(item.ring_max_diameter_mm)
        : undefined,
    lengthAdjustMode: (item.length_adjust_mode || '').trim() || undefined,
    minLengthCm:
      item.min_length_cm !== undefined && item.min_length_cm !== null && Number.isFinite(Number(item.min_length_cm))
        ? Number(item.min_length_cm)
        : undefined,
    maxLengthCm:
      item.max_length_cm !== undefined && item.max_length_cm !== null && Number.isFinite(Number(item.max_length_cm))
        ? Number(item.max_length_cm)
        : undefined,
    fasteningPositionsCm: Array.isArray(item.fastening_positions_cm)
      ? item.fastening_positions_cm.filter((n) => Number.isFinite(Number(n))).map(Number)
      : undefined,
    tryonSpriteLeftUrl: item.tryon_sprite_left_url ?? null,
    tryonSpriteRightUrl: item.tryon_sprite_right_url ?? null,
    legacyArExempt: Boolean(item.legacy_ar_exempt === true),
  };
}
