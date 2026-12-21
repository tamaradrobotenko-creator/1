import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Camera,
  ChevronDown,
  Clock,
  Gem,
  Heart,
  RotateCcw,
  Ruler,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { HERO_BANNER_IMAGE } from '../data/catalog';
import { ArLayerValidationState } from '../lib/arValidation';
import {
  ActiveFacetSelection,
  BRACELET_LENGTH_ADJUSTABLE_KEY,
  computeDisjunctiveFacetCounts,
  getAvailableBraceletLengthKeys,
  getFilterGroupsForSelection,
  isBroochGroup,
  matchesBraceletLengthKey,
  matchesDynamicStoneColorSlug,
  matchesFacetSelection,
} from '../lib/filters';
import {
  CatalogCategoryRecord,
  DEFAULT_CATALOG_CATEGORIES,
  DEFAULT_STONE_COLORS,
  StoneColorRecord,
  TAXONOMY_UPDATED_EVENT,
  buildStorefrontGroupsFromTaxonomy,
  fetchCatalogTaxonomy,
  getStoneColorLabel,
} from '../services/catalogTaxonomy';
import {
  CATEGORY_NAMES,
  formatProductCoating,
  formatProductDimensions,
  formatProductName,
  formatProductStone,
  formatUah,
  getFilterGroupLabel,
  getFilterOptionLabel,
  getStorefrontGroupTitle,
  localizeJewelryText,
  t,
} from '../lib/i18n';
import {
  AppLanguage,
  CatalogProduct,
  CustomButton,
  StorefrontConfig,
  StorefrontGroup,
} from '../types/jewelry';
import { CatalogImage } from './CatalogImage';
import { buildVariantSku, matchesSkuOrTextSearch } from '../utils/sku';

type SortMode = 'DEFAULT' | 'PRICE_ASC' | 'PRICE_DESC' | 'NEW' | 'RATING';

interface CatalogScreenProps {
  lang: AppLanguage;
  products: CatalogProduct[];
  recentlyTriedProducts?: CatalogProduct[];
  loading?: boolean;
  storefrontConfig: StorefrontConfig;
  favoriteIds: string[];
  arValidity: Record<string, ArLayerValidationState>;
  selectedGroupId: string;
  onSelectGroupId: (id: string) => void;
  onOpenArStudio: (product?: CatalogProduct, openTestPack?: boolean) => void;
  onOpenProduct: (product: CatalogProduct) => void;
  onToggleFavorite: (productId: string) => void;
  onQuickAddToBag: (product: CatalogProduct) => void;
  onCustomButtonClick: (btn: CustomButton) => void;
  onClearRecentlyTried?: () => void;
}

