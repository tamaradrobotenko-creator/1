import React, { useEffect, useMemo, useState } from 'react';
import { Calculator, Check, Info, Ruler, X } from 'lucide-react';
import { RING_SUPPLIER_TABLE, RingSizingStandard } from '../lib/smartStudioCore';
import { AppLanguage } from '../types/jewelry';

interface RingSizeRow {
  size: string;
  diameterMm: number;
  circumferenceMm: number;
}

const RING_SIZE_CHART: RingSizeRow[] = [
  { size: '15.5', diameterMm: 15.5, circumferenceMm: 48.7 },
  { size: '16', diameterMm: 16.0, circumferenceMm: 50.3 },
  { size: '16.5', diameterMm: 16.5, circumferenceMm: 51.8 },
  { size: '17', diameterMm: 17.0, circumferenceMm: 53.4 },
  { size: '17.5', diameterMm: 17.5, circumferenceMm: 55.0 },
  { size: '18', diameterMm: 18.0, circumferenceMm: 56.5 },
  { size: '18.5', diameterMm: 18.5, circumferenceMm: 58.1 },
  { size: '19', diameterMm: 19.0, circumferenceMm: 59.7 },
  { size: '19.5', diameterMm: 19.5, circumferenceMm: 61.3 },
  { size: '20', diameterMm: 20.0, circumferenceMm: 62.8 },
  { size: '20.5', diameterMm: 20.5, circumferenceMm: 64.4 },
];

const SUPPLIER_RING_SIZE_CHART: RingSizeRow[] = RING_SUPPLIER_TABLE.map((r) => ({
  size: r.sizeLabel,
  diameterMm: r.diameterMm,
  circumferenceMm: r.circumferenceMm,
}));

type ActiveInputSource = 'circumference' | 'diameter';

interface RingSizeGuideModalProps {
  open: boolean;
  lang: AppLanguage;
  onClose: () => void;
  /** Доступные размеры текущего кольца — если совпадает с таблицей, можно выбрать в 1 тап */
  availableSizes?: string[];
  selectedSize?: string;
  onSelectSize?: (size: string) => void;
  /** Configurable sizing standard (default: standard_diameter so existing products are untouched) */
  sizingStandard?: RingSizingStandard;
}

function normalizeSizeToken(raw: string): string {
  const match = raw.replace(',', '.').match(/\d+(?:\.\d+)?/);
  if (!match) return raw.trim();
  const num = parseFloat(match[0]);
  if (!Number.isFinite(num)) return raw.trim();
  return Number.isInteger(num) ? String(num) : num.toFixed(1);
}

function findNearestChartRow(targetDiamMm: number, chart: RingSizeRow[]): RingSizeRow {
  let best = chart[0];
  let bestDiff = Infinity;
  for (const row of chart) {
    const diff = Math.abs(row.diameterMm - targetDiamMm);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = row;
    }
  }
  return best;
}

