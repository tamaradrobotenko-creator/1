/**
 * Centralized compact SKU generation, validation, duplicate protection, and normalized
 * SKU/text search utilities for LoveLook catalog, admin, and order workflows.
 *
 * Compact SKU template:
 *   [К][П]-[МОДЕЛЬ]-[РАЗМЕР]  (for sized items: rings K, chains C, bracelets B)
 *   [К][П]-[МОДЕЛЬ]           (for one-size/universal items & earrings S, pendants P, brooches R)
 *
 * First 2 uppercase Latin letters [К][П]:
 *   Category (К): K (rings), S (earrings), C (chains), B (bracelets), P (pendants), R (brooches)
 *   Coating  (П): G (18K/585 gold), W (white gold / rhodium / silver), M (bicolor / mix)
 *
 * Examples:
 *   KG-47158-175   (ring, 18K gold, model 47158, size 17.5)
 *   CW-93649-45    (chain, white gold / rhodium, model 93649, 45 cm)
 *   BG-3104-18     (bracelet, 18K gold, model 3104, 18 cm)
 *   SG-4821        (earrings, 18K gold, model 4821 — no size suffix)
 *   PW-1204        (pendant, rhodium, model 1204 — no size suffix)
 *   RM-2088        (brooch, mixed/bicolor, model 2088 — no size suffix)
 */

export const STRUCTURED_SKU_REGEX =
  /^[KSCBPR][GWM]-[A-Z0-9]{2,10}(?:-[A-Z0-9]{1,8})?$/;

export const SHORT_SEQUENTIAL_SKU_REGEX = /^[A-Z]{2}\d{3,6}$/;

const SIZED_CATEGORY_LETTERS = new Set(['K', 'C', 'B', 'R']);

const CYRILLIC_TO_LATIN_MAP: Record<string, string> = {
  а: 'A',
  б: 'B',
  в: 'V',
  г: 'G',
  ґ: 'G',
  д: 'D',
  е: 'E',
  ё: 'E',
  є: 'E',
  ж: 'ZH',
  з: 'Z',
  и: 'I',
  і: 'I',
  ї: 'I',
  й: 'Y',
  к: 'K',
  л: 'L',
  м: 'M',
  н: 'N',
  о: 'O',
  п: 'P',
  р: 'R',
  с: 'S',
  т: 'T',
  у: 'U',
  ф: 'F',
  х: 'H',
  ц: 'C',
  ч: 'CH',
  ш: 'SH',
  щ: 'SH',
  ы: 'Y',
  э: 'E',
  ю: 'U',
  я: 'YA',
};

function transliterateToAsciiUpper(raw: string): string {
  let out = '';
  for (const ch of raw.toLowerCase()) {
    if (CYRILLIC_TO_LATIN_MAP[ch]) {
      out += CYRILLIC_TO_LATIN_MAP[ch];
    } else if (/[a-z0-9._]/.test(ch)) {
      out += ch.toUpperCase();
    }
  }
  return out;
}

/**
 * Resolves the 1-letter category code `[К]`:
 * K (кольца), S (серьги), C (цепочки), B (браслеты), P (кулоны/подвески), R (броши).
 */
export function getCategorySkuCode(category?: string | null): string {
  const norm = (category || '').trim().toLowerCase();
  if (
    norm === 'ring' ||
    norm === 'rings' ||
    norm === 'k' ||
    norm.includes('кольц') ||
    norm.includes('каблуч')
  ) {
    return 'K';
  }
  if (
    norm === 'earring' ||
    norm === 'earrings' ||
    norm === 'cuff' ||
    norm === 's' ||
    norm.includes('серьг') ||
    norm.includes('сереж') ||
    norm.includes('пусет') ||
    norm.includes('конго') ||
    norm.includes('кафф')
  ) {
    return 'S';
  }
  if (
    norm === 'chain' ||
    norm === 'chains' ||
    norm === 'c' ||
    norm.includes('цепоч') ||
    norm.includes('ланцюж') ||
    norm.includes('колье') ||
    norm.includes('кольє')
  ) {
    return 'C';
  }
  if (
    norm === 'bracelet' ||
    norm === 'bracelets' ||
    norm === 'anklet' ||
    norm === 'b' ||
    norm.includes('браслет') ||
    norm.includes('ногу')
  ) {
    return 'B';
  }
  if (
    norm === 'brooch' ||
    norm === 'r' ||
    norm.includes('брош') ||
    norm.includes('булавк')
  ) {
    return 'R';
  }
  if (
    norm === 'pendant' ||
    norm === 'pendants' ||
    norm === 'cross' ||
    norm === 'set' ||
    norm === 'p' ||
    norm.includes('кулон') ||
    norm.includes('подвес') ||
    norm.includes('підвіс') ||
    norm.includes('крест') ||
    norm.includes('хрест') ||
    norm.includes('комплект')
  ) {
    return 'P';
  }
  return 'P';
}

