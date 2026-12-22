import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Box,
  Heart,
  LogIn,
  ReceiptText,
  ShoppingBag,
  Store,
} from 'lucide-react';
import { ARTryOnStudio } from './components/ARTryOnStudio';
import { BagScreen } from './components/BagScreen';
import { CatalogImage } from './components/CatalogImage';
import { CatalogScreen } from './components/CatalogScreen';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OrdersAndAdminScreen } from './components/OrdersAndAdminScreen';
import { ProductDetailScreen } from './components/ProductDetailScreen';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { SupabaseAdminScreen } from './components/SupabaseAdminScreen';
import { ThemeToggleButton } from './components/ThemeToggleButton';
import { useCatalog } from './hooks/useCatalog';
import { useTheme } from './hooks/useTheme';
import {
  ArLayerValidationState,
  getCachedArLayerState,
  validateArPrimaryLayer,
} from './lib/arValidation';
import { clearPanelSessionToken } from './lib/adminSession';
import { auth } from './lib/firebase';
import { resolveUserRole } from './lib/roleService';
import { mapSupabaseProductToApp } from './lib/supabaseCatalogMapper';
import {
  addOrIncrementCartItem,
  checkIsAdmin,
  completeRedirectSignInIfPending,
  DEFAULT_STOREFRONT_CONFIG,
  deleteCatalogProduct,
  ensureAndLoadUserProfile,
  importCatalogFromJson,
  mergeGuestCartItems,
  placeOrderStrict,
  removeCartItem,
  saveStorefrontConfigStrict,
  signInWithGoogleSmart,
  signOutGoogle,
  subscribeCatalog,
  subscribeOrders,
  subscribeStorefrontConfig,
  subscribeUserCart,
  updateCartItemQuantity,
  updateOrderAdminMetaStrict,
  updateOrderStatusStrict,
  updateUserProfileStrict,
  upsertCatalogProductStrict,
} from './lib/firestoreService';
import {
  formatProductCoating,
  formatProductDimensions,
  formatProductName,
  formatProductStone,
  formatUah,
  t,
} from './lib/i18n';
import {
  AppLanguage,
  AuthState,
  CartDocItem,
  CatalogProduct,
  CustomButton,
  NavTabId,
  OrderDoc,
  StorefrontConfig,
  UserProfileDoc,
} from './types/jewelry';
import {
  CartItemInput,
  extractCheckoutErrorMessage,
  findMatchingVariant,
  OrderItemSnapshotInput,
  submitOrderWithReserve,
} from './services/checkout';
import { generateGuestAccessCode } from './utils/messengerLinks';

const LANG_STORAGE_KEY = 'lovelook_lang_v2';
const GUEST_FAVS_KEY = 'aurelia_ar_guest_favs';
const GUEST_CART_KEY = 'aurelia_ar_guest_cart';
const RETURN_TAB_KEY = 'aurelia_ar_return_tab';
const RECENTLY_TRIED_KEY = 'lovelook_recently_tried_v1';

function loadRecentlyTried(): string[] {
  try {
    const raw = localStorage.getItem(RECENTLY_TRIED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).slice(0, 10) : [];
  } catch {
    return [];
  }
}

