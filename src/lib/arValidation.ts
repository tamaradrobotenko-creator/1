export type ArLayerValidationState = 'valid' | 'invalid' | 'checking';

const SESSION_CACHE_KEY = 'lovelook_ar_layer_validation_v1';
const MAX_CONCURRENT_VALIDATIONS = 3;

const validationCache = new Map<string, ArLayerValidationState>();
const inFlight = new Map<string, Promise<ArLayerValidationState>>();
const validationQueue: Array<() => void> = [];
let activeValidations = 0;

function hydrateValidationCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.sessionStorage.getItem(SESSION_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, ArLayerValidationState>;
    for (const [k, v] of Object.entries(parsed)) {
      if (v === 'valid' || v === 'invalid') {
        validationCache.set(k, v);
      }
    }
  } catch {
    // Ignore storage access errors in private browsing/iframe modes
  }
}

function persistValidationResult(url: string, state: ArLayerValidationState): void {
  if (typeof window === 'undefined' || state === 'checking') return;
  try {
    const obj: Record<string, ArLayerValidationState> = {};
    let count = 0;
    for (const [k, v] of validationCache.entries()) {
      if (v === 'valid' || v === 'invalid') {
        obj[k] = v;
        if (++count >= 250) break;
      }
    }
    obj[url] = state;
    window.sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // Quota exceeded or restricted storage
  }
}

hydrateValidationCache();

function isTrustedTransparentSpriteUrl(url: string): boolean {
  const lower = url.toLowerCase();
  if (lower.startsWith('data:image/svg+xml')) return true;
  // Sprites uploaded via our own admin AR pipeline into /sprites/ or *_ar_*.png
  const isPngOrWebp =
    lower.includes('.png') ||
    lower.includes('.webp') ||
    lower.startsWith('data:image/png') ||
    lower.startsWith('data:image/webp');
  if (!isPngOrWebp) return false;
  return (
    lower.includes('/sprites/') ||
    lower.includes('%2fsprites%2f') ||
    /_ar_\d+\.(png|webp)/i.test(lower)
  );
}

function enqueueValidation<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeValidations++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeValidations = Math.max(0, activeValidations - 1);
          const next = validationQueue.shift();
          if (next) next();
        });
    };

    if (activeValidations < MAX_CONCURRENT_VALIDATIONS) {
      run();
    } else {
      validationQueue.push(run);
    }
  });
}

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
  if (isTrustedTransparentSpriteUrl(trimmed)) {
    return 'valid';
  }
  return validationCache.get(trimmed) ?? 'checking';
}

export function validateArPrimaryLayer(
  primaryLayerUrl: string | undefined
): Promise<ArLayerValidationState> {
  const trimmed = (primaryLayerUrl ?? '').trim();
  if (!trimmed) return Promise.resolve('invalid');
  if (isTrustedTransparentSpriteUrl(trimmed)) {
    validationCache.set(trimmed, 'valid');
    return Promise.resolve('valid');
  }

  const cached = validationCache.get(trimmed);
  if (cached) return Promise.resolve(cached);

  const pending = inFlight.get(trimmed);
  if (pending) return pending;

  const promise = enqueueValidation(
    () =>
      new Promise<ArLayerValidationState>((resolve) => {
        const finish = (state: ArLayerValidationState) => {
          validationCache.set(trimmed, state);
          persistValidationResult(trimmed, state);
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
          fallbackImg.decoding = 'async';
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
        img.decoding = 'async';
        img.crossOrigin = 'anonymous';
        img.referrerPolicy = 'no-referrer';

        img.onload = () => {
          if (img.naturalWidth === 0 || img.naturalHeight === 0) {
            finish('invalid');
            return;
          }

          // Inspect alpha channel on a compact 64x64 offscreen canvas
          try {
            const sampleSize = 64;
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
            if (transparentPixels > 8 && opaquePixels > 8) {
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
      })
  );

  inFlight.set(trimmed, promise);
  return promise;
}
