import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  EyeOff,
  ImagePlus,
  Layers,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { STUDIO_MODEL_IMAGES } from '../data/catalog';
import { buildStaffAuthHeaders } from '../lib/adminSession';
import { localizeJewelryText } from '../lib/i18n';
import { SUPABASE_MEDIA_BUCKET, supabase } from '../lib/supabase';
import {
  applyPerspectiveTiltToSprite,
  autoNormalizeBraceletSprite,
  autoNormalizeChainSprite,
  autoNormalizeRingSprite,
  base64ImageToFile,
  BraceletShape,
  composeFrontBackBraceletSprite,
  cropEarringHalfAndTrim,
  EarringCropMode,
  enhanceJewelrySprite,
  extractCleanJewelrySpriteFromWhiteBg,
  extractSingleEarring,
  fileToGeminiBase64,
  redrapeChainSpriteFromUrl,
  removeBackgroundFast,
  SpriteArSuitability,
  SpriteMetalTone,
  transformBraceletSpriteToWristArc,
  trimTransparentPng,
} from '../utils/spriteProcessing';
import {
  computeChainLengthGeometry,
  computeStudioNeckMetrics,
  formatChainLengthLabel,
  getChainLengthZoneHint,
  STANDARD_CHAIN_LENGTHS_CM,
} from '../utils/earringPlacement';
import {
  getDefaultSpriteCalibration,
  saveProductCalibrationLocal,
  SpriteCalibrationValues,
} from '../utils/spriteCalibration';
import { SpritePromptVaultPanel } from './SpritePromptVaultPanel';
import {
  buildVariantSku,
  detectCategoryFromContext,
  detectCoatingFromContext,
  ensureUniqueSku,
  extractSupplierSkuFromContext,
  findDuplicateSkuMatch,
  generateStructuredSku,
  normalizeSkuCode,
  sanitizeVariantSize,
  validateStructuredSku,
} from '../utils/sku';
import {
  callGeminiWithRetry,
  formatFriendlyGeminiError,
  GeminiRequestError,
} from '../utils/geminiRetry';

type SupplierPreset = 'Pozolotka' | 'Синяя птица' | 'Другой';

const CATEGORY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'earrings', label: 'Серьги (earrings)' },
  { value: 'chain', label: 'Цепочка (chain)' },
  { value: 'pendant', label: 'Кулон (pendant)' },
  { value: 'ring', label: 'Кольцо (ring)' },
  { value: 'bracelet', label: 'Браслет (bracelet)' },
  { value: 'brooch', label: 'Брошь (brooch)' },
  { value: 'cross', label: 'Крестик (cross)' },
  { value: 'set', label: 'Комплект (set)' },
  { value: 'cuff', label: 'Кафф (cuff)' },
  { value: 'anklet', label: 'Браслет на ногу (anklet)' },
];

const COATING_PRESETS = [
  'Позолота 18К',
  'Позолота РО 585',
  'Родий',
  'Сталь',
];

interface UploadedPhotoItem {
  id: string;
  file: File;
  previewUrl: string;
}

interface EditableVariantRow {
  id: string;
  variant_size: string;
  stock_qty: string;
}

type PhotoRole = 'front_isolated' | 'front_on_model' | 'back_clasp' | 'detail';

const PHOTO_ROLE_LABELS: Record<PhotoRole, string> = {
  front_isolated: 'Лицевая',
  front_on_model: 'На модели',
  back_clasp: 'Застёжка',
  detail: 'Деталь',
};

type SpritePreviewBgMode = 'checker' | 'light' | 'dark' | 'model';

const METAL_TONE_LABELS: Record<SpriteMetalTone, string> = {
  yellow_gold: 'Жёлтое золото 18К',
  rose_gold: 'Розовое золото 585',
  silver: 'Родий / Серебро',
  mixed: 'Комбинированный',
};

const AR_SUITABILITY_META: Record<
  SpriteArSuitability,
  { label: string; className: string }
> = {
  ideal: {
    label: 'AR: Идеальный ракурс',
    className: 'bg-emerald-950/70 border-emerald-500/45 text-emerald-200',
  },
  needs_tilt_fix: {
    label: 'AR: Поправьте наклон X/Y',
    className: 'bg-amber-950/70 border-amber-400/50 text-amber-200',
  },
  poor: {
    label: 'AR: Сложное фото',
    className: 'bg-rose-950/70 border-rose-500/50 text-rose-200',
  },
};

function getModelBackdropForCategory(cat: string): string {
  switch (cat) {
    case 'ring':
      return STUDIO_MODEL_IMAGES.HAND;
    case 'bracelet':
    case 'cuff':
    case 'anklet':
      return STUDIO_MODEL_IMAGES.WRIST;
    case 'chain':
    case 'pendant':
    case 'cross':
    case 'set':
      return STUDIO_MODEL_IMAGES.DECOLLETE;
    default:
      return STUDIO_MODEL_IMAGES.PORTRAIT;
  }
}

interface GeminiParsedProduct {
  supplier_sku: string;
  our_sku?: string;
  category: string;
  name_ru: string;
  name_ua: string;
  description_ru?: string;
  description_ua?: string;
  coating: string;
  coating_ua?: string;
  material: string;
  material_ua?: string;
  insert_stone: string;
  insert_stone_ua?: string;
  purchase_price: number;
  width_mm: number | null;
  height_mm: number | null;
  weight_g: number | null;
  variants: string[];
  photo_roles?: Array<{ index: number; role: PhotoRole }>;
  has_front_and_back?: boolean;
  front_photo_index?: number;
  back_photo_index?: number | null;
  best_catalog_photo_index: number;
  best_sprite_photo_index: number;
  anchor_x: number;
  anchor_y: number;
  bracelet_shape?: BraceletShape | null;
  base_angle_deg?: number;
  ar_suitability?: SpriteArSuitability;
  metal_tone?: SpriteMetalTone;
  has_stones?: boolean;
  model_used?: string;
  fallback_mode?: boolean;
  warning?: string;
}

function buildAutoSpritePrompt(
  cat: string,
  contextText: string
): string {
  const lower = contextText.toLowerCase();
  if (cat === 'ring') {
    return 'Чистый студийный AR-спрайт кольца на белом фоне (#FFFFFF): фронтальный вид лицевой дуги строго горизонтально (0°), полностью без пальцев, руки, кожи, фона и теней.';
  }
  if (cat === 'bracelet' || cat === 'anklet') {
    return 'Чистый студийный AR-спрайт браслета на белом фоне (#FFFFFF): фронтальный вид лицевой дуги строго горизонтально (0°), полностью без руки, запястья, пальцев, застёжки спереди и фона.';
  }
  if (cat === 'earrings' || cat === 'cuff') {
    let claspNote = 'застёжка/гвоздик строго сверху, подвеска строго вниз';
    if (/пусет|гвозд|stud/i.test(lower)) {
      claspNote = 'гвоздик/пусета строго сверху по центру, подвеска вниз';
    } else if (/конго|кольц|хуп|hoop/i.test(lower)) {
      claspNote = 'замок-конго строго сверху по центру, кольцо строго вертикально';
    } else if (/английск|англійськ|швенз/i.test(lower)) {
      claspNote = 'английский замок/швенза строго сверху по центру, подвеска строго вниз';
    } else if (/протяж|висяч|подвеск|підвіск|люстр/i.test(lower)) {
      claspNote = 'верхнее крепление строго сверху по центру, подвесная часть строго вниз';
    }
    return `Чистый студийный AR-спрайт одной серьги на белом фоне (#FFFFFF): строго вертикально (0°), ${claspNote}, полностью без уха, кожи, второй серьги и фона.`;
  }
  if (cat === 'chain') {
    return 'Чистый студийный AR-спрайт цепочки на белом фоне (#FFFFFF): симметричная U-образная дуга сверху вниз, застёжка сзади не видна, без шеи, узлов, петель и фона.';
  }
  if (cat === 'pendant' || cat === 'cross') {
    if (/цепочк|цеп|ланцюж|кольє|колье/i.test(lower)) {
      return 'Чистый студийный AR-спрайт кулона на цепочке на белом фоне (#FFFFFF): симметричная U-образная дуга сверху вниз с кулоном по центру внизу, застёжка сзади не видна, без шеи и фона.';
    }
    return 'Чистый студийный AR-спрайт кулона/крестика на белом фоне (#FFFFFF): строгий анфас вертикально (0°), ушко строго сверху (для U-образной дуги), застёжка сзади не видна, без кожи и подставки.';
  }
  if (cat === 'brooch') {
    return 'Чистый студийный AR-спрайт броши на белом фоне (#FFFFFF): строгий анфас (0°) ровно по центру, булавка скрыта сзади, без ткани, подставки и фона.';
  }
  return 'Чистый студийный AR-спрайт украшения на белом фоне (#FFFFFF): строгий фронтальный ракурс по центру, без рук, кожи, подставки и фона.';
}

type AdminSmartAiImporterProps = Record<string, never>;

function parseOptionalNumber(val: string): number | null {
  const cleaned = val.trim().replace(',', '.');
  if (!cleaned) return null;
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

function calcRetailPrice(purchaseStr: string, markupStr: string): string {
  const purchase = parseFloat(purchaseStr.replace(',', '.'));
  const markup = parseFloat(markupStr.replace(',', '.'));
  if (!Number.isFinite(purchase) || purchase <= 0) return '0';
  const effectiveMarkup = Number.isFinite(markup) ? markup : 150;
  return String(Math.round((purchase * (1 + effectiveMarkup / 100)) / 10) * 10);
}

function extractCleanDomain(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(normalized);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    // Require a valid domain with at least one dot and a 2+ letter TLD
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(host)) {
      return null;
    }
    return host;
  } catch {
    return null;
  }
}

function detectSupplierFromUrl(
  rawUrl: string
): { preset: SupplierPreset; name: string } | null {
  const domain = extractCleanDomain(rawUrl);
  if (!domain) return null;

  if (domain === 'pozolotka.ua' || domain.includes('pozolotka')) {
    return { preset: 'Pozolotka', name: 'Pozolotka' };
  }
  if (
    domain === 'happy-blue-bird.com' ||
    domain.includes('happy-blue-bird') ||
    /sin[iy]?aya[-.]?pti(c|ts)a|sinyayapti(c|ts)a/i.test(domain)
  ) {
    return { preset: 'Синяя птица', name: 'Синяя птица' };
  }
  return { preset: 'Другой', name: domain };
}

function base64ToFile(
  base64Input: string,
  mimeTypeInput: string | undefined,
  fileNameBase: string
): File | null {
  try {
    const trimmed = base64Input.trim();
    if (!trimmed) return null;
    const dataUrlMatch = trimmed.match(/^data:([^;]+);base64,(.*)$/s);
    const cleanBase64 = (dataUrlMatch ? dataUrlMatch[2] : trimmed).replace(
      /\s+/g,
      ''
    );
    const mimeType =
      (mimeTypeInput || dataUrlMatch?.[1] || 'image/jpeg').trim() ||
      'image/jpeg';

    const binary = window.atob(cleanBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    const ext = mimeType.includes('png')
      ? '.png'
      : mimeType.includes('webp')
        ? '.webp'
        : '.jpg';
    return new File([bytes], `${fileNameBase}${ext}`, { type: mimeType });
  } catch {
    return null;
  }
}

function parseEdgePayload<T extends Record<string, unknown>>(
  raw: unknown
): T | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? (parsed as T) : null;
    } catch {
      return null;
    }
  }
  return typeof raw === 'object' ? (raw as T) : null;
}

function formatSupabaseError(stage: string, err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as {
      message?: unknown;
      details?: unknown;
      hint?: unknown;
      code?: unknown;
    };
    const parts = [
      typeof e.message === 'string' && e.message.trim() ? e.message.trim() : null,
      typeof e.details === 'string' && e.details.trim() ? e.details.trim() : null,
      typeof e.hint === 'string' && e.hint.trim() ? `Подсказка: ${e.hint.trim()}` : null,
    ].filter(Boolean);
    if (parts.length > 0) {
      return `${stage}: ${parts.join(' · ')}`;
    }
  }
  return `${stage}: ${err instanceof Error ? err.message : String(err)}`;
}

const SUPABASE_FIX_PERMISSIONS_SQL = `GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.products TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.product_variants TO anon, authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_anon_all_products" ON public.products;
CREATE POLICY "allow_anon_all_products"
  ON public.products FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);

ALTER TABLE public.product_variants ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_anon_all_product_variants" ON public.product_variants;
CREATE POLICY "allow_anon_all_product_variants"
  ON public.product_variants FOR ALL TO anon, authenticated
  USING (true) WITH CHECK (true);`;

const SUPABASE_ADD_BASE_ANGLE_SQL = `ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS base_angle_deg DOUBLE PRECISION DEFAULT 0;`;

