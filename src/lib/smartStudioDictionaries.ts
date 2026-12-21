import { buildStaffAuthHeaders } from './adminSession';
import { localizeJewelryText } from './i18n';
import { slugifySubgroup } from './productSubgroups';
import { AppLanguage } from '../types/jewelry';

export type DictionaryKind =
  | 'construction'
  | 'material'
  | 'coating'
  | 'stone'
  | 'color'
  | 'clasp'
  | 'fastening';

export type DictionaryStatus = 'active' | 'archived';

export interface SmartDictionaryEntry {
  id: string;
  dictKind: DictionaryKind;
  internalCode: string;
  nameUa: string;
  nameRu: string;
  descUa?: string;
  descRu?: string;
  referenceImageUrl?: string;
  hexColor?: string | null;
  categories: string[];
  status: DictionaryStatus;
  sortOrder: number;
  isBuiltIn?: boolean;
  /** If true, hides fastening selector when this construction fully defines fastening (e.g. threader) */
  definesFastening?: boolean;
  /** If true, highlights hoop external diameter field */
  isHoopStyle?: boolean;
}

export const STUDIO_CATEGORY_SLUGS = [
  'bracelet',
  'ring',
  'earrings',
  'chain',
  'pendant',
  'brooch',
  'cuff',
  'cross',
  'set',
  'anklet',
] as const;

export type BuiltInStudioCategorySlug = (typeof STUDIO_CATEGORY_SLUGS)[number];
export type StudioCategorySlug = string;

export const STUDIO_CATEGORIES: Array<{
  slug: BuiltInStudioCategorySlug;
  nameUa: string;
  nameRu: string;
  nameEn: string;
}> = [
  { slug: 'bracelet', nameUa: 'Браслети', nameRu: 'Браслеты', nameEn: 'Bracelets' },
  { slug: 'ring', nameUa: 'Каблучки', nameRu: 'Кольца', nameEn: 'Rings' },
  { slug: 'earrings', nameUa: 'Сережки', nameRu: 'Серьги', nameEn: 'Earrings' },
  { slug: 'chain', nameUa: 'Ланцюжки', nameRu: 'Цепочки', nameEn: 'Chains' },
  { slug: 'pendant', nameUa: 'Кулони', nameRu: 'Кулоны', nameEn: 'Pendants' },
  { slug: 'brooch', nameUa: 'Брошки', nameRu: 'Броши', nameEn: 'Brooches' },
  { slug: 'cuff', nameUa: 'Кафи', nameRu: 'Каффы', nameEn: 'Ear cuffs' },
  { slug: 'cross', nameUa: 'Хрестики', nameRu: 'Крестики', nameEn: 'Crosses' },
  { slug: 'set', nameUa: 'Комплекти', nameRu: 'Комплекты', nameEn: 'Jewelry sets' },
  { slug: 'anklet', nameUa: 'Браслети на ногу', nameRu: 'Браслеты на ногу', nameEn: 'Anklets' },
];

/**
 * Resolves any built-in or custom admin category slug to its compatible built-in
 * characteristics template so custom categories inherit appropriate fields and dictionaries.
 */
export function resolveBuiltInTemplateSlug(
  categorySlug: string,
  arCategory?: string | null
): BuiltInStudioCategorySlug {
  const s = (categorySlug || '').trim().toLowerCase();
  if (s === 'bracelet' || s === 'bracelets') return 'bracelet';
  if (s === 'anklet' || s === 'anklets') return 'anklet';
  if (s === 'ring' || s === 'rings') return 'ring';
  if (s === 'earrings' || s === 'earring') return 'earrings';
  if (s === 'chain' || s === 'chains' || s === 'necklace') return 'chain';
  if (s === 'pendant' || s === 'pendants') return 'pendant';
  if (s === 'cross' || s === 'crosses') return 'cross';
  if (s === 'brooch' || s === 'brooches') return 'brooch';
  if (s === 'cuff' || s === 'cuffs') return 'cuff';
  if (s === 'set' || s === 'sets') return 'set';

  const ar = (arCategory || '').trim().toUpperCase();
  if (ar === 'BRACELETS') return 'bracelet';
  if (ar === 'RINGS') return 'ring';
  if (ar === 'EARRINGS') return 'earrings';
  if (ar === 'CHAINS') return 'chain';
  if (ar === 'PENDANTS') return 'pendant';
  return 'pendant';
}

export function resolveDictionaryCompatibilityCategory(
  categorySlug: string,
  arCategory?: string | null
): string {
  const tpl = resolveBuiltInTemplateSlug(categorySlug, arCategory);
  if (tpl === 'anklet') return 'bracelet';
  if (tpl === 'cross') return 'pendant';
  return tpl;
}

export const DICTIONARY_KIND_LABELS: Record<
  DictionaryKind,
  { ua: string; ru: string; en: string }
> = {
  construction: {
    ua: 'Типи конструкції',
    ru: 'Типы конструкции',
    en: 'Construction types',
  },
  material: { ua: 'Матеріали', ru: 'Материалы', en: 'Materials' },
  coating: { ua: 'Покриття', ru: 'Покрытия', en: 'Coatings' },
  stone: { ua: 'Камені та вставки', ru: 'Камни и вставки', en: 'Stones & inserts' },
  color: { ua: 'Кольори вставок', ru: 'Цвета вставок', en: 'Insert colors' },
  clasp: { ua: 'Замки (застібки)', ru: 'Замки (застёжки)', en: 'Clasps' },
  fastening: {
    ua: 'Механізми фіксації',
    ru: 'Механизмы фиксации',
    en: 'Fastening types',
  },
};

