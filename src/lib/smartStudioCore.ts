import { AppLanguage, CatalogProduct, GemstoneType, MetalType, ProductCategory } from '../types/jewelry';
import { createDefaultArContract } from './firestoreService';
import {
  BuiltInStudioCategorySlug,
  getCategoryDisplayName,
  getDictionaryEntryLabel,
  resolveBuiltInTemplateSlug,
  SmartDictionaryEntry,
  StudioCategorySlug,
} from './smartStudioDictionaries';

import {
  ArHashInput,
  ArSourceMode,
  computeArApprovalHash,
  computeAvailableQty,
  DEFAULT_SIDE_CALIBRATION,
  EarringPairConfig,
  isDurableHttpMediaUrl,
  isSideAwareCategory,
  isTemporaryDraftSku,
  isValidStudioCategorySlug,
  requiredArSides,
  StudioSideCalibration,
} from './smartStudioPersistence';

export type { ArHashInput, ArSourceMode, EarringPairConfig, StudioSideCalibration };
export {
  computeArApprovalHash,
  computeAvailableQty,
  DEFAULT_SIDE_CALIBRATION,
  isDurableHttpMediaUrl,
  isSideAwareCategory,
  isTemporaryDraftSku,
  isValidStudioCategorySlug,
  requiredArSides,
};

export type StudioStepId = 1 | 2 | 3 | 4 | 5 | 6;

export type PublicationStatus = 'draft' | 'published';

export type RingSizeMode = 'fixed' | 'adjustable' | 'universal';

export type LengthAdjustMode =
  | 'fixed'
  | 'extension'
  | 'sliding'
  | 'drawstring'
  | 'positions'
  | 'universal';

export type PendantAttachmentType =
  | 'bail'
  | 'fixed_chain'
  | 'slide'
  | 'clip'
  | 'unspecified';

export interface ArQualityChecklistState {
  correctShape: boolean;
  stoneAndDetailFidelity: boolean;
  colorsAndSharpness: boolean;
  cleanTransparency: boolean;
  physicalScale: boolean;
  naturalPlacement: boolean;
  leftRightOrientation: boolean;
}

export const EMPTY_AR_CHECKLIST: ArQualityChecklistState = {
  correctShape: false,
  stoneAndDetailFidelity: false,
  colorsAndSharpness: false,
  cleanTransparency: false,
  physicalScale: false,
  naturalPlacement: false,
  leftRightOrientation: false,
};

export type RingSizingStandard = 'standard_diameter' | 'supplier_table';

export interface RingSizeReferenceRow {
  sizeLabel: string;
  diameterMm: number;
  circumferenceMm: number;
}

export const RING_STANDARD_CHART: RingSizeReferenceRow[] = [
  { sizeLabel: '15', diameterMm: 15.0, circumferenceMm: 47.1 },
  { sizeLabel: '15.5', diameterMm: 15.5, circumferenceMm: 48.7 },
  { sizeLabel: '16', diameterMm: 16.0, circumferenceMm: 50.3 },
  { sizeLabel: '16.5', diameterMm: 16.5, circumferenceMm: 51.8 },
  { sizeLabel: '17', diameterMm: 17.0, circumferenceMm: 53.4 },
  { sizeLabel: '17.5', diameterMm: 17.5, circumferenceMm: 55.0 },
  { sizeLabel: '18', diameterMm: 18.0, circumferenceMm: 56.5 },
  { sizeLabel: '18.5', diameterMm: 18.5, circumferenceMm: 58.1 },
  { sizeLabel: '19', diameterMm: 19.0, circumferenceMm: 59.7 },
  { sizeLabel: '19.5', diameterMm: 19.5, circumferenceMm: 61.3 },
  { sizeLabel: '20', diameterMm: 20.0, circumferenceMm: 62.8 },
  { sizeLabel: '20.5', diameterMm: 20.5, circumferenceMm: 64.4 },
  { sizeLabel: '21', diameterMm: 21.0, circumferenceMm: 66.0 },
  { sizeLabel: '22', diameterMm: 22.0, circumferenceMm: 69.1 },
];

export const RING_SUPPLIER_TABLE: RingSizeReferenceRow[] = [
  { sizeLabel: '15', diameterMm: 15.7, circumferenceMm: 49.3 },
  { sizeLabel: '16', diameterMm: 16.5, circumferenceMm: 51.8 },
  { sizeLabel: '17', diameterMm: 17.3, circumferenceMm: 54.4 },
  { sizeLabel: '18', diameterMm: 18.1, circumferenceMm: 57.0 },
  { sizeLabel: '19', diameterMm: 19.0, circumferenceMm: 59.7 },
  { sizeLabel: '20', diameterMm: 19.8, circumferenceMm: 62.2 },
  { sizeLabel: '21', diameterMm: 20.6, circumferenceMm: 64.8 },
  { sizeLabel: '22', diameterMm: 21.5, circumferenceMm: 67.5 },
];

export const RING_FIXED_DIAMETER_CHIPS = [
  '15',
  '15.5',
  '16',
  '16.5',
  '17',
  '17.5',
  '18',
  '18.5',
  '19',
  '19.5',
  '20',
  '20.5',
  '21',
  '21.5',
  '22',
] as const;

/**
 * Formats commercial ring size labels cleanly for customer UI:
 * strips diameter prefixes (Ø, діаметр, диаметр) and mm/мм suffixes so
 * customers see clean commercial labels like "16", "16.5", "16–18", or "Універсальний".
 */
export function formatCustomerRingSizeLabel(raw: string, lang: AppLanguage): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return lang === 'UA' ? 'Універсальний' : 'Универсальный';
  if (/^(universal|універсальн|универсальн)/i.test(trimmed)) {
    return lang === 'UA' ? 'Універсальний' : 'Универсальный';
  }
  const cleaned = trimmed
    .replace(/^(?:ø|Ø|диаметр|діаметр|diameter|розмір|размер|size)\s*[:.]?\s*/i, '')
    .replace(/\s*(?:мм|mm)(?![а-яА-ЯіІїЇєЄґҐa-zA-Z])/gi, '')
    .replace(/\s*[-–—]\s*/g, '–')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || trimmed;
}

export const PAIR_CONFIG_OPTIONS: Array<{
  value: EarringPairConfig;
  ua: string;
  ru: string;
  en: string;
}> = [
  { value: 'identical_pair', ua: 'Однакова пара', ru: 'Одинаковая пара', en: 'Identical pair' },
  { value: 'mirrored_pair', ua: 'Дзеркальна пара', ru: 'Зеркальная пара', en: 'Mirrored pair' },
  { value: 'asymmetric_pair', ua: 'Асиметрична пара', ru: 'Асимметричная пара', en: 'Asymmetric pair' },
  { value: 'left_only', ua: 'Лише ліва', ru: 'Только левая', en: 'Left only' },
  { value: 'right_only', ua: 'Лише права', ru: 'Только правая', en: 'Right only' },
  { value: 'universal_single', ua: 'Універсальна одиночна', ru: 'Универсальная одиночная', en: 'Universal single' },
];

export const PENDANT_ATTACHMENT_OPTIONS: Array<{
  value: PendantAttachmentType;
  ua: string;
  ru: string;
  en: string;
}> = [
  { value: 'bail', ua: 'Вушко (бейл)', ru: 'Ушко (бейл)', en: 'Bail' },
  { value: 'slide', ua: 'Прихований отвір', ru: 'Скрытое отверстие', en: 'Slide opening' },
  { value: 'clip', ua: 'Кліп-карабін', ru: 'Клип-карабин', en: 'Clip-on' },
  { value: 'fixed_chain', ua: 'Закріплена на ланцюжку', ru: 'Закреплена на цепочке', en: 'Fixed on chain' },
  { value: 'unspecified', ua: 'Не вказано', ru: 'Не указано', en: 'Not specified' },
];

export const STUDIO_STEPS: Array<{
  id: StudioStepId;
  ua: string;
  ru: string;
  en: string;
  shortUa: string;
  shortRu: string;
}> = [
  { id: 1, ua: 'Інформація про товар', ru: 'Информация о товаре', en: 'Product info', shortUa: '1. Інфо', shortRu: '1. Инфо' },
  { id: 2, ua: 'Фотографії товару', ru: 'Фотографии товара', en: 'Photos', shortUa: '2. Фото', shortRu: '2. Фото' },
  { id: 3, ua: 'Характеристики', ru: 'Характеристики', en: 'Specs', shortUa: '3. Параметри', shortRu: '3. Параметры' },
  { id: 4, ua: 'AR Asset Studio', ru: 'AR Asset Studio', en: 'AR Studio', shortUa: '4. AR', shortRu: '4. AR' },
  { id: 5, ua: 'Розміри, ціни та опис', ru: 'Размеры, цены и описание', en: 'Sizes & prices', shortUa: '5. Ціни/Опис', shortRu: '5. Цены/Опис' },
  { id: 6, ua: 'Перегляд і публікація', ru: 'Предпросмотр и публикация', en: 'Preview & publish', shortUa: '6. Публікація', shortRu: '6. Публикация' },
];

export const CATEGORY_PHOTO_GUIDES: Record<
  BuiltInStudioCategorySlug,
  { ua: string[]; ru: string[]; en: string[] }
