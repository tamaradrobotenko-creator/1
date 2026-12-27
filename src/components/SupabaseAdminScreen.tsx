import { StoreContacts } from './StoreContacts';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Database,
  Edit3,
  Eye,
  EyeOff,
  FolderTree,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  MapPin,
  Menu,
  Package,
  PlusCircle,
  Receipt,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  buildStaffAuthHeaders,
  clearPanelSessionToken,
  verifyAdminPasswordOnServer,
  verifyStoredPanelSessionOnServer,
} from '../lib/adminSession';
import { t } from '../lib/i18n';
import { SUPABASE_MEDIA_BUCKET } from '../lib/supabase';
import { AppLanguage, AuthState, CatalogProduct, ProductCategory } from '../types/jewelry';
import { AdminCatalogEditor } from './AdminCatalogEditor';
import { AdminOrdersTab } from './AdminOrdersTab';
import { AdminPickupPointsTab } from './AdminPickupPointsTab';
import { AdminRolesPanel } from './AdminRolesPanel';
import { AdminTaxonomyTab } from './AdminTaxonomyTab';
import { SmartProductStudio } from './SmartProductStudio';
import { StorePosDeduction } from './StorePosDeduction';

function mapRawCategoryToProductCategory(raw: string): ProductCategory {
  switch (raw.trim().toLowerCase()) {
    case 'ring':
      return 'RINGS';
    case 'earring':
    case 'earrings':
      return 'EARRINGS';
    case 'chain':
    case 'necklace':
      return 'CHAINS';
    case 'pendant':
    case 'cross':
    case 'brooch':
      return 'PENDANTS';
    case 'bracelet':
    case 'cuff':
    case 'anklet':
    case 'set':
    default:
      return 'BRACELETS';
  }
}

function mapAdminRowToCatalogProduct(row: Record<string, unknown>): CatalogProduct {
  const id = String(row.id || '');
  const rawCategory = String(row.category || 'bracelet').toLowerCase();
  const variants = Array.isArray(row.product_variants)
    ? (row.product_variants as Array<Record<string, unknown>>)
        .filter((v) => !v.is_archived)
        .map((v, i) => {
          const stockQty = Math.max(0, Math.round(Number(v.stock_qty ?? 0) || 0));
          const reservedQty = Math.max(0, Math.round(Number(v.reserved_qty ?? 0) || 0));
          const availableQty =
            v.available_qty !== undefined && v.available_qty !== null
              ? Math.max(0, Math.round(Number(v.available_qty) || 0))
              : Math.max(stockQty - reservedQty, 0);
          return {
            variant_id: String(v.id || `v_${i}`),
            variant_size: String(v.variant_size || ''),
            retail_price: Number(v.retail_price || 0),
            available_qty: availableQty,
          };
        })
    : [];
  const totalAvailable = variants.reduce((s, v) => s + v.available_qty, 0);

  return {
    id: `sb_${id}`,
    ourSku: String(row.our_sku || ''),
    name: String(row.name_ua || row.name_ru || ''),
    nameUa: row.name_ua ? String(row.name_ua) : undefined,
    nameRu: row.name_ru ? String(row.name_ru) : undefined,
    description: String(row.description_ua || row.description_ru || ''),
    descriptionUa: row.description_ua ? String(row.description_ua) : undefined,
    descriptionRu: row.description_ru ? String(row.description_ru) : undefined,
    collection: '',
    category: mapRawCategoryToProductCategory(rawCategory),
    rawCategory,
    subgroupSlug: row.subgroup_slug ? String(row.subgroup_slug) : undefined,
    priceUah: variants[0]?.retail_price ?? 0,
    defaultMetal: 'YELLOW_GOLD_585',
    availableMetals: ['YELLOW_GOLD_585'],
    gemstone: 'NONE',
    stoneColors: Array.isArray(row.stone_colors) ? (row.stone_colors as string[]) : undefined,
    weightGrams: Number(row.weight_g || 0),
    sizes: variants.map((v) => v.variant_size).filter(Boolean),
    lengthCm: Number(row.base_length_cm || 0),
    widthMm: Number(row.width_mm || 0),
    heightMm: Number(row.height_mm || 0),
    silhouette: '',
    newArrival: false,
    bestseller: false,
    published: row.publication_status !== 'draft',
    inStock: totalAvailable > 0,
    stockCount: totalAvailable,
    photoUrl: String(row.catalog_image_url || ''),
    galleryImages: Array.isArray(row.gallery_images)
      ? (row.gallery_images as string[])
      : undefined,
    tryonSpriteUrl: row.tryon_sprite_url ? String(row.tryon_sprite_url) : null,
    tryonSpriteLeftUrl: row.tryon_sprite_left_url ? String(row.tryon_sprite_left_url) : null,
    tryonSpriteRightUrl: row.tryon_sprite_right_url ? String(row.tryon_sprite_right_url) : null,
    legacyArExempt: Boolean(row.legacy_ar_exempt === true),
    anchorX: Number(row.anchor_x ?? 0.5),
    anchorY: Number(row.anchor_y ?? 0.5),
    defaultScale: Number(row.default_scale ?? 1),
    baseAngleDeg: Number(row.base_angle_deg ?? 0),
    rating: 5,
    reviewsCount: 0,
    groupIds: [],
    contractVersion: 2,
    arContract: {
      sizeMm: { width: 20, height: 20 },
      source: { captureType: 'photo', needsWarp: false, warpMode: 'none' },
      layers: {
        primary: String(row.tryon_sprite_url || ''),
        secondary: '',
        back: '',
        specularMask: '',
      },
      anchors: { attachPoint: { x: 0.5, y: 0.5 }, pivotPoint: { x: 0.5, y: 0.5 } },
      occlusion: { mode: 'none', edgeFade: 0, applyToSecondary: false },
      physics: {
        enabled: false,
        mode: 'RIGID',
        stiffness: 0,
        damping: 0,
        gravityScale: 0,
        maxSwingDeg: 0,
      },
      optics: {
        brightness: 1,
        contrast: 1,
        saturation: 1,
        specularIntensity: 1,
        shadowOpacity: 0.3,
      },
      categoryConfig: {
        chainLengthCm: 45,
        defaultFinger: 'ring',
        splitMode: 'none',
        cutYFraction: 0.5,
        earringStyle: 'stud',
      },
      fitOffset: { x: 0, y: 0, scale: 1, rotationDeg: 0 },
      status: row.tryon_sprite_url ? 'ready' : 'draft',
    },
    variants,
    source: 'supabase',
  };
}

