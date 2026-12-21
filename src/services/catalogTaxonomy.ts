import { buildStaffAuthHeaders } from '../lib/adminSession';
import {
  BUILTIN_SUBGROUPS_BY_CATEGORY,
  ProductSubgroupItem,
  fetchAllProductSubgroups,
  slugifySubgroup,
} from '../lib/productSubgroups';
import { supabase } from '../lib/supabase';
import { AppLanguage, CatalogProduct, ProductCategory, StorefrontGroup } from '../types/jewelry';

export const TAXONOMY_UPDATED_EVENT = 'lovelook:taxonomy-updated';
export const NO_STONE_COLOR_SLUG = 'no-stone';

export interface CatalogCategoryRecord {
  id: string;
  slug: string;
  name_ua: string;
  name_ru: string;
  ar_category: ProductCategory | null;
  visible: boolean;
  sort_order: number;
  created_at?: string;
}

export interface StoneColorRecord {
  id: string;
  slug: string;
  name_ua: string;
  name_ru: string;
  hex_color: string | null;
  is_no_stone: boolean;
  sort_order: number;
  created_at?: string;
}

export type TaxonomyErrorType = 'missing_tables' | 'permission' | 'network';

export interface CatalogTaxonomySnapshot {
  categories: CatalogCategoryRecord[];
  subgroups: ProductSubgroupItem[];
  stoneColors: StoneColorRecord[];
  missingTables?: boolean;
  errorType?: TaxonomyErrorType;
  errorMessage?: string;
}

export const DEFAULT_CATALOG_CATEGORIES: CatalogCategoryRecord[] = [
  { id: 'builtin-cat-earrings', slug: 'earrings', name_ua: 'Сережки', name_ru: 'Серьги', ar_category: 'EARRINGS', visible: true, sort_order: 10 },
  { id: 'builtin-cat-ring', slug: 'ring', name_ua: 'Каблучки', name_ru: 'Кольца', ar_category: 'RINGS', visible: true, sort_order: 20 },
  { id: 'builtin-cat-bracelet', slug: 'bracelet', name_ua: 'Браслети', name_ru: 'Браслеты', ar_category: 'BRACELETS', visible: true, sort_order: 30 },
  { id: 'builtin-cat-chain', slug: 'chain', name_ua: 'Ланцюжки', name_ru: 'Цепочки', ar_category: 'CHAINS', visible: true, sort_order: 40 },
  { id: 'builtin-cat-pendant', slug: 'pendant', name_ua: 'Кулони', name_ru: 'Кулоны', ar_category: 'PENDANTS', visible: true, sort_order: 50 },
  { id: 'builtin-cat-brooch', slug: 'brooch', name_ua: 'Брошки', name_ru: 'Броши', ar_category: 'PENDANTS', visible: true, sort_order: 60 },
  { id: 'builtin-cat-cross', slug: 'cross', name_ua: 'Хрестики', name_ru: 'Крестики', ar_category: 'PENDANTS', visible: false, sort_order: 70 },
  { id: 'builtin-cat-set', slug: 'set', name_ua: 'Комплекти', name_ru: 'Комплекты', ar_category: 'EARRINGS', visible: false, sort_order: 80 },
  { id: 'builtin-cat-cuff', slug: 'cuff', name_ua: 'Кафи', name_ru: 'Каффы', ar_category: 'EARRINGS', visible: false, sort_order: 90 },
  { id: 'builtin-cat-anklet', slug: 'anklet', name_ua: 'Браслети на ногу', name_ru: 'Браслеты на ногу', ar_category: 'BRACELETS', visible: false, sort_order: 100 },
];

