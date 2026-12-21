import React, { useMemo, useState } from 'react';
import { Archive, BookOpen, Check, Edit2, Plus, RotateCcw, X } from 'lucide-react';
import { AppLanguage, ProductCategory } from '../types/jewelry';
import { ProductSubgroupItem } from '../lib/productSubgroups';
import {
  CatalogCategoryRecord,
  saveCatalogCategory,
  saveProductSubgroupAdmin,
  slugifyTaxonomyValue,
} from '../services/catalogTaxonomy';
import {
  archiveSmartDictionaryEntry,
  DICTIONARY_KIND_LABELS,
  DictionaryKind,
  deterministicTranslateLabel,
  getDictionaryEntryDesc,
  getDictionaryEntryLabel,
  saveSmartDictionaryEntry,
  SmartDictionaryEntry,
  STUDIO_CATEGORIES,
  StudioCategorySlug,
} from '../lib/smartStudioDictionaries';

interface QuickDictionaryEntryModalProps {
  lang: AppLanguage;
  dictKind: DictionaryKind;
  category?: StudioCategorySlug;
  entries: SmartDictionaryEntry[];
  onClose: () => void;
  onSaved: (entry: SmartDictionaryEntry) => void;
}

const CATEGORY_SCOPED_KINDS: ReadonlySet<DictionaryKind> = new Set([
  'construction',
  'clasp',
  'fastening',
]);

