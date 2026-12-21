import { ArQualityChecklistState } from '../lib/smartStudioCore';

export const AR_QUALITY_CHECK_ITEMS_FALLBACK: Array<{
  key: keyof ArQualityChecklistState;
  ua: string;
  ru: string;
  sideOnly?: boolean;
}> = [
  {
    key: 'correctShape',
    ua: 'Точна форма та пропорції прикраси',
    ru: 'Точная форма и пропорции украшения',
  },
  {
    key: 'stoneAndDetailFidelity',
    ua: 'Камені, крапани та дрібні деталі збережені',
    ru: 'Камни, крапаны и мелкие детали сохранены',
  },
  {
    key: 'colorsAndSharpness',
    ua: 'Природний колір металу та чіткість',
    ru: 'Естественный цвет металла и чёткость',
  },
  {
    key: 'cleanTransparency',
    ua: 'Чиста прозорість без ореолів фону',
    ru: 'Чистая прозрачность без ореолов фона',
  },
  {
    key: 'physicalScale',
    ua: 'Відповідний фізичний масштаб',
    ru: 'Соответствующий физический масштаб',
  },
  {
    key: 'naturalPlacement',
    ua: 'Природна посадка на зоні примірки',
    ru: 'Естественная посадка на зоне примерки',
  },
  {
    key: 'leftRightOrientation',
    ua: 'Вірна ліва / права орієнтація',
    ru: 'Верная левая / правая ориентация',
    sideOnly: true,
  },
];

export interface StudioQuickTemplate {
  id: string;
  labelUa: string;
  labelRu: string;
  category: string;
  coatingId?: string;
  materialId?: string;
  stoneId?: string;
  baseLengthCm?: string;
}

export const BUILTIN_PRODUCT_TEMPLATES: StudioQuickTemplate[] = [
  {
    id: 'tpl_bracelet_18k',
    labelUa: 'Браслет 18K',
    labelRu: 'Браслет 18K',
    category: 'bracelet',
    coatingId: 'coat_gold_18k',
    materialId: 'mat_medical_alloy',
    stoneId: 'st_cz',
    baseLengthCm: '17',
  },
  {
    id: 'tpl_ring_18k',
    labelUa: 'Каблучка 18K',
    labelRu: 'Кольцо 18K',
    category: 'ring',
    coatingId: 'coat_gold_18k',
    materialId: 'mat_medical_alloy',
    stoneId: 'st_cz',
  },
  {
    id: 'tpl_earrings_rhodium',
    labelUa: 'Сережки родій',
    labelRu: 'Серьги родий',
    category: 'earrings',
    coatingId: 'coat_rhodium',
    materialId: 'mat_medical_alloy',
    stoneId: 'st_cz',
  },
  {
    id: 'tpl_chain_45',
    labelUa: 'Ланцюжок 45 см',
    labelRu: 'Цепочка 45 см',
    category: 'chain',
    coatingId: 'coat_gold_18k',
    materialId: 'mat_medical_alloy',
    baseLengthCm: '45',
  },
];
