import {
  CatalogProduct,
  ProductCategory,
  StorefrontGroup,
} from '../types/jewelry';

export interface FilterGroupDef {
  id: string;
  label: string;
  options: string[];
}

export type ActiveFacetSelection = Record<string, string[]>;

// Exact category filter definitions matching Android JewelryAR verbatim
const RINGS_FILTERS: FilterGroupDef[] = [
  {
    id: 'brand',
    label: 'Виробник',
    options: ['Fallon', 'Xuping', 'Китай'],
  },
  {
    id: 'stoneColor',
    label: 'Колір вставки',
    options: [
      'білий',
      'чорний',
      'червоний',
      'жовтий',
      'зелений',
      'голубий',
      'фіолетовий',
      'розовий',
      'шампань',
      'мультіколор світлий',
      'мультиколір',
      'синій',
      'коричневий',
      'перлина',
    ],
  },
  {
    id: 'ringSize',
    label: 'Розмір каблучки',
    options: [
      '14',
      '15,5',
      '16',
      '16,5',
      '17',
      '17,5',
      '18',
      '18,5',
      '19',
      '19,5',
      '20',
      '20,5',
      '21',
      '21,5',
      '22',
      '23',
    ],
  },
  {
    id: 'platingColor',
    label: 'Колір позолоти',
    options: ['Золотий', 'Рожевий', 'Жовтий', 'Білий'],
  },
];

const EARRINGS_FILTERS: FilterGroupDef[] = [
  {
    id: 'subcategory',
    label: 'Категорія',
    options: [
      'Сережки-гвоздики',
      'Сережки-кільця та конго',
      'Сережки з перлами',
      'Сережки Xuping',
    ],
  },
  {
    id: 'brand',
    label: 'Виробник',
    options: ['Fallon', 'Xuping', 'Китай'],
  },
  {
    id: 'stoneColor',
    label: 'Колір вставки',
    options: [
      'білий',
      'чорний',
      'червоний',
      'жовтий',
      'зелений',
      'голубий',
      'фіолетовий',
      'розовий',
      'світло зелений',
      'мультіколор світлий',
      'мультиколір',
      'ліловий',
      'синій',
      'коричневий',
      'бірюзовий',
      'перлина',
    ],
  },
  {
    id: 'platingColor',
    label: 'Колір позолоти',
    options: ['Золотий', 'Рожевий', 'Білий'],
  },
];

const PENDANTS_FILTERS: FilterGroupDef[] = [
  {
    id: 'subcategory',
    label: 'Категорія',
    options: ['Кулони знаки зодіаку', 'Хрестики та ладанки'],
  },
  {
    id: 'brand',
    label: 'Виробник',
    options: ['Fallon', 'Xuping'],
  },
  {
    id: 'stoneColor',
    label: 'Колір вставки',
    options: [
      'білий',
      'чорний',
      'червоний',
      'жовтий',
      'зелений',
      'голубий',
      'фіолетовий',
      'розовий',
      'мультиколір',
      'синій',
      'коричневий',
      'перлина',
    ],
  },
  {
    id: 'platingColor',
    label: 'Колір позолоти',
    options: ['Золотий', 'Жовтий', 'Білий'],
  },
];

const CHAINS_FILTERS: FilterGroupDef[] = [
  {
    id: 'subcategory',
    label: 'Категорія',
    options: ['Каучукові шнурки, ланцюжки'],
  },
  {
    id: 'chainLength',
    label: 'Довжина ланцюжка',
    options: [
      '350мм',
      '400мм',
      '440мм',
      '450мм',
      '460мм',
      '480мм',
      '500мм',
      '550мм',
      '600мм',
      '620мм',
      '700мм',
    ],
  },
  {
    id: 'brand',
    label: 'Виробник',
    options: ['Fallon', 'Xuping', 'BR Jewelry'],
  },
  {
    id: 'platingColor',
    label: 'Колір позолоти',
    options: ['Золотий', 'Білий'],
  },
];

const BROOCH_FILTERS: FilterGroupDef[] = [
  {
    id: 'brand',
    label: 'Виробник',
    options: ['Xuping', 'Китай'],
  },
  {
    id: 'stoneColor',
    label: 'Колір вставки',
    options: ['білий', 'жовтий'],
  },
  {
    id: 'platingColor',
    label: 'Колір позолоти',
    options: ['Золотий'],
  },
];

export function isBroochGroup(group: StorefrontGroup | null): boolean {
  if (!group) return false;
  const hay = `${group.id} ${group.title}`.toLowerCase();
  return hay.includes('brooch') || hay.includes('брош');
}

export function getFilterGroupsForSelection(
  selectedGroup: StorefrontGroup | null
): FilterGroupDef[] {
  if (!selectedGroup) return [];
  if (isBroochGroup(selectedGroup)) return BROOCH_FILTERS;

  const cat: ProductCategory | null = selectedGroup.builtInCategory;
  switch (cat) {
    case 'RINGS':
      return RINGS_FILTERS;
    case 'EARRINGS':
      return EARRINGS_FILTERS;
    case 'PENDANTS':
      return PENDANTS_FILTERS;
    case 'CHAINS':
      return CHAINS_FILTERS;
    default:
      return [];
  }
}