> = {
  bracelet: {
    ua: [
      'Покажіть увесь браслет повністю.',
      'Усі декоративні ланки мають бути добре видимі.',
      'Уникайте спотворення перспективи та перекриття ланок.',
      'Зберігайте реальну послідовність декоративних елементів.',
      'Нейтральний рівний фон, різкий фокус, м’яке світло.',
    ],
    ru: [
      'Покажите весь браслет целиком.',
      'Все декоративные звенья должны быть чётко видны.',
      'Избегайте искажения перспективы и перекрытия звеньев.',
      'Сохраняйте реальную последовательность декоративных элементов.',
      'Нейтральный ровный фон, резкий фокус, мягкий свет.',
    ],
    en: [
      'Show the complete bracelet.',
      'Keep all decorative links visible.',
      'Avoid perspective distortion and overlapping links.',
      'Preserve the exact sequence of decorative elements.',
      'Neutral background, sharp focus, even lighting.',
    ],
  },
  anklet: {
    ua: [
      'Покажіть увесь браслет на ногу по довжині з подовжувачем (якщо є).',
      'Нейтральний рівний фон, різкий фокус, м’яке світло.',
    ],
    ru: [
      'Покажите весь браслет на ногу по длине с удлинителем (если есть).',
      'Нейтральный ровный фон, резкий фокус, мягкий свет.',
    ],
    en: [
      'Show the full anklet including extender chain if present.',
      'Neutral background, sharp focus, even lighting.',
    ],
  },
  earrings: {
    ua: [
      'Сфотографуйте обидві сережки окремо, якщо їхній дизайн відрізняється.',
      'Покажіть лицьовий бік та за потреби механізм фіксації.',
      'Нейтральний фон, без тіней і відблисків.',
    ],
    ru: [
      'Сфотографируйте обе серьги отдельно, если их дизайн отличается.',
      'Покажите лицевую сторону и при необходимости механизм фиксации.',
      'Нейтральный фон, без резких теней и бликов.',
    ],
    en: [
      'Photograph both earrings separately when designs differ.',
      'Show the front and fastening mechanism when useful.',
      'Neutral background, even lighting.',
    ],
  },
  ring: {
    ua: [
      'Додайте вигляд спереду та збоку на нейтральному фоні.',
      'Чіткий фокус на оправі та вставках без жорстких відблисків.',
    ],
    ru: [
      'Добавьте вид спереди и сбоку на нейтральном фоне.',
      'Чёткий фокус на оправе и вставках без жёстких бликов.',
    ],
    en: [
      'Provide front and side views on a neutral background.',
      'Keep sharp focus on the setting and stones.',
    ],
  },
  chain: {
    ua: [
      'Покажіть увесь ланцюжок, плетіння та механізм регулювання довжини.',
      'Викладайте рівно без перекручування ланок.',
      'Нейтральний світлий фон і рівномірне освітлення.',
    ],
    ru: [
      'Покажите всю цепочку, плетение и механизм регулировки длины.',
      'Выкладывайте ровно без перекручивания звеньев.',
      'Нейтральный светлый фон и равномерное освещение.',
    ],
    en: [
      'Show the complete chain, weave, and adjustment mechanism.',
      'Lay flat without twisting links.',
      'Neutral background and even lighting.',
    ],
  },
  pendant: {
    ua: [
      'Покажіть лицьову сторону кулона та точку кріплення (вушко/бейл).',
      'Якщо в комплекті є ланцюжок — додайте фото разом із ним.',
      'Рівномірне світло без засвітів.',
    ],
    ru: [
      'Покажите лицевую сторону кулона и точку крепления (ушко/бейл).',
      'Если в комплекте идёт цепочка — добавьте фото вместе с ней.',
      'Равномерный свет без засветов.',
    ],
    en: [
      'Show the pendant front and attachment point.',
      'Neutral background and even lighting.',
    ],
  },
  cross: {
    ua: [
      'Покажіть лицьову сторону хрестика та вушко кріплення прямо без нахилу.',
      'Рівномірне світло на нейтральному фоні.',
    ],
    ru: [
      'Покажите лицевую сторону крестика и ушко крепления прямо без наклона.',
      'Равномерный свет на нейтральном фоне.',
    ],
    en: [
      'Show the front of the cross and bail straight-on.',
      'Even light on a neutral background.',
    ],
  },
  brooch: {
    ua: [
      'Покажіть лицьову частину та задній механізм кріплення (шпилька/магніт).',
      'Знімайте прямо без сильного кута нахилу.',
    ],
    ru: [
      'Покажите лицевую часть и задний механизм крепления (булавка/магнит).',
      'Снимайте прямо без сильного угла наклона.',
    ],
    en: [
      'Show the front and rear fastening mechanism.',
      'Shoot straight-on with neutral background.',
    ],
  },
  cuff: {
    ua: [
      'Покажіть форму кафа, зону кріплення та потрібну орієнтацію (лівий/правий).',
      'Виразний контур на нейтральному фоні.',
    ],
    ru: [
      'Покажите форму каффа, зону крепления и нужную ориентацию (левый/правый).',
      'Чёткий контур на нейтральном фоне.',
    ],
    en: [
      'Show cuff shape, attachment area, and side orientation.',
      'Clear contour on neutral background.',
    ],
  },
  set: {
    ua: [
      'Покажіть усі предмети комплекту разом та, за можливості, ключові деталі великим планом.',
      'Нейтральний фон і рівномірне освітлення.',
    ],
    ru: [
      'Покажите все предметы комплекта вместе и, по возможности, ключевые детали крупным планом.',
      'Нейтральный фон и равномерное освещение.',
    ],
    en: [
      'Show all items of the set together and key details close-up.',
      'Neutral background and even lighting.',
    ],
  },
};

export interface CategoryArProfile {
  zoneUa: string;
  zoneRu: string;
  liveArSupported: boolean;
  noteUa: string;
  noteRu: string;
}

export const CATEGORY_AR_PROFILES: Record<BuiltInStudioCategorySlug, CategoryArProfile> = {
  bracelet: {
    zoneUa: 'Зап’ястя (3D / Live AR)',
    zoneRu: 'Запястье (3D / Live AR)',
    liveArSupported: true,
    noteUa: 'Негенеративна підготовка: використовується оригінальне фото виробу без AI-перемальовування.',
    noteRu: 'Негенеративная подготовка: используется оригинальное фото изделия без AI-перерисовки.',
  },
  earrings: {
    zoneUa: 'Ліве та праве вухо (Live AR)',
    zoneRu: 'Левое и правое ухо (Live AR)',
    liveArSupported: true,
    noteUa: 'Підтримуються окремі або спільні прозорі PNG для лівого та правого вуха.',
    noteRu: 'Поддерживаются отдельные или общие прозрачные PNG для левого и правого уха.',
  },
  ring: {
    zoneUa: 'Палець (3D / Live AR)',
    zoneRu: 'Палец (3D / Live AR)',
    liveArSupported: true,
    noteUa: 'Орієнтир посадки на пальці з урахуванням обраного розміру та калібрування.',
    noteRu: 'Ориентир посадки на пальце с учётом выбранного размера и калибровки.',
  },
  chain: {
    zoneUa: 'Шия та зона декольте (Live AR)',
    zoneRu: 'Шея и зона декольте (Live AR)',
    liveArSupported: true,
    noteUa: 'Відображення прозорого активу ланцюжка з налаштуванням масштабу та посадки.',
    noteRu: 'Отображение прозрачного актива цепочки с настройкой масштаба и посадки.',
  },
  pendant: {
    zoneUa: 'Точка підвісу та орієнтація (Live AR)',
    zoneRu: 'Точка подвеса и ориентация (Live AR)',
    liveArSupported: true,
    noteUa: 'Якір кріплення вирівнюється по вушку кулона.',
    noteRu: 'Якорь крепления выравнивается по ушку кулона.',
  },
  cross: {
    zoneUa: 'Точка підвісу (Live AR)',
    zoneRu: 'Точка подвеса (Live AR)',
    liveArSupported: true,
    noteUa: 'Якір кріплення вирівнюється по вушку хрестика.',
    noteRu: 'Якорь крепления выравнивается по ушку крестика.',
  },
  brooch: {
    zoneUa: 'Посадка на одязі (прев’ю)',
    zoneRu: 'Посадка на одежде (превью)',
    liveArSupported: false,
    noteUa: 'Автотрекінг одягу не підтримується в Live AR — доступне прев’ю прозорого активу.',
    noteRu: 'Автотрекинг одежды не поддерживается в Live AR — доступно превью прозрачного актива.',
  },
  cuff: {
    zoneUa: 'Хрящ вуха і сторона (прев’ю)',
    zoneRu: 'Хрящ уха и сторона (превью)',
    liveArSupported: false,
    noteUa: 'Окремий трекінг хряща недоступний у Live AR — доступні маска, сторона та прев’ю.',
    noteRu: 'Отдельный трекинг хряща недоступен в Live AR — доступны маска, сторона и превью.',
  },
  anklet: {
    zoneUa: 'Щиколотка (прев’ю)',
    zoneRu: 'Щиколотка (превью)',
    liveArSupported: false,
    noteUa: 'Live AR-трекінг щиколотки наразі не підтримується — доступне прев’ю прозорого активу.',
    noteRu: 'Live AR-трекинг щиколотки пока не поддерживается — доступно превью прозрачного актива.',
  },
  set: {
    zoneUa: 'Комплект (прев’ю)',
    zoneRu: 'Комплект (превью)',
    liveArSupported: false,
    noteUa: 'Для комплектів доступне прев’ю прозорого активу без одночасного трекінгу кількох зон.',
    noteRu: 'Для комплектов доступно превью прозрачного актива без одновременного трекинга нескольких зон.',
  },
};

export function getCategoryPhotoGuide(
  categorySlug: string,
  arCategory?: string | null
): { ua: string[]; ru: string[]; en: string[] } {
  const tpl = resolveBuiltInTemplateSlug(categorySlug, arCategory);
  return CATEGORY_PHOTO_GUIDES[tpl] ?? CATEGORY_PHOTO_GUIDES.pendant;
}

export function getCategoryArProfile(
  categorySlug: string,
  arCategory?: string | null
): CategoryArProfile {
  const s = (categorySlug || '').trim().toLowerCase();
  if (s in CATEGORY_AR_PROFILES) {
    return CATEGORY_AR_PROFILES[s as BuiltInStudioCategorySlug];
  }
  const ar = (arCategory || '').trim().toUpperCase();
  if (ar === 'BRACELETS') return CATEGORY_AR_PROFILES.bracelet;
  if (ar === 'EARRINGS') return CATEGORY_AR_PROFILES.earrings;
  if (ar === 'RINGS') return CATEGORY_AR_PROFILES.ring;
  if (ar === 'CHAINS') return CATEGORY_AR_PROFILES.chain;
  if (ar === 'PENDANTS') return CATEGORY_AR_PROFILES.pendant;
  return {
    zoneUa: 'Прев’ю прозорого активу',
    zoneRu: 'Превью прозрачного актива',
    liveArSupported: false,
    noteUa: 'Для цієї категорії Live AR не призначено — доступне прев’ю прозорого активу.',
    noteRu: 'Для этой категории Live AR не назначен — доступно превью прозрачного актива.',
  };
}

export interface StudioVariantDraft {
  localId: string;
  dbId?: string | null;
  reservedQty?: number;
  /** Tracks whether staff explicitly modified stockQty in this session; unchanged existing variants omit stock_qty on save. */
  stockDirty?: boolean;
  authoritativeStockQty?: number | null;
  isArchived?: boolean;
  label: string;
  sizeValue: string;
  retailPrice: string;
  purchasePrice: string;
  stockQty: string;
  lengthMode?: LengthAdjustMode;
  baseLengthCm?: string;
  extenderCm?: string;
  minLengthCm?: string;
  maxLengthCm?: string;
}