export const DEFAULT_STONE_COLORS: StoneColorRecord[] = [
  { id: 'builtin-stone-no-stone', slug: NO_STONE_COLOR_SLUG, name_ua: 'Без каменя', name_ru: 'Без камня', hex_color: null, is_no_stone: true, sort_order: 0 },
  { id: 'builtin-stone-white-clear', slug: 'white-clear', name_ua: 'Білий / Прозорий', name_ru: 'Белый / Прозрачный', hex_color: '#F5F5F7', is_no_stone: false, sort_order: 10 },
  { id: 'builtin-stone-green', slug: 'green', name_ua: 'Зелений', name_ru: 'Зелёный', hex_color: '#1F9D63', is_no_stone: false, sort_order: 20 },
  { id: 'builtin-stone-red', slug: 'red', name_ua: 'Червоний', name_ru: 'Красный', hex_color: '#D63B47', is_no_stone: false, sort_order: 30 },
  { id: 'builtin-stone-blue', slug: 'blue', name_ua: 'Синій', name_ru: 'Синий', hex_color: '#2962D9', is_no_stone: false, sort_order: 40 },
  { id: 'builtin-stone-light-blue', slug: 'light-blue', name_ua: 'Блакитний', name_ru: 'Голубой', hex_color: '#4FB6E8', is_no_stone: false, sort_order: 50 },
  { id: 'builtin-stone-pink', slug: 'pink', name_ua: 'Рожевий', name_ru: 'Розовый', hex_color: '#EA7AA9', is_no_stone: false, sort_order: 60 },
  { id: 'builtin-stone-black', slug: 'black', name_ua: 'Чорний', name_ru: 'Чёрный', hex_color: '#1C1C21', is_no_stone: false, sort_order: 70 },
  { id: 'builtin-stone-yellow', slug: 'yellow', name_ua: 'Жовтий', name_ru: 'Жёлтый', hex_color: '#E8B838', is_no_stone: false, sort_order: 80 },
  { id: 'builtin-stone-purple', slug: 'purple', name_ua: 'Фіолетовий', name_ru: 'Фиолетовый', hex_color: '#8A56D6', is_no_stone: false, sort_order: 90 },
  { id: 'builtin-stone-champagne', slug: 'champagne', name_ua: 'Шампань', name_ru: 'Шампань', hex_color: '#DFC39D', is_no_stone: false, sort_order: 100 },
  { id: 'builtin-stone-pearl', slug: 'pearl', name_ua: 'Перлина', name_ru: 'Жемчуг', hex_color: '#F4EFE6', is_no_stone: false, sort_order: 110 },
  { id: 'builtin-stone-multicolor', slug: 'multicolor', name_ua: 'Мультиколір', name_ru: 'Мультиколор', hex_color: '#E07AD0', is_no_stone: false, sort_order: 120 },
];

const LS_CATEGORIES_KEY = 'lovelook_dynamic_categories_v1';
const LS_STONE_COLORS_KEY = 'lovelook_dynamic_stone_colors_v1';
const LS_SUBGROUPS_OVERRIDES_KEY = 'lovelook_dynamic_subgroups_v1';
const LS_PRODUCT_STONE_COLORS_KEY = 'lovelook_product_stone_colors_v1';

export function emitTaxonomyUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TAXONOMY_UPDATED_EVENT));
  }
}

export function slugifyTaxonomyValue(raw: string): string {
  return slugifySubgroup(raw);
}

function normalizeArCategory(raw: unknown): ProductCategory | null {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'EARRINGS' || s === 'RINGS' || s === 'BRACELETS' || s === 'CHAINS' || s === 'PENDANTS') {
    return s;
  }
  return null;
}

function readLocalJson<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeLocalJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

export function getLocalCategories(): CatalogCategoryRecord[] | null {
  const parsed = readLocalJson<CatalogCategoryRecord[]>(LS_CATEGORIES_KEY);
  return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
}

export function saveLocalCategories(list: CatalogCategoryRecord[]): void {
  writeLocalJson(LS_CATEGORIES_KEY, list);
}

export function getLocalStoneColors(): StoneColorRecord[] | null {
  const parsed = readLocalJson<StoneColorRecord[]>(LS_STONE_COLORS_KEY);
  return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
}

export function saveLocalStoneColors(list: StoneColorRecord[]): void {
  writeLocalJson(LS_STONE_COLORS_KEY, list);
}

export function getLocalSubgroupOverrides(): {
  upserts: ProductSubgroupItem[];
  deletedKeys: string[];
} {
  const parsed = readLocalJson<{ upserts?: ProductSubgroupItem[]; deletedKeys?: string[] }>(
    LS_SUBGROUPS_OVERRIDES_KEY
  );
  return {
    upserts: Array.isArray(parsed?.upserts) ? parsed.upserts : [],
    deletedKeys: Array.isArray(parsed?.deletedKeys) ? parsed.deletedKeys : [],
  };
}

export function saveLocalSubgroupOverrides(data: {
  upserts: ProductSubgroupItem[];
  deletedKeys: string[];
}): void {
  writeLocalJson(LS_SUBGROUPS_OVERRIDES_KEY, data);
}

export function getLocalProductStoneColors(productId: string): string[] | null {
  if (!productId) return null;
  const map = readLocalJson<Record<string, string[]>>(LS_PRODUCT_STONE_COLORS_KEY);
  const entry = map?.[productId];
  return Array.isArray(entry) && entry.length > 0 ? entry : null;
}

export function saveLocalProductStoneColors(productId: string, slugs: string[]): void {
  if (!productId) return;
  const map = readLocalJson<Record<string, string[]>>(LS_PRODUCT_STONE_COLORS_KEY) || {};
  const cleaned = Array.from(
    new Set(slugs.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean))
  );
  if (cleaned.length > 0) {
    map[productId] = cleaned;
  } else {
    delete map[productId];
  }
  writeLocalJson(LS_PRODUCT_STONE_COLORS_KEY, map);
}