export const AdminSmartAiImporter: React.FC<AdminSmartAiImporterProps> = () => {
  // === LEFT COLUMN: INPUTS ===
  const [supplierPreset, setSupplierPreset] =
    useState<SupplierPreset>('Pozolotka');
  const [customSupplier, setCustomSupplier] = useState('');
  const [supplierUrl, setSupplierUrl] = useState('');
  const [rawPageText, setRawPageText] = useState('');
  const [photos, setPhotos] = useState<UploadedPhotoItem[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [markupPercent, setMarkupPercent] = useState('150');
  const [defaultStockQty, setDefaultStockQty] = useState('1');
  const [ourSku, setOurSku] = useState(() =>
    generateStructuredSku({
      category: 'earrings',
      coating: 'Позолота 18К',
      size: 'Универсальный',
    })
  );
  const [ourSkuManuallyEdited, setOurSkuManuallyEdited] = useState(false);
  const [existingSkuRecords, setExistingSkuRecords] = useState<
    Array<{ id: string; our_sku: string; name_ru?: string | null }>
  >([]);

  // === URL FETCH STATE ===
  const [isFetchingUrl, setIsFetchingUrl] = useState(false);
  const [urlFetchStatus, setUrlFetchStatus] = useState<string | null>(null);
  const [urlFetchWarning, setUrlFetchWarning] = useState<string | null>(null);

  // === GEMINI STATE ===
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analyzeStatusText, setAnalyzeStatusText] = useState<string | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [analyzeWarning, setAnalyzeWarning] = useState<string | null>(null);
  const [hasRecognized, setHasRecognized] = useState(false);

  // === RIGHT COLUMN: REVIEW, CALIBRATION & SAVE ===
  const [supplierSku, setSupplierSku] = useState('');
  const [category, setCategory] = useState('earrings');
  const [nameRu, setNameRu] = useState('');
  const [nameUa, setNameUa] = useState('');
  const [descriptionRu, setDescriptionRu] = useState('');
  const [descriptionUa, setDescriptionUa] = useState('');
  const [coating, setCoating] = useState('Позолота 18К');
  const [coatingUa, setCoatingUa] = useState('Позолота 18K');
  const [material, setMaterial] = useState('Медицинский сплав');
  const [materialUa, setMaterialUa] = useState('Медичний сплав');
  const [insertStone, setInsertStone] = useState('Фианит');
  const [insertStoneUa, setInsertStoneUa] = useState('Фіаніт');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [retailPrice, setRetailPrice] = useState('');
  const [widthMm, setWidthMm] = useState('');
  const [heightMm, setHeightMm] = useState('');
  const [weightG, setWeightG] = useState('');

  const [catalogPhotoIdx, setCatalogPhotoIdx] = useState(0);
  const [spritePhotoIdx, setSpritePhotoIdx] = useState(0);
  const [photoRoles, setPhotoRoles] = useState<Record<number, PhotoRole>>({});
  const [hasFrontAndBack, setHasFrontAndBack] = useState(false);
  const [frontPhotoIdx, setFrontPhotoIdx] = useState(0);
  const [backPhotoIdx, setBackPhotoIdx] = useState<number | null>(null);
  const [isCombinedSprite, setIsCombinedSprite] = useState(false);
  const [anchorX, setAnchorX] = useState(0.5);
  const [anchorY, setAnchorY] = useState(0.15);
  const [defaultScale, setDefaultScale] = useState<number>(1);
  const [fitOffsetX, setFitOffsetX] = useState<number>(0);
  const [fitOffsetY, setFitOffsetY] = useState<number>(0);
  const [braceletShape, setBraceletShape] = useState<BraceletShape>('arc_curved');
  const [baseAngleDeg, setBaseAngleDeg] = useState<number>(0);
  const [tiltXDeg, setTiltXDeg] = useState<number>(0);
  const [tiltYDeg, setTiltYDeg] = useState<number>(0);
  const [arSuitability, setArSuitability] = useState<SpriteArSuitability | null>(
    null
  );
  const [metalTone, setMetalTone] = useState<SpriteMetalTone>('yellow_gold');
  const [hasStones, setHasStones] = useState<boolean>(true);
  const [enhanceSpriteEnabled, setEnhanceSpriteEnabled] = useState<boolean>(true);
  const [spriteBgMode, setSpriteBgMode] =
    useState<SpritePreviewBgMode>('checker');
  const [previewChainLengthCm, setPreviewChainLengthCm] = useState<number>(45);
  const [redrapedPreviewUrl, setRedrapedPreviewUrl] = useState<string | null>(
    null
  );

  // === ON-DEMAND AI SPRITE GENERATOR STATE ===
  const [isGeneratingAiSprite, setIsGeneratingAiSprite] = useState(false);
  const [aiSpritePromptOpen, setAiSpritePromptOpen] = useState(false);
  const [aiSpritePromptOverride, setAiSpritePromptOverride] = useState('');
  const [aiSpriteNotice, setAiSpriteNotice] = useState<{
    type: 'info' | 'warning' | 'error';
    text: string;
    allowManualUpload?: boolean;
  } | null>(null);
  const manualSpriteInputRef = useRef<HTMLInputElement | null>(null);
  const autoSpritePromptTemplate = useMemo(
    () => buildAutoSpritePrompt(category, `${nameRu} ${descriptionRu}`),
    [category, nameRu, descriptionRu]
  );

  const [variants, setVariants] = useState<EditableVariantRow[]>([
    { id: 'v_0', variant_size: 'Универсальный', stock_qty: '1' },
  ]);

  // === SPRITE PROCESSING STATE ===
  const [spriteProcessing, setSpriteProcessing] = useState(false);
  const [spriteStatusText, setSpriteStatusText] = useState<string | null>(null);
  const [baseTrimmedSpriteBlob, setBaseTrimmedSpriteBlob] =
    useState<Blob | null>(null);
  const [finalSpriteBlob, setFinalSpriteBlob] = useState<Blob | null>(null);
  const [finalSpritePreviewUrl, setFinalSpritePreviewUrl] = useState<
    string | null
  >(null);
  const [earringCropMode, setEarringCropMode] =
    useState<EarringCropMode>('left');
  const [autoSplitEarringPair, setAutoSplitEarringPair] = useState(true);
  const [disableArSprite, setDisableArSprite] = useState(false);
  const [chainCoiledWarning, setChainCoiledWarning] = useState(false);

  // === SAVE STATE ===
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [sqlCopied, setSqlCopied] = useState(false);
  const [missingAngleColumnHint, setMissingAngleColumnHint] = useState(false);
  const [angleSqlCopied, setAngleSqlCopied] = useState(false);
  const [savedSuccessInfo, setSavedSuccessInfo] = useState<{
    ourSku: string;
    nameRu: string;
    variantsCount: number;
  } | null>(null);
  const [showSuccessToast, setShowSuccessToast] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const anchorBoxRef = useRef<HTMLDivElement | null>(null);
  const autoSpriteAnchorRef = useRef<{ anchorX: number; anchorY: number } | null>(
    null
  );
  const isDraggingAnchorRef = useRef(false);
  const bgRemovalJobIdRef = useRef(0);
  const photosRef = useRef<UploadedPhotoItem[]>([]);
  photosRef.current = photos;

  const effectiveSupplierName =
    supplierPreset === 'Другой' ? customSupplier.trim() : supplierPreset;

  const refreshExistingSkus = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('products')
        .select('id, our_sku, name_ru');
      if (!error && Array.isArray(data)) {
        setExistingSkuRecords(
          data
            .filter((row) => Boolean(row && typeof row.our_sku === 'string'))
            .map((row) => ({
              id: String(row.id),
              our_sku: String(row.our_sku),
              name_ru: typeof row.name_ru === 'string' ? row.name_ru : null,
            }))
        );
      }
    } catch {
      // ignore background lookup errors; save handler performs a fresh check
    }
  }, []);

  useEffect(() => {
    void refreshExistingSkus();
  }, [refreshExistingSkus]);

  const existingSkuList = useMemo(
    () => existingSkuRecords.map((r) => r.our_sku),
    [existingSkuRecords]
  );

  const skuValidation = useMemo(() => validateStructuredSku(ourSku), [ourSku]);

  const duplicateSkuMatch = useMemo(
    () => findDuplicateSkuMatch(ourSku, existingSkuRecords),
    [ourSku, existingSkuRecords]
  );

  const handleGenerateStructuredSkuClick = () => {
    const deterministic = generateStructuredSku({
      category,
      coating,
      supplierSku,
      nameRu,
      nameUa,
      rawText: rawPageText,
      supplierUrl,
      sizes: variants.map((v) => v.variant_size),
      existingSkus: existingSkuList,
      forceNewModelCode: false,
    });
    const nextSku =
      normalizeSkuCode(ourSku) === deterministic
        ? generateStructuredSku({
            category,
            coating,
            supplierSku,
            nameRu,
            nameUa,
            rawText: rawPageText,
            supplierUrl,
            sizes: variants.map((v) => v.variant_size),
            existingSkus: existingSkuList,
            forceNewModelCode: true,
          })
        : deterministic;
    setOurSku(nextSku);
    setOurSkuManuallyEdited(false);
    if (saveError) setSaveError(null);
  };

  const handlePickUniqueSku = () => {
    const baseCandidate =
      normalizeSkuCode(ourSku) ||
      generateStructuredSku({
        category,
        coating,
        supplierSku,
        nameRu,
        nameUa,
        rawText: rawPageText,
        supplierUrl,
        sizes: variants.map((v) => v.variant_size),
      });
    setOurSku(ensureUniqueSku(baseCandidate, existingSkuList));
    if (saveError) setSaveError(null);
  };

  const applyContextHeuristics = useCallback(
    (ctx: {
      url?: string;
      rawText?: string;
      titleRu?: string;
      titleUa?: string;
      forceUpdateSku?: boolean;
    }) => {
      const url = ctx.url ?? supplierUrl;
      const text = ctx.rawText ?? rawPageText;
      const titleRu = ctx.titleRu ?? nameRu;
      const titleUa = ctx.titleUa ?? nameUa;

      const detectedCategory = detectCategoryFromContext({
        nameRu: titleRu,
        nameUa: titleUa,
        rawText: text,
        supplierUrl: url,
      });
      const nextCategory = detectedCategory || category;
      if (detectedCategory && detectedCategory !== category) {
        setCategory(detectedCategory);
      }

      const detectedCoating = detectCoatingFromContext({
        coating: undefined,
        nameRu: titleRu,
        nameUa: titleUa,
        rawText: text,
        supplierUrl: url,
      });
      const nextCoating = detectedCoating.matched
        ? detectedCoating.labelRu
        : coating;
      if (detectedCoating.matched) {
        setCoating(detectedCoating.labelRu);
        setCoatingUa(detectedCoating.labelUa);
        setMetalTone(detectedCoating.metalTone);
      }

      const extractedSupSku = extractSupplierSkuFromContext({
        supplierUrl: url,
        rawText: text,
        nameRu: titleRu,
        nameUa: titleUa,
      });
      const nextSupplierSku = supplierSku || extractedSupSku;
      if (!supplierSku && extractedSupSku) {
        setSupplierSku(extractedSupSku);
      }

      if (!ourSkuManuallyEdited || ctx.forceUpdateSku) {
        setOurSku(
          generateStructuredSku({
            category: nextCategory,
            coating: nextCoating,
            supplierSku: nextSupplierSku,
            nameRu: titleRu,
            nameUa: titleUa,
            rawText: text,
            supplierUrl: url,
            sizes: variants.map((v) => v.variant_size),
            existingSkus: existingSkuList,
          })
        );
      }
    },
    [
      category,
      coating,
      existingSkuList,
      nameRu,
      nameUa,
      ourSkuManuallyEdited,
      rawPageText,
      supplierSku,
      supplierUrl,
      variants,
    ]
  );

  const handleSupplierUrlChange = (value: string) => {
    setSupplierUrl(value);
    if (urlFetchWarning) setUrlFetchWarning(null);
    if (analyzeError) setAnalyzeError(null);
    const detected = detectSupplierFromUrl(value);
    if (detected) {
      setSupplierPreset(detected.preset);
      if (detected.preset === 'Другой') {
        setCustomSupplier(detected.name);
      }
    }
    if (!hasRecognized && value.trim().length > 10) {
      applyContextHeuristics({ url: value });
    }
  };

  // Cleanup object URLs and toast timer on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      for (const item of photosRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  useEffect(() => {
    return () => {
      if (finalSpritePreviewUrl) {
        URL.revokeObjectURL(finalSpritePreviewUrl);
      }
    };
  }, [finalSpritePreviewUrl]);

  const updateFinalSpritePreview = useCallback((blob: Blob | null) => {
    setFinalSpriteBlob(blob);
    setFinalSpritePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return blob ? URL.createObjectURL(blob) : null;
    });
  }, []);

  const runBackgroundRemovalOnFile = useCallback(
    async (
      file: File,
      nextCropMode: EarringCropMode = 'full',
      options?: {
        category?: string;
        initialBaseAngleDeg?: number;
        metalTone?: SpriteMetalTone;
        hasStones?: boolean;
        enhance?: boolean;
      }
    ) => {
      const jobId = ++bgRemovalJobIdRef.current;
      setSpriteProcessing(true);
      setSpriteStatusText(
        'Вырезаем фон в высоком разрешении (1280px) и очищаем ореол...'
      );
      setBaseTrimmedSpriteBlob(null);
      setTiltXDeg(0);
      setTiltYDeg(0);

      try {
        const noBgBlob = await removeBackgroundFast(file);
        if (bgRemovalJobIdRef.current !== jobId) return;

        let trimmedFull = await trimTransparentPng(noBgBlob);
        if (bgRemovalJobIdRef.current !== jobId) return;

        const shouldEnhance = options?.enhance ?? enhanceSpriteEnabled;
        if (shouldEnhance) {
          setSpriteStatusText(
            'Улучшаем чёткость граней, баланс света и блеск металла...'
          );
          trimmedFull = await enhanceJewelrySprite(trimmedFull, {
            metalTone: options?.metalTone ?? metalTone,
            hasStones: options?.hasStones ?? hasStones,
          });
          if (bgRemovalJobIdRef.current !== jobId) return;
        }

        const targetCat = options?.category ?? category;
        setChainCoiledWarning(false);

        if (targetCat === 'bracelet') {
          setSpriteStatusText(
            'Выравниваем браслет в горизонт (0°) и подготавливаем дугу для запястья...'
          );
          const normalized = await autoNormalizeBraceletSprite(
            trimmedFull,
            options?.initialBaseAngleDeg ?? 0
          );
          if (bgRemovalJobIdRef.current !== jobId) return;

          setBaseTrimmedSpriteBlob(normalized.blob);
          updateFinalSpritePreview(normalized.blob);
          setBaseAngleDeg(0);
          setBraceletShape('arc_curved');
          setAnchorX(0.5);
          setAnchorY(0.5);
          setSpriteStatusText(
            normalized.detectedShape === 'closed_circle'
              ? 'Замкнутый браслет автоматически преобразован в 3D-дугу (0°) для запястья.'
              : 'Браслет автоматически выровнен в горизонт (0°) и готов к примерке на запястье.'
          );
          return;
        }

        if (targetCat === 'chain' || targetCat === 'chains') {
          setSpriteStatusText(
            'Очищаем цепочку от мелких обрывков, пыли и случайных фрагментов...'
          );
          const normalizedChain = await autoNormalizeChainSprite(trimmedFull);
          if (bgRemovalJobIdRef.current !== jobId) return;

          setBaseTrimmedSpriteBlob(normalizedChain.blob);
          updateFinalSpritePreview(normalizedChain.blob);
          setAnchorX(normalizedChain.anchorX);
          setAnchorY(normalizedChain.anchorY);
          autoSpriteAnchorRef.current = {
            anchorX: normalizedChain.anchorX,
            anchorY: normalizedChain.anchorY,
          };
          setChainCoiledWarning(normalizedChain.isLikelyCoiled);
          setSpriteStatusText(
            normalizedChain.isLikelyCoiled
              ? `Мелкие обрывки очищены (${normalizedChain.removedFragments}). Фото цепочки свёрнуто — используйте «Создать спрайт AI» или отключите AR-спрайт.`
              : normalizedChain.removedFragments > 0
                ? `AR-спрайт цепочки готов: убрано мелких обрывков (${normalizedChain.removedFragments}), контур очищен.`
                : 'AR-спрайт цепочки готов: края очищены, точка крепления откалибрована.'
          );
          return;
        }

        if (targetCat === 'ring') {
          setSpriteStatusText(
            'Готовим кольцо для примерки на палец (смягчаем заднюю дугу, сохраняем пропорции)...'
          );
          const normalizedRing = await autoNormalizeRingSprite(trimmedFull);
          if (bgRemovalJobIdRef.current !== jobId) return;

          setBaseTrimmedSpriteBlob(normalizedRing.blob);
          updateFinalSpritePreview(normalizedRing.blob);
          setAnchorX(normalizedRing.anchorX);
          setAnchorY(normalizedRing.anchorY);
          setSpriteStatusText(
            normalizedRing.trimmedBackShank
              ? 'Кольцо подготовлено: задняя дуга 3/4 мягко убрана, коронка и пропорции сохранены.'
              : 'AR-спрайт кольца готов: края очищены, центр посадки на фалангу откалиброван.'
          );
          return;
        }

        setBaseTrimmedSpriteBlob(trimmedFull);

        if (targetCat === 'earrings') {
          const shouldAutoSplit =
            nextCropMode !== 'full' || autoSplitEarringPair;
          if (shouldAutoSplit) {
            const preferredSide: 'left' | 'right' =
              nextCropMode === 'right' ? 'right' : 'left';
            const extracted = await extractSingleEarring(trimmedFull, {
              side: preferredSide,
              forceSplit: false,
            });
            if (bgRemovalJobIdRef.current !== jobId) return;

            const resolvedMode: EarringCropMode = extracted.isPair
              ? preferredSide
              : 'full';
            setEarringCropMode(resolvedMode);
            setAnchorX(extracted.anchorX);
            setAnchorY(extracted.anchorY);
            updateFinalSpritePreview(extracted.blob);
            setSpriteStatusText(
              extracted.isPair
                ? 'Обнаружена пара серёг — автоматически выделена 1 серьга и очищены края.'
                : 'AR-спрайт (1 серьга) готов: края очищены, свет и резкость усилены.'
            );
            return;
          }
        }

        const finalBlob = await cropEarringHalfAndTrim(
          trimmedFull,
          nextCropMode
        );
        if (bgRemovalJobIdRef.current !== jobId) return;

        updateFinalSpritePreview(finalBlob);
        setSpriteStatusText(
          'AR-спрайт готов: фон удалён в высоком разрешении, края деконтаминированы.'
        );
      } catch (err: unknown) {
        if (bgRemovalJobIdRef.current !== jobId) return;
        const msg = err instanceof Error ? err.message : String(err);
        setSpriteStatusText(`Не удалось удалить фон автоматически: ${msg}`);
        updateFinalSpritePreview(file);
      } finally {
        if (bgRemovalJobIdRef.current === jobId) {
          setSpriteProcessing(false);
        }
      }
    },
    [
      category,
      autoSplitEarringPair,
      enhanceSpriteEnabled,
      metalTone,
      hasStones,
      updateFinalSpritePreview,
    ]
  );

  // Re-crop left/right half or keep full single earring instantly whenever earringCropMode changes
  useEffect(() => {
    if (!baseTrimmedSpriteBlob) return;
    let cancelled = false;
    const effectiveMode: EarringCropMode =
      category === 'earrings' ? earringCropMode : 'full';

    void (async () => {
      if (category === 'earrings' && effectiveMode !== 'full') {
        const extracted = await extractSingleEarring(baseTrimmedSpriteBlob, {
          side: effectiveMode,
          forceSplit: true,
        });
        if (!cancelled) {
          setAnchorX(extracted.anchorX);
          setAnchorY(extracted.anchorY);
          updateFinalSpritePreview(extracted.blob);
        }
        return;
      }

      const cropped = await cropEarringHalfAndTrim(
        baseTrimmedSpriteBlob,
        effectiveMode
      );
      if (!cancelled) {
        updateFinalSpritePreview(cropped);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [baseTrimmedSpriteBlob, earringCropMode, category, updateFinalSpritePreview]);

  const addPhotoFiles = useCallback((incomingList: FileList | File[]) => {
    const incoming = Array.from(incomingList).filter((f) =>
      f.type.startsWith('image/')
    );
    if (incoming.length === 0) return;

    setAnalyzeError(null);
    setPhotos((prev) => {
      const remainingSlots = Math.max(0, 5 - prev.length);
      const toAdd = incoming.slice(0, remainingSlots).map((file, i) => ({
        id: `${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      return [...prev, ...toAdd];
    });
  }, []);

  const handleRemovePhoto = (idxToRemove: number) => {
    setPhotos((prev) => {
      const target = prev[idxToRemove];
      if (target) URL.revokeObjectURL(target.previewUrl);
      const next = prev.filter((_, i) => i !== idxToRemove);
      const maxIdx = Math.max(0, next.length - 1);
      setCatalogPhotoIdx((c) => Math.min(c, maxIdx));
      setSpritePhotoIdx((s) => Math.min(s, maxIdx));
      if (next.length === 0) {
        setBaseTrimmedSpriteBlob(null);
        updateFinalSpritePreview(null);
        setSpriteStatusText(null);
      }
      return next;
    });
  };

  const handleSelectSpritePhoto = (idx: number) => {
    setSpritePhotoIdx(idx);
    setIsCombinedSprite(false);
    const chosen = photos[idx];
    if (chosen) {
      const mode: EarringCropMode =
        category === 'earrings' ? earringCropMode : 'full';
      void runBackgroundRemovalOnFile(chosen.file, mode);
    }
  };

  const handleCombineFrontAndBack = async () => {
    if (photos.length < 2) return;
    const fIdx =
      frontPhotoIdx >= 0 && frontPhotoIdx < photos.length ? frontPhotoIdx : 0;
    const bIdx =
      backPhotoIdx !== null &&
      backPhotoIdx >= 0 &&
      backPhotoIdx < photos.length &&
      backPhotoIdx !== fIdx
        ? backPhotoIdx
        : fIdx === 0
          ? 1
          : 0;

    const frontFile = photos[fIdx]?.file;
    const backFile = photos[bIdx]?.file;
    if (!frontFile || !backFile) return;

    const jobId = ++bgRemovalJobIdRef.current;
    setSpriteProcessing(true);
    setSpriteStatusText(
      `Вырезаем фон с фото #${fIdx + 1} (лицевая) и фото #${bIdx + 1} (застёжка)...`
    );

    try {
      const frontNoBg = await removeBackgroundFast(frontFile);
      if (bgRemovalJobIdRef.current !== jobId) return;
      const backNoBg = await removeBackgroundFast(backFile);
      if (bgRemovalJobIdRef.current !== jobId) return;

      setSpriteStatusText('Объединяем лицевую часть и звенья застёжки в дугу AR...');
      const [frontTrimmed, backTrimmed] = await Promise.all([
        trimTransparentPng(frontNoBg),
        trimTransparentPng(backNoBg),
      ]);
      if (bgRemovalJobIdRef.current !== jobId) return;

      let combinedPng = await composeFrontBackBraceletSprite(
        frontTrimmed,
        backTrimmed
      );
      if (bgRemovalJobIdRef.current !== jobId) return;

      if (enhanceSpriteEnabled) {
        combinedPng = await enhanceJewelrySprite(combinedPng, {
          metalTone,
          hasStones,
        });
        if (bgRemovalJobIdRef.current !== jobId) return;
      }

      setBaseTrimmedSpriteBlob(combinedPng);
      updateFinalSpritePreview(combinedPng);
      setIsCombinedSprite(true);
      setCatalogPhotoIdx(fIdx);
      setAnchorX(0.5);
      setAnchorY(0.5);
      setBaseAngleDeg(0);
      setTiltXDeg(0);
      setTiltYDeg(0);
      setBraceletShape('arc_curved');
      setSpriteStatusText(
        `Спрайт собран из лицевой (#${fIdx + 1}) и застёжки (#${bIdx + 1}). Лицевое фото сохранено для витрины.`
      );
    } catch (err: unknown) {
      if (bgRemovalJobIdRef.current !== jobId) return;
      setSpriteStatusText(
        `Ошибка объединения сторон: ${formatFriendlyGeminiError(err)}`
      );
    } finally {
      if (bgRemovalJobIdRef.current === jobId) {
        setSpriteProcessing(false);
      }
    }
  };

  const handleTransformBraceletToArc = async () => {
    const sourceFile = photos[spritePhotoIdx]?.file ?? photos[0]?.file ?? null;
    if (!baseTrimmedSpriteBlob && !sourceFile) return;

    const jobId = ++bgRemovalJobIdRef.current;
    setSpriteProcessing(true);
    setSpriteStatusText(
      'Выравниваем браслет в горизонт (0°) и формируем объёмную 3D-дугу для запястья...'
    );

    try {
      let trimmedInput = baseTrimmedSpriteBlob;
      if (!trimmedInput && sourceFile) {
        const noBg = await removeBackgroundFast(sourceFile);
        if (bgRemovalJobIdRef.current !== jobId) return;
        trimmedInput = await trimTransparentPng(noBg);
      }
      if (!trimmedInput || bgRemovalJobIdRef.current !== jobId) return;

      const arcSprite = await transformBraceletSpriteToWristArc(trimmedInput, {
        shape: braceletShape,
        baseAngleDeg,
      });
      if (bgRemovalJobIdRef.current !== jobId) return;

      setBaseTrimmedSpriteBlob(arcSprite);
      updateFinalSpritePreview(arcSprite);
      setBaseAngleDeg(0);
      setBraceletShape('arc_curved');
      setAnchorX(0.5);
      setAnchorY(0.5);
      setSpriteStatusText(
        'Браслет выровнен по горизонтали (0°) и преобразован в 3D-дугу для запястья.'
      );
    } catch (err: unknown) {
      if (bgRemovalJobIdRef.current !== jobId) return;
      setSpriteStatusText(
        `Ошибка преобразования в дугу: ${formatFriendlyGeminiError(err)}`
      );
    } finally {
      if (bgRemovalJobIdRef.current === jobId) {
        setSpriteProcessing(false);
      }
    }
  };

  const handleResetSpriteCalibration = useCallback(() => {
    const defaults = getDefaultSpriteCalibration(
      category,
      autoSpriteAnchorRef.current
    );
    setAnchorX(defaults.anchorX);
    setAnchorY(defaults.anchorY);
    setBaseAngleDeg(defaults.baseAngleDeg);
    setTiltXDeg(defaults.tiltXDeg);
    setTiltYDeg(defaults.tiltYDeg);
    setDefaultScale(defaults.defaultScale);
    setFitOffsetX(defaults.fitOffsetX);
    setFitOffsetY(defaults.fitOffsetY);
    setSpriteStatusText(
      'Настройки спрайта (якорь, угол, перспектива, масштаб и сдвиг) сброшены к значениям по умолчанию.'
    );
  }, [category]);

  const handleApplyPromptCalibration = useCallback(
    (values: Partial<SpriteCalibrationValues>) => {
      if (typeof values.anchorX === 'number' && Number.isFinite(values.anchorX)) {
        setAnchorX(values.anchorX);
      }
      if (typeof values.anchorY === 'number' && Number.isFinite(values.anchorY)) {
        setAnchorY(values.anchorY);
      }
      if (typeof values.baseAngleDeg === 'number' && Number.isFinite(values.baseAngleDeg)) {
        setBaseAngleDeg(values.baseAngleDeg);
      }
      if (typeof values.tiltXDeg === 'number' && Number.isFinite(values.tiltXDeg)) {
        setTiltXDeg(values.tiltXDeg);
      }
      if (typeof values.tiltYDeg === 'number' && Number.isFinite(values.tiltYDeg)) {
        setTiltYDeg(values.tiltYDeg);
      }
      if (typeof values.defaultScale === 'number' && Number.isFinite(values.defaultScale)) {
        setDefaultScale(values.defaultScale);
      }
      if (typeof values.fitOffsetX === 'number' && Number.isFinite(values.fitOffsetX)) {
        setFitOffsetX(values.fitOffsetX);
      }
      if (typeof values.fitOffsetY === 'number' && Number.isFinite(values.fitOffsetY)) {
        setFitOffsetY(values.fitOffsetY);
      }
    },
    []
  );

  // Manual upload of a ready transparent PNG or clean white-background photo directly as the AR sprite
  const handleManualSpriteUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const jobId = ++bgRemovalJobIdRef.current;
    setSpriteProcessing(true);
    setAiSpriteNotice(null);
    setDisableArSprite(false);
    setSpriteStatusText(
      'Очищаем белый фон (#FFFFFF) и светлый ореол по краям загруженного спрайта...'
    );

    try {
      const extracted = await extractCleanJewelrySpriteFromWhiteBg(file, {
        category,
      });
      if (bgRemovalJobIdRef.current !== jobId) return;

      let cleaned = extracted.blob;
      if (enhanceSpriteEnabled) {
        cleaned = await enhanceJewelrySprite(cleaned, {
          metalTone,
          hasStones,
        });
        if (bgRemovalJobIdRef.current !== jobId) return;
      }

      const defaultAnchor = getDefaultSpriteCalibration(category);
      autoSpriteAnchorRef.current = {
        anchorX: defaultAnchor.anchorX,
        anchorY: defaultAnchor.anchorY,
      };
      setBaseTrimmedSpriteBlob(cleaned);
      updateFinalSpritePreview(cleaned);
      setAnchorX(defaultAnchor.anchorX);
      setAnchorY(defaultAnchor.anchorY);
      setBaseAngleDeg(0);
      setTiltXDeg(0);
      setTiltYDeg(0);
      setDefaultScale(1);
      setFitOffsetX(0);
      setFitOffsetY(0);
      setChainCoiledWarning(false);
      setIsCombinedSprite(false);

      const methodLabel =
        extracted.method === 'alpha_direct'
          ? 'Готовый PNG с прозрачностью очищен от краевого ореола'
          : extracted.method === 'white_keying'
            ? 'Чистый белый фон (#FFFFFF) и светлый ореол удалены'
            : 'Фон удалён, края очищены от светлого ореола';
      setSpriteStatusText(
        `${methodLabel}. Проверьте посадку на фоне «Шахматка» и «Модель».`
      );
      setAiSpriteNotice({
        type: 'info',
        text: `${methodLabel}. Спрайт готов к примерке.`,
      });
    } catch (err: unknown) {
      if (bgRemovalJobIdRef.current !== jobId) return;
      const msg = err instanceof Error ? err.message : String(err);
      setAiSpriteNotice({
        type: 'error',
        text: `Не удалось обработать загруженный файл спрайта: ${msg}`,
        allowManualUpload: true,
      });
      setSpriteStatusText(`Ошибка обработки ручного спрайта: ${msg}`);
    } finally {
      if (bgRemovalJobIdRef.current === jobId) {
        setSpriteProcessing(false);
      }
    }
  };

  // Strictly on-demand per-product AI sprite generator via gemini-2.5-flash-image (never substitutes raw hand photo on quota failure)
  const handleGenerateAiSprite = async () => {
    const sourceFile = photos[spritePhotoIdx]?.file ?? photos[0]?.file ?? null;
    if (!sourceFile) {
      setAiSpriteNotice({
        type: 'error',
        text: 'Сначала добавьте хотя бы одно фото товара слева.',
      });
      return;
    }

    const jobId = ++bgRemovalJobIdRef.current;
    setIsGeneratingAiSprite(true);
    setSpriteProcessing(true);
    setAiSpriteNotice(null);
    setDisableArSprite(false);
    setSpriteStatusText(
      'Изолируем украшение через AI (gemini-2.5-flash-image) на чистом белом фоне (#FFFFFF)...'
    );

    try {
      const encoded = await fileToGeminiBase64(sourceFile, 1024);
      const staffHeaders = await buildStaffAuthHeaders();
      const response = await fetch('/api/admin/generate-sprite', {
        method: 'POST',
        headers: staffHeaders,
        body: JSON.stringify({
          image: encoded,
          category,
          coating,
          metalTone,
          insertStone,
          nameRu,
          descriptionRu,
          widthMm: parseOptionalNumber(widthMm),
          customPrompt: aiSpritePromptOverride.trim() || undefined,
        }),
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        mode?: string;
        modelUsed?: string;
        aiUnavailable?: boolean;
        quotaExceeded?: boolean;
        generatedImage?: { mimeType?: string; data?: string };
        suggestedAnchor?: { x: number; y: number };
        error?: string;
      };

      if (bgRemovalJobIdRef.current !== jobId) return;

      if (!response.ok || !payload?.ok || !payload.generatedImage?.data) {
        const unavailableMsg =
          payload?.error ||
          'AI-изоляция временно недоступна (квота модели генерации изображений исчерпана). Исходное фото не подменялось — загрузите готовый PNG без фона или фото на чистом белом фоне вручную.';
        setAiSpriteNotice({
          type: 'warning',
          text: unavailableMsg,
          allowManualUpload: true,
        });
        setSpriteStatusText(
          'AI-изоляция временно недоступна — исходное фото не подменялось. Загрузите готовый PNG или фото на чистом белом фоне вручную.'
        );
        return;
      }

      setSpriteStatusText(
        'Удаляем белый фон (#FFFFFF) и очищаем светлый ореол по краям в spriteProcessing...'
      );

      const aiWhiteBgFile = base64ImageToFile(
        payload.generatedImage.data,
        payload.generatedImage.mimeType || 'image/png',
        `ai-${category}-sprite.png`
      );

      const extracted = await extractCleanJewelrySpriteFromWhiteBg(
        aiWhiteBgFile,
        { category }
      );
      if (bgRemovalJobIdRef.current !== jobId) return;

      let cleaned = extracted.blob;
      if (enhanceSpriteEnabled) {
        cleaned = await enhanceJewelrySprite(cleaned, {
          metalTone,
          hasStones,
        });
        if (bgRemovalJobIdRef.current !== jobId) return;
      }

      const defaultAnchor = getDefaultSpriteCalibration(category);
      const suggestedAnchor = {
        anchorX: payload.suggestedAnchor?.x ?? defaultAnchor.anchorX,
        anchorY: payload.suggestedAnchor?.y ?? defaultAnchor.anchorY,
      };

      autoSpriteAnchorRef.current = suggestedAnchor;
      setBaseTrimmedSpriteBlob(cleaned);
      updateFinalSpritePreview(cleaned);
      setAnchorX(suggestedAnchor.anchorX);
      setAnchorY(suggestedAnchor.anchorY);
      setBaseAngleDeg(0);
      setTiltXDeg(0);
      setTiltYDeg(0);
      setDefaultScale(1);
      setFitOffsetX(0);
      setFitOffsetY(0);
      setChainCoiledWarning(false);
      setIsCombinedSprite(false);
      setSpriteStatusText(
        'Изолированный AR-спрайт создан на белом фоне (#FFFFFF), фон и ореол по краям очищены.'
      );
      setAiSpriteNotice({
        type: 'info',
        text: `Спрайт изолирован (${payload.modelUsed || 'gemini-2.5-flash-image'}) и очищен от белого ореола. Проверьте на «Шахматка» и «Модель».`,
      });
    } catch (err: unknown) {
      if (bgRemovalJobIdRef.current !== jobId) return;
      const msg = formatFriendlyGeminiError(err);
      setAiSpriteNotice({
        type: 'warning',
        text: `AI-изоляция временно недоступна (${msg}). Исходное фото не подменялось — загрузите готовый PNG или фото на чистом белом фоне вручную.`,
        allowManualUpload: true,
      });
      setSpriteStatusText(
        'AI-изоляция временно недоступна — загрузите готовый PNG или фото на чистом белом фоне вручную.'
      );
    } finally {
      if (bgRemovalJobIdRef.current === jobId) {
        setIsGeneratingAiSprite(false);
        setSpriteProcessing(false);
      }
    }
  };

  const handlePurchasePriceChange = (val: string) => {
    setPurchasePrice(val);
    setRetailPrice(calcRetailPrice(val, markupPercent));
  };

  const handleMarkupChange = (val: string) => {
    setMarkupPercent(val);
    if (purchasePrice.trim()) {
      setRetailPrice(calcRetailPrice(purchasePrice, val));
    }
  };

  const handleRoundRetailTo10 = (e?: React.MouseEvent<HTMLButtonElement>) => {
    e?.preventDefault();
    e?.stopPropagation();
    setRetailPrice((prev) => {
      const num = parseFloat(prev.replace(',', '.'));
      if (!Number.isFinite(num)) return prev;
      return String(Math.round(num / 10) * 10);
    });
  };

  const handleAnalyzeWithGemini = async (overrides?: {
    rawTextOverride?: string;
    photosOverride?: UploadedPhotoItem[];
    supplierNameOverride?: string;
    supplierUrlOverride?: string;
  }) => {
    const activeRawText = overrides?.rawTextOverride ?? rawPageText;
    const activePhotos = overrides?.photosOverride ?? photos;
    const activeSupplierName =
      overrides?.supplierNameOverride ?? effectiveSupplierName;
    const activeSupplierUrl =
      overrides?.supplierUrlOverride ?? supplierUrl.trim();

    if (!activeRawText.trim() && activePhotos.length === 0) {
      if (!overrides && activeSupplierUrl) {
        await handleFetchByUrl();
        return;
      }
      setAnalyzeError(
        'Вставьте ссылку на товар, текст/HTML со страницы или добавьте хотя бы 1 фотографию.'
      );
      return;
    }

    setIsAnalyzing(true);
    setAnalyzeStatusText('Распознаём через Gemini AI...');
    setAnalyzeError(null);
    setAnalyzeWarning(null);
    setSaveError(null);
    setSavedSuccessInfo(null);

    try {
      const encodedImages = await Promise.all(
        activePhotos.map((p) => fileToGeminiBase64(p.file, 1024))
      );

      const data = await callGeminiWithRetry<GeminiParsedProduct>(
        async ({ useFallback }) => {
          if (useFallback) {
            setAnalyzeStatusText('Повторный запрос (резервная модель Flash)...');
          }
          const staffHeaders = await buildStaffAuthHeaders();
          const response = await fetch('/api/admin/parse-product', {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify({
              supplierName: activeSupplierName,
              supplierUrl: activeSupplierUrl,
              rawText: activeRawText,
              images: encodedImages,
              clientManagedRetry: false,
              useFallbackModel: useFallback,
            }),
          });

          let payload:
            | GeminiParsedProduct
            | { error?: string; retryable?: boolean; code?: number }
            | null = null;
          try {
            payload = (await response.json()) as
              | GeminiParsedProduct
              | { error?: string; retryable?: boolean; code?: number };
          } catch {
            payload = null;
          }

          if (!response.ok || !payload || 'error' in payload) {
            const errMsg =
              (payload && 'error' in payload && payload.error) ||
              `HTTP ${response.status}`;
            const retryable =
              response.status === 503 ||
              response.status === 429 ||
              Boolean(payload && 'retryable' in payload && payload.retryable);
            throw new GeminiRequestError(errMsg, response.status, retryable);
          }

          return payload as GeminiParsedProduct;
        },
        {
          retryDelaysMs: [1800],
          onStatusChange: (statusText) => setAnalyzeStatusText(statusText),
        }
      );

      if (data.warning) {
        setAnalyzeWarning(data.warning);
      } else {
        setAnalyzeWarning(null);
      }

      setSupplierSku(data.supplier_sku || '');
      setCategory(data.category || 'earrings');
      const resolvedCoatingInfo = detectCoatingFromContext({
        coating: data.coating,
        nameRu: data.name_ru,
        nameUa: data.name_ua,
        rawText: activeRawText,
        supplierUrl: activeSupplierUrl,
      });
      const parsedCoating = resolvedCoatingInfo.matched
        ? resolvedCoatingInfo.labelRu
        : data.coating || 'Позолота 18К';
      const parsedCoatingUa = resolvedCoatingInfo.matched
        ? resolvedCoatingInfo.labelUa
        : data.coating_ua || localizeJewelryText(parsedCoating, 'UA');
      const parsedMaterial = data.material || 'Медицинский сплав';
      const parsedStone = data.insert_stone || 'Без камней';
      setNameRu(data.name_ru || '');
      setNameUa(data.name_ua || localizeJewelryText(data.name_ru || '', 'UA'));
      setDescriptionRu(data.description_ru || '');
      setDescriptionUa(
        data.description_ua ||
          localizeJewelryText(data.description_ru || '', 'UA')
      );
      setCoating(parsedCoating);
      setCoatingUa(parsedCoatingUa);
      setMaterial(parsedMaterial);
      setMaterialUa(
        data.material_ua || localizeJewelryText(parsedMaterial, 'UA')
      );
      setInsertStone(parsedStone);
      setInsertStoneUa(
        data.insert_stone_ua || localizeJewelryText(parsedStone, 'UA')
      );

      const purchaseStr =
        data.purchase_price > 0 ? String(data.purchase_price) : '';
      setPurchasePrice(purchaseStr);
      setRetailPrice(
        purchaseStr ? calcRetailPrice(purchaseStr, markupPercent) : ''
      );

      setWidthMm(data.width_mm !== null ? String(data.width_mm) : '');
      setHeightMm(data.height_mm !== null ? String(data.height_mm) : '');
      setWeightG(data.weight_g !== null ? String(data.weight_g) : '');

      const parsedAnchorX = Number((data.anchor_x ?? 0.5).toFixed(3));
      const parsedAnchorY = Number((data.anchor_y ?? 0.15).toFixed(3));
      setAnchorX(parsedAnchorX);
      setAnchorY(parsedAnchorY);
      autoSpriteAnchorRef.current = {
        anchorX: parsedAnchorX,
        anchorY: parsedAnchorY,
      };
      setDefaultScale(1);
      setFitOffsetX(0);
      setFitOffsetY(0);

      const recognizedShape: BraceletShape =
        data.bracelet_shape === 'straight' ||
        data.bracelet_shape === 'closed_circle' ||
        data.bracelet_shape === 'arc_curved'
          ? data.bracelet_shape
          : 'arc_curved';
      setBraceletShape(recognizedShape);

      const rawAngle = Number(data.base_angle_deg ?? 0);
      const clampedAngle = Number.isFinite(rawAngle)
        ? Math.max(-180, Math.min(180, Math.round(rawAngle)))
        : 0;
      setBaseAngleDeg(clampedAngle);
      setTiltXDeg(0);
      setTiltYDeg(0);
      setMissingAngleColumnHint(false);

      const parsedSuitability: SpriteArSuitability | null =
        data.ar_suitability === 'ideal' ||
        data.ar_suitability === 'needs_tilt_fix' ||
        data.ar_suitability === 'poor'
          ? data.ar_suitability
          : null;
      setArSuitability(parsedSuitability);

      const parsedMetalTone: SpriteMetalTone =
        data.metal_tone === 'yellow_gold' ||
        data.metal_tone === 'rose_gold' ||
        data.metal_tone === 'silver' ||
        data.metal_tone === 'mixed'
          ? data.metal_tone
          : 'yellow_gold';
      setMetalTone(parsedMetalTone);

      const parsedHasStones =
        typeof data.has_stones === 'boolean'
          ? data.has_stones
          : !/без\s*(камн|встав)|нет|none/i.test(data.insert_stone || '');
      setHasStones(parsedHasStones);

      const parsedVariantsRaw =
        Array.isArray(data.variants) && data.variants.length > 0
          ? data.variants
          : ['Универсальный'];
      const sanitizedVariants = Array.from(
        new Set(parsedVariantsRaw.map((sz) => sanitizeVariantSize(sz)))
      );
      const stockDefault = defaultStockQty.trim() || '1';
      setVariants(
        sanitizedVariants.map((sz, i) => ({
          id: `v_${Date.now()}_${i}`,
          variant_size: sz,
          stock_qty: stockDefault,
        }))
      );

      if (!ourSkuManuallyEdited) {
        setOurSku(
          generateStructuredSku({
            category: data.category || 'earrings',
            coating: parsedCoating,
            supplierSku: data.supplier_sku || '',
            nameRu: data.name_ru || '',
            nameUa: data.name_ua || '',
            rawText: activeRawText,
            supplierUrl: activeSupplierUrl,
            sizes: sanitizedVariants,
            existingSkus: existingSkuList,
          })
        );
      }

      const safeCatIdx = Math.max(
        0,
        Math.min(
          Math.max(0, activePhotos.length - 1),
          data.best_catalog_photo_index ?? 0
        )
      );
      const safeSpriteIdx = Math.max(
        0,
        Math.min(
          Math.max(0, activePhotos.length - 1),
          data.best_sprite_photo_index ?? 0
        )
      );
      const rolesObj: Record<number, PhotoRole> = {};
      if (Array.isArray(data.photo_roles)) {
        for (const entry of data.photo_roles) {
          if (entry && typeof entry.index === 'number' && entry.role) {
            rolesObj[entry.index] = entry.role;
          }
        }
      }
      setPhotoRoles(rolesObj);
      setHasFrontAndBack(Boolean(data.has_front_and_back));
      setFrontPhotoIdx(
        typeof data.front_photo_index === 'number'
          ? Math.max(
              0,
              Math.min(
                Math.max(0, activePhotos.length - 1),
                data.front_photo_index
              )
            )
          : safeSpriteIdx
      );
      setBackPhotoIdx(
        typeof data.back_photo_index === 'number' &&
          data.back_photo_index >= 0 &&
          data.back_photo_index < activePhotos.length
          ? data.back_photo_index
          : null
      );
      setIsCombinedSprite(false);
      setCatalogPhotoIdx(safeCatIdx);
      setSpritePhotoIdx(safeSpriteIdx);
      const targetCategory = data.category || 'earrings';
      setEarringCropMode(
        targetCategory === 'earrings' && autoSplitEarringPair ? 'left' : 'full'
      );
      setHasRecognized(true);

      // Auto-run fast Web Worker background removal + trim + enhancement
      const spriteFileForAutoBg = activePhotos[safeSpriteIdx]?.file;
      if (spriteFileForAutoBg) {
        window.setTimeout(() => {
          void runBackgroundRemovalOnFile(
            spriteFileForAutoBg,
            targetCategory === 'earrings' && autoSplitEarringPair
              ? 'left'
              : 'full',
            {
              category: targetCategory,
              initialBaseAngleDeg: clampedAngle,
              metalTone: parsedMetalTone,
              hasStones: parsedHasStones,
            }
          );
        }, 250);
      }
    } catch (err: unknown) {
      // Fallback: even if Gemini is overloaded/unavailable, accurately infer
      // category, coating (including RHD for "біле золото"/"белое золото"/родий),
      // supplier SKU, and structured SKU from URL/text/title!
      applyContextHeuristics({
        url: activeSupplierUrl,
        rawText: activeRawText,
      });
      setAnalyzeError(
        `${formatFriendlyGeminiError(err)} Покрытие, категория и артикул (SKU) определены автоматически по названию/ссылке — проверьте поля справа.`
      );
    } finally {
      setIsAnalyzing(false);
      setAnalyzeStatusText(null);
    }
  };

  const handleFetchByUrl = async () => {
    const rawUrl = supplierUrl.trim();
    if (!rawUrl) {
      setUrlFetchWarning('Вставьте ссылку на карточку товара поставщика.');
      return;
    }

    const normalizedUrl = /^https?:\/\//i.test(rawUrl)
      ? rawUrl
      : `https://${rawUrl}`;

    // Auto-detect supplier immediately from URL
    const detected = detectSupplierFromUrl(normalizedUrl);
    let resolvedSupplierName = effectiveSupplierName;
    if (detected) {
      setSupplierPreset(detected.preset);
      if (detected.preset === 'Другой') {
        setCustomSupplier(detected.name);
      }
      resolvedSupplierName = detected.name;
    }
    if (normalizedUrl !== supplierUrl) {
      setSupplierUrl(normalizedUrl);
    }

    setIsFetchingUrl(true);
    setUrlFetchStatus('Загружаем страницу товара...');
    setUrlFetchWarning(null);
    setAnalyzeError(null);
    setSaveError(null);
    setSavedSuccessInfo(null);

    try {
      type FetchedPagePayload = {
        ok?: boolean;
        blocked?: boolean;
        text?: string;
        html?: string;
        imageUrls?: string[];
        images?: string[];
        cookie?: string;
        error?: string;
      };

      const extractCleanPageResult = (payload: FetchedPagePayload | null) => {
        if (!payload || payload.blocked || payload.ok === false) {
          return { text: '', imageUrls: [] as string[], cookie: '' };
        }
        const text = String(payload.text || payload.html || '').trim();
        const rawImgs = Array.isArray(payload.imageUrls)
          ? payload.imageUrls
          : Array.isArray(payload.images)
            ? payload.images
            : [];
        const imageUrls = rawImgs
          .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
          .slice(0, 5);
        const cookie = typeof payload.cookie === 'string' ? payload.cookie : '';
        return { text, imageUrls, cookie };
      };

      // 1. Primary: Supabase Edge Function `fetch-product-url`
      let fetchedText = '';
      let imageUrls: string[] = [];
      let solvedCookie = '';
      let usedServerFallback = false;

      try {
        const { data: rawPageData, error: invokeErr } =
          await supabase.functions.invoke('fetch-product-url', {
            body: { action: 'fetch_page', url: normalizedUrl },
          });

        if (!invokeErr) {
          const parsedEdge = parseEdgePayload<FetchedPagePayload>(rawPageData);
          const edgeRes = extractCleanPageResult(parsedEdge);
          fetchedText = edgeRes.text;
          imageUrls = edgeRes.imageUrls;
        }
      } catch {
        // Fall through to server fallback
      }

      // 2. Automatic fallback to authenticated Express route (handles JS cookie gates such as pozolotka.ua)
      if (!fetchedText && imageUrls.length === 0) {
        setUrlFetchStatus('Обходим защиту страницы товара...');
        try {
          const staffHeaders = await buildStaffAuthHeaders();
          const serverRes = await fetch('/api/admin/fetch-product-url', {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify({
              action: 'fetch_page',
              url: normalizedUrl,
            }),
          });
          if (serverRes.ok) {
            const serverJson = (await serverRes.json()) as FetchedPagePayload;
            const fbRes = extractCleanPageResult(serverJson);
            if (fbRes.text || fbRes.imageUrls.length > 0) {
              fetchedText = fbRes.text;
              imageUrls = fbRes.imageUrls;
              solvedCookie = fbRes.cookie;
              usedServerFallback = true;
            }
          }
        } catch {
          // Handled below as blocked warning
        }
      }

      if (!fetchedText && imageUrls.length === 0) {
        setUrlFetchWarning(
          'Сайт защищён от авто-загрузки. Вставьте скопированный текст страницы и добавьте фото вручную ниже.'
        );
        return;
      }

      if (fetchedText) {
        setRawPageText(fetchedText);
      }

      const fetchSingleImage = async (
        imageUrl: string
      ): Promise<{ base64: string; mimeType?: string } | null> => {
        if (!usedServerFallback) {
          try {
            const { data: rawImg, error: imgErr } =
              await supabase.functions.invoke('fetch-product-url', {
                body: {
                  action: 'proxy_image',
                  imageUrl,
                  url: normalizedUrl,
                },
              });
            if (!imgErr) {
              const parsedImg = parseEdgePayload<{
                ok?: boolean;
                base64?: string;
                mimeType?: string;
              }>(rawImg);
              if (parsedImg?.base64) {
                return {
                  base64: parsedImg.base64,
                  mimeType: parsedImg.mimeType,
                };
              }
            }
          } catch {
            // Fall back to server proxy
          }
        }

        try {
          const staffHeaders = await buildStaffAuthHeaders();
          const serverImgRes = await fetch('/api/admin/fetch-product-url', {
            method: 'POST',
            headers: staffHeaders,
            body: JSON.stringify({
              action: 'proxy_image',
              imageUrl,
              url: normalizedUrl,
              ...(solvedCookie ? { cookie: solvedCookie } : {}),
            }),
          });
          if (!serverImgRes.ok) return null;
          const imgJson = (await serverImgRes.json()) as {
            ok?: boolean;
            base64?: string;
            mimeType?: string;
          };
          if (imgJson?.ok && imgJson.base64) {
            return { base64: imgJson.base64, mimeType: imgJson.mimeType };
          }
        } catch {
          return null;
        }
        return null;
      };

      const loadedPhotos: UploadedPhotoItem[] = [];
      if (imageUrls.length > 0) {
        setUrlFetchStatus(`Загружаем фото товара (${imageUrls.length})...`);
        const settled = await Promise.allSettled(
          imageUrls.map((imageUrl) => fetchSingleImage(imageUrl))
        );

        settled.forEach((res, idx) => {
          if (res.status !== 'fulfilled' || !res.value?.base64) return;
          const file = base64ToFile(
            res.value.base64,
            res.value.mimeType,
            `supplier_photo_${idx + 1}`
          );
          if (!file) return;
          loadedPhotos.push({
            id: `url_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
            file,
            previewUrl: URL.createObjectURL(file),
          });
        });
      }

      if (loadedPhotos.length > 0) {
        for (const oldItem of photosRef.current) {
          URL.revokeObjectURL(oldItem.previewUrl);
        }
        setPhotos(loadedPhotos);
        setCatalogPhotoIdx(0);
        setSpritePhotoIdx(0);
        setPhotoRoles({});
        setHasFrontAndBack(false);
        setIsCombinedSprite(false);
      }

      const photosForGemini =
        loadedPhotos.length > 0 ? loadedPhotos : photosRef.current;

      if (!fetchedText && photosForGemini.length === 0) {
        setUrlFetchWarning(
          'Сайт защищён от авто-загрузки. Вставьте скопированный текст страницы и добавьте фото вручную ниже.'
        );
        return;
      }

      setIsFetchingUrl(false);
      setUrlFetchStatus(null);

      // Immediately run Gemini recognition (with automatic 503 retry + fallback)
      await handleAnalyzeWithGemini({
        rawTextOverride: fetchedText,
        photosOverride: photosForGemini,
        supplierNameOverride: resolvedSupplierName,
        supplierUrlOverride: normalizedUrl,
      });
    } catch {
      setUrlFetchWarning(
        'Сайт защищён от авто-загрузки. Вставьте скопированный текст страницы и добавьте фото вручную ниже.'
      );
    } finally {
      setIsFetchingUrl(false);
      setUrlFetchStatus(null);
    }
  };

  const updateAnchorFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = anchorBoxRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      if (w <= 0 || h <= 0) return;

      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      // Invert preview rotation (-baseAngleDeg) to obtain exact unrotated anchor coordinates
      const rad = (baseAngleDeg * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const localX = dx * cos - dy * sin + w / 2;
      const localY = dx * sin + dy * cos + h / 2;

      const x = Math.max(0, Math.min(1, localX / w));
      const y = Math.max(0, Math.min(1, localY / h));
      setAnchorX(Number(x.toFixed(3)));
      setAnchorY(Number(y.toFixed(3)));
    },
    [baseAngleDeg]
  );

  const handleAnchorPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    isDraggingAnchorRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unsupported
    }
    updateAnchorFromPointer(e.clientX, e.clientY);
  };

  const handleAnchorPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingAnchorRef.current) return;
    e.preventDefault();
    updateAnchorFromPointer(e.clientX, e.clientY);
  };

  const handleAnchorPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingAnchorRef.current) return;
    isDraggingAnchorRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const handleSaveToCatalog = async () => {
    const validation = validateStructuredSku(ourSku);
    if (!validation.valid || !validation.normalized) {
      setSaveError(
        validation.error || 'Укажите корректный артикул (our_sku).'
      );
      return;
    }
    const sku = validation.normalized;
    if (sku !== ourSku) {
      setOurSku(sku);
    }

    if (!nameRu.trim()) {
      setSaveError('Укажите название товара на русском (name_ru).');
      return;
    }

    const localDup = findDuplicateSkuMatch(sku, existingSkuRecords);
    if (localDup) {
      setSaveError(
        `Артикул ${sku} уже занят товаром «${localDup.name_ru || localDup.our_sku}». Нажмите «Свободный SKU» или измените код.`
      );
      return;
    }

    const cleanVariants = variants
      .map((v) => ({
        variant_size: sanitizeVariantSize(v.variant_size),
        stock_qty: Math.max(0, parseInt(v.stock_qty || '0', 10) || 0),
      }))
      .filter((v) => v.variant_size.length > 0);

    if (cleanVariants.length === 0) {
      setSaveError('Добавьте хотя бы один размер в список вариантов.');
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    setSavedSuccessInfo(null);

    const purchaseNum = parseOptionalNumber(purchasePrice) ?? 0;
    const markupNum = parseOptionalNumber(markupPercent) ?? 150;
    const retailNum =
      parseOptionalNumber(retailPrice) ??
      Math.round((purchaseNum * (1 + markupNum / 100)) / 10) * 10;

    // Deduplicate variant_size so upsert doesn't hit duplicate key in same batch
    const uniqueVariantsMap = new Map<
      string,
      { variant_size: string; stock_qty: number }
    >();
    for (const v of cleanVariants) {
      uniqueVariantsMap.set(v.variant_size, v);
    }
    const dedupedVariants = Array.from(uniqueVariantsMap.values());

    const catalogItem = photos[catalogPhotoIdx] ?? photos[0] ?? null;
    const spriteToUpload =
      finalSpriteBlob ?? photos[spritePhotoIdx]?.file ?? catalogItem?.file ?? null;
    const safeSkuFile = sku.replace(/[^a-zA-Z0-9_-]/g, '_');

    try {
      // 0. Проверка на дубликат SKU в Supabase (без учёта регистра и дефисов)
      const { data: remoteSkuRows } = await supabase
        .from('products')
        .select('id, our_sku, name_ru');
      if (Array.isArray(remoteSkuRows)) {
        const normalizedRemote = remoteSkuRows
          .filter((row) => Boolean(row && typeof row.our_sku === 'string'))
          .map((row) => ({
            id: String(row.id),
            our_sku: String(row.our_sku),
            name_ru: typeof row.name_ru === 'string' ? row.name_ru : null,
          }));
        setExistingSkuRecords(normalizedRemote);
        const remoteDup = findDuplicateSkuMatch(sku, normalizedRemote);
        if (remoteDup) {
          throw new Error(
            `Дубликат SKU: артикул ${sku} уже используется товаром «${remoteDup.name_ru || remoteDup.our_sku}». Подберите свободный SKU.`
          );
        }
      }

      let catalogImageUrl: string | null = null;
      let tryonSpriteUrl: string | null = null;

      // 1. Загрузка фото витрины напрямую в Supabase Storage (jewelry-media)
      if (catalogItem) {
        const extMatch = catalogItem.file.name.match(/\.[a-zA-Z0-9]+$/);
        const safeExt = extMatch ? extMatch[0].toLowerCase() : '.jpg';
        const catalogPath = `catalog/${safeSkuFile}_catalog${safeExt}`;
        const { error: catUploadErr } = await supabase.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .upload(catalogPath, catalogItem.file, {
            contentType: catalogItem.file.type || 'image/jpeg',
            upsert: true,
          });
        if (catUploadErr) {
          throw new Error(
            formatSupabaseError('Загрузка фото витрины (Storage)', catUploadErr)
          );
        }
        catalogImageUrl = supabase.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .getPublicUrl(catalogPath).data.publicUrl;
      }

      // 2. Загрузка вырезанного PNG-спрайта напрямую в Supabase Storage (jewelry-media)
      if (!disableArSprite && spriteToUpload) {
        let preparedSpriteBlob: Blob = spriteToUpload;
        if (Math.abs(tiltXDeg) >= 0.5 || Math.abs(tiltYDeg) >= 0.5) {
          preparedSpriteBlob = await applyPerspectiveTiltToSprite(
            spriteToUpload,
            { tiltXDeg, tiltYDeg }
          );
        }
        const spritePath = `sprites/${safeSkuFile}_ar.png`;
        const { error: spriteUploadErr } = await supabase.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .upload(spritePath, preparedSpriteBlob, {
            contentType: 'image/png',
            upsert: true,
          });
        if (spriteUploadErr) {
          throw new Error(
            formatSupabaseError('Загрузка AR-спрайта (Storage)', spriteUploadErr)
          );
        }
        tryonSpriteUrl = supabase.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .getPublicUrl(spritePath).data.publicUrl;
      }

      // 3. Сохранение модели в таблицу products
      const cleanCoating = coating.trim() || null;
      const cleanMaterial = material.trim() || 'Медицинский сплав';
      const cleanStone = insertStone.trim() || 'Без камней';
      const baseProductRecord = {
        our_sku: sku,
        supplier_name: effectiveSupplierName || 'Другой',
        supplier_sku: supplierSku.trim(),
        supplier_url: supplierUrl.trim() || null,
        category: category.trim() || 'earrings',
        name_ru: nameRu.trim(),
        name_ua:
          nameUa.trim() || localizeJewelryText(nameRu.trim(), 'UA') || nameRu.trim(),
        coating: cleanCoating,
        material: cleanMaterial,
        insert_stone: cleanStone,
        width_mm: parseOptionalNumber(widthMm),
        height_mm: parseOptionalNumber(heightMm),
        weight_g: parseOptionalNumber(weightG),
        anchor_x: Number(anchorX.toFixed(3)),
        anchor_y: Number(anchorY.toFixed(3)),
        ...(catalogImageUrl ? { catalog_image_url: catalogImageUrl } : {}),
        ...(disableArSprite
          ? { tryon_sprite_url: null }
          : tryonSpriteUrl
            ? { tryon_sprite_url: tryonSpriteUrl }
            : {}),
      };

      const bilingualExtras = {
        coating_ua: cleanCoating
          ? coatingUa.trim() || localizeJewelryText(cleanCoating, 'UA')
          : null,
        material_ua:
          materialUa.trim() || localizeJewelryText(cleanMaterial, 'UA'),
        insert_stone_ua:
          insertStoneUa.trim() || localizeJewelryText(cleanStone, 'UA'),
        description_ru: descriptionRu.trim() || null,
        description_ua:
          descriptionUa.trim() ||
          (descriptionRu.trim()
            ? localizeJewelryText(descriptionRu.trim(), 'UA')
            : null),
      };

      setMissingAngleColumnHint(false);
      let { data: productData, error: prodErr } = await supabase
        .from('products')
        .insert({
          ...baseProductRecord,
          ...bilingualExtras,
          default_scale: Number(defaultScale.toFixed(2)),
          base_angle_deg: Math.round(baseAngleDeg),
          fit_offset_x: Number(fitOffsetX.toFixed(1)),
          fit_offset_y: Number(fitOffsetY.toFixed(1)),
        })
        .select('id')
        .single();

      // Graceful fallback if optional columns (fit_offset_*, default_scale, coating_ua/material_ua/insert_stone_ua/description_*/base_angle_deg) are absent
      if (
        prodErr &&
        /fit_offset_x|fit_offset_y|default_scale|coating_ua|material_ua|insert_stone_ua|description_ru|description_ua|base_angle_deg|PGRST204|42703/i.test(
          `${prodErr.code ?? ''} ${prodErr.message ?? ''}`
        )
      ) {
        const retryBilingualAndScale = await supabase
          .from('products')
          .insert({
            ...baseProductRecord,
            ...bilingualExtras,
            default_scale: Number(defaultScale.toFixed(2)),
            base_angle_deg: Math.round(baseAngleDeg),
          })
          .select('id')
          .single();
        productData = retryBilingualAndScale.data;
        prodErr = retryBilingualAndScale.error;

        if (
          prodErr &&
          /default_scale|coating_ua|material_ua|insert_stone_ua|description_ru|description_ua|base_angle_deg|PGRST204|42703/i.test(
            `${prodErr.code ?? ''} ${prodErr.message ?? ''}`
          )
        ) {
          const retryAngleOnly = await supabase
            .from('products')
            .insert({
              ...baseProductRecord,
              base_angle_deg: Math.round(baseAngleDeg),
            })
            .select('id')
            .single();
          productData = retryAngleOnly.data;
          prodErr = retryAngleOnly.error;

          if (
            prodErr &&
            /base_angle_deg|PGRST204|42703/i.test(
              `${prodErr.code ?? ''} ${prodErr.message ?? ''}`
            )
          ) {
            const retry = await supabase
              .from('products')
              .insert(baseProductRecord)
              .select('id')
              .single();
            productData = retry.data;
            prodErr = retry.error;
            if (!retry.error) {
              setMissingAngleColumnHint(true);
            }
          }
        }
      }

      if (prodErr) {
        if (/duplicate key|unique constraint|23505/i.test(`${prodErr.code ?? ''} ${prodErr.message ?? ''}`)) {
          throw new Error(
            `Дубликат SKU: артикул ${sku} уже существует в базе. Нажмите «Свободный SKU».`
          );
        }
        throw new Error(formatSupabaseError('Сохранение в products', prodErr));
      }
      if (!productData?.id) {
        throw new Error(
          'Сохранение в products: не получен ID сохранённой модели (проверьте SELECT-политику RLS).'
        );
      }

      // 4. Сохранение размеров и остатков в таблицу product_variants
      const variantsPayload = dedupedVariants.map((v) => ({
        product_id: productData.id,
        variant_size: v.variant_size,
        variant_sku: buildVariantSku(sku, v.variant_size),
        purchase_price: purchaseNum,
        markup_percent: markupNum,
        retail_price: retailNum,
        stock_qty: v.stock_qty,
      }));

      const { error: varErr } = await supabase
        .from('product_variants')
        .upsert(variantsPayload, { onConflict: 'product_id,variant_size' });

      if (varErr) {
        throw new Error(
          formatSupabaseError('Сохранение в product_variants', varErr)
        );
      }

      // Persist manual calibration locally as well so fitOffset/defaultScale apply immediately in AR studio
      saveProductCalibrationLocal(sku, {
        anchorX: Number(anchorX.toFixed(3)),
        anchorY: Number(anchorY.toFixed(3)),
        baseAngleDeg: Math.round(baseAngleDeg),
        tiltXDeg: 0,
        tiltYDeg: 0,
        defaultScale: Number(defaultScale.toFixed(2)),
        fitOffsetX: Number(fitOffsetX.toFixed(1)),
        fitOffsetY: Number(fitOffsetY.toFixed(1)),
      });

      setExistingSkuRecords((prev) => [
        ...prev,
        { id: String(productData.id), our_sku: sku, name_ru: nameRu.trim() },
      ]);
      void refreshExistingSkus();

      setSavedSuccessInfo({
        ourSku: sku,
        nameRu: nameRu.trim(),
        variantsCount: variantsPayload.length,
      });
      setShowSuccessToast(true);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => {
        setShowSuccessToast(false);
        toastTimerRef.current = null;
      }, 6000);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : typeof err === 'object' && err !== null && 'message' in err
            ? String((err as { message: unknown }).message)
            : String(err);
      setSaveError(`Ошибка сохранения в Supabase: ${message}`);
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetForNextProduct = () => {
    // Keep supplierPreset, customSupplier, markupPercent, and defaultStockQty!
    bgRemovalJobIdRef.current++;
    for (const item of photos) {
      URL.revokeObjectURL(item.previewUrl);
    }
    setPhotos([]);
    setSupplierUrl('');
    setRawPageText('');
    setOurSkuManuallyEdited(false);
    setOurSku(
      generateStructuredSku({
        category: 'earrings',
        coating: 'Позолота 18К',
        size: 'Универсальный',
        existingSkus: existingSkuList,
      })
    );

    setAnalyzeError(null);
    setAnalyzeWarning(null);
    setUrlFetchWarning(null);
    setHasRecognized(false);
    setSupplierSku('');
    setCategory('earrings');
    setNameRu('');
    setNameUa('');
    setDescriptionRu('');
    setDescriptionUa('');
    setCoating('Позолота 18К');
    setCoatingUa('Позолота 18K');
    setMaterial('Медицинский сплав');
    setMaterialUa('Медичний сплав');
    setInsertStone('Фианит');
    setInsertStoneUa('Фіаніт');
    setPurchasePrice('');
    setRetailPrice('');
    setWidthMm('');
    setHeightMm('');
    setWeightG('');
    setCatalogPhotoIdx(0);
    setSpritePhotoIdx(0);
    setPhotoRoles({});
    setHasFrontAndBack(false);
    setFrontPhotoIdx(0);
    setBackPhotoIdx(null);
    setIsCombinedSprite(false);
    setAnchorX(0.5);
    setAnchorY(0.15);
    setDefaultScale(1);
    setFitOffsetX(0);
    setFitOffsetY(0);
    autoSpriteAnchorRef.current = null;
    setBraceletShape('arc_curved');
    setBaseAngleDeg(0);
    setTiltXDeg(0);
    setTiltYDeg(0);
    setArSuitability(null);
    setMetalTone('yellow_gold');
    setHasStones(true);
    setMissingAngleColumnHint(false);
    setDisableArSprite(false);
    setChainCoiledWarning(false);
    setAiSpriteNotice(null);
    setPreviewChainLengthCm(45);
    setRedrapedPreviewUrl(null);
    setVariants([
      {
        id: `v_${Date.now()}`,
        variant_size: 'Универсальный',
        stock_qty: defaultStockQty.trim() || '1',
      },
    ]);
    setBaseTrimmedSpriteBlob(null);
    updateFinalSpritePreview(null);
    setSpriteStatusText(null);
    setSpriteProcessing(false);
    setEarringCropMode('full');
    setSaveError(null);
    setSavedSuccessInfo(null);
    setShowSuccessToast(false);
  };

  const spritePreviewSource =
    finalSpritePreviewUrl ?? photos[spritePhotoIdx]?.previewUrl ?? null;

  const isChainCategory = category === 'chain' || category === 'chains';

  const modelNeckLayout = useMemo(() => {
    if (!isChainCategory) return null;
    const stageW = 280;
    const stageH = 290;
    const metrics = computeStudioNeckMetrics('DECOLLETE', stageW, stageH, 0.5);
    const chainGeom = computeChainLengthGeometry({
      lengthCm: previewChainLengthCm,
      neckWidthPx: metrics.neckWidthPx,
      productScale: defaultScale,
      neckToClaviclePx: metrics.neckToClaviclePx,
      maxVisibleDropPx: metrics.maxVisibleDropPx,
      apexOffsetX: metrics.apexOffsetX,
    });
    const leftPct = metrics.neckXPct + fitOffsetX * 0.45;
    const topPct =
      metrics.neckYPct + chainGeom.topYShiftPct + fitOffsetY * 0.45;
    return {
      widthPx: chainGeom.widthPx,
      leftPct,
      topPct,
      neckAngleDeg: metrics.neckAngleDeg,
      neckYaw: metrics.neckYaw,
      apexOffsetX: chainGeom.apexOffsetX,
      targetAspect: chainGeom.targetAspect,
      dropScaleY: chainGeom.dropScaleY,
      lengthCm: chainGeom.lengthCm,
      recommendedAnchorY: chainGeom.recommendedAnchorY,
    };
  }, [isChainCategory, previewChainLengthCm, defaultScale, fitOffsetX, fitOffsetY]);

  // Dynamically redrape chain sprite for chosen preview length (35..80 cm) when viewing on Model
  useEffect(() => {
    if (!isChainCategory || spriteBgMode !== 'model' || !spritePreviewSource || !modelNeckLayout) {
      setRedrapedPreviewUrl(null);
      return;
    }
    let cancelled = false;
    void redrapeChainSpriteFromUrl(
      spritePreviewSource,
      modelNeckLayout.targetAspect,
      modelNeckLayout.lengthCm,
      modelNeckLayout.neckYaw,
      modelNeckLayout.apexOffsetX
    )
      .then((res) => {
        if (!cancelled) {
          setRedrapedPreviewUrl(res?.blobUrl ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) setRedrapedPreviewUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isChainCategory, spriteBgMode, spritePreviewSource, modelNeckLayout]);

  const effectiveModelSpriteSrc =
    isChainCategory && spriteBgMode === 'model' && redrapedPreviewUrl
      ? redrapedPreviewUrl
      : spritePreviewSource;

  return (
    <div className="space-y-4">
      {/* Floating success toast — always visible on mobile & desktop */}
      {showSuccessToast && savedSuccessInfo && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-full sm:max-w-md z-50 rounded-2xl bg-[#11261E]/95 backdrop-blur-md border border-emerald-400/60 shadow-[0_14px_40px_rgba(0,0,0,0.65)] px-4 py-3.5 flex items-start gap-3"
        >
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-emerald-100">
              Товар {savedSuccessInfo.ourSku} добавлен в каталог!
            </p>
            <p className="text-xs text-emerald-200/85 mt-0.5 truncate">
              «{savedSuccessInfo.nameRu}» · размеров: {savedSuccessInfo.variantsCount}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowSuccessToast(false)}
            aria-label="Закрыть оповещение"
            className="w-7 h-7 rounded-lg text-emerald-200/80 hover:text-white hover:bg-emerald-800/50 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* ================= LEFT COLUMN: INPUTS ================= */}
        <section className="lg:col-span-5 rounded-[24px] bg-[#16161C] border border-[#2B2A34] p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[#E5C158] flex items-center gap-2">
                <Sparkles className="w-4 h-4" />
                <span>1. Данные со страницы поставщика</span>
              </h2>
              <p className="text-[11px] text-neutral-400 mt-0.5">
                Скопируйте карточку (Ctrl+A → Ctrl+C) и добавьте 1–5 фото
              </p>
            </div>
          </div>

          {/* Supplier selector */}
          <div className="space-y-2">
            <label className="block text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
              Поставщик
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['Pozolotka', 'Синяя птица', 'Другой'] as SupplierPreset[]).map(
                (preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSupplierPreset(preset)}
                    className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                      supplierPreset === preset
                        ? 'bg-[#E5C158] text-[#14120E] border-[#E5C158]'
                        : 'bg-[#101015] text-neutral-300 border-[#2D2C36] hover:border-[#E5C158]/50'
                    }`}
                  >
                    {preset}
                  </button>
                )
              )}
            </div>
            {supplierPreset === 'Другой' && (
              <input
                type="text"
                value={customSupplier}
                onChange={(e) => setCustomSupplier(e.target.value)}
                placeholder="Введите название поставщика..."
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-xs text-neutral-100 focus:outline-none focus:border-[#E5C158]"
              />
            )}
          </div>

          {/* Supplier URL + One-click Edge Function Fetch */}
          <div className="space-y-2">
            <label className="block text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
              Ссылка на товар (supplier_url)
            </label>
            <input
              type="url"
              value={supplierUrl}
              onChange={(e) => handleSupplierUrlChange(e.target.value)}
              placeholder="https://pozolotka.ua/... или https://happy-blue-bird.com/..."
              className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-xs text-neutral-100 focus:outline-none focus:border-[#E5C158]"
            />

            <button
              type="button"
              disabled={isFetchingUrl || isAnalyzing || !supplierUrl.trim()}
              onClick={() => void handleFetchByUrl()}
              className="w-full min-h-[42px] px-4 rounded-xl bg-[#E5C158] hover:bg-[#F0CF6E] disabled:opacity-45 text-[#14120E] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 shadow-md shadow-[#E5C158]/15 transition-colors"
            >
              {isFetchingUrl ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{urlFetchStatus || 'Загружаем по ссылке...'}</span>
                </>
              ) : (
                <>
                  <Link2 className="w-4 h-4 shrink-0" />
                  <span>Загрузить по ссылке</span>
                </>
              )}
            </button>

            {urlFetchWarning && (
              <div className="rounded-xl bg-amber-950/60 border border-amber-400/50 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{urlFetchWarning}</span>
              </div>
            )}
          </div>

          {/* Raw text / HTML paste area */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
                Текст или HTML со страницы товара
              </label>
              {rawPageText && (
                <button
                  type="button"
                  onClick={() => setRawPageText('')}
                  className="text-[11px] text-neutral-400 hover:text-rose-300"
                >
                  Очистить
                </button>
              )}
            </div>
            <textarea
              rows={6}
              value={rawPageText}
              onChange={(e) => {
                setRawPageText(e.target.value);
                if (analyzeError) setAnalyzeError(null);
              }}
              placeholder="Вставьте скопированный текст или HTML карточки поставщика (название, артикул, цена, размеры, описание)..."
              className="w-full p-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-xs text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#E5C158] resize-y"
            />
          </div>

          {/* Photo drag & drop uploader (1-5 photos) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
                Фотографии товара ({photos.length}/5)
              </label>
              {photos.length > 0 && (
                <span className="text-[10px] text-neutral-400">
                  Клик на метку меняет витрину / AR
                </span>
              )}
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                addPhotoFiles(e.dataTransfer.files);
              }}
              onClick={() => {
                if (photos.length < 5) fileInputRef.current?.click();
              }}
              className={`rounded-2xl border-2 border-dashed p-4 text-center cursor-pointer transition-colors ${
                isDragging
                  ? 'border-[#E5C158] bg-[#2A2212]/40'
                  : 'border-[#33323E] bg-[#101015] hover:border-[#E5C158]/60'
              } ${photos.length >= 5 ? 'opacity-60 cursor-not-allowed' : ''}`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => {
                  if (e.target.files) addPhotoFiles(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <ImagePlus className="w-6 h-6 text-[#E5C158] mx-auto mb-1.5" />
              <p className="text-xs font-medium text-neutral-200">
                {photos.length >= 5
                  ? 'Достигнут лимит 5 фото'
                  : 'Перетащите 1–5 фото сюда или нажмите для выбора'}
              </p>
              <p className="text-[10px] text-neutral-500 mt-0.5">
                JPG, PNG, WebP — Gemini сам выберет лучшее фото для витрины и AR
              </p>
            </div>

            {photos.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {photos.map((item, idx) => {
                  const isCat = idx === catalogPhotoIdx;
                  const isSprite = idx === spritePhotoIdx;
                  return (
                    <div
                      key={item.id}
                      className={`relative rounded-xl overflow-hidden border bg-[#0C0C10] ${
                        isCat || isSprite
                          ? 'border-[#E5C158]'
                          : 'border-[#2D2C36]'
                      }`}
                    >
                      <img
                        src={item.previewUrl}
                        alt={`Photo ${idx + 1}`}
                        className="w-full aspect-square object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(idx)}
                        aria-label="Удалить фото"
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-neutral-200 hover:text-rose-300 flex items-center justify-center"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      <div className="p-1 flex flex-col gap-1 bg-[#121218]">
                        <button
                          type="button"
                          onClick={() => setCatalogPhotoIdx(idx)}
                          className={`w-full py-0.5 rounded text-[9px] font-semibold transition-colors ${
                            isCat
                              ? 'bg-[#E5C158] text-[#14120E]'
                              : 'bg-[#1E1E26] text-neutral-400 hover:text-white'
                          }`}
                        >
                          Витрина
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectSpritePhoto(idx)}
                          className={`w-full py-0.5 rounded text-[9px] font-semibold transition-colors ${
                            isSprite
                              ? 'bg-emerald-400 text-[#091812]'
                              : 'bg-[#1E1E26] text-neutral-400 hover:text-white'
                          }`}
                        >
                          AR-фото
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Defaults: Markup %, Default Stock, Our SKU */}
          <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-[#262530]">
            <div>
              <label className="block text-[10px] text-neutral-400 mb-1">
                Наценка %
              </label>
              <input
                type="number"
                value={markupPercent}
                onChange={(e) => handleMarkupChange(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-xs text-neutral-100 tabular-nums focus:outline-none focus:border-[#E5C158]"
              />
            </div>

            <div>
              <label className="block text-[10px] text-neutral-400 mb-1">
                Начальный остаток (шт.)
              </label>
              <input
                type="number"
                min={0}
                value={defaultStockQty}
                onChange={(e) => setDefaultStockQty(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-xs text-neutral-100 tabular-nums focus:outline-none focus:border-[#E5C158]"
              />
            </div>

            <div className="col-span-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[10px] text-neutral-400">
                  Наш артикул (our_sku) · [К][П]-[МОДЕЛЬ]-[РАЗМЕР]
                </label>
                {duplicateSkuMatch ? (
                  <span className="text-[10px] font-semibold text-rose-300">
                    Дубликат в базе
                  </span>
                ) : skuValidation.isStandardTemplate ? (
                  <span className="text-[10px] font-semibold text-emerald-300">
                    Шаблон ОК · уникален
                  </span>
                ) : null}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={ourSku}
                  onChange={(e) => {
                    setOurSku(e.target.value.toUpperCase());
                    setOurSkuManuallyEdited(true);
                    if (saveError) setSaveError(null);
                  }}
                  placeholder="CW-93649-45"
                  className={`flex-1 min-h-[38px] px-3 rounded-xl bg-[#101015] border text-xs font-mono text-[#E5C158] focus:outline-none ${
                    duplicateSkuMatch || !skuValidation.valid
                      ? 'border-rose-500/70 focus:border-rose-400'
                      : 'border-[#2D2C36] focus:border-[#E5C158]'
                  }`}
                />
                <button
                  type="button"
                  onClick={handleGenerateStructuredSkuClick}
                  title="Сгенерировать компактный артикул [К][П]-[МОДЕЛЬ]-[РАЗМЕР]"
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-[#22212B] border border-[#353442] text-xs font-medium text-neutral-200 hover:border-[#E5C158] transition-colors shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#E5C158]" />
                  <span>Авто SKU</span>
                </button>
              </div>
              {duplicateSkuMatch ? (
                <div className="rounded-xl bg-rose-950/60 border border-rose-500/45 px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] text-rose-200">
                  <span className="min-w-0 truncate">
                    Занят: «{duplicateSkuMatch.name_ru || duplicateSkuMatch.our_sku}»
                  </span>
                  <button
                    type="button"
                    onClick={handlePickUniqueSku}
                    className="shrink-0 px-2 py-1 rounded-lg bg-[#2B2212] border border-[#E5C158]/60 text-[10px] font-semibold text-[#F6DE8D] hover:bg-[#3A2E17]"
                  >
                    Свободный SKU
                  </button>
                </div>
              ) : !skuValidation.valid && skuValidation.error ? (
                <p className="text-[10.5px] text-rose-300">{skuValidation.error}</p>
              ) : skuValidation.hint ? (
                <p className="text-[10.5px] text-amber-300/90">{skuValidation.hint}</p>
              ) : null}
            </div>
          </div>

          {urlFetchWarning && !analyzeError && !analyzeWarning && (
            <div className="rounded-xl bg-amber-950/60 border border-amber-400/50 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{urlFetchWarning}</span>
            </div>
          )}

          {analyzeWarning && !analyzeError && (
            <div className="rounded-xl bg-amber-950/55 border border-amber-400/45 px-3.5 py-2.5 text-xs text-amber-100 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{analyzeWarning}</span>
            </div>
          )}

          {analyzeError && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-3.5 py-2.5 text-xs text-rose-200">
              {analyzeError}
            </div>
          )}

          <button
            type="button"
            disabled={isAnalyzing || isFetchingUrl}
            onClick={() => void handleAnalyzeWithGemini()}
            className="w-full min-h-[48px] px-4 rounded-xl bg-[#E5C158] hover:bg-[#F0CF6E] disabled:opacity-50 text-[#14120E] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-lg shadow-[#E5C158]/15 transition-colors"
          >
            {isFetchingUrl ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{urlFetchStatus || 'Загружаем по ссылке...'}</span>
              </>
            ) : isAnalyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span>{analyzeStatusText || 'Распознаём через Gemini AI...'}</span>
              </>
            ) : (
              <>
                <Wand2 className="w-4 h-4 shrink-0" />
                <span>Распознать через Gemini</span>
              </>
            )}
          </button>
        </section>

        {/* ================= RIGHT COLUMN: PREVIEW, CALIBRATION & SAVE ================= */}
        <section className="lg:col-span-7 rounded-[24px] bg-[#16161C] border border-[#2B2A34] p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <h2 className="font-serif text-lg font-semibold text-[#F5F2EC] flex items-center gap-2">
                <Crosshair className="w-4 h-4 text-[#E5C158]" />
                <span>2. Проверка, калибровка AR и сохранение</span>
              </h2>
              <p className="text-[11px] text-neutral-400 mt-0.5">
                {hasRecognized
                  ? 'Поля заполнены Gemini — проверьте данные, настройте якорь и сохраните'
                  : 'Запустите распознавание слева или заполните поля вручную'}
              </p>
            </div>
            {hasRecognized && (
              <span className="px-2.5 py-1 rounded-full bg-emerald-950/80 border border-emerald-500/40 text-[11px] font-medium text-emerald-300">
                AI заполнил форму
              </span>
            )}
          </div>

          {/* Core Editable Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[10px] text-neutral-400 mb-1">
                Название RU (name_ru) *
              </label>
              <input
                type="text"
                value={nameRu}
                onChange={(e) => setNameRu(e.target.value)}
                placeholder="Серьги позолота 18К с фианитами"
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-neutral-100 focus:outline-none focus:border-[#E5C158]"
              />
            </div>

            <div>
              <label className="block text-[10px] text-neutral-400 mb-1">
                Название UA (name_ua)
              </label>
              <input
                type="text"
                value={nameUa}
                onChange={(e) => setNameUa(e.target.value)}
                placeholder="Сережки позолота 18К з фіанітами"
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-neutral-100 focus:outline-none focus:border-[#E5C158]"
              />
            </div>

            <div>
              <label className="block text-[10px] text-neutral-400 mb-1">
                Категория (category)
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-neutral-100 focus:outline-none focus:border-[#E5C158]"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] text-neutral-400 mb-1">
                Артикул поставщика (supplier_sku)
              </label>
              <input
                type="text"
                value={supplierSku}
                onChange={(e) => setSupplierSku(e.target.value)}
                placeholder="3281247158"
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-neutral-100 font-mono focus:outline-none focus:border-[#E5C158]"
              />
            </div>

            <div>
              <label className="block text-[10px] text-neutral-400 mb-1">
                Покрытие (coating)
              </label>
              <input
                type="text"
                list="lovelook-coating-presets"
                value={coating}
                onChange={(e) => {
                  const next = e.target.value;
                  setCoating(next);
                  setCoatingUa(localizeJewelryText(next, 'UA'));
                }}
                placeholder="Позолота 18К"
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-neutral-100 focus:outline-none focus:border-[#E5C158]"
              />
              <datalist id="lovelook-coating-presets">
                {COATING_PRESETS.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-[10px] text-neutral-400 mb-1">
                Материал (material)
              </label>
              <input
                type="text"
                value={material}
                onChange={(e) => {
                  const next = e.target.value;
                  setMaterial(next);
                  setMaterialUa(localizeJewelryText(next, 'UA'));
                }}
                placeholder="Медицинский сплав"
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-neutral-100 focus:outline-none focus:border-[#E5C158]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[10px] text-neutral-400 mb-1">
                Камни / вставки (insert_stone)
              </label>
              <input
                type="text"
                value={insertStone}
                onChange={(e) => {
                  const next = e.target.value;
                  setInsertStone(next);
                  setInsertStoneUa(localizeJewelryText(next, 'UA'));
                }}
                placeholder="Фианит, Жемчуг, Без камней"
                className="w-full min-h-[38px] px-3 rounded-xl bg-[#101015] border border-[#2D2C36] text-neutral-100 focus:outline-none focus:border-[#E5C158]"
              />
            </div>
          </div>

          {/* Pricing Block (Purchase -> Auto Retail + Round to 10 UAH) */}
          <div className="rounded-2xl bg-[#111116] border border-[#272631] p-3.5 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs">
              <div className="sm:col-span-4">
                <label className="block text-[10px] text-neutral-400 mb-1">
                  Закупка (грн)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={purchasePrice}
                  onChange={(e) => handlePurchasePriceChange(e.target.value)}
                  placeholder="140"
                  className="w-full min-h-[38px] px-3 rounded-xl bg-[#181820] border border-[#2D2C36] text-neutral-100 tabular-nums focus:outline-none focus:border-[#E5C158]"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[10px] text-[#E5C158] font-medium mb-1">
                  Розница (грн) · +{markupPercent || 0}%
                </label>
                <input
                  type="number"
                  value={retailPrice}
                  onChange={(e) => setRetailPrice(e.target.value)}
                  placeholder="350"
                  className="w-full min-h-[38px] px-3 rounded-xl bg-[#181820] border border-[#E5C158]/50 text-[#F5DFB0] font-semibold tabular-nums focus:outline-none focus:border-[#E5C158]"
                />
              </div>

              <div className="sm:col-span-4">
                <button
                  type="button"
                  onClick={handleRoundRetailTo10}
                  disabled={!retailPrice}
                  className="w-full min-h-[38px] px-3 rounded-xl bg-[#272116] border border-[#E5C158]/45 text-[11px] font-semibold text-[#F5DFB0] hover:border-[#E5C158] disabled:opacity-40 transition-colors"
                >
                  Округлить до 10 грн
                </button>
              </div>
            </div>

            {/* Physical dimensions in mm + weight */}
            <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-[#23222C] text-xs">
              <div>
                <label className="block text-[10px] text-neutral-400 mb-1">
                  Ширина (мм)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={widthMm}
                  onChange={(e) => setWidthMm(e.target.value)}
                  placeholder="12"
                  className="w-full min-h-[36px] px-3 rounded-xl bg-[#181820] border border-[#2D2C36] text-neutral-100 tabular-nums focus:outline-none focus:border-[#E5C158]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-neutral-400 mb-1">
                  Высота / длина (мм)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={heightMm}
                  onChange={(e) => setHeightMm(e.target.value)}
                  placeholder="25"
                  className="w-full min-h-[36px] px-3 rounded-xl bg-[#181820] border border-[#2D2C36] text-neutral-100 tabular-nums focus:outline-none focus:border-[#E5C158]"
                />
              </div>
              <div>
                <label className="block text-[10px] text-neutral-400 mb-1">
                  Вес (г)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={weightG}
                  onChange={(e) => setWeightG(e.target.value)}
                  placeholder="3.5"
                  className="w-full min-h-[36px] px-3 rounded-xl bg-[#181820] border border-[#2D2C36] text-neutral-100 tabular-nums focus:outline-none focus:border-[#E5C158]"
                />
              </div>
            </div>
          </div>

          {/* Interactive PNG Sprite Processing & Anchor Calibration */}
          <div className="rounded-2xl bg-[#111116] border border-[#272631] p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <p className="text-xs font-semibold text-[#E5C158] flex items-center gap-1.5">
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>Калибровка AR-спрайта и точки крепления</span>
                </p>
                <p className="text-[11px] text-neutral-400 mt-0.5">
                  {disableArSprite
                    ? 'AR-примерка отключена для этой позиции (сохранится только фото витрины)'
                    : 'Кликните по вырезанному украшению, чтобы переставить золотой маркер'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!disableArSprite && (
                  <span className="font-mono text-[11px] text-[#E5C158] bg-[#1D1A12] border border-[#E5C158]/30 px-2.5 py-1 rounded-lg tabular-nums">
                    X: {anchorX.toFixed(2)} · Y: {anchorY.toFixed(2)}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setDisableArSprite((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold transition-colors ${
                    disableArSprite
                      ? 'bg-amber-950/60 border-amber-400/55 text-amber-200 hover:bg-amber-900/60'
                      : 'bg-[#1C1B24] border-[#343342] text-neutral-300 hover:border-amber-400/60 hover:text-amber-200'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5 shrink-0" />
                  <span>{disableArSprite ? 'AR отключён (включить)' : 'Отключить AR'}</span>
                </button>
              </div>
            </div>

            {disableArSprite ? (
              <div className="rounded-xl bg-[#18171F] border border-amber-400/35 px-3.5 py-3 text-xs text-neutral-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="space-y-0.5">
                  <p className="font-semibold text-amber-200">
                    AR-спрайт не будет сохранён для этого товара
                  </p>
                  <p className="text-[11px] text-neutral-400">
                    Карточка появится в каталоге с основным фото витрины, но без искажённой примерки на свёрнутом фото.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDisableArSprite(false)}
                  className="shrink-0 min-h-[34px] px-3 rounded-lg bg-[#2B2212] border border-[#E5C158]/55 text-[11px] font-semibold text-[#F6DE8D] hover:bg-[#3A2E17]"
                >
                  Вернуть AR-спрайт
                </button>
              </div>
            ) : (
              <>
                {(category === 'chain' || category === 'chains') && chainCoiledWarning && (
                  <div className="rounded-xl bg-amber-950/45 border border-amber-400/45 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-amber-100">
                    <span className="inline-flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                      <span>
                        Фото цепочки выглядит свёрнутым. Мелкие обрывки очищены, но если контур не подходит для примерки, вы можете отключить AR-спрайт для этой позиции.
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setDisableArSprite(true)}
                      className="shrink-0 min-h-[32px] px-2.5 rounded-lg bg-amber-400/20 border border-amber-400/55 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/30"
                    >
                      Отключить AR-спрайт
                    </button>
                  </div>
                )}

            {/* 1-Click Source Photo Switcher Thumbnails directly above Calibrator */}
            {photos.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] uppercase tracking-wider text-neutral-400 font-semibold">
                    Источник AR-спрайта (1 клик для переключения)
                  </span>
                  {isCombinedSprite && (
                    <span className="px-2 py-0.5 rounded-full bg-[#2B2212] border border-[#E5C158]/50 text-[10px] font-semibold text-[#E5C158]">
                      Объединённый спрайт
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {photos.map((item, idx) => {
                    const isActive = !isCombinedSprite && idx === spritePhotoIdx;
                    const role = photoRoles[idx];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={spriteProcessing}
                        onClick={() => handleSelectSpritePhoto(idx)}
                        className={`relative shrink-0 w-[68px] rounded-xl overflow-hidden border-2 transition-all text-left disabled:opacity-50 ${
                          isActive
                            ? 'border-[#E5C158] ring-2 ring-[#E5C158]/30 scale-[1.02]'
                            : 'border-[#2C2B36] hover:border-[#E5C158]/60 opacity-85 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={item.previewUrl}
                          alt={`AR source ${idx + 1}`}
                          className="w-full h-[58px] object-cover"
                        />
                        <div className="px-1 py-0.5 bg-[#0D0D12] text-center">
                          <span
                            className={`block text-[9px] font-semibold truncate ${
                              role === 'back_clasp'
                                ? 'text-amber-300/80'
                                : isActive
                                  ? 'text-[#E5C158]'
                                  : 'text-neutral-300'
                            }`}
                          >
                            {role ? PHOTO_ROLE_LABELS[role] : `Фото #${idx + 1}`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Combine Front + Back Clasp Button (strictly for bracelets — never slice coiled chains) */}
                {category === 'bracelet' &&
                  (hasFrontAndBack || photos.length >= 2) && (
                    <button
                      type="button"
                      disabled={spriteProcessing}
                      onClick={() => void handleCombineFrontAndBack()}
                      className="w-full min-h-[40px] px-3.5 rounded-xl bg-gradient-to-r from-[#E5C158] to-[#D4A73D] hover:from-[#F0CF6E] hover:to-[#E5BC52] disabled:opacity-50 text-[#14120E] text-xs font-bold inline-flex items-center justify-center gap-2 shadow-md shadow-[#E5C158]/15 transition-all"
                    >
                      <Layers className="w-4 h-4 shrink-0" />
                      <span>Объединить лицевую и застёжку в AR-спрайт</span>
                    </button>
                  )}
              </div>
            )}

            {/* Earrings pair cropper toggle */}
            {category === 'earrings' && (
              <div className="rounded-xl bg-[#181820] border border-[#2C2B36] p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-200">
                  <span className="inline-flex items-center gap-1.5">
                    <Scissors className="w-3.5 h-3.5 text-[#E5C158]" />
                    <span>Режим 1 серьги для AR</span>
                  </span>
                  <span className="text-[10px] text-[#E5C158] font-medium">
                    {earringCropMode === 'full'
                      ? 'Без разделения'
                      : 'Авто-разделение пары'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['left', 'Разделить (левая)'],
                      ['right', 'Разделить (правая)'],
                      ['full', 'Это уже 1 серьга'],
                    ] as Array<[EarringCropMode, string]>
                  ).map(([modeKey, label]) => (
                    <button
                      key={modeKey}
                      type="button"
                      disabled={spriteProcessing || !baseTrimmedSpriteBlob}
                      onClick={() => {
                        setAutoSplitEarringPair(modeKey !== 'full');
                        setEarringCropMode(modeKey);
                      }}
                      className={`min-h-[34px] px-2 rounded-lg text-[10.5px] font-semibold border transition-colors disabled:opacity-45 ${
                        earringCropMode === modeKey
                          ? 'bg-[#E5C158] text-[#14120E] border-[#E5C158]'
                          : 'bg-[#101015] text-neutral-300 border-[#2D2C36] hover:border-[#E5C158]/50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Bracelet Shape Warning & Wrist-Arc Normalizer */}
            {category === 'bracelet' &&
              (braceletShape === 'closed_circle' ||
                braceletShape === 'straight') && (
                <div className="rounded-xl bg-amber-950/45 border border-amber-400/45 p-3 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-snug">
                      <p className="font-semibold text-amber-200">
                        Форма браслета:{' '}
                        {braceletShape === 'closed_circle'
                          ? 'замкнутое кольцо / овал'
                          : 'ровная прямая полоска'}
                      </p>
                      <p className="text-amber-100/80 mt-0.5">
                        Чтобы браслет лёг на запястье объёмно и ровно,
                        преобразуйте спрайт в горизонтальную 3D-дугу (0°).
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={spriteProcessing || !spritePreviewSource}
                    onClick={() => void handleTransformBraceletToArc()}
                    className="w-full min-h-[38px] px-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-[#14120E] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Преобразовать в дугу для запястья (AI)</span>
                  </button>
                </div>
              )}

            {/* AR Photo Quality & Material Readout Badges */}
            {(arSuitability || hasRecognized) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {arSuitability && (
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[10px] font-semibold ${AR_SUITABILITY_META[arSuitability].className}`}
                  >
                    {AR_SUITABILITY_META[arSuitability].label}
                  </span>
                )}
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#181820] border border-[#2D2C36] text-[10px] font-medium text-neutral-300">
                  Металл: {METAL_TONE_LABELS[metalTone]}
                </span>
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#181820] border border-[#2D2C36] text-[10px] font-medium text-neutral-300">
                  {hasStones ? 'С камнями / вставками' : 'Гладкий металл'}
                </span>
              </div>
            )}

            {/* On-demand AI Sprite Generator + Manual PNG/Clean-Bg Upload */}
            <div className="rounded-xl bg-[#16161E] border border-[#2E2D3A] p-2.5 space-y-2">
              <input
                ref={manualSpriteInputRef}
                type="file"
                accept="image/png,image/webp,image/jpeg"
                onChange={(e) => void handleManualSpriteUpload(e)}
                className="hidden"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={spriteProcessing || isGeneratingAiSprite || photos.length === 0}
                    onClick={() => void handleGenerateAiSprite()}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-gradient-to-r from-[#E5C158] to-[#D4A73D] hover:from-[#F0CF6E] hover:to-[#E5BC52] disabled:opacity-45 text-[#14120E] text-xs font-bold shadow-sm shadow-[#E5C158]/20 transition-all"
                  >
                    {isGeneratingAiSprite ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {isGeneratingAiSprite
                        ? 'Изолируем через AI...'
                        : 'Создать спрайт AI'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={spriteProcessing || isGeneratingAiSprite}
                    onClick={() => manualSpriteInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[#1F1E2A] hover:bg-[#2A2837] border border-[#3C3A4D] disabled:opacity-45 text-neutral-100 text-[11px] font-semibold transition-colors"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#E5C158] shrink-0" />
                    <span>Загрузить PNG / чистый фон</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setAiSpritePromptOpen((v) => !v)}
                  className="text-[10.5px] text-neutral-400 hover:text-[#E5C158] underline underline-offset-2"
                >
                  {aiSpritePromptOpen ? 'Скрыть шаблон промпта' : 'Настроить промпт категории'}
                </button>
              </div>
              {aiSpritePromptOpen && (
                <div className="space-y-1.5 pt-1">
                  <textarea
                    rows={3}
                    value={aiSpritePromptOverride}
                    onChange={(e) => setAiSpritePromptOverride(e.target.value)}
                    placeholder={autoSpritePromptTemplate}
                    className="w-full p-2 rounded-lg bg-[#101015] border border-[#2D2C36] text-[11px] text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#E5C158] resize-y"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-neutral-400">
                    <span>
                      Автошаблон под категорию и крепление: чистый белый фон (#FFFFFF), затем очистка ореола.
                    </span>
                    {aiSpritePromptOverride.trim() && (
                      <button
                        type="button"
                        onClick={() => setAiSpritePromptOverride('')}
                        className="text-[#E5C158] hover:underline"
                      >
                        Сбросить к автошаблону
                      </button>
                    )}
                  </div>
                </div>
              )}
              {aiSpriteNotice && (
                <div
                  className={`rounded-lg px-2.5 py-2 text-[11px] border space-y-2 ${
                    aiSpriteNotice.type === 'error'
                      ? 'bg-rose-950/55 border-rose-500/40 text-rose-200'
                      : aiSpriteNotice.type === 'warning'
                        ? 'bg-amber-950/50 border-amber-400/40 text-amber-100'
                        : 'bg-emerald-950/45 border-emerald-500/35 text-emerald-200'
                  }`}
                >
                  <p className="leading-snug">{aiSpriteNotice.text}</p>
                  {aiSpriteNotice.allowManualUpload && (
                    <button
                      type="button"
                      disabled={spriteProcessing || isGeneratingAiSprite}
                      onClick={() => manualSpriteInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#E5C158] hover:bg-[#F0CF6E] text-[#14120E] text-[11px] font-bold transition-colors"
                    >
                      <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                      <span>Загрузить готовый PNG или фото на чистом фоне</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Quick Preview Background Switcher (zero overlap with sprite) */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10.5px] font-medium text-neutral-400">
                Фон проверки контура:
              </span>
              <div className="inline-flex rounded-xl bg-[#181820] border border-[#2D2C36] p-0.5 gap-0.5">
                {(
                  [
                    ['checker', 'Шахматка'],
                    ['light', 'Светлый'],
                    ['dark', 'Тёмный'],
                    ['model', 'Модель'],
                  ] as Array<[SpritePreviewBgMode, string]>
                ).map(([bgKey, bgLabel]) => (
                  <button
                    key={bgKey}
                    type="button"
                    onClick={() => setSpriteBgMode(bgKey)}
                    className={`min-h-[28px] px-2.5 rounded-lg text-[10.5px] font-semibold transition-colors ${
                      spriteBgMode === bgKey
                        ? 'bg-[#E5C158] text-[#14120E]'
                        : 'text-neutral-300 hover:text-white'
                    }`}
                  >
                    {bgLabel}
                  </button>
                ))}
              </div>
            </div>

            {/* Chain Length Preview Selector (35..80 cm) when inspecting chain on Model */}
            {isChainCategory && spriteBgMode === 'model' && (
              <div className="rounded-xl bg-[#17161E] border border-[#2D2C38] p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="text-neutral-300 font-semibold">
                    Предпросмотр длины на шее:
                  </span>
                  <span className="text-[#E5C158] font-medium">
                    {formatChainLengthLabel(previewChainLengthCm)} ·{' '}
                    {getChainLengthZoneHint(previewChainLengthCm, 'RU')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {STANDARD_CHAIN_LENGTHS_CM.map((lenCm) => (
                    <button
                      key={lenCm}
                      type="button"
                      onClick={() => setPreviewChainLengthCm(lenCm)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition-colors ${
                        previewChainLengthCm === lenCm
                          ? 'bg-[#E5C158] text-[#14120E] border-[#E5C158]'
                          : 'bg-[#101015] text-neutral-300 border-[#2D2C36] hover:border-[#E5C158]/60'
                      }`}
                    >
                      {lenCm} см
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Interactive calibration stage — stacked cleanly on mobile, side-by-side on desktop */}
            <div className="flex flex-col md:flex-row gap-4 items-stretch">
              <div
                className={`relative w-full md:w-[270px] ${
                  spriteBgMode === 'model' ? 'h-[290px] p-0' : 'min-h-[260px] p-6'
                } rounded-2xl overflow-hidden border border-[#343340] flex items-center justify-center shrink-0 touch-none`}
                style={
                  spriteBgMode === 'checker'
                    ? {
                        backgroundImage:
                          'repeating-conic-gradient(#1b1b22 0% 25%, #121218 0% 50%)',
                        backgroundSize: '20px 20px',
                      }
                    : spriteBgMode === 'light'
                      ? { backgroundColor: '#F4F1EA' }
                      : spriteBgMode === 'dark'
                        ? { backgroundColor: '#0E0E13' }
                        : { backgroundColor: '#1B1815' }
                }
              >
                {/* Studio model photo backdrop (unblurred for accurate neck/décolleté fit check) */}
                {spriteBgMode === 'model' && (
                  <>
                    <img
                      src={getModelBackdropForCategory(category)}
                      alt="Фон модели для проверки посадки"
                      className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none select-none"
                    />
                    <div
                      aria-hidden="true"
                      className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-black/15 pointer-events-none"
                    />
                  </>
                )}

                {/* Corner live anchor readout */}
                {spritePreviewSource && !spriteProcessing && (
                  <div className="pointer-events-none absolute top-2 left-2 z-20 px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-sm border border-white/10 text-[9.5px] font-mono text-[#E5C158] tabular-nums">
                    X:{anchorX.toFixed(2)} · Y:{anchorY.toFixed(2)}
                  </div>
                )}

                {/* Horizontal golden dashed reference line for 0° leveling */}
                {spriteBgMode !== 'model' &&
                  (category === 'bracelet' ||
                    baseAngleDeg !== 0 ||
                    tiltXDeg !== 0 ||
                    tiltYDeg !== 0) &&
                  !spriteProcessing &&
                  spritePreviewSource && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-2 top-1/2 -translate-y-1/2 z-10 flex items-center"
                    >
                      <div className="w-full border-t border-dashed border-[#E5C158]/75" />
                      <span className="absolute right-1 -top-4 px-1.5 py-0.2 rounded bg-black/75 text-[9px] font-mono text-[#E5C158]">
                        0°
                      </span>
                    </div>
                  )}

                {spriteProcessing ? (
                  <div className="relative z-10 flex flex-col items-center gap-2 text-center px-4 py-3 rounded-xl bg-black/60 backdrop-blur-sm">
                    <Loader2 className="w-7 h-7 text-[#E5C158] animate-spin" />
                    <span className="text-[11px] text-neutral-200">
                      Обрабатываем спрайт...
                    </span>
                  </div>
                ) : effectiveModelSpriteSrc && spriteBgMode === 'model' && isChainCategory && modelNeckLayout ? (
                  <div
                    ref={anchorBoxRef}
                    onPointerDown={handleAnchorPointerDown}
                    onPointerMove={handleAnchorPointerMove}
                    onPointerUp={handleAnchorPointerUp}
                    onPointerCancel={handleAnchorPointerUp}
                    style={{
                      position: 'absolute',
                      left: `${modelNeckLayout.leftPct}%`,
                      top: `${modelNeckLayout.topPct}%`,
                      width: `${modelNeckLayout.widthPx}px`,
                      transformOrigin: `${anchorX * 100}% ${modelNeckLayout.recommendedAnchorY * 100}%`,
                      transform: `translate(${-anchorX * 100}%, ${-modelNeckLayout.recommendedAnchorY * 100}%) perspective(420px) rotateX(${tiltYDeg}deg) rotateY(${tiltXDeg}deg) rotate(${modelNeckLayout.neckAngleDeg - baseAngleDeg}deg) scale(1, ${redrapedPreviewUrl ? 1 : modelNeckLayout.dropScaleY})`,
                      ...(redrapedPreviewUrl
                        ? {}
                        : {
                            WebkitMaskImage: `linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.55) ${(Math.max(1.6, Math.min(5.5, 4.5 / Math.max(1, modelNeckLayout.dropScaleY))) * 0.45).toFixed(2)}%, black ${Math.max(1.6, Math.min(5.5, 4.5 / Math.max(1, modelNeckLayout.dropScaleY))).toFixed(2)}%, black 100%)`,
                            maskImage: `linear-gradient(to bottom, transparent 0%, rgba(0,0,0,0.55) ${(Math.max(1.6, Math.min(5.5, 4.5 / Math.max(1, modelNeckLayout.dropScaleY))) * 0.45).toFixed(2)}%, black ${Math.max(1.6, Math.min(5.5, 4.5 / Math.max(1, modelNeckLayout.dropScaleY))).toFixed(2)}%, black 100%)`,
                          }),
                    }}
                    className="z-10 cursor-crosshair select-none touch-none transition-transform duration-75"
                  >
                    <img
                      src={effectiveModelSpriteSrc}
                      alt="Chain Neck Fit Preview"
                      draggable={false}
                      className="block w-full h-auto pointer-events-none drop-shadow-[0_3px_6px_rgba(0,0,0,0.45)]"
                    />
                    <div
                      style={{
                        left: `${anchorX * 100}%`,
                        top: `${anchorY * 100}%`,
                        transform: 'translate(-50%, -50%)',
                      }}
                      className="absolute pointer-events-none"
                    >
                      <div className="w-5 h-5 rounded-full border-2 border-[#E5C158] bg-[#E5C158]/25 shadow-[0_0_12px_rgba(229,193,88,0.9)] flex items-center justify-center">
                        <div className="w-1.5 h-1.5 rounded-full bg-white" />
                      </div>
                    </div>
                  </div>
                ) : effectiveModelSpriteSrc ? (
                  <div
                    ref={anchorBoxRef}
                    onPointerDown={handleAnchorPointerDown}
                    onPointerMove={handleAnchorPointerMove}
                    onPointerUp={handleAnchorPointerUp}
                    onPointerCancel={handleAnchorPointerUp}
                    style={{
                      transform: `translate(${fitOffsetX}%, ${fitOffsetY}%) perspective(420px) rotateX(${tiltYDeg}deg) rotateY(${tiltXDeg}deg) rotate(${-baseAngleDeg}deg) scale(${Math.max(0.5, Math.min(1.6, defaultScale))})`,
                    }}
                    className="relative z-10 inline-block cursor-crosshair select-none touch-none transition-transform duration-75"
                  >
                    <img
                      src={effectiveModelSpriteSrc}
                      alt="AR Sprite Calibration"
                      draggable={false}
                      className="block max-h-[205px] max-w-[215px] w-auto h-auto pointer-events-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.38)]"
                    />
                    {/* Golden Anchor Pin */}
                    <div
                      style={{
                        left: `${anchorX * 100}%`,
                        top: `${anchorY * 100}%`,
                        transform: 'translate(-50%, -50%)',
                      }}
                      className="absolute pointer-events-none"
                    >
                      <div className="w-6 h-6 rounded-full border-2 border-[#E5C158] bg-[#E5C158]/30 shadow-[0_0_14px_rgba(229,193,88,0.95)] flex items-center justify-center">
                        <div className="w-2 h-2 rounded-full bg-white" />
                      </div>
                    </div>
                  </div>
                ) : (
                  <p
                    className={`relative z-10 text-xs text-center px-4 ${
                      spriteBgMode === 'light'
                        ? 'text-neutral-600'
                        : 'text-neutral-400'
                    }`}
                  >
                    Загрузите фото слева — здесь появится вырезанный PNG для
                    калибровки якоря
                  </p>
                )}

                {spritePreviewSource && !spriteProcessing && (
                  <div className="pointer-events-none absolute bottom-2 inset-x-2 z-20 flex justify-center">
                    <span className="px-2 py-0.5 rounded-md bg-black/60 text-[9.5px] text-neutral-200 backdrop-blur-sm">
                      Нажмите или потяните по украшению, чтобы задать точку крепления
                    </span>
                  </div>
                )}
              </div>

              {/* Right side quick actions & calibration controls */}
              <div className="flex-1 w-full space-y-2.5 text-xs">
                {spriteStatusText && (
                  <p className="text-[11px] text-neutral-300 leading-relaxed">
                    {spriteStatusText}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {photos[spritePhotoIdx] && (
                    <button
                      type="button"
                      disabled={spriteProcessing}
                      onClick={() =>
                        void runBackgroundRemovalOnFile(
                          photos[spritePhotoIdx].file,
                          category === 'earrings' ? earringCropMode : 'full'
                        )
                      }
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#1D1D25] border border-[#343340] text-[11px] font-medium text-neutral-200 hover:border-[#E5C158] disabled:opacity-45"
                    >
                      <RefreshCw className="w-3 h-3 text-[#E5C158]" />
                      <span>Перевырезать фон</span>
                    </button>
                  )}

                  {category === 'bracelet' &&
                    braceletShape === 'arc_curved' &&
                    spritePreviewSource && (
                      <button
                        type="button"
                        disabled={spriteProcessing}
                        onClick={() => void handleTransformBraceletToArc()}
                        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#272116] border border-[#E5C158]/45 text-[11px] font-medium text-[#F5DFB0] hover:border-[#E5C158] disabled:opacity-45"
                      >
                        <Sparkles className="w-3 h-3 text-[#E5C158]" />
                        <span>В дугу 0° (AI)</span>
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={handleResetSpriteCalibration}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#1C1B24] border border-[#343342] text-[11px] font-medium text-neutral-300 hover:border-[#E5C158] hover:text-[#E5C158] transition-colors"
                  >
                    <RotateCcw className="w-3 h-3 text-[#E5C158]" />
                    <span>Сбросить настройки спрайта</span>
                  </button>
                </div>

                <label className="inline-flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enhanceSpriteEnabled}
                    onChange={(e) => setEnhanceSpriteEnabled(e.target.checked)}
                    className="accent-[#E5C158] rounded"
                  />
                  <span>Авто-контраст и чёткость камней/металла (Canvas)</span>
                </label>

                {/* Base sprite angle (base_angle_deg) slider + numeric input */}
                <div className="rounded-xl bg-[#181820] border border-[#2D2C36] p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[10.5px] font-semibold text-neutral-300">
                      Поворот спрайта (base_angle_deg)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={-180}
                        max={180}
                        step={1}
                        value={baseAngleDeg}
                        onChange={(e) => {
                          const n = parseInt(e.target.value, 10);
                          if (Number.isFinite(n)) {
                            setBaseAngleDeg(Math.max(-180, Math.min(180, n)));
                          } else if (e.target.value === '' || e.target.value === '-') {
                            setBaseAngleDeg(0);
                          }
                        }}
                        className="w-16 h-6 px-1.5 rounded-md bg-[#101015] border border-[#2D2C36] text-[11px] font-mono text-[#E5C158] text-right tabular-nums"
                      />
                      <span className="text-[10px] text-neutral-400">°</span>
                      {baseAngleDeg !== 0 && (
                        <button
                          type="button"
                          onClick={() => setBaseAngleDeg(0)}
                          className="px-1.5 h-6 rounded-md bg-[#252430] text-[10px] text-neutral-300 hover:text-[#E5C158]"
                        >
                          0°
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={baseAngleDeg}
                    onChange={(e) => setBaseAngleDeg(Number(e.target.value))}
                    className="w-full accent-[#E5C158] h-1.5"
                  />
                </div>

                {/* Scale & Fit Offset X / Y */}
                <div className="rounded-xl bg-[#181820] border border-[#2D2C36] p-2.5 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="space-y-1">
                      <div className="flex justify-between text-[10px] text-neutral-400">
                        <span>Масштаб</span>
                        <span className="font-mono text-[#E5C158] tabular-nums">
                          {defaultScale.toFixed(2)}×
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.5}
                        max={1.8}
                        step={0.02}
                        value={defaultScale}
                        onChange={(e) => setDefaultScale(parseFloat(e.target.value))}
                        className="w-full accent-[#E5C158] h-1.5"
                      />
                    </label>
                    <label className="space-y-1">
                      <div className="flex justify-between text-[10px] text-neutral-400">
                        <span>Сдвиг X</span>
                        <span className="font-mono text-[#E5C158] tabular-nums">
                          {fitOffsetX > 0 ? `+${fitOffsetX.toFixed(0)}` : fitOffsetX.toFixed(0)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-25}
                        max={25}
                        step={1}
                        value={fitOffsetX}
                        onChange={(e) => setFitOffsetX(Number(e.target.value))}
                        className="w-full accent-[#E5C158] h-1.5"
                      />
                    </label>
                    <label className="space-y-1">
                      <div className="flex justify-between text-[10px] text-neutral-400">
                        <span>Сдвиг Y</span>
                        <span className="font-mono text-[#E5C158] tabular-nums">
                          {fitOffsetY > 0 ? `+${fitOffsetY.toFixed(0)}` : fitOffsetY.toFixed(0)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-25}
                        max={25}
                        step={1}
                        value={fitOffsetY}
                        onChange={(e) => setFitOffsetY(Number(e.target.value))}
                        className="w-full accent-[#E5C158] h-1.5"
                      />
                    </label>
                  </div>
                </div>

                {/* Perspective Tilt X / Y correction (baked into PNG on save) */}
                <div className="rounded-xl bg-[#181820] border border-[#2D2C36] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-semibold text-neutral-300">
                      Правка перспективы X / Y (запекается в PNG)
                    </span>
                    {(tiltXDeg !== 0 || tiltYDeg !== 0) && (
                      <button
                        type="button"
                        onClick={() => {
                          setTiltXDeg(0);
                          setTiltYDeg(0);
                        }}
                        className="px-2 h-6 rounded-md bg-[#252430] text-[10px] text-neutral-300 hover:text-[#E5C158]"
                      >
                        Сброс
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="space-y-1">
                      <div className="flex justify-between text-[10px] text-neutral-400">
                        <span>Наклон X (влево/вправо)</span>
                        <span className="font-mono text-[#E5C158] tabular-nums">
                          {tiltXDeg > 0 ? `+${tiltXDeg}°` : `${tiltXDeg}°`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-25}
                        max={25}
                        step={1}
                        value={tiltXDeg}
                        onChange={(e) => setTiltXDeg(Number(e.target.value))}
                        className="w-full accent-[#E5C158] h-1.5"
                      />
                    </label>
                    <label className="space-y-1">
                      <div className="flex justify-between text-[10px] text-neutral-400">
                        <span>Наклон Y (вверх/вниз)</span>
                        <span className="font-mono text-[#E5C158] tabular-nums">
                          {tiltYDeg > 0 ? `+${tiltYDeg}°` : `${tiltYDeg}°`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={-25}
                        max={25}
                        step={1}
                        value={tiltYDeg}
                        onChange={(e) => setTiltYDeg(Number(e.target.value))}
                        className="w-full accent-[#E5C158] h-1.5"
                      />
                    </label>
                  </div>
                </div>

                {/* Touch-friendly anchor_x / anchor_y sliders + numeric inputs */}
                <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                  <div className="rounded-xl bg-[#181820] border border-[#2D2C36] p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-[10px] text-neutral-400">
                        anchor_x
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.01}
                        value={anchorX}
                        onChange={(e) => {
                          const n = parseFloat(e.target.value);
                          if (Number.isFinite(n)) {
                            setAnchorX(Math.max(0, Math.min(1, n)));
                          }
                        }}
                        className="w-16 h-6 px-1.5 rounded-md bg-[#101015] border border-[#2D2C36] text-[11px] font-mono text-[#E5C158] text-right tabular-nums"
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={anchorX}
                      onChange={(e) =>
                        setAnchorX(Number(parseFloat(e.target.value).toFixed(3)))
                      }
                      className="w-full accent-[#E5C158] h-1.5"
                    />
                  </div>
                  <div className="rounded-xl bg-[#181820] border border-[#2D2C36] p-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-[10px] text-neutral-400">
                        anchor_y
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1}
                        step={0.01}
                        value={anchorY}
                        onChange={(e) => {
                          const n = parseFloat(e.target.value);
                          if (Number.isFinite(n)) {
                            setAnchorY(Math.max(0, Math.min(1, n)));
                          }
                        }}
                        className="w-16 h-6 px-1.5 rounded-md bg-[#101015] border border-[#2D2C36] text-[11px] font-mono text-[#E5C158] text-right tabular-nums"
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={anchorY}
                      onChange={(e) =>
                        setAnchorY(Number(parseFloat(e.target.value).toFixed(3)))
                      }
                      className="w-full accent-[#E5C158] h-1.5"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Saved Sprite Prompts & Calibration Presets Vault (RU/UA, offline localStorage + built-in) */}
            <SpritePromptVaultPanel
              category={category}
              currentCalibration={{
                anchorX,
                anchorY,
                baseAngleDeg,
                tiltXDeg,
                tiltYDeg,
                defaultScale,
                fitOffsetX,
                fitOffsetY,
              }}
              onApplyCalibration={handleApplyPromptCalibration}
              onApplyPromptText={(text) => {
                setAiSpritePromptOverride(text);
                setAiSpritePromptOpen(true);
              }}
            />
              </>
            )}
          </div>

          {/* Variants & Individual Stock Qty */}
          <div className="rounded-2xl bg-[#111116] border border-[#272631] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#F5F2EC]">
                Размеры и остатки (product_variants)
              </p>
              <button
                type="button"
                onClick={() =>
                  setVariants((prev) => [
                    ...prev,
                    {
                      id: `v_${Date.now()}_${prev.length}`,
                      variant_size: '',
                      stock_qty: defaultStockQty.trim() || '1',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-[#22212B] border border-[#353442] text-[11px] font-medium text-[#E5C158] hover:border-[#E5C158]"
              >
                <Plus className="w-3 h-3" />
                <span>Размер</span>
              </button>
            </div>

            <div className="space-y-2">
              {variants.map((row, idx) => (
                <div key={row.id} className="space-y-1">
                  <div className="grid grid-cols-12 gap-2 items-center">
                    <div className="col-span-7">
                      <input
                        type="text"
                        value={row.variant_size}
                        onChange={(e) =>
                          setVariants((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, variant_size: e.target.value }
                                : item
                            )
                          )
                        }
                        placeholder="Напр. 50 см / 17.5 / Универсальный"
                        className="w-full min-h-[36px] px-3 rounded-xl bg-[#181820] border border-[#2D2C36] text-xs text-neutral-100 focus:outline-none focus:border-[#E5C158]"
                      />
                    </div>
                    <div className="col-span-3">
                      <input
                        type="number"
                        min={0}
                        value={row.stock_qty}
                        onChange={(e) =>
                          setVariants((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, stock_qty: e.target.value }
                                : item
                            )
                          )
                        }
                        aria-label="Остаток"
                        placeholder="шт."
                        className="w-full min-h-[36px] px-2.5 rounded-xl bg-[#181820] border border-[#2D2C36] text-xs text-neutral-100 text-center tabular-nums focus:outline-none focus:border-[#E5C158]"
                      />
                    </div>
                    <div className="col-span-2 flex justify-end">
                      <button
                        type="button"
                        disabled={variants.length <= 1}
                        onClick={() =>
                          setVariants((prev) => prev.filter((_, i) => i !== idx))
                        }
                        aria-label="Удалить размер"
                        className="w-8 h-8 rounded-lg bg-[#1E1C24] border border-[#2E2D38] text-neutral-400 hover:text-rose-400 hover:border-rose-500/40 disabled:opacity-30 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] font-mono text-neutral-500 pl-1">
                    SKU варианта: {buildVariantSku(ourSku, row.variant_size)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {saveError && (
            <div className="rounded-xl bg-rose-950/60 border border-rose-500/40 px-3.5 py-3 text-xs text-rose-200 break-words space-y-2.5">
              <p>{saveError}</p>
              {/permission denied|row-level security|42501/i.test(saveError) && (
                <div className="pt-2 border-t border-rose-500/25 space-y-2">
                  <p className="text-[11px] text-rose-100/90">
                    Это ограничение прав внутри вашей базы Supabase (роль <code className="font-mono text-[#E5C158]">anon</code>). Откройте <strong>Supabase → SQL Editor</strong>, вставьте и выполните этот SQL один раз:
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard
                        ?.writeText(SUPABASE_FIX_PERMISSIONS_SQL)
                        .then(() => {
                          setSqlCopied(true);
                          window.setTimeout(() => setSqlCopied(false), 2500);
                        });
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg bg-[#2B2212] border border-[#E5C158]/60 text-[11px] font-semibold text-[#F6DE8D] hover:bg-[#3A2E17] transition-colors"
                  >
                    {sqlCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>SQL скопирован! Вставьте в Supabase SQL Editor</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#E5C158]" />
                        <span>Скопировать SQL для прав products / product_variants</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          {savedSuccessInfo && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-2xl bg-emerald-950/55 border border-emerald-500/55 p-4 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-semibold text-emerald-200">
                      Товар {savedSuccessInfo.ourSku} успешно добавлен в каталог!
                    </p>
                    <p className="text-xs text-emerald-300/85 mt-0.5">
                      «{savedSuccessInfo.nameRu}» · размеров:{' '}
                      {savedSuccessInfo.variantsCount}. Фото и AR-спрайт загружены
                      в {SUPABASE_MEDIA_BUCKET}.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleResetForNextProduct}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#E5C158] hover:bg-[#F0CF6E] text-[#14120E] text-xs font-bold shrink-0 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Добавить следующий товар</span>
                </button>
              </div>

              {missingAngleColumnHint && (
                <div className="pt-2.5 border-t border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-amber-200/95">
                  <span>
                    В таблице <code className="font-mono text-[#E5C158]">products</code> ещё нет колонки{' '}
                    <code className="font-mono text-[#E5C158]">base_angle_deg</code>. Выполните SQL в Supabase один раз, чтобы сохранять базовый угол:
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard
                        ?.writeText(SUPABASE_ADD_BASE_ANGLE_SQL)
                        .then(() => {
                          setAngleSqlCopied(true);
                          window.setTimeout(() => setAngleSqlCopied(false), 2500);
                        });
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-lg bg-[#2B2212] border border-[#E5C158]/60 text-[11px] font-semibold text-[#F6DE8D] shrink-0"
                  >
                    {angleSqlCopied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>SQL скопирован</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#E5C158]" />
                        <span>Скопировать SQL</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Save CTA */}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <button
              type="button"
              disabled={
                isSaving ||
                spriteProcessing ||
                Boolean(duplicateSkuMatch) ||
                !skuValidation.valid
              }
              onClick={() => void handleSaveToCatalog()}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#E5C158] hover:bg-[#F0CF6E] disabled:opacity-50 text-[#14120E] text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Загружаем фото и сохраняем в Supabase...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>Сохранить в каталог</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleResetForNextProduct}
              className="min-h-[48px] px-4 rounded-xl bg-[#1F1F27] border border-[#343340] hover:border-[#E5C158]/60 text-xs font-semibold text-neutral-200 inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>Следующий товар</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
