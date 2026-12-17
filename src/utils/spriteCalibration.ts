import { normalizeSkuCode } from './sku';

export interface SpriteCalibrationValues {
  anchorX: number;
  anchorY: number;
  baseAngleDeg: number;
  tiltXDeg: number;
  tiltYDeg: number;
  defaultScale: number;
  fitOffsetX: number;
  fitOffsetY: number;
}

export interface SpritePromptEntry {
  id: string;
  titleRu: string;
  titleUa: string;
  category: string;
  text: string;
  builtIn?: boolean;
  createdAt: number;
  lastUsedAt?: number;
  calibration?: Partial<SpriteCalibrationValues>;
}

const CALIBRATION_STORAGE_KEY = 'lovelook_sprite_calibration_v1';
const PROMPTS_STORAGE_KEY = 'lovelook_sprite_prompts_v1';
const PROMPT_RECENTS_STORAGE_KEY = 'lovelook_sprite_prompt_recents_v1';

/**
 * Returns default sprite calibration parameters for a given jewelry category
 * (and optional auto-detected sprite anchor from sprite processing).
 */
export function getDefaultSpriteCalibration(
  category: string,
  autoAnchor?: { anchorX: number; anchorY: number } | null
): SpriteCalibrationValues {
  const norm = (category || '').trim().toLowerCase();

  let anchorX = 0.5;
  let anchorY = 0.15;

  if (
    norm === 'ring' ||
    norm === 'rings' ||
    norm === 'bracelet' ||
    norm === 'bracelets' ||
    norm === 'anklet' ||
    norm === 'brooch'
  ) {
    anchorX = 0.5;
    anchorY = 0.5;
  } else if (
    norm === 'chain' ||
    norm === 'chains' ||
    norm === 'pendant' ||
    norm === 'pendants' ||
    norm === 'cross' ||
    norm === 'set'
  ) {
    anchorX = 0.5;
    anchorY = 0.14;
  } else {
    // earrings, cuff, default
    anchorX = 0.5;
    anchorY = 0.15;
  }

  if (
    autoAnchor &&
    Number.isFinite(autoAnchor.anchorX) &&
    Number.isFinite(autoAnchor.anchorY)
  ) {
    anchorX = Number(Math.max(0, Math.min(1, autoAnchor.anchorX)).toFixed(3));
    anchorY = Number(Math.max(0, Math.min(1, autoAnchor.anchorY)).toFixed(3));
  }

  return {
    anchorX,
    anchorY,
    baseAngleDeg: 0,
    tiltXDeg: 0,
    tiltYDeg: 0,
    defaultScale: 1,
    fitOffsetX: 0,
    fitOffsetY: 0,
  };
}

export function isSpriteCalibrationModified(
  current: SpriteCalibrationValues,
  defaults: SpriteCalibrationValues
): boolean {
  return (
    Math.abs(current.anchorX - defaults.anchorX) > 0.005 ||
    Math.abs(current.anchorY - defaults.anchorY) > 0.005 ||
    Math.abs(current.baseAngleDeg - defaults.baseAngleDeg) > 0.5 ||
    Math.abs(current.tiltXDeg - defaults.tiltXDeg) > 0.5 ||
    Math.abs(current.tiltYDeg - defaults.tiltYDeg) > 0.5 ||
    Math.abs(current.defaultScale - defaults.defaultScale) > 0.01 ||
    Math.abs(current.fitOffsetX - defaults.fitOffsetX) > 0.1 ||
    Math.abs(current.fitOffsetY - defaults.fitOffsetY) > 0.1
  );
}

function readCalibrationMap(): Record<string, Partial<SpriteCalibrationValues>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, Partial<SpriteCalibrationValues>>;
    }
  } catch {
    // ignore storage read errors
  }
  return {};
}

function writeCalibrationMap(
  map: Record<string, Partial<SpriteCalibrationValues>>
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota / private mode errors
  }
}

function toSkuStorageKey(ourSku: string): string {
  return normalizeSkuCode(ourSku || '').replace(/[^A-Z0-9]/g, '');
}

/**
 * Saves per-SKU sprite calibration overrides locally so manual offset/scale/angle
 * adjustments work immediately even if optional DB columns are absent.
 */
