import { generateStructuredSku } from './sku';
import {
  analyzeBraceletOpticalQuality,
  applyOpticalMicroAcutanceInPlace,
  bleedTransparentRgbEdgesInPlace,
  BraceletFidelityReport,
  BraceletOpticalQualityReport,
  BraceletProductAsset,
  BraceletSourceKind,
  decontaminateOpenworkWhiteFringeInPlace,
  inspectBraceletSourceSuitability,
  isColoredGemstoneRgb,
  unwrapClosedLoopBraceletRgba,
  unwrapPreArchedBraceletRgba,
  validateBraceletFidelity,
} from './braceletFidelity';
import { resolveBraceletProductRenderProfile } from './braceletCalibration';

export type EarringCropMode = 'full' | 'left' | 'right';
export type BraceletShape = 'arc_curved' | 'straight' | 'closed_circle';
export type SpriteArSuitability = 'ideal' | 'needs_tilt_fix' | 'poor';
export type SpriteMetalTone = 'yellow_gold' | 'rose_gold' | 'silver' | 'mixed';

export interface EncodedImagePayload {
  mimeType: string;
  data: string;
  fileName: string;
}

/**
 * Деликатно очищает полупрозрачный ореол фона после @imgly/background-removal,
 * НЕ срезая тонкие цепочки, дужки серёжек, крапаны и светлые металлические блики,
 * а затем аккуратно обрезает пустые прозрачные поля с безопасным запасом 2px.
 */
export async function trimTransparentPng(
  blob: Blob,
  cleanHalo = true
): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0);

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const { data, width, height } = imgData;

    if (cleanHalo) {
      // Сохраняем копию исходной альфы, чтобы проверять соседние пиксели без искажений
      const origAlpha = new Uint8ClampedArray(width * height);
      let solidCount = 0;
      for (let p = 0; p < width * height; p++) {
        const a = data[p * 4 + 3];
        origAlpha[p] = a;
        if (a > 175) solidCount++;
      }

      if (solidCount > 24) {
        // Бережные пороги: удаляем только мутную дымку фона, сохраняя тонкие элементы и блики
        const hardNoiseCut = 26;
        const haloCut = 78;
        const softRampTop = 195;

        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const p = y * width + x;
            const i = p * 4;
            const a = origAlpha[p];

            if (a <= hardNoiseCut) {
              data[i + 3] = 0;
              continue;
            }
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const chroma = maxC - minC; // тёплый золотой/цветной отблеск
            const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;

            if (a >= softRampTop) {
              // Не фиксируем в 255 откровенно белёсый/светло-серый кант студийного фона
              // на полупрозрачной внешней границе (пусть его доочистит этап деконтаминации)
              const isPaleStudioFringe = luma >= 212 && chroma <= 18 && a < 244;
              if (!isPaleStudioFringe) {
                data[i + 3] = 255;
              }
              continue;
            }

            // Проверяем, касается ли пиксель плотного элемента украшения (тонкий край/звено/блик)
            let hasStrongNeighbor = false;
            const y0 = Math.max(0, y - 1);
            const y1 = Math.min(height - 1, y + 1);
            const x0 = Math.max(0, x - 1);
            const x1 = Math.min(width - 1, x + 1);
            for (let ny = y0; ny <= y1 && !hasStrongNeighbor; ny++) {
              for (let nx = x0; nx <= x1; nx++) {
                if (origAlpha[ny * width + nx] >= 165) {
                  hasStrongNeighbor = true;
                  break;
                }
              }
            }

            // Золотой/цветной металл (chroma >= 26) или локальный блик рядом с плотным металлом сохраняем бережно;
            // а нейтральную белую дымку (luma >= 205, chroma < 16) не считаем «бликом», чтобы не оставлять белый кант.
            const isNeutralWhiteHaze = luma >= 202 && chroma < 16;
            const isLikelyHighlightOrMetal =
              chroma >= 26 || (luma >= 195 && !isNeutralWhiteHaze && hasStrongNeighbor);

            if (
              (a < haloCut && !hasStrongNeighbor && !isLikelyHighlightOrMetal) ||
              (isNeutralWhiteHaze && a < 118)
            ) {
              // Изолированный тусклый или белёсый ореол фона — обнуляем
              data[i + 3] = 0;
            } else {
              // Плавное сглаживание края без «лесенки» и без съедания тонких цепочек
              const baseLow =
                isNeutralWhiteHaze
                  ? 110
                  : hasStrongNeighbor || isLikelyHighlightOrMetal
                    ? hardNoiseCut
                    : haloCut;
              const t = Math.max(
                0,
                Math.min(1, (a - baseLow) / Math.max(1, softRampTop - baseLow))
              );
              // Степень 1.25 мягче квадратичной — сохраняет видимость 1-2px звеньев и бликов
              data[i + 3] = Math.round(Math.pow(t, isNeutralWhiteHaze ? 1.55 : 1.25) * 255);
            }
          }
        }

        // Деконтаминация (defringing) цвета пограничных пикселей:
        // заменяем примесь белого/серого студийного фона на цвет ближайших плотных
        // внутренних пикселей самого украшения, чтобы на коже и тёмной одежде не было светлого ореола.
        const postR = new Uint8ClampedArray(width * height);
        const postG = new Uint8ClampedArray(width * height);
        const postB = new Uint8ClampedArray(width * height);
        const postA = new Uint8ClampedArray(width * height);
        for (let p = 0; p < width * height; p++) {
          const i = p * 4;
          postR[p] = data[i];
          postG[p] = data[i + 1];
          postB[p] = data[i + 2];
          postA[p] = data[i + 3];
        }

        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const p = y * width + x;
            const a = postA[p];
            if (a === 0) continue;

            // Также проверяем 1px внешнюю границу с высокой альфой, если она касается прозрачного фона
            let touchesTransparent = false;
            if (a >= 242) {
              const ty0 = Math.max(0, y - 1);
              const ty1 = Math.min(height - 1, y + 1);
              const tx0 = Math.max(0, x - 1);
              const tx1 = Math.min(width - 1, x + 1);
              for (let ny = ty0; ny <= ty1 && !touchesTransparent; ny++) {
                for (let nx = tx0; nx <= tx1; nx++) {
                  if (postA[ny * width + nx] < 36) {
                    touchesTransparent = true;
                    break;
                  }
                }
              }
              if (!touchesTransparent) continue;
            }

            let sumR = 0;
            let sumG = 0;
            let sumB = 0;
            let sumW = 0;

            const y0 = Math.max(0, y - 3);
            const y1 = Math.min(height - 1, y + 3);
            const x0 = Math.max(0, x - 3);
            const x1 = Math.min(width - 1, x + 3);
            for (let ny = y0; ny <= y1; ny++) {
              const dy = ny - y;
              for (let nx = x0; nx <= x1; nx++) {
                const np = ny * width + nx;
                const na = postA[np];
                if (na < 220) continue;
                const dx = nx - x;
                const distSq = dx * dx + dy * dy;
                if (distSq === 0) continue;
                const nr = postR[np];
                const ng = postG[np];
                const nb = postB[np];
                const nLuma = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
                const nChroma = Math.max(nr, ng, nb) - Math.min(nr, ng, nb);
                // Понижаем вес соседних белёсых пикселей канта, отдавая приоритет чистому телу металла
                const fringePenalty = nLuma > 218 && nChroma < 16 ? 0.22 : 1;
                const w = ((na / 255) * fringePenalty) / distSq;
                sumR += nr * w;
                sumG += ng * w;
                sumB += nb * w;
                sumW += w;
              }
            }

            if (sumW > 0) {
              const targetR = sumR / sumW;
              const targetG = sumG / sumW;
              const targetB = sumB / sumW;
              const pr = postR[p];
              const pg = postG[p];
              const pb = postB[p];
              const pLuma = 0.2126 * pr + 0.7152 * pg + 0.0722 * pb;
              const pChroma = Math.max(pr, pg, pb) - Math.min(pr, pg, pb);
              const tLuma = 0.2126 * targetR + 0.7152 * targetG + 0.0722 * targetB;
              const tChroma =
                Math.max(targetR, targetG, targetB) -
                Math.min(targetR, targetG, targetB);

              if (a >= 242) {
                // Для плотного внешнего 1px края вмешиваемся только если он явно белёсый относительно тела металла
                const isWhiteRim =
                  pLuma > 192 &&
                  pLuma - tLuma > 20 &&
                  pChroma < Math.max(24, tChroma * 0.75);
                if (!isWhiteRim) continue;
                const rimBlend = Math.min(0.86, 0.48 + (pLuma - tLuma) / 95);
                const i = p * 4;
                data[i] = Math.round(pr * (1 - rimBlend) + targetR * rimBlend);
                data[i + 1] = Math.round(pg * (1 - rimBlend) + targetG * rimBlend);
                data[i + 2] = Math.round(pb * (1 - rimBlend) + targetB * rimBlend);
              } else {
                // Чем прозрачнее край, тем сильнее он был смешан со светлым фоном
                const blend = Math.max(0.35, Math.min(0.94, (242 - a) / 170));
                const i = p * 4;
                data[i] = Math.round(pr * (1 - blend) + targetR * blend);
                data[i + 1] = Math.round(pg * (1 - blend) + targetG * blend);
                data[i + 2] = Math.round(pb * (1 - blend) + targetB * blend);
              }
            }
          }
        }

        ctx.putImageData(imgData, 0, 0);
      }
    }

    let top = height;
    let bottom = 0;
    let left = width;
    let right = 0;

    // Низкий порог alpha > 10 гарантирует, что мягкие блики и кончики дужек попадут в обрезку
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const alpha = data[(y * width + x) * 4 + 3];
        if (alpha > 10) {
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < top) top = y;
          if (y > bottom) bottom = y;
        }
      }
    }

    if (right < left || bottom < top) return blob;

    // Добавляем 2px прозрачный отступ по краям, чтобы антиалиасинг и блики не упирались в границу PNG
    const pad = 2;
    const cropLeft = Math.max(0, left - pad);
    const cropTop = Math.max(0, top - pad);
    const cropRight = Math.min(width - 1, right + pad);
    const cropBottom = Math.min(height - 1, bottom + pad);

    const trimmedW = cropRight - cropLeft + 1;
    const trimmedH = cropBottom - cropTop + 1;
    const out = document.createElement('canvas');
    out.width = trimmedW;
    out.height = trimmedH;
    const outCtx = out.getContext('2d');
    if (!outCtx) return blob;
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(
      canvas,
      cropLeft,
      cropTop,
      trimmedW,
      trimmedH,
      0,
      0,
      trimmedW,
      trimmedH
    );

    return await new Promise<Blob>((resolve) =>
      out.toBlob((b) => resolve(b || blob), 'image/png')
    );
  } finally {
    bitmap.close();
  }
}

/**
 * Crops either the left or right earring from a background-removed pair PNG,
 * locating the lowest-opacity vertical gap in the central 30%..70% band before trimming.
 */
export async function cropEarringHalfAndTrim(
  trimmedFullPng: Blob,
  mode: EarringCropMode
): Promise<Blob> {
  if (mode === 'full') {
    return trimmedFullPng;
  }

  const extracted = await extractSingleEarring(trimmedFullPng, {
    side: mode,
    forceSplit: true,
  });
  return extracted.blob;
}

/**
 * Resizes an uploaded File on canvas (max 1024px) and encodes to base64 JPEG/PNG
 * for fast, reliable multimodal Gemini requests.
 */
export async function fileToGeminiBase64(
  file: File,
  maxDimension = 1024
): Promise<EncodedImagePayload> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(
      1,
      maxDimension / Math.max(bitmap.width, bitmap.height)
    );
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable');
    }

    const isPng = file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
    if (!isPng) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    const mimeType = isPng ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(mimeType, 0.85);
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

    return {
      mimeType,
      data: base64,
      fileName: file.name,
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Straightens a trimmed transparent PNG so its principal axis lies horizontally
 * (useful when bracelet/chain photos were shot diagonally on a wrist or hand).
 */
async function straightenHorizontally(blob: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  try {
    const w = bitmap.width;
    const h = bitmap.height;
    const src = document.createElement('canvas');
    src.width = w;
    src.height = h;
    const sctx = src.getContext('2d');
    if (!sctx) return src;
    sctx.drawImage(bitmap, 0, 0);

    const { data } = sctx.getImageData(0, 0, w, h);
    let count = 0;
    let meanX = 0;
    let meanY = 0;
    const step = Math.max(1, Math.floor(Math.max(w, h) / 140));

    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        if (data[(y * w + x) * 4 + 3] > 30) {
          meanX += x;
          meanY += y;
          count++;
        }
      }
    }

    let angle = 0;
    if (count > 10) {
      meanX /= count;
      meanY /= count;
      let covXX = 0;
      let covYY = 0;
      let covXY = 0;
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          if (data[(y * w + x) * 4 + 3] > 30) {
            const dx = x - meanX;
            const dy = y - meanY;
            covXX += dx * dx;
            covYY += dy * dy;
            covXY += dx * dy;
          }
        }
      }
      angle = 0.5 * Math.atan2(2 * covXY, covXX - covYY);
    }

    const diag = Math.ceil(Math.hypot(w, h)) + 4;
    const rot = document.createElement('canvas');
    rot.width = diag;
    rot.height = diag;
    const rctx = rot.getContext('2d');
    if (!rctx) return src;
    rctx.imageSmoothingEnabled = true;
    rctx.imageSmoothingQuality = 'high';

    rctx.translate(diag / 2, diag / 2);
    rctx.rotate(-angle);
    rctx.drawImage(src, -w / 2, -h / 2);

    // Trim transparent border on the rotated canvas
    const rotBlob = await new Promise<Blob>((resolve) =>
      rot.toBlob((b) => resolve(b || blob), 'image/png')
    );
    const trimmedBlob = await trimTransparentPng(rotBlob);
    const trimmedBmp = await createImageBitmap(trimmedBlob);
    try {
      const out = document.createElement('canvas');
      out.width = trimmedBmp.width;
      out.height = trimmedBmp.height;
      const octx = out.getContext('2d');
      if (octx) octx.drawImage(trimmedBmp, 0, 0);
      return out;
    } finally {
      trimmedBmp.close();
    }
  } finally {
    bitmap.close();
  }
}

/**
 * Combines a background-removed front centerpiece sprite and a background-removed
 * back/clasp sprite locally on canvas into a unified, gently curved wrist-arc PNG
 * for virtual try-on (no external paid image generation API required).
 */
export async function composeFrontBackBraceletSprite(
  frontTrimmedPng: Blob,
  backTrimmedPng: Blob
): Promise<Blob> {
  const [frontCanvas, backCanvas] = await Promise.all([
    straightenHorizontally(frontTrimmedPng),
    straightenHorizontally(backTrimmedPng),
  ]);

  const targetBandH = Math.max(
    64,
    Math.min(220, Math.round(frontCanvas.height))
  );
  const frontScale = targetBandH / Math.max(1, frontCanvas.height);
  const frontW = Math.max(60, Math.round(frontCanvas.width * frontScale));
  const frontH = targetBandH;

  // Match back chain thickness slightly slimmer (~76% of front centerpiece height)
  const backTargetH = Math.max(28, Math.round(frontH * 0.76));
  const backScale = backTargetH / Math.max(1, backCanvas.height);
  const backW = Math.max(60, Math.round(backCanvas.width * backScale));

  const sideExtensionW = Math.max(
    Math.round(frontW * 0.38),
    Math.min(Math.round(backW * 0.55), Math.round(frontW * 0.65))
  );
  const overlap = Math.round(Math.min(frontW, sideExtensionW) * 0.2);

  const flatW = frontW + sideExtensionW * 2 - overlap * 2;
  const flatH = Math.max(frontH, backTargetH) + 16;

  const flat = document.createElement('canvas');
  flat.width = flatW;
  flat.height = flatH;
  const fctx = flat.getContext('2d');
  if (!fctx) return frontTrimmedPng;
  fctx.imageSmoothingEnabled = true;
  fctx.imageSmoothingQuality = 'high';

  // Prepare scaled back strip canvas
  const backScaled = document.createElement('canvas');
  backScaled.width = backW;
  backScaled.height = backTargetH;
  const bctx = backScaled.getContext('2d');
  if (bctx) {
    bctx.imageSmoothingEnabled = true;
    bctx.imageSmoothingQuality = 'high';
    bctx.drawImage(backCanvas, 0, 0, backW, backTargetH);
  }

  const backY = Math.round((flatH - backTargetH) / 2);
  const frontX = sideExtensionW - overlap;
  const frontY = Math.round((flatH - frontH) / 2);

  // Draw left chain/clasp extension (taking left half of back photo)
  const srcLeftW = Math.max(1, Math.min(backW, Math.round(backW * 0.55)));
  fctx.drawImage(
    backScaled,
    0,
    0,
    srcLeftW,
    backTargetH,
    0,
    backY,
    sideExtensionW,
    backTargetH
  );

  // Draw right chain/clasp extension (taking right half of back photo)
  const srcRightX = Math.max(0, backW - srcLeftW);
  fctx.drawImage(
    backScaled,
    srcRightX,
    0,
    srcLeftW,
    backTargetH,
    flatW - sideExtensionW,
    backY,
    sideExtensionW,
    backTargetH
  );

  // Softly feather the inner edges of the front centerpiece before compositing on top
  const frontFeathered = document.createElement('canvas');
  frontFeathered.width = frontW;
  frontFeathered.height = frontH;
  const ffctx = frontFeathered.getContext('2d');
  if (ffctx) {
    ffctx.drawImage(frontCanvas, 0, 0, frontW, frontH);
    const fadeW = Math.max(8, Math.round(overlap * 0.85));
    ffctx.globalCompositeOperation = 'destination-in';
    const maskGrad = ffctx.createLinearGradient(0, 0, frontW, 0);
    maskGrad.addColorStop(0, 'rgba(0,0,0,0)');
    maskGrad.addColorStop(Math.min(0.25, fadeW / frontW), 'rgba(0,0,0,1)');
    maskGrad.addColorStop(Math.max(0.75, 1 - fadeW / frontW), 'rgba(0,0,0,1)');
    maskGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ffctx.fillStyle = maskGrad;
    ffctx.fillRect(0, 0, frontW, frontH);
    ffctx.globalCompositeOperation = 'source-over';
  }

  fctx.drawImage(frontFeathered, frontX, frontY);

  // Apply gentle curved wrist-arc warp (slight arch upward in the middle)
  const arcDepth = Math.round(flatW * 0.045);
  const curved = document.createElement('canvas');
  curved.width = flatW;
  curved.height = flatH + arcDepth * 2;
  const cctx = curved.getContext('2d');
  if (!cctx) return frontTrimmedPng;

  const sliceW = 2;
  for (let x = 0; x < flatW; x += sliceW) {
    const t = x / Math.max(1, flatW - 1); // 0..1
    const norm = (t - 0.5) * 2; // -1..1
    const yOffset = Math.round(arcDepth * norm * norm);
    const w = Math.min(sliceW, flatW - x);
    cctx.drawImage(flat, x, 0, w, flatH, x, yOffset + Math.round(arcDepth * 0.3), w, flatH);
  }

  const rawOut = await new Promise<Blob>((resolve) =>
    curved.toBlob((b) => resolve(b || frontTrimmedPng), 'image/png')
  );
  const cleanedBlob = await cleanupTinySpriteFragments(rawOut, {
    minRelativeArea: 0.02,
    minAbsolutePixels: 36,
    removeDistantOutliers: true,
  });
  return await trimTransparentPng(cleanedBlob.blob);
}

interface FragmentCleanupOptions {
  minRelativeArea?: number;
  minAbsolutePixels?: number;
  removeDistantOutliers?: boolean;
  erodeIsolatedDust?: boolean;
}

/**
 * Connected-component alpha island filter that removes tiny floating scraps,
 * stray threads/knots, and disconnected background noise from transparent jewelry PNGs
 * while keeping the intact main jewelry silhouette crisp.
 */
