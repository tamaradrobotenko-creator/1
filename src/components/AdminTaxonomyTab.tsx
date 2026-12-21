import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Edit3,
  Eye,
  EyeOff,
  FolderTree,
  Gem,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { ProductSubgroupItem } from '../lib/productSubgroups';
import { TAXONOMY_SQL_SCRIPT } from '../lib/taxonomySqlScript';
import {
  CatalogCategoryRecord,
  NO_STONE_COLOR_SLUG,
  StoneColorRecord,
  TaxonomyErrorType,
  deleteCatalogCategory,
  deleteProductSubgroupAdmin,
  deleteStoneColor,
  fetchAdminCatalogTaxonomy,
  getCategoryLabel,
  getStoneColorLabel,
  saveCatalogCategory,
  saveProductSubgroupAdmin,
  saveStoneColor,
  slugifyTaxonomyValue,
} from '../services/catalogTaxonomy';
import { AppLanguage, ProductCategory } from '../types/jewelry';

interface AdminTaxonomyTabProps {
  lang: AppLanguage;
}

type SubTab = 'CATEGORIES' | 'SUBGROUPS' | 'STONE_COLORS';

const AR_CATEGORY_OPTIONS: Array<{ value: ProductCategory | ''; labelUa: string; labelRu: string }> = [
  { value: '', labelUa: 'Без AR-прив’язки (звичайна категорія)', labelRu: 'Без AR-привязки (обычная категория)' },
  { value: 'EARRINGS', labelUa: 'AR: Сережки (EARRINGS)', labelRu: 'AR: Серьги (EARRINGS)' },
  { value: 'RINGS', labelUa: 'AR: Каблучки (RINGS)', labelRu: 'AR: Кольца (RINGS)' },
  { value: 'BRACELETS', labelUa: 'AR: Браслети (BRACELETS)', labelRu: 'AR: Браслеты (BRACELETS)' },
  { value: 'CHAINS', labelUa: 'AR: Ланцюжки (CHAINS)', labelRu: 'AR: Цепочки (CHAINS)' },
  { value: 'PENDANTS', labelUa: 'AR: Кулони / підвіски (PENDANTS)', labelRu: 'AR: Кулоны / подвески (PENDANTS)' },
];