export interface PublicationValidationItem {
  id: string;
  ok: boolean;
  labelUa: string;
  labelRu: string;
  step: StudioStepId;
}

export function validatePublicationReadiness(params: {
  category: string;
  sku?: string;
  skuPending?: boolean;
  nameUa: string;
  nameRu: string;
  storefrontPhotoCount: number;
  variants: StudioVariantDraft[];
  hasValidPriceAndStock: boolean;
  hasDuplicateVariant: boolean;
  hasInvalidRange: boolean;
  pairConfig: EarringPairConfig | null;
  hasPrimaryArAsset: boolean;
  hasLeftArAsset: boolean;
  hasRightArAsset: boolean;
  mirroredConfirmed: boolean;
  leftMirroredFromRight: boolean;
  arChecklist: ArQualityChecklistState;
  arApprovalValid: boolean;
  approvedArHash?: string;
  currentArHash?: string;
  legacyArExempt?: boolean;
}): { canPublish: boolean; items: PublicationValidationItem[] } {
  const reqSides = requiredArSides(params.category, params.pairConfig);
  const sideAssetsOk = reqSides.needPrimary
    ? params.hasPrimaryArAsset
    : (!reqSides.needLeft || params.hasLeftArAsset) &&
      (!reqSides.needRight || params.hasRightArAsset);

  const mirrorOk =
    !params.leftMirroredFromRight ||
    (params.pairConfig === 'mirrored_pair' && params.mirroredConfirmed);

  const checklistOk =
    params.arChecklist.correctShape &&
    params.arChecklist.stoneAndDetailFidelity &&
    params.arChecklist.colorsAndSharpness &&
    params.arChecklist.cleanTransparency &&
    params.arChecklist.physicalScale &&
    params.arChecklist.naturalPlacement &&
    (!isSideAwareCategory(params.category) || params.arChecklist.leftRightOrientation);

  const hashExplicitlyValid =
    params.approvedArHash !== undefined && params.currentArHash !== undefined
      ? Boolean(params.approvedArHash.trim()) &&
        params.approvedArHash.trim() === params.currentArHash.trim()
      : params.arApprovalValid;

  const isLegacyExempt = params.legacyArExempt === true;
  const arReadyNow = sideAssetsOk && mirrorOk && checklistOk && params.arApprovalValid && hashExplicitlyValid;

  const skuFinalized =
    !params.skuPending &&
    (params.sku === undefined || (params.sku.trim().length > 0 && !isTemporaryDraftSku(params.sku)));

  const items: PublicationValidationItem[] = [
    {
      id: 'category',
      ok: params.category.trim().length > 0,
      labelUa: 'Обрано категорію товару',
      labelRu: 'Выбрана категория товара',
      step: 1,
    },
    ...(skuFinalized
      ? []
      : [
          {
            id: 'sku_finalized',
            ok: false,
            labelUa: 'Артикул SKU ще не сформовано (потрібне з’єднання з каталогом)',
            labelRu: 'Артикул SKU ещё не сформирован (нужна связь с каталогом)',
            step: 1 as StudioStepId,
          },
        ]),
    {
      id: 'names_bilingual',
      ok: params.nameUa.trim().length >= 2 && params.nameRu.trim().length >= 2,
      labelUa: 'Заповнено українську та російську назви',
      labelRu: 'Заполнены украинское и русское названия',
      step: 1,
    },
    {
      id: 'photos',
      ok: params.storefrontPhotoCount > 0,
      labelUa: 'Завантажено щонайменше 1 фото вітрини (до 5)',
      labelRu: 'Загружено минимум 1 фото витрины (до 5)',
      step: 2,
    },
    {
      id: 'price_inventory',
      ok:
        params.variants.length > 0 &&
        params.hasValidPriceAndStock &&
        !params.hasDuplicateVariant &&
        !params.hasInvalidRange,
      labelUa: 'Коректні розміри, ціни, діапазони та залишки',
      labelRu: 'Корректны размеры, цены, диапазоны и остатки',
      step: 5,
    },
    {
      id: 'ar_assets',
      ok: (sideAssetsOk && mirrorOk) || isLegacyExempt,
      labelUa:
        isLegacyExempt && !(sideAssetsOk && mirrorOk)
          ? 'Опубліковано без AR (перехідний дозвіл для існуючого товару — AR можна додати пізніше)'
          : isSideAwareCategory(params.category)
            ? 'Підготовлено необхідні AR-активи (лівий / правий або спільний)'
            : 'Підготовлено прозорий AR-актив товару',
      labelRu:
        isLegacyExempt && !(sideAssetsOk && mirrorOk)
          ? 'Опубликовано без AR (переходное разрешение для существующего товара — AR можно добавить позже)'
          : isSideAwareCategory(params.category)
            ? 'Подготовлены необходимые AR-активы (левый / правый или общий)'
            : 'Подготовлен прозрачный AR-актив товара',
      step: 4,
    },
    {
      id: 'ar_approval',
      ok: arReadyNow || isLegacyExempt,
      labelUa:
        isLegacyExempt && !arReadyNow
          ? 'Підтвердження AR не обов’язкове для оновлення цього товару; після підтвердження AR перехідний статус зніметься'
          : 'Підтверджено перевірку якості актуального AR-активу',
      labelRu:
        isLegacyExempt && !arReadyNow
          ? 'Подтверждение AR не обязательно для обновления этого товара; после подтверждения AR переходный статус снимется'
          : 'Подтверждена проверка качества актуального AR-актива',
      step: 4,
    },
  ];

  return {
    canPublish: items.every((i) => i.ok),
    items,
  };
}

/**
 * Generates deterministic bilingual product names using ONLY verified entered facts.
 * Never invents materials, gemstones, brands, or physical properties.
 */
export function generateSmartProductNames(params: {
  category: string;
  categoryLabelUa?: string;
  categoryLabelRu?: string;
  construction?: SmartDictionaryEntry | null;
  coating?: SmartDictionaryEntry | null;
  stone?: SmartDictionaryEntry | null;
}): { nameUa: string; nameRu: string } {
  const catBaseUa: Record<string, string> = {
    bracelet: 'Браслет',
    anklet: 'Браслет на ногу',
    earrings: 'Сережки',
    ring: 'Каблучка',
    chain: 'Ланцюжок',
    pendant: 'Кулон',
    cross: 'Хрестик',
    brooch: 'Брошка',
    cuff: 'Каф',
    set: 'Комплект прикрас',
  };
  const catBaseRu: Record<string, string> = {
    bracelet: 'Браслет',
    anklet: 'Браслет на ногу',
    earrings: 'Серьги',
    ring: 'Кольцо',
    chain: 'Цепочка',
    pendant: 'Кулон',
    cross: 'Крестик',
    brooch: 'Брошь',
    cuff: 'Кафф',
    set: 'Комплект украшений',
  };

  const partsUa = [
    catBaseUa[params.category] || params.categoryLabelUa || getCategoryDisplayName(params.category, 'UA'),
  ];
  const partsRu = [
    catBaseRu[params.category] || params.categoryLabelRu || getCategoryDisplayName(params.category, 'RU'),
  ];

  if (params.construction && params.construction.internalCode !== 'unknown') {
    partsUa.push(params.construction.nameUa.toLowerCase());
    partsRu.push(params.construction.nameRu.toLowerCase());
  }
  if (params.stone && params.stone.internalCode !== 'no_stone' && params.stone.internalCode !== 'unknown') {
    partsUa.push(`— ${params.stone.nameUa.toLowerCase()}`);
    partsRu.push(`— ${params.stone.nameRu.toLowerCase()}`);
  }
  if (params.coating && params.coating.internalCode !== 'unknown') {
    partsUa.push(params.coating.nameUa);
    partsRu.push(params.coating.nameRu);
  }

  return {
    nameUa: partsUa.join(' ').replace(/\s+/g, ' ').trim(),
    nameRu: partsRu.join(' ').replace(/\s+/g, ' ').trim(),
  };
}

/**
 * Deterministic factual commercial bilingual description generator (zero AI API calls).
 * Includes ONLY verified entered characteristics; NEVER includes available ring sizes,
 * stock quantities, purchase cost, markup, or unsupported medical/material claims.
 */