interface SupabaseAdminScreenProps {
  onBack: () => void;
  authState: AuthState | null;
  lang: AppLanguage;
  onSignIn?: () => Promise<void>;
  authBusy?: boolean;
}

type AdminSection =
  | 'CATALOG'
  | 'ADD_PRODUCT'
  | 'TAXONOMY'
  | 'ORDERS'
  | 'PICKUP_POINTS'
  | 'POS'
  | 'ROLES';

const MANAGER_ALLOWED_SECTIONS: ReadonlyArray<AdminSection> = [
  'CATALOG',
  'ADD_PRODUCT',
];

export const SupabaseAdminScreen: React.FC<SupabaseAdminScreenProps> = ({
  onBack,
  authState,
  lang,
  onSignIn,
  authBusy = false,
}) => {
  const [studioLang, setStudioLang] = useState<AppLanguage>(lang);
  const [studioInitialProduct, setStudioInitialProduct] = useState<CatalogProduct | null>(
    null
  );
  const [studioDuplicateProduct, setStudioDuplicateProduct] =
    useState<CatalogProduct | null>(null);
  const [studioInstanceKey, setStudioInstanceKey] = useState(0);
  const [catalogSkus, setCatalogSkus] = useState<string[]>([]);
  const [skusLoadState, setSkusLoadState] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle');
  const [skusLoadError, setSkusLoadError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [sessionChecking, setSessionChecking] = useState(true);
  const [sessionVerified, setSessionVerified] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [verifyingPassword, setVerifyingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [section, setSection] = useState<AdminSection>('CATALOG');

  useEffect(() => {
    setStudioLang(lang);
  }, [lang]);

  const staffRole: 'admin' | 'manager' | null =
    authState?.role === 'admin'
      ? 'admin'
      : authState?.role === 'manager'
        ? 'manager'
        : null;

  // Verify stored tab session token against server whenever auth user changes
  useEffect(() => {
    let cancelled = false;

    if (!authState || !staffRole) {
      setSessionVerified(false);
      setSessionChecking(false);
      if (authState?.role === 'customer') {
        clearPanelSessionToken();
      }
      return;
    }

    setSessionChecking(true);
    void verifyStoredPanelSessionOnServer(authState.uid).then((valid) => {
      if (cancelled) return;
      setSessionVerified(valid);
      setSessionChecking(false);
    });

    return () => {
      cancelled = true;
    };
  }, [authState?.uid, staffRole]);

  // Explicitly load existing SKUs once staff session is verified; NEVER treat failures as an empty catalog
  const loadCatalogSkus = useCallback(async () => {
    setSkusLoadState('loading');
    setSkusLoadError(null);
    try {
      const headers = await buildStaffAuthHeaders();
      const res = await fetch('/api/admin/products/catalog', {
        method: 'GET',
        headers,
      });
      if (!res.ok) {
        setSkusLoadState('error');
        setSkusLoadError(
          lang === 'UA'
            ? `Не вдалося завантажити список артикулів (HTTP ${res.status}).`
            : `Не удалось загрузить список артикулов (HTTP ${res.status}).`
        );
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        existingSkus?: string[];
        error?: string;
      };
      if (data.ok && Array.isArray(data.existingSkus)) {
        setCatalogSkus(data.existingSkus);
        setSkusLoadState('loaded');
        setSkusLoadError(null);
      } else {
        setSkusLoadState('error');
        setSkusLoadError(
          data.error ||
            (lang === 'UA'
              ? 'Сервер повернув некоректний список артикулів.'
              : 'Сервер вернул некорректный список артикулов.')
        );
      }
    } catch {
      setSkusLoadState('error');
      setSkusLoadError(
        lang === 'UA'
          ? 'Помилка мережі при завантаженні каталогу артикулів.'
          : 'Ошибка сети при загрузке каталога артикулов.'
      );
    }
  }, [lang]);

  useEffect(() => {
    if (!sessionVerified || skusLoadState !== 'idle') return;
    void loadCatalogSkus();
  }, [sessionVerified, skusLoadState, loadCatalogSkus]);

  const handleSkusLoadedFromCatalog = useCallback((skus: string[]) => {
    setCatalogSkus(skus);
    setSkusLoadState('loaded');
    setSkusLoadError(null);
  }, []);

  const handleCreateInSmartStudio = () => {
    setStudioInitialProduct(null);
    setStudioDuplicateProduct(null);
    setStudioInstanceKey((k) => k + 1);
    setMobileMenuOpen(false);
    setSection('ADD_PRODUCT');
  };

  const handleOpenInSmartStudio = (row: Record<string, unknown>) => {
    setStudioDuplicateProduct(null);
    setStudioInitialProduct(mapAdminRowToCatalogProduct(row));
    setStudioInstanceKey((k) => k + 1);
    setMobileMenuOpen(false);
    setSection('ADD_PRODUCT');
  };

  const handleDuplicateInSmartStudio = (row: Record<string, unknown>) => {
    setStudioInitialProduct(null);
    setStudioDuplicateProduct({
      ...mapAdminRowToCatalogProduct(row),
      legacyArExempt: false,
    });
    setStudioInstanceKey((k) => k + 1);
    setMobileMenuOpen(false);
    setSection('ADD_PRODUCT');
  };

  const isAdmin = staffRole === 'admin';
  const isManager = staffRole === 'manager';

  // Enforce allowed sections whenever role changes
  useEffect(() => {
    if (isManager && !MANAGER_ALLOWED_SECTIONS.includes(section)) {
      setSection('CATALOG');
    }
  }, [isManager, section]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authState || !staffRole || !passwordInput.trim() || verifyingPassword) {
      return;
    }

    setVerifyingPassword(true);
    setPasswordError(null);

    const res = await verifyAdminPasswordOnServer(passwordInput, authState.uid);
    setVerifyingPassword(false);

    if (res.ok) {
      setPasswordInput('');
      setPasswordError(null);
      setSessionVerified(true);
      return;
    }

    setPasswordInput('');
    if (res.notConfigured) {
      setPasswordError(t(lang, 'panelPasswordNotConfigured'));
    } else if (res.rateLimited) {
      setPasswordError(t(lang, 'panelPasswordRateLimited'));
    } else if (res.networkError) {
      setPasswordError(t(lang, 'panelPasswordNetworkError'));
    } else {
      setPasswordError(t(lang, 'panelPasswordInvalid'));
    }
  };

  const handleLock = () => {
    clearPanelSessionToken();
    setSessionVerified(false);
    setPasswordInput('');
    setPasswordError(null);
    onBack();
  };

  const isUa = lang === 'UA';

  // 1. Unauthenticated or unauthorized (customer)
  if (!staffRole) {
    const isSignedInCustomer = Boolean(authState && authState.role === 'customer');

    return (
      <div className="min-h-screen bg-[#0D0D10] text-neutral-100 px-4 py-8 flex flex-col items-center justify-center">
        <div className="w-full max-w-sm rounded-[28px] bg-[#16161C] border border-[#2B2A34] p-6 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-[#1F1F27] border border-[#2E2D38] text-xs text-neutral-200 hover:border-[#E5C158]/60"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>{t(lang, 'studioBackToShop')}</span>
            </button>
            <span className="text-[11px] font-mono text-neutral-400">
              LoveLook Studio
            </span>
          </div>

          {isSignedInCustomer ? (
            <div className="text-center space-y-3 pt-1">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-950/50 border border-rose-500/40 flex items-center justify-center text-rose-300">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h1 className="font-serif text-xl font-semibold text-[#F5F2EC]">
                {t(lang, 'studioAccessRestrictedTitle')}
              </h1>
              <p className="text-xs text-neutral-400 leading-relaxed">
                {t(lang, 'studioAccessRestrictedHint')}
              </p>
              {authState?.email && (
                <p className="text-[11px] font-mono text-neutral-500 break-all">
                  {authState.email}
                </p>
              )}
              <button
                type="button"
                onClick={onBack}
                className="w-full min-h-[44px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-sm font-semibold transition-colors"
              >
                {t(lang, 'studioBackToShop')}
              </button>
            </div>
          ) : (
            <div className="text-center space-y-4 pt-1">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#2B2212] border border-[#E5C158]/50 flex items-center justify-center text-[#E5C158]">
                <KeyRound className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h1 className="font-serif text-xl font-semibold text-[#F5F2EC]">
                  {isUa ? 'Вхід у робочий кабінет' : 'Вход в рабочий кабинет'}
                </h1>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {isUa
                    ? 'Увійдіть через Google-акаунт із призначеною роллю, щоб підтвердити доступ паролем.'
                    : 'Войдите через Google-аккаунт с назначенной ролью, чтобы подтвердить доступ паролем.'}
                </p>
              </div>
              {onSignIn && (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void onSignIn()}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-sm font-semibold disabled:opacity-50 transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{t(lang, 'signInGoogle')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 2. Authorized staff (admin or manager) — checking or requiring server-verified password
  if (sessionChecking || !sessionVerified) {
    return (
      <div className="min-h-screen bg-[#0D0D10] text-neutral-100 px-4 py-8 flex flex-col items-center justify-center">
        <div className="w-full max-w-sm rounded-[28px] bg-[#16161C] border border-[#2B2A34] p-6 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-[#1F1F27] border border-[#2E2D38] text-xs text-neutral-200 hover:border-[#E5C158]/60"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>{t(lang, 'studioBackToShop')}</span>
            </button>
            <span className="text-[11px] font-medium text-[#E5C158]">
              {isAdmin ? t(lang, 'roleAdminBadge') : t(lang, 'roleManagerBadge')}
            </span>
          </div>

          {sessionChecking ? (
            <div className="py-8 flex flex-col items-center justify-center gap-3 text-xs text-neutral-400">
              <Loader2 className="w-6 h-6 animate-spin text-[#E5C158]" />
              <span>{t(lang, 'panelPasswordChecking')}</span>
            </div>
          ) : (
            <>
              <div className="text-center space-y-2 pt-1">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-[#2B2212] border border-[#E5C158]/50 flex items-center justify-center text-[#E5C158]">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h1 className="font-serif text-xl font-semibold text-[#F5F2EC]">
                  {isAdmin
                    ? t(lang, 'manageStoreStudio')
                    : t(lang, 'manageProductsStudio')}
                </h1>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {t(lang, 'panelPasswordSubtitle')}
                </p>
              </div>

              <form onSubmit={handlePasswordSubmit} className="space-y-3">
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    autoFocus
                    disabled={verifyingPassword}
                    value={passwordInput}
                    onChange={(e) => {
                      setPasswordInput(e.target.value);
                      if (passwordError) setPasswordError(null);
                    }}
                    placeholder={t(lang, 'panelPasswordPlaceholder')}
                    className="w-full min-h-[46px] pl-4 pr-11 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword
                        ? t(lang, 'panelPasswordHideAria')
                        : t(lang, 'panelPasswordShowAria')
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-[#E5C158] transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {passwordError && (
                  <p className="text-xs text-rose-400 text-center leading-snug">
                    {passwordError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={!passwordInput.trim() || verifyingPassword}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-sm font-semibold disabled:opacity-45 transition-colors"
                >
                  {verifyingPassword && (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  )}
                  <span>
                    {verifyingPassword
                      ? t(lang, 'panelPasswordChecking')
                      : t(lang, 'panelPasswordSubmit')}
                  </span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    );
  }

  // 3. Verified staff workspace
  return (
    <div className="min-h-screen bg-[#0D0D10] text-neutral-100 px-3.5 sm:px-4 py-4 sm:py-6">
      <div
        className={`mx-auto space-y-4 transition-all ${
          section === 'ADD_PRODUCT'
            ? 'max-w-6xl'
            : section === 'CATALOG' ||
                section === 'TAXONOMY' ||
                section === 'ORDERS' ||
                section === 'PICKUP_POINTS' ||
                section === 'ROLES'
              ? 'max-w-5xl'
              : 'max-w-2xl'
        }`}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 min-h-[38px] px-3.5 rounded-full bg-[#191920] border border-[#2B2A34] text-xs font-medium text-[#F5F2EC] hover:border-[#E5C158]/60 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-[#E5C158]" />
            <span>{t(lang, 'studioBackToShop')}</span>
          </button>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Role Badge */}
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-medium ${
                isAdmin
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#2B2212] border-[#E5C158]/45 text-[#F8E3BA]'
              }`}
            >
              {isAdmin ? (
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Shield className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {isAdmin ? t(lang, 'roleAdminBadge') : t(lang, 'roleManagerBadge')}
              </span>
              {authState?.email && (
                <span className="hidden md:inline text-neutral-400 font-normal">
                  · {authState.email}
                </span>
              )}
            </div>

            <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#191920] border border-[#2B2A34] text-[11px] text-[#C8C3BC]">
              <Database className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>Supabase · {SUPABASE_MEDIA_BUCKET}</span>
            </div>

            <button
              type="button"
              onClick={handleLock}
              title={isUa ? 'Заблокувати панель' : 'Заблокировать панель'}
              className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-full bg-[#191920] border border-[#2B2A34] text-[11px] text-neutral-300 hover:border-rose-400/60 hover:text-rose-300 transition-colors"
            >
              <Lock className="w-3 h-3" />
              <span className="hidden sm:inline">{t(lang, 'signOut')}</span>
            </button>
          </div>
        </div>

        {isAdmin && <StoreContacts lang={lang} />}
        {/* Compact Mobile Hamburger Navigation (< lg) */}
        <div className="lg:hidden relative">
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-[#16161C] border border-[#2B2A34]">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label={isUa ? 'Меню панелі керування' : 'Меню панели управления'}
              className="inline-flex items-center gap-2 min-h-[38px] px-2.5 rounded-xl bg-[#1F1F27] border border-[#2E2D38] text-xs font-semibold text-[#F5F2EC] hover:border-[#E5C158]/60 shrink-0"
            >
              {mobileMenuOpen ? (
                <X className="w-4 h-4 text-[#E5C158]" />
              ) : (
                <Menu className="w-4 h-4 text-[#E5C158]" />
              )}
              <span>{isUa ? 'Меню' : 'Меню'}</span>
            </button>
            <span className="text-xs font-semibold text-[#E5C158] truncate">
              {section === 'CATALOG'
                ? isUa ? 'Товари' : 'Товары'
                : section === 'ADD_PRODUCT'
                  ? isUa ? 'Редактор товару' : 'Редактор товара'
                  : section === 'TAXONOMY'
                    ? isUa ? 'Категорії та кольори' : 'Категории и цвета'
                    : section === 'ORDERS'
                      ? isUa ? 'Замовлення' : 'Заказы'
                      : section === 'PICKUP_POINTS'
                        ? isUa ? 'Точки самовивозу' : 'Точки самовывоза'
                        : section === 'POS'
                          ? isUa ? 'Каса (Залишки)' : 'Касса (Остатки)'
                          : t(lang, 'staffRolesTab')}
            </span>
          </div>

          {mobileMenuOpen && (
            <div className="mt-2 p-2 rounded-2xl bg-[#16161C] border border-[#E5C158]/35 shadow-2xl space-y-1">
              <button
                type="button"
                onClick={() => {
                  setSection('CATALOG');
                  setMobileMenuOpen(false);
                }}
                className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition-colors ${
                  section === 'CATALOG'
                    ? 'bg-[#E5C158] text-[#14120E] font-semibold'
                    : 'text-neutral-200 hover:bg-white/5'
                }`}
              >
                <Edit3 className="w-4 h-4 shrink-0" />
                <span>{isUa ? 'Товари' : 'Товары'}</span>
              </button>

              <button
                type="button"
                onClick={handleCreateInSmartStudio}
                className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition-colors ${
                  section === 'ADD_PRODUCT'
                    ? 'bg-[#E5C158] text-[#14120E] font-semibold'
                    : 'text-neutral-200 hover:bg-white/5'
                }`}
              >
                <PlusCircle className="w-4 h-4 shrink-0" />
                <span>{isUa ? 'Додати товар' : 'Добавить товар'}</span>
              </button>

              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSection('TAXONOMY');
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition-colors ${
                      section === 'TAXONOMY'
                        ? 'bg-[#E5C158] text-[#14120E] font-semibold'
                        : 'text-neutral-200 hover:bg-white/5'
                    }`}
                  >
                    <FolderTree className="w-4 h-4 shrink-0" />
                    <span>{isUa ? 'Категорії та кольори' : 'Категории и цвета'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSection('ORDERS');
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition-colors ${
                      section === 'ORDERS'
                        ? 'bg-[#E5C158] text-[#14120E] font-semibold'
                        : 'text-neutral-200 hover:bg-white/5'
                    }`}
                  >
                    <Package className="w-4 h-4 shrink-0" />
                    <span>{isUa ? 'Замовлення' : 'Заказы'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSection('PICKUP_POINTS');
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition-colors ${
                      section === 'PICKUP_POINTS'
                        ? 'bg-[#E5C158] text-[#14120E] font-semibold'
                        : 'text-neutral-200 hover:bg-white/5'
                    }`}
                  >
                    <MapPin className="w-4 h-4 shrink-0" />
                    <span>{isUa ? 'Точки самовивозу' : 'Точки самовывоза'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSection('POS');
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition-colors ${
                      section === 'POS'
                        ? 'bg-[#E5C158] text-[#14120E] font-semibold'
                        : 'text-neutral-200 hover:bg-white/5'
                    }`}
                  >
                    <Receipt className="w-4 h-4 shrink-0" />
                    <span>{isUa ? 'Каса (Залишки)' : 'Касса (Остатки)'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSection('ROLES');
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl flex items-center gap-2.5 text-sm font-medium transition-colors ${
                      section === 'ROLES'
                        ? 'bg-[#E5C158] text-[#14120E] font-semibold'
                        : 'text-neutral-200 hover:bg-white/5'
                    }`}
                  >
                    <Users className="w-4 h-4 shrink-0" />
                    <span>{t(lang, 'staffRolesTab')}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Role-Filtered Desktop Main Tabs (lg+) */}
        <div
          className={`hidden lg:grid gap-2 p-1 rounded-2xl bg-[#16161C] border border-[#2B2A34] ${
            isAdmin ? 'lg:grid-cols-7' : 'lg:grid-cols-2'
          }`}
        >
          <button
            type="button"
            onClick={() => setSection('CATALOG')}
            className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
              section === 'CATALOG'
                ? 'bg-[#E5C158] text-[#14120E]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Edit3 className="w-4 h-4 shrink-0" />
            <span className="truncate">{isUa ? 'Товари' : 'Товары'}</span>
          </button>

          <button
            type="button"
            onClick={handleCreateInSmartStudio}
            className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
              section === 'ADD_PRODUCT'
                ? 'bg-[#E5C158] text-[#14120E]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <PlusCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {isUa ? 'Додати товар' : 'Добавить товар'}
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSection('TAXONOMY')}
              className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
                section === 'TAXONOMY'
                  ? 'bg-[#E5C158] text-[#14120E]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <FolderTree className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {isUa ? 'Категорії та кольори' : 'Категории и цвета'}
              </span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSection('ORDERS')}
              className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
                section === 'ORDERS'
                  ? 'bg-[#E5C158] text-[#14120E]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Package className="w-4 h-4 shrink-0" />
              <span className="truncate">{isUa ? 'Замовлення' : 'Заказы'}</span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSection('PICKUP_POINTS')}
              className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
                section === 'PICKUP_POINTS'
                  ? 'bg-[#E5C158] text-[#14120E]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <MapPin className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {isUa ? 'Точки самовивозу' : 'Точки самовывоза'}
              </span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSection('POS')}
              className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
                section === 'POS'
                  ? 'bg-[#E5C158] text-[#14120E]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Receipt className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {isUa ? 'Каса (Залишки)' : 'Касса (Остатки)'}
              </span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSection('ROLES')}
              className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
                section === 'ROLES'
                  ? 'bg-[#E5C158] text-[#14120E]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span className="truncate">{t(lang, 'staffRolesTab')}</span>
            </button>
          )}
        </div>

        {/* Strictly Role-Gated Section Render */}
        {section === 'CATALOG' ? (
          <AdminCatalogEditor
            canDelete={isAdmin}
            lang={lang}
            onOpenInSmartStudio={handleOpenInSmartStudio}
            onDuplicateInSmartStudio={handleDuplicateInSmartStudio}
            onCreateInSmartStudio={handleCreateInSmartStudio}
            onSkusLoaded={handleSkusLoadedFromCatalog}
          />
        ) : section === 'ADD_PRODUCT' ? (
          <SmartProductStudio
            key={studioInstanceKey}
            lang={studioLang}
            onLanguageChange={setStudioLang}
            existingSkus={catalogSkus}
            skusLoaded={skusLoadState === 'loaded'}
            skusError={skusLoadError}
            onRetryLoadSkus={() => void loadCatalogSkus()}
            initialProduct={studioInitialProduct}
            duplicateFromProduct={studioDuplicateProduct}
            onClose={() => {
              setStudioInitialProduct(null);
              setStudioDuplicateProduct(null);
              setSection('CATALOG');
            }}
            onSaved={(_pid, status) => {
              if (status === 'published') {
                setStudioInitialProduct(null);
                setStudioDuplicateProduct(null);
                void loadCatalogSkus();
                setSection('CATALOG');
              }
            }}
          />
        ) : section === 'TAXONOMY' && isAdmin ? (
          <AdminTaxonomyTab lang={lang} />
        ) : section === 'ORDERS' && isAdmin ? (
          <AdminOrdersTab lang={lang} />
        ) : section === 'PICKUP_POINTS' && isAdmin ? (
          <AdminPickupPointsTab lang={lang} />
        ) : section === 'POS' && isAdmin ? (
          <StorePosDeduction />
        ) : section === 'ROLES' && isAdmin ? (
          <AdminRolesPanel
            currentAdminEmail={authState?.email ?? ''}
            lang={lang}
          />
        ) : (
          <AdminCatalogEditor
            canDelete={isAdmin}
            lang={lang}
            onOpenInSmartStudio={handleOpenInSmartStudio}
            onDuplicateInSmartStudio={handleDuplicateInSmartStudio}
            onCreateInSmartStudio={handleCreateInSmartStudio}
            onSkusLoaded={handleSkusLoadedFromCatalog}
          />
        )}
      </div>
    </div>
  );
};