export const RingSizeGuideModal: React.FC<RingSizeGuideModalProps> = ({
  open,
  lang,
  onClose,
  availableSizes = [],
  selectedSize,
  onSelectSize,
  sizingStandard = 'standard_diameter',
}) => {
  const activeChart =
    sizingStandard === 'supplier_table' ? SUPPLIER_RING_SIZE_CHART : RING_SIZE_CHART;
  const [circumferenceInput, setCircumferenceInput] = useState<string>('');
  const [diameterInput, setDiameterInput] = useState<string>('');
  const [activeSource, setActiveSource] =
    useState<ActiveInputSource>('circumference');
  const [isWideBand, setIsWideBand] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const availableMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of availableSizes) {
      map.set(normalizeSizeToken(s), s);
    }
    return map;
  }, [availableSizes]);

  const normalizedSelected = selectedSize
    ? normalizeSizeToken(selectedSize)
    : null;

  // Мгновенный калькулятор: обхват (длина нити/полоски ÷ 3.14) ИЛИ внутренний диаметр Ø + опция +0.5 для широких колец
  const calculation = useMemo<{
    row: RingSizeRow;
    source: ActiveInputSource;
    rawMm: number;
    baseDiameterMm: number;
    adjustedDiameterMm: number;
  } | null>(() => {
    const parseInput = (str: string) => {
      const cleaned = str.replace(',', '.').trim();
      if (!cleaned) return null;
      const val = parseFloat(cleaned);
      return Number.isFinite(val) ? val : null;
    };

    const circVal = parseInput(circumferenceInput);
    const diamVal = parseInput(diameterInput);

    const useCirc =
      (activeSource === 'circumference' && circVal !== null) ||
      (diamVal === null && circVal !== null);

    if (useCirc && circVal !== null) {
      if (circVal < 44 || circVal > 70) return null;
      const baseDiam = circVal / 3.14;
      const adjustedDiam = baseDiam + (isWideBand ? 0.5 : 0);
      return {
        row: findNearestChartRow(adjustedDiam, activeChart),
        source: 'circumference',
        rawMm: circVal,
        baseDiameterMm: baseDiam,
        adjustedDiameterMm: adjustedDiam,
      };
    }

    if (diamVal !== null) {
      if (diamVal < 14 || diamVal > 22.5) return null;
      const adjustedDiam = diamVal + (isWideBand ? 0.5 : 0);
      return {
        row: findNearestChartRow(adjustedDiam, activeChart),
        source: 'diameter',
        rawMm: diamVal,
        baseDiameterMm: diamVal,
        adjustedDiameterMm: adjustedDiam,
      };
    }

    return null;
  }, [circumferenceInput, diameterInput, activeSource, isWideBand, activeChart]);

  if (!open) return null;

  const isUa = lang === 'UA';
  const isEn = lang === 'EN';
  const mmUnit = isEn ? 'mm' : 'мм';

  const recommendedRow = calculation?.row ?? null;
  const matchedRecommendedProductSize = recommendedRow
    ? availableMap.get(recommendedRow.size)
    : undefined;

  const fiveSteps = isUa
    ? [
        'Відріжте вузьку смужку паперу (5–7 мм) або візьміть нерозтяжну нитку.',
        'Щільно оберніть навколо основи потрібного пальця (без перетискання, але без люфту).',
        'Поставте тонку позначку ручкою точно в місці стику.',
        'Розгорніть смужку на лінійці та виміряйте довжину до позначки в мм.',
        'Поділіть довжину в мм на 3.14 (наприклад, 52 мм ÷ 3.14 → розмір 16.5) або введіть вище.',
      ]
    : isEn
      ? [
          'Cut a narrow paper strip (5–7 mm) or take a non-stretch thread.',
          'Wrap it snugly around the base of the finger (not too tight, no gap).',
          'Mark the exact overlap point with a fine pen.',
          'Lay flat along a ruler and read the length in millimeters.',
          'Divide mm by 3.14 (e.g. 52 mm ÷ 3.14 → size 16.5) or enter it above.',
        ]
      : [
          'Отрежьте узкую полоску бумаги (5–7 мм) или возьмите нерастяжимую нить.',
          'Плотно оберните вокруг основания нужного пальца (без сдавливания, но без зазора).',
          'Поставьте тонкую отметку ручкой точно в месте стыка.',
          'Разверните полоску на линейке и измерьте длину до отметки в мм.',
          'Разделите длину в мм на 3.14 (например, 52 мм ÷ 3.14 → размер 16.5) или введите выше.',
        ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        isUa
          ? 'Як виміряти розмір пальця'
          : isEn
            ? 'How to measure your ring size'
            : 'Как измерить размер пальца'
      }
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/55 dark:bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[490px] max-h-[90dvh] flex flex-col rounded-t-[26px] sm:rounded-[26px] bg-[#FFFFFF] dark:bg-[#16141C] border border-[#E5DDD0] dark:border-[#343040] shadow-2xl overflow-hidden text-[#18161B] dark:text-[#F5F2EC]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 border-b border-[#E5DDD0] dark:border-white/10 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Ruler className="w-4 h-4 text-[#9A7426] dark:text-[#E5C57B] shrink-0" />
            <h2 className="font-serif text-base sm:text-lg font-semibold text-[#18161B] dark:text-[#F6F1E9] truncate">
              {isUa
                ? 'Як виміряти розмір пальця'
                : isEn
                  ? 'How to Measure Ring Size'
                  : 'Как измерить размер пальца'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isUa ? 'Закрити' : isEn ? 'Close' : 'Закрыть'}
            className="w-8 h-8 rounded-full bg-[#F2EDE4] dark:bg-white/8 border border-[#DDD4C4] dark:border-white/12 flex items-center justify-center text-[#5D5863] dark:text-[#ECE8E1] hover:border-[#B99242] dark:hover:border-[#E5C57B] hover:text-[#18161B] dark:hover:text-[#E5C57B] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto px-4 py-4 space-y-4">
          {/* Interactive Dual-Input Calculator */}
          <div className="rounded-2xl bg-[#FAF7F2] dark:bg-[#111017] border border-[#DFC68E] dark:border-[#E5C57B]/30 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#18161B] dark:text-[#F6F1E9]">
                <Calculator className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#E5C57B] shrink-0" />
                <span>
                  {isUa
                    ? 'Калькулятор розміру каблучки'
                    : isEn
                      ? 'Instant Ring Size Calculator'
                      : 'Калькулятор размера кольца'}
                </span>
              </div>
              <span className="text-[10.5px] text-[#6B6572] dark:text-[#B5AEB8] tabular-nums">
                {isUa ? 'мм ÷ 3.14' : isEn ? 'mm ÷ 3.14' : 'мм ÷ 3.14'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Input 1: Thread / paper strip length (mm -> ÷ 3.14) */}
              <div
                className={`rounded-xl bg-[#FFFFFF] dark:bg-[#1C1924] border p-2.5 transition-colors ${
                  activeSource === 'circumference' && circumferenceInput
                    ? 'border-[#C5A052] dark:border-[#E5C57B]/70'
                    : 'border-[#E5DDD0] dark:border-white/10'
                }`}
              >
                <label
                  htmlFor="ring-calc-circ"
                  className="block text-[11px] font-medium text-[#524D58] dark:text-[#D5CFC6] leading-tight"
                >
                  {isUa
                    ? 'Довжина нитки / смужки (мм)'
                    : isEn
                      ? 'Strip / thread length (mm)'
                      : 'Длина нити / полоски (мм)'}
                </label>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    id="ring-calc-circ"
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min={44}
                    max={70}
                    placeholder="52"
                    value={circumferenceInput}
                    onFocus={() => setActiveSource('circumference')}
                    onChange={(e) => {
                      setActiveSource('circumference');
                      setCircumferenceInput(e.target.value);
                      if (e.target.value.trim()) setDiameterInput('');
                    }}
                    className="w-full h-9 px-2.5 rounded-lg bg-[#FAF7F2] dark:bg-[#121018] border border-[#DDD4C4] dark:border-[#393444] text-sm font-semibold text-[#18161B] dark:text-[#F6F1E9] tabular-nums focus:outline-none focus:border-[#B99242] dark:focus:border-[#E5C57B]"
                  />
                  <span className="text-[11px] text-[#6B6572] dark:text-[#9E98A6] shrink-0">
                    {mmUnit}
                  </span>
                </div>
                <p className="mt-1 text-[10px] text-[#6B6572] dark:text-[#9E98A6]">
                  {isUa
                    ? 'Напр. 52 мм → 16.5'
                    : isEn
                      ? 'e.g. 52 mm → 16.5'
                      : 'Напр. 52 мм → 16.5'}
                </p>
              </div>

              {/* Input 2: Existing ring inner diameter Ø (mm) */}
              <div
                className={`rounded-xl bg-[#FFFFFF] dark:bg-[#1C1924] border p-2.5 transition-colors ${
                  activeSource === 'diameter' && diameterInput
                    ? 'border-[#C5A052] dark:border-[#E5C57B]/70'
                    : 'border-[#E5DDD0] dark:border-white/10'
                }`}
              >
                <label
                  htmlFor="ring-calc-diam"
                  className="block text-[11px] font-medium text-[#524D58] dark:text-[#D5CFC6] leading-tight"
                >
                  {isUa
                    ? 'Внутрішній діаметр Ø (мм)'
                    : isEn
                      ? 'Existing ring inner Ø (mm)'
                      : 'Внутренний диаметр Ø (мм)'}
                </label>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <input
                    id="ring-calc-diam"
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min={14}
                    max={22.5}
                    placeholder="17.0"
                    value={diameterInput}
                    onFocus={() => setActiveSource('diameter')}
                    onChange={(e) => {
                      setActiveSource('diameter');
                      setDiameterInput(e.target.value);
                      if (e.target.value.trim()) setCircumferenceInput('');
                    }}
                    className="w-full h-9 px-2.5 rounded-lg bg-[#FAF7F2] dark:bg-[#121018] border border-[#DDD4C4] dark:border-[#393444] text-sm font-semibold text-[#18161B] dark:text-[#F6F1E9] tabular-nums focus:outline-none focus:border-[#B99242] dark:focus:border-[#E5C57B]"
                  />
                  <span className="text-[11px] text-[#6B6572] dark:text-[#9E98A6] shrink-0">
                    {mmUnit}
                  </span>
                </div>
                <p className="mt-1 text-[10px] text-[#6B6572] dark:text-[#9E98A6]">
                  {isUa
                    ? 'Без товщини стінок каблучки'
                    : isEn
                      ? 'Inside rim only (no wall)'
                      : 'Без толщины ободка кольца'}
                </p>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-[11.5px] text-[#524D58] dark:text-[#C8C3BC] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={isWideBand}
                onChange={(e) => setIsWideBand(e.target.checked)}
                className="accent-[#C49A45] dark:accent-[#E5C57B] rounded"
              />
              <span>
                {isUa
                  ? 'Широка каблучка (від 6 мм) → додати +0.5 розміру'
                  : isEn
                    ? 'Wide band (6+ mm) → add +0.5 size'
                    : 'Широкое кольцо (от 6 мм) → добавить +0.5 размера'}
              </span>
            </label>

            {/* Live Calculation Result Banner */}
            {calculation && (
              <div className="rounded-xl bg-[#F6ECD5] dark:bg-[#E5C57B]/14 border border-[#C9A353] dark:border-[#E5C57B]/45 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#6E4F12] dark:text-[#F8E3BA] tabular-nums">
                    {isUa
                      ? `Рекомендований розмір: ${calculation.row.size}`
                      : isEn
                        ? `Recommended size: ${calculation.row.size}`
                        : `Ваш размер: ${calculation.row.size}`}
                  </div>
                  <div className="text-[11px] text-[#5D5446] dark:text-[#D9CFC0] tabular-nums mt-0.5">
                    {calculation.source === 'circumference'
                      ? `${calculation.rawMm} ${mmUnit} ÷ 3.14 = ${calculation.baseDiameterMm.toFixed(1)} ${mmUnit}${isWideBand ? ' + 0.5' : ''}`
                      : `Ø ${calculation.rawMm} ${mmUnit}${isWideBand ? ' + 0.5' : ''}`}
                  </div>
                </div>

                {onSelectSize && matchedRecommendedProductSize && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSize(matchedRecommendedProductSize);
                      onClose();
                    }}
                    className="h-8 px-3 rounded-full bg-[#E5C57B] text-[#14120E] text-xs font-semibold hover:bg-[#F0D594] transition-colors whitespace-nowrap shrink-0"
                  >
                    {isUa
                      ? `Обрати ${calculation.row.size}`
                      : isEn
                        ? `Select ${calculation.row.size}`
                        : `Выбрать ${calculation.row.size}`}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 5-Step Visual SVG Diagram + Numbered Instructions */}
          <div className="rounded-2xl bg-[#FAF7F2] dark:bg-[#1E1B26] border border-[#E5DDD0] dark:border-white/8 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#18161B] dark:text-[#F6F1E9]">
                {isUa
                  ? 'Покрокова схема: смужка паперу або нитка'
                  : isEn
                    ? '5-Step Visual Guide: Strip or Thread'
                    : 'Пошаговая схема: полоска бумаги или нить'}
              </p>
              <span className="text-[10.5px] font-medium text-[#8F6A20] dark:text-[#E5C57B] shrink-0">
                {isUa ? '5 простих кроків' : isEn ? '5 easy steps' : '5 простых шагов'}
              </span>
            </div>

            {/* Clean 5-Step Inline SVG Schematic (dark slate plate keeps SVG gold strokes high-contrast) */}
            <div className="rounded-xl bg-[#13111A] border border-[#2C2838] dark:border-white/8 p-2">
              <svg
                viewBox="0 0 450 86"
                className="w-full h-auto block"
                role="img"
                aria-label={
                  isUa
                    ? 'Схема вимірювання пальця за 5 кроків'
                    : isEn
                      ? '5-step finger measurement diagram'
                      : 'Схема измерения пальца за 5 шагов'
                }
              >
                {/* Step 1: Paper strip / thread */}
                <g transform="translate(4, 4)">
                  <rect x="0" y="0" width="80" height="78" rx="10" fill="#1C1926" stroke="#312C3F" strokeWidth="1" />
                  <circle cx="13" cy="13" r="7.5" fill="#E5C57B" />
                  <text x="13" y="16.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#14120E">1</text>
                  <rect x="14" y="34" width="52" height="10" rx="2.5" fill="#E5C57B" fillOpacity="0.22" stroke="#E5C57B" strokeWidth="1.4" />
                  <line x1="20" y1="39" x2="60" y2="39" stroke="#E5C57B" strokeWidth="1" strokeDasharray="3 2" opacity="0.7" />
                  <text x="40" y="64" textAnchor="middle" fontSize="8.5" fill="#C8C3BC">
                    {isUa ? 'Смужка 5–7 мм' : isEn ? '5–7 mm strip' : 'Полоска 5–7 мм'}
                  </text>
                </g>

                {/* Step 2: Wrap finger base */}
                <g transform="translate(94, 4)">
                  <rect x="0" y="0" width="80" height="78" rx="10" fill="#1C1926" stroke="#312C3F" strokeWidth="1" />
                  <circle cx="13" cy="13" r="7.5" fill="#E5C57B" />
                  <text x="13" y="16.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#14120E">2</text>
                  <rect x="31" y="16" width="18" height="39" rx="9" fill="#2A2535" stroke="#8C849A" strokeWidth="1.3" />
                  <path d="M26 39 C31 44, 49 44, 54 39" fill="none" stroke="#E5C57B" strokeWidth="3.2" strokeLinecap="round" />
                  <path d="M28 35 C32 32, 48 32, 52 35" fill="none" stroke="#E5C57B" strokeWidth="1.3" strokeDasharray="2.5 2" opacity="0.6" />
                  <text x="40" y="67" textAnchor="middle" fontSize="8.5" fill="#C8C3BC">
                    {isUa ? 'Обернути основу' : isEn ? 'Wrap base' : 'Обернуть базу'}
                  </text>
                </g>

                {/* Step 3: Pen mark on overlap */}
                <g transform="translate(184, 4)">
                  <rect x="0" y="0" width="80" height="78" rx="10" fill="#1C1926" stroke="#312C3F" strokeWidth="1" />
                  <circle cx="13" cy="13" r="7.5" fill="#E5C57B" />
                  <text x="13" y="16.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#14120E">3</text>
                  <rect x="31" y="16" width="18" height="39" rx="9" fill="#2A2535" stroke="#8C849A" strokeWidth="1.3" />
                  <path d="M26 39 C31 44, 49 44, 54 39" fill="none" stroke="#E5C57B" strokeWidth="3.2" strokeLinecap="round" />
                  <line x1="40" y1="38" x2="40" y2="46" stroke="#F8F4EC" strokeWidth="2.2" strokeLinecap="round" />
                  <path d="M51 24 L42 38" stroke="#E5C57B" strokeWidth="1.8" strokeLinecap="round" />
                  <circle cx="40" cy="42" r="2.1" fill="#FFDF9E" />
                  <text x="40" y="67" textAnchor="middle" fontSize="8.5" fill="#C8C3BC">
                    {isUa ? 'Позначка стику' : isEn ? 'Mark seam' : 'Метка стыка'}
                  </text>
                </g>

                {/* Step 4: Measure on ruler in mm */}
                <g transform="translate(274, 4)">
                  <rect x="0" y="0" width="80" height="78" rx="10" fill="#1C1926" stroke="#312C3F" strokeWidth="1" />
                  <circle cx="13" cy="13" r="7.5" fill="#E5C57B" />
                  <text x="13" y="16.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#14120E">4</text>
                  <rect x="12" y="37" width="56" height="14" rx="2" fill="#252130" stroke="#7E778B" strokeWidth="1" />
                  <line x1="18" y1="37" x2="18" y2="44" stroke="#B5AEB8" strokeWidth="1" />
                  <line x1="26" y1="37" x2="26" y2="42" stroke="#B5AEB8" strokeWidth="1" />
                  <line x1="34" y1="37" x2="34" y2="44" stroke="#B5AEB8" strokeWidth="1" />
                  <line x1="42" y1="37" x2="42" y2="42" stroke="#B5AEB8" strokeWidth="1" />
                  <line x1="50" y1="37" x2="50" y2="44" stroke="#B5AEB8" strokeWidth="1" />
                  <line x1="58" y1="37" x2="58" y2="42" stroke="#B5AEB8" strokeWidth="1" />
                  <line x1="16" y1="29" x2="56" y2="29" stroke="#E5C57B" strokeWidth="2.4" strokeLinecap="round" />
                  <line x1="56" y1="25" x2="56" y2="33" stroke="#F8F4EC" strokeWidth="1.8" />
                  <text x="40" y="67" textAnchor="middle" fontSize="8.5" fill="#C8C3BC">
                    {isUa ? 'Лінійка в мм' : isEn ? 'Measure mm' : 'Линейка в мм'}
                  </text>
                </g>

                {/* Step 5: Divide by 3.14 */}
                <g transform="translate(364, 4)">
                  <rect x="0" y="0" width="80" height="78" rx="10" fill="#1C1926" stroke="#E5C57B" strokeOpacity="0.55" strokeWidth="1" />
                  <circle cx="13" cy="13" r="7.5" fill="#E5C57B" />
                  <text x="13" y="16.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#14120E">5</text>
                  <text x="40" y="36" textAnchor="middle" fontSize="11.5" fontWeight="700" fill="#F8E3BA">÷ 3.14</text>
                  <text x="40" y="50" textAnchor="middle" fontSize="8.8" fill="#E5C57B">52 → 16.5</text>
                  <text x="40" y="67" textAnchor="middle" fontSize="8.5" fill="#C8C3BC">
                    {isUa ? 'Ваш розмір' : isEn ? 'Your size' : 'Ваш размер'}
                  </text>
                </g>
              </svg>
            </div>

            <ol className="space-y-1.5 text-xs text-[#4A4550] dark:text-[#D5CFC6] leading-relaxed pl-4 list-decimal marker:text-[#9A7426] dark:marker:text-[#E5C57B] marker:font-semibold">
              {fiveSteps.map((stepText, idx) => (
                <li key={idx}>{stepText}</li>
              ))}
            </ol>

            {/* Compact alternative: existing ring inner diameter Ø */}
            <div className="pt-2.5 border-t border-[#E5DDD0] dark:border-white/8 flex items-center gap-3">
              <svg
                viewBox="0 0 48 48"
                className="w-10 h-10 shrink-0 text-[#18161B] dark:text-[#F5F2EC]"
                aria-hidden="true"
              >
                <circle
                  cx="24"
                  cy="24"
                  r="16"
                  fill="none"
                  stroke="#C49A45"
                  strokeWidth="3.6"
                />
                <line
                  x1="11"
                  y1="24"
                  x2="37"
                  y2="24"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeDasharray="2.5 2"
                />
                <polygon points="10,24 14,21.5 14,26.5" fill="currentColor" />
                <polygon points="38,24 34,21.5 34,26.5" fill="currentColor" />
              </svg>
              <p className="text-[11.5px] text-[#5D5863] dark:text-[#C8C3BC] leading-snug">
                <span className="font-semibold text-[#18161B] dark:text-[#F6F1E9]">
                  {isUa
                    ? 'Або за вашою каблучкою: '
                    : isEn
                      ? 'Or via an existing ring: '
                      : 'Или по вашему кольцу: '}
                </span>
                {isUa
                  ? 'покладіть зручну каблучку на лінійку та виміряйте внутрішній діаметр Ø в мм (без товщини металу — наприклад, 17.0 мм = розмір 17).'
                  : isEn
                    ? 'lay a well-fitting ring on a ruler and measure the inner diameter Ø in mm (excluding band walls, e.g. 17.0 mm = size 17).'
                    : 'положите удобное кольцо на линейку и измерьте внутренний диаметр Ø в мм (без толщины ободка — например, 17.0 мм = размер 17).'}
              </p>
            </div>
          </div>

          {/* Size Reference Table */}
          <div className="rounded-2xl bg-[#FAF7F2] dark:bg-[#111017] border border-[#E5DDD0] dark:border-white/10 overflow-hidden">
            {sizingStandard === 'supplier_table' && (
              <div className="px-3.5 py-1.5 bg-[#F6ECD5]/70 dark:bg-[#E5C57B]/10 border-b border-[#E5DDD0] dark:border-white/10 text-[10.5px] font-medium text-[#7A5915] dark:text-[#F5DFB0]">
                {isUa
                  ? 'Таблиця відповідності постачальника (розмір ↔ внутрішній діаметр та обхват)'
                  : isEn
                    ? 'Supplier ring sizing chart (size ↔ inner diameter & circumference)'
                    : 'Таблица соответствия поставщика (размер ↔ внутренний диаметр и обхват)'}
              </div>
            )}
            <div className="grid grid-cols-3 gap-2 px-3.5 py-2 border-b border-[#E5DDD0] dark:border-white/10 text-[11px] font-semibold text-[#8F6A20] dark:text-[#E5C57B]">
              <span>{isUa ? 'Розмір' : isEn ? 'Size' : 'Размер'}</span>
              <span className="text-center">
                {isUa ? 'Діаметр, мм' : isEn ? 'Diameter, mm' : 'Диаметр, мм'}
              </span>
              <span className="text-right">
                {isUa ? 'Обхват, мм' : isEn ? 'Circumf., mm' : 'Обхват, мм'}
              </span>
            </div>

            <div className="divide-y divide-[#EAE3D7] dark:divide-white/[0.06] text-xs tabular-nums">
              {activeChart.map((row) => {
                const isRecommended = recommendedRow?.size === row.size;
                const matchedProductSize = availableMap.get(row.size);
                const isSelected = normalizedSelected === row.size;
                const canClickToSelect = Boolean(
                  onSelectSize && matchedProductSize
                );

                return (
                  <button
                    key={row.size}
                    type="button"
                    disabled={!canClickToSelect}
                    onClick={() => {
                      if (canClickToSelect && matchedProductSize) {
                        onSelectSize?.(matchedProductSize);
                        onClose();
                      }
                    }}
                    className={`w-full grid grid-cols-3 gap-2 px-3.5 py-2 text-left transition-colors ${
                      isRecommended
                        ? 'bg-[#F6ECD5] dark:bg-[#E5C57B]/18 text-[#6E4F12] dark:text-[#F8E3BA]'
                        : isSelected
                          ? 'bg-[#EFEAE0] dark:bg-white/[0.06] text-[#18161B] dark:text-[#F6F1E9]'
                          : 'text-[#2B2830] dark:text-[#D5CFC6]'
                    } ${
                      canClickToSelect
                        ? 'hover:bg-[#F3E7CC]/70 dark:hover:bg-[#E5C57B]/12 cursor-pointer'
                        : 'cursor-default'
                    }`}
                  >
                    <span className="font-semibold flex items-center gap-1.5">
                      <span>{row.size}</span>
                      {isSelected && (
                        <Check className="w-3 h-3 text-[#8F6A20] dark:text-[#E5C57B]" />
                      )}
                      {canClickToSelect && !isSelected && (
                        <span className="text-[10px] font-normal text-[#167A5B] dark:text-[#77C9B2]">
                          {isUa ? 'є' : isEn ? 'in stock' : 'есть'}
                        </span>
                      )}
                    </span>
                    <span className="text-center text-[#5D5863] dark:text-[#B5AEB8]">
                      {row.diameterMm.toFixed(1)} {mmUnit}
                    </span>
                    <span className="text-right text-[#5D5863] dark:text-[#B5AEB8]">
                      {row.circumferenceMm.toFixed(1)} {mmUnit}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Practical Fit Tips */}
          <div className="rounded-2xl bg-[#FAF7F2] dark:bg-[#1E1B26] border border-[#DFC68E] dark:border-[#E5C57B]/25 p-3.5 space-y-2 text-xs text-[#4A4550] dark:text-[#D5CFC6] leading-relaxed">
            <div className="flex items-center gap-1.5 font-semibold text-[#18161B] dark:text-[#F6F1E9]">
              <Info className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#E5C57B] shrink-0" />
              <span>
                {isUa
                  ? 'Корисні поради для ідеальної посадки'
                  : isEn
                    ? 'Tips for an accurate fit'
                    : 'Полезные советы для точной посадки'}
              </span>
            </div>
            <ul className="space-y-1.5 pl-4 list-disc marker:text-[#9A7426] dark:marker:text-[#E5C57B]/75 text-[11.5px] text-[#5D5863] dark:text-[#C8C3BC]">
              <li>
                {isUa
                  ? 'Для широких каблучок (від 6–7 мм) беріть на +0.5 розміру більше — широка шинка сидить щільніше.'
                  : isEn
                    ? 'For wide bands (6–7+ mm), take +0.5 size larger as wide bands sit more snugly.'
                    : 'Для широких колец (от 6–7 мм) берите на +0.5 размера больше — широкая шинка сидит плотнее.'}
              </li>
              <li>
                {isUa
                  ? 'Вимірюйте палець увечері при кімнатній температурі: вранці та на холоді пальці тонші, а в спеку трохи набрякають.'
                  : isEn
                    ? 'Measure in the evening at room temperature — fingers are slimmer when cold and slightly fuller by evening.'
                    : 'Измеряйте палец вечером при комнатной температуре: утром и на холоде пальцы тоньше, а в жару слегка отекают.'}
              </li>
              <li>
                {isUa
                  ? 'Каблучка має вільно проходити через суглоб. Якщо значення між двома розмірами — обирайте більший.'
                  : isEn
                    ? 'The ring should glide comfortably over the knuckle. If between two sizes, pick the larger one.'
                    : 'Кольцо должно свободно проходить через сустав. Если значение между двумя размерами — берите больший.'}
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
};
