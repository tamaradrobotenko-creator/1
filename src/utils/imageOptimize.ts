/**
 * Asynchronous, non-blocking client-side image optimizer for LoveLook admin uploads.
 * Resizes large camera photos (up to 1600px) and compresses JPEG/WebP via
 * OffscreenCanvas or yielded HTMLCanvasElement so the admin form never freezes.
 */

export interface OptimizedImageResult {
  file: File;
  blob: Blob;
  width: number;
  height: number;
  originalBytes: number;
  optimizedBytes: number;
  wasOptimized: boolean;
}

function nextBrowserFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && window.requestAnimationFrame) {
      window.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

export function formatBytesShort(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function optimizeProductImageAsync(
  inputFile: File,
  options?: {
    maxDimension?: number;
    quality?: number;
  }
): Promise<OptimizedImageResult> {
  const maxDimension = options?.maxDimension ?? 1600;
  const quality = options?.quality ?? 0.86;
  const originalBytes = inputFile.size;

  // Yield before decoding so UI progress badges paint immediately
  await nextBrowserFrame();

  if (typeof createImageBitmap !== 'function') {
    return {
      file: inputFile,
      blob: inputFile,
      width: 0,
      height: 0,
      originalBytes,
      optimizedBytes: originalBytes,
      wasOptimized: false,
    };
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(inputFile);
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    const scale = Math.min(1, maxDimension / Math.max(1, srcW, srcH));
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const isPng =
      inputFile.type === 'image/png' ||
      inputFile.name.toLowerCase().endsWith('.png');

    // Skip re-encoding if already small and within bounds
    if (scale >= 1 && originalBytes <= 450 * 1024) {
      return {
        file: inputFile,
        blob: inputFile,
        width: srcW,
        height: srcH,
        originalBytes,
        optimizedBytes: originalBytes,
        wasOptimized: false,
      };
    }

    await nextBrowserFrame();

    const targetMime = isPng ? 'image/png' : 'image/jpeg';
    let blob: Blob | null = null;

    if (typeof OffscreenCanvas !== 'undefined') {
      const offscreen = new OffscreenCanvas(dstW, dstH);
      const ctx = offscreen.getContext('2d');
      if (ctx) {
        if (!isPng) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, dstW, dstH);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, dstW, dstH);
        blob = await offscreen.convertToBlob({
          type: targetMime,
          quality: isPng ? undefined : quality,
        });
      }
    }

    if (!blob && typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        if (!isPng) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, dstW, dstH);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, dstW, dstH);
        blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, targetMime, isPng ? undefined : quality)
        );
      }
    }

    // Keep original if compression did not reduce size (and no resize was needed)
    if (!blob || (scale >= 1 && blob.size >= originalBytes)) {
      return {
        file: inputFile,
        blob: inputFile,
        width: srcW,
        height: srcH,
        originalBytes,
        optimizedBytes: originalBytes,
        wasOptimized: false,
      };
    }

    const baseName = inputFile.name.replace(/\.[^.]+$/, '') || 'photo';
    const nextExt = isPng ? 'png' : 'jpg';
    const optimizedFile = new File([blob], `${baseName}.${nextExt}`, {
      type: targetMime,
      lastModified: Date.now(),
    });

    return {
      file: optimizedFile,
      blob,
      width: dstW,
      height: dstH,
      originalBytes,
      optimizedBytes: blob.size,
      wasOptimized: true,
    };
  } catch {
    return {
      file: inputFile,
      blob: inputFile,
      width: 0,
      height: 0,
      originalBytes,
      optimizedBytes: originalBytes,
      wasOptimized: false,
    };
  } finally {
    bitmap?.close();
  }
}

export function createStableUuid(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