/**
 * Returns true if the category uses a 3rd size/length segment in its compact SKU
 * (rings `K`, chains `C`, bracelets `B`). Earrings `S`, pendants `P`, brooches `R` do not.
 */
export function isSizedSkuCategory(categoryOrCode?: string | null): boolean {
  const raw = (categoryOrCode || '').trim();
  if (!raw) return false;
  if (raw.length === 1 && SIZED_CATEGORY_LETTERS.has(raw.toUpperCase())) {
    return true;
  }
  return SIZED_CATEGORY_LETTERS.has(getCategorySkuCode(raw));
}

export interface DetectedCoatingInfo {
  /** Compact 1-letter coating code: G (gold 18K/585), W (white gold / rhodium), M (mix / bicolor) */
  code: 'G' | 'W' | 'M';
  labelRu: string;
  labelUa: string;
  metalTone: 'yellow_gold' | 'rose_gold' | 'silver' | 'mixed';
  matched: boolean;
}

const BICOLOR_COATING_RE =
  /биколор|біколор|комбин|комбін|bicolor|bikolor|\bmixed\b|\bmix\b/i;

const WHITE_GOLD_RHODIUM_RE =
  /род[иій]|родіюв|родиров|бел\w*\s*золот|біл\w*\s*золот|бел\w*\s*позолот|біл\w*\s*позолот|rhod|rod[iyj]|white[-_\s]*gold|b[ei]l[oeay]*[-_\s]*zolot|bel[-_\s]*zolot|платин/i;

const ROSE_GOLD_585_RE =
  /ро\s*585|р\.?\s*о\.?\s*585|\b585\b|розов\w*\s*золот|рожев\w*\s*золот|розов|рожев|красн\w*\s*золот|червон\w*\s*золот|rose[-_\s]*gold|rozov|rozhev|po[-_\s]*585/i;

const STEEL_COATING_RE = /сталь|steel|stainless/i;

const SILVER_COATING_RE = /серебр|сріб|silver|\b925\b/i;

const YELLOW_GOLD_18K_RE =
  /18\s*[кk]|18к|лимон|ж[её]лт|жовт|yellow[-_\s]*gold|позолот|золот|pozolot|gold/i;

function matchCoatingSignal(raw: string): DetectedCoatingInfo | null {
  const norm = (raw || '').trim().toLowerCase();
  if (!norm) return null;

  if (BICOLOR_COATING_RE.test(norm)) {
    return {
      code: 'M',
      labelRu: 'Биколор',
      labelUa: 'Біколор',
      metalTone: 'mixed',
      matched: true,
    };
  }
  // White gold / Rhodium MUST be checked BEFORE generic "позолота" / "18K"
  // because suppliers often write "позолота Біле Золото" or URL "...pozolota-bile-zoloto..."
  if (WHITE_GOLD_RHODIUM_RE.test(norm)) {
    return {
      code: 'W',
      labelRu: 'Родий',
      labelUa: 'Родій',
      metalTone: 'silver',
      matched: true,
    };
  }
  if (STEEL_COATING_RE.test(norm)) {
    return {
      code: 'W',
      labelRu: 'Сталь',
      labelUa: 'Сталь',
      metalTone: 'silver',
      matched: true,
    };
  }
  if (SILVER_COATING_RE.test(norm)) {
    return {
      code: 'W',
      labelRu: 'Серебро 925',
      labelUa: 'Срібло 925',
      metalTone: 'silver',
      matched: true,
    };
  }
  if (ROSE_GOLD_585_RE.test(norm)) {
    return {
      code: 'G',
      labelRu: 'Позолота РО 585',
      labelUa: 'Позолота РО 585',
      metalTone: 'rose_gold',
      matched: true,
    };
  }
  if (YELLOW_GOLD_18K_RE.test(norm)) {
    return {
      code: 'G',
      labelRu: 'Позолота 18К',
      labelUa: 'Позолота 18K',
      metalTone: 'yellow_gold',
      matched: true,
    };
  }
  return null;
}

/**
 * Auto-detects jewelry coating from explicit coating field, product title (RU/UA),
 * supplier URL slug, and the top product header section of raw page text.
 * Prioritizes White Gold / Rhodium ("біле золото", "белое золото", "родий") -> `W`
 * and Bicolor/Mix -> `M` over generic gold (`G`).
 */
