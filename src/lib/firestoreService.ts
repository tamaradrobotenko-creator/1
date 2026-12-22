import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ArContractV2,
  AppLanguage,
  CarrierType,
  CartDocItem,
  CatalogProduct,
  CustomButton,
  DeliveryMethod,
  GemstoneType,
  MetalType,
  OrderDoc,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  PickupLocation,
  ProductCategory,
  StorefrontConfig,
  StorefrontGroup,
  UserProfileDoc,
} from '../types/jewelry';
import { auth, db, googleProvider } from './firebase';

export const ADMIN_EMAIL = 'tamaradrobotenko@gmail.com';

export const DEFAULT_STOREFRONT_GROUPS: StorefrontGroup[] = [
  {
    id: 'group_earrings',
    title: 'Серьги',
    builtInCategory: 'EARRINGS',
    visible: true,
    isBuiltIn: true,
    sortOrder: 0,
  },
  {
    id: 'group_rings',
    title: 'Кольца',
    builtInCategory: 'RINGS',
    visible: true,
    isBuiltIn: true,
    sortOrder: 1,
  },
  {
    id: 'group_bracelets',
    title: 'Браслеты',
    builtInCategory: 'BRACELETS',
    visible: true,
    isBuiltIn: true,
    sortOrder: 2,
  },
  {
    id: 'group_chains',
    title: 'Цепочки',
    builtInCategory: 'CHAINS',
    visible: true,
    isBuiltIn: true,
    sortOrder: 3,
  },
  {
    id: 'group_pendants',
    title: 'Кулоны',
    builtInCategory: 'PENDANTS',
    visible: true,
    isBuiltIn: true,
    sortOrder: 4,
  },
  {
    id: 'group_brooch',
    title: 'Брошки',
    builtInCategory: null,
    visible: true,
    isBuiltIn: false,
    sortOrder: 5,
  },
];

export const DEFAULT_STOREFRONT_CONFIG: StorefrontConfig = {
  groups: DEFAULT_STOREFRONT_GROUPS,
  hiddenButtonKeys: [],
  customButtons: [],
};

function toMillis(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val instanceof Timestamp) return val.toMillis();
  if (
    val &&
    typeof val === 'object' &&
    'seconds' in val &&
    typeof (val as { seconds: unknown }).seconds === 'number'
  ) {
    return (val as { seconds: number }).seconds * 1000;
  }
  return Date.now();
}

export function createDefaultArContract(
  category: ProductCategory,
  overrides?: Partial<ArContractV2>
): ArContractV2 {
  const isNeck = category === 'CHAINS' || category === 'PENDANTS';
  const isWrist = category === 'BRACELETS';
  const isRing = category === 'RINGS';
  const isEar = category === 'EARRINGS';

  const base: ArContractV2 = {
    sizeMm: {
      width: isEar ? 18 : isRing ? 20 : isWrist ? 62 : 42,
      height: isEar ? 32 : isRing ? 22 : isWrist ? 24 : 48,
    },
    source: {
      captureType: 'studio_cutout',
      needsWarp: false,
      warpMode: isNeck
        ? 'neck_curve'
        : isWrist
          ? 'wrist_wrap'
          : isRing
            ? 'finger_wrap'
            : 'none',
    },
    layers: {
      primary: '',
      secondary: '',
      back: '',
      specularMask: '',
    },
    anchors: {
      attachPoint: { x: 0.5, y: isEar ? 0.12 : 0.5 },
      pivotPoint: { x: 0.5, y: isEar ? 0.12 : 0.5 },
    },
    occlusion: {
      mode: isNeck
        ? 'neck_edges'
        : isEar
          ? 'ear_lobe'
          : isRing
            ? 'finger_3d'
            : 'none',
      edgeFade: isNeck ? 0.18 : 0.1,
      applyToSecondary: false,
    },
    physics: {
      enabled: isEar || category === 'PENDANTS',
      mode: isEar || category === 'PENDANTS' ? 'PENDULUM' : 'RIGID',
      stiffness: 18,
      damping: 4.5,
      gravityScale: 1,
      maxSwingDeg: 18,
    },
    optics: {
      brightness: 1,
      contrast: 1.04,
      saturation: 1.02,
      specularIntensity: 0.35,
      shadowOpacity: 0.35,
    },
    categoryConfig: {
      chainLengthCm: category === 'CHAINS' ? 45 : 0,
      defaultFinger: isRing ? 'ring' : '',
      splitMode: 'none',
      cutYFraction: 0.5,
      earringStyle: isEar ? 'drop' : '',
    },
    fitOffset: {
      x: 0,
      y: 0,
      scale: 1,
      rotationDeg: 0,
    },
    status: 'READY',
  };

  if (!overrides) return base;

  const merged: ArContractV2 = {
    sizeMm: { ...base.sizeMm, ...(overrides.sizeMm ?? {}) },
    source: { ...base.source, ...(overrides.source ?? {}) },
    layers: { ...base.layers, ...(overrides.layers ?? {}) },
    anchors: {
      attachPoint: {
        ...base.anchors.attachPoint,
        ...(overrides.anchors?.attachPoint ?? {}),
      },
      pivotPoint: {
        ...base.anchors.pivotPoint,
        ...(overrides.anchors?.pivotPoint ?? {}),
      },
    },
    occlusion: { ...base.occlusion, ...(overrides.occlusion ?? {}) },
    physics: { ...base.physics, ...(overrides.physics ?? {}) },
    optics: { ...base.optics, ...(overrides.optics ?? {}) },
    categoryConfig: {
      ...base.categoryConfig,
      ...(overrides.categoryConfig ?? {}),
    },
    fitOffset: { ...base.fitOffset, ...(overrides.fitOffset ?? {}) },
    status: overrides.status ?? base.status,
  };

  // Enforce: applyToSecondary is ALWAYS false for neck_edges
  if (merged.occlusion.mode === 'neck_edges') {
    merged.occlusion.applyToSecondary = false;
  }

  return merged;
}

