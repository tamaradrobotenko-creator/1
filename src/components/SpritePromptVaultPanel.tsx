import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  deleteCustomSpritePrompt,
  loadSavedSpritePrompts,
  markSpritePromptUsed,
  saveCustomSpritePrompt,
  SpriteCalibrationValues,
  SpritePromptEntry,
} from '../utils/spriteCalibration';

interface SpritePromptVaultPanelProps {
  category: string;
  currentCalibration: SpriteCalibrationValues;
  lang?: 'RU' | 'UA';
  onApplyCalibration?: (values: Partial<SpriteCalibrationValues>) => void;
  onApplyPromptText?: (text: string) => void;
}

const UI_COPY = {
  RU: {
    heading: 'Промпты и пресеты спрайтов',
    subtitle: 'Сохраняются в localStorage и конфиге проекта (без платных API)',
    titlePlaceholder: 'Название промпта (напр. Цепочка на шее 45 см)',
    textPlaceholder:
      'Вставьте или введите промпт для генерации / калибровки спрайта...',
    attachCalibration: 'Прикрепить текущие настройки спрайта (якорь, угол, масштаб, сдвиг)',
    saveBtn: 'Сохранить промпт',
    savedBadge: 'Сохранено',
    copyBtn: 'Копировать',
    copiedBtn: 'Скопировано',
    applyBtn: 'Применить',
    appliedBtn: 'Применено',
    deleteLabel: 'Удалить промпт',
    builtInTag: 'Конфиг',
    customTag: 'Мой',
    withPresetTag: 'С калибровкой',
    activePromptLabel: 'Активный / редактируемый промпт',
  },
  UA: {
    heading: 'Промпти та пресети спрайтів',
    subtitle: 'Зберігаються в localStorage і конфігу проєкту (без платних API)',
    titlePlaceholder: 'Назва промпта (напр. Ланцюжок на шиї 45 см)',
    textPlaceholder:
      'Вставте або введіть промпт для генерації / калібрування спрайта...',
    attachCalibration: 'Прикріпити поточні налаштування спрайта (якір, кут, масштаб, зсув)',
    saveBtn: 'Зберегти промпт',
    savedBadge: 'Збережено',
    copyBtn: 'Копіювати',
    copiedBtn: 'Скопійовано',
    applyBtn: 'Застосувати',
    appliedBtn: 'Застосовано',
    deleteLabel: 'Видалити промпт',
    builtInTag: 'Конфіг',
    customTag: 'Мій',
    withPresetTag: 'З калібруванням',
    activePromptLabel: 'Активний / редагований промпт',
  },
} as const;