/** Normalizes ring size: "16.5" -> "16,5", "16.0" -> "16" */
export function normalizeRingSize(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  const num = Number(cleaned);
  if (Number.isFinite(num) && num > 0) {
    if (Number.isInteger(num)) return String(num);
    return String(num).replace('.', ',');
  }
  return raw.trim().replace('.', ',');
}

/** Parses chain lengths: "45 см" -> "450мм", "450 мм" -> "450мм" */
export function extractChainLengthsMm(product: CatalogProduct): Set<string> {
  const found = new Set<string>();
  if (product.lengthCm > 0) {
    found.add(`${Math.round(product.lengthCm * 10)}мм`);
  }
  if (product.arContract?.categoryConfig?.chainLengthCm > 0) {
    found.add(`${Math.round(product.arContract.categoryConfig.chainLengthCm * 10)}мм`);
  }

  const corpus = [
    ...product.sizes,
    product.name,
    product.description,
  ].join(' ');

  const cmRegex = /(\d{2}(?:[.,]\d)?)\s*(?:см|cm)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = cmRegex.exec(corpus)) !== null) {
    const val = Number(m[1].replace(',', '.'));
    if (Number.isFinite(val) && val >= 20 && val <= 100) {
      found.add(`${Math.round(val * 10)}мм`);
    }
  }

  const mmRegex = /(\d{3})\s*(?:мм|mm)\b/gi;
  while ((m = mmRegex.exec(corpus)) !== null) {
    found.add(`${m[1]}мм`);
  }

  return found;
}

const STONE_COLOR_SYNONYMS: Record<string, string[]> = {
  білий: ['білий', 'белый', 'біл', 'бел', 'white', 'прозор', 'прозрач', 'кристал', 'diamond'],
  чорний: ['чорний', 'черный', 'чорн', 'черн', 'black', 'онікс', 'оникс'],
  червоний: ['червоний', 'красный', 'рубін', 'рубин', 'ruby', 'red', 'гранат', 'бордов'],
  жовтий: ['жовтий', 'желтый', 'жёлтый', 'цитрин', 'citrine', 'yellow', 'янтар', 'бурштин'],
  зелений: ['зелений', 'зеленый', 'зелёный', 'смарагд', 'изумруд', 'emerald', 'green'],
  'світло зелений': ['світло зелений', 'светло зелен', 'світло-зелен', 'салатов', 'хризоліт', 'peridot'],
  голубий: ['голубий', 'голубой', 'блакитн', 'аквамарин', 'топаз', 'sky', 'light blue'],
  фіолетовий: ['фіолетовий', 'фиолетовый', 'аметист', 'violet', 'purple'],
  ліловий: ['ліловий', 'лиловый', 'сиренев', 'бузков', 'lilac'],
  розовий: ['розовий', 'розовый', 'рожев', 'pink', 'rose'],
  шампань: ['шампань', 'champagne', 'бежев'],
  'мультіколор світлий': ['мультіколор світлий', 'мультиколор светлый', 'світлий мульти'],
  мультиколір: ['мультиколір', 'мультиколор', 'мультіколор', 'різнокольоров', 'разноцвет', 'multicolor'],
  синій: ['синій', 'синий', 'сапфір', 'сапфир', 'sapphire', 'blue'],
  коричневий: ['коричневий', 'коричневый', 'раухтопаз', 'brown', 'шоколад', 'кавов'],
  бірюзовий: ['бірюзовий', 'бирюзовый', 'бірюза', 'бирюза', 'turquoise'],
  перлина: ['перлина', 'перли', 'жемчуг', 'жемчуж', 'pearl'],
};

function matchesBrand(product: CatalogProduct, option: string): boolean {
  const hay = `${product.collection} ${product.name} ${product.description}`.toLowerCase();
  const opt = option.toLowerCase();
  if (opt === 'fallon') return hay.includes('fallon') || hay.includes('фаллон');
  if (opt === 'xuping') return hay.includes('xuping') || hay.includes('ксюпінг') || hay.includes('ксюпинг');
  if (opt === 'br jewelry') return hay.includes('br jewelry') || hay.includes('br-jewelry');
  if (opt === 'китай') return hay.includes('китай') || hay.includes('china');
  return hay.includes(opt);
}

function matchesPlatingColor(product: CatalogProduct, option: string): boolean {
  const hay = `${product.name} ${product.description} ${product.collection}`.toLowerCase();
  switch (option) {
    case 'Золотий':
      return (
        product.defaultMetal === 'YELLOW_GOLD_585' ||
        hay.includes('позолот') ||
        hay.includes('золотий') ||
        hay.includes('золотой') ||
        hay.includes('18k') ||
        hay.includes('585')
      );
    case 'Рожевий':
      return (
        product.defaultMetal === 'ROSE_GOLD_585' ||
        hay.includes('рожев') ||
        hay.includes('розов') ||
        hay.includes('позолота ро') ||
        hay.includes('rose')
      );
    case 'Жовтий':
      return (
        product.defaultMetal === 'YELLOW_GOLD_585' ||
        hay.includes('жовт') ||
        hay.includes('желт') ||
        hay.includes('жёлт') ||
        hay.includes('yellow')
      );
    case 'Білий':
      return (
        product.defaultMetal === 'WHITE_GOLD_750' ||
        product.defaultMetal === 'SILVER_925' ||
        product.defaultMetal === 'PLATINUM_950' ||
        hay.includes('родій') ||
        hay.includes('родий') ||
        hay.includes('біл') ||
        hay.includes('бел') ||
        hay.includes('срібл') ||
        hay.includes('серебр')
      );
    default:
      return hay.includes(option.toLowerCase());
  }
}