export const CatalogScreen: React.FC<CatalogScreenProps> = ({
  lang,
  products,
  recentlyTriedProducts = [],
  loading = false,
  storefrontConfig,
  favoriteIds,
  arValidity,
  selectedGroupId,
  onSelectGroupId,
  onOpenArStudio,
  onOpenProduct,
  onToggleFavorite,
  onCustomButtonClick,
  onClearRecentlyTried,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<SortMode>('DEFAULT');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [facetSelection, setFacetSelection] = useState<ActiveFacetSelection>({});
  const [dynamicCategories, setDynamicCategories] = useState<CatalogCategoryRecord[]>(
    DEFAULT_CATALOG_CATEGORIES
  );
  const [dynamicStoneColors, setDynamicStoneColors] = useState<StoneColorRecord[]>(
    DEFAULT_STONE_COLORS
  );
  const [braceletStoneColor, setBraceletStoneColor] = useState<string>('ALL');
  const [braceletLength, setBraceletLength] = useState<string>('ALL');

  useEffect(() => {
    let cancelled = false;
    const syncTaxonomy = async () => {
      try {
        const snap = await fetchCatalogTaxonomy();
        if (cancelled) return;
        setDynamicCategories(snap.categories);
        setDynamicStoneColors(snap.stoneColors);
      } catch {
        // non-fatal
      }
    };
    void syncTaxonomy();
    const onUpdated = () => {
      void syncTaxonomy();
    };
    window.addEventListener(TAXONOMY_UPDATED_EVENT, onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(TAXONOMY_UPDATED_EVENT, onUpdated);
    };
  }, []);

  const visibleGroups = useMemo(() => {
    if (dynamicCategories.length > 0) {
      return buildStorefrontGroupsFromTaxonomy(dynamicCategories, lang);
    }
    return storefrontConfig.groups
      .filter((g) => g.visible)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((g) => ({ ...g, categorySlug: '' }));
  }, [dynamicCategories, storefrontConfig.groups, lang]);

  const selectedGroup: (StorefrontGroup & { categorySlug?: string }) | null = useMemo(
    () => visibleGroups.find((g) => g.id === selectedGroupId) ?? null,
    [visibleGroups, selectedGroupId]
  );

  const isBraceletsSelected = useMemo(() => {
    if (!selectedGroup) return false;
    const slug = (selectedGroup.categorySlug || '').toLowerCase();
    return (
      selectedGroup.builtInCategory === 'BRACELETS' ||
      selectedGroup.id === 'group_bracelets' ||
      slug === 'bracelet' ||
      slug === 'bracelets' ||
      slug === 'anklet'
    );
  }, [selectedGroup]);

  const filterGroups = useMemo(
    () => getFilterGroupsForSelection(selectedGroup),
    [selectedGroup]
  );

  const handleGroupChange = (groupId: string) => {
    onSelectGroupId(groupId);
    setFiltersOpen(false);
    setFacetSelection({});
    setBraceletStoneColor('ALL');
    setBraceletLength('ALL');
  };

  // Base products matching published + group + instant SKU/text search (before parameter facets)
  const { groupAndSearchProducts, searchScores } = useMemo(() => {
    const q = searchQuery.trim();
    const scores = new Map<string, number>();
    const matched: CatalogProduct[] = [];

    for (const p of products) {
      if (!p.published) continue;

      const skus: Array<string | null | undefined> = [p.ourSku];
      if (p.variants && p.variants.length > 0) {
        for (const v of p.variants) {
          if (v.variant_sku) skus.push(v.variant_sku);
          if (p.ourSku && v.variant_size) {
            skus.push(buildVariantSku(p.ourSku, v.variant_size));
          }
        }
      }

      const searchMatch = q
        ? matchesSkuOrTextSearch(q, {
            skus,
            texts: [
              p.name,
              p.nameRu,
              p.nameUa,
              p.collection,
              p.description,
              p.descriptionRu,
              p.descriptionUa,
              p.silhouette,
              p.coating,
              p.coatingRu,
              p.coatingUa,
              p.insertStone,
              p.insertStoneRu,
              p.insertStoneUa,
              ...p.sizes,
            ],
          })
        : { matched: true, score: 0, matchedBySku: false };

      if (!searchMatch.matched) continue;

      // If user explicitly searches by exact/partial SKU, don't hide it behind a category tab
      if (selectedGroup && !searchMatch.matchedBySku) {
        const slug = (selectedGroup.categorySlug || '').trim().toLowerCase();
        const matchesRawCategory =
          Boolean(slug) && (p.rawCategory || '').trim().toLowerCase() === slug;
        const matchesDynamicGroupId =
          Boolean(slug) && p.groupIds.includes(`cat_${slug}`);
        const matchesGroupId = p.groupIds.includes(selectedGroup.id);
        const matchesBuiltIn =
          selectedGroup.builtInCategory !== null &&
          p.category === selectedGroup.builtInCategory;
        const matchesBroochText =
          isBroochGroup(selectedGroup) &&
          `${p.name} ${p.collection} ${p.description} ${p.silhouette}`
            .toLowerCase()
            .includes('брош');
        if (
          !matchesRawCategory &&
          !matchesDynamicGroupId &&
          !matchesGroupId &&
          !matchesBuiltIn &&
          !matchesBroochText
        ) {
          continue;
        }
      }

      if (q) {
        scores.set(p.id, searchMatch.score);
      }
      matched.push(p);
    }

    return { groupAndSearchProducts: matched, searchScores: scores };
  }, [products, selectedGroup, searchQuery]);

  // Bracelet-specific dynamic length options and live cross-filtered counts
  const braceletLengthOptions = useMemo(
    () =>
      isBraceletsSelected
        ? getAvailableBraceletLengthKeys(groupAndSearchProducts)
        : [],
    [isBraceletsSelected, groupAndSearchProducts]
  );

  const braceletStoneColorCounts = useMemo(() => {
    if (!isBraceletsSelected) return {} as Record<string, number>;
    const eligible = groupAndSearchProducts.filter((p) =>
      matchesBraceletLengthKey(p, braceletLength)
    );
    const counts: Record<string, number> = { ALL: eligible.length };
    for (const sc of dynamicStoneColors) {
      counts[sc.slug] = eligible.filter((p) =>
        matchesDynamicStoneColorSlug(p, sc.slug, dynamicStoneColors)
      ).length;
    }
    return counts;
  }, [
    isBraceletsSelected,
    groupAndSearchProducts,
    braceletLength,
    dynamicStoneColors,
  ]);

  const braceletLengthCounts = useMemo(() => {
    if (!isBraceletsSelected) return {} as Record<string, number>;
    const eligible = groupAndSearchProducts.filter((p) =>
      matchesDynamicStoneColorSlug(p, braceletStoneColor, dynamicStoneColors)
    );
    const counts: Record<string, number> = { ALL: eligible.length };
    for (const lenKey of braceletLengthOptions) {
      counts[lenKey] = eligible.filter((p) =>
        matchesBraceletLengthKey(p, lenKey)
      ).length;
    }
    return counts;
  }, [
    isBraceletsSelected,
    groupAndSearchProducts,
    braceletStoneColor,
    dynamicStoneColors,
    braceletLengthOptions,
  ]);

  // Disjunctive facet counts (OR inside group, AND across groups, keeping 0 options)
  const facetCounts = useMemo(
    () =>
      computeDisjunctiveFacetCounts(
        groupAndSearchProducts,
        filterGroups,
        facetSelection
      ),
    [groupAndSearchProducts, filterGroups, facetSelection]
  );

  const activeFilterCount = useMemo(() => {
    const base = Object.values(facetSelection).reduce(
      (sum, arr) => sum + arr.length,
      0
    );
    const braceletExtras = isBraceletsSelected
      ? (braceletStoneColor !== 'ALL' ? 1 : 0) +
        (braceletLength !== 'ALL' ? 1 : 0)
      : 0;
    return base + braceletExtras;
  }, [facetSelection, isBraceletsSelected, braceletStoneColor, braceletLength]);

  const filteredAndSorted = useMemo(() => {
    const matched = groupAndSearchProducts.filter((p) => {
      if (!matchesFacetSelection(p, facetSelection)) return false;
      if (isBraceletsSelected) {
        if (
          braceletStoneColor !== 'ALL' &&
          !matchesDynamicStoneColorSlug(p, braceletStoneColor, dynamicStoneColors)
        ) {
          return false;
        }
        if (
          braceletLength !== 'ALL' &&
          !matchesBraceletLengthKey(p, braceletLength)
        ) {
          return false;
        }
      }
      return true;
    });
    const list = [...matched];
    const hasSearch = searchQuery.trim().length > 0;
    switch (sortMode) {
      case 'NEW':
        list.sort((a, b) => Number(b.newArrival) - Number(a.newArrival));
        break;
      case 'PRICE_ASC':
        list.sort((a, b) => a.priceUah - b.priceUah);
        break;
      case 'PRICE_DESC':
        list.sort((a, b) => b.priceUah - a.priceUah);
        break;
      case 'RATING':
        list.sort((a, b) => b.rating - a.rating);
        break;
      default:
        list.sort((a, b) => {
          if (hasSearch) {
            const diff =
              (searchScores.get(b.id) ?? 0) - (searchScores.get(a.id) ?? 0);
            if (diff !== 0) return diff;
          }
          return Number(b.bestseller) - Number(a.bestseller);
        });
        break;
    }
    return list;
  }, [
    groupAndSearchProducts,
    facetSelection,
    isBraceletsSelected,
    braceletStoneColor,
    braceletLength,
    dynamicStoneColors,
    sortMode,
    searchQuery,
    searchScores,
  ]);

  const toggleFacetOption = (groupId: string, option: string) => {
    setFacetSelection((prev) => {
      const current = prev[groupId] ?? [];
      const exists = current.includes(option);
      const next = exists
        ? current.filter((o) => o !== option)
        : [...current, option];
      return { ...prev, [groupId]: next };
    });
  };

  const heroCustomButtons = useMemo(
    () =>
      storefrontConfig.customButtons.filter(
        (b) => b.visible && b.label.trim().length > 0
      ),
    [storefrontConfig.customButtons]
  );

  const sortOptions: Array<{ id: SortMode; label: string }> = [
    { id: 'DEFAULT', label: t(lang, 'sortDefault') },
    { id: 'PRICE_ASC', label: t(lang, 'sortPriceAsc') },
    { id: 'PRICE_DESC', label: t(lang, 'sortPriceDesc') },
    { id: 'NEW', label: t(lang, 'sortNew') },
    { id: 'RATING', label: t(lang, 'sortRating') },
  ];

  return (
    <div className="space-y-4 pb-6">
      {/* Compact Dark Velvet Boutique Hero Card (photo scrim stays dark for photography contrast) */}
      <section className="relative overflow-hidden rounded-[24px] bg-[#0D0D11] border border-[#DDD4C4] dark:border-[#24232C] min-h-[172px] sm:min-h-[210px] flex items-center shadow-sm dark:shadow-none">
        <div className="absolute inset-0">
          <CatalogImage
            src={HERO_BANNER_IMAGE}
            alt="LoveLook — Jewelry"
            className="w-full h-full object-cover object-right opacity-85"
          />
          {/* Deep obsidian scrim masking the left half cleanly while showcasing the velvet tray on the right */}
          <div className="absolute inset-0 bg-gradient-to-r from-[#09090C] via-[#09090C]/92 via-52% to-[#09090C]/25" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#09090C]/80 via-transparent to-[#09090C]/35" />
        </div>

        <div className="relative z-10 p-5 sm:p-7 max-w-lg">
          <p className="text-[10px] sm:text-[11px] font-medium tracking-[0.14em] text-[#C8AA6E] uppercase">
            {t(lang, 'heroBadge')}
          </p>
          <h1 className="font-serif text-[26px] sm:text-4xl font-semibold text-[#F8F5EE] leading-tight mt-1">
            {t(lang, 'heroTitle')}
          </h1>
          <p className="text-xs sm:text-sm text-[#CEC9C0] leading-snug mt-1.5">
            {t(lang, 'heroSubtitle')}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenArStudio()}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-full bg-[#E5C57B] text-[#14120E] text-xs sm:text-sm font-semibold hover:bg-[#EED28E] active:scale-[0.98] transition-all whitespace-nowrap shadow-lg shadow-black/40"
            >
              <Box className="w-4 h-4 shrink-0" />
              <span>{t(lang, 'openArStudio')}</span>
            </button>

            {heroCustomButtons.map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => onCustomButtonClick(btn)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-full bg-[#15151B]/90 border border-[#2D2C36] text-[#F5F2EC] text-xs font-medium hover:border-[#E5C57B] transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#E5C57B]" />
                <span>{localizeJewelryText(btn.label, lang)}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Блок «Недавно примеряли» — быстрый возврат к понравившимся украшениям */}
      {recentlyTriedProducts.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#18161B] dark:text-[#F5F2EC]">
              <Clock className="w-4 h-4 text-[#9A7426] dark:text-[#E5C57B]" />
              <span>{t(lang, 'recentlyTriedTitle')}</span>
            </h2>
            {onClearRecentlyTried && (
              <button
                type="button"
                onClick={onClearRecentlyTried}
                className="text-[11px] text-[#6B6572] dark:text-[#8E8A94] hover:text-[#8F6A20] dark:hover:text-[#E5C57B] transition-colors"
              >
                {t(lang, 'clearAction')}
              </button>
            )}
          </div>

          <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1 -mx-1 px-1">
            {recentlyTriedProducts.map((item) => {
              const canTryAr = arValidity[item.id] === 'valid';
              const itemTitle = formatProductName(item, lang);
              return (
                <article
                  key={item.id}
                  className="w-[156px] shrink-0 rounded-[20px] bg-[#FFFFFF] dark:bg-[#121216] border border-[#E6DFD3] dark:border-[#24242E] p-2 flex flex-col justify-between gap-2 hover:border-[#C5A052] dark:hover:border-[#E5C57B]/50 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProduct(item)}
                    className="text-left space-y-1.5 group"
                  >
                    <div className="aspect-square rounded-[14px] bg-[#F3EFE7] dark:bg-[#070709] overflow-hidden">
                      <CatalogImage
                        src={item.photoUrl}
                        alt={itemTitle}
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    </div>
                    <p className="text-[12px] font-medium text-[#18161B] dark:text-[#F5F2EC] line-clamp-1 leading-snug px-0.5">
                      {itemTitle}
                    </p>
                  </button>

                  <div className="flex items-center justify-between gap-1.5 px-0.5">
                    <span className="text-[12.5px] font-semibold text-[#8F6A20] dark:text-[#E5C57B] tabular-nums whitespace-nowrap">
                      {formatUah(item.priceUah)}
                    </span>
                    {canTryAr && (
                      <button
                        type="button"
                        onClick={() => onOpenArStudio(item, false)}
                        aria-label={t(lang, 'tryInAr')}
                        className="inline-flex items-center gap-1 h-[26px] px-2.5 rounded-full bg-[#F6ECD5] dark:bg-[#241E12] border border-[#D8B979] dark:border-[#E5C57B]/55 text-[#7A5915] dark:text-[#F8E3BA] text-[10px] font-semibold hover:bg-[#E5C57B] hover:text-[#14120E] transition-colors shrink-0"
                      >
                        <Camera className="w-2.5 h-2.5" />
                        <span>AR</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Full-Width Search Bar (supports instant SKU & name search) */}
      <div className="relative">
        <Search className="w-4 h-4 text-[#9A7426] dark:text-[#D8B979] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t(lang, 'searchPlaceholder')}
          className="w-full min-h-[46px] pl-11 pr-10 rounded-[18px] bg-[#FFFFFF] dark:bg-[#0D0D11] border border-[#DFD7C8] dark:border-[#25252E] text-sm text-[#18161B] dark:text-[#F5F2EC] placeholder:text-[#78737E] dark:placeholder:text-[#8E8A94] focus:outline-none focus:border-[#B99242] dark:focus:border-[#D8B979]"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label={t(lang, 'clearSearch')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[#6B6572] dark:text-[#8E8A94] hover:text-[#18161B] dark:hover:text-[#F5F2EC] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Horizontal Category Group Pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-1 px-1">
        <button
          type="button"
          onClick={() => handleGroupChange('ALL')}
          className={`min-h-[38px] px-4 rounded-[14px] text-xs transition-colors whitespace-nowrap shrink-0 border ${
            selectedGroupId === 'ALL'
              ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
              : 'bg-[#FFFFFF] dark:bg-[#0E0E12] text-[#2B2830] dark:text-[#ECE8E1] border-[#E2DACB] dark:border-[#26262F] hover:border-[#B99242] dark:hover:border-[#D8B979]/60 font-medium'
          }`}
        >
          {CATEGORY_NAMES[lang].ALL}
        </button>

        {visibleGroups.map((group) => {
          const active = selectedGroupId === group.id;
          return (
            <button
              key={group.id}
              type="button"
              onClick={() => handleGroupChange(group.id)}
              className={`min-h-[38px] px-4 rounded-[14px] text-xs transition-colors whitespace-nowrap shrink-0 border ${
                active
                  ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
                  : 'bg-[#FFFFFF] dark:bg-[#0E0E12] text-[#2B2830] dark:text-[#ECE8E1] border-[#E2DACB] dark:border-[#26262F] hover:border-[#B99242] dark:hover:border-[#D8B979]/60 font-medium'
              }`}
            >
              {group.categorySlug ? group.title : getStorefrontGroupTitle(group, lang)}
            </button>
          );
        })}
      </div>

      {/* Collapsible Parameter Filter Pill Button (unified across all categories including Bracelets & Rings) */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setFiltersOpen((v) => !v)}
          aria-expanded={filtersOpen}
          className={`inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-full text-xs font-medium transition-colors border whitespace-nowrap ${
            filtersOpen || activeFilterCount > 0
              ? 'bg-[#F6ECD5] dark:bg-[#2A2214] text-[#7A5915] dark:text-[#F5DFB0] border-[#C5A052] dark:border-[#D8B979]'
              : 'bg-[#FFFFFF] dark:bg-[#101015] text-[#2B2830] dark:text-[#ECE8E1] border-[#E2DACB] dark:border-[#2C2A35] hover:border-[#B99242] dark:hover:border-[#D8B979]/70'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#E5C57B]" />
          <span>{t(lang, 'filterByParams')}</span>
          {activeFilterCount > 0 && (
            <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#E5C57B] text-[#14120E] text-[10.5px] font-bold tabular-nums leading-none">
              {activeFilterCount}
            </span>
          )}
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#6B6572] dark:text-[#A9A5AE] transition-transform duration-200 ${
              filtersOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      {/* Smoothly Expandable Parameter Filters Panel (Bracelet Stone Color + Length, or Category Facets) */}
      <div
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
          filtersOpen
            ? 'grid-rows-[1fr] opacity-100'
            : 'grid-rows-[0fr] opacity-0 pointer-events-none !mt-0'
        }`}
        aria-hidden={!filtersOpen}
      >
        <div className="overflow-hidden">
          <div className="rounded-[22px] bg-[#FFFFFF] dark:bg-[#101015] border border-[#E5DDD0] dark:border-[#262530] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-serif text-lg font-semibold text-[#18161B] dark:text-[#F5F2EC]">
                {selectedGroup
                  ? selectedGroup.categorySlug
                    ? selectedGroup.title
                    : getStorefrontGroupTitle(selectedGroup, lang)
                  : t(lang, 'filterByParams')}
              </h2>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFacetSelection({});
                    setBraceletStoneColor('ALL');
                    setBraceletLength('ALL');
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-[#F2EDE4] dark:bg-[#1A1922] border border-[#DDD4C4] dark:border-[#2E2D38] text-xs text-[#7A5915] dark:text-[#F5DFB0] hover:border-[#B99242] dark:hover:border-[#E5C57B]"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>{t(lang, 'resetFilters')}</span>
                </button>
              )}
            </div>

            {isBraceletsSelected && (
              <div className="space-y-3.5">
                {/* 1. Dynamic Stone Color Filter */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#5D5863] dark:text-[#A9A5AE]">
                    <Gem className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#E5C57B]" />
                    <span>
                      {lang === 'UA'
                        ? 'Колір каменя'
                        : lang === 'EN'
                          ? 'Stone Color'
                          : 'Цвет камня'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBraceletStoneColor('ALL')}
                      className={`inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full text-xs border transition-colors ${
                        braceletStoneColor === 'ALL'
                          ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
                          : 'bg-[#FAF7F2] dark:bg-[#16161D] text-[#2B2830] dark:text-[#DDD8D0] border-[#E2DACB] dark:border-[#2A2935] hover:border-[#B99242] dark:hover:border-[#E5C57B]/60'
                      }`}
                    >
                      <span>{lang === 'UA' ? 'Усі' : lang === 'EN' ? 'All' : 'Все'}</span>
                      <span className="text-[10.5px] opacity-75 tabular-nums">
                        {braceletStoneColorCounts.ALL ?? 0}
                      </span>
                    </button>

                    {dynamicStoneColors.map((sc) => {
                      const active = braceletStoneColor === sc.slug;
                      const count = braceletStoneColorCounts[sc.slug] ?? 0;
                      return (
                        <button
                          key={sc.slug}
                          type="button"
                          onClick={() =>
                            setBraceletStoneColor((prev) =>
                              prev === sc.slug ? 'ALL' : sc.slug
                            )
                          }
                          className={`inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full text-xs border transition-colors ${
                            active
                              ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
                              : count === 0
                                ? 'bg-[#FAF7F2]/60 dark:bg-[#14141A]/60 text-[#8A8590] dark:text-[#6E6A75] border-[#EAE3D7] dark:border-[#22222C] hover:border-[#B99242]/50'
                                : 'bg-[#FAF7F2] dark:bg-[#16161D] text-[#2B2830] dark:text-[#DDD8D0] border-[#E2DACB] dark:border-[#2A2935] hover:border-[#B99242] dark:hover:border-[#E5C57B]/60'
                          }`}
                        >
                          {sc.hex_color && !sc.is_no_stone && (
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-black/20 shrink-0"
                              style={{ backgroundColor: sc.hex_color }}
                            />
                          )}
                          <span>{getStoneColorLabel(sc, lang)}</span>
                          <span className="text-[10.5px] opacity-75 tabular-nums">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Bracelet Length Filter */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-[#5D5863] dark:text-[#A9A5AE]">
                    <Ruler className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#E5C57B]" />
                    <span>
                      {lang === 'UA'
                        ? 'Довжина браслета'
                        : lang === 'EN'
                          ? 'Bracelet Length'
                          : 'Длина браслета'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => setBraceletLength('ALL')}
                      className={`inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full text-xs border transition-colors ${
                        braceletLength === 'ALL'
                          ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
                          : 'bg-[#FAF7F2] dark:bg-[#16161D] text-[#2B2830] dark:text-[#DDD8D0] border-[#E2DACB] dark:border-[#2A2935] hover:border-[#B99242] dark:hover:border-[#E5C57B]/60'
                      }`}
                    >
                      <span>{lang === 'UA' ? 'Усі' : lang === 'EN' ? 'All' : 'Все'}</span>
                      <span className="text-[10.5px] opacity-75 tabular-nums">
                        {braceletLengthCounts.ALL ?? 0}
                      </span>
                    </button>

                    {braceletLengthOptions.map((lenKey) => {
                      const active = braceletLength === lenKey;
                      const count = braceletLengthCounts[lenKey] ?? 0;
                      const isAdj = lenKey === BRACELET_LENGTH_ADJUSTABLE_KEY;
                      const label = isAdj
                        ? lang === 'UA'
                          ? 'Регульована'
                          : lang === 'EN'
                            ? 'Adjustable'
                            : 'Регулируемая'
                        : `${lenKey} ${lang === 'EN' ? 'cm' : 'см'}`;
                      return (
                        <button
                          key={lenKey}
                          type="button"
                          onClick={() =>
                            setBraceletLength((prev) => (prev === lenKey ? 'ALL' : lenKey))
                          }
                          className={`inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-full text-xs border transition-colors ${
                            active
                              ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
                              : count === 0
                                ? 'bg-[#FAF7F2]/60 dark:bg-[#14141A]/60 text-[#8A8590] dark:text-[#6E6A75] border-[#EAE3D7] dark:border-[#22222C] hover:border-[#B99242]/50'
                                : 'bg-[#FAF7F2] dark:bg-[#16161D] text-[#2B2830] dark:text-[#DDD8D0] border-[#E2DACB] dark:border-[#2A2935] hover:border-[#B99242] dark:hover:border-[#E5C57B]/60'
                          }`}
                        >
                          <span>{label}</span>
                          <span className="text-[10.5px] opacity-75 tabular-nums">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {!isBraceletsSelected && filterGroups.length === 0 ? (
              <p className="text-xs text-[#6B6572] dark:text-[#9C97A2]">
                {selectedGroup
                  ? t(lang, 'noFiltersForGroup')
                  : t(lang, 'selectCategoryForFilters')}
              </p>
            ) : filterGroups.length > 0 ? (
              <div className="space-y-4">
                {filterGroups.map((group) => {
                const selectedOpts = facetSelection[group.id] ?? [];
                return (
                  <div key={group.id} className="space-y-2">
                    <p className="text-xs font-medium text-[#5D5863] dark:text-[#A9A5AE]">
                      {getFilterGroupLabel(group.id, group.label, lang)}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {group.options.map((opt) => {
                        const isSelected = selectedOpts.includes(opt);
                        const count = facetCounts[group.id]?.[opt] ?? 0;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => toggleFacetOption(group.id, opt)}
                            className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-full text-xs transition-colors border ${
                              isSelected
                                ? 'bg-[#E5C57B] text-[#14120E] border-[#E5C57B] font-semibold'
                                : count === 0
                                  ? 'bg-[#F5F1E9] dark:bg-[#121217] text-[#948E9B] dark:text-[#7D7984] border-[#E8E1D5] dark:border-[#22222A]'
                                  : 'bg-[#FAF7F2] dark:bg-[#191820] text-[#2B2830] dark:text-[#ECE8E1] border-[#DDD4C4] dark:border-[#2D2C36] hover:border-[#B99242] dark:hover:border-[#E5C57B]/60'
                            }`}
                          >
                            <span>{getFilterOptionLabel(group.id, opt, lang)}</span>
                            <span
                              className={`tabular-nums text-[11px] ${
                                isSelected
                                  ? 'text-[#14120E]/80'
                                  : 'text-[#78737E] dark:text-[#8E8A94]'
                              }`}
                            >
                              {count}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Horizontal Sort Pills (Matching Android App) */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-1 px-1">
        {sortOptions.map((opt) => {
          const active = sortMode === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSortMode(opt.id)}
              className={`min-h-[36px] px-4 rounded-full text-xs transition-colors whitespace-nowrap shrink-0 border ${
                active
                  ? 'bg-[#F7E6E0] dark:bg-[#3C2822] text-[#8F3F32] dark:text-[#F5D6C9] border-[#D9A192] dark:border-[#9A6858] font-medium'
                  : 'bg-[#FFFFFF] dark:bg-[#0E0E12] text-[#5D5863] dark:text-[#A9A5AE] border-[#E2DACB] dark:border-[#24242D] hover:text-[#18161B] dark:hover:text-[#F5F2EC]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Catalog Section Header + Quick Test-Pack Pill */}
      <div className="flex items-center justify-between gap-3 pt-1">
        <div>
          <h2 className="font-sans text-base sm:text-lg font-semibold text-[#18161B] dark:text-[#F5F2EC] tabular-nums">
            {selectedGroup
              ? getStorefrontGroupTitle(selectedGroup, lang)
              : t(lang, 'catalogTitle')}{' '}
            ({filteredAndSorted.length})
          </h2>
          <p className="text-[11px] text-[#6B6572] dark:text-[#8E8A94] mt-0.5">
            {t(lang, 'pricesInUah')}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenArStudio(undefined, true)}
          className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full bg-[#FFFFFF] dark:bg-[#101015] border border-[#DFD7C8] dark:border-[#2C2A35] text-xs font-medium text-[#2B2830] dark:text-[#ECE8E1] hover:border-[#B99242] dark:hover:border-[#E5C57B] transition-colors whitespace-nowrap shrink-0"
        >
          <Box className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#E5C57B]" />
          <span>{t(lang, 'arTestPack')}</span>
        </button>
      </div>

      {/* Product Grid (2 columns mobile, 3 tablet, 4 desktop) */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-[22px] bg-[#FFFFFF] dark:bg-[#121216] border border-[#E6DFD3] dark:border-[#22222A] p-2.5 animate-pulse space-y-2.5"
            >
              <div className="aspect-square rounded-[16px] bg-[#EFEAE0] dark:bg-[#1B1B22]" />
              <div className="h-3 w-2/3 rounded bg-[#EFEAE0] dark:bg-[#1B1B22]" />
              <div className="h-4 w-1/2 rounded bg-[#EFEAE0] dark:bg-[#1B1B22]" />
            </div>
          ))}
        </div>
      ) : filteredAndSorted.length === 0 ? (
        <div className="rounded-[22px] bg-[#FFFFFF] dark:bg-[#101015] border border-[#E5DDD0] dark:border-[#24242D] p-10 text-center">
          <p className="font-serif text-xl text-[#18161B] dark:text-[#F5F2EC]">
            {t(lang, 'catalogEmpty')}
          </p>
          {(activeFilterCount > 0 ||
            searchQuery ||
            selectedGroupId !== 'ALL') && (
            <button
              type="button"
              onClick={() => {
                setFacetSelection({});
                setSearchQuery('');
                handleGroupChange('ALL');
              }}
              className="mt-4 min-h-[40px] px-5 rounded-full bg-[#E5C57B] text-[#14120E] text-xs font-semibold"
            >
              {t(lang, 'resetFilters')}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
          {filteredAndSorted.map((product) => {
            const isFav = favoriteIds.includes(product.id);
            const hasValidAr = arValidity[product.id] === 'valid';
            const productTitle = formatProductName(product, lang);
            const metalLabel = formatProductCoating(product, lang, true);
            const stoneLabel = formatProductStone(product, lang, false);
            const dimsLabel = formatProductDimensions(product, lang, true);
            const specLine = [
              dimsLabel,
              product.weightGrams > 0
                ? `${product.weightGrams} ${t(lang, 'gramUnit')}`
                : '',
            ]
              .filter(Boolean)
              .join(' • ');

            return (
              <article
                key={product.id}
                className="group rounded-[22px] bg-[#FFFFFF] dark:bg-[#121216] border border-[#E6DFD3] dark:border-[#22222A] p-2.5 flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:border-[#C5A052] dark:hover:border-[#D8B979]/50"
              >
                {/* Inner Square Product Photo Box */}
                <div className="relative aspect-square rounded-[16px] bg-[#F3EFE7] dark:bg-[#070709] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="block w-full h-full text-left"
                    aria-label={productTitle}
                  >
                    <CatalogImage
                      src={product.galleryImages?.[0] || product.photoUrl}
                      alt={productTitle}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                  </button>

                  {/* Top-left Out-of-stock OR HIT / NEW tag */}
                  {!product.inStock ? (
                    <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#3E231D]/92 border border-[#D99E89]/60 text-[#FBE0D6] text-[10px] font-semibold tracking-wide pointer-events-none">
                      {t(lang, 'outOfStock')}
                    </span>
                  ) : (
                    (product.bestseller || product.newArrival) && (
                      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#2A2314]/90 text-[#E5C57B] text-[10px] font-bold tracking-wide pointer-events-none">
                        {product.bestseller
                          ? t(lang, 'bestseller')
                          : t(lang, 'newArrival')}
                      </span>
                    )
                  )}

                  {/* Top-right Minimal Heart */}
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(product.id)}
                    aria-label={
                      isFav ? t(lang, 'removeFavorite') : t(lang, 'toggleFavorite')
                    }
                    className={`absolute top-1.5 right-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full transition-colors ${
                      isFav
                        ? 'bg-white/75 dark:bg-transparent text-[#D15B47] dark:text-[#E59D8A]'
                        : 'bg-black/25 dark:bg-transparent text-white/90 hover:text-white dark:text-[#D6D2CC]/85 dark:hover:text-[#F5F2EC]'
                    }`}
                  >
                    <Heart
                      className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`}
                    />
                  </button>
                </div>

                {/* Clean Metadata, Price + AR, and Stock Block */}
                <div className="pt-2.5 px-1 flex-1 flex flex-col justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product)}
                    className="block w-full text-left"
                  >
                    <p className="text-[11px] text-[#8F6A20] dark:text-[#C6A86B] truncate">
                      {metalLabel}
                      {stoneLabel ? ` • ${stoneLabel}` : ''}
                    </p>

                    <h3 className="text-[13px] font-medium text-[#18161B] dark:text-[#F5F2EC] font-sans line-clamp-2 leading-snug mt-0.5 group-hover:text-[#8F6A20] dark:group-hover:text-[#E5C57B] transition-colors">
                      {productTitle}
                    </h3>

                    {(specLine || product.ourSku) && (
                      <p className="text-[10.5px] text-[#6B6572] dark:text-[#9A95A2] truncate mt-1 tabular-nums">
                        {product.ourSku ? (
                          <span className="font-mono text-[#524D58] dark:text-[#B7B2BE]">
                            {product.ourSku}
                          </span>
                        ) : null}
                        {product.ourSku && specLine ? ' • ' : ''}
                        {specLine}
                      </p>
                    )}
                  </button>

                  <div className="pt-1 space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenProduct(product)}
                        className="flex items-baseline gap-1.5 flex-wrap text-left min-w-0"
                      >
                        <span className="text-[15px] font-semibold text-[#18161B] dark:text-[#F5F2EC] tabular-nums whitespace-nowrap">
                          {formatUah(product.priceUah)}
                        </span>
                        {product.oldPriceUah &&
                          product.oldPriceUah > product.priceUah && (
                            <span className="text-[11px] text-[#8B8592] dark:text-[#7D7984] line-through tabular-nums whitespace-nowrap">
                              {formatUah(product.oldPriceUah)}
                            </span>
                          )}
                      </button>

                      {hasValidAr && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenArStudio(product, false);
                          }}
                          aria-label={t(lang, 'tryInAr')}
                          title={t(lang, 'tryInAr')}
                          className="inline-flex items-center justify-center gap-1 h-[28px] px-2.5 rounded-full bg-[#F6ECD5] dark:bg-[#241E12] border border-[#D8B979] dark:border-[#E5C57B]/55 text-[#7A5915] dark:text-[#F8E3BA] text-[10.5px] font-semibold hover:bg-[#E5C57B] hover:text-[#14120E] active:scale-[0.97] transition-all shrink-0 whitespace-nowrap"
                        >
                          <Box className="w-3 h-3 shrink-0" />
                          <span>AR</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenProduct(product)}
                      className="w-full flex items-center justify-between gap-1.5 text-left"
                    >
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums ${
                          product.inStock
                            ? 'bg-green-100 text-green-800 dark:bg-green-600/90 dark:text-white'
                            : 'bg-rose-100 text-rose-800 dark:bg-[#3E231D]/90 dark:text-[#FBE0D6]'
                        }`}
                      >
                        {product.inStock
                          ? `${t(lang, 'stockPrefix')} ${product.stockCount} ${t(lang, 'pcsUnit')}`
                          : t(lang, 'outOfStock')}
                      </span>
                      {product.variants && product.variants.length > 1 && (
                        <span className="text-[10px] text-[#6B6572] dark:text-[#A9A5AE] tabular-nums shrink-0">
                          {product.variants.length} {t(lang, 'sizesShortUnit')}
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