export const SpritePromptVaultPanel: React.FC<SpritePromptVaultPanelProps> = ({
  category,
  currentCalibration,
  lang = 'RU',
  onApplyCalibration,
  onApplyPromptText,
}) => {
  const [uiLang, setUiLang] = useState<'RU' | 'UA'>(lang);
  const [open, setOpen] = useState(false);
  const [prompts, setPrompts] = useState<SpritePromptEntry[]>(() =>
    loadSavedSpritePrompts()
  );
  const [draftTitle, setDraftTitle] = useState('');
  const [draftText, setDraftText] = useState('');
  const [attachCalibration, setAttachCalibration] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [appliedId, setAppliedId] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    setUiLang(lang);
  }, [lang]);

  const copy = UI_COPY[uiLang];

  const handleSavePrompt = () => {
    if (!draftText.trim()) return;
    const next = saveCustomSpritePrompt({
      title: draftTitle,
      text: draftText,
      category,
      calibration: attachCalibration ? { ...currentCalibration } : undefined,
    });
    setPrompts(next);
    setDraftTitle('');
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 2000);
  };

  const handleCopyPrompt = (entry: SpritePromptEntry) => {
    const text = entry.text;
    const done = () => {
      setCopiedId(entry.id);
      setPrompts(markSpritePromptUsed(entry.id));
      window.setTimeout(() => setCopiedId((prev) => (prev === entry.id ? null : prev)), 2000);
    };
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(done).catch(() => {
        try {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          document.body.removeChild(ta);
          done();
        } catch {
          // ignore
        }
      });
    }
  };

  const handleApplyPrompt = (entry: SpritePromptEntry) => {
    setDraftTitle(uiLang === 'UA' ? entry.titleUa : entry.titleRu);
    setDraftText(entry.text);
    setPrompts(markSpritePromptUsed(entry.id));
    onApplyPromptText?.(entry.text);
    if (entry.calibration && onApplyCalibration) {
      onApplyCalibration(entry.calibration);
    }
    setAppliedId(entry.id);
    window.setTimeout(() => setAppliedId((prev) => (prev === entry.id ? null : prev)), 2000);
  };

  const handleDeletePrompt = (id: string) => {
    setPrompts(deleteCustomSpritePrompt(id));
  };

  return (
    <div className="rounded-xl bg-[#15151C] border border-[#2B2A36] overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex-1 flex items-center justify-between gap-2 text-left min-w-0"
        >
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#E5C158] truncate">
            <Bookmark className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{copy.heading}</span>
            <span className="px-1.5 py-0.5 rounded-md bg-[#242117] border border-[#E5C158]/35 text-[9.5px] font-mono text-[#F5DFB0] shrink-0">
              {prompts.length}
            </span>
          </span>
          {open ? (
            <ChevronUp className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          )}
        </button>

        <div className="inline-flex rounded-lg bg-[#101015] border border-[#2B2A36] p-0.5 shrink-0">
          {(['RU', 'UA'] as const).map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setUiLang(code)}
              className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold transition-colors ${
                uiLang === code
                  ? 'bg-[#E5C158] text-[#14120E]'
                  : 'text-neutral-400 hover:text-white'
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      </div>

      {open && (
        <div className="px-3 pb-3 pt-1.5 border-t border-[#252430] space-y-2.5 text-xs">
          <p className="text-[10px] text-neutral-400">{copy.subtitle}</p>

          {/* Draft editor for saving a new/updated prompt */}
          <div className="space-y-1.5 rounded-xl bg-[#101015] border border-[#292834] p-2.5">
            <label className="block text-[10px] text-neutral-400 font-medium">
              {copy.activePromptLabel}
            </label>
            <input
              type="text"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder={copy.titlePlaceholder}
              className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#181820] border border-[#2D2C36] text-[11px] text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#E5C158]"
            />
            <textarea
              rows={3}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder={copy.textPlaceholder}
              className="w-full p-2 rounded-lg bg-[#181820] border border-[#2D2C36] text-[11px] text-neutral-100 placeholder:text-neutral-500 focus:outline-none focus:border-[#E5C158] resize-y"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <label className="inline-flex items-center gap-1.5 text-[10px] text-neutral-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={attachCalibration}
                  onChange={(e) => setAttachCalibration(e.target.checked)}
                  className="accent-[#E5C158] rounded"
                />
                <span>{copy.attachCalibration}</span>
              </label>
              <button
                type="button"
                disabled={!draftText.trim()}
                onClick={handleSavePrompt}
                className="inline-flex items-center gap-1 min-h-[30px] px-2.5 rounded-lg bg-[#E5C158] hover:bg-[#F0CF6E] disabled:opacity-40 text-[#14120E] text-[10.5px] font-bold transition-colors shrink-0"
              >
                {justSaved ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>{copy.savedBadge}</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-3 h-3" />
                    <span>{copy.saveBtn}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Saved & built-in prompt entries */}
          <div className="space-y-1.5 max-h-[220px] overflow-y-auto pr-0.5">
            {prompts.map((entry) => {
              const title = uiLang === 'UA' ? entry.titleUa : entry.titleRu;
              const isCopied = copiedId === entry.id;
              const isApplied = appliedId === entry.id;
              return (
                <div
                  key={entry.id}
                  className="rounded-lg bg-[#181820] border border-[#2C2B36] p-2 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-semibold text-neutral-100 truncate">
                          {title}
                        </span>
                        <span
                          className={`px-1.5 py-0.2 rounded text-[9px] font-semibold ${
                            entry.builtIn
                              ? 'bg-[#2B2212] text-[#E5C158] border border-[#E5C158]/35'
                              : 'bg-emerald-950/70 text-emerald-300 border border-emerald-500/35'
                          }`}
                        >
                          {entry.builtIn ? copy.builtInTag : copy.customTag}
                        </span>
                        {entry.calibration && (
                          <span className="px-1.5 py-0.2 rounded bg-[#23222D] text-[9px] text-neutral-300">
                            {copy.withPresetTag}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] text-neutral-400 line-clamp-2 mt-0.5 leading-snug whitespace-pre-line">
                        {entry.text}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyPrompt(entry)}
                      className="inline-flex items-center gap-1 min-h-[26px] px-2 rounded-md bg-[#23222D] border border-[#343344] text-[10px] font-medium text-neutral-200 hover:border-[#E5C158] transition-colors"
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-300">{copy.copiedBtn}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-[#E5C158]" />
                          <span>{copy.copyBtn}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleApplyPrompt(entry)}
                      className="inline-flex items-center gap-1 min-h-[26px] px-2 rounded-md bg-[#2B2212] border border-[#E5C158]/50 text-[10px] font-semibold text-[#F6DE8D] hover:bg-[#3A2E17] transition-colors"
                    >
                      {isApplied ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>{copy.appliedBtn}</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-2.5 h-2.5 text-[#E5C158]" />
                          <span>{copy.applyBtn}</span>
                        </>
                      )}
                    </button>

                    {!entry.builtIn && (
                      <button
                        type="button"
                        onClick={() => handleDeletePrompt(entry.id)}
                        aria-label={copy.deleteLabel}
                        className="w-6 h-6 rounded-md bg-[#221A1D] border border-rose-500/30 text-neutral-400 hover:text-rose-300 flex items-center justify-center"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
