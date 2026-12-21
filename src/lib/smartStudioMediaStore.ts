/**
 * Durable media storage and deterministic byte-level content hashing
 * for LoveLook Smart Product Studio V9.1 drafts and AR approval stability.
 *
 * - Persists local images in IndexedDB so drafts survive full page reloads
 *   without ever depending on temporary browser blob: URLs.
 * - Computes SHA-256 content fingerprints over raw image bytes so AR approval
 *   remains valid when temporary data:/idb:// references are uploaded to
 *   permanent Supabase Storage https:// URLs without altering image pixels.
 */

export interface StoredDraftMediaEntry {
  ref: string;
  draftId: string;
  slot: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  contentHash: string;
  updatedAt: string;
}

const IDB_DB_NAME = 'lovelook_studio_media_v9';
const IDB_STORE_NAME = 'media';
const IDB_VERSION = 1;

// In-memory cache & fallback (used automatically in Node tests or restricted environments)
const memoryMediaStore = new Map<string, StoredDraftMediaEntry>();

export function isDurableHttpUrl(raw: unknown): boolean {
  const val = String(raw || '').trim();
  if (!val) return false;
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isIdbMediaRef(raw: unknown): boolean {
  return typeof raw === 'string' && raw.startsWith('idb://');
}

export function isEphemeralMediaUrl(raw: unknown): boolean {
  const val = String(raw || '').trim().toLowerCase();
  return val.startsWith('blob:') || val.startsWith('data:') || val.startsWith('idb://');
}

export function makeIdbMediaRef(draftId: string, slot: string): string {
  const safeDraft = draftId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeSlot = slot.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `idb://${safeDraft}/${safeSlot}`;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Deterministic 64-bit FNV-1a fallback when SubtleCrypto is unavailable.
 */
function fallbackHashBytes(bytes: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= bytes[bytes.length - 1 - i];
    h2 = Math.imul(h2, 0x01000193);
  }
  return `fnv64:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}:${bytes.length}`;
}

export async function computeBytesContentHash(bytes: Uint8Array): Promise<string> {
  if (!bytes || bytes.byteLength === 0) return '';
  try {
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const digest = await subtle.digest('SHA-256', copy.buffer);
      return `sha256:${bytesToHex(new Uint8Array(digest))}`;
    }
  } catch {
    // fall through to deterministic hash
  }
  return fallbackHashBytes(bytes);
}

export function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mimeType: string } {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) {
    return { bytes: new Uint8Array(0), mimeType: 'application/octet-stream' };
  }
  const header = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const mimeMatch = header.match(/data:([^;]+)/i);
  const mimeType = mimeMatch?.[1] || 'image/png';
  const isBase64 = /;base64/i.test(header);

  if (!isBase64) {
    const decoded = decodeURIComponent(payload);
    const bytes = new Uint8Array(decoded.length);
    for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
    return { bytes, mimeType };
  }

  if (typeof atob === 'function') {
    const bin = atob(payload);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { bytes, mimeType };
  }

  // Node.js fallback
  const buf = Buffer.from(payload, 'base64');
  return { bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength), mimeType };
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const { bytes, mimeType } = dataUrlToBytes(dataUrl);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer], { type: mimeType });
}

export function dataUrlToFile(dataUrl: string, fileName = 'image.png'): File {
  const blob = dataUrlToBlob(dataUrl);
  return new File([blob], fileName, { type: blob.type || 'image/png' });
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => {
        if (typeof fr.result === 'string') resolve(fr.result);
        else reject(new Error('Failed to read blob as data URL'));
      };
      fr.onerror = () => reject(fr.error || new Error('FileReader error'));
      fr.readAsDataURL(blob);
    });
  }
  const ab = await blob.arrayBuffer();
  const b64 = Buffer.from(ab).toString('base64');
  return `data:${blob.type || 'application/octet-stream'};base64,${b64}`;
}

export async function computeDataUrlContentHash(dataUrl: string): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:')) return '';
  const { bytes } = dataUrlToBytes(dataUrl);
  return computeBytesContentHash(bytes);
}

export async function computeBlobContentHash(blob: Blob): Promise<string> {
  const ab = await blob.arrayBuffer();
  return computeBytesContentHash(new Uint8Array(ab));
}

/**
 * Computes a deterministic content fingerprint for any media reference:
 * - data: URL -> SHA-256 of decoded bytes
 * - idb:// ref -> stored contentHash from IndexedDB (or hashes stored dataUrl)
 * - blob: URL -> fetches blob and hashes raw bytes
 * - http(s):// URL -> fetches bytes if CORS allows; otherwise deterministic url: hash
 */