export const QuickDictionaryEntryModal: React.FC<QuickDictionaryEntryModalProps> = ({
  lang,
  dictKind,
  category,
  entries,
  onClose,
  onSaved,
}) => {
  const isUa = lang === 'UA';
  const [nameUa, setNameUa] = useState('');
  const [nameRu, setNameRu] = useState('');
  const [descUa, setDescUa] = useState('');
  const [descRu, setDescRu] = useState('');
  const [refUrl, setRefUrl] = useState('');
  const [hexColor, setHexColor] = useState('#E5C158');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const kindLabel = isUa
    ? DICTIONARY_KIND_LABELS[dictKind].ua
    : DICTIONARY_KIND_LABELS[dictKind].ru;

  const handleAutoTranslate = (from: 'UA' | 'RU') => {
    if (from === 'UA' && nameUa.trim() && !nameRu.trim()) {
      setNameRu(deterministicTranslateLabel(nameUa, 'RU'));
    } else if (from === 'RU' && nameRu.trim() && !nameUa.trim()) {
      setNameUa(deterministicTranslateLabel(nameRu, 'UA'));
    }
    if (from === 'UA' && descUa.trim() && !descRu.trim()) {
      setDescRu(deterministicTranslateLabel(descUa, 'RU'));
    } else if (from === 'RU' && descRu.trim() && !descUa.trim()) {
      setDescUa(deterministicTranslateLabel(descRu, 'UA'));
    }
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      setError(isUa ? 'Зображення більше 1.5 МБ.' : 'Изображение больше 1.5 МБ.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setRefUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async () => {
    setError(null);
    const trimmedUa = nameUa.trim() || deterministicTranslateLabel(nameRu, 'UA');
    const trimmedRu = nameRu.trim() || deterministicTranslateLabel(nameUa, 'RU');
    if (!trimmedUa || !trimmedRu) {
      setError(isUa ? 'Вкажіть назву запису.' : 'Укажите название записи.');
      return;
    }
    setSaving(true);
    const res = await saveSmartDictionaryEntry(
      {
        dictKind,
        nameUa: trimmedUa,
        nameRu: trimmedRu,
        descUa: descUa.trim() || undefined,
        descRu: descRu.trim() || undefined,
        referenceImageUrl: dictKind === 'construction' ? refUrl.trim() || undefined : undefined,
        hexColor: dictKind === 'color' ? hexColor.trim() || '#E5C158' : undefined,
        categories: CATEGORY_SCOPED_KINDS.has(dictKind) && category ? [category] : [],
        status: 'active',
      },
      entries
    );
    setSaving(false);
    if (!res.ok || !res.entry) {
      setError(
        res.error === 'DUPLICATE'
          ? isUa
            ? 'Такий запис у словнику вже існує.'
            : 'Такая запись в справочнике уже существует.'
          : isUa
            ? 'Не вдалося зберегти запис.'
            : 'Не удалось сохранить запись.'
      );
      return;
    }
    onSaved(res.entry);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-[#E5C158]/30 bg-[#141416] text-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <h3 className="text-sm font-semibold text-[#E5C158] truncate">
            {isUa ? `Додати: ${kindLabel}` : `Добавить: ${kindLabel}`}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
            aria-label={isUa ? 'Закрити' : 'Закрыть'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 max-h-[75vh] overflow-y-auto">
          <div className="grid grid-cols-1 gap-2.5">
            <div>
              <label className="text-[11px] text-white/60 block mb-1">
                {isUa ? 'Назва (UA) *' : 'Название (UA) *'}
              </label>
              <div className="flex gap-1.5">
                <input
                  value={nameUa}
                  onChange={(e) => setNameUa(e.target.value)}
                  placeholder={isUa ? 'Українською...' : 'На украинском...'}
                  className="flex-1 min-w-0 rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleAutoTranslate('UA')}
                  className="px-2 rounded-lg border border-white/15 text-[10px] text-white/70 hover:text-[#E5C158] shrink-0"
                  title={isUa ? 'Перекласти в RU' : 'Перевести в RU'}
                >
                  UA→RU
                </button>
              </div>
            </div>

            <div>
              <label className="text-[11px] text-white/60 block mb-1">
                {isUa ? 'Назва (RU) *' : 'Название (RU) *'}
              </label>
              <div className="flex gap-1.5">
                <input
                  value={nameRu}
                  onChange={(e) => setNameRu(e.target.value)}
                  placeholder={isUa ? 'Російською...' : 'На русском...'}
                  className="flex-1 min-w-0 rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleAutoTranslate('RU')}
                  className="px-2 rounded-lg border border-white/15 text-[10px] text-white/70 hover:text-[#E5C158] shrink-0"
                  title={isUa ? 'Перекласти в UA' : 'Перевести в UA'}
                >
                  RU→UA
                </button>
              </div>
            </div>

            <div>
              <label className="text-[11px] text-white/60 block mb-1">
                {isUa ? 'Опис / пояснення (UA)' : 'Описание / пояснение (UA)'}
              </label>
              <textarea
                value={descUa}
                onChange={(e) => setDescUa(e.target.value)}
                rows={2}
                className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none resize-none"
              />
            </div>

            <div>
              <label className="text-[11px] text-white/60 block mb-1">
                {isUa ? 'Опис / пояснення (RU)' : 'Описание / пояснение (RU)'}
              </label>
              <textarea
                value={descRu}
                onChange={(e) => setDescRu(e.target.value)}
                rows={2}
                className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none resize-none"
              />
            </div>

            {dictKind === 'color' && (
              <div>
                <label className="text-[11px] text-white/60 block mb-1">
                  {isUa ? 'Колір (HEX)' : 'Цвет (HEX)'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={hexColor}
                    onChange={(e) => setHexColor(e.target.value)}
                    className="h-8 w-10 rounded bg-transparent border-0 cursor-pointer"
                  />
                  <input
                    value={hexColor}
                    onChange={(e) => setHexColor(e.target.value)}
                    placeholder="#E5C158"
                    className="w-32 rounded-lg bg-black/40 border border-white/15 px-3 py-1.5 text-xs outline-none focus:border-[#E5C158]"
                  />
                </div>
              </div>
            )}

            {dictKind === 'construction' && (
              <div>
                <label className="text-[11px] text-white/60 block mb-1">
                  {isUa ? 'Референс-фото (необов’язково)' : 'Референс-фото (необязательно)'}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    value={refUrl}
                    onChange={(e) => setRefUrl(e.target.value)}
                    placeholder="https://..."
                    className="flex-1 min-w-0 rounded-lg bg-black/40 border border-white/15 px-3 py-1.5 text-xs focus:border-[#E5C158] outline-none"
                  />
                  <label className="px-2.5 py-1.5 rounded-lg border border-white/15 text-[11px] text-white/80 hover:border-[#E5C158] cursor-pointer shrink-0">
                    {isUa ? 'Файл' : 'Файл'}
                    <input type="file" accept="image/*" onChange={handleFilePick} className="hidden" />
                  </label>
                </div>
                {refUrl && (
                  <img
                    src={refUrl}
                    alt=""
                    className="mt-2 h-16 w-16 rounded-lg object-cover border border-white/10"
                  />
                )}
              </div>
            )}
          </div>

          {error && (
            <p className="text-[11px] text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-white/10 bg-black/30">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-white/15 text-xs text-white/70 hover:text-white"
          >
            {isUa ? 'Скасувати' : 'Отмена'}
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="px-4 py-1.5 rounded-lg bg-[#E5C158] text-black font-semibold text-xs hover:bg-[#f0d06f] disabled:opacity-50"
          >
            {saving ? '...' : isUa ? 'Зберегти' : 'Сохранить'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface QuickConstructionModalProps {
  lang: AppLanguage;
  category: StudioCategorySlug;
  entries: SmartDictionaryEntry[];
  onClose: () => void;
  onSaved: (entry: SmartDictionaryEntry) => void;
}

export const QuickConstructionModal: React.FC<QuickConstructionModalProps> = (props) => (
  <QuickDictionaryEntryModal {...props} dictKind="construction" />
);

interface DictionaryManagerModalProps {
  lang: AppLanguage;
  entries: SmartDictionaryEntry[];
  onClose: () => void;
  onUpdated: (nextEntries: SmartDictionaryEntry[]) => void;
}

const DICT_KINDS: DictionaryKind[] = [
  'construction',
  'material',
  'coating',
  'stone',
  'color',
  'clasp',
  'fastening',
];

export const DictionaryManagerModal: React.FC<DictionaryManagerModalProps> = ({
  lang,
  entries,
  onClose,
  onUpdated,
}) => {
  const isUa = lang === 'UA';
  const [kind, setKind] = useState<DictionaryKind>('construction');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Partial<SmartDictionaryEntry> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const visibleEntries = useMemo(
    () =>
      entries
        .filter((e) => e.dictKind === kind && (showArchived || e.status === 'active'))
        .sort((a, b) => a.sortOrder - b.sortOrder || a.nameUa.localeCompare(b.nameUa)),
    [entries, kind, showArchived]
  );

  const handleSaveEntry = async () => {
    if (!editing) return;
    setError(null);
    const nUa = (editing.nameUa || '').trim() || deterministicTranslateLabel(editing.nameRu || '', 'UA');
    const nRu = (editing.nameRu || '').trim() || deterministicTranslateLabel(editing.nameUa || '', 'RU');
    if (!nUa || !nRu) {
      setError(isUa ? 'Вкажіть назву UA/RU.' : 'Укажите название UA/RU.');
      return;
    }
    setBusy(true);
    const res = await saveSmartDictionaryEntry(
      {
        id: editing.id,
        dictKind: kind,
        nameUa: nUa,
        nameRu: nRu,
        descUa: editing.descUa,
        descRu: editing.descRu,
        referenceImageUrl: editing.referenceImageUrl,
        hexColor: editing.hexColor,
        categories: editing.categories ?? [],
        status: editing.status ?? 'active',
      },
      entries
    );
    setBusy(false);
    if (!res.ok || !res.entry) {
      setError(
        res.error === 'DUPLICATE'
          ? isUa
            ? 'Запис із такою назвою вже існує.'
            : 'Запись с таким названием уже существует.'
          : isUa
            ? 'Помилка збереження.'
            : 'Ошибка сохранения.'
      );
      return;
    }
    const next = entries.some((e) => e.id === res.entry!.id || (e.dictKind === res.entry!.dictKind && e.internalCode === res.entry!.internalCode))
      ? entries.map((e) =>
          e.id === res.entry!.id || (e.dictKind === res.entry!.dictKind && e.internalCode === res.entry!.internalCode)
            ? res.entry!
            : e
        )
      : [...entries, res.entry!];
    onUpdated(next);
    setEditing(null);
  };

  const handleToggleArchive = async (entry: SmartDictionaryEntry) => {
    setBusy(true);
    const target = entry.status === 'archived' ? 'active' : 'archived';
    const res = await archiveSmartDictionaryEntry(entry, target);
    setBusy(false);
    const next = entries.map((e) =>
      e.id === entry.id || (e.dictKind === entry.dictKind && e.internalCode === entry.internalCode)
        ? res.entry
        : e
    );
    onUpdated(next);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 p-2 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl border border-[#E5C158]/30 bg-[#141416] text-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#E5C158]" />
            <h3 className="text-sm font-semibold">
              {isUa ? 'Словники характеристик' : 'Справочники характеристик'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-1.5 px-3 py-2 overflow-x-auto border-b border-white/10 bg-black/20">
          {DICT_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => {
                setKind(k);
                setEditing(null);
              }}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap transition ${
                kind === k
                  ? 'bg-[#E5C158] text-black'
                  : 'bg-white/5 text-white/70 hover:bg-white/10'
              }`}
            >
              {isUa ? DICTIONARY_KIND_LABELS[k].ua : DICTIONARY_KIND_LABELS[k].ru}
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between px-4 py-2 border-b border-white/10 text-[11px]">
          <label className="flex items-center gap-2 text-white/60 cursor-pointer">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
              className="accent-[#E5C158]"
            />
            {isUa ? 'Показувати архів' : 'Показывать архив'}
          </label>
          <button
            type="button"
            onClick={() =>
              setEditing({
                dictKind: kind,
                nameUa: '',
                nameRu: '',
                descUa: '',
                descRu: '',
                categories: [],
                status: 'active',
              })
            }
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E5C158]/20 text-[#E5C158] border border-[#E5C158]/40 hover:bg-[#E5C158]/30"
          >
            <Plus className="w-3.5 h-3.5" />
            {isUa ? 'Додати запис' : 'Добавить запись'}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {editing && (
            <div className="rounded-xl border border-[#E5C158]/40 bg-black/40 p-3 space-y-2 mb-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  value={editing.nameUa || ''}
                  onChange={(e) => setEditing({ ...editing, nameUa: e.target.value })}
                  placeholder={isUa ? 'Назва (UA) *' : 'Название (UA) *'}
                  className="rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-xs outline-none focus:border-[#E5C158]"
                />
                <input
                  value={editing.nameRu || ''}
                  onChange={(e) => setEditing({ ...editing, nameRu: e.target.value })}
                  placeholder={isUa ? 'Назва (RU) *' : 'Название (RU) *'}
                  className="rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-xs outline-none focus:border-[#E5C158]"
                />
                <input
                  value={editing.descUa || ''}
                  onChange={(e) => setEditing({ ...editing, descUa: e.target.value })}
                  placeholder={isUa ? 'Пояснення (UA)' : 'Пояснение (UA)'}
                  className="rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-xs outline-none focus:border-[#E5C158]"
                />
                <input
                  value={editing.descRu || ''}
                  onChange={(e) => setEditing({ ...editing, descRu: e.target.value })}
                  placeholder={isUa ? 'Пояснення (RU)' : 'Пояснение (RU)'}
                  className="rounded-lg bg-black/50 border border-white/15 px-2.5 py-1.5 text-xs outline-none focus:border-[#E5C158]"
                />
              </div>
              {kind === 'construction' && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {STUDIO_CATEGORIES.map((c) => {
                    const active = (editing.categories || []).includes(c.slug);
                    return (
                      <button
                        key={c.slug}
                        type="button"
                        onClick={() => {
                          const prev = editing.categories || [];
                          setEditing({
                            ...editing,
                            categories: active ? prev.filter((x) => x !== c.slug) : [...prev, c.slug],
                          });
                        }}
                        className={`px-2 py-0.5 rounded-md text-[10px] border ${
                          active
                            ? 'bg-[#E5C158]/20 border-[#E5C158] text-[#E5C158]'
                            : 'border-white/15 text-white/60'
                        }`}
                      >
                        {isUa ? c.nameUa : c.nameRu}
                      </button>
                    );
                  })}
                </div>
              )}
              {kind === 'color' && (
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-white/60">HEX:</span>
                  <input
                    type="color"
                    value={editing.hexColor || '#ffffff'}
                    onChange={(e) => setEditing({ ...editing, hexColor: e.target.value })}
                    className="h-6 w-8 rounded bg-transparent border-0"
                  />
                  <input
                    value={editing.hexColor || ''}
                    onChange={(e) => setEditing({ ...editing, hexColor: e.target.value })}
                    placeholder="#E5C158"
                    className="w-28 rounded-lg bg-black/50 border border-white/15 px-2 py-1 text-xs outline-none"
                  />
                </div>
              )}
              {error && <p className="text-[11px] text-red-400">{error}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-2.5 py-1 rounded-lg border border-white/15 text-xs text-white/70"
                >
                  {isUa ? 'Скасувати' : 'Отмена'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveEntry()}
                  disabled={busy}
                  className="flex items-center gap-1 px-3 py-1 rounded-lg bg-[#E5C158] text-black text-xs font-semibold"
                >
                  <Check className="w-3.5 h-3.5" />
                  {isUa ? 'Зберегти' : 'Сохранить'}
                </button>
              </div>
            </div>
          )}

          {visibleEntries.map((entry) => (
            <div
              key={`${entry.dictKind}_${entry.internalCode}`}
              className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 ${
                entry.status === 'archived'
                  ? 'border-white/5 bg-white/[0.02] opacity-60'
                  : 'border-white/10 bg-white/[0.04]'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {entry.hexColor && (
                    <span
                      className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                      style={{ backgroundColor: entry.hexColor }}
                    />
                  )}
                  <span className="text-xs font-medium truncate">
                    {getDictionaryEntryLabel(entry, lang)}
                  </span>
                  {entry.status === 'archived' && (
                    <span className="text-[9px] uppercase px-1.5 py-0.5 rounded bg-white/10 text-white/60">
                      {isUa ? 'Архів' : 'Архив'}
                    </span>
                  )}
                </div>
                <p className="text-[10px] text-white/50 truncate">
                  UA: {entry.nameUa} · RU: {entry.nameRu}
                </p>
                {getDictionaryEntryDesc(entry, lang) && (
                  <p className="text-[10px] text-white/40 mt-0.5 line-clamp-2">
                    {getDictionaryEntryDesc(entry, lang)}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditing(entry)}
                  className="p-1.5 rounded-lg text-white/60 hover:text-[#E5C158] hover:bg-white/10"
                  title={isUa ? 'Редагувати' : 'Редактировать'}
                >
                  <Edit2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleToggleArchive(entry)}
                  disabled={busy}
                  className="p-1.5 rounded-lg text-white/60 hover:text-amber-300 hover:bg-white/10"
                  title={
                    entry.status === 'archived'
                      ? isUa
                        ? 'Відновити'
                        : 'Восстановить'
                      : isUa
                        ? 'В архів'
                        : 'В архив'
                  }
                >
                  {entry.status === 'archived' ? (
                    <RotateCcw className="w-3.5 h-3.5" />
                  ) : (
                    <Archive className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface QuickCategoryModalProps {
  lang: AppLanguage;
  existingCategories: CatalogCategoryRecord[];
  onClose: () => void;
  onSaved: (record: CatalogCategoryRecord) => void;
}

const QUICK_CATEGORY_AR_MODES: Array<{
  value: ProductCategory | '';
  ua: string;
  ru: string;
}> = [
  { value: '', ua: 'Без Live AR (стандартний шаблон характеристик)', ru: 'Без Live AR (стандартный шаблон характеристик)' },
  { value: 'BRACELETS', ua: 'Шаблон: Браслети (AR зап’ястя)', ru: 'Шаблон: Браслеты (AR запястье)' },
  { value: 'RINGS', ua: 'Шаблон: Каблучки (AR палець)', ru: 'Шаблон: Кольца (AR палец)' },
  { value: 'EARRINGS', ua: 'Шаблон: Сережки (AR вуха)', ru: 'Шаблон: Серьги (AR уши)' },
  { value: 'CHAINS', ua: 'Шаблон: Ланцюжки (AR шия)', ru: 'Шаблон: Цепочки (AR шея)' },
  { value: 'PENDANTS', ua: 'Шаблон: Кулони / підвіски (AR підвіс)', ru: 'Шаблон: Кулоны / подвески (AR подвес)' },
];

export const QuickCategoryModal: React.FC<QuickCategoryModalProps> = ({
  lang,
  existingCategories,
  onClose,
  onSaved,
}) => {
  const isUa = lang === 'UA';
  const [nameUa, setNameUa] = useState('');
  const [nameRu, setNameRu] = useState('');
  const [descUa, setDescUa] = useState('');
  const [descRu, setDescRu] = useState('');
  const [arCategory, setArCategory] = useState<ProductCategory | ''>('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setError(null);
    const trimmedUa = nameUa.trim() || deterministicTranslateLabel(nameRu, 'UA');
    const trimmedRu = nameRu.trim() || deterministicTranslateLabel(nameUa, 'RU');
    if (!trimmedUa || !trimmedRu) {
      setError(isUa ? 'Вкажіть назву категорії (UA та RU).' : 'Укажите название категории (UA и RU).');
      return;
    }
    const slug = slugifyTaxonomyValue(trimmedUa || trimmedRu);
    const dup = existingCategories.find(
      (c) =>
        c.slug.toLowerCase() === slug.toLowerCase() ||
        c.name_ua.trim().toLowerCase() === trimmedUa.toLowerCase() ||
        c.name_ru.trim().toLowerCase() === trimmedRu.toLowerCase()
    );
    if (dup) {
      setError(isUa ? 'Категорія з такою назвою вже існує.' : 'Категория с таким названием уже существует.');
      return;
    }
    setSaving(true);
    try {
      const { record } = await saveCatalogCategory({
        slug,
        name_ua: trimmedUa,
        name_ru: trimmedRu,
        ar_category: arCategory || null,
        visible: true,
        sort_order: (existingCategories.length + 1) * 10,
      });
      onSaved(record);
    } catch {
      setError(isUa ? 'Не вдалося зберегти категорію.' : 'Не удалось сохранить категорию.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-[#E5C158]/30 bg-[#141416] text-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <h3 className="text-sm font-semibold text-[#E5C158] truncate">
            {isUa ? 'Нова категорія товарів' : 'Новая категория товаров'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
            aria-label={isUa ? 'Закрити' : 'Закрыть'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 max-h-[75vh] overflow-y-auto">
          <div>
            <label className="text-[11px] text-white/60 block mb-1">
              {isUa ? 'Назва (UA) *' : 'Название (UA) *'}
            </label>
            <input
              value={nameUa}
              onChange={(e) => setNameUa(e.target.value)}
              placeholder={isUa ? 'Напр.: Кольє' : 'Напр.: Кольє'}
              className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none"
            />
          </div>
          <div>
            <label className="text-[11px] text-white/60 block mb-1">
              {isUa ? 'Назва (RU) *' : 'Название (RU) *'}
            </label>
            <input
              value={nameRu}
              onChange={(e) => setNameRu(e.target.value)}
              placeholder={isUa ? 'Напр.: Колье' : 'Напр.: Колье'}
              className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none"
            />
          </div>
          <div>
            <label className="text-[11px] text-white/60 block mb-1">
              {isUa ? 'Сумісний шаблон характеристик / AR-режим' : 'Совместимый шаблон характеристик / AR-режим'}
            </label>
            <select
              value={arCategory}
              onChange={(e) => setArCategory(e.target.value as ProductCategory | '')}
              className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none"
            >
              {QUICK_CATEGORY_AR_MODES.map((m) => (
                <option key={m.value || 'none'} value={m.value}>
                  {isUa ? m.ua : m.ru}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] text-white/60 block mb-1">
              {isUa ? 'Опис (UA, опційно)' : 'Описание (UA, опционально)'}
            </label>
            <textarea
              value={descUa}
              onChange={(e) => setDescUa(e.target.value)}
              rows={2}
              className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none resize-none"
            />
          </div>
          <div>
            <label className="text-[11px] text-white/60 block mb-1">
              {isUa ? 'Опис (RU, опційно)' : 'Описание (RU, опционально)'}
            </label>
            <textarea
              value={descRu}
              onChange={(e) => setDescRu(e.target.value)}
              rows={2}
              className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none resize-none"
            />
          </div>
          {error && (
            <p className="text-[11px] text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-white/10 bg-black/30">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-white/15 text-xs text-white/70 hover:text-white"
          >
            {isUa ? 'Скасувати' : 'Отмена'}
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="px-4 py-1.5 rounded-lg bg-[#E5C158] text-black font-semibold text-xs hover:bg-[#f0d06f] disabled:opacity-50"
          >
            {saving ? '...' : isUa ? 'Зберегти' : 'Сохранить'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface QuickSubcategoryModalProps {
  lang: AppLanguage;
  category: string;
  existingSubgroups: ProductSubgroupItem[];
  onClose: () => void;
  onSaved: (record: ProductSubgroupItem) => void;
}

export const QuickSubcategoryModal: React.FC<QuickSubcategoryModalProps> = ({
  lang,
  category,
  existingSubgroups,
  onClose,
  onSaved,
}) => {
  const isUa = lang === 'UA';
  const [nameUa, setNameUa] = useState('');
  const [nameRu, setNameRu] = useState('');
  const [descUa, setDescUa] = useState('');
  const [descRu, setDescRu] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setError(null);
    const trimmedUa = nameUa.trim() || deterministicTranslateLabel(nameRu, 'UA');
    const trimmedRu = nameRu.trim() || deterministicTranslateLabel(nameUa, 'RU');
    if (!trimmedUa || !trimmedRu) {
      setError(isUa ? 'Вкажіть назву підкатегорії (UA та RU).' : 'Укажите название подкатегории (UA и RU).');
      return;
    }
    const slug = slugifyTaxonomyValue(trimmedUa || trimmedRu);
    const dup = existingSubgroups.find(
      (s) =>
        s.category.toLowerCase() === category.toLowerCase() &&
        (s.slug.toLowerCase() === slug.toLowerCase() ||
          s.nameUa.trim().toLowerCase() === trimmedUa.toLowerCase() ||
          s.nameRu.trim().toLowerCase() === trimmedRu.toLowerCase())
    );
    if (dup) {
      setError(isUa ? 'Така підкатегорія вже існує у цій категорії.' : 'Такая подкатегория уже существует в этой категории.');
      return;
    }
    setSaving(true);
    try {
      const { record } = await saveProductSubgroupAdmin({
        category,
        slug,
        name_ua: trimmedUa,
        name_ru: trimmedRu,
      });
      onSaved(record);
    } catch {
      setError(isUa ? 'Не вдалося зберегти підкатегорію.' : 'Не удалось сохранить подкатегорию.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-[#E5C158]/30 bg-[#141416] text-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <h3 className="text-sm font-semibold text-[#E5C158] truncate">
            {isUa ? 'Нова підкатегорія / колекція' : 'Новая подкатегория / коллекция'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
            aria-label={isUa ? 'Закрити' : 'Закрыть'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 max-h-[75vh] overflow-y-auto">
          <div>
            <label className="text-[11px] text-white/60 block mb-1">
              {isUa ? 'Назва (UA) *' : 'Название (UA) *'}
            </label>
            <input
              value={nameUa}
              onChange={(e) => setNameUa(e.target.value)}
              placeholder={isUa ? 'Напр.: Тенісні браслети' : 'Напр.: Тенісні браслети'}
              className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none"
            />
          </div>
          <div>
            <label className="text-[11px] text-white/60 block mb-1">
              {isUa ? 'Назва (RU) *' : 'Название (RU) *'}
            </label>
            <input
              value={nameRu}
              onChange={(e) => setNameRu(e.target.value)}
              placeholder={isUa ? 'Напр.: Теннисные браслеты' : 'Напр.: Теннисные браслеты'}
              className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none"
            />
          </div>
          <div>
            <label className="text-[11px] text-white/60 block mb-1">
              {isUa ? 'Опис (UA, опційно)' : 'Описание (UA, опционально)'}
            </label>
            <textarea
              value={descUa}
              onChange={(e) => setDescUa(e.target.value)}
              rows={2}
              className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none resize-none"
            />
          </div>
          <div>
            <label className="text-[11px] text-white/60 block mb-1">
              {isUa ? 'Опис (RU, опційно)' : 'Описание (RU, опционально)'}
            </label>
            <textarea
              value={descRu}
              onChange={(e) => setDescRu(e.target.value)}
              rows={2}
              className="w-full rounded-lg bg-black/40 border border-white/15 px-3 py-2 text-xs focus:border-[#E5C158] outline-none resize-none"
            />
          </div>
          {error && (
            <p className="text-[11px] text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-4 py-3 border-t border-white/10 bg-black/30">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-white/15 text-xs text-white/70 hover:text-white"
          >
            {isUa ? 'Скасувати' : 'Отмена'}
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="px-4 py-1.5 rounded-lg bg-[#E5C158] text-black font-semibold text-xs hover:bg-[#f0d06f] disabled:opacity-50"
          >
            {saving ? '...' : isUa ? 'Зберегти' : 'Сохранить'}
          </button>
        </div>
      </div>
    </div>
  );
};