async function cleanupTinySpriteFragments(
  inputBlob: Blob,
  options: FragmentCleanupOptions = {}
): Promise<{
  blob: Blob;
  width: number;
  height: number;
  removedFragments: number;
  isLikelyCoiled: boolean;
}> {
  const {
    minRelativeArea = 0.035,
    minAbsolutePixels = 48,
    removeDistantOutliers = true,
    erodeIsolatedDust = true,
  } = options;

  const bmp = await createImageBitmap(inputBlob);
  const w = bmp.width;
  const h = bmp.height;
  if (w < 8 || h < 8) {
    bmp.close();
    return {
      blob: inputBlob,
      width: w,
      height: h,
      removedFragments: 0,
      isLikelyCoiled: false,
    };
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bmp.close();
    return {
      blob: inputBlob,
      width: w,
      height: h,
      removedFragments: 0,
      isLikelyCoiled: false,
    };
  }
  ctx.drawImage(bmp, 0, 0);
  bmp.close();

  const img = ctx.getImageData(0, 0, w, h);
  const data = img.data;
  const totalPixels = w * h;

  // 1. Optional gentle 1px dust cleanup for weak semi-transparent isolated pixels
  if (erodeIsolatedDust) {
    const toClear: number[] = [];
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const idx = y * w + x;
        const a = data[idx * 4 + 3];
        if (a === 0 || a >= 96) continue;
        let opaqueNeighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (data[((y + dy) * w + (x + dx)) * 4 + 3] > 32) {
              opaqueNeighbors++;
            }
          }
        }
        if (opaqueNeighbors <= 2) {
          toClear.push(idx);
        }
      }
    }
    for (const idx of toClear) {
      data[idx * 4 + 3] = 0;
    }
  }

  // 2. Iterative 8-connected component labeling over alpha > 24
  const labels = new Int32Array(totalPixels);
  const queue = new Int32Array(totalPixels);
  interface CompStats {
    id: number;
    area: number;
    alphaSum: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  }
  const comps: CompStats[] = [];
  let nextLabel = 0;

  for (let i = 0; i < totalPixels; i++) {
    if (labels[i] !== 0 || data[i * 4 + 3] <= 24) continue;
    nextLabel++;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    labels[i] = nextLabel;

    let area = 0;
    let alphaSum = 0;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % w;
      const cy = (cur - cx) / w;
      area++;
      alphaSum += data[cur * 4 + 3];
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;

      for (let dy = -1; dy <= 1; dy++) {
        const ny = cy + dy;
        if (ny < 0 || ny >= h) continue;
        const rowOff = ny * w;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          if (nx < 0 || nx >= w) continue;
          const nIdx = rowOff + nx;
          if (labels[nIdx] === 0 && data[nIdx * 4 + 3] > 24) {
            labels[nIdx] = nextLabel;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    comps.push({
      id: nextLabel,
      area,
      alphaSum,
      minX,
      maxX,
      minY,
      maxY,
    });
  }

  if (comps.length === 0) {
    return {
      blob: inputBlob,
      width: w,
      height: h,
      removedFragments: 0,
      isLikelyCoiled: false,
    };
  }

  // Sort components largest-first
  comps.sort((a, b) => b.area - a.area);
  const mainComp = comps[0];
  const maxArea = mainComp.area;
  const minKeepArea = Math.max(
    minAbsolutePixels,
    Math.round(maxArea * minRelativeArea)
  );

  // Expanded bounding box around main component to spot stray distant fragments/knots
  const padX = Math.max(16, Math.round((mainComp.maxX - mainComp.minX + 1) * 0.14));
  const padY = Math.max(16, Math.round((mainComp.maxY - mainComp.minY + 1) * 0.14));
  const mainBoxMinX = mainComp.minX - padX;
  const mainBoxMaxX = mainComp.maxX + padX;
  const mainBoxMinY = mainComp.minY - padY;
  const mainBoxMaxY = mainComp.maxY + padY;

  const dropSet = new Set<number>();
  let keptTotalArea = 0;
  let keptMajorCount = 0;

  for (const c of comps) {
    if (c.id === mainComp.id) {
      keptTotalArea += c.area;
      keptMajorCount++;
      continue;
    }

    const avgAlpha = c.alphaSum / Math.max(1, c.area);
    const compW = c.maxX - c.minX + 1;
    const compH = c.maxY - c.minY + 1;
    const isTinySpeck = c.area < minKeepArea;
    const isGhostFragment = avgAlpha < 78 && c.area < maxArea * 0.14;
    const isThinStrayLine =
      c.area < maxArea * 0.12 &&
      (compW < Math.max(10, w * 0.04) || compH < Math.max(10, h * 0.04));

    const cx = (c.minX + c.maxX) * 0.5;
    const cy = (c.minY + c.maxY) * 0.5;
    const outsideMainNeighborhood =
      cx < mainBoxMinX ||
      cx > mainBoxMaxX ||
      cy < mainBoxMinY ||
      cy > mainBoxMaxY;
    const isDistantScrap =
      removeDistantOutliers &&
      outsideMainNeighborhood &&
      c.area < maxArea * 0.24;

    if (isTinySpeck || isGhostFragment || isThinStrayLine || isDistantScrap) {
      dropSet.add(c.id);
    } else {
      keptTotalArea += c.area;
      keptMajorCount++;
    }
  }

  if (dropSet.size > 0) {
    for (let i = 0; i < totalPixels; i++) {
      const lbl = labels[i];
      if (lbl !== 0 && dropSet.has(lbl)) {
        data[i * 4 + 3] = 0;
      }
    }
  }

  // Also clear ultra-faint ghost halo pixels (< 18 alpha) left after bg removal
  for (let i = 0; i < totalPixels; i++) {
    if (data[i * 4 + 3] < 18) {
      data[i * 4 + 3] = 0;
    }
  }

  // Estimate whether a chain photo is coiled/tangled rather than a clean open necklace drape
  const mainW = Math.max(1, mainComp.maxX - mainComp.minX + 1);
  const mainH = Math.max(1, mainComp.maxY - mainComp.minY + 1);
  let upperCenterTotal = 0;
  let upperCenterOpaque = 0;
  const ucX0 = Math.round(mainComp.minX + mainW * 0.28);
  const ucX1 = Math.round(mainComp.minX + mainW * 0.72);
  const ucY0 = Math.round(mainComp.minY + mainH * 0.16);
  const ucY1 = Math.round(mainComp.minY + mainH * 0.58);
  for (let y = ucY0; y <= ucY1; y += 2) {
    for (let x = ucX0; x <= ucX1; x += 2) {
      if (x < 0 || x >= w || y < 0 || y >= h) continue;
      upperCenterTotal++;
      if (data[(y * w + x) * 4 + 3] > 28) upperCenterOpaque++;
    }
  }
  const upperCenterFill =
    upperCenterTotal > 0 ? upperCenterOpaque / upperCenterTotal : 0;
  const totalFillRatio = keptTotalArea / Math.max(1, mainW * mainH);
  const isLikelyCoiled =
    upperCenterFill > 0.32 ||
    totalFillRatio > 0.44 ||
    dropSet.size >= 14 ||
    keptMajorCount >= 5;

  ctx.putImageData(img, 0, 0);
  const cleanedBlob = await new Promise<Blob>((resolve) =>
    canvas.toBlob((b) => resolve(b || inputBlob), 'image/png')
  );

  return {
    blob: cleanedBlob,
    width: w,
    height: h,
    removedFragments: dropSet.size,
    isLikelyCoiled,
  };
}

export interface NormalizedChainSprite {
  blob: Blob;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  removedFragments: number;
  isLikelyCoiled: boolean;
}

/**
 * Cleans background-removed chain/necklace PNGs by stripping tiny stray knots,
 * broken link fragments, and floating background specks, then trims cleanly
 * without slicing or distorting the chain silhouette.
 */
/**
 * Precision white-matte halo decontamination specifically tuned for fine chain links
 * (both gold and silver/rhodium). Strips 1-2px white/pale-gray background fringe around
 * outer link edges and inside open weave holes via white un-premultiplication and local
 * interior metal color bleeding, while preserving 100% of interior link texture and sheen.
 */
export function decontaminateChainSpriteHaloInPlace(
  data: Uint8ClampedArray,
  width: number,
  height: number
): void {
  const total = width * height;
  if (total < 16) return;

  const origR = new Uint8ClampedArray(total);
  const origG = new Uint8ClampedArray(total);
  const origB = new Uint8ClampedArray(total);
  const origA = new Uint8ClampedArray(total);
  for (let p = 0; p < total; p++) {
    const i = p * 4;
    origR[p] = data[i];
    origG[p] = data[i + 1];
    origB[p] = data[i + 2];
    origA[p] = data[i + 3];
  }

  // Mark 1px and 2px boundary pixels adjacent to transparent space (both outside links and inside link holes)
  const nearTrans1 = new Uint8Array(total);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      if (origA[p] === 0) continue;
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      let adj = false;
      for (let ny = y0; ny <= y1 && !adj; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          if (origA[ny * width + nx] < 44) {
            adj = true;
            break;
          }
        }
      }
      if (adj) nearTrans1[p] = 1;
    }
  }

  const nearTrans2 = new Uint8Array(total);
  let interiorLumaSum = 0;
  let interiorChromaSum = 0;
  let interiorCount = 0;

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(height - 1, y + 1);
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const a = origA[p];
      if (a === 0) continue;
      if (nearTrans1[p]) {
        nearTrans2[p] = 1;
        continue;
      }
      const x0 = Math.max(0, x - 1);
      const x1 = Math.min(width - 1, x + 1);
      let adj2 = false;
      for (let ny = y0; ny <= y1 && !adj2; ny++) {
        for (let nx = x0; nx <= x1; nx++) {
          if (nearTrans1[ny * width + nx]) {
            adj2 = true;
            break;
          }
        }
      }
      if (adj2) {
        nearTrans2[p] = 1;
      } else if (a >= 220) {
        const r = origR[p];
        const g = origG[p];
        const b = origB[p];
        interiorLumaSum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        interiorChromaSum += Math.max(r, g, b) - Math.min(r, g, b);
        interiorCount++;
      }
    }
  }

  const globalMetalChroma =
    interiorCount > 12 ? interiorChromaSum / interiorCount : 24;
  const globalMetalLuma =
    interiorCount > 12 ? interiorLumaSum / interiorCount : 155;
  const isWarmGoldChain = globalMetalChroma >= 24;

  // Pass 1: Un-premultiply white studio matte & bleed true interior metal color onto 1-2px borders & semi-transparent rims
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - 3);
    const y1 = Math.min(height - 1, y + 3);
    for (let x = 0; x < width; x++) {
      const p = y * width + x;
      const a = origA[p];
      if (a === 0) continue;

      const isEdge1 = nearTrans1[p] === 1;
      const isEdge2 = nearTrans2[p] === 1;
      if (a >= 248 && !isEdge2) continue;

      const r = origR[p];
      const g = origG[p];
      const b = origB[p];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);

      // Sample nearest clean interior metal reference within 3px radius
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;
      let fallbackR = 0;
      let fallbackG = 0;
      let fallbackB = 0;
      let fallbackW = 0;

      const x0 = Math.max(0, x - 3);
      const x1 = Math.min(width - 1, x + 3);
      for (let ny = y0; ny <= y1; ny++) {
        const dy = ny - y;
        for (let nx = x0; nx <= x1; nx++) {
          const dx = nx - x;
          const distSq = dx * dx + dy * dy;
          if (distSq === 0) continue;
          const np = ny * width + nx;
          const na = origA[np];
          if (na < 150) continue;

          const nr = origR[np];
          const ng = origG[np];
          const nb = origB[np];
          const nLuma = 0.2126 * nr + 0.7152 * ng + 0.0722 * nb;
          const nChroma = Math.max(nr, ng, nb) - Math.min(nr, ng, nb);

          // Skip obvious pure-white studio fringe pixels when gathering reference metal tone
          const isNeighborWhiteHalo =
            nearTrans1[np] === 1 && nLuma > 214 && nChroma < 18;
          const chromaBoost = 1 + nChroma / 55;
          const depthBoost = 1 + Math.max(0, 235 - nLuma) / 110;

          if (na >= 222 && nearTrans1[np] === 0 && !isNeighborWhiteHalo) {
            const w = ((na / 255) * chromaBoost * depthBoost) / distSq;
            sumR += nr * w;
            sumG += ng * w;
            sumB += nb * w;
            sumW += w;
          } else if (!isNeighborWhiteHalo) {
            const w = ((na / 255) * chromaBoost * depthBoost) / (distSq * 1.4);
            fallbackR += nr * w;
            fallbackG += ng * w;
            fallbackB += nb * w;
            fallbackW += w;
          }
        }
      }

      const hasRef = sumW > 0 || fallbackW > 0;
      if (!hasRef) {
        // Isolated pale translucent mist pixel with no solid metal nearby
        if (a < 135 && luma > 188 && chroma < 22) {
          data[p * 4 + 3] = 0;
        }
        continue;
      }

      const refR = sumW > 0 ? sumR / sumW : fallbackR / fallbackW;
      const refG = sumW > 0 ? sumG / sumW : fallbackG / fallbackW;
      const refB = sumW > 0 ? sumB / sumW : fallbackB / fallbackW;
      const refLuma = 0.2126 * refR + 0.7152 * refG + 0.0722 * refB;
      const refChroma =
        Math.max(refR, refG, refB) - Math.min(refR, refG, refB);

      const alphaNorm = a / 255;
      const lumaExcess = luma - refLuma;
      const chromaDeficit = refChroma - chroma;
      const i = p * 4;

      if (a < 242) {
        // Semi-transparent link border: un-premultiply white background matte (#FFFFFF)
        // C_obs = alpha * C_metal + (1 - alpha) * 255  =>  C_metal = (C_obs - (1 - alpha) * 255) / alpha
        const safeA = Math.max(0.28, alphaNorm);
        const unmR = Math.max(0, Math.min(255, (r - (1 - alphaNorm) * 255) / safeA));
        const unmG = Math.max(0, Math.min(255, (g - (1 - alphaNorm) * 255) / safeA));
        const unmB = Math.max(0, Math.min(255, (b - (1 - alphaNorm) * 255) / safeA));

        const whiteContam =
          luma > 175 &&
          (lumaExcess > 12 || (chroma < 20 && (isWarmGoldChain || refLuma < 205)));
        const refBlend = whiteContam
          ? Math.min(0.95, 0.56 + (1 - alphaNorm) * 0.44)
          : Math.min(0.84, 0.34 + (1 - alphaNorm) * 0.52);

        data[i] = Math.round(unmR * (1 - refBlend) + refR * refBlend);
        data[i + 1] = Math.round(unmG * (1 - refBlend) + refG * refBlend);
        data[i + 2] = Math.round(unmB * (1 - refBlend) + refB * refBlend);

        // Gently tighten faint pale studio mist on outer 1px fringe without thinning dark/saturated metal
        if (isEdge1 && luma > 192 && chroma < Math.max(20, refChroma * 0.6)) {
          if (a < 78) {
            data[i + 3] = Math.round(a * Math.pow(a / 78, 1.35) * 0.65);
          } else if (luma > 224 && chroma < 15 && refLuma < 208) {
            data[i + 3] = Math.round(a * 0.68);
          }
        }
      } else {
        // High-alpha 1-2px boundary pixel: check if it is a baked-in white studio halo rim
        const isGoldHaloRim =
          isWarmGoldChain &&
          luma > 176 &&
          chroma < Math.max(24, refChroma * 0.72) &&
          (lumaExcess > 14 || chromaDeficit > 14);
        const isSilverHaloRim =
          !isWarmGoldChain &&
          luma > 208 &&
          chroma < 18 &&
          lumaExcess > (isEdge1 ? 16 : 26) &&
          refLuma < Math.min(212, globalMetalLuma + 42);

        if (isGoldHaloRim || isSilverHaloRim) {
          const severity = Math.max(
            0,
            Math.min(1, (lumaExcess - 10) / 58 + (isEdge1 ? 0.28 : 0.08))
          );
          const blend = Math.min(0.94, (isEdge1 ? 0.62 : 0.45) + severity * 0.34);
          data[i] = Math.round(r * (1 - blend) + refR * blend);
          data[i + 1] = Math.round(g * (1 - blend) + refG * blend);
          data[i + 2] = Math.round(b * (1 - blend) + refB * blend);

          // If the outermost 1px rim is pure studio white hanging outside the link, softly feather its alpha
          if (isEdge1 && luma > 226 && chroma < 15 && refLuma < 202) {
            data[i + 3] = Math.round(a * (isWarmGoldChain ? 0.56 : 0.68));
          }
        }
      }
    }
  }

  // Pass 2: Wipe residual < 18 alpha dust specks so no faint hazy veil remains on dark clothing
  for (let p = 0; p < total; p++) {
    const ai = p * 4 + 3;
    if (data[ai] < 18) data[ai] = 0;
  }
}

async function decontaminateChainSpriteBlob(blob: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;
    ctx.drawImage(bmp, 0, 0);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    decontaminateChainSpriteHaloInPlace(imgData.data, canvas.width, canvas.height);
    ctx.putImageData(imgData, 0, 0);
    return await new Promise<Blob>((resolve) =>
      canvas.toBlob((out) => resolve(out || blob), 'image/png')
    );
  } finally {
    bmp.close();
  }
}

export async function autoNormalizeChainSprite(
  inputBlob: Blob
): Promise<NormalizedChainSprite> {
  const cleaned = await cleanupTinySpriteFragments(inputBlob, {
    minRelativeArea: 0.045,
    minAbsolutePixels: 56,
    removeDistantOutliers: true,
    erodeIsolatedDust: true,
  });
  const trimmed = await trimTransparentPng(cleaned.blob);
  const decontaminated = await decontaminateChainSpriteBlob(trimmed);
  const bmp = await createImageBitmap(decontaminated);
  const width = bmp.width;
  const height = bmp.height;
  bmp.close();

  return {
    blob: decontaminated,
    width,
    height,
    anchorX: 0.5,
    anchorY: 0.04,
    removedFragments: cleaned.removedFragments,
    isLikelyCoiled: cleaned.isLikelyCoiled,
  };
}

/**
 * Rotates a transparent PNG blob by `angleDeg` clockwise and trims transparent edges.
 */
async function rotateAndTrimToCanvas(
  blob: Blob,
  angleDeg: number
): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  try {
    const w = bitmap.width;
    const h = bitmap.height;
    const rad = (angleDeg * Math.PI) / 180;
    const diag = Math.ceil(Math.hypot(w, h)) + 6;
    const rot = document.createElement('canvas');
    rot.width = diag;
    rot.height = diag;
    const rctx = rot.getContext('2d');
    if (!rctx) {
      const fallback = document.createElement('canvas');
      fallback.width = w;
      fallback.height = h;
      fallback.getContext('2d')?.drawImage(bitmap, 0, 0);
      return fallback;
    }
    rctx.imageSmoothingEnabled = true;
    rctx.imageSmoothingQuality = 'high';

    rctx.translate(diag / 2, diag / 2);
    rctx.rotate(rad);
    rctx.drawImage(bitmap, -w / 2, -h / 2);

    const rotBlob = await new Promise<Blob>((resolve) =>
      rot.toBlob((b) => resolve(b || blob), 'image/png')
    );
    const trimmedBlob = await trimTransparentPng(rotBlob);
    const trimmedBmp = await createImageBitmap(trimmedBlob);
    try {
      const out = document.createElement('canvas');
      out.width = trimmedBmp.width;
      out.height = trimmedBmp.height;
      out.getContext('2d')?.drawImage(trimmedBmp, 0, 0);
      return out;
    } finally {
      trimmedBmp.close();
    }
  } finally {
    bitmap.close();
  }
}

/**
 * Unwraps the richest decorative front arc (~150 deg) of a closed circular/oval
 * bracelet photo into a crisp horizontal strip using bilinear polar sampling.
 * Eliminates the hollow center hole, clasp gap, and vertical horseshoe legs.
 */
function unwrapClosedCircleBraceletToStrip(
  srcCanvas: HTMLCanvasElement
): HTMLCanvasElement | null {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d');
  if (!ctx || w < 32 || h < 32) return null;

  const srcImg = ctx.getImageData(0, 0, w, h);
  const unwrapped = unwrapClosedLoopBraceletRgba(srcImg.data, w, h, 156);
  if (!unwrapped) return null;

  const strip = document.createElement('canvas');
  strip.width = unwrapped.width;
  strip.height = unwrapped.height;
  const sctx = strip.getContext('2d');
  if (!sctx) return null;
  const outImg = sctx.createImageData(unwrapped.width, unwrapped.height);
  outImg.data.set(unwrapped.data);
  sctx.putImageData(outImg, 0, 0);
  return strip;
}

/**
 * Normalizes ANY bracelet sprite (diagonal, straight flat strip, or closed circular/oval loop)
 * into a strictly horizontal (0 deg), front-facing, gently 3D-curved wrist arc PNG
 * while preserving the exact stones, links, and gold color of the original photo.
 */
export async function transformBraceletSpriteToWristArc(
  trimmedPng: Blob,
  options: { shape: BraceletShape; baseAngleDeg: number }
): Promise<Blob> {
  const { shape, baseAngleDeg } = options;

  // 1. Level to strictly horizontal (0 deg)
  let leveledCanvas: HTMLCanvasElement;
  if (Math.abs(baseAngleDeg) >= 1) {
    leveledCanvas = await rotateAndTrimToCanvas(trimmedPng, -baseAngleDeg);
  } else if (shape === 'straight') {
    leveledCanvas = await straightenHorizontally(trimmedPng);
  } else {
    leveledCanvas = await rotateAndTrimToCanvas(trimmedPng, 0);
  }

  // 2. If closed_circle / oval loop, polar-unwrap the decorative front 148° arc into a
  //    clean horizontal band (eliminating hollow center hole & vertical horseshoe legs).
  if (shape === 'closed_circle' && leveledCanvas.height > leveledCanvas.width * 0.44) {
    const unwrapped = unwrapClosedCircleBraceletToStrip(leveledCanvas);
    if (unwrapped) {
      const stripBlob = await new Promise<Blob>((resolve) =>
        unwrapped.toBlob((b) => resolve(b || trimmedPng), 'image/png')
      );
      const trimmedStrip = await trimTransparentPng(stripBlob);
      const stripBmp = await createImageBitmap(trimmedStrip);
      try {
        const clean = document.createElement('canvas');
        clean.width = stripBmp.width;
        clean.height = stripBmp.height;
        clean.getContext('2d')?.drawImage(stripBmp, 0, 0);
        leveledCanvas = clean;
      } finally {
        stripBmp.close();
      }
    }
  }

  // 3. Apply cylindrical 3D wrist-curve warp + subtle edge perspective foreshortening
  const srcW = leveledCanvas.width;
  const srcH = leveledCanvas.height;
  if (srcW < 8 || srcH < 8) return trimmedPng;

  // `arc_curved` sprites already contain a shallow arc, but still need a small
  // cylindrical projection so their outer links turn away from the viewer instead
  // of reading as a flat sticker. Keep it gentler than a straight-band warp.
  const arcFactor =
    shape === 'straight' ? 0.14 : shape === 'closed_circle' ? 0.135 : 0.075;
  const arcDepth = Math.max(6, Math.round(srcW * arcFactor));
  const outW = srcW;
  const outH = srcH + arcDepth * 2;

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  if (!octx) return trimmedPng;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';

  // Cylindrical wrap angle across visible dorsal wrist (±74 deg so outer edges curve down around wrist sides)
  const maxTheta = (74 * Math.PI) / 180;
  const sinMax = Math.sin(maxTheta);
  const oneMinusCosMax = 1 - Math.cos(maxTheta);
  const sliceW = 2;

  for (let dstX = 0; dstX < outW; dstX += sliceW) {
    const w = Math.min(sliceW, outW - dstX);
    const t = (dstX + w * 0.5) / Math.max(1, outW); // 0..1
    const norm = (t - 0.5) * 2; // -1..1

    // Map destination column onto cylinder surface so outer edges compress in 3D as they wrap around wrist
    const clampedSin = Math.max(-0.999, Math.min(0.999, norm * sinMax));
    const theta = Math.asin(clampedSin);
    const srcT = 0.5 + (theta / maxTheta) * 0.5;
    const srcX = Math.max(0, Math.min(srcW - 1, srcT * (srcW - 1)));
    const srcSliceW = Math.max(1, Math.min(srcW - srcX, sliceW * (1 + 0.55 * norm * norm)));

    // Level across top of wrist, curving decisively downward around the left & right wrist contours
    const rawCurve = (1 - Math.cos(theta)) / Math.max(0.001, oneMinusCosMax);
    const curveRatio = Math.pow(rawCurve, 1.18);
    const yOffset = Math.round(arcDepth * curveRatio + arcDepth * 0.16);

    // Subtle vertical perspective foreshortening as links wrap behind wrist edges (~10%)
    const scaleY = 1 - 0.1 * norm * norm;
    const dstH = Math.max(2, Math.round(srcH * scaleY));
    const yCenterShift = Math.round((srcH - dstH) * 0.5);

    octx.drawImage(
      leveledCanvas,
      srcX,
      0,
      srcSliceW,
      srcH,
      dstX,
      yOffset + yCenterShift,
      w,
      dstH
    );
  }

  const rawOut = await new Promise<Blob>((resolve) =>
    out.toBlob((b) => resolve(b || trimmedPng), 'image/png')
  );
  return await trimTransparentPng(rawOut);
}

export interface NormalizedBraceletSprite {
  blob: Blob;
  blobUrl: string;
  width: number;
  height: number;
  detectedShape: BraceletShape;
  appliedAngleDeg: number;
}

interface BraceletGeometryAnalysis {
  width: number;
  height: number;
  pcaDeg: number;
  elongation: number;
  isClosedLoop: boolean;
  bottomHeavier: boolean;
}

function analyzeCanvasBraceletGeometry(
  canvas: HTMLCanvasElement
): BraceletGeometryAnalysis {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx || w < 8 || h < 8) {
    return {
      width: w,
      height: h,
      pcaDeg: 0,
      elongation: 3,
      isClosedLoop: false,
      bottomHeavier: false,
    };
  }

  const { data } = ctx.getImageData(0, 0, w, h);
  const step = Math.max(1, Math.floor(Math.max(w, h) / 160));

  let count = 0;
  let meanX = 0;
  let meanY = 0;
  let topCount = 0;
  let bottomCount = 0;

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      if (data[(y * w + x) * 4 + 3] > 28) {
        meanX += x;
        meanY += y;
        count++;
        if (y < h * 0.46) topCount++;
        else if (y > h * 0.54) bottomCount++;
      }
    }
  }

  if (count < 16) {
    return {
      width: w,
      height: h,
      pcaDeg: 0,
      elongation: 3,
      isClosedLoop: false,
      bottomHeavier: false,
    };
  }

  meanX /= count;
  meanY /= count;

  let covXX = 0;
  let covYY = 0;
  let covXY = 0;

  const minDim = Math.min(w, h);
  const innerR = minDim * 0.25;
  const ringMinR = minDim * 0.32;
  const ringMaxR = minDim * 0.52;
  let innerTotal = 0;
  let innerOpaque = 0;
  let ringTotal = 0;
  let ringOpaque = 0;

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const opaque = data[(y * w + x) * 4 + 3] > 28;
      const dx = x - meanX;
      const dy = y - meanY;
      const dist = Math.hypot(dx, dy);

      if (dist <= innerR) {
        innerTotal++;
        if (opaque) innerOpaque++;
      } else if (dist >= ringMinR && dist <= ringMaxR) {
        ringTotal++;
        if (opaque) ringOpaque++;
      }

      if (opaque) {
        covXX += dx * dx;
        covYY += dy * dy;
        covXY += dx * dy;
      }
    }
  }

  covXX /= count;
  covYY /= count;
  covXY /= count;

  const pcaRad = 0.5 * Math.atan2(2 * covXY, covXX - covYY);
  const pcaDeg = (pcaRad * 180) / Math.PI;

  const trace = covXX + covYY;
  const diff = Math.hypot(covXX - covYY, 2 * covXY);
  const lambda1 = Math.max(1e-4, (trace + diff) / 2);
  const lambda2 = Math.max(1e-4, (trace - diff) / 2);
  const elongation = Math.sqrt(lambda1 / lambda2);

  const aspect = h / Math.max(1, w);
  const innerFillRatio = innerTotal > 0 ? innerOpaque / innerTotal : 1;
  const ringFillRatio = ringTotal > 0 ? ringOpaque / ringTotal : 0;

  const isClosedLoop =
    elongation < 1.85 &&
    aspect > 0.52 &&
    aspect < 1.9 &&
    innerFillRatio < 0.3 &&
    ringFillRatio > 0.1;

  return {
    width: w,
    height: h,
    pcaDeg,
    elongation,
    isClosedLoop,
    bottomHeavier: bottomCount > topCount * 1.18,
  };
}

function measureHorizontalArchRatio(canvas: HTMLCanvasElement): number {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d');
  if (!ctx || w < 12 || h < 6) return 0;

  const { data } = ctx.getImageData(0, 0, w, h);
  const step = Math.max(1, Math.floor(Math.max(w, h) / 140));
  let endY = 0;
  let endCount = 0;
  let midY = 0;
  let midCount = 0;

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      if (data[(y * w + x) * 4 + 3] > 28) {
        const rx = x / w;
        if (rx <= 0.18 || rx >= 0.82) {
          endY += y;
          endCount++;
        } else if (rx >= 0.36 && rx <= 0.64) {
          midY += y;
          midCount++;
        }
      }
    }
  }

  if (endCount < 4 || midCount < 4) return 0;
  // Positive means ends sit lower than center (natural upward wrist arch ∩)
  return (endY / endCount - midY / midCount) / w;
}

/**
 * Automatically inspects ANY transparent bracelet PNG (diagonal on wrist, vertical,
 * straight strip, or closed circular/oval loop), levels it strictly to 0° horizontal,
 * extracts the decorative front arc if closed-loop, and ensures a natural 3D wrist curve.
 */
export async function autoNormalizeBraceletSprite(
  inputBlob: Blob,
  savedBaseAngleDeg = 0
): Promise<{
  blob: Blob;
  width: number;
  height: number;
  detectedShape: BraceletShape;
  appliedAngleDeg: number;
}> {
  const trimmed = await trimTransparentPng(inputBlob);
  const bmp = await createImageBitmap(trimmed);
  let baseCanvas: HTMLCanvasElement;
  try {
    baseCanvas = document.createElement('canvas');
    baseCanvas.width = bmp.width;
    baseCanvas.height = bmp.height;
    baseCanvas.getContext('2d')?.drawImage(bmp, 0, 0);
  } finally {
    bmp.close();
  }

  const analysis = analyzeCanvasBraceletGeometry(baseCanvas);

  // Case 1: Closed circular / oval loop (e.g., shot top-down on a cushion)
  if (analysis.isClosedLoop) {
    // If decorative front sits at the bottom of the oval, rotate 180° before slicing upper arc
    const angleToUse =
      Math.abs(savedBaseAngleDeg) >= 2
        ? savedBaseAngleDeg
        : analysis.bottomHeavier
          ? 180
          : 0;
    const arcBlob = await transformBraceletSpriteToWristArc(trimmed, {
      shape: 'closed_circle',
      baseAngleDeg: angleToUse,
    });
    const outBmp = await createImageBitmap(arcBlob);
    const width = outBmp.width;
    const height = outBmp.height;
    outBmp.close();
    return {
      blob: arcBlob,
      width,
      height,
      detectedShape: 'closed_circle',
      appliedAngleDeg: Math.round(angleToUse),
    };
  }

  // Case 2: Elongated bracelet band/arc (diagonal, vertical, or straight strip)
  const effectiveAngleDeg =
    Math.abs(savedBaseAngleDeg) >= 2
      ? savedBaseAngleDeg
      : analysis.elongation >= 1.55 && Math.abs(analysis.pcaDeg) >= 2.5
        ? analysis.pcaDeg
        : 0;

  let leveled =
    Math.abs(effectiveAngleDeg) >= 1
      ? await rotateAndTrimToCanvas(trimmed, -effectiveAngleDeg)
      : baseCanvas;

  // Check arch direction on the leveled horizontal band
  let archRatio = measureHorizontalArchRatio(leveled);

  // If strongly upside-down concave (∪), flip 180° so it arches naturally over the wrist (∩)
  if (Math.abs(savedBaseAngleDeg) < 2 && archRatio < -0.055) {
    const flippedBlob = await new Promise<Blob>((resolve) =>
      leveled.toBlob((b) => resolve(b || trimmed), 'image/png')
    );
    leveled = await rotateAndTrimToCanvas(flippedBlob, 180);
    archRatio = measureHorizontalArchRatio(leveled);
  }

  const leveledBlob = await new Promise<Blob>((resolve) =>
    leveled.toBlob((b) => resolve(b || trimmed), 'image/png')
  );

  // If it's a flat straight strip (little intrinsic curvature), apply gentle 3D wrist-arc warp
  const isStraight = Math.abs(archRatio) < 0.022;
  const finalBlob = await transformBraceletSpriteToWristArc(leveledBlob, {
    shape: isStraight ? 'straight' : 'arc_curved',
    baseAngleDeg: 0,
  });

  const outBmp = await createImageBitmap(finalBlob);
  const width = outBmp.width;
  const height = outBmp.height;
  outBmp.close();

  return {
    blob: finalBlob,
    width,
    height,
    detectedShape: isStraight ? 'straight' : 'arc_curved',
    appliedAngleDeg: Math.round(effectiveAngleDeg),
  };
}

