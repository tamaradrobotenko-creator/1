import { supabase } from './supabase';
import { AppLanguage } from '../types/jewelry';

export interface ProductSubgroupItem {
  id: string;
  category: string;
  slug: string;
  nameUa: string;
  nameRu: string;
  isBuiltIn?: boolean;
}

export type LengthMode = 'fixed' | 'adjustable';

export interface ParsedAdjustableLength {
  mode: LengthMode;
  baseCm: number | null;
  extenderCm: number | null;
  totalMaxCm: number | null;
}

const LOCAL_SUBGROUPS_STORAGE_KEY = 'lovelook_custom_subgroups_v1';

export const BUILTIN_SUBGROUPS_BY_CATEGORY: Record<
  string,
  Array<{ slug: string; nameUa: string; nameRu: string }>
> = {
  earrings: [
    { slug: 'classic-english', nameUa: 'Класичні (англійський замок)', nameRu: 'Классические (английский замок)' },
    { slug: 'pendant-drop', nameUa: 'Сережки-підвіски', nameRu: 'Серьги-подвески' },
    { slug: 'congo-hoops', nameUa: 'Конго (кільця)', nameRu: 'Конго (кольца)' },
    { slug: 'studs-pusets', nameUa: 'Пусети (гвоздики)', nameRu: 'Пусеты (гвоздики)' },
    { slug: 'track-fianit', nameUa: 'Доріжки з фіанітами', nameRu: 'Дорожки с фианитами' },
    { slug: 'pearl', nameUa: 'З перлами', nameRu: 'С жемчугом' },
    { slug: 'evening', nameUa: 'Вечірні', nameRu: 'Вечерние' },
    { slug: 'minimalism', nameUa: 'Мінімалізм / без каменів', nameRu: 'Минимализм / без камней' },
  ],
  chain: [
    { slug: 'anchor', nameUa: 'Якірне плетіння', nameRu: 'Якорное плетение' },
    { slug: 'snake', nameUa: 'Снейк (змійка)', nameRu: 'Снейк (змейка)' },
    { slug: 'curb', nameUa: 'Панцирне плетіння', nameRu: 'Панцирное плетение' },
    { slug: 'bismarck', nameUa: 'Бісмарк', nameRu: 'Бисмарк' },
    { slug: 'singapore', nameUa: 'Сінгапур', nameRu: 'Сингапур' },
    { slug: 'nonna', nameUa: 'Нонна', nameRu: 'Нонна' },
    { slug: 'figaro', nameUa: 'Фігаро', nameRu: 'Фигаро' },
    { slug: 'choker-collier', nameUa: 'Кольє / чокер', nameRu: 'Колье / чокер' },
  ],
  bracelet: [
    { slug: 'chain-bracelet', nameUa: 'Ланцюговий', nameRu: 'Цепочный' },
    { slug: 'tennis-track', nameUa: 'Тенісний (доріжка)', nameRu: 'Теннисный (дорожка)' },
    { slug: 'bangle-rigid', nameUa: 'Жорсткий (бенгл)', nameRu: 'Жёсткий (бэнгл)' },
    { slug: 'with-charms', nameUa: 'З підвісками', nameRu: 'С подвесками' },
    { slug: 'pearl', nameUa: 'З перлами', nameRu: 'С жемчугом' },
    { slug: 'wide-bold', nameUa: 'Широкий', nameRu: 'Широкий' },
    { slug: 'minimalism', nameUa: 'Мінімалізм', nameRu: 'Минимализм' },
  ],
  ring: [
    { slug: 'solitaire', nameUa: 'Солітер (з одним каменем)', nameRu: 'Солитер (с одним камнем)' },
    { slug: 'track-band', nameUa: 'Доріжка з фіанітами', nameRu: 'Дорожка с фианитами' },
    { slug: 'wedding-band', nameUa: 'Обручка / гладка', nameRu: 'Обручальное / гладкое' },
    { slug: 'cocktail', nameUa: 'Коктейльна / масивна', nameRu: 'Коктейльное / массивное' },
    { slug: 'open-adjustable', nameUa: 'Роз’ємна (регульована)', nameRu: 'Разъёмное (регулируемое)' },
    { slug: 'minimalism', nameUa: 'Мінімалізм / без каменів', nameRu: 'Минимализм / без камней' },
  ],
  pendant: [
    { slug: 'heart', nameUa: 'Серце', nameRu: 'Сердце' },
    { slug: 'fianit-solitaire', nameUa: 'З фіанітом', nameRu: 'С фианитом' },
    { slug: 'pearl', nameUa: 'З перлиною', nameRu: 'С жемчужиной' },
    { slug: 'letter-symbol', nameUa: 'Символи / літери', nameRu: 'Символы / буквы' },
    { slug: 'medallion', nameUa: 'Медальйон', nameRu: 'Медальон' },
    { slug: 'minimalism', nameUa: 'Мінімалізм', nameRu: 'Минимализм' },
  ],
  cross: [
    { slug: 'classic-cross', nameUa: 'Класичний', nameRu: 'Классический' },
    { slug: 'fianit-cross', nameUa: 'З фіанітами', nameRu: 'С фианитами' },
    { slug: 'decorative-cross', nameUa: 'Декоративний', nameRu: 'Декоративный' },
  ],
  brooch: [
    { slug: 'floral', nameUa: 'Квіти та рослини', nameRu: 'Цветы и растения' },
    { slug: 'pin-brooch', nameUa: 'Булавка', nameRu: 'Булавка' },
    { slug: 'pearl-brooch', nameUa: 'З перлами', nameRu: 'С жемчугом' },
    { slug: 'geometry', nameUa: 'Геометрія', nameRu: 'Геометрия' },
  ],
  set: [
    { slug: 'earrings-ring', nameUa: 'Сережки + каблучка', nameRu: 'Серьги + кольцо' },
    { slug: 'earrings-pendant', nameUa: 'Сережки + кулон', nameRu: 'Серьги + кулон' },
    { slug: 'chain-bracelet', nameUa: 'Ланцюжок + браслет', nameRu: 'Цепочка + браслет' },
    { slug: 'full-set', nameUa: 'Повний комплект', nameRu: 'Полный комплект' },
  ],
  cuff: [
    { slug: 'minimalism', nameUa: 'Мінімалізм', nameRu: 'Минимализм' },
    { slug: 'fianit', nameUa: 'З фіанітами', nameRu: 'С фианитами' },
  ],
  anklet: [
    { slug: 'chain-anklet', nameUa: 'Ланцюговий на ногу', nameRu: 'Цепочный на ногу' },
    { slug: 'charms-anklet', nameUa: 'З підвісками на ногу', nameRu: 'С подвесками на ногу' },
  ],
};