function matchesStoneColor(product: CatalogProduct, option: string): boolean {
  const hay = `${product.name} ${product.description} ${product.collection} ${product.gemstone}`.toLowerCase();
  if (option === 'перлина' && product.gemstone === 'PEARL') return true;
  if (option === 'зелений' && product.gemstone === 'EMERALD') return true;
  if (option === 'синій' && product.gemstone === 'SAPPHIRE') return true;
  if (option === 'червоний' && product.gemstone === 'RUBY') return true;
  if (option === 'жовтий' && product.gemstone === 'CITRINE') return true;
  if (option === 'білий' && product.gemstone === 'DIAMOND') return true;

  const synonyms = STONE_COLOR_SYNONYMS[option] ?? [option.toLowerCase()];
  return synonyms.some((term) => hay.includes(term));
}

function matchesSubcategory(product: CatalogProduct, option: string): boolean {
  const hay = `${product.name} ${product.description} ${product.collection} ${product.silhouette} ${product.arContract?.categoryConfig?.earringStyle ?? ''}`.toLowerCase();
  switch (option) {
    case 'Сережки-гвоздики':
      return (
        hay.includes('гвозд') ||
        hay.includes('пусет') ||
        hay.includes('stud')
      );
    case 'Сережки-кільця та конго':
      return (
        hay.includes('конго') ||
        hay.includes('кільц') ||
        hay.includes('кольц') ||
        hay.includes('hoop')
      );
    case 'Сережки з перлами':
      return (
        product.gemstone === 'PEARL' ||
        hay.includes('перл') ||
        hay.includes('жемчуг') ||
        hay.includes('pearl')
      );
    case 'Сережки Xuping':
      return hay.includes('xuping') || hay.includes('ксюп');
    case 'Кулони знаки зодіаку':
      return (
        hay.includes('зодіак') ||
        hay.includes('зодиак') ||
        hay.includes('zodiac')
      );
    case 'Хрестики та ладанки':
      return (
        hay.includes('хрест') ||
        hay.includes('крест') ||
        hay.includes('ладанк') ||
        hay.includes('cross')
      );
    case 'Каучукові шнурки, ланцюжки':
      return (
        hay.includes('каучук') ||
        hay.includes('шнур') ||
        hay.includes('ланцюж') ||
        hay.includes('цепоч') ||
        product.category === 'CHAINS'
      );
    default:
      return hay.includes(option.toLowerCase());
  }
}

export function productMatchesOption(
  product: CatalogProduct,
  groupId: string,
  option: string
): boolean {
  switch (groupId) {
    case 'brand':
      return matchesBrand(product, option);
    case 'stoneColor':
      return matchesStoneColor(product, option);
    case 'ringSize': {
      const target = normalizeRingSize(option);
      return product.sizes.some((s) => normalizeRingSize(s) === target);
    }
    case 'chainLength': {
      const lengths = extractChainLengthsMm(product);
      return lengths.has(option);
    }
    case 'platingColor':
      return matchesPlatingColor(product, option);
    case 'subcategory':
      return matchesSubcategory(product, option);
    default:
      return false;
  }
}

export function matchesFacetSelection(
  product: CatalogProduct,
  selection: ActiveFacetSelection,
  excludeGroupId?: string
): boolean {
  for (const [groupId, selectedOptions] of Object.entries(selection)) {
    if (groupId === excludeGroupId || selectedOptions.length === 0) continue;
    const matchesGroup = selectedOptions.some((opt) =>
      productMatchesOption(product, groupId, opt)
    );
    if (!matchesGroup) return false;
  }
  return true;
}

/**
 * Disjunctive facet counts:
 * - OR within the same group
 * - AND across different groups
 * - Options with 0 matches are retained
 */
export function computeDisjunctiveFacetCounts(
  baseProducts: CatalogProduct[],
  filterGroups: FilterGroupDef[],
  selection: ActiveFacetSelection
): Record<string, Record<string, number>> {
  const counts: Record<string, Record<string, number>> = {};

  for (const group of filterGroups) {
    counts[group.id] = {};
    const eligible = baseProducts.filter((p) =>
      matchesFacetSelection(p, selection, group.id)
    );
    for (const option of group.options) {
      let c = 0;
      for (const product of eligible) {
        if (productMatchesOption(product, group.id, option)) c++;
      }
      counts[group.id][option] = c;
    }
  }

  return counts;
}