export const BUILTIN_DICTIONARY_ENTRIES: SmartDictionaryEntry[] = [
  // ---- Construction types: Bracelets ----
  {
    id: 'cons_br_identical',
    dictKind: 'construction',
    internalCode: 'identical_links',
    nameUa: 'Однакові ланки',
    nameRu: 'Одинаковые звенья',
    descUa: 'Послідовність однакових за розміром і формою декоративних ланок.',
    descRu: 'Последовательность одинаковых по размеру и форме декоративных звеньев.',
    categories: ['bracelet'],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'cons_br_alternating',
    dictKind: 'construction',
    internalCode: 'alternating_links',
    nameUa: 'Чергування ланок',
    nameRu: 'Чередование звеньев',
    descUa: 'Регулярне чергування двох або більше видів ланок чи декоративних елементів.',
    descRu: 'Регулярное чередование двух или более видов звеньев или декоративных элементов.',
    categories: ['bracelet'],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'cons_br_varied',
    dictKind: 'construction',
    internalCode: 'varied_links',
    nameUa: 'Ланки різного розміру',
    nameRu: 'Звенья разного размера',
    descUa: 'Декоративні елементи різної ширини або довжини без строгого повторення.',
    descRu: 'Декоративные элементы разной ширины или длины без строгого повторения.',
    categories: ['bracelet'],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },
  {
    id: 'cons_br_chain',
    dictKind: 'construction',
    internalCode: 'chain_construction',
    nameUa: 'Ланцюгова конструкція',
    nameRu: 'Цепочная конструкция',
    descUa: 'Гнучкий браслет із класичним ювелірним плетінням.',
    descRu: 'Гибкий браслет с классическим ювелирным плетением.',
    categories: ['bracelet'],
    status: 'active',
    sortOrder: 40,
    isBuiltIn: true,
  },
  {
    id: 'cons_br_rigid_open',
    dictKind: 'construction',
    internalCode: 'rigid_open',
    nameUa: 'Жорсткий розімкнутий',
    nameRu: 'Жёсткий разомкнутый',
    descUa: 'Формований браслет із прорізом, надягається збоку зап’ястя.',
    descRu: 'Формованный браслет с прорезью, надевается сбоку запястья.',
    categories: ['bracelet'],
    status: 'active',
    sortOrder: 50,
    isBuiltIn: true,
  },
  {
    id: 'cons_br_rigid_closed',
    dictKind: 'construction',
    internalCode: 'rigid_closed',
    nameUa: 'Жорсткий замкнутий',
    nameRu: 'Жёсткий замкнутый',
    descUa: 'Жорстке кільце або браслет на шарнірі, що зберігає форму.',
    descRu: 'Жёсткое кольцо или браслет на шарнире, сохраняющий форму.',
    categories: ['bracelet'],
    status: 'active',
    sortOrder: 60,
    isBuiltIn: true,
  },

  // ---- Construction types: Earrings ----
  {
    id: 'cons_ea_stud',
    dictKind: 'construction',
    internalCode: 'compact_stud',
    nameUa: 'Компактні пусети (гвоздики)',
    nameRu: 'Компактные пусеты (гвоздики)',
    descUa: 'Щільно прилягають до мочки вуха без підвісної частини.',
    descRu: 'Плотно прилегают к мочке уха без подвесной части.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'cons_ea_hoop',
    dictKind: 'construction',
    internalCode: 'hoop_earrings',
    nameUa: 'Сережки-кільця (конго)',
    nameRu: 'Серьги-кольца (конго)',
    descUa: 'Візуальна форма замкнутого або напівзамкнутого кільця.',
    descRu: 'Визуальная форма замкнутого или полузамкнутого кольца.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
    isHoopStyle: true,
  },
  {
    id: 'cons_ea_drop',
    dictKind: 'construction',
    internalCode: 'drop_dangle',
    nameUa: 'Сережки-підвіски',
    nameRu: 'Серьги-подвески',
    descUa: 'Мають рухомий декоративний елемент, що звисає нижче мочки.',
    descRu: 'Имеют подвижный декоративный элемент, свисающий ниже мочки.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },
  {
    id: 'cons_ea_threader',
    dictKind: 'construction',
    internalCode: 'threader',
    nameUa: 'Сережки-протяжки',
    nameRu: 'Серьги-протяжки',
    descUa: 'Тонкий ланцюжок простягається крізь прокол і сам утримує прикрасу.',
    descRu: 'Тонкая цепочка протягивается через прокол и сама удерживает украшение.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 40,
    isBuiltIn: true,
    definesFastening: true,
  },
  {
    id: 'cons_ea_climber',
    dictKind: 'construction',
    internalCode: 'ear_climber',
    nameUa: 'Клаймбери (кафи вздовж мочки)',
    nameRu: 'Клаймберы (вдоль мочки)',
    descUa: 'Витягнутий дизайн, який підіймається вздовж краю мочки вуха.',
    descRu: 'Вытянутый дизайн, поднимающийся вдоль края мочки уха.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 50,
    isBuiltIn: true,
  },
  {
    id: 'cons_ea_chandelier',
    dictKind: 'construction',
    internalCode: 'chandelier',
    nameUa: 'Шандельєри (багатоярусні)',
    nameRu: 'Шандельеры (многоярусные)',
    descUa: 'Урочисті багатоярусні сережки з каскадом декоративних елементів.',
    descRu: 'Торжественные многоярусные серьги с каскадом декоративных элементов.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 60,
    isBuiltIn: true,
  },

  // ---- Construction types: Rings ----
  {
    id: 'cons_rg_classic',
    dictKind: 'construction',
    internalCode: 'ring_classic',
    nameUa: 'Класична',
    nameRu: 'Классическое',
    descUa: 'Лаконічна гладка або мінімалістична форма каблучки.',
    descRu: 'Лаконичная гладкая или минималистичная форма кольца.',
    categories: ['ring'],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'cons_rg_solitaire',
    dictKind: 'construction',
    internalCode: 'central_stone',
    nameUa: 'З центральним каменем',
    nameRu: 'С центральным камнем',
    descUa: 'Акцентна вставка розташована по центру оправи.',
    descRu: 'Акцентная вставка расположена по центру оправы.',
    categories: ['ring'],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'cons_rg_row',
    dictKind: 'construction',
    internalCode: 'stone_row',
    nameUa: 'Доріжка з каменями',
    nameRu: 'Дорожка с камнями',
    descUa: 'Ряд вставок, розташованих вздовж передньої або всієї окружності.',
    descRu: 'Ряд вставок, расположенных вдоль передней или всей окружности.',
    categories: ['ring'],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },
  {
    id: 'cons_rg_wide',
    dictKind: 'construction',
    internalCode: 'wide_band',
    nameUa: 'Широка шинка',
    nameRu: 'Широкая шинка',
    descUa: 'Помітна широка форма каблучки.',
    descRu: 'Заметная широкая форма кольца.',
    categories: ['ring'],
    status: 'active',
    sortOrder: 40,
    isBuiltIn: true,
  },
  {
    id: 'cons_rg_open',
    dictKind: 'construction',
    internalCode: 'open_ring',
    nameUa: 'Розімкнута каблучка',
    nameRu: 'Разомкнутое кольцо',
    descUa: 'Конструкція з відкритим переднім або боковим прорізом.',
    descRu: 'Конструкция с открытым передним или боковым прорезом.',
    categories: ['ring'],
    status: 'active',
    sortOrder: 50,
    isBuiltIn: true,
  },
  {
    id: 'cons_rg_sculptural',
    dictKind: 'construction',
    internalCode: 'sculptural_ring',
    nameUa: 'Декоративна / скульптурна',
    nameRu: 'Декоративное / скульптурное',
    descUa: 'Фігурний, переплетений або об’ємний дизайн.',
    descRu: 'Фигурный, переплетённый или объёмный дизайн.',
    categories: ['ring'],
    status: 'active',
    sortOrder: 60,
    isBuiltIn: true,
  },

  // ---- Construction types: Chains ----
  {
    id: 'cons_ch_anchor',
    dictKind: 'construction',
    internalCode: 'anchor_weave',
    nameUa: 'Якірне плетіння',
    nameRu: 'Якорное плетение',
    descUa: 'Овальні або круглі ланки, з’єднані перпендикулярно одна до одної.',
    descRu: 'Овальные или круглые звенья, соединённые перпендикулярно друг к другу.',
    categories: ['chain'],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'cons_ch_curb',
    dictKind: 'construction',
    internalCode: 'curb_weave',
    nameUa: 'Панцирне плетіння',
    nameRu: 'Панцирное плетение',
    descUa: 'Плоскі відшліфовані ланки, що лежать в одній площині.',
    descRu: 'Плоские отшлифованные звенья, лежащие в одной плоскости.',
    categories: ['chain'],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'cons_ch_snake',
    dictKind: 'construction',
    internalCode: 'snake_weave',
    nameUa: 'Снейк (змійка)',
    nameRu: 'Снейк (змейка)',
    descUa: 'Щільний гладкий шнур із мінімальними зазорами між ланками.',
    descRu: 'Плотный гладкий шнур с минимальными зазорами между звеньями.',
    categories: ['chain'],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },
  {
    id: 'cons_ch_figaro',
    dictKind: 'construction',
    internalCode: 'figaro_weave',
    nameUa: 'Фігаро',
    nameRu: 'Фигаро',
    descUa: 'Чергування коротких і подовжених ланок у панцирній площині.',
    descRu: 'Чередование коротких и удлинённых звеньев в панцирной плоскости.',
    categories: ['chain'],
    status: 'active',
    sortOrder: 40,
    isBuiltIn: true,
  },
  {
    id: 'cons_ch_bismarck',
    dictKind: 'construction',
    internalCode: 'bismarck_weave',
    nameUa: 'Бісмарк',
    nameRu: 'Бисмарк',
    descUa: 'Об’ємне складне плетіння із взаємопов’язаних рядів ланок.',
    descRu: 'Объёмное сложное плетение из взаимосвязанных рядов звеньев.',
    categories: ['chain'],
    status: 'active',
    sortOrder: 50,
    isBuiltIn: true,
  },
  {
    id: 'cons_ch_rolo',
    dictKind: 'construction',
    internalCode: 'rolo_weave',
    nameUa: 'Ролло (бельцер)',
    nameRu: 'Ролло (бельцер)',
    descUa: 'Круглі однакові ланки з класичним перпендикулярним з’єднанням.',
    descRu: 'Круглые одинаковые звенья с классическим перпендикулярным соединением.',
    categories: ['chain'],
    status: 'active',
    sortOrder: 60,
    isBuiltIn: true,
  },
  {
    id: 'cons_ch_fancy',
    dictKind: 'construction',
    internalCode: 'fancy_weave',
    nameUa: 'Фантазійне плетіння',
    nameRu: 'Фантазийное плетение',
    descUa: 'Оригінальний декоративний візерунок ланок.',
    descRu: 'Оригинальный декоративный узор звеньев.',
    categories: ['chain'],
    status: 'active',
    sortOrder: 70,
    isBuiltIn: true,
  },

  // ---- Construction types: Pendants ----
  {
    id: 'cons_pd_stone',
    dictKind: 'construction',
    internalCode: 'stone_pendant',
    nameUa: 'Кулон з каменем',
    nameRu: 'Кулон с камнем',
    descUa: 'Центральна вставка в акуратній оправі з вушком для ланцюжка.',
    descRu: 'Центральная вставка в аккуратной оправе с ушком для цепочки.',
    categories: ['pendant'],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'cons_pd_medallion',
    dictKind: 'construction',
    internalCode: 'medallion',
    nameUa: 'Медальйон',
    nameRu: 'Медальон',
    descUa: 'Округла або овальна плоска підвіска з рельєфом чи гравіюванням.',
    descRu: 'Округлая или овальная плоская подвеска с рельефом или гравировкой.',
    categories: ['pendant'],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'cons_pd_sculptural',
    dictKind: 'construction',
    internalCode: 'sculptural_pendant',
    nameUa: 'Декоративний / скульптурний',
    nameRu: 'Декоративный / скульптурный',
    descUa: 'Фігурний символ, геометрія або об’ємний декоративний елемент.',
    descRu: 'Фигурный символ, геометрия или объёмный декоративный элемент.',
    categories: ['pendant'],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },

  // ---- Construction types: Brooches ----
  {
    id: 'cons_bo_classic',
    dictKind: 'construction',
    internalCode: 'classic_brooch',
    nameUa: 'Класична декоративна брошка',
    nameRu: 'Классическая декоративная брошь',
    descUa: 'Плоска або злегка об’ємна брошка з горизонтальною голкою позаду.',
    descRu: 'Плоская или слегка объёмная брошь с горизонтальной иглой сзади.',
    categories: ['brooch'],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'cons_bo_pin',
    dictKind: 'construction',
    internalCode: 'pin_brooch',
    nameUa: 'Брошка-шпилька',
    nameRu: 'Брошь-булавка',
    descUa: 'Подовжена декоративна основа у формі шпильки.',
    descRu: 'Удлинённая декоративная основа в форме булавки.',
    categories: ['brooch'],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'cons_bo_sculptural',
    dictKind: 'construction',
    internalCode: 'sculptural_brooch',
    nameUa: 'Декоративна / скульптурна',
    nameRu: 'Декоративная / скульптурная',
    descUa: 'Фігурна об’ємна композиція (флористика, силует, геометрія).',
    descRu: 'Фигурная объёмная композиция (флористика, силуэт, геометрия).',
    categories: ['brooch'],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },

  // ---- Construction types: Ear cuffs ----
  {
    id: 'cons_cf_ring',
    dictKind: 'construction',
    internalCode: 'ring_cuff',
    nameUa: 'Кільцеподібний каф',
    nameRu: 'Кольцеобразный кафф',
    descUa: 'Невелике розімкнуте кільце, що кріпиться на хрящ вуха.',
    descRu: 'Небольшое разомкнутое кольцо, крепящееся на хрящ уха.',
    categories: ['cuff'],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'cons_cf_contour',
    dictKind: 'construction',
    internalCode: 'contour_cuff',
    nameUa: 'Каф по контуру вуха',
    nameRu: 'Кафф по контуру уха',
    descUa: 'Повторює анатомічний вигин раковини або краю вуха.',
    descRu: 'Повторяет анатомический изгиб раковины или края уха.',
    categories: ['cuff'],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'cons_cf_chain',
    dictKind: 'construction',
    internalCode: 'chain_cuff',
    nameUa: 'Каф із ланцюжком',
    nameRu: 'Кафф с цепочкой',
    descUa: 'Декоративний каф, доповнений тонкою підвісною цепочкою.',
    descRu: 'Декоративный кафф, дополненный тонкой подвесной цепочкой.',
    categories: ['cuff'],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },

  // ---- Materials ----
  {
    id: 'mat_medical_alloy',
    dictKind: 'material',
    internalCode: 'medical_alloy',
    nameUa: 'Медичний сплав',
    nameRu: 'Медицинский сплав',
    descUa: 'Гіпоалергенний ювелірний сплав на основі міді/латуні.',
    descRu: 'Гипоаллергенный ювелирный сплав на основе меди/латуни.',
    categories: [],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'mat_surgical_steel',
    dictKind: 'material',
    internalCode: 'surgical_steel',
    nameUa: 'Хірургічна сталь 316L',
    nameRu: 'Хирургическая сталь 316L',
    categories: [],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'mat_silver_925',
    dictKind: 'material',
    internalCode: 'silver_925',
    nameUa: 'Срібло 925',
    nameRu: 'Серебро 925',
    categories: [],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },
  {
    id: 'mat_unknown',
    dictKind: 'material',
    internalCode: 'unknown',
    nameUa: 'Не вказано',
    nameRu: 'Не указано',
    categories: [],
    status: 'active',
    sortOrder: 999,
    isBuiltIn: true,
  },

  // ---- Coatings ----
  {
    id: 'coat_gold_18k',
    dictKind: 'coating',
    internalCode: 'gold_18k',
    nameUa: 'Позолота 18К',
    nameRu: 'Позолота 18К',
    descUa: 'Класичний теплий золотистий відтінок.',
    descRu: 'Классический тёплый золотистый оттенок.',
    categories: [],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'coat_rose_585',
    dictKind: 'coating',
    internalCode: 'rose_585',
    nameUa: 'Позолота РО 585',
    nameRu: 'Позолота РО 585',
    descUa: 'Відтінок рожевого золота 585.',
    descRu: 'Оттенок розового золота 585.',
    categories: [],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'coat_rhodium',
    dictKind: 'coating',
    internalCode: 'rhodium',
    nameUa: 'Родій',
    nameRu: 'Родий',
    descUa: 'Світле холодне покриття, схоже на біле золото.',
    descRu: 'Светлое холодное покрытие, похожее на белое золото.',
    categories: [],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },
  {
    id: 'coat_bicolor',
    dictKind: 'coating',
    internalCode: 'bicolor',
    nameUa: 'Біколор',
    nameRu: 'Биколор',
    descUa: 'Поєднання золотистого та сріблястого відтінків.',
    descRu: 'Сочетание золотистого и серебристого оттенков.',
    categories: [],
    status: 'active',
    sortOrder: 40,
    isBuiltIn: true,
  },
  {
    id: 'coat_steel',
    dictKind: 'coating',
    internalCode: 'steel',
    nameUa: 'Сталь',
    nameRu: 'Сталь',
    categories: [],
    status: 'active',
    sortOrder: 50,
    isBuiltIn: true,
  },
  {
    id: 'coat_unknown',
    dictKind: 'coating',
    internalCode: 'unknown',
    nameUa: 'Не вказано',
    nameRu: 'Не указано',
    categories: [],
    status: 'active',
    sortOrder: 999,
    isBuiltIn: true,
  },

  // ---- Stones & Inserts ----
  {
    id: 'st_none',
    dictKind: 'stone',
    internalCode: 'no_stone',
    nameUa: 'Без вставок',
    nameRu: 'Без камней',
    categories: [],
    status: 'active',
    sortOrder: 0,
    isBuiltIn: true,
  },
  {
    id: 'st_cz',
    dictKind: 'stone',
    internalCode: 'cubic_zirconia',
    nameUa: 'Фіаніт (цирконій)',
    nameRu: 'Фианит (цирконий)',
    categories: [],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'st_pearl',
    dictKind: 'stone',
    internalCode: 'pearl',
    nameUa: 'Перлина',
    nameRu: 'Жемчуг',
    categories: [],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'st_crystal',
    dictKind: 'stone',
    internalCode: 'crystal',
    nameUa: 'Кристал',
    nameRu: 'Кристалл',
    categories: [],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },
  {
    id: 'st_enamel',
    dictKind: 'stone',
    internalCode: 'enamel',
    nameUa: 'Емаль',
    nameRu: 'Эмаль',
    categories: [],
    status: 'active',
    sortOrder: 40,
    isBuiltIn: true,
  },
  {
    id: 'st_mother_of_pearl',
    dictKind: 'stone',
    internalCode: 'mother_of_pearl',
    nameUa: 'Перламутр',
    nameRu: 'Перламутр',
    categories: [],
    status: 'active',
    sortOrder: 50,
    isBuiltIn: true,
  },

  // ---- Clasps (Bracelets & Chains) ----
  {
    id: 'cl_carabiner',
    dictKind: 'clasp',
    internalCode: 'carabiner',
    nameUa: 'Карабін',
    nameRu: 'Карабин',
    descUa: 'Класичний підпружинений замок, зручний для щоденного застібання.',
    descRu: 'Классический подпружиненный замок, удобный для ежедневного застёгивания.',
    categories: ['bracelet', 'chain'],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'cl_spring_ring',
    dictKind: 'clasp',
    internalCode: 'spring_ring',
    nameUa: 'Шпрингельний замок',
    nameRu: 'Шпрингельный замок',
    descUa: 'Легкий круглий замок із пружинною засувкою.',
    descRu: 'Лёгкий круглый замок с пружинной защёлкой.',
    categories: ['bracelet', 'chain'],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'cl_box',
    dictKind: 'clasp',
    internalCode: 'box_clasp',
    nameUa: 'Замок-коробочка',
    nameRu: 'Замок-коробочка',
    descUa: 'Надійний замок із фіксатором для тенісних і жорстких браслетів.',
    descRu: 'Надёжный замок с фиксатором для теннисных и жёстких браслетов.',
    categories: ['bracelet'],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },
  {
    id: 'cl_toggle',
    dictKind: 'clasp',
    internalCode: 'toggle',
    nameUa: 'Тогл (Т-подібний)',
    nameRu: 'Тогл (Т-образный)',
    descUa: 'Декоративний замок зі стрижнем і кільцем.',
    descRu: 'Декоративный замок со стержнем и кольцом.',
    categories: ['bracelet', 'chain'],
    status: 'active',
    sortOrder: 40,
    isBuiltIn: true,
  },
  {
    id: 'cl_slider',
    dictKind: 'clasp',
    internalCode: 'slider',
    nameUa: 'Ковзна застібка (слайдер)',
    nameRu: 'Скользящая застёжка (слайдер)',
    descUa: 'Дозволяє плавно змінювати обхват по ланцюжку.',
    descRu: 'Позволяет плавно регулировать обхват по цепочке.',
    categories: ['bracelet', 'chain'],
    status: 'active',
    sortOrder: 50,
    isBuiltIn: true,
  },
  {
    id: 'cl_none',
    dictKind: 'clasp',
    internalCode: 'no_clasp',
    nameUa: 'Без замка',
    nameRu: 'Без замка',
    categories: ['bracelet', 'chain'],
    status: 'active',
    sortOrder: 90,
    isBuiltIn: true,
  },
  {
    id: 'cl_unknown',
    dictKind: 'clasp',
    internalCode: 'unknown',
    nameUa: 'Не вказано',
    nameRu: 'Не указано',
    categories: ['bracelet', 'chain'],
    status: 'active',
    sortOrder: 999,
    isBuiltIn: true,
  },

  // ---- Fastening types (Earrings, Brooches, Cuffs — distinct from visual construction) ----
  {
    id: 'fa_leverback',
    dictKind: 'fastening',
    internalCode: 'leverback',
    nameUa: 'Англійський замок (важільний)',
    nameRu: 'Английский замок (рычажный)',
    descUa: 'Надійна відкидна дужка з характерним клацанням.',
    descRu: 'Надёжная откидная дужка с характерным щелчком.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 10,
    isBuiltIn: true,
  },
  {
    id: 'fa_french',
    dictKind: 'fastening',
    internalCode: 'french_fastening',
    nameUa: 'Французька застібка (петля)',
    nameRu: 'Французская застёжка (петля)',
    descUa: 'Вигнута дужка, що фіксується петелькою ззаду.',
    descRu: 'Изогнутая дужка, фиксирующаяся петелькой сзади.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 20,
    isBuiltIn: true,
  },
  {
    id: 'fa_post_back',
    dictKind: 'fastening',
    internalCode: 'post_and_back',
    nameUa: 'Штифт і заглушка (пусетна)',
    nameRu: 'Штифт и заглушка (пусетная)',
    descUa: 'Прямий штифт з метеликом або силіконовою заглушкою.',
    descRu: 'Прямой штифт с бабочкой или силиконовой заглушкой.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 30,
    isBuiltIn: true,
  },
  {
    id: 'fa_screw_back',
    dictKind: 'fastening',
    internalCode: 'screw_back',
    nameUa: 'Гвинтова застібка',
    nameRu: 'Винтовая застёжка',
    descUa: 'Заглушка накручується на різьбу для максимальної надійності.',
    descRu: 'Заглушка накручивается на резьбу для максимальной надёжности.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 40,
    isBuiltIn: true,
  },
  {
    id: 'fa_hook',
    dictKind: 'fastening',
    internalCode: 'hook',
    nameUa: 'Гачок',
    nameRu: 'Крючок',
    descUa: 'Відкрита вигнута дужка без заднього замка.',
    descRu: 'Открытая изогнутая дужка без заднего замка.',
    categories: ['earrings'],
    status: 'active',
    sortOrder: 50,
    isBuiltIn: true,
  },
  {
    id: 'fa_hinged',
    dictKind: 'fastening',
    internalCode: 'hinged',
    nameUa: 'Шарнірна застібка',
    nameRu: 'Шарнирная застёжка',
    descUa: 'Розкривається на шарнірі й замикається всередину (часто в конго).',
    descRu: 'Раскрывается на шарнире и защёлкивается внутрь (часто в конго).',
    categories: ['earrings', 'cuff'],
    status: 'active',
    sortOrder: 60,
    isBuiltIn: true,
  },
  {
    id: 'fa_clip_on',
    dictKind: 'fastening',
    internalCode: 'clip_on',
    nameUa: 'Кліпса (без проколу)',
    nameRu: 'Клипса (без прокола)',
    descUa: 'Притискний механізм для носіння без проколу вуха.',
    descRu: 'Прижимной механизм для ношения без прокола уха.',
    categories: ['earrings', 'cuff'],
    status: 'active',
    sortOrder: 70,
    isBuiltIn: true,
  },
  {
    id: 'fa_cuff_open',
    dictKind: 'fastening',
    internalCode: 'cuff_compression',
    nameUa: 'Притискна посадка на хрящ',
    nameRu: 'Прижимная посадка на хрящ',
    descUa: 'Каф фіксується завдяки формі без проколу.',
    descRu: 'Кафф фиксируется благодаря форме без прокола.',
    categories: ['cuff'],
    status: 'active',
    sortOrder: 75,
    isBuiltIn: true,
  },
  {
    id: 'fa_brooch_pin',
    dictKind: 'fastening',
    internalCode: 'brooch_pin_clasp',
    nameUa: 'Голка з поворотним замком',
    nameRu: 'Игла с поворотным замком',
    descUa: 'Стандартна шпилька брошки із захисним фіксатором.',
    descRu: 'Стандартная булавка броши с защитным фиксатором.',
    categories: ['brooch'],
    status: 'active',
    sortOrder: 80,
    isBuiltIn: true,
  },
  {
    id: 'fa_brooch_magnet',
    dictKind: 'fastening',
    internalCode: 'brooch_magnet',
    nameUa: 'Магнітне кріплення',
    nameRu: 'Магнитное крепление',
    descUa: 'Не проколює делікатну тканину.',
    descRu: 'Не прокалывает деликатную ткань.',
    categories: ['brooch'],
    status: 'active',
    sortOrder: 85,
    isBuiltIn: true,
  },
  {
    id: 'fa_unknown',
    dictKind: 'fastening',
    internalCode: 'unknown',
    nameUa: 'Не вказано',
    nameRu: 'Не указано',
    categories: ['earrings', 'brooch', 'cuff'],
    status: 'active',
    sortOrder: 999,
    isBuiltIn: true,
  },

  // ---- Colors (synced alongside existing DEFAULT_STONE_COLORS slugs) ----
  { id: 'col_no_stone', dictKind: 'color', internalCode: 'no-stone', nameUa: 'Без каменя', nameRu: 'Без камня', hexColor: null, categories: [], status: 'active', sortOrder: 0, isBuiltIn: true },
  { id: 'col_white_clear', dictKind: 'color', internalCode: 'white-clear', nameUa: 'Білий / Прозорий', nameRu: 'Белый / Прозрачный', hexColor: '#F5F5F7', categories: [], status: 'active', sortOrder: 10, isBuiltIn: true },
  { id: 'col_green', dictKind: 'color', internalCode: 'green', nameUa: 'Зелений', nameRu: 'Зелёный', hexColor: '#1F9D63', categories: [], status: 'active', sortOrder: 20, isBuiltIn: true },
  { id: 'col_red', dictKind: 'color', internalCode: 'red', nameUa: 'Червоний', nameRu: 'Красный', hexColor: '#D63B47', categories: [], status: 'active', sortOrder: 30, isBuiltIn: true },
  { id: 'col_blue', dictKind: 'color', internalCode: 'blue', nameUa: 'Синій', nameRu: 'Синий', hexColor: '#2962D9', categories: [], status: 'active', sortOrder: 40, isBuiltIn: true },
  { id: 'col_light_blue', dictKind: 'color', internalCode: 'light-blue', nameUa: 'Блакитний', nameRu: 'Голубой', hexColor: '#4FB6E8', categories: [], status: 'active', sortOrder: 50, isBuiltIn: true },
  { id: 'col_pink', dictKind: 'color', internalCode: 'pink', nameUa: 'Рожевий', nameRu: 'Розовый', hexColor: '#EA7AA9', categories: [], status: 'active', sortOrder: 60, isBuiltIn: true },
  { id: 'col_black', dictKind: 'color', internalCode: 'black', nameUa: 'Чорний', nameRu: 'Чёрный', hexColor: '#1C1C21', categories: [], status: 'active', sortOrder: 70, isBuiltIn: true },
  { id: 'col_yellow', dictKind: 'color', internalCode: 'yellow', nameUa: 'Жовтий', nameRu: 'Жёлтый', hexColor: '#E8B838', categories: [], status: 'active', sortOrder: 80, isBuiltIn: true },
  { id: 'col_purple', dictKind: 'color', internalCode: 'purple', nameUa: 'Фіолетовий', nameRu: 'Фиолетовый', hexColor: '#8A56D6', categories: [], status: 'active', sortOrder: 90, isBuiltIn: true },
  { id: 'col_champagne', dictKind: 'color', internalCode: 'champagne', nameUa: 'Шампань', nameRu: 'Шампань', hexColor: '#DFC39D', categories: [], status: 'active', sortOrder: 100, isBuiltIn: true },
  { id: 'col_pearl', dictKind: 'color', internalCode: 'pearl', nameUa: 'Перлина', nameRu: 'Жемчуг', hexColor: '#F4EFE6', categories: [], status: 'active', sortOrder: 110, isBuiltIn: true },
  { id: 'col_multicolor', dictKind: 'color', internalCode: 'multicolor', nameUa: 'Мультиколір', nameRu: 'Мультиколор', hexColor: '#E07AD0', categories: [], status: 'active', sortOrder: 120, isBuiltIn: true },
];

const LS_DICT_OVERRIDES_KEY = 'lovelook_smart_dictionaries_v9';

export function getDictionaryEntryLabel(
  entry: Pick<SmartDictionaryEntry, 'nameUa' | 'nameRu'>,
  lang: AppLanguage
): string {
  return lang === 'UA'
    ? entry.nameUa || entry.nameRu
    : entry.nameRu || entry.nameUa;
}

export function getDictionaryEntryDesc(
  entry: Pick<SmartDictionaryEntry, 'descUa' | 'descRu'>,
  lang: AppLanguage
): string {
  return lang === 'UA'
    ? entry.descUa || entry.descRu || ''
    : entry.descRu || entry.descUa || '';
}

export function getCategoryDisplayName(
  slug: string,
  lang: AppLanguage
): string {
  const norm = slug.trim().toLowerCase();
  const found = STUDIO_CATEGORIES.find((c) => c.slug === norm);
  if (!found) return slug;
  return lang === 'UA' ? found.nameUa : lang === 'EN' ? found.nameEn : found.nameRu;
}

/**
 * Deterministic UA <-> RU translation assistant (zero AI API calls).
 */
export function deterministicTranslateLabel(
  text: string,
  targetLang: 'UA' | 'RU'
): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  return localizeJewelryText(trimmed, targetLang);
}