export function generateSmartProductDescriptions(params: {
  category: string;
  nameUa: string;
  nameRu: string;
  construction?: SmartDictionaryEntry | null;
  material?: SmartDictionaryEntry | null;
  coating?: SmartDictionaryEntry | null;
  stone?: SmartDictionaryEntry | null;
  colorLabelsUa?: string[];
  colorLabelsRu?: string[];
  clasp?: SmartDictionaryEntry | null;
  fastening?: SmartDictionaryEntry | null;
  widthMm?: string;
  heightMm?: string;
  externalDiameterMm?: string;
  internalDiameterMm?: string;
  bailSizeMm?: string;
  weightG?: string;
  lengthSummaryUa?: string;
  lengthSummaryRu?: string;
  ringSummaryUa?: string;
  ringSummaryRu?: string;
  pendantIncludesChain?: boolean;
}): { descriptionUa: string; descriptionRu: string } {
  const ua: string[] = [];
  const ru: string[] = [];

  // Lead sentence combining verified name + material + coating cleanly
  const leadPartsUa: string[] = [];
  const leadPartsRu: string[] = [];
  if (params.nameUa.trim()) leadPartsUa.push(params.nameUa.trim());
  if (params.nameRu.trim()) leadPartsRu.push(params.nameRu.trim());

  const matUa = params.material && params.material.internalCode !== 'unknown' ? params.material.nameUa.toLowerCase() : '';
  const matRu = params.material && params.material.internalCode !== 'unknown' ? params.material.nameRu.toLowerCase() : '';
  const coatUa = params.coating && params.coating.internalCode !== 'unknown' ? params.coating.nameUa : '';
  const coatRu = params.coating && params.coating.internalCode !== 'unknown' ? params.coating.nameRu : '';

  if (leadPartsUa.length > 0) {
    if (matUa && coatUa) {
      ua.push(`${leadPartsUa[0]} — прикраса з основи «${matUa}» з покриттям ${coatUa}.`);
    } else if (matUa) {
      ua.push(`${leadPartsUa[0]} — прикраса, виконана з матеріалу «${matUa}».`);
    } else if (coatUa) {
      ua.push(`${leadPartsUa[0]} з декоративним покриттям ${coatUa}.`);
    } else {
      ua.push(`${leadPartsUa[0]}.`);
    }
  } else if (matUa || coatUa) {
    if (matUa && coatUa) ua.push(`Основа: ${matUa}, покриття: ${coatUa}.`);
    else if (matUa) ua.push(`Матеріал: ${matUa}.`);
    else if (coatUa) ua.push(`Покриття: ${coatUa}.`);
  }

  if (leadPartsRu.length > 0) {
    if (matRu && coatRu) {
      ru.push(`${leadPartsRu[0]} — украшение из основы «${matRu}» с покрытием ${coatRu}.`);
    } else if (matRu) {
      ru.push(`${leadPartsRu[0]} — украшение из материала «${matRu}».`);
    } else if (coatRu) {
      ru.push(`${leadPartsRu[0]} с декоративным покрытием ${coatRu}.`);
    } else {
      ru.push(`${leadPartsRu[0]}.`);
    }
  } else if (matRu || coatRu) {
    if (matRu && coatRu) ru.push(`Основа: ${matRu}, покрытие: ${coatRu}.`);
    else if (matRu) ru.push(`Материал: ${matRu}.`);
    else if (coatRu) ru.push(`Покрытие: ${coatRu}.`);
  }

  if (params.construction && params.construction.internalCode !== 'unknown') {
    ua.push(`Форма та виконання: ${params.construction.nameUa.toLowerCase()}.`);
    ru.push(`Форма и исполнение: ${params.construction.nameRu.toLowerCase()}.`);
  }

  if (params.stone && params.stone.internalCode !== 'no_stone' && params.stone.internalCode !== 'unknown') {
    const colUa = params.colorLabelsUa?.filter(Boolean).join(', ');
    const colRu = params.colorLabelsRu?.filter(Boolean).join(', ');
    ua.push(
      `Декоративна вставка: ${params.stone.nameUa.toLowerCase()}${colUa ? ` (відтінок: ${colUa.toLowerCase()})` : ''}.`
    );
    ru.push(
      `Декоративная вставка: ${params.stone.nameRu.toLowerCase()}${colRu ? ` (оттенок: ${colRu.toLowerCase()})` : ''}.`
    );
  }

  if (params.clasp && params.clasp.internalCode !== 'unknown' && params.category !== 'ring') {
    ua.push(`Застібка: ${params.clasp.nameUa.toLowerCase()}.`);
    ru.push(`Застёжка: ${params.clasp.nameRu.toLowerCase()}.`);
  }
  if (params.fastening && params.fastening.internalCode !== 'unknown' && params.category !== 'ring') {
    ua.push(`Фіксація: ${params.fastening.nameUa.toLowerCase()}.`);
    ru.push(`Фиксация: ${params.fastening.nameRu.toLowerCase()}.`);
  }
  if (params.pendantIncludesChain && (params.category === 'pendant' || params.category === 'cross')) {
    ua.push('Постачається в комплекті з ланцюжком.');
    ru.push('Поставляется в комплекте с цепочкой.');
  }

  const specUa: string[] = [];
  const specRu: string[] = [];
  if (params.category !== 'ring') {
    if (params.widthMm?.trim()) {
      specUa.push(`ширина ${params.widthMm.trim()} мм`);
      specRu.push(`ширина ${params.widthMm.trim()} мм`);
    }
    if (params.heightMm?.trim()) {
      specUa.push(`висота ${params.heightMm.trim()} мм`);
      specRu.push(`высота ${params.heightMm.trim()} мм`);
    }
    if (params.externalDiameterMm?.trim()) {
      specUa.push(`зовнішній діаметр ${params.externalDiameterMm.trim()} мм`);
      specRu.push(`внешний диаметр ${params.externalDiameterMm.trim()} мм`);
    }
    if (params.internalDiameterMm?.trim()) {
      specUa.push(`внутрішній діаметр ${params.internalDiameterMm.trim()} мм`);
      specRu.push(`внутренний диаметр ${params.internalDiameterMm.trim()} мм`);
    }
    if (params.bailSizeMm?.trim()) {
      specUa.push(`отвір вушка ${params.bailSizeMm.trim()} мм`);
      specRu.push(`отверстие ушка ${params.bailSizeMm.trim()} мм`);
    }
  }
  if (params.weightG?.trim()) {
    specUa.push(`орієнтовна вага ${params.weightG.trim()} г`);
    specRu.push(`ориентировочный вес ${params.weightG.trim()} г`);
  }
  if (specUa.length > 0) {
    ua.push(`Характеристики: ${specUa.join(', ')}.`);
    ru.push(`Характеристики: ${specRu.join(', ')}.`);
  }
  if (params.lengthSummaryUa?.trim() && params.category !== 'ring') {
    ua.push(params.lengthSummaryUa.trim());
  }
  if (params.lengthSummaryRu?.trim() && params.category !== 'ring') {
    ru.push(params.lengthSummaryRu.trim());
  }
  // For rings, NEVER list available numeric ring sizes or stock quantities;
  // only allow general non-inventory fit mode notes (e.g., universal/adjustable).
  if (params.ringSummaryUa?.trim() && !/\b1[4-9](?:[.,]5)?\b|\b2[0-2](?:[.,]5)?\b/.test(params.ringSummaryUa)) {
    ua.push(params.ringSummaryUa.trim());
  }
  if (params.ringSummaryRu?.trim() && !/\b1[4-9](?:[.,]5)?\b|\b2[0-2](?:[.,]5)?\b/.test(params.ringSummaryRu)) {
    ru.push(params.ringSummaryRu.trim());
  }

  return {
    descriptionUa: ua.join(' ').trim(),
    descriptionRu: ru.join(' ').trim(),
  };
}

function mapSlugToArCategory(slug: string): ProductCategory {
  const s = slug.toLowerCase();
  if (s === 'bracelet' || s === 'bracelets' || s === 'anklet') return 'BRACELETS';
  if (s === 'ring' || s === 'rings') return 'RINGS';
  if (s === 'chain' || s === 'chains') return 'CHAINS';
  if (s === 'pendant' || s === 'pendants' || s === 'brooch' || s === 'cross') return 'PENDANTS';
  return 'EARRINGS';
}

function mapCoatingToMetal(coatingText: string): MetalType {
  const c = coatingText.toLowerCase();
  if (c.includes('род') || c.includes('rhod') || c.includes('біл') || c.includes('бел')) return 'WHITE_GOLD_750';
  if (c.includes('роз') || c.includes('рожев') || c.includes('rose')) return 'ROSE_GOLD_585';
  if (c.includes('сріб') || c.includes('серебр') || c.includes('silver')) return 'SILVER_925';
  return 'YELLOW_GOLD_585';
}

function mapStoneToGem(stoneText: string): GemstoneType {
  const s = stoneText.toLowerCase();
  if (!s || /без|none/.test(s)) return 'NONE';
  if (/перл|жемч|pearl/.test(s)) return 'PEARL';
  if (/смарагд|изумруд|зел/.test(s)) return 'EMERALD';
  if (/сапф|син/.test(s)) return 'SAPPHIRE';
  if (/руб|черв|крас/.test(s)) return 'RUBY';
  if (/цитр|жовт|жёлт/.test(s)) return 'CITRINE';
  return 'DIAMOND';
}

/**
 * Builds a real CatalogProduct object for Step 6 preview using the actual ProductDetailScreen.
 * Purchase cost is strictly omitted from the customer-facing preview object.
 */