/**
 * Non-destructive bracelet upload preparation (Product Fidelity Fix 2.0):
 * Produces a clean, transparent, distortion-free product asset from the original photo cutout.
 * Allowed operations ONLY:
 *  - Transparent edge trimming & alpha fringe cleanup
 *  - Optional small rigid rotation correction (for diagonally worn straight bands only)
 *  - Optional uniform resizing preserving exact 1:1 gemstone & link proportions
 * NEVER bakes cylindrical wrist curvature, NEVER applies non-uniform horizontal stretching.
 */
export async function prepareCleanBraceletUploadSprite(
  inputBlob: Blob,
  options?: { maxDim?: number; savedBaseAngleDeg?: number }
): Promise<{
  blob: Blob;
  width: number;
  height: number;
  detectedShape: BraceletShape;
  appliedAngleDeg: number;
}> {
  const maxDim = Math.max(256, Math.min(2048, options?.maxDim ?? 1280));
  const savedBaseAngleDeg = options?.savedBaseAngleDeg ?? 0;

  const trimmed = await trimTransparentPng(inputBlob, true);
  const bmp = await createImageBitmap(trimmed);
  let baseCanvas: HTMLCanvasElement;
  try {
    baseCanvas = document.createElement('canvas');
    baseCanvas.width = bmp.width;
    baseCanvas.height = bmp.height;
    baseCanvas.getContext('2d')?.drawImage(bmp, 0, 0);
  } finally {
    bmp.close();
  }

  const analysis = analyzeCanvasBraceletGeometry(baseCanvas);
  let workCanvas: HTMLCanvasElement = baseCanvas;
  let detectedShape: BraceletShape = 'straight';
  let appliedAngleDeg = 0;

  if (analysis.isClosedLoop) {
    detectedShape = 'closed_circle';
    if (Math.abs(savedBaseAngleDeg) >= 2) {
      workCanvas = await rotateAndTrimToCanvas(trimmed, -savedBaseAngleDeg);
      appliedAngleDeg = Math.round(savedBaseAngleDeg);
    }
  } else {
    const effectiveAngleDeg =
      Math.abs(savedBaseAngleDeg) >= 2
        ? savedBaseAngleDeg
        : analysis.elongation >= 1.55 && Math.abs(analysis.pcaDeg) >= 2.5
          ? analysis.pcaDeg
          : 0;

    if (Math.abs(effectiveAngleDeg) >= 1) {
      workCanvas = await rotateAndTrimToCanvas(trimmed, -effectiveAngleDeg);
      appliedAngleDeg = Math.round(effectiveAngleDeg);
    }

    const archRatio = measureHorizontalArchRatio(workCanvas);
    if (Math.abs(savedBaseAngleDeg) < 2 && archRatio < -0.055) {
      const flippedBlob = await new Promise<Blob>((resolve) =>
        workCanvas.toBlob((b) => resolve(b || trimmed), 'image/png')
      );
      workCanvas = await rotateAndTrimToCanvas(flippedBlob, 180);
      appliedAngleDeg = (appliedAngleDeg + 180) % 360;
    }

    const finalArch = measureHorizontalArchRatio(workCanvas);
    detectedShape = Math.abs(finalArch) < 0.025 ? 'straight' : 'arc_curved';
  }

  // Optional uniform downscale preserving exact 1:1 aspect ratio
  let outW = workCanvas.width;
  let outH = workCanvas.height;
  let finalCanvas = workCanvas;
  if (Math.max(outW, outH) > maxDim) {
    const scale = maxDim / Math.max(outW, outH);
    outW = Math.max(1, Math.round(outW * scale));
    outH = Math.max(1, Math.round(outH * scale));
    const resized = document.createElement('canvas');
    resized.width = outW;
    resized.height = outH;
    const rctx = resized.getContext('2d');
    if (rctx) {
      rctx.imageSmoothingEnabled = true;
      rctx.imageSmoothingQuality = 'high';
      rctx.drawImage(workCanvas, 0, 0, outW, outH);
      finalCanvas = resized;
    }
  }

  const outBlob = await new Promise<Blob>((resolve) =>
    finalCanvas.toBlob((b) => resolve(b || trimmed), 'image/png')
  );

  return {
    blob: outBlob,
    width: finalCanvas.width,
    height: finalCanvas.height,
    detectedShape,
    appliedAngleDeg,
  };
}

const spriteBlobFetchCache = new Map<string, Promise<Blob | null>>();

/**
 * Shared in-memory Blob cache for AR sprite URLs (CORS fetch + `/api/sprite-proxy` fallback).
 * Prevents redundant network downloads when changing chain lengths, ring relief maps, or preloading.
 */
export function fetchSpriteBlobCached(url: string): Promise<Blob | null> {
  const trimmed = (url || '').trim();
  if (!trimmed) return Promise.resolve(null);

  const existing = spriteBlobFetchCache.get(trimmed);
  if (existing) return existing;

  const job = (async (): Promise<Blob | null> => {
    try {
      const resp = await fetch(trimmed, { mode: 'cors' });
      if (resp.ok) {
        return await resp.blob();
      }
    } catch {
      // Fall through to local proxy on CORS failure
    }
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const proxyResp = await fetch(
          `/api/sprite-proxy?url=${encodeURIComponent(trimmed)}`
        );
        if (proxyResp.ok) {
          return await proxyResp.blob();
        }
      } catch {
        // Proxy unavailable in pure static mode
      }
    }
    return null;
  })().then((blob) => {
    if (!blob) {
      spriteBlobFetchCache.delete(trimmed);
    }
    return blob;
  });

  spriteBlobFetchCache.set(trimmed, job);
  return job;
}

const braceletNormCache = new Map<
  string,
  Promise<NormalizedBraceletSprite | null>
>();

/**
 * Fetches and prepares a 2D-fallback bracelet sprite URL once per (url, baseAngleDeg).
 * Applies AT MOST ONE controlled geometric operation and NEVER double-warps an already-curved
 * or straight bracelet asset, preserving exact original gemstone & link proportions.
 */
export function normalizeBraceletSpriteFromUrl(
  url: string,
  savedBaseAngleDeg = 0
): Promise<NormalizedBraceletSprite | null> {
  const key = `${url}|${Math.round(savedBaseAngleDeg)}`;
  const cached = braceletNormCache.get(key);
  if (cached) return cached;

  const job = (async (): Promise<NormalizedBraceletSprite | null> => {
    try {
      const rawBlob = await fetchSpriteBlobCached(url);
      if (!rawBlob) return null;

      // Prepare cleanly without destructive horseshoe baking or horizontal stretching
      const clean = await prepareCleanBraceletUploadSprite(rawBlob, {
        savedBaseAngleDeg,
        maxDim: 1024,
      });

      // For closed circular loops ONLY, perform one controlled 156° elliptical arc unwrap
      // so the 2D fallback displays the gemstone front band instead of a full circle.
      if (clean.detectedShape === 'closed_circle') {
        const bmp = await createImageBitmap(clean.blob);
        let loopCanvas: HTMLCanvasElement;
        try {
          loopCanvas = document.createElement('canvas');
          loopCanvas.width = bmp.width;
          loopCanvas.height = bmp.height;
          loopCanvas.getContext('2d')?.drawImage(bmp, 0, 0);
        } finally {
          bmp.close();
        }
        const unwrapped = unwrapClosedCircleBraceletToStrip(loopCanvas);
        if (unwrapped) {
          const unwrappedBlob = await new Promise<Blob>((resolve) =>
            unwrapped.toBlob((b) => resolve(b || clean.blob), 'image/png')
          );
          const blobUrl = URL.createObjectURL(unwrappedBlob);
          return {
            blob: unwrappedBlob,
            blobUrl,
            width: unwrapped.width,
            height: unwrapped.height,
            detectedShape: 'closed_circle',
            appliedAngleDeg: clean.appliedAngleDeg,
          };
        }
      }

      const blobUrl = URL.createObjectURL(clean.blob);
      return {
        ...clean,
        blobUrl,
      };
    } catch {
      return null;
    }
  })().then((res) => {
    if (!res) {
      braceletNormCache.delete(key);
    }
    return res;
  });

  braceletNormCache.set(key, job);
  return job;
}

export interface Bracelet3DAssets {
  /** Horizontally leveled & distortion-free unwrapped PBR relief maps (albedo, height, normal, roughness, metalness) */
  maps: RingReliefMaps;
  /** Matched rear-wrist continuation band sampled strictly from the outer side links of the same bracelet */
  rearBandCanvas: HTMLCanvasElement;
  /** Detected source silhouette shape */
  detectedShape: BraceletShape;
  /** True perpendicular band aspect ratio (bandHeight / arcLength) after distortion-free unwrapping */
  bandAspect: number;
  /** Effective vertical band thickness ratio (median opaque height / total band height, 0.35..1.0) */
  coreBandThicknessRatio: number;
  /** Applied horizontal leveling rotation in degrees */
  appliedAngleDeg: number;
  /** Authoritative product identity metadata separated from AR geometry transforms */
  productAsset: BraceletProductAsset;
  /** Pre-render product fidelity validation report comparing prepared texture against source sprite */
  fidelity: BraceletFidelityReport;
  /** Objective optical-quality diagnostic report measuring sharpness, local contrast, and softness origins */
  opticalDiagnostics?: BraceletOpticalQualityReport;
}

/**
 * Smoothly removes ONLY the macroscopic vertical arch bend (drooping left/right ends)
 * from a pre-curved bracelet sprite so Three.js can project it accurately around a 3D
 * elliptical wrist cylinder without hanging/drooping outer sections.
 *
 * Uses a low-order symmetric quadratic curve fit (`y(u) = c0 + c2 * u^2`) with bilinear
 * sampling so individual gemstones, charms, metal links, and proportions remain 100% intact.
 */
function unarchBraceletBandCanvas(
  srcCanvas: HTMLCanvasElement
): { canvas: HTMLCanvasElement; appliedArchPx: number; coreThicknessRatio: number } {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d');
  if (!ctx || w < 24 || h < 12) {
    return { canvas: srcCanvas, appliedArchPx: 0, coreThicknessRatio: 0.72 };
  }

  const srcImg = ctx.getImageData(0, 0, w, h);
  const data = srcImg.data;

  // Measure column-band vertical midpoints & thicknesses across 16 evenly spaced horizontal slices
  const BINS = 16;
  const binU: number[] = [];
  const binMidY: number[] = [];
  const binThick: number[] = [];

  for (let b = 0; b < BINS; b++) {
    const x0 = Math.floor((b / BINS) * w);
    const x1 = Math.max(x0 + 1, Math.floor(((b + 1) / BINS) * w));
    const ys: number[] = [];
    for (let x = x0; x < x1; x += Math.max(1, Math.floor((x1 - x0) / 8))) {
      for (let y = 0; y < h; y++) {
        if (data[(y * w + x) * 4 + 3] > 42) {
          ys.push(y);
        }
      }
    }
    if (ys.length < 8) continue;
    ys.sort((a, bVal) => a - bVal);
    const p15 = ys[Math.floor(ys.length * 0.15)];
    const p50 = ys[Math.floor(ys.length * 0.5)];
    const p85 = ys[Math.floor(ys.length * 0.85)];
    const u = ((b + 0.5) / BINS - 0.5) * 2; // -1..+1
    binU.push(u);
    binMidY.push(p50);
    binThick.push(Math.max(4, p85 - p15));
  }

  binThick.sort((a, b) => a - b);
  const medianThick =
    binThick.length > 0 ? binThick[Math.floor(binThick.length * 0.5)] : h * 0.65;
  const coreThicknessRatio = Math.max(0.32, Math.min(1, medianThick / Math.max(1, h)));

  if (binU.length < 6) {
    return { canvas: srcCanvas, appliedArchPx: 0, coreThicknessRatio };
  }

  // Ordinary least squares fit for y(u) = c0 + c2 * u^2 (even parabola = pure wrist arch)
  let sum1 = 0;
  let sumX = 0;
  let sumXX = 0;
  let sumY = 0;
  let sumXY = 0;
  for (let i = 0; i < binU.length; i++) {
    const x = binU[i] * binU[i]; // u^2 in [0..1]
    const y = binMidY[i];
    sum1 += 1;
    sumX += x;
    sumXX += x * x;
    sumY += y;
    sumXY += x * y;
  }
  const denom = sum1 * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-5) {
    return { canvas: srcCanvas, appliedArchPx: 0, coreThicknessRatio };
  }
  const rawC2 = (sum1 * sumXY - sumX * sumY) / denom;

  // Skip negligible curvature (< 1.6% of width) so straight bracelets stay pixel-identical
  const maxSafeArch = Math.min(h * 0.58, w * 0.19);
  if (Math.abs(rawC2) < w * 0.016) {
    return { canvas: srcCanvas, appliedArchPx: 0, coreThicknessRatio };
  }

  // Gently dampen extreme curves (90% removal) to avoid any clipping on tall central charms
  const c2 = Math.max(-maxSafeArch, Math.min(maxSafeArch, rawC2 * 0.92));

  // Compute exact vertical bounds after shifting each column by -c2 * u^2
  const shiftAt = (x: number) => {
    const u = (x / Math.max(1, w - 1) - 0.5) * 2;
    return c2 * u * u;
  };
  const minShift = Math.min(0, c2);
  const maxShift = Math.max(0, c2);
  const padY = 4;
  const outH = Math.max(16, Math.ceil(h + (maxShift - minShift) + padY * 2));
  const baseOffsetY = padY - minShift;

  const out = document.createElement('canvas');
  out.width = w;
  out.height = outH;
  const octx = out.getContext('2d');
  if (!octx) {
    return { canvas: srcCanvas, appliedArchPx: 0, coreThicknessRatio };
  }
  const outImg = octx.createImageData(w, outH);
  const od = outImg.data;

  // Per-column subpixel linear vertical resampling (preserves crisp gemstones & premultiplied colors)
  let top = outH;
  let bottom = 0;
  for (let x = 0; x < w; x++) {
    const colShift = shiftAt(x);
    for (let dy = 0; dy < outH; dy++) {
      const sy = dy - baseOffsetY + colShift;
      const y0 = Math.floor(sy);
      if (y0 < 0 || y0 >= h - 1) continue;
      const ty = sy - y0;
      const i0 = (y0 * w + x) * 4;
      const i1 = ((y0 + 1) * w + x) * 4;
      const a0 = data[i0 + 3];
      const a1 = data[i1 + 3];
      const a = a0 * (1 - ty) + a1 * ty;
      if (a < 2) continue;

      const rPrem = data[i0] * a0 * (1 - ty) + data[i1] * a1 * ty;
      const gPrem = data[i0 + 1] * a0 * (1 - ty) + data[i1 + 1] * a1 * ty;
      const bPrem = data[i0 + 2] * a0 * (1 - ty) + data[i1 + 2] * a1 * ty;

      const oi = (dy * w + x) * 4;
      od[oi] = Math.min(255, Math.round(rPrem / a));
      od[oi + 1] = Math.min(255, Math.round(gPrem / a));
      od[oi + 2] = Math.min(255, Math.round(bPrem / a));
      od[oi + 3] = Math.min(255, Math.round(a));
      if (a > 12) {
        if (dy < top) top = dy;
        if (dy > bottom) bottom = dy;
      }
    }
  }
  octx.putImageData(outImg, 0, 0);

  if (bottom <= top) {
    return { canvas: srcCanvas, appliedArchPx: 0, coreThicknessRatio };
  }

  const cropTop = Math.max(0, top - 2);
  const cropBottom = Math.min(outH - 1, bottom + 2);
  const croppedH = cropBottom - cropTop + 1;
  const trimmed = document.createElement('canvas');
  trimmed.width = w;
  trimmed.height = croppedH;
  const tctx = trimmed.getContext('2d');
  if (!tctx) {
    return { canvas: srcCanvas, appliedArchPx: 0, coreThicknessRatio };
  }
  tctx.drawImage(out, 0, cropTop, w, croppedH, 0, 0, w, croppedH);

  const newCoreRatio = Math.max(0.4, Math.min(1, medianThick / Math.max(1, croppedH)));
  return { canvas: trimmed, appliedArchPx: c2, coreThicknessRatio: newCoreRatio };
}

/**
 * Builds a matched rear-wrist band texture strictly from the outer left & right link
 * ends of the same bracelet sprite (no synthetic colors or altered design) so the rear
 * wrist-wrap section seamlessly continues the exact links & metal finish behind the wrist.
 */
function buildRearBraceletBandCanvas(
  albedoCanvas: HTMLCanvasElement
): HTMLCanvasElement {
  const w = albedoCanvas.width;
  const h = albedoCanvas.height;
  const rear = document.createElement('canvas');
  rear.width = Math.max(64, Math.round(w * 0.64));
  rear.height = h;
  const rctx = rear.getContext('2d');
  if (!rctx || w < 16 || h < 8) return rear;

  rctx.imageSmoothingEnabled = true;
  rctx.imageSmoothingQuality = 'high';

  // Sample clean inward-inset outer link segments (avoiding outermost 3% tip taper)
  // and mirror each half away from the ±horizon seam so links flow continuously behind the wrist.
  const inset = Math.round(w * 0.03);
  const endSpan = Math.max(12, Math.round(w * 0.28));
  const rightSrcX = Math.max(0, w - inset - endSpan);
  const leftSrcX = Math.min(Math.max(0, w - endSpan), inset);
  const halfW = Math.ceil(rear.width * 0.5);

  rctx.save();
  // First half (u = 0..0.5, continuing past +horizon): mirror right outer links so u=0 matches front u=1
  rctx.translate(halfW, 0);
  rctx.scale(-1, 1);
  rctx.drawImage(albedoCanvas, rightSrcX, 0, endSpan, h, 0, 0, halfW, h);
  rctx.restore();

  rctx.save();
  // Second half (u = 0.5..1.0, approaching -horizon): mirror left outer links so u=1 matches front u=0
  rctx.translate(rear.width, 0);
  rctx.scale(-1, 1);
  rctx.drawImage(
    albedoCanvas,
    leftSrcX,
    0,
    endSpan,
    h,
    0,
    0,
    rear.width - halfW,
    h
  );
  rctx.restore();

  // Bleed RGB outward into alpha=0 pixels so WebGL bilinear/mipmap sampling stays halo-free on rear shell
  const rImg = rctx.getImageData(0, 0, rear.width, rear.height);
  bleedTransparentRgbEdgesInPlace(rImg.data, rear.width, rear.height, 2);
  rctx.putImageData(rImg, 0, 0);

  return rear;
}

const bracelet3DAssetsCache = new Map<string, Promise<Bracelet3DAssets | null>>();
// Discard transient editor images when the preview closes. Published URLs remain cached.
export function releaseDraftBracelet(url: string) {
  if (!url.startsWith('data:image/')) return;
  spriteBlobFetchCache.delete(url);
  for (const key of bracelet3DAssetsCache.keys()) {
    if (key.startsWith(url + '|')) bracelet3DAssetsCache.delete(key);
  }
  for (const [key, pending] of braceletNormCache) {
    if (!key.startsWith(url + '|')) continue;
    braceletNormCache.delete(key);
    void pending.then(result => {
      if (result?.blobUrl) URL.revokeObjectURL(result.blobUrl);
    });
  }
}


/**
 * Prepares a cached, horizontally leveled, de-arched 3D bracelet texture & PBR relief map set
 * (albedo, height/bump, normal, roughness, metalness + matched rear-link band) for Three.js
 * elliptical wrist wrapping & depth-based hand occlusion.
 */