function readLocalOverrides(): SmartDictionaryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LS_DICT_OVERRIDES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is SmartDictionaryEntry =>
        Boolean(x && typeof x.id === 'string' && typeof x.dictKind === 'string')
    );
  } catch {
    return [];
  }
}

function writeLocalOverrides(entries: SmartDictionaryEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_DICT_OVERRIDES_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota errors
  }
}

function mergeEntries(
  base: SmartDictionaryEntry[],
  overrides: SmartDictionaryEntry[]
): SmartDictionaryEntry[] {
  const map = new Map<string, SmartDictionaryEntry>();
  for (const b of base) {
    map.set(`${b.dictKind}::${b.internalCode}`, b);
  }
  for (const o of overrides) {
    map.set(`${o.dictKind}::${o.internalCode}`, o);
  }
  return Array.from(map.values()).sort(
    (a, b) => a.sortOrder - b.sortOrder || a.nameUa.localeCompare(b.nameUa)
  );
}

export function loadLocalMergedDictionaries(): SmartDictionaryEntry[] {
  return mergeEntries(BUILTIN_DICTIONARY_ENTRIES, readLocalOverrides());
}

export function mapServerDictionaryRow(row: Record<string, unknown>): SmartDictionaryEntry {
  const dictKind = String(row.dict_kind || 'construction') as DictionaryKind;
  return {
    id: String(row.id || ''),
    dictKind,
    internalCode: String(row.internal_code || ''),
    nameUa: String(row.name_ua || ''),
    nameRu: String(row.name_ru || ''),
    descUa: row.desc_ua ? String(row.desc_ua) : undefined,
    descRu: row.desc_ru ? String(row.desc_ru) : undefined,
    referenceImageUrl: row.reference_image_url ? String(row.reference_image_url) : undefined,
    hexColor: row.hex_color ? String(row.hex_color) : null,
    categories: Array.isArray(row.categories)
      ? row.categories.map((c) => String(c).toLowerCase()).filter(Boolean)
      : [],
    status: row.status === 'archived' ? 'archived' : 'active',
    sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 100,
    isBuiltIn: false,
  };
}