function isMissingTableError(err: unknown): boolean {
  const obj = err as { code?: string; message?: string; details?: string } | null;
  const code = String(obj?.code || '');
  const msg = `${obj?.message || ''} ${obj?.details || ''}`.toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function isPermissionError(err: unknown, httpStatus?: number): boolean {
  if (httpStatus === 401 || httpStatus === 403) return true;
  const obj = err as { code?: string; status?: number; message?: string; details?: string } | null;
  if (obj?.status === 401 || obj?.status === 403) return true;
  const code = String(obj?.code || '');
  const msg = `${obj?.message || ''} ${obj?.details || ''}`.toLowerCase();
  return (
    code === '42501' ||
    code === 'PGRST301' ||
    msg.includes('permission denied') ||
    msg.includes('row-level security') ||
    msg.includes('not authorized') ||
    msg.includes('unauthorized') ||
    msg.includes('forbidden') ||
    msg.includes('jwt')
  );
}

function sortCategories(list: CatalogCategoryRecord[]): CatalogCategoryRecord[] {
  return [...list].sort(
    (a, b) => a.sort_order - b.sort_order || a.name_ua.localeCompare(b.name_ua)
  );
}

function sortStoneColors(list: StoneColorRecord[]): StoneColorRecord[] {
  return [...list].sort((a, b) => {
    if (a.is_no_stone !== b.is_no_stone) return a.is_no_stone ? -1 : 1;
    return a.sort_order - b.sort_order || a.name_ua.localeCompare(b.name_ua);
  });
}

function ensureNoStoneColor(list: StoneColorRecord[]): StoneColorRecord[] {
  const hasNoStone = list.some((c) => c.is_no_stone || c.slug === NO_STONE_COLOR_SLUG);
  if (hasNoStone) return sortStoneColors(list);
  return sortStoneColors([DEFAULT_STONE_COLORS[0], ...list]);
}

function mergeSubgroups(baseList: ProductSubgroupItem[]): ProductSubgroupItem[] {
  const overrides = getLocalSubgroupOverrides();
  const deletedSet = new Set(overrides.deletedKeys);
  const byKey = new Map<string, ProductSubgroupItem>();

  for (const s of baseList) {
    const key = `${s.category.toLowerCase()}::${s.slug.toLowerCase()}`;
    if (deletedSet.has(key)) continue;
    byKey.set(key, s);
  }
  for (const s of overrides.upserts) {
    const key = `${s.category.toLowerCase()}::${s.slug.toLowerCase()}`;
    if (deletedSet.has(key)) continue;
    byKey.set(key, s);
  }

  return Array.from(byKey.values()).sort(
    (a, b) => a.category.localeCompare(b.category) || a.nameUa.localeCompare(b.nameUa)
  );
}

export async function fetchCatalogTaxonomy(): Promise<CatalogTaxonomySnapshot> {
  let categories: CatalogCategoryRecord[] = getLocalCategories() ?? DEFAULT_CATALOG_CATEGORIES;
  let stoneColors: StoneColorRecord[] = ensureNoStoneColor(
    getLocalStoneColors() ?? DEFAULT_STONE_COLORS
  );
  let missingTables = false;
  let errorType: TaxonomyErrorType | undefined;
  let errorMessage: string | undefined;

  try {
    const [catRes, colorRes, subList] = await Promise.all([
      supabase
        .from('catalog_categories')
        .select('id, slug, name_ua, name_ru, ar_category, visible, sort_order, created_at')
        .order('sort_order', { ascending: true }),
      supabase
        .from('stone_colors')
        .select('id, slug, name_ua, name_ru, hex_color, is_no_stone, sort_order, created_at')
        .order('sort_order', { ascending: true }),
      fetchAllProductSubgroups(),
    ]);

    if (catRes.error) {
      if (isMissingTableError(catRes.error)) {
        missingTables = true;
        errorType = 'missing_tables';
        errorMessage = catRes.error.message;
      } else if (isPermissionError(catRes.error)) {
        errorType = 'permission';
        errorMessage = catRes.error.message;
      } else {
        errorType = 'network';
        errorMessage = catRes.error.message;
      }
    } else if (Array.isArray(catRes.data) && catRes.data.length > 0) {
      categories = sortCategories(
        catRes.data.map((r) => ({
          id: String(r.id),
          slug: String(r.slug).trim().toLowerCase(),
          name_ua: String(r.name_ua || '').trim(),
          name_ru: String(r.name_ru || '').trim(),
          ar_category: normalizeArCategory(r.ar_category),
          visible: r.visible !== false,
          sort_order: Number.isFinite(Number(r.sort_order)) ? Number(r.sort_order) : 0,
          created_at: r.created_at ? String(r.created_at) : undefined,
        }))
      );
      saveLocalCategories(categories);
    }

    if (colorRes.error) {
      if (isMissingTableError(colorRes.error)) {
        missingTables = true;
        errorType = 'missing_tables';
        errorMessage = errorMessage || colorRes.error.message;
      } else if (isPermissionError(colorRes.error)) {
        errorType = errorType || 'permission';
        errorMessage = errorMessage || colorRes.error.message;
      } else {
        errorType = errorType || 'network';
        errorMessage = errorMessage || colorRes.error.message;
      }
    } else if (Array.isArray(colorRes.data) && colorRes.data.length > 0) {
      stoneColors = ensureNoStoneColor(
        colorRes.data.map((r) => ({
          id: String(r.id),
          slug: String(r.slug).trim().toLowerCase(),
          name_ua: String(r.name_ua || '').trim(),
          name_ru: String(r.name_ru || '').trim(),
          hex_color: r.hex_color ? String(r.hex_color).trim() : null,
          is_no_stone: Boolean(r.is_no_stone) || String(r.slug) === NO_STONE_COLOR_SLUG,
          sort_order: Number.isFinite(Number(r.sort_order)) ? Number(r.sort_order) : 0,
          created_at: r.created_at ? String(r.created_at) : undefined,
        }))
      );
      saveLocalStoneColors(stoneColors);
    }

    const subgroups = mergeSubgroups(subList);
    return { categories, subgroups, stoneColors, missingTables, errorType, errorMessage };
  } catch (err) {
    const fallbackSubs: ProductSubgroupItem[] = [];
    for (const [cat, list] of Object.entries(BUILTIN_SUBGROUPS_BY_CATEGORY)) {
      for (const s of list) {
        fallbackSubs.push({
          id: `builtin-${cat}-${s.slug}`,
          category: cat,
          slug: s.slug,
          nameUa: s.nameUa,
          nameRu: s.nameRu,
          isBuiltIn: true,
        });
      }
    }
    const errMsg = err instanceof Error ? err.message : String(err || 'Network error');
    const resolvedType: TaxonomyErrorType = isPermissionError(err)
      ? 'permission'
      : isMissingTableError(err)
        ? 'missing_tables'
        : 'network';
    return {
      categories: sortCategories(categories),
      subgroups: mergeSubgroups(fallbackSubs),
      stoneColors: ensureNoStoneColor(stoneColors),
      missingTables: resolvedType === 'missing_tables',
      errorType: resolvedType,
      errorMessage: errMsg,
    };
  }
}

export async function fetchAdminCatalogTaxonomy(): Promise<{
  snapshot: CatalogTaxonomySnapshot;
  source: 'server' | 'client';
}> {
  let serverErrorType: TaxonomyErrorType | undefined;
  let serverErrorMessage: string | undefined;

  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch('/api/admin/taxonomy', { headers });
    if (res.ok) {
      const json = (await res.json()) as {
        categories?: CatalogCategoryRecord[];
        subgroups?: Array<{
          id: string;
          category: string;
          slug: string;
          name_ua?: string;
          name_ru?: string;
          nameUa?: string;
          nameRu?: string;
        }>;
        stoneColors?: StoneColorRecord[];
        missingTables?: boolean;
      };
      if (!json.missingTables) {
        const categories =
          Array.isArray(json.categories) && json.categories.length > 0
            ? sortCategories(json.categories)
            : getLocalCategories() ?? DEFAULT_CATALOG_CATEGORIES;
        const stoneColors =
          Array.isArray(json.stoneColors) && json.stoneColors.length > 0
            ? ensureNoStoneColor(json.stoneColors)
            : ensureNoStoneColor(getLocalStoneColors() ?? DEFAULT_STONE_COLORS);
        const builtinSubs = await fetchAllProductSubgroups();
        const serverSubs: ProductSubgroupItem[] = Array.isArray(json.subgroups)
          ? json.subgroups.map((s) => ({
              id: String(s.id),
              category: String(s.category),
              slug: String(s.slug),
              nameUa: String(s.nameUa ?? s.name_ua ?? ''),
              nameRu: String(s.nameRu ?? s.name_ru ?? ''),
              isBuiltIn: false,
            }))
          : [];
        const combinedSubs = mergeSubgroups([...builtinSubs, ...serverSubs]);
        saveLocalCategories(categories);
        saveLocalStoneColors(stoneColors);
        return {
          snapshot: {
            categories,
            subgroups: combinedSubs,
            stoneColors,
            missingTables: false,
          },
          source: 'server',
        };
      }
      serverErrorType = 'missing_tables';
    } else if (res.status === 401 || res.status === 403) {
      serverErrorType = 'permission';
      serverErrorMessage = `HTTP ${res.status}`;
    } else {
      serverErrorType = 'network';
      serverErrorMessage = `HTTP ${res.status}`;
    }
  } catch (err) {
    serverErrorType = 'network';
    serverErrorMessage = err instanceof Error ? err.message : 'Network error';
  }

  const snapshot = await fetchCatalogTaxonomy();
  if (serverErrorType === 'permission' && !snapshot.missingTables) {
    return {
      snapshot: {
        ...snapshot,
        missingTables: false,
        errorType: 'permission',
        errorMessage: serverErrorMessage || snapshot.errorMessage,
      },
      source: 'client',
    };
  }
  if (serverErrorType === 'missing_tables') {
    return {
      snapshot: {
        ...snapshot,
        missingTables: true,
        errorType: 'missing_tables',
      },
      source: 'client',
    };
  }
  if (serverErrorType === 'network' && !snapshot.errorType) {
    return {
      snapshot: {
        ...snapshot,
        missingTables: false,
        errorType: 'network',
        errorMessage: serverErrorMessage,
      },
      source: 'client',
    };
  }
  return { snapshot, source: 'client' };
}

