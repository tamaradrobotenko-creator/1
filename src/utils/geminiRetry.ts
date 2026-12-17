export const FRIENDLY_OVERLOAD_MESSAGE =
  'Серверы AI сейчас перегружены. Подождите 15–30 секунд и нажмите «Распознать» ещё раз, или заполните поля вручную ниже.';

export class GeminiRequestError extends Error {
  status: number;
  retryable: boolean;

  constructor(message: string, status = 500, retryable = false) {
    super(message);
    this.name = 'GeminiRequestError';
    this.status = status;
    this.retryable = retryable;
  }
}

export function isRetryableGeminiError(err: unknown): boolean {
  if (err instanceof GeminiRequestError) {
    return err.retryable || err.status === 503 || err.status === 429;
  }
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message)
        : String(err ?? '');

  return /\b(503|429)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|OVERLOADED|high demand|rate limit|temporarily unavailable/i.test(
    raw
  );
}

/**
 * Converts any raw Gemini / HTTP error (including raw JSON payloads like
 * {"error":{"code":503,"message":"..."}}) into clean, user-friendly Russian copy.
 */
export function formatFriendlyGeminiError(err: unknown): string {
  if (isRetryableGeminiError(err)) {
    return FRIENDLY_OVERLOAD_MESSAGE;
  }

  let raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message)
        : String(err ?? '');

  raw = raw.trim();
  if (!raw) {
    return 'Не удалось выполнить запрос к AI. Попробуйте ещё раз или заполните поля вручную ниже.';
  }

  // Never show raw JSON error payloads to the user
  if (raw.startsWith('{') || raw.includes('{"error"')) {
    try {
      const jsonStart = raw.indexOf('{');
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: { code?: number; status?: string; message?: string } | string;
      };
      const inner = parsed?.error;
      if (typeof inner === 'object' && inner !== null) {
        const code = Number(inner.code ?? 0);
        const status = String(inner.status ?? '');
        const msg = String(inner.message ?? '');
        if (
          code === 503 ||
          code === 429 ||
          /UNAVAILABLE|RESOURCE_EXHAUSTED|OVERLOADED/i.test(`${status} ${msg}`)
        ) {
          return FRIENDLY_OVERLOAD_MESSAGE;
        }
        if (
          code === 403 ||
          code === 401 ||
          /PERMISSION_DENIED|API_KEY_INVALID/i.test(`${status} ${msg}`)
        ) {
          return 'Ошибка ключа доступа к Gemini API. Проверьте ключ в Settings > Secrets.';
        }
      }
    } catch {
      // fall through to generic clean message below
    }
    return 'Временная ошибка ответа AI. Попробуйте ещё раз через несколько секунд или заполните поля вручную ниже.';
  }

  if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(raw)) {
    return 'Ошибка ключа доступа к Gemini API. Проверьте ключ в Settings > Secrets.';
  }

  if (/Failed to fetch|NetworkError|Load failed/i.test(raw)) {
    return 'Нет связи с сервером. Проверьте подключение к интернету и попробуйте ещё раз.';
  }

  return raw;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export interface CallGeminiWithRetryOptions {
  /** Retry pauses in milliseconds (default: 2s then 4s -> 2 automatic retries) */
  retryDelaysMs?: number[];
  /** Callback invoked during retry waits so buttons can display live status */
  onStatusChange?: (statusText: string) => void;
}

/**
 * Executes a Gemini API request with up to 2 automatic retries (2s, 4s) on
 * 503 UNAVAILABLE / 429 RESOURCE_EXHAUSTED, switching to a fast fallback model
 * on the final retry and always throwing a clean human-readable Russian error.
 */
export async function callGeminiWithRetry<T>(
  requestFn: (ctx: { attempt: number; useFallback: boolean }) => Promise<T>,
  options: CallGeminiWithRetryOptions = {}
): Promise<T> {
  const retryDelaysMs = options.retryDelaysMs ?? [2000, 4000];
  const maxAttempts = retryDelaysMs.length + 1;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const useFallback = attempt >= retryDelaysMs.length;
    try {
      return await requestFn({ attempt, useFallback });
    } catch (err) {
      lastError = err;
      const canRetry =
        attempt < maxAttempts - 1 && isRetryableGeminiError(err);

      if (!canRetry) {
        throw new Error(formatFriendlyGeminiError(err));
      }

      const delayMs = retryDelaysMs[attempt] ?? 2000;
      options.onStatusChange?.(
        attempt === retryDelaysMs.length - 1
          ? 'Сервер перегружен, повторяю запрос (резервная модель)...'
          : 'Сервер перегружен, повторяю запрос...'
      );
      await sleep(delayMs);
    }
  }

  throw new Error(formatFriendlyGeminiError(lastError));
}