export async function computeMediaContentHash(src: string): Promise<string> {
  const trimmed = String(src || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) {
    return computeDataUrlContentHash(trimmed);
  }
  if (isIdbMediaRef(trimmed)) {
    const entry = await resolveDraftMediaRef(trimmed);
    if (!entry) return '';
    if (entry.contentHash) return entry.contentHash;
    return computeDataUrlContentHash(entry.dataUrl);
  }
  if (trimmed.startsWith('blob:')) {
    try {
      const res = await fetch(trimmed);
      if (res.ok) {
        const blob = await res.blob();
        return computeBlobContentHash(blob);
      }
    } catch {
      return '';
    }
    return '';
  }
  if (isDurableHttpUrl(trimmed)) {
    try {
      const res = await fetch(trimmed, { mode: 'cors' });
      if (res.ok) {
        const ab = await res.arrayBuffer();
        if (ab.byteLength > 0) {
          return computeBytesContentHash(new Uint8Array(ab));
        }
      }
    } catch {
      // Fall back to deterministic URL digest for CORS-restricted legacy CDN URLs
    }
    const encoder = new TextEncoder();
    const urlHash = await computeBytesContentHash(encoder.encode(trimmed));
    return `url:${urlHash}`;
  }
  return '';
}

function hasIndexedDb(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.indexedDB !== 'undefined';
}

function openMediaDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = globalThis.indexedDB.open(IDB_DB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
          const store = db.createObjectStore(IDB_STORE_NAME, { keyPath: 'ref' });
          store.createIndex('draftId', 'draftId', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function storeDraftMedia(params: {
  draftId: string;
  slot: string;
  dataUrl: string;
  fileName?: string;
  mimeType?: string;
  contentHash?: string;
}): Promise<{ ref: string; contentHash: string; dataUrl: string }> {
  const ref = makeIdbMediaRef(params.draftId, params.slot);
  const { mimeType: parsedMime } = dataUrlToBytes(params.dataUrl);
  const contentHash =
    params.contentHash || (await computeDataUrlContentHash(params.dataUrl));

  const entry: StoredDraftMediaEntry = {
    ref,
    draftId: params.draftId,
    slot: params.slot,
    fileName: params.fileName || `${params.slot}.png`,
    mimeType: params.mimeType || parsedMime || 'image/png',
    dataUrl: params.dataUrl,
    contentHash,
    updatedAt: new Date().toISOString(),
  };

  memoryMediaStore.set(ref, entry);

  const db = await openMediaDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        tx.objectStore(IDB_STORE_NAME).put(entry);
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  }

  return { ref, contentHash, dataUrl: entry.dataUrl };
}

export async function storeDraftMediaFromBlob(params: {
  draftId: string;
  slot: string;
  blob: Blob;
  fileName?: string;
}): Promise<{ ref: string; contentHash: string; dataUrl: string }> {
  const [dataUrl, contentHash] = await Promise.all([
    blobToDataUrl(params.blob),
    computeBlobContentHash(params.blob),
  ]);
  return storeDraftMedia({
    draftId: params.draftId,
    slot: params.slot,
    dataUrl,
    fileName: params.fileName,
    mimeType: params.blob.type || 'image/png',
    contentHash,
  });
}

export async function resolveDraftMediaRef(
  ref: string
): Promise<StoredDraftMediaEntry | null> {
  const trimmed = String(ref || '').trim();
  if (!isIdbMediaRef(trimmed)) return null;

  const cached = memoryMediaStore.get(trimmed);
  if (cached) return cached;

  const db = await openMediaDb();
  if (!db) return null;

  return new Promise<StoredDraftMediaEntry | null>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readonly');
      const req = tx.objectStore(IDB_STORE_NAME).get(trimmed);
      req.onsuccess = () => {
        const result = (req.result as StoredDraftMediaEntry | undefined) || null;
        if (result) memoryMediaStore.set(trimmed, result);
        db.close();
        resolve(result);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteDraftMediaByDraftId(draftId: string): Promise<void> {
  if (!draftId) return;
  for (const [key, val] of memoryMediaStore.entries()) {
    if (val.draftId === draftId) memoryMediaStore.delete(key);
  }

  const db = await openMediaDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
      const store = tx.objectStore(IDB_STORE_NAME);
      const index = store.index('draftId');
      const req = index.openCursor(IDBKeyRange.only(draftId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

/**
 * Clears only the in-memory cache (useful to simulate browser reload in tests
 * or free RAM while keeping IndexedDB untouched).
 */
export function clearDraftMediaMemoryCache(): void {
  memoryMediaStore.clear();
}

export function getInMemoryDraftMediaSnapshot(): Record<string, StoredDraftMediaEntry> {
  const out: Record<string, StoredDraftMediaEntry> = {};
  for (const [k, v] of memoryMediaStore.entries()) {
    out[k] = v;
  }
  return out;
}

export function restoreInMemoryDraftMediaSnapshot(
  snapshot: Record<string, StoredDraftMediaEntry>
): void {
  memoryMediaStore.clear();
  for (const [k, v] of Object.entries(snapshot)) {
    memoryMediaStore.set(k, v);
  }
}