export async function fetchSmartDictionaries(): Promise<{
  entries: SmartDictionaryEntry[];
  source: 'server' | 'local';
  migrationMissing?: boolean;
  errorType?: 'missing_tables' | 'permission' | 'network';
}> {
  const localOverrides = readLocalOverrides();
  try {
    const headers = await buildStaffAuthHeaders();
    const res = await fetch('/api/admin/dictionaries', { headers });
    if (res.ok) {
      const json = (await res.json()) as {
        ok?: boolean;
        missingTable?: boolean;
        items?: Array<Record<string, unknown>>;
      };
      if (!json.missingTable && Array.isArray(json.items)) {
        const serverEntries = json.items.map(mapServerDictionaryRow);
        const merged = mergeEntries(BUILTIN_DICTIONARY_ENTRIES, [
          ...localOverrides,
          ...serverEntries,
        ]);
        return { entries: merged, source: 'server', migrationMissing: false };
      }
      if (json.missingTable) {
        return {
          entries: mergeEntries(BUILTIN_DICTIONARY_ENTRIES, localOverrides),
          source: 'local',
          migrationMissing: true,
          errorType: 'missing_tables',
        };
      }
    } else if (res.status === 401 || res.status === 403) {
      return {
        entries: mergeEntries(BUILTIN_DICTIONARY_ENTRIES, localOverrides),
        source: 'local',
        migrationMissing: false,
        errorType: 'permission',
      };
    } else {
      return {
        entries: mergeEntries(BUILTIN_DICTIONARY_ENTRIES, localOverrides),
        source: 'local',
        migrationMissing: false,
        errorType: 'network',
      };
    }
  } catch {
    return {
      entries: mergeEntries(BUILTIN_DICTIONARY_ENTRIES, localOverrides),
      source: 'local',
      migrationMissing: false,
      errorType: 'network',
    };
  }
  return {
    entries: mergeEntries(BUILTIN_DICTIONARY_ENTRIES, localOverrides),
    source: 'local',
  };
}