export function buildPreviewCatalogProduct(params: {
  id?: string;
  sku: string;
  categorySlug: string;
  arCategory?: ProductCategory | null;
  nameUa: string;
  nameRu: string;
  descriptionUa: string;
  descriptionRu: string;
  galleryUrls: string[];
  arPrimaryUrl: string;
  arLeftUrl?: string;
  arRightUrl?: string;
  construction?: SmartDictionaryEntry | null;
  material?: SmartDictionaryEntry | null;
  coating?: SmartDictionaryEntry | null;
  stone?: SmartDictionaryEntry | null;
  clasp?: SmartDictionaryEntry | null;
  fastening?: SmartDictionaryEntry | null;
  stoneColorSlugs: string[];
  widthMm: string;
  heightMm: string;
  weightG: string;
  baseLengthCm: number;
  variants: StudioVariantDraft[];
  pairConfig: EarringPairConfig | null;
  ringSizeMode: RingSizeMode;
  ringSizingStandard?: RingSizingStandard;
  ringMinDiameterMm: string;
  ringMaxDiameterMm: string;
  lengthAdjustMode: LengthAdjustMode;
  lang: AppLanguage;
}): CatalogProduct {
  const arCategory = params.arCategory ?? mapSlugToArCategory(params.categorySlug);
  const isRing = resolveBuiltInTemplateSlug(params.categorySlug, params.arCategory) === 'ring';
  const coatingLabel = params.coating && params.coating.internalCode !== 'unknown'
    ? getDictionaryEntryLabel(params.coating, params.lang)
    : '';
  const materialLabel = params.material && params.material.internalCode !== 'unknown'
    ? getDictionaryEntryLabel(params.material, params.lang)
    : '';
  const stoneLabel = params.stone && params.stone.internalCode !== 'unknown'
    ? getDictionaryEntryLabel(params.stone, params.lang)
    : '';

  const mappedVariants = params.variants
    .filter((v) => !v.isArchived)
    .map((v, i) => {
      const rawSize = v.sizeValue || v.label || (params.lang === 'UA' ? 'Універсальний' : 'Универсальный');
      const displaySize = isRing ? formatCustomerRingSizeLabel(rawSize, params.lang) : rawSize;
      return {
        variant_id: v.localId || `pv_${i}`,
        variant_size: displaySize,
        variant_sku: params.sku,
        retail_price: Math.max(0, Number(v.retailPrice) || 0),
        available_qty: computeAvailableQty(Number(v.stockQty) || 0, Number(v.reservedQty) || 0),
        length_mode: v.lengthMode === 'extension' ? ('adjustable' as const) : ('fixed' as const),
        base_length_cm: v.baseLengthCm ? Number(v.baseLengthCm) : null,
        extender_cm: v.extenderCm ? Number(v.extenderCm) : null,
      };
    });

  const totalStock = mappedVariants.reduce((s, v) => s + v.available_qty, 0);
  const firstPrice = mappedVariants.find((v) => v.retail_price > 0)?.retail_price ?? 0;

  return {
    id: params.id || 'preview_draft',
    ourSku: params.sku,
    name: params.lang === 'UA' ? params.nameUa || params.nameRu : params.nameRu || params.nameUa,
    nameUa: params.nameUa,
    nameRu: params.nameRu,
    collection: coatingLabel || getCategoryDisplayName(params.categorySlug, params.lang),
    category: arCategory,
    rawCategory: params.categorySlug,
    constructionTypeUa: params.construction && params.construction.internalCode !== 'unknown' ? params.construction.nameUa : undefined,
    constructionTypeRu: params.construction && params.construction.internalCode !== 'unknown' ? params.construction.nameRu : undefined,
    fasteningTypeUa: params.fastening && params.fastening.internalCode !== 'unknown' ? params.fastening.nameUa : undefined,
    fasteningTypeRu: params.fastening && params.fastening.internalCode !== 'unknown' ? params.fastening.nameRu : undefined,
    claspType: params.clasp && params.clasp.internalCode !== 'unknown' ? getDictionaryEntryLabel(params.clasp, params.lang) : undefined,
    pairConfig: params.pairConfig ?? undefined,
    ringSizeMode: isRing ? params.ringSizeMode : undefined,
    ringSizingStandard: isRing ? (params.ringSizingStandard ?? 'standard_diameter') : undefined,
    ringMinDiameterMm: params.ringMinDiameterMm ? Number(params.ringMinDiameterMm) : undefined,
    ringMaxDiameterMm: params.ringMaxDiameterMm ? Number(params.ringMaxDiameterMm) : undefined,
    lengthAdjustMode:
      params.categorySlug === 'bracelet' || params.categorySlug === 'anklet' || params.categorySlug === 'chain'
        ? params.lengthAdjustMode
        : undefined,
    priceUah: Math.round(firstPrice),
    defaultMetal: mapCoatingToMetal(coatingLabel),
    availableMetals: [mapCoatingToMetal(coatingLabel)],
    gemstone: mapStoneToGem(stoneLabel),
    stoneColors: params.stoneColorSlugs,
    weightGrams: params.weightG ? Number(params.weightG) || 0 : 0,
    sizes: mappedVariants.map((v) => v.variant_size).filter(Boolean),
    lengthCm: params.baseLengthCm || 0,
    widthMm: isRing ? 0 : (params.widthMm ? Number(params.widthMm) || 0 : 0),
    heightMm: isRing ? 0 : (params.heightMm ? Number(params.heightMm) || 0 : 0),
    description: params.lang === 'UA' ? params.descriptionUa : params.descriptionRu,
    descriptionUa: params.descriptionUa,
    descriptionRu: params.descriptionRu,
    silhouette: '',
    newArrival: false,
    bestseller: false,
    published: false,
    inStock: totalStock > 0,
    stockCount: totalStock,
    photoUrl: params.galleryUrls[0] || '',
    galleryImages: params.galleryUrls.slice(0, 5),
    rating: 0,
    reviewsCount: 0,
    groupIds: [],
    contractVersion: 2,
    arContract: createDefaultArContract(arCategory, {
      layers: {
        primary: params.arPrimaryUrl || '',
        secondary: '',
        back: '',
        specularMask: '',
      },
    }),
    tryonSpriteUrl: params.arPrimaryUrl || null,
    tryonSpriteLeftUrl: params.arLeftUrl || null,
    tryonSpriteRightUrl: params.arRightUrl || null,
    coating: coatingLabel || undefined,
    coatingUa: params.coating && params.coating.internalCode !== 'unknown' ? params.coating.nameUa : undefined,
    coatingRu: params.coating && params.coating.internalCode !== 'unknown' ? params.coating.nameRu : undefined,
    material: materialLabel || undefined,
    materialUa: params.material && params.material.internalCode !== 'unknown' ? params.material.nameUa : undefined,
    materialRu: params.material && params.material.internalCode !== 'unknown' ? params.material.nameRu : undefined,
    insertStone: stoneLabel || undefined,
    insertStoneUa: params.stone && params.stone.internalCode !== 'unknown' ? params.stone.nameUa : undefined,
    insertStoneRu: params.stone && params.stone.internalCode !== 'unknown' ? params.stone.nameRu : undefined,
    variants: mappedVariants,
    source: 'supabase',
  };
}

// =============================================================================
// Complete Draft Serialization, Normalization & Server/Local Merging (V9.1)
// =============================================================================

export interface SerializedDraftPhoto {
  id: string;
  fileName: string;
  remoteUrl?: string;
  idbRef?: string;
  contentHash?: string;
  sizeLabel?: string;
}

export interface SmartStudioDraftState {
  version: 2;
  draftId: string;
  productId: string | null;
  sku: string;
  skuPreserved: boolean;
  step: StudioStepId;
  category: StudioCategorySlug;
  subgroupSlug: string;
  constructionId: string;
  materialId: string;
  coatingId: string;
  stoneId: string;
  colorIds: string[];
  nameUa: string;
  nameRu: string;
  nameUaManual: boolean;
  nameRuManual: boolean;
  descUa: string;
  descRu: string;
  descUaManual: boolean;
  descRuManual: boolean;
  lastGeneratedDescUa: string;
  lastGeneratedDescRu: string;
  widthMm: string;
  heightMm: string;
  externalDiameterMm: string;
  internalDiameterMm: string;
  bailSizeMm: string;
  weightG: string;
  attachmentType: PendantAttachmentType;
  pendantIncludesChain: boolean;
  claspId: string;
  fasteningId: string;
  pairConfig: EarringPairConfig;
  ringSizeMode: RingSizeMode;
  ringSizingStandard: RingSizingStandard;
  ringMinDiam: string;
  ringMaxDiam: string;
  lengthAdjustMode: LengthAdjustMode;
  baseLengthCm: string;
  extenderCm: string;
  minLengthCm: string;
  maxLengthCm: string;
  fasteningPositionsRaw: string;
  basePrice: string;
  basePurchaseCost: string;
  purchasePriceDirty?: boolean;
  skuPending?: boolean;
  variants: StudioVariantDraft[];
  photos: SerializedDraftPhoto[];
  catalogPhotoId: string | null;
  arPhotoId: string | null;
  technicalArPhotoRef: string;
  arSourceMode: ArSourceMode;
  arActiveSide: 'primary' | 'left' | 'right';
  arPrimaryRef: string;
  arPrimaryContentHash: string;
  arLeftRef: string;
  arLeftContentHash: string;
  arRightRef: string;
  arRightContentHash: string;
  arPrimarySourceRef: string;
  arLeftSourceRef: string;
  arRightSourceRef: string;
  leftMirroredFromRight: boolean;
  mirroredConfirmed: boolean;
  mainCal: StudioSideCalibration;
  leftCal: StudioSideCalibration;
  rightCal: StudioSideCalibration;
  arChecklist: ArQualityChecklistState;
  approvedArHash: string;
  arApprovalStatus: 'unapproved' | 'draft' | 'pending_review' | 'approved';
  baseUpdatedAt?: string | null;
  productVersion?: number | null;
  revisionVersion?: number | null;
  isPublishedProduct?: boolean;
  hasPendingRevision?: boolean;
  legacyArExempt?: boolean;
}

export interface SavedStudioDraftRecord {
  draftId: string;
  productId?: string | null;
  sku: string;
  category: string;
  nameUa: string;
  nameRu: string;
  updatedAt: string;
  source?: 'local' | 'server';
  recordKind?: 'draft' | 'revision';
  baseUpdatedAt?: string | null;
  productVersion?: number | null;
  revisionVersion?: number | null;
  state: SmartStudioDraftState | Record<string, unknown>;
}

export function sanitizeStudioCategorySlug(raw: unknown): StudioCategorySlug {
  const s = String(raw || '').trim().toLowerCase();
  if (isValidStudioCategorySlug(s)) return s;
  return 'bracelet';
}

function sanitizeCalibration(raw: unknown): StudioSideCalibration {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Partial<StudioSideCalibration>;
  return {
    anchorX: Number.isFinite(Number(c.anchorX)) ? Number(c.anchorX) : DEFAULT_SIDE_CALIBRATION.anchorX,
    anchorY: Number.isFinite(Number(c.anchorY)) ? Number(c.anchorY) : DEFAULT_SIDE_CALIBRATION.anchorY,
    scale: Number.isFinite(Number(c.scale)) ? Number(c.scale) : DEFAULT_SIDE_CALIBRATION.scale,
    rotationDeg: Number.isFinite(Number(c.rotationDeg)) ? Number(c.rotationDeg) : DEFAULT_SIDE_CALIBRATION.rotationDeg,
    offsetX: Number.isFinite(Number(c.offsetX)) ? Number(c.offsetX) : DEFAULT_SIDE_CALIBRATION.offsetX,
    offsetY: Number.isFinite(Number(c.offsetY)) ? Number(c.offsetY) : DEFAULT_SIDE_CALIBRATION.offsetY,
  };
}

function sanitizeChecklist(raw: unknown): ArQualityChecklistState {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Partial<ArQualityChecklistState>;
  return {
    correctShape: Boolean(c.correctShape),
    stoneAndDetailFidelity: Boolean(c.stoneAndDetailFidelity),
    colorsAndSharpness: Boolean(c.colorsAndSharpness),
    cleanTransparency: Boolean(c.cleanTransparency),
    physicalScale: Boolean(c.physicalScale),
    naturalPlacement: Boolean(c.naturalPlacement),
    leftRightOrientation: Boolean(c.leftRightOrientation),
  };
}

/**
 * Strips temporary browser blob: URLs from any persisted draft media reference
 * so restored drafts never rely on dead object URLs after reload.
 */
export function sanitizePersistableMediaRef(raw: unknown): string {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.toLowerCase().startsWith('blob:')) return '';
  return val;
}

