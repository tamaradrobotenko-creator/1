import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  Edit3,
  ImagePlus,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { STUDIO_MODEL_IMAGES } from '../data/catalog';
import { localizeJewelryText } from '../lib/i18n';
import { SUPABASE_MEDIA_BUCKET, supabase } from '../lib/supabase';
import {
  applyPerspectiveTiltToSprite,
  autoNormalizeBraceletSprite,
  autoNormalizeChainSprite,
  enhanceJewelrySprite,
  redrapeChainSpriteFromUrl,
  removeBackgroundFast,
  SpriteMetalTone,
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
  getProductCalibrationLocal,
  saveProductCalibrationLocal,
  SpriteCalibrationValues,
} from '../utils/spriteCalibration';
import { SpritePromptVaultPanel } from './SpritePromptVaultPanel';
import {
  buildVariantSku,
  ensureUniqueSku,
  findDuplicateSkuMatch,
  generateStructuredSku,
  matchesSkuOrTextSearch,
  normalizeSkuCode,
  normalizeSkuSearchKey,
  sanitizeVariantSize,
  validateStructuredSku,
} from '../utils/sku';

type SpritePreviewBgMode = 'checker' | 'light' | 'dark' | 'model';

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

function inferMetalToneFromCoating(coatingVal: string): SpriteMetalTone {
  const c = (coatingVal || '').toLowerCase();
  if (/ро\s*585|розов|rose|медн/i.test(c)) return 'rose_gold';
  if (/родий|серебр|сталь|бел/i.test(c)) return 'silver';
  if (/биколор|комбин|mixed/i.test(c)) return 'mixed';
  return 'yellow_gold';
}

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

const SUPABASE_EDIT_PERMISSIONS_SQL = `-- Используйте полную RBAC-миграцию: supabase/migrations/20261217_rbac_roles_and_rls.sql
-- (или скопируйте её во вкладке «Роли и доступ»)
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "products_staff_insert" ON public.products;
CREATE POLICY "products_staff_insert"
  ON public.products FOR INSERT TO authenticated
  WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS "products_staff_update" ON public.products;
CREATE POLICY "products_staff_update"
  ON public.products FOR UPDATE TO authenticated
  USING (public.is_staff()) WITH CHECK (public.is_staff());
DROP POLICY IF EXISTS "products_admin_delete" ON public.products;
CREATE POLICY "products_admin_delete"
  ON public.products FOR DELETE TO authenticated
  USING (public.is_admin());`;

interface DbVariantRow {
  id: string;
  product_id: string;
  variant_size: string;
  variant_sku?: string | null;
  purchase_price?: number | null;
  markup_percent?: number | null;
  retail_price?: number | null;
  stock_qty?: number | null;
}

interface DbProductRow {
  id: string;
  our_sku: string;
  supplier_name?: string | null;
  supplier_sku?: string | null;
  supplier_url?: string | null;
  category: string;
  name_ru: string;
  name_ua?: string | null;
  coating?: string | null;
  material?: string | null;
  insert_stone?: string | null;
  width_mm?: number | null;
  height_mm?: number | null;
  weight_g?: number | null;
  catalog_image_url?: string | null;
  tryon_sprite_url?: string | null;
  anchor_x?: number | null;
  anchor_y?: number | null;
  default_scale?: number | null;
  base_angle_deg?: number | null;
  fit_offset_x?: number | null;
  fit_offset_y?: number | null;
  created_at?: string | null;
  product_variants?: DbVariantRow[];
}

interface EditableVariant {
  localId: string;
  dbId: string | null;
  variant_size: string;
  purchase_price: string;
  markup_percent: string;
  retail_price: string;
  stock_qty: string;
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

function formatSupabaseError(stage: string, err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as {
      message?: unknown;
      details?: unknown;
      hint?: unknown;
    };
    const parts = [
      typeof e.message === 'string' && e.message.trim() ? e.message.trim() : null,
      typeof e.details === 'string' && e.details.trim() ? e.details.trim() : null,
      typeof e.hint === 'string' && e.hint.trim()
        ? `Подсказка: ${e.hint.trim()}`
        : null,
    ].filter(Boolean);
    if (parts.length > 0) {
      return `${stage}: ${parts.join(' · ')}`;
    }
  }
  return `${stage}: ${err instanceof Error ? err.message : String(err)}`;
}

function categoryLabel(raw: string): string {
  const match = CATEGORY_OPTIONS.find(
    (c) => c.value.toLowerCase() === (raw || '').toLowerCase()
  );
  return match ? match.label.split(' (')[0] : raw || 'Без категории';
}

interface AdminCatalogEditorProps {
  canDelete?: boolean;
}

