import { SUPABASE_MEDIA_BUCKET, supabase } from './supabase';
import {
  filterProductGalleryImages,
  MAX_DISPLAY_PHOTOS,
} from './supabaseCatalogMapper';

const LOCAL_GALLERY_STORAGE_KEY = 'lovelook_product_galleries_v1';

interface GalleryManifestPayload {
  images: string[];
  updatedAt: number;
}

function readLocalGalleryMap(): Record<string, string[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_GALLERY_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, string[]>;
  } catch {
    return {};
  }
}

function writeLocalGalleryMap(map: Record<string, string[]>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_GALLERY_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota / private mode errors
  }
}

export function getLocalProductGallery(productId: string): string[] | null {
  if (!productId) return null;
  const map = readLocalGalleryMap();
  const entry = map[productId];
  if (!Array.isArray(entry)) return null;
  return entry
    .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    .slice(0, MAX_DISPLAY_PHOTOS);
}

export function saveLocalProductGallery(
  productId: string,
  urls: string[]
): void {
  if (!productId) return;
  const clean = urls
    .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    .slice(0, MAX_DISPLAY_PHOTOS);
  const map = readLocalGalleryMap();
  map[productId] = clean;
  writeLocalGalleryMap(map);
}

function getGalleryManifestPath(productId: string): string {
  const safeId = productId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `galleries/${safeId}.json`;
}

export async function saveCloudGalleryManifest(
  productId: string,
  urls: string[]
): Promise<{ ok: boolean; error?: string }> {
  const clean = urls
    .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
    .slice(0, MAX_DISPLAY_PHOTOS);

  saveLocalProductGallery(productId, clean);

  try {
    const payload: GalleryManifestPayload = {
      images: clean,
      updatedAt: Date.now(),
    };
    const blob = new Blob([JSON.stringify(payload)], {
      type: 'application/json',
    });
    const { error } = await supabase.storage
      .from(SUPABASE_MEDIA_BUCKET)
      .upload(getGalleryManifestPath(productId), blob, {
        contentType: 'application/json',
        cacheControl: '60',
        upsert: true,
      });

    if (error) {
      return { ok: false, error: error.message || String(error) };
    }
    return { ok: true };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchCloudGalleryManifest(
  productId: string
): Promise<string[] | null> {
  if (!productId) return null;
  try {
    const { data } = supabase.storage
      .from(SUPABASE_MEDIA_BUCKET)
      .getPublicUrl(getGalleryManifestPath(productId));
    const url = data?.publicUrl;
    if (!url) return null;

    const resp = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) return null;
    const parsed = (await resp.json()) as Partial<GalleryManifestPayload>;
    if (!Array.isArray(parsed?.images)) return null;

    const clean = parsed.images
      .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      .slice(0, MAX_DISPLAY_PHOTOS);
    saveLocalProductGallery(productId, clean);
    return clean;
  } catch {
    return null;
  }
}

export function resolveProductGalleryUrls(params: {
  productId: string;
  primaryPhotoUrl?: string | null;
  dbGalleryImages?: string[] | null;
  cloudFallbackUrls?: string[] | null;
  tryOnUrls?: Array<string | null | undefined>;
}): string[] {
  const hasDbArray =
    Array.isArray(params.dbGalleryImages) && params.dbGalleryImages.length > 0;
  const fallbackSource = hasDbArray
    ? params.dbGalleryImages
    : params.cloudFallbackUrls !== undefined && params.cloudFallbackUrls !== null
      ? params.cloudFallbackUrls
      : getLocalProductGallery(params.productId);

  return filterProductGalleryImages({
    primaryPhotoUrl: params.primaryPhotoUrl,
    galleryImages: fallbackSource,
    tryOnUrls: params.tryOnUrls,
    maxPhotos: MAX_DISPLAY_PHOTOS,
  });
}