export function createDefaultSmartStudioState(
  lang: AppLanguage,
  category: StudioCategorySlug = 'bracelet',
  draftId?: string
): SmartStudioDraftState {
  const isUa = lang === 'UA';
  return {
    version: 2,
    draftId: draftId || `draft_${Date.now().toString(36)}`,
    productId: null,
    sku: '',
    skuPreserved: false,
    step: 1,
    category,
    subgroupSlug: '',
    constructionId: '',
    materialId: 'mat_medical_alloy',
    coatingId: 'coat_18k_gold',
    stoneId: 'st_fianite',
    colorIds: [],
    nameUa: '',
    nameRu: '',
    nameUaManual: false,
    nameRuManual: false,
    descUa: '',
    descRu: '',
    descUaManual: false,
    descRuManual: false,
    lastGeneratedDescUa: '',
    lastGeneratedDescRu: '',
    widthMm: '',
    heightMm: '',
    externalDiameterMm: '',
    internalDiameterMm: '',
    bailSizeMm: '',
    weightG: '',
    attachmentType: 'bail',
    pendantIncludesChain: false,
    claspId: '',
    fasteningId: '',
    pairConfig: 'mirrored_pair',
    ringSizeMode: 'fixed',
    ringSizingStandard: 'standard_diameter',
    ringMinDiam: '',
    ringMaxDiam: '',
    lengthAdjustMode: 'extension',
    baseLengthCm: '',
    extenderCm: '',
    minLengthCm: '',
    maxLengthCm: '',
    fasteningPositionsRaw: '',
    basePrice: '',
    basePurchaseCost: '',
    purchasePriceDirty: false,
    skuPending: false,
    variants: [
      {
        localId: `v_${Date.now().toString(36)}`,
        dbId: null,
        reservedQty: 0,
        label: isUa ? 'Універсальний' : 'Универсальный',
        sizeValue: isUa ? 'Універсальний' : 'Универсальный',
        retailPrice: '',
        purchasePrice: '',
        stockQty: '1',
      },
    ],
    photos: [],
    catalogPhotoId: null,
    arPhotoId: null,
    technicalArPhotoRef: '',
    arSourceMode: 'storefront',
    arActiveSide: 'primary',
    arPrimaryRef: '',
    arPrimaryContentHash: '',
    arLeftRef: '',
    arLeftContentHash: '',
    arRightRef: '',
    arRightContentHash: '',
    arPrimarySourceRef: '',
    arLeftSourceRef: '',
    arRightSourceRef: '',
    leftMirroredFromRight: false,
    mirroredConfirmed: false,
    mainCal: { ...DEFAULT_SIDE_CALIBRATION },
    leftCal: { ...DEFAULT_SIDE_CALIBRATION },
    rightCal: { ...DEFAULT_SIDE_CALIBRATION },
    arChecklist: { ...EMPTY_AR_CHECKLIST },
    approvedArHash: '',
    arApprovalStatus: 'unapproved',
    baseUpdatedAt: null,
    productVersion: null,
    revisionVersion: null,
    isPublishedProduct: false,
    hasPendingRevision: false,
    legacyArExempt: false,
  };
}

/**
 * Produces a complete, clean SmartStudioDraftState from any saved local/server draft record.
 * Every property is explicitly initialized from the record or defaults so switching drafts
 * replaces 100% of form state with ZERO field leakage from the previous draft.
 */
export function normalizeDraftState(
  record: SavedStudioDraftRecord,
  lang: AppLanguage
): SmartStudioDraftState {
  const s = (record.state && typeof record.state === 'object' ? record.state : {}) as Record<string, unknown>;
  const category = sanitizeStudioCategorySlug(s.category ?? record.category);
  const defaults = createDefaultSmartStudioState(lang, category, record.draftId);

  const rawStep = Number(s.step);
  const step: StudioStepId =
    rawStep >= 1 && rawStep <= 6 && Number.isInteger(rawStep)
      ? (rawStep as StudioStepId)
      : 1;

  const rawVariants = Array.isArray(s.variants) ? (s.variants as Array<Record<string, unknown>>) : [];
  const variants: StudioVariantDraft[] =
    rawVariants.length > 0
      ? rawVariants.map((v, idx) => {
          const dbId = typeof v.dbId === 'string' && v.dbId ? v.dbId : typeof v.id === 'string' && v.id ? v.id : null;
          return {
            localId: String(v.localId || dbId || `var_${idx}_${Date.now().toString(36)}`),
            dbId,
            reservedQty: Number.isFinite(Number(v.reservedQty ?? v.reserved_qty))
              ? Math.max(0, Math.round(Number(v.reservedQty ?? v.reserved_qty)))
              : 0,
            stockDirty: Boolean(v.stockDirty),
            authoritativeStockQty:
              v.authoritativeStockQty !== undefined && v.authoritativeStockQty !== null && Number.isFinite(Number(v.authoritativeStockQty))
                ? Math.max(0, Math.round(Number(v.authoritativeStockQty)))
                : null,
            isArchived: Boolean(v.isArchived ?? v.is_archived),
            label: String(v.label ?? v.sizeValue ?? v.variant_size ?? ''),
            sizeValue: String(v.sizeValue ?? v.label ?? v.variant_size ?? ''),
            retailPrice: v.retailPrice !== undefined && v.retailPrice !== null ? String(v.retailPrice) : '',
            purchasePrice: v.purchasePrice !== undefined && v.purchasePrice !== null ? String(v.purchasePrice) : '',
            stockQty: v.stockQty !== undefined && v.stockQty !== null ? String(v.stockQty) : '0',
            lengthMode:
              v.lengthMode === 'extension' ||
              v.lengthMode === 'sliding' ||
              v.lengthMode === 'drawstring' ||
              v.lengthMode === 'positions' ||
              v.lengthMode === 'universal' ||
              v.lengthMode === 'fixed'
                ? v.lengthMode
                : undefined,
            baseLengthCm: v.baseLengthCm !== undefined && v.baseLengthCm !== null ? String(v.baseLengthCm) : undefined,
            extenderCm: v.extenderCm !== undefined && v.extenderCm !== null ? String(v.extenderCm) : undefined,
            minLengthCm: v.minLengthCm !== undefined && v.minLengthCm !== null ? String(v.minLengthCm) : undefined,
            maxLengthCm: v.maxLengthCm !== undefined && v.maxLengthCm !== null ? String(v.maxLengthCm) : undefined,
          };
        })
      : defaults.variants;

  const rawPhotos = Array.isArray(s.photos) ? (s.photos as Array<Record<string, unknown>>) : [];
  const photos: SerializedDraftPhoto[] = rawPhotos
    .slice(0, 5)
    .map((p, idx) => ({
      id: String(p.id || `photo_${idx}`),
      fileName: String(p.fileName || `photo_${idx + 1}.jpg`),
      remoteUrl: sanitizePersistableMediaRef(p.remoteUrl) || undefined,
      idbRef: sanitizePersistableMediaRef(p.idbRef) || undefined,
      contentHash: typeof p.contentHash === 'string' ? p.contentHash : undefined,
      sizeLabel: typeof p.sizeLabel === 'string' ? p.sizeLabel : undefined,
    }))
    .filter((p) => Boolean(p.remoteUrl || p.idbRef));

  const nameUa = typeof s.nameUa === 'string' ? s.nameUa : record.nameUa || '';
  const nameRu = typeof s.nameRu === 'string' ? s.nameRu : record.nameRu || '';
  const descUa = typeof s.descUa === 'string' ? s.descUa : '';
  const descRu = typeof s.descRu === 'string' ? s.descRu : '';

  const arPrimaryRef = sanitizePersistableMediaRef(s.arPrimaryRef ?? s.arPrimaryUrl);
  const arLeftRef = sanitizePersistableMediaRef(s.arLeftRef ?? s.arLeftUrl);
  const arRightRef = sanitizePersistableMediaRef(s.arRightRef ?? s.arRightUrl);

  const sku = String(s.sku || record.sku || '').trim();
  const productIdRaw = s.productId !== undefined ? s.productId : record.productId;
  const productId = typeof productIdRaw === 'string' && productIdRaw.trim() ? productIdRaw.trim() : null;

  return {
    version: 2,
    draftId: record.draftId,
    productId,
    sku,
    skuPreserved: typeof s.skuPreserved === 'boolean' ? s.skuPreserved : Boolean(sku),
    step,
    category,
    subgroupSlug: typeof s.subgroupSlug === 'string' ? s.subgroupSlug : '',
    constructionId: typeof s.constructionId === 'string' ? s.constructionId : '',
    materialId: typeof s.materialId === 'string' ? s.materialId : defaults.materialId,
    coatingId: typeof s.coatingId === 'string' ? s.coatingId : defaults.coatingId,
    stoneId: typeof s.stoneId === 'string' ? s.stoneId : defaults.stoneId,
    colorIds: Array.isArray(s.colorIds) ? s.colorIds.map((c) => String(c || '')).filter(Boolean) : [],
    nameUa,
    nameRu,
    nameUaManual: typeof s.nameUaManual === 'boolean' ? s.nameUaManual : Boolean(nameUa),
    nameRuManual: typeof s.nameRuManual === 'boolean' ? s.nameRuManual : Boolean(nameRu),
    descUa,
    descRu,
    descUaManual: typeof s.descUaManual === 'boolean' ? s.descUaManual : Boolean(descUa),
    descRuManual: typeof s.descRuManual === 'boolean' ? s.descRuManual : Boolean(descRu),
    lastGeneratedDescUa: typeof s.lastGeneratedDescUa === 'string' ? s.lastGeneratedDescUa : '',
    lastGeneratedDescRu: typeof s.lastGeneratedDescRu === 'string' ? s.lastGeneratedDescRu : '',
    widthMm: typeof s.widthMm === 'string' ? s.widthMm : '',
    heightMm: typeof s.heightMm === 'string' ? s.heightMm : '',
    externalDiameterMm: typeof s.externalDiameterMm === 'string' ? s.externalDiameterMm : '',
    internalDiameterMm: typeof s.internalDiameterMm === 'string' ? s.internalDiameterMm : '',
    bailSizeMm: typeof s.bailSizeMm === 'string' ? s.bailSizeMm : '',
    weightG: typeof s.weightG === 'string' ? s.weightG : '',
    attachmentType:
      s.attachmentType === 'bail' ||
      s.attachmentType === 'fixed_chain' ||
      s.attachmentType === 'slide' ||
      s.attachmentType === 'clip' ||
      s.attachmentType === 'unspecified'
        ? s.attachmentType
        : 'bail',
    pendantIncludesChain: Boolean(s.pendantIncludesChain),
    claspId: typeof s.claspId === 'string' ? s.claspId : '',
    fasteningId: typeof s.fasteningId === 'string' ? s.fasteningId : '',
    pairConfig:
      s.pairConfig === 'identical_pair' ||
      s.pairConfig === 'mirrored_pair' ||
      s.pairConfig === 'asymmetric_pair' ||
      s.pairConfig === 'left_only' ||
      s.pairConfig === 'right_only' ||
      s.pairConfig === 'universal_single'
        ? s.pairConfig
        : 'mirrored_pair',
    ringSizeMode:
      s.ringSizeMode === 'fixed' || s.ringSizeMode === 'adjustable' || s.ringSizeMode === 'universal'
        ? s.ringSizeMode
        : 'fixed',
    ringSizingStandard:
      s.ringSizingStandard === 'supplier_table' ? 'supplier_table' : 'standard_diameter',
    ringMinDiam: typeof s.ringMinDiam === 'string' ? s.ringMinDiam : '',
    ringMaxDiam: typeof s.ringMaxDiam === 'string' ? s.ringMaxDiam : '',
    lengthAdjustMode:
      s.lengthAdjustMode === 'fixed' ||
      s.lengthAdjustMode === 'extension' ||
      s.lengthAdjustMode === 'sliding' ||
      s.lengthAdjustMode === 'drawstring' ||
      s.lengthAdjustMode === 'positions' ||
      s.lengthAdjustMode === 'universal'
        ? s.lengthAdjustMode
        : 'extension',
    baseLengthCm: typeof s.baseLengthCm === 'string' ? s.baseLengthCm : '',
    extenderCm: typeof s.extenderCm === 'string' ? s.extenderCm : '',
    minLengthCm: typeof s.minLengthCm === 'string' ? s.minLengthCm : '',
    maxLengthCm: typeof s.maxLengthCm === 'string' ? s.maxLengthCm : '',
    fasteningPositionsRaw: typeof s.fasteningPositionsRaw === 'string' ? s.fasteningPositionsRaw : '',
    basePrice: typeof s.basePrice === 'string' ? s.basePrice : '',
    basePurchaseCost: typeof s.basePurchaseCost === 'string' ? s.basePurchaseCost : '',
    purchasePriceDirty: Boolean(s.purchasePriceDirty),
    skuPending: Boolean(s.skuPending) || isTemporaryDraftSku(sku),
    variants,
    photos,
    catalogPhotoId: typeof s.catalogPhotoId === 'string' ? s.catalogPhotoId : photos[0]?.id ?? null,
    arPhotoId: typeof s.arPhotoId === 'string' ? s.arPhotoId : photos[0]?.id ?? null,
    technicalArPhotoRef: sanitizePersistableMediaRef(s.technicalArPhotoRef ?? s.technicalArPhotoUrl),
    arSourceMode:
      s.arSourceMode === 'storefront' || s.arSourceMode === 'technical' || s.arSourceMode === 'existing_png'
        ? s.arSourceMode
        : 'storefront',
    arActiveSide:
      s.arActiveSide === 'primary' || s.arActiveSide === 'left' || s.arActiveSide === 'right'
        ? s.arActiveSide
        : 'primary',
    arPrimaryRef,
    arPrimaryContentHash: typeof s.arPrimaryContentHash === 'string' ? s.arPrimaryContentHash : '',
    arLeftRef,
    arLeftContentHash: typeof s.arLeftContentHash === 'string' ? s.arLeftContentHash : '',
    arRightRef,
    arRightContentHash: typeof s.arRightContentHash === 'string' ? s.arRightContentHash : '',
    arPrimarySourceRef: sanitizePersistableMediaRef(s.arPrimarySourceRef ?? s.arPrimarySource),
    arLeftSourceRef: sanitizePersistableMediaRef(s.arLeftSourceRef ?? s.arLeftSource),
    arRightSourceRef: sanitizePersistableMediaRef(s.arRightSourceRef ?? s.arRightSource),
    leftMirroredFromRight: Boolean(s.leftMirroredFromRight),
    mirroredConfirmed: Boolean(s.mirroredConfirmed),
    mainCal: sanitizeCalibration(s.mainCal),
    leftCal: sanitizeCalibration(s.leftCal),
    rightCal: sanitizeCalibration(s.rightCal),
    arChecklist: sanitizeChecklist(s.arChecklist),
    approvedArHash: typeof s.approvedArHash === 'string' ? s.approvedArHash : '',
    arApprovalStatus:
      s.arApprovalStatus === 'approved' ||
      s.arApprovalStatus === 'pending_review' ||
      s.arApprovalStatus === 'draft' ||
      s.arApprovalStatus === 'unapproved'
        ? s.arApprovalStatus
        : 'unapproved',
    baseUpdatedAt:
      typeof s.baseUpdatedAt === 'string'
        ? s.baseUpdatedAt
        : typeof record.baseUpdatedAt === 'string'
          ? record.baseUpdatedAt
          : null,
    productVersion:
      Number.isInteger(Number(s.productVersion)) && Number(s.productVersion) > 0
        ? Number(s.productVersion)
        : Number.isInteger(Number(record.productVersion)) && Number(record.productVersion) > 0
          ? Number(record.productVersion)
          : null,
    revisionVersion:
      Number.isInteger(Number(s.revisionVersion)) && Number(s.revisionVersion) > 0
        ? Number(s.revisionVersion)
        : Number.isInteger(Number(record.revisionVersion)) && Number(record.revisionVersion) > 0
          ? Number(record.revisionVersion)
          : null,
    isPublishedProduct:
      typeof s.isPublishedProduct === 'boolean'
        ? s.isPublishedProduct
        : record.recordKind === 'revision',
    hasPendingRevision:
      typeof s.hasPendingRevision === 'boolean'
        ? s.hasPendingRevision
        : record.recordKind === 'revision',
    legacyArExempt: Boolean(productId) && s.legacyArExempt === true,
  };
}