export function findDuplicateDictionaryEntry(
  entries: SmartDictionaryEntry[],
  dictKind: DictionaryKind,
  nameUa: string,
  nameRu: string,
  categories: string[],
  excludeId?: string
): SmartDictionaryEntry | null {
  const nUa = nameUa.trim().toLowerCase();
  const nRu = nameRu.trim().toLowerCase();
  const code = slugifySubgroup(nameUa || nameRu);
  for (const e of entries) {
    if (e.dictKind !== dictKind) continue;
    if (excludeId && e.id === excludeId) continue;
    const catOverlap =
      categories.length === 0 ||
      e.categories.length === 0 ||
      e.categories.some((c) => categories.includes(c));
    if (!catOverlap) continue;
    if (
      e.internalCode.toLowerCase() === code ||
      (nUa && e.nameUa.trim().toLowerCase() === nUa) ||
      (nRu && e.nameRu.trim().toLowerCase() === nRu)
    ) {
      return e;
    }
  }
  return null;
}

export async function saveSmartDictionaryEntry(
  input: {
    id?: string;
    dictKind: DictionaryKind;
    internalCode?: string;
    nameUa: string;
    nameRu: string;
    descUa?: string;
    descRu?: string;
    referenceImageUrl?: string;
    hexColor?: string | null;
    categories: string[];
    status?: DictionaryStatus;
    sortOrder?: number;
  },
  existingEntries: SmartDictionaryEntry[]
): Promise<{
  ok: boolean;
  entry?: SmartDictionaryEntry;
  savedToServer?: boolean;
  error?: string;
}> {
  const nameUa = input.nameUa.trim() || deterministicTranslateLabel(input.nameRu, 'UA');
  const nameRu = input.nameRu.trim() || deterministicTranslateLabel(input.nameUa, 'RU');
  if (!nameUa && !nameRu) {
    return { ok: false, error: 'MISSING_NAME' };
  }

  const dup = findDuplicateDictionaryEntry(
    existingEntries,
    input.dictKind,
    nameUa,
    nameRu,
    input.categories,
    input.id
  );
  if (dup) {
    return { ok: false, error: 'DUPLICATE' };
  }

  const internalCode =
    (input.internalCode || '').trim().toLowerCase() || slugifySubgroup(nameUa || nameRu);

  const isServerUuid = Boolean(
    input.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.id)
  );

  let serverEntry: SmartDictionaryEntry | null = null;
  let savedToServer = false;

  try {
    const headers = await buildStaffAuthHeaders();
    const url = isServerUuid
      ? `/api/admin/dictionaries/${encodeURIComponent(input.id!)}`
      : '/api/admin/dictionaries';
    const res = await fetch(url, {
      method: isServerUuid ? 'PATCH' : 'POST',
      headers,
      body: JSON.stringify({
        dict_kind: input.dictKind,
        internal_code: internalCode,
        name_ua: nameUa,
        name_ru: nameRu,
        desc_ua: input.descUa?.trim() || null,
        desc_ru: input.descRu?.trim() || null,
        reference_image_url: input.referenceImageUrl?.trim() || null,
        hex_color: input.hexColor ?? null,
        categories: input.categories,
        status: input.status ?? 'active',
        sort_order: input.sortOrder ?? 100,
      }),
    });
    if (res.ok) {
      const json = (await res.json()) as {
        ok?: boolean;
        item?: Record<string, unknown>;
      };
      if (json.item) {
        serverEntry = mapServerDictionaryRow(json.item);
        savedToServer = true;
      }
    }
  } catch {
    // Fallback to local dictionary cache
  }

  const savedEntry: SmartDictionaryEntry = serverEntry ?? {
    id: input.id || `dict_${input.dictKind}_${internalCode}`,
    dictKind: input.dictKind,
    internalCode,
    nameUa,
    nameRu,
    descUa: input.descUa?.trim() || undefined,
    descRu: input.descRu?.trim() || undefined,
    referenceImageUrl: input.referenceImageUrl?.trim() || undefined,
    hexColor: input.hexColor ?? null,
    categories: input.categories,
    status: input.status ?? 'active',
    sortOrder: input.sortOrder ?? 100,
    isBuiltIn: false,
  };

  const currentLocal = readLocalOverrides().filter(
    (e) => !(e.dictKind === savedEntry.dictKind && e.internalCode === savedEntry.internalCode)
  );
  writeLocalOverrides([...currentLocal, savedEntry]);

  return { ok: true, entry: savedEntry, savedToServer };
}