export interface CategoryMutationInput {
  id?: string;
  slug: string;
  name_ua: string;
  name_ru: string;
  ar_category: ProductCategory | null;
  visible: boolean;
  sort_order: number;
}

export async function saveCatalogCategory(
  input: CategoryMutationInput
): Promise<{ record: CatalogCategoryRecord; savedToDb: boolean; error?: string }> {
  const cleanSlug = slugifyTaxonomyValue(input.slug || input.name_ua || input.name_ru);
  const payload = {
    slug: cleanSlug,
    name_ua: input.name_ua.trim(),
    name_ru: input.name_ru.trim() || input.name_ua.trim(),
    ar_category: input.ar_category,
    visible: input.visible,
    sort_order: Number.isFinite(input.sort_order) ? Math.round(input.sort_order) : 0,
  };

  let dbRecord: CatalogCategoryRecord | null = null;
  let savedToDb = false;

  const isExistingUuid = Boolean(
    input.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id)
  );

  try {
    const headers = await buildStaffAuthHeaders();
    const url = isExistingUuid
      ? `/api/admin/taxonomy/categories/${encodeURIComponent(input.id!)}`
      : '/api/admin/taxonomy/categories';
    const res = await fetch(url, {
      method: isExistingUuid ? 'PATCH' : 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const json = (await res.json()) as { item?: CatalogCategoryRecord };
      if (json.item) {
        dbRecord = json.item;
        savedToDb = true;
      }
    }
  } catch {
    // fallback below
  }

  if (!savedToDb) {
    try {
      const query = isExistingUuid
        ? supabase.from('catalog_categories').update(payload).eq('id', input.id!).select().single()
        : supabase
            .from('catalog_categories')
            .upsert(payload, { onConflict: 'slug' })
            .select()
            .single();
      const { data, error } = await query;
      if (!error && data) {
        dbRecord = {
          id: String(data.id),
          slug: String(data.slug),
          name_ua: String(data.name_ua),
          name_ru: String(data.name_ru),
          ar_category: normalizeArCategory(data.ar_category),
          visible: data.visible !== false,
          sort_order: Number(data.sort_order) || 0,
          created_at: data.created_at ? String(data.created_at) : undefined,
        };
        savedToDb = true;
      }
    } catch {
      // local fallback
    }
  }

  const record: CatalogCategoryRecord = dbRecord ?? {
    id: input.id || `local-cat-${cleanSlug}`,
    ...payload,
  };

  const current = getLocalCategories() ?? DEFAULT_CATALOG_CATEGORIES;
  const next = sortCategories([
    ...current.filter((c) => c.id !== record.id && c.slug !== record.slug && c.id !== input.id),
    record,
  ]);
  saveLocalCategories(next);
  emitTaxonomyUpdated();

  return { record, savedToDb };
}