/**
 * Converts a server draft row from GET /api/admin/products/drafts
 * (joined with product_variants and product_studio_private) into a complete SavedStudioDraftRecord.
 */
export function mapServerDraftRowToSavedRecord(
  row: Record<string, unknown>,
  lang: AppLanguage
): SavedStudioDraftRecord {
  const id = String(row.id || '').trim();
  const sku = String(row.our_sku || '').trim();
  const category = sanitizeStudioCategorySlug(row.category);

  const privRaw = Array.isArray(row.product_studio_private)
    ? (row.product_studio_private[0] as Record<string, unknown> | undefined)
    : row.product_studio_private && typeof row.product_studio_private === 'object'
      ? (row.product_studio_private as Record<string, unknown>)
      : undefined;

  const draftMeta = (
    (privRaw?.draft_meta && typeof privRaw.draft_meta === 'object'
      ? privRaw.draft_meta
      : row.draft_meta && typeof row.draft_meta === 'object'
        ? row.draft_meta
        : {}) as Record<string, unknown>
  );

  const rawVariants = Array.isArray(row.product_variants)
    ? (row.product_variants as Array<Record<string, unknown>>)
    : [];

  const isRevision = row._recordKind === 'revision' || row.publication_status === 'published';
  const revisionPayload =
    row.revision_payload && typeof row.revision_payload === 'object'
      ? (row.revision_payload as Record<string, unknown>)
      : null;

  const mappedVariants: StudioVariantDraft[] = rawVariants.map((v, idx) => {
    const stockNum = Number.isFinite(Number(v.stock_qty)) ? Math.max(0, Math.round(Number(v.stock_qty))) : 0;
    return {
      localId: String(v.id || `srv_v_${idx}`),
      dbId: typeof v.id === 'string' ? v.id : null,
      reservedQty: Number.isFinite(Number(v.reserved_qty)) ? Math.max(0, Number(v.reserved_qty)) : 0,
      stockDirty: false,
      authoritativeStockQty: stockNum,
      isArchived: Boolean(v.is_archived),
      label: String(v.variant_size || ''),
      sizeValue: String(v.variant_size || ''),
      retailPrice: v.retail_price !== undefined && v.retail_price !== null ? String(v.retail_price) : '',
      purchasePrice:
        v.purchase_price !== undefined && v.purchase_price !== null
          ? String(v.purchase_price)
          : privRaw?.purchase_price !== undefined && privRaw?.purchase_price !== null
            ? String(privRaw.purchase_price)
            : '',
      stockQty: String(stockNum),
      lengthMode: v.length_mode === 'adjustable' ? 'extension' : 'fixed',
      baseLengthCm: v.base_length_cm !== undefined && v.base_length_cm !== null ? String(v.base_length_cm) : undefined,
      extenderCm: v.extender_cm !== undefined && v.extender_cm !== null ? String(v.extender_cm) : undefined,
    };
  });

  const gallery = Array.isArray(row.gallery_images)
    ? (row.gallery_images as unknown[]).map((u) => sanitizePersistableMediaRef(u)).filter(Boolean)
    : [];
  if (gallery.length === 0 && row.catalog_image_url) {
    const main = sanitizePersistableMediaRef(row.catalog_image_url);
    if (main) gallery.push(main);
  }
  const photos: SerializedDraftPhoto[] = gallery.slice(0, 5).map((url, idx) => ({
    id: `srv_photo_${id}_${idx}`,
    fileName: `photo_${idx + 1}.jpg`,
    remoteUrl: url,
  }));

  const calObj = (row.ar_calibration && typeof row.ar_calibration === 'object'
    ? row.ar_calibration
    : {}) as Record<string, unknown>;

  const draftId =
    typeof revisionPayload?.draftId === 'string' && revisionPayload.draftId.trim()
      ? revisionPayload.draftId.trim()
      : typeof draftMeta.draftId === 'string' && draftMeta.draftId.trim()
        ? draftMeta.draftId.trim()
        : isRevision
          ? `revision_${id}`
          : `server_${id}`;

  const baseUpdatedAt =
    typeof row.base_updated_at === 'string'
      ? row.base_updated_at
      : typeof row.updated_at === 'string'
        ? row.updated_at
        : null;

  const productVersion =
    Number.isInteger(Number(row.version)) && Number(row.version) > 0
      ? Number(row.version)
      : Number.isInteger(Number(row.base_version)) && Number(row.base_version) > 0
        ? Number(row.base_version)
        : null;

  const revisionVersion =
    Number.isInteger(Number(row.revision_version)) && Number(row.revision_version) > 0
      ? Number(row.revision_version)
      : null;

  // If this row is a pending revision of a published product, apply revision_payload
  // on top of the live row while ALWAYS preserving authoritative server reserved_qty AND
  // preventing stale revision stockQty from overwriting live DB stock unless explicitly dirty.
  const liveVariantByDbId = new Map<string, StudioVariantDraft>();
  for (const mv of mappedVariants) {
    if (mv.dbId) liveVariantByDbId.set(mv.dbId, mv);
  }
  const revVariantsRaw = Array.isArray(revisionPayload?.variants)
    ? (revisionPayload.variants as Array<Record<string, unknown>>)
    : null;
  const effectiveVariants =
    revVariantsRaw && revVariantsRaw.length > 0
      ? revVariantsRaw.map((rv) => {
          const dbId = typeof rv.dbId === 'string' ? rv.dbId : typeof rv.id === 'string' ? rv.id : null;
          const live = dbId ? liveVariantByDbId.get(dbId) : undefined;
          const isDirty = Boolean(rv.stockDirty);
          return {
            ...rv,
            reservedQty: live ? (live.reservedQty ?? 0) : Number(rv.reservedQty ?? 0) || 0,
            authoritativeStockQty: live ? (live.authoritativeStockQty ?? null) : null,
            // Never restore stale stock from an older draft onto an existing DB variant unless staff explicitly edited stock
            stockQty: live && !isDirty ? live.stockQty : String(rv.stockQty ?? '0'),
            stockDirty: live ? isDirty : true,
          };
        })
      : mappedVariants.length > 0
        ? mappedVariants
        : draftMeta.variants;

  const rawState: Record<string, unknown> = {
    ...draftMeta,
    draftId,
    sku,
    skuPreserved: Boolean(sku),
    category,
    subgroupSlug: String(row.subgroup_slug || draftMeta.subgroupSlug || ''),
    constructionId: String(row.construction_type_id || draftMeta.constructionId || ''),
    materialId: String(row.material_id || draftMeta.materialId || 'mat_medical_alloy'),
    coatingId: String(row.coating_id || draftMeta.coatingId || 'coat_18k_gold'),
    stoneId: String(row.insert_stone_id || draftMeta.stoneId || 'st_fianite'),
    colorIds: Array.isArray(row.stone_colors) ? row.stone_colors : draftMeta.colorIds || [],
    nameUa: String(row.name_ua || ''),
    nameRu: String(row.name_ru || ''),
    nameUaManual: typeof draftMeta.nameUaManual === 'boolean' ? draftMeta.nameUaManual : Boolean(row.name_ua),
    nameRuManual: typeof draftMeta.nameRuManual === 'boolean' ? draftMeta.nameRuManual : Boolean(row.name_ru),
    descUa: String(row.description_ua || ''),
    descRu: String(row.description_ru || ''),
    descUaManual: Boolean(row.description_ua_manual ?? draftMeta.descUaManual),
    descRuManual: Boolean(row.description_ru_manual ?? draftMeta.descRuManual),
    widthMm: row.width_mm !== null && row.width_mm !== undefined ? String(row.width_mm) : String(draftMeta.widthMm || ''),
    heightMm: row.height_mm !== null && row.height_mm !== undefined ? String(row.height_mm) : String(draftMeta.heightMm || ''),
    weightG: row.weight_g !== null && row.weight_g !== undefined ? String(row.weight_g) : String(draftMeta.weightG || ''),
    claspId: String(row.clasp_type_id || draftMeta.claspId || ''),
    fasteningId: String(row.fastening_type_id || draftMeta.fasteningId || ''),
    pairConfig: String(row.pair_config || draftMeta.pairConfig || 'mirrored_pair'),
    attachmentType: String(row.attachment_type || draftMeta.attachmentType || 'bail'),
    pendantIncludesChain: Boolean(row.pendant_includes_chain ?? draftMeta.pendantIncludesChain),
    ringSizeMode: String(row.ring_size_mode || draftMeta.ringSizeMode || 'fixed'),
    ringSizingStandard:
      row.ring_sizing_standard === 'supplier_table' || draftMeta.ringSizingStandard === 'supplier_table'
        ? 'supplier_table'
        : 'standard_diameter',
    ringMinDiam: row.ring_min_diameter_mm !== null && row.ring_min_diameter_mm !== undefined ? String(row.ring_min_diameter_mm) : String(draftMeta.ringMinDiam || ''),
    ringMaxDiam: row.ring_max_diameter_mm !== null && row.ring_max_diameter_mm !== undefined ? String(row.ring_max_diameter_mm) : String(draftMeta.ringMaxDiam || ''),
    lengthAdjustMode: String(row.length_adjust_mode || draftMeta.lengthAdjustMode || 'extension'),
    baseLengthCm: row.base_length_cm !== null && row.base_length_cm !== undefined ? String(row.base_length_cm) : String(draftMeta.baseLengthCm || ''),
    minLengthCm: row.min_length_cm !== null && row.min_length_cm !== undefined ? String(row.min_length_cm) : String(draftMeta.minLengthCm || ''),
    maxLengthCm: row.max_length_cm !== null && row.max_length_cm !== undefined ? String(row.max_length_cm) : String(draftMeta.maxLengthCm || ''),
    fasteningPositionsRaw: Array.isArray(row.fastening_positions_cm)
      ? (row.fastening_positions_cm as unknown[]).join(', ')
      : String(draftMeta.fasteningPositionsRaw || ''),
    basePrice: mappedVariants[0]?.retailPrice || String(draftMeta.basePrice || ''),
    basePurchaseCost:
      privRaw?.purchase_price !== null && privRaw?.purchase_price !== undefined
        ? String(privRaw.purchase_price)
        : row.purchase_price !== null && row.purchase_price !== undefined
          ? String(row.purchase_price)
          : String(draftMeta.basePurchaseCost || ''),
    purchasePriceDirty: false,
    skuPending: isTemporaryDraftSku(sku),
    photos: photos.length > 0 ? photos : draftMeta.photos,
    catalogPhotoId: photos[0]?.id ?? (typeof draftMeta.catalogPhotoId === 'string' ? draftMeta.catalogPhotoId : null),
    arPhotoId: photos[0]?.id ?? (typeof draftMeta.arPhotoId === 'string' ? draftMeta.arPhotoId : null),
    technicalArPhotoRef: sanitizePersistableMediaRef(
      privRaw?.technical_ar_photo_url ?? row.technical_ar_photo_url ?? draftMeta.technicalArPhotoRef
    ),
    arSourceMode: String(row.ar_source_mode || draftMeta.arSourceMode || 'storefront'),
    arPrimaryRef: sanitizePersistableMediaRef(row.tryon_sprite_url ?? draftMeta.arPrimaryRef),
    arLeftRef: sanitizePersistableMediaRef(row.tryon_sprite_left_url ?? draftMeta.arLeftRef),
    arRightRef: sanitizePersistableMediaRef(row.tryon_sprite_right_url ?? draftMeta.arRightRef),
    mirroredConfirmed: Boolean(row.ar_mirrored_confirmed ?? draftMeta.mirroredConfirmed),
    mainCal: calObj.main ?? {
      anchorX: row.anchor_x ?? 0.5,
      anchorY: row.anchor_y ?? 0.5,
      scale: row.default_scale ?? 1,
      rotationDeg: row.base_angle_deg ?? 0,
      offsetX: row.fit_offset_x ?? 0,
      offsetY: row.fit_offset_y ?? 0,
    },
    leftCal: calObj.left ?? draftMeta.leftCal,
    rightCal: calObj.right ?? draftMeta.rightCal,
    arChecklist: privRaw?.ar_approval_checklist ?? row.ar_approval_checklist ?? draftMeta.arChecklist,
    approvedArHash: String(row.ar_approved_hash || draftMeta.approvedArHash || ''),
    arApprovalStatus: String(row.ar_approval_status || draftMeta.arApprovalStatus || 'unapproved'),
    ...(revisionPayload || {}),
    productId: id || null,
    variants: effectiveVariants,
    baseUpdatedAt,
    productVersion,
    revisionVersion,
    isPublishedProduct: isRevision,
    hasPendingRevision: Boolean(revisionPayload),
    legacyArExempt: Boolean(row.legacy_ar_exempt === true),
  };

  const record: SavedStudioDraftRecord = {
    draftId,
    productId: id || null,
    sku: String(rawState.sku || sku),
    category: sanitizeStudioCategorySlug(rawState.category || category),
    nameUa: String(rawState.nameUa || row.name_ua || ''),
    nameRu: String(rawState.nameRu || row.name_ru || ''),
    updatedAt: String(row.revision_updated_at || row.updated_at || row.created_at || new Date().toISOString()),
    source: 'server',
    recordKind: isRevision ? 'revision' : 'draft',
    baseUpdatedAt,
    productVersion,
    revisionVersion,
    state: rawState,
  };

  return {
    ...record,
    state: normalizeDraftState(record, lang),
  };
}