function normalizeCategory(raw: unknown): ProductCategory {
  const s = String(raw ?? 'RINGS').toUpperCase();
  if (
    s === 'EARRINGS' ||
    s === 'RINGS' ||
    s === 'BRACELETS' ||
    s === 'CHAINS' ||
    s === 'PENDANTS'
  ) {
    return s;
  }
  if (s.includes('EAR')) return 'EARRINGS';
  if (s.includes('BRAC')) return 'BRACELETS';
  if (s.includes('CHAIN') || s.includes('NECK')) return 'CHAINS';
  if (s.includes('PEND')) return 'PENDANTS';
  return 'RINGS';
}

function normalizeMetal(raw: unknown): MetalType {
  const s = String(raw ?? 'YELLOW_GOLD_585').toUpperCase();
  if (
    s === 'YELLOW_GOLD_585' ||
    s === 'ROSE_GOLD_585' ||
    s === 'WHITE_GOLD_750' ||
    s === 'SILVER_925' ||
    s === 'PLATINUM_950'
  ) {
    return s;
  }
  return 'YELLOW_GOLD_585';
}

function normalizeGemstone(raw: unknown): GemstoneType {
  const s = String(raw ?? 'NONE').toUpperCase();
  if (
    s === 'DIAMOND' ||
    s === 'EMERALD' ||
    s === 'SAPPHIRE' ||
    s === 'RUBY' ||
    s === 'PEARL' ||
    s === 'CITRINE' ||
    s === 'NONE'
  ) {
    return s;
  }
  return 'NONE';
}