export function detectCoatingFromContext(input: {
  coating?: string | null;
  nameRu?: string | null;
  nameUa?: string | null;
  rawText?: string | null;
  supplierUrl?: string | null;
}): DetectedCoatingInfo {
  const titleAndUrl = [
    input.nameRu || '',
    input.nameUa || '',
    input.supplierUrl || '',
  ]
    .filter(Boolean)
    .join(' ');

  const rawHead = (input.rawText || '').trim().slice(0, 1200);
  const combinedContext = [titleAndUrl, rawHead].filter(Boolean).join(' ');

  // 1. Respect explicit non-default finish (W or M)
  const explicitMatch = matchCoatingSignal(input.coating || '');
  if (explicitMatch && explicitMatch.code !== 'G') {
    return explicitMatch;
  }

  // 2. Check title + URL + top of rawText for strong White Gold / Rhodium / Mix signals
  const titleUrlMatch = matchCoatingSignal(titleAndUrl);
  if (titleUrlMatch && titleUrlMatch.code !== 'G') {
    return titleUrlMatch;
  }
  const rawHeadMatch = matchCoatingSignal(rawHead);
  if (rawHeadMatch && rawHeadMatch.code !== 'G') {
    return rawHeadMatch;
  }

  // 3. Otherwise fall back to explicit coating, title/URL, rawText, or G default
  if (explicitMatch) return explicitMatch;
  if (titleUrlMatch) return titleUrlMatch;
  if (rawHeadMatch) return rawHeadMatch;

  const fallbackMatch = matchCoatingSignal(combinedContext);
  if (fallbackMatch) return fallbackMatch;

  return {
    code: 'G',
    labelRu: 'Позолота 18К',
    labelUa: 'Позолота 18K',
    metalTone: 'yellow_gold',
    matched: false,
  };
}

/**
 * Auto-detects jewelry category from Russian/Ukrainian titles or Latin URL slugs.
 */