/**
 * Merges server drafts and local drafts, deduplicating by productId or draftId.
 * When both exist for the same draft, keeps the newer updatedAt while preserving
 * local durable IndexedDB photo/AR refs if the server draft has no remote media yet.
 */
export function mergeLocalAndServerDrafts(
  localDrafts: SavedStudioDraftRecord[],
  serverDrafts: SavedStudioDraftRecord[]
): SavedStudioDraftRecord[] {
  const byKey = new Map<string, SavedStudioDraftRecord>();
  const keyOf = (d: SavedStudioDraftRecord) =>
    d.productId ? `prod:${d.productId}` : `draft:${d.draftId}`;

  for (const srv of serverDrafts) {
    byKey.set(keyOf(srv), { ...srv, source: 'server' });
  }
  for (const loc of localDrafts) {
    const k = keyOf(loc);
    const existing = byKey.get(k);
    if (!existing) {
      byKey.set(k, { ...loc, source: 'local' });
      continue;
    }
    const locTime = Date.parse(loc.updatedAt || '') || 0;
    const srvTime = Date.parse(existing.updatedAt || '') || 0;
    if (locTime >= srvTime) {
      byKey.set(k, {
        ...loc,
        productId: loc.productId || existing.productId || null,
        source: 'local',
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || '')
  );
}

const LS_STUDIO_DRAFTS_KEY = 'lovelook_smart_studio_drafts_v9';

export function loadLocalStudioDrafts(): SavedStudioDraftRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LS_STUDIO_DRAFTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as SavedStudioDraftRecord[])
      .filter((d) => d && typeof d.draftId === 'string')
      .map((d) => ({ ...d, source: 'local' as const }))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  } catch {
    return [];
  }
}

export function saveLocalStudioDraft(record: SavedStudioDraftRecord): void {
  if (typeof window === 'undefined') return;
  try {
    const rest = loadLocalStudioDrafts().filter((d) => d.draftId !== record.draftId);
    window.localStorage.setItem(
      LS_STUDIO_DRAFTS_KEY,
      JSON.stringify([{ ...record, source: 'local' }, ...rest].slice(0, 30))
    );
  } catch {
    // ignore storage quota errors
  }
}

export function deleteLocalStudioDraft(draftId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const next = loadLocalStudioDrafts().filter((d) => d.draftId !== draftId);
    window.localStorage.setItem(LS_STUDIO_DRAFTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
}