export async function deleteCatalogCategory(
  category: CatalogCategoryRecord
): Promise<{ savedToDb: boolean }> {
  let savedToDb = false;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(category.id);

  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(
      `/api/admin/taxonomy/categories/${encodeURIComponent(isUuid ? category.id : category.slug)}`,
      { method: 'DELETE', headers }
    );
    if (res.ok) savedToDb = true;
  } catch {
    // fallback
  }

  if (!savedToDb) {
    try {
      const { error } = isUuid
        ? await supabase.from('catalog_categories').delete().eq('id', category.id)
        : await supabase.from('catalog_categories').delete().eq('slug', category.slug);
      if (!error) savedToDb = true;
    } catch {
      // local only
    }
  }

  const current = getLocalCategories() ?? DEFAULT_CATALOG_CATEGORIES;
  saveLocalCategories(current.filter((c) => c.id !== category.id && c.slug !== category.slug));
  emitTaxonomyUpdated();
  return { savedToDb };
}

export interface SubgroupMutationInput {
  id?: string;
  category: string;
  slug?: string;
  name_ua: string;
  name_ru: string;
}

export async function saveProductSubgroupAdmin(
  input: SubgroupMutationInput
): Promise<{ record: ProductSubgroupItem; savedToDb: boolean }> {
  const cat = input.category.trim().toLowerCase();
  const slug = slugifyTaxonomyValue(input.slug || input.name_ua || input.name_ru);
  const payload = {
    category: cat,
    slug,
    name_ua: input.name_ua.trim(),
    name_ru: input.name_ru.trim() || input.name_ua.trim(),
  };

  let dbRecord: ProductSubgroupItem | null = null;
  let savedToDb = false;
  const isExistingUuid = Boolean(
    input.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id)
  );

  try {
    const headers = await buildStaffAuthHeaders();
    const url = isExistingUuid
      ? `/api/admin/taxonomy/subgroups/${encodeURIComponent(input.id!)}`
      : '/api/admin/taxonomy/subgroups';
    const res = await fetch(url, {
      method: isExistingUuid ? 'PATCH' : 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        item?: { id: string; category: string; slug: string; name_ua: string; name_ru: string };
      };
      if (json.item) {
        dbRecord = {
          id: String(json.item.id),
          category: String(json.item.category),
          slug: String(json.item.slug),
          nameUa: String(json.item.name_ua),
          nameRu: String(json.item.name_ru),
          isBuiltIn: false,
        };
        savedToDb = true;
      }
    }
  } catch {
    // fallback
  }

  if (!savedToDb) {
    try {
      const query = isExistingUuid
        ? supabase.from('product_subgroups').update(payload).eq('id', input.id!).select().single()
        : supabase
            .from('product_subgroups')
            .upsert(payload, { onConflict: 'category,slug' })
            .select()
            .single();
      const { data, error } = await query;
      if (!error && data) {
        dbRecord = {
          id: String(data.id),
          category: String(data.category),
          slug: String(data.slug),
          nameUa: String(data.name_ua),
          nameRu: String(data.name_ru),
          isBuiltIn: false,
        };
        savedToDb = true;
      }
    } catch {
      // local fallback
    }
  }

  const record: ProductSubgroupItem = dbRecord ?? {
    id: input.id || `local-sub-${cat}-${slug}`,
    category: cat,
    slug,
    nameUa: payload.name_ua,
    nameRu: payload.name_ru,
    isBuiltIn: false,
  };

  const overrides = getLocalSubgroupOverrides();
  const key = `${cat}::${slug}`;
  saveLocalSubgroupOverrides({
    upserts: [
      ...overrides.upserts.filter(
        (s) => `${s.category.toLowerCase()}::${s.slug.toLowerCase()}` !== key && s.id !== input.id
      ),
      record,
    ],
    deletedKeys: overrides.deletedKeys.filter((k) => k !== key),
  });
  emitTaxonomyUpdated();
  return { record, savedToDb };
}

