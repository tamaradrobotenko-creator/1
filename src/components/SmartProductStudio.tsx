import { bp001Length } from '../lib/braceletLength';
import { prepareBraceletPhoto } from '../lib/braceletPhoto';
import { calibration } from '../lib/earringSides';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Eye,
  FlipHorizontal2,
  FolderOpen,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { STUDIO_MODEL_IMAGES } from '../data/catalog';
import { buildStaffAuthHeaders } from '../lib/adminSession';
import {
  AR_QUALITY_CHECK_ITEMS_FALLBACK,
  BUILTIN_PRODUCT_TEMPLATES,
} from './smartStudioHelpers';
import {
  fetchAllProductSubgroups,
  ProductSubgroupItem,
} from '../lib/productSubgroups';
import {
  buildPreviewCatalogProduct,
  computeArApprovalHash,
  computeAvailableQty,
  createDefaultSmartStudioState,
  DEFAULT_SIDE_CALIBRATION,
  deleteLocalStudioDraft,
  EarringPairConfig,
  EMPTY_AR_CHECKLIST,
  formatCustomerRingSizeLabel,
  generateSmartProductDescriptions,
  generateSmartProductNames,
  getCategoryArProfile,
  getCategoryPhotoGuide,
  isSideAwareCategory,
  LengthAdjustMode,
  loadLocalStudioDrafts,
  mapServerDraftRowToSavedRecord,
  mergeLocalAndServerDrafts,
  normalizeDraftState,
  PAIR_CONFIG_OPTIONS,
  PENDANT_ATTACHMENT_OPTIONS,
  PendantAttachmentType,
  requiredArSides,
  RING_FIXED_DIAMETER_CHIPS,
  RING_SUPPLIER_TABLE,
  RingSizeMode,
  RingSizingStandard,
  SavedStudioDraftRecord,
  saveLocalStudioDraft,
  SerializedDraftPhoto,
  SmartStudioDraftState,
  StudioSideCalibration,
  StudioStepId,
  StudioVariantDraft,
  validatePublicationReadiness,
  ArQualityChecklistState,
  ArSourceMode,
} from '../lib/smartStudioCore';
import {
  blobToDataUrl,
  computeDataUrlContentHash,
  computeMediaContentHash,
  dataUrlToBlob,
  dataUrlToFile,
  deleteDraftMediaByDraftId,
  isDurableHttpUrl,
  isIdbMediaRef,
  resolveDraftMediaRef,
  storeDraftMedia,
  storeDraftMediaFromBlob,
} from '../lib/smartStudioMediaStore';
import {
  DictionaryKind,
  fetchSmartDictionaries,
  filterDictionaryEntries,
  getCategoryDisplayName,
  getDictionaryEntryDesc,
  getDictionaryEntryLabel,
  loadLocalMergedDictionaries,
  resolveBuiltInTemplateSlug,
  SmartDictionaryEntry,
  STUDIO_CATEGORIES,
  StudioCategorySlug,
} from '../lib/smartStudioDictionaries';
import { isTemporaryDraftSku } from '../lib/smartStudioPersistence';
import {
  CatalogCategoryRecord,
  DEFAULT_CATALOG_CATEGORIES,
  fetchCatalogTaxonomy,
  TAXONOMY_UPDATED_EVENT,
} from '../services/catalogTaxonomy';
import { SUPABASE_MEDIA_BUCKET, supabase } from '../lib/supabase';
import { AppLanguage, CatalogProduct } from '../types/jewelry';
import { generateShortSequentialSku, buildVariantSku } from '../utils/sku';
import {

  removeBackgroundFast,
  trimTransparentPng,
} from '../utils/spriteProcessing';
import {
  AdminProductPhotoManager,
  StablePhotoEntry,
} from './AdminProductPhotoManager';
import { ProductDetailScreen } from './ProductDetailScreen';
import {
  DictionaryManagerModal,
  QuickCategoryModal,
  QuickDictionaryEntryModal,
  QuickSubcategoryModal,
} from './SmartDictionaryModal';
import { SmartStudioArMaskEditor } from './SmartStudioArMaskEditor';

const BraceletDraftPreview = React.lazy(() => import('./BraceletDraftPreview').then(m => ({default:m.BraceletDraftPreview})));

export interface SmartProductStudioProps {
  canManageCosts?: boolean;
  lang: AppLanguage;
  onLanguageChange?: (next: AppLanguage) => void;
  existingSkus?: string[];
  skusLoaded?: boolean;
  skusError?: string | null;
  onRetryLoadSkus?: () => void;
  initialProduct?: CatalogProduct | null;
  duplicateFromProduct?: CatalogProduct | null;
  initialDraft?: SavedStudioDraftRecord | null;
  onClose?: () => void;
  onSaved?: (productId: string, publicationStatus: 'draft' | 'published') => void;
}

type ArPreviewBg = 'checker' | 'dark' | 'light' | 'model';
type ArActiveSide = 'primary' | 'left' | 'right';
type ServerArApprovalStatus = 'unapproved' | 'draft' | 'pending_review' | 'approved' | 'rejected';

const ADD_NEW_OPTION_VALUE = '__add_new__';

