import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ImagePlus,
  Layers,
  Loader2,
  RefreshCw,
  Star,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import { MAX_DISPLAY_PHOTOS } from '../lib/supabaseCatalogMapper';
import { AppLanguage } from '../types/jewelry';
import {
  createStableUuid,
  formatBytesShort,
  optimizeProductImageAsync,
} from '../utils/imageOptimize';

export interface StablePhotoEntry {
  /** Permanent UUID via crypto.randomUUID() — never array index */
  id: string;
  source: 'local' | 'remote';
  file?: File;
  optimizedFile?: File;
  previewUrl: string;
  remoteUrl?: string;
  fileName: string;
  status: 'optimizing' | 'ready' | 'error';
  sizeLabel?: string;
  errorText?: string;
}

interface AdminProductPhotoManagerProps {
  lang: AppLanguage;
  photos: StablePhotoEntry[];
  catalogPhotoId: string | null;
  arPhotoId: string | null;
  maxPhotos?: number;
  onPhotosChange: React.Dispatch<React.SetStateAction<StablePhotoEntry[]>>;
  onCatalogPhotoIdChange: React.Dispatch<React.SetStateAction<string | null>>;
  onArPhotoIdChange: React.Dispatch<React.SetStateAction<string | null>>;
  onPhotoRemoved?: (removedId: string, removedEntry?: StablePhotoEntry) => void;
  onPhotoReplaced?: (
    replacedId: string,
    updatedEntry: StablePhotoEntry,
    previousRemoteUrl?: string
  ) => void;
  onClearAll?: () => void;
  compact?: boolean;
}

export const AdminProductPhotoManager: React.FC<
  AdminProductPhotoManagerProps
