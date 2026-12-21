import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  FolderPlus,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Ruler,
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
import {
  createProductSubgroup,
  fetchAllProductSubgroups,
  formatVariantSizeFromLength,
  generateProductDescriptionDraft,
  getSubgroupLabel,
  isLengthAdjustableCategory,
  LengthMode,
  parseVariantAdjustableLength,
  ProductSubgroupItem,
} from '../lib/productSubgroups';
import {
  BUILTIN_PRODUCT_TEMPLATES,
  CLASP_PRESETS_BY_CATEGORY,
  COATING_OPTIONS,
  getTemplateSubtitle,
  getTemplateTitle,
  LastCreatedProductSnapshot,
  loadCustomProductTemplates,
  loadLastCreatedProduct,
  QuickProductTemplate,
  saveCustomProductTemplates,
  saveLastCreatedProduct,
} from '../lib/productTemplates';
import { SUPABASE_MEDIA_BUCKET, supabase } from '../lib/supabase';
import {
  saveCloudGalleryManifest,
  saveLocalProductGallery,
} from '../lib/productGalleryStore';
import { MAX_DISPLAY_PHOTOS } from '../lib/supabaseCatalogMapper';
import {
  CatalogCategoryRecord,
  DEFAULT_CATALOG_CATEGORIES,
  DEFAULT_STONE_COLORS,
  NO_STONE_COLOR_SLUG,
  StoneColorRecord,
  TAXONOMY_UPDATED_EVENT,
  fetchCatalogTaxonomy,
  getCategoryLabel,
  getStoneColorLabel,
  inferStoneColorSlugsFromText,
  saveLocalProductStoneColors,
} from '../services/catalogTaxonomy';
import { AppLanguage } from '../types/jewelry';
import {
  buildVariantSku,
  generateShortSequentialSku,
  getShortSkuPrefix,
  normalizeSkuCode,
  normalizeSkuSearchKey,
  sanitizeVariantSize,
  validateStructuredSku,
} from '../utils/sku';
import {
  getDefaultSpriteCalibration,
  saveProductCalibrationLocal,
} from '../utils/spriteCalibration';
import {
  autoNormalizeChainSprite,
  autoNormalizeRingSprite,
  base64ImageToFile,
  enhanceJewelrySprite,
  extractSingleEarring,
  fileToGeminiBase64,
  prepareCleanBraceletUploadSprite,
  removeBackgroundFast,
  SpriteMetalTone,
  trimTransparentPng,
} from '../utils/spriteProcessing';
import {
  AdminProductPhotoManager,
  StablePhotoEntry,
} from './AdminProductPhotoManager';

interface AdminQuickProductCreatorProps {
  lang: AppLanguage;
  onProductCreated?: (productId: string, sku: string) => void;
}

interface EditableVariantRow {
  localId: string;
  variant_size: string;
  length_mode: LengthMode;
  base_length_cm: string;
  extender_cm: string;
  stock_qty: string;
  purchase_price: string;
  markup_percent: string;
  retail_price: string;
}

type PreviewBackdrop = 'dark' | 'checker' | 'model';

const CATEGORY_OPTIONS: Array<{ value: string; labelUa: string; labelRu: string }> = [
  { value: 'earrings', labelUa: 'Сережки / підвіски (earrings)', labelRu: 'Серьги / подвески (earrings)' },
  { value: 'chain', labelUa: 'Ланцюжок (chain)', labelRu: 'Цепочка (chain)' },
  { value: 'bracelet', labelUa: 'Браслет (bracelet)', labelRu: 'Браслет (bracelet)' },
  { value: 'ring', labelUa: 'Каблучка (ring)', labelRu: 'Кольцо (ring)' },
  { value: 'pendant', labelUa: 'Кулон / підвіска (pendant)', labelRu: 'Кулон / подвеска (pendant)' },
  { value: 'cross', labelUa: 'Хрестик (cross)', labelRu: 'Крестик (cross)' },
  { value: 'brooch', labelUa: 'Брошка (brooch)', labelRu: 'Брошь (brooch)' },
  { value: 'set', labelUa: 'Комплект (set)', labelRu: 'Комплект (set)' },
  { value: 'cuff', labelUa: 'Кафф (cuff)', labelRu: 'Кафф (cuff)' },
  { value: 'anklet', labelUa: 'Браслет на ногу (anklet)', labelRu: 'Браслет на ногу (anklet)' },
];

const QUICK_SIZE_PRESETS: Record<string, string[]> = {
  chain: ['40 см', '45 см', '50 см', '55 см', '60 см'],
  earrings: ['Універсальний'],
  pendant: ['Універсальний'],
  cross: ['Універсальний'],
  brooch: ['Універсальний'],
  cuff: ['Універсальний'],
  set: ['Універсальний'],
  ring: ['16', '16.5', '17', '17.5', '18', '18.5', '19', '19.5', '20'],
  bracelet: ['16 см', '17 см', '18 см', '19 см', '20 см', '21 см'],
  anklet: ['22 см', '24 см', '25 см'],
};

let rowIdCounter = 0;
function createRowId(): string {
  rowIdCounter += 1;
  return `var_${Date.now()}_${rowIdCounter}`;
}

function yieldToBrowserFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && window.requestAnimationFrame) {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function parseOptionalNumber(val: string): number | null {
  const cleaned = val.trim().replace(',', '.');
  if (!cleaned) return null;
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? num : null;
}

function parseNumberOr(val: string, fallback: number): number {
  const n = parseOptionalNumber(val);
  return n !== null ? n : fallback;
}

function calcRetailPrice(purchaseStr: string, markupStr: string): string {
  const purchase = parseOptionalNumber(purchaseStr);
  const markup = parseOptionalNumber(markupStr);
  if (purchase === null || purchase <= 0) return '';
  const pct = markup !== null ? markup : 150;
  return String(Math.round(purchase * (1 + pct / 100)));
}

function inferMetalToneFromCoating(coatingVal: string): SpriteMetalTone {
  const c = (coatingVal || '').toLowerCase();
  if (/ро\s*585|розов|rose|медн/i.test(c)) return 'rose_gold';
  if (/родий|родій|серебр|сталь|бел/i.test(c)) return 'silver';
  if (/биколор|комбин|mixed/i.test(c)) return 'mixed';
  return 'yellow_gold';
}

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

function formatSupabaseWriteError(stage: string, err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { code?: unknown; message?: unknown; details?: unknown; hint?: unknown };
    const parts = [
      e.code ? `[${String(e.code)}]` : null,
      typeof e.message === 'string' && e.message.trim() ? e.message.trim() : null,
      typeof e.details === 'string' && e.details.trim() ? e.details.trim() : null,
      typeof e.hint === 'string' && e.hint.trim() ? `(${e.hint.trim()})` : null,
    ].filter(Boolean);
    if (parts.length > 0) return `${stage}: ${parts.join(' ')}`;
  }
  return `${stage}: ${err instanceof Error ? err.message : String(err)}`;
}

function makeVariantRowFromSize(
  rawSize: string,
  stockQty: string,
  retailPrice: string,
  purchasePrice = '',
  markupPercent = ''
): EditableVariantRow {
  const parsed = parseVariantAdjustableLength(rawSize);
  return {
    localId: createRowId(),
    variant_size: rawSize,
    length_mode: parsed.mode,
    base_length_cm: parsed.baseCm !== null ? String(parsed.baseCm) : '',
    extender_cm: parsed.extenderCm !== null ? String(parsed.extenderCm) : '',
    stock_qty: stockQty,
    purchase_price: purchasePrice,
    markup_percent: markupPercent,
    retail_price: retailPrice,
  };
}

export const AdminQuickProductCreator: React.FC<
  AdminQuickProductCreatorProps