export function prepareBracelet3DAssetsFromUrl(
  url: string,
  savedBaseAngleDeg = 0,
  maxDim = 2048,
  options?: { productId?: string; productSku?: string }
): Promise<Bracelet3DAssets | null> {
  const cleanUrl = (url || '').trim();
  if (!cleanUrl) return Promise.resolve(null);
  const renderProfile = resolveBraceletProductRenderProfile({
    productId: options?.productId,
    productSku: options?.productSku,
    spriteUrl: cleanUrl,
  });
  const key = `${cleanUrl}|${Math.round(savedBaseAngleDeg)}|${maxDim}${
    renderProfile.useCylindricalUnproject ? `|cyl${renderProfile.cylindricalUnwrapHalfDeg ?? 76}` : ''
  }${renderProfile.opticalDetailMode ? '|opt1' : ''}`;
  const cached = bracelet3DAssetsCache.get(key);
  if (cached) return cached;

  const job = (async (): Promise<Bracelet3DAssets | null> => {
    try {
      const rawBlob = await fetchSpriteBlobCached(cleanUrl);
      if (!rawBlob) return null;

      // 1. Inspect raw source suitability BEFORE cropping/unwrapping so unisolated opaque
      //    lifestyle photos are flagged cleanly instead of pasting skin/background onto a wrist.
      const rawBmp = await createImageBitmap(rawBlob);
      let rawW = rawBmp.width;
      let rawH = rawBmp.height;
      let rawCanvas: HTMLCanvasElement;
      try {
        rawCanvas = document.createElement('canvas');
        rawCanvas.width = rawW;
        rawCanvas.height = rawH;
        rawCanvas.getContext('2d')?.drawImage(rawBmp, 0, 0);
      } finally {
        rawBmp.close();
      }
      const rawCtx = rawCanvas.getContext('2d');
      const rawImgData = rawCtx?.getImageData(0, 0, rawW, rawH);
      const suitability = rawImgData
        ? inspectBraceletSourceSuitability(rawImgData.data, rawW, rawH)
        : {
            isIsolatedTransparent: true,
            requiresDedicatedAsset: false,
            transparentRatio: 0.5,
            opaqueCornerCount: 0,
            reason: null,
          };

      // 2. For already-isolated transparent bracelet PNGs, crop directly in-memory without
      //    re-encoding PNG or overwriting bright white CZ rim pixels with white-halo defringing.
      let baseCanvas: HTMLCanvasElement;
      let trimmed: Blob = rawBlob;
      if (suitability.requiresDedicatedAsset || !rawImgData) {
        baseCanvas = rawCanvas;
      } else {
        const d = rawImgData.data;
        let minX = rawW;
        let maxX = 0;
        let minY = rawH;
        let maxY = 0;
        for (let y = 0; y < rawH; y++) {
          const row = y * rawW;
          for (let x = 0; x < rawW; x++) {
            if (d[(row + x) * 4 + 3] > 10) {
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }
        if (maxX >= minX && maxY >= minY) {
          const pad = 2;
          const cL = Math.max(0, minX - pad);
          const cT = Math.max(0, minY - pad);
          const cR = Math.min(rawW - 1, maxX + pad);
          const cB = Math.min(rawH - 1, maxY + pad);
          const cW = cR - cL + 1;
          const cH = cB - cT + 1;
          if (cW === rawW && cH === rawH) {
            baseCanvas = rawCanvas;
          } else {
            const cropped = document.createElement('canvas');
            cropped.width = cW;
            cropped.height = cH;
            const cCtx = cropped.getContext('2d');
            if (cCtx) {
              cCtx.imageSmoothingEnabled = false;
              cCtx.drawImage(rawCanvas, cL, cT, cW, cH, 0, 0, cW, cH);
              baseCanvas = cropped;
            } else {
              baseCanvas = rawCanvas;
            }
          }
        } else {
          baseCanvas = rawCanvas;
        }
      }

      const analysis = analyzeCanvasBraceletGeometry(baseCanvas);
      let referenceCanvas: HTMLCanvasElement = baseCanvas;
      let preparedCanvas: HTMLCanvasElement = baseCanvas;
      let detectedShape: BraceletShape = 'straight';
      let sourceKind: BraceletSourceKind = suitability.requiresDedicatedAsset
        ? 'lifestyle_unisolated'
        : 'isolated_straight';
      let appliedAngleDeg = 0;
      let expectedThicknessPx: number | null = null;
      let coreThicknessRatio = 0.78;

      if (!suitability.requiresDedicatedAsset && analysis.isClosedLoop) {
        // Closed circular/oval bracelet photo -> unwrap exact 156° gemstone-rich front arc
        // using true elliptical arc-length & outward perpendicular normals (zero clasp, zero stretch).
        const angleToUse = Math.abs(savedBaseAngleDeg) >= 2 ? savedBaseAngleDeg : 0;
        const rotated =
          Math.abs(angleToUse) >= 1
            ? await rotateAndTrimToCanvas(trimmed, -angleToUse)
            : baseCanvas;
        referenceCanvas = rotated;
        const unwrapped = unwrapClosedCircleBraceletToStrip(rotated);
        if (unwrapped) {
          preparedCanvas = unwrapped;
        } else {
          preparedCanvas = rotated;
        }
        detectedShape = 'closed_circle';
        sourceKind = 'isolated_closed_loop';
        appliedAngleDeg = Math.round(angleToUse);
        coreThicknessRatio = 0.76;
      } else if (!suitability.requiresDedicatedAsset) {
        const effectiveAngleDeg =
          Math.abs(savedBaseAngleDeg) >= 2
            ? savedBaseAngleDeg
            : analysis.elongation >= 1.55 && Math.abs(analysis.pcaDeg) >= 6.0
              ? analysis.pcaDeg
              : 0;

        let leveled =
          Math.abs(effectiveAngleDeg) >= 1
            ? await rotateAndTrimToCanvas(trimmed, -effectiveAngleDeg)
            : baseCanvas;

        let archRatio = measureHorizontalArchRatio(leveled);
        if (Math.abs(savedBaseAngleDeg) < 2 && archRatio < -0.055) {
          const flippedBlob = await new Promise<Blob>((resolve) =>
            leveled.toBlob((b) => resolve(b || trimmed), 'image/png')
          );
          leveled = await rotateAndTrimToCanvas(flippedBlob, 180);
          archRatio = measureHorizontalArchRatio(leveled);
        }

        referenceCanvas = leveled;
        appliedAngleDeg = Math.round(effectiveAngleDeg);

        // Distortion-free perpendicular medial-spine unwrapping (handles both pre-arched 3D
        // horseshoes and mildly curved wrist cutouts without shearing bars or bloating band height).
        const lCtx = leveled.getContext('2d');
        const lImg = lCtx?.getImageData(0, 0, leveled.width, leveled.height);
        if (lImg) {
          const unwrapped = unwrapPreArchedBraceletRgba(
            lImg.data,
            leveled.width,
            leveled.height,
            renderProfile.useCylindricalUnproject
              ? {
                  cylindricalUnproject: true,
                  cylindricalHalfAngleDeg: renderProfile.cylindricalUnwrapHalfDeg ?? 76,
                  cylindricalSourceSpanDeg: 84,
                }
              : undefined
          );
          const outCanvas = document.createElement('canvas');
          outCanvas.width = unwrapped.buffer.width;
          outCanvas.height = unwrapped.buffer.height;
          const oCtx = outCanvas.getContext('2d');
          if (oCtx) {
            const outImg = oCtx.createImageData(
              unwrapped.buffer.width,
              unwrapped.buffer.height
            );
            outImg.data.set(unwrapped.buffer.data);
            oCtx.putImageData(outImg, 0, 0);
            preparedCanvas = outCanvas;
          } else {
            preparedCanvas = leveled;
          }
          expectedThicknessPx = unwrapped.spine?.p90ThicknessPx ?? null;
          if (
            typeof unwrapped.effectiveCoreThicknessRatio === 'number' &&
            Number.isFinite(unwrapped.effectiveCoreThicknessRatio)
          ) {
            coreThicknessRatio = unwrapped.effectiveCoreThicknessRatio;
          } else if (unwrapped.spine && unwrapped.spine.medianThicknessPx > 4) {
            coreThicknessRatio = Math.max(
              0.42,
              Math.min(1, unwrapped.spine.medianThicknessPx / Math.max(1, preparedCanvas.height))
            );
          }
          detectedShape = unwrapped.spine?.isPreArched
            ? 'arc_curved'
            : Math.abs(archRatio) < 0.022
              ? 'straight'
              : 'arc_curved';
          sourceKind = unwrapped.spine?.isPreArched
            ? 'isolated_pre_arched'
            : 'isolated_straight';
        } else {
          const deArched = unarchBraceletBandCanvas(leveled);
          preparedCanvas = deArched.canvas;
          coreThicknessRatio = deArched.coreThicknessRatio;
          detectedShape = Math.abs(archRatio) < 0.022 ? 'straight' : 'arc_curved';
          sourceKind = detectedShape === 'arc_curved' ? 'isolated_pre_arched' : 'isolated_straight';
        }
      }

      const maps = buildBraceletReliefMapsFromCanvas(preparedCanvas, maxDim, {
        decontaminateWhiteFringe: detectedShape === 'closed_circle',
        opticalDetailMode: renderProfile.opticalDetailMode,
      });
      const rearBandCanvas = buildRearBraceletBandCanvas(maps.albedoCanvas);

      // Validate prepared AR texture strictly against source reference pixels
      const refCtx = referenceCanvas.getContext('2d');
      const refImg = refCtx?.getImageData(0, 0, referenceCanvas.width, referenceCanvas.height);
      const prepCtx = maps.albedoCanvas.getContext('2d');
      const prepImg = prepCtx?.getImageData(0, 0, maps.width, maps.height);

      const fidelity: BraceletFidelityReport =
        refImg && prepImg
          ? validateBraceletFidelity({
              source: {
                data: refImg.data,
                width: referenceCanvas.width,
                height: referenceCanvas.height,
              },
              prepared: {
                data: prepImg.data,
                width: maps.width,
                height: maps.height,
              },
              sourceKind,
              expectedThicknessPx,
              suitability,
            })
          : {
              passed: !suitability.requiresDedicatedAsset,
              score: suitability.requiresDedicatedAsset ? 0 : 0.85,
              sourceKind,
              requiresDedicatedAsset: suitability.requiresDedicatedAsset,
              motifCountSource: 0,
              motifCountPrepared: 0,
              sequenceCorrelation: 1,
              colorDriftPct: 0,
              thicknessPreservationRatio: 1,
              isLegacyPreArchedAsset: false,
              warnings: suitability.reason ? [suitability.reason] : [],
            };

      // Detect colored gemstones presence for product identity record
      let hasColoredGemstones = false;
      if (prepImg) {
        const pData = prepImg.data;
        let coloredPx = 0;
        let opaquePx = 0;
        for (let i = 0; i < pData.length; i += 16) {
          if (pData[i + 3] > 160) {
            opaquePx++;
            if (isColoredGemstoneRgb(pData[i], pData[i + 1], pData[i + 2])) {
              coloredPx++;
            }
          }
        }
        hasColoredGemstones = opaquePx > 0 && coloredPx / opaquePx > 0.03;
      }

      const hexClean = (maps.metalHex || '#d4af37').replace('#', '');
      const parsedHex =
        hexClean.length === 6 ? parseInt(hexClean, 16) : 0xd4af37;
      const metalRgb: [number, number, number] = [
        (parsedHex >> 16) & 255,
        (parsedHex >> 8) & 255,
        parsedHex & 255,
      ];

      const trueBandAspect = maps.height / Math.max(1, maps.width);
      const productAsset: BraceletProductAsset = {
        sourceUrl: cleanUrl,
        sourceKind,
        sourceWidth: rawW,
        sourceHeight: rawH,
        preparedWidth: maps.width,
        preparedHeight: maps.height,
        trueBandAspect,
        transparentRatio: suitability.transparentRatio,
        metalRgb,
        hasColoredGemstones,
      };

      const opticalDiagnostics: BraceletOpticalQualityReport | undefined =
        rawImgData && prepImg
          ? analyzeBraceletOpticalQuality({
              source: {
                data: rawImgData.data,
                width: rawW,
                height: rawH,
              },
              prepared: {
                data: prepImg.data,
                width: maps.width,
                height: maps.height,
              },
              coreBandThicknessRatio: coreThicknessRatio,
            })
          : undefined;

      return {
        maps,
        rearBandCanvas,
        detectedShape,
        bandAspect: trueBandAspect,
        coreBandThicknessRatio: coreThicknessRatio,
        appliedAngleDeg,
        productAsset,
        fidelity,
        opticalDiagnostics,
      };
    } catch {
      return null;
    }
  })().then((res) => {
    if (!res) {
      bracelet3DAssetsCache.delete(key);
    }
    return res;
  });

  bracelet3DAssetsCache.set(key, job);
  return job;
}

export interface NormalizedEarringSide {
  blobUrl: string;
  width: number;
  height: number;
  aspect: number;
  anchorX: number;
  anchorY: number;
}

export interface NormalizedEarringSprite {
  isPair: boolean;
  /** True when source was a single earring so the right ear can gently mirror it */
  mirrorRight: boolean;
  left: NormalizedEarringSide;
  right: NormalizedEarringSide;
}

export type EarringImageSource =
  | Blob
  | HTMLImageElement
  | HTMLCanvasElement
  | ImageBitmap;

export interface ExtractSingleEarringOptions {
  /** Which earring half to keep when a pair is detected (default: 'left') */
  side?: 'left' | 'right';
  /** Force splitting at the thinnest vertical column in 30%..70% even if slightly touching */
  forceSplit?: boolean;
}

export interface ExtractSingleEarringResult {
  blob: Blob;
  isPair: boolean;
  splitX: number | null;
  width: number;
  height: number;
  aspect: number;
  anchorX: number;
  anchorY: number;
}

async function imageSourceToCanvas(
  source: EarringImageSource
): Promise<HTMLCanvasElement | null> {
  if (source instanceof HTMLCanvasElement) {
    if (source.width < 2 || source.height < 2) return null;
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    copy.getContext('2d')?.drawImage(source, 0, 0);
    return copy;
  }

  if (source instanceof Blob) {
    const bitmap = await createImageBitmap(source);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
      return canvas;
    } finally {
      bitmap.close();
    }
  }

  // HTMLImageElement or ImageBitmap
  const w =
    'naturalWidth' in source ? source.naturalWidth || source.width : source.width;
  const h =
    'naturalHeight' in source
      ? source.naturalHeight || source.height
      : source.height;
  if (w < 2 || h < 2) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')?.drawImage(source, 0, 0, w, h);
  return canvas;
}

interface PairGapAnalysis {
  minX: number;
  maxX: number;
  bestSplitX: number;
  isPair: boolean;
}

interface EarringIslandResult {
  isPair: boolean;
  /** Downsampled mask canvas where ONLY the chosen single earring island is kept */
  isolatedCanvas: HTMLCanvasElement | null;
  splitX: number | null;
}

/**
 * Connected-component (island) pair detector:
 * Handles angled, diagonal, staggered, or slightly overlapping-in-X earring pairs
 * where a straight vertical column scan would still hit pixels of both earrings.
 */
function isolateSingleEarringByIslands(
  canvas: HTMLCanvasElement,
  side: 'left' | 'right'
): EarringIslandResult {
  const srcW = canvas.width;
  const srcH = canvas.height;
  if (srcW < 16 || srcH < 12) {
    return { isPair: false, isolatedCanvas: null, splitX: null };
  }

  // Downsample to <= 260px longest side for ~2ms connected-component labeling
  const scale = Math.min(1, 260 / Math.max(srcW, srcH));
  const w = Math.max(12, Math.round(srcW * scale));
  const h = Math.max(12, Math.round(srcH * scale));
  const small = document.createElement('canvas');
  small.width = w;
  small.height = h;
  const sctx = small.getContext('2d');
  if (!sctx) return { isPair: false, isolatedCanvas: null, splitX: null };
  sctx.drawImage(canvas, 0, 0, w, h);
  const sdata = sctx.getImageData(0, 0, w, h).data;

  const ALPHA_MIN = 72;
  const labels = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  const components: Array<{
    id: number;
    area: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    sumX: number;
  }> = [];

  let nextId = 1;
  let totalOpaque = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (labels[idx] !== 0) continue;
      if (sdata[idx * 4 + 3] <= ALPHA_MIN) continue;

      const id = nextId++;
      let qHead = 0;
      let qTail = 0;
      queue[qTail++] = idx;
      labels[idx] = id;

      let area = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let sumX = 0;

      while (qHead < qTail) {
        const cur = queue[qHead++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        area++;
        totalOpaque++;
        sumX += cx;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        // 4-connected neighbors
        if (cx > 0) {
          const n = cur - 1;
          if (labels[n] === 0 && sdata[n * 4 + 3] > ALPHA_MIN) {
            labels[n] = id;
            queue[qTail++] = n;
          }
        }
        if (cx + 1 < w) {
          const n = cur + 1;
          if (labels[n] === 0 && sdata[n * 4 + 3] > ALPHA_MIN) {
            labels[n] = id;
            queue[qTail++] = n;
          }
        }
        if (cy > 0) {
          const n = cur - w;
          if (labels[n] === 0 && sdata[n * 4 + 3] > ALPHA_MIN) {
            labels[n] = id;
            queue[qTail++] = n;
          }
        }
        if (cy + 1 < h) {
          const n = cur + w;
          if (labels[n] === 0 && sdata[n * 4 + 3] > ALPHA_MIN) {
            labels[n] = id;
            queue[qTail++] = n;
          }
        }
      }

      if (area >= 12) {
        components.push({ id, area, minX, maxX, minY, maxY, sumX });
      }
    }
  }

  if (components.length < 2 || totalOpaque < 40) {
    return { isPair: false, isolatedCanvas: null, splitX: null };
  }

  components.sort((a, b) => b.area - a.area);
  const first = components[0];
  const second = components[1];

  // Confirm two substantial side-by-side earring islands (not tiny disconnected stud/gem sparkle)
  const areaRatio = second.area / Math.max(1, first.area);
  const firstCx = first.sumX / Math.max(1, first.area);
  const secondCx = second.sumX / Math.max(1, second.area);
  const firstW = first.maxX - first.minX + 1;
  const secondW = second.maxX - second.minX + 1;
  const firstH = first.maxY - first.minY + 1;
  const secondH = second.maxY - second.minY + 1;
  const heightRatio = Math.min(firstH, secondH) / Math.max(1, Math.max(firstH, secondH));
  const combinedMinX = Math.min(first.minX, second.minX);
  const combinedMaxX = Math.max(first.maxX, second.maxX);
  const combinedW = Math.max(1, combinedMaxX - combinedMinX + 1);
  const centerDistX = Math.abs(firstCx - secondCx);

  const isSeparatedSideBySide =
    areaRatio >= 0.2 &&
    second.area >= totalOpaque * 0.14 &&
    heightRatio >= 0.44 &&
    centerDistX >= Math.max(combinedW * 0.34, Math.min(firstW, secondW) * 0.62);

  if (!isSeparatedSideBySide) {
    return { isPair: false, isolatedCanvas: null, splitX: null };
  }

  const leftComp = firstCx <= secondCx ? first : second;
  const rightComp = firstCx <= secondCx ? second : first;
  const chosen = side === 'left' ? leftComp : rightComp;
  const rejected = side === 'left' ? rightComp : leftComp;
  const chosenCx = chosen.sumX / Math.max(1, chosen.area);
  const rejectedCx = rejected.sumX / Math.max(1, rejected.area);

  // Build keep-set: chosen main component + any small nearby satellite pieces (like a detached pearl/hook)
  // that clearly belong closer to the chosen earring than to the rejected earring.
  const keepIds = new Set<number>([chosen.id]);
  for (const comp of components) {
    if (comp.id === chosen.id || comp.id === rejected.id) continue;
    const cx = comp.sumX / Math.max(1, comp.area);
    if (Math.abs(cx - chosenCx) < Math.abs(cx - rejectedCx)) {
      keepIds.add(comp.id);
    }
  }

  // Mask out all non-kept pixels on a full-resolution copy of the canvas
  const out = document.createElement('canvas');
  out.width = srcW;
  out.height = srcH;
  const octx = out.getContext('2d');
  if (!octx) return { isPair: false, isolatedCanvas: null, splitX: null };
  octx.drawImage(canvas, 0, 0);
  const imgData = octx.getImageData(0, 0, srcW, srcH);
  const px = imgData.data;

  // Dilate kept label mask by 1 downsampled pixel so anti-aliased edges of the kept earring remain crisp
  const keptMask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    if (keepIds.has(labels[i])) keptMask[i] = 1;
  }
  const dilatedMask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (
        keptMask[i] ||
        (x > 0 && keptMask[i - 1]) ||
        (x + 1 < w && keptMask[i + 1]) ||
        (y > 0 && keptMask[i - w]) ||
        (y + 1 < h && keptMask[i + w])
      ) {
        dilatedMask[i] = 1;
      }
    }
  }

  for (let y = 0; y < srcH; y++) {
    const sy = Math.min(h - 1, Math.floor(y * scale));
    const rowOff = sy * w;
    for (let x = 0; x < srcW; x++) {
      const sx = Math.min(w - 1, Math.floor(x * scale));
      if (!dilatedMask[rowOff + sx]) {
        px[(y * srcW + x) * 4 + 3] = 0;
      }
    }
  }
  octx.putImageData(imgData, 0, 0);

  const midSplitX = Math.round(((leftComp.maxX + rightComp.minX) * 0.5) / scale);
  return {
    isPair: true,
    isolatedCanvas: out,
    splitX: Math.max(1, Math.min(srcW - 1, midSplitX)),
  };
}

/**
 * Scans the central 24%..76% region of opaque earring content along the alpha channel
 * to locate the vertical column with the minimum number of opaque pixels.
 * Confirms a true pair when there is a transparent gap, a deep valley between two peaks,
 * or a wide symmetric side-by-side silhouette.
 */
function analyzeEarringPairGap(
  canvas: HTMLCanvasElement
): PairGapAnalysis | null {
  const width = canvas.width;
  const height = canvas.height;
  if (width < 12 || height < 8) return null;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { data } = ctx.getImageData(0, 0, width, height);

  // Use alpha > 64 so faint semi-transparent background/shadow halos between earrings
  // do not mask the true vertical gap between the left and right earring.
  const ALPHA_THRESHOLD = 64;

  let minX = width;
  let maxX = -1;
  let minY = height;
  let maxY = -1;
  let totalOpaque = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > ALPHA_THRESHOLD) {
        totalOpaque++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const contentW = maxX - minX + 1;
  const contentH = maxY - minY + 1;
  if (totalOpaque < 36 || contentW < 10 || contentH < 8) return null;

  // Build per-column opaque pixel counts across the content bounding box
  const colCounts = new Int32Array(width);
  for (let x = minX; x <= maxX; x++) {
    let count = 0;
    for (let y = minY; y <= maxY; y++) {
      if (data[(y * width + x) * 4 + 3] > ALPHA_THRESHOLD) {
        count++;
      }
    }
    colCounts[x] = count;
  }

  // Scan the central 24%..76% width band for the vertical column with minimum opaque pixels
  const searchStart = Math.max(minX + 2, Math.floor(minX + contentW * 0.24));
  const searchEnd = Math.min(maxX - 2, Math.ceil(minX + contentW * 0.76));
  if (searchEnd <= searchStart) return null;

  const centerX = minX + contentW * 0.5;
  let bestSplitX = Math.round(centerX);
  let minColOpaque = Number.POSITIVE_INFINITY;
  let bestScore = Number.POSITIVE_INFINITY;

  for (let x = searchStart; x <= searchEnd; x++) {
    const colOpaque = colCounts[x];
    // Prefer fewest opaque pixels; break ties closest to horizontal center
    const score = colOpaque * 1000 + Math.abs(x - centerX);
    if (score < bestScore) {
      bestScore = score;
      minColOpaque = colOpaque;
      bestSplitX = x;
    }
  }

  // Measure left and right opaque widths, heights, pixel counts, and peak column heights
  let leftMinX = width;
  let leftMaxX = -1;
  let leftTop = height;
  let leftBottom = -1;
  let leftOpaque = 0;
  let leftPeakCol = 0;

  let rightMinX = width;
  let rightMaxX = -1;
  let rightTop = height;
  let rightBottom = -1;
  let rightOpaque = 0;
  let rightPeakCol = 0;

  for (let x = minX; x < bestSplitX; x++) {
    const c = colCounts[x];
    if (c > 0) {
      if (x < leftMinX) leftMinX = x;
      if (x > leftMaxX) leftMaxX = x;
      if (c > leftPeakCol) leftPeakCol = c;
      leftOpaque += c;
    }
  }
  for (let x = bestSplitX + 1; x <= maxX; x++) {
    const c = colCounts[x];
    if (c > 0) {
      if (x < rightMinX) rightMinX = x;
      if (x > rightMaxX) rightMaxX = x;
      if (c > rightPeakCol) rightPeakCol = c;
      rightOpaque += c;
    }
  }

  const leftSpanW = leftMaxX >= leftMinX ? leftMaxX - leftMinX + 1 : 0;
  const rightSpanW = rightMaxX >= rightMinX ? rightMaxX - rightMinX + 1 : 0;
  const widthToHeight = contentW / Math.max(1, contentH);

  // Check explicit transparent gap, deep bimodal valley, or wide symmetric side-by-side pair
  const maxGapNoise = Math.max(2, Math.floor(contentH * 0.035));
  const minPeak = Math.min(leftPeakCol, rightPeakCol);
  const hasClearTransparentGap =
    minColOpaque <= maxGapNoise ||
    (minPeak > 10 && minColOpaque <= Math.floor(minPeak * 0.08));
  const hasDeepPairValley =
    minPeak >= 10 &&
    widthToHeight >= 0.72 &&
    minColOpaque <= Math.floor(minPeak * 0.28);
  const massBalance =
    Math.min(leftOpaque, rightOpaque) / Math.max(1, Math.max(leftOpaque, rightOpaque));
  const isWideSymmetricPair =
    widthToHeight >= 1.34 &&
    massBalance >= 0.58 &&
    minPeak >= 8 &&
    minColOpaque <= Math.floor(minPeak * 0.52);

  const bothSidesWideEnough =
    leftSpanW > contentW * 0.15 && rightSpanW > contentW * 0.15;
  const bothSidesSubstantial =
    leftOpaque >= totalOpaque * 0.15 && rightOpaque >= totalOpaque * 0.15;

  if (
    (!hasClearTransparentGap && !hasDeepPairValley && !isWideSymmetricPair) ||
    !bothSidesWideEnough ||
    !bothSidesSubstantial
  ) {
    return { minX, maxX, bestSplitX, isPair: false };
  }

  // Verify vertical extent & overlap so a single curved earring is never mistakenly split
  for (let y = minY; y <= maxY; y++) {
    for (let x = leftMinX; x <= leftMaxX; x++) {
      if (data[(y * width + x) * 4 + 3] > ALPHA_THRESHOLD) {
        if (y < leftTop) leftTop = y;
        if (y > leftBottom) leftBottom = y;
      }
    }
    for (let x = rightMinX; x <= rightMaxX; x++) {
      if (data[(y * width + x) * 4 + 3] > ALPHA_THRESHOLD) {
        if (y < rightTop) rightTop = y;
        if (y > rightBottom) rightBottom = y;
      }
    }
  }

  const leftH = leftBottom - leftTop + 1;
  const rightH = rightBottom - rightTop + 1;
  if (leftH <= 0 || rightH <= 0) {
    return { minX, maxX, bestSplitX, isPair: false };
  }
  const heightRatio = Math.min(leftH, rightH) / Math.max(leftH, rightH);
  const verticalOverlap =
    Math.min(leftBottom, rightBottom) - Math.max(leftTop, rightTop) + 1;
  const isComparablePair =
    heightRatio >= 0.48 && verticalOverlap >= Math.min(leftH, rightH) * 0.35;

  return {
    minX,
    maxX,
    bestSplitX,
    isPair: isComparablePair,
  };
}

function findEarringPairSplitX(canvas: HTMLCanvasElement): number | null {
  const island = isolateSingleEarringByIslands(canvas, 'left');
  if (island.isPair && island.splitX !== null) return island.splitX;
  const analysis = analyzeEarringPairGap(canvas);
  return analysis?.isPair ? analysis.bestSplitX : null;
}

function measureSingleEarringAnchor(canvas: HTMLCanvasElement): {
  width: number;
  height: number;
  aspect: number;
  anchorX: number;
  anchorY: number;
} {
  const trimW = canvas.width;
  const trimH = canvas.height;
  const ctx = canvas.getContext('2d');
  const aspect = trimH / Math.max(1, trimW);
  const anchorY = aspect < 1.22 ? 0.34 : aspect < 1.75 ? 0.14 : 0.075;

  if (!ctx || trimW < 2 || trimH < 2) {
    return { width: trimW, height: trimH, aspect, anchorX: 0.5, anchorY };
  }

  // Compute exact piercing clasp/stud horizontal centroid from the top 14% of the trimmed earring
  const topBandH = Math.max(2, Math.round(trimH * 0.14));
  const topData = ctx.getImageData(0, 0, trimW, topBandH).data;
  let sumX = 0;
  let sumW = 0;
  for (let y = 0; y < topBandH; y++) {
    for (let x = 0; x < trimW; x++) {
      const a = topData[(y * trimW + x) * 4 + 3];
      if (a > 36) {
        sumX += x * a;
        sumW += a;
      }
    }
  }

  const rawAnchorX = sumW > 0 ? sumX / sumW / Math.max(1, trimW - 1) : 0.5;
  const anchorX = Number(Math.max(0.28, Math.min(0.72, rawAnchorX)).toFixed(3));
  return { width: trimW, height: trimH, aspect, anchorX, anchorY };
}

/**
 * Extracts strictly ONE earring from a transparent PNG (Blob, HTMLImageElement,
 * HTMLCanvasElement, or ImageBitmap):
 * 1) Runs connected-component island detection first so even diagonal/staggered pairs
 *    are cleanly separated down to strictly ONE earring without stray fragments.
 * 2) Falls back to vertical gap/valley & wide-pair column splitting when two earrings touch.
 * 3) Always trims transparent borders tightly and measures the exact clasp anchor.
 */
export async function extractSingleEarring(
  imgOrBlob: EarringImageSource,
  options?: ExtractSingleEarringOptions
): Promise<ExtractSingleEarringResult> {
  const side = options?.side ?? 'left';
  const forceSplit = Boolean(options?.forceSplit);

  const srcCanvas = await imageSourceToCanvas(imgOrBlob);
  if (!srcCanvas) {
    const fallbackBlob =
      imgOrBlob instanceof Blob ? imgOrBlob : new Blob([], { type: 'image/png' });
    return {
      blob: fallbackBlob,
      isPair: false,
      splitX: null,
      width: 1,
      height: 1,
      aspect: 1.8,
      anchorX: 0.5,
      anchorY: 0.14,
    };
  }

  // First clean faint background halos & trim outer transparent padding
  const rawBlob = await new Promise<Blob | null>((resolve) =>
    srcCanvas.toBlob((b) => resolve(b), 'image/png')
  );
  const cleanedBlob = rawBlob
    ? await trimTransparentPng(rawBlob, true)
    : imgOrBlob instanceof Blob
      ? imgOrBlob
      : new Blob([], { type: 'image/png' });

  const cleanCanvas = await imageSourceToCanvas(cleanedBlob);
  if (!cleanCanvas) {
    return {
      blob: cleanedBlob,
      isPair: false,
      splitX: null,
      width: srcCanvas.width,
      height: srcCanvas.height,
      aspect: srcCanvas.height / Math.max(1, srcCanvas.width),
      anchorX: 0.5,
      anchorY: 0.14,
    };
  }

  let finalBlob = cleanedBlob;
  let detectedPair = false;
  let usedSplitX: number | null = null;

  // Tier 1: Connected-component island separation (handles angled/diagonal/staggered pairs cleanly)
  const islandRes = isolateSingleEarringByIslands(cleanCanvas, side);
  if (islandRes.isPair && islandRes.isolatedCanvas) {
    detectedPair = true;
    usedSplitX = islandRes.splitX;
    const rawIsoBlob = await new Promise<Blob | null>((resolve) =>
      islandRes.isolatedCanvas!.toBlob((b) => resolve(b), 'image/png')
    );
    if (rawIsoBlob) {
      finalBlob = await trimTransparentPng(rawIsoBlob, false);
    }
  } else {
    // Tier 2 & 3: Vertical gap / deep valley / wide symmetric pair split
    const gap = analyzeEarringPairGap(cleanCanvas);
    const shouldSplit = Boolean(gap && (gap.isPair || forceSplit));

    if (shouldSplit && gap) {
      detectedPair = Boolean(gap.isPair);
      usedSplitX = gap.bestSplitX;
      const cropX = side === 'left' ? 0 : gap.bestSplitX + 1;
      const cropW =
        side === 'left'
          ? Math.max(1, gap.bestSplitX)
          : Math.max(1, cleanCanvas.width - (gap.bestSplitX + 1));

      const halfCanvas = document.createElement('canvas');
      halfCanvas.width = cropW;
      halfCanvas.height = cleanCanvas.height;
      const hctx = halfCanvas.getContext('2d');
      if (hctx) {
        hctx.drawImage(
          cleanCanvas,
          cropX,
          0,
          cropW,
          cleanCanvas.height,
          0,
          0,
          cropW,
          cleanCanvas.height
        );
        const rawHalfBlob = await new Promise<Blob | null>((resolve) =>
          halfCanvas.toBlob((b) => resolve(b), 'image/png')
        );
        if (rawHalfBlob) {
          finalBlob = await trimTransparentPng(rawHalfBlob, false);
        }
      }
    }
  }

  const finalCanvas = await imageSourceToCanvas(finalBlob);
  const metrics = finalCanvas
    ? measureSingleEarringAnchor(finalCanvas)
    : {
        width: cleanCanvas.width,
        height: cleanCanvas.height,
        aspect: cleanCanvas.height / Math.max(1, cleanCanvas.width),
        anchorX: 0.5,
        anchorY: 0.14,
      };

  return {
    blob: finalBlob,
    isPair: detectedPair,
    splitX: usedSplitX,
    width: metrics.width,
    height: metrics.height,
    aspect: metrics.aspect,
    anchorX: metrics.anchorX,
    anchorY: metrics.anchorY,
  };
}

