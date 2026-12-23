import { TelegramDraftPhoto } from './TelegramDraftPhoto';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  FileEdit,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { buildStaffAuthHeaders } from '../lib/adminSession';
import {
  CatalogCategoryRecord,
  DEFAULT_CATALOG_CATEGORIES,
  TAXONOMY_UPDATED_EVENT,
  fetchCatalogTaxonomy,
  getCategoryLabel,
} from '../services/catalogTaxonomy';
import { AppLanguage } from '../types/jewelry';
import { matchesSkuOrTextSearch } from '../utils/sku';

interface AdminCatalogVariantRow {
  id: string;
  variant_sku?: string | null;
  variant_size?: string | null;
  retail_price?: number | null;
  stock_qty?: number | null;
  reserved_qty?: number | null;
  available_qty?: number | null;
  is_archived?: boolean | null;
  [key: string]: unknown;
}

export interface AdminCatalogProductRow {
  id: string;
  our_sku?: string | null;
  name_ua?: string | null;
  name_ru?: string | null;
  description_ua?: string | null;
  description_ru?: string | null;
  category?: string | null;
  subgroup_slug?: string | null;
  catalog_image_url?: string | null;
  gallery_images?: string[] | null;
  tryon_sprite_url?: string | null;
  tryon_sprite_left_url?: string | null;
  tryon_sprite_right_url?: string | null;
  publication_status?: string | null;
  ar_approval_status?: string | null;
  legacy_ar_exempt?: boolean | null;
  version?: number | null;
  purchase_price?: number | null;
  has_pending_revision?: boolean;
  revision_version?: number | null;
  revision_updated_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  product_variants?: AdminCatalogVariantRow[] | null;
  [key: string]: unknown;
}

type StatusFilter =
  | 'all'
  | 'published'
  | 'legacy_no_ar'
  | 'draft'
  | 'pending_review'
  | 'has_revision';
type SortMode =
  | 'sku_asc'
  | 'sku_desc'
  | 'newest'
  | 'price_asc'
  | 'price_desc'
  | 'stock_asc'
  | 'stock_desc';

interface AdminCatalogEditorProps {
  canDelete?: boolean;
  lang: AppLanguage;
  onOpenInSmartStudio?: (row: Record<string, unknown>) => void;
  onDuplicateInSmartStudio?: (row: Record<string, unknown>) => void;
  onCreateInSmartStudio?: () => void;
  onSkusLoaded?: (skus: string[]) => void;
}

function getActiveVariants(row: AdminCatalogProductRow): AdminCatalogVariantRow[] {
  const list = Array.isArray(row.product_variants) ? row.product_variants : [];
  return list.filter((v) => !v.is_archived);
}

function getArchivedCount(row: AdminCatalogProductRow): number {
  const list = Array.isArray(row.product_variants) ? row.product_variants : [];
  return list.filter((v) => Boolean(v.is_archived)).length;
}

function getMinPrice(row: AdminCatalogProductRow): number {
  const active = getActiveVariants(row);
  const prices = active
    .map((v) => Number(v.retail_price ?? 0))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (prices.length === 0) return 0;
  return Math.min(...prices);
}

function getMaxPrice(row: AdminCatalogProductRow): number {
  const active = getActiveVariants(row);
  const prices = active
    .map((v) => Number(v.retail_price ?? 0))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (prices.length === 0) return 0;
  return Math.max(...prices);
}

function getStockTotals(row: AdminCatalogProductRow): {
  total: number;
  reserved: number;
  available: number;
} {
  const active = getActiveVariants(row);
  let total = 0;
  let reserved = 0;
  let available = 0;
  for (const v of active) {
    const s = Math.max(0, Math.round(Number(v.stock_qty ?? 0) || 0));
    const r = Math.max(0, Math.round(Number(v.reserved_qty ?? 0) || 0));
    const a =
      v.available_qty !== undefined && v.available_qty !== null
        ? Math.max(0, Math.round(Number(v.available_qty) || 0))
        : Math.max(s - r, 0);
    total += s;
    reserved += r;
    available += a;
  }
  return { total, reserved, available };
}