const createVarId = () => `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

async function flipDataUrlHorizontal(srcUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || 512;
      c.height = img.naturalHeight || 512;
      const ctx = c.getContext('2d');
      if (!ctx) {
        reject(new Error('No canvas ctx'));
        return;
      }
      ctx.translate(c.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Mirror load failed'));
    img.src = srcUrl;
  });
}

async function uploadMediaBlob(sku: string, slot: string, blob: Blob): Promise<string> {
  const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
  const safeSku = sku.replace(/[^a-zA-Z0-9_-]/g, '_').toLowerCase() || 'item';
  const path = `studio/${safeSku}/${slot}_${Date.now()}.${ext}`;
  const { error } = await supabase.storage
    .from(SUPABASE_MEDIA_BUCKET)
    .upload(path, blob, { upsert: true, contentType: blob.type || 'image/png' });
  if (error) throw error;
  const { data } = supabase.storage.from(SUPABASE_MEDIA_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

export const SmartProductStudio: React.FC<SmartProductStudioProps> = ({
  canManageCosts = false,
  lang,
  onLanguageChange,
  existingSkus = [],
  skusLoaded = true,
  skusError = null,
  onRetryLoadSkus,
  initialProduct = null,
  duplicateFromProduct = null,
  initialDraft = null,
  onClose,
  onSaved,
}) => {
  const isUa = lang === 'UA';
  const sourceProduct = initialProduct || duplicateFromProduct || null;
  const isDuplicateSeed = Boolean(!initialProduct && !initialDraft && duplicateFromProduct);

  // Taxonomy categories, dictionaries & subgroups
  const [taxonomyCategories, setTaxonomyCategories] = useState<CatalogCategoryRecord[]>(() => [
    ...DEFAULT_CATALOG_CATEGORIES,
  ]);
  const [dictionaries, setDictionaries] = useState<SmartDictionaryEntry[]>(() =>
    loadLocalMergedDictionaries()
  );
  const [subgroups, setSubgroups] = useState<ProductSubgroupItem[]>([]);
  const [showDictManager, setShowDictManager] = useState(false);
  const [quickAddDictKind, setQuickAddDictKind] = useState<DictionaryKind | null>(null);
  const [showQuickCategoryModal, setShowQuickCategoryModal] = useState(false);
  const [showQuickSubcategoryModal, setShowQuickSubcategoryModal] = useState(false);
  const [showDraftsDrawer, setShowDraftsDrawer] = useState(false);
  const [photoGuideExpanded, setPhotoGuideExpanded] = useState(false);
  const [arAdvancedOpen, setArAdvancedOpen] = useState(false);
  const [supplierTableOpen, setSupplierTableOpen] = useState(false);
  const [readinessExpanded, setReadinessExpanded] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [localDrafts, setLocalDrafts] = useState<SavedStudioDraftRecord[]>(() =>
    loadLocalStudioDrafts()
  );
  const [serverDrafts, setServerDrafts] = useState<SavedStudioDraftRecord[]>([]);
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [draftsMigrationNotice, setDraftsMigrationNotice] = useState<string | null>(null);
  const allDrafts = useMemo(
    () => mergeLocalAndServerDrafts(localDrafts, serverDrafts),
    [localDrafts, serverDrafts]
  );

  // Section scroll refs & full-screen preview state (no wizard steps)
  const sectionRefs = useRef<Record<number, HTMLElement | null>>({});
  const savedScrollYRef = useRef<number>(0);
  const [showFullPreview, setShowFullPreview] = useState(false);

  const scrollToSection = useCallback((sectionId: StudioStepId) => {
    const targetKey = sectionId >= 1 && sectionId <= 5 ? sectionId : 1;
    setShowFullPreview(false);
    requestAnimationFrame(() => {
      const el = sectionRefs.current[targetKey];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }, []);

  const handleOpenPreview = useCallback(() => {
    savedScrollYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;
    setPreviewLang(lang);
    setShowFullPreview(true);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [lang]);

  const handleReturnToEditing = useCallback(() => {
    const restoreY = savedScrollYRef.current;
    setShowFullPreview(false);
    requestAnimationFrame(() => {
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: restoreY, behavior: 'instant' as ScrollBehavior });
      }
    });
  }, []);

  // Identity
  const [draftId, setDraftId] = useState<string>(
    () => initialDraft?.draftId || `draft_${Date.now().toString(36)}`
  );
  const [productId, setProductId] = useState<string | null>(() => {
    if (initialDraft?.productId) return initialDraft.productId;
    if (initialProduct?.id) return initialProduct.id.replace(/^sb_/, '');
    return null;
  });
  const [category, setCategory] = useState<StudioCategorySlug>(() => {
    const raw = (initialDraft?.category || sourceProduct?.rawCategory || 'bracelet')
      .trim()
      .toLowerCase();
    return raw || 'bracelet';
  });
  const [subgroupSlug, setSubgroupSlug] = useState<string>(
    () => sourceProduct?.subgroupSlug || ''
  );

  // Dictionaries selection
  const [constructionId, setConstructionId] = useState<string>(
    () => sourceProduct?.constructionTypeId || ''
  );
  const [materialId, setMaterialId] = useState<string>('mat_medical_alloy');
  const [coatingId, setCoatingId] = useState<string>('coat_gold_18k');
  const [stoneId, setStoneId] = useState<string>('st_cz');
  const [colorIds, setColorIds] = useState<string[]>(() =>
    sourceProduct?.stoneColors?.length ? [...sourceProduct.stoneColors] : []
  );

  // Names
  const [nameUa, setNameUa] = useState(() => initialDraft?.nameUa || sourceProduct?.nameUa || '');
  const [nameRu, setNameRu] = useState(() => initialDraft?.nameRu || sourceProduct?.nameRu || '');
  const [nameUaManual, setNameUaManual] = useState(() => Boolean(sourceProduct?.nameUa));
  const [nameRuManual, setNameRuManual] = useState(() => Boolean(sourceProduct?.nameRu));

  // Existing SKU preservation (Edit/Draft) or sequential auto-generation (Create/Duplicate).
  // NEVER restart from BP001 when catalog SKUs have not been successfully loaded!
  const [skuOverride, setSkuOverride] = useState<string | null>(() => {
    if (isDuplicateSeed) return null;
    const raw = initialProduct?.ourSku || initialDraft?.sku || null;
    if (raw && isTemporaryDraftSku(raw)) return null;
    return raw;
  });
  const coatingEntry = useMemo(
    () =>
      dictionaries.find(
        (d) =>
          d.id === coatingId ||
          d.internalCode === coatingId ||
          (coatingId === 'coat_18k_gold' && d.id === 'coat_gold_18k')
      ) || null,
    [dictionaries, coatingId]
  );
  const skuPending = Boolean(!skuOverride?.trim() && !skusLoaded);
  const autoSku = useMemo(() => {
    if (skuOverride && skuOverride.trim()) return skuOverride.trim();
    if (!skusLoaded) {
      const suffix = draftId.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || 'NEW';
      return `DRAFT-${suffix}`;
    }
    return generateShortSequentialSku({
      category,
      coating: coatingEntry?.nameRu || '',
      existingSkus,
    });
  }, [skuOverride, skusLoaded, draftId, category, coatingEntry?.nameRu, existingSkus]);

  // Section 02 photos (max 5 storefront photos + separate technical AR photo)
  const [photos, setPhotos] = useState<StablePhotoEntry[]>(() => {
    const imgs = sourceProduct?.galleryImages?.length
      ? sourceProduct.galleryImages
      : sourceProduct?.photoUrl
        ? [sourceProduct.photoUrl]
        : [];
    return imgs.slice(0, 5).map((url, idx) => ({
      id: `init_${idx}_${Date.now()}`,
      source: 'remote',
      previewUrl: url,
      remoteUrl: url,
      fileName: `photo_${idx + 1}.jpg`,
      status: 'ready',
    }));
  });
  const [catalogPhotoId, setCatalogPhotoId] = useState<string | null>(() => photos[0]?.id ?? null);
  const [arPhotoId, setArPhotoId] = useState<string | null>(() => photos[0]?.id ?? null);
  const [technicalArPhotoUrl, setTechnicalArPhotoUrl] = useState<string>('');
  const [arSourceMode, setArSourceMode] = useState<ArSourceMode>('storefront');

  // Section 03 category-specific characteristics
  const [pairConfig, setPairConfig] = useState<EarringPairConfig>(
    () => (sourceProduct?.pairConfig as EarringPairConfig) || 'mirrored_pair'
  );
  const [fasteningId, setFasteningId] = useState<string>(
    () => sourceProduct?.fasteningTypeId || ''
  );
  const [attachmentType, setAttachmentType] = useState<PendantAttachmentType>('bail');
  const [pendantIncludesChain, setPendantIncludesChain] = useState<boolean>(false);
  const [widthMm, setWidthMm] = useState<string>(() =>
    sourceProduct?.widthMm ? String(sourceProduct.widthMm) : ''
  );
  const [heightMm, setHeightMm] = useState<string>(() =>
    sourceProduct?.heightMm ? String(sourceProduct.heightMm) : ''
  );
  const [externalDiameterMm, setExternalDiameterMm] = useState<string>('');
  const [internalDiameterMm, setInternalDiameterMm] = useState<string>('');
  const [bailSizeMm, setBailSizeMm] = useState<string>('');
  const [weightG, setWeightG] = useState<string>(() =>
    sourceProduct?.weightGrams ? String(sourceProduct.weightGrams) : ''
  );

  // Section 04 AR preparation & calibration
  const [arActiveSide, setArActiveSide] = useState<ArActiveSide>('primary');
  const [arPrimaryUrl, setArPrimaryUrl] = useState<string>(
    () => sourceProduct?.tryonSpriteUrl || ''
  );
  const [arLeftUrl, setArLeftUrl] = useState<string>(
    () => sourceProduct?.tryonSpriteLeftUrl || ''
  );
  const [arRightUrl, setArRightUrl] = useState<string>(
    () => sourceProduct?.tryonSpriteRightUrl || ''
  );
  const [arPrimaryContentHash, setArPrimaryContentHash] = useState<string>('');
  const [arLeftContentHash, setArLeftContentHash] = useState<string>('');
  const [arRightContentHash, setArRightContentHash] = useState<string>('');
  const [arPrimarySource, setArPrimarySource] = useState<string>('');
  const [arLeftSource, setArLeftSource] = useState<string>('');
  const [arRightSource, setArRightSource] = useState<string>('');
  const [leftMirroredFromRight, setLeftMirroredFromRight] = useState(false);
  const [mirroredConfirmed, setMirroredConfirmed] = useState(false);
  const [mainCal, setMainCal] = useState<StudioSideCalibration>(() => ({
    ...DEFAULT_SIDE_CALIBRATION,
    anchorX: sourceProduct?.anchorX ?? 0.5,
    anchorY: sourceProduct?.anchorY ?? 0.5,
    scale: sourceProduct?.defaultScale ?? 1,
    rotationDeg: sourceProduct?.baseAngleDeg ?? 0,
  }));
  const [leftCal, setLeftCal] = useState<StudioSideCalibration>({ ...DEFAULT_SIDE_CALIBRATION });
  const [rightCal, setRightCal] = useState<StudioSideCalibration>({ ...DEFAULT_SIDE_CALIBRATION });
  const [arPreviewBg, setArPreviewBg] = useState<ArPreviewBg>('checker');
  const [arBusy, setArBusy] = useState(false);
  const [arNotice, setArNotice] = useState<string | null>(null);
  const [arError, setArError] = useState<string | null>(null);
  const [maskEditorOpen, setMaskEditorOpen] = useState(false);
  const [arChecklist, setArChecklist] = useState<ArQualityChecklistState>({ ...EMPTY_AR_CHECKLIST });
  const [approvedArHash, setApprovedArHash] = useState<string>('');
  const [serverArApprovalStatus, setServerArApprovalStatus] = useState<ServerArApprovalStatus>('unapproved');

  // Section 05 single source of truth for sizes, prices, inventory, clasp & descriptions
  const [claspId, setClaspId] = useState<string>('');
  const [lengthAdjustMode, setLengthAdjustMode] = useState<LengthAdjustMode>(
    () => (sourceProduct?.lengthAdjustMode as LengthAdjustMode) || 'extension'
  );
  const [baseLengthCm, setBaseLengthCm] = useState<string>(() =>
    sourceProduct?.lengthCm ? String(sourceProduct.lengthCm) : String(bp001Length(initialProduct?.ourSku)?.baseCm ?? '')
  );
  const [extenderCm, setExtenderCm] = useState<string>(() => {
    const size = bp001Length(initialProduct?.ourSku, initialProduct?.lengthCm, initialProduct?.variants?.[0]?.extender_cm);
    return size ? String(size.extenderCm) : '';
  });
  const [minLengthCm, setMinLengthCm] = useState<string>(() =>
    sourceProduct?.minLengthCm ? String(sourceProduct.minLengthCm) : ''
  );
  const [maxLengthCm, setMaxLengthCm] = useState<string>(() =>
    sourceProduct?.maxLengthCm ? String(sourceProduct.maxLengthCm) : ''
  );
  const [fasteningPositionsRaw, setFasteningPositionsRaw] = useState<string>(() =>
    sourceProduct?.fasteningPositionsCm?.join(', ') || ''
  );

  const [ringSizeMode, setRingSizeMode] = useState<RingSizeMode>(
    () => (sourceProduct?.ringSizeMode as RingSizeMode) || 'fixed'
  );
  const [ringSizingStandard, setRingSizingStandard] = useState<RingSizingStandard>(
    () => (sourceProduct?.ringSizingStandard as RingSizingStandard) || 'standard_diameter'
  );
  const [ringMinDiam, setRingMinDiam] = useState<string>(() =>
    sourceProduct?.ringMinDiameterMm ? String(sourceProduct.ringMinDiameterMm) : ''
  );
  const [ringMaxDiam, setRingMaxDiam] = useState<string>(() =>
    sourceProduct?.ringMaxDiameterMm ? String(sourceProduct.ringMaxDiameterMm) : ''
  );
  const [customRingSize, setCustomRingSize] = useState('');

  const [basePrice, setBasePrice] = useState<string>(() =>
    sourceProduct?.priceUah ? String(sourceProduct.priceUah) : ''
  );
  const [basePurchaseCost, setBasePurchaseCost] = useState<string>('');
  const [purchasePriceDirty, setPurchasePriceDirty] = useState<boolean>(false);
  const [baseUpdatedAt, setBaseUpdatedAt] = useState<string | null>(null);
  const [productVersion, setProductVersion] = useState<number | null>(null);
  const [revisionVersion, setRevisionVersion] = useState<number | null>(null);
  const [isPublishedProduct, setIsPublishedProduct] = useState<boolean>(() =>
    Boolean(!isDuplicateSeed && initialProduct?.id && initialProduct?.published !== false)
  );
  const [legacyArExempt, setLegacyArExempt] = useState<boolean>(() =>
    Boolean(!isDuplicateSeed && initialProduct?.id && initialProduct?.legacyArExempt === true)
  );
  const [hasPendingRevision, setHasPendingRevision] = useState<boolean>(false);
  const [inventoryHydrating, setInventoryHydrating] = useState<boolean>(() =>
    Boolean(initialProduct?.id && !initialDraft)
  );
  const [inventoryHydrated, setInventoryHydrated] = useState<boolean>(() =>
    Boolean(!initialProduct?.id || initialDraft)
  );
  const [inventoryHydrateError, setInventoryHydrateError] = useState<string | null>(null);

  const [variants, setVariants] = useState<StudioVariantDraft[]>(() => {
    if (sourceProduct?.variants?.length) {
      if (isDuplicateSeed) {
        return sourceProduct.variants.map((v, i) => ({
          localId: createVarId() + '_' + i,
          dbId: null,
          reservedQty: 0,
          isArchived: false,
          stockDirty: true,
          label: v.variant_size,
          sizeValue: v.variant_size,
          retailPrice: String(v.retail_price ?? ''),
          purchasePrice: '',
          stockQty: String(Math.max(1, Math.round(Number(v.available_qty) || 1))),
          lengthMode: v.length_mode === 'adjustable' ? 'extension' : 'fixed',
          baseLengthCm: v.base_length_cm ? String(v.base_length_cm) : '',
          extenderCm: v.extender_cm ? String(v.extender_cm) : '',
        }));
      }
      // Never initialize authoritative total stockQty from public available_qty alone;
      // hydrate real stock_qty & reserved_qty from GET /api/admin/products/:id/studio.
      return sourceProduct.variants.map((v, i) => ({
        localId: v.variant_id || `var_${i}`,
        dbId: v.variant_id || null,
        reservedQty: 0,
        isArchived: false,
        stockDirty: false,
        authoritativeStockQty: null,
        label: v.variant_size,
        sizeValue: v.variant_size,
        retailPrice: String(v.retail_price ?? ''),
        purchasePrice: '',
        stockQty: '',
        lengthMode: v.length_mode === 'adjustable' ? 'extension' : 'fixed',
        baseLengthCm: v.base_length_cm ? String(v.base_length_cm) : '',
        extenderCm: v.extender_cm ? String(v.extender_cm) : '',
      }));
    }
    return [
      {
        localId: createVarId(),
        dbId: null,
        reservedQty: 0,
        isArchived: false,
        stockDirty: true,
        label: isUa ? 'Універсальний' : 'Универсальный',
        sizeValue: isUa ? 'Універсальний' : 'Универсальный',
        retailPrice: '',
        purchasePrice: '',
        stockQty: '1',
      },
    ];
  });

  const [descUa, setDescUa] = useState(() => sourceProduct?.descriptionUa || '');
  const [descRu, setDescRu] = useState(() => sourceProduct?.descriptionRu || '');
  const [descUaManual, setDescUaManual] = useState(() => Boolean(sourceProduct?.descriptionUa));
  const [descRuManual, setDescRuManual] = useState(() => Boolean(sourceProduct?.descriptionRu));
  const [lastGeneratedDescUa, setLastGeneratedDescUa] = useState('');
  const [lastGeneratedDescRu, setLastGeneratedDescRu] = useState('');

  // Preview & save status
  const [previewLang, setPreviewLang] = useState<AppLanguage>(lang);
  const [showPublishConfirm, setShowPublishConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const initializedRef = useRef(false);
  const hydratedProductIdRef = useRef<string | null>(null);

  // Load live taxonomy categories, dictionaries & subgroups
  const refreshTaxonomyCategories = useCallback(() => {
    void fetchCatalogTaxonomy()
      .then((snap) => {
        if (snap.categories && snap.categories.length > 0) {
          setTaxonomyCategories(snap.categories);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshTaxonomyCategories();
    void fetchSmartDictionaries().then((res) => {
      if (res.entries.length > 0) setDictionaries(res.entries);
    });
    void fetchAllProductSubgroups().then((list) => setSubgroups(list)).catch(() => undefined);
    const onTaxUpdate = () => {
      refreshTaxonomyCategories();
      void fetchAllProductSubgroups().then((list) => setSubgroups(list)).catch(() => undefined);
    };
    window.addEventListener(TAXONOMY_UPDATED_EVENT, onTaxUpdate);
    return () => window.removeEventListener(TAXONOMY_UPDATED_EVENT, onTaxUpdate);
  }, [refreshTaxonomyCategories]);

  // Keep byte-level content hashes synchronized when remote/existing AR URLs are loaded
  useEffect(() => {
    if (!arPrimaryUrl) {
      setArPrimaryContentHash('');
      return;
    }
    if (arPrimaryContentHash) return;
    let active = true;
    void computeMediaContentHash(arPrimaryUrl).then((hash) => {
      if (active && hash) setArPrimaryContentHash(hash);
    });
    return () => {
      active = false;
    };
  }, [arPrimaryUrl, arPrimaryContentHash]);

  useEffect(() => {
    if (!arLeftUrl) {
      setArLeftContentHash('');
      return;
    }
    if (arLeftContentHash) return;
    let active = true;
    void computeMediaContentHash(arLeftUrl).then((hash) => {
      if (active && hash) setArLeftContentHash(hash);
    });
    return () => {
      active = false;
    };
  }, [arLeftUrl, arLeftContentHash]);

  useEffect(() => {
    if (!arRightUrl) {
      setArRightContentHash('');
      return;
    }
    if (arRightContentHash) return;
    let active = true;
    void computeMediaContentHash(arRightUrl).then((hash) => {
      if (active && hash) setArRightContentHash(hash);
    });
    return () => {
      active = false;
    };
  }, [arRightUrl, arRightContentHash]);

  // Load authenticated server drafts (merged with local drafts in the Drafts drawer)
  const refreshServerDrafts = useCallback(async () => {
    setDraftsLoading(true);
    setDraftsMigrationNotice(null);
    try {
      const headers = await buildStaffAuthHeaders();
      const res = await fetch('/api/admin/products/drafts', { method: 'GET', headers });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        migrationRequired?: boolean;
        error?: string;
        drafts?: Array<Record<string, unknown>>;
      };
      if (json.migrationRequired) {
        setServerDrafts([]);
        setDraftsMigrationNotice(
          isUa
            ? 'Серверні чернетки стануть доступні після застосування SQL-міграції V9 у Supabase. Локальні чернетки в цьому браузері працюють.'
            : 'Серверные черновики станут доступны после применения SQL-миграции V9 в Supabase. Локальные черновики в этом браузере работают.'
        );
        return;
      }
      if (res.ok && json.ok && Array.isArray(json.drafts)) {
        setServerDrafts(json.drafts.map((row) => mapServerDraftRowToSavedRecord(row, lang)));
      }
    } catch {
      // Keep local drafts available if server is unreachable
    } finally {
      setDraftsLoading(false);
    }
  }, [isUa, lang]);

  useEffect(() => {
    if (showDraftsDrawer) {
      setLocalDrafts(loadLocalStudioDrafts());
      void refreshServerDrafts();
    }
  }, [showDraftsDrawer, refreshServerDrafts]);

  // Complete zero-leakage restoration of ALL form fields + durable IndexedDB media
  const restoreCompleteDraft = useCallback(
    async (record: SavedStudioDraftRecord) => {
      const norm = normalizeDraftState(record, lang);

      // Reconstruct storefront photos from durable remoteUrl or IndexedDB ref (never temporary blob:)
      const restoredPhotos: StablePhotoEntry[] = [];
      for (let i = 0; i < norm.photos.length; i++) {
        const sp = norm.photos[i];
        if (sp.remoteUrl && isDurableHttpUrl(sp.remoteUrl)) {
          restoredPhotos.push({
            id: sp.id,
            source: 'remote',
            previewUrl: sp.remoteUrl,
            remoteUrl: sp.remoteUrl,
            fileName: sp.fileName || `photo_${i + 1}.jpg`,
            sizeLabel: sp.sizeLabel,
            status: 'ready',
          });
        } else if (sp.idbRef && isIdbMediaRef(sp.idbRef)) {
          const entry = await resolveDraftMediaRef(sp.idbRef);
          if (entry?.dataUrl) {
            const file = dataUrlToFile(entry.dataUrl, sp.fileName || entry.fileName || `photo_${i + 1}.jpg`);
            restoredPhotos.push({
              id: sp.id,
              source: 'local',
              file,
              optimizedFile: file,
              previewUrl: entry.dataUrl,
              fileName: sp.fileName || entry.fileName || `photo_${i + 1}.jpg`,
              sizeLabel: sp.sizeLabel,
              status: 'ready',
            });
          }
        }
      }

      const resolveMediaRefToDisplay = async (
        ref: string
      ): Promise<{ url: string; contentHash: string }> => {
        if (!ref) return { url: '', contentHash: '' };
        if (isIdbMediaRef(ref)) {
          const entry = await resolveDraftMediaRef(ref);
          if (!entry?.dataUrl) return { url: '', contentHash: '' };
          return {
            url: entry.dataUrl,
            contentHash: entry.contentHash || (await computeDataUrlContentHash(entry.dataUrl)),
          };
        }
        return { url: ref, contentHash: '' };
      };

      const [
        techMedia,
        primaryMedia,
        leftMedia,
        rightMedia,
        primarySrcMedia,
        leftSrcMedia,
        rightSrcMedia,
      ] = await Promise.all([
        resolveMediaRefToDisplay(norm.technicalArPhotoRef),
        resolveMediaRefToDisplay(norm.arPrimaryRef),
        resolveMediaRefToDisplay(norm.arLeftRef),
        resolveMediaRefToDisplay(norm.arRightRef),
        resolveMediaRefToDisplay(norm.arPrimarySourceRef),
        resolveMediaRefToDisplay(norm.arLeftSourceRef),
        resolveMediaRefToDisplay(norm.arRightSourceRef),
      ]);

      // Atomically replace EVERY form state field (zero leakage from previous draft)
      setDraftId(norm.draftId);
      setProductId(norm.productId);
      setSkuOverride(
        norm.sku && !norm.skuPending && !isTemporaryDraftSku(norm.sku) ? norm.sku : null
      );
      setCategory(norm.category);
      setSubgroupSlug(norm.subgroupSlug);
      setConstructionId(norm.constructionId);
      setMaterialId(norm.materialId);
      setCoatingId(norm.coatingId === 'coat_18k_gold' ? 'coat_gold_18k' : norm.coatingId);
      setStoneId(norm.stoneId === 'st_fianite' ? 'st_cz' : norm.stoneId);
      setColorIds([...norm.colorIds]);
      setNameUa(norm.nameUa);
      setNameRu(norm.nameRu);
      setNameUaManual(norm.nameUaManual);
      setNameRuManual(norm.nameRuManual);
      setDescUa(norm.descUa);
      setDescRu(norm.descRu);
      setDescUaManual(norm.descUaManual);
      setDescRuManual(norm.descRuManual);
      setLastGeneratedDescUa(norm.lastGeneratedDescUa);
      setLastGeneratedDescRu(norm.lastGeneratedDescRu);
      setWidthMm(norm.widthMm);
      setHeightMm(norm.heightMm);
      setExternalDiameterMm(norm.externalDiameterMm);
      setInternalDiameterMm(norm.internalDiameterMm);
      setBailSizeMm(norm.bailSizeMm);
      setWeightG(norm.weightG);
      setAttachmentType(norm.attachmentType);
      setPendantIncludesChain(norm.pendantIncludesChain);
      setClaspId(norm.claspId);
      setFasteningId(norm.fasteningId);
      setPairConfig(norm.pairConfig);
      setRingSizeMode(norm.ringSizeMode);
      setRingSizingStandard(norm.ringSizingStandard || 'standard_diameter');
      setRingMinDiam(norm.ringMinDiam);
      setRingMaxDiam(norm.ringMaxDiam);
      setCustomRingSize('');
      setLengthAdjustMode(norm.lengthAdjustMode);
      setBaseLengthCm(norm.baseLengthCm);
      setExtenderCm(norm.extenderCm);
      setMinLengthCm(norm.minLengthCm);
      setMaxLengthCm(norm.maxLengthCm);
      setFasteningPositionsRaw(norm.fasteningPositionsRaw);
      setBasePrice(norm.basePrice);
      setBasePurchaseCost(norm.basePurchaseCost);
      setPurchasePriceDirty(Boolean(norm.purchasePriceDirty));
      setVariants(norm.variants.map((v) => ({ ...v })));

      setPhotos(restoredPhotos);
      const validPhotoIds = new Set(restoredPhotos.map((p) => p.id));
      setCatalogPhotoId(
        norm.catalogPhotoId && validPhotoIds.has(norm.catalogPhotoId)
          ? norm.catalogPhotoId
          : restoredPhotos[0]?.id ?? null
      );
      setArPhotoId(
        norm.arPhotoId && validPhotoIds.has(norm.arPhotoId)
          ? norm.arPhotoId
          : restoredPhotos[0]?.id ?? null
      );
      setTechnicalArPhotoUrl(techMedia.url);
      setArSourceMode(norm.arSourceMode);
      setArActiveSide(norm.arActiveSide);
      setArPrimaryUrl(primaryMedia.url);
      setArPrimaryContentHash(norm.arPrimaryContentHash || primaryMedia.contentHash);
      setArLeftUrl(leftMedia.url);
      setArLeftContentHash(norm.arLeftContentHash || leftMedia.contentHash);
      setArRightUrl(rightMedia.url);
      setArRightContentHash(norm.arRightContentHash || rightMedia.contentHash);
      setArPrimarySource(primarySrcMedia.url);
      setArLeftSource(leftSrcMedia.url);
      setArRightSource(rightSrcMedia.url);
      setLeftMirroredFromRight(norm.leftMirroredFromRight);
      setMirroredConfirmed(norm.mirroredConfirmed);
      setMainCal({ ...norm.mainCal });
      setLeftCal({ ...norm.leftCal });
      setRightCal({ ...norm.rightCal });
      setArChecklist({ ...norm.arChecklist });
      setApprovedArHash(norm.approvedArHash);
      setServerArApprovalStatus(
        (norm.arApprovalStatus as ServerArApprovalStatus) || 'unapproved'
      );
      setBaseUpdatedAt(norm.baseUpdatedAt ?? null);
      setProductVersion(norm.productVersion ?? null);
      setRevisionVersion(norm.revisionVersion ?? null);
      setIsPublishedProduct(Boolean(norm.isPublishedProduct));
      setLegacyArExempt(Boolean(norm.productId && norm.legacyArExempt));
      setHasPendingRevision(Boolean(norm.hasPendingRevision));
      setInventoryHydrating(false);
      setInventoryHydrated(true);
      setInventoryHydrateError(null);
      setArNotice(null);
      setArError(null);
      setShowFullPreview(false);
      setShowPublishConfirm(false);
      setStatusBanner(null);
    },
    [lang]
  );

  // Fetch authoritative server inventory (stock_qty, reserved_qty, is_archived), exact version,
  // private purchase cost, and any pending draft revision when editing an existing persisted product.
  const hydrateAuthoritativeProduct = useCallback(
    async (targetProductId: string, options?: { ignorePendingRevision?: boolean }) => {
      if (!targetProductId) return;
      setInventoryHydrating(true);
      setInventoryHydrateError(null);
      try {
        const headers = await buildStaffAuthHeaders();
        const res = await fetch(`/api/admin/products/${encodeURIComponent(targetProductId)}/studio`, {
          method: 'GET',
          headers,
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          product?: Record<string, unknown>;
          variants?: Array<{
            id: string;
            variant_size: string;
            variant_sku?: string;
            retail_price: number;
            purchase_price?: number | null;
            stock_qty: number;
            reserved_qty: number;
            available_qty: number;
            is_archived?: boolean;
            length_mode?: string;
            base_length_cm?: number | null;
            extender_cm?: number | null;
          }>;
          private?: Record<string, unknown> | null;
          pendingRevision?: {
            baseUpdatedAt?: string | null;
            baseVersion?: number | null;
            revisionVersion?: number | null;
            updatedAt?: string | null;
            payload?: Record<string, unknown>;
          } | null;
          isPublished?: boolean;
          legacyArExempt?: boolean;
          arApprovalStatus?: ServerArApprovalStatus;
          baseUpdatedAt?: string | null;
          productVersion?: number | null;
        };

        if (!res.ok || !json.ok || !json.product) {
          setInventoryHydrateError(
            json.error ||
              (isUa
                ? 'Не вдалося завантажити точні залишки та резерви з сервера.'
                : 'Не удалось загрузить точные остатки и резервы с сервера.')
          );
          setInventoryHydrated(false);
          return;
        }

        const authoritativeVariants: StudioVariantDraft[] = (json.variants || []).map((v, i) => ({
          localId: v.id || `auth_v_${i}`,
          dbId: v.id || null,
          reservedQty: Math.max(0, Math.round(Number(v.reserved_qty) || 0)),
          isArchived: Boolean(v.is_archived),
          stockDirty: false,
          authoritativeStockQty: Math.max(0, Math.round(Number(v.stock_qty) || 0)),
          label: v.variant_size || '',
          sizeValue: v.variant_size || '',
          retailPrice: String(v.retail_price ?? ''),
          purchasePrice:
            v.purchase_price !== null && v.purchase_price !== undefined ? String(v.purchase_price) : '',
          stockQty: String(Math.max(0, Math.round(Number(v.stock_qty) || 0))),
          lengthMode: v.length_mode === 'adjustable' ? 'extension' : 'fixed',
          baseLengthCm:
            v.base_length_cm !== null && v.base_length_cm !== undefined ? String(v.base_length_cm) : '',
          extenderCm:
            v.extender_cm !== null && v.extender_cm !== undefined ? String(v.extender_cm) : '',
        }));

        if (json.pendingRevision && !options?.ignorePendingRevision) {
          const revRecord = mapServerDraftRowToSavedRecord(
            {
              ...json.product,
              product_variants: json.variants || [],
              product_studio_private: json.private ? [json.private] : [],
              _recordKind: 'revision',
              base_updated_at: json.pendingRevision.baseUpdatedAt || json.baseUpdatedAt || null,
              base_version: json.pendingRevision.baseVersion ?? json.productVersion ?? null,
              revision_version: json.pendingRevision.revisionVersion ?? null,
              revision_updated_at: json.pendingRevision.updatedAt || null,
              revision_payload: json.pendingRevision.payload || {},
            },
            lang
          );
          await restoreCompleteDraft(revRecord);
          setLegacyArExempt(Boolean(json.legacyArExempt));
          if (json.arApprovalStatus) setServerArApprovalStatus(json.arApprovalStatus);
          setStatusBanner({
            kind: 'warn',
            text: isUa
              ? 'Завантажено неопубліковану чернетку змін для цього товару. Опублікована картка в каталозі не змінена.'
              : 'Загружен неопубликованный черновик изменений для этого товара. Опубликованная карточка в каталоге не изменена.',
          });
          return;
        }

        const p = json.product;
        if (authoritativeVariants.length > 0) {
          setVariants(authoritativeVariants);
        }
        const privCost = json.private?.purchase_price;
        if (privCost !== null && privCost !== undefined && String(privCost) !== '') {
          setBasePurchaseCost(String(privCost));
        } else if (json.variants?.[0]?.purchase_price !== null && json.variants?.[0]?.purchase_price !== undefined) {
          setBasePurchaseCost(String(json.variants[0].purchase_price));
        } else {
          setBasePurchaseCost('');
        }
        setPurchasePriceDirty(false);
        if (typeof p.construction_type_id === 'string' && p.construction_type_id) {
          setConstructionId(p.construction_type_id);
        }
        if (typeof p.material_id === 'string' && p.material_id) {
          setMaterialId(p.material_id);
        }
        if (typeof p.coating_id === 'string' && p.coating_id) {
          setCoatingId(p.coating_id === 'coat_18k_gold' ? 'coat_gold_18k' : p.coating_id);
        }
        if (typeof p.insert_stone_id === 'string' && p.insert_stone_id) {
          setStoneId(p.insert_stone_id === 'st_fianite' ? 'st_cz' : p.insert_stone_id);
        }
        if (typeof p.clasp_type_id === 'string' && p.clasp_type_id) {
          setClaspId(p.clasp_type_id);
        }
        if (typeof p.fastening_type_id === 'string' && p.fastening_type_id) {
          setFasteningId(p.fastening_type_id);
        }
        if (typeof p.pair_config === 'string' && p.pair_config) {
          setPairConfig(p.pair_config as EarringPairConfig);
          const saved = p.ar_calibration as Record<string, unknown> | undefined;
          if (saved?.main) setMainCal(calibration(saved.main));
          setLeftCal(calibration(saved?.left));
          setRightCal(calibration(saved?.right));
          setMirroredConfirmed(p.ar_mirrored_confirmed === true);
        }
        if (typeof p.attachment_type === 'string' && p.attachment_type) {
          setAttachmentType(p.attachment_type as PendantAttachmentType);
        }
        if (typeof p.pendant_includes_chain === 'boolean') {
          setPendantIncludesChain(p.pendant_includes_chain);
        }
        if (typeof p.ring_size_mode === 'string' && p.ring_size_mode) {
          setRingSizeMode(p.ring_size_mode as RingSizeMode);
        }
        if (p.ring_sizing_standard === 'supplier_table' || p.ring_sizing_standard === 'standard_diameter') {
          setRingSizingStandard(p.ring_sizing_standard);
        } else {
          setRingSizingStandard('standard_diameter');
        }
        if (p.ring_min_diameter_mm !== null && p.ring_min_diameter_mm !== undefined) {
          setRingMinDiam(String(p.ring_min_diameter_mm));
        }
        if (p.ring_max_diameter_mm !== null && p.ring_max_diameter_mm !== undefined) {
          setRingMaxDiam(String(p.ring_max_diameter_mm));
        }
        if (typeof p.length_adjust_mode === 'string' && p.length_adjust_mode) {
          setLengthAdjustMode(p.length_adjust_mode as LengthAdjustMode);
        }
        if (p.base_length_cm !== null && p.base_length_cm !== undefined) {
          setBaseLengthCm(String(p.base_length_cm));
        }
        if (p.extender_cm !== null && p.extender_cm !== undefined) {
          setExtenderCm(String(p.extender_cm));
        }
        if (p.min_length_cm !== null && p.min_length_cm !== undefined) {
          setMinLengthCm(String(p.min_length_cm));
        }
        if (p.max_length_cm !== null && p.max_length_cm !== undefined) {
          setMaxLengthCm(String(p.max_length_cm));
        }
        if (Array.isArray(p.fastening_positions_cm) && p.fastening_positions_cm.length > 0) {
          setFasteningPositionsRaw(p.fastening_positions_cm.join(', '));
        }
        if (p.external_diameter_mm !== null && p.external_diameter_mm !== undefined) {
          setExternalDiameterMm(String(p.external_diameter_mm));
        }
        if (p.bail_size_mm !== null && p.bail_size_mm !== undefined) {
          setBailSizeMm(String(p.bail_size_mm));
        }
        if (typeof p.technical_ar_photo_url === 'string' && p.technical_ar_photo_url) {
          setTechnicalArPhotoUrl(p.technical_ar_photo_url);
        }
        if (typeof p.ar_source_mode === 'string' && p.ar_source_mode) {
          setArSourceMode(p.ar_source_mode as ArSourceMode);
        }
        if (typeof p.tryon_sprite_left_url === 'string' && p.tryon_sprite_left_url) {
          setArLeftUrl(p.tryon_sprite_left_url);
        }
        if (typeof p.tryon_sprite_right_url === 'string' && p.tryon_sprite_right_url) {
          setArRightUrl(p.tryon_sprite_right_url);
        }
        if (p.ar_quality_checklist && typeof p.ar_quality_checklist === 'object') {
          setArChecklist({
            ...EMPTY_AR_CHECKLIST,
            ...(p.ar_quality_checklist as Partial<ArQualityChecklistState>),
          });
        }
        if (typeof p.ar_approved_hash === 'string' && p.ar_approved_hash) {
          setApprovedArHash(p.ar_approved_hash);
        }
        setServerArApprovalStatus(
          json.arApprovalStatus ||
            ((p.ar_approval_status as ServerArApprovalStatus) ?? 'unapproved')
        );
        setIsPublishedProduct(Boolean(json.isPublished));
        setLegacyArExempt(Boolean(json.legacyArExempt ?? p.legacy_ar_exempt === true));
        setBaseUpdatedAt(json.baseUpdatedAt ?? null);
        setProductVersion(
          typeof json.productVersion === 'number' && Number.isFinite(json.productVersion)
            ? json.productVersion
            : null
        );
        setRevisionVersion(null);
        setHasPendingRevision(false);
        setInventoryHydrated(true);
      } catch {
        setInventoryHydrateError(
          isUa
            ? 'Помилка мережі при завантаженні точних залишків. Повторіть спробу перед збереженням.'
            : 'Ошибка сети при загрузке точных остатков. Повторите попытку перед сохранением.'
        );
        setInventoryHydrated(false);
      } finally {
        setInventoryHydrating(false);
      }
    },
    [isUa, lang, restoreCompleteDraft]
  );

  // Hydrate saved initialDraft completely on mount if provided; otherwise hydrate authoritative product inventory
  useEffect(() => {
    if (initializedRef.current) return;
    if (initialDraft) {
      initializedRef.current = true;
      void restoreCompleteDraft(initialDraft);
      return;
    }
    if (initialProduct?.id && hydratedProductIdRef.current !== initialProduct.id) {
      initializedRef.current = true;
      hydratedProductIdRef.current = initialProduct.id;
      void hydrateAuthoritativeProduct(initialProduct.id.replace(/^sb_/, ''));
    }
  }, [initialDraft, initialProduct?.id, restoreCompleteDraft, hydrateAuthoritativeProduct]);

  const handleDiscardRevision = async () => {
    if (!productId) return;
    setSaving(true);
    try {
      const headers = await buildStaffAuthHeaders();
      const res = await fetch(`/api/admin/products/${encodeURIComponent(productId)}/revision`, {
        method: 'DELETE',
        headers,
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setStatusBanner({
          kind: 'err',
          text: json.error || (isUa ? 'Не вдалося видалити чернетку змін.' : 'Не удалось удалить черновик изменений.'),
        });
        return;
      }
      deleteLocalStudioDraft(draftId);
      setHasPendingRevision(false);
      setRevisionVersion(null);
      await hydrateAuthoritativeProduct(productId, { ignorePendingRevision: true });
      setStatusBanner({
        kind: 'ok',
        text: isUa
          ? 'Чернетку змін скасовано. Відновлено поточну опубліковану версію товару.'
          : 'Черновик изменений отменён. Восстановлена текущая опубликованная версия товара.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Merge live taxonomy categories with all 10 built-in categories so custom & built-in categories are always selectable
  const allCategoryRecords = useMemo<CatalogCategoryRecord[]>(() => {
    const map = new Map<string, CatalogCategoryRecord>();
    for (const c of taxonomyCategories) {
      map.set(c.slug.toLowerCase(), c);
    }
    for (let i = 0; i < STUDIO_CATEGORIES.length; i++) {
      const builtIn = STUDIO_CATEGORIES[i];
      if (!map.has(builtIn.slug)) {
        map.set(builtIn.slug, {
          id: `builtin-${builtIn.slug}`,
          slug: builtIn.slug,
          name_ua: builtIn.nameUa,
          name_ru: builtIn.nameRu,
          ar_category:
            builtIn.slug === 'bracelet'
              ? 'BRACELETS'
              : builtIn.slug === 'ring'
                ? 'RINGS'
                : builtIn.slug === 'earrings'
                  ? 'EARRINGS'
                  : builtIn.slug === 'chain'
                    ? 'CHAINS'
                    : builtIn.slug === 'pendant' || builtIn.slug === 'cross'
                      ? 'PENDANTS'
                      : null,
          visible: true,
          sort_order: (i + 1) * 10,
        });
      }
    }
    return Array.from(map.values()).sort(
      (a, b) => (a.sort_order ?? 100) - (b.sort_order ?? 100) || a.name_ua.localeCompare(b.name_ua)
    );
  }, [taxonomyCategories]);

  const activeCategoryRecord = useMemo(
    () => allCategoryRecords.find((c) => c.slug.toLowerCase() === category.toLowerCase()) || null,
    [allCategoryRecords, category]
  );

  const effectiveTemplateSlug = useMemo(
    () => resolveBuiltInTemplateSlug(category, activeCategoryRecord?.ar_category),
    [category, activeCategoryRecord?.ar_category]
  );
  const isRingCategory = effectiveTemplateSlug === 'ring';
  const isBraceletOrAnklet =
    effectiveTemplateSlug === 'bracelet' || effectiveTemplateSlug === 'anklet';
  const isChainCategory = effectiveTemplateSlug === 'chain';
  const isPendantOrCross =
    effectiveTemplateSlug === 'pendant' || effectiveTemplateSlug === 'cross';
  const isBroochCategory = effectiveTemplateSlug === 'brooch';
  const isSideAware = isSideAwareCategory(effectiveTemplateSlug);

  // Filtered dictionaries (with template inheritance for anklet, cross & custom categories)
  const constructionOptions = useMemo(
    () =>
      filterDictionaryEntries(dictionaries, 'construction', {
        category,
        arCategory: activeCategoryRecord?.ar_category,
        alwaysIncludeId: constructionId,
      }),
    [dictionaries, category, activeCategoryRecord?.ar_category, constructionId]
  );
  const materialOptions = useMemo(
    () => filterDictionaryEntries(dictionaries, 'material', { alwaysIncludeId: materialId }),
    [dictionaries, materialId]
  );
  const coatingOptions = useMemo(
    () => filterDictionaryEntries(dictionaries, 'coating', { alwaysIncludeId: coatingId }),
    [dictionaries, coatingId]
  );
  const stoneOptions = useMemo(
    () => filterDictionaryEntries(dictionaries, 'stone', { alwaysIncludeId: stoneId }),
    [dictionaries, stoneId]
  );
  const colorOptions = useMemo(
    () => filterDictionaryEntries(dictionaries, 'color'),
    [dictionaries]
  );
  const claspOptions = useMemo(
    () =>
      filterDictionaryEntries(dictionaries, 'clasp', {
        category,
        arCategory: activeCategoryRecord?.ar_category,
        alwaysIncludeId: claspId,
      }),
    [dictionaries, category, activeCategoryRecord?.ar_category, claspId]
  );
  const fasteningOptions = useMemo(
    () =>
      filterDictionaryEntries(dictionaries, 'fastening', {
        category,
        arCategory: activeCategoryRecord?.ar_category,
        alwaysIncludeId: fasteningId,
      }),
    [dictionaries, category, activeCategoryRecord?.ar_category, fasteningId]
  );

  const selectedConstruction = useMemo(
    () => dictionaries.find((d) => d.id === constructionId || d.internalCode === constructionId) || null,
    [dictionaries, constructionId]
  );
  const selectedMaterial = useMemo(
    () => dictionaries.find((d) => d.id === materialId || d.internalCode === materialId) || null,
    [dictionaries, materialId]
  );
  const selectedStone = useMemo(
    () =>
      dictionaries.find(
        (d) =>
          d.id === stoneId ||
          d.internalCode === stoneId ||
          (stoneId === 'st_fianite' && d.id === 'st_cz')
      ) || null,
    [dictionaries, stoneId]
  );
  const selectedStoneIsNone = Boolean(
    !selectedStone ||
      selectedStone.internalCode === 'no_stone' ||
      selectedStone.id === 'st_none' ||
      stoneId === 'st_none' ||
      stoneId === 'no_stone'
  );
  const selectedClasp = useMemo(
    () => dictionaries.find((d) => d.id === claspId || d.internalCode === claspId) || null,
    [dictionaries, claspId]
  );
  const selectedFastening = useMemo(
    () => dictionaries.find((d) => d.id === fasteningId || d.internalCode === fasteningId) || null,
    [dictionaries, fasteningId]
  );

  const categorySubgroups = useMemo(
    () => subgroups.filter((s) => s.category.toLowerCase() === category.toLowerCase()),
    [subgroups, category]
  );

  // Auto-generate bilingual names when not manually edited
  useEffect(() => {
    const generated = generateSmartProductNames({
      category,
      categoryLabelUa: activeCategoryRecord?.name_ua,
      categoryLabelRu: activeCategoryRecord?.name_ru,
      construction: selectedConstruction,
      coating: coatingEntry,
      stone: selectedStone,
    });
    if (!nameUaManual) setNameUa(generated.nameUa);
    if (!nameRuManual) setNameRu(generated.nameRu);
  }, [
    category,
    activeCategoryRecord?.name_ua,
    activeCategoryRecord?.name_ru,
    selectedConstruction,
    coatingEntry,
    selectedStone,
    nameUaManual,
    nameRuManual,
  ]);

  // Length & Ring summaries for factual description generator
  // (NEVER include available ring sizes / stock inventory in product descriptions!)
  const lengthSummary = useMemo(() => {
    if (!isBraceletOrAnklet && !isChainCategory) return { ua: '', ru: '' };
    if (lengthAdjustMode === 'extension' && baseLengthCm.trim()) {
      const ext = extenderCm.trim();
      return ext
        ? {
            ua: `Довжина: ${baseLengthCm.trim()} см + подовжувач ${ext} см.`,
            ru: `Длина: ${baseLengthCm.trim()} см + удлинитель ${ext} см.`,
          }
        : { ua: `Довжина: ${baseLengthCm.trim()} см.`, ru: `Длина: ${baseLengthCm.trim()} см.` };
    }
    if ((lengthAdjustMode === 'sliding' || lengthAdjustMode === 'drawstring' || lengthAdjustMode === 'universal') && (minLengthCm || maxLengthCm)) {
      const range = minLengthCm && maxLengthCm ? `${minLengthCm}–${maxLengthCm} см` : `${minLengthCm || maxLengthCm} см`;
      return lengthAdjustMode === 'drawstring'
        ? { ua: `Регульована довжина (куліска): ${range}.`, ru: `Регулируемая длина (кулиска): ${range}.` }
        : { ua: `Регульована довжина: ${range}.`, ru: `Регулируемая длина: ${range}.` };
    }
    if (lengthAdjustMode === 'positions' && fasteningPositionsRaw.trim()) {
      return {
        ua: `Позиції застібки: ${fasteningPositionsRaw.trim()} см.`,
        ru: `Позиции застёжки: ${fasteningPositionsRaw.trim()} см.`,
      };
    }
    if (baseLengthCm.trim()) {
      return { ua: `Довжина: ${baseLengthCm.trim()} см.`, ru: `Длина: ${baseLengthCm.trim()} см.` };
    }
    return { ua: '', ru: '' };
  }, [isBraceletOrAnklet, isChainCategory, lengthAdjustMode, baseLengthCm, extenderCm, minLengthCm, maxLengthCm, fasteningPositionsRaw]);

  const ringSummary = useMemo(() => {
    if (!isRingCategory) return { ua: '', ru: '' };
    if (ringSizeMode === 'fixed') {
      // Strictly exclude available ring sizes from customer descriptions (availability changes over time)
      return { ua: '', ru: '' };
    }
    if (ringSizeMode === 'universal') {
      return { ua: 'Універсальна посадка.', ru: 'Универсальная посадка.' };
    }
    const range =
      ringMinDiam.trim() && ringMaxDiam.trim()
        ? ` (${formatCustomerRingSizeLabel(ringMinDiam.trim(), 'UA')}–${formatCustomerRingSizeLabel(ringMaxDiam.trim(), 'UA')})`
        : '';
    return { ua: `Регульований розмір${range}.`, ru: `Регулируемый размер${range}.` };
  }, [isRingCategory, ringSizeMode, ringMinDiam, ringMaxDiam]);

  const generatedDesc = useMemo(() => {
    const selectedColors = selectedStoneIsNone
      ? []
      : colorOptions.filter((c) => colorIds.includes(c.internalCode) || colorIds.includes(c.id));
    return generateSmartProductDescriptions({
      category,
      nameUa,
      nameRu,
      construction: selectedConstruction,
      material: selectedMaterial,
      coating: coatingEntry,
      stone: selectedStone,
      colorLabelsUa: selectedColors.map((c) => c.nameUa),
      colorLabelsRu: selectedColors.map((c) => c.nameRu),
      clasp: isBraceletOrAnklet || isChainCategory ? selectedClasp : null,
      fastening:
        (effectiveTemplateSlug === 'earrings' && !selectedConstruction?.definesFastening) ||
        isBroochCategory
          ? selectedFastening
          : null,
      widthMm: isRingCategory ? '' : widthMm,
      heightMm: isRingCategory ? '' : heightMm,
      externalDiameterMm: isRingCategory ? '' : externalDiameterMm,
      internalDiameterMm: '',
      bailSizeMm: isPendantOrCross ? bailSizeMm : '',
      weightG,
      lengthSummaryUa: lengthSummary.ua,
      lengthSummaryRu: lengthSummary.ru,
      ringSummaryUa: ringSummary.ua,
      ringSummaryRu: ringSummary.ru,
    });
  }, [
    category,
    effectiveTemplateSlug,
    isRingCategory,
    isBraceletOrAnklet,
    isChainCategory,
    isPendantOrCross,
    isBroochCategory,
    nameUa,
    nameRu,
    selectedConstruction,
    selectedMaterial,
    coatingEntry,
    selectedStone,
    selectedStoneIsNone,
    colorOptions,
    colorIds,
    selectedClasp,
    selectedFastening,
    widthMm,
    heightMm,
    externalDiameterMm,
    bailSizeMm,
    weightG,
    lengthSummary,
    ringSummary,
  ]);

  const descOutdated =
    (descUaManual && lastGeneratedDescUa && generatedDesc.descriptionUa !== lastGeneratedDescUa) ||
    (descRuManual && lastGeneratedDescRu && generatedDesc.descriptionRu !== lastGeneratedDescRu);

  const applyGeneratedDescriptions = (force = false) => {
    if (force || !descUaManual) {
      setDescUa(generatedDesc.descriptionUa);
      setLastGeneratedDescUa(generatedDesc.descriptionUa);
      if (force) setDescUaManual(false);
    }
    if (force || !descRuManual) {
      setDescRu(generatedDesc.descriptionRu);
      setLastGeneratedDescRu(generatedDesc.descriptionRu);
      if (force) setDescRuManual(false);
    }
  };

  // Sync side tab automatically when category / pairConfig changes
  const sideReq = useMemo(
    () => requiredArSides(effectiveTemplateSlug, pairConfig),
    [effectiveTemplateSlug, pairConfig]
  );
  useEffect(() => {
    if (sideReq.needPrimary) setArActiveSide('primary');
    else if (sideReq.needLeft && !sideReq.needRight) setArActiveSide('left');
    else if (sideReq.needRight && !sideReq.needLeft) setArActiveSide('right');
    else if (arActiveSide === 'primary') setArActiveSide('right');
  }, [sideReq.needPrimary, sideReq.needLeft, sideReq.needRight]);

  // Compute content-hash-based AR-only approval hash (excludes price, stock, descriptions
  // and stays stable when identical approved PNG bytes are uploaded to permanent Storage URLs!)
  const storefrontSourceUrl = useMemo(() => {
    const picked = photos.find((p) => p.id === arPhotoId) || photos.find((p) => p.id === catalogPhotoId) || photos[0];
    return picked?.remoteUrl || picked?.previewUrl || '';
  }, [photos, arPhotoId, catalogPhotoId]);

  const currentArHash = useMemo(
    () =>
      computeArApprovalHash({
        category,
        sourceMode: arSourceMode,
        primaryContentHash: arPrimaryContentHash,
        leftContentHash: arLeftContentHash,
        rightContentHash: arRightContentHash,
        pairConfig: isSideAwareCategory(category) ? pairConfig : null,
        mirroredConfirmed,
        widthMm,
        heightMm,
        externalDiameterMm,
        internalDiameterMm,
        bailSizeMm,
        mainCalibration: mainCal,
        leftCalibration: leftCal,
        rightCalibration: rightCal,
      }),
    [
      category,
      arSourceMode,
      arPrimaryContentHash,
      arLeftContentHash,
      arRightContentHash,
      pairConfig,
      mirroredConfirmed,
      widthMm,
      heightMm,
      externalDiameterMm,
      internalDiameterMm,
      bailSizeMm,
      mainCal,
      leftCal,
      rightCal,
    ]
  );

  const requiredContentHashesReady = useMemo(() => {
    if (sideReq.needPrimary) return Boolean(arPrimaryContentHash);
    const leftOk = !sideReq.needLeft || Boolean(arLeftContentHash);
    const rightOk = !sideReq.needRight || Boolean(arRightContentHash);
    return leftOk && rightOk;
  }, [sideReq, arPrimaryContentHash, arLeftContentHash, arRightContentHash]);

  const arApprovalValid = Boolean(
    requiredContentHashesReady && approvedArHash && approvedArHash === currentArHash
  );

  // Variant & authoritative inventory validation
  const activeVariants = useMemo(
    () => variants.filter((v) => !v.isArchived),
    [variants]
  );
  const hasStockBelowReserved = useMemo(
    () =>
      variants.some((v) => {
        if (v.stockQty === '') return false;
        const n = Math.round(Number(v.stockQty));
        const res = Math.max(0, Math.round(Number(v.reservedQty) || 0));
        return Number.isFinite(n) && n < res;
      }),
    [variants]
  );
  const hasValidPriceAndStock = useMemo(
    () =>
      activeVariants.length > 0 &&
      activeVariants.every(
        (v) =>
          Number(v.retailPrice) > 0 &&
          (v.stockQty !== '' || Boolean(v.dbId)) &&
          Number(v.stockQty || 0) >= 0
      ) &&
      !hasStockBelowReserved,
    [activeVariants, hasStockBelowReserved]
  );
  const hasDuplicateVariant = useMemo(() => {
    const seen = new Set<string>();
    for (const v of activeVariants) {
      const k = v.sizeValue.trim().toLowerCase();
      if (!k) continue;
      if (seen.has(k)) return true;
      seen.add(k);
    }
    return false;
  }, [activeVariants]);
  const hasInvalidRange = useMemo(() => {
    if (isRingCategory && ringSizeMode === 'adjustable' && ringMinDiam && ringMaxDiam) {
      return Number(ringMinDiam) > Number(ringMaxDiam);
    }
    if ((isBraceletOrAnklet || isChainCategory) && minLengthCm && maxLengthCm) {
      return Number(minLengthCm) > Number(maxLengthCm);
    }
    return false;
  }, [isRingCategory, isBraceletOrAnklet, isChainCategory, ringSizeMode, ringMinDiam, ringMaxDiam, minLengthCm, maxLengthCm]);

  const totalStock = useMemo(
    () =>
      activeVariants.reduce(
        (sum, v) => sum + Math.max(0, Math.round(Number(v.stockQty) || 0)),
        0
      ),
    [activeVariants]
  );
  const totalReserved = useMemo(
    () =>
      activeVariants.reduce(
        (sum, v) => sum + Math.max(0, Math.round(Number(v.reservedQty) || 0)),
        0
      ),
    [activeVariants]
  );
  const totalAvailable = useMemo(
    () =>
      activeVariants.reduce(
        (sum, v) =>
          sum + computeAvailableQty(Number(v.stockQty) || 0, Number(v.reservedQty) || 0),
        0
      ),
    [activeVariants]
  );

  // Gross margin & markup % (calculated ONLY when both valid positive purchase cost and retail price exist)
  const marginStats = useMemo(() => {
    const cost = basePurchaseCost.trim() !== '' ? Number(basePurchaseCost) : NaN;
    if (!Number.isFinite(cost) || cost <= 0) return null;
    const baseRetail = basePrice.trim() !== '' ? Number(basePrice) : NaN;
    const firstVariantRetail = Number(activeVariants[0]?.retailPrice);
    const retail =
      Number.isFinite(baseRetail) && baseRetail > 0
        ? baseRetail
        : Number.isFinite(firstVariantRetail) && firstVariantRetail > 0
          ? firstVariantRetail
          : NaN;
    if (!Number.isFinite(retail) || retail <= 0) return null;
    const grossMarginUah = Math.round((retail - cost) * 100) / 100;
    const markupPct = Math.round(((retail - cost) / cost) * 100);
    return { grossMarginUah, markupPct };
  }, [basePurchaseCost, basePrice, activeVariants]);

  const readiness = useMemo(
    () =>
      validatePublicationReadiness({
        category: effectiveTemplateSlug,
        sku: autoSku,
        skuPending,
        nameUa,
        nameRu,
        storefrontPhotoCount: photos.length,
        variants,
        hasValidPriceAndStock,
        hasDuplicateVariant,
        hasInvalidRange,
        pairConfig: isSideAware ? pairConfig : null,
        hasPrimaryArAsset: Boolean(arPrimaryUrl),
        hasLeftArAsset: Boolean(arLeftUrl),
        hasRightArAsset: Boolean(arRightUrl),
        mirroredConfirmed,
        leftMirroredFromRight,
        arChecklist,
        arApprovalValid,
        approvedArHash,
        currentArHash,
        legacyArExempt,
      }),
    [
      effectiveTemplateSlug,
      autoSku,
      skuPending,
      nameUa,
      nameRu,
      photos.length,
      variants,
      hasValidPriceAndStock,
      hasDuplicateVariant,
      hasInvalidRange,
      isSideAware,
      pairConfig,
      arPrimaryUrl,
      arLeftUrl,
      arRightUrl,
      mirroredConfirmed,
      leftMirroredFromRight,
      arChecklist,
      arApprovalValid,
      approvedArHash,
      currentArHash,
      legacyArExempt,
    ]
  );

  const activeArUrl = arActiveSide === 'left' ? arLeftUrl : arActiveSide === 'right' ? arRightUrl : arPrimaryUrl;
  const activeArSource =
    (arActiveSide === 'left' ? arLeftSource : arActiveSide === 'right' ? arRightSource : arPrimarySource) ||
    (arSourceMode === 'technical' && technicalArPhotoUrl ? technicalArPhotoUrl : storefrontSourceUrl) ||
    activeArUrl;
  const activeCal = arActiveSide === 'left' ? leftCal : arActiveSide === 'right' ? rightCal : mainCal;
  const setActiveCal = (next: StudioSideCalibration) => {
    if (arActiveSide === 'left') setLeftCal(next);
    else if (arActiveSide === 'right') setRightCal(next);
    else setMainCal(next);
  };
  const setActiveArUrl = (url: string, orig?: string, precomputedHash?: string) => {
    const updateSide = (
      setUrl: React.Dispatch<React.SetStateAction<string>>,
      setSrc: React.Dispatch<React.SetStateAction<string>>,
      setHash: React.Dispatch<React.SetStateAction<string>>
    ) => {
      setUrl(url);
      if (orig) setSrc(orig);
      if (precomputedHash) {
        setHash(precomputedHash);
      } else if (!url) {
        setHash('');
      } else {
        setHash('');
        void computeMediaContentHash(url).then((h) => {
          if (h) setHash(h);
        });
      }
    };

    if (arActiveSide === 'left') {
      setMirroredConfirmed(false);
      updateSide(setArLeftUrl, setArLeftSource, setArLeftContentHash);
      setLeftMirroredFromRight(false);
    } else if (arActiveSide === 'right') {
      setMirroredConfirmed(false);
      updateSide(setArRightUrl, setArRightSource, setArRightContentHash);
    } else {
      updateSide(setArPrimaryUrl, setArPrimarySource, setArPrimaryContentHash);
    }
  };

  // Non-destructive AR background removal using existing spriteProcessing.ts utilities
  const photoSource = arSourceMode === 'technical' ? technicalArPhotoUrl
    : arSourceMode === 'storefront' ? storefrontSourceUrl : '';
  useEffect(() => {
    if (category === 'bracelet' && arPreviewBg === 'model') setArPreviewBg('checker');
  }, [category, arPreviewBg]);
  const [wristPreview, setWristPreview] = useState<'candidate' | 'current' | null>(null);
  const [candidate, setCandidate] = useState<Awaited<ReturnType<typeof prepareBraceletPhoto>> | null>(null);
  const [split, setSplit] = useState(50);
  const [zoom, setZoom] = useState(false);
  const requestId = useRef(0);
  useEffect(() => {
    setCandidate(null);
    setWristPreview(null);
    return () => { requestId.current++; };
  }, [photoSource, category, productId, arActiveSide, activeArUrl, arSourceMode]);

  const applyBracelet = () => {
    if (!candidate) return;
    setActiveArUrl(candidate.png, candidate.original);
    setCandidate(null);
    setWristPreview(null);
  };

  const handlePrepareArFromSource = async () => {
    const src = photoSource;
    const id = ++requestId.current;
    setCandidate(null);
    if (!src) {
      const msg = isUa
        ? 'Спочатку завантажте фото товару в розділі 02.'
        : 'Сначала загрузите фото товара в разделе 02.';
      setArError(msg);
      setArNotice(null);
      return;
    }
    setArBusy(true);
    setArNotice(null);
    setArError(null);
    try {
      const resp = await fetch(src);
      if (!resp.ok) throw Error('photo');
      const rawBlob = await resp.blob();
      const noBg = await removeBackgroundFast(rawBlob);
      if (id !== requestId.current) return;
      if (category === 'bracelet') {
        const preview = await prepareBraceletPhoto(rawBlob, noBg);
        if (id !== requestId.current) return;
        setSplit(50);
        setZoom(false);
        setCandidate(preview);
        return;
      }
      const origDataUrl = await blobToDataUrl(rawBlob);
      const finalBlob = await trimTransparentPng(noBg, true);
      const outDataUrl = await blobToDataUrl(finalBlob);
      const outHash = await computeDataUrlContentHash(outDataUrl);
      if (id !== requestId.current) return;
      setActiveArUrl(outDataUrl, origDataUrl, outHash);
      setArNotice(
        isUa
          ? 'Фон видалено без генерації. Перевірте контури або підкоригуйте маску вручну.'
          : 'Фон удалён без генерации. Проверьте контуры или подкорректируйте маску вручную.'
      );
    } catch {
      setArError(
        isUa
          ? 'Не вдалося обробити зображення. Спробуйте завантажити готовий PNG без фону.'
          : 'Не удалось обработать изображение. Попробуйте загрузить готовый PNG без фона.'
      );
    } finally {
      setArBusy(false);
    }
  };

  const handleUploadArPng = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setArError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        void computeDataUrlContentHash(dataUrl).then((hash) => {
          setActiveArUrl(dataUrl, dataUrl, hash);
        });
        setArSourceMode('existing_png');
        setArNotice(isUa ? 'Готовий PNG завантажено (оригінал збережено).' : 'Готовый PNG загружен (оригинал сохранён).');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleMirrorRightToLeft = async () => {
    if (!arRightUrl) return;
    setArBusy(true);
    setArError(null);
    try {
      const mirrored = await flipDataUrlHorizontal(arRightUrl);
      const mirroredHash = await computeDataUrlContentHash(mirrored);
      setArLeftUrl(mirrored);
      setArLeftContentHash(mirroredHash);
      setArLeftSource(mirrored);
      setLeftCal({ ...rightCal, anchorX: 1 - rightCal.anchorX,
        rotationDeg: -rightCal.rotationDeg, offsetX: -rightCal.offsetX });
      setLeftMirroredFromRight(true);
      setMirroredConfirmed(false);
      setArNotice(
        isUa
          ? 'Лівий спрайт віддзеркалено з правого. Підтвердіть відповідність реальній парі.'
          : 'Левый спрайт отзеркален с правого. Подтвердите соответствие реальной паре.'
      );
    } catch {
      setArError(isUa ? 'Помилка віддзеркалення зображення.' : 'Ошибка отзеркаливания изображения.');
    } finally {
      setArBusy(false);
    }
  };

  const handleUploadTechnicalPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setTechnicalArPhotoUrl(reader.result);
        setArSourceMode('technical');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleToggleRingChip = (chip: string) => {
    const cleanChip = formatCustomerRingSizeLabel(chip, lang);
    const matchesChip = (val: string) =>
      formatCustomerRingSizeLabel(val, lang).toLowerCase() === cleanChip.toLowerCase();
    const exists = variants.some((v) => !v.isArchived && matchesChip(v.sizeValue));
    if (exists) {
      setVariants((prev) =>
        prev.flatMap((v) => {
          if (!matchesChip(v.sizeValue)) return [v];
          return v.dbId ? [{ ...v, isArchived: true }] : [];
        })
      );
    } else {
      setVariants((prev) => [
        ...prev.filter(
          (v) =>
            v.dbId ||
            (v.sizeValue !== 'Універсальний' &&
              v.sizeValue !== 'Универсальный' &&
              v.sizeValue !== 'Регульований' &&
              v.sizeValue !== 'Регулируемый')
        ),
        {
          localId: createVarId(),
          dbId: null,
          reservedQty: 0,
          isArchived: false,
          stockDirty: true,
          label: cleanChip,
          sizeValue: cleanChip,
          retailPrice: basePrice || '',
          purchasePrice: basePurchaseCost || '',
          stockQty: '1',
        },
      ]);
    }
  };

  const handleAddCustomRingSize = () => {
    const raw = customRingSize.trim();
    if (!raw) return;
    const val = formatCustomerRingSizeLabel(raw, lang);
    if (!val) return;
    if (
      variants.some(
        (v) =>
          !v.isArchived &&
          formatCustomerRingSizeLabel(v.sizeValue, lang).toLowerCase() === val.toLowerCase()
      )
    ) {
      return;
    }
    setVariants((prev) => [
      ...prev.filter(
        (v) =>
          v.dbId ||
          (v.sizeValue !== 'Універсальний' &&
            v.sizeValue !== 'Универсальный' &&
            v.sizeValue !== 'Регульований' &&
            v.sizeValue !== 'Регулируемый')
      ),
      {
        localId: createVarId(),
        dbId: null,
        reservedQty: 0,
        isArchived: false,
        stockDirty: true,
        label: val,
        sizeValue: val,
        retailPrice: basePrice || '',
        purchasePrice: basePurchaseCost || '',
        stockQty: '1',
      },
    ]);
    setCustomRingSize('');
  };

  const handleApplyBasePriceToAll = () => {
    setVariants((prev) =>
      prev.map((v) => ({
        ...v,
        retailPrice: basePrice || v.retailPrice,
        purchasePrice: basePurchaseCost || v.purchasePrice,
      }))
    );
  };

  // Persists ALL local media into IndexedDB and builds a complete, reload-safe draft snapshot
  const persistCompleteLocalDraft = useCallback(
    async (overrides?: {
      productId?: string | null;
      galleryUrls?: string[];
      arPrimaryUrl?: string;
      arLeftUrl?: string;
      arRightUrl?: string;
    }): Promise<SavedStudioDraftRecord> => {
      const persistMediaRef = async (
        src: string,
        slot: string,
        fileName?: string,
        knownHash?: string
      ): Promise<{ ref: string; contentHash: string }> => {
        if (!src) return { ref: '', contentHash: '' };
        if (isDurableHttpUrl(src)) {
          return { ref: src, contentHash: knownHash || '' };
        }
        if (isIdbMediaRef(src)) {
          return { ref: src, contentHash: knownHash || '' };
        }
        if (src.startsWith('data:')) {
          const saved = await storeDraftMedia({
            draftId,
            slot,
            dataUrl: src,
            fileName,
            contentHash: knownHash || undefined,
          });
          return { ref: saved.ref, contentHash: saved.contentHash };
        }
        if (src.startsWith('blob:')) {
          try {
            const resp = await fetch(src);
            const blob = await resp.blob();
            const saved = await storeDraftMediaFromBlob({
              draftId,
              slot,
              blob,
              fileName,
            });
            return { ref: saved.ref, contentHash: saved.contentHash };
          } catch {
            return { ref: '', contentHash: '' };
          }
        }
        return { ref: '', contentHash: '' };
      };

      // Persist all storefront photos durably (remoteUrl or IndexedDB ref — NEVER blob: URLs)
      const serializedPhotos: SerializedDraftPhoto[] = [];
      for (let i = 0; i < photos.length; i++) {
        const p = photos[i];
        const uploadedOverride = overrides?.galleryUrls?.[i];
        const remote = uploadedOverride && isDurableHttpUrl(uploadedOverride)
          ? uploadedOverride
          : p.remoteUrl && isDurableHttpUrl(p.remoteUrl)
            ? p.remoteUrl
            : undefined;
        if (remote) {
          serializedPhotos.push({
            id: p.id,
            fileName: p.fileName || `photo_${i + 1}.jpg`,
            remoteUrl: remote,
            sizeLabel: p.sizeLabel,
          });
          continue;
        }
        const blob = p.optimizedFile || p.file;
        if (blob) {
          const saved = await storeDraftMediaFromBlob({
            draftId,
            slot: `photo_${p.id}`,
            blob,
            fileName: p.fileName || `photo_${i + 1}.jpg`,
          });
          serializedPhotos.push({
            id: p.id,
            fileName: p.fileName || `photo_${i + 1}.jpg`,
            idbRef: saved.ref,
            contentHash: saved.contentHash,
            sizeLabel: p.sizeLabel,
          });
        } else if (p.previewUrl) {
          const saved = await persistMediaRef(p.previewUrl, `photo_${p.id}`, p.fileName);
          if (saved.ref) {
            serializedPhotos.push({
              id: p.id,
              fileName: p.fileName || `photo_${i + 1}.jpg`,
              remoteUrl: isDurableHttpUrl(saved.ref) ? saved.ref : undefined,
              idbRef: isIdbMediaRef(saved.ref) ? saved.ref : undefined,
              contentHash: saved.contentHash || undefined,
              sizeLabel: p.sizeLabel,
            });
          }
        }
      }

      const [
        techSaved,
        primarySaved,
        leftSaved,
        rightSaved,
        primarySrcSaved,
        leftSrcSaved,
        rightSrcSaved,
      ] = await Promise.all([
        persistMediaRef(technicalArPhotoUrl, 'technical_ar', 'technical_ar.jpg'),
        persistMediaRef(overrides?.arPrimaryUrl ?? arPrimaryUrl, 'ar_primary', 'ar_primary.png', arPrimaryContentHash),
        persistMediaRef(overrides?.arLeftUrl ?? arLeftUrl, 'ar_left', 'ar_left.png', arLeftContentHash),
        persistMediaRef(overrides?.arRightUrl ?? arRightUrl, 'ar_right', 'ar_right.png', arRightContentHash),
        persistMediaRef(arPrimarySource, 'ar_primary_src', 'ar_primary_src.png'),
        persistMediaRef(arLeftSource, 'ar_left_src', 'ar_left_src.png'),
        persistMediaRef(arRightSource, 'ar_right_src', 'ar_right_src.png'),
      ]);

      const resolvedProductId = overrides?.productId !== undefined ? overrides.productId : productId;
      const fullState: SmartStudioDraftState = {
        version: 2,
        draftId,
        productId: resolvedProductId,
        sku: autoSku,
        skuPreserved: Boolean(autoSku && !skuPending),
        skuPending,
        step: 1,
        category,
        subgroupSlug,
        constructionId,
        materialId,
        coatingId,
        stoneId,
        colorIds: selectedStoneIsNone ? [] : [...colorIds],
        nameUa,
        nameRu,
        nameUaManual,
        nameRuManual,
        descUa,
        descRu,
        descUaManual,
        descRuManual,
        lastGeneratedDescUa,
        lastGeneratedDescRu,
        widthMm,
        heightMm,
        externalDiameterMm,
        internalDiameterMm,
        bailSizeMm,
        weightG,
        attachmentType,
        pendantIncludesChain,
        claspId,
        fasteningId,
        pairConfig,
        ringSizeMode,
        ringSizingStandard,
        ringMinDiam,
        ringMaxDiam,
        lengthAdjustMode,
        baseLengthCm,
        extenderCm,
        minLengthCm,
        maxLengthCm,
        fasteningPositionsRaw,
        basePrice,
        basePurchaseCost,
        purchasePriceDirty,
        variants: variants.map((v) => ({ ...v })),
        photos: serializedPhotos,
        catalogPhotoId,
        arPhotoId,
        technicalArPhotoRef: techSaved.ref,
        arSourceMode,
        arActiveSide,
        arPrimaryRef: primarySaved.ref,
        arPrimaryContentHash: arPrimaryContentHash || primarySaved.contentHash,
        arLeftRef: leftSaved.ref,
        arLeftContentHash: arLeftContentHash || leftSaved.contentHash,
        arRightRef: rightSaved.ref,
        arRightContentHash: arRightContentHash || rightSaved.contentHash,
        arPrimarySourceRef: primarySrcSaved.ref,
        arLeftSourceRef: leftSrcSaved.ref,
        arRightSourceRef: rightSrcSaved.ref,
        leftMirroredFromRight,
        mirroredConfirmed,
        mainCal: { ...mainCal },
        leftCal: { ...leftCal },
        rightCal: { ...rightCal },
        arChecklist: { ...arChecklist },
        approvedArHash,
        arApprovalStatus: arApprovalValid
          ? 'approved'
          : serverArApprovalStatus === 'pending_review'
            ? 'pending_review'
            : 'unapproved',
        baseUpdatedAt,
        productVersion,
        revisionVersion,
        isPublishedProduct,
        hasPendingRevision,
        legacyArExempt: Boolean(resolvedProductId && legacyArExempt),
      };

      const record: SavedStudioDraftRecord = {
        draftId,
        productId: resolvedProductId,
        sku: autoSku,
        category,
        nameUa,
        nameRu,
        updatedAt: new Date().toISOString(),
        source: 'local',
        recordKind: isPublishedProduct ? 'revision' : 'draft',
        baseUpdatedAt,
        productVersion,
        revisionVersion,
        state: fullState,
      };
      saveLocalStudioDraft(record);
      setLocalDrafts(loadLocalStudioDrafts());
      return record;
    },
    [
      draftId,
      productId,
      autoSku,
      skuPending,
      category,
      subgroupSlug,
      constructionId,
      materialId,
      coatingId,
      stoneId,
      selectedStoneIsNone,
      colorIds,
      nameUa,
      nameRu,
      nameUaManual,
      nameRuManual,
      descUa,
      descRu,
      descUaManual,
      descRuManual,
      lastGeneratedDescUa,
      lastGeneratedDescRu,
      widthMm,
      heightMm,
      externalDiameterMm,
      internalDiameterMm,
      bailSizeMm,
      weightG,
      attachmentType,
      pendantIncludesChain,
      claspId,
      fasteningId,
      pairConfig,
      ringSizeMode,
      ringSizingStandard,
      ringMinDiam,
      ringMaxDiam,
      lengthAdjustMode,
      baseLengthCm,
      extenderCm,
      minLengthCm,
      maxLengthCm,
      fasteningPositionsRaw,
      basePrice,
      basePurchaseCost,
      purchasePriceDirty,
      variants,
      photos,
      catalogPhotoId,
      arPhotoId,
      technicalArPhotoUrl,
      arSourceMode,
      arActiveSide,
      arPrimaryUrl,
      arPrimaryContentHash,
      arLeftUrl,
      arLeftContentHash,
      arRightUrl,
      arRightContentHash,
      arPrimarySource,
      arLeftSource,
      arRightSource,
      leftMirroredFromRight,
      mirroredConfirmed,
      mainCal,
      leftCal,
      rightCal,
      arChecklist,
      approvedArHash,
      arApprovalValid,
      serverArApprovalStatus,
      baseUpdatedAt,
      productVersion,
      revisionVersion,
      isPublishedProduct,
      hasPendingRevision,
      legacyArExempt,
    ]
  );

  // Persist draft (or published-product draft revision) or publish via backend API
  const handleSave = async (targetStatus: 'draft' | 'published') => {
    setStatusBanner(null);

    if (inventoryHydrating) {
      setStatusBanner({
        kind: 'warn',
        text: isUa
          ? 'Зачекайте завершення завантаження точних залишків і резервів товару.'
          : 'Дождитесь завершения загрузки точных остатков и резервов товара.',
      });
      return;
    }

    if (hasStockBelowReserved) {
      setShowPublishConfirm(false);
      scrollToSection(5);
      setStatusBanner({
        kind: 'err',
        text: isUa
          ? 'Неможливо зменшити загальний залишок нижче зарезервованої кількості в активних замовленнях.'
          : 'Нельзя уменьшить общий остаток ниже зарезервированного количества в активных заказах.',
      });
      return;
    }

    if (targetStatus === 'published' && !readiness.canPublish) {
      const firstMissing = readiness.items.find((i) => !i.ok);
      if (firstMissing) scrollToSection(firstMissing.step);
      setStatusBanner({
        kind: 'err',
        text: isUa
          ? 'Публікацію заблоковано: виконайте всі обов’язкові пункти чеклисту та підтвердіть актуальний AR-актив.'
          : 'Публикация заблокирована: выполните все обязательные пункты чеклиста и подтвердите актуальный AR-актив.',
      });
      return;
    }

    setSaving(true);
    try {
      // Always persist complete recoverable local draft first (including durable IndexedDB media)
      const localRecord = await persistCompleteLocalDraft();

      // Upload storefront photos — FAIL FAST on publish (NEVER push blob:/data: URLs!)
      const uploadedGallery: string[] = [];
      const updatedPhotoRemoteMap = new Map<string, string>();
      for (let i = 0; i < photos.length; i++) {
        const p = photos[i];
        if (p.remoteUrl && isDurableHttpUrl(p.remoteUrl)) {
          uploadedGallery.push(p.remoteUrl);
          continue;
        }
        if (targetStatus === 'published') {
          let blobToUpload: Blob | null = p.optimizedFile || p.file || null;
          if (!blobToUpload && p.previewUrl.startsWith('data:')) {
            blobToUpload = dataUrlToBlob(p.previewUrl);
          }
          if (!blobToUpload) {
            setShowPublishConfirm(false);
            setStatusBanner({
              kind: 'err',
              text: isUa
                ? `Публікацію скасовано: фото #${i + 1} (${p.fileName}) недоступне для завантаження. Перезавантажте фото на кроці 2. Чернетку збережено локально.`
                : `Публикация отменена: фото #${i + 1} (${p.fileName}) недоступно для загрузки. Перезагрузите фото на шаге 2. Черновик сохранён локально.`,
            });
            return;
          }
          try {
            const uploadedUrl = await uploadMediaBlob(autoSku, `gallery_${i + 1}`, blobToUpload);
            if (!isDurableHttpUrl(uploadedUrl)) {
              throw new Error('Invalid uploaded URL');
            }
            uploadedGallery.push(uploadedUrl);
            updatedPhotoRemoteMap.set(p.id, uploadedUrl);
          } catch (uploadErr) {
            const reason = uploadErr instanceof Error ? uploadErr.message : '';
            setShowPublishConfirm(false);
            setStatusBanner({
              kind: 'err',
              text: isUa
                ? `Помилка завантаження фото #${i + 1} (${p.fileName}) у сховище${reason ? `: ${reason}` : ''}. Публікацію зупинено, чернетку збережено локально.`
                : `Ошибка загрузки фото #${i + 1} (${p.fileName}) в хранилище${reason ? `: ${reason}` : ''}. Публикация остановлена, черновик сохранён локально.`,
            });
            return;
          }
        } else if (isDurableHttpUrl(p.previewUrl)) {
          uploadedGallery.push(p.previewUrl);
        }
      }

      if (updatedPhotoRemoteMap.size > 0) {
        setPhotos((prev) =>
          prev.map((p) => {
            const url = updatedPhotoRemoteMap.get(p.id);
            return url ? { ...p, remoteUrl: url } : p;
          })
        );
      }

      // Upload required AR sprites — FAIL FAST on publish (NEVER send data:/blob: on publish!)
      const uploadArIfNeeded = async (
        rawUrl: string,
        slot: string,
        labelUa: string,
        labelRu: string,
        required: boolean
      ): Promise<{ ok: true; url: string } | { ok: false; error: string }> => {
        if (!rawUrl) {
          return required
            ? {
                ok: false,
                error: isUa
                  ? `Відсутній обов’язковий ${labelUa}.`
                  : `Отсутствует обязательный ${labelRu}.`,
              }
            : { ok: true, url: '' };
        }
        if (isDurableHttpUrl(rawUrl)) {
          return { ok: true, url: rawUrl };
        }
        if (targetStatus !== 'published') {
          return { ok: true, url: '' };
        }
        try {
          const blob = rawUrl.startsWith('data:')
            ? dataUrlToBlob(rawUrl)
            : await fetch(rawUrl).then((r) => r.blob());
          const uploaded = await uploadMediaBlob(autoSku, slot, blob);
          if (!isDurableHttpUrl(uploaded)) {
            throw new Error('Invalid uploaded AR URL');
          }
          return { ok: true, url: uploaded };
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          return {
            ok: false,
            error: isUa
              ? `Не вдалося завантажити ${labelUa} у сховище${msg ? `: ${msg}` : ''}. Публікацію зупинено, чернетку збережено локально.`
              : `Не удалось загрузить ${labelRu} в хранилище${msg ? `: ${msg}` : ''}. Публикация остановлена, черновик сохранён локально.`,
          };
        }
      };

      const arRequiredForPublish = targetStatus === 'published' && (!legacyArExempt || arApprovalValid);

      const primaryArRes = await uploadArIfNeeded(
        arPrimaryUrl,
        'ar_primary',
        'основний AR-спрайт',
        'основной AR-спрайт',
        arRequiredForPublish && sideReq.needPrimary
      );
      if (!primaryArRes.ok) {
        setShowPublishConfirm(false);
        setStatusBanner({ kind: 'err', text: primaryArRes.error });
        return;
      }

      const leftArRes = await uploadArIfNeeded(
        arLeftUrl,
        'ar_left',
        'лівий AR-спрайт',
        'левый AR-спрайт',
        arRequiredForPublish && sideReq.needLeft
      );
      if (!leftArRes.ok) {
        setShowPublishConfirm(false);
        setStatusBanner({ kind: 'err', text: leftArRes.error });
        return;
      }

      const rightArRes = await uploadArIfNeeded(
        arRightUrl,
        'ar_right',
        'правий AR-спрайт',
        'правый AR-спрайт',
        arRequiredForPublish && sideReq.needRight
      );
      if (!rightArRes.ok) {
        setShowPublishConfirm(false);
        setStatusBanner({ kind: 'err', text: rightArRes.error });
        return;
      }

      const finalPrimaryAr = primaryArRes.url;
      const finalLeftAr = leftArRes.url;
      const finalRightAr = rightArRes.url;

      // Update AR sprite URLs to permanent Storage URLs WITHOUT changing byte-level content hashes
      if (finalPrimaryAr && finalPrimaryAr !== arPrimaryUrl) setArPrimaryUrl(finalPrimaryAr);
      if (finalLeftAr && finalLeftAr !== arLeftUrl) setArLeftUrl(finalLeftAr);
      if (finalRightAr && finalRightAr !== arRightUrl) setArRightUrl(finalRightAr);

      // Final client durability guard before calling publish API
      if (targetStatus === 'published') {
        const hasNonDurableGallery = uploadedGallery.length === 0 || uploadedGallery.some((u) => !isDurableHttpUrl(u));
        if (hasNonDurableGallery) {
          setShowPublishConfirm(false);
          setStatusBanner({
            kind: 'err',
            text: isUa
              ? 'Публікацію заблоковано: не всі фотографії мають постійне посилання у сховищі.'
              : 'Публикация заблокирована: не все фотографии имеют постоянную ссылку в хранилище.',
          });
          return;
        }
      }

      // Keep local draft synced with any uploaded remote URLs (never transmit legacyArExempt to server)
      const { legacyArExempt: _omitLegacyArExempt, ...localStateWithoutLegacyFlag } =
        localRecord.state as SmartStudioDraftState;
      void _omitLegacyArExempt;
      const serverDraftMeta = {
        ...localStateWithoutLegacyFlag,
        photos: (localRecord.state as SmartStudioDraftState).photos.map((sp, idx) => ({
          ...sp,
          remoteUrl: uploadedGallery[idx] || sp.remoteUrl,
        })),
      };

      const parsedPurchasePrice =
        basePurchaseCost.trim() !== '' &&
        Number.isFinite(Number(basePurchaseCost)) &&
        Number(basePurchaseCost) > 0
          ? Number(basePurchaseCost)
          : null;

      const payload = {
        productId: productId || undefined,
        ourSku: autoSku,
        skuPending,
        category,
        subgroupSlug: subgroupSlug || undefined,
        nameUa: nameUa.trim(),
        nameRu: nameRu.trim(),
        materialId: selectedMaterial?.id,
        materialUa: selectedMaterial?.nameUa,
        materialRu: selectedMaterial?.nameRu,
        coatingId: coatingEntry?.id,
        coatingUa: coatingEntry?.nameUa,
        coatingRu: coatingEntry?.nameRu,
        insertStoneId: selectedStone?.id,
        insertStoneUa: selectedStone?.nameUa,
        insertStoneRu: selectedStone?.nameRu,
        stoneColors: selectedStoneIsNone ? [] : colorIds,
        descriptionUa: descUa.trim() || generatedDesc.descriptionUa,
        descriptionRu: descRu.trim() || generatedDesc.descriptionRu,
        descriptionUaManual: descUaManual,
        descriptionRuManual: descRuManual,
        claspTypeId: isBraceletOrAnklet || isChainCategory ? selectedClasp?.id : undefined,
        claspType:
          (isBraceletOrAnklet || isChainCategory) && selectedClasp
            ? getDictionaryEntryLabel(selectedClasp, lang)
            : undefined,
        constructionTypeId: selectedConstruction?.id,
        constructionTypeUa: selectedConstruction?.nameUa,
        constructionTypeRu: selectedConstruction?.nameRu,
        fasteningTypeId:
          (effectiveTemplateSlug === 'earrings' && !selectedConstruction?.definesFastening) ||
          isBroochCategory
            ? selectedFastening?.id
            : undefined,
        fasteningTypeUa:
          (effectiveTemplateSlug === 'earrings' && !selectedConstruction?.definesFastening) ||
          isBroochCategory
            ? selectedFastening?.nameUa
            : undefined,
        fasteningTypeRu:
          (effectiveTemplateSlug === 'earrings' && !selectedConstruction?.definesFastening) ||
          isBroochCategory
            ? selectedFastening?.nameRu
            : undefined,
        pairConfig: isSideAware ? pairConfig : undefined,
        attachmentType: isPendantOrCross ? attachmentType : undefined,
        pendantIncludesChain: isPendantOrCross ? pendantIncludesChain : undefined,
        ringSizeMode: isRingCategory ? ringSizeMode : undefined,
        ringSizingStandard: isRingCategory ? ringSizingStandard : undefined,
        ringMinDiameterMm:
          isRingCategory && ringSizeMode === 'adjustable' && ringMinDiam
            ? Number(ringMinDiam)
            : undefined,
        ringMaxDiameterMm:
          isRingCategory && ringSizeMode === 'adjustable' && ringMaxDiam
            ? Number(ringMaxDiam)
            : undefined,
        lengthAdjustMode: isBraceletOrAnklet || isChainCategory ? lengthAdjustMode : undefined,
        baseLengthCm: baseLengthCm ? Number(baseLengthCm) : undefined,
        minLengthCm: minLengthCm ? Number(minLengthCm) : undefined,
        maxLengthCm: maxLengthCm ? Number(maxLengthCm) : undefined,
        fasteningPositionsCm: fasteningPositionsRaw
          .split(/[,\s]+/)
          .map(Number)
          .filter((n) => Number.isFinite(n) && n > 0),
        widthMm: isRingCategory ? undefined : widthMm ? Number(widthMm) : undefined,
        heightMm: isRingCategory ? undefined : heightMm ? Number(heightMm) : undefined,
        externalDiameterMm: isRingCategory ? undefined : externalDiameterMm || undefined,
        internalDiameterMm: undefined,
        bailSizeMm: isPendantOrCross ? bailSizeMm || undefined : undefined,
        weightGrams: weightG ? Number(weightG) : undefined,
        catalogImageUrl: uploadedGallery[0] || undefined,
        galleryImages: uploadedGallery,
        technicalArPhotoUrl: isDurableHttpUrl(technicalArPhotoUrl) ? technicalArPhotoUrl : undefined,
        arSourceMode,
        tryonSpriteUrl: finalPrimaryAr || undefined,
        tryonSpriteLeftUrl: finalLeftAr || undefined,
        tryonSpriteRightUrl: finalRightAr || undefined,
        arPrimaryContentHash,
        arLeftContentHash,
        arRightContentHash,
        arMirroredConfirmed: mirroredConfirmed,
        arCalibration: { main: mainCal, left: leftCal, right: rightCal },
        anchorX: mainCal.anchorX,
        anchorY: mainCal.anchorY,
        defaultScale: mainCal.scale,
        baseAngleDeg: mainCal.rotationDeg,
        fitOffsetX: mainCal.offsetX,
        fitOffsetY: mainCal.offsetY,
        purchasePriceDirty,
        purchasePrice: !productId || purchasePriceDirty ? parsedPurchasePrice : undefined,
        publicationStatus: targetStatus,
        baseUpdatedAt: baseUpdatedAt || undefined,
        productVersion: productVersion ?? undefined,
        revisionVersion: revisionVersion ?? undefined,
        arApprovalStatus: arApprovalValid ? 'approved' : 'unapproved',
        arApprovedHash: arApprovalValid ? approvedArHash : '',
        arQualityChecklist: arChecklist,
        draftMeta: serverDraftMeta,
        variants: variants.map((v, idx) => {
          const isExplicitStockEdit = Boolean(v.stockDirty || !v.dbId);
          return {
            dbId: v.dbId || undefined,
            variantSize: v.sizeValue || v.label,
            variantSku: buildVariantSku(autoSku, v.sizeValue || String(idx + 1)),
            retailPrice: Number(v.retailPrice) || 0,
            stockDirty: isExplicitStockEdit,
            // Preserve live DB stock_qty for existing variants unless staff explicitly edited stockQty
            stockQty:
              !isExplicitStockEdit
                ? undefined
                : v.stockQty !== '' && Number.isFinite(Number(v.stockQty))
                  ? Math.max(0, Math.round(Number(v.stockQty)))
                  : v.dbId && !inventoryHydrated
                    ? undefined
                    : 0,
            isArchived: Boolean(v.isArchived),
            lengthMode: v.lengthMode === 'extension' ? 'adjustable' : 'fixed',
            baseLengthCm: v.baseLengthCm ? Number(v.baseLengthCm) : baseLengthCm ? Number(baseLengthCm) : null,
            extenderCm: v.extenderCm ? Number(v.extenderCm) : extenderCm ? Number(extenderCm) : null,
          };
        }),
      };

      const headers = await buildStaffAuthHeaders();
      const res = await fetch('/api/admin/products/save', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        productId?: string;
        publicationStatus?: 'draft' | 'published';
        legacyArExempt?: boolean;
        arApprovalStatus?: ServerArApprovalStatus;
        savedAsRevision?: boolean;
        baseUpdatedAt?: string | null;
        updatedAt?: string | null;
        productVersion?: number | null;
        revisionVersion?: number | null;
        conflict?: boolean;
        code?: string;
        error?: string;
        migrationRequired?: boolean;
        issues?: Array<{ messageUa?: string; messageRu?: string; step?: number }>;
        variants?: Array<{
          id?: string;
          variant_size?: string;
          stock_qty?: number;
          reserved_qty?: number;
          is_archived?: boolean;
        }>;
      };

      if (!res.ok || !json.ok) {
        if (json.migrationRequired) {
          setShowPublishConfirm(false);
          setStatusBanner({
            kind: targetStatus === 'draft' ? 'warn' : 'err',
            text:
              targetStatus === 'draft'
                ? isUa
                  ? 'Чернетку повністю збережено локально в браузері (включно з фото та AR). Серверне збереження запрацює після виконання SQL-міграції V9 у Supabase.'
                  : 'Черновик полностью сохранён локально в браузере (включая фото и AR). Серверное сохранение заработает после выполнения SQL-миграции V9 в Supabase.'
                : isUa
                  ? 'Публікацію заблоковано: SQL-міграція Smart Product Studio V9 ще не виконана в Supabase. Вашу чернетку збережено локально.'
                  : 'Публикация заблокирована: SQL-миграция Smart Product Studio V9 ещё не выполнена в Supabase. Ваш черновик сохранён локально.',
          });
          return;
        }
        if (res.status === 409 && json.conflict) {
          setShowPublishConfirm(false);
          const isRevConflict = json.code === 'revision_conflict';
          setStatusBanner({
            kind: 'err',
            text: isRevConflict
              ? isUa
                ? 'Конфлікт чернетки: цю чернетку змін було оновлено в іншій сесії. Перезавантажте товар перед збереженням.'
                : 'Конфликт черновика: этот черновик изменений был обновлён в другой сессии. Перезагрузите товар перед сохранением.'
              : isUa
                ? 'Конфлікт версій: товар було змінено в іншій сесії. Оновіть дані товару перед збереженням або публікацією.'
                : 'Конфликт версий: товар был изменён в другой сессии. Обновите данные товара перед сохранением или публикацией.',
          });
          return;
        }
        if (json.code === 'stock_below_reserved') {
          setShowPublishConfirm(false);
          scrollToSection(5);
          setStatusBanner({
            kind: 'err',
            text: isUa
              ? 'Залишок не може бути меншим за зарезервовану кількість у поточних замовленнях.'
              : 'Остаток не может быть меньше зарезервированного количества в текущих заказах.',
          });
          return;
        }
        if (targetStatus === 'draft') {
          setStatusBanner({
            kind: 'warn',
            text: isUa
              ? `Чернетку збережено локально (${json.error || 'сервер недоступний'}).`
              : `Черновик сохранён локально (${json.error || 'сервер недоступний'}).`,
          });
          return;
        }
        setShowPublishConfirm(false);
        const firstIssue = json.issues?.[0];
        if (firstIssue?.step && firstIssue.step >= 1 && firstIssue.step <= 5) {
          scrollToSection(firstIssue.step as StudioStepId);
        }
        setStatusBanner({
          kind: 'err',
          text:
            (isUa ? firstIssue?.messageUa : firstIssue?.messageRu) ||
            json.error ||
            (isUa ? 'Помилка публікації. Чернетку збережено локально.' : 'Ошибка публикации. Черновик сохранён локально.'),
        });
        return;
      }

      const savedId = json.productId || productId || '';
      if (savedId) setProductId(savedId);
      if (typeof json.productVersion === 'number' && Number.isFinite(json.productVersion)) {
        setProductVersion(json.productVersion);
      }
      if (typeof json.revisionVersion === 'number' && Number.isFinite(json.revisionVersion)) {
        setRevisionVersion(json.revisionVersion);
      }

      // Sync preserved/created authoritative database variant state back into form
      if (Array.isArray(json.variants) && json.variants.length > 0) {
        const bySize = new Map<
          string,
          { id: string; stockQty: number; reservedQty: number; isArchived: boolean }
        >();
        for (const sv of json.variants) {
          if (sv.id && sv.variant_size) {
            bySize.set(sv.variant_size.trim().toLowerCase(), {
              id: sv.id,
              stockQty: Math.max(0, Number(sv.stock_qty) || 0),
              reservedQty: Math.max(0, Number(sv.reserved_qty) || 0),
              isArchived: Boolean(sv.is_archived),
            });
          }
        }
        setVariants((prev) =>
          prev.map((v) => {
            const match = bySize.get((v.sizeValue || v.label).trim().toLowerCase());
            return match
              ? {
                  ...v,
                  dbId: match.id,
                  stockQty: String(match.stockQty),
                  authoritativeStockQty: match.stockQty,
                  stockDirty: false,
                  reservedQty: match.reservedQty,
                  isArchived: match.isArchived,
                }
              : v;
          })
        );
      }

      if (json.savedAsRevision) {
        setIsPublishedProduct(true);
        if (typeof json.legacyArExempt === 'boolean') {
          setLegacyArExempt(json.legacyArExempt);
        }
        setHasPendingRevision(true);
        if (json.baseUpdatedAt) setBaseUpdatedAt(json.baseUpdatedAt);
        await persistCompleteLocalDraft({ productId: savedId || productId });
        setStatusBanner({
          kind: 'ok',
          text: isUa
            ? 'Зміни збережено як чернетку ревізії. Опублікований товар у каталозі залишається видимим і незмінним до підтвердження публікації.'
            : 'Изменения сохранены как черновик ревизии. Опубликованный товар в каталоге остаётся видимым и неизменным до подтверждения публикации.',
        });
        onSaved?.(savedId, 'draft');
        return;
      }

      if (targetStatus === 'published') {
        const nextLegacyExempt = Boolean(json.legacyArExempt === true);
        setIsPublishedProduct(true);
        setLegacyArExempt(nextLegacyExempt);
        setHasPendingRevision(false);
        setRevisionVersion(null);
        setServerArApprovalStatus(
          json.arApprovalStatus || (nextLegacyExempt ? 'unapproved' : 'approved')
        );
        if (json.updatedAt) setBaseUpdatedAt(json.updatedAt);
        deleteLocalStudioDraft(draftId);
        await deleteDraftMediaByDraftId(draftId);
        setLocalDrafts(loadLocalStudioDrafts());
        setShowPublishConfirm(false);
        setShowFullPreview(false);
        setStatusBanner({
          kind: 'ok',
          text: isUa
            ? `Товар ${autoSku} успішно опубліковано в каталозі!`
            : `Товар ${autoSku} успешно опубликован в каталоге!`,
        });
      } else {
        if (json.updatedAt) setBaseUpdatedAt(json.updatedAt);
        await persistCompleteLocalDraft({ productId: savedId || productId });
        setStatusBanner({
          kind: 'ok',
          text: isUa ? 'Чернетку збережено на сервері та локально.' : 'Черновик сохранён на сервере и локально.',
        });
      }
      onSaved?.(savedId, targetStatus);
    } catch {
      setShowPublishConfirm(false);
      setStatusBanner({
        kind: targetStatus === 'draft' ? 'warn' : 'err',
        text:
          targetStatus === 'draft'
            ? isUa
              ? 'Чернетку збережено локально.'
              : 'Черновик сохранён локально.'
            : isUa
              ? 'Помилка мережі при публікації. Чернетку збережено локально.'
              : 'Ошибка сети при публикации. Черновик сохранён локально.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Real CatalogProduct for customer preview reusing ProductDetailScreen
  const previewProduct = useMemo(
    () =>
      buildPreviewCatalogProduct({
        id: productId || 'preview_draft',
        sku: autoSku,
        categorySlug: category,
        arCategory: activeCategoryRecord?.ar_category ?? null,
        nameUa,
        nameRu,
        descriptionUa: descUa || generatedDesc.descriptionUa,
        descriptionRu: descRu || generatedDesc.descriptionRu,
        galleryUrls: photos.map((p) => p.remoteUrl || p.previewUrl).filter(Boolean),
        arPrimaryUrl,
        arLeftUrl,
        arRightUrl,
        construction: selectedConstruction,
        material: selectedMaterial,
        coating: coatingEntry,
        stone: selectedStone,
        clasp: isBraceletOrAnklet || isChainCategory ? selectedClasp : null,
        fastening:
          (effectiveTemplateSlug === 'earrings' && !selectedConstruction?.definesFastening) ||
          isBroochCategory
            ? selectedFastening
            : null,
        stoneColorSlugs: selectedStoneIsNone ? [] : colorIds,
        widthMm: isRingCategory ? '' : widthMm,
        heightMm: isRingCategory ? '' : heightMm,
        weightG,
        baseLengthCm: baseLengthCm ? Number(baseLengthCm) : 0,
        variants,
        pairConfig: isSideAware ? pairConfig : null,
        ringSizeMode,
        ringSizingStandard: isRingCategory ? ringSizingStandard : undefined,
        ringMinDiameterMm: ringMinDiam,
        ringMaxDiameterMm: ringMaxDiam,
        lengthAdjustMode,
        lang: previewLang,
      }),
    [
      productId,
      autoSku,
      category,
      activeCategoryRecord?.ar_category,
      effectiveTemplateSlug,
      isRingCategory,
      isBraceletOrAnklet,
      isChainCategory,
      isBroochCategory,
      isSideAware,
      nameUa,
      nameRu,
      descUa,
      descRu,
      generatedDesc,
      photos,
      arPrimaryUrl,
      arLeftUrl,
      arRightUrl,
      selectedConstruction,
      selectedMaterial,
      coatingEntry,
      selectedStone,
      selectedStoneIsNone,
      selectedClasp,
      selectedFastening,
      colorIds,
      widthMm,
      heightMm,
      weightG,
      baseLengthCm,
      variants,
      pairConfig,
      ringSizeMode,
      ringSizingStandard,
      ringMinDiam,
      ringMaxDiam,
      lengthAdjustMode,
      previewLang,
    ]
  );

  const arProfile = getCategoryArProfile(category, activeCategoryRecord?.ar_category);
  const photoGuideSet = getCategoryPhotoGuide(category, activeCategoryRecord?.ar_category);
  const photoGuides = isUa ? photoGuideSet.ua : photoGuideSet.ru;
  const hasArWorkspaceReady = Boolean(
    activeArUrl || arLeftUrl || arRightUrl || storefrontSourceUrl || technicalArPhotoUrl
  );
  const readyChecklistCount = readiness.items.filter((i) => i.ok).length;
  const isEditMode = Boolean(productId);
  const headerActionLabel = isEditMode
    ? isUa ? 'Редагування' : 'Редактирование'
    : isUa ? 'Новий товар' : 'Новый товар';

  const statusBadge = hasPendingRevision
    ? {
        label: isUa ? 'Неопубліковані зміни' : 'Неопубликованные изменения',
        cls: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
      }
    : isPublishedProduct && legacyArExempt
      ? {
          label: isUa ? 'Опубліковано без AR' : 'Опубликовано без AR',
          cls: 'border-amber-500/45 bg-amber-500/15 text-amber-200',
        }
      : isPublishedProduct
        ? {
            label: isUa ? 'Опублікований товар' : 'Опубликованный товар',
            cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
          }
        : productId
          ? {
              label: isUa ? 'Збережена чернетка' : 'Сохранённый черновик',
              cls: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
            }
          : {
              label: isUa ? 'Нова чернетка' : 'Новый черновик',
              cls: 'border-white/15 bg-white/5 text-white/70',
            };

  const arStatusBadge = arBusy
    ? {
        label: isUa ? 'Обробка...' : 'Обработка...',
        cls: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
      }
    : arError
      ? {
          label: isUa ? 'Помилка' : 'Ошибка',
          cls: 'border-red-500/40 bg-red-500/15 text-red-300',
        }
      : arApprovalValid
        ? {
            label: isUa ? 'Підтверджено' : 'Подтверждено',
            cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
          }
        : approvedArHash || serverArApprovalStatus === 'pending_review'
          ? {
              label: isUa ? 'Потребує перевірки' : 'Требует проверки',
              cls: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
            }
          : arPrimaryUrl || arLeftUrl || arRightUrl
            ? {
                label: isUa ? 'Готово до перевірки' : 'Готово к проверке',
                cls: 'border-[#E5C158]/40 bg-[#E5C158]/15 text-[#E5C158]',
              }
            : {
                label: isUa ? 'AR не підготовлено' : 'AR не подготовлено',
                cls: 'border-white/15 bg-white/5 text-white/60',
              };

  const addNewOptionLabel = isUa ? '+ Додати новий...' : '+ Добавить новый...';

  return (
    <div className="w-full max-w-full overflow-x-hidden bg-[#0e0e11] text-white rounded-2xl border border-white/10">
      <div className={showFullPreview ? 'hidden' : 'flex flex-col'}>
        {/* Compact single-line header — SKU is ALWAYS fully visible on one line */}
        <div className="sticky top-0 z-20 flex items-center justify-between gap-2 px-3 py-2.5 bg-[#121216]/95 backdrop-blur border-b border-white/10">
          <div className="flex items-center gap-1.5 min-w-0">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-white/70 hover:text-white hover:bg-white/10 shrink-0"
                aria-label={isUa ? 'Назад' : 'Назад'}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0 flex items-center gap-1.5 sm:gap-2">
              <span className="text-xs sm:text-sm font-medium text-white/75 truncate">
                {headerActionLabel}
              </span>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-md border font-mono text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 ${
                  skuPending
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                    : 'border-[#E5C158]/40 bg-[#E5C158]/15 text-[#E5C158]'
                }`}
              >
                {autoSku}
              </span>
              <span
                className={`hidden md:inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-medium whitespace-nowrap shrink-0 ${statusBadge.cls}`}
              >
                {statusBadge.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onLanguageChange && (
              <div className="flex rounded-lg border border-white/15 overflow-hidden text-[10px]">
                {(['UA', 'RU'] as AppLanguage[]).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => onLanguageChange(l)}
                    className={`px-2 py-1 ${lang === l ? 'bg-[#E5C158] text-black font-semibold' : 'text-white/60'}`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowDraftsDrawer(true)}
              className="p-1.5 rounded-lg border border-white/15 text-white/70 hover:text-[#E5C158]"
              title={isUa ? 'Чернетки' : 'Черновики'}
              aria-label={isUa ? 'Чернетки' : 'Черновики'}
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowDictManager(true)}
              className="p-1.5 rounded-lg border border-white/15 text-white/70 hover:text-[#E5C158]"
              title={isUa ? 'Словники' : 'Справочники'}
              aria-label={isUa ? 'Словники' : 'Справочники'}
            >
              <BookOpen className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Mobile status badge row */}
        <div className="md:hidden px-3 py-1.5 border-b border-white/5 bg-white/[0.015] flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-medium ${statusBadge.cls}`}
          >
            {statusBadge.label}
          </span>
          <span className={`inline-flex items-center px-2 py-0.5 rounded-full border text-[10px] font-medium ${arStatusBadge.cls}`}>
            {arStatusBadge.label}
          </span>
        </div>

        {/* SKU Catalog Load Failure Protection Banner */}
        {skuPending && (
          <div className="px-3 py-2.5 border-b border-amber-500/35 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100">
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-medium text-amber-200">
                  {skusError
                    ? skusError
                    : isUa
                      ? 'Завантаження існуючих артикулів каталогу...'
                      : 'Загрузка существующих артикулов каталога...'}
                </p>
                <p className="text-[11px] text-amber-100/80">
                  {isUa
                    ? 'Нумерацію SKU не скинуто на BP001. Призначено тимчасовий код чернетки — ви можете зберегти чернетку, а публікація розблокується після завантаження каталогу.'
                    : 'Нумерация SKU не сброшена на BP001. Назначен временный код черновика — вы можете сохранить черновик, а публикация разблокируется после загрузки каталога.'}
                </p>
              </div>
            </div>
            {onRetryLoadSkus && (
              <button
                type="button"
                onClick={onRetryLoadSkus}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 text-amber-100 text-xs font-medium hover:bg-amber-500/25 shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isUa ? 'Повторити' : 'Повторить'}</span>
              </button>
            )}
          </div>
        )}

        {/* Published-product safe revision banner & authoritative inventory hydration status */}
        {(isPublishedProduct || inventoryHydrating || inventoryHydrateError) && (
          <div className="px-3 py-2 border-b border-white/10 bg-white/[0.02] flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              {inventoryHydrating ? (
                <span className="text-white/70 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E5C158]" />
                  {isUa ? 'Завантаження точних залишків і резервів...' : 'Загрузка точных остатков и резервов...'}
                </span>
              ) : inventoryHydrateError ? (
                <span className="text-red-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {inventoryHydrateError}
                </span>
              ) : hasPendingRevision ? (
                <span className="text-amber-300">
                  {isUa
                    ? 'Редагування чернетки змін опублікованого товару (вітрина не змінена до публікації).'
                    : 'Редактирование черновика изменений опубликованного товара (витрина не изменена до публикации).'}
                </span>
              ) : legacyArExempt ? (
                <span className="text-amber-200">
                  {isUa
                    ? 'Опубліковано без AR: можна оновлювати ціни, описи, залишки та фото без підтвердження AR. Після публікації з підтвердженим AR перехідний статус зніметься назавжди.'
                    : 'Опубликовано без AR: можно обновлять цены, описания, остатки и фото без подтверждения AR. После публикации с подтверждённым AR переходный статус снимется навсегда.'}
                </span>
              ) : (
                <span className="text-emerald-300/90">
                  {isUa
                    ? 'Опублікований товар: «У чернетки» зберігає окрему ревізію без зміни вітрини.'
                    : 'Опубликованный товар: «В черновики» сохраняет отдельную ревизию без изменения витрины.'}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {inventoryHydrateError && productId && (
                <button
                  type="button"
                  onClick={() => void hydrateAuthoritativeProduct(productId)}
                  className="px-2.5 py-1 rounded-lg border border-[#E5C158]/40 text-[#E5C158] hover:bg-[#E5C158]/10"
                >
                  {isUa ? 'Повторити' : 'Повторить'}
                </button>
              )}
              {hasPendingRevision && productId && (
                <button
                  type="button"
                  onClick={() => void handleDiscardRevision()}
                  disabled={saving}
                  className="px-2.5 py-1 rounded-lg border border-red-400/40 text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                >
                  {isUa ? 'Скасувати чернетку змін' : 'Отменить черновик изменений'}
                </button>
              )}
            </div>
          </div>
        )}

        {statusBanner && (
          <div
            className={`mx-3 mt-3 px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
              statusBanner.kind === 'ok'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : statusBanner.kind === 'warn'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-red-500/40 bg-red-500/10 text-red-300'
            }`}
          >
            <span>{statusBanner.text}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="shrink-0"
              aria-label={isUa ? 'Закрити' : 'Закрыть'}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Single vertically scrollable five-section editor */}
        <div className="p-2.5 sm:p-4 pb-28 space-y-4 sm:space-y-5">
          {/* SECTION 01: Basic information */}
          <section
            ref={(el) => {
              sectionRefs.current[1] = el;
            }}
            id="studio-sec-01"
            className="scroll-mt-16 rounded-2xl border border-white/10 bg-[#141418] p-3 sm:p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
              <h3 className="text-base sm:text-lg font-semibold text-[#E5C158]">
                {isUa ? '01 — Основна інформація' : '01 — Основная информация'}
              </h3>
            </div>

            {/* Single-line Category Dropdown (all 10 built-in + custom categories + inline create) */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
              <label
                htmlFor="studio-category-select"
                className="text-xs font-medium text-white/75 sm:w-32 shrink-0"
              >
                {isUa ? 'Категорія *' : 'Категория *'}
              </label>
              <select
                id="studio-category-select"
                value={category}
                onChange={(e) => {
                  if (e.target.value === ADD_NEW_OPTION_VALUE) {
                    setShowQuickCategoryModal(true);
                    return;
                  }
                  setCategory(e.target.value);
                  setSubgroupSlug('');
                }}
                className="flex-1 min-w-0 w-full rounded-xl bg-black/45 border border-[#E5C158]/35 px-3 py-2.5 text-sm font-medium text-white outline-none focus:border-[#E5C158]"
              >
                {allCategoryRecords.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {isUa ? c.name_ua : c.name_ru}
                  </option>
                ))}
                <option value={ADD_NEW_OPTION_VALUE}>{addNewOptionLabel}</option>
              </select>
            </div>

            {/* Subcategory & Quick Template dropdowns */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-white/70 block mb-1">
                  {isUa ? 'Підкатегорія / колекція' : 'Подкатегория / коллекция'}
                </label>
                <select
                  value={subgroupSlug}
                  onChange={(e) => {
                    if (e.target.value === ADD_NEW_OPTION_VALUE) {
                      setShowQuickSubcategoryModal(true);
                      return;
                    }
                    setSubgroupSlug(e.target.value);
                  }}
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                >
                  <option value="">{isUa ? '— Без підкатегорії —' : '— Без подкатегории —'}</option>
                  {categorySubgroups.map((sg) => (
                    <option key={sg.slug} value={sg.slug}>
                      {isUa ? sg.nameUa : sg.nameRu}
                    </option>
                  ))}
                  <option value={ADD_NEW_OPTION_VALUE}>{addNewOptionLabel}</option>
                </select>
              </div>

              <div>
                <label className="text-xs text-white/70 block mb-1">
                  {isUa ? 'Шаблон товару (опційно)' : 'Шаблон товара (опционально)'}
                </label>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => {
                    const tplId = e.target.value;
                    setSelectedTemplateId(tplId);
                    const tpl = BUILTIN_PRODUCT_TEMPLATES.find((t) => t.id === tplId);
                    if (!tpl) return;
                    setCategory(tpl.category);
                    if (tpl.coatingId) setCoatingId(tpl.coatingId);
                    if (tpl.materialId) setMaterialId(tpl.materialId);
                    if (tpl.stoneId) setStoneId(tpl.stoneId);
                    if (tpl.baseLengthCm) setBaseLengthCm(tpl.baseLengthCm);
                  }}
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                >
                  <option value="">
                    {isUa ? '— Обрати швидкий шаблон —' : '— Выбрать быстрый шаблон —'}
                  </option>
                  {BUILTIN_PRODUCT_TEMPLATES.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {isUa ? tpl.labelUa : tpl.labelRu}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Optional Construction type (with localized explanation & "+ Add new..." as last option) */}
            <div>
              <label className="text-xs text-white/70 block mb-1">
                {isUa ? 'Тип конструкції (опційно)' : 'Тип конструкции (опционально)'}
              </label>
              <select
                value={constructionId}
                onChange={(e) => {
                  if (e.target.value === ADD_NEW_OPTION_VALUE) {
                    setQuickAddDictKind('construction');
                    return;
                  }
                  setConstructionId(e.target.value);
                }}
                className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
              >
                <option value="">{isUa ? '— Не вказано —' : '— Не указано —'}</option>
                {constructionOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {getDictionaryEntryLabel(opt, lang)}
                  </option>
                ))}
                <option value={ADD_NEW_OPTION_VALUE}>{addNewOptionLabel}</option>
              </select>
              {selectedConstruction && getDictionaryEntryDesc(selectedConstruction, lang) && (
                <div className="mt-1.5 flex items-center gap-2 rounded-lg bg-white/[0.04] border border-white/10 p-2 text-[11px] text-white/75">
                  {selectedConstruction.referenceImageUrl && (
                    <img
                      src={selectedConstruction.referenceImageUrl}
                      alt=""
                      className="w-9 h-9 rounded object-cover shrink-0"
                    />
                  )}
                  <span>{getDictionaryEntryDesc(selectedConstruction, lang)}</span>
                </div>
              )}
            </div>

            {/* Bilingual names */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-white/70">{isUa ? 'Назва (UA) *' : 'Название (UA) *'}</label>
                  {nameUaManual && (
                    <button
                      type="button"
                      onClick={() => setNameUaManual(false)}
                      className="text-[11px] text-[#E5C158] hover:underline"
                    >
                      {isUa ? 'Авто' : 'Авто'}
                    </button>
                  )}
                </div>
                <input
                  value={nameUa}
                  onChange={(e) => {
                    setNameUa(e.target.value);
                    setNameUaManual(true);
                  }}
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-white/70">{isUa ? 'Назва (RU) *' : 'Название (RU) *'}</label>
                  {nameRuManual && (
                    <button
                      type="button"
                      onClick={() => setNameRuManual(false)}
                      className="text-[11px] text-[#E5C158] hover:underline"
                    >
                      {isUa ? 'Авто' : 'Авто'}
                    </button>
                  )}
                </div>
                <input
                  value={nameRu}
                  onChange={(e) => {
                    setNameRu(e.target.value);
                    setNameRuManual(true);
                  }}
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                />
              </div>
            </div>
          </section>

          {/* SECTION 02: Product photographs */}
          <section
            ref={(el) => {
              sectionRefs.current[2] = el;
            }}
            id="studio-sec-02"
            className="scroll-mt-16 rounded-2xl border border-white/10 bg-[#141418] p-3 sm:p-4 space-y-3.5"
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
              <h3 className="text-base sm:text-lg font-semibold text-[#E5C158]">
                {isUa ? '02 — Фотографії товару' : '02 — Фотографии товара'}
              </h3>
              <button
                type="button"
                onClick={() => setPhotoGuideExpanded((v) => !v)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/15 text-[11px] text-white/75 hover:border-[#E5C158]/50 hover:text-[#E5C158] shrink-0"
              >
                <span>{isUa ? 'Поради' : 'Советы'}</span>
                {photoGuideExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {photoGuideExpanded && (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <p className="text-xs font-medium text-[#E5C158] mb-1.5">
                  {isUa
                    ? `Рекомендації для фото (${activeCategoryRecord ? activeCategoryRecord.name_ua : getCategoryDisplayName(category, lang)})`
                    : `Рекомендации для фото (${activeCategoryRecord ? activeCategoryRecord.name_ru : getCategoryDisplayName(category, lang)})`}
                </p>
                <ul className="list-disc pl-4 space-y-0.5 text-xs text-white/75">
                  {photoGuides.map((g, i) => (
                    <li key={i}>{g}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Single unified storefront gallery manager (no duplicate heading; includes direct AR selection per photo) */}
            <AdminProductPhotoManager
              lang={lang}
              photos={photos}
              catalogPhotoId={catalogPhotoId}
              arPhotoId={arPhotoId}
              onPhotosChange={setPhotos}
              onCatalogPhotoIdChange={setCatalogPhotoId}
              onArPhotoIdChange={(next) => {
                setArPhotoId(next);
                setArSourceMode('storefront');
              }}
              compact
            />

            {/* Separate Technical AR photography section */}
            <div className="rounded-xl border border-[#E5C158]/25 bg-[#E5C158]/[0.04] p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="text-xs font-semibold text-[#E5C158]">
                    {isUa ? 'Технічне AR-фото (окремо від 5 фото вітрини)' : 'Техническое AR-фото (отдельно от 5 фото витрины)'}
                  </h4>
                  <p className="text-[11px] text-white/60">
                    {isUa
                      ? 'Не відображається на вітрині і не займає слоти галереї.'
                      : 'Не отображается на витрине и не занимает слоты галереи.'}
                  </p>
                </div>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5C158]/40 text-[#E5C158] text-xs font-medium cursor-pointer shrink-0">
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>{isUa ? 'Завантажити' : 'Загрузить'}</span>
                  <input type="file" accept="image/*" onChange={handleUploadTechnicalPhoto} className="hidden" />
                </label>
              </div>
              {technicalArPhotoUrl && (
                <div className="flex items-center gap-2.5">
                  <img
                    src={technicalArPhotoUrl}
                    alt=""
                    className="w-16 h-16 rounded-lg object-contain bg-black/40 border border-white/10"
                  />
                  <button
                    type="button"
                    onClick={() => setTechnicalArPhotoUrl('')}
                    className="text-xs text-red-400 hover:underline"
                  >
                    {isUa ? 'Видалити' : 'Удалить'}
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 pt-1">
                {([
                  { id: 'storefront', ua: 'Із фото вітрини', ru: 'Из фото витрины' },
                  { id: 'technical', ua: 'Із технічного AR-фото', ru: 'Из технического AR-фото' },
                  { id: 'existing_png', ua: 'Готовий PNG без фону', ru: 'Готовый PNG без фона' },
                ] as const).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setArSourceMode(m.id)}
                    className={`px-2.5 py-2 rounded-lg border text-xs ${
                      arSourceMode === m.id
                        ? 'border-[#E5C158] bg-[#E5C158]/15 text-[#E5C158] font-medium'
                        : 'border-white/10 bg-black/30 text-white/70'
                    }`}
                  >
                    {isUa ? m.ua : m.ru}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* SECTION 03: Characteristics, dimensions, and size variants (single source of truth for sizes & physical specs) */}
          <section
            ref={(el) => {
              sectionRefs.current[3] = el;
            }}
            id="studio-sec-03"
            className="scroll-mt-16 rounded-2xl border border-white/10 bg-[#141418] p-3 sm:p-4 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
              <h3 className="text-base sm:text-lg font-semibold text-[#E5C158]">
                {isUa ? '03 — Характеристики, розміри та варіанти' : '03 — Характеристики, размеры и варианты'}
              </h3>
            </div>

            {/* Materials, Coatings, Stones (each with "+ Add new..." as last option) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-white/70 block mb-1">{isUa ? 'Покриття' : 'Покрытие'}</label>
                <select
                  value={coatingId}
                  onChange={(e) => {
                    if (e.target.value === ADD_NEW_OPTION_VALUE) {
                      setQuickAddDictKind('coating');
                      return;
                    }
                    setCoatingId(e.target.value);
                  }}
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                >
                  {coatingOptions.map((o) => (
                    <option key={o.id} value={o.id}>{getDictionaryEntryLabel(o, lang)}</option>
                  ))}
                  <option value={ADD_NEW_OPTION_VALUE}>{addNewOptionLabel}</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-white/70 block mb-1">{isUa ? 'Матеріал основи' : 'Материал основы'}</label>
                <select
                  value={materialId}
                  onChange={(e) => {
                    if (e.target.value === ADD_NEW_OPTION_VALUE) {
                      setQuickAddDictKind('material');
                      return;
                    }
                    setMaterialId(e.target.value);
                  }}
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                >
                  {materialOptions.map((o) => (
                    <option key={o.id} value={o.id}>{getDictionaryEntryLabel(o, lang)}</option>
                  ))}
                  <option value={ADD_NEW_OPTION_VALUE}>{addNewOptionLabel}</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-white/70 block mb-1">{isUa ? 'Камінь / вставка' : 'Камень / вставка'}</label>
                <select
                  value={stoneId}
                  onChange={(e) => {
                    if (e.target.value === ADD_NEW_OPTION_VALUE) {
                      setQuickAddDictKind('stone');
                      return;
                    }
                    setStoneId(e.target.value);
                  }}
                  className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                >
                  {stoneOptions.map((o) => (
                    <option key={o.id} value={o.id}>{getDictionaryEntryLabel(o, lang)}</option>
                  ))}
                  <option value={ADD_NEW_OPTION_VALUE}>{addNewOptionLabel}</option>
                </select>
              </div>
            </div>

            {/* Insert colors — STRICTLY HIDDEN when "Без вставок" is selected */}
            {!selectedStoneIsNone && (
              <div>
                <label className="text-xs text-white/70 block mb-1.5">
                  {isUa ? 'Кольори вставок (мультивибір)' : 'Цвета вставок (мультивыбор)'}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {colorOptions.map((col) => {
                    const key = col.internalCode;
                    const active = colorIds.includes(key) || colorIds.includes(col.id);
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() =>
                          setColorIds((prev) =>
                            active ? prev.filter((x) => x !== key && x !== col.id) : [...prev, key]
                          )
                        }
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs ${
                          active
                            ? 'border-[#E5C158] bg-[#E5C158]/15 text-[#E5C158]'
                            : 'border-white/10 bg-white/[0.03] text-white/75'
                        }`}
                      >
                        {col.hexColor && (
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/25 shrink-0"
                            style={{ backgroundColor: col.hexColor }}
                          />
                        )}
                        <span>{getDictionaryEntryLabel(col, lang)}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setQuickAddDictKind('color')}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-dashed border-[#E5C158]/40 text-[#E5C158] text-xs hover:bg-[#E5C158]/10"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isUa ? 'Додати новий...' : 'Добавить новый...'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Category-specific physical specs & size modes */}
            {isRingCategory ? (
              <div className="space-y-3.5 pt-1 border-t border-white/10">
                <div className="space-y-2">
                  <label className="text-xs font-medium text-[#E5C158] block">
                    {isUa ? 'Тип розміру каблучки' : 'Тип размера кольца'}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      { id: 'fixed', ua: 'Фіксовані розміри', ru: 'Фиксированные размеры' },
                      { id: 'adjustable', ua: 'Регульований', ru: 'Регулируемый' },
                      { id: 'universal', ua: 'Універсальний', ru: 'Универсальный' },
                    ] as const).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setRingSizeMode(m.id);
                          if (m.id === 'universal') {
                            setRingMinDiam('');
                            setRingMaxDiam('');
                          }
                          if (m.id !== 'fixed') {
                            setVariants((prev) => {
                              const archivedPersisted = prev
                                .filter((x) => x.dbId)
                                .map((x) => ({ ...x, isArchived: true }));
                              const label =
                                m.id === 'adjustable'
                                  ? isUa ? 'Регульований' : 'Регулируемый'
                                  : isUa ? 'Універсальний' : 'Универсальный';
                              return [
                                ...archivedPersisted,
                                {
                                  localId: createVarId(),
                                  dbId: null,
                                  reservedQty: 0,
                                  isArchived: false,
                                  stockDirty: true,
                                  label,
                                  sizeValue: label,
                                  retailPrice: basePrice || '',
                                  purchasePrice: basePurchaseCost || '',
                                  stockQty: '1',
                                },
                              ];
                            });
                          }
                        }}
                        className={`px-3 py-1.5 rounded-lg border text-xs ${
                          ringSizeMode === m.id
                            ? 'border-[#E5C158] bg-[#E5C158]/15 text-[#E5C158] font-medium'
                            : 'border-white/10 text-white/75'
                        }`}
                      >
                        {isUa ? m.ua : m.ru}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Ring Sizing Standard selector (standard diameter default vs supplier table) */}
                {ringSizeMode !== 'universal' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs text-white/70">
                        {isUa ? 'Розмірна сітка каблучки' : 'Размерная сетка кольца'}
                      </label>
                      {ringSizingStandard === 'supplier_table' && (
                        <button
                          type="button"
                          onClick={() => setSupplierTableOpen((v) => !v)}
                          className="inline-flex items-center gap-1 text-[11px] text-[#E5C158] hover:underline"
                        >
                          <span>{isUa ? 'Таблиця постачальника' : 'Таблица поставщика'}</span>
                          {supplierTableOpen ? (
                            <ChevronUp className="w-3 h-3" />
                          ) : (
                            <ChevronDown className="w-3 h-3" />
                          )}
                        </button>
                      )}
                    </div>
                    <select
                      value={ringSizingStandard}
                      onChange={(e) => setRingSizingStandard(e.target.value as RingSizingStandard)}
                      className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                    >
                      <option value="standard_diameter">
                        {isUa
                          ? 'Стандартна сітка (за внутрішнім діаметром)'
                          : 'Стандартная сетка (по внутреннему диаметру)'}
                      </option>
                      <option value="supplier_table">
                        {isUa
                          ? 'Таблиця постачальника (розмір 15–22)'
                          : 'Таблица поставщика (размер 15–22)'}
                      </option>
                    </select>

                    {ringSizingStandard === 'supplier_table' && supplierTableOpen && (
                      <div className="rounded-xl border border-white/10 bg-black/35 overflow-x-auto">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-white/[0.04] text-[#E5C158]">
                            <tr>
                              <th className="px-2.5 py-1.5">{isUa ? 'Розмір' : 'Размер'}</th>
                              <th className="px-2.5 py-1.5">{isUa ? 'Діаметр (мм)' : 'Диаметр (мм)'}</th>
                              <th className="px-2.5 py-1.5">{isUa ? 'Окружність (мм)' : 'Окружность (мм)'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/5 text-white/80">
                            {RING_SUPPLIER_TABLE.map((row) => (
                              <tr key={row.sizeLabel}>
                                <td className="px-2.5 py-1 font-semibold text-white">{row.sizeLabel}</td>
                                <td className="px-2.5 py-1">{row.diameterMm.toFixed(1)}</td>
                                <td className="px-2.5 py-1">{row.circumferenceMm.toFixed(1)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {ringSizeMode === 'fixed' ? (
                  <div className="space-y-2.5">
                    <label className="text-xs text-white/70 block">
                      {isUa ? 'Оберіть доступні розміри' : 'Выберите доступные размеры'}
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {RING_FIXED_DIAMETER_CHIPS.map((chip) => {
                        const active = variants.some(
                          (v) =>
                            !v.isArchived &&
                            formatCustomerRingSizeLabel(v.sizeValue, lang).toLowerCase() ===
                              chip.toLowerCase()
                        );
                        return (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => handleToggleRingChip(chip)}
                            className={`min-w-[44px] px-2.5 py-1.5 rounded-lg border text-xs font-medium ${
                              active
                                ? 'border-[#E5C158] bg-[#E5C158] text-black font-semibold'
                                : 'border-white/15 bg-black/30 text-white/80 hover:border-[#E5C158]/50'
                            }`}
                          >
                            {chip}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex gap-2 max-w-xs">
                      <input
                        value={customRingSize}
                        onChange={(e) => setCustomRingSize(e.target.value)}
                        placeholder={isUa ? 'Інший розмір (напр. 16.2)...' : 'Другой размер (напр. 16.2)...'}
                        className="flex-1 min-w-0 rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs outline-none focus:border-[#E5C158]"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomRingSize}
                        className="px-3.5 rounded-xl border border-[#E5C158]/40 text-[#E5C158] text-xs font-semibold hover:bg-[#E5C158]/10"
                      >
                        +
                      </button>
                    </div>
                  </div>
                ) : ringSizeMode === 'adjustable' ? (
                  <div className="grid grid-cols-2 gap-3 max-w-sm">
                    <div>
                      <label className="text-xs text-white/70 block mb-1">
                        {isUa ? 'Мін. розмір (опційно)' : 'Мин. размер (опционально)'}
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={ringMinDiam}
                        onChange={(e) => setRingMinDiam(e.target.value)}
                        placeholder="16"
                        className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                      />
                    </div>
                    <div>
                      <label className="text-xs text-white/70 block mb-1">
                        {isUa ? 'Макс. розмір (опційно)' : 'Макс. размер (опционально)'}
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        value={ringMaxDiam}
                        onChange={(e) => setRingMaxDiam(e.target.value)}
                        placeholder="19"
                        className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                      />
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-white/65">
                    {isUa
                      ? 'Універсальний розмір не потребує введення розмірних параметрів.'
                      : 'Универсальный размер не требует ввода размерных параметров.'}
                  </p>
                )}

                <div className="max-w-xs">
                  <label className="text-xs text-white/70 block mb-1">
                    {isUa ? 'Вага (г, опційно)' : 'Вес (г, опционально)'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={weightG}
                    onChange={(e) => setWeightG(e.target.value)}
                    placeholder="2.4"
                    className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3.5 pt-1 border-t border-white/10">
                {/* Bracelets, Anklets & Chains: Length mode + Clasp */}
                {(isBraceletOrAnklet || isChainCategory) && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs text-white/70 block mb-1">
                          {isUa ? 'Режим регулювання довжини' : 'Режим регулировки длины'}
                        </label>
                        <select
                          value={lengthAdjustMode}
                          onChange={(e) => setLengthAdjustMode(e.target.value as LengthAdjustMode)}
                          className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                        >
                          <option value="fixed">{isUa ? 'Фіксована' : 'Фиксированная'}</option>
                          <option value="extension">{isUa ? 'Подовжувач (+ см)' : 'Удлинитель (+ см)'}</option>
                          <option value="sliding">{isUa ? 'Ковзна застібка (мін–макс)' : 'Скользящая застёжка (мин–макс)'}</option>
                          {isChainCategory && (
                            <option value="drawstring">{isUa ? 'Куліска / затяжка (мін–макс)' : 'Кулиска / затяжка (мин–макс)'}</option>
                          )}
                          <option value="positions">{isUa ? 'Кілька позицій застібки' : 'Несколько позиций застёжки'}</option>
                          <option value="universal">{isUa ? 'Універсальний діапазон' : 'Универсальный диапазон'}</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-xs text-white/70 block mb-1">
                          {isUa ? 'Замок (застібка)' : 'Замок (застёжка)'}
                        </label>
                        <select
                          value={claspId}
                          onChange={(e) => {
                            if (e.target.value === ADD_NEW_OPTION_VALUE) {
                              setQuickAddDictKind('clasp');
                              return;
                            }
                            setClaspId(e.target.value);
                          }}
                          className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                        >
                          <option value="">{isUa ? '— Не вказано —' : '— Не указано —'}</option>
                          {claspOptions.map((o) => (
                            <option key={o.id} value={o.id}>{getDictionaryEntryLabel(o, lang)}</option>
                          ))}
                          <option value={ADD_NEW_OPTION_VALUE}>{addNewOptionLabel}</option>
                        </select>
                        {selectedClasp && getDictionaryEntryDesc(selectedClasp, lang) && (
                          <p className="mt-1 text-[11px] text-white/60">
                            {getDictionaryEntryDesc(selectedClasp, lang)}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      {(lengthAdjustMode === 'fixed' || lengthAdjustMode === 'extension') && (
                        <div>
                          <label className="text-xs text-white/70 block mb-1">
                            {isUa ? 'Базова довжина (см)' : 'Базовая длина (см)'}
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            value={baseLengthCm}
                            onChange={(e) => setBaseLengthCm(e.target.value)}
                            className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                          />
                        </div>
                      )}
                      {lengthAdjustMode === 'extension' && (
                        <div>
                          <label className="text-xs text-white/70 block mb-1">
                            {isUa ? 'Подовжувач (см)' : 'Удлинитель (см)'}
                          </label>
                          <input
                            type="number"
                            step="0.5"
                            value={extenderCm}
                            onChange={(e) => setExtenderCm(e.target.value)}
                            className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                          />
                        </div>
                      )}
                      {(lengthAdjustMode === 'sliding' || lengthAdjustMode === 'drawstring' || lengthAdjustMode === 'universal') && (
                        <>
                          <div>
                            <label className="text-xs text-white/70 block mb-1">{isUa ? 'Мін (см)' : 'Мин (см)'}</label>
                            <input
                              type="number"
                              step="0.5"
                              value={minLengthCm}
                              onChange={(e) => setMinLengthCm(e.target.value)}
                              className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                            />
                          </div>
                          <div>
                            <label className="text-xs text-white/70 block mb-1">{isUa ? 'Макс (см)' : 'Макс (см)'}</label>
                            <input
                              type="number"
                              step="0.5"
                              value={maxLengthCm}
                              onChange={(e) => setMaxLengthCm(e.target.value)}
                              className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                            />
                          </div>
                        </>
                      )}
                      {lengthAdjustMode === 'positions' && (
                        <div className="col-span-2">
                          <label className="text-xs text-white/70 block mb-1">
                            {isUa ? 'Позиції (см через кому)' : 'Позиции (см через запятую)'}
                          </label>
                          <input
                            value={fasteningPositionsRaw}
                            onChange={(e) => setFasteningPositionsRaw(e.target.value)}
                            placeholder="16, 17, 18, 19"
                            className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Earrings & Ear Cuffs: Pair Config & Fastening */}
                {isSideAware && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-white/70 block mb-1">
                        {isUa ? 'Конфігурація пари / сторони' : 'Конфигурация пары / стороны'}
                      </label>
                      <select
                        value={pairConfig}
                        onChange={(e) => setPairConfig(e.target.value as EarringPairConfig)}
                        className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                      >
                        {PAIR_CONFIG_OPTIONS.map((p) => (
                          <option key={p.value} value={p.value}>{isUa ? p.ua : p.ru}</option>
                        ))}
                      </select>
                    </div>
                    {effectiveTemplateSlug === 'earrings' && !selectedConstruction?.definesFastening && (
                      <div>
                        <label className="text-xs text-white/70 block mb-1">
                          {isUa ? 'Механізм фіксації (застібка)' : 'Механизм фиксации (застёжка)'}
                        </label>
                        <select
                          value={fasteningId}
                          onChange={(e) => {
                            if (e.target.value === ADD_NEW_OPTION_VALUE) {
                              setQuickAddDictKind('fastening');
                              return;
                            }
                            setFasteningId(e.target.value);
                          }}
                          className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                        >
                          <option value="">{isUa ? '— Не вказано —' : '— Не указано —'}</option>
                          {fasteningOptions.map((o) => (
                            <option key={o.id} value={o.id}>{getDictionaryEntryLabel(o, lang)}</option>
                          ))}
                          <option value={ADD_NEW_OPTION_VALUE}>{addNewOptionLabel}</option>
                        </select>
                        {selectedFastening && getDictionaryEntryDesc(selectedFastening, lang) && (
                          <p className="mt-1 text-[11px] text-white/60">
                            {getDictionaryEntryDesc(selectedFastening, lang)}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Brooch fastening */}
                {isBroochCategory && (
                  <div className="max-w-sm">
                    <label className="text-xs text-white/70 block mb-1">
                      {isUa ? 'Тип кріплення брошки' : 'Тип крепления броши'}
                    </label>
                    <select
                      value={fasteningId}
                      onChange={(e) => {
                        if (e.target.value === ADD_NEW_OPTION_VALUE) {
                          setQuickAddDictKind('fastening');
                          return;
                        }
                        setFasteningId(e.target.value);
                      }}
                      className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                    >
                      <option value="">{isUa ? '— Не вказано —' : '— Не указано —'}</option>
                      {fasteningOptions.map((o) => (
                        <option key={o.id} value={o.id}>{getDictionaryEntryLabel(o, lang)}</option>
                      ))}
                      <option value={ADD_NEW_OPTION_VALUE}>{addNewOptionLabel}</option>
                    </select>
                    {selectedFastening && getDictionaryEntryDesc(selectedFastening, lang) && (
                      <p className="mt-1 text-[11px] text-white/60">
                        {getDictionaryEntryDesc(selectedFastening, lang)}
                      </p>
                    )}
                  </div>
                )}

                {/* Pendants & Crosses */}
                {isPendantOrCross && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-xs text-white/70 block mb-1">
                        {isUa ? 'Тип кріплення / вушка' : 'Тип крепления / ушка'}
                      </label>
                      <select
                        value={attachmentType}
                        onChange={(e) => setAttachmentType(e.target.value as PendantAttachmentType)}
                        className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                      >
                        {PENDANT_ATTACHMENT_OPTIONS.map((p) => (
                          <option key={p.value} value={p.value}>{isUa ? p.ua : p.ru}</option>
                        ))}
                      </select>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-white/85 sm:pt-6 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pendantIncludesChain}
                        onChange={(e) => setPendantIncludesChain(e.target.checked)}
                        className="accent-[#E5C158]"
                      />
                      <span>{isUa ? 'Ланцюжок у комплекті' : 'Цепочка в комплекте'}</span>
                    </label>
                  </div>
                )}

                {/* Optional physical dimensions */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-xs text-white/70 block mb-1">
                      {isChainCategory
                        ? isUa ? 'Товщина (мм, опційно)' : 'Толщина (мм, опционально)'
                        : isUa ? 'Ширина (мм, опційно)' : 'Ширина (мм, опционально)'}
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      value={widthMm}
                      onChange={(e) => setWidthMm(e.target.value)}
                      className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                    />
                  </div>
                  {!isBraceletOrAnklet && !isChainCategory && (
                    <div>
                      <label className="text-xs text-white/70 block mb-1">
                        {isUa ? 'Висота (мм, опційно)' : 'Высота (мм, опционально)'}
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        value={heightMm}
                        onChange={(e) => setHeightMm(e.target.value)}
                        className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                      />
                    </div>
                  )}
                  {(selectedConstruction?.isHoopStyle || effectiveTemplateSlug === 'cuff') && (
                    <div>
                      <label className="text-xs text-white/70 block mb-1">
                        {isUa ? 'Зовнішній діаметр (мм)' : 'Внешний диаметр (мм)'}
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        value={externalDiameterMm}
                        onChange={(e) => setExternalDiameterMm(e.target.value)}
                        className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                      />
                    </div>
                  )}
                  {isPendantOrCross && (
                    <div>
                      <label className="text-xs text-white/70 block mb-1">
                        {isUa ? 'Отвір вушка (мм)' : 'Отверстие ушка (мм)'}
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        value={bailSizeMm}
                        onChange={(e) => setBailSizeMm(e.target.value)}
                        className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                      />
                    </div>
                  )}
                  <div>
                    <label className="text-xs text-white/70 block mb-1">
                      {isUa ? 'Вага (г, опційно)' : 'Вес (г, опционально)'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={weightG}
                      onChange={(e) => setWeightG(e.target.value)}
                      className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Variant size list configured ONCE here in Section 03 (Section 05 reuses these variants for price & stock) */}
            {!(isRingCategory && ringSizeMode === 'fixed') && (
              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[#E5C158]">
                    {isUa ? 'Варіанти розмірів / довжин' : 'Варианты размеров / длин'}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setVariants((prev) => [
                        ...prev,
                        {
                          localId: createVarId(),
                          dbId: null,
                          reservedQty: 0,
                          isArchived: false,
                          stockDirty: true,
                          label: '',
                          sizeValue: '',
                          retailPrice: basePrice || '',
                          purchasePrice: basePurchaseCost || '',
                          stockQty: '1',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E5C158]/40 text-[#E5C158] text-xs font-medium hover:bg-[#E5C158]/10"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{isUa ? 'Додати варіант' : 'Добавить вариант'}</span>
                  </button>
                </div>

                <div className="space-y-1.5">
                  {variants.map((v) => {
                    const isPersisted = Boolean(v.dbId);
                    return (
                      <div
                        key={v.localId}
                        className={`flex items-center gap-2 ${v.isArchived ? 'opacity-55' : ''}`}
                      >
                        <input
                          value={v.sizeValue}
                          disabled={Boolean(v.isArchived)}
                          onChange={(e) =>
                            setVariants((prev) =>
                              prev.map((x) =>
                                x.localId === v.localId
                                  ? { ...x, sizeValue: e.target.value, label: e.target.value }
                                  : x
                              )
                            )
                          }
                          placeholder={
                            isBraceletOrAnklet
                              ? isUa ? 'Напр. 17 см або 17+3 см' : 'Напр. 17 см или 17+3 см'
                              : isChainCategory
                                ? isUa ? 'Напр. 45 см' : 'Напр. 45 см'
                                : isUa ? 'Напр. Універсальний' : 'Напр. Универсальный'
                          }
                          className="flex-1 min-w-0 rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158] disabled:opacity-50"
                        />
                        {isPersisted ? (
                          <button
                            type="button"
                            onClick={() =>
                              setVariants((prev) =>
                                prev.map((x) =>
                                  x.localId === v.localId ? { ...x, isArchived: !x.isArchived } : x
                                )
                              )
                            }
                            title={
                              v.isArchived
                                ? isUa ? 'Відновити варіант' : 'Восстановить вариант'
                                : isUa ? 'Архівувати варіант' : 'Архивировать вариант'
                            }
                            className={`p-2 rounded-lg border border-white/10 shrink-0 ${
                              v.isArchived
                                ? 'text-emerald-400 hover:border-emerald-400/50'
                                : 'text-white/50 hover:text-amber-300'
                            }`}
                          >
                            {v.isArchived ? (
                              <RotateCcw className="w-3.5 h-3.5" />
                            ) : (
                              <Archive className="w-3.5 h-3.5" />
                            )}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setVariants((prev) =>
                                prev.length > 1 ? prev.filter((x) => x.localId !== v.localId) : prev
                              )
                            }
                            aria-label={isUa ? 'Видалити варіант' : 'Удалить вариант'}
                            className="p-2 rounded-lg border border-white/10 text-white/50 hover:text-red-400 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {hasInvalidRange && (
              <p className="text-xs text-red-400">
                {isUa ? 'Мінімальне значення більше максимального.' : 'Минимальное значение больше максимального.'}
              </p>
            )}
            {hasDuplicateVariant && (
              <p className="text-xs text-red-400">
                {isUa ? 'Є дубльовані розміри варіантів.' : 'Есть дублирующиеся размеры вариантов.'}
              </p>
            )}
          </section>

          {/* SECTION 04: Non-destructive AR preparation and fitting */}
          <section
            ref={(el) => {
              sectionRefs.current[4] = el;
            }}
            id="studio-sec-04"
            className="scroll-mt-16 rounded-2xl border border-white/10 bg-[#141418] p-3 sm:p-4 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
              <h3 className="text-base sm:text-lg font-semibold text-[#E5C158]">
                {isUa ? '04 — AR-підготовка та примірка' : '04 — AR-подготовка и примерка'}
              </h3>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${arStatusBadge.cls}`}
              >
                {arStatusBadge.label}
              </span>
            </div>

            {serverArApprovalStatus === 'pending_review' && !arApprovalValid && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  {isUa
                    ? 'Цей товар перенесено з попередньої версії каталогу без запису підтвердження AR. Перевірте прозорий PNG, відмітьте чеклист і натисніть «Підтвердити AR-актив» перед публікацією оновлень.'
                    : 'Этот товар перенесён из предыдущей версии каталога без записи подтверждения AR. Проверьте прозрачный PNG, отметьте чеклист и нажмите «Подтвердить AR-актив» перед публикацией обновлений.'}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
              <div className="text-xs">
                <span className="text-white/55">{isUa ? 'Зона: ' : 'Зона: '}</span>
                <span className="text-white font-medium">{isUa ? arProfile.zoneUa : arProfile.zoneRu}</span>
                <p className="text-[11px] text-white/55 mt-0.5">{isUa ? arProfile.noteUa : arProfile.noteRu}</p>
              </div>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border shrink-0 ${
                  arProfile.liveArSupported
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                }`}
              >
                {arProfile.liveArSupported
                  ? isUa ? 'AR-примірка підтримується' : 'AR-примерка поддерживается'
                  : isUa ? 'Лише прев’ю активу' : 'Только превью актива'}
              </span>
            </div>

            {/* Side selector for earrings & cuffs */}
            {!sideReq.needPrimary && (
              <div className="flex flex-wrap items-center gap-2">
                {sideReq.needLeft && (
                  <button
                    type="button"
                    onClick={() => setArActiveSide('left')}
                    className={`px-3 py-1.5 rounded-lg border text-xs ${
                      arActiveSide === 'left'
                        ? 'border-[#E5C158] bg-[#E5C158]/15 text-[#E5C158] font-medium'
                        : 'border-white/10 text-white/75'
                    }`}
                  >
                    {isUa ? 'Ліва сторона' : 'Левая сторона'} {arLeftUrl ? '✓' : '•'}
                  </button>
                )}
                {sideReq.needRight && (
                  <button
                    type="button"
                    onClick={() => setArActiveSide('right')}
                    className={`px-3 py-1.5 rounded-lg border text-xs ${
                      arActiveSide === 'right'
                        ? 'border-[#E5C158] bg-[#E5C158]/15 text-[#E5C158] font-medium'
                        : 'border-white/10 text-white/75'
                    }`}
                  >
                    {isUa ? 'Права сторона' : 'Правая сторона'} {arRightUrl ? '✓' : '•'}
                  </button>
                )}
                {sideReq.canMirror && arRightUrl && (
                  <button
                    type="button"
                    onClick={() => void handleMirrorRightToLeft()}
                    disabled={arBusy}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/15 text-xs text-white/85 hover:border-[#E5C158]"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    <span>{isUa ? 'Віддзеркалити з правої' : 'Отзеркалить с правой'}</span>
                  </button>
                )}
              </div>
            )}

            {leftMirroredFromRight && pairConfig === 'mirrored_pair' && (
              <label className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={mirroredConfirmed}
                  onChange={(e) => setMirroredConfirmed(e.target.checked)}
                  className="accent-[#E5C158]"
                />
                <span>
                  {isUa
                    ? 'Підтверджую, що реальна пара є дзеркальною (не асиметричною).'
                    : 'Подтверждаю, что реальная пара действительно зеркальная (не асимметричная).'}
                </span>
              </label>
            )}

            {/* Action toolbar */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handlePrepareArFromSource()}
                disabled={arBusy || !photoSource}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#E5C158] text-black text-xs font-semibold disabled:opacity-45"
              >
                {arBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />}
                <span>{isUa ? 'Видалити фон (без генерації)' : 'Удалить фон (без генерации)'}</span>
              </button>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-white/15 text-xs text-white/85 hover:border-[#E5C158] cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{isUa ? 'Завантажити PNG' : 'Загрузить PNG'}</span>
                <input type="file" accept="image/png,image/webp" onChange={handleUploadArPng} className="hidden" />
              </label>
              {activeArUrl && (
                <button
                  type="button"
                  onClick={() => setMaskEditorOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5C158]/40 text-[#E5C158] text-xs font-medium"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isUa ? 'Редагувати маску' : 'Редактировать маску'}</span>
                </button>
              )}
            </div>

            {candidate && (
              <section className="space-y-3 rounded-xl border border-[#E5C158]/40 p-3 text-xs">
                <div className="flex justify-between gap-2">
                  <strong>{isUa ? 'Зліва фото · справа AR' : 'Слева фото · справа AR'} · {candidate.width} × {candidate.height} px</strong>
                  <button type="button" className="text-[#E5C158]" onClick={() => setZoom(!zoom)}>
                    {zoom ? (isUa ? 'Вмістити' : 'Вместить') : '3×'}
                  </button>
                </div>
                <div className="max-h-[50vh] overflow-auto rounded-lg bg-zinc-700">
                  <div className="relative" style={{width: zoom ? '300%' : '100%'}}>
                    <img src={candidate.png} className="block w-full" alt="AR" />
                    <img src={candidate.original} className="absolute inset-0 w-full" alt=""
                      style={{clipPath: 'inset(0 ' + (100-split) + '% 0 0)'}} />
                    <div className="absolute inset-y-0 w-px bg-yellow-300" style={{left: split+'%'}} />
                  </div>
                </div>
                <input type="range" min={0} max={100} value={split} className="w-full accent-[#E5C158]"
                  aria-label={isUa ? 'Порівняти з фото' : 'Сравнить с фото'} onChange={e=>setSplit(Number(e.target.value))} />
                {candidate.edge && <p className="text-amber-300">{isUa ? 'Маска торкається краю фото. Перевірте кінці браслета.' : 'Маска касается края фото. Проверьте концы браслета.'}</p>}
                <p>{isUa ? 'Перевірте камені, ланки й застібку. Після застосування можна виправити маску.' : 'Проверьте камни, звенья и застёжку. После применения можно исправить маску.'}</p>
                <button type="button" className="mr-2 mb-2 rounded-lg border border-[#E5C158] p-2 text-[#E5C158]"
                  onClick={()=>setWristPreview('candidate')}>
                  {isUa?'Приміряти на руці':'Примерить на руке'}
                </button>
                <button type="button" className="rounded-lg bg-[#E5C158] p-2 text-black" onClick={applyBracelet}>{isUa ? 'Застосувати до картки' : 'Применить к карточке'}</button>
                <button type="button" className="ml-3 p-2" onClick={()=>setCandidate(null)}>{isUa ? 'Скасувати' : 'Отмена'}</button>
              </section>
            )}
            {category === 'bracelet' && arPrimaryUrl && (
              <button type="button" className="rounded-lg border border-[#E5C158]/60 px-3 py-2 text-xs text-[#E5C158]"
                onClick={()=>setWristPreview('current')}>
                {isUa?'Приміряти поточний PNG на руці':'Примерить текущий PNG на руке'}
              </button>
            )}
            {arNotice && <p className="text-xs text-amber-200">{arNotice}</p>}
            {arError && (
              <p className="text-xs text-red-300 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2">
                {arError}
              </p>
            )}

            {/* Hide empty editing/calibration/checklist workspace until an AR source or prepared PNG exists */}
            {!hasArWorkspaceReady ? (
              <div className="rounded-xl border border-dashed border-white/15 bg-black/25 px-4 py-6 text-center space-y-1.5">
                <p className="text-xs font-medium text-white/80">
                  {isUa
                    ? 'Спочатку оберіть фото для AR або завантажте готовий прозорий PNG'
                    : 'Сначала выберите фото для AR или загрузите готовый прозрачный PNG'}
                </p>
                <p className="text-[11px] text-white/50">
                  {isUa
                    ? 'Завантажте фотографію в розділі 02 та натисніть «AR-фото» або скористайтеся кнопкою «Завантажити PNG» вище.'
                    : 'Загрузите фотографию в разделе 02 и нажмите «AR-фото» или воспользуйтесь кнопкой «Загрузить PNG» выше.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['checker', 'dark', 'light', 'model'] as ArPreviewBg[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        disabled={m === 'model' && category === 'bracelet' && !arPrimaryUrl}
                        onClick={() => {
                          if (m === 'model' && category === 'bracelet') setWristPreview('current');
                          else setArPreviewBg(m);
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] border ${
                          arPreviewBg === m
                            ? 'border-[#E5C158] text-[#E5C158] bg-[#E5C158]/10 font-medium'
                            : 'border-white/10 text-white/65'
                        }`}
                      >
                        {m === 'checker'
                          ? isUa ? 'Сітка' : 'Сетка'
                          : m === 'dark'
                            ? isUa ? 'Темний' : 'Тёмный'
                            : m === 'light'
                              ? isUa ? 'Світлий' : 'Светлый'
                              : isUa ? 'Модель' : 'Модель'}
                      </button>
                    ))}
                  </div>
                  <div
                    className={`relative h-56 rounded-xl border border-white/10 overflow-hidden flex items-center justify-center ${
                      arPreviewBg === 'dark'
                        ? 'bg-[#09090b]'
                        : arPreviewBg === 'light'
                          ? 'bg-[#f4f4f5]'
                          : arPreviewBg === 'model'
                            ? 'bg-black'
                            : 'bg-[length:16px_16px] bg-[linear-gradient(45deg,#27272c_25%,transparent_25%),linear-gradient(-45deg,#27272c_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#27272c_75%),linear-gradient(-45deg,transparent_75%,#27272c_75%)] bg-[position:0_0,0_8px,8px_-8px,-8px_0] bg-[#18181b]'
                    }`}
                  >
                    {arPreviewBg === 'model' && (
                      <img
                        src={
                          isBraceletOrAnklet
                            ? STUDIO_MODEL_IMAGES.WRIST
                            : isRingCategory
                              ? STUDIO_MODEL_IMAGES.HAND
                              : isChainCategory || isPendantOrCross
                                ? STUDIO_MODEL_IMAGES.DECOLLETE
                                : STUDIO_MODEL_IMAGES.PORTRAIT
                        }
                        alt=""
                        className="absolute inset-0 w-full h-full object-cover opacity-80"
                      />
                    )}
                    {activeArUrl ? (
                      <img
                        src={activeArUrl}
                        alt=""
                        className="relative max-w-[78%] max-h-[78%] object-contain select-none"
                        style={{
                          transform: `translate(${activeCal.offsetX}px, ${activeCal.offsetY}px) scale(${activeCal.scale}) rotate(${activeCal.rotationDeg}deg)`,
                        }}
                      />
                    ) : (
                      <span className="relative text-xs text-white/50 px-4 text-center">
                        {isUa
                          ? 'Натисніть «Видалити фон» або завантажте готовий PNG'
                          : 'Нажмите «Удалить фон» или загрузите готовый PNG'}
                      </span>
                    )}
                  </div>

                  {arPreviewBg === 'model' && (
                    <p className="text-[11px] text-amber-200/90 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5">
                      {isUa
                        ? 'Орієнтовне прев’ю посадки на моделі.'
                        : 'Ориентировочное превью посадки на модели.'}
                    </p>
                  )}

                  {/* Collapsible Advanced AR Calibration Controls */}
                  {activeArUrl && (
                    <div className="rounded-xl border border-white/10 bg-white/[0.02]">
                      <button
                        type="button"
                        onClick={() => setArAdvancedOpen((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs text-white/80 hover:text-[#E5C158]"
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <SlidersHorizontal className="w-3.5 h-3.5 text-[#E5C158]" />
                          {isUa ? 'Розширені налаштування' : 'Расширенные настройки'}
                        </span>
                        {arAdvancedOpen ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>

                      {arAdvancedOpen && (
                        <div className="px-3 pb-3 pt-1 border-t border-white/10 grid grid-cols-2 gap-2.5 text-[11px] text-white/75">
                          <label className="space-y-0.5">
                            <span>{isUa ? 'Масштаб' : 'Масштаб'}: {activeCal.scale.toFixed(2)}×</span>
                            <input
                              type="range"
                              min={0.4}
                              max={1.8}
                              step={0.02}
                              value={activeCal.scale}
                              onChange={(e) => setActiveCal({ ...activeCal, scale: Number(e.target.value) })}
                              className="w-full accent-[#E5C158]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span>{isUa ? 'Поворот' : 'Поворот'}: {activeCal.rotationDeg}°</span>
                            <input
                              type="range"
                              min={-180}
                              max={180}
                              step={1}
                              value={activeCal.rotationDeg}
                              onChange={(e) => setActiveCal({ ...activeCal, rotationDeg: Number(e.target.value) })}
                              className="w-full accent-[#E5C158]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span>{isUa ? 'Якір X' : 'Якорь X'}: {activeCal.anchorX.toFixed(2)}</span>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.01}
                              value={activeCal.anchorX}
                              onChange={(e) => setActiveCal({ ...activeCal, anchorX: Number(e.target.value) })}
                              className="w-full accent-[#E5C158]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span>{isUa ? 'Якір Y' : 'Якорь Y'}: {activeCal.anchorY.toFixed(2)}</span>
                            <input
                              type="range"
                              min={0}
                              max={1}
                              step={0.01}
                              value={activeCal.anchorY}
                              onChange={(e) => setActiveCal({ ...activeCal, anchorY: Number(e.target.value) })}
                              className="w-full accent-[#E5C158]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span>{isUa ? 'Зміщення X' : 'Смещение X'}: {activeCal.offsetX}px</span>
                            <input
                              type="range"
                              min={-80}
                              max={80}
                              step={1}
                              value={activeCal.offsetX}
                              onChange={(e) => setActiveCal({ ...activeCal, offsetX: Number(e.target.value) })}
                              className="w-full accent-[#E5C158]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span>{isUa ? 'Зміщення Y' : 'Смещение Y'}: {activeCal.offsetY}px</span>
                            <input
                              type="range"
                              min={-80}
                              max={80}
                              step={1}
                              value={activeCal.offsetY}
                              onChange={(e) => setActiveCal({ ...activeCal, offsetY: Number(e.target.value) })}
                              className="w-full accent-[#E5C158]"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 7-item AR quality checklist & hash approval */}
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-semibold text-[#E5C158]">
                      {isUa ? 'Контроль якості AR-активу' : 'Контроль качества AR-актива'}
                    </h4>
                    {AR_QUALITY_CHECK_ITEMS_FALLBACK.map((item) => {
                      if (item.sideOnly && !isSideAware) return null;
                      return (
                        <label
                          key={item.key}
                          className="flex items-start gap-2 text-xs text-white/80 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(arChecklist[item.key])}
                            onChange={(e) =>
                              setArChecklist((prev) => ({
                                ...prev,
                                [item.key]: e.target.checked,
                              }))
                            }
                            className="accent-[#E5C158] mt-0.5 shrink-0"
                          />
                          <span>{isUa ? item.ua : item.ru}</span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] flex items-center gap-1.5">
                      {arApprovalValid ? (
                        <span className="text-emerald-300 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          {isUa ? 'AR-актив підтверджено' : 'AR-актив подтверждён'}
                        </span>
                      ) : approvedArHash ? (
                        <span className="text-amber-300 flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          {isUa ? 'Потрібне повторне підтвердження (параметри змінилися)' : 'Требуется повторное подтверждение (параметры изменились)'}
                        </span>
                      ) : (
                        <span className="text-white/55">
                          {isUa ? 'Очікує підтвердження' : 'Ожидает подтверждения'}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setApprovedArHash(currentArHash)}
                      disabled={!requiredContentHashesReady || (!activeArUrl && !arLeftUrl && !arRightUrl)}
                      className="w-full py-2 rounded-xl bg-[#E5C158] text-black text-xs font-semibold hover:bg-[#f0d06f] disabled:opacity-40"
                    >
                      {isUa ? 'Підтвердити AR-актив' : 'Подтвердить AR-актив'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* SECTION 05: Pricing, inventory, and descriptions (reuses variants from Section 03 — NO duplicate size/dimension controls) */}
          <section
            ref={(el) => {
              sectionRefs.current[5] = el;
            }}
            id="studio-sec-05"
            className="scroll-mt-16 rounded-2xl border border-white/10 bg-[#141418] p-3 sm:p-4 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
              <h3 className="text-base sm:text-lg font-semibold text-[#E5C158]">
                {isUa ? '05 — Ціни, залишки та опис' : '05 — Цены, остатки и описание'}
              </h3>
            </div>

            {/* Pricing & optional purchase cost (admin-only, never coerced to 0) */}
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                <div>
                  <label className="text-xs text-white/70 block mb-1">
                    {isUa ? 'Базова роздрібна ціна (₴)' : 'Базовая розничная цена (₴)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={basePrice}
                    onChange={(e) => setBasePrice(e.target.value)}
                    placeholder="450"
                    className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                  />
                </div>
                {canManageCosts && <div>
                  <label className="text-xs text-amber-300/85 block mb-1">
                    {isUa ? 'Закупівельна ціна (опційно)' : 'Закупочная цена (опционально)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={basePurchaseCost}
                    onChange={(e) => {
                      setBasePurchaseCost(e.target.value);
                      setPurchasePriceDirty(true);
                    }}
                    placeholder={isUa ? 'Не вказано' : 'Не указана'}
                    className="w-full rounded-xl bg-black/40 border border-amber-500/30 px-3 py-2 text-xs sm:text-sm outline-none focus:border-amber-400"
                  />
                </div>}
                <button
                  type="button"
                  onClick={handleApplyBasePriceToAll}
                  className="min-h-[38px] px-3 py-2 rounded-xl border border-[#E5C158]/40 text-[#E5C158] text-xs font-medium hover:bg-[#E5C158]/10"
                >
                  {isUa ? 'Застосувати ціну до всіх' : 'Применить цену ко всем'}
                </button>
              </div>

              {/* Margin & markup readout — ONLY shown when both positive purchase cost and retail price exist */}
              {canManageCosts && marginStats && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-xs">
                  <span className="text-amber-200/90">
                    {isUa ? 'Націнка:' : 'Наценка:'}{' '}
                    <strong className="text-amber-100">{marginStats.markupPct}%</strong>
                  </span>
                  <span className="text-emerald-300/90">
                    {isUa ? 'Валова маржа:' : 'Валовая маржа:'}{' '}
                    <strong className="text-emerald-200">{marginStats.grossMarginUah} ₴</strong>
                  </span>
                  <span className="text-[11px] text-white/45 ml-auto">
                    {isUa ? 'Лише для адміністратора' : 'Только для администратора'}
                  </span>
                </div>
              )}

              {/* Inventory totals bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-white/70">
                <span className="font-medium text-white/85">
                  {isUa ? 'Ціни та залишки по варіантах' : 'Цены и остатки по вариантам'}
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <span>{isUa ? `Всього: ${totalStock}` : `Всего: ${totalStock}`}</span>
                  {totalReserved > 0 && (
                    <span className="text-amber-300">
                      {isUa ? `Резерв: ${totalReserved}` : `Резерв: ${totalReserved}`}
                    </span>
                  )}
                  <span className="text-emerald-300">
                    {isUa ? `Доступно: ${totalAvailable}` : `Доступно: ${totalAvailable}`}
                  </span>
                </div>
              </div>

              {/* Variant price & stock rows (reads variants from Section 03 — NO duplicate size inputs!) */}
              <div className="space-y-2">
                {variants.map((v) => {
                  const reserved = Math.max(0, Math.round(Number(v.reservedQty) || 0));
                  const parsedStock =
                    v.stockQty !== '' && Number.isFinite(Number(v.stockQty))
                      ? Math.round(Number(v.stockQty))
                      : null;
                  const belowReserved = parsedStock !== null && parsedStock < reserved;
                  const avail = parsedStock !== null ? computeAvailableQty(parsedStock, reserved) : null;
                  const isPersisted = Boolean(v.dbId);
                  const displayVariantLabel = isRingCategory
                    ? formatCustomerRingSizeLabel(v.sizeValue || v.label, lang)
                    : v.sizeValue || v.label || (isUa ? 'Без назви' : 'Без названия');

                  return (
                    <div
                      key={v.localId}
                      className={`rounded-xl border border-white/10 bg-black/25 p-2.5 space-y-1.5 ${
                        v.isArchived ? 'opacity-60' : ''
                      }`}
                    >
                      <div className="grid grid-cols-12 gap-2 items-center text-xs">
                        <div className="col-span-12 sm:col-span-4 flex items-center justify-between gap-2">
                          <span className="font-medium text-white truncate">{displayVariantLabel}</span>
                          {isPersisted && (
                            <button
                              type="button"
                              onClick={() =>
                                setVariants((prev) =>
                                  prev.map((x) =>
                                    x.localId === v.localId ? { ...x, isArchived: !x.isArchived } : x
                                  )
                                )
                              }
                              title={
                                v.isArchived
                                  ? isUa ? 'Відновити варіант' : 'Восстановить вариант'
                                  : isUa ? 'Архівувати варіант' : 'Архивировать вариант'
                              }
                              className={`sm:hidden p-1 rounded ${
                                v.isArchived ? 'text-emerald-400' : 'text-white/45 hover:text-amber-300'
                              }`}
                            >
                              {v.isArchived ? <RotateCcw className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                            </button>
                          )}
                        </div>
                        <div className="col-span-6 sm:col-span-3">
                          <input
                            type="number"
                            min={0}
                            disabled={Boolean(v.isArchived)}
                            value={v.retailPrice}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((x) =>
                                  x.localId === v.localId ? { ...x, retailPrice: e.target.value } : x
                                )
                              )
                            }
                            className="w-full rounded-lg bg-black/45 border border-white/15 px-2.5 py-1.5 text-xs outline-none focus:border-[#E5C158] disabled:opacity-50"
                            placeholder={isUa ? 'Ціна (₴)' : 'Цена (₴)'}
                          />
                        </div>
                        <div className="col-span-6 sm:col-span-4">
                          <input
                            type="number"
                            min={reserved}
                            disabled={Boolean(v.isArchived) || inventoryHydrating}
                            value={v.stockQty}
                            onChange={(e) =>
                              setVariants((prev) =>
                                prev.map((x) =>
                                  x.localId === v.localId
                                    ? { ...x, stockQty: e.target.value, stockDirty: true }
                                    : x
                                )
                              )
                            }
                            className={`w-full rounded-lg bg-black/45 border px-2.5 py-1.5 text-xs outline-none focus:border-[#E5C158] disabled:opacity-50 ${
                              belowReserved ? 'border-red-500 text-red-200' : 'border-white/15'
                            }`}
                            placeholder={
                              inventoryHydrating
                                ? '...'
                                : isUa ? 'Заг. к-сть' : 'Общ. кол-во'
                            }
                          />
                        </div>
                        {isPersisted && (
                          <button
                            type="button"
                            onClick={() =>
                              setVariants((prev) =>
                                prev.map((x) =>
                                  x.localId === v.localId ? { ...x, isArchived: !x.isArchived } : x
                                )
                              )
                            }
                            title={
                              v.isArchived
                                ? isUa ? 'Відновити варіант' : 'Восстановить вариант'
                                : isUa ? 'Архівувати варіант (зберігає UUID, замовлення та склад)' : 'Архивировать вариант (сохраняет UUID, заказы и склад)'
                            }
                            className={`hidden sm:flex col-span-1 justify-center ${
                              v.isArchived
                                ? 'text-emerald-400 hover:text-emerald-300'
                                : 'text-white/40 hover:text-amber-300'
                            }`}
                          >
                            {v.isArchived ? <RotateCcw className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>
                      {(reserved > 0 || v.isArchived || avail !== null) && (
                        <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-white/55">
                          {v.isArchived && (
                            <span className="text-amber-300">
                              {isUa ? 'Архівовано (приховано з вітрини)' : 'Архивирован (скрыт с витрины)'}
                            </span>
                          )}
                          {reserved > 0 && (
                            <span className="text-amber-300">
                              {isUa ? `Резерв: ${reserved}` : `Резерв: ${reserved}`}
                            </span>
                          )}
                          {avail !== null && (
                            <span className="text-emerald-300/85">
                              {isUa ? `Доступно: ${avail}` : `Доступно: ${avail}`}
                            </span>
                          )}
                        </div>
                      )}
                      {belowReserved && (
                        <p className="text-[11px] text-red-400">
                          {isUa
                            ? `Загальний залишок (${parsedStock}) не може бути меншим за резерв (${reserved}).`
                            : `Общий остаток (${parsedStock}) не может быть меньше резерва (${reserved}).`}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Deterministic commercial bilingual descriptions */}
            <div className="pt-3 border-t border-white/10 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs sm:text-sm font-semibold text-[#E5C158]">
                    {isUa ? 'Опис товару (UA / RU)' : 'Описание товара (UA / RU)'}
                  </h4>
                  {descOutdated && (
                    <p className="text-[11px] text-amber-300">
                      {isUa
                        ? 'Характеристики змінилися — можна оновити автоопис.'
                        : 'Характеристики изменились — можно обновить автоописание.'}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => applyGeneratedDescriptions(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E5C158]/40 text-[#E5C158] text-xs font-medium hover:bg-[#E5C158]/10"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{isUa ? 'Згенерувати опис' : 'Сгенерировать описание'}</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-white/60 block mb-1">UA</label>
                  <textarea
                    value={descUa}
                    onChange={(e) => {
                      setDescUa(e.target.value);
                      setDescUaManual(true);
                    }}
                    rows={4}
                    placeholder={generatedDesc.descriptionUa}
                    className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-white/60 block mb-1">RU</label>
                  <textarea
                    value={descRu}
                    onChange={(e) => {
                      setDescRu(e.target.value);
                      setDescRuManual(true);
                    }}
                    rows={4}
                    placeholder={generatedDesc.descriptionRu}
                    className="w-full rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E5C158]"
                  />
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Sticky bottom action bar — ONLY Save Draft and Preview (never truncated at 320px) */}
        <div className="sticky bottom-0 z-30 border-t border-white/10 bg-[#121216]/95 backdrop-blur px-2.5 sm:px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="grid grid-cols-2 gap-2 max-w-xl mx-auto">
            <button
              type="button"
              onClick={() => void handleSave('draft')}
              disabled={saving || inventoryHydrating}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 rounded-xl border border-white/15 bg-[#1a1a20] text-white/95 text-xs sm:text-sm font-medium hover:border-[#E5C158]/50 disabled:opacity-50 transition"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin shrink-0" /> : <Save className="w-4 h-4 text-[#E5C158] shrink-0" />}
              <span className="whitespace-nowrap">{isUa ? 'Чернетка' : 'Черновик'}</span>
            </button>
            <button
              type="button"
              onClick={handleOpenPreview}
              disabled={inventoryHydrating}
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-3 rounded-xl bg-[#E5C158] text-black text-xs sm:text-sm font-semibold hover:bg-[#f0d06f] disabled:opacity-50 transition"
            >
              <Eye className="w-4 h-4 shrink-0" />
              <span className="whitespace-nowrap">{isUa ? 'Перегляд' : 'Просмотр'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Separate Full-Screen Product Preview Screen */}
      {showFullPreview && (
        <div className="fixed inset-0 z-40 flex flex-col bg-[#0b0b0e] text-white">
          {/* Single clean header with Back button + visible SKU + UA/RU switcher */}
          <div className="shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 bg-[#121216]/95 backdrop-blur border-b border-white/10">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={handleReturnToEditing}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/15 text-xs text-white/90 hover:border-[#E5C158] shrink-0"
              >
                <ChevronLeft className="w-4 h-4 text-[#E5C158]" />
                <span>{isUa ? 'Назад' : 'Назад'}</span>
              </button>
              <span className="font-mono text-xs sm:text-sm font-semibold text-[#E5C158] whitespace-nowrap shrink-0">
                {autoSku}
              </span>
            </div>
            <div className="flex rounded-lg border border-white/15 overflow-hidden text-[11px] shrink-0">
              {(['UA', 'RU'] as AppLanguage[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setPreviewLang(l)}
                  className={`px-2.5 py-1 ${previewLang === l ? 'bg-[#E5C158] text-black font-semibold' : 'text-white/60'}`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-3.5 pb-28">
            <div className="max-w-5xl mx-auto space-y-3.5">
              {statusBanner && (
                <div
                  className={`px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                    statusBanner.kind === 'ok'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : statusBanner.kind === 'warn'
                        ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                        : 'border-red-500/40 bg-red-500/10 text-red-300'
                  }`}
                >
                  <span>{statusBanner.text}</span>
                  <button
                    type="button"
                    onClick={() => setStatusBanner(null)}
                    className="shrink-0"
                    aria-label={isUa ? 'Закрити' : 'Закрыть'}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Compact expandable readiness summary (replaces large always-expanded checklist) */}
              <div className="rounded-2xl border border-white/10 bg-[#141418] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setReadinessExpanded((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {readiness.canPublish ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
                    )}
                    <span className="text-xs sm:text-sm font-semibold text-white truncate">
                      {readiness.canPublish
                        ? isUa ? 'Готово до публікації' : 'Готово к публикации'
                        : isUa ? 'Потрібно заповнити перед публікацією' : 'Нужно заполнить перед публикацией'}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold shrink-0 ${
                        readiness.canPublish
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                          : 'bg-amber-500/15 text-amber-200 border border-amber-500/35'
                      }`}
                    >
                      {readyChecklistCount}/{readiness.items.length}
                    </span>
                  </div>
                  {readinessExpanded ? (
                    <ChevronUp className="w-4 h-4 text-white/60 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-white/60 shrink-0" />
                  )}
                </button>

                {readinessExpanded && (
                  <div className="px-3.5 pb-3 pt-1 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {readiness.items.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => scrollToSection(item.step)}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition hover:brightness-110 ${
                          item.ok
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                        }`}
                      >
                        {item.ok ? <Check className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                        <span className="truncate">{isUa ? item.labelUa : item.labelRu}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Real customer-facing ProductDetailScreen in strict previewMode */}
              <div className="rounded-2xl border border-white/15 bg-[#0e0e11] p-2.5 sm:p-5">
                <ProductDetailScreen
                  lang={previewLang}
                  product={previewProduct}
                  isFavorite={false}
                  hasValidAr={Boolean(arPrimaryUrl || arLeftUrl || arRightUrl) && arProfile.liveArSupported}
                  onBack={handleReturnToEditing}
                  onToggleFavorite={() => undefined}
                  onOpenAr={() => undefined}
                  onAddToBag={() => undefined}
                  previewMode
                />
              </div>
            </div>
          </div>

          {/* Preview screen sticky bottom bar with 3 exact actions */}
          <div className="shrink-0 border-t border-white/10 bg-[#121216]/95 backdrop-blur px-3 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 max-w-3xl mx-auto">
              <button
                type="button"
                onClick={handleReturnToEditing}
                className="min-h-[42px] px-3 rounded-xl border border-white/15 bg-[#1a1a20] text-xs font-medium text-white/90 hover:border-white/30"
              >
                {isUa ? 'Продовжити редагування' : 'Продолжить редактирование'}
              </button>
              <button
                type="button"
                onClick={() => void handleSave('draft')}
                disabled={saving || inventoryHydrating}
                className="min-h-[42px] px-3 rounded-xl border border-[#E5C158]/40 bg-[#E5C158]/10 text-[#E5C158] text-xs font-medium hover:bg-[#E5C158]/20 disabled:opacity-50"
              >
                {isUa ? 'Зберегти чернетку' : 'Сохранить черновик'}
              </button>
              <button
                type="button"
                onClick={() => setShowPublishConfirm(true)}
                disabled={!readiness.canPublish || saving || inventoryHydrating}
                className="min-h-[42px] px-3 rounded-xl bg-[#E5C158] text-black text-xs font-semibold hover:bg-[#f0d06f] disabled:opacity-40"
              >
                {isUa ? 'Опублікувати в каталог' : 'Опубликовать в каталог'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {showQuickCategoryModal && (
        <QuickCategoryModal
          lang={lang}
          existingCategories={allCategoryRecords}
          onClose={() => setShowQuickCategoryModal(false)}
          onSaved={(record) => {
            setTaxonomyCategories((prev) => {
              const filtered = prev.filter((c) => c.slug.toLowerCase() !== record.slug.toLowerCase());
              return [...filtered, record];
            });
            setCategory(record.slug);
            setSubgroupSlug('');
            setShowQuickCategoryModal(false);
          }}
        />
      )}

      {showQuickSubcategoryModal && (
        <QuickSubcategoryModal
          lang={lang}
          category={category}
          existingSubgroups={subgroups}
          onClose={() => setShowQuickSubcategoryModal(false)}
          onSaved={(record) => {
            setSubgroups((prev) => {
              const filtered = prev.filter(
                (s) => !(s.category.toLowerCase() === record.category.toLowerCase() && s.slug === record.slug)
              );
              return [...filtered, record];
            });
            setSubgroupSlug(record.slug);
            setShowQuickSubcategoryModal(false);
          }}
        />
      )}

      {quickAddDictKind && (
        <QuickDictionaryEntryModal
          lang={lang}
          dictKind={quickAddDictKind}
          category={category}
          entries={dictionaries}
          onClose={() => setQuickAddDictKind(null)}
          onSaved={(entry) => {
            setDictionaries((prev) => [...prev, entry]);
            if (entry.dictKind === 'construction') setConstructionId(entry.id);
            else if (entry.dictKind === 'coating') setCoatingId(entry.id);
            else if (entry.dictKind === 'material') setMaterialId(entry.id);
            else if (entry.dictKind === 'stone') setStoneId(entry.id);
            else if (entry.dictKind === 'clasp') setClaspId(entry.id);
            else if (entry.dictKind === 'fastening') setFasteningId(entry.id);
            else if (entry.dictKind === 'color') {
              const key = entry.internalCode || entry.id;
              setColorIds((prev) => (prev.includes(key) ? prev : [...prev, key]));
            }
            setQuickAddDictKind(null);
          }}
        />
      )}

      {showDictManager && (
        <DictionaryManagerModal
          lang={lang}
          entries={dictionaries}
          onClose={() => setShowDictManager(false)}
          onUpdated={(next) => setDictionaries(next)}
        />
      )}

      {wristPreview && category === 'bracelet' && (wristPreview === 'candidate' ? candidate : arPrimaryUrl) && (
        <React.Suspense fallback={<p role="status">AR…</p>}>
          <BraceletDraftPreview product={previewProduct} extenderCm={lengthAdjustMode === 'extension' ? (extenderCm.trim() ? Number(extenderCm) : undefined) : 0} calibration={mainCal} lang={lang}
            sprite={wristPreview === 'candidate' ? candidate!.png : arPrimaryUrl}
            reference={wristPreview === 'candidate' ? photoSource : (arPrimarySource || storefrontSourceUrl)}
            close={()=>setWristPreview(null)} apply={wristPreview === 'candidate' ? applyBracelet : undefined} />
        </React.Suspense>
      )}
      {maskEditorOpen && activeArUrl && (
        <SmartStudioArMaskEditor
          lang={lang}
          maxDim={category === 'bracelet' ? 2048 : 960}
          sourceUrl={activeArSource}
          workingUrl={activeArUrl}
          onClose={() => setMaskEditorOpen(false)}
          onApply={(dataUrl, rotDeg, alignedSource) => {
            setActiveArUrl(dataUrl, alignedSource);
            if (Math.abs(rotDeg) > 0.1) setActiveCal({ ...activeCal, rotationDeg: 0 });
            setMaskEditorOpen(false);
          }}
        />
      )}

      {showPublishConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-[#E5C158]/30 bg-[#141416] p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#E5C158]">
              {isUa ? 'Підтвердити публікацію?' : 'Подтвердить публикацию?'}
            </h3>
            <p className="text-xs text-white/75">
              {isUa
                ? `Товар «${nameUa || autoSku}» (${autoSku}) стане доступним покупцям у каталозі.`
                : `Товар «${nameRu || autoSku}» (${autoSku}) станет доступным покупателям в каталоге.`}
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowPublishConfirm(false)}
                className="px-3 py-1.5 rounded-lg border border-white/15 text-xs text-white/75"
              >
                {isUa ? 'Скасувати' : 'Отмена'}
              </button>
              <button
                type="button"
                onClick={() => void handleSave('published')}
                disabled={saving}
                className="px-4 py-1.5 rounded-lg bg-[#E5C158] text-black text-xs font-semibold"
              >
                {saving ? '...' : isUa ? 'Опублікувати' : 'Опубликовать'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showDraftsDrawer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#141416] overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 gap-2">
              <h3 className="text-sm font-semibold text-[#E5C158]">
                {isUa ? 'Збережені чернетки' : 'Сохранённые черновики'}
              </h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const freshId = `draft_${Date.now().toString(36)}`;
                    const freshState = createDefaultSmartStudioState(lang, 'bracelet', freshId);
                    void restoreCompleteDraft({
                      draftId: freshId,
                      productId: null,
                      sku: '',
                      category: 'bracelet',
                      nameUa: '',
                      nameRu: '',
                      updatedAt: new Date().toISOString(),
                      source: 'local',
                      state: freshState,
                    });
                    setShowDraftsDrawer(false);
                  }}
                  className="px-2 py-1 rounded-lg border border-white/15 text-[10px] text-white/80 hover:border-[#E5C158] hover:text-[#E5C158]"
                >
                  {isUa ? '+ Нова чернетка' : '+ Новый черновик'}
                </button>
                <button
                  type="button"
                  onClick={() => void refreshServerDrafts()}
                  disabled={draftsLoading}
                  className="p-1 text-white/60 hover:text-[#E5C158] disabled:opacity-40"
                  title={isUa ? 'Оновити' : 'Обновить'}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${draftsLoading ? 'animate-spin' : ''}`} />
                </button>
                <button type="button" onClick={() => setShowDraftsDrawer(false)} className="text-white/60 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {draftsMigrationNotice && (
              <div className="mx-3 mt-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                {draftsMigrationNotice}
              </div>
            )}
            <div className="p-3 space-y-2 max-h-80 overflow-y-auto">
              {draftsLoading && allDrafts.length === 0 ? (
                <p className="text-xs text-white/50 py-6 text-center">
                  {isUa ? 'Завантаження чернеток...' : 'Загрузка черновиков...'}
                </p>
              ) : allDrafts.length === 0 ? (
                <p className="text-xs text-white/50 py-6 text-center">
                  {isUa ? 'Чернеток поки немає.' : 'Черновиков пока нет.'}
                </p>
              ) : (
                allDrafts.map((d) => (
                  <div
                    key={`${d.source || 'local'}_${d.draftId}_${d.productId || ''}`}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium truncate">
                        {(isUa ? d.nameUa : d.nameRu) || d.sku}
                      </p>
                      <p className="text-[10px] text-white/50">
                        {d.sku} · {d.category} ·{' '}
                        <span className={d.source === 'server' ? 'text-emerald-300/80' : 'text-amber-300/80'}>
                          {d.source === 'server'
                            ? isUa ? 'Сервер' : 'Сервер'
                            : isUa ? 'Локально' : 'Локально'}
                        </span>
                        {d.recordKind === 'revision' && (
                          <span className="ml-1.5 text-sky-300">
                            · {isUa ? 'Ревізія опублікованого' : 'Ревизия опубликованного'}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          void restoreCompleteDraft(d).then(() => {
                            setShowDraftsDrawer(false);
                          });
                        }}
                        className="px-2 py-1 rounded-lg bg-[#E5C158]/20 text-[#E5C158] text-[10px]"
                      >
                        {isUa ? 'Відкрити' : 'Открыть'}
                      </button>
                      {d.source !== 'server' && (
                        <button
                          type="button"
                          onClick={() => {
                            deleteLocalStudioDraft(d.draftId);
                            void deleteDraftMediaByDraftId(d.draftId);
                            setLocalDrafts(loadLocalStudioDrafts());
                          }}
                          className="p-1 text-white/40 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