/**
 * Returns true if a background-removed earring PNG contains two separated side-by-side earrings.
 */
export async function isEarringPairBlob(blob: Blob): Promise<boolean> {
  try {
    const cleanCanvas = await imageSourceToCanvas(blob);
    if (!cleanCanvas) return false;
    return findEarringPairSplitX(cleanCanvas) !== null;
  } catch {
    return false;
  }
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

const earringNormCache = new Map<
  string,
  Promise<NormalizedEarringSprite | null>
>();

/**
 * Fetches an earring AR sprite URL once, runs `extractSingleEarring` so even older
 * pair PNGs stored in the database are automatically split down to strictly ONE earring,
 * trims transparent borders, caches the single-earring Object URL in memory, and
 * enables horizontal mirroring (`scaleX(-1)`) for the second ear in Camera/Photo AR.
 */
export function normalizeEarringSpriteFromUrl(
  url: string
): Promise<NormalizedEarringSprite | null> {
  const cached = earringNormCache.get(url);
  if (cached) return cached;

  const job = (async (): Promise<NormalizedEarringSprite | null> => {
    try {
      let source: EarringImageSource | null = await fetchSpriteBlobCached(url);
      if (!source) {
        source = await loadCorsImage(url);
      }
      if (!source) return null;

      const extracted = await extractSingleEarring(source, { side: 'left' });
      const singleUrl = URL.createObjectURL(extracted.blob);
      const sideData: NormalizedEarringSide = {
        blobUrl: singleUrl,
        width: extracted.width,
        height: extracted.height,
        aspect: extracted.aspect,
        anchorX: extracted.anchorX,
        anchorY: extracted.anchorY,
      };

      // Keep identical anchorX on both sides because CSS `scale(-1, 1)` around
      // `transform-origin: anchorX*100% anchorY*100%` preserves the exact clasp point on the lobe.
      return {
        isPair: extracted.isPair,
        mirrorRight: true,
        left: sideData,
        right: { ...sideData },
      };
    } catch {
      return null;
    }
  })();

  earringNormCache.set(url, job);
  return job;
}

/**
 * Resizes an image File/Blob down to maxDimension (default 1600px) before running
 * AI background removal so fine chains, earring clasps, and CZ facets stay crisp.
 */
async function downscaleImageForBgRemoval(
  input: Blob | File,
  maxDimension = 1600
): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(input);
    try {
      const longest = Math.max(bitmap.width, bitmap.height);
      if (longest <= maxDimension) {
        return input;
      }
      const scale = maxDimension / longest;
      const w = Math.max(1, Math.round(bitmap.width * scale));
      const h = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return input;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      canvas.width = 0;
      canvas.height = 0;
      return blob || input;
    } finally {
      bitmap.close();
    }
  } catch {
    return input;
  }
}

type ImglyRemoveBackgroundFn = (
  image: Blob | File | string,
  config?: {
    publicPath?: string;
    model?: 'isnet' | 'isnet_fp16' | 'isnet_quint8';
    proxyToWorker?: boolean;
    rescale?: boolean;
  }
) => Promise<Blob>;

const IMGLY_BG_REMOVAL_VERSION = '1.7.0';
const IMGLY_BG_REMOVAL_DATA_PUBLIC_PATH =
  `https://staticimgly.com/@imgly/background-removal-data/${IMGLY_BG_REMOVAL_VERSION}/dist/`;
const IMGLY_BG_REMOVAL_CDN_URLS = [
  `https://esm.sh/@imgly/background-removal@${IMGLY_BG_REMOVAL_VERSION}`,
  `https://cdn.jsdelivr.net/npm/@imgly/background-removal@${IMGLY_BG_REMOVAL_VERSION}/+esm`,
];

let cachedRemoveBackgroundLoader: Promise<ImglyRemoveBackgroundFn> | null = null;

async function loadRemoveBackgroundRuntime(): Promise<ImglyRemoveBackgroundFn> {
  if (!cachedRemoveBackgroundLoader) {
    cachedRemoveBackgroundLoader = (async () => {
      let lastError: unknown = null;
      for (const cdnUrl of IMGLY_BG_REMOVAL_CDN_URLS) {
        try {
          const mod = (await import(/* @vite-ignore */ cdnUrl)) as {
            removeBackground?: ImglyRemoveBackgroundFn;
            default?: ImglyRemoveBackgroundFn | { removeBackground?: ImglyRemoveBackgroundFn };
          };
          const fn =
            typeof mod.removeBackground === 'function'
              ? mod.removeBackground
              : typeof mod.default === 'function'
                ? mod.default
                : typeof mod.default?.removeBackground === 'function'
                  ? mod.default.removeBackground
                  : null;
          if (fn) return fn;
        } catch (err) {
          lastError = err;
        }
      }
      cachedRemoveBackgroundLoader = null;
      throw lastError instanceof Error
        ? lastError
        : new Error('Failed to load background removal runtime from CDN');
    })();
  }
  return cachedRemoveBackgroundLoader;
}

/**
 * Non-blocking AI background removal using the lightweight quantized `isnet_quint8`
 * model inside a Web Worker (`proxyToWorker: true`) on up to 1600px resolution
 * so thin chains, clasps, and stone facets stay sharp without freezing the UI.
 */
export async function removeBackgroundFast(input: Blob | File): Promise<Blob> {
  const prepared = await downscaleImageForBgRemoval(input, 1600);
  // Yield one paint frame so any button click / loading state renders immediately
  await new Promise<void>((resolve) => {
    if (typeof window !== 'undefined' && window.requestAnimationFrame) {
      window.requestAnimationFrame(() => resolve());
    } else {
      resolve();
    }
  });

  const removeBackground = await loadRemoveBackgroundRuntime();
  try {
    return await removeBackground(prepared, {
      publicPath: IMGLY_BG_REMOVAL_DATA_PUBLIC_PATH,
      model: 'isnet_quint8',
      proxyToWorker: true,
      rescale: true,
    });
  } catch {
    // Graceful fallback if a restricted WebView blocks Web Worker initialization
    return await removeBackground(prepared, {
      publicPath: IMGLY_BG_REMOVAL_DATA_PUBLIC_PATH,
      model: 'isnet_quint8',
      proxyToWorker: false,
      rescale: true,
    });
  }
}

/**
 * Локальная постобработка AR-спрайта украшения на 2D Canvas:
 * 1) Деликатная авто-нормализация яркости/контраста для тусклых или плоских фото поставщиков
 *    (по процентилям p4..p96 непрозрачных пикселей без «выжигания» бликов).
 * 2) Мягкое локальное повышение чёткости (unsharp mask 3×3) только по телу украшения,
 *    чтобы грани фианитов и 18К позолоты оставались резкими и ювелирными.
 */
export async function enhanceJewelrySprite(
  blob: Blob,
  options?: {
    metalTone?: SpriteMetalTone;
    hasStones?: boolean;
  }
): Promise<Blob> {
  const bitmap = await createImageBitmap(blob);
  try {
    const width = bitmap.width;
    const height = bitmap.height;
    if (width < 8 || height < 8) return blob;

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return blob;
    ctx.drawImage(bitmap, 0, 0);

    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;

    // 1. Гистограмма яркости плотных пикселей украшения
    const hist = new Uint32Array(256);
    let solidCount = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 170) continue;
      const luma = Math.round(
        0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
      );
      hist[Math.max(0, Math.min(255, luma))]++;
      solidCount++;
    }

    if (solidCount < 40) return blob;

    const findPercentile = (pct: number): number => {
      const target = solidCount * pct;
      let acc = 0;
      for (let v = 0; v < 256; v++) {
        acc += hist[v];
        if (acc >= target) return v;
      }
      return 255;
    };

    const p4 = findPercentile(0.04);
    const p96 = findPercentile(0.96);
    const span = Math.max(1, p96 - p4);

    // Мягко подтягиваем только действительно тусклые/блёклые фото, не ломая контрастные
    const targetLow = Math.max(6, Math.min(24, p4 * 0.55));
    const targetHigh = Math.min(248, Math.max(228, p96 + (246 - p96) * 0.42));
    const rawGain = (targetHigh - targetLow) / span;
    const safeGain = Math.max(0.92, Math.min(1.26, rawGain));
    const levelMix = span < 195 || p96 < 218 ? 0.62 : 0.34;

    const tone = options?.metalTone;
    const vibranceBoost =
      tone === 'yellow_gold' || tone === 'rose_gold'
        ? 0.055
        : tone === 'silver'
          ? 0.0
          : 0.03;

    const leveledR = new Float32Array(width * height);
    const leveledG = new Float32Array(width * height);
    const leveledB = new Float32Array(width * height);

    for (let p = 0; p < width * height; p++) {
      const i = p * 4;
      const a = data[i + 3];
      if (a === 0) continue;

      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      const nr = Math.max(0, Math.min(255, (r - p4) * safeGain + targetLow));
      const ng = Math.max(0, Math.min(255, (g - p4) * safeGain + targetLow));
      const nb = Math.max(0, Math.min(255, (b - p4) * safeGain + targetLow));

      r = r * (1 - levelMix) + nr * levelMix;
      g = g * (1 - levelMix) + ng * levelMix;
      b = b * (1 - levelMix) + nb * levelMix;

      if (vibranceBoost > 0) {
        const avg = (r + g + b) / 3;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC > 0 ? (maxC - minC) / maxC : 0;
        const boost = vibranceBoost * (1 - sat * 0.65);
        r = Math.max(0, Math.min(255, r + (r - avg) * boost));
        g = Math.max(0, Math.min(255, g + (g - avg) * boost));
        b = Math.max(0, Math.min(255, b + (b - avg) * boost));
      }

      leveledR[p] = r;
      leveledG[p] = g;
      leveledB[p] = b;
    }

    // 2. Деликатный unsharp mask (3×3) только внутри контура украшения
    const sharpAmount = options?.hasStones ? 0.32 : 0.22;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x;
        const i = p * 4;
        const a = data[i + 3];
        if (a === 0) continue;

        let outR = leveledR[p];
        let outG = leveledG[p];
        let outB = leveledB[p];

        if (a >= 110 && x > 0 && x < width - 1 && y > 0 && y < height - 1) {
          let sumR = 0;
          let sumG = 0;
          let sumB = 0;
          let sumW = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const np = (y + dy) * width + (x + dx);
              const na = data[np * 4 + 3];
              if (na < 95) continue;
              const k = dx === 0 && dy === 0 ? 4 : dx === 0 || dy === 0 ? 2 : 1;
              sumR += leveledR[np] * k;
              sumG += leveledG[np] * k;
              sumB += leveledB[np] * k;
              sumW += k;
            }
          }
          if (sumW >= 10) {
            const blurR = sumR / sumW;
            const blurG = sumG / sumW;
            const blurB = sumB / sumW;
            // Ограничиваем дельту резкости, чтобы не появлялся «цифровой звон»
            const dR = Math.max(-28, Math.min(28, (outR - blurR) * sharpAmount));
            const dG = Math.max(-28, Math.min(28, (outG - blurG) * sharpAmount));
            const dB = Math.max(-28, Math.min(28, (outB - blurB) * sharpAmount));
            outR += dR;
            outG += dG;
            outB += dB;
          }
        }

        data[i] = Math.max(0, Math.min(255, Math.round(outR)));
        data[i + 1] = Math.max(0, Math.min(255, Math.round(outG)));
        data[i + 2] = Math.max(0, Math.min(255, Math.round(outB)));
      }
    }

    ctx.putImageData(imgData, 0, 0);
    const outBlob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b || blob), 'image/png')
    );
    canvas.width = 0;
    canvas.height = 0;
    return outBlob;
  } catch {
    return blob;
  } finally {
    bitmap.close();
  }
}

/**
 * Применяет и запекает 3D-перспективную правку наклона X/Y (`rotateY(tiltXDeg)`, `rotateX(tiltYDeg)`)
 * непосредственно в прозрачный PNG-спрайт через точную обратную гомографию и билинейную фильтрацию.
 * Совпадает с живым CSS-предпросмотром `perspective(420px) rotateX(tiltYDeg) rotateY(tiltXDeg)`.
 */
export async function applyPerspectiveTiltToSprite(
  blob: Blob,
  options: { tiltXDeg: number; tiltYDeg: number }
): Promise<Blob> {
  const tiltX = Math.max(-25, Math.min(25, Number(options.tiltXDeg) || 0));
  const tiltY = Math.max(-25, Math.min(25, Number(options.tiltYDeg) || 0));
  if (Math.abs(tiltX) < 0.5 && Math.abs(tiltY) < 0.5) {
    return blob;
  }

  const bitmap = await createImageBitmap(blob);
  try {
    const sw = bitmap.width;
    const sh = bitmap.height;
    if (sw < 4 || sh < 4) return blob;

    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = sw;
    srcCanvas.height = sh;
    const srcCtx = srcCanvas.getContext('2d');
    if (!srcCtx) return blob;
    srcCtx.drawImage(bitmap, 0, 0);
    const srcData = srcCtx.getImageData(0, 0, sw, sh).data;

    // Проекция совпадает с CSS perspective(420px) при превью ~220px
    const d = Math.max(sw, sh) * (420 / 220);
    const ax = (tiltX * Math.PI) / 180;
    const ay = (tiltY * Math.PI) / 180;
    const cosX = Math.cos(ax);
    const sinX = Math.sin(ax);
    const cosY = Math.cos(ay);
    const sinY = Math.sin(ay);

    // Матрица прямой 3x3 гомографии H (центрированные координаты -> экранные)
    // apply rotateY(ax) then rotateX(ay)
    const h00 = cosX;
    const h01 = 0;
    const h02 = 0;
    const h10 = sinX * sinY;
    const h11 = cosY;
    const h12 = 0;
    const h20 = (sinX * cosY) / d;
    const h21 = -sinY / d;
    const h22 = 1;

    const project = (x: number, y: number): [number, number] => {
      const w = h20 * x + h21 * y + h22;
      const safeW = Math.abs(w) < 0.15 ? 0.15 : w;
      return [(h00 * x + h01 * y + h02) / safeW, (h10 * x + h11 * y + h12) / safeW];
    };

    const halfW = sw / 2;
    const halfH = sh / 2;
    const corners: Array<[number, number]> = [
      project(-halfW, -halfH),
      project(halfW, -halfH),
      project(halfW, halfH),
      project(-halfW, halfH),
    ];

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [cx, cy] of corners) {
      if (cx < minX) minX = cx;
      if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy;
      if (cy > maxY) maxY = cy;
    }

    const pad = 4;
    const dw = Math.max(4, Math.min(2048, Math.ceil(maxX - minX) + pad * 2));
    const dh = Math.max(4, Math.min(2048, Math.ceil(maxY - minY) + pad * 2));

    // Обратная матрица H^-1 (аналитическая для верхне-простой 3x3 гомографии)
    const det =
      h00 * (h11 * h22 - h12 * h21) -
      h01 * (h10 * h22 - h12 * h20) +
      h02 * (h10 * h21 - h11 * h20);
    if (Math.abs(det) < 1e-6) return blob;
    const invDet = 1 / det;

    const i00 = (h11 * h22 - h12 * h21) * invDet;
    const i01 = (h02 * h21 - h01 * h22) * invDet;
    const i02 = (h01 * h12 - h02 * h11) * invDet;
    const i10 = (h12 * h20 - h10 * h22) * invDet;
    const i11 = (h00 * h22 - h02 * h20) * invDet;
    const i12 = (h02 * h10 - h00 * h12) * invDet;
    const i20 = (h10 * h21 - h11 * h20) * invDet;
    const i21 = (h01 * h20 - h00 * h21) * invDet;
    const i22 = (h00 * h11 - h01 * h10) * invDet;

    const dstCanvas = document.createElement('canvas');
    dstCanvas.width = dw;
    dstCanvas.height = dh;
    const dstCtx = dstCanvas.getContext('2d');
    if (!dstCtx) return blob;
    const dstImg = dstCtx.createImageData(dw, dh);
    const dstData = dstImg.data;

    for (let y = 0; y < dh; y++) {
      const py = minY - pad + y + 0.5;
      for (let x = 0; x < dw; x++) {
        const px = minX - pad + x + 0.5;
        const w = i20 * px + i21 * py + i22;
        if (Math.abs(w) < 1e-5) continue;

        const sx = (i00 * px + i01 * py + i02) / w + halfW - 0.5;
        const sy = (i10 * px + i11 * py + i12) / w + halfH - 0.5;
        if (sx < -0.5 || sx > sw - 0.5 || sy < -0.5 || sy > sh - 0.5) continue;

        const x0 = Math.max(0, Math.min(sw - 1, Math.floor(sx)));
        const y0 = Math.max(0, Math.min(sh - 1, Math.floor(sy)));
        const x1 = Math.min(sw - 1, x0 + 1);
        const y1 = Math.min(sh - 1, y0 + 1);
        const fx = Math.max(0, Math.min(1, sx - x0));
        const fy = Math.max(0, Math.min(1, sy - y0));

        const idx00 = (y0 * sw + x0) * 4;
        const idx10 = (y0 * sw + x1) * 4;
        const idx01 = (y1 * sw + x0) * 4;
        const idx11 = (y1 * sw + x1) * 4;

        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const a00 = srcData[idx00 + 3];
        const a10 = srcData[idx10 + 3];
        const a01 = srcData[idx01 + 3];
        const a11 = srcData[idx11 + 3];
        const outA = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
        if (outA <= 0.5) continue;

        // Премультиплицированная билинейная интерполяция исключает тёмные/белые ореолы по краям
        const pm00 = a00 * w00;
        const pm10 = a10 * w10;
        const pm01 = a01 * w01;
        const pm11 = a11 * w11;

        const outIdx = (y * dw + x) * 4;
        dstData[outIdx] = Math.round(
          (srcData[idx00] * pm00 +
            srcData[idx10] * pm10 +
            srcData[idx01] * pm01 +
            srcData[idx11] * pm11) /
            outA
        );
        dstData[outIdx + 1] = Math.round(
          (srcData[idx00 + 1] * pm00 +
            srcData[idx10 + 1] * pm10 +
            srcData[idx01 + 1] * pm01 +
            srcData[idx11 + 1] * pm11) /
            outA
        );
        dstData[outIdx + 2] = Math.round(
          (srcData[idx00 + 2] * pm00 +
            srcData[idx10 + 2] * pm10 +
            srcData[idx01 + 2] * pm01 +
            srcData[idx11 + 2] * pm11) /
            outA
        );
        dstData[outIdx + 3] = Math.round(outA);
      }
    }

    dstCtx.putImageData(dstImg, 0, 0);
    const warpedBlob = await new Promise<Blob>((resolve) =>
      dstCanvas.toBlob((b) => resolve(b || blob), 'image/png')
    );
    srcCanvas.width = 0;
    srcCanvas.height = 0;
    dstCanvas.width = 0;
    dstCanvas.height = 0;
    return await trimTransparentPng(warpedBlob, false);
  } catch {
    return blob;
  } finally {
    bitmap.close();
  }
}

export interface NormalizedRingSprite {
  blob: Blob;
  blobUrl: string;
  width: number;
  height: number;
  aspect: number;
  anchorX: number;
  anchorY: number;
  trimmedBackShank: boolean;
}

/**
 * Обнаруживает на каталожном 3/4-фото кольца внутреннее отверстие под палец и
 * аккуратно скрывает ТОЛЬКО верхнюю заднюю полудугу (которая в жизни уходит за палец):
 * - Передняя часть с камнями/коронкой (включая высокие центральные камни) и боковые плечи
 *   по ширине фаланги остаются на 100% цельными и резкими.
 * - В точках касания левого и правого плеча со сторонами пальца выполняется мягкое
 *   плавное скругление (без «обрубков» и без торчащих рожек).
 * - Если кольцо снято строго фронтально (без видимого просвета задней дуги),
 *   силуэт не изменяется.
 */