export function detectCategoryFromContext(input: {
  nameRu?: string | null;
  nameUa?: string | null;
  rawText?: string | null;
  supplierUrl?: string | null;
}): string | null {
  const text = [
    input.nameRu || '',
    input.nameUa || '',
    input.supplierUrl || '',
    (input.rawText || '').trim().slice(0, 600),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (!text) return null;
  if (/кафф|kaff|cuff/.test(text)) return 'cuff';
  if (/браслет\s+на\s+ногу|anklet|na-nogu/.test(text)) return 'anklet';
  if (
    /цепоч|ланцюж|колье|кольє|lants[iy]?uzh|cepoch|tsepoch|chain|necklace/.test(
      text
    )
  )
    return 'chain';
  if (/кольц|каблуч|kabluch|kolts|kolc|\bring\b/.test(text)) return 'ring';
  if (/серьг|сереж|пусет|конго|serezh|serg|puset|earring/.test(text))
    return 'earrings';
  if (/браслет|braslet|bracelet/.test(text)) return 'bracelet';
  if (/крест|хрест|khrest|krest|cross/.test(text)) return 'cross';
  if (/кулон|подвес|підвіс|kulon|pidvis|podves|pendant/.test(text))
    return 'pendant';
  if (/брош|булавк|brosh|brooch/.test(text)) return 'brooch';
  if (/комплект|набор|набір|komplekt|nabir/.test(text)) return 'set';
  return null;
}

/**
 * Extracts a supplier product code from URL slug or raw page text
 * (e.g. "lantsiuzhok-xuping-93649-shyryna" -> "93649", "p3281247158" -> "3281247158").
 */
export function extractSupplierSkuFromContext(input: {
  supplierUrl?: string | null;
  rawText?: string | null;
  nameRu?: string | null;
  nameUa?: string | null;
}): string {
  const raw = (input.rawText || '').slice(0, 2500);
  const explicitMatch = raw.match(
    /(?:артикул|арт\.?|код(?:\s+товар[ау])?|sku)\s*[:#№-]?\s*([A-Za-zА-Яа-яЁёІіЇїЄє0-9_/-]{3,20})/i
  );
  if (explicitMatch?.[1]) {
    return explicitMatch[1].trim();
  }

  const url = (input.supplierUrl || '').trim();
  if (url) {
    const promId = url.match(/\/p(\d{5,12})[-/]/i);
    if (promId?.[1]) return promId[1];
    const slugNum = url.match(/[-_/](\d{4,10})(?:[-_/]|$)/);
    if (slugNum?.[1]) return slugNum[1];
  }

  const title = `${input.nameRu || ''} ${input.nameUa || ''}`;
  const titleNum = title.match(/\b(\d{4,10})\b/);
  if (titleNum?.[1]) return titleNum[1];

  return '';
}

/**
 * Resolves the 1-letter coating code `[П]`: `G`, `W`, or `M`.
 */
export function getCoatingSkuCode(
  coating?: string | null,
  contextText?: string | null
): 'G' | 'W' | 'M' {
  const detected = detectCoatingFromContext({
    coating,
    rawText: contextText,
  });
  return detected.code;
}

/**
 * Formats `[МОДЕЛЬ]` from supplier SKU (prefers clean 4–6 digit model number like `93649`
 * from `_93649Б3-4` or last 5 digits of long numeric IDs) or generates a 4-digit number.
 */
export function formatModelSkuCode(supplierSku?: string | null): string {
  const raw = (supplierSku || '').trim();
  if (raw) {
    // Prefer a clear 4..6-digit core model number inside noisy supplier codes like "_93649Б3-4"
    const coreDigits = raw.match(/(\d{4,6})/);
    if (coreDigits?.[1]) {
      return coreDigits[1];
    }
    const cleaned = transliterateToAsciiUpper(raw).replace(/[^A-Z0-9]/g, '');
    if (cleaned.length >= 2) {
      if (/^\d+$/.test(cleaned) && cleaned.length > 6) {
        return cleaned.slice(-5);
      }
      if (cleaned.length > 6) {
        return cleaned.slice(-6);
      }
      return cleaned;
    }
  }
  const num = Math.floor(1000 + Math.random() * 9000);
  return String(num);
}

/**
 * Formats a variant size/length into the compact 3rd SKU block `[РАЗМЕР]`:
 * - Returns `''` (empty — omit 3rd block!) for universal/adjustable/one-size or multi-variant parents.
 * - "17" / "17.0" -> "17"
 * - "17.5" / "17,5" -> "175"
 * - "45 см" / "45cm" -> "45"
 * - "50 см" -> "50"
 * - "18.5 см" -> "185"
 * - "17-19 см" -> "1719"
 */
export function formatSizeSkuToken(
  size?: string | null,
  totalVariantsCount = 1
): string {
  if (totalVariantsCount > 1) {
    return '';
  }
  const raw = (size || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();

  if (
    /универсал|універсал|universal|стандарт|standard|one\s*size|^std$|^uni$|регулир|регульов|раздвиж|розсув|безразмер|безрозмір|adjustable|^adj$|^mix$/i.test(
      lower
    )
  ) {
    return '';
  }

  // Range with optional unit: "17-19 см" -> "1719"
  const rangeMatch = lower.match(
    /^(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)\s*(?:см|cm|мм|mm)?$/i
  );
  if (rangeMatch) {
    const a = rangeMatch[1].replace(/[.,]0+$/, '').replace(/[.,]/g, '');
    const b = rangeMatch[2].replace(/[.,]0+$/, '').replace(/[.,]/g, '');
    return `${a}${b}`.slice(0, 6);
  }

  // Single number with optional cm/mm unit: "17.5" -> "175", "17.0" -> "17", "45 см" -> "45"
  const singleNum = lower.match(/^(\d+(?:[.,]\d+)?)\s*(?:см|cm|мм|mm)?$/i);
  if (singleNum) {
    const cleaned = singleNum[1].replace(',', '.').replace(/\.0+$/, '');
    // Compact half-sizes without dot: 17.5 -> 175, 16.5 -> 165
    return cleaned.replace('.', '');
  }

  // Fallback compact ASCII alphanumeric token
  const ascii = transliterateToAsciiUpper(raw).replace(/[^A-Z0-9]/g, '');
  return ascii.slice(0, 6);
}

/**
 * Normalizes a user-entered SKU for storage (uppercase, single ASCII hyphens, no spaces).
 */
export function normalizeSkuCode(raw: string): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/[–—_\s/]+/g, '-')
    .replace(/[^A-Z0-9.-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Normalizes SKU for duplicate checks and instant search:
 * case-insensitive and strips spaces, dashes, underscores, slashes, and '#'.
 */
export function normalizeSkuSearchKey(raw: string | null | undefined): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-–—_/#]+/g, '');
}

/**
 * Even looser key that also strips decimal punctuation for fallback search
 * (e.g., searching "kg47158175" matches "KG-47158-175" or legacy "RNG-G18-47158-17.5").
 */
export function normalizeSkuCompactKey(raw: string | null | undefined): string {
  return normalizeSkuSearchKey(raw).replace(/[.,]+/g, '');
}

export interface SkuValidationResult {
  valid: boolean;
  isStandardTemplate: boolean;
  normalized: string;
  error?: string;
  hint?: string;
}

/**
 * Validates compact SKU format `[К][П]-[МОДЕЛЬ]` or `[К][П]-[МОДЕЛЬ]-[РАЗМЕР]`.
 * Allows legacy SKUs without blocking save, while flagging invalid characters/emptiness.
 */
export function validateStructuredSku(raw: string): SkuValidationResult {
  const trimmed = (raw || '').trim();
  const normalized = normalizeSkuCode(trimmed);
  if (!trimmed || !normalized) {
    return {
      valid: false,
      isStandardTemplate: false,
      normalized: '',
      error: 'Укажите артикул (SKU) в формате [К][П]-[МОДЕЛЬ]-[РАЗМЕР], например CW-93649-45.',
    };
  }
  if (normalized.length < 3) {
    return {
      valid: false,
      isStandardTemplate: false,
      normalized,
      error: 'Артикул слишком короткий (минимум 3 символа).',
    };
  }
  if (/[^A-Za-z0-9._\-\s]/.test(trimmed)) {
    return {
      valid: false,
      isStandardTemplate: false,
      normalized,
      error: 'Используйте только латинские буквы, цифры и дефис.',
    };
  }

  const isStandardTemplate =
    SHORT_SEQUENTIAL_SKU_REGEX.test(normalized) ||
    STRUCTURED_SKU_REGEX.test(normalized);
  if (!isStandardTemplate) {
    return {
      valid: true,
      isStandardTemplate: false,
      normalized,
      hint: 'Рекомендуемый короткий формат: SP001, CP012, CR005, BP003, RP018 (или [К][П]-[МОДЕЛЬ])',
    };
  }

  return {
    valid: true,
    isStandardTemplate: true,
    normalized,
  };
}

/**
 * Resolves the 2-letter short sequential SKU prefix:
 *   Category: S (earrings/cuff), C (chain), B (bracelet/anklet), R (ring), P (pendant/cross), K (brooch), N (set)
 *   Coating:  P (позолота / gold), R (родий / rhodium / silver / steel), M (микс / bicolor)
 *
 * Examples:
 *   Серьги + позолота -> SP   | Серьги + родий -> SR
 *   Цепочка + позолота -> CP  | Цепочка + родий -> CR
 *   Браслет + позолота -> BP  | Браслет + родий -> BR
 *   Кольцо + позолота -> RP   | Кольцо + родий -> RR
 */
export function getShortSkuPrefix(
  category?: string | null,
  coating?: string | null
): string {
  const normCat = (category || '').trim().toLowerCase();
  let catLetter = 'S';
  if (
    normCat === 'earring' ||
    normCat === 'earrings' ||
    normCat === 'cuff' ||
    normCat.includes('серьг') ||
    normCat.includes('сереж') ||
    normCat.includes('кафф')
  ) {
    catLetter = 'S';
  } else if (
    normCat === 'chain' ||
    normCat === 'chains' ||
    normCat.includes('цепоч') ||
    normCat.includes('ланцюж') ||
    normCat.includes('колье') ||
    normCat.includes('кольє')
  ) {
    catLetter = 'C';
  } else if (
    normCat === 'bracelet' ||
    normCat === 'bracelets' ||
    normCat === 'anklet' ||
    normCat.includes('браслет')
  ) {
    catLetter = 'B';
  } else if (
    normCat === 'ring' ||
    normCat === 'rings' ||
    normCat.includes('кольц') ||
    normCat.includes('каблуч')
  ) {
    catLetter = 'R';
  } else if (
    normCat === 'pendant' ||
    normCat === 'pendants' ||
    normCat === 'cross' ||
    normCat.includes('кулон') ||
    normCat.includes('подвес') ||
    normCat.includes('підвіс') ||
    normCat.includes('крест') ||
    normCat.includes('хрест')
  ) {
    catLetter = 'P';
  } else if (
    normCat === 'brooch' ||
    normCat.includes('брош') ||
    normCat.includes('булавк')
  ) {
    catLetter = 'K';
  } else if (normCat === 'set' || normCat.includes('комплект')) {
    catLetter = 'N';
  }

  const normCoat = (coating || '').trim().toLowerCase();
  let coatLetter = 'P';
  if (BICOLOR_COATING_RE.test(normCoat)) {
    coatLetter = 'M';
  } else if (
    WHITE_GOLD_RHODIUM_RE.test(normCoat) ||
    /сталь|steel|серебр|сріб|silver/i.test(normCoat)
  ) {
    coatLetter = 'R';
  } else {
    coatLetter = 'P';
  }

  return `${catLetter}${coatLetter}`;
}

/**
 * Auto-generates the next free short sequential SKU for a given category + coating
 * by scanning existing DB SKUs with the same 2-letter prefix (e.g., SP001, CP014, RR008).
 * Preserves digit width (>= 3 digits, e.g. SP00142 -> SP00143).
 */
export function generateShortSequentialSku(params: {
  category?: string | null;
  coating?: string | null;
  existingSkus?: Iterable<string | null | undefined>;
  minDigits?: number;
  offset?: number;
}): string {
  const prefix = getShortSkuPrefix(params.category, params.coating);
  const taken = new Set<string>();
  let maxNum = 0;
  let detectedWidth = params.minDigits ?? 3;

  const prefixRegex = new RegExp(`^${prefix}-?(\\d{1,7})$`, 'i');

  if (params.existingSkus) {
    for (const raw of params.existingSkus) {
      if (!raw) continue;
      const key = normalizeSkuSearchKey(raw);
      if (key) taken.add(key);

      const clean = normalizeSkuCode(raw);
      const match = clean.match(prefixRegex);
      if (match) {
        const digitsStr = match[1];
        const parsed = parseInt(digitsStr, 10);
        if (Number.isFinite(parsed) && parsed > maxNum) {
          maxNum = parsed;
        }
        if (digitsStr.length > detectedWidth && digitsStr.length <= 5) {
          detectedWidth = digitsStr.length;
        }
      }
    }
  }

  const startNum = Math.max(1, maxNum + 1 + (params.offset ?? 0));
  for (let n = startNum; n < startNum + 10000; n++) {
    const candidate = `${prefix}${String(n).padStart(detectedWidth, '0')}`;
    if (!taken.has(normalizeSkuSearchKey(candidate))) {
      return candidate;
    }
  }

  return `${prefix}${String(Date.now()).slice(-5)}`;
}

export interface GenerateStructuredSkuParams {
  category?: string | null;
  coating?: string | null;
  supplierSku?: string | null;
  size?: string | null;
  sizes?: Array<string | null | undefined>;
  existingSkus?: Iterable<string | null | undefined>;
  /** Optional context (titles/URL/rawText) so coating/category stay accurate even before AI parse */
  nameRu?: string | null;
  nameUa?: string | null;
  rawText?: string | null;
  supplierUrl?: string | null;
  /** Force a fresh random 4-digit model code instead of reusing supplierSku */
  forceNewModelCode?: boolean;
}

/**
 * Ensures `candidateSku` does not collide with any SKU in `existingSkus`
 * (using case- and dash-insensitive comparison).
 * If a collision occurs, increments/replaces the `[МОДЕЛЬ]` segment cleanly.
 */
export function ensureUniqueSku(
  candidateSku: string,
  existingSkus?: Iterable<string | null | undefined>
): string {
  const normalizedCandidate = normalizeSkuCode(candidateSku);
  if (!existingSkus) return normalizedCandidate;

  const taken = new Set<string>();
  for (const s of existingSkus) {
    const key = normalizeSkuSearchKey(s);
    if (key) taken.add(key);
  }

  if (!taken.has(normalizeSkuSearchKey(normalizedCandidate))) {
    return normalizedCandidate;
  }

  const parts = normalizedCandidate.split('-');
  // Compact format: [КП]-[МОДЕЛЬ] (2 parts) or [КП]-[МОДЕЛЬ]-[РАЗМЕР] (3 parts)
  if (
    (parts.length === 2 || parts.length === 3) &&
    /^[KSCBPR][GWM]$/.test(parts[0])
  ) {
    const prefix = parts[0];
    const model = parts[1];
    const sizeSuffix = parts.length === 3 ? `-${parts[2]}` : '';

    for (let i = 2; i <= 99; i++) {
      const nextModel =
        model.length <= 7 ? `${model}V${i}` : `${model.slice(0, 6)}V${i}`;
      const attempt = `${prefix}-${nextModel}${sizeSuffix}`;
      if (!taken.has(normalizeSkuSearchKey(attempt))) {
        return attempt;
      }
    }
    for (let attemptIdx = 0; attemptIdx < 80; attemptIdx++) {
      const rnd = String(Math.floor(1000 + Math.random() * 9000));
      const attempt = `${prefix}-${rnd}${sizeSuffix}`;
      if (!taken.has(normalizeSkuSearchKey(attempt))) {
        return attempt;
      }
    }
  }

  for (let i = 2; i <= 999; i++) {
    const attempt = `${normalizedCandidate}-${i}`;
    if (!taken.has(normalizeSkuSearchKey(attempt))) {
      return attempt;
    }
  }

  return `${normalizedCandidate}-${Date.now().toString().slice(-4)}`;
}

/**
 * Generates a compact SKU in `[К][П]-[МОДЕЛЬ]-[РАЗМЕР]` (or `[К][П]-[МОДЕЛЬ]`) format
 * with collision protection against `existingSkus`.
 */
export function generateStructuredSku(
  params: GenerateStructuredSkuParams = {}
): string {
  const inferredCategory =
    params.category ||
    detectCategoryFromContext({
      nameRu: params.nameRu,
      nameUa: params.nameUa,
      rawText: params.rawText,
      supplierUrl: params.supplierUrl,
    });
  const catLetter = getCategorySkuCode(inferredCategory);

  const detectedCoating = detectCoatingFromContext({
    coating: params.coating,
    nameRu: params.nameRu,
    nameUa: params.nameUa,
    rawText: params.rawText,
    supplierUrl: params.supplierUrl,
  });
  const coatLetter = detectedCoating.code;

  const effectiveSupplierSku =
    params.supplierSku ||
    extractSupplierSkuFromContext({
      supplierUrl: params.supplierUrl,
      rawText: params.rawText,
      nameRu: params.nameRu,
      nameUa: params.nameUa,
    });

  const modelCode = params.forceNewModelCode
    ? formatModelSkuCode(null)
    : formatModelSkuCode(effectiveSupplierSku);

  const prefix = `${catLetter}${coatLetter}`;
  const validSizes = (params.sizes || [])
    .map((s) => (s || '').trim())
    .filter(Boolean);

  // Only rings (K), chains (C), and bracelets (B) get a 3rd size/length block,
  // and only when there is a single concrete non-universal size.
  let sizeToken = '';
  if (isSizedSkuCategory(catLetter)) {
    const effectiveSize =
      validSizes.length === 1
        ? validSizes[0]
        : validSizes.length > 1
          ? null
          : params.size;
    sizeToken = formatSizeSkuToken(
      effectiveSize,
      validSizes.length > 1 ? validSizes.length : 1
    );
  }

  const candidate = sizeToken
    ? `${prefix}-${modelCode}-${sizeToken}`
    : `${prefix}-${modelCode}`;

  return ensureUniqueSku(candidate, params.existingSkus);
}

/**
 * Builds a clean `variant_sku` for a `product_variants` row:
 * - For sized categories (K, C, B) with a concrete size:
 *     parent `CW-93649` + `45 см`   -> `CW-93649-45`
 *     parent `KG-47158-17` + `17.5` -> `KG-47158-175`
 * - For non-sized categories (S, P, R) or universal sizes:
 *     parent `SG-4821` + `Универсальный` -> `SG-4821` (no 3rd block!)
 */
export function buildVariantSku(
  parentSku: string,
  variantSize: string
): string {
  const cleanParent = normalizeSkuCode(parentSku) || 'SP001';
  const trimmedSize = (variantSize || '').trim();
  const adjMatch = trimmedSize.match(
    /^(\d+(?:[.,]\d+)?)\s*\+\s*(\d+(?:[.,]\d+)?)\s*(?:см|cm)?$/i
  );
  const sizeToken = adjMatch
    ? `${adjMatch[1].replace(/[.,]/g, '')}P${adjMatch[2].replace(/[.,]/g, '')}`
    : formatSizeSkuToken(variantSize, 1);

  // Short sequential format e.g. SP001, CP012, BR004, RP018
  if (SHORT_SEQUENTIAL_SKU_REGEX.test(cleanParent)) {
    const catLetter = cleanParent[0];
    const isSized =
      catLetter === 'C' || catLetter === 'B' || catLetter === 'R';
    if (!isSized || !sizeToken) {
      return cleanParent;
    }
    return `${cleanParent}-${sizeToken}`;
  }

  const parts = cleanParent.split('-');

  // Compact format [КП]-[МОДЕЛЬ] or [КП]-[МОДЕЛЬ]-[РАЗМЕР]
  if (parts.length >= 2 && /^[KSCBPR][GWM]$/.test(parts[0])) {
    const catLetter = parts[0][0];
    const base = `${parts[0]}-${parts[1]}`;
    if (!isSizedSkuCategory(catLetter) || !sizeToken) {
      return base;
    }
    return `${base}-${sizeToken}`;
  }

  // Legacy 4-part SKU fallback (e.g. RNG-G18-47158-MIX)
  if (parts.length === 4) {
    if (!sizeToken) return `${parts[0]}-${parts[1]}-${parts[2]}`;
    return `${parts[0]}-${parts[1]}-${parts[2]}-${sizeToken}`;
  }

  return sizeToken ? `${cleanParent}-${sizeToken}` : cleanParent;
}

/**
 * Checks whether a SKU collides with any item in a list of existing records.
 */
export function findDuplicateSkuMatch<
  T extends { id?: string; our_sku?: string | null; name_ru?: string | null },
>(
  candidateSku: string,
  records: readonly T[],
  excludeId?: string | null
): T | null {
  const targetKey = normalizeSkuSearchKey(candidateSku);
  if (!targetKey) return null;
  for (const item of records) {
    if (excludeId && item.id && item.id === excludeId) continue;
    if (normalizeSkuSearchKey(item.our_sku) === targetKey) {
      return item;
    }
  }
  return null;
}

export interface SearchMatchResult {
  matched: boolean;
  score: number;
  matchedBySku: boolean;
}

/**
 * Instant case-insensitive & dash/space-normalized search across SKU fields and text fields.
 * Supports searching both by full code (`CW-93649-45`, `cw9364945`) and by model number (`93649`).
 * Returns a relevance score so exact/model/prefix SKU matches always sort to the top.
 */
export function matchesSkuOrTextSearch(
  rawQuery: string,
  targets: {
    skus?: Array<string | null | undefined>;
    texts?: Array<string | null | undefined>;
  }
): SearchMatchResult {
  const trimmed = (rawQuery || '').trim();
  if (!trimmed) {
    return { matched: true, score: 0, matchedBySku: false };
  }

  const lowerQuery = trimmed.toLowerCase();
  const skuKey = normalizeSkuSearchKey(trimmed);
  const compactSkuKey = normalizeSkuCompactKey(trimmed);

  let bestSkuScore = 0;
  if (skuKey && targets.skus && targets.skus.length > 0) {
    for (const rawSku of targets.skus) {
      if (!rawSku) continue;
      const itemKey = normalizeSkuSearchKey(rawSku);
      if (!itemKey) continue;

      if (itemKey === skuKey) {
        bestSkuScore = Math.max(bestSkuScore, 100);
        break;
      }

      // Exact match on the model block (e.g. querying "93649" matches "CW-93649-45" or "CW-93649")
      const segments = rawSku
        .trim()
        .toLowerCase()
        .split(/[\s\-–—_/]+/)
        .filter(Boolean);
      if (segments.length >= 2 && segments[1] === skuKey) {
        bestSkuScore = Math.max(bestSkuScore, 92);
      } else if (itemKey.startsWith(skuKey)) {
        bestSkuScore = Math.max(bestSkuScore, 85);
      } else if (itemKey.includes(skuKey)) {
        bestSkuScore = Math.max(bestSkuScore, 72);
      } else if (compactSkuKey.length >= 3) {
        const itemCompact = normalizeSkuCompactKey(rawSku);
        if (itemCompact === compactSkuKey) {
          bestSkuScore = Math.max(bestSkuScore, 95);
        } else if (itemCompact.includes(compactSkuKey)) {
          bestSkuScore = Math.max(bestSkuScore, 60);
        }
      }
    }
  }

  if (bestSkuScore > 0) {
    return { matched: true, score: bestSkuScore, matchedBySku: true };
  }

  // Fallback to multi-token text search across names/descriptions/coatings/sizes
  const haystack = (targets.texts || [])
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (!haystack) {
    return { matched: false, score: 0, matchedBySku: false };
  }

  if (haystack.includes(lowerQuery)) {
    return { matched: true, score: 35, matchedBySku: false };
  }

  const tokens = lowerQuery.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((tok) => haystack.includes(tok))) {
    return { matched: true, score: 25, matchedBySku: false };
  }

  return { matched: false, score: 0, matchedBySku: false };
}

/**
 * Sanitizes a variant size label without altering numeric dimensions/sizes.
 * Preserves exact numbers (16.5, 17, 50 см, 450 мм) and normalizes decimal commas
 * in numeric ring/chain sizes while keeping text labels clean.
 */
export function sanitizeVariantSize(raw: string | null | undefined): string {
  const trimmed = (raw || '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return 'Універсальний';

  // Preserve adjustable length notation e.g. "45 + 5 см" -> "45+5 см"
  const adjLen = trimmed.match(
    /^(\d+(?:[.,]\d+)?)\s*\+\s*(\d+(?:[.,]\d+)?)\s*(?:см|cm)?$/i
  );
  if (adjLen) {
    const base = adjLen[1].replace(',', '.');
    const ext = adjLen[2].replace(',', '.');
    return `${base}+${ext} см`;
  }

  const pureNum = trimmed.match(/^(\d+)[,.](\d+)$/);
  if (pureNum) {
    const trimmedFrac = pureNum[2].replace(/0+$/, '');
    return trimmedFrac ? `${pureNum[1]}.${trimmedFrac}` : pureNum[1];
  }

  const numWithUnit = trimmed.match(
    /^(\d+(?:[.,]\d+)?)\s*(см|мм|cm|mm)$/i
  );
  if (numWithUnit) {
    const val = numWithUnit[1].replace(',', '.');
    const unitRaw = numWithUnit[2].toLowerCase();
    const unit = unitRaw === 'cm' ? 'см' : unitRaw === 'mm' ? 'мм' : unitRaw;
    return `${val} ${unit}`;
  }

  return trimmed;
}
