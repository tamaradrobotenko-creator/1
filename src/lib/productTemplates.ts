import { AppLanguage } from '../types/jewelry';

export interface ProductTemplateVariant {
  variant_size: string;
  stock_qty: string;
  purchase_price?: string;
  markup_percent?: string;
  retail_price?: string;
}

export interface QuickProductTemplate {
  id: string;
  isBuiltIn: boolean;
  iconKey: 'chain' | 'earrings' | 'ring' | 'bracelet' | 'custom';
  titleUa: string;
  titleRu: string;
  subtitleUa: string;
  subtitleRu: string;
  category: string;
  nameUa: string;
  nameRu: string;
  coating: string;
  materialUa: string;
  materialRu: string;
  insertStoneUa: string;
  insertStoneRu: string;
  claspUa: string;
  claspRu: string;
  characteristicsUa: string;
  characteristicsRu: string;
  widthMm: string;
  heightMm: string;
  weightG: string;
  defaultPurchasePrice: string;
  defaultMarkupPercent: string;
  defaultRetailPrice: string;
  brandName: string;
  variants: ProductTemplateVariant[];
  createdAt?: string;
}

export interface LastCreatedProductSnapshot {
  savedAt: string;
  sku: string;
  category: string;
  nameUa: string;
  nameRu: string;
  coating: string;
  materialUa: string;
  materialRu: string;
  insertStoneUa: string;
  insertStoneRu: string;
  claspUa: string;
  claspRu: string;
  characteristicsUa: string;
  characteristicsRu: string;
  widthMm: string;
  heightMm: string;
  weightG: string;
  defaultPurchasePrice: string;
  defaultMarkupPercent: string;
  defaultRetailPrice: string;
  brandName: string;
  variants: ProductTemplateVariant[];
}

export const CUSTOM_TEMPLATES_STORAGE_KEY =
  'lovelook_custom_product_templates_v1';
export const LAST_CREATED_PRODUCT_STORAGE_KEY =
  'lovelook_last_created_product_v1';

export const COATING_OPTIONS: Array<{
  value: string;
  labelUa: string;
  labelRu: string;
}> = [
  { value: 'Позолота 18К', labelUa: 'Позолота 18К', labelRu: 'Позолота 18К' },
  {
    value: 'Позолота РО 585',
    labelUa: 'Позолота РО 585',
    labelRu: 'Позолота РО 585',
  },
  { value: 'Родий', labelUa: 'Родій', labelRu: 'Родий' },
  { value: 'Сталь', labelUa: 'Медична сталь', labelRu: 'Медицинская сталь' },
];

export const CLASP_PRESETS_BY_CATEGORY: Record<
  string,
  Array<{ ua: string; ru: string }>
> = {
  earrings: [
    { ua: 'Англійський замок', ru: 'Английский замок' },
    { ua: 'Конго (кільце)', ru: 'Конго (кольцо)' },
    { ua: 'Гвоздики (пусети)', ru: 'Гвоздики (пусеты)' },
    { ua: 'Петля (французька)', ru: 'Петля (французская)' },
    { ua: 'Італійська застібка', ru: 'Итальянская застёжка' },
  ],
  chain: [
    { ua: 'Карабін', ru: 'Карабин' },
    { ua: 'Шпрингельний замок', ru: 'Шпрингельный замок' },
    { ua: 'Карабін + подовжувач 5 см', ru: 'Карабин + удлинитель 5 см' },
  ],
  bracelet: [
    { ua: 'Карабін', ru: 'Карабин' },
    { ua: 'Карабін + подовжувач 3 см', ru: 'Карабин + удлинитель 3 см' },
    { ua: 'Замок-коробочка', ru: 'Замок-коробочка' },
    { ua: 'Роз’ємний (жорсткий)', ru: 'Разъёмный (жёсткий)' },
  ],
};