export function normalizeProductDoc(
  id: string,
  raw: Record<string, unknown>
): CatalogProduct {
  const category = normalizeCategory(raw.category);
  const defaultMetal = normalizeMetal(raw.defaultMetal);
  const rawAr = (raw.arContract ?? {}) as Partial<ArContractV2>;
  const arContract = createDefaultArContract(category, rawAr);

  const oldPriceVal =
    raw.oldPriceUah !== undefined &&
    raw.oldPriceUah !== null &&
    Number(raw.oldPriceUah) > 0
      ? Math.round(Number(raw.oldPriceUah))
      : undefined;

  const nameRu =
    typeof raw.nameRu === 'string' && raw.nameRu.trim()
      ? raw.nameRu.trim()
      : typeof raw.name_ru === 'string' && raw.name_ru.trim()
        ? raw.name_ru.trim()
        : undefined;
  const nameUa =
    typeof raw.nameUa === 'string' && raw.nameUa.trim()
      ? raw.nameUa.trim()
      : typeof raw.name_ua === 'string' && raw.name_ua.trim()
        ? raw.name_ua.trim()
        : undefined;
  const descriptionRu =
    typeof raw.descriptionRu === 'string' && raw.descriptionRu.trim()
      ? raw.descriptionRu.trim()
      : typeof raw.description_ru === 'string' && raw.description_ru.trim()
        ? raw.description_ru.trim()
        : undefined;
  const descriptionUa =
    typeof raw.descriptionUa === 'string' && raw.descriptionUa.trim()
      ? raw.descriptionUa.trim()
      : typeof raw.description_ua === 'string' && raw.description_ua.trim()
        ? raw.description_ua.trim()
        : undefined;

  return {
    id,
    name: String(raw.name ?? nameRu ?? nameUa ?? 'LoveLook'),
    nameRu,
    nameUa,
    descriptionRu,
    descriptionUa,
    collection: String(raw.collection ?? ''),
    category,
    priceUah: Math.max(0, Math.round(Number(raw.priceUah ?? 0))),
    oldPriceUah: oldPriceVal,
    defaultMetal,
    availableMetals: Array.isArray(raw.availableMetals)
      ? raw.availableMetals.map(String)
      : [defaultMetal],
    gemstone: normalizeGemstone(raw.gemstone),
    weightGrams: Number(raw.weightGrams ?? 0) || 0,
    sizes: Array.isArray(raw.sizes) ? raw.sizes.map(String) : [],
    lengthCm: Number(raw.lengthCm ?? 0) || 0,
    widthMm: Number(raw.widthMm ?? 0) || 0,
    heightMm: Number(raw.heightMm ?? 0) || 0,
    description: String(raw.description ?? ''),
    silhouette: String(raw.silhouette ?? ''),
    newArrival: Boolean(raw.newArrival),
    bestseller: Boolean(raw.bestseller),
    published: raw.published !== false,
    inStock: raw.inStock !== false,
    stockCount: Math.max(0, Math.round(Number(raw.stockCount ?? 0))),
    // Strict rule: photoUrl is ONLY for catalog card, NEVER replaced by layers.primary
    photoUrl: typeof raw.photoUrl === 'string' ? raw.photoUrl.trim() : '',
    rating: Number(raw.rating ?? 5) || 5,
    reviewsCount: Math.max(0, Math.round(Number(raw.reviewsCount ?? 0))),
    groupIds: Array.isArray(raw.groupIds) ? raw.groupIds.map(String) : [],
    contractVersion: Number(raw.contractVersion ?? 2) || 2,
    arContract,
    updatedAt: raw.updatedAt ? toMillis(raw.updatedAt) : undefined,
  };
}

function buildStrictProductPayload(
  product: CatalogProduct
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    name: product.name,
    collection: product.collection,
    category: product.category,
    priceUah: Math.max(0, Math.round(product.priceUah)),
    defaultMetal: product.defaultMetal,
    availableMetals:
      product.availableMetals.length > 0
        ? product.availableMetals
        : [product.defaultMetal],
    gemstone: product.gemstone,
    weightGrams: Number(product.weightGrams) || 0,
    sizes: product.sizes,
    lengthCm: Number(product.lengthCm) || 0,
    widthMm: Number(product.widthMm) || 0,
    heightMm: Number(product.heightMm) || 0,
    description: product.description,
    silhouette: product.silhouette,
    newArrival: Boolean(product.newArrival),
    bestseller: Boolean(product.bestseller),
    published: Boolean(product.published),
    inStock: Boolean(product.inStock),
    stockCount: Math.max(0, Math.round(product.stockCount)),
    photoUrl: product.photoUrl,
    rating: Number(product.rating) || 5,
    reviewsCount: Math.max(0, Math.round(product.reviewsCount)),
    groupIds: product.groupIds,
    contractVersion: 2,
    arContract: createDefaultArContract(product.category, product.arContract),
    updatedAt: serverTimestamp(),
  };

  if (product.oldPriceUah && product.oldPriceUah > 0) {
    payload.oldPriceUah = Math.round(product.oldPriceUah);
  }

  return payload;
}

// ---------- Authentication (Popup + Redirect Fallback for Mobile / Telegram) ----------

function shouldUseRedirectDirectly(): boolean {
  if (typeof window === 'undefined') return false;
  const tg = (window as unknown as { Telegram?: { WebApp?: unknown } }).Telegram
    ?.WebApp;
  return Boolean(tg);
}

export async function completeRedirectSignInIfPending(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    return result?.user ?? null;
  } catch {
    return null;
  }
}