function maskRingUpperBackArchInPlace(
  data: Uint8ClampedArray,
  w: number,
  h: number
): boolean {
  const totalPx = w * h;
  if (w < 24 || h < 20 || totalPx === 0) return false;

  const HOLE_ALPHA_CUT = 48;
  const SOLID_ALPHA = 68;

  // 1. Определяем внешнюю прозрачную область flood-fill от 4 границ изображения
  const isExterior = new Uint8Array(totalPx);
  const queue = new Int32Array(totalPx);
  let qHead = 0;
  let qTail = 0;

  const tryEnqueueExterior = (x: number, y: number) => {
    const idx = y * w + x;
    if (isExterior[idx] === 0 && data[idx * 4 + 3] < HOLE_ALPHA_CUT) {
      isExterior[idx] = 1;
      queue[qTail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    tryEnqueueExterior(x, 0);
    tryEnqueueExterior(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    tryEnqueueExterior(0, y);
    tryEnqueueExterior(w - 1, y);
  }

  while (qHead < qTail) {
    const cur = queue[qHead++];
    const cx = cur % w;
    const cy = (cur - cx) / w;
    if (cx > 0) tryEnqueueExterior(cx - 1, cy);
    if (cx + 1 < w) tryEnqueueExterior(cx + 1, cy);
    if (cy > 0) tryEnqueueExterior(cx, cy - 1);
    if (cy + 1 < h) tryEnqueueExterior(cx, cy + 1);
  }

  // 2. Ищем самую крупную замкнутую внутреннюю полость (просвет кольца под палец)
  const cavityLabels = new Int32Array(totalPx);
  let bestHole: {
    id: number;
    area: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null = null;
  let nextLabel = 1;

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      if (isExterior[idx] !== 0 || cavityLabels[idx] !== 0) continue;
      if (data[idx * 4 + 3] >= HOLE_ALPHA_CUT) continue;

      const label = nextLabel++;
      let hHead = 0;
      let hTail = 0;
      queue[hTail++] = idx;
      cavityLabels[idx] = label;

      let area = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (hHead < hTail) {
        const cur = queue[hHead++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        area++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const pushNbr = (nx: number, ny: number) => {
          if (nx < 1 || nx >= w - 1 || ny < 1 || ny >= h - 1) return;
          const nIdx = ny * w + nx;
          if (
            isExterior[nIdx] === 0 &&
            cavityLabels[nIdx] === 0 &&
            data[nIdx * 4 + 3] < HOLE_ALPHA_CUT
          ) {
            cavityLabels[nIdx] = label;
            queue[hTail++] = nIdx;
          }
        };

        pushNbr(cx - 1, cy);
        pushNbr(cx + 1, cy);
        pushNbr(cx, cy - 1);
        pushNbr(cx, cy + 1);
      }

      const holeW = maxX - minX + 1;
      const holeH = maxY - minY + 1;
      const centerX = (minX + maxX) * 0.5;
      const centerY = (minY + maxY) * 0.5;

      // Отличаем реальное отверстие под палец от мелких ажурных прорезей узора
      const isFingerOpening =
        holeW >= w * 0.28 &&
        holeH >= h * 0.08 &&
        area >= totalPx * 0.032 &&
        centerX >= w * 0.24 &&
        centerX <= w * 0.76 &&
        centerY >= h * 0.1 &&
        centerY <= h * 0.74;

      if (isFingerOpening && (!bestHole || area > bestHole.area)) {
        bestHole = { id: label, area, minX, maxX, minY, maxY };
      }
    }
  }

  // Поколонковые границы отверстия (holeTopY[x] .. holeBotY[x])
  const holeTopY = new Int32Array(w).fill(-1);
  const holeBotY = new Int32Array(w).fill(-1);
  let holeMinX = -1;
  let holeMaxX = -1;

  if (bestHole) {
    holeMinX = bestHole.minX;
    holeMaxX = bestHole.maxX;
    for (let x = bestHole.minX; x <= bestHole.maxX; x++) {
      let top = -1;
      let bot = -1;
      for (let y = bestHole.minY; y <= bestHole.maxY; y++) {
        if (cavityLabels[y * w + x] === bestHole.id) {
          if (top === -1) top = y;
          bot = y;
        }
      }
      if (top !== -1 && bot >= top) {
        holeTopY[x] = top;
        holeBotY[x] = bot;
      }
    }
  } else {
    // Резервный детектор для разъёмных/слегка открытых сзади колец (где flood-fill заходит внутрь через щель)
    const scanStart = Math.round(w * 0.2);
    const scanEnd = Math.round(w * 0.8);
    const minGapH = Math.max(5, Math.round(h * 0.1));
    let bestRunStart = -1;
    let bestRunEnd = -1;
    let curRunStart = -1;

    for (let x = scanStart; x <= scanEnd; x++) {
      let firstSolid = -1;
      let lastSolid = -1;
      for (let y = 0; y < h; y++) {
        if (data[(y * w + x) * 4 + 3] >= SOLID_ALPHA) {
          if (firstSolid === -1) firstSolid = y;
          lastSolid = y;
        }
      }

      let foundTop = -1;
      let foundBot = -1;
      if (firstSolid !== -1 && lastSolid - firstSolid >= minGapH + 6) {
        let curGapTop = -1;
        for (let y = firstSolid + 1; y < lastSolid; y++) {
          const isGap = data[(y * w + x) * 4 + 3] < HOLE_ALPHA_CUT;
          if (isGap) {
            if (curGapTop === -1) curGapTop = y;
          } else if (curGapTop !== -1) {
            const gapLen = y - curGapTop;
            const gapMid = (curGapTop + y - 1) * 0.5;
            if (
              gapLen >= minGapH &&
              gapMid >= h * 0.1 &&
              gapMid <= h * 0.72 &&
              (foundTop === -1 || gapLen > foundBot - foundTop + 1)
            ) {
              foundTop = curGapTop;
              foundBot = y - 1;
            }
            curGapTop = -1;
          }
        }
      }

      if (foundTop !== -1) {
        holeTopY[x] = foundTop;
        holeBotY[x] = foundBot;
        if (curRunStart === -1) curRunStart = x;
        if (x - curRunStart > bestRunEnd - bestRunStart) {
          bestRunStart = curRunStart;
          bestRunEnd = x;
        }
      } else {
        curRunStart = -1;
      }
    }

    if (bestRunStart !== -1 && bestRunEnd - bestRunStart + 1 >= w * 0.28) {
      holeMinX = bestRunStart;
      holeMaxX = bestRunEnd;
      // Очищаем колонки вне основного центрального просвета
      for (let x = 0; x < w; x++) {
        if (x < holeMinX || x > holeMaxX) {
          holeTopY[x] = -1;
          holeBotY[x] = -1;
        }
      }
    }
  }

  if (holeMinX < 0 || holeMaxX <= holeMinX) return false;

  // 3. Проверяем, что верхняя дуга над отверстием — именно задняя шинка (а не перевёрнутая вверх ногами коронка)
  let topThickSum = 0;
  let botThickSum = 0;
  let holeMidYSum = 0;
  let validCols = 0;
  let topGemPx = 0;
  let botGemPx = 0;

  for (let x = holeMinX; x <= holeMaxX; x++) {
    const ht = holeTopY[x];
    const hb = holeBotY[x];
    if (ht < 0 || hb < 0) continue;

    let colTopSolid = 0;
    let colBotSolid = 0;
    for (let y = 0; y < ht; y++) {
      const p = (y * w + x) * 4;
      if (data[p + 3] >= SOLID_ALPHA) {
        colTopSolid++;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        if (maxC > 205 && maxC - minC < 40) topGemPx++;
      }
    }
    for (let y = hb + 1; y < h; y++) {
      const p = (y * w + x) * 4;
      if (data[p + 3] >= SOLID_ALPHA) {
        colBotSolid++;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        if (maxC > 205 && maxC - minC < 40) botGemPx++;
      }
    }

    if (colTopSolid > 0 && colBotSolid > 0) {
      topThickSum += colTopSolid;
      botThickSum += colBotSolid;
      holeMidYSum += (ht + hb) * 0.5;
      validCols++;
    }
  }

  if (validCols < Math.max(6, Math.round((holeMaxX - holeMinX + 1) * 0.45))) {
    return false;
  }

  const avgTopThick = topThickSum / validCols;
  const avgBotThick = botThickSum / validCols;
  const avgHoleMidY = holeMidYSum / validCols;

  // Если сверху явно крупная коронка с камнями, а тонкая задняя дуга в самом низу (перевёрнутое фото),
  // НЕ трогаем верхнюю коронку!
  const isUpsideDownCrown =
    avgTopThick > avgBotThick * 1.32 &&
    avgHoleMidY > h * 0.52 &&
    topGemPx >= botGemPx * 1.15;
  if (isUpsideDownCrown) {
    return false;
  }

  // 4. Вычисляем точки касания левого и правого плеч кольца с краями пальца
  const edgeSampleCols = Math.max(2, Math.round((holeMaxX - holeMinX + 1) * 0.1));
  let leftSumY = 0;
  let leftCnt = 0;
  let rightSumY = 0;
  let rightCnt = 0;

  for (let x = holeMinX; x <= Math.min(holeMaxX, holeMinX + edgeSampleCols); x++) {
    if (holeTopY[x] >= 0 && holeBotY[x] >= 0) {
      leftSumY += holeTopY[x] * 0.3 + holeBotY[x] * 0.7;
      leftCnt++;
    }
  }
  for (let x = Math.max(holeMinX, holeMaxX - edgeSampleCols); x <= holeMaxX; x++) {
    if (holeTopY[x] >= 0 && holeBotY[x] >= 0) {
      rightSumY += holeTopY[x] * 0.3 + holeBotY[x] * 0.7;
      rightCnt++;
    }
  }

  // Дополнительно находим Y самого широкого внешнего края кольца слева и справа (экватор ободка)
  let leftWidestY = leftCnt > 0 ? leftSumY / leftCnt : avgHoleMidY;
  let leftMinCol = w;
  let rightWidestY = rightCnt > 0 ? rightSumY / rightCnt : avgHoleMidY;
  let rightMaxCol = 0;

  const equatorMinY = Math.max(0, Math.round(avgHoleMidY - h * 0.22));
  const equatorMaxY = Math.min(h - 1, Math.round(avgHoleMidY + h * 0.24));
  for (let y = equatorMinY; y <= equatorMaxY; y++) {
    for (let x = 0; x <= holeMinX; x++) {
      if (data[(y * w + x) * 4 + 3] >= SOLID_ALPHA) {
        if (x < leftMinCol) {
          leftMinCol = x;
          leftWidestY = y;
        }
        break;
      }
    }
    for (let x = w - 1; x >= holeMaxX; x--) {
      if (data[(y * w + x) * 4 + 3] >= SOLID_ALPHA) {
        if (x > rightMaxCol) {
          rightMaxCol = x;
          rightWidestY = y;
        }
        break;
      }
    }
  }

  const leftJoinY = Math.max(
    leftCnt > 0 ? (leftSumY / leftCnt) - h * 0.04 : avgHoleMidY,
    Math.min(
      leftCnt > 0 ? (leftSumY / leftCnt) + h * 0.06 : avgHoleMidY + h * 0.06,
      leftWidestY
    )
  );
  const rightJoinY = Math.max(
    rightCnt > 0 ? (rightSumY / rightCnt) - h * 0.04 : avgHoleMidY,
    Math.min(
      rightCnt > 0 ? (rightSumY / rightCnt) + h * 0.06 : avgHoleMidY + h * 0.06,
      rightWidestY
    )
  );

  const featherPx = Math.max(2.5, Math.min(8, h * 0.032));

  // 5. Маскируем ТОЛЬКО верхнюю заднюю полудугу:
  //    - Над просветом [holeMinX..holeMaxX]: убираем всё выше нижней границы верхней дуги (holeTopY[x]),
  //      не задевая переднюю часть и высокие камни, растущие снизу вверх (y >= holeBotY[x]).
  //    - На боковых плечах (< holeMinX и > holeMaxX): плавно сводим на нет верхнюю заднюю
  //      часть, уходящую за палец выше линии касания (leftJoinY / rightJoinY),
  //      сохраняя целые скруглённые плечи по всей ширине фаланги.
  let erasedPixels = 0;

  for (let x = holeMinX; x <= holeMaxX; x++) {
    const ht = holeTopY[x];
    const hb = holeBotY[x];
    if (ht < 0 || hb < 0) continue;

    // Безопасная линия среза проходит строго по воздуху просвета (ниже задней дуги, но выше переднего декора)
    const airCutY = Math.min(hb - 1, ht + Math.max(2, Math.round((hb - ht) * 0.35)));
    for (let y = 0; y <= airCutY; y++) {
      const p = (y * w + x) * 4;
      if (data[p + 3] > 0) {
        data[p + 3] = 0;
        erasedPixels++;
      }
    }
  }

  // Плавное скругление верхних «хвостиков» задней дуги на левом и правом плечах
  for (let x = 0; x < holeMinX; x++) {
    const distOut = holeMinX - x;
    const normOut = distOut / Math.max(1, holeMinX); // 0 у края просвета -> 1 у внешнего края кольца
    // Мягкий выпуклый контур плеча: чуть приподнимается к центру просвета и плавно огибает внешний край
    const cutY = leftJoinY + Math.pow(normOut, 1.35) * featherPx * 0.45;
    for (let y = 0; y < h; y++) {
      if (y >= cutY + featherPx) break;
      const p = (y * w + x) * 4;
      const a = data[p + 3];
      if (a === 0) continue;
      if (y <= cutY - featherPx * 0.35) {
        data[p + 3] = 0;
        erasedPixels++;
      } else {
        const t = (y - (cutY - featherPx * 0.35)) / (featherPx * 1.35);
        const smooth = Math.max(0, Math.min(1, t));
        const eased = smooth * smooth * (3 - 2 * smooth);
        data[p + 3] = Math.round(a * eased);
      }
    }
  }

  const rightSpan = Math.max(1, w - 1 - holeMaxX);
  for (let x = holeMaxX + 1; x < w; x++) {
    const distOut = x - holeMaxX;
    const normOut = distOut / rightSpan;
    const cutY = rightJoinY + Math.pow(normOut, 1.35) * featherPx * 0.45;
    for (let y = 0; y < h; y++) {
      if (y >= cutY + featherPx) break;
      const p = (y * w + x) * 4;
      const a = data[p + 3];
      if (a === 0) continue;
      if (y <= cutY - featherPx * 0.35) {
        data[p + 3] = 0;
        erasedPixels++;
      } else {
        const t = (y - (cutY - featherPx * 0.35)) / (featherPx * 1.35);
        const smooth = Math.max(0, Math.min(1, t));
        const eased = smooth * smooth * (3 - 2 * smooth);
        data[p + 3] = Math.round(a * eased);
      }
    }
  }

  return erasedPixels > 16;
}

/**
 * Подготавливает прозрачный PNG-спрайт кольца (`ring`) для реалистичной примерки на палец:
 * 1) Очищает полупрозрачный ореол фона при полном сохранении исходного высокого разрешения.
 * 2) Автоматически скрывает верхнюю заднюю полудугу (которая должна проходить за пальцем),
 *    оставляя на 100% цельной переднюю часть с камнями и боковыми плечами по ширине фаланги.
 * 3) Деликатно подчёркивает микроконтраст граней фианитов и металла (без перешарпа).
 * 4) Пересчитывает точные пропорции (aspect) и точку посадки (anchorX, anchorY) по переднему ободку.
 */
export async function autoNormalizeRingSprite(
  inputBlob: Blob
): Promise<{
  blob: Blob;
  width: number;
  height: number;
  aspect: number;
  anchorX: number;
  anchorY: number;
  trimmedBackShank: boolean;
}> {
  const trimmed = await trimTransparentPng(inputBlob, true);
  const bmp = await createImageBitmap(trimmed);
  try {
    const w = bmp.width;
    const h = bmp.height;
    const rawAspect = h / Math.max(1, w);
    if (w < 16 || h < 16) {
      return {
        blob: trimmed,
        width: w,
        height: h,
        aspect: rawAspect,
        anchorX: 0.5,
        anchorY: 0.5,
        trimmedBackShank: false,
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        blob: trimmed,
        width: w,
        height: h,
        aspect: rawAspect,
        anchorX: 0.5,
        anchorY: 0.5,
        trimmedBackShank: false,
      };
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0);
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // 1. Скрываем верхнюю заднюю полудугу, которая в жизни уходит за палец
    const didHideBackArch = maskRingUpperBackArchInPlace(data, w, h);

    // 2. Деликатный локальный микроконтраст граней камней и металла строго внутри силуэта
    //    (компенсирует мягкость масштабирования и сохраняет «каталожную» резкость)
    const origCopy = new Uint8ClampedArray(data);
    const sharpenAmount = 0.28;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = (y * w + x) * 4;
        const a = origCopy[p + 3];
        if (a < 95) continue;

        const up = ((y - 1) * w + x) * 4;
        const dn = ((y + 1) * w + x) * 4;
        const lt = (y * w + (x - 1)) * 4;
        const rt = (y * w + (x + 1)) * 4;
        if (
          origCopy[up + 3] < 95 ||
          origCopy[dn + 3] < 95 ||
          origCopy[lt + 3] < 95 ||
          origCopy[rt + 3] < 95
        ) {
          continue;
        }

        for (let c = 0; c < 3; c++) {
          const center = origCopy[p + c];
          const avgNbr =
            (origCopy[up + c] +
              origCopy[dn + c] +
              origCopy[lt + c] +
              origCopy[rt + c]) *
            0.25;
          const detail = center - avgNbr;
          const tonal = (center - 130) * 1.06 + 130;
          const enhanced = tonal + detail * sharpenAmount;
          data[p + c] = Math.max(0, Math.min(255, Math.round(enhanced)));
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);

    const processedBlob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b || trimmed), 'image/png')
    );

    // После скрытия верхней задней дуги плотно подрезаем освободившийся прозрачный верх,
    // чтобы итоговый спрайт содержал строго переднюю часть с камнями и боковыми плечами
    const finalBlob = didHideBackArch
      ? await trimTransparentPng(processedBlob, false)
      : processedBlob;

    const finalBmp = await createImageBitmap(finalBlob);
    try {
      const fw = finalBmp.width;
      const fh = finalBmp.height;
      const finalAspect = fh / Math.max(1, fw);

      const mCanvas = document.createElement('canvas');
      mCanvas.width = fw;
      mCanvas.height = fh;
      const mCtx = mCanvas.getContext('2d');
      let anchorY = 0.52;
      if (mCtx && fw >= 4 && fh >= 4) {
        mCtx.drawImage(finalBmp, 0, 0);
        const mData = mCtx.getImageData(0, 0, fw, fh).data;
        let sumY = 0;
        let sumW = 0;
        let shoulderSumY = 0;
        let shoulderSumW = 0;
        for (let y = 0; y < fh; y++) {
          for (let x = 0; x < fw; x++) {
            const a = mData[(y * fw + x) * 4 + 3];
            if (a > 40) {
              sumY += y * a;
              sumW += a;
              const rx = x / Math.max(1, fw - 1);
              if (rx <= 0.24 || rx >= 0.76) {
                shoulderSumY += y * a;
                shoulderSumW += a;
              }
            }
          }
        }
        if (sumW > 0) {
          const massY = sumY / sumW / Math.max(1, fh - 1);
          const shoulderY =
            shoulderSumW > 0
              ? shoulderSumY / shoulderSumW / Math.max(1, fh - 1)
              : massY;
          const blendedY = massY * 0.58 + shoulderY * 0.42;
          anchorY = Number(Math.max(0.36, Math.min(0.66, blendedY)).toFixed(3));
        }
      }

      return {
        blob: finalBlob,
        width: fw,
        height: fh,
        aspect: finalAspect,
        anchorX: 0.5,
        anchorY,
        trimmedBackShank: didHideBackArch,
      };
    } finally {
      finalBmp.close();
    }
  } finally {
    bmp.close();
  }
}

const ringNormCache = new Map<string, Promise<NormalizedRingSprite | null>>();

/**
 * Загружает и кеширует нормализованный спрайт кольца по URL (с безопасным fallback
 * через `/api/sprite-proxy` при CORS-ограничениях) — убирает торчащую заднюю дугу
 * 3/4-ракурса на лету для всех существующих и новых колец.
 */
export function normalizeRingSpriteFromUrl(
  url: string
): Promise<NormalizedRingSprite | null> {
  const cached = ringNormCache.get(url);
  if (cached) return cached;

  const job = (async (): Promise<NormalizedRingSprite | null> => {
    try {
      const rawBlob = await fetchSpriteBlobCached(url);
      if (!rawBlob) return null;

      const result = await autoNormalizeRingSprite(rawBlob);
      const blobUrl = URL.createObjectURL(result.blob);
      return {
        ...result,
        blobUrl,
      };
    } catch {
      return null;
    }
  })();

  ringNormCache.set(url, job);
  return job;
}

/**
 * Набор процедурно сгенерированных карт рельефа и PBR-материала из обычного PNG-спрайта кольца
 * (полностью на клиенте через 2D Canvas, без платных внешних API и без ручного 3D-моделирования).
 */
export interface RingReliefMaps {
  /** Исходный чистый RGBA-спрайт (сохраняет альфа-канал всех ажурных прорезей под alphaTest) */
  albedoCanvas: HTMLCanvasElement;
  /** Карта высот / рельефа (используется как bumpMap и displacementMap): камни и грани выше, углубления ниже */
  heightCanvas: HTMLCanvasElement;
  /** Тангенциальная карта нормалей (normalMap) — даёт объёмные блики при повороте пальца */
  normalCanvas: HTMLCanvasElement;
  /** Карта шероховатости (roughnessMap): камни глянцевые (0.08..0.16), металл ~0.22, углубления матовее */
  roughnessCanvas: HTMLCanvasElement;
  /** Карта металличности (metalnessMap): золото/родий ~0.88..0.94, кристаллы фианита ниже для прозрачного блеска */
  metalnessCanvas: HTMLCanvasElement;
  /** Определённый тон металла из пикселей фото (позолота 18K / розовое золото / серебро-родий) */
  detectedMetalTone: Exclude<SpriteMetalTone, 'mixed'>;
  /** Усреднённый цвет металла в формате #RRGGBB для идеального совпадения 3D-шинки с фото */
  metalHex: string;
  /** Отношение высоты боковых плечиков к полной высоте спрайта (0.28..0.88) для реалистичной толщины 3D-шинки */
  shoulderHeightRatio: number;
  /** Соотношение сторон спрайта (height / width) */
  aspect: number;
  width: number;
  height: number;
}

/**
 * Генерирует карты рельефа (Height/Bump, Normal, Roughness, Metalness) прямо на клиенте из
 * вырезанного PNG-спрайта кольца на HTML5 2D Canvas.
 *
 * Принцип работы:
 * 1. Яркие блики камней и выступающие гребни золота получают максимальную высоту (белее на heightMap).
 * 2. Тёмные прорези гравировки и углубления узора — минимальную высоту (темнее).
 * 3. По краям ажурных прорезей (переход альфы 0 -> 255) формируется плавная фаска 3–4px,
 *    чтобы прорезной узор выглядел литым объёмным металлом, а не плоской вырезкой из бумаги.
 * 4. Исходная прозрачность (alpha) сохраняется 1-в-1 в albedoCanvas для чёткого `alphaTest` в Three.js.
 */
export function buildRingReliefMapsFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  maxDim = 1024
): RingReliefMaps {
  const srcW = Math.max(2, sourceCanvas.width);
  const srcH = Math.max(2, sourceCanvas.height);
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * scale));
  const h = Math.max(16, Math.round(srcH * scale));

  // 1. Albedo canvas — сохраняет исходный цвет и прозрачность ажурных прорезей
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d')!;
  aCtx.imageSmoothingEnabled = true;
  aCtx.imageSmoothingQuality = 'high';
  aCtx.drawImage(sourceCanvas, 0, 0, w, h);

  const imgData = aCtx.getImageData(0, 0, w, h);
  const rgba = imgData.data;
  const count = w * h;

  const alphaArr = new Float32Array(count);
  const lumaArr = new Float32Array(count);
  const satArr = new Float32Array(count);
  const gemMask = new Float32Array(count);

  // Параллельно собираем цвет металла и высоту боковых плечиков для 3D-шинки
  let metalR = 0;
  let metalG = 0;
  let metalB = 0;
  let metalW = 0;
  let warmScore = 0;
  let roseScore = 0;
  let coolScore = 0;

  let shoulderMinY = h;
  let shoulderMaxY = 0;
  let shoulderPixels = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const a = rgba[p + 3] / 255;
      alphaArr[idx] = a;
      if (a < 0.08) continue;

      const r = rgba[p] / 255;
      const g = rgba[p + 1] / 255;
      const b = rgba[p + 2] / 255;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const delta = maxC - minC;
      const sat = maxC > 0.001 ? delta / maxC : 0;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      lumaArr[idx] = luma;
      satArr[idx] = sat;

      // Определяем кристаллы/фианиты: как прозрачные белые камни, так и цветные самоцветы
      // (изумруд, розовый фианит, сапфир, рубин) — чтобы цветные камни НЕ получали металлический блеск
      if (luma > 0.72 && sat < 0.18) {
        gemMask[idx] = Math.min(1, ((luma - 0.72) / 0.24) * (1 - sat / 0.22));
      } else if (isColoredGemstoneRgb(rgba[p], rgba[p + 1], rgba[p + 2])) {
        gemMask[idx] = Math.min(1, 0.72 + sat * 0.28);
      }

      // Собираем статистику металлического тона (исключаем глубокие тени и чистые белые блики камней)
      if (a > 0.75 && luma > 0.24 && luma < 0.88 && gemMask[idx] < 0.35) {
        const wSample = a * (0.4 + sat * 1.4);
        metalR += r * wSample;
        metalG += g * wSample;
        metalB += b * wSample;
        metalW += wSample;

        if (r > b + 0.11 && g > b + 0.06) {
          if (r - g > 0.14) roseScore += wSample;
          else warmScore += wSample;
        } else if (delta < 0.11) {
          coolScore += wSample;
        }
      }

      // Измеряем вертикальный профиль плечиков шинки (левые/правые 22% ширины)
      const rx = x / Math.max(1, w - 1);
      if (a > 0.45 && (rx <= 0.22 || rx >= 0.78)) {
        if (y < shoulderMinY) shoulderMinY = y;
        if (y > shoulderMaxY) shoulderMaxY = y;
        shoulderPixels++;
      }
    }
  }

  // 2. Расстояние до ближайшего прозрачного края (для объёмной фаски вокруг ажурных прорезей)
  const edgeBevel = new Float32Array(count);
  const BEVEL_R = Math.max(2, Math.min(5, Math.round(Math.min(w, h) * 0.018)));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (alphaArr[idx] < 0.12) continue;

      let minDist = BEVEL_R + 1;
      const y0 = Math.max(0, y - BEVEL_R);
      const y1 = Math.min(h - 1, y + BEVEL_R);
      const x0 = Math.max(0, x - BEVEL_R);
      const x1 = Math.min(w - 1, x + BEVEL_R);

      for (let ny = y0; ny <= y1; ny++) {
        const dy = ny - y;
        for (let nx = x0; nx <= x1; nx++) {
          if (alphaArr[ny * w + nx] < 0.18) {
            const dx = nx - x;
            const d = Math.hypot(dx, dy);
            if (d < minDist) minDist = d;
          }
        }
      }

      const t = Math.min(1, minDist / BEVEL_R);
      // Гладкая S-кривая фаски: от 0.25 на самой кромке металла до 1.0 внутри узора
      edgeBevel[idx] = 0.25 + 0.75 * (t * t * (3 - 2 * t));
    }
  }

  // 3. Сырая карта высот: яркость металла + локальный микроконтраст граней + подъём камней + фаска прорезей
  const rawHeight = new Float32Array(count);
  for (let y = 0; y < h; y++) {
    const ym1 = Math.max(0, y - 1);
    const yp1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (alphaArr[idx] < 0.12) {
        rawHeight[idx] = 0;
        continue;
      }
      const xm1 = Math.max(0, x - 1);
      const xp1 = Math.min(w - 1, x + 1);

      const cLuma = lumaArr[idx];
      const nbrLuma =
        (lumaArr[ym1 * w + x] +
          lumaArr[yp1 * w + x] +
          lumaArr[y * w + xm1] +
          lumaArr[y * w + xp1]) *
        0.25;
      // Деликатный микроконтраст граней без «вздутия» камней и узора
      const microFacet = Math.max(-0.16, Math.min(0.2, (cLuma - nbrLuma) * 1.05));

      // Едва заметный вертикальный профиль купола (кольцо выглядит изящным и тонким, а не «подушкой»)
      const ny = (y / Math.max(1, h - 1) - 0.5) * 2;
      const dome = Math.max(0.86, 1 - ny * ny * 0.1);

      // Базовая высота: углубления -> ~0.26, полированное золото -> ~0.55..0.74, камни -> ~0.82..0.96
      const baseH = 0.26 + Math.pow(cLuma, 0.94) * 0.46 + microFacet * 0.32 + gemMask[idx] * 0.18;
      rawHeight[idx] = Math.max(0.08, Math.min(1, baseH * edgeBevel[idx] * dome));
    }
  }

  // 4. Лёгкое 3×3 Гауссово сглаживание (чтобы displacementMap не давал «иголок», но сохранял чёткие грани)
  const smoothHeight = new Float32Array(count);
  for (let y = 0; y < h; y++) {
    const ym1 = Math.max(0, y - 1);
    const yp1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (alphaArr[idx] < 0.12) continue;
      const xm1 = Math.max(0, x - 1);
      const xp1 = Math.min(w - 1, x + 1);

      const blur =
        (rawHeight[ym1 * w + xm1] +
          rawHeight[ym1 * w + x] * 2 +
          rawHeight[ym1 * w + xp1] +
          rawHeight[y * w + xm1] * 2 +
          rawHeight[idx] * 4 +
          rawHeight[y * w + xp1] * 2 +
          rawHeight[yp1 * w + xm1] +
          rawHeight[yp1 * w + x] * 2 +
          rawHeight[yp1 * w + xp1]) /
        16;

      // Смешиваем 60% сглаженного объёма и 40% острых граней камней/узора
      smoothHeight[idx] = blur * 0.6 + rawHeight[idx] * 0.4;
    }
  }

  // 5. Собираем выходные Canvas-карты: Height/Bump, Normal (Sobel), Roughness, Metalness
  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;
  const hImg = hCtx.createImageData(w, h);

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = w;
  normalCanvas.height = h;
  const nCtx = normalCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(w, h);

  const roughnessCanvas = document.createElement('canvas');
  roughnessCanvas.width = w;
  roughnessCanvas.height = h;
  const rCtx = roughnessCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(w, h);

  const metalnessCanvas = document.createElement('canvas');
  metalnessCanvas.width = w;
  metalnessCanvas.height = h;
  const mCtx = metalnessCanvas.getContext('2d')!;
  const mImg = mCtx.createImageData(w, h);

  const NORMAL_STRENGTH = 1.45;

  for (let y = 0; y < h; y++) {
    const ym1 = Math.max(0, y - 1);
    const yp1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const a = alphaArr[idx];

      if (a < 0.08) {
        // Нейтральные значения в прозрачных прорезях (саму обрезку сделает alphaTest по albedoCanvas)
        hImg.data[p] = 0;
        hImg.data[p + 1] = 0;
        hImg.data[p + 2] = 0;
        hImg.data[p + 3] = 255;

        nImg.data[p] = 128;
        nImg.data[p + 1] = 128;
        nImg.data[p + 2] = 255;
        nImg.data[p + 3] = 255;

        rImg.data[p] = 110;
        rImg.data[p + 1] = 110;
        rImg.data[p + 2] = 110;
        rImg.data[p + 3] = 255;

        mImg.data[p] = 215;
        mImg.data[p + 1] = 215;
        mImg.data[p + 2] = 215;
        mImg.data[p + 3] = 255;
        continue;
      }

      const hVal = smoothHeight[idx];
      const hByte = Math.max(0, Math.min(255, Math.round(hVal * 255)));
      hImg.data[p] = hByte;
      hImg.data[p + 1] = hByte;
      hImg.data[p + 2] = hByte;
      hImg.data[p + 3] = 255;

      // Тангенциальная нормаль через оператор Собеля (3×3) по карте высот
      const xm1 = Math.max(0, x - 1);
      const xp1 = Math.min(w - 1, x + 1);

      const tl = smoothHeight[ym1 * w + xm1];
      const tc = smoothHeight[ym1 * w + x];
      const tr = smoothHeight[ym1 * w + xp1];
      const ml = smoothHeight[y * w + xm1];
      const mr = smoothHeight[y * w + xp1];
      const bl = smoothHeight[yp1 * w + xm1];
      const bc = smoothHeight[yp1 * w + x];
      const br = smoothHeight[yp1 * w + xp1];

      const dX = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dY = (bl + 2 * bc + br) - (tl + 2 * tc + tr);

      let nx = -dX * NORMAL_STRENGTH;
      let ny = dY * NORMAL_STRENGTH;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      nImg.data[p] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[p + 3] = 255;

      // Roughness: камни очень гладкие (~0.09), выступающее золото (~0.21), углубления узора (~0.52)
      const gem = gemMask[idx];
      const luma = lumaArr[idx];
      const rough = Math.max(
        0.08,
        Math.min(0.62, 0.44 - luma * 0.24 - gem * 0.14 + (1 - hVal) * 0.14)
      );
      const rByte = Math.round(rough * 255);
      rImg.data[p] = rByte;
      rImg.data[p + 1] = rByte;
      rImg.data[p + 2] = rByte;
      rImg.data[p + 3] = 255;

      // Metalness: золотой/родиевый узор высокий (~0.86), а кристальные грани белых и цветных камней —
      // диэлектрик (~0.06), чтобы изумруды/розовые фианиты/кристаллы сохраняли точный каталожный цвет
      const metal = Math.max(0.06, Math.min(0.92, 0.86 - gem * 0.8));
      const mByte = Math.round(metal * 255);
      mImg.data[p] = mByte;
      mImg.data[p + 1] = mByte;
      mImg.data[p + 2] = mByte;
      mImg.data[p + 3] = 255;
    }
  }

  hCtx.putImageData(hImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);

  // Определяем преобладающий оттенок металла и hex-цвет для 3D-шинки
  let detectedMetalTone: Exclude<SpriteMetalTone, 'mixed'> = 'yellow_gold';
  if (coolScore > warmScore * 1.15 && coolScore > roseScore * 1.15) {
    detectedMetalTone = 'silver';
  } else if (roseScore > warmScore * 0.95 && roseScore > coolScore) {
    detectedMetalTone = 'rose_gold';
  }

  const defaultHexByTone: Record<Exclude<SpriteMetalTone, 'mixed'>, [number, number, number]> = {
    yellow_gold: [232, 194, 108],
    rose_gold: [224, 165, 134],
    silver: [218, 224, 232],
  };
  const fallbackRgb = defaultHexByTone[detectedMetalTone];
  let outR = fallbackRgb[0];
  let outG = fallbackRgb[1];
  let outB = fallbackRgb[2];
  if (metalW > 12) {
    // Мягко смешиваем замеренный цвет фото с благородным ювелирным эталоном (без грязных теней)
    const avgR = Math.min(255, (metalR / metalW) * 255 * 1.08);
    const avgG = Math.min(255, (metalG / metalW) * 255 * 1.08);
    const avgB = Math.min(255, (metalB / metalW) * 255 * 1.08);
    outR = Math.round(avgR * 0.55 + fallbackRgb[0] * 0.45);
    outG = Math.round(avgG * 0.55 + fallbackRgb[1] * 0.45);
    outB = Math.round(avgB * 0.55 + fallbackRgb[2] * 0.45);
  }
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  const metalHex = `#${toHex(outR)}${toHex(outG)}${toHex(outB)}`;

  const shoulderHeightRatio =
    shoulderPixels > 8 && shoulderMaxY >= shoulderMinY
      ? Math.max(0.28, Math.min(0.86, (shoulderMaxY - shoulderMinY + 1) / h))
      : 0.56;

  return {
    albedoCanvas,
    heightCanvas,
    normalCanvas,
    roughnessCanvas,
    metalnessCanvas,
    detectedMetalTone,
    metalHex,
    shoulderHeightRatio,
    aspect: h / Math.max(1, w),
    width: w,
    height: h,
  };
}