export async function archiveSmartDictionaryEntry(
  entry: SmartDictionaryEntry,
  nextStatus: DictionaryStatus = 'archived'
): Promise<{ ok: boolean; entry: SmartDictionaryEntry; savedToServer: boolean }> {
  const isServerUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    entry.id
  );
  let savedToServer = false;

  if (isServerUuid) {
    try {
      const headers = await buildStaffAuthHeaders();
      const res = await fetch(
        `/api/admin/dictionaries/${encodeURIComponent(entry.id)}/archive`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      if (res.ok) savedToServer = true;
    } catch {
      // fall back to local status override
    }
  }

  const updated: SmartDictionaryEntry = {
    ...entry,
    status: nextStatus,
  };

  const currentLocal = readLocalOverrides().filter(
    (e) => !(e.dictKind === updated.dictKind && e.internalCode === updated.internalCode)
  );
  writeLocalOverrides([...currentLocal, updated]);
  return { ok: true, entry: updated, savedToServer };
}

export function filterDictionaryEntries(
  entries: SmartDictionaryEntry[],
  dictKind: DictionaryKind,
  opts: {
    category?: string;
    arCategory?: string | null;
    includeArchived?: boolean;
    alwaysIncludeId?: string | null;
  } = {}
): SmartDictionaryEntry[] {
  const cat = (opts.category || '').trim().toLowerCase();
  const inheritedCat = cat ? resolveDictionaryCompatibilityCategory(cat, opts.arCategory) : '';
  return entries
    .filter((e) => e.dictKind === dictKind)
    .filter((e) => {
      if (opts.includeArchived) return true;
      if (e.status === 'active') return true;
      return Boolean(opts.alwaysIncludeId && (e.id === opts.alwaysIncludeId || e.internalCode === opts.alwaysIncludeId));
    })
    .filter((e) => {
      if (!cat || e.categories.length === 0) return true;
      return e.categories.includes(cat) || (inheritedCat ? e.categories.includes(inheritedCat) : false);
    })
    .sort((a, b) => a.sortOrder - b.sortOrder || a.nameUa.localeCompare(b.nameUa));
}