export const AdminTaxonomyTab: React.FC<AdminTaxonomyTabProps> = ({ lang }) => {
  const isUa = lang === 'UA';
  const [subTab, setSubTab] = useState<SubTab>('CATEGORIES');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [missingTables, setMissingTables] = useState(false);
  const [taxonomyErrorType, setTaxonomyErrorType] = useState<TaxonomyErrorType | null>(null);
  const [taxonomyErrorMsg, setTaxonomyErrorMsg] = useState<string | null>(null);
  const [showSql, setShowSql] = useState(false);
  const [sqlCopied, setSqlCopied] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const [categories, setCategories] = useState<CatalogCategoryRecord[]>([]);
  const [subgroups, setSubgroups] = useState<ProductSubgroupItem[]>([]);
  const [stoneColors, setStoneColors] = useState<StoneColorRecord[]>([]);

  // Category form state
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catNameUa, setCatNameUa] = useState('');
  const [catNameRu, setCatNameRu] = useState('');
  const [catSlug, setCatSlug] = useState('');
  const [catAr, setCatAr] = useState<ProductCategory | ''>('');
  const [catVisible, setCatVisible] = useState(true);
  const [catSortOrder, setCatSortOrder] = useState('110');
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);

  // Subgroup form state
  const [filterSubCategory, setFilterSubCategory] = useState<string>('ALL');
  const [editingSubId, setEditingSubId] = useState<string | null>(null);
  const [subCategory, setSubCategory] = useState('earrings');
  const [subNameUa, setSubNameUa] = useState('');
  const [subNameRu, setSubNameRu] = useState('');
  const [confirmDeleteSubKey, setConfirmDeleteSubKey] = useState<string | null>(null);

  // Stone color form state
  const [editingColorId, setEditingColorId] = useState<string | null>(null);
  const [colorNameUa, setColorNameUa] = useState('');
  const [colorNameRu, setColorNameRu] = useState('');
  const [colorHex, setColorHex] = useState('#1F9D63');
  const [colorUseHex, setColorUseHex] = useState(true);
  const [colorSortOrder, setColorSortOrder] = useState('130');
  const [confirmDeleteColorId, setConfirmDeleteColorId] = useState<string | null>(null);

  const showToast = (kind: 'success' | 'error', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  };

  const loadTaxonomy = useCallback(async () => {
    setLoading(true);
    try {
      const { snapshot } = await fetchAdminCatalogTaxonomy();
      setCategories(snapshot.categories);
      setSubgroups(snapshot.subgroups);
      setStoneColors(snapshot.stoneColors);
      setMissingTables(Boolean(snapshot.missingTables) && snapshot.errorType !== 'permission' && snapshot.errorType !== 'network');
      setTaxonomyErrorType(snapshot.errorType ?? null);
      setTaxonomyErrorMsg(snapshot.errorMessage ?? null);
      if (snapshot.categories.length > 0 && !snapshot.categories.some((c) => c.slug === subCategory)) {
        setSubCategory(snapshot.categories[0].slug);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load taxonomy');
    } finally {
      setLoading(false);
    }
  }, [subCategory]);

  useEffect(() => {
    void loadTaxonomy();
  }, [loadTaxonomy]);

  // --- Category handlers ---
  const resetCategoryForm = () => {
    setEditingCatId(null);
    setCatNameUa('');
    setCatNameRu('');
    setCatSlug('');
    setCatAr('');
    setCatVisible(true);
    setCatSortOrder(String((categories.length + 1) * 10));
  };

  const startEditCategory = (cat: CatalogCategoryRecord) => {
    setEditingCatId(cat.id);
    setCatNameUa(cat.name_ua);
    setCatNameRu(cat.name_ru);
    setCatSlug(cat.slug);
    setCatAr(cat.ar_category ?? '');
    setCatVisible(cat.visible);
    setCatSortOrder(String(cat.sort_order));
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catNameUa.trim() && !catNameRu.trim()) {
      showToast('error', isUa ? 'Вкажіть назву категорії' : 'Укажите название категории');
      return;
    }
    setSaving(true);
    try {
      const { savedToDb } = await saveCatalogCategory({
        id: editingCatId ?? undefined,
        slug: catSlug.trim() || slugifyTaxonomyValue(catNameUa || catNameRu),
        name_ua: catNameUa.trim() || catNameRu.trim(),
        name_ru: catNameRu.trim() || catNameUa.trim(),
        ar_category: catAr || null,
        visible: catVisible,
        sort_order: Number(catSortOrder) || 0,
      });
      await loadTaxonomy();
      resetCategoryForm();
      showToast(
        'success',
        savedToDb
          ? isUa
            ? 'Категорію збережено в базі та оновлено на вітрині'
            : 'Категория сохранена в базе и обновлена на витрине'
          : isUa
            ? 'Категорію збережено локально (виконайте SQL-міграцію для синхронізації між пристроями)'
            : 'Категория сохранена локально (выполните SQL-миграцию для синхронизации между устройствами)'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCategoryVisible = async (cat: CatalogCategoryRecord) => {
    setSaving(true);
    try {
      await saveCatalogCategory({
        id: cat.id,
        slug: cat.slug,
        name_ua: cat.name_ua,
        name_ru: cat.name_ru,
        ar_category: cat.ar_category,
        visible: !cat.visible,
        sort_order: cat.sort_order,
      });
      await loadTaxonomy();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCategory = async (cat: CatalogCategoryRecord) => {
    setSaving(true);
    try {
      await deleteCatalogCategory(cat);
      setConfirmDeleteCatId(null);
      if (editingCatId === cat.id) resetCategoryForm();
      await loadTaxonomy();
      showToast('success', isUa ? 'Категорію видалено' : 'Категория удалена');
    } finally {
      setSaving(false);
    }
  };

  // --- Subgroup handlers ---
  const resetSubgroupForm = () => {
    setEditingSubId(null);
    setSubNameUa('');
    setSubNameRu('');
  };

  const startEditSubgroup = (sub: ProductSubgroupItem) => {
    setEditingSubId(sub.id);
    setSubCategory(sub.category);
    setSubNameUa(sub.nameUa);
    setSubNameRu(sub.nameRu);
  };

  const handleSaveSubgroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subNameUa.trim() && !subNameRu.trim()) {
      showToast('error', isUa ? 'Вкажіть назву підгрупи' : 'Укажите название подгруппы');
      return;
    }
    setSaving(true);
    try {
      await saveProductSubgroupAdmin({
        id: editingSubId ?? undefined,
        category: subCategory,
        name_ua: subNameUa.trim() || subNameRu.trim(),
        name_ru: subNameRu.trim() || subNameUa.trim(),
      });
      await loadTaxonomy();
      resetSubgroupForm();
      showToast('success', isUa ? 'Підгрупу збережено' : 'Подгруппа сохранена');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSubgroup = async (sub: ProductSubgroupItem) => {
    setSaving(true);
    try {
      await deleteProductSubgroupAdmin(sub);
      setConfirmDeleteSubKey(null);
      if (editingSubId === sub.id) resetSubgroupForm();
      await loadTaxonomy();
      showToast('success', isUa ? 'Підгрупу видалено' : 'Подгруппа удалена');
    } finally {
      setSaving(false);
    }
  };

  const filteredSubgroups = useMemo(() => {
    if (filterSubCategory === 'ALL') return subgroups;
    return subgroups.filter((s) => s.category.toLowerCase() === filterSubCategory.toLowerCase());
  }, [subgroups, filterSubCategory]);

  // --- Stone Color handlers ---
  const resetColorForm = () => {
    setEditingColorId(null);
    setColorNameUa('');
    setColorNameRu('');
    setColorHex('#1F9D63');
    setColorUseHex(true);
    setColorSortOrder(String((stoneColors.length + 1) * 10));
  };

  const startEditColor = (color: StoneColorRecord) => {
    setEditingColorId(color.id);
    setColorNameUa(color.name_ua);
    setColorNameRu(color.name_ru);
    setColorHex(color.hex_color || '#E5C158');
    setColorUseHex(Boolean(color.hex_color) && !color.is_no_stone);
    setColorSortOrder(String(color.sort_order));
  };

  const handleSaveColor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!colorNameUa.trim() && !colorNameRu.trim()) {
      showToast('error', isUa ? 'Вкажіть назву кольору' : 'Укажите название цвета');
      return;
    }
    const existing = editingColorId
      ? stoneColors.find((c) => c.id === editingColorId)
      : undefined;
    setSaving(true);
    try {
      await saveStoneColor({
        id: editingColorId ?? undefined,
        slug: existing?.slug,
        name_ua: colorNameUa.trim() || colorNameRu.trim(),
        name_ru: colorNameRu.trim() || colorNameUa.trim(),
        hex_color: existing?.is_no_stone || !colorUseHex ? null : colorHex,
        is_no_stone: existing?.is_no_stone ?? false,
        sort_order: Number(colorSortOrder) || 50,
      });
      await loadTaxonomy();
      resetColorForm();
      showToast('success', isUa ? 'Колір каменя збережено' : 'Цвет камня сохранён');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteColor = async (color: StoneColorRecord) => {
    setSaving(true);
    try {
      await deleteStoneColor(color);
      setConfirmDeleteColorId(null);
      if (editingColorId === color.id) resetColorForm();
      await loadTaxonomy();
      showToast('success', isUa ? 'Колір каменя видалено' : 'Цвет камня удалён');
    } finally {
      setSaving(false);
    }
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(TAXONOMY_SQL_SCRIPT);
      setSqlCopied(true);
      window.setTimeout(() => setSqlCopied(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const categoryNameBySlug = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      map.set(c.slug.toLowerCase(), getCategoryLabel(c, lang));
    }
    return map;
  }, [categories, lang]);

  return (
    <div className="space-y-4">
      {/* Header & Sub-tabs */}
      <div className="rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#F5F2EC]">
              {isUa
                ? 'Категорії, підгрупи та кольори каменів'
                : 'Категории, подгруппы и цвета камней'}
            </h2>
            <p className="text-xs text-neutral-400 mt-0.5">
              {isUa
                ? 'Зміни автоматично оновлюють списки у формі товару, навігацію вітрини та фільтри каталогу.'
                : 'Изменения автоматически обновляют списки в форме товара, навигацию витрины и фильтры каталога.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSql((v) => !v)}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#1F1F27] border border-[#2F2E39] text-xs text-neutral-300 hover:border-[#E5C158]/60"
            >
              <Database className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>SQL</span>
            </button>
            <button
              type="button"
              onClick={() => void loadTaxonomy()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#1F1F27] border border-[#2F2E39] text-xs text-neutral-200 hover:border-[#E5C158]/60"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#E5C158] ${loading ? 'animate-spin' : ''}`} />
              <span>{isUa ? 'Оновити' : 'Обновить'}</span>
            </button>
          </div>
        </div>

        {taxonomyErrorType === 'permission' && (
          <div className="rounded-xl bg-amber-950/50 border border-amber-500/40 p-3 flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs text-amber-100">
              {isUa
                ? 'Недостатньо прав або завершилась сесія адміністратора для доступу до серверної таксономії. Увійдіть повторно та повторіть спробу.'
                : 'Недостаточно прав или истекла сессия администратора для доступа к серверной таксономии. Войдите повторно и повторите попытку.'}
              {taxonomyErrorMsg ? ` (${taxonomyErrorMsg})` : ''}
            </p>
            <button
              type="button"
              onClick={() => void loadTaxonomy()}
              className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-100 text-xs font-semibold hover:bg-amber-500/30"
            >
              {isUa ? 'Повторити' : 'Повторить'}
            </button>
          </div>
        )}

        {taxonomyErrorType === 'network' && (
          <div className="rounded-xl bg-rose-950/50 border border-rose-500/40 p-3 flex items-center justify-between gap-2 flex-wrap">
            <p className="text-xs text-rose-100">
              {isUa
                ? 'Тимчасова помилка мережі або сервера під час завантаження таксономії. Показано локально збережені дані.'
                : 'Временная ошибка сети или сервера при загрузке таксономии. Показаны локально сохранённые данные.'}
              {taxonomyErrorMsg ? ` (${taxonomyErrorMsg})` : ''}
            </p>
            <button
              type="button"
              onClick={() => void loadTaxonomy()}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-rose-100 text-xs font-semibold hover:bg-rose-500/30"
            >
              {isUa ? 'Повторити' : 'Повторить'}
            </button>
          </div>
        )}

        {(missingTables || showSql) && (
          <div className="rounded-xl bg-[#111116] border border-[#E5C158]/35 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <p className="text-xs text-[#F5DFB0]">
                {missingTables
                  ? isUa
                    ? 'Таблиці catalog_categories / stone_colors ще не створені в Supabase — зміни зберігаються локально. Запустіть SQL-міграцію для хмарної синхронізації:'
                    : 'Таблицы catalog_categories / stone_colors ещё не созданы в Supabase — изменения сохраняются локально. Выполните SQL-миграцию для облачной синхронизации:'
                  : isUa
                    ? 'SQL-міграція для Supabase (catalog_categories, product_subgroups, stone_colors, products.stone_colors):'
                    : 'SQL-миграция для Supabase (catalog_categories, product_subgroups, stone_colors, products.stone_colors):'}
              </p>
              <button
                type="button"
                onClick={() => void handleCopySql()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E5C158] text-[#14120E] text-xs font-semibold hover:bg-[#EED072]"
              >
                {sqlCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>
                  {sqlCopied
                    ? isUa
                      ? 'Скопійовано'
                      : 'Скопировано'
                    : isUa
                      ? 'Копіювати SQL'
                      : 'Копировать SQL'}
                </span>
              </button>
            </div>
            {showSql && (
              <pre className="text-[11px] font-mono text-neutral-300 bg-[#0A0A0E] border border-[#25242E] rounded-lg p-2.5 overflow-x-auto max-h-48">
                {TAXONOMY_SQL_SCRIPT}
              </pre>
            )}
          </div>
        )}

        {notice && (
          <div
            className={`px-3.5 py-2.5 rounded-xl text-xs font-medium border ${
              notice.kind === 'success'
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
            }`}
          >
            {notice.text}
          </div>
        )}

        {/* Section switcher */}
        <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[#101015] border border-[#262530]">
          <button
            type="button"
            onClick={() => setSubTab('CATEGORIES')}
            className={`min-h-[38px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
              subTab === 'CATEGORIES'
                ? 'bg-[#E5C158] text-[#14120E]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <FolderTree className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isUa ? 'Категорії' : 'Категории'} ({categories.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('SUBGROUPS')}
            className={`min-h-[38px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
              subTab === 'SUBGROUPS'
                ? 'bg-[#E5C158] text-[#14120E]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isUa ? 'Підгрупи' : 'Подгруппы'} ({subgroups.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('STONE_COLORS')}
            className={`min-h-[38px] px-3 rounded-lg inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
              subTab === 'STONE_COLORS'
                ? 'bg-[#E5C158] text-[#14120E]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Gem className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isUa ? 'Кольори каменів' : 'Цвета камней'} ({stoneColors.length})
            </span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-neutral-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#E5C158]" />
          <span>{isUa ? 'Завантаження...' : 'Загрузка...'}</span>
        </div>
      ) : subTab === 'CATEGORIES' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Form */}
          <form
            onSubmit={handleSaveCategory}
            className="lg:col-span-5 rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#F5F2EC]">
                {editingCatId
                  ? isUa
                    ? 'Редагувати категорію'
                    : 'Редактировать категорию'
                  : isUa
                    ? 'Нова категорія'
                    : 'Новая категория'}
              </h3>
              {editingCatId && (
                <button
                  type="button"
                  onClick={resetCategoryForm}
                  className="text-xs text-neutral-400 hover:text-white inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{isUa ? 'Скасувати' : 'Отмена'}</span>
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  {isUa ? 'Назва (UA) *' : 'Название (UA) *'}
                </label>
                <input
                  type="text"
                  value={catNameUa}
                  onChange={(e) => {
                    setCatNameUa(e.target.value);
                    if (!editingCatId && !catSlug) {
                      setCatSlug(slugifyTaxonomyValue(e.target.value));
                    }
                  }}
                  placeholder={isUa ? 'Напр.: Кольє' : 'Напр.: Кольє'}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                />
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  {isUa ? 'Назва (RU) *' : 'Название (RU) *'}
                </label>
                <input
                  type="text"
                  value={catNameRu}
                  onChange={(e) => setCatNameRu(e.target.value)}
                  placeholder={isUa ? 'Напр.: Колье' : 'Напр.: Колье'}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">
                    Slug (код)
                  </label>
                  <input
                    type="text"
                    value={catSlug}
                    onChange={(e) => setCatSlug(e.target.value)}
                    placeholder="necklace"
                    className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs font-mono text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">
                    {isUa ? 'Порядок' : 'Порядок'}
                  </label>
                  <input
                    type="number"
                    value={catSortOrder}
                    onChange={(e) => setCatSortOrder(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  {isUa ? 'AR-режим (опційно)' : 'AR-режим (опционально)'}
                </label>
                <select
                  value={catAr}
                  onChange={(e) => setCatAr(e.target.value as ProductCategory | '')}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                >
                  {AR_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value || 'none'} value={opt.value}>
                      {isUa ? opt.labelUa : opt.labelRu}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={catVisible}
                  onChange={(e) => setCatVisible(e.target.checked)}
                  className="w-4 h-4 accent-[#E5C158] rounded"
                />
                <span className="text-xs text-neutral-200">
                  {isUa ? 'Показувати вкладку на вітрині' : 'Показывать вкладку на витрине'}
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[42px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : editingCatId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>
                {editingCatId
                  ? isUa
                    ? 'Зберегти зміни'
                    : 'Сохранить изменения'
                  : isUa
                    ? 'Додати категорію'
                    : 'Добавить категорию'}
              </span>
            </button>
          </form>

          {/* List */}
          <div className="lg:col-span-7 rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-2.5">
            <h3 className="text-sm font-semibold text-[#F5F2EC]">
              {isUa ? 'Усі категорії' : 'Все категории'}
            </h3>
            <div className="space-y-2">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#101015] border border-[#262530]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-[#F5F2EC]">
                        {cat.name_ua} / {cat.name_ru}
                      </span>
                      <span className="text-[11px] font-mono text-neutral-400 px-1.5 py-0.5 rounded bg-[#1A1A22]">
                        {cat.slug}
                      </span>
                      {cat.ar_category && (
                        <span className="text-[10px] font-medium text-[#E5C158] px-1.5 py-0.5 rounded bg-[#2B2212]">
                          AR: {cat.ar_category}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-neutral-500 mt-0.5">
                      {isUa ? 'Порядок' : 'Порядок'}: {cat.sort_order} ·{' '}
                      {cat.visible
                        ? isUa
                          ? 'Видима на вітрині'
                          : 'Видима на витрине'
                        : isUa
                          ? 'Прихована на вітрині'
                          : 'Скрыта на витрине'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleToggleCategoryVisible(cat)}
                      title={isUa ? 'Видимість на вітрині' : 'Видимость на витрине'}
                      className={`p-2 rounded-lg border text-xs transition-colors ${
                        cat.visible
                          ? 'bg-emerald-950/40 border-emerald-500/35 text-emerald-300'
                          : 'bg-[#191920] border-[#2B2A34] text-neutral-400'
                      }`}
                    >
                      {cat.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => startEditCategory(cat)}
                      className="p-2 rounded-lg bg-[#191920] border border-[#2B2A34] text-neutral-200 hover:border-[#E5C158]/60"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {confirmDeleteCatId === cat.id ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDeleteCategory(cat)}
                          className="px-2 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold"
                        >
                          {isUa ? 'Так' : 'Да'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCatId(null)}
                          className="px-2 py-1.5 rounded-lg bg-[#24242E] text-neutral-300 text-[11px]"
                        >
                          {isUa ? 'Ні' : 'Нет'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCatId(cat.id)}
                        className="p-2 rounded-lg bg-[#191920] border border-[#2B2A34] text-rose-400 hover:border-rose-500/50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : subTab === 'SUBGROUPS' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Subgroup Form */}
          <form
            onSubmit={handleSaveSubgroup}
            className="lg:col-span-5 rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#F5F2EC]">
                {editingSubId
                  ? isUa
                    ? 'Редагувати підгрупу'
                    : 'Редактировать подгруппу'
                  : isUa
                    ? 'Нова підгрупа / колекція'
                    : 'Новая подгруппа / коллекция'}
              </h3>
              {editingSubId && (
                <button
                  type="button"
                  onClick={resetSubgroupForm}
                  className="text-xs text-neutral-400 hover:text-white inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{isUa ? 'Скасувати' : 'Отмена'}</span>
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  {isUa ? 'Категорія' : 'Категория'}
                </label>
                <select
                  value={subCategory}
                  onChange={(e) => setSubCategory(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                >
                  {categories.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {getCategoryLabel(c, lang)} ({c.slug})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  {isUa ? 'Назва підгрупи (UA) *' : 'Название подгруппы (UA) *'}
                </label>
                <input
                  type="text"
                  value={subNameUa}
                  onChange={(e) => setSubNameUa(e.target.value)}
                  placeholder={isUa ? 'Напр.: Тенісні браслети' : 'Напр.: Тенісні браслети'}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  {isUa ? 'Назва підгрупи (RU) *' : 'Название подгруппы (RU) *'}
                </label>
                <input
                  type="text"
                  value={subNameRu}
                  onChange={(e) => setSubNameRu(e.target.value)}
                  placeholder={isUa ? 'Напр.: Теннисные браслеты' : 'Напр.: Теннисные браслеты'}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[42px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : editingSubId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>
                {editingSubId
                  ? isUa
                    ? 'Зберегти підгрупу'
                    : 'Сохранить подгруппу'
                  : isUa
                    ? 'Додати підгрупу'
                    : 'Добавить подгруппу'}
              </span>
            </button>
          </form>

          {/* Subgroup List */}
          <div className="lg:col-span-7 rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-[#F5F2EC]">
                {isUa ? 'Підгрупи / колекції' : 'Подгруппы / коллекции'}
              </h3>
              <select
                value={filterSubCategory}
                onChange={(e) => setFilterSubCategory(e.target.value)}
                className="min-h-[34px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC]"
              >
                <option value="ALL">
                  {isUa ? 'Усі категорії' : 'Все категории'}
                </option>
                {categories.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {getCategoryLabel(c, lang)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {filteredSubgroups.map((sub) => {
                const subKey = `${sub.category}::${sub.slug}`;
                return (
                  <div
                    key={subKey}
                    className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#101015] border border-[#262530]"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F5F2EC] truncate">
                        {sub.nameUa} / {sub.nameRu}
                      </p>
                      <p className="text-[11px] text-neutral-400">
                        {categoryNameBySlug.get(sub.category.toLowerCase()) ?? sub.category}{' '}
                        <span className="font-mono text-neutral-500">· {sub.slug}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditSubgroup(sub)}
                        className="p-2 rounded-lg bg-[#191920] border border-[#2B2A34] text-neutral-200 hover:border-[#E5C158]/60"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteSubKey === subKey ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDeleteSubgroup(sub)}
                            className="px-2 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold"
                          >
                            {isUa ? 'Так' : 'Да'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteSubKey(null)}
                            className="px-2 py-1.5 rounded-lg bg-[#24242E] text-neutral-300 text-[11px]"
                          >
                            {isUa ? 'Ні' : 'Нет'}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSubKey(subKey)}
                          className="p-2 rounded-lg bg-[#191920] border border-[#2B2A34] text-rose-400 hover:border-rose-500/50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Stone Color Form */}
          <form
            onSubmit={handleSaveColor}
            className="lg:col-span-5 rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#F5F2EC]">
                {editingColorId
                  ? isUa
                    ? 'Редагувати колір каменя'
                    : 'Редактировать цвет камня'
                  : isUa
                    ? 'Новий колір каменя'
                    : 'Новый цвет камня'}
              </h3>
              {editingColorId && (
                <button
                  type="button"
                  onClick={resetColorForm}
                  className="text-xs text-neutral-400 hover:text-white inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{isUa ? 'Скасувати' : 'Отмена'}</span>
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  {isUa ? 'Назва (UA) *' : 'Название (UA) *'}
                </label>
                <input
                  type="text"
                  value={colorNameUa}
                  onChange={(e) => setColorNameUa(e.target.value)}
                  placeholder={isUa ? 'Напр.: Смарагдовий' : 'Напр.: Смарагдовий'}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                />
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">
                  {isUa ? 'Назва (RU) *' : 'Название (RU) *'}
                </label>
                <input
                  type="text"
                  value={colorNameRu}
                  onChange={(e) => setColorNameRu(e.target.value)}
                  placeholder={isUa ? 'Напр.: Изумрудный' : 'Напр.: Изумрудный'}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 items-end">
                <div>
                  <label className="flex items-center gap-2 text-[11px] text-neutral-400 mb-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={colorUseHex}
                      onChange={(e) => setColorUseHex(e.target.checked)}
                      className="accent-[#E5C158]"
                    />
                    <span>{isUa ? 'Колір-мітка' : 'Цвет-метка'}</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      disabled={!colorUseHex}
                      value={colorHex}
                      onChange={(e) => setColorHex(e.target.value)}
                      className="w-10 h-10 rounded-lg bg-transparent border border-[#2E2D38] cursor-pointer disabled:opacity-40"
                    />
                    <input
                      type="text"
                      disabled={!colorUseHex}
                      value={colorHex}
                      onChange={(e) => setColorHex(e.target.value)}
                      className="w-full min-h-[40px] px-2.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs font-mono text-[#F5F2EC] disabled:opacity-40"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">
                    {isUa ? 'Порядок' : 'Порядок'}
                  </label>
                  <input
                    type="number"
                    value={colorSortOrder}
                    onChange={(e) => setColorSortOrder(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[42px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : editingColorId ? <Save className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
              <span>
                {editingColorId
                  ? isUa
                    ? 'Зберегти колір'
                    : 'Сохранить цвет'
                  : isUa
                    ? 'Додати колір каменя'
                    : 'Добавить цвет камня'}
              </span>
            </button>
          </form>

          {/* Stone Color List */}
          <div className="lg:col-span-7 rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-2.5">
            <h3 className="text-sm font-semibold text-[#F5F2EC]">
              {isUa ? 'Довідник кольорів каменів' : 'Справочник цветов камней'}
            </h3>
            <div className="space-y-2">
              {stoneColors.map((color) => {
                const isDefaultNoStone =
                  color.is_no_stone || color.slug === NO_STONE_COLOR_SLUG;
                return (
                  <div
                    key={color.id}
                    className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#101015] border border-[#262530]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {color.hex_color && !isDefaultNoStone ? (
                        <span
                          className="w-5 h-5 rounded-full border border-white/25 shrink-0"
                          style={{ backgroundColor: color.hex_color }}
                        />
                      ) : (
                        <span className="w-5 h-5 rounded-full border border-dashed border-neutral-500 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-[#F5F2EC]">
                            {getStoneColorLabel(color, lang)}
                          </span>
                          <span className="text-[11px] text-neutral-400">
                            ({color.name_ua} / {color.name_ru})
                          </span>
                          {isDefaultNoStone && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#2B2212] text-[#E5C158]">
                              {isUa ? 'Базовий' : 'Базовый'}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-mono text-neutral-500">
                          {color.slug} · #{color.sort_order}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditColor(color)}
                        className="p-2 rounded-lg bg-[#191920] border border-[#2B2A34] text-neutral-200 hover:border-[#E5C158]/60"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {!isDefaultNoStone &&
                        (confirmDeleteColorId === color.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void handleDeleteColor(color)}
                              className="px-2 py-1.5 rounded-lg bg-rose-600 text-white text-[11px] font-semibold"
                            >
                              {isUa ? 'Так' : 'Да'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteColorId(null)}
                              className="px-2 py-1.5 rounded-lg bg-[#24242E] text-neutral-300 text-[11px]"
                            >
                              {isUa ? 'Ні' : 'Нет'}
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteColorId(color.id)}
                            className="p-2 rounded-lg bg-[#191920] border border-[#2B2A34] text-rose-400 hover:border-rose-500/50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
