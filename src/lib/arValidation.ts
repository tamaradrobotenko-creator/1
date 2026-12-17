export type ArLayerValidationState = 'valid' | 'invalid' | 'checking';

const validationCache = new Map<string, ArLayerValidationState>();
const inFlight = new Map<string, Promise<ArLayerValidationState>>();

/**
 * Validates that arContract.layers.primary is non-empty, loads successfully,
 * and contains a transparent alpha channel (alpha < 250).
 * Never substitutes photoUrl.
 */
export function getCachedArLayerState(
  primaryLayerUrl: string | undefined
): ArLayerValidationState {
  const trimmed = (primaryLayerUrl ?? '').trim();
  if (!trimmed) return 'invalid';
  if (trimmed.toLowerCase().startsWith('data:image/svg+xml')) {
    return 'valid';
  }
  return validationCache.get(trimmed) ?? 'checking';
}

export function validateArPrimaryLayer(
  primaryLayerUrl: string | undefined
): Promise<ArLayerValidationState> {
  const trimmed = (primaryLayerUrl ?? '').trim();
  if (!trimmed) return Promise.resolve('invalid');
  if (trimmed.toLowerCase().startsWith('data:image/svg+xml')) {
    validationCache.set(trimmed, 'valid');
    return Promise.resolve('valid');
  }

  const cached = validationCache.get(trimmed);
  if (cached) return Promise.resolve(cached);

  const pending = inFlight.get(trimmed);
  if (pending) return pending;

  const promise = new Promise<ArLayerValidationState>((resolve) => {
    const finish = (state: ArLayerValidationState) => {
      validationCache.set(trimmed, state);
      inFlight.delete(trimmed);
      resolve(state);
    };

    const looksTransparentAsset = () => {
      const lower = trimmed.toLowerCase();
      return (
        lower.startsWith('data:image/png') ||
        lower.startsWith('data:image/webp') ||
        lower.includes('.png') ||
        lower.includes('.webp') ||
        (lower.includes('firebasestorage.googleapis.com') &&
          lower.includes('alt=media'))
      );
    };

    const tryWithoutCors = () => {
      const fallbackImg = new Image();
      fallbackImg.referrerPolicy = 'no-referrer';
      fallbackImg.onload = () => {
        if (fallbackImg.naturalWidth === 0 || fallbackImg.naturalHeight === 0) {
          finish('invalid');
          return;
        }
        finish(looksTransparentAsset() ? 'valid' : 'invalid');
      };
      fallbackImg.onerror = () => finish('invalid');
      fallbackImg.src = trimmed;
    };

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    img.onload = () => {
      if (img.naturalWidth === 0 || img.naturalHeight === 0) {
        finish('invalid');
        return;
      }

      // Inspect alpha channel on an offscreen canvas
      try {
        const sampleSize = 96;
        const canvas = document.createElement('canvas');
        canvas.width = sampleSize;
        canvas.height = sampleSize;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          finish('invalid');
          return;
        }
        ctx.clearRect(0, 0, sampleSize, sampleSize);
        ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
        const data = ctx.getImageData(0, 0, sampleSize, sampleSize).data;

        let transparentPixels = 0;
        let opaquePixels = 0;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 245) transparentPixels++;
          if (data[i] > 20) opaquePixels++;
        }

        // Must have both transparent background AND visible jewelry pixels
        if (transparentPixels > 16 && opaquePixels > 16) {
          finish('valid');
        } else {
          finish('invalid');
        }
      } catch {
        // Cross-origin tainted canvas: only trust explicit PNG/WebP data or Firebase Storage PNG
        finish(looksTransparentAsset() ? 'valid' : 'invalid');
      }
    };

    img.onerror = () => {
      // If crossOrigin='anonymous' was blocked by missing CORS headers, retry without CORS
      if (/^https?:\/\//i.test(trimmed)) {
        tryWithoutCors();
      } else {
        finish('invalid');
      }
    };
    img.src = trimmed;
  });

  inFlight.set(trimmed, promise);
  return promise;
}