export function saveProductCalibrationLocal(
  ourSku: string,
  values: Partial<SpriteCalibrationValues>
): void {
  const key = toSkuStorageKey(ourSku);
  if (!key) return;
  const map = readCalibrationMap();
  map[key] = {
    ...(typeof values.anchorX === 'number' && Number.isFinite(values.anchorX)
      ? { anchorX: Number(values.anchorX.toFixed(3)) }
      : {}),
    ...(typeof values.anchorY === 'number' && Number.isFinite(values.anchorY)
      ? { anchorY: Number(values.anchorY.toFixed(3)) }
      : {}),
    ...(typeof values.baseAngleDeg === 'number' &&
    Number.isFinite(values.baseAngleDeg)
      ? { baseAngleDeg: Math.round(values.baseAngleDeg) }
      : {}),
    ...(typeof values.defaultScale === 'number' &&
    Number.isFinite(values.defaultScale)
      ? { defaultScale: Number(values.defaultScale.toFixed(2)) }
      : {}),
    ...(typeof values.fitOffsetX === 'number' &&
    Number.isFinite(values.fitOffsetX)
      ? { fitOffsetX: Number(values.fitOffsetX.toFixed(1)) }
      : {}),
    ...(typeof values.fitOffsetY === 'number' &&
    Number.isFinite(values.fitOffsetY)
      ? { fitOffsetY: Number(values.fitOffsetY.toFixed(1)) }
      : {}),
  };
  writeCalibrationMap(map);
}

export function getProductCalibrationLocal(
  ourSku: string
): Partial<SpriteCalibrationValues> | null {
  const key = toSkuStorageKey(ourSku);
  if (!key) return null;
  const map = readCalibrationMap();
  return map[key] ?? null;
}

export function clearProductCalibrationLocal(ourSku: string): void {
  const key = toSkuStorageKey(ourSku);
  if (!key) return;
  const map = readCalibrationMap();
  if (key in map) {
    delete map[key];
    writeCalibrationMap(map);
  }
}

/**
 * Built-in project prompt templates (stored in code/config so they are always
 * available offline and across devices, without any paid APIs).
 */
export const BUILTIN_SPRITE_PROMPTS: SpritePromptEntry[] = [
  {
    id: 'builtin_chain_fit_reset_prompt',
    titleRu: 'Посадка цепочек, сброс и промпты (LoveLook)',
    titleUa: 'Посадка ланцюжків, скидання та промпти (LoveLook)',
    category: 'chain',
    builtIn: true,
    createdAt: 1765800000000,
    text: `В моем PWA-проекте LoveLook (React 19, TypeScript, AdminSmartAiImporter.tsx, earringPlacement.ts, ARTryOnStudio.tsx) для категории цепочек (CHN-...) и других украшений сделай следующее:

1. Доработай посадку цепочек на шее/зоне декольте (в превью админки на фоне «Модель», а также в режимах примерки STUDIO и PHOTO и в handleDownloadSnapshot): задай естественную точку крепления и базовый масштаб/пропорции под основание шеи, чтобы края цепочки аккуратно прижимались к контуру шеи без «задирания» в пустое пространство, а ручные правки (anchor_x, anchor_y, поворот, перспектива, масштаб/сдвиг) применялись предсказуемо и сохранялись в карточке товара.
2. Добавь кнопку сброса настроек спрайта («Сбросить настройки спрайта» / «Сброс»), которая возвращает anchor_x, anchor_y, поворот (base_angle_deg), перспективу/наклон и ручной сдвиг/масштаб к значениям по умолчанию для выбранной категории и спрайта.
3. Реализуй сохранение этого промпта (и пользовательских/последних промптов для генерации или калибровки спрайтов) в интерфейсе/хранилище (например, в localStorage и/или в коде/конфиге проекта с возможностью быстро скопировать или применить повторно), не теряя локализацию RU/UA и работу без платных API.`,
    calibration: {
      anchorX: 0.5,
      anchorY: 0.14,
      baseAngleDeg: 0,
      tiltXDeg: 0,
      tiltYDeg: 0,
      defaultScale: 1,
      fitOffsetX: 0,
      fitOffsetY: 0,
    },
  },
  {
    id: 'builtin_chain_clean_drape',
    titleRu: 'Калибровка цепочки на шее (база)',
    titleUa: 'Калібрування ланцюжка на шиї (база)',
    category: 'chain',
    builtIn: true,
    createdAt: 1765799000000,
    text: 'Подготовь прозрачный PNG-спрайт цепочки: убрать фон и мелкие обрывки, сохранить ровную U-образную посадку по основанию шеи без задирания краёв в воздух, якорь X=0.50, Y=0.14, масштаб 1.00x, угол 0°.',
    calibration: {
      anchorX: 0.5,
      anchorY: 0.14,
      baseAngleDeg: 0,
      tiltXDeg: 0,
      tiltYDeg: 0,
      defaultScale: 1,
      fitOffsetX: 0,
      fitOffsetY: 0,
    },
  },
  {
    id: 'builtin_ring_calibration',
    titleRu: 'Калибровка кольца по ширине пальца',
    titleUa: 'Калібрування каблучки по ширині пальця',
    category: 'ring',
    builtIn: true,
    createdAt: 1765798000000,
    text: 'Подготовь AR-спрайт кольца в высоком разрешении: сохранить чёткость камней и передней дуги, мягко убрать выступающую заднюю шинку 3/4, центр якоря X=0.50, Y=0.50, базовый масштаб 1.00x.',
    calibration: {
      anchorX: 0.5,
      anchorY: 0.5,
      baseAngleDeg: 0,
      tiltXDeg: 0,
      tiltYDeg: 0,
      defaultScale: 1,
      fitOffsetX: 0,
      fitOffsetY: 0,
    },
  },
  {
    id: 'builtin_earring_calibration',
    titleRu: 'Калибровка 1 серьги (точка прокола)',
    titleUa: 'Калібрування 1 сережки (точка проколу)',
    category: 'earrings',
    builtIn: true,
    createdAt: 1765797000000,
    text: 'Выдели одну серьгу из пары без ореола фона, поставь маркер крепления точно на швензу/застёжку в точке прокола мочки уха (X=0.50, Y=0.15), масштаб 1.00x, угол 0°.',
    calibration: {
      anchorX: 0.5,
      anchorY: 0.15,
      baseAngleDeg: 0,
      tiltXDeg: 0,
      tiltYDeg: 0,
      defaultScale: 1,
      fitOffsetX: 0,
      fitOffsetY: 0,
    },
  },
];