/**
 * Bracelet-specific PBR relief map generator (Phase 9 Fidelity):
 * - Preserves 100% of original opaque jewelry pixels on `albedoCanvas` (zero color/shape mutation).
 * - Dilates nearest opaque RGB colors into `alpha === 0` pixels so WebGL bilinear & mipmap filtering
 *   never creates dark black halos around gemstones, prongs, or openwork link holes.
 * - Separates faceted white CZs & colored gemstones (dielectric, crisp gloss, raised crown relief)
 *   from polished gold prongs/bars/links (metallic luster & sharp micro-bevel normals).
 */
export function buildBraceletReliefMapsFromCanvas(
  sourceCanvas: HTMLCanvasElement,
  maxDim = 2048,
  options?: { decontaminateWhiteFringe?: boolean; opticalDetailMode?: boolean }
): RingReliefMaps {
  const opticalDetail = Boolean(options?.opticalDetailMode);
  const srcW = Math.max(2, sourceCanvas.width);
  const srcH = Math.max(2, sourceCanvas.height);
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * scale));
  const h = Math.max(16, Math.round(srcH * scale));

  // 1. Albedo canvas — preserves exact native pixel grid when no downscaling is needed,
  //    applies adaptive luminance-only micro-acutance for softly focused macro cutouts,
  //    cleans optional openwork white haze, and bleeds RGB into alpha=0 texels (zero edge halos).
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d')!;
  if (w === srcW && h === srcH) {
    aCtx.imageSmoothingEnabled = false;
    aCtx.drawImage(sourceCanvas, 0, 0);
  } else {
    aCtx.imageSmoothingEnabled = true;
    aCtx.imageSmoothingQuality = 'high';
    aCtx.drawImage(sourceCanvas, 0, 0, w, h);
  }

  const imgData = aCtx.getImageData(0, 0, w, h);
  const rgba = imgData.data;
  if (options?.decontaminateWhiteFringe) {
    decontaminateOpenworkWhiteFringeInPlace(rgba, w, h);
  }
  applyOpticalMicroAcutanceInPlace(
    rgba,
    w,
    h,
    opticalDetail ? { dualScale: true } : undefined
  );
  bleedTransparentRgbEdgesInPlace(rgba, w, h, 3);
  aCtx.putImageData(imgData, 0, 0);

  const count = w * h;
  const alphaArr = new Float32Array(count);
  const lumaArr = new Float32Array(count);
  const satArr = new Float32Array(count);
  const rawGemMask = new Float32Array(count);

  let metalR = 0;
  let metalG = 0;
  let metalB = 0;
  let metalW = 0;
  let warmScore = 0;
  let roseScore = 0;
  let coolScore = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const a = rgba[p + 3] / 255;
      alphaArr[idx] = a;
      if (a < 0.08) continue;

      const r = rgba[p] / 255;
      const g = rgba[p + 1] / 255;
      const b = rgba[p + 2] / 255;
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const delta = maxC - minC;
      const sat = maxC > 0.001 ? delta / maxC : 0;
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;

      lumaArr[idx] = luma;
      satArr[idx] = sat;

      // Classify both bright white CZ facets, neutral mid-tone stone facets, and colored gemstones
      if (luma > 0.66 && sat < 0.2) {
        rawGemMask[idx] = Math.min(1, ((luma - 0.66) / 0.24) * (1 - sat / 0.24));
      } else if (isColoredGemstoneRgb(rgba[p], rgba[p + 1], rgba[p + 2])) {
        rawGemMask[idx] = Math.min(1, 0.78 + sat * 0.22);
      } else if (
        opticalDetail
          ? luma > 0.3 && sat < 0.21
          : luma > 0.44 && sat < 0.11
      ) {
        // Potential shaded interior facet inside a white CZ stone (verified against neighboring bright CZ facets below)
        rawGemMask[idx] = 0.32;
      }

      if (a > 0.75 && luma > 0.22 && luma < 0.88 && rawGemMask[idx] < 0.3) {
        const wSample = a * (0.4 + sat * 1.45);
        metalR += r * wSample;
        metalG += g * wSample;
        metalB += b * wSample;
        metalW += wSample;

        if (r > b + 0.1 && g > b + 0.05) {
          if (r - g > 0.14) roseScore += wSample;
          else warmScore += wSample;
        } else if (delta < 0.11) {
          coolScore += wSample;
        }
      }
    }
  }

  // Promote strictly neutral shaded facets touching bright white CZ facets
  // (1-pass 3x3 default; 2-pass strictly neutral promotion for BP001 prevents dark CZ pavilion facets from turning metallic)
  const gemMask = new Float32Array(count);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - 1);
    const y1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const g0 = rawGemMask[idx];
      if (g0 >= 0.45) {
        gemMask[idx] = g0;
      } else if (g0 > 0.2) {
        const x0 = Math.max(0, x - 1);
        const x1 = Math.min(w - 1, x + 1);
        let maxNbr = 0;
        for (let ny = y0; ny <= y1; ny++) {
          for (let nx = x0; nx <= x1; nx++) {
            const ng = rawGemMask[ny * w + nx];
            if (ng > maxNbr) maxNbr = ng;
          }
        }
        gemMask[idx] = maxNbr > 0.65 ? (opticalDetail ? 0.82 : 0.68) : 0.0;
      }
    }
  }
  if (opticalDetail) {
    const pass2Updates: number[] = [];
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - 1);
      const y1 = Math.min(h - 1, y + 1);
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (gemMask[idx] > 0 || rawGemMask[idx] <= 0.2) continue;
        const x0 = Math.max(0, x - 1);
        const x1 = Math.min(w - 1, x + 1);
        let maxNbr = 0;
        for (let ny = y0; ny <= y1; ny++) {
          for (let nx = x0; nx <= x1; nx++) {
            const ng = gemMask[ny * w + nx];
            if (ng > maxNbr) maxNbr = ng;
          }
        }
        if (maxNbr >= 0.65) pass2Updates.push(idx);
      }
    }
    for (const idx of pass2Updates) {
      gemMask[idx] = 0.72;
    }
  }

  // 2. Subtle edge bevel around outer prongs, settings, and openwork cutouts
  const edgeBevel = new Float32Array(count);
  const BEVEL_R = Math.max(2, Math.min(4, Math.round(Math.min(w, h) * 0.024)));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (alphaArr[idx] < 0.12) continue;

      let minDist = BEVEL_R + 1;
      const y0 = Math.max(0, y - BEVEL_R);
      const y1 = Math.min(h - 1, y + BEVEL_R);
      const x0 = Math.max(0, x - BEVEL_R);
      const x1 = Math.min(w - 1, x + BEVEL_R);

      for (let ny = y0; ny <= y1; ny++) {
        const dy = ny - y;
        for (let nx = x0; nx <= x1; nx++) {
          if (alphaArr[ny * w + nx] < 0.18) {
            const dx = nx - x;
            const d = Math.hypot(dx, dy);
            if (d < minDist) minDist = d;
          }
        }
      }

      const t = Math.min(1, minDist / BEVEL_R);
      edgeBevel[idx] = 0.22 + 0.78 * (t * t * (3 - 2 * t));
    }
  }

  // 3. Sharp micro-facet height map preserving distinct stones, prongs, and gold bar relief
  const rawHeight = new Float32Array(count);
  for (let y = 0; y < h; y++) {
    const ym1 = Math.max(0, y - 1);
    const yp1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (alphaArr[idx] < 0.12) {
        rawHeight[idx] = 0;
        continue;
      }
      const xm1 = Math.max(0, x - 1);
      const xp1 = Math.min(w - 1, x + 1);

      const cLuma = lumaArr[idx];
      const nbrLuma =
        (lumaArr[ym1 * w + x] +
          lumaArr[yp1 * w + x] +
          lumaArr[y * w + xm1] +
          lumaArr[y * w + xp1]) *
        0.25;
      const microFacet = Math.max(-0.22, Math.min(0.28, (cLuma - nbrLuma) * 1.45));

      const ny = (y / Math.max(1, h - 1) - 0.5) * 2;
      const crownProfile = Math.max(0.82, 1 - ny * ny * 0.16);

      // Distinct height tiers: recessed gallery ~0.22, gold prongs/bars ~0.54..0.76, raised stone crowns ~0.84..1.0
      const baseH =
        0.22 +
        Math.pow(cLuma, 0.9) * 0.44 +
        microFacet * 0.42 +
        gemMask[idx] * 0.26;
      rawHeight[idx] = Math.max(0.06, Math.min(1, baseH * edgeBevel[idx] * crownProfile));
    }
  }

  // 4. Preserve 82% crisp stone/prong micro-facets with light 18% smoothing for clean grazing-angle normals
  const smoothHeight = new Float32Array(count);
  for (let y = 0; y < h; y++) {
    const ym1 = Math.max(0, y - 1);
    const yp1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (alphaArr[idx] < 0.12) continue;
      const xm1 = Math.max(0, x - 1);
      const xp1 = Math.min(w - 1, x + 1);

      const blur =
        (rawHeight[ym1 * w + xm1] +
          rawHeight[ym1 * w + x] * 2 +
          rawHeight[ym1 * w + xp1] +
          rawHeight[y * w + xm1] * 2 +
          rawHeight[idx] * 4 +
          rawHeight[y * w + xp1] * 2 +
          rawHeight[yp1 * w + xm1] +
          rawHeight[yp1 * w + x] * 2 +
          rawHeight[yp1 * w + xp1]) /
        16;

      const hSmoothW = opticalDetail ? 0.08 : 0.18;
      smoothHeight[idx] = blur * hSmoothW + rawHeight[idx] * (1 - hSmoothW);
    }
  }

  const heightCanvas = document.createElement('canvas');
  heightCanvas.width = w;
  heightCanvas.height = h;
  const hCtx = heightCanvas.getContext('2d')!;
  const hImg = hCtx.createImageData(w, h);

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = w;
  normalCanvas.height = h;
  const nCtx = normalCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(w, h);

  const roughnessCanvas = document.createElement('canvas');
  roughnessCanvas.width = w;
  roughnessCanvas.height = h;
  const rCtx = roughnessCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(w, h);

  const metalnessCanvas = document.createElement('canvas');
  metalnessCanvas.width = w;
  metalnessCanvas.height = h;
  const mCtx = metalnessCanvas.getContext('2d')!;
  const mImg = mCtx.createImageData(w, h);

  const NORMAL_STRENGTH = opticalDetail ? 2.35 : 1.95;

  for (let y = 0; y < h; y++) {
    const ym1 = Math.max(0, y - 1);
    const yp1 = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = idx * 4;
      const a = alphaArr[idx];

      if (a < 0.08) {
        hImg.data[p] = 0;
        hImg.data[p + 1] = 0;
        hImg.data[p + 2] = 0;
        hImg.data[p + 3] = 255;

        nImg.data[p] = 128;
        nImg.data[p + 1] = 128;
        nImg.data[p + 2] = 255;
        nImg.data[p + 3] = 255;

        rImg.data[p] = 96;
        rImg.data[p + 1] = 96;
        rImg.data[p + 2] = 96;
        rImg.data[p + 3] = 255;

        mImg.data[p] = 224;
        mImg.data[p + 1] = 224;
        mImg.data[p + 2] = 224;
        mImg.data[p + 3] = 255;
        continue;
      }

      const hVal = smoothHeight[idx];
      const hByte = Math.max(0, Math.min(255, Math.round(hVal * 255)));
      hImg.data[p] = hByte;
      hImg.data[p + 1] = hByte;
      hImg.data[p + 2] = hByte;
      hImg.data[p + 3] = 255;

      const xm1 = Math.max(0, x - 1);
      const xp1 = Math.min(w - 1, x + 1);

      const tl = smoothHeight[ym1 * w + xm1];
      const tc = smoothHeight[ym1 * w + x];
      const tr = smoothHeight[ym1 * w + xp1];
      const ml = smoothHeight[y * w + xm1];
      const mr = smoothHeight[y * w + xp1];
      const bl = smoothHeight[yp1 * w + xm1];
      const bc = smoothHeight[yp1 * w + x];
      const br = smoothHeight[yp1 * w + xp1];

      const dX = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dY = (bl + 2 * bc + br) - (tl + 2 * tc + tr);

      let nx = -dX * NORMAL_STRENGTH;
      let ny = dY * NORMAL_STRENGTH;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      nImg.data[p] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[p + 3] = 255;

      // Clear separation: faceted gemstones ultra-glossy (~0.08..0.14), polished gold (~0.20..0.30), recessed settings (~0.48)
      const gem = gemMask[idx];
      const luma = lumaArr[idx];
      const rough = Math.max(
        0.07,
        Math.min(0.56, 0.4 - luma * 0.22 - gem * 0.18 + (1 - hVal) * 0.14)
      );
      const rByte = Math.round(rough * 255);
      rImg.data[p] = rByte;
      rImg.data[p + 1] = rByte;
      rImg.data[p + 2] = rByte;
      rImg.data[p + 3] = 255;

      // Gold settings metallic (~0.90), white & colored gemstones strictly dielectric (~0.04)
      const metal = Math.max(0.04, Math.min(0.94, 0.9 - gem * 0.86));
      const mByte = Math.round(metal * 255);
      mImg.data[p] = mByte;
      mImg.data[p + 1] = mByte;
      mImg.data[p + 2] = mByte;
      mImg.data[p + 3] = 255;
    }
  }

  hCtx.putImageData(hImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  mCtx.putImageData(mImg, 0, 0);

  let detectedMetalTone: Exclude<SpriteMetalTone, 'mixed'> = 'yellow_gold';
  if (coolScore > warmScore * 1.15 && coolScore > roseScore * 1.15) {
    detectedMetalTone = 'silver';
  } else if (roseScore > warmScore * 0.95 && roseScore > coolScore) {
    detectedMetalTone = 'rose_gold';
  }

  const defaultHexByTone: Record<
    Exclude<SpriteMetalTone, 'mixed'>,
    [number, number, number]
  > = {
    yellow_gold: [232, 194, 108],
    rose_gold: [224, 165, 134],
    silver: [218, 224, 232],
  };
  const fallbackRgb = defaultHexByTone[detectedMetalTone];
  let outR = fallbackRgb[0];
  let outG = fallbackRgb[1];
  let outB = fallbackRgb[2];
  if (metalW > 12) {
    const avgR = Math.min(255, (metalR / metalW) * 255 * 1.06);
    const avgG = Math.min(255, (metalG / metalW) * 255 * 1.06);
    const avgB = Math.min(255, (metalB / metalW) * 255 * 1.06);
    outR = Math.round(avgR * 0.65 + fallbackRgb[0] * 0.35);
    outG = Math.round(avgG * 0.65 + fallbackRgb[1] * 0.35);
    outB = Math.round(avgB * 0.65 + fallbackRgb[2] * 0.35);
  }
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  const metalHex = `#${toHex(outR)}${toHex(outG)}${toHex(outB)}`;

  return {
    albedoCanvas,
    heightCanvas,
    normalCanvas,
    roughnessCanvas,
    metalnessCanvas,
    detectedMetalTone,
    metalHex,
    shoulderHeightRatio: 0.68,
    aspect: h / Math.max(1, w),
    width: w,
    height: h,
  };
}

const ringReliefCache = new Map<string, Promise<RingReliefMaps | null>>();

/**
 * Асинхронно загружает вырезанный PNG-спрайт кольца по URL (с CORS/прокси-страховкой)
 * и кеширует сгенерированные на Canvas карты рельефа (Height/Bump, Normal, Roughness, Metalness).
 */
export function generateRingReliefMapsFromUrl(
  url: string,
  maxDim = 1024
): Promise<RingReliefMaps | null> {
  const cacheKey = `${url}|${maxDim}`;
  const existing = ringReliefCache.get(cacheKey);
  if (existing) return existing;

  const job = (async (): Promise<RingReliefMaps | null> => {
    try {
      const blob = await fetchSpriteBlobCached(url);
      if (!blob) return null;

      const bmp = await createImageBitmap(blob);
      try {
        const canvas = document.createElement('canvas');
        canvas.width = bmp.width;
        canvas.height = bmp.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bmp, 0, 0);
        return buildRingReliefMapsFromCanvas(canvas, maxDim);
      } finally {
        bmp.close();
      }
    } catch {
      return null;
    }
  })();

  ringReliefCache.set(cacheKey, job);
  return job;
}

/**
 * Generates a structured SKU in format [КАТЕГОРИЯ]-[ПОКРЫТИЕ]-[МОДЕЛЬ]-[РАЗМЕР].
 */
export function generateAutoSku(params?: {
  category?: string | null;
  coating?: string | null;
  supplierSku?: string | null;
  size?: string | null;
  sizes?: Array<string | null | undefined>;
  existingSkus?: Iterable<string | null | undefined>;
}): string {
  return generateStructuredSku(params);
}

export interface NormalizedChainLengthSprite {
  blobUrl: string;
  width: number;
  height: number;
  aspect: number;
  anchorX: number;
  anchorY: number;
  lengthCm: number;
}

const chainRedrapeCache = new Map<
  string,
  Promise<NormalizedChainLengthSprite | null>
>();

/**
 * Redrapes ANY transparent U-arc chain PNG to match a chosen length's vertical aspect ratio
 * (`targetAspect = height / width`) and 3/4 neck perspective (`neckYaw`) while keeping:
 * 1) Upper-left & upper-right endpoints strictly pinned to the sides of the neck (zero shoulder flare!).
 * 2) Smooth, tear-free continuous vertical drape from 35 cm choker down to 80 cm opera length.
 * 3) Asymmetric 3/4 perspective foreshortening (far side slightly narrower & shaded behind neck).
 * 4) Soft top-tip alpha fade so both upper ends tuck seamlessly behind the neck contour.
 */
export function redrapeChainSpriteFromUrl(
  url: string,
  targetAspect: number,
  lengthCm: number,
  neckYaw = 0,
  apexOffsetX = 0
): Promise<NormalizedChainLengthSprite | null> {
  const clampedAspect = Math.max(0.36, Math.min(2.2, targetAspect));
  const clampedYaw = Math.max(-0.34, Math.min(0.34, Number.isFinite(neckYaw) ? neckYaw : 0));
  const clampedApex = Math.max(
    -0.35,
    Math.min(0.35, Number.isFinite(apexOffsetX) ? apexOffsetX : 0)
  );
  const key = `${url}|${Math.round(clampedAspect * 100)}|${Math.round(clampedYaw * 100)}|${Math.round(clampedApex * 100)}`;
  const cached = chainRedrapeCache.get(key);
  if (cached) return cached;

  const job = (async (): Promise<NormalizedChainLengthSprite | null> => {
    try {
      const blob = await fetchSpriteBlobCached(url);
      if (!blob) return null;

      const bmp = await createImageBitmap(blob);
      let srcCanvas: HTMLCanvasElement;
      try {
        const maxW = 920;
        const scale = Math.min(1, maxW / Math.max(1, bmp.width));
        const w = Math.max(24, Math.round(bmp.width * scale));
        const h = Math.max(24, Math.round(bmp.height * scale));
        srcCanvas = document.createElement('canvas');
        srcCanvas.width = w;
        srcCanvas.height = h;
        const sctx = srcCanvas.getContext('2d');
        if (!sctx) return null;
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(bmp, 0, 0, w, h);
      } finally {
        bmp.close();
      }

      const srcW = srcCanvas.width;
      const srcH = srcCanvas.height;
      const srcAspect = srcH / Math.max(1, srcW);
      const outW = srcW;
      const outH = Math.max(28, Math.round(outW * clampedAspect));
      // Anchor right at the upper neck-wrap line so tips meet both sides of the neck cleanly
      const anchorY = Number(
        Math.max(0.014, Math.min(0.055, 0.028 / Math.max(0.5, clampedAspect))).toFixed(3)
      );

      const sctx = srcCanvas.getContext('2d');
      if (!sctx) return null;
      const srcImg = sctx.getImageData(0, 0, srcW, srcH);
      // Clean any baked-in white/pale-gray background halo around chain links BEFORE warping
      // so catalog sprites blend cleanly onto skin, dark tops, and light tops.
      decontaminateChainSpriteHaloInPlace(srcImg.data, srcW, srcH);
      const srcData = srcImg.data;

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const octx = outCanvas.getContext('2d');
      if (!octx) return null;
      const outImg = octx.createImageData(outW, outH);
      const outData = outImg.data;

      const smoothstep = (edge0: number, edge1: number, x: number): number => {
        const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
        return t * t * (3 - 2 * t);
      };

      const aspectRatioDelta = clampedAspect / Math.max(0.25, srcAspect) - 1;
      // Monotonic natural U/V gravity convergence: keeps upper ends pinned to the neck sides
      // while drawing the lower strands gently inward into a graceful closed U (35-45 cm)
      // or slender V-U drape (50-55+ cm) — never two parallel vertical lines.
      const taperStrength = Math.max(
        0.03,
        Math.min(0.24, 0.03 + Math.max(0, clampedAspect - 0.42) * 0.22)
      );
      // 3/4 neck perspective gamma (kept gentle because `clampedApex` aligns the sternum apex accurately)
      const yawGamma = Math.pow(2, clampedYaw * 0.62);
      // Compact non-stretching neck-wrap tuck feather strictly along the back edge of the neck
      const topFadeEndFrac = Math.max(
        0.024,
        Math.min(0.072, 0.052 / Math.max(0.75, clampedAspect))
      );

      for (let oy = 0; oy < outH; oy++) {
        const yFracRaw = oy / Math.max(1, outH - 1);
        // Reserve a subtle 1.2% bottom margin so the closed bottom links are never clipped
        const yFrac = yFracRaw / 0.988;
        if (yFrac > 1) continue;

        // Smooth centerline shift from 0 at the neck-wrap line (y=0) to `clampedApex` at the jugular notch (y=1)
        const centerU = clampedApex * Math.pow(yFrac, 0.86);
        // Monotonic inward gravity taper toward the closed bottom apex
        const halfWidthMul = Math.max(0.7, 1 - taperStrength * Math.pow(yFrac, 0.84));
        // Upper neck cylinder wrap zone (strongest near y=0 where the chain curves behind the neck)
        const neckWrapZone = Math.pow(Math.max(0, 1 - yFrac), 1.35);
        // Cylindrical foreshortening exponent: compresses/narrows links subtly as they wrap around the neck sides
        const cylExp = 1 + 0.16 * neckWrapZone;

        for (let ox = 0; ox < outW; ox++) {
          const tOut = ox / Math.max(1, outW - 1); // 0..1
          const uRaw = tOut * 2 - 1; // -1..+1

          const uLocal = (uRaw - centerU) / halfWidthMul;
          if (Math.abs(uLocal) > 1.01) continue;

          const uClamped = Math.max(-1, Math.min(1, uLocal));
          const uCyl =
            Math.sign(uClamped) * Math.pow(Math.abs(uClamped), cylExp);

          // Apply smooth 3/4 neck perspective foreshortening (strictly monotonic 0..1 -> 0..1)
          const tCyl = Math.max(0, Math.min(1, uCyl * 0.5 + 0.5));
          const tPersp = Math.pow(tCyl, yawGamma);
          const srcU = tPersp * 2 - 1; // -1..+1
          const fx = tPersp * (srcW - 1);

          // Continuous, tear-free catenary vertical drape mapping:
          // - Outer neck ends (|srcU| -> 1) stay anchored along the neck contour
          // - Center (srcU -> 0) drapes smoothly into a closed natural U/V curve on the décolleté
          const centerWeight = Math.pow(
            Math.max(0, 1 - Math.min(1, Math.abs(srcU)) ** 2),
            0.85
          );
          const farSideMask =
            clampedYaw < 0
              ? Math.max(0, -srcU) * Math.abs(clampedYaw)
              : clampedYaw > 0
                ? Math.max(0, srcU) * Math.abs(clampedYaw)
                : 0;

          // Subtle perspective lift on the receding far side of a 3/4 turned neck
          const perspectiveYNorm = Math.min(
            1,
            yFrac * (1 + farSideMask * 0.09)
          );
          const drapeExponent =
            aspectRatioDelta >= 0
              ? 1 + 0.15 * centerWeight * Math.min(1.3, aspectRatioDelta)
              : Math.max(0.76, 1 + 0.2 * centerWeight * aspectRatioDelta);
          const fy = Math.pow(perspectiveYNorm, drapeExponent) * (srcH - 1);

          if (fy < 0 || fy >= srcH - 1 || fx < 0 || fx >= srcW - 1) continue;

          const x0 = Math.floor(fx);
          const y0 = Math.floor(fy);
          const tx = fx - x0;
          const ty = fy - y0;
          const i00 = (y0 * srcW + x0) * 4;
          const i10 = i00 + 4;
          const i01 = i00 + srcW * 4;
          const i11 = i01 + 4;

          const w00 = (1 - tx) * (1 - ty);
          const w10 = tx * (1 - ty);
          const w01 = (1 - tx) * ty;
          const w11 = tx * ty;

          const a =
            srcData[i00 + 3] * w00 +
            srcData[i10 + 3] * w10 +
            srcData[i01 + 3] * w01 +
            srcData[i11 + 3] * w11;
          if (a < 2) continue;

          // Smooth anatomical fade strictly where the chain tucks behind the back contour of the neck
          const edgeCurvature = 0.88 + 0.42 * Math.pow(Math.min(1, Math.abs(uClamped)), 1.65);
          const topTipFade = smoothstep(0.0, topFadeEndFrac * edgeCurvature, yFrac);
          const finalAlpha = Math.min(255, Math.round(a * topTipFade));
          if (finalAlpha < 2) continue;

          // Subtle cylindrical rim darkening around the neck sides + far-side depth shading
          const cylRimShade =
            1 - 0.13 * neckWrapZone * Math.pow(Math.abs(uClamped), 2.1);
          const tipDepthShade = 0.85 + 0.15 * topTipFade;
          const shadeMul =
            (1 - farSideMask * 0.15) * cylRimShade * tipDepthShade;

          const rPrem =
            srcData[i00] * srcData[i00 + 3] * w00 +
            srcData[i10] * srcData[i10 + 3] * w10 +
            srcData[i01] * srcData[i01 + 3] * w01 +
            srcData[i11] * srcData[i11 + 3] * w11;
          const gPrem =
            srcData[i00 + 1] * srcData[i00 + 3] * w00 +
            srcData[i10 + 1] * srcData[i10 + 3] * w10 +
            srcData[i01 + 1] * srcData[i01 + 3] * w01 +
            srcData[i11 + 1] * srcData[i11 + 3] * w11;
          const bPrem =
            srcData[i00 + 2] * srcData[i00 + 3] * w00 +
            srcData[i10 + 2] * srcData[i10 + 3] * w10 +
            srcData[i01 + 2] * srcData[i01 + 3] * w01 +
            srcData[i11 + 2] * srcData[i11 + 3] * w11;

          const oi = (oy * outW + ox) * 4;
          outData[oi] = Math.min(255, Math.round((rPrem / a) * shadeMul));
          outData[oi + 1] = Math.min(255, Math.round((gPrem / a) * shadeMul));
          outData[oi + 2] = Math.min(255, Math.round((bPrem / a) * shadeMul));
          outData[oi + 3] = finalAlpha;
        }
      }

      octx.putImageData(outImg, 0, 0);
      const outBlob = await new Promise<Blob | null>((resolve) =>
        outCanvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!outBlob) return null;

      return {
        blobUrl: URL.createObjectURL(outBlob),
        width: outW,
        height: outH,
        aspect: outH / Math.max(1, outW),
        anchorX: 0.5,
        anchorY,
        lengthCm,
      };
    } catch {
      return null;
    }
  })();

  chainRedrapeCache.set(key, job);
  return job;
}

