import React, { useEffect, useRef, useState } from 'react';
import { Check, Crop, Eraser, Paintbrush, RotateCcw, RotateCw, X } from 'lucide-react';
import { AppLanguage } from '../types/jewelry';

interface SmartStudioArMaskEditorProps {
  lang: AppLanguage;
  /** Original untouched source image (data URL or CORS-safe URL) for non-destructive restore brush */
  sourceUrl: string;
  /** Current masked/transparent working PNG */
  workingUrl: string;
  maxDim?: number;
  onClose: () => void;
  onApply: (dataUrl: string, rotationAppliedDeg: number, alignedSource?: string) => void;
}

type ToolMode = 'erase' | 'restore';
type BgPreview = 'checker' | 'dark' | 'light';

/**
 * Non-destructive HTML5 canvas mask editor:
 * - Never mutates or regenerates original source pixels.
 * - Erase brush clears alpha; Restore brush copies back untouched original pixels.
 * - Supports rigid rotation (-180..180 deg) and transparent-border crop.
 */
export const SmartStudioArMaskEditor: React.FC<SmartStudioArMaskEditorProps> = ({
  lang,
  sourceUrl,
  workingUrl,
  maxDim = 960,
  onClose,
  onApply,
}) => {
  const isUa = lang === 'UA';
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const origCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const [tool, setTool] = useState<ToolMode>('erase');
  const [brushSize, setBrushSize] = useState(24);
  const [bgPreview, setBgPreview] = useState<BgPreview>('checker');
  const [rotationDeg, setRotationDeg] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadImageEl = (url: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = url;
    });

  const resetToWorking = async (useOriginalSource = false) => {
    setError(null);
    setReady(false);
    try {
      const [srcImg, workImg] = await Promise.all([
        loadImageEl(sourceUrl || workingUrl),
        loadImageEl(useOriginalSource ? sourceUrl || workingUrl : workingUrl || sourceUrl),
      ]);
      const scale = Math.min(1, maxDim / Math.max(workImg.naturalWidth, workImg.naturalHeight, 1));
      const w = Math.max(1, Math.round(workImg.naturalWidth * scale));
      const h = Math.max(1, Math.round(workImg.naturalHeight * scale));

      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(workImg, 0, 0, w, h);

      const off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      const offCtx = off.getContext('2d');
      if (offCtx) {
        offCtx.clearRect(0, 0, w, h);
        offCtx.drawImage(srcImg, 0, 0, w, h);
      }
      origCanvasRef.current = off;
      setRotationDeg(0);
      setReady(true);
    } catch {
      setError(
        isUa
          ? 'Не вдалося відкрити зображення для редагування маски (перевірте CORS або завантажте файл).'
          : 'Не удалось открыть изображение для редактирования маски (проверьте CORS или загрузите файл).'
      );
    }
  };

  useEffect(() => {
    void resetToWorking(false);
  }, [workingUrl, sourceUrl, maxDim]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const applyBrushAt = (x: number, y: number) => {
    const canvas = canvasRef.current;
    const orig = origCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const r = brushSize / 2;

    if (tool === 'erase') {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (orig) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(orig, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  };

  const handleTrim = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvas;
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 8) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX < minX || maxY < minY) return;
    const pad = 6;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(width - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(height - sy, maxY - minY + 1 + pad * 2);

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = sw;
    cropCanvas.height = sh;
    cropCanvas.getContext('2d')?.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);

    const orig = origCanvasRef.current;
    if (orig) {
      const cropOrig = document.createElement('canvas');
      cropOrig.width = sw;
      cropOrig.height = sh;
      cropOrig.getContext('2d')?.drawImage(orig, sx, sy, sw, sh, 0, 0, sw, sh);
      origCanvasRef.current = cropOrig;
    }

    canvas.width = sw;
    canvas.height = sh;
    canvas.getContext('2d')?.drawImage(cropCanvas, 0, 0);
  };

  const handleApply = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const exportLayer = (layer: HTMLCanvasElement) => {
      if (Math.abs(rotationDeg) <= 0.1) return layer.toDataURL('image/png');
      const rad = (rotationDeg * Math.PI) / 180;
      const cos = Math.abs(Math.cos(rad));
      const sin = Math.abs(Math.sin(rad));
      const rot = document.createElement('canvas');
      rot.width = Math.ceil(layer.width * cos + layer.height * sin);
      rot.height = Math.ceil(layer.width * sin + layer.height * cos);
      const ctx = rot.getContext('2d')!;
      ctx.translate(rot.width / 2, rot.height / 2);
      ctx.rotate(rad);
      ctx.drawImage(layer, -layer.width / 2, -layer.height / 2);
      return rot.toDataURL('image/png');
    };
    try {
      const orig = origCanvasRef.current;
      onApply(exportLayer(canvas), rotationDeg, maxDim === 2048 && orig ? exportLayer(orig) : undefined);
    } catch {
      setError(
        isUa
          ? 'Браузер заблокував експорт canvas через CORS.'
          : 'Браузер заблокировал экспорт canvas из-за CORS.'
      );
    }
  };

  const bgClass =
    bgPreview === 'dark'
      ? 'bg-[#101012]'
      : bgPreview === 'light'
        ? 'bg-[#f4f4f5]'
        : 'bg-[length:16px_16px] bg-[linear-gradient(45deg,#2a2a2f_25%,transparent_25%),linear-gradient(-45deg,#2a2a2f_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#2a2a2f_75%),linear-gradient(-45deg,transparent_75%,#2a2a2f_75%)] bg-[position:0_0,0_8px,8px_-8px,-8px_0] bg-[#1a1a1e]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-2 sm:p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-[#E5C158]/30 bg-[#141416] text-white overflow-hidden flex flex-col max-h-[92vh]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div>
            <h3 className="text-sm font-semibold text-[#E5C158]">
              {isUa ? 'Редактор маски AR-активу' : 'Редактор маски AR-актива'}
            </h3>
            <p className="text-[10px] text-white/50">
              {isUa
                ? 'Негенеративна правка: стирає або повертає оригінальні пікселі.'
                : 'Негенеративная правка: стирает или возвращает оригинальные пиксели.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-white/10 bg-black/30 text-[11px]">
          <button
            type="button"
            onClick={() => setTool('erase')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border ${
              tool === 'erase'
                ? 'bg-[#E5C158] text-black border-[#E5C158] font-semibold'
                : 'border-white/15 text-white/70'
            }`}
          >
            <Eraser className="w-3.5 h-3.5" />
            {isUa ? 'Стерти' : 'Стереть'}
          </button>
          <button
            type="button"
            onClick={() => setTool('restore')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border ${
              tool === 'restore'
                ? 'bg-[#E5C158] text-black border-[#E5C158] font-semibold'
                : 'border-white/15 text-white/70'
            }`}
          >
            <Paintbrush className="w-3.5 h-3.5" />
            {isUa ? 'Відновити' : 'Восстановить'}
          </button>
          <button
            type="button"
            onClick={handleTrim}
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-white/15 text-white/75 hover:border-[#E5C158]"
            title={isUa ? 'Обрізати прозорі поля' : 'Обрезать прозрачные поля'}
          >
            <Crop className="w-3.5 h-3.5" />
            {isUa ? 'Обрізати' : 'Обрезать'}
          </button>
          <button
            type="button"
            onClick={() => void resetToWorking(true)}
            className="flex items-center gap-1 px-2 py-1 rounded-lg border border-white/15 text-white/75 hover:border-[#E5C158]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {isUa ? 'Оригінал' : 'Оригинал'}
          </button>

          <div className="ml-auto flex items-center gap-1">
            {(['checker', 'dark', 'light'] as BgPreview[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setBgPreview(m)}
                className={`px-2 py-0.5 rounded text-[10px] border ${
                  bgPreview === m ? 'border-[#E5C158] text-[#E5C158]' : 'border-white/15 text-white/50'
                }`}
              >
                {m === 'checker' ? '▦' : m === 'dark' ? '■' : '□'}
              </button>
            ))}
          </div>
        </div>

        <div className={`flex-1 min-h-[260px] flex items-center justify-center p-3 overflow-auto ${bgClass}`}>
          {error ? (
            <p className="text-xs text-red-400 bg-black/80 px-3 py-2 rounded-lg max-w-sm text-center">
              {error}
            </p>
          ) : (
            <canvas
              ref={canvasRef}
              onPointerDown={(e) => {
                if (!ready) return;
                drawingRef.current = true;
                const pt = getCanvasPoint(e);
                if (pt) applyBrushAt(pt.x, pt.y);
              }}
              onPointerMove={(e) => {
                if (!drawingRef.current || !ready) return;
                const pt = getCanvasPoint(e);
                if (pt) applyBrushAt(pt.x, pt.y);
              }}
              onPointerUp={() => {
                drawingRef.current = false;
              }}
              onPointerLeave={() => {
                drawingRef.current = false;
              }}
              style={{
                transform: `rotate(${rotationDeg}deg)`,
                touchAction: 'none',
              }}
              className="max-w-full max-h-[52vh] cursor-crosshair transition-transform duration-100 rounded"
            />
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-white/10 bg-black/30 space-y-2 text-[11px]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center gap-2">
              <span className="text-white/60 w-20 shrink-0">
                {isUa ? 'Пензель' : 'Кисть'}: {brushSize}px
              </span>
              <input
                type="range"
                min={6}
                max={96}
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
                className="flex-1 accent-[#E5C158]"
              />
            </label>
            <label className="flex items-center gap-2">
              <RotateCw className="w-3.5 h-3.5 text-white/60 shrink-0" />
              <span className="text-white/60 w-14 shrink-0">{rotationDeg}°</span>
              <input
                type="range"
                min={-180}
                max={180}
                value={rotationDeg}
                onChange={(e) => setRotationDeg(Number(e.target.value))}
                className="flex-1 accent-[#E5C158]"
              />
            </label>
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-white/15 text-white/70 text-xs"
            >
              {isUa ? 'Скасувати' : 'Отмена'}
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={!ready}
              className="flex items-center gap-1 px-4 py-1.5 rounded-lg bg-[#E5C158] text-black font-semibold text-xs disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              {isUa ? 'Застосувати маску' : 'Применить маску'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