> = ({
  lang,
  photos,
  catalogPhotoId,
  arPhotoId,
  maxPhotos = MAX_DISPLAY_PHOTOS,
  onPhotosChange,
  onCatalogPhotoIdChange,
  onArPhotoIdChange,
  onPhotoRemoved,
  onPhotoReplaced,
  onClearAll,
  compact = false,
}) => {
  const isUa = lang === 'UA';
  const isEn = lang === 'EN';
  const [isDragOver, setIsDragOver] = useState(false);
  const [zoomedPhoto, setZoomedPhoto] = useState<StablePhotoEntry | null>(null);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetIdRef = useRef<string | null>(null);
  const photosRef = useRef<StablePhotoEntry[]>(photos);

  useEffect(() => {
    photosRef.current = photos;
    if (photos.length < maxPhotos && limitNotice) {
      setLimitNotice(null);
    }
  }, [photos, maxPhotos, limitNotice]);

  const remainingSlots = Math.max(0, maxPhotos - photos.length);
  const isAtLimit = remainingSlots === 0;

  const optimizeEntryInBackground = useCallback(
    (
      entryId: string,
      rawFile: File,
      isReplacement = false,
      previousRemoteUrl?: string
    ) => {
      void optimizeProductImageAsync(rawFile, {
        maxDimension: 1600,
        quality: 0.86,
      })
        .then((res) => {
          const sizeLabel = res.wasOptimized
            ? `${formatBytesShort(res.originalBytes)} → ${formatBytesShort(res.optimizedBytes)}`
            : formatBytesShort(res.originalBytes);
          onPhotosChange((prev) =>
            prev.map((item) => {
              if (item.id !== entryId) return item;
              const updated: StablePhotoEntry = {
                ...item,
                file: rawFile,
                optimizedFile: res.file,
                status: 'ready',
                sizeLabel,
                errorText: undefined,
              };
              if (isReplacement) {
                onPhotoReplaced?.(entryId, updated, previousRemoteUrl);
              }
              return updated;
            })
          );
        })
        .catch((err: unknown) => {
          onPhotosChange((prev) =>
            prev.map((item) =>
              item.id === entryId
                ? {
                    ...item,
                    status: 'ready',
                    optimizedFile: rawFile,
                    sizeLabel: formatBytesShort(rawFile.size),
                    errorText:
                      err instanceof Error ? err.message : undefined,
                  }
                : item
            )
          );
        });
    },
    [onPhotoReplaced, onPhotosChange]
  );

  const handleAddFiles = useCallback(
    (fileList: FileList | File[]) => {
      const validFiles = Array.from(fileList).filter((f) =>
        f.type.startsWith('image/')
      );
      if (validFiles.length === 0) return;

      const available = Math.max(0, maxPhotos - photosRef.current.length);
      if (available <= 0) {
        setLimitNotice(
          isEn
            ? `Maximum ${maxPhotos} showcase photos reached. Delete an existing photo to add a new one.`
            : isUa
              ? `Досягнуто ліміт: максимум ${maxPhotos} фото вітрини. Видаліть одне фото, щоб додати нове.`
              : `Достигнут лимит: максимум ${maxPhotos} фото витрины. Удалите одно фото, чтобы добавить новое.`
        );
        return;
      }

      const filesToAdd = validFiles.slice(0, available);
      if (validFiles.length > available) {
        setLimitNotice(
          isEn
            ? `Added ${filesToAdd.length} photo(s) to stay within the ${maxPhotos}-photo showcase limit.`
            : isUa
              ? `Додано ${filesToAdd.length} фото (ліміт — максимум ${maxPhotos} фото вітрини).`
              : `Добавлено ${filesToAdd.length} фото (лимит — максимум ${maxPhotos} фото витрины).`
        );
      } else {
        setLimitNotice(null);
      }

      const created: StablePhotoEntry[] = filesToAdd.map((file) => ({
        id: createStableUuid(),
        source: 'local',
        file,
        previewUrl: URL.createObjectURL(file),
        fileName: file.name,
        status: 'optimizing',
        sizeLabel: formatBytesShort(file.size),
      }));

      // Append ONLY — never overwrite or remove existing photos
      onPhotosChange((prev) => [...prev, ...created].slice(0, maxPhotos));

      // Auto-assign primary ONLY if none exists yet; NEVER steal a display photo as AR-only
      onCatalogPhotoIdChange((prev) => prev ?? created[0].id);

      for (const entry of created) {
        if (entry.file) {
          optimizeEntryInBackground(entry.id, entry.file, false);
        }
      }
    },
    [
      isEn,
      isUa,
      maxPhotos,
      onCatalogPhotoIdChange,
      onPhotosChange,
      optimizeEntryInBackground,
    ]
  );

  const handleSetPrimary = useCallback(
    (targetId: string) => {
      onPhotosChange((prev) => {
        const idx = prev.findIndex((p) => p.id === targetId);
        if (idx <= 0) return prev;
        const chosen = prev[idx];
        return [chosen, ...prev.slice(0, idx), ...prev.slice(idx + 1)];
      });
      onCatalogPhotoIdChange(targetId);
    },
    [onCatalogPhotoIdChange, onPhotosChange]
  );

  const handleReplaceFile = useCallback(
    (targetId: string, file: File) => {
      if (!file.type.startsWith('image/')) return;
      const nextPreview = URL.createObjectURL(file);
      const existing = photosRef.current.find((p) => p.id === targetId);
      const previousRemoteUrl = existing?.remoteUrl;

      onPhotosChange((prev) =>
        prev.map((item) => {
          if (item.id !== targetId) return item;
          if (item.source === 'local' && item.previewUrl.startsWith('blob:')) {
            URL.revokeObjectURL(item.previewUrl);
          }
          return {
            id: item.id,
            source: 'local',
            file,
            optimizedFile: undefined,
            previewUrl: nextPreview,
            remoteUrl: undefined,
            fileName: file.name,
            status: 'optimizing',
            sizeLabel: formatBytesShort(file.size),
          };
        })
      );

      optimizeEntryInBackground(targetId, file, true, previousRemoteUrl);
    },
    [onPhotosChange, optimizeEntryInBackground]
  );

  const handleRemoveById = useCallback(
    (targetId: string) => {
      const targetSnapshot = photosRef.current.find((p) => p.id === targetId);
      onPhotosChange((prev) => {
        const target = prev.find((p) => p.id === targetId);
        if (
          target &&
          target.source === 'local' &&
          target.previewUrl.startsWith('blob:')
        ) {
          URL.revokeObjectURL(target.previewUrl);
        }
        const remaining = prev.filter((p) => p.id !== targetId);

        onCatalogPhotoIdChange((cur) =>
          cur === targetId ? (remaining[0]?.id ?? null) : cur
        );
        onArPhotoIdChange((cur) => (cur === targetId ? null : cur));
        return remaining;
      });
      setLimitNotice(null);
      onPhotoRemoved?.(targetId, targetSnapshot);
    },
    [
      onArPhotoIdChange,
      onCatalogPhotoIdChange,
      onPhotoRemoved,
      onPhotosChange,
    ]
  );

  const optimizingCount = photos.filter((p) => p.status === 'optimizing').length;
  const effectivePrimaryId = catalogPhotoId ?? photos[0]?.id ?? null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-xs sm:text-sm font-semibold text-[#F5F2EC]">
              {isEn
                ? 'Showcase Photos'
                : isUa
                  ? 'Фотографії вітрини'
                  : 'Фотографии витрины'}
            </h3>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-mono font-semibold border ${
                isAtLimit
                  ? 'bg-amber-950/50 border-amber-500/40 text-amber-200'
                  : 'bg-[#1D1D25] border-[#323140] text-[#E5C158]'
              }`}
            >
              {photos.length} / {maxPhotos}
            </span>
          </div>
          <p className="text-[11px] text-neutral-400 mt-0.5">
            {isEn
              ? `Up to ${maxPhotos} display photos (excluding AR try-on PNG). Existing photos are kept until you click Delete.`
              : isUa
                ? `До ${maxPhotos} фото вітрини (без урахування PNG для примірки). Збережені фото не видаляються автоматично.`
                : `До ${maxPhotos} фото витрины (без учёта PNG для примерки). Сохранённые фото не удаляются автоматически.`}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {optimizingCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#2B2212] border border-[#E5C158]/40 text-[10px] text-[#F5DC93]">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>
                {isEn
                  ? `Optimizing (${optimizingCount})`
                  : isUa
                    ? `Стиснення (${optimizingCount})`
                    : `Сжатие (${optimizingCount})`}
              </span>
            </span>
          )}
          {photos.length > 0 && onClearAll && (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[11px] text-neutral-400 hover:text-rose-300 transition-colors"
            >
              {isEn ? 'Clear all' : isUa ? 'Очистити' : 'Очистить'}
            </button>
          )}
        </div>
      </div>

      {/* Hidden inputs for upload and single-photo replace */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        multiple
        disabled={isAtLimit}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            handleAddFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={replaceInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          const targetId = replaceTargetIdRef.current;
          if (file && targetId) {
            handleReplaceFile(targetId, file);
          }
          replaceTargetIdRef.current = null;
          e.target.value = '';
        }}
      />

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!isAtLimit) setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          if (e.dataTransfer.files?.length) {
            handleAddFiles(e.dataTransfer.files);
          }
        }}
        onClick={() => {
          if (!isAtLimit) {
            uploadInputRef.current?.click();
          }
        }}
        aria-disabled={isAtLimit}
        className={`rounded-2xl border-2 border-dashed ${
          compact ? 'p-3.5' : 'p-5'
        } text-center transition-colors ${
          isAtLimit
            ? 'cursor-not-allowed border-[#2A2934] bg-[#0D0D12] opacity-65'
            : isDragOver
              ? 'cursor-pointer border-[#E5C158] bg-[#2B2212]/40'
              : 'cursor-pointer border-[#323140] bg-[#101015] hover:border-[#E5C158]/60'
        }`}
      >
        <ImagePlus
          className={`w-6 h-6 mx-auto mb-1.5 ${
            isAtLimit ? 'text-neutral-500' : 'text-[#E5C158]'
          }`}
        />
        <p className="text-xs font-medium text-neutral-100">
          {isAtLimit
            ? isEn
              ? `Limit reached (${maxPhotos}/${maxPhotos} photos)`
              : isUa
                ? `Досягнуто максимум (${maxPhotos}/${maxPhotos} фото)`
                : `Достигнут максимум (${maxPhotos}/${maxPhotos} фото)`
            : isEn
              ? `Click or drop showcase photos (${remainingSlots} slots left)`
              : isUa
                ? `Натисніть або перетягніть фото (вільно слотів: ${remainingSlots})`
                : `Нажмите или перетащите фото (свободно слотов: ${remainingSlots})`}
        </p>
        <p className="text-[11px] text-neutral-500 mt-0.5">
          {isAtLimit
            ? isEn
              ? 'Delete a specific photo or use Replace to update an image.'
              : isUa
                ? 'Видаліть фото кнопкою видалення або замініть конкретний знімок.'
                : 'Удалите фото кнопкой удаления или замените конкретный снимок.'
            : isEn
              ? 'New photos are appended without overwriting existing images.'
              : isUa
                ? 'Нові фото додаються до існуючих без перезапису збережених знімків.'
                : 'Новые фото добавляются к существующим без перезаписи сохранённых снимков.'}
        </p>
      </div>

      {limitNotice && (
        <div className="rounded-xl bg-amber-950/50 border border-amber-500/40 px-3 py-2 text-[11px] text-amber-200 flex items-center justify-between gap-2">
          <span>{limitNotice}</span>
          <button
            type="button"
            onClick={() => setLimitNotice(null)}
            className="text-amber-200/80 hover:text-amber-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Photo Cards */}
      {photos.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5">
          {photos.map((photo, index) => {
            const isPrimary =
              effectivePrimaryId === photo.id ||
              (!effectivePrimaryId && index === 0);
            const isAr = arPhotoId === photo.id;
            return (
              <div
                key={photo.id}
                className={`rounded-2xl overflow-hidden border bg-[#101015] flex flex-col ${
                  isPrimary
                    ? 'border-[#E5C158] ring-1 ring-[#E5C158]/35'
                    : isAr
                      ? 'border-emerald-500/60'
                      : 'border-[#2B2A34]'
                }`}
              >
                <div className="relative aspect-square bg-[#0B0B0F] group">
                  <img
                    src={photo.previewUrl}
                    alt={photo.fileName}
                    className="w-full h-full object-cover"
                  />

                  {/* Per-file optimizing overlay */}
                  {photo.status === 'optimizing' && (
                    <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-1 text-[10px] text-[#F5DC93]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#E5C158]" />
                      <span>
                        {isEn
                          ? 'Optimizing...'
                          : isUa
                            ? 'Оптимізація...'
                            : 'Оптимизация...'}
                      </span>
                    </div>
                  )}

                  {/* Top-left Primary Star badge OR index badge */}
                  <div className="absolute top-1.5 left-1.5 flex items-center gap-1">
                    {isPrimary ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#E5C158] text-[#14120E] text-[9.5px] font-bold shadow-sm">
                        <Star className="w-2.5 h-2.5 fill-current" />
                        <span>
                          {isEn ? 'Main' : isUa ? 'Головне' : 'Главное'}
                        </span>
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded-md bg-black/75 text-[9.5px] font-mono text-neutral-300">
                        #{index + 1}
                      </span>
                    )}
                    {photo.sizeLabel && photo.status === 'ready' && (
                      <span className="px-1.5 py-0.5 rounded-md bg-black/75 text-[9px] font-mono text-neutral-300">
                        {photo.sizeLabel}
                      </span>
                    )}
                  </div>

                  {/* Top-right action buttons: Zoom, Replace, Explicit Delete */}
                  <div className="absolute top-1.5 right-1.5 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setZoomedPhoto(photo)}
                      title={
                        isEn
                          ? 'Preview'
                          : isUa
                            ? 'Перегляд'
                            : 'Предпросмотр'
                      }
                      className="w-6 h-6 rounded-full bg-black/75 text-neutral-200 hover:text-[#E5C158] flex items-center justify-center transition-colors"
                    >
                      <ZoomIn className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        replaceTargetIdRef.current = photo.id;
                        replaceInputRef.current?.click();
                      }}
                      title={
                        isEn
                          ? 'Replace photo'
                          : isUa
                            ? 'Замінити фото'
                            : 'Заменить фото'
                      }
                      className="w-6 h-6 rounded-full bg-black/75 text-neutral-200 hover:text-[#E5C158] flex items-center justify-center transition-colors"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveById(photo.id)}
                      title={
                        isEn
                          ? 'Delete photo'
                          : isUa
                            ? 'Видалити фото'
                            : 'Удалить фото'
                      }
                      aria-label={
                        isEn
                          ? 'Delete photo'
                          : isUa
                            ? 'Видалити фото'
                            : 'Удалить фото'
                      }
                      className="w-6 h-6 rounded-full bg-black/75 text-neutral-200 hover:bg-rose-600 flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>

                  {photo.errorText && (
                    <span
                      title={photo.errorText}
                      className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-950/85 text-[9.5px] text-amber-200"
                    >
                      <AlertTriangle className="w-3 h-3" />
                      <span>
                        {isEn
                          ? 'Original'
                          : isUa
                            ? 'Оригінал'
                            : 'Оригинал'}
                      </span>
                    </span>
                  )}
                </div>

                {/* Role controls: Primary (reorders to index 0) + optional AR source */}
                <div className="p-2 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => handleSetPrimary(photo.id)}
                    aria-pressed={isPrimary}
                    className={`w-full min-h-[28px] px-2 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                      isPrimary
                        ? 'bg-[#E5C158] text-[#14120E] font-semibold'
                        : 'bg-[#1D1D25] text-neutral-300 hover:text-white hover:bg-[#262632]'
                    }`}
                  >
                    <Star
                      className={`w-3 h-3 shrink-0 ${
                        isPrimary ? 'fill-current' : ''
                      }`}
                    />
                    <span className="truncate">
                      {isPrimary
                        ? isEn
                          ? 'Main Photo'
                          : isUa
                            ? 'Головне фото'
                            : 'Главное фото'
                        : isEn
                          ? 'Set as Primary'
                          : isUa
                            ? 'Зробити головним'
                            : 'Сделать главным'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onArPhotoIdChange((cur) =>
                        cur === photo.id ? null : photo.id
                      )
                    }
                    className={`w-full min-h-[28px] px-2 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                      isAr
                        ? 'bg-emerald-500 text-[#0B1710]'
                        : 'bg-[#1D1D25] text-neutral-300 hover:text-white'
                    }`}
                  >
                    <Layers className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {isEn
                        ? 'AR try-on source'
                        : isUa
                          ? 'AR-фото / примірка'
                          : 'AR-фото / примерка'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox preview */}
      {zoomedPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomedPhoto(null)}
        >
          <div
            className="relative max-w-lg w-full rounded-3xl bg-[#16161C] border border-[#2F2E3B] p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-neutral-200 truncate">
                {zoomedPhoto.fileName}
              </span>
              <button
                type="button"
                onClick={() => setZoomedPhoto(null)}
                className="w-7 h-7 rounded-full bg-[#24242F] text-neutral-300 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="aspect-square rounded-2xl overflow-hidden bg-[#0B0B0F] flex items-center justify-center">
              <img
                src={zoomedPhoto.previewUrl}
                alt={zoomedPhoto.fileName}
                className="max-w-full max-h-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