export async function signInWithGoogleSmart(): Promise<{
  user: User | null;
  redirected?: boolean;
  errorCode?: string;
  errorMessage?: string;
}> {
  if (shouldUseRedirectDirectly()) {
    try {
      await signInWithRedirect(auth, googleProvider);
      return { user: null, redirected: true };
    } catch (err) {
      const code =
        typeof err === 'object' && err && 'code' in err
          ? String((err as { code: unknown }).code)
          : 'auth/unknown';
      return {
        user: null,
        errorCode: code,
        errorMessage:
          err instanceof Error ? err.message : 'Ошибка входа через Google',
      };
    }
  }

  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return { user: cred.user };
  } catch (err) {
    const code =
      typeof err === 'object' && err && 'code' in err
        ? String((err as { code: unknown }).code)
        : 'auth/unknown';

    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      try {
        await signInWithRedirect(auth, googleProvider);
        return { user: null, redirected: true };
      } catch (redirectErr) {
        const redirectCode =
          typeof redirectErr === 'object' && redirectErr && 'code' in redirectErr
            ? String((redirectErr as { code: unknown }).code)
            : 'auth/unknown';
        return {
          user: null,
          errorCode: redirectCode,
          errorMessage:
            redirectErr instanceof Error
              ? redirectErr.message
              : 'Ошибка входа через Google',
        };
      }
    }

    return {
      user: null,
      errorCode: code,
      errorMessage:
        err instanceof Error ? err.message : 'Ошибка входа через Google',
    };
  }
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

export async function checkIsAdmin(user: User): Promise<boolean> {
  if (
    user.email?.toLowerCase() === ADMIN_EMAIL &&
    user.emailVerified !== false
  ) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

// ---------- storefrontConfig/main (Readable Without Auth) ----------

export function subscribeStorefrontConfig(
  onData: (config: StorefrontConfig) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'storefrontConfig', 'main'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_STOREFRONT_CONFIG);
        return;
      }
      const data = snap.data() as Record<string, unknown>;
      const groups: StorefrontGroup[] = Array.isArray(data.groups)
        ? (data.groups as Array<Record<string, unknown>>)
            .map((g, idx) => ({
              id: String(g.id ?? `group_${idx}`),
              title: String(g.title ?? 'Группа'),
              builtInCategory: g.builtInCategory
                ? normalizeCategory(g.builtInCategory)
                : null,
              visible: g.visible !== false,
              isBuiltIn: Boolean(g.isBuiltIn),
              sortOrder: Number(g.sortOrder ?? idx),
            }))
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : DEFAULT_STOREFRONT_GROUPS;

      const hiddenButtonKeys = Array.isArray(data.hiddenButtonKeys)
        ? data.hiddenButtonKeys.map(String)
        : [];

      const customButtons: CustomButton[] = Array.isArray(data.customButtons)
        ? (data.customButtons as Array<Record<string, unknown>>).map(
            (b, idx) => ({
              id: String(b.id ?? `btn_${idx}`),
              label: String(b.label ?? ''),
              placement: String(b.placement ?? 'HERO'),
              actionType: String(b.actionType ?? 'OPEN_GROUP'),
              targetValue: String(b.targetValue ?? ''),
              visible: b.visible !== false,
            })
          )
        : [];

      onData({
        groups,
        hiddenButtonKeys,
        customButtons,
        updatedAt: data.updatedAt ? toMillis(data.updatedAt) : undefined,
      });
    },
    () => {
      onData(DEFAULT_STOREFRONT_CONFIG);
    }
  );
}

export async function saveStorefrontConfigStrict(
  config: StorefrontConfig
): Promise<{ ok: boolean; error?: string }> {
  try {
    await setDoc(doc(db, 'storefrontConfig', 'main'), {
      groups: config.groups.map((g, idx) => ({
        id: g.id,
        title: g.title,
        builtInCategory: g.builtInCategory ?? null,
        visible: Boolean(g.visible),
        isBuiltIn: Boolean(g.isBuiltIn),
        sortOrder: idx,
      })),
      hiddenButtonKeys: config.hiddenButtonKeys,
      customButtons: config.customButtons.map((b) => ({
        id: b.id,
        label: b.label,
        placement: b.placement,
        actionType: b.actionType,
        targetValue: b.targetValue,
        visible: Boolean(b.visible),
      })),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Ошибка сохранения storefrontConfig/main',
    };
  }
}

// ---------- catalog/{productId} (Requires Auth) ----------

export function subscribeCatalog(
  onData: (products: CatalogProduct[]) => void,
  onError: (msg: string) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'catalog'),
    (snap) => {
      const items = snap.docs.map((d) =>
        normalizeProductDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(items);
    },
    (err) => {
      onError(err.message);
    }
  );
}