export const AdminCatalogEditor: React.FC<AdminCatalogEditorProps> = ({
  canDelete = true,
}) => {
  const [products, setProducts] = useState<DbProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // List filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  // Selected product for editing (or cloning as a brand-new card)
  const [editingProduct, setEditingProduct] = useState<DbProductRow | null>(null);
  const [isCreatingCopy, setIsCreatingCopy] = useState(false);
  const [copiedFromSku, setCopiedFromSku] = useState<string | null>(null);

  // Editable form state
  const [ourSku, setOurSku] = useState('');
  const [category, setCategory] = useState('earrings');
  const [nameRu, setNameRu] = useState('');
  const [nameUa, setNameUa] = useState('');
  const [coating, setCoating] = useState('');
  const [material, setMaterial] = useState('');
  const [insertStone, setInsertStone] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierSku, setSupplierSku] = useState('');
  const [supplierUrl, setSupplierUrl] = useState('');
  const [widthMm, setWidthMm] = useState('');
  const [heightMm, setHeightMm] = useState('');
  const [weightG, setWeightG] = useState('');
  const [catalogImageUrl, setCatalogImageUrl] = useState('');
  const [tryonSpriteUrl, setTryonSpriteUrl] = useState('');
  const [anchorX, setAnchorX] = useState(0.5);
  const [anchorY, setAnchorY] = useState(0.15);
  const [defaultScale, setDefaultScale] = useState(1);
  const [baseAngleDeg, setBaseAngleDeg] = useState(0);
  const [tiltXDeg, setTiltXDeg] = useState(0);
  const [tiltYDeg, setTiltYDeg] = useState(0);
  const [fitOffsetX, setFitOffsetX] = useState(0);
  const [fitOffsetY, setFitOffsetY] = useState(0);
  const [previewChainLengthCm, setPreviewChainLengthCm] = useState<number>(45);
  const [redrapedPreviewUrl, setRedrapedPreviewUrl] = useState<string | null>(
    null
  );
  const [spriteBgMode, setSpriteBgMode] =
    useState<SpritePreviewBgMode>('checker');

  // Variants
  const [variants, setVariants] = useState<EditableVariant[]>([]);
  const [deletedVariantIds, setDeletedVariantIds] = useState<string[]>([]);

  // Local pending media replacements
  const [newCatalogFile, setNewCatalogFile] = useState<File | null>(null);
  const [newCatalogPreview, setNewCatalogPreview] = useState<string | null>(null);
  const [newSpriteBlob, setNewSpriteBlob] = useState<Blob | null>(null);
  const [newSpritePreview, setNewSpritePreview] = useState<string | null>(null);
  const [removeBgOnSpriteUpload, setRemoveBgOnSpriteUpload] = useState(true);
  const [enhanceSpriteOnUpload, setEnhanceSpriteOnUpload] = useState(true);
  const [processingSprite, setProcessingSprite] = useState(false);

  // Save / Delete UI state
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    text: string;
    showSqlHint?: boolean;
  } | null>(null);
  const [copiedSql, setCopiedSql] = useState(false);

  const catalogInputRef = useRef<HTMLInputElement | null>(null);
  const spriteInputRef = useRef<HTMLInputElement | null>(null);
  const anchorBoxRef = useRef<HTMLDivElement | null>(null);
  const isDraggingAnchorRef = useRef(false);
  const previewUrlsRef = useRef<string[]>([]);

  const revokeTempPreviews = useCallback(() => {
    for (const url of previewUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    previewUrlsRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      revokeTempPreviews();
    };
  }, [revokeTempPreviews]);

  const fetchProducts = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      // Load directly from products + product_variants so every editable column is present
      let { data, error } = await supabase
        .from('products')
        .select('*, product_variants(*)')
        .order('created_at', { ascending: false });

      if (error && /created_at/i.test(error.message || '')) {
        const retry = await supabase
          .from('products')
          .select('*, product_variants(*)')
          .order('our_sku', { ascending: true });
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        throw error;
      }

      setProducts((data as DbProductRow[]) || []);
    } catch (err) {
      setLoadError(formatSupabaseError('Загрузка товаров', err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchProducts();
  }, [fetchProducts]);

  const populateEditorFieldsFromProduct = (
    product: DbProductRow,
    options?: { asDuplicate?: boolean }
  ) => {
    const asDuplicate = Boolean(options?.asDuplicate);
    revokeTempPreviews();
    setEditingProduct(product);
    setIsCreatingCopy(asDuplicate);
    setCopiedFromSku(asDuplicate ? product.our_sku || null : null);

    const dbVariants = product.product_variants || [];
    const existingSkus = products.map((p) => p.our_sku);
    const nextSku = asDuplicate
      ? generateStructuredSku({
          category: product.category || 'earrings',
          coating: product.coating || '',
          supplierSku: product.supplier_sku || '',
          sizes: dbVariants.map((v) => v.variant_size),
          existingSkus,
        })
      : product.our_sku || '';

    setOurSku(nextSku);
    setCategory(product.category || 'earrings');
    setNameRu(product.name_ru || '');
    setNameUa(product.name_ua || '');
    setCoating(product.coating || '');
    setMaterial(product.material || 'Медицинский сплав');
    setInsertStone(product.insert_stone || '');
    setSupplierName(product.supplier_name || '');
    setSupplierSku(product.supplier_sku || '');
    setSupplierUrl(product.supplier_url || '');
    setWidthMm(
      product.width_mm !== null && product.width_mm !== undefined
        ? String(product.width_mm)
        : ''
    );
    setHeightMm(
      product.height_mm !== null && product.height_mm !== undefined
        ? String(product.height_mm)
        : ''
    );
    setWeightG(
      product.weight_g !== null && product.weight_g !== undefined
        ? String(product.weight_g)
        : ''
    );
    setCatalogImageUrl(product.catalog_image_url || '');
    setTryonSpriteUrl(product.tryon_sprite_url || '');
    const localCal = getProductCalibrationLocal(product.our_sku || '');
    const catDefaults = getDefaultSpriteCalibration(product.category || 'earrings');
    setAnchorX(
      typeof product.anchor_x === 'number' && Number.isFinite(product.anchor_x)
        ? product.anchor_x
        : typeof localCal?.anchorX === 'number'
          ? localCal.anchorX
          : catDefaults.anchorX
    );
    setAnchorY(
      typeof product.anchor_y === 'number' && Number.isFinite(product.anchor_y)
        ? product.anchor_y
        : typeof localCal?.anchorY === 'number'
          ? localCal.anchorY
          : catDefaults.anchorY
    );
    setDefaultScale(
      typeof product.default_scale === 'number' &&
        Number.isFinite(product.default_scale) &&
        product.default_scale > 0
        ? product.default_scale
        : typeof localCal?.defaultScale === 'number' && localCal.defaultScale > 0
          ? localCal.defaultScale
          : 1
    );
    setBaseAngleDeg(
      typeof product.base_angle_deg === 'number' &&
        Number.isFinite(product.base_angle_deg)
        ? product.base_angle_deg
        : typeof localCal?.baseAngleDeg === 'number'
          ? localCal.baseAngleDeg
          : 0
    );
    setFitOffsetX(
      typeof product.fit_offset_x === 'number' &&
        Number.isFinite(product.fit_offset_x)
        ? product.fit_offset_x
        : typeof localCal?.fitOffsetX === 'number'
          ? localCal.fitOffsetX
          : 0
    );
    setFitOffsetY(
      typeof product.fit_offset_y === 'number' &&
        Number.isFinite(product.fit_offset_y)
        ? product.fit_offset_y
        : typeof localCal?.fitOffsetY === 'number'
          ? localCal.fitOffsetY
          : 0
    );
    setTiltXDeg(0);
    setTiltYDeg(0);
    setRedrapedPreviewUrl(null);
    // Pre-select first available numeric chain length if present in variants
    const firstChainLen = dbVariants
      .map((v) => parseFloat(String(v.variant_size || '').replace(',', '.')))
      .find((n) => Number.isFinite(n) && n >= 35 && n <= 85);
    setPreviewChainLengthCm(firstChainLen ? Math.round(firstChainLen) : 45);

    setVariants(
      dbVariants.length > 0
        ? dbVariants.map((v, idx) => ({
            localId: asDuplicate
              ? `dup_${idx}_${Date.now()}`
              : v.id || `var_${idx}_${Date.now()}`,
            dbId: asDuplicate ? null : v.id || null,
            variant_size: v.variant_size || 'Универсальный',
            purchase_price:
              v.purchase_price !== null && v.purchase_price !== undefined
                ? String(v.purchase_price)
                : '0',
            markup_percent:
              v.markup_percent !== null && v.markup_percent !== undefined
                ? String(v.markup_percent)
                : '150',
            retail_price:
              v.retail_price !== null && v.retail_price !== undefined
                ? String(v.retail_price)
                : '0',
            stock_qty:
              v.stock_qty !== null && v.stock_qty !== undefined
                ? String(v.stock_qty)
                : '0',
          }))
        : [
            {
              localId: `new_${Date.now()}`,
              dbId: null,
              variant_size: 'Универсальный',
              purchase_price: '0',
              markup_percent: '150',
              retail_price: '0',
              stock_qty: '1',
            },
          ]
    );
    setDeletedVariantIds([]);
    setNewCatalogFile(null);
    setNewCatalogPreview(null);
    setNewSpriteBlob(null);
    setNewSpritePreview(null);
    setConfirmDeleteOpen(false);
    setStatusBanner(
      asDuplicate
        ? {
            type: 'success',
            text: `Создан черновик копии из ${product.our_sku} с новым уникальным артикулом ${nextSku}. Измените размер, покрытие или название и нажмите «Создать копию».`,
          }
        : null
    );
  };

  const openEditorForProduct = (product: DbProductRow) => {
    populateEditorFieldsFromProduct(product, { asDuplicate: false });
  };

  const openDuplicateForProduct = (product: DbProductRow) => {
    populateEditorFieldsFromProduct(product, { asDuplicate: true });
  };

  const closeEditor = () => {
    revokeTempPreviews();
    setEditingProduct(null);
    setIsCreatingCopy(false);
    setCopiedFromSku(null);
    setConfirmDeleteOpen(false);
    setStatusBanner(null);
  };

  const handleCatalogFileSelected = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const url = URL.createObjectURL(file);
    previewUrlsRef.current.push(url);
    setNewCatalogFile(file);
    setNewCatalogPreview(url);
  };

  const handleSpriteFileSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessingSprite(true);
    setStatusBanner(null);
    setTiltXDeg(0);
    setTiltYDeg(0);
    try {
      let resultBlob: Blob = file;
      const isAlreadyPng =
        file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
      if (removeBgOnSpriteUpload) {
        const noBg = await removeBackgroundFast(file);
        resultBlob = await trimTransparentPng(noBg);
      } else if (isAlreadyPng) {
        resultBlob = await trimTransparentPng(file, false);
      }

      if (enhanceSpriteOnUpload) {
        resultBlob = await enhanceJewelrySprite(resultBlob, {
          metalTone: inferMetalToneFromCoating(coating),
          hasStones: !/без\s*(камн|встав)|нет|none/i.test(insertStone || ''),
        });
      }

      if (category === 'bracelet') {
        const normalized = await autoNormalizeBraceletSprite(resultBlob, 0);
        resultBlob = normalized.blob;
        setBaseAngleDeg(0);
        setAnchorX(0.5);
        setAnchorY(0.5);
      } else if (category === 'chain' || category === 'chains') {
        const normalizedChain = await autoNormalizeChainSprite(resultBlob);
        resultBlob = normalizedChain.blob;
        setAnchorX(normalizedChain.anchorX);
        setAnchorY(normalizedChain.anchorY);
        if (normalizedChain.isLikelyCoiled) {
          setStatusBanner({
            type: 'success',
            text: 'Мелкие обрывки цепочки очищены. Если фото слишком свёрнуто для примерки, нажмите «Отключить AR» ниже.',
          });
        }
      }

      const url = URL.createObjectURL(resultBlob);
      previewUrlsRef.current.push(url);
      setNewSpriteBlob(resultBlob);
      setNewSpritePreview(url);
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: `Не удалось обработать AR-спрайт: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
    } finally {
      setProcessingSprite(false);
    }
  };

  const handleEnhanceCurrentSprite = async () => {
    const srcUrl = newSpritePreview || tryonSpriteUrl;
    if (!srcUrl) return;
    setProcessingSprite(true);
    setStatusBanner(null);
    try {
      let sourceBlob: Blob;
      if (newSpriteBlob) {
        sourceBlob = newSpriteBlob;
      } else {
        const resp = await fetch(srcUrl);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        sourceBlob = await resp.blob();
      }
      const cleaned = await trimTransparentPng(sourceBlob, true);
      const enhanced = await enhanceJewelrySprite(cleaned, {
        metalTone: inferMetalToneFromCoating(coating),
        hasStones: !/без\s*(камн|встав)|нет|none/i.test(insertStone || ''),
      });
      const url = URL.createObjectURL(enhanced);
      previewUrlsRef.current.push(url);
      setNewSpriteBlob(enhanced);
      setNewSpritePreview(url);
      setStatusBanner({
        type: 'success',
        text: 'Края деконтаминированы, свет и резкость усилены. Нажмите «Сохранить изменения».',
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: `Не удалось улучшить спрайт: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
    } finally {
      setProcessingSprite(false);
    }
  };

  const handleNormalizeCurrentBraceletSprite = async () => {
    const srcUrl = newSpritePreview || tryonSpriteUrl;
    if (!srcUrl) return;
    setProcessingSprite(true);
    setStatusBanner(null);
    try {
      let sourceBlob: Blob;
      if (newSpriteBlob) {
        sourceBlob = newSpriteBlob;
      } else {
        const resp = await fetch(srcUrl);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        sourceBlob = await resp.blob();
      }
      const normalized = await autoNormalizeBraceletSprite(
        sourceBlob,
        baseAngleDeg
      );
      const url = URL.createObjectURL(normalized.blob);
      previewUrlsRef.current.push(url);
      setNewSpriteBlob(normalized.blob);
      setNewSpritePreview(url);
      setBaseAngleDeg(0);
      setTiltXDeg(0);
      setTiltYDeg(0);
      setAnchorX(0.5);
      setAnchorY(0.5);
      setStatusBanner({
        type: 'success',
        text: 'Спрайт браслета выровнен в дугу (0°). Нажмите «Сохранить изменения».',
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        text: `Не удалось выровнять спрайт: ${
          err instanceof Error ? err.message : String(err)
        }`,
      });
    } finally {
      setProcessingSprite(false);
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

      const scaleFactor = Math.min(1.4, Math.max(0.5, defaultScale));
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (clientX - cx) / scaleFactor;
      const dy = (clientY - cy) / scaleFactor;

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
    [baseAngleDeg, defaultScale]
  );

  const handleAnchorPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    isDraggingAnchorRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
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

  const updateVariantField = (
    localId: string,
    field: keyof EditableVariant,
    value: string
  ) => {
    setVariants((prev) =>
      prev.map((row) => {
        if (row.localId !== localId) return row;
        const next = { ...row, [field]: value };
        if (field === 'purchase_price' || field === 'markup_percent') {
          const purchase = parseOptionalNumber(next.purchase_price);
          const markup = parseOptionalNumber(next.markup_percent);
          if (purchase !== null && purchase > 0 && markup !== null) {
            next.retail_price = String(
              Math.round((purchase * (1 + markup / 100)) / 10) * 10
            );
          }
        }
        return next;
      })
    );
  };

  const addVariantRow = () => {
    const last = variants[variants.length - 1];
    setVariants((prev) => [
      ...prev,
      {
        localId: `new_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        dbId: null,
        variant_size: '',
        purchase_price: last?.purchase_price ?? '0',
        markup_percent: last?.markup_percent ?? '150',
        retail_price: last?.retail_price ?? '0',
        stock_qty: '1',
      },
    ]);
  };

  const removeVariantRow = (row: EditableVariant) => {
    if (row.dbId) {
      setDeletedVariantIds((prev) => [...prev, row.dbId!]);
    }
    setVariants((prev) => prev.filter((v) => v.localId !== row.localId));
  };

  const skuValidation = useMemo(() => validateStructuredSku(ourSku), [ourSku]);
  const duplicateSkuProduct = useMemo(
    () =>
      findDuplicateSkuMatch(
        ourSku,
        products,
        isCreatingCopy ? null : editingProduct?.id ?? null
      ),
    [ourSku, products, isCreatingCopy, editingProduct]
  );

  const handleGenerateStructuredSkuForEditor = (forceNewModelCode = false) => {
    const excludeId = isCreatingCopy ? null : editingProduct?.id ?? null;
    const otherSkus = products
      .filter((p) => !excludeId || p.id !== excludeId)
      .map((p) => p.our_sku);
    const generated = generateStructuredSku({
      category,
      coating,
      supplierSku,
      nameRu,
      nameUa,
      supplierUrl,
      sizes: variants.map((v) => v.variant_size),
      existingSkus: otherSkus,
      forceNewModelCode,
    });
    setOurSku(generated);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;

    const skuCheck = validateStructuredSku(ourSku);
    const cleanSku = skuCheck.normalized;
    const cleanNameRu = nameRu.trim();
    if (!skuCheck.valid || !cleanSku) {
      setStatusBanner({
        type: 'error',
        text: skuCheck.error || 'Укажите корректный артикул (our_sku).',
      });
      return;
    }
    if (!cleanNameRu) {
      setStatusBanner({
        type: 'error',
        text: 'Укажите название товара на русском.',
      });
      return;
    }

    const localDup = findDuplicateSkuMatch(
      cleanSku,
      products,
      isCreatingCopy ? null : editingProduct.id
    );
    if (localDup) {
      setStatusBanner({
        type: 'error',
        text: `Артикул ${cleanSku} уже занят товаром «${localDup.name_ru}» (${localDup.our_sku}). Нажмите «Авто SKU», чтобы подобрать свободный артикул.`,
      });
      return;
    }

    const cleanedVariants = variants
      .map((v) => ({
        ...v,
        variant_size: sanitizeVariantSize(v.variant_size),
      }))
      .filter((v, idx, arr) => {
        const key = v.variant_size.toLowerCase();
        return (
          arr.findIndex((x) => x.variant_size.toLowerCase() === key) === idx
        );
      });

    if (cleanedVariants.length === 0) {
      setStatusBanner({
        type: 'error',
        text: 'Добавьте хотя бы один размер/вариант товара.',
      });
      return;
    }

    setIsSaving(true);
    setStatusBanner(null);

    try {
      // Server-side duplicate guard in Supabase before writing
      const { data: existingRows } = await supabase
        .from('products')
        .select('id, our_sku, name_ru');
      if (Array.isArray(existingRows)) {
        const targetKey = normalizeSkuSearchKey(cleanSku);
        const remoteDup = existingRows.find(
          (row: { id: string; our_sku: string; name_ru?: string | null }) =>
            (isCreatingCopy || row.id !== editingProduct.id) &&
            normalizeSkuSearchKey(row.our_sku) === targetKey
        );
        if (remoteDup) {
          throw new Error(
            `Артикул ${cleanSku} уже существует в базе у товара «${remoteDup.name_ru || remoteDup.our_sku}» (${remoteDup.our_sku}). Подберите свободный артикул.`
          );
        }
      }
      const safeSkuFile = cleanSku.replace(/[^a-zA-Z0-9_-]/g, '_');
      const stamp = Date.now();

      let finalCatalogUrl = catalogImageUrl.trim() || null;
      let finalSpriteUrl = tryonSpriteUrl.trim() || null;

      // 1. Upload replacement catalog photo if selected
      if (newCatalogFile) {
        const extMatch = newCatalogFile.name.match(/\.[a-zA-Z0-9]+$/);
        const safeExt = extMatch ? extMatch[0].toLowerCase() : '.jpg';
        const catalogPath = `catalog/${safeSkuFile}_catalog_${stamp}${safeExt}`;
        const { error: catErr } = await supabase.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .upload(catalogPath, newCatalogFile, {
            contentType: newCatalogFile.type || 'image/jpeg',
            upsert: true,
          });
        if (catErr) {
          throw new Error(
            formatSupabaseError('Загрузка фото витрины (Storage)', catErr)
          );
        }
        finalCatalogUrl = supabase.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .getPublicUrl(catalogPath).data.publicUrl;
      }

      // 2. Upload replacement AR sprite PNG if selected/processed OR if perspective tilt X/Y needs baking
      const needsTiltBake =
        Math.abs(tiltXDeg) >= 0.5 || Math.abs(tiltYDeg) >= 0.5;
      let spriteBlobToUpload: Blob | null = newSpriteBlob;
      if (!spriteBlobToUpload && needsTiltBake && finalSpriteUrl) {
        const resp = await fetch(finalSpriteUrl);
        if (resp.ok) {
          spriteBlobToUpload = await resp.blob();
        }
      }

      if (spriteBlobToUpload) {
        const preparedSpriteBlob = needsTiltBake
          ? await applyPerspectiveTiltToSprite(spriteBlobToUpload, {
              tiltXDeg,
              tiltYDeg,
            })
          : spriteBlobToUpload;

        const spritePath = `sprites/${safeSkuFile}_ar_${stamp}.png`;
        const { error: spriteErr } = await supabase.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .upload(spritePath, preparedSpriteBlob, {
            contentType: 'image/png',
            upsert: true,
          });
        if (spriteErr) {
          throw new Error(
            formatSupabaseError('Загрузка AR-спрайта (Storage)', spriteErr)
          );
        }
        finalSpriteUrl = supabase.storage
          .from(SUPABASE_MEDIA_BUCKET)
          .getPublicUrl(spritePath).data.publicUrl;
        setTiltXDeg(0);
        setTiltYDeg(0);
      }

      // 3. Update products record by id
      const cleanCoating = coating.trim() || null;
      const cleanMaterial = material.trim() || 'Медицинский сплав';
      const cleanStone = insertStone.trim() || 'Без камней';
      const corePayload: Record<string, unknown> = {
        our_sku: cleanSku,
        supplier_name: supplierName.trim() || 'Другой',
        supplier_sku: supplierSku.trim(),
        supplier_url: supplierUrl.trim() || null,
        category: category.trim() || 'earrings',
        name_ru: cleanNameRu,
        name_ua:
          nameUa.trim() || localizeJewelryText(cleanNameRu, 'UA') || cleanNameRu,
        coating: cleanCoating,
        material: cleanMaterial,
        insert_stone: cleanStone,
        width_mm: parseOptionalNumber(widthMm),
        height_mm: parseOptionalNumber(heightMm),
        weight_g: parseOptionalNumber(weightG),
        anchor_x: Number(anchorX.toFixed(3)),
        anchor_y: Number(anchorY.toFixed(3)),
        catalog_image_url: finalCatalogUrl,
        tryon_sprite_url: finalSpriteUrl,
      };

      const extendedPayload: Record<string, unknown> = {
        ...corePayload,
        coating_ua: cleanCoating ? localizeJewelryText(cleanCoating, 'UA') : null,
        material_ua: localizeJewelryText(cleanMaterial, 'UA'),
        insert_stone_ua: localizeJewelryText(cleanStone, 'UA'),
        default_scale: Number(defaultScale.toFixed(2)),
        base_angle_deg: Math.round(baseAngleDeg),
        fit_offset_x: Number(fitOffsetX.toFixed(1)),
        fit_offset_y: Number(fitOffsetY.toFixed(1)),
      };

      // 3. Insert new product (duplicate mode) OR update existing products record by id
      let savedProductId = editingProduct.id;
      let prodErr: { code?: string; message?: string; details?: string; hint?: string } | null =
        null;

      if (isCreatingCopy) {
        const runInsert = async (payload: Record<string, unknown>) =>
          supabase.from('products').insert(payload).select('id').single();

        let insRes = await runInsert(extendedPayload);
        prodErr = insRes.error;
        if (
          prodErr &&
          /coating_ua|material_ua|insert_stone_ua|base_angle_deg|default_scale|fit_offset_x|fit_offset_y|PGRST204|42703/i.test(
            `${prodErr.code ?? ''} ${prodErr.message ?? ''}`
          )
        ) {
          insRes = await runInsert({
            ...corePayload,
            default_scale: Number(defaultScale.toFixed(2)),
            base_angle_deg: Math.round(baseAngleDeg),
          });
          prodErr = insRes.error;
          if (
            prodErr &&
            /base_angle_deg|default_scale|PGRST204|42703/i.test(
              `${prodErr.code ?? ''} ${prodErr.message ?? ''}`
            )
          ) {
            insRes = await runInsert(corePayload);
            prodErr = insRes.error;
          }
        }
        if (prodErr) {
          throw new Error(formatSupabaseError('Создание копии в products', prodErr));
        }
        if (!insRes.data?.id) {
          throw new Error(
            'Создание копии в products: не получен ID новой карточки.'
          );
        }
        savedProductId = insRes.data.id as string;
      } else {
        let updRes = await supabase
          .from('products')
          .update(extendedPayload)
          .eq('id', editingProduct.id);
        prodErr = updRes.error;

        // Graceful fallback if optional columns are absent
        if (
          prodErr &&
          /coating_ua|material_ua|insert_stone_ua|base_angle_deg|default_scale|fit_offset_x|fit_offset_y|PGRST204|42703/i.test(
            `${prodErr.code ?? ''} ${prodErr.message ?? ''}`
          )
        ) {
          const retryScaleOnly = await supabase
            .from('products')
            .update({
              ...corePayload,
              default_scale: Number(defaultScale.toFixed(2)),
              base_angle_deg: Math.round(baseAngleDeg),
            })
            .eq('id', editingProduct.id);
          prodErr = retryScaleOnly.error;

          if (
            prodErr &&
            /base_angle_deg|default_scale|PGRST204|42703/i.test(
              `${prodErr.code ?? ''} ${prodErr.message ?? ''}`
            )
          ) {
            const retry = await supabase
              .from('products')
              .update(corePayload)
              .eq('id', editingProduct.id);
            prodErr = retry.error;
          }
        }

        if (prodErr) {
          throw new Error(formatSupabaseError('Обновление products', prodErr));
        }
      }

      // Persist sprite calibration locally so fit offsets & scale always survive across sessions
      saveProductCalibrationLocal(cleanSku, {
        anchorX,
        anchorY,
        baseAngleDeg,
        defaultScale,
        fitOffsetX,
        fitOffsetY,
      });

      // 4. Delete removed variants if any (only in edit mode and when caller has delete rights)
      if (canDelete && !isCreatingCopy && deletedVariantIds.length > 0) {
        const { error: delVarErr } = await supabase
          .from('product_variants')
          .delete()
          .in('id', deletedVariantIds);
        if (delVarErr) {
          throw new Error(
            formatSupabaseError('Удаление старых размеров', delVarErr)
          );
        }
      }

      // 5. Save variants with structured variant_sku
      for (const v of cleanedVariants) {
        const payload = {
          product_id: savedProductId,
          variant_size: v.variant_size,
          variant_sku: buildVariantSku(cleanSku, v.variant_size),
          purchase_price: parseNumberOr(v.purchase_price, 0),
          markup_percent: parseNumberOr(v.markup_percent, 150),
          retail_price: parseNumberOr(v.retail_price, 0),
          stock_qty: Math.max(0, Math.round(parseNumberOr(v.stock_qty, 0))),
        };

        if (!isCreatingCopy && v.dbId) {
          const { error: updErr } = await supabase
            .from('product_variants')
            .update(payload)
            .eq('id', v.dbId);
          if (updErr) {
            throw new Error(
              formatSupabaseError(
                `Обновление размера «${v.variant_size}»`,
                updErr
              )
            );
          }
        } else {
          const { error: insErr } = await supabase
            .from('product_variants')
            .upsert([payload], { onConflict: 'product_id,variant_size' });
          if (insErr) {
            throw new Error(
              formatSupabaseError(
                `Добавление размера «${v.variant_size}»`,
                insErr
              )
            );
          }
        }
      }

      const wasCopy = isCreatingCopy;
      // Refresh local list and update current editor URLs
      setCatalogImageUrl(finalCatalogUrl || '');
      setTryonSpriteUrl(finalSpriteUrl || '');
      setNewCatalogFile(null);
      setNewCatalogPreview(null);
      setNewSpriteBlob(null);
      setNewSpritePreview(null);
      setDeletedVariantIds([]);

      await fetchProducts();

      // Reload fresh product row into editor so variant IDs stay synced
      const { data: refreshed } = await supabase
        .from('products')
        .select('*, product_variants(*)')
        .eq('id', savedProductId)
        .single();
      if (refreshed) {
        openEditorForProduct(refreshed as DbProductRow);
      }

      setStatusBanner({
        type: 'success',
        text: wasCopy
          ? `Копия карточки «${cleanNameRu}» (${cleanSku}) успешно создана!`
          : `Карточка «${cleanNameRu}» (${cleanSku}) успешно обновлена!`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isRls = /row-level security|permission denied|policy|42501/i.test(
        msg
      );
      setStatusBanner({
        type: 'error',
        text: msg,
        showSqlHint: isRls,
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteProduct = async () => {
    if (!canDelete || !editingProduct) return;
    setIsDeleting(true);
    setStatusBanner(null);
    try {
      // Delete child variants first in case FK doesn't cascade
      await supabase
        .from('product_variants')
        .delete()
        .eq('product_id', editingProduct.id);

      const { error: prodDelErr } = await supabase
        .from('products')
        .delete()
        .eq('id', editingProduct.id);
      if (prodDelErr) {
        throw new Error(formatSupabaseError('Удаление товара', prodDelErr));
      }

      await fetchProducts();
      closeEditor();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isRls = /row-level security|permission denied|policy|42501/i.test(
        msg
      );
      setStatusBanner({
        type: 'error',
        text: msg,
        showSqlHint: isRls,
      });
      setConfirmDeleteOpen(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const availableCategories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of products) {
      const c = (p.category || 'other').toLowerCase();
      counts.set(c, (counts.get(c) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim();
    const scored: Array<{ product: DbProductRow; score: number }> = [];

    for (const p of products) {
      const skus: Array<string | null | undefined> = [p.our_sku, p.supplier_sku];
      for (const v of p.product_variants || []) {
        if (v.variant_sku) skus.push(v.variant_sku);
        if (p.our_sku && v.variant_size) {
          skus.push(buildVariantSku(p.our_sku, v.variant_size));
        }
      }

      const match = q
        ? matchesSkuOrTextSearch(q, {
            skus,
            texts: [
              p.name_ru,
              p.name_ua,
              p.coating,
              p.insert_stone,
              p.supplier_name,
              ...(p.product_variants || []).map((v) => v.variant_size),
            ],
          })
        : { matched: true, score: 0, matchedBySku: false };

      if (!match.matched) continue;

      // Keep category filter unless user is explicitly searching by SKU
      if (
        categoryFilter !== 'ALL' &&
        !match.matchedBySku &&
        (p.category || '').toLowerCase() !== categoryFilter
      ) {
        continue;
      }

      scored.push({ product: p, score: match.score });
    }

    if (q) {
      scored.sort((a, b) => b.score - a.score);
    }

    return scored.map((s) => s.product);
  }, [products, search, categoryFilter]);

  const isChainCategory = category === 'chain' || category === 'chains';
  const activeSpritePreviewUrl = newSpritePreview || tryonSpriteUrl;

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

  useEffect(() => {
    if (
      !editingProduct ||
      !isChainCategory ||
      spriteBgMode !== 'model' ||
      !activeSpritePreviewUrl ||
      !modelNeckLayout
    ) {
      setRedrapedPreviewUrl(null);
      return;
    }
    let cancelled = false;
    void redrapeChainSpriteFromUrl(
      activeSpritePreviewUrl,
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
  }, [
    editingProduct,
    isChainCategory,
    spriteBgMode,
    activeSpritePreviewUrl,
    modelNeckLayout,
  ]);

  const handleResetSpriteCalibration = () => {
    const defaults = getDefaultSpriteCalibration(category);
    setAnchorX(defaults.anchorX);
    setAnchorY(defaults.anchorY);
    setDefaultScale(defaults.defaultScale);
    setBaseAngleDeg(defaults.baseAngleDeg);
    setTiltXDeg(defaults.tiltXDeg);
    setTiltYDeg(defaults.tiltYDeg);
    setFitOffsetX(defaults.fitOffsetX);
    setFitOffsetY(defaults.fitOffsetY);
  };

  const handleApplyPromptCalibration = (
    values: Partial<SpriteCalibrationValues>
  ) => {
    if (typeof values.anchorX === 'number') setAnchorX(values.anchorX);
    if (typeof values.anchorY === 'number') setAnchorY(values.anchorY);
    if (typeof values.baseAngleDeg === 'number')
      setBaseAngleDeg(values.baseAngleDeg);
    if (typeof values.tiltXDeg === 'number') setTiltXDeg(values.tiltXDeg);
    if (typeof values.tiltYDeg === 'number') setTiltYDeg(values.tiltYDeg);
    if (typeof values.defaultScale === 'number')
      setDefaultScale(values.defaultScale);
    if (typeof values.fitOffsetX === 'number') setFitOffsetX(values.fitOffsetX);
    if (typeof values.fitOffsetY === 'number') setFitOffsetY(values.fitOffsetY);
  };

  // === EDIT MODE ===
  if (editingProduct) {
    const activeCatalogPreview = newCatalogPreview || catalogImageUrl;
    const activeSpritePreview = activeSpritePreviewUrl;
    const effectiveModelSpriteSrc =
      isChainCategory && spriteBgMode === 'model' && redrapedPreviewUrl
        ? redrapedPreviewUrl
        : activeSpritePreview;

    return (
      <form
        onSubmit={handleSave}
        className="bg-[#121216] text-neutral-100 rounded-2xl border border-[#2B2A34] p-4 sm:p-5 space-y-5"
      >
        {/* Editor Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#25242E]">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={closeEditor}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[#1C1C23] border border-[#2E2D38] text-xs font-medium text-neutral-200 hover:border-[#E5C158]/60"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>К списку</span>
            </button>
            <div className="min-w-0">
              <div className="text-[11px] font-mono text-[#E5C158] truncate">
                {ourSku || editingProduct.our_sku}
              </div>
              <h2 className="text-sm sm:text-base font-semibold text-[#F5F2EC] truncate">
                {isCreatingCopy
                  ? `Дублирование карточки${copiedFromSku ? ` (из ${copiedFromSku})` : ''}`
                  : 'Редактирование карточки'}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {!isCreatingCopy && (
              <button
                type="button"
                onClick={() => openDuplicateForProduct(editingProduct)}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[#1E1D27] border border-[#E5C158]/40 text-xs font-medium text-[#F5DFB0] hover:border-[#E5C158] hover:bg-[#2A2518] transition-colors"
              >
                <Copy className="w-3.5 h-3.5 text-[#E5C158]" />
                <span>Дублировать карточку</span>
              </button>
            )}

            {canDelete &&
              !isCreatingCopy &&
              (!confirmDeleteOpen ? (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[#24161A] border border-rose-500/35 text-xs text-rose-300 hover:bg-rose-950/60 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Удалить</span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5 bg-[#2B1519] border border-rose-500/60 px-2.5 py-1 rounded-xl">
                  <span className="text-[11px] text-rose-200">Удалить?</span>
                  <button
                    type="button"
                    disabled={isDeleting}
                    onClick={() => void handleDeleteProduct()}
                    className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-semibold disabled:opacity-50"
                  >
                    {isDeleting ? '...' : 'Да'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(false)}
                    className="px-2 py-1 rounded-lg bg-[#1C1C23] text-neutral-300 text-[11px]"
                  >
                    Нет
                  </button>
                </div>
              ))}

            <button
              type="submit"
              disabled={
                isSaving ||
                processingSprite ||
                Boolean(duplicateSkuProduct) ||
                !skuValidation.valid
              }
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs sm:text-sm font-semibold disabled:opacity-50 transition-colors"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>
                {isSaving
                  ? 'Сохранение...'
                  : isCreatingCopy
                    ? 'Создать копию'
                    : 'Сохранить'}
              </span>
            </button>
          </div>
        </div>

        {/* Status Banner */}
        {statusBanner && (
          <div
            className={`rounded-xl p-3.5 text-xs border space-y-2 ${
              statusBanner.type === 'error'
                ? 'bg-[#3A221F]/80 border-rose-400/50 text-rose-100'
                : 'bg-[#17352D]/80 border-[#77C9B2]/50 text-[#CCF6E8]'
            }`}
          >
            <div className="flex items-start gap-2">
              {statusBanner.type === 'error' ? (
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-300 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#77C9B2] mt-0.5" />
              )}
              <span className="leading-relaxed">{statusBanner.text}</span>
            </div>

            {statusBanner.showSqlHint && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(
                      SUPABASE_EDIT_PERMISSIONS_SQL
                    );
                    setCopiedSql(true);
                    setTimeout(() => setCopiedSql(false), 2500);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/40 border border-white/15 text-[11px] text-[#E5C158] hover:border-[#E5C158]"
                >
                  {copiedSql ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#77C9B2]" />
                      <span>SQL для прав UPDATE/DELETE скопирован</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Скопировать SQL для прав UPDATE/DELETE в Supabase</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Two-column layout on desktop */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* LEFT: Main Info & Variants */}
          <div className="lg:col-span-7 space-y-4">
            {/* Core details */}
            <div className="rounded-2xl bg-[#18181F] border border-[#292834] p-4 space-y-3.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#E5C158]">
                Основные данные
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <span className="text-[11px] text-neutral-400 block">
                    Наш артикул (our_sku) *
                  </span>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      required
                      value={ourSku}
                      onChange={(e) => setOurSku(e.target.value.toUpperCase())}
                      onBlur={() => {
                        const cleaned = normalizeSkuCode(ourSku);
                        if (cleaned) setOurSku(cleaned);
                      }}
                      placeholder="CW-93649-45"
                      className={`flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#101015] border text-sm font-mono focus:outline-none ${
                        duplicateSkuProduct || !skuValidation.valid
                          ? 'border-rose-500/70 text-rose-200 focus:border-rose-400'
                          : 'border-[#2C2B37] text-[#F5F2EC] focus:border-[#E5C158]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => handleGenerateStructuredSkuForEditor(false)}
                      title="Сгенерировать компактный артикул [К][П]-[МОДЕЛЬ]-[РАЗМЕР]"
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-[#22212B] border border-[#353442] text-[11px] font-medium text-[#E5C158] hover:border-[#E5C158] shrink-0 transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Авто SKU</span>
                    </button>
                  </div>
                  {duplicateSkuProduct ? (
                    <div className="flex items-center justify-between gap-2 text-[10.5px] text-rose-300 pt-0.5">
                      <span className="truncate">
                        Дубль! Занят товаром «{duplicateSkuProduct.name_ru}»
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const excludeId = isCreatingCopy
                            ? null
                            : editingProduct?.id ?? null;
                          const otherSkus = products
                            .filter((p) => !excludeId || p.id !== excludeId)
                            .map((p) => p.our_sku);
                          setOurSku(ensureUniqueSku(ourSku, otherSkus));
                        }}
                        className="underline text-[#E5C158] shrink-0"
                      >
                        Свободный
                      </button>
                    </div>
                  ) : !skuValidation.valid && skuValidation.error ? (
                    <p className="text-[10.5px] text-rose-300 pt-0.5">
                      {skuValidation.error}
                    </p>
                  ) : !skuValidation.isStandardTemplate && skuValidation.hint ? (
                    <div className="flex items-center justify-between gap-2 text-[10px] text-amber-300/90 pt-0.5">
                      <span className="truncate">
                        Шаблон: [К][П]-[МОДЕЛЬ]-[РАЗМЕР]
                      </span>
                      <button
                        type="button"
                        onClick={() => handleGenerateStructuredSkuForEditor(false)}
                        className="underline text-[#E5C158] shrink-0"
                      >
                        По шаблону
                      </button>
                    </div>
                  ) : (
                    <p className="text-[10px] text-emerald-400/90 pt-0.5">
                      Уникальный SKU по шаблону [К][П]-[МОДЕЛЬ]-[РАЗМЕР]
                    </p>
                  )}
                </div>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-neutral-400">
                    Категория *
                  </span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  >
                    {CATEGORY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-[11px] text-neutral-400">
                  Название (RU) *
                </span>
                <input
                  type="text"
                  required
                  value={nameRu}
                  onChange={(e) => setNameRu(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                />
              </label>

              <label className="space-y-1 block">
                <span className="text-[11px] text-neutral-400">
                  Название (UA)
                </span>
                <input
                  type="text"
                  value={nameUa}
                  onChange={(e) => setNameUa(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                />
              </label>

              <div className="space-y-1.5">
                <span className="text-[11px] text-neutral-400 block">
                  Покрытие
                </span>
                <input
                  type="text"
                  value={coating}
                  onChange={(e) => setCoating(e.target.value)}
                  placeholder="Позолота 18К"
                  className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {COATING_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCoating(preset)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] border transition-colors ${
                        coating === preset
                          ? 'bg-[#E5C158]/20 border-[#E5C158] text-[#E5C158]'
                          : 'bg-[#121218] border-[#2B2A36] text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-[11px] text-neutral-400">Материал</span>
                  <input
                    type="text"
                    value={material}
                    onChange={(e) => setMaterial(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                </label>

                <label className="space-y-1 block">
                  <span className="text-[11px] text-neutral-400">
                    Вставка / камень
                  </span>
                  <input
                    type="text"
                    value={insertStone}
                    onChange={(e) => setInsertStone(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <label className="space-y-1 block">
                  <span className="text-[11px] text-neutral-400">
                    Ширина (мм)
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={widthMm}
                    onChange={(e) => setWidthMm(e.target.value)}
                    placeholder="напр. 12"
                    className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-[11px] text-neutral-400">
                    Высота (мм)
                  </span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={heightMm}
                    onChange={(e) => setHeightMm(e.target.value)}
                    placeholder="напр. 24"
                    className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-[11px] text-neutral-400">Вес (г)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={weightG}
                    onChange={(e) => setWeightG(e.target.value)}
                    placeholder="напр. 4.2"
                    className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="space-y-1 block">
                  <span className="text-[11px] text-neutral-400">Поставщик</span>
                  <input
                    type="text"
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                </label>
                <label className="space-y-1 block">
                  <span className="text-[11px] text-neutral-400">
                    Артикул поставщика
                  </span>
                  <input
                    type="text"
                    value={supplierSku}
                    onChange={(e) => setSupplierSku(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-xs font-mono text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                </label>
              </div>

              <label className="space-y-1 block">
                <span className="text-[11px] text-neutral-400">
                  Ссылка на поставщика
                </span>
                <input
                  type="url"
                  value={supplierUrl}
                  onChange={(e) => setSupplierUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-xl bg-[#101015] border border-[#2C2B37] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                />
              </label>
            </div>

            {/* Variants & Pricing */}
            <div className="rounded-2xl bg-[#18181F] border border-[#292834] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#E5C158]">
                  Размеры, цены и остатки ({variants.length})
                </h3>
                <button
                  type="button"
                  onClick={addVariantRow}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#242117] border border-[#E5C158]/50 text-[11px] font-medium text-[#E5C158] hover:bg-[#312C1D]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Добавить размер</span>
                </button>
              </div>

              <div className="space-y-2.5">
                {variants.map((row) => (
                  <div
                    key={row.localId}
                    className="rounded-xl bg-[#111116] border border-[#272633] p-3 space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <label className="flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-neutral-400">
                            Размер / вариант
                          </span>
                          <span className="text-[10px] font-mono text-[#E5C158]/80 truncate">
                            {buildVariantSku(
                              ourSku || editingProduct.our_sku,
                              row.variant_size || 'Универсальный'
                            )}
                          </span>
                        </div>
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
                          placeholder="16.5, 17 или Универсальный"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#181820] border border-[#2E2D3B] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                        />
                      </label>

                      {variants.length > 1 && (canDelete || !row.dbId) && (
                        <button
                          type="button"
                          onClick={() => removeVariantRow(row)}
                          aria-label="Удалить размер"
                          className="mt-4 w-8 h-8 rounded-lg bg-[#24161A] border border-rose-500/30 flex items-center justify-center text-rose-300 hover:bg-rose-950/60 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <label className="space-y-1">
                        <span className="text-[10px] text-neutral-400">
                          Закупка (грн)
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.purchase_price}
                          onChange={(e) =>
                            updateVariantField(
                              row.localId,
                              'purchase_price',
                              e.target.value
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#181820] border border-[#2E2D3B] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                        />
                      </label>

                      <label className="space-y-1">
                        <span className="text-[10px] text-neutral-400">
                          Наценка (%)
                        </span>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.markup_percent}
                          onChange={(e) =>
                            updateVariantField(
                              row.localId,
                              'markup_percent',
                              e.target.value
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#181820] border border-[#2E2D3B] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                        />
                      </label>

                      <label className="space-y-1">
                        <span className="text-[10px] text-[#E5C158]">
                          Цена продажи (грн)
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
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#1C1910] border border-[#E5C158]/50 text-xs font-semibold text-[#F6E5B2] focus:outline-none focus:border-[#E5C158]"
                        />
                      </label>

                      <label className="space-y-1">
                        <span className="text-[10px] text-neutral-400">
                          Остаток (шт.)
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
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#181820] border border-[#2E2D3B] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT: Photos & AR Sprite Calibration */}
          <div className="lg:col-span-5 space-y-4">
            {/* Catalog Photo */}
            <div className="rounded-2xl bg-[#18181F] border border-[#292834] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#E5C158]">
                  Фото карточки товара
                </h3>
                <button
                  type="button"
                  onClick={() => catalogInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#22222C] border border-[#343343] text-[11px] text-neutral-200 hover:border-[#E5C158]"
                >
                  <ImagePlus className="w-3.5 h-3.5 text-[#E5C158]" />
                  <span>Заменить фото</span>
                </button>
                <input
                  ref={catalogInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleCatalogFileSelected}
                  className="hidden"
                />
              </div>

              <div className="flex items-start gap-3">
                <div className="w-24 h-24 rounded-xl bg-[#0F0F14] border border-[#2B2A36] overflow-hidden shrink-0 flex items-center justify-center">
                  {activeCatalogPreview ? (
                    <img
                      src={activeCatalogPreview}
                      alt={nameRu}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Package className="w-7 h-7 text-neutral-600" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <label className="space-y-1 block">
                    <span className="text-[10px] text-neutral-400">
                      URL фото витрины
                    </span>
                    <input
                      type="text"
                      value={catalogImageUrl}
                      onChange={(e) => {
                        setCatalogImageUrl(e.target.value);
                        setNewCatalogFile(null);
                        setNewCatalogPreview(null);
                      }}
                      placeholder="https://..."
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#101015] border border-[#2C2B37] text-[11px] text-neutral-200 focus:outline-none focus:border-[#E5C158]"
                    />
                  </label>
                  {newCatalogFile && (
                    <p className="text-[11px] text-[#77C9B2]">
                      Выбран новый файл: {newCatalogFile.name} (загрузится при
                      сохранении)
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* AR Sprite & Calibration */}
            <div className="rounded-2xl bg-[#18181F] border border-[#292834] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#E5C158]">
                  AR-спрайт (PNG) и калибровка
                </h3>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(tryonSpriteUrl || newSpritePreview) && (
                    <button
                      type="button"
                      disabled={processingSprite}
                      onClick={() => {
                        setTryonSpriteUrl('');
                        setNewSpriteBlob(null);
                        setNewSpritePreview(null);
                        setStatusBanner({
                          type: 'success',
                          text: 'AR-спрайт отключён для этой позиции. Нажмите «Сохранить изменения», чтобы применить.',
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#23191B] border border-rose-500/40 text-[11px] text-rose-200 hover:border-rose-400 disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Отключить AR</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={processingSprite}
                    onClick={() => spriteInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#22222C] border border-[#343343] text-[11px] text-neutral-200 hover:border-[#E5C158] disabled:opacity-50"
                  >
                    {processingSprite ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E5C158]" />
                    ) : (
                      <Scissors className="w-3.5 h-3.5 text-[#E5C158]" />
                    )}
                    <span>Загрузить спрайт</span>
                  </button>
                  <input
                    ref={spriteInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleSpriteFileSelected(e)}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="inline-flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={removeBgOnSpriteUpload}
                    onChange={(e) => setRemoveBgOnSpriteUpload(e.target.checked)}
                    className="accent-[#E5C158] rounded"
                  />
                  <span>Вырезать фон AI (1280px + очистка ореола) при загрузке</span>
                </label>
                <label className="inline-flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enhanceSpriteOnUpload}
                    onChange={(e) => setEnhanceSpriteOnUpload(e.target.checked)}
                    className="accent-[#E5C158] rounded"
                  />
                  <span>Авто-контраст и чёткость камней/металла (Canvas)</span>
                </label>
              </div>

              {/* Quick 4-mode preview background switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10.5px] font-medium text-neutral-400">
                  Фон проверки краёв:
                </span>
                <div className="inline-flex rounded-xl bg-[#121218] border border-[#2C2B37] p-0.5 gap-0.5">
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
                      className={`min-h-[26px] px-2 rounded-lg text-[10px] font-semibold transition-colors ${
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

              {/* Chain length draping selector when previewing a chain on Model */}
              {isChainCategory && spriteBgMode === 'model' && activeSpritePreview && (
                <div className="rounded-xl bg-[#14141B] border border-[#2B2A36] p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px]">
                    <span className="text-neutral-400 font-medium">
                      Длина цепочки на модели:
                    </span>
                    <span className="font-mono text-[#E5C158]">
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
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold transition-colors ${
                          previewChainLengthCm === lenCm
                            ? 'bg-[#E5C158] text-[#14120E]'
                            : 'bg-[#1D1C26] text-neutral-300 hover:text-white border border-[#2F2E3B]'
                        }`}
                      >
                        {lenCm} см
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Interactive Sprite Calibration Viewport — touch-none & exact local coordinates */}
              <div
                title="Нажмите или потяните по украшению, чтобы задать точку крепления (anchor)"
                className={`relative w-full ${
                  spriteBgMode === 'model' && isChainCategory
                    ? 'h-[290px]'
                    : 'min-h-[250px] p-6'
                } rounded-xl border border-[#2E2D3B] overflow-hidden flex items-center justify-center touch-none`}
                style={
                  spriteBgMode === 'checker'
                    ? {
                        backgroundImage:
                          'linear-gradient(45deg, #1b1b22 25%, transparent 25%), linear-gradient(-45deg, #1b1b22 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b1b22 75%), linear-gradient(-45deg, transparent 75%, #1b1b22 75%)',
                        backgroundSize: '18px 18px',
                        backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0',
                        backgroundColor: '#121218',
                      }
                    : spriteBgMode === 'light'
                      ? { backgroundColor: '#F4F1EA' }
                      : spriteBgMode === 'dark'
                        ? { backgroundColor: '#0E0E13' }
                        : { backgroundColor: '#1B1815' }
                }
              >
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

                {activeSpritePreview && (
                  <div className="pointer-events-none absolute top-2 left-2 z-20 px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-sm border border-white/10 text-[9.5px] font-mono text-[#E5C158] tabular-nums">
                    X:{anchorX.toFixed(2)} · Y:{anchorY.toFixed(2)}
                  </div>
                )}

                {/* Horizontal guide line for leveling */}
                {spriteBgMode !== 'model' &&
                  (category === 'bracelet' ||
                    baseAngleDeg !== 0 ||
                    tiltXDeg !== 0 ||
                    tiltYDeg !== 0) &&
                  activeSpritePreview && (
                    <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-[#E5C158]/65 pointer-events-none z-10" />
                  )}

                {effectiveModelSpriteSrc &&
                spriteBgMode === 'model' &&
                isChainCategory &&
                modelNeckLayout ? (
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
                      className="block w-full h-auto pointer-events-none select-none drop-shadow-[0_3px_6px_rgba(0,0,0,0.45)]"
                    />
                    <div
                      className="absolute w-5 h-5 -ml-2.5 -mt-2.5 pointer-events-none flex items-center justify-center"
                      style={{
                        left: `${anchorX * 100}%`,
                        top: `${anchorY * 100}%`,
                      }}
                    >
                      <Crosshair className="w-5 h-5 text-[#E5C158] drop-shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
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
                      transform: `translate(${fitOffsetX}%, ${fitOffsetY}%) perspective(420px) rotateX(${tiltYDeg}deg) rotateY(${tiltXDeg}deg) rotate(${-baseAngleDeg}deg) scale(${Math.min(1.4, Math.max(0.5, defaultScale))})`,
                    }}
                    className="relative z-10 inline-block cursor-crosshair select-none touch-none transition-transform duration-75"
                  >
                    <img
                      src={effectiveModelSpriteSrc}
                      alt="AR sprite preview"
                      draggable={false}
                      className="block max-w-[195px] max-h-[185px] w-auto h-auto object-contain pointer-events-none select-none drop-shadow-[0_4px_10px_rgba(0,0,0,0.38)]"
                    />
                    {/* Crosshair marker bound directly to sprite local box */}
                    <div
                      className="absolute w-5 h-5 -ml-2.5 -mt-2.5 pointer-events-none flex items-center justify-center"
                      style={{
                        left: `${anchorX * 100}%`,
                        top: `${anchorY * 100}%`,
                      }}
                    >
                      <Crosshair className="w-5 h-5 text-[#E5C158] drop-shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
                    </div>
                  </div>
                ) : (
                  <span
                    className={`relative z-10 text-xs px-4 text-center ${
                      spriteBgMode === 'light'
                        ? 'text-neutral-600'
                        : 'text-neutral-400'
                    }`}
                  >
                    AR-спрайт не задан — загрузите PNG или фото выше
                  </span>
                )}
              </div>

              {activeSpritePreview && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={processingSprite}
                    onClick={() => void handleEnhanceCurrentSprite()}
                    className="flex-1 min-w-[170px] inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#22222C] border border-[#343343] text-[11px] font-medium text-neutral-200 hover:border-[#E5C158] disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#E5C158]" />
                    <span>Очистить края + чёткость</span>
                  </button>
                  {category === 'bracelet' && (
                    <button
                      type="button"
                      disabled={processingSprite}
                      onClick={() => void handleNormalizeCurrentBraceletSprite()}
                      className="flex-1 min-w-[170px] inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#252014] border border-[#E5C158]/50 text-[11px] font-medium text-[#E5C158] hover:bg-[#312A19] disabled:opacity-50"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>В дугу 0°</span>
                    </button>
                  )}
                </div>
              )}

              {/* Calibration sliders */}
              <div className="grid grid-cols-2 gap-2.5 text-[11px]">
                <label className="space-y-1">
                  <div className="flex justify-between text-neutral-400">
                    <span>Anchor X</span>
                    <span className="font-mono text-neutral-200 tabular-nums">
                      {anchorX.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={anchorX}
                    onChange={(e) => setAnchorX(parseFloat(e.target.value))}
                    className="w-full accent-[#E5C158]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-neutral-400">
                    <span>Anchor Y</span>
                    <span className="font-mono text-neutral-200 tabular-nums">
                      {anchorY.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={anchorY}
                    onChange={(e) => setAnchorY(parseFloat(e.target.value))}
                    className="w-full accent-[#E5C158]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-neutral-400">
                    <span>Масштаб (scale)</span>
                    <span className="font-mono text-neutral-200 tabular-nums">
                      {defaultScale.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={2.2}
                    step={0.05}
                    value={defaultScale}
                    onChange={(e) => setDefaultScale(parseFloat(e.target.value))}
                    className="w-full accent-[#E5C158]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-neutral-400">
                    <span>Базовый угол (°)</span>
                    <span className="font-mono text-neutral-200 tabular-nums">
                      {Math.round(baseAngleDeg)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    step={1}
                    value={baseAngleDeg}
                    onChange={(e) => setBaseAngleDeg(parseFloat(e.target.value))}
                    className="w-full accent-[#E5C158]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-neutral-400">
                    <span>Перспектива X</span>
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
                    onChange={(e) => setTiltXDeg(parseInt(e.target.value, 10))}
                    className="w-full accent-[#E5C158]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-neutral-400">
                    <span>Перспектива Y</span>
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
                    onChange={(e) => setTiltYDeg(parseInt(e.target.value, 10))}
                    className="w-full accent-[#E5C158]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-neutral-400">
                    <span>Сдвиг X (%)</span>
                    <span className="font-mono text-neutral-200 tabular-nums">
                      {fitOffsetX > 0 ? `+${fitOffsetX.toFixed(0)}%` : `${fitOffsetX.toFixed(0)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    step={1}
                    value={fitOffsetX}
                    onChange={(e) => setFitOffsetX(parseFloat(e.target.value))}
                    className="w-full accent-[#E5C158]"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex justify-between text-neutral-400">
                    <span>Сдвиг Y (%)</span>
                    <span className="font-mono text-neutral-200 tabular-nums">
                      {fitOffsetY > 0 ? `+${fitOffsetY.toFixed(0)}%` : `${fitOffsetY.toFixed(0)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-30}
                    max={30}
                    step={1}
                    value={fitOffsetY}
                    onChange={(e) => setFitOffsetY(parseFloat(e.target.value))}
                    className="w-full accent-[#E5C158]"
                  />
                </label>
              </div>

              {(tiltXDeg !== 0 || tiltYDeg !== 0) && (
                <p className="text-[10px] text-[#E5C158]/90 leading-snug">
                  Правка перспективы X/Y запечётся в новый PNG при нажатии «Сохранить изменения».
                </p>
              )}

              <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                <button
                  type="button"
                  onClick={handleResetSpriteCalibration}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#22212B] border border-[#353442] text-[11px] font-medium text-neutral-200 hover:border-[#E5C158] hover:text-[#E5C158] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Сбросить настройки спрайта</span>
                </button>
                {activeSpritePreview && (
                  <button
                    type="button"
                    onClick={() => {
                      setTryonSpriteUrl('');
                      setNewSpriteBlob(null);
                      setNewSpritePreview(null);
                      setTiltXDeg(0);
                      setTiltYDeg(0);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-rose-300/80 hover:text-rose-200"
                  >
                    <X className="w-3 h-3" />
                    <span>Очистить спрайт</span>
                  </button>
                )}
              </div>

              {/* Saved / Built-in Sprite Prompts Vault */}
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
              />

              <label className="space-y-1 block">
                <span className="text-[10px] text-neutral-400">
                  URL AR-спрайта
                </span>
                <input
                  type="text"
                  value={tryonSpriteUrl}
                  onChange={(e) => {
                    setTryonSpriteUrl(e.target.value);
                    setNewSpriteBlob(null);
                    setNewSpritePreview(null);
                  }}
                  placeholder="https://..."
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#101015] border border-[#2C2B37] text-[11px] text-neutral-200 focus:outline-none focus:border-[#E5C158]"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Sticky bottom save bar on mobile */}
        <div className="flex items-center justify-end gap-2 pt-3 border-t border-[#25242E]">
          <button
            type="button"
            onClick={closeEditor}
            className="min-h-[40px] px-4 rounded-xl bg-[#1C1C23] border border-[#2E2D38] text-xs font-medium text-neutral-300 hover:text-white"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={
              isSaving ||
              processingSprite ||
              Boolean(duplicateSkuProduct) ||
              !skuValidation.valid
            }
            className="inline-flex items-center gap-2 min-h-[40px] px-5 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-sm font-semibold disabled:opacity-50 transition-colors"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>
              {isSaving
                ? 'Сохраняю...'
                : isCreatingCopy
                  ? 'Создать копию карточки'
                  : 'Сохранить изменения'}
            </span>
          </button>
        </div>
      </form>
    );
  }

  // === PRODUCT LIST MODE ===
  return (
    <div className="bg-[#121216] text-neutral-100 rounded-2xl border border-[#2B2A34] p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-[#E5C158]">
            Каталог товаров ({products.length})
          </h2>
          <p className="text-xs text-neutral-400">
            Выберите любую карточку, чтобы изменить название, цену, фото,
            AR-спрайт или размеры.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void fetchProducts()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1C1C23] border border-[#2E2D38] text-xs text-neutral-200 hover:border-[#E5C158]/60 disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Обновить</span>
        </button>
      </div>

      {/* Search (instant SKU normalized + name/coating) */}
      <div className="relative">
        <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Мгновенный поиск по артикулу (CW-93649-45, 93649, без дефисов), названию RU/UA или покрытию..."
          className="w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#1A1A22] border border-[#2D2C38] text-sm text-[#F5F2EC] outline-none focus:border-[#E5C158]"
        />
        {search && (
          <button
            type="button"
            onClick={() => setSearch('')}
            aria-label="Очистить поиск"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-neutral-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Category Filter Chips */}
      {availableCategories.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          <button
            type="button"
            onClick={() => setCategoryFilter('ALL')}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition-colors ${
              categoryFilter === 'ALL'
                ? 'bg-[#E5C158] text-[#14120E] border-[#E5C158]'
                : 'bg-[#1A1A22] text-neutral-300 border-[#2D2C38] hover:border-[#E5C158]/50'
            }`}
          >
            Все ({products.length})
          </button>
          {availableCategories.map(([cat, count]) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap border transition-colors ${
                categoryFilter === cat
                  ? 'bg-[#E5C158] text-[#14120E] border-[#E5C158]'
                  : 'bg-[#1A1A22] text-neutral-300 border-[#2D2C38] hover:border-[#E5C158]/50'
              }`}
            >
              {categoryLabel(cat)} ({count})
            </button>
          ))}
        </div>
      )}

      {loadError && (
        <div className="rounded-xl bg-[#3A221F]/80 border border-rose-400/50 p-3.5 text-xs text-rose-100">
          {loadError}
        </div>
      )}

      {loading && products.length === 0 ? (
        <div className="py-12 text-center text-xs text-neutral-400 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-[#E5C158]" />
          <span>Загрузка карточек товаров из Supabase...</span>
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="py-10 text-center text-xs text-neutral-400">
          {products.length === 0
            ? 'В таблице products пока нет товаров.'
            : 'По вашему запросу товары не найдены.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filteredProducts.map((product) => {
            const pVariants = product.product_variants || [];
            const prices = pVariants
              .map((v) => Number(v.retail_price || 0))
              .filter((n) => n > 0);
            const minPrice = prices.length > 0 ? Math.min(...prices) : 0;
            const totalStock = pVariants.reduce(
              (sum, v) => sum + Math.max(0, Number(v.stock_qty || 0)),
              0
            );
            const thumb = product.catalog_image_url || product.tryon_sprite_url;

            return (
              <div
                key={product.id}
                className="rounded-2xl bg-[#1A1A22] border border-[#2B2A36] hover:border-[#E5C158]/50 p-3 flex items-center gap-3 transition-colors"
              >
                <div className="relative w-16 h-16 rounded-xl bg-[#0F0F14] border border-[#2A2934] overflow-hidden shrink-0 flex items-center justify-center">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={product.name_ru}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Package className="w-6 h-6 text-neutral-600" />
                  )}
                  {product.tryon_sprite_url && (
                    <span
                      title="Есть AR-спрайт"
                      className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 border border-[#E5C158]/60 text-[8px] font-bold text-[#E5C158] inline-flex items-center gap-0.5"
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      AR
                    </span>
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] font-mono text-[#E5C158]">
                      {product.our_sku}
                    </span>
                    <span className="text-[10px] text-neutral-500">•</span>
                    <span className="text-[10px] text-neutral-400">
                      {categoryLabel(product.category)}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-[#F5F2EC] truncate">
                    {product.name_ru}
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="font-semibold text-[#E5C158]">
                      {minPrice > 0 ? `${Math.round(minPrice)} грн.` : '—'}
                    </span>
                    <span className="text-neutral-600">•</span>
                    <span
                      className={
                        totalStock > 0 ? 'text-emerald-400' : 'text-rose-400'
                      }
                    >
                      {totalStock} шт. ({pVariants.length} разм.)
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openDuplicateForProduct(product)}
                    title="Дублировать карточку (новый SKU)"
                    className="inline-flex items-center justify-center gap-1 min-h-[36px] px-2.5 rounded-xl bg-[#1F1F29] border border-[#343343] text-xs font-medium text-neutral-200 hover:border-[#E5C158] hover:text-[#E5C158] transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span className="hidden md:inline">Дублировать</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditorForProduct(product)}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[#262115] border border-[#E5C158]/50 text-xs font-semibold text-[#E5C158] hover:bg-[#E5C158] hover:text-[#14120E] transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Изменить</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