> = ({ lang, onProductCreated }) => {
  const isUa = lang === 'UA';

  // Existing SKUs in DB for auto-incrementing short SKU (SP001, CP012, ...)
  const [existingSkus, setExistingSkus] = useState<string[]>([]);
  const [skusLoaded, setSkusLoaded] = useState(false);
  const [skuManualOverride, setSkuManualOverride] = useState(false);

  // Subgroups hierarchy (Category -> Subgroup)
  const [allSubgroups, setAllSubgroups] = useState<ProductSubgroupItem[]>([]);
  const [subgroupSlug, setSubgroupSlug] = useState<string>('');
  const [showNewSubgroupBox, setShowNewSubgroupBox] = useState(false);
  const [newSubgroupUa, setNewSubgroupUa] = useState('');
  const [newSubgroupRu, setNewSubgroupRu] = useState('');
  const [savingSubgroup, setSavingSubgroup] = useState(false);

  // Templates state
  const [customTemplates, setCustomTemplates] = useState<QuickProductTemplate[]>(
    () => loadCustomProductTemplates()
  );
  const [lastCreated, setLastCreated] = useState<LastCreatedProductSnapshot | null>(
    () => loadLastCreatedProduct()
  );
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(
    BUILTIN_PRODUCT_TEMPLATES[0].id
  );
  const [showSaveTemplateBox, setShowSaveTemplateBox] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [templateNotice, setTemplateNotice] = useState<string | null>(null);

  // Product fields (prefilled from initial built-in chain template)
  const initialTpl = BUILTIN_PRODUCT_TEMPLATES[0];
  const [category, setCategory] = useState<string>(initialTpl.category);
  const [ourSku, setOurSku] = useState<string>(() =>
    generateShortSequentialSku({
      category: initialTpl.category,
      coating: initialTpl.coating,
    })
  );
  const [nameUa, setNameUa] = useState<string>(initialTpl.nameUa);
  const [nameRu, setNameRu] = useState<string>(initialTpl.nameRu);
  const [coating, setCoating] = useState<string>(initialTpl.coating);
  const [materialUa, setMaterialUa] = useState<string>(initialTpl.materialUa);
  const [materialRu, setMaterialRu] = useState<string>(initialTpl.materialRu);
  const [insertStoneUa, setInsertStoneUa] = useState<string>(
    initialTpl.insertStoneUa
  );
  const [insertStoneRu, setInsertStoneRu] = useState<string>(
    initialTpl.insertStoneRu
  );
  const [dynamicCategories, setDynamicCategories] = useState<CatalogCategoryRecord[]>(
    DEFAULT_CATALOG_CATEGORIES
  );
  const [availableStoneColors, setAvailableStoneColors] = useState<StoneColorRecord[]>(
    DEFAULT_STONE_COLORS
  );
  const [selectedStoneColors, setSelectedStoneColors] = useState<string[]>(() =>
    inferStoneColorSlugsFromText(initialTpl.insertStoneRu)
  );
  const [claspUa, setClaspUa] = useState<string>('');
  const [claspRu, setClaspRu] = useState<string>('');
  const [descriptionUa, setDescriptionUa] = useState<string>(
    initialTpl.characteristicsUa
  );
  const [descriptionRu, setDescriptionRu] = useState<string>(
    initialTpl.characteristicsRu
  );
  const [widthMm, setWidthMm] = useState<string>(initialTpl.widthMm);
  const [heightMm, setHeightMm] = useState<string>(initialTpl.heightMm);
  const [lengthCm, setLengthCm] = useState<string>('');
  const [weightG, setWeightG] = useState<string>(initialTpl.weightG);

  // Optional cost & accounting section (collapsed by default)
  const [costSectionOpen, setCostSectionOpen] = useState(false);
  const [brandName, setBrandName] = useState<string>('');
  const [modelCode, setModelCode] = useState<string>('');
  const [defaultPurchase, setDefaultPurchase] = useState<string>('');
  const [defaultMarkup, setDefaultMarkup] = useState<string>('150');
  const [defaultRetail, setDefaultRetail] = useState<string>(
    initialTpl.defaultRetailPrice
  );

  // Adjustable length default mode for chains & bracelets
  const [lengthMode, setLengthMode] = useState<LengthMode>('fixed');
  const [defaultExtenderCm, setDefaultExtenderCm] = useState<string>('5');

  // Variants (start with a single empty/default row; extra lengths are added manually via "+ Додати довжину" or quick-add chips)
  const [variants, setVariants] = useState<EditableVariantRow[]>(() => [
    makeVariantRowFromSize(
      isLengthAdjustableCategory(initialTpl.category)
        ? ''
        : initialTpl.variants[0]?.variant_size ?? '',
      '1',
      initialTpl.defaultRetailPrice
    ),
  ]);

  // =========================================================================
  // Photos & STABLE-UUID flags («Вітрина» and «AR-фото / примірка»)
  // NEVER reset or swapped when templates switch or new photos are added!
  // =========================================================================
  const [photos, setPhotos] = useState<StablePhotoEntry[]>([]);
  const [catalogPhotoId, setCatalogPhotoId] = useState<string | null>(null);
  const [arPhotoId, setArPhotoId] = useState<string | null>(null);

  // Async AR sprite processing state (completely non-blocking)
  const [arProcessedForPhotoId, setArProcessedForPhotoId] = useState<
    string | null
  >(null);
  const [arSpriteBlob, setArSpriteBlob] = useState<Blob | null>(null);
  const [arSpritePreviewUrl, setArSpritePreviewUrl] = useState<string | null>(
    null
  );
  const [arProcessing, setArProcessing] = useState(false);
  const [arProcessingLabel, setArProcessingLabel] = useState<string>('');
  const [arProcessingError, setArProcessingError] = useState<string | null>(
    null
  );
  const [extractSingleEarringMode, setExtractSingleEarringMode] =
    useState(true);
  const [previewBackdrop, setPreviewBackdrop] =
    useState<PreviewBackdrop>('dark');

  const arProcessSeqRef = useRef(0);
  const photosRef = useRef<StablePhotoEntry[]>([]);
  const arPreviewUrlRef = useRef<string | null>(null);

  // Save state
  const [saving, setSaving] = useState(false);
  const [saveStepLabel, setSaveStepLabel] = useState('');
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [saveToast, setSaveToast] = useState<{
    type: 'success' | 'error';
    title: string;
    details?: string;
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showSaveToast = useCallback(
    (type: 'success' | 'error', title: string, details?: string) => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      setSaveToast({ type, title, details });
      toastTimerRef.current = setTimeout(
        () => setSaveToast(null),
        type === 'error' ? 10000 : 5000
      );
    },
    []
  );

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  useEffect(() => {
    arPreviewUrlRef.current = arSpritePreviewUrl;
  }, [arSpritePreviewUrl]);

  // Cleanup blob URLs on unmount only
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      for (const p of photosRef.current) {
        if (p.source === 'local' && p.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(p.previewUrl);
        }
      }
      if (arPreviewUrlRef.current) {
        URL.revokeObjectURL(arPreviewUrlRef.current);
      }
    };
  }, []);

  // Load existing SKUs & dynamic taxonomy (categories, subgroups, stone colors)
  useEffect(() => {
    let cancelled = false;
    const syncTaxonomy = async () => {
      try {
        const snap = await fetchCatalogTaxonomy();
        if (cancelled) return;
        setDynamicCategories(snap.categories);
        setAllSubgroups(snap.subgroups);
        setAvailableStoneColors(snap.stoneColors);
      } catch {
        // non-fatal
      }
    };
    void (async () => {
      try {
        const [{ data: skuRows }, snap] = await Promise.all([
          supabase.from('products').select('our_sku'),
          fetchCatalogTaxonomy(),
        ]);
        if (cancelled) return;
        setDynamicCategories(snap.categories);
        setAllSubgroups(snap.subgroups);
        setAvailableStoneColors(snap.stoneColors);
        if (Array.isArray(skuRows)) {
          const list = skuRows
            .map((r: { our_sku?: unknown }) => String(r.our_sku || '').trim())
            .filter(Boolean);
          setExistingSkus(list);
          setSkusLoaded(true);
        }
      } catch {
        // non-fatal
      }
    })();
    const onUpdated = () => {
      void syncTaxonomy();
    };
    window.addEventListener(TAXONOMY_UPDATED_EVENT, onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(TAXONOMY_UPDATED_EVENT, onUpdated);
    };
  }, []);

  const toggleStoneColorSelection = useCallback((slug: string) => {
    setSelectedStoneColors((prev) => {
      if (slug === NO_STONE_COLOR_SLUG) {
        return [NO_STONE_COLOR_SLUG];
      }
      const withoutNoStone = prev.filter((s) => s !== NO_STONE_COLOR_SLUG);
      const exists = withoutNoStone.includes(slug);
      const next = exists
        ? withoutNoStone.filter((s) => s !== slug)
        : [...withoutNoStone, slug];
      return next.length > 0 ? next : [NO_STONE_COLOR_SLUG];
    });
  }, []);

  // Auto-generate next sequential short SKU whenever category/coating or DB SKUs update (unless user typed manually)
  useEffect(() => {
    if (skuManualOverride) return;
    const next = generateShortSequentialSku({
      category,
      coating,
      existingSkus,
    });
    setOurSku(next);
  }, [category, coating, existingSkus, skusLoaded, skuManualOverride]);

  const regenerateShortSku = useCallback(
    (opts?: { cat?: string; coat?: string; extraTaken?: string[] }) => {
      setSkuManualOverride(false);
      const taken = [...existingSkus, ...(opts?.extraTaken ?? [])];
      const next = generateShortSequentialSku({
        category: opts?.cat ?? category,
        coating: opts?.coat ?? coating,
        existingSkus: taken,
      });
      setOurSku(next);
    },
    [category, coating, existingSkus]
  );

  // Live SKU validation & duplicate detection
  const skuValidation = useMemo(() => validateStructuredSku(ourSku), [ourSku]);
  const isDuplicateSku = useMemo(() => {
    const key = normalizeSkuSearchKey(ourSku);
    if (!key) return false;
    return existingSkus.some((s) => normalizeSkuSearchKey(s) === key);
  }, [existingSkus, ourSku]);

  const activeSkuPrefix = useMemo(
    () => getShortSkuPrefix(category, coating),
    [category, coating]
  );

  // Subgroups for the currently selected category
  const categorySubgroups = useMemo(
    () =>
      allSubgroups.filter(
        (s) => s.category.toLowerCase() === category.toLowerCase()
      ),
    [allSubgroups, category]
  );

  const selectedSubgroup = useMemo(
    () => categorySubgroups.find((s) => s.slug === subgroupSlug) ?? null,
    [categorySubgroups, subgroupSlug]
  );

  const handleAddSubgroup = async () => {
    const cleanUa = newSubgroupUa.trim();
    const cleanRu = newSubgroupRu.trim();
    if (!cleanUa && !cleanRu) return;

    setSavingSubgroup(true);
    try {
      const res = await createProductSubgroup({
        category,
        nameUa: cleanUa || localizeJewelryText(cleanRu, 'UA') || cleanRu,
        nameRu: cleanRu || localizeJewelryText(cleanUa, 'RU') || cleanUa,
      });
      setAllSubgroups((prev) => {
        const filtered = prev.filter(
          (s) => !(s.category === res.item.category && s.slug === res.item.slug)
        );
        return [...filtered, res.item];
      });
      setSubgroupSlug(res.item.slug);
      setNewSubgroupUa('');
      setNewSubgroupRu('');
      setShowNewSubgroupBox(false);
      setTemplateNotice(
        res.savedToSupabase
          ? isUa
            ? `Підгрупу «${res.item.nameUa}» збережено в Supabase.`
            : `Подгруппа «${res.item.nameRu}» сохранена в Supabase.`
          : isUa
            ? `Підгрупу «${res.item.nameUa}» додано локально (виконайте SQL-міграцію для синхронізації таблиці product_subgroups).`
            : `Подгруппа «${res.item.nameRu}» добавлена локально (выполните SQL-миграцию для синхронизации таблицы product_subgroups).`
      );
    } finally {
      setSavingSubgroup(false);
    }
  };

  // =========================================================================
  // Photo callbacks
  // =========================================================================
  const handlePhotoRemoved = useCallback(
    (removedId: string) => {
      if (arProcessedForPhotoId === removedId) {
        arProcessSeqRef.current += 1;
        setArProcessing(false);
        setArProcessedForPhotoId(null);
        setArSpriteBlob(null);
        setArSpritePreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
      }
    },
    [arProcessedForPhotoId]
  );

  const handlePhotoReplaced = useCallback(
    (replacedId: string) => {
      if (arProcessedForPhotoId === replacedId) {
        arProcessSeqRef.current += 1;
        setArProcessing(false);
        setArProcessedForPhotoId(null);
        setArSpriteBlob(null);
        setArSpritePreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
      }
    },
    [arProcessedForPhotoId]
  );

  const handleClearAllPhotos = useCallback(() => {
    arProcessSeqRef.current += 1;
    setArProcessing(false);
    setPhotos((prev) => {
      for (const p of prev) {
        if (p.source === 'local' && p.previewUrl.startsWith('blob:')) {
          URL.revokeObjectURL(p.previewUrl);
        }
      }
      return [];
    });
    setCatalogPhotoId(null);
    setArPhotoId(null);
    setArProcessedForPhotoId(null);
    setArSpriteBlob(null);
    setArSpritePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setArProcessingError(null);
  }, []);

  const selectedArPhoto = useMemo(
    () => photos.find((p) => p.id === arPhotoId) ?? null,
    [photos, arPhotoId]
  );

  const selectedCatalogPhoto = useMemo(
    () => photos.find((p) => p.id === catalogPhotoId) ?? null,
    [photos, catalogPhotoId]
  );

  // =========================================================================
  // Async non-blocking AR photo processing
  // =========================================================================
  const processArPhotoLocally = useCallback(
    async (photo: StablePhotoEntry) => {
      const sourceFile = photo.optimizedFile ?? photo.file;
      if (!sourceFile) return;

      const seq = ++arProcessSeqRef.current;
      setArProcessing(true);
      setArProcessingError(null);
      setArProcessingLabel(
        isUa ? 'Видаляємо фон (асинхронно)...' : 'Удаляем фон (асинхронно)...'
      );

      try {
        await yieldToBrowserFrame();
        let blob: Blob = await removeBackgroundFast(sourceFile);
        if (arProcessSeqRef.current !== seq) return;

        setArProcessingLabel(
          isUa ? 'Обрізаємо краї та нормалізуємо...' : 'Обрезаем края и нормализуем...'
        );
        await yieldToBrowserFrame();
        blob = await trimTransparentPng(blob);
        if (arProcessSeqRef.current !== seq) return;

        if (category === 'earrings' && extractSingleEarringMode) {
          const singleRes = await extractSingleEarring(blob);
          if (arProcessSeqRef.current !== seq) return;
          if (singleRes?.blob) blob = singleRes.blob;
        } else if (category === 'chain') {
          const norm = await autoNormalizeChainSprite(blob);
          if (arProcessSeqRef.current !== seq) return;
          blob = norm.blob;
        } else if (
          category === 'bracelet' ||
          category === 'anklet' ||
          category === 'cuff'
        ) {
          const clean = await prepareCleanBraceletUploadSprite(blob, {
            savedBaseAngleDeg: 0,
          });
          if (arProcessSeqRef.current !== seq) return;
          blob = clean.blob;
        } else if (category === 'ring') {
          const norm = await autoNormalizeRingSprite(blob);
          if (arProcessSeqRef.current !== seq) return;
          blob = norm.blob;
        }

        // Preserve exact original gemstone & metal pixels for bracelets (no generative or color-mutating filter)
        if (
          category !== 'bracelet' &&
          category !== 'anklet' &&
          category !== 'cuff'
        ) {
          setArProcessingLabel(
            isUa ? 'Покращуємо блиск та деталі...' : 'Улучшаем блеск и детали...'
          );
          await yieldToBrowserFrame();
          blob = await enhanceJewelrySprite(blob, {
            metalTone: inferMetalToneFromCoating(coating),
            hasStones: !/без\s*(кам|встав)/i.test(
              `${insertStoneUa} ${insertStoneRu}`
            ),
          });
          if (arProcessSeqRef.current !== seq) return;
        }

        const nextPreview = URL.createObjectURL(blob);
        setArSpriteBlob(blob);
        setArProcessedForPhotoId(photo.id);
        setArSpritePreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextPreview;
        });
      } catch (err: unknown) {
        if (arProcessSeqRef.current !== seq) return;
        console.error('[AdminQuickProductCreator] AR local processing failed:', err);
        setArProcessingError(
          isUa
            ? `Не вдалося автоматично вирізати фон: ${err instanceof Error ? err.message : String(err)}`
            : `Не удалось автоматически вырезать фон: ${err instanceof Error ? err.message : String(err)}`
        );
      } finally {
        if (arProcessSeqRef.current === seq) {
          setArProcessing(false);
          setArProcessingLabel('');
        }
      }
    },
    [
      category,
      coating,
      extractSingleEarringMode,
      insertStoneRu,
      insertStoneUa,
      isUa,
    ]
  );

  const processArPhotoWithAi = useCallback(
    async (photo: StablePhotoEntry) => {
      // Fidelity policy: never use generative AI redraw for bracelets — preserve exact original pixels
      if (
        category === 'bracelet' ||
        category === 'anklet' ||
        category === 'cuff'
      ) {
        await processArPhotoLocally(photo);
        return;
      }

      const sourceFile = photo.optimizedFile ?? photo.file;
      if (!sourceFile) return;

      const seq = ++arProcessSeqRef.current;
      setArProcessing(true);
      setArProcessingError(null);
      setArProcessingLabel(
        isUa
          ? 'AI-вирізка фото для примірки...'
          : 'AI-вырезка фото для примерки...'
      );

      try {
        await yieldToBrowserFrame();
        const encoded = await fileToGeminiBase64(sourceFile);
        if (arProcessSeqRef.current !== seq) return;

        const authHeaders = await buildStaffAuthHeaders();
        if (arProcessSeqRef.current !== seq) return;

        const resp = await fetch('/api/admin/generate-sprite', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({
            category,
            nameRu: nameRu || nameUa || 'Jewelry item',
            coating,
            insertStone: insertStoneRu || insertStoneUa || '',
            image: {
              mimeType: encoded.mimeType,
              data: encoded.data,
              fileName: photo.fileName,
            },
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as {
          ok?: boolean;
          blockedByFidelityPolicy?: boolean;
          spriteBase64?: string;
          mimeType?: string;
          generatedImage?: {
            data?: string;
            mimeType?: string;
          };
          error?: string;
        };
        if (arProcessSeqRef.current !== seq) return;

        const resolvedBase64 =
          data.generatedImage?.data || data.spriteBase64 || '';
        const resolvedMime =
          data.generatedImage?.mimeType || data.mimeType || 'image/png';

        if (!resp.ok || !data.ok || !resolvedBase64) {
          throw new Error(
            data.error ||
              (isUa
                ? 'Сервер не повернув оброблене AR-фото'
                : 'Сервер не вернул обработанное AR-фото')
          );
        }

        const aiFile = base64ImageToFile(
          resolvedBase64,
          resolvedMime,
          'ar_sprite.png'
        );
        let blob: Blob = await trimTransparentPng(aiFile);
        if (arProcessSeqRef.current !== seq) return;

        if (category === 'chain') {
          blob = (await autoNormalizeChainSprite(blob)).blob;
        } else if (category === 'ring') {
          blob = (await autoNormalizeRingSprite(blob)).blob;
        }
        if (arProcessSeqRef.current !== seq) return;

        const nextPreview = URL.createObjectURL(blob);
        setArSpriteBlob(blob);
        setArProcessedForPhotoId(photo.id);
        setArSpritePreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return nextPreview;
        });
      } catch (err: unknown) {
        if (arProcessSeqRef.current !== seq) return;
        console.error('[AdminQuickProductCreator] AI AR sprite failed:', err);
        setArProcessingError(
          err instanceof Error
            ? err.message
            : isUa
              ? 'Помилка AI-обробки фото'
              : 'Ошибка AI-обработки фото'
        );
      } finally {
        if (arProcessSeqRef.current === seq) {
          setArProcessing(false);
          setArProcessingLabel('');
        }
      }
    },
    [
      category,
      coating,
      insertStoneRu,
      insertStoneUa,
      isUa,
      nameRu,
      nameUa,
      processArPhotoLocally,
    ]
  );

  // =========================================================================
  // Template application (STRICTLY preserves uploaded photos & stable UUIDs!)
  // =========================================================================
  const applyTemplateFields = useCallback(
    (tpl: QuickProductTemplate) => {
      setActiveTemplateId(tpl.id);
      setCategory(tpl.category);
      setSubgroupSlug('');
      setNameUa(tpl.nameUa);
      setNameRu(tpl.nameRu);
      setCoating(tpl.coating);
      setMaterialUa(tpl.materialUa);
      setMaterialRu(tpl.materialRu);
      setInsertStoneUa(tpl.insertStoneUa);
      setInsertStoneRu(tpl.insertStoneRu);
      // Clasp is optional for chains & bracelets; keep earrings default or blank
      if (isLengthAdjustableCategory(tpl.category)) {
        setClaspUa('');
        setClaspRu('');
        setDefaultExtenderCm(tpl.category === 'bracelet' ? '3' : '5');
      } else {
        setClaspUa(tpl.claspUa);
        setClaspRu(tpl.claspRu);
      }
      setDescriptionUa(tpl.characteristicsUa);
      setDescriptionRu(tpl.characteristicsRu);
      setWidthMm(tpl.widthMm);
      setHeightMm(isLengthAdjustableCategory(tpl.category) ? '' : tpl.heightMm);
      setLengthCm('');
      setWeightG(tpl.weightG);
      setDefaultRetail(tpl.defaultRetailPrice);

      const firstTplVar = tpl.variants[0];
      setVariants([
        makeVariantRowFromSize(
          isLengthAdjustableCategory(tpl.category)
            ? ''
            : firstTplVar?.variant_size ?? '',
          firstTplVar?.stock_qty ?? '1',
          firstTplVar?.retail_price ?? tpl.defaultRetailPrice,
          firstTplVar?.purchase_price ?? '',
          firstTplVar?.markup_percent ?? ''
        ),
      ]);

      setSkuManualOverride(false);
      regenerateShortSku({ cat: tpl.category, coat: tpl.coating });

      const title = getTemplateTitle(tpl, lang);
      setTemplateNotice(
        photosRef.current.length > 0
          ? isUa
            ? `Застосовано шаблон «${title}». Завантажені фото та мітки «Вітрина» / «AR-фото» збережено без змін.`
            : `Применён шаблон «${title}». Загруженные фото и метки «Витрина» / «AR-фото» сохранены без изменений.`
          : isUa
            ? `Застосовано шаблон «${title}».`
            : `Применён шаблон «${title}».`
      );
      setBanner(null);
    },
    [isUa, lang, regenerateShortSku]
  );

  const handleRepeatLastProduct = useCallback(() => {
    if (!lastCreated) return;
    setActiveTemplateId('__last_created__');
    setCategory(lastCreated.category);
    setNameUa(lastCreated.nameUa);
    setNameRu(lastCreated.nameRu);
    setCoating(lastCreated.coating);
    setMaterialUa(lastCreated.materialUa);
    setMaterialRu(lastCreated.materialRu);
    setInsertStoneUa(lastCreated.insertStoneUa);
    setInsertStoneRu(lastCreated.insertStoneRu);
    setClaspUa(lastCreated.claspUa);
    setClaspRu(lastCreated.claspRu);
    setDescriptionUa(lastCreated.characteristicsUa);
    setDescriptionRu(lastCreated.characteristicsRu);
    setWidthMm(lastCreated.widthMm);
    setHeightMm(lastCreated.heightMm);
    setWeightG(lastCreated.weightG);
    setBrandName(lastCreated.brandName || '');
    setDefaultPurchase(lastCreated.defaultPurchasePrice || '');
    setDefaultMarkup(lastCreated.defaultMarkupPercent || '150');
    setDefaultRetail(lastCreated.defaultRetailPrice);

    setVariants(
      (lastCreated.variants.length > 0
        ? lastCreated.variants
        : [{ variant_size: 'Універсальний', stock_qty: '1' }]
      ).map((v) =>
        makeVariantRowFromSize(
          v.variant_size,
          v.stock_qty,
          v.retail_price ?? lastCreated.defaultRetailPrice,
          v.purchase_price ?? '',
          v.markup_percent ?? ''
        )
      )
    );

    setSkuManualOverride(false);
    regenerateShortSku({
      cat: lastCreated.category,
      coat: lastCreated.coating,
      extraTaken: [lastCreated.sku],
    });

    setTemplateNotice(
      photosRef.current.length > 0
        ? isUa
          ? `Повторено поля останнього товару (${lastCreated.sku}). Завантажені фото залишились без змін.`
          : `Повторены поля последнего товара (${lastCreated.sku}). Загруженные фото остались без изменений.`
        : isUa
          ? `Повторено поля останнього товару (${lastCreated.sku}) з новим коротким артикулом.`
          : `Повторены поля последнего товара (${lastCreated.sku}) с новым коротким артикулом.`
    );
    setBanner(null);
  }, [isUa, lastCreated, regenerateShortSku]);

  const handleSaveAsCustomTemplate = useCallback(() => {
    const cleanTitle = newTemplateName.trim();
    if (!cleanTitle) return;

    const sizesSummary = variants
      .map((v) => v.variant_size.trim())
      .filter(Boolean)
      .slice(0, 5)
      .join(', ');

    const nextTemplate: QuickProductTemplate = {
      id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      isBuiltIn: false,
      iconKey: 'custom',
      titleUa: cleanTitle,
      titleRu: cleanTitle,
      subtitleUa: `${coating || 'Позолота'} · ${sizesSummary || 'Універсальний'}`,
      subtitleRu: `${coating || 'Позолота'} · ${sizesSummary || 'Универсальный'}`,
      category,
      nameUa: nameUa.trim(),
      nameRu: nameRu.trim(),
      coating: coating.trim(),
      materialUa: materialUa.trim(),
      materialRu: materialRu.trim(),
      insertStoneUa: insertStoneUa.trim(),
      insertStoneRu: insertStoneRu.trim(),
      claspUa: claspUa.trim(),
      claspRu: claspRu.trim(),
      characteristicsUa: descriptionUa.trim(),
      characteristicsRu: descriptionRu.trim(),
      widthMm: widthMm.trim(),
      heightMm: heightMm.trim(),
      weightG: weightG.trim(),
      defaultPurchasePrice: defaultPurchase.trim(),
      defaultMarkupPercent: defaultMarkup.trim(),
      defaultRetailPrice: defaultRetail.trim(),
      brandName: brandName.trim(),
      variants: variants.map((v) => ({
        variant_size: v.variant_size.trim(),
        stock_qty: v.stock_qty.trim() || '1',
        purchase_price: v.purchase_price.trim(),
        markup_percent: v.markup_percent.trim(),
        retail_price: v.retail_price.trim(),
      })),
      createdAt: new Date().toISOString(),
    };

    const updated = [nextTemplate, ...customTemplates];
    setCustomTemplates(updated);
    saveCustomProductTemplates(updated);
    setActiveTemplateId(nextTemplate.id);
    setNewTemplateName('');
    setShowSaveTemplateBox(false);
    setTemplateNotice(
      isUa
        ? `Збережено власний шаблон «${cleanTitle}».`
        : `Сохранён свой шаблон «${cleanTitle}».`
    );
  }, [
    brandName,
    category,
    claspRu,
    claspUa,
    coating,
    customTemplates,
    defaultMarkup,
    defaultPurchase,
    defaultRetail,
    descriptionRu,
    descriptionUa,
    heightMm,
    insertStoneRu,
    insertStoneUa,
    isUa,
    materialRu,
    materialUa,
    nameRu,
    nameUa,
    newTemplateName,
    variants,
    weightG,
    widthMm,
  ]);

  const handleDeleteCustomTemplate = useCallback(
    (tplId: string) => {
      const updated = customTemplates.filter((t) => t.id !== tplId);
      setCustomTemplates(updated);
      saveCustomProductTemplates(updated);
      if (activeTemplateId === tplId) setActiveTemplateId(null);
    },
    [activeTemplateId, customTemplates]
  );

  // =========================================================================
  // Draft Description Generator (UA + RU)
  // =========================================================================
  const handleGenerateDescriptionDraft = () => {
    const isAdjCat = isLengthAdjustableCategory(category);
    let lengthSummaryUa = '';
    let lengthSummaryRu = '';
    if (isAdjCat) {
      const adjVariants = variants.filter(
        (v) => v.length_mode === 'adjustable' && parseOptionalNumber(v.extender_cm)
      );
      if (adjVariants.length > 0) {
        const list = adjVariants
          .map((v) => `${v.base_length_cm}+${v.extender_cm} см`)
          .join(', ');
        lengthSummaryUa = `Регульована довжина з подовжувачем: ${list}.`;
        lengthSummaryRu = `Регулируемая длина с удлинителем: ${list}.`;
      } else if (variants.length > 0) {
        const list = variants
          .map((v) => v.variant_size.trim())
          .filter(Boolean)
          .join(', ');
        if (list) {
          lengthSummaryUa = `Доступні довжини: ${list}.`;
          lengthSummaryRu = `Доступные длины: ${list}.`;
        }
      }
    }

    const draft = generateProductDescriptionDraft({
      category,
      subgroupUa: selectedSubgroup?.nameUa,
      subgroupRu: selectedSubgroup?.nameRu,
      nameUa,
      nameRu,
      coating,
      materialUa,
      materialRu,
      insertStoneUa,
      insertStoneRu,
      claspUa,
      claspRu,
      widthMm,
      heightMm,
      weightG,
      lengthSummaryUa,
      lengthSummaryRu,
    });
    setDescriptionUa(draft.descriptionUa);
    setDescriptionRu(draft.descriptionRu);
  };

  // =========================================================================
  // Adjustable length mode & Variants helpers
  // =========================================================================
  const isAdjustableCat = isLengthAdjustableCategory(category);

  const handleSwitchGlobalLengthMode = (nextMode: LengthMode) => {
    setLengthMode(nextMode);
    const ext = defaultExtenderCm.trim() || (category === 'bracelet' ? '3' : '5');
    setVariants((prev) =>
      prev.map((row) => {
        const base =
          row.base_length_cm.trim() ||
          String(parseVariantAdjustableLength(row.variant_size).baseCm ?? '');
        const nextExt = nextMode === 'adjustable' ? row.extender_cm.trim() || ext : '';
        const nextSize = base
          ? formatVariantSizeFromLength(nextMode, base, nextExt, row.variant_size)
          : row.variant_size;
        return {
          ...row,
          length_mode: nextMode,
          base_length_cm: base,
          extender_cm: nextExt,
          variant_size: nextSize,
        };
      })
    );
  };

  const applyRetailToAllVariants = () => {
    const computed =
      defaultRetail.trim() || calcRetailPrice(defaultPurchase, defaultMarkup);
    setVariants((prev) =>
      prev.map((v) => ({
        ...v,
        purchase_price: defaultPurchase.trim(),
        markup_percent: defaultMarkup.trim(),
        retail_price: computed || v.retail_price,
      }))
    );
  };

  const addVariantRow = (sizeValue = '') => {
    const isSingleEmptyRow = (rows: EditableVariantRow[]) =>
      rows.length === 1 &&
      !rows[0].variant_size.trim() &&
      !rows[0].base_length_cm.trim();

    if (isAdjustableCat && sizeValue) {
      const baseNum = parseVariantAdjustableLength(sizeValue).baseCm;
      const baseStr = baseNum !== null ? String(baseNum) : '';
      const extStr =
        lengthMode === 'adjustable'
          ? defaultExtenderCm.trim() || (category === 'bracelet' ? '3' : '5')
          : '';
      const formatted = baseStr
        ? formatVariantSizeFromLength(lengthMode, baseStr, extStr, sizeValue)
        : sizeValue;
      const nextRow: EditableVariantRow = {
        localId: createRowId(),
        variant_size: formatted,
        length_mode: lengthMode,
        base_length_cm: baseStr,
        extender_cm: extStr,
        stock_qty: '1',
        purchase_price: defaultPurchase.trim(),
        markup_percent: defaultMarkup.trim(),
        retail_price:
          defaultRetail.trim() ||
          calcRetailPrice(defaultPurchase, defaultMarkup),
      };
      setVariants((prev) =>
        isSingleEmptyRow(prev) ? [nextRow] : [...prev, nextRow]
      );
      return;
    }

    const nextRow = makeVariantRowFromSize(
      sizeValue,
      '1',
      defaultRetail.trim() || calcRetailPrice(defaultPurchase, defaultMarkup),
      defaultPurchase.trim(),
      defaultMarkup.trim()
    );
    setVariants((prev) =>
      sizeValue && isSingleEmptyRow(prev) ? [nextRow] : [...prev, nextRow]
    );
  };

  const updateVariantField = (
    localId: string,
    field: keyof Omit<EditableVariantRow, 'localId'>,
    value: string
  ) => {
    setVariants((prev) =>
      prev.map((row) => {
        if (row.localId !== localId) return row;
        const next: EditableVariantRow = { ...row, [field]: value };
        if (
          field === 'base_length_cm' ||
          field === 'extender_cm' ||
          field === 'length_mode'
        ) {
          const modeVal = (field === 'length_mode' ? value : next.length_mode) as LengthMode;
          next.length_mode = modeVal;
          if (next.base_length_cm.trim()) {
            next.variant_size = formatVariantSizeFromLength(
              modeVal,
              next.base_length_cm,
              next.extender_cm,
              next.variant_size
            );
          }
        }
        if (field === 'purchase_price' || field === 'markup_percent') {
          const calc = calcRetailPrice(next.purchase_price, next.markup_percent);
          if (calc) next.retail_price = calc;
        }
        return next;
      })
    );
  };

  const removeVariantRow = (localId: string) => {
    setVariants((prev) =>
      prev.length <= 1 ? prev : prev.filter((r) => r.localId !== localId)
    );
  };

  const quickToggleSize = (sz: string) => {
    const baseNum = parseVariantAdjustableLength(sz).baseCm;
    const candidateSize =
      isAdjustableCat && lengthMode === 'adjustable' && baseNum !== null
        ? formatVariantSizeFromLength(
            'adjustable',
            String(baseNum),
            defaultExtenderCm.trim() || (category === 'bracelet' ? '3' : '5'),
            sz
          )
        : sz;
    const exists = variants.some(
      (v) => v.variant_size.trim().toLowerCase() === candidateSize.toLowerCase()
    );
    if (exists) return;
    addVariantRow(sz);
  };

  // =========================================================================
  // Async Save to Supabase (`jewelry-media` + `products` + `product_variants`)
  // =========================================================================
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const cleanNameUa = nameUa.trim();
    const cleanNameRu = nameRu.trim();
    if (!cleanNameUa && !cleanNameRu) {
      setBanner({
        type: 'error',
        text: isUa
          ? 'Вкажіть назву товару (UA або RU).'
          : 'Укажите название товара (UA или RU).',
      });
      return;
    }

    const effectiveNameRu =
      cleanNameRu || localizeJewelryText(cleanNameUa, 'RU') || cleanNameUa;
    const effectiveNameUa =
      cleanNameUa || localizeJewelryText(cleanNameRu, 'UA') || cleanNameRu;

    const cleanSku =
      normalizeSkuCode(ourSku) ||
      generateShortSequentialSku({
        category,
        coating,
        existingSkus,
      });

    if (!skuValidation.valid) {
      setBanner({
        type: 'error',
        text: skuValidation.error || 'Некорректный артикул (SKU).',
      });
      return;
    }

    const cleanedVariants = variants
      .map((v) => {
        const effectiveBase =
          isAdjustableCat && !v.base_length_cm.trim() && !v.variant_size.trim() && lengthCm.trim()
            ? lengthCm.trim()
            : v.base_length_cm;
        const sizeFinal =
          isAdjustableCat && effectiveBase.trim()
            ? formatVariantSizeFromLength(
                v.length_mode,
                effectiveBase,
                v.extender_cm,
                v.variant_size
              )
            : v.variant_size;
        return {
          ...v,
          base_length_cm: effectiveBase,
          variant_size: sanitizeVariantSize(sizeFinal) || sizeFinal.trim(),
        };
      })
      .filter((v) => v.variant_size.length > 0);

    if (cleanedVariants.length === 0) {
      setBanner({
        type: 'error',
        text: isUa
          ? 'Додайте хоча б один розмір або довжину із залишком.'
          : 'Добавьте хотя бы один размер или длину с остатком.',
      });
      return;
    }

    const cleanSupplierName = brandName.trim() || null;
    const cleanSupplierSku = modelCode.trim() || null;

    setSaving(true);
    setBanner(null);

    try {
      // 0. Check SKU & supplier uniqueness in Supabase before uploading/writing
      setSaveStepLabel(
        isUa
          ? 'Перевіряємо унікальність артикула...'
          : 'Проверяем уникальность артикула...'
      );
      const [{ data: exactSkuMatches, error: skuCheckErr }, { data: remoteSkus }] =
        await Promise.all([
          supabase
            .from('products')
            .select('id, our_sku, name_ua, name_ru')
            .ilike('our_sku', cleanSku)
            .limit(5),
          supabase.from('products').select('id, our_sku, name_ua, name_ru'),
        ]);

      if (skuCheckErr) {
        throw new Error(
          formatSupabaseWriteError(
            isUa ? 'Перевірка унікальності SKU' : 'Проверка уникальности SKU',
            skuCheckErr
          )
        );
      }

      const targetKey = normalizeSkuSearchKey(cleanSku);
      const allSkuRows = [
        ...(Array.isArray(exactSkuMatches) ? exactSkuMatches : []),
        ...(Array.isArray(remoteSkus) ? remoteSkus : []),
      ] as Array<{
        id: string;
        our_sku?: string | null;
        name_ua?: string | null;
        name_ru?: string | null;
      }>;

      const dup = allSkuRows.find(
        (r) => normalizeSkuSearchKey(r.our_sku) === targetKey
      );
      if (dup) {
        const knownSkus = allSkuRows.map((r) => String(r.our_sku || ''));
        const nextFree = generateShortSequentialSku({
          category,
          coating,
          existingSkus: knownSkus,
        });
        setExistingSkus(knownSkus);
        throw new Error(
          isUa
            ? `Артикул ${cleanSku} вже зайнятий товаром «${dup.name_ua || dup.name_ru || dup.our_sku}». Вільний номер: ${nextFree} — натисніть «Перегенерувати».`
            : `Артикул ${cleanSku} уже занят товаром «${dup.name_ru || dup.name_ua || dup.our_sku}». Свободный номер: ${nextFree} — нажмите «Перегенерировать».`
        );
      }

      if (cleanSupplierName && cleanSupplierSku) {
        const { data: supMatches } = await supabase
          .from('products')
          .select('id, our_sku, name_ua, name_ru')
          .eq('supplier_name', cleanSupplierName)
          .eq('supplier_sku', cleanSupplierSku)
          .limit(1);

        const supDup = Array.isArray(supMatches) ? supMatches[0] : null;
        if (supDup) {
          throw new Error(
            isUa
              ? `Товар із постачальником «${cleanSupplierName}» та артикулом «${cleanSupplierSku}» вже існує (SKU: ${supDup.our_sku}).`
              : `Товар с поставщиком «${cleanSupplierName}» и артикулом «${cleanSupplierSku}» уже существует (SKU: ${supDup.our_sku}).`
          );
        }
      }

      const safeSkuFile = cleanSku.replace(/[^a-zA-Z0-9_-]/g, '_');
      const stamp = Date.now();
      let finalCatalogUrl: string | null = null;
      let finalSpriteUrl: string | null = null;
      const galleryUrls: string[] = [];

      // 1. Upload showcase photos (max 5, primary photo guaranteed at index 0)
      const galleryCandidates = [
        ...(selectedCatalogPhoto ? [selectedCatalogPhoto] : []),
        ...photos.filter((p) => p.id !== selectedCatalogPhoto?.id),
      ].slice(0, MAX_DISPLAY_PHOTOS);
      if (galleryCandidates.length > 0) {
        setSaveStepLabel(
          isUa
            ? `1/4 Завантажуємо фото товару (${galleryCandidates.length})...`
            : `1/4 Загружаем фото товара (${galleryCandidates.length})...`
        );
        await yieldToBrowserFrame();
        for (let idx = 0; idx < galleryCandidates.length; idx++) {
          const entry = galleryCandidates[idx];
          if (entry.source === 'remote' && entry.remoteUrl) {
            if (!galleryUrls.includes(entry.remoteUrl)) {
              galleryUrls.push(entry.remoteUrl);
            }
            if (idx === 0) finalCatalogUrl = entry.remoteUrl;
            continue;
          }
          const fileToUpload = entry.optimizedFile ?? entry.file;
          if (!fileToUpload) continue;
          const ext =
            fileToUpload.name.split('.').pop()?.toLowerCase() || 'jpg';
          const catalogPath = `catalog/${safeSkuFile}_${stamp}_${idx}.${ext}`;
          const { error: catErr } = await supabase.storage
            .from(SUPABASE_MEDIA_BUCKET)
            .upload(catalogPath, fileToUpload, {
              contentType: fileToUpload.type || 'image/jpeg',
              upsert: true,
            });
          if (catErr) {
            throw new Error(
              formatSupabaseWriteError(
                isUa ? 'Завантаження фото вітрини' : 'Загрузка фото витрины',
                catErr
              )
            );
          }
          const pubUrl = supabase.storage
            .from(SUPABASE_MEDIA_BUCKET)
            .getPublicUrl(catalogPath).data.publicUrl;
          if (!galleryUrls.includes(pubUrl)) {
            galleryUrls.push(pubUrl);
          }
          if (idx === 0) finalCatalogUrl = pubUrl;
        }
      }
      const finalGalleryUrls = galleryUrls.slice(0, MAX_DISPLAY_PHOTOS);
      if (!finalCatalogUrl && finalGalleryUrls[0]) {
        finalCatalogUrl = finalGalleryUrls[0];
      }

      // 2. Upload «AR-фото / примірка»
      if (selectedArPhoto) {
        const arSourceFile =
          selectedArPhoto.optimizedFile ?? selectedArPhoto.file;
        let spriteToUpload: Blob | null =
          arSpriteBlob && arProcessedForPhotoId === selectedArPhoto.id
            ? arSpriteBlob
            : null;

        if (!spriteToUpload && arSourceFile) {
          setSaveStepLabel(
            isUa
              ? '2/4 Асинхронно готуємо AR-фото для примірки...'
              : '2/4 Асинхронно готовим AR-фото для примерки...'
          );
          await yieldToBrowserFrame();
          try {
            let cut = await removeBackgroundFast(arSourceFile);
            cut = await trimTransparentPng(cut);
            if (category === 'earrings' && extractSingleEarringMode) {
              const single = await extractSingleEarring(cut);
              if (single?.blob) cut = single.blob;
            } else if (category === 'chain') {
              cut = (await autoNormalizeChainSprite(cut)).blob;
            } else if (
              category === 'bracelet' ||
              category === 'anklet' ||
              category === 'cuff'
            ) {
              cut = (
                await prepareCleanBraceletUploadSprite(cut, {
                  savedBaseAngleDeg: 0,
                })
              ).blob;
            } else if (category === 'ring') {
              cut = (await autoNormalizeRingSprite(cut)).blob;
            }
            if (
              category === 'bracelet' ||
              category === 'anklet' ||
              category === 'cuff'
            ) {
              spriteToUpload = cut;
            } else {
              spriteToUpload = await enhanceJewelrySprite(cut, {
                metalTone: inferMetalToneFromCoating(coating),
                hasStones: !/без\s*(кам|встав)/i.test(
                  `${insertStoneUa} ${insertStoneRu}`
                ),
              });
            }
          } catch (cutErr) {
            console.warn(
              '[AdminQuickProductCreator] Fallback to raw AR photo upload:',
              cutErr
            );
            spriteToUpload = arSourceFile;
          }
        }

        if (spriteToUpload) {
          setSaveStepLabel(
            isUa
              ? '2/4 Завантажуємо AR-фото у Storage...'
              : '2/4 Загружаем AR-фото в Storage...'
          );
          await yieldToBrowserFrame();
          const isPng =
            spriteToUpload.type === 'image/png' ||
            !(spriteToUpload instanceof File);
          const spritePath = `sprites/${safeSkuFile}_ar_${stamp}.${isPng ? 'png' : 'jpg'}`;
          const { error: sprErr } = await supabase.storage
            .from(SUPABASE_MEDIA_BUCKET)
            .upload(spritePath, spriteToUpload, {
              contentType: isPng
                ? 'image/png'
                : spriteToUpload.type || 'image/jpeg',
              upsert: true,
            });
          if (sprErr) {
            throw new Error(
              formatSupabaseWriteError(
                isUa ? 'Завантаження AR-фото' : 'Загрузка AR-фото',
                sprErr
              )
            );
          }
          finalSpriteUrl = supabase.storage
            .from(SUPABASE_MEDIA_BUCKET)
            .getPublicUrl(spritePath).data.publicUrl;
        }
      }

      // 3. Insert into public.products with schema-safe optional column fallbacks
      setSaveStepLabel(
        isUa
          ? '3/4 Зберігаємо картку товару...'
          : '3/4 Сохраняем карточку товара...'
      );
      await yieldToBrowserFrame();

      const defaults = getDefaultSpriteCalibration(category);
      const cleanCoating = coating.trim() || null;
      const effectiveMaterialRu = [
        materialRu.trim() || 'Медицинский сплав',
        claspRu.trim() ? `Застёжка: ${claspRu.trim()}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const effectiveMaterialUa = [
        materialUa.trim() || localizeJewelryText(effectiveMaterialRu, 'UA'),
        claspUa.trim() ? `Застібка: ${claspUa.trim()}` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      const effectiveStoneRu = insertStoneRu.trim() || 'Без камней';
      const effectiveStoneUa =
        insertStoneUa.trim() || localizeJewelryText(effectiveStoneRu, 'UA');

      const firstVar = cleanedVariants[0];
      const primaryBaseLen = isAdjustableCat
        ? (parseOptionalNumber(lengthCm) ??
          parseOptionalNumber(firstVar?.base_length_cm || ''))
        : null;
      const primaryExtLen =
        isAdjustableCat && firstVar?.length_mode === 'adjustable'
          ? parseOptionalNumber(firstVar?.extender_cm || '')
          : null;

      const corePayload: Record<string, unknown> = {
        our_sku: cleanSku,
        supplier_name: cleanSupplierName,
        supplier_sku: cleanSupplierSku,
        category: category.trim() || 'earrings',
        name_ru: effectiveNameRu,
        name_ua: effectiveNameUa,
        coating: cleanCoating,
        material: effectiveMaterialRu,
        insert_stone: effectiveStoneRu,
        width_mm: parseOptionalNumber(widthMm),
        height_mm: isAdjustableCat ? null : parseOptionalNumber(heightMm),
        weight_g: parseOptionalNumber(weightG),
        anchor_x: defaults.anchorX,
        anchor_y: defaults.anchorY,
        catalog_image_url: finalCatalogUrl,
        tryon_sprite_url: finalSpriteUrl,
      };

      const extendedPayload: Record<string, unknown> = {
        ...corePayload,
        subgroup_slug: selectedSubgroup?.slug || null,
        subgroup_name_ua: selectedSubgroup?.nameUa || null,
        subgroup_name_ru: selectedSubgroup?.nameRu || null,
        coating_ua: cleanCoating ? localizeJewelryText(cleanCoating, 'UA') : null,
        material_ua: effectiveMaterialUa,
        insert_stone_ua: effectiveStoneUa,
        stone_colors:
          selectedStoneColors.length > 0 ? selectedStoneColors : [NO_STONE_COLOR_SLUG],
        description_ua: descriptionUa.trim() || null,
        description_ru: descriptionRu.trim() || null,
        clasp_type: claspUa.trim() || claspRu.trim() || null,
        length_mode: isAdjustableCat ? lengthMode : 'fixed',
        base_length_cm: primaryBaseLen,
        extender_cm: primaryExtLen,
        gallery_images: finalGalleryUrls,
        default_scale: defaults.defaultScale,
        base_angle_deg: defaults.baseAngleDeg,
        fit_offset_x: defaults.fitOffsetX,
        fit_offset_y: defaults.fitOffsetY,
      };

      const extractMissingColumn = (
        err: { code?: string; message?: string } | null
      ): string | null => {
        if (!err?.message) return null;
        const pgrst = err.message.match(/Could not find the '([^']+)' column/i);
        if (pgrst?.[1]) return pgrst[1];
        const pg = err.message.match(
          /column\s+"?([a-zA-Z0-9_]+)"?\s+of relation\s+"?products"?\s+does not exist/i
        );
        return pg?.[1] ?? null;
      };

      const workingPayload: Record<string, unknown> = { ...extendedPayload };
      const applySupplierConstraintFallback = (
        err: { code?: string; message?: string; details?: string } | null
      ): boolean => {
        if (!err) return false;
        const msg = `${err.message || ''} ${err.details || ''}`;
        if (err.code === '23502') {
          if (msg.includes('"supplier_name"') && !workingPayload.supplier_name) {
            workingPayload.supplier_name = 'LoveLook';
            return true;
          }
          if (msg.includes('"supplier_sku"') && !workingPayload.supplier_sku) {
            workingPayload.supplier_sku = cleanSku;
            return true;
          }
        }
        if (
          err.code === '23505' &&
          msg.includes('idx_supplier_item') &&
          !cleanSupplierSku &&
          workingPayload.supplier_sku !== cleanSku
        ) {
          if (!workingPayload.supplier_name) {
            workingPayload.supplier_name = 'LoveLook';
          }
          workingPayload.supplier_sku = cleanSku;
          return true;
        }
        return false;
      };

      let galleryColumnMissing = false;
      let insRes = await supabase
        .from('products')
        .insert(workingPayload)
        .select('id')
        .single();
      for (let attempt = 0; attempt < 20 && insRes.error; attempt++) {
        const missingCol = extractMissingColumn(insRes.error);
        if (missingCol && missingCol in workingPayload) {
          if (missingCol === 'gallery_images') galleryColumnMissing = true;
          delete workingPayload[missingCol];
          insRes = await supabase
            .from('products')
            .insert(workingPayload)
            .select('id')
            .single();
          continue;
        }
        if (applySupplierConstraintFallback(insRes.error)) {
          insRes = await supabase
            .from('products')
            .insert(workingPayload)
            .select('id')
            .single();
          continue;
        }
        break;
      }

      if (insRes.error || !insRes.data?.id) {
        const dbErr = insRes.error as
          | { code?: string; message?: string; details?: string }
          | null;
        const rawErr = `${dbErr?.message || ''} ${dbErr?.details || ''}`;
        if (dbErr?.code === '23505') {
          if (rawErr.includes('idx_supplier_item')) {
            throw new Error(
              isUa
                ? 'Дублікат постачальника і артикула постачальника (idx_supplier_item). Для ручного товару залиште поля постачальника порожніми та виконайте SQL-міграцію idx_supplier_item, або вкажіть унікальний код моделі.'
                : 'Дубликат поставщика и артикула поставщика (idx_supplier_item). Для ручного товара оставьте поля поставщика пустыми и выполните SQL-миграцию idx_supplier_item, либо укажите уникальный код модели.'
            );
          }
          if (rawErr.includes('our_sku')) {
            throw new Error(
              isUa
                ? `Артикул ${cleanSku} вже існує в базі. Натисніть «Перегенерувати» та спробуйте ще раз.`
                : `Артикул ${cleanSku} уже существует в базе. Нажмите «Перегенерировать» и попробуйте ещё раз.`
            );
          }
        }
        throw new Error(
          formatSupabaseWriteError(
            isUa ? 'Збереження у таблицю products' : 'Сохранение в таблицу products',
            insRes.error || new Error('ID не отримано')
          )
        );
      }

      const savedProductId = String(insRes.data.id);
      saveProductCalibrationLocal(cleanSku, defaults);
      saveLocalProductStoneColors(
        savedProductId,
        selectedStoneColors.length > 0 ? selectedStoneColors : [NO_STONE_COLOR_SLUG]
      );

      saveLocalProductGallery(savedProductId, finalGalleryUrls);
      if (galleryColumnMissing) {
        const cloudRes = await saveCloudGalleryManifest(
          savedProductId,
          finalGalleryUrls
        );
        if (!cloudRes.ok && finalGalleryUrls.length > 1) {
          throw new Error(
            isUa
              ? `У таблиці products відсутня колонка gallery_images, а резервний маніфест Storage повернув помилку: ${cloudRes.error || 'невідома помилка'}.`
              : `В таблице products отсутствует колонка gallery_images, а резервный манифест Storage вернул ошибку: ${cloudRes.error || 'неизвестная ошибка'}.`
          );
        }
      } else {
        void saveCloudGalleryManifest(savedProductId, finalGalleryUrls);
      }

      // 4. Upsert all size/length variants with stock (including adjustable length columns with graceful fallback)
      setSaveStepLabel(
        isUa
          ? '4/4 Зберігаємо розміри та залишки...'
          : '4/4 Сохраняем размеры и остатки...'
      );
      await yieldToBrowserFrame();

      const baseVariantPayloads = cleanedVariants.map((v) => {
        const pPrice = parseNumberOr(v.purchase_price, parseNumberOr(defaultPurchase, 0));
        const mPct = parseNumberOr(v.markup_percent, parseNumberOr(defaultMarkup, 0));
        const rPrice = parseNumberOr(
          v.retail_price,
          parseNumberOr(defaultRetail, 0)
        );
        return {
          product_id: savedProductId,
          variant_size: v.variant_size,
          variant_sku: buildVariantSku(cleanSku, v.variant_size),
          purchase_price: pPrice,
          markup_percent: mPct,
          retail_price: rPrice,
          stock_qty: Math.max(0, Math.round(parseNumberOr(v.stock_qty, 0))),
        };
      });

      const extendedVariantPayloads = cleanedVariants.map((v, idx) => ({
        ...baseVariantPayloads[idx],
        length_mode: isAdjustableCat ? v.length_mode : 'fixed',
        base_length_cm: isAdjustableCat
          ? parseOptionalNumber(v.base_length_cm)
          : null,
        extender_cm:
          isAdjustableCat && v.length_mode === 'adjustable'
            ? parseOptionalNumber(v.extender_cm)
            : null,
      }));

      let varRes = await supabase
        .from('product_variants')
        .upsert(extendedVariantPayloads, { onConflict: 'product_id,variant_size' });

      if (
        varRes.error &&
        /length_mode|base_length_cm|extender_cm|PGRST204|42703/i.test(
          `${varRes.error.code ?? ''} ${varRes.error.message ?? ''}`
        )
      ) {
        varRes = await supabase
          .from('product_variants')
          .upsert(baseVariantPayloads, { onConflict: 'product_id,variant_size' });
      }

      if (varRes.error) {
        throw new Error(
          formatSupabaseWriteError(
            isUa
              ? 'Збереження розмірів (product_variants)'
              : 'Сохранение размеров (product_variants)',
            varRes.error
          )
        );
      }

      // Persist "last created product" snapshot for 1-click repeat
      const snapshot: LastCreatedProductSnapshot = {
        savedAt: new Date().toISOString(),
        sku: cleanSku,
        category,
        nameUa: effectiveNameUa,
        nameRu: effectiveNameRu,
        coating: coating.trim(),
        materialUa: materialUa.trim(),
        materialRu: materialRu.trim(),
        insertStoneUa: insertStoneUa.trim(),
        insertStoneRu: insertStoneRu.trim(),
        claspUa: claspUa.trim(),
        claspRu: claspRu.trim(),
        characteristicsUa: descriptionUa.trim(),
        characteristicsRu: descriptionRu.trim(),
        widthMm: widthMm.trim(),
        heightMm: heightMm.trim(),
        weightG: weightG.trim(),
        defaultPurchasePrice: defaultPurchase.trim(),
        defaultMarkupPercent: defaultMarkup.trim(),
        defaultRetailPrice: defaultRetail.trim(),
        brandName: brandName.trim(),
        variants: cleanedVariants.map((v) => ({
          variant_size: v.variant_size,
          stock_qty: v.stock_qty,
          purchase_price: v.purchase_price,
          markup_percent: v.markup_percent,
          retail_price: v.retail_price,
        })),
      };
      saveLastCreatedProduct(snapshot);
      setLastCreated(snapshot);

      // Update taken SKUs & auto-advance next short SKU
      const nextTaken = [...existingSkus, cleanSku];
      setExistingSkus(nextTaken);
      setModelCode('');
      setSkuManualOverride(false);
      setOurSku(
        generateShortSequentialSku({
          category,
          coating,
          existingSkus: nextTaken,
        })
      );

      handleClearAllPhotos();

      const successHeadline = isUa
        ? 'Зміни успішно збережено!'
        : 'Изменения успешно сохранены!';
      const successDetail = isUa
        ? `Товар «${effectiveNameUa}» (${cleanSku}) додано · Фото: ${finalGalleryUrls.length} · Варіантів: ${baseVariantPayloads.length}`
        : `Товар «${effectiveNameRu}» (${cleanSku}) добавлен · Фото: ${finalGalleryUrls.length} · Вариантов: ${baseVariantPayloads.length}`;

      setBanner({
        type: 'success',
        text: `${successHeadline} ${successDetail}`,
      });
      showSaveToast('success', successHeadline, successDetail);
      onProductCreated?.(savedProductId, cleanSku);
    } catch (err: unknown) {
      console.error('[AdminQuickProductCreator] Save failed:', err);
      const rawMsg =
        err instanceof Error
          ? err.message
          : isUa
            ? 'Невідома помилка збереження'
            : 'Неизвестная ошибка сохранения';
      const errorHeadline = isUa
        ? `Помилка збереження: ${rawMsg}`
        : `Ошибка сохранения: ${rawMsg}`;
      setBanner({
        type: 'error',
        text: errorHeadline,
      });
      showSaveToast('error', errorHeadline);
    } finally {
      setSaving(false);
      setSaveStepLabel('');
    }
  };

  const claspPresets = CLASP_PRESETS_BY_CATEGORY[category] ?? [];
  const sizePresets = QUICK_SIZE_PRESETS[category] ?? ['Універсальний'];

  return (
    <div className="space-y-4">
      {/* Header + 1-Click Templates Strip */}
      <div className="rounded-3xl bg-[#16161C] border border-[#2B2A34] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#F5F2EC]">
              {isUa
                ? 'Швидке поштучне додавання товару'
                : 'Быстрое поштучное добавление товара'}
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              {isUa
                ? 'Оберіть шаблон у 1 клік — короткий артикул, підгрупи та характеристики підставляться автоматично, а фото залишаться на місці.'
                : 'Выберите шаблон в 1 клик — короткий артикул, подгруппы и характеристики подставятся автоматически, а фото останутся на месте.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {lastCreated && (
              <button
                type="button"
                onClick={handleRepeatLastProduct}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-[#242018] border border-[#E5C158]/50 text-xs font-medium text-[#F5DC93] hover:bg-[#2F281A] transition-colors"
              >
                <History className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isUa
                    ? 'Повторити останній товар'
                    : 'Повторить последний товар'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowSaveTemplateBox((v) => !v)}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-[#1E1E26] border border-[#343342] text-xs font-medium text-neutral-200 hover:border-[#E5C158]/60 hover:text-white transition-colors"
            >
              <BookmarkPlus className="w-3.5 h-3.5 text-[#E5C158] shrink-0" />
              <span>
                {isUa ? 'Зберегти як свій шаблон' : 'Сохранить как свой шаблон'}
              </span>
            </button>
          </div>
        </div>

        {/* Inline save custom template box */}
        {showSaveTemplateBox && (
          <div className="flex flex-wrap items-center gap-2 p-3 rounded-2xl bg-[#0F0F14] border border-[#E5C158]/40">
            <input
              type="text"
              value={newTemplateName}
              onChange={(e) => setNewTemplateName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSaveAsCustomTemplate();
                }
              }}
              placeholder={
                isUa
                  ? 'Назва шаблону, напр. «Ланцюжок Xuping родій 50–55»'
                  : 'Название шаблона, напр. «Цепочка Xuping родий 50–55»'
              }
              className="flex-1 min-w-[200px] min-h-[38px] px-3 rounded-xl bg-[#16161C] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
            />
            <button
              type="button"
              disabled={!newTemplateName.trim()}
              onClick={handleSaveAsCustomTemplate}
              className="min-h-[38px] px-4 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs font-semibold disabled:opacity-40 transition-colors"
            >
              {isUa ? 'Зберегти шаблон' : 'Сохранить шаблон'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowSaveTemplateBox(false);
                setNewTemplateName('');
              }}
              className="min-h-[38px] px-2.5 rounded-xl text-neutral-400 hover:text-white"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Built-in 4 Quick Templates */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {BUILTIN_PRODUCT_TEMPLATES.map((tpl) => {
            const isActive = activeTemplateId === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => applyTemplateFields(tpl)}
                className={`text-left p-3 rounded-2xl border transition-all ${
                  isActive
                    ? 'bg-[#2B2212] border-[#E5C158] shadow-sm'
                    : 'bg-[#111116] border-[#2A2934] hover:border-[#E5C158]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold leading-snug ${
                      isActive ? 'text-[#F8E3BA]' : 'text-neutral-100'
                    }`}
                  >
                    {getTemplateTitle(tpl, lang)}
                  </span>
                  {isActive && (
                    <Check className="w-3.5 h-3.5 text-[#E5C158] shrink-0" />
                  )}
                </div>
                <p className="text-[11px] text-neutral-400 mt-1 leading-snug">
                  {getTemplateSubtitle(tpl, lang)}
                </p>
              </button>
            );
          })}
        </div>

        {/* Custom Saved Templates */}
        {customTemplates.length > 0 && (
          <div className="space-y-1.5 pt-1 border-t border-[#24232D]">
            <p className="text-[11px] uppercase tracking-wider text-neutral-400">
              {isUa ? 'Ваші збережені шаблони' : 'Ваши сохранённые шаблоны'}
            </p>
            <div className="flex flex-wrap gap-2">
              {customTemplates.map((tpl) => {
                const isActive = activeTemplateId === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    className={`inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-xl border text-xs transition-colors ${
                      isActive
                        ? 'bg-[#2B2212] border-[#E5C158] text-[#F8E3BA]'
                        : 'bg-[#111116] border-[#2A2934] text-neutral-200 hover:border-[#E5C158]/50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => applyTemplateFields(tpl)}
                      className="text-left font-medium"
                    >
                      {getTemplateTitle(tpl, lang)}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCustomTemplate(tpl.id)}
                      title={isUa ? 'Видалити шаблон' : 'Удалить шаблон'}
                      className="p-1 rounded-lg text-neutral-500 hover:text-rose-400 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {templateNotice && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-950/35 border border-emerald-500/30 text-xs text-emerald-200">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{templateNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setTemplateNotice(null)}
              className="text-emerald-300/70 hover:text-emerald-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Status Banner */}
      {banner && (
        <div
          className={`flex items-start gap-2.5 p-3.5 rounded-2xl border text-xs leading-relaxed ${
            banner.type === 'success'
              ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/40 border-rose-500/40 text-rose-200'
          }`}
        >
          {banner.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          )}
          <span className="flex-1">{banner.text}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-70 hover:opacity-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main 2-column form */}
      <form
        onSubmit={handleSaveProduct}
        className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start"
      >
        {/* LEFT COLUMN: Stable-UUID Photo Manager + Async AR Preview */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-3xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-4">
            <AdminProductPhotoManager
              lang={lang}
              photos={photos}
              catalogPhotoId={catalogPhotoId}
              arPhotoId={arPhotoId}
              maxPhotos={MAX_DISPLAY_PHOTOS}
              onPhotosChange={setPhotos}
              onCatalogPhotoIdChange={setCatalogPhotoId}
              onArPhotoIdChange={(next) => {
                setArPhotoId(next);
                setArProcessingError(null);
              }}
              onPhotoRemoved={handlePhotoRemoved}
              onPhotoReplaced={handlePhotoReplaced}
              onClearAll={handleClearAllPhotos}
            />

            {/* Async AR Processing Controls & Preview */}
            {selectedArPhoto && (
              <div className="rounded-2xl bg-[#101015] border border-[#2B2A34] p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-neutral-200">
                    {isUa ? 'Підготовка AR-фото' : 'Подготовка AR-фото'}
                  </span>
                  <div className="flex items-center gap-1">
                    {(['dark', 'checker', 'model'] as PreviewBackdrop[]).map(
                      (mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setPreviewBackdrop(mode)}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-medium ${
                            previewBackdrop === mode
                              ? 'bg-[#E5C158] text-[#14120E]'
                              : 'bg-[#1E1E27] text-neutral-400 hover:text-white'
                          }`}
                        >
                          {mode === 'dark'
                            ? isUa
                              ? 'Темний'
                              : 'Тёмный'
                            : mode === 'checker'
                              ? 'PNG'
                              : isUa
                                ? 'Модель'
                                : 'Модель'}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {category === 'earrings' && (
                  <label className="flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={extractSingleEarringMode}
                      onChange={(e) =>
                        setExtractSingleEarringMode(e.target.checked)
                      }
                      className="accent-[#E5C158] rounded"
                    />
                    <span>
                      {isUa
                        ? 'Вирізати 1 сережку з пари (для примірки на обидва вуха)'
                        : 'Вырезать 1 серьгу из пары (для примерки на оба уха)'}
                    </span>
                  </label>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={arProcessing}
                    onClick={() => void processArPhotoLocally(selectedArPhoto)}
                    className="flex-1 min-h-[36px] px-3 rounded-xl bg-[#242018] border border-[#E5C158]/60 text-xs font-medium text-[#F5DC93] hover:bg-[#31291A] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {arProcessing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Scissors className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {isUa ? 'Вирізати фон (швидко)' : 'Вырезать фон (быстро)'}
                    </span>
                  </button>

                  {category !== 'bracelet' &&
                    category !== 'anklet' &&
                    category !== 'cuff' && (
                      <button
                        type="button"
                        disabled={arProcessing}
                        onClick={() => void processArPhotoWithAi(selectedArPhoto)}
                        className="min-h-[36px] px-3 rounded-xl bg-[#1D1D26] border border-[#343344] text-xs font-medium text-neutral-200 hover:border-[#E5C158]/60 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Wand2 className="w-3.5 h-3.5 text-[#E5C158] shrink-0" />
                        <span>{isUa ? 'AI-вирізка' : 'AI-вырезка'}</span>
                      </button>
                    )}
                </div>

                {arProcessing && (
                  <p className="text-[11px] text-[#E5C158] flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    <span>
                      {arProcessingLabel ||
                        (isUa
                          ? 'Обробка у фоні — форму можна заповнювати далі...'
                          : 'Обработка в фоне — форму можно заполнять дальше...')}
                    </span>
                  </p>
                )}

                {arProcessingError && (
                  <p className="text-[11px] text-rose-400 leading-snug">
                    {arProcessingError}
                  </p>
                )}

                {arSpritePreviewUrl &&
                  arProcessedForPhotoId === selectedArPhoto.id && (
                    <div
                      className={`relative h-44 rounded-xl overflow-hidden border border-[#2B2A34] flex items-center justify-center ${
                        previewBackdrop === 'checker'
                          ? 'bg-[repeating-conic-gradient(#262630_0%_25%,#1b1b22_0%_50%)] [background-size:16px_16px]'
                          : 'bg-[#0B0B0F]'
                      }`}
                    >
                      {previewBackdrop === 'model' && (
                        <img
                          src={getModelBackdropForCategory(category)}
                          alt=""
                          className="absolute inset-0 w-full h-full object-cover opacity-80"
                        />
                      )}
                      <img
                        src={arSpritePreviewUrl}
                        alt="AR sprite preview"
                        className="relative max-h-36 max-w-[80%] object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.45)]"
                      />
                      <span className="absolute bottom-1.5 right-2 px-2 py-0.5 rounded-md bg-black/70 text-[10px] text-emerald-300">
                        AR OK
                      </span>
                    </div>
                  )}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Fields, Hierarchy, Descriptions, Variants, Optional Cost */}
        <div className="lg:col-span-7 space-y-4">
          {/* Core Card Info + Hierarchy + Short Auto SKU */}
          <div className="rounded-3xl bg-[#16161C] border border-[#2B2A34] p-4 sm:p-5 space-y-4">
            {/* Category -> Subgroup + Auto Short SKU */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Category */}
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-neutral-400">
                  {isUa ? 'Категорія *' : 'Категория *'}
                </label>
                <select
                  value={category}
                  onChange={(e) => {
                    const nextCat = e.target.value;
                    setCategory(nextCat);
                    setSubgroupSlug('');
                    if (nextCat === 'bracelet') setDefaultExtenderCm('3');
                    if (nextCat === 'chain') setDefaultExtenderCm('5');
                  }}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                >
                  {dynamicCategories.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {getCategoryLabel(c, lang)} ({c.slug})
                    </option>
                  ))}
                  {!dynamicCategories.some((c) => c.slug === category) && category && (
                    <option value={category}>{category}</option>
                  )}
                </select>
              </div>

              {/* Subgroup */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label className="text-[11px] font-medium text-neutral-400">
                    {isUa ? 'Підгрупа' : 'Подгруппа'}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowNewSubgroupBox((v) => !v)}
                    className="inline-flex items-center gap-0.5 text-[10.5px] text-[#E5C158] hover:underline"
                  >
                    <FolderPlus className="w-3 h-3" />
                    <span>{isUa ? '+ Нова' : '+ Новая'}</span>
                  </button>
                </div>
                <select
                  value={subgroupSlug}
                  onChange={(e) => setSubgroupSlug(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                >
                  <option value="">
                    {isUa ? '— Без підгрупи —' : '— Без подгруппы —'}
                  </option>
                  {categorySubgroups.map((sg) => (
                    <option key={sg.slug} value={sg.slug}>
                      {getSubgroupLabel(sg, lang)}
                    </option>
                  ))}
                </select>
              </div>

              {/* Short Sequential SKU */}
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label className="text-[11px] font-medium text-neutral-400">
                    {isUa ? 'Артикул (SKU) *' : 'Артикул (SKU) *'}
                  </label>
                  <span className="text-[10px] font-mono text-[#E5C158]/80">
                    {isUa ? 'Префікс:' : 'Префикс:'} {activeSkuPrefix}
                  </span>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={ourSku}
                    onChange={(e) => {
                      setSkuManualOverride(true);
                      setOurSku(e.target.value.toUpperCase());
                    }}
                    placeholder={`${activeSkuPrefix}001`}
                    className={`flex-1 min-w-0 min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border font-mono text-xs focus:outline-none ${
                      isDuplicateSku || !skuValidation.valid
                        ? 'border-rose-500/80 text-rose-200'
                        : 'border-[#2E2D38] text-[#F8E3BA] focus:border-[#E5C158]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => regenerateShortSku()}
                    title={
                      isUa
                        ? 'Перегенерувати наступний вільний артикул'
                        : 'Перегенерировать следующий свободный артикул'
                    }
                    className="min-h-[40px] px-2.5 rounded-xl bg-[#1F1F28] border border-[#2E2D38] text-neutral-300 hover:text-[#E5C158] hover:border-[#E5C158]/60 inline-flex items-center gap-1 text-[11px]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span className="hidden xl:inline">
                      {isUa ? 'Переген.' : 'Переген.'}
                    </span>
                  </button>
                </div>
                {isDuplicateSku ? (
                  <p className="text-[10px] text-rose-400">
                    {isUa
                      ? 'Такий артикул вже існує — натисніть «Перегенерувати».'
                      : 'Такой артикул уже есть — нажмите «Перегенерировать».'}
                  </p>
                ) : (
                  <p className="text-[10px] text-emerald-400/80">
                    {isUa
                      ? 'Вільний короткий артикул'
                      : 'Свободный короткий артикул'}
                  </p>
                )}
              </div>
            </div>

            {/* Inline New Subgroup Creator */}
            {showNewSubgroupBox && (
              <div className="p-3 rounded-2xl bg-[#0F0F14] border border-[#E5C158]/40 space-y-2">
                <p className="text-[11px] font-medium text-[#F5DC93]">
                  {isUa
                    ? 'Нова підгрупа для обраної категорії (збережеться в Supabase)'
                    : 'Новая подгруппа для выбранной категории (сохранится в Supabase)'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={newSubgroupUa}
                    onChange={(e) => setNewSubgroupUa(e.target.value)}
                    placeholder={isUa ? 'Назва UA (напр. Ланцюжкові)' : 'Название UA'}
                    className="min-h-[36px] px-3 rounded-xl bg-[#16161C] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                  />
                  <input
                    type="text"
                    value={newSubgroupRu}
                    onChange={(e) => setNewSubgroupRu(e.target.value)}
                    placeholder={isUa ? 'Назва RU (необов’язково)' : 'Название RU (необязательно)'}
                    className="min-h-[36px] px-3 rounded-xl bg-[#16161C] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingSubgroup || (!newSubgroupUa.trim() && !newSubgroupRu.trim())}
                    onClick={() => void handleAddSubgroup()}
                    className="min-h-[34px] px-3.5 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs font-semibold disabled:opacity-40"
                  >
                    {savingSubgroup
                      ? isUa
                        ? 'Збереження...'
                        : 'Сохранение...'
                      : isUa
                        ? 'Додати підгрупу'
                        : 'Добавить подгруппу'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewSubgroupBox(false)}
                    className="text-xs text-neutral-400 hover:text-white px-2"
                  >
                    {isUa ? 'Скасувати' : 'Отмена'}
                  </button>
                </div>
              </div>
            )}

            {/* Bilingual Names */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-neutral-400">
                    {isUa ? 'Назва (UA) *' : 'Название (UA) *'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      if (nameRu.trim()) {
                        setNameUa(localizeJewelryText(nameRu.trim(), 'UA'));
                      }
                    }}
                    className="text-[10px] text-[#E5C158] hover:underline"
                  >
                    RU → UA
                  </button>
                </div>
                <input
                  type="text"
                  value={nameUa}
                  onChange={(e) => setNameUa(e.target.value)}
                  placeholder="Ланцюжок Xuping позолота 18К"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-neutral-400">
                    {isUa ? 'Назва (RU)' : 'Название (RU)'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      if (nameUa.trim()) {
                        setNameRu(localizeJewelryText(nameUa.trim(), 'RU'));
                      }
                    }}
                    className="text-[10px] text-[#E5C158] hover:underline"
                  >
                    UA → RU
                  </button>
                </div>
                <input
                  type="text"
                  value={nameRu}
                  onChange={(e) => setNameRu(e.target.value)}
                  placeholder="Цепочка Xuping позолота 18К"
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                />
              </div>
            </div>

            {/* Coating Chips (auto-updates short SKU prefix SP/SR/CP/CR/BP/BR/RP/RR) */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-neutral-400">
                {isUa
                  ? 'Покриття (автоматично підбирає префікс артикула)'
                  : 'Покрытие (автоматически подбирает префикс артикула)'}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {COATING_OPTIONS.map((opt) => {
                  const selected = coating === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setCoating(opt.value)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                        selected
                          ? 'bg-[#E5C158] border-[#E5C158] text-[#14120E]'
                          : 'bg-[#101015] border-[#2E2D38] text-neutral-300 hover:border-[#E5C158]/60'
                      }`}
                    >
                      {isUa ? opt.labelUa : opt.labelRu}
                    </button>
                  );
                })}
                <input
                  type="text"
                  value={coating}
                  onChange={(e) => setCoating(e.target.value)}
                  placeholder={isUa ? 'Інше покриття...' : 'Другое покрытие...'}
                  className="flex-1 min-w-[130px] min-h-[34px] px-2.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                />
              </div>
            </div>

            {/* Material + Insert Stone */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-neutral-400">
                  {isUa ? 'Матеріал' : 'Материал'}
                </label>
                <input
                  type="text"
                  value={isUa ? materialUa : materialRu}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (isUa) {
                      setMaterialUa(val);
                      setMaterialRu(localizeJewelryText(val, 'RU'));
                    } else {
                      setMaterialRu(val);
                      setMaterialUa(localizeJewelryText(val, 'UA'));
                    }
                  }}
                  className="w-full min-h-[38px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-neutral-400">
                  {isUa ? 'Вставка / камені' : 'Вставка / камни'}
                </label>
                <input
                  type="text"
                  value={isUa ? insertStoneUa : insertStoneRu}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (isUa) {
                      setInsertStoneUa(val);
                      setInsertStoneRu(localizeJewelryText(val, 'RU'));
                    } else {
                      setInsertStoneRu(val);
                      setInsertStoneUa(localizeJewelryText(val, 'UA'));
                    }
                  }}
                  className="w-full min-h-[38px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                />
              </div>
            </div>

            {/* Dynamic Stone Colors Multi-Select */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-medium text-neutral-400 block">
                {isUa
                  ? 'Колір каменів (можна обрати кілька або «Без каменя»)'
                  : 'Цвет камней (можно выбрать несколько или «Без камня»)'}
              </label>
              <div className="flex flex-wrap gap-1.5">
                {availableStoneColors.map((sc) => {
                  const active = selectedStoneColors.includes(sc.slug);
                  return (
                    <button
                      key={sc.slug}
                      type="button"
                      onClick={() => toggleStoneColorSelection(sc.slug)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-medium border transition-colors ${
                        active
                          ? 'bg-[#E5C158] text-[#14120E] border-[#E5C158]'
                          : 'bg-[#0F0F14] text-neutral-300 border-[#2E2D38] hover:border-[#E5C158]/60'
                      }`}
                    >
                      {sc.hex_color && !sc.is_no_stone && (
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/25 shrink-0"
                          style={{ backgroundColor: sc.hex_color }}
                        />
                      )}
                      <span>{getStoneColorLabel(sc, lang)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Clasp Type — explicitly optional for chains & bracelets */}
            {(claspPresets.length > 0 || claspUa || claspRu) && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-neutral-400">
                    {isAdjustableCat
                      ? isUa
                        ? 'Тип застібки (необов’язково)'
                        : 'Тип застёжки (необязательно)'
                      : isUa
                        ? 'Тип застібки'
                        : 'Тип застёжки'}
                  </label>
                  {(claspUa || claspRu) && (
                    <button
                      type="button"
                      onClick={() => {
                        setClaspUa('');
                        setClaspRu('');
                      }}
                      className="text-[10.5px] text-neutral-400 hover:text-rose-300"
                    >
                      {isUa ? 'Очистити' : 'Очистить'}
                    </button>
                  )}
                </div>
                {claspPresets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {claspPresets.map((preset) => {
                      const active =
                        claspUa === preset.ua || claspRu === preset.ru;
                      return (
                        <button
                          key={preset.ua}
                          type="button"
                          onClick={() => {
                            if (active) {
                              setClaspUa('');
                              setClaspRu('');
                            } else {
                              setClaspUa(preset.ua);
                              setClaspRu(preset.ru);
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${
                            active
                              ? 'bg-[#2B2212] border-[#E5C158] text-[#F8E3BA]'
                              : 'bg-[#101015] border-[#2B2A34] text-neutral-300 hover:border-[#E5C158]/50'
                          }`}
                        >
                          {isUa ? preset.ua : preset.ru}
                        </button>
                      );
                    })}
                  </div>
                )}
                <input
                  type="text"
                  value={isUa ? claspUa : claspRu}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (isUa) {
                      setClaspUa(val);
                      setClaspRu(localizeJewelryText(val, 'RU'));
                    } else {
                      setClaspRu(val);
                      setClaspUa(localizeJewelryText(val, 'UA'));
                    }
                  }}
                  placeholder={
                    isAdjustableCat
                      ? isUa
                        ? 'Можна залишити порожнім...'
                        : 'Можно оставить пустым...'
                      : isUa
                        ? 'Наприклад: Англійський замок'
                        : 'Например: Английский замок'
                  }
                  className="w-full min-h-[38px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                />
              </div>
            )}

            {/* Full Bilingual Descriptions (UA + RU) with Draft Generator */}
            <div className="space-y-2 pt-1 border-t border-[#24232D]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5F2EC]">
                  <FileText className="w-3.5 h-3.5 text-[#E5C158]" />
                  <span>
                    {isUa ? 'Опис товару (UA та RU)' : 'Описание товара (UA и RU)'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={handleGenerateDescriptionDraft}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#242018] border border-[#E5C158]/50 text-[11px] font-medium text-[#F5DC93] hover:bg-[#31291A] transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {isUa
                      ? 'Згенерувати чернетку UA + RU'
                      : 'Сгенерировать черновик UA + RU'}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-neutral-400">
                    {isUa ? 'Опис українською (UA)' : 'Описание на украинском (UA)'}
                  </label>
                  <textarea
                    rows={3}
                    value={descriptionUa}
                    onChange={(e) => setDescriptionUa(e.target.value)}
                    placeholder={
                      isUa
                        ? 'Вільний текст опису українською...'
                        : 'Свободный текст описания на украинском...'
                    }
                    className="w-full p-2.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white leading-relaxed focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-neutral-400">
                    {isUa ? 'Опис російською (RU)' : 'Описание на русском (RU)'}
                  </label>
                  <textarea
                    rows={3}
                    value={descriptionRu}
                    onChange={(e) => setDescriptionRu(e.target.value)}
                    placeholder={
                      isUa
                        ? 'Вільний текст опису російською...'
                        : 'Свободный текст описания на русском...'
                    }
                    className="w-full p-2.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white leading-relaxed focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
              </div>
            </div>

            {/* Dimensions */}
            {isAdjustableCat ? (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] text-neutral-400">
                    {isUa ? 'Довжина (см)' : 'Длина (см)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={lengthCm}
                    onChange={(e) => setLengthCm(e.target.value)}
                    placeholder={category === 'bracelet' ? '18' : '45'}
                    className="w-full min-h-[36px] px-2.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-neutral-400">
                    {isUa ? 'Ширина (мм)' : 'Ширина (мм)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={widthMm}
                    onChange={(e) => setWidthMm(e.target.value)}
                    placeholder="2"
                    className="w-full min-h-[36px] px-2.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-neutral-400">
                    {isUa ? 'Вага (г)' : 'Вес (г)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={weightG}
                    onChange={(e) => setWeightG(e.target.value)}
                    placeholder="4.5"
                    className="w-full min-h-[36px] px-2.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] text-neutral-400">
                    {isUa ? 'Ширина (мм)' : 'Ширина (мм)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={widthMm}
                    onChange={(e) => setWidthMm(e.target.value)}
                    placeholder="2"
                    className="w-full min-h-[36px] px-2.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-neutral-400">
                    {isUa ? 'Висота (мм)' : 'Высота (мм)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={heightMm}
                    onChange={(e) => setHeightMm(e.target.value)}
                    placeholder="24"
                    className="w-full min-h-[36px] px-2.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-neutral-400">
                    {isUa ? 'Вага (г)' : 'Вес (г)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={weightG}
                    onChange={(e) => setWeightG(e.target.value)}
                    placeholder="4.5"
                    className="w-full min-h-[36px] px-2.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-white focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Variants: Sizes / Adjustable Length / Retail Price & Stock */}
          <div className="rounded-3xl bg-[#16161C] border border-[#2B2A34] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#F5F2EC]">
                {isAdjustableCat
                  ? isUa
                    ? 'Довжини, ціна продажу та залишки'
                    : 'Длины, цена продажи и остатки'
                  : isUa
                    ? 'Розміри, ціна продажу та залишки'
                    : 'Размеры, цена продажи и остатки'}
              </h3>
              <button
                type="button"
                onClick={() => addVariantRow('')}
                className="inline-flex items-center gap-1 min-h-[32px] px-3 rounded-xl bg-[#242018] border border-[#E5C158]/50 text-xs font-medium text-[#F5DC93] hover:bg-[#31291A]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {isAdjustableCat
                    ? isUa
                      ? 'Додати довжину'
                      : 'Добавить длину'
                    : isUa
                      ? 'Додати розмір'
                      : 'Добавить размер'}
                </span>
              </button>
            </div>

            {/* Adjustable Length / Extender Toggle for Chains & Bracelets */}
            {isAdjustableCat && (
              <div className="p-3 rounded-2xl bg-[#101015] border border-[#2B2A34] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#F5DC93]">
                    <Ruler className="w-3.5 h-3.5" />
                    <span>
                      {isUa ? 'Режим довжини:' : 'Режим длины:'}
                    </span>
                  </span>
                  <div className="inline-flex p-0.5 rounded-xl bg-[#181820] border border-[#2B2A36]">
                    <button
                      type="button"
                      onClick={() => handleSwitchGlobalLengthMode('fixed')}
                      className={`px-3 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                        lengthMode === 'fixed'
                          ? 'bg-[#E5C158] text-[#14120E]'
                          : 'text-neutral-300 hover:text-white'
                      }`}
                    >
                      {isUa ? 'Фіксована' : 'Фиксированная'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSwitchGlobalLengthMode('adjustable')}
                      className={`px-3 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                        lengthMode === 'adjustable'
                          ? 'bg-[#E5C158] text-[#14120E]'
                          : 'text-neutral-300 hover:text-white'
                      }`}
                    >
                      {isUa
                        ? 'Регульована / з подовжувачем'
                        : 'Регулируемая / с удлинителем'}
                    </button>
                  </div>
                </div>

                {lengthMode === 'adjustable' && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-300">
                    <span>
                      {isUa
                        ? 'Стандартний подовжувач (см):'
                        : 'Стандартный удлинитель (см):'}
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={defaultExtenderCm}
                      onChange={(e) => setDefaultExtenderCm(e.target.value)}
                      className="w-16 min-h-[30px] px-2 rounded-lg bg-[#16161C] border border-[#2E2D38] text-xs text-center text-[#F8E3BA]"
                    />
                    <span className="text-neutral-500">
                      {isUa
                        ? 'Наприклад: база 45 см + 5 см → відобразиться «45 + 5 см»'
                        : 'Например: база 45 см + 5 см → отобразится «45 + 5 см»'}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Quick Retail Price bar */}
            <div className="flex flex-wrap items-end gap-2 p-3 rounded-2xl bg-[#101015] border border-[#262530]">
              <div className="flex-1 min-w-[140px] space-y-1">
                <label className="text-[10.5px] text-[#E5C158]">
                  {isUa ? 'Ціна продажу (грн)' : 'Цена продажи (грн)'}
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={defaultRetail}
                  onChange={(e) => setDefaultRetail(e.target.value)}
                  placeholder="300"
                  className="w-full min-h-[36px] px-3 rounded-lg bg-[#16161C] border border-[#E5C158]/40 text-xs font-semibold text-[#F8E3BA]"
                />
              </div>
              <button
                type="button"
                onClick={applyRetailToAllVariants}
                className="min-h-[36px] px-3.5 rounded-lg bg-[#2A251B] border border-[#E5C158]/50 text-[11px] font-medium text-[#F5DC93] hover:bg-[#38301F]"
              >
                {isUa ? 'Застосувати до всіх' : 'Применить ко всем'}
              </button>
            </div>

            {/* Quick size chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-neutral-500 mr-1">
                {isUa ? 'Швидко додати:' : 'Быстро добавить:'}
              </span>
              {sizePresets.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => quickToggleSize(sz)}
                  className="px-2.5 py-1 rounded-lg bg-[#101015] border border-[#2B2A34] text-[11px] text-neutral-300 hover:border-[#E5C158]/60 hover:text-white transition-colors"
                >
                  + {sz}
                </button>
              ))}
            </div>

            {/* Variant rows */}
            <div className="space-y-2">
              {variants.map((row) => {
                const isRowAdj =
                  isAdjustableCat && row.length_mode === 'adjustable';
                return (
                  <div
                    key={row.localId}
                    className="p-2.5 rounded-xl bg-[#101015] border border-[#262530] space-y-2"
                  >
                    <div className="grid grid-cols-12 gap-2 items-center">
                      {isAdjustableCat ? (
                        <>
                          <div className="col-span-4 sm:col-span-3 space-y-0.5">
                            <span className="text-[9.5px] text-neutral-500 block">
                              {isUa ? 'База (см)' : 'База (см)'}
                            </span>
                            <input
                              type="text"
                              inputMode="decimal"
                              value={row.base_length_cm}
                              onChange={(e) =>
                                updateVariantField(
                                  row.localId,
                                  'base_length_cm',
                                  e.target.value
                                )
                              }
                              placeholder="45"
                              className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#16161C] border border-[#2E2D38] text-xs text-white"
                            />
                          </div>
                          {isRowAdj ? (
                            <div className="col-span-3 sm:col-span-2 space-y-0.5">
                              <span className="text-[9.5px] text-[#E5C158] block">
                                {isUa ? '+ Подовж.' : '+ Удлин.'}
                              </span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={row.extender_cm}
                                onChange={(e) =>
                                  updateVariantField(
                                    row.localId,
                                    'extender_cm',
                                    e.target.value
                                  )
                                }
                                placeholder="5"
                                className="w-full min-h-[34px] px-2 rounded-lg bg-[#16161C] border border-[#E5C158]/40 text-xs text-[#F8E3BA]"
                              />
                            </div>
                          ) : (
                            <div className="col-span-3 sm:col-span-2 space-y-0.5">
                              <span className="text-[9.5px] text-neutral-500 block">
                                {isUa ? 'Позначення' : 'Метка'}
                              </span>
                              <div className="min-h-[34px] px-2 rounded-lg bg-[#16161C]/60 border border-[#24242F] flex items-center text-[11px] text-neutral-300 truncate">
                                {row.variant_size || '—'}
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="col-span-5 sm:col-span-5 space-y-0.5">
                          <span className="text-[9.5px] text-neutral-500 block">
                            {isUa ? 'Розмір' : 'Размер'}
                          </span>
                          <input
                            type="text"
                            value={row.variant_size}
                            onChange={(e) =>
                              updateVariantField(
                                row.localId,
                                'variant_size',
                                e.target.value
                              )
                            }
                            placeholder={
                              isUa ? '17 або Універсальний' : '17 или Универсальный'
                            }
                            className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#16161C] border border-[#2E2D38] text-xs text-white"
                          />
                        </div>
                      )}

                      <div className="col-span-2 space-y-0.5">
                        <span className="text-[9.5px] text-neutral-500 block">
                          {isUa ? 'Залишок' : 'Остаток'}
                        </span>
                        <input
                          type="number"
                          min={0}
                          value={row.stock_qty}
                          onChange={(e) =>
                            updateVariantField(
                              row.localId,
                              'stock_qty',
                              e.target.value
                            )
                          }
                          className="w-full min-h-[34px] px-2 rounded-lg bg-[#16161C] border border-[#2E2D38] text-xs text-center text-emerald-300 font-semibold"
                        />
                      </div>

                      <div className="col-span-2 sm:col-span-3 space-y-0.5">
                        <span className="text-[9.5px] text-[#E5C158] block">
                          {isUa ? 'Ціна (грн)' : 'Цена (грн)'}
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.retail_price}
                          onChange={(e) =>
                            updateVariantField(
                              row.localId,
                              'retail_price',
                              e.target.value
                            )
                          }
                          placeholder="грн"
                          className="w-full min-h-[34px] px-2 rounded-lg bg-[#16161C] border border-[#E5C158]/35 text-xs font-semibold text-[#F8E3BA]"
                        />
                      </div>

                      <div className="col-span-1 flex items-end justify-center pt-3">
                        <button
                          type="button"
                          disabled={variants.length <= 1}
                          onClick={() => removeVariantRow(row.localId)}
                          title={isUa ? 'Видалити рядок' : 'Удалить строку'}
                          className="min-h-[34px] px-1.5 rounded-lg text-neutral-500 hover:text-rose-400 disabled:opacity-25"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isAdjustableCat && (
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-neutral-400">
                        <span>
                          {isUa ? 'У картці та кошику:' : 'В карточке и корзине:'}{' '}
                          <strong className="text-[#F8E3BA]">
                            {row.variant_size || '—'}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateVariantField(
                              row.localId,
                              'length_mode',
                              row.length_mode === 'adjustable'
                                ? 'fixed'
                                : 'adjustable'
                            )
                          }
                          className="text-[#E5C158] hover:underline"
                        >
                          {row.length_mode === 'adjustable'
                            ? isUa
                              ? 'Зробити фіксованою'
                              : 'Сделать фиксированной'
                            : isUa
                              ? '+ Додати подовжувач'
                              : '+ Добавить удлинитель'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Collapsible Optional Cost & Accounting Block */}
            <div className="rounded-2xl bg-[#101015] border border-[#262530] overflow-hidden">
              <button
                type="button"
                onClick={() => setCostSectionOpen((v) => !v)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-neutral-300 hover:text-white transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <span>
                    {isUa
                      ? 'Собівартість / облік (необов’язково)'
                      : 'Себестоимость / учёт (необязательно)'}
                  </span>
                  {(defaultPurchase || brandName || modelCode) && (
                    <span className="px-1.5 py-0.5 rounded-md bg-[#2B2212] text-[10px] text-[#F5DC93]">
                      {isUa ? 'заповнено' : 'заполнено'}
                    </span>
                  )}
                </span>
                {costSectionOpen ? (
                  <ChevronUp className="w-4 h-4 text-neutral-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-neutral-400" />
                )}
              </button>

              {costSectionOpen && (
                <div className="p-3.5 pt-1 border-t border-[#24232D] grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] text-neutral-400">
                      {isUa
                        ? 'Закупівельна ціна (грн, необов’язково)'
                        : 'Закупочная цена (грн, необязательно)'}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={defaultPurchase}
                      onChange={(e) => {
                        setDefaultPurchase(e.target.value);
                        const nextR = calcRetailPrice(
                          e.target.value,
                          defaultMarkup
                        );
                        if (nextR) setDefaultRetail(nextR);
                      }}
                      placeholder="—"
                      className="w-full min-h-[36px] px-3 rounded-xl bg-[#16161C] border border-[#2E2D38] text-xs text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-neutral-400">
                      {isUa ? 'Націнка (%)' : 'Наценка (%)'}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={defaultMarkup}
                      onChange={(e) => {
                        setDefaultMarkup(e.target.value);
                        const nextR = calcRetailPrice(
                          defaultPurchase,
                          e.target.value
                        );
                        if (nextR) setDefaultRetail(nextR);
                      }}
                      placeholder="150"
                      className="w-full min-h-[36px] px-3 rounded-xl bg-[#16161C] border border-[#2E2D38] text-xs text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-neutral-400">
                      {isUa
                        ? 'Постачальник / бренд (необов’язково)'
                        : 'Поставщик / бренд (необязательно)'}
                    </label>
                    <input
                      type="text"
                      value={brandName}
                      onChange={(e) => setBrandName(e.target.value)}
                      placeholder="Xuping"
                      className="w-full min-h-[36px] px-3 rounded-xl bg-[#16161C] border border-[#2E2D38] text-xs text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-neutral-400">
                      {isUa
                        ? 'Артикул постачальника (необов’язково)'
                        : 'Артикул поставщика (необязательно)'}
                    </label>
                    <input
                      type="text"
                      value={modelCode}
                      onChange={(e) => setModelCode(e.target.value)}
                      placeholder="—"
                      className="w-full min-h-[36px] px-3 rounded-xl bg-[#16161C] border border-[#2E2D38] font-mono text-xs text-white"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Submit Button */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-[#24232D]">
              <div className="text-[11px] text-neutral-400">
                {selectedCatalogPhoto || selectedArPhoto ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-300">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>
                      {isUa
                        ? `Вітрина: ${selectedCatalogPhoto ? 'обрано' : 'ні'} · AR-фото: ${selectedArPhoto ? 'обрано' : 'ні'}`
                        : `Витрина: ${selectedCatalogPhoto ? 'выбрано' : 'нет'} · AR-фото: ${selectedArPhoto ? 'выбрано' : 'нет'}`}
                    </span>
                  </span>
                ) : (
                  <span>
                    {isUa
                      ? 'Можна зберегти і без фото та додати їх пізніше в «Товари».'
                      : 'Можно сохранить и без фото, добавив их позже в «Товары».'}
                  </span>
                )}
              </div>

              <button
                type="submit"
                disabled={saving || isDuplicateSku}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[46px] px-6 rounded-2xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-sm font-semibold disabled:opacity-50 transition-colors"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>
                      {saveStepLabel ||
                        (isUa ? 'Збереження...' : 'Сохранение...')}
                    </span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>
                      {isUa ? 'Зберегти товар у каталог' : 'Сохранить товар в каталог'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Floating Save Status Pop-up Toast */}
      {saveToast && (
        <div
          role="alert"
          aria-live="assertive"
          className={`fixed bottom-5 right-4 left-4 sm:left-auto sm:w-[420px] z-[80] rounded-2xl border-2 p-4 shadow-2xl backdrop-blur-md flex items-start gap-3 transition-all ${
            saveToast.type === 'success'
              ? 'bg-emerald-950/95 border-emerald-400/80 text-emerald-50'
              : 'bg-rose-950/95 border-rose-400/85 text-rose-50'
          }`}
        >
          {saveToast.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-rose-300 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <p className="text-xs sm:text-sm font-semibold leading-snug break-words">
              {saveToast.title}
            </p>
            {saveToast.details && (
              <p className="text-[11px] opacity-85 mt-0.5 leading-snug break-words">
                {saveToast.details}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSaveToast(null)}
            aria-label={isUa ? 'Закрити сповіщення' : 'Закрыть уведомление'}
            className="w-6 h-6 rounded-lg hover:bg-white/10 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