export const BUILTIN_PRODUCT_TEMPLATES: QuickProductTemplate[] = [
  {
    id: 'builtin_chain',
    isBuiltIn: true,
    iconKey: 'chain',
    titleUa: 'Ланцюжок (позолота / родій)',
    titleRu: 'Цепочка (позолота / родий)',
    subtitleUa: 'Довжини 45, 50, 55, 60 см · залишки по довжині',
    subtitleRu: 'Длины 45, 50, 55, 60 см · остатки по длине',
    category: 'chain',
    nameUa: 'Ланцюжок Xuping позолота 18К',
    nameRu: 'Цепочка Xuping позолота 18К',
    coating: 'Позолота 18К',
    materialUa: 'Медичний сплав (Xuping)',
    materialRu: 'Медицинский сплав (Xuping)',
    insertStoneUa: 'Без вставок',
    insertStoneRu: 'Без камней',
    claspUa: 'Карабін',
    claspRu: 'Карабин',
    characteristicsUa:
      'Гіпоалергенний медичний сплав, стійке покриття. Не темніє при дбайливому носінні. Застібка: карабін.',
    characteristicsRu:
      'Гипоаллергенный медицинский сплав, стойкое покрытие. Не темнеет при бережной носке. Застёжка: карабин.',
    widthMm: '2',
    heightMm: '',
    weightG: '',
    defaultPurchasePrice: '120',
    defaultMarkupPercent: '150',
    defaultRetailPrice: '300',
    brandName: 'Xuping',
    variants: [
      { variant_size: '45', stock_qty: '2' },
      { variant_size: '50', stock_qty: '2' },
      { variant_size: '55', stock_qty: '2' },
      { variant_size: '60', stock_qty: '1' },
    ],
  },
  {
    id: 'builtin_earrings',
    isBuiltIn: true,
    iconKey: 'earrings',
    titleUa: 'Сережки / підвіски',
    titleRu: 'Серьги / подвески',
    subtitleUa: 'Розмір «Універсальний» · застібка · покриття',
    subtitleRu: 'Размер «Универсальный» · застёжка · покрытие',
    category: 'earrings',
    nameUa: 'Сережки-підвіски Xuping',
    nameRu: 'Серьги-подвески Xuping',
    coating: 'Позолота 18К',
    materialUa: 'Медичний сплав (Xuping)',
    materialRu: 'Медицинский сплав (Xuping)',
    insertStoneUa: 'Фіаніти (цирконій)',
    insertStoneRu: 'Фианиты (цирконий)',
    claspUa: 'Англійський замок',
    claspRu: 'Английский замок',
    characteristicsUa:
      'Легкі та комфортні сережки для щоденного або святкового образу. Застібка: англійський замок. Гіпоалергенний сплав.',
    characteristicsRu:
      'Лёгкие и комфортные серьги для повседневного или праздничного образа. Застёжка: английский замок. Гипоаллергенный сплав.',
    widthMm: '8',
    heightMm: '24',
    weightG: '',
    defaultPurchasePrice: '130',
    defaultMarkupPercent: '150',
    defaultRetailPrice: '325',
    brandName: 'Xuping',
    variants: [{ variant_size: 'Універсальний', stock_qty: '2' }],
  },
  {
    id: 'builtin_ring',
    isBuiltIn: true,
    iconKey: 'ring',
    titleUa: 'Каблучка',
    titleRu: 'Кольцо',
    subtitleUa: 'Розмірний ряд 16–19 · вставка / камені · покриття',
    subtitleRu: 'Размерный ряд 16–19 · вставка / камни · покрытие',
    category: 'ring',
    nameUa: 'Каблучка Xuping з фіанітом',
    nameRu: 'Кольцо Xuping с фианитом',
    coating: 'Позолота 18К',
    materialUa: 'Медичний сплав (Xuping)',
    materialRu: 'Медицинский сплав (Xuping)',
    insertStoneUa: 'Білий фіаніт (цирконій)',
    insertStoneRu: 'Белый фианит (цирконий)',
    claspUa: '',
    claspRu: '',
    characteristicsUa:
      'Акуратна посадка на палець, сяюча вставка фіаніт. Гіпоалергенний медичний сплав, стійке покриття.',
    characteristicsRu:
      'Аккуратная посадка на палец, сияющая вставка фианит. Гипоаллергенный медицинский сплав, стойкое покрытие.',
    widthMm: '4',
    heightMm: '',
    weightG: '',
    defaultPurchasePrice: '110',
    defaultMarkupPercent: '150',
    defaultRetailPrice: '275',
    brandName: 'Xuping',
    variants: [
      { variant_size: '16', stock_qty: '1' },
      { variant_size: '17', stock_qty: '2' },
      { variant_size: '18', stock_qty: '2' },
      { variant_size: '19', stock_qty: '1' },
    ],
  },
  {
    id: 'builtin_bracelet',
    isBuiltIn: true,
    iconKey: 'bracelet',
    titleUa: 'Браслет',
    titleRu: 'Браслет',
    subtitleUa: 'Довжини 17, 18, 19, 20 см · покриття',
    subtitleRu: 'Длины 17, 18, 19, 20 см · покрытие',
    category: 'bracelet',
    nameUa: 'Браслет Xuping позолота 18К',
    nameRu: 'Браслет Xuping позолота 18К',
    coating: 'Позолота 18К',
    materialUa: 'Медичний сплав (Xuping)',
    materialRu: 'Медицинский сплав (Xuping)',
    insertStoneUa: 'Без вставок',
    insertStoneRu: 'Без камней',
    claspUa: 'Карабін + подовжувач 3 см',
    claspRu: 'Карабин + удлинитель 3 см',
    characteristicsUa:
      'Комфортна посадка на зап’ястя, надійна застібка. Гіпоалергенний медичний сплав, стійке покриття.',
    characteristicsRu:
      'Комфортная посадка на запястье, надёжная застёжка. Гипоаллергенный медицинский сплав, стойкое покрытие.',
    widthMm: '4',
    heightMm: '',
    weightG: '',
    defaultPurchasePrice: '150',
    defaultMarkupPercent: '150',
    defaultRetailPrice: '375',
    brandName: 'Xuping',
    variants: [
      { variant_size: '17 см', stock_qty: '1' },
      { variant_size: '18 см', stock_qty: '2' },
      { variant_size: '19 см', stock_qty: '2' },
      { variant_size: '20 см', stock_qty: '1' },
    ],
  },
];