export async function upsertCatalogProductStrict(
  product: CatalogProduct
): Promise<{ ok: boolean; error?: string }> {
  try {
    await setDoc(
      doc(db, 'catalog', product.id),
      buildStrictProductPayload(product),
      { merge: true }
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка сохранения товара',
    };
  }
}

export async function deleteCatalogProduct(
  productId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    await deleteDoc(doc(db, 'catalog', productId));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка удаления товара',
    };
  }
}

/**
 * Imports JSON catalog into Firestore `catalog` collection.
 * Enforces strict rule #5:
 * For BRACELETS, CHAINS, PENDANTS, if item status is NEEDS_CHECK,
 * automatically disable WRIST_WRAP and pendulum physics.
 */
export async function importCatalogFromJson(
  jsonText: string
): Promise<{ ok: boolean; count: number; error?: string }> {
  try {
    const parsed = JSON.parse(jsonText);
    const list: Array<Record<string, unknown>> = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.products)
        ? parsed.products
        : Array.isArray(parsed?.catalog)
          ? parsed.catalog
          : [];

    if (list.length === 0) {
      return { ok: false, count: 0, error: 'JSON не содержит массива товаров' };
    }

    const batch = writeBatch(db);
    let count = 0;

    for (let i = 0; i < list.length; i++) {
      const raw = list[i];
      const id = String(raw.id ?? `prod_${Date.now().toString(36)}_${i}`);
      const product = normalizeProductDoc(id, raw);

      const itemStatus = String(
        raw.status ??
          (raw.arContract as Record<string, unknown> | undefined)?.status ??
          product.arContract.status ??
          ''
      ).toUpperCase();

      if (
        itemStatus === 'NEEDS_CHECK' &&
        (product.category === 'BRACELETS' ||
          product.category === 'CHAINS' ||
          product.category === 'PENDANTS')
      ) {
        product.arContract.status = 'NEEDS_CHECK';
        if (product.arContract.source.warpMode === 'wrist_wrap') {
          product.arContract.source.warpMode = 'none';
          product.arContract.source.needsWarp = false;
        }
        product.arContract.physics.enabled = false;
        product.arContract.physics.mode = 'RIGID';
      }

      batch.set(
        doc(db, 'catalog', product.id),
        buildStrictProductPayload(product),
        { merge: true }
      );
      count++;
    }

    await batch.commit();
    return { ok: true, count };
  } catch (err) {
    return {
      ok: false,
      count: 0,
      error: err instanceof Error ? err.message : 'Ошибка импорта JSON',
    };
  }
}

// ---------- users/{uid} (Strict Key Validation) ----------

export function createDefaultUserProfile(user: User): UserProfileDoc {
  return {
    userId: user.uid,
    email: user.email ?? '',
    displayName: user.displayName ?? '',
    language: 'UA',
    tryOnEngineMode: 'OFFLINE_AR',
    favoriteIds: [],
    deliveryMethod: 'CARRIER',
    carrier: 'NOVA_POSHTA',
    pickupLocation: 'KYIV_CENTER',
    fullName: user.displayName ?? '',
    phone: '',
    city: '',
    branchOrAddress: '',
  };
}

