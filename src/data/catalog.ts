import { ProductCategory } from '../types/jewelry';

export const HERO_BANNER_IMAGE =
  '/src/assets/images/hero_xuping_tray_1797063765613.jpg';

export const STUDIO_MODEL_IMAGES = {
  PORTRAIT: '/src/assets/images/studio_model_portrait_ref_1797070990516.jpg',
  DECOLLETE: '/src/assets/images/studio_model_neck_1797063760711.jpg',
  HAND: '/src/assets/images/studio_model_hand_extended_1797541306128.jpg',
  WRIST: '/src/assets/images/studio_model_hand_extended_1797541306128.jpg',
} as const;

export const PHOTO_POSE_EXAMPLE_IMAGES = {
  NECK: STUDIO_MODEL_IMAGES.PORTRAIT,
  HAND: STUDIO_MODEL_IMAGES.HAND,
} as const;

export interface TestPackItem {
  id: string;
  name: string;
  category: ProductCategory;
  vectorStyle:
    | 'solitaire-oval'
    | 'emerald-cocktail'
    | 'pearl-drops'
    | 'sunburst-medallion'
    | 'pave-cuff'
    | 'eternity-band';
  finish: 'yellow-gold' | 'white-gold' | 'rose-gold';
}

// Procedural vector test assets — ONLY available inside the AR Studio "Тест-пак" debug mode.
// Never shown for real Firestore catalog items.
export const AR_TEST_PACK_ITEMS: TestPackItem[] = [
  {
    id: 'test-earrings-drops',
    name: 'Тест: Серьги-подвески (PENDULUM)',
    category: 'EARRINGS',
    vectorStyle: 'pearl-drops',
    finish: 'yellow-gold',
  },
  {
    id: 'test-ring-solitaire',
    name: 'Тест: Кольцо-солитер (FINGER)',
    category: 'RINGS',
    vectorStyle: 'solitaire-oval',
    finish: 'yellow-gold',
  },
  {
    id: 'test-ring-emerald',
    name: 'Тест: Кольцо с изумрудом (FINGER)',
    category: 'RINGS',
    vectorStyle: 'emerald-cocktail',
    finish: 'white-gold',
  },
  {
    id: 'test-pendant-sunburst',
    name: 'Тест: Кулон на цепи (NECK)',
    category: 'PENDANTS',
    vectorStyle: 'sunburst-medallion',
    finish: 'yellow-gold',
  },
  {
    id: 'test-bracelet-cuff',
    name: 'Тест: Браслет-кафф (WRIST)',
    category: 'BRACELETS',
    vectorStyle: 'pave-cuff',
    finish: 'rose-gold',
  },
];