export const AdminCatalogEditor: React.FC<AdminCatalogEditorProps> = ({
  canDelete = false,
  lang,
  onOpenInSmartStudio,
  onDuplicateInSmartStudio,
  onCreateInSmartStudio,
  onSkusLoaded,
}) => {
  const isUa = lang === 'UA';

  const [products, setProducts] = useState<AdminCatalogProductRow[]>([]);
  const [categories, setCategories] = useState<CatalogCategoryRecord[]>(
    DEFAULT_CATALOG_CATEGORIES
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [migrationRequired, setMigrationRequired] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortMode, setSortMode] = useState<SortMode>('sku_asc');

  const [pendingDeleteRow, setPendingDeleteRow] =
    useState<AdminCatalogProductRow | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadTaxonomy = useCallback(async () => {
    try {
      const tax = await fetchCatalogTaxonomy();
      if (tax?.categories && tax.categories.length > 0) {
        setCategories(tax.categories);
      }
    } catch {
      // Keep default categories fallback
    }
  }, []);

  const loadCatalog = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMessage(null);

      try {
        const headers = await buildStaffAuthHeaders();
        const res = await fetch('/api/admin/products/catalog', {
          method: 'GET',
          headers,
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          products?: AdminCatalogProductRow[];
          existingSkus?: string[];
          migrationRequired?: boolean;
          error?: string;
        };

        if (!res.ok || !data.ok) {
          if (res.status === 401 || res.status === 403) {
            setErrorMessage(
              isUa
                ? 'Сесія доступу застаріла або недостатньо прав. Оновіть вхід у панель.'
                : 'Сессия доступа истекла или недостаточно прав. Обновите вход в панель.'
            );
          } else {
            setErrorMessage(
              data.error ||
                (isUa
                  ? 'Не вдалося завантажити каталог товарів.'
                  : 'Не удалось загрузить каталог товаров.')
            );
          }
          return;
        }

        const list = Array.isArray(data.products) ? data.products : [];
        setProducts(list);
        setMigrationRequired(Boolean(data.migrationRequired));

        if (onSkusLoaded) {
          const skus = Array.isArray(data.existingSkus)
            ? data.existingSkus
            : list
                .map((p) => String(p.our_sku || '').trim())
                .filter(Boolean);
          onSkusLoaded(skus);
        }
      } catch {
        setErrorMessage(
          isUa
            ? 'Помилка мережі при завантаженні каталогу.'
            : 'Ошибка сети при загрузке каталога.'
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isUa, onSkusLoaded]
  );

  useEffect(() => {
    void loadTaxonomy();
    void loadCatalog(false);
  }, [loadCatalog, loadTaxonomy]);

  useEffect(() => {
    const onTaxUpdate = () => {
      void loadTaxonomy();
    };
    window.addEventListener(TAXONOMY_UPDATED_EVENT, onTaxUpdate);
    return () => window.removeEventListener(TAXONOMY_UPDATED_EVENT, onTaxUpdate);
  }, [loadTaxonomy]);

  const handleConfirmDelete = async () => {
    if (!pendingDeleteRow || !canDelete) return;
    const targetId = pendingDeleteRow.id;
    setDeletingId(targetId);
    setErrorMessage(null);
    setNoticeMessage(null);

    try {
      const headers = await buildStaffAuthHeaders();
      const res = await fetch(
        `/api/admin/products/${encodeURIComponent(targetId)}`,
        {
          method: 'DELETE',
          headers,
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        code?: string;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        if (data.code === 'product_has_reservations') {
          setErrorMessage(
            isUa
              ? 'Неможливо видалити товар: по його варіантах є активні резерви в замовленнях.'
              : 'Невозможно удалить товар: по его вариантам есть активные резервы в заказах.'
          );
        } else if (data.code === 'product_has_orders') {
          setErrorMessage(
            isUa
              ? 'Неможливо видалити товар: він є в історичних замовленнях. Архівуйте варіанти замість видалення.'
              : 'Невозможно удалить товар: он участвует в исторических заказах. Архивируйте варианты вместо удаления.'
          );
        } else {
          setErrorMessage(
            data.error ||
              (isUa
                ? 'Не вдалося видалити товар.'
                : 'Не удалось удалить товар.')
          );
        }
        setPendingDeleteRow(null);
        return;
      }

      const deletedSku = pendingDeleteRow.our_sku || '';
      setPendingDeleteRow(null);
      setNoticeMessage(
        isUa
          ? `Товар ${deletedSku} видалено з каталогу.`
          : `Товар ${deletedSku} удалён из каталога.`
      );
      await loadCatalog(true);
    } catch {
      setErrorMessage(
        isUa
          ? 'Помилка мережі при видаленні товару.'
          : 'Ошибка сети при удалении товара.'
      );
      setPendingDeleteRow(null);
    } finally {
      setDeletingId(null);
    }
  };

  const summary = useMemo(() => {
    let published = 0;
    let legacyNoAr = 0;
    let draft = 0;
    let pendingReview = 0;
    let hasRevision = 0;
    for (const p of products) {
      if (p.publication_status === 'draft') {
        draft += 1;
      } else {
        published += 1;
        if (p.legacy_ar_exempt === true) {
          legacyNoAr += 1;
        }
      }
      if (p.ar_approval_status === 'pending_review') {
        pendingReview += 1;
      }
      if (p.has_pending_revision) {
        hasRevision += 1;
      }
    }
    return { total: products.length, published, legacyNoAr, draft, pendingReview, hasRevision };
  }, [products]);

  const availableCategorySlugs = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      const cat = String(p.category || '').trim().toLowerCase();
      if (cat) set.add(cat);
    }
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim();
    const list = products.filter((row) => {
      if (categoryFilter !== 'all') {
        const cat = String(row.category || '').trim().toLowerCase();
        if (cat !== categoryFilter) return false;
      }

      if (statusFilter === 'published' && row.publication_status === 'draft') {
        return false;
      }
      if (
        statusFilter === 'legacy_no_ar' &&
        (row.publication_status === 'draft' || row.legacy_ar_exempt !== true)
      ) {
        return false;
      }
      if (statusFilter === 'draft' && row.publication_status !== 'draft') {
        return false;
      }
      if (
        statusFilter === 'pending_review' &&
        row.ar_approval_status !== 'pending_review'
      ) {
        return false;
      }
      if (statusFilter === 'has_revision' && !row.has_pending_revision) {
        return false;
      }

      if (q) {
        const variantSkus = (Array.isArray(row.product_variants) ? row.product_variants : []).map(
          (v) => v.variant_sku || null
        );
        const result = matchesSkuOrTextSearch(q, {
          skus: [row.our_sku || null, ...variantSkus],
          texts: [
            row.name_ua || null,
            row.name_ru || null,
            row.category || null,
            row.subgroup_slug || null,
          ],
        });
        if (!result.matched) {
          return false;
        }
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      switch (sortMode) {
        case 'sku_desc':
          return String(b.our_sku || '').localeCompare(String(a.our_sku || ''), undefined, {
            numeric: true,
          });
        case 'newest': {
          const ta = Date.parse(String(a.updated_at || a.created_at || '')) || 0;
          const tb = Date.parse(String(b.updated_at || b.created_at || '')) || 0;
          return tb - ta;
        }
        case 'price_asc':
          return getMinPrice(a) - getMinPrice(b);
        case 'price_desc':
          return getMaxPrice(b) - getMaxPrice(a);
        case 'stock_asc':
          return getStockTotals(a).available - getStockTotals(b).available;
        case 'stock_desc':
          return getStockTotals(b).available - getStockTotals(a).available;
        case 'sku_asc':
        default:
          return String(a.our_sku || '').localeCompare(String(b.our_sku || ''), undefined, {
            numeric: true,
          });
      }
    });
    return sorted;
  }, [products, searchQuery, categoryFilter, statusFilter, sortMode]);

  const resolveCategoryLabel = (slug: string) => {
    const normalized = slug.trim().toLowerCase();
    const found = categories.find((c) => c.slug.toLowerCase() === normalized);
    if (found) return getCategoryLabel(found, lang);
    const fallback: Record<string, { ua: string; ru: string }> = {
      ring: { ua: 'Каблучки', ru: 'Кольца' },
      earring: { ua: 'Сережки', ru: 'Серьги' },
      bracelet: { ua: 'Браслети', ru: 'Браслеты' },
      chain: { ua: 'Ланцюжки', ru: 'Цепочки' },
      pendant: { ua: 'Підвіски', ru: 'Подвески' },
      necklace: { ua: 'Кольє', ru: 'Колье' },
      brooch: { ua: 'Брошки', ru: 'Броши' },
      anklet: { ua: 'Анклети', ru: 'Анклеты' },
      set: { ua: 'Комплекти', ru: 'Комплекты' },
    };
    const item = fallback[normalized];
    if (item) return isUa ? item.ua : item.ru;
    return slug || (isUa ? 'Без категорії' : 'Без категории');
  };

  const renderStatusBadges = (row: AdminCatalogProductRow) => {
    const isDraft = row.publication_status === 'draft';
    const isLegacyNoAr = !isDraft && row.legacy_ar_exempt === true;
    const isPendingReview = row.ar_approval_status === 'pending_review';
    const hasRevision = Boolean(row.has_pending_revision);
    const hasAr = Boolean(
      row.tryon_sprite_url || row.tryon_sprite_left_url || row.tryon_sprite_right_url
    );

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border ${
            isDraft
              ? 'bg-neutral-800/80 border-neutral-600/60 text-neutral-300'
              : isLegacyNoAr
                ? 'bg-amber-950/60 border-amber-500/45 text-amber-200'
                : 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
          }`}
        >
          {isDraft ? (
            <FileEdit className="w-3 h-3" />
          ) : isLegacyNoAr ? (
            <AlertTriangle className="w-3 h-3 text-amber-300" />
          ) : (
            <CheckCircle2 className="w-3 h-3" />
          )}
          <span>
            {isDraft
              ? isUa
                ? 'Чернетка'
                : 'Черновик'
              : isLegacyNoAr
                ? isUa
                  ? 'Опубліковано без AR'
                  : 'Опубликовано без AR'
                : isUa
                  ? 'Опубліковано'
                  : 'Опубликовано'}
          </span>
        </span>

        {hasRevision && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-950/60 border border-amber-500/45 text-amber-200">
            <Clock className="w-3 h-3" />
            <span>
              {isUa ? 'Є неопублікована ревізія' : 'Есть неопубликованная ревизия'}
            </span>
          </span>
        )}

        {isPendingReview && !isLegacyNoAr && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-amber-950/50 border border-[#E5C158]/50 text-[#F8E3BA]">
            <AlertTriangle className="w-3 h-3 text-[#E5C158]" />
            <span>{isUa ? 'AR перевірка' : 'AR проверка'}</span>
          </span>
        )}

        {!isPendingReview && !isLegacyNoAr && hasAr && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium bg-[#221D12] border border-[#E5C158]/35 text-[#E5C158]">
            <Sparkles className="w-3 h-3" />
            <span>{isUa ? 'AR готовий' : 'AR готов'}</span>
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header & Primary Action */}
      <div className="rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg sm:text-xl font-semibold text-[#F5F2EC]">
              {isUa ? 'Каталог товарів' : 'Каталог товаров'}
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              {isUa
                ? `Усього: ${summary.total} · Опубліковано: ${summary.published} · Чернеток: ${summary.draft}`
                : `Всего: ${summary.total} · Опубликовано: ${summary.published} · Черновиков: ${summary.draft}`}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadCatalog(true)}
              disabled={refreshing || loading}
              className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-[#1E1E26] border border-[#2E2D38] text-xs font-medium text-neutral-200 hover:border-[#E5C158]/60 disabled:opacity-50 transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#E5C158] ${
                  refreshing ? 'animate-spin' : ''
                }`}
              />
              <span>{isUa ? 'Оновити' : 'Обновить'}</span>
            </button>

            {onCreateInSmartStudio && (
              <button
                type="button"
                onClick={onCreateInSmartStudio}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs sm:text-sm font-semibold transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>{isUa ? 'Додати товар' : 'Добавить товар'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Migration Notice if V9 SQL not applied yet */}
        {migrationRequired && (
          <div className="rounded-xl bg-amber-950/35 border border-amber-500/40 px-3.5 py-2.5 text-xs text-amber-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[#E5C158] shrink-0 mt-0.5" />
            <span>
              {isUa
                ? 'Схема V9 ще не застосована в базі даних: перегляд каталогу працює, а збереження чернеток та ревізій активується після міграції.'
                : 'Схема V9 ещё не применена в базе данных: просмотр каталога работает, а сохранение черновиков и ревизий активируется после миграции.'}
            </span>
          </div>
        )}

        {/* Search + Sort */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                isUa
                  ? 'Пошук за артикулом, назвою або категорією...'
                  : 'Поиск по артикулу, названию или категории...'
              }
              className="w-full min-h-[42px] pl-10 pr-9 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] placeholder:text-neutral-500 focus:outline-none focus:border-[#E5C158]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label={isUa ? 'Очистити пошук' : 'Очистить поиск'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md flex items-center justify-center text-neutral-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            aria-label={isUa ? 'Сортування' : 'Сортировка'}
            className="min-h-[42px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs sm:text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
          >
            <option value="sku_asc">
              {isUa ? 'Артикул: А → Я' : 'Артикул: А → Я'}
            </option>
            <option value="sku_desc">
              {isUa ? 'Артикул: Я → А' : 'Артикул: Я → А'}
            </option>
            <option value="newest">
              {isUa ? 'Спочатку оновлені' : 'Сначала обновлённые'}
            </option>
            <option value="price_asc">
              {isUa ? 'Ціна: спочатку нижча' : 'Цена: сначала ниже'}
            </option>
            <option value="price_desc">
              {isUa ? 'Ціна: спочатку вища' : 'Цена: сначала выше'}
            </option>
            <option value="stock_asc">
              {isUa ? 'Залишок: менше → більше' : 'Остаток: меньше → больше'}
            </option>
            <option value="stock_desc">
              {isUa ? 'Залишок: більше → менше' : 'Остаток: больше → меньше'}
            </option>
          </select>
        </div>

        {/* Status Filters */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              {
                key: 'all',
                label: isUa
                  ? `Усі (${summary.total})`
                  : `Все (${summary.total})`,
              },
              {
                key: 'published',
                label: isUa
                  ? `Опубліковані (${summary.published})`
                  : `Опубликованные (${summary.published})`,
              },
              {
                key: 'legacy_no_ar',
                label: isUa
                  ? `Опубліковано без AR (${summary.legacyNoAr})`
                  : `Опубликовано без AR (${summary.legacyNoAr})`,
              },
              {
                key: 'draft',
                label: isUa
                  ? `Чернетки (${summary.draft})`
                  : `Черновики (${summary.draft})`,
              },
              {
                key: 'pending_review',
                label: isUa
                  ? `AR перевірка (${summary.pendingReview})`
                  : `AR проверка (${summary.pendingReview})`,
              },
              {
                key: 'has_revision',
                label: isUa
                  ? `З ревізією (${summary.hasRevision})`
                  : `С ревизией (${summary.hasRevision})`,
              },
            ] as Array<{ key: StatusFilter; label: string }>
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setStatusFilter(item.key)}
              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-medium border transition-colors ${
                statusFilter === item.key
                  ? 'bg-[#E5C158] border-[#E5C158] text-[#14120E]'
                  : 'bg-[#121218] border-[#2B2A34] text-neutral-300 hover:border-[#E5C158]/50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Category Filter */}
        {availableCategorySlugs.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#262530]">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors ${
                categoryFilter === 'all'
                  ? 'bg-[#2B2212] border-[#E5C158]/70 text-[#F8E3BA]'
                  : 'bg-[#111116] border-[#282732] text-neutral-400 hover:text-neutral-200'
              }`}
            >
              {isUa ? 'Усі категорії' : 'Все категории'}
            </button>
            {availableCategorySlugs.map((slug) => (
              <button
                key={slug}
                type="button"
                onClick={() => setCategoryFilter(slug)}
                className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors ${
                  categoryFilter === slug
                    ? 'bg-[#2B2212] border-[#E5C158]/70 text-[#F8E3BA]'
                    : 'bg-[#111116] border-[#282732] text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {resolveCategoryLabel(slug)}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Feedback banners */}
      {errorMessage && (
        <div className="rounded-xl bg-rose-950/45 border border-rose-500/45 px-4 py-3 text-xs text-rose-200 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            aria-label={isUa ? 'Закрити повідомлення' : 'Закрыть сообщение'}
            className="text-rose-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {noticeMessage && (
        <div className="rounded-xl bg-emerald-950/45 border border-emerald-500/45 px-4 py-3 text-xs text-emerald-200 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>{noticeMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setNoticeMessage(null)}
            aria-label={isUa ? 'Закрити повідомлення' : 'Закрыть сообщение'}
            className="text-emerald-300 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Product List */}
      {loading ? (
        <div className="rounded-2xl bg-[#16161C] border border-[#2B2A34] py-16 flex flex-col items-center justify-center gap-3 text-xs text-neutral-400">
          <Loader2 className="w-6 h-6 animate-spin text-[#E5C158]" />
          <span>{isUa ? 'Завантаження каталогу...' : 'Загрузка каталога...'}</span>
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="rounded-2xl bg-[#16161C] border border-[#2B2A34] py-14 px-4 text-center space-y-3">
          <Package className="w-8 h-8 text-neutral-500 mx-auto" />
          <p className="text-sm text-neutral-300">
            {products.length === 0
              ? isUa
                ? 'У каталозі ще немає товарів.'
                : 'В каталоге пока нет товаров.'
              : isUa
                ? 'За обраними фільтрами товарів не знайдено.'
                : 'По выбранным фильтрам товаров не найдено.'}
          </p>
          {(searchQuery || categoryFilter !== 'all' || statusFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setCategoryFilter('all');
                setStatusFilter('all');
              }}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-[#1F1F27] border border-[#2E2D38] text-xs text-[#E5C158] hover:border-[#E5C158]"
            >
              <span>{isUa ? 'Скинути фільтри' : 'Сбросить фильтры'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredProducts.map((row) => {
            const title = isUa
              ? row.name_ua || row.name_ru || row.our_sku || '—'
              : row.name_ru || row.name_ua || row.our_sku || '—';
            const photoUrl =
              row.catalog_image_url ||
              (Array.isArray(row.gallery_images) && row.gallery_images[0]) ||
              '';
            const minPrice = getMinPrice(row);
            const maxPrice = getMaxPrice(row);
            const priceLabel =
              minPrice <= 0
                ? isUa
                  ? 'Ціна не вказана'
                  : 'Цена не указана'
                : minPrice === maxPrice
                  ? `${minPrice} ₴`
                  : `${minPrice} – ${maxPrice} ₴`;
            const stock = getStockTotals(row);
            const activeVariants = getActiveVariants(row);
            const archivedCount = getArchivedCount(row);
            const purchasePrice =
              row.purchase_price !== null &&
              row.purchase_price !== undefined &&
              Number(row.purchase_price) > 0
                ? Number(row.purchase_price)
                : null;

            return (
              <div
                key={row.id}
                className="rounded-2xl bg-[#16161C] border border-[#2B2A34] hover:border-[#3D3B4A] p-3.5 transition-colors"
              >
                <div className="flex flex-col sm:flex-row gap-3.5">
                  {/* Thumbnail */}
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-[#0F0F14] border border-[#2A2933] overflow-hidden shrink-0 flex items-center justify-center">
                      {photoUrl ? (
                        <img
                          src={photoUrl}
                          alt={title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : row.publication_status === 'draft' ? (
                        <TelegramDraftPhoto id={row.id} isUa={isUa} />
                      ) : (
                        <Package className="w-6 h-6 text-neutral-600" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-[#E5C158] bg-[#241E11] border border-[#E5C158]/35 px-2 py-0.5 rounded-md">
                          {row.our_sku || '—'}
                        </span>
                        <span className="text-[11px] text-neutral-400">
                          {resolveCategoryLabel(String(row.category || ''))}
                        </span>
                        {row.subgroup_slug && (
                          <span className="text-[11px] text-neutral-500">
                            · {row.subgroup_slug}
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm font-semibold text-[#F5F2EC] leading-snug line-clamp-2">
                        {title}
                      </h3>

                      {renderStatusBadges(row)}

                      {/* Price & Authoritative Stock Summary */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-xs">
                        <span className="font-semibold text-[#F5F2EC] tabular-nums">
                          {priceLabel}
                        </span>
                        {canDelete && purchasePrice !== null && (
                          <span className="text-[11px] text-neutral-400 tabular-nums">
                            {isUa ? 'Закупівля:' : 'Закупка:'} {purchasePrice} ₴
                          </span>
                        )}
                        <span className="text-[11px] text-neutral-300 tabular-nums">
                          {isUa ? 'Доступно:' : 'Доступно:'}{' '}
                          <strong
                            className={
                              stock.available > 0
                                ? 'text-emerald-300'
                                : 'text-rose-300'
                            }
                          >
                            {stock.available}
                          </strong>
                          {' / '}
                          {isUa ? 'Усього:' : 'Всего:'} {stock.total}
                          {stock.reserved > 0 && (
                            <span className="text-amber-300">
                              {' · '}
                              {isUa ? 'Резерв:' : 'Резерв:'} {stock.reserved}
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] text-neutral-500 tabular-nums">
                          {isUa
                            ? `Варіантів: ${activeVariants.length}`
                            : `Вариантов: ${activeVariants.length}`}
                          {archivedCount > 0 && (
                            <span className="inline-flex items-center gap-0.5 ml-1.5 text-neutral-500">
                              <Archive className="w-3 h-3 inline" />
                              {archivedCount}
                            </span>
                          )}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex sm:flex-col items-center sm:items-end justify-end gap-2 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#252430]">
                    {onOpenInSmartStudio && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenInSmartStudio(row as Record<string, unknown>)
                        }
                        className="flex-1 sm:flex-none sm:w-full inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs font-semibold transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{isUa ? 'Редагувати' : 'Редактировать'}</span>
                      </button>
                    )}

                    <div className="flex items-center gap-1.5 w-auto sm:w-full justify-end">
                      {onDuplicateInSmartStudio && (
                        <button
                          type="button"
                          onClick={() =>
                            onDuplicateInSmartStudio(
                              row as Record<string, unknown>
                            )
                          }
                          title={isUa ? 'Дублювати товар' : 'Дублировать товар'}
                          className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-2.5 rounded-xl bg-[#1E1E26] border border-[#2E2D38] text-xs text-neutral-200 hover:border-[#E5C158]/60 hover:text-[#E5C158] transition-colors"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span className="hidden md:inline">
                            {isUa ? 'Дублювати' : 'Дублировать'}
                          </span>
                        </button>
                      )}

                      {canDelete && (
                        <button
                          type="button"
                          disabled={deletingId === row.id}
                          onClick={() => setPendingDeleteRow(row)}
                          title={isUa ? 'Видалити товар' : 'Удалить товар'}
                          aria-label={isUa ? 'Видалити товар' : 'Удалить товар'}
                          className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] px-2.5 rounded-xl bg-[#1E1E26] border border-[#2E2D38] text-neutral-400 hover:border-rose-500/60 hover:text-rose-300 disabled:opacity-40 transition-colors"
                        >
                          {deletingId === row.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Admin-Only Delete Confirmation Dialog */}
      {pendingDeleteRow && canDelete && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#16161C] border border-[#2E2D38] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-950/60 border border-rose-500/40 flex items-center justify-center text-rose-300 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="text-base font-semibold text-[#F5F2EC]">
                  {isUa ? 'Видалити товар?' : 'Удалить товар?'}
                </h3>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {isUa
                    ? `Артикул ${pendingDeleteRow.our_sku || '—'} буде остаточно видалено. Якщо товар є в замовленнях або має активні резерви, видалення буде заблоковано.`
                    : `Артикул ${pendingDeleteRow.our_sku || '—'} будет окончательно удалён. Если товар участвует в заказах или имеет активные резервы, удаление будет заблокировано.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setPendingDeleteRow(null)}
                className="min-h-[40px] px-4 rounded-xl bg-[#1F1F27] border border-[#2E2D38] text-xs font-medium text-neutral-200 hover:border-neutral-500"
              >
                {isUa ? 'Скасувати' : 'Отмена'}
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold disabled:opacity-50"
              >
                {deletingId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isUa ? 'Видалити' : 'Удалить'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