export function loadCustomProductTemplates(): QuickProductTemplate[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as QuickProductTemplate[]).filter(
      (item) => item && typeof item.id === 'string' && typeof item.category === 'string'
    );
  } catch {
    return [];
  }
}

export function saveCustomProductTemplates(
  templates: QuickProductTemplate[]
): void {
  try {
    localStorage.setItem(
      CUSTOM_TEMPLATES_STORAGE_KEY,
      JSON.stringify(templates.slice(0, 30))
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadLastCreatedProduct(): LastCreatedProductSnapshot | null {
  try {
    const raw = localStorage.getItem(LAST_CREATED_PRODUCT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LastCreatedProductSnapshot;
    if (!parsed || typeof parsed.category !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveLastCreatedProduct(
  snapshot: LastCreatedProductSnapshot
): void {
  try {
    localStorage.setItem(
      LAST_CREATED_PRODUCT_STORAGE_KEY,
      JSON.stringify(snapshot)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function getTemplateTitle(
  tpl: QuickProductTemplate,
  lang: AppLanguage
): string {
  return lang === 'UA' ? tpl.titleUa || tpl.titleRu : tpl.titleRu || tpl.titleUa;
}

export function getTemplateSubtitle(
  tpl: QuickProductTemplate,
  lang: AppLanguage
): string {
  return lang === 'UA'
    ? tpl.subtitleUa || tpl.subtitleRu
    : tpl.subtitleRu || tpl.subtitleUa;
}