function loadGuestFavorites(): string[] {
  try {
    const raw = localStorage.getItem(GUEST_FAVS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function loadGuestCart(): CartDocItem[] {
  try {
    const raw = localStorage.getItem(GUEST_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CartDocItem[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const [lang, setLang] = useState<AppLanguage>(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === 'UA' || saved === 'RU') return saved;
    } catch {
      // ignore
    }
    return 'UA';
  });

  useEffect(() => {
    document.title = 'LoveLook — Прикраси з віртуальною приміркою';
    document.documentElement.lang = lang === 'RU' ? 'ru' : 'uk';
    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta) {
      descMeta.setAttribute(
        'content',
        'LoveLook — онлайн-бутик ювелірних прикрас і студія віртуальної примірки з миттєвим підбором образів та зручним оформленням замовлення в Україні.'
      );
    }
  }, [lang]);

  const [authState, setAuthState] = useState<AuthState | null>(null);
  const [authError, setAuthError] = useState<{
    code?: string;
    message: string;
  } | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  const [storefrontConfig, setStorefrontConfig] = useState<StorefrontConfig>(
    DEFAULT_STOREFRONT_CONFIG
  );
  const [firestoreProducts, setFirestoreProducts] = useState<CatalogProduct[]>(
    []
  );
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileDoc | null>(null);
  const [cartItems, setCartItems] = useState<CartDocItem[]>([]);
  const [orders, setOrders] = useState<OrderDoc[]>([]);

  const {
    products: supabaseRawProducts,
    loading: supabaseLoading,
    refreshCatalog: refreshSupabaseCatalog,
  } = useCatalog();

  const supabaseProducts = useMemo(
    () => supabaseRawProducts.map((item) => mapSupabaseProductToApp(item, lang)),
    [supabaseRawProducts, lang]
  );

  const products = useMemo(() => {
    const seenIds = new Set<string>();
    const merged: CatalogProduct[] = [];
    for (const p of [...supabaseProducts, ...firestoreProducts]) {
      if (seenIds.has(p.id)) continue;
      seenIds.add(p.id);
      merged.push(p);
    }
    return merged;
  }, [supabaseProducts, firestoreProducts]);

  const [guestFavorites, setGuestFavorites] = useState<string[]>(() =>
    loadGuestFavorites()
  );
  const [guestCart, setGuestCart] = useState<CartDocItem[]>(() =>
    loadGuestCart()
  );
  // Локальная история «Недавно примеряли» (до 10 последних украшений в localStorage)
  const [recentlyTriedIds, setRecentlyTriedIds] = useState<string[]>(() =>
    loadRecentlyTried()
  );

  const recordRecentlyTried = useCallback((productId: string) => {
    if (!productId) return;
    setRecentlyTriedIds((prev) => {
      if (prev[0] === productId) return prev;
      const next = [productId, ...prev.filter((id) => id !== productId)].slice(
        0,
        10
      );
      try {
        localStorage.setItem(RECENTLY_TRIED_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota failure
      }
      return next;
    });
  }, []);

  const clearRecentlyTried = useCallback(() => {
    setRecentlyTriedIds([]);
    try {
      localStorage.removeItem(RECENTLY_TRIED_KEY);
    } catch {
      // ignore
    }
  }, []);

  const recentlyTriedProducts = useMemo(() => {
    if (recentlyTriedIds.length === 0) return [];
    const byId = new Map(
      products.filter((p) => p.published).map((p) => [p.id, p])
    );
    return recentlyTriedIds
      .map((id) => byId.get(id))
      .filter((item): item is CatalogProduct => Boolean(item));
  }, [products, recentlyTriedIds]);

  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.location.pathname.replace(/\/+$/, '') === '/admin';
  });
  const [deepLinkOrder, setDeepLinkOrder] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const sp = new URLSearchParams(window.location.search);
    return (sp.get('order') || sp.get('order_number') || '').trim();
  });
  const [deepLinkCode, setDeepLinkCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const sp = new URLSearchParams(window.location.search);
    return (sp.get('code') || sp.get('token') || '').trim().toUpperCase();
  });
  const [activeTab, setActiveTab] = useState<NavTabId>(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('order') || sp.get('order_number')) {
        return 'ORDERS';
      }
    }
    return 'AR_STUDIO';
  });
  const [selectedGroupId, setSelectedGroupId] = useState<string>('ALL');
  const [detailProductId, setDetailProductId] = useState<string | null>(null);
  const [selectedArProductId, setSelectedArProductId] = useState<string | null>(
    null
  );
  const [arOpenWithTestPack, setArOpenWithTestPack] = useState(false);
  const [arCameraCaptureOpen, setArCameraCaptureOpen] = useState(false);

  const [arValidity, setArValidity] = useState<
    Record<string, ArLayerValidationState>
  >({});
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  const openSupabaseAdmin = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.pathname !== '/admin') {
      window.history.pushState({}, '', '/admin');
    }
    setIsAdminRoute(true);
  }, []);

  const closeSupabaseAdmin = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/admin') {
      window.history.pushState({}, '', '/');
    }
    setIsAdminRoute(false);
    void refreshSupabaseCatalog();
  }, [refreshSupabaseCatalog]);

  const clearOrderDeepLink = useCallback(() => {
    setDeepLinkOrder('');
    setDeepLinkCode('');
    if (typeof window !== 'undefined' && window.location.search) {
      const url = new URL(window.location.href);
      url.searchParams.delete('order');
      url.searchParams.delete('order_number');
      url.searchParams.delete('code');
      url.searchParams.delete('token');
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(window.location.pathname.replace(/\/+$/, '') === '/admin');
      const sp = new URLSearchParams(window.location.search);
      const ord = (sp.get('order') || sp.get('order_number') || '').trim();
      const cd = (sp.get('code') || sp.get('token') || '').trim().toUpperCase();
      if (ord) {
        setDeepLinkOrder(ord);
        setDeepLinkCode(cd);
        setActiveTab('ORDERS');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  // Persist guest favorites & cart in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(GUEST_FAVS_KEY, JSON.stringify(guestFavorites));
    } catch {
      // ignore
    }
  }, [guestFavorites]);

  useEffect(() => {
    try {
      localStorage.setItem(GUEST_CART_KEY, JSON.stringify(guestCart));
    } catch {
      // ignore
    }
  }, [guestCart]);

  // 1. Always subscribe to storefrontConfig/main (readable without auth)
  useEffect(() => {
    const unsub = subscribeStorefrontConfig(setStorefrontConfig);
    return () => unsub();
  }, []);

  // 2. Complete any pending mobile redirect sign-in and observe Firebase Auth
  useEffect(() => {
    void completeRedirectSignInIfPending();

    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        clearPanelSessionToken();
        setAuthState(null);
        setUserProfile(null);
        setCartItems([]);
        setOrders([]);
        return;
      }

      const [isFirestoreAdmin, loadedProfile] = await Promise.all([
        checkIsAdmin(fbUser),
        ensureAndLoadUserProfile(fbUser),
      ]);

      const resolvedRole = await resolveUserRole({
        email: fbUser.email,
        emailVerified: fbUser.emailVerified,
        isFirestoreAdmin,
      });
      const isAdmin = resolvedRole === 'admin';
      const isManager = resolvedRole === 'manager';

      // Merge any locally saved guest favorites into user profile
      let finalProfile = loadedProfile;
      const pendingFavs = loadGuestFavorites();
      if (pendingFavs.length > 0) {
        const mergedFavs = Array.from(
          new Set([...loadedProfile.favoriteIds, ...pendingFavs])
        );
        finalProfile = { ...loadedProfile, favoriteIds: mergedFavs };
        try {
          await updateUserProfileStrict(finalProfile);
          localStorage.removeItem(GUEST_FAVS_KEY);
          setGuestFavorites([]);
        } catch {
          // keep local copy if write fails
        }
      }

      // Merge any locally saved guest cart items into users/{uid}/cart
      const pendingCart = loadGuestCart();
      if (pendingCart.length > 0) {
        try {
          await mergeGuestCartItems(fbUser.uid, pendingCart);
          localStorage.removeItem(GUEST_CART_KEY);
          setGuestCart([]);
        } catch {
          // keep local copy if write fails
        }
      }

      setAuthState({
        uid: fbUser.uid,
        email: fbUser.email ?? '',
        displayName: fbUser.displayName ?? '',
        photoURL: fbUser.photoURL ?? null,
        emailVerified: fbUser.emailVerified,
        role: resolvedRole,
        isAdmin,
        isManager,
      });
      setUserProfile(finalProfile);
      setAuthError(null);

      // Restore BAG tab if returning from redirect sign-in triggered at checkout
      try {
        const returnTab = sessionStorage.getItem(RETURN_TAB_KEY);
        if (returnTab === 'BAG' || returnTab === 'ORDERS') {
          setActiveTab(returnTab);
          sessionStorage.removeItem(RETURN_TAB_KEY);
        }
      } catch {
        // ignore
      }
    });

    return () => unsub();
  }, []);

  // 3. Subscribe to optional legacy Firestore `catalog` collection.
  // Re-subscribes when auth settles so permission errors from guest boot clear after sign-in.
  useEffect(() => {
    setCatalogError(null);
    const unsubCatalog = subscribeCatalog(
      (list) => {
        setFirestoreProducts(list);
        setCatalogError(null);
      },
      (msg) => {
        setFirestoreProducts([]);
        // Keep permission errors silent in UI when Supabase already serves the primary catalog
        setCatalogError(msg);
      }
    );
    return () => unsubCatalog();
  }, [authState?.uid]);

  // 4. Subscribe to user-scoped cart and orders when signed in
  useEffect(() => {
    if (!authState) return;

    const unsubCart = subscribeUserCart(authState.uid, setCartItems);
    const unsubOrders = subscribeOrders(
      authState.uid,
      authState.isAdmin,
      setOrders
    );

    return () => {
      unsubCart();
      unsubOrders();
    };
  }, [authState?.uid, authState?.isAdmin]);

  // 5. Strictly validate arContract.layers.primary transparent PNGs for all loaded products
  useEffect(() => {
    if (products.length === 0) return;
    let cancelled = false;

    const toCheck: Array<{ id: string; url: string }> = [];
    setArValidity((prev) => {
      let changed = false;
      const next: Record<string, ArLayerValidationState> = { ...prev };
      for (const p of products) {
        const arUrl =
          p.arContract?.layers?.primary ||
          p.tryonSpriteUrl ||
          p.tryonSpriteLeftUrl ||
          p.tryonSpriteRightUrl ||
          '';
        const cached = getCachedArLayerState(arUrl);
        if (next[p.id] !== cached) {
          // Keep already-validated state if we already know it's valid
          if (next[p.id] === 'valid' && cached === 'checking') continue;
          next[p.id] = cached;
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    for (const p of products) {
      const primaryUrl =
        p.arContract?.layers?.primary ||
        p.tryonSpriteUrl ||
        p.tryonSpriteLeftUrl ||
        p.tryonSpriteRightUrl ||
        '';
      if (!primaryUrl) continue;
      if (getCachedArLayerState(primaryUrl) !== 'checking') continue;
      toCheck.push({ id: p.id, url: primaryUrl });
    }

    for (const item of toCheck) {
      void validateArPrimaryLayer(item.url).then((state) => {
        if (cancelled) return;
        setArValidity((prev) =>
          prev[item.id] === state ? prev : { ...prev, [item.id]: state }
        );
      });
    }

    return () => {
      cancelled = true;
    };
  }, [products]);

  const productsById = useMemo(() => {
    const map = new Map<string, CatalogProduct>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  // Use the same visible items for the badge, checkout summary and order writes.
  const effectiveCartItems = useMemo(
    () => (authState ? cartItems : guestCart).filter(
      item => productsById.get(item.productId)?.published === true
    ),
    [authState, cartItems, guestCart, productsById]
  );
  const favoriteIds = authState
    ? (userProfile?.favoriteIds ?? [])
    : guestFavorites;

  const favoriteProducts = useMemo(
    () => products.filter((p) => p.published && favoriteIds.includes(p.id)),
    [products, favoriteIds]
  );

  const bagCount = useMemo(
    () => effectiveCartItems.reduce((sum, ci) => sum + ci.quantity, 0),
    [effectiveCartItems]
  );

  const bagTotalUah = useMemo(
    () =>
      effectiveCartItems.reduce((sum, ci) => {
        const prod = productsById.get(ci.productId);
        if (!prod) return sum;
        const matchedVariant = findMatchingVariant(
          prod.variants,
          ci.selectedSize
        );
        const unitPrice = matchedVariant
          ? Math.round(matchedVariant.retail_price)
          : prod.priceUah;
        return sum + unitPrice * ci.quantity;
      }, 0),
    [effectiveCartItems, productsById]
  );

  const detailProduct = detailProductId
    ? (productsById.get(detailProductId) ?? null)
    : null;

  const arCapableProducts = useMemo(
    () => products.filter((p) => arValidity[p.id] === 'valid'),
    [products, arValidity]
  );

  const selectedArProduct = useMemo(() => {
    if (!selectedArProductId) return null;
    if (arValidity[selectedArProductId] !== 'valid') return null;
    return productsById.get(selectedArProductId) ?? null;
  }, [selectedArProductId, arValidity, productsById]);

  const handleLanguageChange = async (nextLang: AppLanguage) => {
    setLang(nextLang);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    } catch {
      // ignore
    }
    if (userProfile) {
      const updated: UserProfileDoc = { ...userProfile, language: nextLang };
      setUserProfile(updated);
      try {
        await updateUserProfileStrict(updated);
      } catch {
        // keep optimistic local state
      }
    }
  };

  const handleGoogleSignIn = async (returnTab?: 'BAG' | 'ORDERS') => {
    if (returnTab) {
      try {
        sessionStorage.setItem(RETURN_TAB_KEY, returnTab);
      } catch {
        // ignore
      }
    }
    setAuthBusy(true);
    setAuthError(null);
    const res = await signInWithGoogleSmart();
    setAuthBusy(false);
    if (res.errorMessage) {
      setAuthError({ code: res.errorCode, message: res.errorMessage });
    }
  };

  const handleToggleFavorite = async (productId: string) => {
    if (!authState || !userProfile) {
      setGuestFavorites((prev) =>
        prev.includes(productId)
          ? prev.filter((id) => id !== productId)
          : [...prev, productId]
      );
      return;
    }

    const exists = userProfile.favoriteIds.includes(productId);
    const nextFavs = exists
      ? userProfile.favoriteIds.filter((id) => id !== productId)
      : [...userProfile.favoriteIds, productId];
    const nextProfile: UserProfileDoc = {
      ...userProfile,
      favoriteIds: nextFavs,
    };
    setUserProfile(nextProfile);
    try {
      await updateUserProfileStrict(nextProfile);
    } catch {
      // ignore write failure
    }
  };

  const handleAddToBag = async (product: CatalogProduct, size?: string) => {
    const chosenSize = size ?? product.sizes[0] ?? '';
    const matchedVariant =
      product.variants?.find((v) => v.variant_size === chosenSize) ??
      product.variants?.[0];
    if (
      (matchedVariant && matchedVariant.available_qty <= 0) ||
      (!matchedVariant && !product.inStock)
    ) {
      showToast(t(lang, 'outOfStock'));
      return;
    }

    if (!authState) {
      setGuestCart((prev) => {
        const idx = prev.findIndex(
          (c) =>
            c.productId === product.id &&
            c.selectedMetal === product.defaultMetal &&
            c.selectedSize === chosenSize
        );
        if (idx >= 0) {
          return prev.map((item, i) =>
            i === idx ? { ...item, quantity: item.quantity + 1 } : item
          );
        }
        const cartItemId = `${product.id}_${chosenSize || 'std'}`.replace(
          /[^a-zA-Z0-9_-]/g,
          '_'
        );
        return [
          ...prev,
          {
            id: cartItemId,
            userId: 'guest',
            productId: product.id,
            selectedMetal: product.defaultMetal,
            selectedSize: chosenSize,
            quantity: 1,
          },
        ];
      });
      showToast(`«${formatProductName(product, lang)}» → ${t(lang, 'navBag')}`);
      return;
    }

    try {
      await addOrIncrementCartItem(
        authState.uid,
        product,
        chosenSize,
        cartItems
      );
      showToast(`«${formatProductName(product, lang)}» → ${t(lang, 'navBag')}`);
    } catch {
      showToast(t(lang, 'addToBagError'));
    }
  };

  const handleOrderSet = async (
    items: Array<{ product: CatalogProduct; size?: string }>
  ) => {
    const inStockEntries = items.filter(({ product, size }) => {
      const chosenSize = size ?? product.sizes[0] ?? '';
      const variant =
        product.variants?.find((v) => v.variant_size === chosenSize) ??
        product.variants?.[0];
      if (variant) return variant.available_qty > 0;
      return product.inStock;
    });

    if (inStockEntries.length === 0) {
      showToast(
        lang === 'UA'
          ? 'Обрані прикраси наразі відсутні в наявності'
          : 'Выбранные украшения сейчас отсутствуют'
      );
      return;
    }

    if (!authState) {
      setGuestCart((prev) => {
        const next = [...prev];
        for (const { product, size } of inStockEntries) {
          const chosenSize = size ?? product.sizes[0] ?? '';
          const idx = next.findIndex(
            (c) =>
              c.productId === product.id &&
              c.selectedMetal === product.defaultMetal &&
              c.selectedSize === chosenSize
          );
          if (idx >= 0) {
            next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
          } else {
            const cartItemId = `${product.id}_${chosenSize || 'std'}`.replace(
              /[^a-zA-Z0-9_-]/g,
              '_'
            );
            next.push({
              id: cartItemId,
              userId: 'guest',
              productId: product.id,
              selectedMetal: product.defaultMetal,
              selectedSize: chosenSize,
              quantity: 1,
            });
          }
        }
        return next;
      });
    } else {
      const rolling = [...cartItems];
      for (const { product, size } of inStockEntries) {
        const chosenSize = size ?? product.sizes[0] ?? '';
        try {
          await addOrIncrementCartItem(
            authState.uid,
            product,
            chosenSize,
            rolling
          );
        } catch {
          // continue adding remaining items in set
        }
      }
    }

    showToast(
      lang === 'UA'
        ? `Набір (${inStockEntries.length} шт.) додано до кошика`
        : `Набор (${inStockEntries.length} шт.) добавлен в корзину`
    );
    setDetailProductId(null);
    setActiveTab('BAG');
  };

  const handleUpdateCartQty = (item: CartDocItem, nextQty: number) => {
    if (!authState) {
      if (nextQty <= 0) {
        setGuestCart((prev) => prev.filter((c) => c.id !== item.id));
      } else {
        setGuestCart((prev) =>
          prev.map((c) =>
            c.id === item.id ? { ...c, quantity: Math.round(nextQty) } : c
          )
        );
      }
      return;
    }
    void updateCartItemQuantity(authState.uid, item, nextQty);
  };

  const handleRemoveCartItem = (cartItemId: string) => {
    if (!authState) {
      setGuestCart((prev) => prev.filter((c) => c.id !== cartItemId));
      return;
    }
    void removeCartItem(authState.uid, cartItemId);
  };

  const handleOpenArStudio = (
    product?: CatalogProduct,
    openTestPack = false
  ) => {
    if (product) {
      if (arValidity[product.id] !== 'valid') return;
      setSelectedArProductId(product.id);
      recordRecentlyTried(product.id);
    }
    setArOpenWithTestPack(openTestPack);
    setDetailProductId(null);
    setActiveTab('AR_STUDIO');
  };

  const handleCustomButtonClick = (btn: CustomButton) => {
    if (btn.actionType === 'OPEN_AR') {
      handleOpenArStudio();
      return;
    }
    if (btn.actionType === 'OPEN_GROUP' && btn.targetValue) {
      setSelectedGroupId(btn.targetValue);
      setActiveTab('CATALOG');
      return;
    }
    if (btn.targetValue.startsWith('http')) {
      window.location.href = btn.targetValue;
    }
  };

  // Build visible navigation items matching Android 5-tab bar (ORDERS always visible!)
  const navItems = useMemo(() => {
    const hidden = new Set(storefrontConfig.hiddenButtonKeys);
    const all: Array<{
      id: NavTabId;
      label: string;
      icon: React.FC<{ className?: string }>;
      badge?: number;
    }> = [
      { id: 'AR_STUDIO', label: t(lang, 'navAr'), icon: Box },
      { id: 'CATALOG', label: t(lang, 'navCatalog'), icon: Store },
      {
        id: 'FAVORITES',
        label: t(lang, 'navFavorites'),
        icon: Heart,
        badge: favoriteIds.length || undefined,
      },
      {
        id: 'BAG',
        label: t(lang, 'navBag'),
        icon: ShoppingBag,
        badge: bagCount || undefined,
      },
      { id: 'ORDERS', label: t(lang, 'navOrders'), icon: ReceiptText },
    ];
    return all.filter((item) => item.id === 'ORDERS' || !hidden.has(item.id));
  }, [storefrontConfig.hiddenButtonKeys, lang, favoriteIds.length, bagCount]);

  const isMobileFullBleedAr = activeTab === 'AR_STUDIO' && !detailProduct;

  if (isAdminRoute) {
    return (
      <SupabaseAdminScreen
        onBack={closeSupabaseAdmin}
        authState={authState}
        lang={lang}
        onSignIn={() => handleGoogleSignIn()}
        authBusy={authBusy}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#18161B] dark:bg-[#070709] dark:text-[#F5F2EC] overflow-x-hidden flex flex-col transition-colors duration-200">
      {/* Top Header (hidden on mobile during fullscreen AR Studio so the model portrait fills edge-to-edge) */}
      <header
        className={`sticky top-0 z-30 bg-[#FAF7F2]/92 dark:bg-[#070709]/92 backdrop-blur-md border-b border-[#E5DDD0] dark:border-[#1D1D24] transition-colors ${
          isMobileFullBleedAr ? 'hidden md:block' : 'block'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Champagne Gold Serif Wordmark */}
          <button
            type="button"
            onClick={() => {
              setDetailProductId(null);
              setActiveTab('CATALOG');
            }}
            className="font-serif text-[21px] sm:text-2xl font-medium tracking-tight text-[#8F6A20] dark:text-[#D8B979] whitespace-nowrap shrink-0 select-none"
          >
            LoveLook
          </button>

          {/* Theme Toggle (Sun/Moon) + Language Switcher Capsule (RU / UA) + Install PWA */}
          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggleButton
              theme={theme}
              onToggle={toggleTheme}
              lang={lang}
            />

            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center p-0.5 rounded-full bg-[#EFEAE0] dark:bg-[#111116] border border-[#DDD4C4] dark:border-[#282730]"
            >
              {(['UA', 'RU'] as AppLanguage[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => void handleLanguageChange(code)}
                  className={`min-h-[28px] px-2.5 rounded-full text-[11px] font-semibold transition-colors ${
                    lang === code
                      ? 'bg-[#E5C57B] text-[#14120E]'
                      : 'text-[#5D5863] dark:text-[#C8C3BC] hover:text-[#18161B] dark:hover:text-[#F5F2EC]'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>

            <PWAInstallButton lang={lang} />
          </div>
        </div>
      </header>

      {/* Main Layout: Desktop NavigationRail + Content */}
      <div className="flex-1 flex max-w-7xl w-full mx-auto">
        {/* Desktop NavigationRail */}
        <aside
          aria-label="Navigation Rail"
          className="hidden md:flex flex-col items-center gap-2 w-24 shrink-0 py-5 px-2 border-r border-[#E5DDD0] dark:border-[#1E1E26] sticky top-14 h-[calc(100vh-3.5rem)]"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id && !detailProduct;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setDetailProductId(null);
                  setArOpenWithTestPack(false);
                  setActiveTab(item.id);
                }}
                className={`relative w-full flex flex-col items-center justify-center gap-1 py-2.5 px-1 rounded-2xl transition-colors ${
                  active
                    ? 'bg-[#F3E7CC] text-[#7A5915] dark:bg-[#362B12] dark:text-[#E5C57B]'
                    : 'text-[#6B6572] dark:text-[#8E8A94] hover:bg-[#EFEAE0] dark:hover:bg-[#111116] hover:text-[#18161B] dark:hover:text-[#F5F2EC]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium text-center leading-tight">
                  {item.label}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute top-1.5 right-2.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#E5C57B] text-[#14120E] text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}

        </aside>

        {/* Primary Viewport Canvas */}
        <main
          className={`flex-1 min-w-0 ${
            isMobileFullBleedAr
              ? 'p-0 pb-[54px] md:px-6 md:pt-2 md:pb-6'
              : 'px-3.5 sm:px-6 pt-3.5 pb-20 md:pb-8'
          }`}
        >
          {detailProduct ? (
            <ProductDetailScreen
              lang={lang}
              product={detailProduct}
              isFavorite={favoriteIds.includes(detailProduct.id)}
              hasValidAr={arValidity[detailProduct.id] === 'valid'}
              onBack={() => setDetailProductId(null)}
              onToggleFavorite={(id) => void handleToggleFavorite(id)}
              onOpenAr={(p) => handleOpenArStudio(p, false)}
              onAddToBag={(prod, sz) => void handleAddToBag(prod, sz)}
            />
          ) : (
            <>
              {!isMobileFullBleedAr &&
                catalogError &&
                !authState &&
                !supabaseLoading &&
                products.length === 0 && (
                  <div className="mb-4 rounded-[22px] bg-[#FFFFFF] dark:bg-[#121217] border border-[#D8B979]/60 dark:border-[#D8B979]/45 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs sm:text-sm text-[#7A5915] dark:text-[#F5DFB0] leading-relaxed">
                      {t(lang, 'catalogPublicRuleNotice')}
                    </p>
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={() => void handleGoogleSignIn()}
                      className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 rounded-full bg-[#E5C57B] text-[#14120E] text-xs font-semibold shrink-0 hover:bg-[#EED28E] disabled:opacity-50 transition-colors"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      <span>{t(lang, 'signInGoogle')}</span>
                    </button>
                  </div>
                )}

              {activeTab === 'CATALOG' && (
                <CatalogScreen
                  lang={lang}
                  products={products}
                  recentlyTriedProducts={recentlyTriedProducts}
                  loading={supabaseLoading && products.length === 0}
                  storefrontConfig={storefrontConfig}
                  favoriteIds={favoriteIds}
                  arValidity={arValidity}
                  selectedGroupId={selectedGroupId}
                  onSelectGroupId={setSelectedGroupId}
                  onOpenArStudio={handleOpenArStudio}
                  onOpenProduct={(p) => setDetailProductId(p.id)}
                  onToggleFavorite={(id) => void handleToggleFavorite(id)}
                  onQuickAddToBag={(p) => void handleAddToBag(p)}
                  onCustomButtonClick={handleCustomButtonClick}
                  onClearRecentlyTried={clearRecentlyTried}
                />
              )}

              {activeTab === 'AR_STUDIO' && (
                <ARTryOnStudio
                  lang={lang}
                  theme={theme}
                  onToggleTheme={toggleTheme}
                  onChangeLang={(next) => void handleLanguageChange(next)}
                  products={arCapableProducts}
                  selectedProduct={selectedArProduct}
                  favoriteIds={favoriteIds}
                  recentlyTriedIds={recentlyTriedIds}
                  bagCount={bagCount}
                  bagTotalUah={bagTotalUah}
                  arValidity={arValidity}
                  initialTestPack={arOpenWithTestPack}
                  onSelectProduct={(p) => setSelectedArProductId(p.id)}
                  onToggleFavorite={(id) => void handleToggleFavorite(id)}
                  onOpenProductDetail={(p) => setDetailProductId(p.id)}
                  onQuickAddToBag={(p, sz) => void handleAddToBag(p, sz)}
                  onOrderSet={(items) => void handleOrderSet(items)}
                  onRecordTriedProduct={recordRecentlyTried}
                  onNotify={showToast}
                  onCameraCaptureOpenChange={setArCameraCaptureOpen}
                />
              )}

              {activeTab === 'FAVORITES' && (
                <div className="space-y-4 pb-6">
                  <h1 className="font-serif text-2xl font-semibold text-[#18161B] dark:text-[#F5F2EC]">
                    {t(lang, 'navFavorites')}
                  </h1>
                  {favoriteProducts.length === 0 ? (
                    <div className="rounded-[24px] bg-[#FFFFFF] dark:bg-[#121216] border border-[#E5DDD0] dark:border-[#24242D] p-10 text-center space-y-2">
                      <Heart className="w-9 h-9 text-[#C56E5D] dark:text-[#D99E89] stroke-[1.3] mx-auto" />
                      <p className="font-serif text-xl text-[#18161B] dark:text-[#F5F2EC]">
                        {t(lang, 'favoritesEmpty')}
                      </p>
                      <p className="text-xs text-[#6B6572] dark:text-[#8E8A94]">
                        {t(lang, 'favoritesEmptyHint')}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
                      {favoriteProducts.map((product) => {
                        const favTitle = formatProductName(product, lang);
                        return (
                        <article
                          key={product.id}
                          className="rounded-[22px] bg-[#FFFFFF] dark:bg-[#121216] border border-[#E6DFD3] dark:border-[#22222A] p-2.5 flex flex-col"
                        >
                          <div className="relative aspect-square rounded-[16px] bg-[#F3EFE7] dark:bg-[#070709] overflow-hidden">
                            <button
                              type="button"
                              onClick={() => setDetailProductId(product.id)}
                              className="block w-full h-full"
                            >
                              <CatalogImage
                                src={product.photoUrl}
                                alt={favTitle}
                                className="w-full h-full object-cover"
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleFavorite(product.id)
                              }
                              aria-label={t(lang, 'removeFavorite')}
                              className="absolute top-1.5 right-1.5 min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full bg-white/75 dark:bg-transparent text-[#D15B47] dark:text-[#E59D8A]"
                            >
                              <Heart className="w-4 h-4 fill-current" />
                            </button>
                          </div>
                          <div className="pt-2.5 px-1 flex-1 flex flex-col justify-between gap-2">
                            <div>
                              <p className="text-[11px] text-[#8F6A20] dark:text-[#C6A86B] truncate">
                                {[
                                  formatProductCoating(product, lang, true),
                                  formatProductStone(product, lang, false),
                                ]
                                  .filter(Boolean)
                                  .join(' • ')}
                              </p>
                              <p className="text-[13px] font-medium text-[#18161B] dark:text-[#F5F2EC] line-clamp-2 mt-0.5">
                                {favTitle}
                              </p>
                              {(formatProductDimensions(product, lang, true) ||
                                product.weightGrams > 0) && (
                                <p className="text-[10.5px] text-[#6B6572] dark:text-[#9A95A2] truncate mt-1 tabular-nums">
                                  {[
                                    formatProductDimensions(
                                      product,
                                      lang,
                                      true
                                    ),
                                    product.weightGrams > 0
                                      ? `${product.weightGrams} ${t(lang, 'gramUnit')}`
                                      : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' • ')}
                                </p>
                              )}
                            </div>
                            <div className="space-y-2 pt-1">
                              <p className="text-[15px] font-semibold text-[#18161B] dark:text-[#F5F2EC] tabular-nums">
                                {formatUah(product.priceUah)}
                              </p>
                              <div className="flex gap-1.5">
                                {arValidity[product.id] === 'valid' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleOpenArStudio(product, false)
                                    }
                                    className="flex-1 min-h-[34px] rounded-full bg-[#F2EDE4] dark:bg-[#191820] border border-[#DDD4C4] dark:border-[#2D2C36] text-[11px] text-[#18161B] dark:text-[#F5F2EC]"
                                  >
                                    AR
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={!product.inStock}
                                  onClick={() => void handleAddToBag(product)}
                                  className="flex-1 min-h-[34px] rounded-full bg-[#E5C57B] text-[#14120E] text-[11px] font-semibold disabled:opacity-40"
                                >
                                  {t(lang, 'buy')}
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'BAG' && (
                <BagScreen
                  lang={lang}
                  authState={authState}
                  authBusy={authBusy}
                  authError={authError}
                  cartItems={effectiveCartItems}
                  productsById={productsById}
                  userProfile={userProfile}
                  onRequestSignIn={() => handleGoogleSignIn('BAG')}
                  onUpdateQty={handleUpdateCartQty}
                  onRemoveItem={handleRemoveCartItem}
                  onPlaceOrder={async (form) => {
                    const supabaseItems: CartItemInput[] = [];
                    const nonSupabaseCartItems: CartDocItem[] = [];
                    const itemSnapshots: OrderItemSnapshotInput[] = [];
                    const guestAccessCode = generateGuestAccessCode();

                    for (const ci of effectiveCartItems) {
                      const prod = productsById.get(ci.productId);
                      const variant = findMatchingVariant(
                        prod?.variants,
                        ci.selectedSize
                      );

                      if (
                        prod?.source === 'supabase' &&
                        !variant?.variant_id
                      ) {
                        const prodTitle = formatProductName(prod, lang);
                        const availSizes = (prod.variants ?? [])
                          .map((v) => v.variant_size)
                          .filter(Boolean)
                          .join(', ');
                        const mismatchMsg =
                          lang === 'UA'
                            ? `Обраний розмір «${ci.selectedSize}» для «${prodTitle}» не знайдено серед варіантів (${availSizes}). Оберіть розмір ще раз.`
                            : `Выбранный размер «${ci.selectedSize}» для «${prodTitle}» не найден среди вариантов (${availSizes}). Выберите размер заново.`;
                        console.error('[LoveLook Checkout] Variant mismatch:', {
                          productId: ci.productId,
                          selectedSize: ci.selectedSize,
                          variants: prod.variants,
                        });
                        return { ok: false, error: mismatchMsg };
                      }

                      const unitPrice = variant
                        ? Math.round(Number(variant.retail_price))
                        : Math.round(prod?.priceUah ?? 0);

                      itemSnapshots.push({
                        productName: prod
                          ? formatProductName(prod, lang)
                          : ci.productId,
                        size: ci.selectedSize || variant?.variant_size || '',
                        qty: ci.quantity,
                        unitPrice,
                        sku: variant?.variant_sku || prod?.ourSku || '',
                      });

                      if (prod?.source === 'supabase' && variant?.variant_id) {
                        supabaseItems.push({
                          variant_id: variant.variant_id,
                          qty: ci.quantity,
                          unit_price: Number(variant.retail_price),
                        });
                      } else {
                        nonSupabaseCartItems.push(ci);
                      }
                    }

                    // Never commit half of a mixed cart and then report failure on the other store.
                    if (supabaseItems.length && nonSupabaseCartItems.length) {
                      return { ok: false, error: lang === 'UA'
                        ? 'Товари з різних каталогів потрібно оформити окремо. Замовлення не створено.'
                        : 'Товары из разных каталогов нужно оформить отдельно. Заказ не создан.' };
                    }

                    const deliveryType: 'pickup' | 'nova_poshta' | 'ukrposhta' =
                      form.deliveryMethod === 'SELF_PICKUP'
                        ? 'pickup'
                        : form.carrier === 'UKRPOSHTA'
                          ? 'ukrposhta'
                          : 'nova_poshta';

                    const deliveryAddress =
                      form.deliveryMethod === 'SELF_PICKUP'
                        ? [
                            form.pickupPointLabel || form.pickupLocation,
                            form.comment,
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : [form.city, form.branchOrAddress, form.comment]
                            .filter(Boolean)
                            .join(', ');

                    if (userProfile) {
                      const updatedProfile: UserProfileDoc = {
                        ...userProfile,
                        deliveryMethod: form.deliveryMethod,
                        carrier: form.carrier,
                        pickupLocation: form.pickupLocation,
                        preferredMessenger: form.preferredMessenger,
                        messengerContact: form.messengerContact,
                        fullName: form.fullName,
                        phone: form.phone,
                        city: form.city,
                        branchOrAddress: form.branchOrAddress,
                      };
                      setUserProfile(updatedProfile);
                      void updateUserProfileStrict(updatedProfile).catch(
                        () => {}
                      );
                    }

                    // 1. Гостевой чекаут по умолчанию: сохраняем заказ + мессенджер + карточку клиента в Supabase
                    if (supabaseItems.length > 0 || (!authState && nonSupabaseCartItems.length > 0)) {
                      try {
                        const created = await submitOrderWithReserve({
                          customer_name: form.fullName,
                          customer_phone: form.phone,
                          delivery_type: deliveryType,
                          delivery_address: deliveryAddress || undefined,
                          payment_method: form.paymentMethod,
                          payment_status: 'UNPAID',
                          preferred_messenger: form.preferredMessenger,
                          messenger_contact: form.messengerContact || undefined,
                          guest_access_code: guestAccessCode,
                          set_discount_amount: 0,
                          items: supabaseItems,
                          item_snapshots: itemSnapshots,
                        });

                        // A committed order stays successful even if cart cleanup fails.
                        const purchased = new Set(effectiveCartItems.map(item => item.id));
                        const remaining = (items: CartDocItem[]) => items.filter(item => !purchased.has(item.id));
                        if (!authState) {
                          setGuestCart(remaining);
                        } else {
                          setCartItems(remaining);
                          for (const ci of effectiveCartItems) {
                            void removeCartItem(authState.uid, ci.id).catch(() =>
                              console.warn('[LoveLook] Cart cleanup pending')
                            );
                          }
                        }
                        if (supabaseItems.length) void refreshSupabaseCatalog();
                        return {
                          ok: true,
                          orderNumber: created.order_number,
                          accessCode: created.guest_access_code,
                        };
                      } catch (err: unknown) {
                        console.error(
                          '[LoveLook Checkout] onPlaceOrder failed:',
                          err
                        );
                        const message = extractCheckoutErrorMessage(err, lang);
                        void refreshSupabaseCatalog();
                        return { ok: false, error: message };
                      }
                    }

                    // 2. Если пользователь авторизован в Google и в корзине есть Firestore-товары
                    if (authState && nonSupabaseCartItems.length > 0) {
                      const firestoreRes = await placeOrderStrict({
                        uid: authState.uid,
                        customerEmail: authState.email,
                        cartItems: nonSupabaseCartItems,
                        productsById,
                        guestAccessCode,
                        ...form,
                        branchOrAddress:
                          form.deliveryMethod === 'SELF_PICKUP'
                            ? form.pickupPointLabel || form.branchOrAddress
                            : form.branchOrAddress,
                      });
                      return {
                        ...firestoreRes,
                        accessCode: guestAccessCode,
                      };
                    }

                    return {
                      ok: false,
                      error:
                        lang === 'UA'
                          ? 'Кошик порожній або не вдалося визначити товари для замовлення.'
                          : 'Корзина пуста или не удалось определить товары для заказа.',
                    };
                  }}
                  onGoToCatalog={() => setActiveTab('CATALOG')}
                  onGoToOrders={() => setActiveTab('ORDERS')}
                />
              )}

              {activeTab === 'ORDERS' && (
                <OrdersAndAdminScreen
                  lang={lang}
                  authState={authState}
                  authBusy={authBusy}
                  authError={authError}
                  orders={orders}
                  products={products}
                  storefrontConfig={storefrontConfig}
                  initialLookupOrder={deepLinkOrder || undefined}
                  initialLookupCode={deepLinkCode || undefined}
                  onClearInitialDeepLink={clearOrderDeepLink}
                  onSignIn={() => handleGoogleSignIn('ORDERS')}
                  onSignOut={async () => {
                    await signOutGoogle();
                    setActiveTab('CATALOG');
                  }}
                  onUpdateOrderStatus={updateOrderStatusStrict}
                  onUpdateOrderMeta={updateOrderAdminMetaStrict}
                  onSaveProduct={upsertCatalogProductStrict}
                  onDeleteProduct={deleteCatalogProduct}
                  onImportJson={importCatalogFromJson}
                  onSaveStorefrontConfig={saveStorefrontConfigStrict}
                  onOpenProductStudio={openSupabaseAdmin}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (hidden while in-app photo capture viewfinder is open) */}
      {!arCameraCaptureOpen && (
      <nav
        aria-label="Bottom Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#FAF7F2]/96 dark:bg-[#0B0B0E]/96 backdrop-blur-md border-t border-[#E5DDD0] dark:border-[#1E1E26] pb-safe transition-colors"
      >
        <div
          className="grid items-center h-[54px]"
          style={{
            gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))`,
          }}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id && !detailProduct;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setDetailProductId(null);
                  setArOpenWithTestPack(false);
                  setActiveTab(item.id);
                }}
                className={`relative flex flex-col items-center justify-center h-full px-1 transition-colors ${
                  active
                    ? 'text-[#8F6A20] dark:text-[#E5C57B]'
                    : 'text-[#6B6572] dark:text-[#8E8A94]'
                }`}
              >
                <span
                  className={`px-3 py-0.5 rounded-full transition-colors ${
                    active ? 'bg-[#F3E7CC] dark:bg-[#362B12]' : ''
                  }`}
                >
                  <Icon className="w-[17px] h-[17px]" />
                </span>
                <span className="text-[9.5px] font-medium mt-0.5 truncate max-w-full leading-none">
                  {item.label}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute top-1 right-2.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#E5C57B] text-[#14120E] text-[8.5px] font-bold flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-4 z-40 rounded-full bg-[#FFFFFF] dark:bg-[#121217] border border-[#D8B979] dark:border-[#E5C57B]/60 text-[#7A5915] dark:text-[#F5DFB0] px-4 py-2 text-xs font-medium shadow-xl"
        >
          {toast}
        </div>
      )}

      <PWAInstallBanner lang={lang} hidden={arCameraCaptureOpen} />
      <OfflineIndicator lang={lang} />
    </div>
  );
}