export interface AiSpriteGuidanceAnalysis {
  metalPrimaryHex: string;
  metalHighlightHex: string;
  metalShadowHex: string;
  weaveStyle:
    | 'snake'
    | 'curb'
    | 'box'
    | 'anchor'
    | 'rope'
    | 'singapore'
    | 'herringbone'
    | 'figaro';
  linkThicknessMm: number;
  drapeAspect: number;
  hasStones: boolean;
  stoneColorHex: string;
  isCoiledChain: boolean;
  bestCropBox: [number, number, number, number];
  rotationFixDeg: number;
  suggestedAnchor: { x: number; y: number };
  summaryRu: string;
}

function parseHexRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  const m = hex.trim().match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return fallback;
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function mixRgbHex(
  a: [number, number, number],
  b: [number, number, number],
  ratioB: number
): string {
  const r = Math.round(a[0] * (1 - ratioB) + b[0] * ratioB);
  const g = Math.round(a[1] * (1 - ratioB) + b[1] * ratioB);
  const bl = Math.round(a[2] * (1 - ratioB) + b[2] * ratioB);
  const h = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(bl)}`;
}

async function sampleDominantMetalRgb(
  sourceFile: File | Blob
): Promise<[number, number, number] | null> {
  try {
    const bmp = await createImageBitmap(sourceFile);
    try {
      const w = 128;
      const h = 128;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(bmp, 0, 0, w, h);
      const { data } = ctx.getImageData(0, 0, w, h);
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;
      // Focus on central 60% where the jewelry piece typically lies
      for (let y = 24; y < 104; y += 2) {
        for (let x = 24; x < 104; x += 2) {
          const i = (y * w + x) * 4;
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          // Exclude pure white background and deep shadow noise
          if (lum > 236 || lum < 45) continue;
          rSum += r;
          gSum += g;
          bSum += b;
          count++;
        }
      }
      if (count < 20) return null;
      return [
        Math.round(rSum / count),
        Math.round(gSum / count),
        Math.round(bSum / count),
      ];
    } finally {
      bmp.close();
    }
  } catch {
    return null;
  }
}

/**
 * Generates a clean, studio-grade pure-white (`#FFFFFF`) jewelry image guided by
 * server-side AI analysis (`POST /api/admin/generate-sprite`):
 * - For `chain`: renders one crisp, symmetrical U-shaped chain arc on `#FFFFFF`
 *   with ZERO front clasp, zero coils/knots, authentic weave links, and metallic tones
 *   blended from the uploaded product photo + AI coating analysis.
 * - For `ring`, `earrings`, `pendant`, `bracelet`, `brooch`, `cross`, etc.:
 *   extracts the AI-selected front crop box, straightens by `rotationFixDeg`,
 *   and centers onto a clean 1024×1024 `#FFFFFF` studio canvas ready for background removal.
 */
export async function generateGuidedSpriteOnWhite(
  sourceFile: File | Blob,
  category: string,
  analysis: AiSpriteGuidanceAnalysis,
  options?: { widthMm?: number | null }
): Promise<File> {
  const normCat = category.toLowerCase().trim();

  if (normCat === 'chain') {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D unavailable');
    }

    // Pure #FFFFFF background for spotless background removal
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);

    const sampledRgb = await sampleDominantMetalRgb(sourceFile);
    const aiPrimary = parseHexRgb(analysis.metalPrimaryHex, [229, 190, 103]);
    const aiHighlight = parseHexRgb(analysis.metalHighlightHex, [255, 241, 191]);
    const aiShadow = parseHexRgb(analysis.metalShadowHex, [141, 103, 32]);

    // Blend AI coating truth (72%) with real photo color sample (28%) so silver stays crisp silver
    const primaryHex = sampledRgb
      ? mixRgbHex(aiPrimary, sampledRgb, 0.26)
      : analysis.metalPrimaryHex;
    const highlightHex = mixRgbHex(aiHighlight, [255, 255, 255], 0.25);
    const shadowHex = mixRgbHex(aiShadow, [32, 24, 16], 0.14);

    // Symmetrical U-shaped drape geometry (45 cm baseline aspect ~0.86, NO front clasp)
    const arcW = size * 0.78;
    const drapeAspect = Math.max(0.76, Math.min(0.98, analysis.drapeAspect || 0.86));
    const arcH = arcW * drapeAspect;
    const leftX = (size - arcW) * 0.5;
    const topY = size * 0.09;

    const effWidthMm =
      options?.widthMm && options.widthMm > 0
        ? Math.max(0.9, Math.min(8.5, options.widthMm))
        : Math.max(1.0, Math.min(7.5, analysis.linkThicknessMm || 2.0));

    // Visual link stroke thickness calibrated cleanly for 1024px studio sprite
    const strandPx = Math.max(9.5, Math.min(34, 7.5 + effWidthMm * 3.4));

    // Sample smooth symmetrical U-catenary points (t in -1..+1)
    const sampleCount = 340;
    const pts: Array<{ x: number; y: number; tx: number; ty: number; u: number }> = [];
    for (let i = 0; i <= sampleCount; i++) {
      const u = (i / sampleCount) * 2 - 1; // -1 (left neck) -> 0 (center chest) -> +1 (right neck)
      // Gentle neck-hugging U-curve: slightly steeper sides near collar, graceful rounded bottom
      const x = leftX + arcW * (0.5 + 0.5 * u * (1 - 0.045 * (1 - u * u)));
      const y = topY + arcH * (1 - Math.pow(Math.abs(u), 2.15));
      pts.push({ x, y, tx: 0, ty: 0, u });
    }
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[Math.min(pts.length - 1, i + 1)];
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const len = Math.hypot(dx, dy) || 1;
      pts[i].tx = dx / len;
      pts[i].ty = dy / len;
    }

    // Helper: draw continuous cylindrical metallic base core (ideal for snake/herringbone + backing for links)
    const drawBaseCore = (widthMul: number, alpha: number) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Outer dark metallic contour for high-definition contrast against skin
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = shadowHex;
      ctx.lineWidth = strandPx * widthMul * 1.08;
      ctx.stroke();

      // Main metallic body
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = primaryHex;
      ctx.lineWidth = strandPx * widthMul * 0.84;
      ctx.stroke();

      // Specular metallic ridge offset slightly upward toward studio light
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const nx = -p.ty;
        const ny = p.tx;
        const ox = p.x + nx * strandPx * 0.16;
        const oy = p.y + ny * strandPx * 0.16;
        if (idx === 0) ctx.moveTo(ox, oy);
        else ctx.lineTo(ox, oy);
      });
      ctx.strokeStyle = highlightHex;
      ctx.lineWidth = Math.max(2, strandPx * widthMul * 0.28);
      ctx.stroke();
      ctx.restore();
    };

    const weave = analysis.weaveStyle || 'curb';

    if (weave === 'snake' || weave === 'herringbone') {
      // Silky continuous snake/herringbone ribbon with micro chevron reflections
      drawBaseCore(weave === 'herringbone' ? 1.24 : 0.96, 1);

      const stepPx = Math.max(4, strandPx * 0.34);
      let accDist = 0;
      for (let i = 1; i < pts.length; i++) {
        const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        accDist += seg;
        if (accDist < stepPx) continue;
        accDist = 0;
        const p = pts[i];
        const angle = Math.atan2(p.ty, p.tx);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(angle);
        ctx.strokeStyle = i % 2 === 0 ? highlightHex : shadowHex;
        ctx.globalAlpha = i % 2 === 0 ? 0.35 : 0.22;
        ctx.lineWidth = Math.max(1.2, strandPx * 0.09);
        ctx.beginPath();
        const r = strandPx * (weave === 'herringbone' ? 0.56 : 0.42);
        ctx.moveTo(-r * 0.35, -r * 0.82);
        ctx.lineTo(r * 0.35, 0);
        ctx.lineTo(-r * 0.35, r * 0.82);
        ctx.stroke();
        ctx.restore();
      }
    } else {
      // Interlocking 3D jewelry links (curb / anchor / box / rope / singapore / figaro)
      drawBaseCore(0.56, 0.34);

      const linkPitch =
        weave === 'box'
          ? strandPx * 0.92
          : weave === 'rope' || weave === 'singapore'
            ? strandPx * 0.72
            : strandPx * 1.05;

      let accDist = 0;
      let linkIdx = 0;
      for (let i = 1; i < pts.length; i++) {
        const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
        accDist += seg;
        if (accDist < linkPitch) continue;
        accDist -= linkPitch;
        linkIdx++;

        const p = pts[i];
        const angle = Math.atan2(p.ty, p.tx);
        const isLongFigaro = weave === 'figaro' && linkIdx % 4 === 0;
        const rx = strandPx * (isLongFigaro ? 1.15 : weave === 'box' ? 0.55 : 0.74);
        const ry = strandPx * (weave === 'singapore' ? 0.52 : 0.48);

        ctx.save();
        ctx.translate(p.x, p.y);
        const twist =
          weave === 'singapore'
            ? Math.sin(linkIdx * 0.65) * 0.38
            : weave === 'rope'
              ? 0.42
              : weave === 'curb'
                ? 0.22
                : 0;
        ctx.rotate(angle + twist);

        const grad = ctx.createLinearGradient(0, -ry, 0, ry);
        grad.addColorStop(0, highlightHex);
        grad.addColorStop(0.42, primaryHex);
        grad.addColorStop(1, shadowHex);

        ctx.lineWidth = Math.max(2.4, strandPx * 0.26);
        ctx.strokeStyle = grad;
        ctx.beginPath();
        if (weave === 'box') {
          ctx.roundRect(-rx, -ry, rx * 2, ry * 2, Math.max(2, strandPx * 0.14));
        } else {
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        }
        ctx.stroke();

        // Crisp diamond-cut top facet glint
        ctx.strokeStyle = highlightHex;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = Math.max(1.2, strandPx * 0.1);
        ctx.beginPath();
        ctx.ellipse(0, -ry * 0.24, rx * 0.58, ry * 0.24, 0, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();

        ctx.restore();
      }
    }

    // Optional delicate stone stations along the lower U-drape if the product has stones
    if (analysis.hasStones) {
      const stationIndices = [
        Math.round(sampleCount * 0.32),
        Math.round(sampleCount * 0.41),
        Math.round(sampleCount * 0.5),
        Math.round(sampleCount * 0.59),
        Math.round(sampleCount * 0.68),
      ];
      const gemR = Math.max(6, strandPx * 0.62);
      for (const idx of stationIndices) {
        const p = pts[idx];
        if (!p) continue;
        ctx.save();
        ctx.translate(p.x, p.y);
        // Bezel rim
        ctx.fillStyle = primaryHex;
        ctx.beginPath();
        ctx.arc(0, 0, gemR * 1.24, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = shadowHex;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        // Faceted CZ stone
        const gGrad = ctx.createRadialGradient(-gemR * 0.3, -gemR * 0.3, 1, 0, 0, gemR);
        gGrad.addColorStop(0, '#FFFFFF');
        gGrad.addColorStop(0.55, analysis.stoneColorHex || '#F5F9FF');
        gGrad.addColorStop(1, '#BCC6D6');
        ctx.fillStyle = gGrad;
        ctx.beginPath();
        ctx.arc(0, 0, gemR * 0.92, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode chain sprite'))),
        'image/png'
      )
    );
    return new File([blob], 'ai-chain-sprite.png', { type: 'image/png' });
  }

  // Non-chain categories: AI-guided front crop + straightening onto pure #FFFFFF studio canvas
  const bmp = await createImageBitmap(sourceFile);
  try {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const [bx, by, bw, bh] = analysis.bestCropBox || [0.05, 0.05, 0.9, 0.9];
    // Expand crop slightly (6% margin) so jewelry edges are never clipped
    const padX = bw * 0.06;
    const padY = bh * 0.06;
    const sx = Math.max(0, Math.floor((bx - padX) * bmp.width));
    const sy = Math.max(0, Math.floor((by - padY) * bmp.height));
    const sw = Math.max(
      16,
      Math.min(bmp.width - sx, Math.ceil((bw + padX * 2) * bmp.width))
    );
    const sh = Math.max(
      16,
      Math.min(bmp.height - sy, Math.ceil((bh + padY * 2) * bmp.height))
    );

    const fitScale = Math.min((size * 0.84) / sw, (size * 0.84) / sh);
    const dw = sw * fitScale;
    const dh = sh * fitScale;

    ctx.save();
    ctx.translate(size / 2, size / 2);
    if (Math.abs(analysis.rotationFixDeg || 0) >= 1) {
      ctx.rotate(((analysis.rotationFixDeg || 0) * Math.PI) / 180);
    }
    ctx.drawImage(bmp, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();

    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode sprite'))),
        'image/png'
      )
    );
    return new File([blob], `ai-${normCat}-sprite.png`, { type: 'image/png' });
  } finally {
    bmp.close();
  }
}

/**
 * Decodes a base64 image string returned by Gemini image generation into a browser File.
 */
export function base64ImageToFile(
  base64Data: string,
  mimeType = 'image/png',
  fileName = 'ai-sprite.png'
): File {
  const cleanB64 = base64Data.includes(',')
    ? base64Data.slice(base64Data.indexOf(',') + 1)
    : base64Data;
  const binary = atob(cleanB64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], fileName, { type: mimeType || 'image/png' });
}

/**
 * Converts a studio jewelry image on a pure/clean white background (#FFFFFF) — or an already
 * transparent PNG — into a spotless transparent AR sprite with zero white edge halo:
 * 1) If the input already has a transparent border/background, preserves alpha and runs edge defringing.
 * 2) If the perimeter is clean studio white (#FFFFFF), runs border BFS flood-fill + interior pure-white
 *    cutout cleanup (ring arches, earring hoops, chain links) + reverse alpha-compositing un-premultiplication
 *    so gold, rose gold, silver, and stones have zero bright halo on checkerboard or skin ("Модель").
 * 3) If the background is colored/complex, delegates cleanly to `@imgly/background-removal` + halo cleanup.
 */
export async function extractCleanJewelrySpriteFromWhiteBg(
  input: Blob | File,
  options?: { category?: string }
): Promise<{
  blob: Blob;
  method: 'alpha_direct' | 'white_keying' | 'ml_segmentation';
}> {
  const bmp = await createImageBitmap(input);
  try {
    const maxDim = 1400;
    const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const width = Math.max(1, Math.round(bmp.width * scale));
    const height = Math.max(1, Math.round(bmp.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      const cleaned = await trimTransparentPng(input, true);
      return { blob: cleaned, method: 'alpha_direct' };
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, width, height);

    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    const total = width * height;

    // 1. Sample border pixels to detect existing transparency or uniform white studio backdrop
    let borderCount = 0;
    let transparentBorderCount = 0;
    let whiteBorderCount = 0;
    let sumBgR = 0;
    let sumBgG = 0;
    let sumBgB = 0;

    const inspectBorderPixel = (x: number, y: number) => {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      borderCount++;
      if (a < 25) {
        transparentBorderCount++;
        return;
      }
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      if (luma >= 228 && chroma <= 20) {
        whiteBorderCount++;
        sumBgR += r;
        sumBgG += g;
        sumBgB += b;
      }
    };

    const stepX = Math.max(1, Math.floor(width / 120));
    const stepY = Math.max(1, Math.floor(height / 120));
    for (let x = 0; x < width; x += stepX) {
      inspectBorderPixel(x, 0);
      inspectBorderPixel(x, height - 1);
    }
    for (let y = 0; y < height; y += stepY) {
      inspectBorderPixel(0, y);
      inspectBorderPixel(width - 1, y);
    }

    // Already transparent PNG: clean faint edge halo & crop tightly
    if (borderCount > 0 && transparentBorderCount / borderCount >= 0.55) {
      const cleaned = await trimTransparentPng(input, true);
      return { blob: cleaned, method: 'alpha_direct' };
    }

    // Clean studio white background (#FFFFFF) -> exact white-keying + halo decontamination
    if (borderCount > 0 && whiteBorderCount / borderCount >= 0.72) {
      const bgR = whiteBorderCount > 0 ? sumBgR / whiteBorderCount : 255;
      const bgG = whiteBorderCount > 0 ? sumBgG / whiteBorderCount : 255;
      const bgB = whiteBorderCount > 0 ? sumBgB / whiteBorderCount : 255;

      const isBgMask = new Uint8Array(total);
      const queue = new Int32Array(total);
      let qHead = 0;
      let qTail = 0;

      const isExteriorWhiteCandidate = (idx: number): boolean => {
        const i = idx * 4;
        if (data[i + 3] < 25) return true;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
        return luma >= 216 && chroma <= 22 && dist <= 46;
      };

      const trySeed = (x: number, y: number) => {
        const idx = y * width + x;
        if (isBgMask[idx]) return;
        if (isExteriorWhiteCandidate(idx)) {
          isBgMask[idx] = 1;
          queue[qTail++] = idx;
        }
      };

      for (let x = 0; x < width; x++) {
        trySeed(x, 0);
        trySeed(x, height - 1);
      }
      for (let y = 0; y < height; y++) {
        trySeed(0, y);
        trySeed(width - 1, y);
      }

      while (qHead < qTail) {
        const cur = queue[qHead++];
        const cx = cur % width;
        const cy = (cur - cx) / width;
        if (cx > 0) {
          const n = cur - 1;
          if (!isBgMask[n] && isExteriorWhiteCandidate(n)) {
            isBgMask[n] = 1;
            queue[qTail++] = n;
          }
        }
        if (cx + 1 < width) {
          const n = cur + 1;
          if (!isBgMask[n] && isExteriorWhiteCandidate(n)) {
            isBgMask[n] = 1;
            queue[qTail++] = n;
          }
        }
        if (cy > 0) {
          const n = cur - width;
          if (!isBgMask[n] && isExteriorWhiteCandidate(n)) {
            isBgMask[n] = 1;
            queue[qTail++] = n;
          }
        }
        if (cy + 1 < height) {
          const n = cur + width;
          if (!isBgMask[n] && isExteriorWhiteCandidate(n)) {
            isBgMask[n] = 1;
            queue[qTail++] = n;
          }
        }
      }

      // 2. Detect enclosed pure-white background holes (e.g. inside ring arch, earring hoop, chain links, bail)
      const normCat = (options?.category || '').toLowerCase();
      const minHolePixels =
        normCat === 'chain' || normCat === 'chains' ? 8 : 18;
      const visitedHole = new Uint8Array(total);
      const compBuf: number[] = [];

      const isPureInteriorWhite = (idx: number): boolean => {
        if (isBgMask[idx]) return false;
        const i = idx * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        const dist = Math.hypot(r - bgR, g - bgG, b - bgB);
        return luma >= 241 && chroma <= 11 && dist <= 22;
      };

      for (let p = 0; p < total; p++) {
        if (visitedHole[p] || !isPureInteriorWhite(p)) continue;
        compBuf.length = 0;
        let head = 0;
        visitedHole[p] = 1;
        compBuf.push(p);
        while (head < compBuf.length) {
          const cur = compBuf[head++];
          const cx = cur % width;
          const cy = (cur - cx) / width;
          const neighbors = [
            cx > 0 ? cur - 1 : -1,
            cx + 1 < width ? cur + 1 : -1,
            cy > 0 ? cur - width : -1,
            cy + 1 < height ? cur + width : -1,
          ];
          for (const n of neighbors) {
            if (n >= 0 && !visitedHole[n] && isPureInteriorWhite(n)) {
              visitedHole[n] = 1;
              compBuf.push(n);
            }
          }
        }
        if (compBuf.length >= minHolePixels) {
          for (let k = 0; k < compBuf.length; k++) {
            isBgMask[compBuf[k]] = 1;
          }
        }
      }

      // Clear background mask pixels
      for (let p = 0; p < total; p++) {
        if (isBgMask[p]) {
          data[p * 4 + 3] = 0;
        }
      }

      // 3. Soft edge alpha + reverse white-matte color un-premultiplication on 2px boundary touching background
      const distFromBg = new Uint8Array(total);
      distFromBg.fill(255);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const p = y * width + x;
          if (isBgMask[p]) {
            distFromBg[p] = 0;
            continue;
          }
          const touchesBg1 =
            (x > 0 && isBgMask[p - 1]) ||
            (x + 1 < width && isBgMask[p + 1]) ||
            (y > 0 && isBgMask[p - width]) ||
            (y + 1 < height && isBgMask[p + width]);
          if (touchesBg1) {
            distFromBg[p] = 1;
          }
        }
      }
      for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
          const p = y * width + x;
          if (distFromBg[p] !== 255) continue;
          if (
            distFromBg[p - 1] === 1 ||
            distFromBg[p + 1] === 1 ||
            distFromBg[p - width] === 1 ||
            distFromBg[p + width] === 1
          ) {
            distFromBg[p] = 2;
          }
        }
      }

      for (let p = 0; p < total; p++) {
        const ring = distFromBg[p];
        if (ring !== 1 && ring !== 2) continue;
        const i = p * 4;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        const bgDist = Math.hypot(r - bgR, g - bgG, b - bgB);

        // Strong white fringe pixel right on the edge -> compute clean soft alpha & un-matte color
        const lowT = ring === 1 ? 26 : 16;
        const highT = ring === 1 ? 92 : 58;
        if (bgDist < highT && luma > 175) {
          const alphaNorm = Math.max(
            0,
            Math.min(1, (bgDist - lowT) / Math.max(1, highT - lowT))
          );
          if (alphaNorm <= 0.05 || (ring === 1 && luma >= 232 && chroma <= 14)) {
            data[i + 3] = 0;
            continue;
          }
          // Un-premultiply white backdrop from observed edge RGB
          const safeA = Math.max(0.28, alphaNorm);
          const ur = Math.max(0, Math.min(255, Math.round((r - (1 - safeA) * bgR) / safeA)));
          const ug = Math.max(0, Math.min(255, Math.round((g - (1 - safeA) * bgG) / safeA)));
          const ub = Math.max(0, Math.min(255, Math.round((b - (1 - safeA) * bgB) / safeA)));
          data[i] = ur;
          data[i + 1] = ug;
          data[i + 2] = ub;
          data[i + 3] = Math.round(alphaNorm * 255);
        }
      }

      ctx.putImageData(imgData, 0, 0);
      const keyedBlob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((b) => resolve(b || input), 'image/png')
      );
      const cleaned = await trimTransparentPng(keyedBlob, true);
      return { blob: cleaned, method: 'white_keying' };
    }
  } finally {
    bmp.close();
  }

  // Fallback for non-white / complex manual photo: full ML segmentation + halo decontamination
  const noBg = await removeBackgroundFast(input);
  const cleaned = await trimTransparentPng(noBg, true);
  return { blob: cleaned, method: 'ml_segmentation' };
}