function readRecentMap(): Record<string, number> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PROMPT_RECENTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    return {};
  }
}

function writeRecentMap(map: Record<string, number>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROMPT_RECENTS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function readCustomPrompts(): SpritePromptEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PROMPTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SpritePromptEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as SpritePromptEntry).id === 'string' &&
        typeof (item as SpritePromptEntry).text === 'string'
    );
  } catch {
    return [];
  }
}

function writeCustomPrompts(list: SpritePromptEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      PROMPTS_STORAGE_KEY,
      JSON.stringify(list.slice(0, 40))
    );
  } catch {
    // ignore storage errors
  }
}

export function loadSavedSpritePrompts(): SpritePromptEntry[] {
  const recents = readRecentMap();
  const custom = readCustomPrompts().map((entry) => ({
    ...entry,
    builtIn: false,
    lastUsedAt: recents[entry.id] ?? entry.lastUsedAt,
  }));
  const builtins = BUILTIN_SPRITE_PROMPTS.map((entry) => ({
    ...entry,
    lastUsedAt: recents[entry.id] ?? entry.lastUsedAt,
  }));

  const combined = [...custom, ...builtins];
  combined.sort((a, b) => {
    const aRecent = a.lastUsedAt ?? 0;
    const bRecent = b.lastUsedAt ?? 0;
    if (aRecent !== bRecent) return bRecent - aRecent;
    if (a.id === 'builtin_chain_fit_reset_prompt') return -1;
    if (b.id === 'builtin_chain_fit_reset_prompt') return 1;
    return b.createdAt - a.createdAt;
  });
  return combined;
}

export function saveCustomSpritePrompt(params: {
  title: string;
  text: string;
  category: string;
  calibration?: Partial<SpriteCalibrationValues>;
}): SpritePromptEntry[] {
  const cleanText = params.text.trim();
  if (!cleanText) return loadSavedSpritePrompts();
  const cleanTitle =
    params.title.trim() ||
    cleanText.split('\n')[0].trim().slice(0, 56) ||
    'Промпт калибровки';
  const now = Date.now();
  const existing = readCustomPrompts();
  // Deduplicate identical prompt texts by updating the existing entry
  const duplicateIdx = existing.findIndex(
    (item) => item.text.trim() === cleanText
  );
  let savedId: string;
  if (duplicateIdx >= 0) {
    savedId = existing[duplicateIdx].id;
    existing[duplicateIdx] = {
      ...existing[duplicateIdx],
      titleRu: cleanTitle,
      titleUa: cleanTitle,
      category: params.category || 'all',
      calibration: params.calibration ?? existing[duplicateIdx].calibration,
      lastUsedAt: now,
    };
  } else {
    savedId = `usr_${now}_${Math.random().toString(36).slice(2, 6)}`;
    existing.unshift({
      id: savedId,
      titleRu: cleanTitle,
      titleUa: cleanTitle,
      category: params.category || 'all',
      text: cleanText,
      builtIn: false,
      createdAt: now,
      lastUsedAt: now,
      calibration: params.calibration,
    });
  }
  writeCustomPrompts(existing);
  const recents = readRecentMap();
  recents[savedId] = now;
  writeRecentMap(recents);
  return loadSavedSpritePrompts();
}

export function markSpritePromptUsed(id: string): SpritePromptEntry[] {
  const recents = readRecentMap();
  recents[id] = Date.now();
  writeRecentMap(recents);
  return loadSavedSpritePrompts();
}

export function deleteCustomSpritePrompt(id: string): SpritePromptEntry[] {
  const next = readCustomPrompts().filter((item) => item.id !== id);
  writeCustomPrompts(next);
  return loadSavedSpritePrompts();
}