export async function deleteProductSubgroupAdmin(
  subgroup: ProductSubgroupItem
): Promise<{ savedToDb: boolean }> {
  let savedToDb = false;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(subgroup.id);

  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(
      `/api/admin/taxonomy/subgroups/${encodeURIComponent(isUuid ? subgroup.id : `${subgroup.category}__${subgroup.slug}`)}`,
      { method: 'DELETE', headers }
    );
    if (res.ok) savedToDb = true;
  } catch {
    // fallback
  }

  if (!savedToDb) {
    try {
      const { error } = isUuid
        ? await supabase.from('product_subgroups').delete().eq('id', subgroup.id)
        : await supabase
            .from('product_subgroups')
            .delete()
            .eq('category', subgroup.category)
            .eq('slug', subgroup.slug);
      if (!error) savedToDb = true;
    } catch {
      // local only
    }
  }

  const overrides = getLocalSubgroupOverrides();
  const key = `${subgroup.category.toLowerCase()}::${subgroup.slug.toLowerCase()}`;
  saveLocalSubgroupOverrides({
    upserts: overrides.upserts.filter(
      (s) => `${s.category.toLowerCase()}::${s.slug.toLowerCase()}` !== key
    ),
    deletedKeys: Array.from(new Set([...overrides.deletedKeys, key])),
  });
  emitTaxonomyUpdated();
  return { savedToDb };
}

export interface StoneColorMutationInput {
  id?: string;
  slug?: string;
  name_ua: string;
  name_ru: string;
  hex_color: string | null;
  is_no_stone?: boolean;
  sort_order: number;
}