export async function ensureAndLoadUserProfile(
  user: User
): Promise<UserProfileDoc> {
  const ref = doc(db, 'users', user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    const d = snap.data() as Record<string, unknown>;
    return {
      userId: user.uid,
      email: String(d.email ?? user.email ?? ''),
      displayName: String(d.displayName ?? user.displayName ?? ''),
      language:
        d.language === 'RU' || d.language === 'EN' ? d.language : 'UA',
      tryOnEngineMode:
        d.tryOnEngineMode === 'AI_PHOTOREAL' ? 'AI_PHOTOREAL' : 'OFFLINE_AR',
      favoriteIds: Array.isArray(d.favoriteIds)
        ? d.favoriteIds.map(String)
        : [],
      deliveryMethod:
        d.deliveryMethod === 'SELF_PICKUP' ? 'SELF_PICKUP' : 'CARRIER',
      carrier:
        d.carrier === 'UKRPOSHTA' || d.carrier === 'MEEST'
          ? d.carrier
          : 'NOVA_POSHTA',
      pickupLocation:
        d.pickupLocation === 'ODESA_CENTER' ||
        d.pickupLocation === 'LVIV_CENTER'
          ? d.pickupLocation
          : 'KYIV_CENTER',
      fullName: String(d.fullName ?? user.displayName ?? ''),
      phone: String(d.phone ?? ''),
      city: String(d.city ?? ''),
      branchOrAddress: String(d.branchOrAddress ?? ''),
      createdAt: d.createdAt ? toMillis(d.createdAt) : undefined,
      updatedAt: d.updatedAt ? toMillis(d.updatedAt) : undefined,
    };
  }

  const defaults = createDefaultUserProfile(user);
  await setDoc(ref, {
    userId: defaults.userId,
    email: defaults.email,
    displayName: defaults.displayName,
    language: defaults.language,
    tryOnEngineMode: defaults.tryOnEngineMode,
    favoriteIds: defaults.favoriteIds,
    deliveryMethod: defaults.deliveryMethod,
    carrier: defaults.carrier,
    pickupLocation: defaults.pickupLocation,
    fullName: defaults.fullName,
    phone: defaults.phone,
    city: defaults.city,
    branchOrAddress: defaults.branchOrAddress,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return defaults;
}

export async function updateUserProfileStrict(
  profile: UserProfileDoc
): Promise<void> {
  const ref = doc(db, 'users', profile.userId);
  await setDoc(
    ref,
    {
      userId: profile.userId,
      email: profile.email,
      displayName: profile.displayName,
      language: profile.language,
      tryOnEngineMode: profile.tryOnEngineMode,
      favoriteIds: profile.favoriteIds,
      deliveryMethod: profile.deliveryMethod,
      carrier: profile.carrier,
      pickupLocation: profile.pickupLocation,
      fullName: profile.fullName,
      phone: profile.phone,
      preferredMessenger: profile.preferredMessenger ?? 'TELEGRAM',
      messengerContact: profile.messengerContact ?? '',
      city: profile.city,
      branchOrAddress: profile.branchOrAddress,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

// ---------- users/{uid}/cart/{cartItemId} ----------

export function subscribeUserCart(
  uid: string,
  onData: (items: CartDocItem[]) => void
): Unsubscribe {
  return onSnapshot(collection(db, 'users', uid, 'cart'), (snap) => {
    const items: CartDocItem[] = snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        userId: String(data.userId ?? uid),
        productId: String(data.productId ?? ''),
        selectedMetal: normalizeMetal(data.selectedMetal),
        selectedSize: String(data.selectedSize ?? ''),
        quantity: Math.max(1, Math.round(Number(data.quantity ?? 1))),
        createdAt: data.createdAt ? toMillis(data.createdAt) : undefined,
        updatedAt: data.updatedAt ? toMillis(data.updatedAt) : undefined,
      };
    });
    onData(items);
  });
}

export async function addOrIncrementCartItem(
  uid: string,
  product: CatalogProduct,
  selectedSize: string,
  existingItems: CartDocItem[]
): Promise<void> {
  const match = existingItems.find(
    (c) =>
      c.productId === product.id &&
      c.selectedMetal === product.defaultMetal &&
      c.selectedSize === selectedSize
  );

  if (match) {
    await setDoc(
      doc(db, 'users', uid, 'cart', match.id),
      {
        userId: uid,
        productId: match.productId,
        selectedMetal: match.selectedMetal,
        selectedSize: match.selectedSize,
        quantity: match.quantity + 1,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return;
  }

  const cartItemId = `${product.id}_${selectedSize || 'std'}`.replace(
    /[^a-zA-Z0-9_-]/g,
    '_'
  );
  await setDoc(doc(db, 'users', uid, 'cart', cartItemId), {
    userId: uid,
    productId: product.id,
    selectedMetal: product.defaultMetal,
    selectedSize,
    quantity: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function updateCartItemQuantity(
  uid: string,
  item: CartDocItem,
  nextQty: number
): Promise<void> {
  const ref = doc(db, 'users', uid, 'cart', item.id);
  if (nextQty <= 0) {
    await deleteDoc(ref);
    return;
  }
  await setDoc(
    ref,
    {
      userId: uid,
      productId: item.productId,
      selectedMetal: item.selectedMetal,
      selectedSize: item.selectedSize,
      quantity: Math.round(nextQty),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function removeCartItem(
  uid: string,
  cartItemId: string
): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'cart', cartItemId));
}

export async function mergeGuestCartItems(
  uid: string,
  guestItems: CartDocItem[]
): Promise<void> {
  if (guestItems.length === 0) return;

  const existingSnap = await getDocs(collection(db, 'users', uid, 'cart'));
  const existing = existingSnap.docs.map((d) => {
    const data = d.data() as Record<string, unknown>;
    return {
      id: d.id,
      productId: String(data.productId ?? ''),
      selectedMetal: normalizeMetal(data.selectedMetal),
      selectedSize: String(data.selectedSize ?? ''),
      quantity: Math.max(1, Math.round(Number(data.quantity ?? 1))),
    };
  });

  const batch = writeBatch(db);
  for (const g of guestItems) {
    const match = existing.find(
      (c) =>
        c.productId === g.productId &&
        c.selectedMetal === g.selectedMetal &&
        c.selectedSize === g.selectedSize
    );
    if (match) {
      batch.set(
        doc(db, 'users', uid, 'cart', match.id),
        {
          userId: uid,
          productId: match.productId,
          selectedMetal: match.selectedMetal,
          selectedSize: match.selectedSize,
          quantity: match.quantity + Math.max(1, Math.round(g.quantity)),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } else {
      const cartItemId = `${g.productId}_${g.selectedSize || 'std'}`.replace(
        /[^a-zA-Z0-9_-]/g,
        '_'
      );
      batch.set(doc(db, 'users', uid, 'cart', cartItemId), {
        userId: uid,
        productId: g.productId,
        selectedMetal: g.selectedMetal,
        selectedSize: g.selectedSize,
        quantity: Math.max(1, Math.round(g.quantity)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }
  await batch.commit();
}

// ---------- orders/{orderId} ----------

function normalizeOrderDoc(id: string, d: Record<string, unknown>): OrderDoc {
  const st = String(d.status ?? 'NEW').toUpperCase();
  const status: OrderStatus =
    st === 'CONFIRMED' ||
    st === 'SHIPPED' ||
    st === 'DELIVERED' ||
    st === 'CANCELLED'
      ? st
      : 'NEW';

  const rawPayMethod = String(d.paymentMethod ?? '');
  const paymentMethod: PaymentMethod | undefined =
    rawPayMethod === 'FULL_PREPAY' ||
    rawPayMethod === 'COD_PREPAY' ||
    rawPayMethod === 'PICKUP_PAY'
      ? rawPayMethod
      : undefined;

  const rawPayStatus = String(d.paymentStatus ?? '');
  const paymentStatus: PaymentStatus =
    rawPayStatus === 'PAID' || rawPayStatus === 'PREPAID_PARTIAL'
      ? rawPayStatus
      : 'UNPAID';

  return {
    id,
    userId: String(d.userId ?? ''),
    customerEmail: String(d.customerEmail ?? ''),
    orderNumber: String(d.orderNumber ?? id),
    status,
    totalUah: Math.max(0, Math.round(Number(d.totalUah ?? 0))),
    itemsCount: Math.max(0, Math.round(Number(d.itemsCount ?? 0))),
    items: Array.isArray(d.items) ? d.items.map(String) : [],
    deliveryMethod:
      d.deliveryMethod === 'SELF_PICKUP' ? 'SELF_PICKUP' : 'CARRIER',
    carrier:
      d.carrier === 'UKRPOSHTA' || d.carrier === 'MEEST'
        ? d.carrier
        : 'NOVA_POSHTA',
    pickupLocation:
      d.pickupLocation === 'ODESA_CENTER' || d.pickupLocation === 'LVIV_CENTER'
        ? d.pickupLocation
        : 'KYIV_CENTER',
    paymentMethod,
    paymentStatus,
    preferredMessenger:
      d.preferredMessenger === 'VIBER'
        ? 'VIBER'
        : d.preferredMessenger === 'TELEGRAM'
          ? 'TELEGRAM'
          : undefined,
    messengerContact:
      typeof d.messengerContact === 'string' ? d.messengerContact : undefined,
    guestAccessCode:
      typeof d.guestAccessCode === 'string' ? d.guestAccessCode : undefined,
    isNonPickup: Boolean(d.isNonPickup),
    termsAccepted: d.termsAccepted !== undefined ? Boolean(d.termsAccepted) : undefined,
    fullName: String(d.fullName ?? ''),
    phone: String(d.phone ?? ''),
    city: String(d.city ?? ''),
    branchOrAddress: String(d.branchOrAddress ?? ''),
    comment: String(d.comment ?? ''),
    createdAt: toMillis(d.createdAt),
    updatedAt: toMillis(d.updatedAt),
  };
}

export function subscribeOrders(
  uid: string,
  isAdmin: boolean,
  onData: (orders: OrderDoc[]) => void
): Unsubscribe {
  const q = isAdmin
    ? query(collection(db, 'orders'))
    : query(collection(db, 'orders'), where('userId', '==', uid));

  return onSnapshot(q, (snap) => {
    const list = snap.docs
      .map((d) => normalizeOrderDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.createdAt - a.createdAt);
    onData(list);
  });
}

export async function placeOrderStrict(params: {
  uid: string;
  customerEmail: string;
  cartItems: CartDocItem[];
  productsById: Map<string, CatalogProduct>;
  deliveryMethod: DeliveryMethod;
  carrier: CarrierType;
  pickupLocation: PickupLocation;
  paymentMethod: PaymentMethod;
  preferredMessenger?: 'TELEGRAM' | 'VIBER';
  messengerContact?: string;
  guestAccessCode?: string;
  termsAccepted: boolean;
  fullName: string;
  phone: string;
  city: string;
  branchOrAddress: string;
  comment: string;
}): Promise<{ ok: boolean; orderNumber?: string; accessCode?: string; error?: string }> {
  try {
    const orderId = `ord_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    const orderNumber = `AUR-${Date.now().toString().slice(-6)}`;

    let totalUah = 0;
    let itemsCount = 0;
    const itemStrings: string[] = [];

    for (const ci of params.cartItems) {
      const prod = params.productsById.get(ci.productId);
      if (!prod) continue;
      totalUah += prod.priceUah * ci.quantity;
      itemsCount += ci.quantity;
      const sizePart = ci.selectedSize ? ` (${ci.selectedSize})` : '';
      itemStrings.push(
        `${prod.name}${sizePart} × ${ci.quantity} — ${prod.priceUah * ci.quantity} грн`
      );
    }

    await setDoc(doc(db, 'orders', orderId), {
      userId: params.uid,
      customerEmail: params.customerEmail,
      orderNumber,
      status: 'NEW',
      totalUah: Math.round(totalUah),
      itemsCount,
      items: itemStrings,
      deliveryMethod: params.deliveryMethod,
      carrier: params.carrier,
      pickupLocation: params.pickupLocation,
      paymentMethod: params.paymentMethod,
      paymentStatus: 'UNPAID',
      preferredMessenger: params.preferredMessenger ?? 'TELEGRAM',
      messengerContact: params.messengerContact ?? '',
      guestAccessCode: params.guestAccessCode ?? '',
      isNonPickup: false,
      termsAccepted: params.termsAccepted,
      fullName: params.fullName,
      phone: params.phone,
      city: params.city,
      branchOrAddress: params.branchOrAddress,
      comment: params.comment,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Attempt to decrement stockCount on catalog products
    for (const ci of params.cartItems) {
      const prodRef = doc(db, 'catalog', ci.productId);
      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(prodRef);
          if (!snap.exists()) return;
          const current = Number(snap.data().stockCount ?? 0);
          const nextStock = Math.max(0, current - ci.quantity);
          tx.update(prodRef, {
            stockCount: nextStock,
            inStock: nextStock > 0,
            updatedAt: serverTimestamp(),
          });
        });
      } catch {
        // Some Firestore rule configs restrict stockCount updates to admins only
      }
    }

    // The order is already saved. Only remove items included in this checkout.
    try {
      const clearBatch = writeBatch(db);
      for (const item of params.cartItems) {
        clearBatch.delete(doc(db, 'users', params.uid, 'cart', item.id));
      }
      await clearBatch.commit();
    } catch {
      console.warn('[LoveLook] Cart cleanup pending');
    }

    return { ok: true, orderNumber };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Ошибка оформления заказа',
    };
  }
}

export async function updateOrderStatusStrict(
  orderId: string,
  status: OrderStatus
): Promise<{ ok: boolean; error?: string }> {
  try {
    await setDoc(
      doc(db, 'orders', orderId),
      {
        status,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error ? err.message : 'Ошибка обновления статуса заказа',
    };
  }
}

export async function updateOrderAdminMetaStrict(
  orderId: string,
  patch: {
    paymentStatus?: PaymentStatus;
    isNonPickup?: boolean;
  }
): Promise<{ ok: boolean; error?: string }> {
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (patch.paymentStatus !== undefined) {
      payload.paymentStatus = patch.paymentStatus;
    }
    if (patch.isNonPickup !== undefined) {
      payload.isNonPickup = patch.isNonPickup;
    }
    await setDoc(doc(db, 'orders', orderId), payload, { merge: true });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Ошибка обновления данных заказа',
    };
  }
}

export async function updateUserLanguageStrict(
  profile: UserProfileDoc,
  language: AppLanguage
): Promise<void> {
  await updateUserProfileStrict({ ...profile, language });
}
