import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Heart,
  RotateCcw,
  Ruler,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CATEGORY_NAMES,
  formatProductCoating,
  formatProductDescription,
  formatProductDimensions,
  formatProductMaterial,
  formatProductName,
  formatProductStone,
  formatUah,
  getProductDimensionsLabel,
  localizeJewelryText,
  localizeVariantSize,
  t,
} from '../lib/i18n';
import {
  formatAdjustableLengthBadge,
  parseVariantAdjustableLength,
} from '../lib/productSubgroups';
import { filterProductGalleryImages } from '../lib/supabaseCatalogMapper';
import { formatCustomerRingSizeLabel } from '../lib/smartStudioCore';
import { AppLanguage, CatalogProduct } from '../types/jewelry';
import { CatalogImage } from './CatalogImage';
import { RingSizeGuideModal } from './RingSizeGuideModal';

interface ProductDetailScreenProps {
  lang: AppLanguage;
  product: CatalogProduct;
  isFavorite: boolean;
  hasValidAr: boolean;
  onBack: () => void;
  onToggleFavorite: (productId: string) => void;
  onOpenAr: (product: CatalogProduct) => void;
  onAddToBag: (product: CatalogProduct, size: string) => void;
  previewMode?: boolean;
}

export const ProductDetailScreen: React.FC<ProductDetailScreenProps> = ({
  lang,
  product,
  isFavorite,
  hasValidAr,
  onBack,
  onToggleFavorite,
  onOpenAr,
  onAddToBag,
  previewMode = false,
}) => {
  const [selectedSize, setSelectedSize] = useState<string>(() => {
    const firstInStock = product.variants?.find((v) => v.available_qty > 0);
    return firstInStock?.variant_size ?? product.sizes[0] ?? '';
  });

  // Product gallery photos — strictly EXCLUDING transparent try-on PNGs (`Фото_Примерка` / tryonSpriteUrl)
  const galleryPhotos = useMemo(() => {
    const filtered = filterProductGalleryImages({
      primaryPhotoUrl: product.photoUrl,
      galleryImages: product.galleryImages,
      tryOnUrls: [
        product.tryonSpriteUrl,
        product.tryonSpriteLeftUrl,
        product.tryonSpriteRightUrl,
        product.arContract?.layers?.primary,
      ],
    });
    return filtered.length > 0 ? filtered : [product.photoUrl].filter(Boolean);
  }, [
    product.photoUrl,
    product.galleryImages,
    product.tryonSpriteUrl,
    product.tryonSpriteLeftUrl,
    product.tryonSpriteRightUrl,
    product.arContract?.layers?.primary,
  ]);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const safePhotoIndex =
    galleryPhotos.length > 0
      ? Math.min(activePhotoIndex, galleryPhotos.length - 1)
      : 0;
  const activePhotoSrc = galleryPhotos[safePhotoIndex] || product.photoUrl;

  const goToPrevPhoto = useCallback(() => {
    setActivePhotoIndex((idx) =>
      galleryPhotos.length > 1
        ? (idx - 1 + galleryPhotos.length) % galleryPhotos.length
        : 0
    );
  }, [galleryPhotos.length]);

  const goToNextPhoto = useCallback(() => {
    setActivePhotoIndex((idx) =>
      galleryPhotos.length > 1 ? (idx + 1) % galleryPhotos.length : 0
    );
  }, [galleryPhotos.length]);

  // Состояние аккордеонов подсказки по размеру и блока «Уход и посадка»
  const [sizeGuideOpen, setSizeGuideOpen] = useState(false);
  const [ringSizeModalOpen, setRingSizeModalOpen] = useState(false);
  const [careGuideOpen, setCareGuideOpen] = useState(true);

  // Full-screen zoomable photo lightbox state
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isGesturing, setIsGesturing] = useState(false);
  const lightboxViewportRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(1);
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    startDist: number;
    startZoom: number;
    startPanX: number;
    startPanY: number;
    startMidX: number;
    startMidY: number;
  } | null>(null);
  const panGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(
    null
  );

  const clampPan = useCallback((panX: number, panY: number, nextZoom: number) => {
    if (nextZoom <= 1.01) return { x: 0, y: 0 };
    const w = lightboxViewportRef.current?.clientWidth || window.innerWidth || 390;
    const h = lightboxViewportRef.current?.clientHeight || window.innerHeight || 700;
    const maxX = Math.max(0, (w * (nextZoom - 1)) / 2);
    const maxY = Math.max(0, (h * (nextZoom - 1)) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, panX)),
      y: Math.max(-maxY, Math.min(maxY, panY)),
    };
  }, []);

  const applyZoom = useCallback(
    (nextZoomRaw: number, focalClientX?: number, focalClientY?: number) => {
      const clamped = Math.max(1, Math.min(3.5, nextZoomRaw));
      const nextZoom = clamped <= 1.03 ? 1 : Number(clamped.toFixed(3));
      const prevZoom = zoomRef.current;
      const prevPan = panRef.current;

      let nextPan = { x: 0, y: 0 };
      if (nextZoom > 1) {
        const ratio = nextZoom / prevZoom;
        if (
          typeof focalClientX === 'number' &&
          typeof focalClientY === 'number' &&
          lightboxViewportRef.current
        ) {
          const rect = lightboxViewportRef.current.getBoundingClientRect();
          const cx = focalClientX - (rect.left + rect.width / 2);
          const cy = focalClientY - (rect.top + rect.height / 2);
          nextPan = clampPan(
            cx - (cx - prevPan.x) * ratio,
            cy - (cy - prevPan.y) * ratio,
            nextZoom
          );
        } else {
          nextPan = clampPan(prevPan.x * ratio, prevPan.y * ratio, nextZoom);
        }
      }

      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setZoom(nextZoom);
      setPan(nextPan);
    },
    [clampPan]
  );

  const resetLightboxZoom = useCallback(() => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const closeLightbox = useCallback(() => {
    setLightboxOpen(false);
    resetLightboxZoom();
    pointersRef.current.clear();
    pinchRef.current = null;
    panGestureRef.current = null;
    setIsGesturing(false);
  }, [resetLightboxZoom]);

  useEffect(() => {
    const firstInStock = product.variants?.find((v) => v.available_qty > 0);
    setSelectedSize(firstInStock?.variant_size ?? product.sizes[0] ?? '');
    setActivePhotoIndex(0);
    closeLightbox();
  }, [product.id, product.sizes, product.variants, closeLightbox]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeLightbox();
      if (e.key === '+' || e.key === '=') applyZoom(zoomRef.current + 0.5);
      if (e.key === '-') applyZoom(zoomRef.current - 0.5);
      if (e.key === 'ArrowLeft' && galleryPhotos.length > 1) {
        resetLightboxZoom();
        goToPrevPhoto();
      }
      if (e.key === 'ArrowRight' && galleryPhotos.length > 1) {
        resetLightboxZoom();
        goToNextPhoto();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    lightboxOpen,
    closeLightbox,
    applyZoom,
    resetLightboxZoom,
    goToPrevPhoto,
    goToNextPhoto,
    galleryPhotos.length,
  ]);

  const handleLightboxPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      panGestureRef.current = null;
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchRef.current = {
        startDist: Math.max(10, dist),
        startZoom: zoomRef.current,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
        startMidX: (pts[0].x + pts[1].x) / 2,
        startMidY: (pts[0].y + pts[1].y) / 2,
      };
      setIsGesturing(true);
      return;
    }

    const now = Date.now();
    const last = lastTapRef.current;
    if (
      last &&
      now - last.time < 300 &&
      Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30
    ) {
      lastTapRef.current = null;
      if (zoomRef.current > 1.05) {
        resetLightboxZoom();
      } else {
        applyZoom(2.4, e.clientX, e.clientY);
      }
      return;
    }
    lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };

    if (zoomRef.current > 1.02) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure
      }
      panGestureRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: panRef.current.x,
        startPanY: panRef.current.y,
      };
      setIsGesturing(true);
    }
  };

  const handleLightboxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pinchRef.current && pointersRef.current.size >= 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;
      const { startDist, startZoom, startPanX, startPanY, startMidX, startMidY } =
        pinchRef.current;
      const rawZoom = startZoom * (dist / startDist);
      const nextZoom = Math.max(1, Math.min(3.5, rawZoom));
      const snappedZoom = nextZoom <= 1.02 ? 1 : nextZoom;

      let nextPan = { x: 0, y: 0 };
      if (snappedZoom > 1 && lightboxViewportRef.current) {
        const rect = lightboxViewportRef.current.getBoundingClientRect();
        const startRelX = startMidX - (rect.left + rect.width / 2);
        const startRelY = startMidY - (rect.top + rect.height / 2);
        const ratio = snappedZoom / startZoom;
        nextPan = clampPan(
          startRelX - (startRelX - startPanX) * ratio + (midX - startMidX),
          startRelY - (startRelY - startPanY) * ratio + (midY - startMidY),
          snappedZoom
        );
      }

      zoomRef.current = snappedZoom;
      panRef.current = nextPan;
      setZoom(snappedZoom);
      setPan(nextPan);
      return;
    }

    const panGesture = panGestureRef.current;
    if (panGesture && panGesture.pointerId === e.pointerId) {
      const nextPan = clampPan(
        panGesture.startPanX + (e.clientX - panGesture.startX),
        panGesture.startPanY + (e.clientY - panGesture.startY),
        zoomRef.current
      );
      panRef.current = nextPan;
      setPan(nextPan);
    }
  };

  const handleLightboxPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    if (panGestureRef.current?.pointerId === e.pointerId) {
      panGestureRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      setIsGesturing(false);
    }
  };

  const handleLightboxWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) < 1) return;
    const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
    applyZoom(zoomRef.current * factor, e.clientX, e.clientY);
  };

  const selectedVariant =
    product.variants?.find((v) => v.variant_size === selectedSize) ??
    product.variants?.[0] ??
    null;

  const displayedPriceUah = selectedVariant
    ? Math.round(selectedVariant.retail_price)
    : product.priceUah;
  const displayedStockQty = selectedVariant
    ? selectedVariant.available_qty
    : product.stockCount;
  const isAvailableToBuy = selectedVariant
    ? selectedVariant.available_qty > 0
    : product.inStock;
  const localizedProductName = formatProductName(product, lang);
  const localizedProductDesc = formatProductDescription(product, lang);
  const localizedCollection = product.collection
    ? localizeJewelryText(product.collection, lang)
    : CATEGORY_NAMES[lang][product.category];

  return (
    <div className="space-y-5 pb-8">
      {!previewMode && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 min-h-[38px] px-4 rounded-full bg-[#FFFFFF] dark:bg-[#2B2734] border border-[#DDD4C4] dark:border-[#393444] text-xs font-medium text-[#18161B] dark:text-[#F6F1E9] hover:border-[#B99242] dark:hover:border-[#D9B77A] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{t(lang, 'back')}</span>
        </button>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Product Photo Gallery / Carousel (strictly excluding transparent try-on PNGs) */}
        <div className="lg:col-span-6 space-y-3">
          <div
            role="button"
            tabIndex={0}
            onClick={() => setLightboxOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setLightboxOpen(true);
              }
            }}
            aria-label={lang === 'UA' ? 'Збільшити фото товару' : 'Увеличить фото товара'}
            className="rounded-[32px] bg-[#F3EFE7] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] overflow-hidden relative aspect-square cursor-zoom-in group"
          >
            <CatalogImage
              src={activePhotoSrc}
              alt={localizedProductName}
              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
            />

            {/* Subtle Store Logo Watermark (corner placement so jewelry stays unobstructed) */}
            <div
              aria-hidden="true"
              className="pointer-events-none select-none absolute bottom-3.5 left-3.5 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/35 backdrop-blur-[3px] border border-[#E5C57B]/25 opacity-70"
            >
              <img
                src="/icon.svg"
                alt=""
                className="w-4 h-4 rounded-full object-contain"
              />
              <span className="font-serif text-[11px] font-semibold tracking-wider text-[#F5DFB0]">
                LoveLook
              </span>
            </div>

            <div className="absolute top-4 left-4 flex flex-wrap gap-1.5 pointer-events-none z-10">
              {product.newArrival && (
                <span className="px-3 py-1 rounded-full bg-[#17362E]/90 text-[#C5F4E6] text-xs font-semibold">
                  {t(lang, 'newArrival')}
                </span>
              )}
              {product.bestseller && (
                <span className="px-3 py-1 rounded-full bg-[#3D3018]/90 text-[#F8E3BA] text-xs font-semibold">
                  {t(lang, 'bestseller')}
                </span>
              )}
              {previewMode && !isAvailableToBuy ? (
                <span className="px-3 py-1 rounded-full text-xs font-semibold shadow-sm bg-black/65 text-[#F8E3BA] border border-[#E5C158]/35">
                  {lang === 'UA' ? 'Попередній перегляд' : 'Предпросмотр'}
                </span>
              ) : (
                <span
                  className={`px-3 py-1 rounded-full text-xs font-semibold shadow-sm ${
                    isAvailableToBuy
                      ? 'bg-green-600 text-white'
                      : 'bg-[#3E2922]/90 text-[#F2B8B5]'
                  }`}
                >
                  {isAvailableToBuy ? t(lang, 'inStock') : t(lang, 'outOfStock')}
                </span>
              )}
            </div>

            {/* Carousel Controls & Photo Counter when multiple gallery photos exist */}
            {galleryPhotos.length > 1 && (
              <>
                <span className="pointer-events-none absolute top-4 right-4 z-10 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-md text-[11px] font-medium text-[#F6F1E9] tabular-nums">
                  {safePhotoIndex + 1} / {galleryPhotos.length}
                </span>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToPrevPhoto();
                  }}
                  aria-label={lang === 'UA' ? 'Попереднє фото' : 'Предыдущее фото'}
                  className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-black/50 backdrop-blur-md border border-white/15 flex items-center justify-center text-[#F6F1E9] hover:border-[#D9B77A] hover:text-[#D9B77A] transition-colors"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    goToNextPhoto();
                  }}
                  aria-label={lang === 'UA' ? 'Наступне фото' : 'Следующее фото'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-9 h-9 rounded-full bg-black/50 backdrop-blur-md border border-white/15 flex items-center justify-center text-[#F6F1E9] hover:border-[#D9B77A] hover:text-[#D9B77A] transition-colors"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxOpen(true);
              }}
              aria-label={lang === 'UA' ? 'Збільшити фото' : 'Увеличить фото'}
              className="absolute bottom-3.5 right-3.5 z-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/62 backdrop-blur-md border border-white/15 text-[#F6F1E9] text-xs font-medium hover:border-[#D9B77A] hover:text-[#D9B77A] transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
              <span>{lang === 'UA' ? 'Збільшити' : 'Увеличить'}</span>
            </button>
          </div>

          {/* Thumbnail Strip for Multi-Photo Gallery */}
          {galleryPhotos.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {galleryPhotos.map((imgUrl, idx) => {
                const isActive = idx === safePhotoIndex;
                return (
                  <button
                    key={`${imgUrl}_${idx}`}
                    type="button"
                    onClick={() => setActivePhotoIndex(idx)}
                    aria-label={`${localizedProductName} — ${idx + 1}`}
                    className={`relative w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden shrink-0 border-2 transition-all ${
                      isActive
                        ? 'border-[#C9A353] dark:border-[#D9B77A] ring-2 ring-[#D9B77A]/30'
                        : 'border-[#E5DDD0] dark:border-[#393444] opacity-75 hover:opacity-100'
                    }`}
                  >
                    <CatalogImage
                      src={imgUrl}
                      alt={`${localizedProductName} ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Contiguous Details & Purchase Module (NO metal switcher!) */}
        <div className="lg:col-span-6 rounded-[32px] bg-[#FFFFFF] dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] p-5 sm:p-7 space-y-5">
          <div>
            <div className="flex items-center justify-between gap-3 text-xs text-[#6B6572] dark:text-[#B5AEB8]">
              <span>{localizedCollection}</span>
              {(!previewMode || product.rating > 0 || product.reviewsCount > 0) && (
                <span className="inline-flex items-center gap-1 text-[#8F6A20] dark:text-[#D9B77A] tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-current" />
                  {product.rating.toFixed(1)} ({product.reviewsCount})
                </span>
              )}
            </div>

            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#18161B] dark:text-[#F6F1E9] mt-2 leading-tight">
              {localizedProductName}
            </h1>

            <div className="mt-3 flex items-baseline gap-3">
              <span className="font-serif text-2xl sm:text-3xl font-semibold text-[#8F6A20] dark:text-[#D9B77A] tabular-nums">
                {previewMode && displayedPriceUah <= 0
                  ? lang === 'UA'
                    ? 'Ціна не вказана'
                    : lang === 'EN'
                      ? 'Price not set'
                      : 'Цена не указана'
                  : formatUah(displayedPriceUah)}
              </span>
              {product.oldPriceUah && product.oldPriceUah > displayedPriceUah && (
                <span className="text-sm text-[#78737E] dark:text-[#B5AEB8] line-through tabular-nums">
                  {formatUah(product.oldPriceUah)}
                </span>
              )}
            </div>
          </div>

          {localizedProductDesc && (
            <p className="text-sm text-[#5D5863] dark:text-[#B5AEB8] leading-relaxed">
              {localizedProductDesc}
            </p>
          )}

          {/* Characteristics Grid */}
          <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] p-4 text-xs">
            <div>
              <dt className="text-[#6B6572] dark:text-[#B5AEB8]">
                {product.coating
                  ? lang === 'UA'
                    ? 'Покриття'
                    : lang === 'EN'
                      ? 'Coating'
                      : 'Покрытие'
                  : t(lang, 'metal')}
              </dt>
              <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5">
                {formatProductCoating(product, lang, false)}
              </dd>
            </div>
            {formatProductMaterial(product, lang) && (
              <div>
                <dt className="text-[#6B6572] dark:text-[#B5AEB8]">
                  {lang === 'UA'
                    ? 'Матеріал'
                    : lang === 'EN'
                      ? 'Material'
                      : 'Материал'}
                </dt>
                <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5">
                  {formatProductMaterial(product, lang)}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-[#6B6572] dark:text-[#B5AEB8]">{t(lang, 'gemstone')}</dt>
              <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5">
                {formatProductStone(product, lang, true)}
              </dd>
            </div>
            {(lang === 'UA' ? product.constructionTypeUa : product.constructionTypeRu) && (
              <div>
                <dt className="text-[#6B6572] dark:text-[#B5AEB8]">
                  {lang === 'UA' ? 'Конструкція' : lang === 'EN' ? 'Construction' : 'Конструкция'}
                </dt>
                <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5">
                  {lang === 'UA' ? product.constructionTypeUa : product.constructionTypeRu}
                </dd>
              </div>
            )}
            {(lang === 'UA' ? product.fasteningTypeUa : product.fasteningTypeRu) && (
              <div>
                <dt className="text-[#6B6572] dark:text-[#B5AEB8]">
                  {lang === 'UA' ? 'Фіксація' : lang === 'EN' ? 'Fastening' : 'Фиксация'}
                </dt>
                <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5">
                  {lang === 'UA' ? product.fasteningTypeUa : product.fasteningTypeRu}
                </dd>
              </div>
            )}
            {product.claspType && (
              <div>
                <dt className="text-[#6B6572] dark:text-[#B5AEB8]">
                  {lang === 'UA' ? 'Замок' : lang === 'EN' ? 'Clasp' : 'Замок'}
                </dt>
                <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5">
                  {product.claspType}
                </dd>
              </div>
            )}
            {(product.category === 'BRACELETS' || product.category === 'CHAINS') ? (
              <>
                {product.lengthCm > 0 && (
                  <div>
                    <dt className="text-[#6B6572] dark:text-[#B5AEB8]">
                      {lang === 'UA' ? 'Довжина' : lang === 'EN' ? 'Length' : 'Длина'}
                    </dt>
                    <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5 tabular-nums">
                      {product.lengthCm} {lang === 'EN' ? 'cm' : 'см'}
                    </dd>
                  </div>
                )}
                {product.widthMm > 0 && (
                  <div>
                    <dt className="text-[#6B6572] dark:text-[#B5AEB8]">
                      {lang === 'EN' ? 'Width' : 'Ширина'}
                    </dt>
                    <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5 tabular-nums">
                      {product.widthMm} {lang === 'EN' ? 'mm' : 'мм'}
                    </dd>
                  </div>
                )}
                {product.weightGrams > 0 && (
                  <div>
                    <dt className="text-[#6B6572] dark:text-[#B5AEB8]">{t(lang, 'weight')}</dt>
                    <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5 tabular-nums">
                      {product.weightGrams} {lang === 'EN' ? 'g' : 'г'}
                    </dd>
                  </div>
                )}
              </>
            ) : (
              <>
                {(product.widthMm > 0 || product.heightMm > 0) && (
                  <div>
                    <dt className="text-[#6B6572] dark:text-[#B5AEB8]">
                      {getProductDimensionsLabel(product, lang)}
                    </dt>
                    <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5 tabular-nums">
                      {formatProductDimensions(product, lang, false)}
                    </dd>
                  </div>
                )}
                {product.weightGrams > 0 && (
                  <div>
                    <dt className="text-[#6B6572] dark:text-[#B5AEB8]">{t(lang, 'weight')}</dt>
                    <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5 tabular-nums">
                      {product.weightGrams} {lang === 'EN' ? 'g' : 'г'}
                    </dd>
                  </div>
                )}
                {product.lengthCm > 0 && (
                  <div>
                    <dt className="text-[#6B6572] dark:text-[#B5AEB8]">{t(lang, 'length')}</dt>
                    <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5 tabular-nums">
                      {product.lengthCm} {lang === 'EN' ? 'cm' : 'см'}
                    </dd>
                  </div>
                )}
              </>
            )}
            <div>
              <dt className="text-[#6B6572] dark:text-[#B5AEB8]">{t(lang, 'stockCount')}</dt>
              <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5 tabular-nums">
                {displayedStockQty} {t(lang, 'pcsUnit')}
              </dd>
            </div>
            {product.ourSku && (
              <div>
                <dt className="text-[#6B6572] dark:text-[#B5AEB8]">
                  {lang === 'EN' ? 'SKU' : 'Артикул'}
                </dt>
                <dd className="text-[#18161B] dark:text-[#F6F1E9] font-medium mt-0.5 tabular-nums">
                  {product.ourSku}
                </dd>
              </div>
            )}
          </dl>

          {/* Size Selector + Интерактивная подсказка по выбору размера */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              {product.sizes.length > 0 ? (
                <p className="text-xs font-medium text-[#5D5863] dark:text-[#B5AEB8]">
                  {t(lang, 'selectSize')}
                </p>
              ) : (
                <p className="text-xs font-medium text-[#5D5863] dark:text-[#B5AEB8]">
                  {lang === 'UA' ? 'Посадка та габарити' : 'Посадка и габариты'}
                </p>
              )}

              {product.category === 'RINGS' ? (
                <button
                  type="button"
                  onClick={() => setRingSizeModalOpen(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8F6A20] dark:text-[#D9B77A] hover:text-[#705216] dark:hover:text-[#F0D59C] transition-colors whitespace-nowrap"
                >
                  <Ruler className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {lang === 'UA'
                      ? 'Як виміряти розмір?'
                      : lang === 'EN'
                        ? 'How to measure size?'
                        : 'Как измерить размер?'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setSizeGuideOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#8F6A20] dark:text-[#D9B77A] hover:text-[#705216] dark:hover:text-[#F0D59C] transition-colors"
                >
                  <Ruler className="w-3.5 h-3.5" />
                  <span>
                    {lang === 'UA'
                      ? 'Як підібрати розмір'
                      : 'Как выбрать размер'}
                  </span>
                  {sizeGuideOpen ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>

            {product.sizes.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {product.sizes.map((sz) => {
                  const variantForSize = product.variants?.find(
                    (v) => v.variant_size === sz
                  );
                  const sizeOutOfStock = variantForSize
                    ? variantForSize.available_qty <= 0
                    : false;
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => setSelectedSize(sz)}
                      className={`min-h-[38px] px-4 rounded-full text-xs font-medium tabular-nums border transition-colors ${
                        selectedSize === sz
                          ? sizeOutOfStock
                            ? 'bg-[#FCECE9] dark:bg-[#3E2922] text-[#A6382E] dark:text-[#FBE0D6] border-[#E0A194] dark:border-[#D99E89] font-semibold'
                            : 'bg-[#D9B77A] text-[#1F1708] border-[#D9B77A] font-semibold'
                          : sizeOutOfStock
                            ? 'bg-[#F5F1E9] dark:bg-[#1D1B23] text-[#9A94A0] dark:text-[#7A7582] border-[#E8E1D5] dark:border-[#2E2A36] line-through'
                            : 'bg-[#FAF7F2] dark:bg-[#2B2734] text-[#18161B] dark:text-[#F6F1E9] border-[#DDD4C4] dark:border-[#393444] hover:border-[#B99242] dark:hover:border-[#D9B77A]/60'
                      }`}
                    >
                      {product.category === 'RINGS'
                        ? formatCustomerRingSizeLabel(sz, lang)
                        : localizeVariantSize(sz, lang)}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Регулируемая длина / удлинитель (для цепочек и браслетов) */}
            {(() => {
              const activeVar = product.variants?.find(
                (v) => v.variant_size === selectedSize
              );
              const parsedAdj = parseVariantAdjustableLength(
                selectedSize,
                activeVar?.length_mode,
                activeVar?.base_length_cm,
                activeVar?.extender_cm
              );
              const adjBadge = formatAdjustableLengthBadge(parsedAdj, lang);
              if (!adjBadge) return null;
              return (
                <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F6ECD5] dark:bg-[#2F2616] border border-[#DFC68E] dark:border-[#D9B77A]/40 text-[11.5px] font-medium text-[#6B4E14] dark:text-[#F6DC9D]">
                  <Ruler className="w-3.5 h-3.5 shrink-0" />
                  <span>{adjBadge}</span>
                </div>
              );
            })()}

            {/* Всегда видимая компактная подсказка по размеру/длине и предупреждение о посадке */}
            {(() => {
              const isChainOrPendant =
                product.category === 'CHAINS' || product.category === 'PENDANTS';
              const parsedLenMatch = (selectedSize || '').match(/(\d+(?:[.,]\d+)?)/);
              const parsedLenVal = parsedLenMatch
                ? parseFloat(parsedLenMatch[1].replace(',', '.'))
                : product.lengthCm > 0
                  ? product.lengthCm
                  : 0;
              const chainLenCm =
                parsedLenVal > 100 ? Math.round(parsedLenVal / 10) : parsedLenVal;
              const chainZoneText =
                isChainOrPendant && chainLenCm >= 30 && chainLenCm <= 90
                  ? chainLenCm <= 40
                    ? t(lang, 'fitTipChainZoneChoker')
                    : chainLenCm <= 47
                      ? t(lang, 'fitTipChainZoneCollar')
                      : chainLenCm <= 58
                        ? t(lang, 'fitTipChainZoneChest')
                        : t(lang, 'fitTipChainZoneLong')
                  : null;

              const tipTitle =
                product.category === 'RINGS'
                  ? t(lang, 'fitTipTitleRing')
                  : isChainOrPendant
                    ? t(lang, 'fitTipTitleChain')
                    : product.category === 'BRACELETS'
                      ? t(lang, 'fitTipTitleBracelet')
                      : t(lang, 'fitTipTitleEarring');

              const tipBody =
                product.category === 'RINGS'
                  ? t(lang, 'fitTipRingBody')
                  : isChainOrPendant
                    ? t(lang, 'fitTipChainBody')
                    : product.category === 'BRACELETS'
                      ? t(lang, 'fitTipBraceletBody')
                      : t(lang, 'fitTipEarringBody');

              return (
                <div className="rounded-2xl bg-[#FCF6E8] dark:bg-[#272119]/75 border border-[#DFC68E] dark:border-[#D9B77A]/35 p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#D9B77A] shrink-0" />
                      <span className="text-xs font-semibold text-[#6E4F12] dark:text-[#F8E3BA] leading-snug">
                        {tipTitle}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-[#F3E5C2] dark:bg-[#3D3018] text-[10px] font-medium text-[#7A5915] dark:text-[#D9B77A] shrink-0">
                      {t(lang, 'fitTipWarningBadge')}
                    </span>
                  </div>

                  {chainZoneText && (
                    <p className="text-[11px] font-medium text-[#167A5B] dark:text-[#77C9B2] leading-snug">
                      {t(lang, 'fitTipChainSelectedPrefix')}{' '}
                      <span className="tabular-nums font-semibold">
                        {chainLenCm} {t(lang, 'cmUnit')}
                      </span>{' '}
                      — {chainZoneText}.
                    </p>
                  )}

                  <p className="text-[11px] leading-relaxed text-[#524B42] dark:text-[#D8D1C7]">
                    {tipBody}
                  </p>

                  {(product.category === 'RINGS' || hasValidAr) && (
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {product.category === 'RINGS' && (
                        <button
                          type="button"
                          onClick={() => setRingSizeModalOpen(true)}
                          className="inline-flex items-center gap-1 min-h-[30px] px-3 rounded-full bg-[#F3E5C2] dark:bg-[#3D3018] border border-[#C9A353] dark:border-[#D9B77A]/50 text-[11px] font-medium text-[#6E4F12] dark:text-[#F8E3BA] hover:border-[#8F6A20] dark:hover:border-[#D9B77A] transition-colors"
                        >
                          <Ruler className="w-3 h-3 text-[#8F6A20] dark:text-[#D9B77A]" />
                          <span>{t(lang, 'fitTipRingCta')}</span>
                        </button>
                      )}
                      {hasValidAr && (
                        <button
                          type="button"
                          disabled={previewMode}
                          onClick={() => {
                            if (!previewMode) onOpenAr(product);
                          }}
                          className="inline-flex items-center gap-1 min-h-[30px] px-3 rounded-full bg-[#FFFFFF] dark:bg-[#16141B] border border-[#D4B87A] dark:border-[#D9B77A]/40 text-[11px] font-medium text-[#18161B] dark:text-[#F6F1E9] hover:border-[#8F6A20] dark:hover:border-[#D9B77A] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          <Camera className="w-3 h-3 text-[#8F6A20] dark:text-[#D9B77A]" />
                          <span>{t(lang, 'fitTipArCta')}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Адаптивная таблица / подсказка размеров в зависимости от категории украшения */}
            {sizeGuideOpen && (
              <div className="rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#DFD2B8] dark:border-[#D9B77A]/30 p-4 text-xs space-y-3">
                {product.category === 'RINGS' ? (
                  <>
                    <p className="text-[#18161B] dark:text-[#F6F1E9] font-semibold">
                      {lang === 'UA'
                        ? 'Таблиця розмірів каблучок (UA / EU)'
                        : 'Таблица размеров колец (UA / EU)'}
                    </p>
                    <p className="text-[#5D5863] dark:text-[#B5AEB8] leading-relaxed">
                      {lang === 'UA'
                        ? 'Оберніть смужку паперу навколо основи пальця, виміряйте довжину лінійкою в міліметрах та порівняйте з таблицею нижче:'
                        : 'Оберните полоску бумаги вокруг основания пальца, измерьте длину линейкой в миллиметрах и сверьтесь с таблицей:'}
                    </p>
                    <div className="grid grid-cols-3 gap-1.5 text-[11px] tabular-nums">
                      <span className="text-[#8F6A20] dark:text-[#D9B77A] font-semibold pb-1 border-b border-[#E5DDD0] dark:border-[#393444]">
                        {lang === 'UA' ? 'Розмір' : 'Размер'}
                      </span>
                      <span className="text-[#8F6A20] dark:text-[#D9B77A] font-semibold pb-1 border-b border-[#E5DDD0] dark:border-[#393444]">
                        {lang === 'UA' ? 'Діаметр' : 'Диаметр'}
                      </span>
                      <span className="text-[#8F6A20] dark:text-[#D9B77A] font-semibold pb-1 border-b border-[#E5DDD0] dark:border-[#393444]">
                        {lang === 'UA' ? 'Обхват' : 'Обхват'}
                      </span>
                      {[
                        ['16', '16.0 мм', '50.3 мм'],
                        ['16.5', '16.5 мм', '51.8 мм'],
                        ['17', '17.0 мм', '53.4 мм'],
                        ['17.5', '17.5 мм', '55.0 мм'],
                        ['18', '18.0 мм', '56.5 мм'],
                        ['18.5', '18.5 мм', '58.1 мм'],
                        ['19', '19.0 мм', '59.7 мм'],
                      ].map(([sz, diam, circ]) => (
                        <React.Fragment key={sz}>
                          <span className="text-[#18161B] dark:text-[#F6F1E9] font-medium py-0.5">
                            {sz}
                          </span>
                          <span className="text-[#5D5863] dark:text-[#B5AEB8] py-0.5">{diam}</span>
                          <span className="text-[#5D5863] dark:text-[#B5AEB8] py-0.5">{circ}</span>
                        </React.Fragment>
                      ))}
                    </div>
                  </>
                ) : product.category === 'CHAINS' ||
                  product.category === 'PENDANTS' ? (
                  <>
                    <p className="text-[#18161B] dark:text-[#F6F1E9] font-semibold">
                      {lang === 'UA'
                        ? 'Гід по довжині ланцюжків та підвісок'
                        : 'Гид по длине цепочек и кулонов'}
                    </p>
                    <ul className="space-y-1.5 text-[#5D5863] dark:text-[#B5AEB8]">
                      <li>
                        <strong className="text-[#18161B] dark:text-[#F6F1E9]">40 см</strong> —{' '}
                        {lang === 'UA'
                          ? 'посадка під шию (чокер), підкреслює лінію шиї.'
                          : 'посадка под шею (чокер), подчёркивает линию шеи.'}
                      </li>
                      <li>
                        <strong className="text-[#18161B] dark:text-[#F6F1E9]">45 см</strong> —{' '}
                        {lang === 'UA'
                          ? 'найпопулярніша довжина на рівні ключиць.'
                          : 'самая популярная длина точно по линии ключиц.'}
                      </li>
                      <li>
                        <strong className="text-[#18161B] dark:text-[#F6F1E9]">50 см</strong> —{' '}
                        {lang === 'UA'
                          ? 'класика трохи нижче ключиць, пасує до V-вирізу.'
                          : 'классика чуть ниже ключиц, подходит под V-вырез и кулоны.'}
                      </li>
                      <li>
                        <strong className="text-[#18161B] dark:text-[#F6F1E9]">55–60 см</strong> —{' '}
                        {lang === 'UA'
                          ? 'подовжена посадка, красиво виглядає поверх гольфу чи сукні.'
                          : 'удлинённая посадка, эффектно смотрится поверх платья или блузы.'}
                      </li>
                    </ul>
                  </>
                ) : product.category === 'BRACELETS' ? (
                  <>
                    <p className="text-[#18161B] dark:text-[#F6F1E9] font-semibold">
                      {lang === 'UA'
                        ? 'Як підібрати розмір браслета'
                        : 'Как подобрать размер браслета'}
                    </p>
                    <p className="text-[#5D5863] dark:text-[#B5AEB8] leading-relaxed">
                      {lang === 'UA'
                        ? 'Виміряйте обхват запʼястя впритул і додайте 1.5–2 см для комфортної вільної посадки.'
                        : 'Измерьте обхват запястья вплотную и прибавьте 1.5–2 см для комфортной свободной посадки.'}
                    </p>
                    <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                      <div className="rounded-xl bg-[#FFFFFF] dark:bg-[#211E28] p-2 border border-[#E5DDD0] dark:border-[#393444]">
                        <p className="text-[#8F6A20] dark:text-[#D9B77A] font-semibold">16–17 см</p>
                        <p className="text-[#5D5863] dark:text-[#B5AEB8] mt-0.5">
                          {lang === 'UA' ? 'Тонке запʼястя' : 'Тонкое запястье'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#FFFFFF] dark:bg-[#211E28] p-2 border border-[#E5DDD0] dark:border-[#393444]">
                        <p className="text-[#8F6A20] dark:text-[#D9B77A] font-semibold">18–19 см</p>
                        <p className="text-[#5D5863] dark:text-[#B5AEB8] mt-0.5">
                          {lang === 'UA' ? 'Стандарт' : 'Стандарт'}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[#FFFFFF] dark:bg-[#211E28] p-2 border border-[#E5DDD0] dark:border-[#393444]">
                        <p className="text-[#8F6A20] dark:text-[#D9B77A] font-semibold">20–21 см</p>
                        <p className="text-[#5D5863] dark:text-[#B5AEB8] mt-0.5">
                          {lang === 'UA' ? 'Вільна посадка' : 'Свободная посадка'}
                        </p>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-[#18161B] dark:text-[#F6F1E9] font-semibold">
                      {lang === 'UA'
                        ? 'Комфорт та посадка прикраси'
                        : 'Комфорт и посадка украшения'}
                    </p>
                    <p className="text-[#5D5863] dark:text-[#B5AEB8] leading-relaxed">
                      {product.heightMm > 0
                        ? lang === 'UA'
                          ? `Висота прикраси — ${product.heightMm} мм${product.weightGrams > 0 ? `, вага — ${product.weightGrams} г` : ''}. Збалансована застібка комфортно тримається протягом усього дня.`
                          : `Высота изделия — ${product.heightMm} мм${product.weightGrams > 0 ? `, вес — ${product.weightGrams} г` : ''}. Сбалансированная застёжка комфортно сидит и не оттягивает мочку.`
                        : lang === 'UA'
                          ? hasValidAr
                            ? 'Легка вага та надійна застібка забезпечують комфортну посадку на кожен день. Спробуйте онлайн-примірку, щоб оцінити масштаб у кадрі.'
                            : 'Легка вага та надійна застібка забезпечують комфортну посадку на кожен день.'
                          : hasValidAr
                            ? 'Лёгкий вес и надёжная застёжка обеспечивают комфортную посадку на каждый день. Попробуйте AR-примерку, чтобы оценить масштаб в кадре.'
                            : 'Лёгкий вес и надёжная застёжка обеспечивают комфортную посадку на каждый день.'}
                    </p>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="pt-2 space-y-2.5">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={!isAvailableToBuy || previewMode}
                onClick={() => {
                  if (!previewMode) onAddToBag(product, selectedSize);
                }}
                className="flex-1 inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-full bg-[#D9B77A] text-[#1F1708] text-sm font-semibold hover:bg-[#E4C78F] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <ShoppingBag className="w-4 h-4" />
                <span>
                  {isAvailableToBuy
                    ? t(lang, 'addToBag')
                    : t(lang, 'outOfStock')}
                </span>
              </button>

              <button
                type="button"
                disabled={previewMode}
                onClick={() => {
                  if (!previewMode) onToggleFavorite(product.id);
                }}
                aria-label={t(lang, 'navFavorites')}
                className={`min-h-[48px] min-w-[48px] flex items-center justify-center rounded-full border disabled:opacity-45 disabled:cursor-not-allowed transition-colors ${
                  isFavorite
                    ? 'bg-[#FCECE9] dark:bg-[#3E2922] border-[#E0A194] dark:border-[#D99E89] text-[#C54B3B] dark:text-[#FBE0D6]'
                    : 'bg-[#FAF7F2] dark:bg-[#2B2734] border-[#DDD4C4] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9] hover:border-[#B99242] dark:hover:border-[#D9B77A]'
                }`}
              >
                <Heart
                  className={`w-5 h-5 ${isFavorite ? 'fill-current' : ''}`}
                />
              </button>
            </div>

            {/* AR button ONLY when product has a valid transparent AR layer */}
            {hasValidAr && (
              <button
                type="button"
                disabled={previewMode}
                onClick={() => {
                  if (!previewMode) onOpenAr(product);
                }}
                className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-full bg-[#FAF7F2] dark:bg-[#2B2734] border border-[#C9A353] dark:border-[#D9B77A]/70 text-[#7A5915] dark:text-[#F8E3BA] text-sm font-semibold hover:bg-[#F3E7CC] dark:hover:bg-[#3D3018] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                <Camera className="w-4 h-4 text-[#8F6A20] dark:text-[#D9B77A]" />
                <span>{t(lang, 'tryInAr')}</span>
              </button>
            )}

            {previewMode && (
              <p className="text-[11px] text-center text-[#78716C] dark:text-[#A39EA8] leading-snug">
                {lang === 'UA'
                  ? 'Режим попереднього перегляду — дії кошика, обраного та примірки вимкнено.'
                  : 'Режим предпросмотра — действия корзины, избранного и примерки отключены.'}
              </p>
            )}
          </div>

          {/* Блок доверия: Уход и посадка (гипоаллергенность, покрытие 18K / родий, рекомендации по уходу) */}
          <div className="rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] overflow-hidden">
            <button
              type="button"
              onClick={() => setCareGuideOpen((v) => !v)}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
            >
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#18161B] dark:text-[#F6F1E9]">
                <ShieldCheck className="w-4 h-4 text-[#9A7426] dark:text-[#D9B77A]" />
                <span>
                  {lang === 'UA' ? 'Догляд та посадка' : 'Уход и посадка'}
                </span>
              </span>
              {careGuideOpen ? (
                <ChevronUp className="w-4 h-4 text-[#6B6572] dark:text-[#B5AEB8]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#6B6572] dark:text-[#B5AEB8]" />
              )}
            </button>

            {careGuideOpen && (
              <div className="px-4 pb-4 pt-0.5 space-y-2.5 text-xs text-[#5D5863] dark:text-[#B5AEB8] border-t border-[#E5DDD0] dark:border-[#2B2734]">
                <div className="flex items-start gap-2 pt-2.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#D9B77A] shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong className="text-[#18161B] dark:text-[#F6F1E9]">
                      {formatProductCoating(product, lang, false)}
                    </strong>{' '}
                    —{' '}
                    {lang === 'UA'
                      ? 'гіпоалергенний ювелірний сплав без нікелю, не темніє при дбайливому носінні та комфортний для чутливої шкіри.'
                      : 'гипоаллергенный ювелирный сплав без никеля, сохраняет блеск при бережной носке и комфортен для чувствительной кожи.'}
                  </p>
                </div>

                <ul className="space-y-1.5 pl-5 list-disc marker:text-[#B99242] dark:marker:text-[#D9B77A]/70 leading-relaxed">
                  <li>
                    {lang === 'UA'
                      ? 'Наносьте парфуми та крем за 5–10 хвилин до того, як одягнути прикрасу.'
                      : 'Наносите парфюм и крем за 5–10 минут до того, как надеть украшение.'}
                  </li>
                  <li>
                    {lang === 'UA'
                      ? 'Знімайте перед басейном, морем, сауною та контактом із побутовою хімією.'
                      : 'Снимайте перед бассейном, морем, сауной и контактом с бытовой химией.'}
                  </li>
                  <li>
                    {lang === 'UA'
                      ? 'Після носіння протирайте мʼякою сухою серветкою та зберігайте окремо у мішечку.'
                      : 'После носки протирайте мягкой сухой салфеткой и храните отдельно в мешочке или шкатулке.'}
                  </li>
                </ul>

                <p className="pt-1 text-[11px] text-[#167A5B] dark:text-[#77C9B2]">
                  {lang === 'UA'
                    ? 'Відправка по Україні за 1–2 дні: Нова Пошта, Укрпошта або самовивіз.'
                    : 'Отправка по Украине за 1–2 дня: Новая Почта, Укрпошта или самовывоз.'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Full-Screen Zoomable Photo Lightbox */}
      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={localizedProductName}
          className="fixed inset-0 z-50 bg-black/94 backdrop-blur-md flex flex-col select-none"
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/10">
            <p className="text-xs sm:text-sm font-medium text-[#F6F1E9] truncate">
              {localizedProductName}
            </p>
            <button
              type="button"
              onClick={closeLightbox}
              aria-label={t(lang, 'closeAction')}
              className="w-9 h-9 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-[#F6F1E9] hover:border-[#D9B77A] hover:text-[#D9B77A] shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Interactive Zoom & Pan Canvas */}
          <div
            ref={lightboxViewportRef}
            onPointerDown={handleLightboxPointerDown}
            onPointerMove={handleLightboxPointerMove}
            onPointerUp={handleLightboxPointerEnd}
            onPointerCancel={handleLightboxPointerEnd}
            onWheel={handleLightboxWheel}
            className={`relative flex-1 overflow-hidden touch-none flex items-center justify-center p-4 ${
              zoom > 1.02 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
            }`}
          >
            <div
              style={{
                transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                transformOrigin: '50% 50%',
              }}
              className={`relative max-w-full max-h-full flex items-center justify-center will-change-transform ${
                isGesturing ? '' : 'transition-transform duration-150 ease-out'
              }`}
            >
              <CatalogImage
                src={activePhotoSrc}
                alt={product.name}
                className="max-w-[92vw] max-h-[78dvh] w-auto h-auto object-contain rounded-2xl pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none select-none absolute bottom-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/40 backdrop-blur-[3px] border border-[#E5C57B]/25 opacity-65"
              >
                <img
                  src="/icon.svg"
                  alt=""
                  className="w-4 h-4 rounded-full object-contain"
                />
                <span className="font-serif text-[11px] font-semibold tracking-wider text-[#F5DFB0]">
                  LoveLook
                </span>
              </div>
            </div>

            {galleryPhotos.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    resetLightboxZoom();
                    goToPrevPhoto();
                  }}
                  aria-label={lang === 'UA' ? 'Попереднє фото' : 'Предыдущее фото'}
                  className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/60 border border-white/20 flex items-center justify-center text-[#F6F1E9] hover:border-[#D9B77A] hover:text-[#D9B77A] transition-colors"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    resetLightboxZoom();
                    goToNextPhoto();
                  }}
                  aria-label={lang === 'UA' ? 'Наступне фото' : 'Следующее фото'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-black/60 border border-white/20 flex items-center justify-center text-[#F6F1E9] hover:border-[#D9B77A] hover:text-[#D9B77A] transition-colors"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>

          {/* Bottom Zoom Controls */}
          <div className="flex items-center justify-center gap-2 px-4 py-4">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/75 border border-white/15 backdrop-blur-md">
              <button
                type="button"
                onClick={() => applyZoom(zoomRef.current - 0.5)}
                disabled={zoom <= 1.02}
                aria-label={lang === 'UA' ? 'Зменшити' : 'Уменьшить'}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#F6F1E9] hover:text-[#D9B77A] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={resetLightboxZoom}
                className="min-w-[54px] px-2.5 py-1 rounded-full bg-white/10 text-[#F8E3BA] text-xs font-semibold tabular-nums hover:bg-white/15 transition-colors"
              >
                {zoom.toFixed(1)}×
              </button>

              <button
                type="button"
                onClick={() => applyZoom(zoomRef.current + 0.5)}
                disabled={zoom >= 3.49}
                aria-label={lang === 'UA' ? 'Збільшити' : 'Увеличить'}
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#F6F1E9] hover:text-[#D9B77A] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>

              {zoom > 1.03 && (
                <button
                  type="button"
                  onClick={resetLightboxZoom}
                  aria-label={lang === 'UA' ? 'Скинути' : 'Сбросить'}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#D9B77A] hover:bg-white/10 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Interactive Ring Size Measurement Guide Modal */}
      {product.category === 'RINGS' && (
        <RingSizeGuideModal
          open={ringSizeModalOpen}
          lang={lang}
          onClose={() => setRingSizeModalOpen(false)}
          availableSizes={product.sizes}
          selectedSize={selectedSize}
          onSelectSize={(sz) => setSelectedSize(sz)}
          sizingStandard={product.ringSizingStandard}
        />
      )}
    </div>
  );
};