export async function saveStoneColor(
  input: StoneColorMutationInput
): Promise<{ record: StoneColorRecord; savedToDb: boolean }> {
  const cleanSlug = input.is_no_stone
    ? NO_STONE_COLOR_SLUG
    : slugifyTaxonomyValue(input.slug || input.name_ua || input.name_ru);
  const cleanHex =
    input.hex_color && /^#[0-9a-fA-F]{6}$/.test(input.hex_color.trim())
      ? input.hex_color.trim()
      : null;

  const payload = {
    slug: cleanSlug,
    name_ua: input.name_ua.trim(),
    name_ru: input.name_ru.trim() || input.name_ua.trim(),
    hex_color: input.is_no_stone ? null : cleanHex,
    is_no_stone: Boolean(input.is_no_stone) || cleanSlug === NO_STONE_COLOR_SLUG,
    sort_order: Number.isFinite(input.sort_order) ? Math.round(input.sort_order) : 50,
  };

  let dbRecord: StoneColorRecord | null = null;
  let savedToDb = false;
  const isExistingUuid = Boolean(
    input.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id)
  );

  try {
    const headers = await buildStaffAuthHeaders();
    const url = isExistingUuid
      ? `/api/admin/taxonomy/stone-colors/${encodeURIComponent(input.id!)}`
      : '/api/admin/taxonomy/stone-colors';
    const res = await fetch(url, {
      method: isExistingUuid ? 'PATCH' : 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const json = (await res.json()) as { item?: StoneColorRecord };
      if (json.item) {
        dbRecord = json.item;
        savedToDb = true;
      }
    }
  } catch {
    // fallback
  }

  if (!savedToDb) {
    try {
      const query = isExistingUuid
        ? supabase.from('stone_colors').update(payload).eq('id', input.id!).select().single()
        : supabase
            .from('stone_colors')
            .upsert(payload, { onConflict: 'slug' })
            .select()
            .single();
      const { data, error } = await query;
      if (!error && data) {
        dbRecord = {
          id: String(data.id),
          slug: String(data.slug),
          name_ua: String(data.name_ua),
          name_ru: String(data.name_ru),
          hex_color: data.hex_color ? String(data.hex_color) : null,
          is_no_stone: Boolean(data.is_no_stone) || String(data.slug) === NO_STONE_COLOR_SLUG,
          sort_order: Number(data.sort_order) || 0,
          created_at: data.created_at ? String(data.created_at) : undefined,
        };
        savedToDb = true;
      }
    } catch {
      // local fallback
    }
  }

  const record: StoneColorRecord = dbRecord ?? {
    id: input.id || `local-stone-${cleanSlug}`,
    ...payload,
  };

  const current = getLocalStoneColors() ?? DEFAULT_STONE_COLORS;
  const next = ensureNoStoneColor([
    ...current.filter((c) => c.id !== record.id && c.slug !== record.slug && c.id !== input.id),
    record,
  ]);
  saveLocalStoneColors(next);
  emitTaxonomyUpdated();
  return { record, savedToDb };
}

export async function deleteStoneColor(
  color: StoneColorRecord
): Promise<{ savedToDb: boolean }> {
  if (color.is_no_stone || color.slug === NO_STONE_COLOR_SLUG) {
    return { savedToDb: false };
  }
  let savedToDb = false;
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(color.id);

  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch(
      `/api/admin/taxonomy/stone-colors/${encodeURIComponent(isUuid ? color.id : color.slug)}`,
      { method: 'DELETE', headers }
    );
    if (res.ok) savedToDb = true;
  } catch {
    // fallback
  }

  if (!savedToDb) {
    try {
      const { error } = isUuid
        ? await supabase.from('stone_colors').delete().eq('id', color.id)
        : await supabase.from('stone_colors').delete().eq('slug', color.slug);
      if (!error) savedToDb = true;
    } catch {
      // local only
    }
  }

  const current = getLocalStoneColors() ?? DEFAULT_STONE_COLORS;
  saveLocalStoneColors(
    ensureNoStoneColor(current.filter((c) => c.id !== color.id && c.slug !== color.slug))
  );
  emitTaxonomyUpdated();
  return { savedToDb };
}

export function getStoneColorLabel(
  color: Pick<StoneColorRecord, 'name_ua' | 'name_ru'>,
  lang: AppLanguage
): string {
  return lang === 'UA' ? color.name_ua || color.name_ru : color.name_ru || color.name_ua;
}

export function getCategoryLabel(
  cat: Pick<CatalogCategoryRecord, 'name_ua' | 'name_ru'>,
  lang: AppLanguage
): string {
  return lang === 'UA' ? cat.name_ua || cat.name_ru : cat.name_ru || cat.name_ua;
}

const SLUG_TO_LEGACY_GROUP_ID: Record<string, string> = {
  earrings: 'group_earrings',
  ring: 'group_rings',
  bracelet: 'group_bracelets',
  chain: 'group_chains',
  pendant: 'group_pendants',
  brooch: 'group_brooch',
};