export function slugifySubgroup(raw: string): string {
  const cyrMap: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ye', ё: 'e',
    ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'yi', й: 'y', к: 'k', л: 'l', м: 'm',
    н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh',
    ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };
  let out = '';
  for (const ch of raw.trim().toLowerCase()) {
    if (cyrMap[ch] !== undefined) out += cyrMap[ch];
    else if (/[a-z0-9]/.test(ch)) out += ch;
    else out += '-';
  }
  return out.replace(/-+/g, '-').replace(/^-|-$/g, '') || `sub-${Date.now().toString(36)}`;
}

function loadLocalCustomSubgroups(): ProductSubgroupItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_SUBGROUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as ProductSubgroupItem[]).filter(
      (s) => s && typeof s.category === 'string' && typeof s.slug === 'string'
    );
  } catch {
    return [];
  }
}

function saveLocalCustomSubgroups(list: ProductSubgroupItem[]): void {
  try {
    localStorage.setItem(LOCAL_SUBGROUPS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore quota errors
  }
}

export function getBuiltinSubgroupsFlat(): ProductSubgroupItem[] {
  const out: ProductSubgroupItem[] = [];
  for (const [category, items] of Object.entries(BUILTIN_SUBGROUPS_BY_CATEGORY)) {
    for (const item of items) {
      out.push({
        id: `builtin_${category}_${item.slug}`,
        category,
        slug: item.slug,
        nameUa: item.nameUa,
        nameRu: item.nameRu,
        isBuiltIn: true,
      });
    }
  }
  return out;
}

export async function fetchAllProductSubgroups(): Promise<ProductSubgroupItem[]> {
  const merged = new Map<string, ProductSubgroupItem>();

  for (const item of getBuiltinSubgroupsFlat()) {
    merged.set(`${item.category}::${item.slug}`, item);
  }
  for (const loc of loadLocalCustomSubgroups()) {
    merged.set(`${loc.category}::${loc.slug}`, loc);
  }

  try {
    const { data, error } = await supabase
      .from('product_subgroups')
      .select('id, category, slug, name_ua, name_ru')
      .order('sort_order', { ascending: true })
      .order('name_ua', { ascending: true });

    if (!error && Array.isArray(data)) {
      for (const row of data as Array<{
        id: string;
        category: string;
        slug: string;
        name_ua?: string | null;
        name_ru?: string | null;
      }>) {
        const cat = String(row.category || '').trim().toLowerCase();
        const slug = String(row.slug || '').trim().toLowerCase();
        if (!cat || !slug) continue;
        merged.set(`${cat}::${slug}`, {
          id: String(row.id),
          category: cat,
          slug,
          nameUa: String(row.name_ua || row.name_ru || slug).trim(),
          nameRu: String(row.name_ru || row.name_ua || slug).trim(),
          isBuiltIn: false,
        });
      }
    }
  } catch {
    // Graceful fallback when product_subgroups table is not yet migrated
  }

  return Array.from(merged.values());
}

export async function createProductSubgroup(params: {
  category: string;
  nameUa: string;
  nameRu: string;
}): Promise<{
  item: ProductSubgroupItem;
  savedToSupabase: boolean;
  supabaseWarning?: string;
}> {
  const category = params.category.trim().toLowerCase() || 'earrings';
  const nameUa = params.nameUa.trim() || params.nameRu.trim();
  const nameRu = params.nameRu.trim() || params.nameUa.trim();
  const slug = slugifySubgroup(nameUa || nameRu);

  const localItem: ProductSubgroupItem = {
    id: `custom_${category}_${slug}`,
    category,
    slug,
    nameUa,
    nameRu,
    isBuiltIn: false,
  };

  // Persist locally immediately so it is never lost
  const currentLocal = loadLocalCustomSubgroups().filter(
    (s) => !(s.category === category && s.slug === slug)
  );
  saveLocalCustomSubgroups([...currentLocal, localItem]);

  try {
    const { data, error } = await supabase
      .from('product_subgroups')
      .upsert(
        {
          category,
          slug,
          name_ua: nameUa,
          name_ru: nameRu,
        },
        { onConflict: 'category,slug' }
      )
      .select('id, category, slug, name_ua, name_ru')
      .single();

    if (!error && data) {
      return {
        item: {
          id: String(data.id),
          category: String(data.category),
          slug: String(data.slug),
          nameUa: String(data.name_ua || nameUa),
          nameRu: String(data.name_ru || nameRu),
          isBuiltIn: false,
        },
        savedToSupabase: true,
      };
    }

    return {
      item: localItem,
      savedToSupabase: false,
      supabaseWarning: error?.message,
    };
  } catch (err) {
    return {
      item: localItem,
      savedToSupabase: false,
      supabaseWarning: err instanceof Error ? err.message : String(err),
    };
  }
}

export function getSubgroupLabel(
  item: ProductSubgroupItem,
  lang: AppLanguage
): string {
  return lang === 'UA' ? item.nameUa || item.nameRu : item.nameRu || item.nameUa;
}

// =============================================================================
// Adjustable Length / Extender helpers for Chains & Bracelets
// =============================================================================

export function isLengthAdjustableCategory(category: string | null | undefined): boolean {
  const c = (category || '').trim().toLowerCase();
  return c === 'chain' || c === 'chains' || c === 'bracelet' || c === 'bracelets' || c === 'anklet';
}

export function parseVariantAdjustableLength(
  rawSize: string | null | undefined,
  explicitMode?: string | null,
  explicitBaseCm?: number | null,
  explicitExtenderCm?: number | null
): ParsedAdjustableLength {
  if (
    explicitMode === 'adjustable' &&
    typeof explicitBaseCm === 'number' &&
    Number.isFinite(explicitBaseCm) &&
    explicitBaseCm > 0
  ) {
    const ext =
      typeof explicitExtenderCm === 'number' &&
      Number.isFinite(explicitExtenderCm) &&
      explicitExtenderCm > 0
        ? explicitExtenderCm
        : 0;
    return {
      mode: ext > 0 ? 'adjustable' : 'fixed',
      baseCm: explicitBaseCm,
      extenderCm: ext > 0 ? ext : null,
      totalMaxCm: ext > 0 ? Number((explicitBaseCm + ext).toFixed(1)) : explicitBaseCm,
    };
  }

  const trimmed = String(rawSize || '').trim();
  const plusMatch = trimmed.match(
    /^(\d+(?:[.,]\d+)?)\s*\+\s*(\d+(?:[.,]\d+)?)\s*(?:см|cm)?$/i
  );
  if (plusMatch) {
    const baseCm = parseFloat(plusMatch[1].replace(',', '.'));
    const extenderCm = parseFloat(plusMatch[2].replace(',', '.'));
    if (Number.isFinite(baseCm) && Number.isFinite(extenderCm) && extenderCm > 0) {
      return {
        mode: 'adjustable',
        baseCm,
        extenderCm,
        totalMaxCm: Number((baseCm + extenderCm).toFixed(1)),
      };
    }
  }

  const fixedMatch = trimmed.match(/^(\d+(?:[.,]\d+)?)\s*(?:см|cm)?$/i);
  if (fixedMatch) {
    const baseCm = parseFloat(fixedMatch[1].replace(',', '.'));
    if (Number.isFinite(baseCm)) {
      return {
        mode: 'fixed',
        baseCm,
        extenderCm: null,
        totalMaxCm: baseCm,
      };
    }
  }

  return {
    mode: explicitMode === 'adjustable' ? 'adjustable' : 'fixed',
    baseCm:
      typeof explicitBaseCm === 'number' && Number.isFinite(explicitBaseCm)
        ? explicitBaseCm
        : null,
    extenderCm:
      typeof explicitExtenderCm === 'number' &&
      Number.isFinite(explicitExtenderCm) &&
      explicitExtenderCm > 0
        ? explicitExtenderCm
        : null,
    totalMaxCm: null,
  };
}

export function formatVariantSizeFromLength(
  mode: LengthMode,
  baseLengthStr: string,
  extenderStr: string,
  fallbackSize = ''
): string {
  const base = parseFloat(baseLengthStr.trim().replace(',', '.'));
  const ext = parseFloat(extenderStr.trim().replace(',', '.'));
  if (!Number.isFinite(base) || base <= 0) {
    return fallbackSize.trim();
  }
  const baseFormatted = Number.isInteger(base) ? String(base) : String(base);
  if (mode === 'adjustable' && Number.isFinite(ext) && ext > 0) {
    const extFormatted = Number.isInteger(ext) ? String(ext) : String(ext);
    return `${baseFormatted}+${extFormatted} см`;
  }
  return `${baseFormatted} см`;
}

export function formatAdjustableLengthBadge(
  parsed: ParsedAdjustableLength,
  lang: AppLanguage
): string | null {
  if (
    parsed.mode !== 'adjustable' ||
    !parsed.baseCm ||
    !parsed.extenderCm ||
    !parsed.totalMaxCm
  ) {
    return null;
  }
  if (lang === 'UA') {
    return `Регульована довжина: ${parsed.baseCm} см + подовжувач ${parsed.extenderCm} см (діапазон ${parsed.baseCm}–${parsed.totalMaxCm} см)`;
  }
  if (lang === 'EN') {
    return `Adjustable length: ${parsed.baseCm} cm + ${parsed.extenderCm} cm extender (${parsed.baseCm}–${parsed.totalMaxCm} cm)`;
  }
  return `Регулируемая длина: ${parsed.baseCm} см + удлинитель ${parsed.extenderCm} см (диапазон ${parsed.baseCm}–${parsed.totalMaxCm} см)`;
}

// =============================================================================
// UA + RU Description Draft Generator (non-destructive, user always can edit)
// =============================================================================

export interface DescriptionDraftInput {
  category: string;
  subgroupUa?: string;
  subgroupRu?: string;
  nameUa?: string;
  nameRu?: string;
  coating?: string;
  materialUa?: string;
  materialRu?: string;
  insertStoneUa?: string;
  insertStoneRu?: string;
  claspUa?: string;
  claspRu?: string;
  widthMm?: string;
  heightMm?: string;
  weightG?: string;
  lengthSummaryUa?: string;
  lengthSummaryRu?: string;
}

export function generateProductDescriptionDraft(input: DescriptionDraftInput): {
  descriptionUa: string;
  descriptionRu: string;
} {
  const cat = (input.category || 'earrings').toLowerCase();
  const coatRaw = (input.coating || '').trim();
  const coatUa = coatRaw.replace(/Родий/gi, 'Родій').replace(/Сталь/gi, 'Медична сталь');
  const coatRu = coatRaw.replace(/Родій/gi, 'Родий');

  const hasStone =
    Boolean((input.insertStoneUa || input.insertStoneRu || '').trim()) &&
    !/без\s*(кам|встав)|нет|none/i.test(
      `${input.insertStoneUa || ''} ${input.insertStoneRu || ''}`
    );

  const catIntroUa: Record<string, string> = {
    earrings: 'Елегантні сережки',
    chain: 'Витончений ланцюжок',
    bracelet: 'Стильний браслет',
    ring: 'Вишукана каблучка',
    pendant: 'Ніжна підвіска',
    cross: 'Акуратний хрестик',
    brooch: 'Витончена брошка',
    set: 'Гармонійний комплект прикрас',
    cuff: 'Стильний кафф',
    anklet: 'Витончений браслет на ногу',
  };

  const catIntroRu: Record<string, string> = {
    earrings: 'Элегантные серьги',
    chain: 'Изящная цепочка',
    bracelet: 'Стильный браслет',
    ring: 'Изысканное кольцо',
    pendant: 'Нежная подвеска',
    cross: 'Аккуратный крестик',
    brooch: 'Изящная брошь',
    set: 'Гармоничный комплект украшений',
    cuff: 'Стильный кафф',
    anklet: 'Изящный браслет на ногу',
  };

  const partsUa: string[] = [];
  const partsRu: string[] = [];

  const titleUa = input.nameUa?.trim() || catIntroUa[cat] || 'Прикраса';
  const titleRu = input.nameRu?.trim() || catIntroRu[cat] || 'Украшение';

  partsUa.push(
    `${titleUa}${input.subgroupUa ? ` (${input.subgroupUa.toLowerCase()})` : ''}${coatUa ? ` з покриттям ${coatUa}` : ''}.`
  );
  partsRu.push(
    `${titleRu}${input.subgroupRu ? ` (${input.subgroupRu.toLowerCase()})` : ''}${coatRu ? ` с покрытием ${coatRu}` : ''}.`
  );

  if (input.materialUa?.trim() || input.materialRu?.trim()) {
    partsUa.push(
      `Основа — ${input.materialUa?.trim() || 'гіпоалергенний медичний сплав'}, комфортний для щоденного носіння та стійкий до потемніння.`
    );
    partsRu.push(
      `Основа — ${input.materialRu?.trim() || 'гипоаллергенный медицинский сплав'}, комфортный для повседневной носки и стойкий к потемнению.`
    );
  }

  if (hasStone) {
    partsUa.push(`Вставка: ${input.insertStoneUa?.trim() || input.insertStoneRu?.trim()}.`);
    partsRu.push(`Вставка: ${input.insertStoneRu?.trim() || input.insertStoneUa?.trim()}.`);
  }

  if (input.claspUa?.trim() || input.claspRu?.trim()) {
    partsUa.push(`Застібка: ${input.claspUa?.trim() || input.claspRu?.trim()}.`);
    partsRu.push(`Застёжка: ${input.claspRu?.trim() || input.claspUa?.trim()}.`);
  }

  if (input.lengthSummaryUa?.trim()) {
    partsUa.push(input.lengthSummaryUa.trim());
  }
  if (input.lengthSummaryRu?.trim()) {
    partsRu.push(input.lengthSummaryRu.trim());
  }

  const dimsUa: string[] = [];
  const dimsRu: string[] = [];
  if (input.widthMm?.trim()) {
    dimsUa.push(`ширина ${input.widthMm.trim()} мм`);
    dimsRu.push(`ширина ${input.widthMm.trim()} мм`);
  }
  if (input.heightMm?.trim()) {
    dimsUa.push(`висота ${input.heightMm.trim()} мм`);
    dimsRu.push(`высота ${input.heightMm.trim()} мм`);
  }
  if (input.weightG?.trim()) {
    dimsUa.push(`вага ${input.weightG.trim()} г`);
    dimsRu.push(`вес ${input.weightG.trim()} г`);
  }
  if (dimsUa.length > 0) {
    partsUa.push(`Параметри: ${dimsUa.join(', ')}.`);
    partsRu.push(`Параметры: ${dimsRu.join(', ')}.`);
  }

  return {
    descriptionUa: partsUa.join(' '),
    descriptionRu: partsRu.join(' '),
  };
}