/**
 * Converts admin-managed visible categories into StorefrontGroup tabs so storefront
 * navigation automatically stays in sync with Admin Panel category changes.
 */
export function buildStorefrontGroupsFromTaxonomy(
  categories: CatalogCategoryRecord[],
  lang: AppLanguage
): Array<StorefrontGroup & { categorySlug: string }> {
  return sortCategories(categories)
    .filter((c) => c.visible)
    .map((c) => {
      const legacyId = SLUG_TO_LEGACY_GROUP_ID[c.slug] ?? `cat_${c.slug}`;
      return {
        id: legacyId,
        categorySlug: c.slug,
        title: getCategoryLabel(c, lang),
        builtInCategory:
          c.slug === 'brooch'
            ? null
            : c.slug in SLUG_TO_LEGACY_GROUP_ID
              ? c.ar_category
              : null,
        visible: c.visible,
        isBuiltIn: c.slug in SLUG_TO_LEGACY_GROUP_ID,
        sortOrder: c.sort_order,
      };
    });
}

/**
 * Infers stone color slugs for products that do not yet have explicit `stone_colors` saved,
 * ensuring legacy catalog items also match stone color filters accurately.
 */
export function inferStoneColorSlugsFromText(
  insertStone: string | null | undefined,
  extraText = '',
  availableColors: StoneColorRecord[] = DEFAULT_STONE_COLORS
): string[] {
  const raw = `${insertStone || ''} ${extraText}`.toLowerCase().trim();
  const stoneOnly = (insertStone || '').toLowerCase().trim();

  if (
    !stoneOnly ||
    /без\s*(камн|камін|встав|камен)|нет\s*камн|нема[єе]\s*кам|none|no\s*stone/i.test(stoneOnly)
  ) {
    return [NO_STONE_COLOR_SLUG];
  }

  const found = new Set<string>();

  const patterns: Array<[string, RegExp]> = [
    ['green', /зел[её]н|изумруд|смарагд|emerald|хризолит|перидот|малах/i],
    ['red', /красн|червон|рубин|руб[іи]н|гранат|ruby|бордо/i],
    ['light-blue', /голуб|блакит|топаз|аквамарин|бірюз|бирюз/i],
    ['blue', /син[іийяю]|сапфир|сапфір|sapphire|индиго/i],
    ['pink', /розов|рожев|морганит|pink|малин|фукси/i],
    ['black', /ч[еёо]рн|оникс|онікс|агат|black/i],
    ['yellow', /ж[еёо]лт|цитрин|янтар|бурштин|лимон|yellow/i],
    ['purple', /фиолет|фіолет|аметист|сирен|бузков|лавандов|purple/i],
    ['champagne', /шампань|коньяч|коричнев|шоколад|раухтопаз|champagne/i],
    ['pearl', /жемчуг|перл|pearl|перламутр/i],
    ['multicolor', /мульти|мульті|разноцвет|різнокольоров|микс|мікс|multicolor/i],
    ['white-clear', /бел[ыі]|біл[иі]|прозрач|прозор|кристал|фианит|фіаніт|цирконий|цирконій|бриллиант|діамант|clear|white/i],
  ];

  for (const [slug, rx] of patterns) {
    if (rx.test(raw)) {
      found.add(slug);
    }
  }

  // Also match any custom admin-created stone color names directly
  for (const color of availableColors) {
    if (color.is_no_stone) continue;
    const ua = color.name_ua.toLowerCase().trim();
    const ru = color.name_ru.toLowerCase().trim();
    if ((ua.length >= 3 && raw.includes(ua)) || (ru.length >= 3 && raw.includes(ru))) {
      found.add(color.slug);
    }
  }

  if (found.size === 0) {
    found.add('white-clear');
  }
  return Array.from(found);
}

export function getEffectiveProductStoneColors(
  product: Pick<
    CatalogProduct,
    'id' | 'stoneColors' | 'insertStone' | 'insertStoneRu' | 'insertStoneUa' | 'gemstone'
  >,
  availableColors: StoneColorRecord[] = DEFAULT_STONE_COLORS
): string[] {
  if (Array.isArray(product.stoneColors) && product.stoneColors.length > 0) {
    return product.stoneColors.map((s) => s.trim().toLowerCase()).filter(Boolean);
  }
  const local = getLocalProductStoneColors(product.id);
  if (local && local.length > 0) {
    return local;
  }
  const combinedStone = [product.insertStoneRu, product.insertStoneUa, product.insertStone]
    .filter(Boolean)
    .join(' ');
  if (!combinedStone.trim() && product.gemstone === 'NONE') {
    return [NO_STONE_COLOR_SLUG];
  }
  return inferStoneColorSlugsFromText(combinedStone, '', availableColors);
}
