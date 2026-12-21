import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  Edit3,
  Eye,
  EyeOff,
  FileJson,
  LogIn,
  LogOut,
  MessageCircle,
  Package,
  Plus,
  Repeat,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  createDefaultArContract,
} from '../lib/firestoreService';
import {
  CARRIER_NAMES,
  CATEGORY_NAMES,
  formatUah,
  MESSENGER_NAMES,
  ORDER_STATUS_NAMES,
  PAYMENT_METHOD_NAMES,
  PAYMENT_STATUS_NAMES,
  PICKUP_NAMES,
  t,
} from '../lib/i18n';
import {
  loadLocalGuestOrders,
  normalizePhoneDigits,
} from '../services/checkout';
import {
  AppLanguage,
  AuthState,
  CatalogProduct,
  CustomButton,
  GemstoneType,
  MetalType,
  NavTabId,
  OrderDoc,
  OrderStatus,
  PaymentStatus,
  ProductCategory,
  StorefrontConfig,
} from '../types/jewelry';
import {
  clearPanelSessionToken,
  verifyStoredPanelSessionOnServer,
} from '../lib/adminSession';
import { buildMessengerOrderLink } from '../utils/messengerLinks';
import { GuestOrdersPanel } from './GuestOrdersPanel';
import { StaffPasswordModal } from './StaffPasswordModal';

interface OrdersAndAdminScreenProps {
  lang: AppLanguage;
  authState: AuthState | null;
  authBusy: boolean;
  authError: { code?: string; message: string } | null;
  orders: OrderDoc[];
  products: CatalogProduct[];
  storefrontConfig: StorefrontConfig;
  initialLookupOrder?: string;
  initialLookupCode?: string;
  onClearInitialDeepLink?: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onUpdateOrderStatus: (
    orderId: string,
    status: OrderStatus
  ) => Promise<{ ok: boolean; error?: string }>;
  onUpdateOrderMeta?: (
    orderId: string,
    patch: { paymentStatus?: PaymentStatus; isNonPickup?: boolean }
  ) => Promise<{ ok: boolean; error?: string }>;
  onSaveProduct: (
    product: CatalogProduct
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteProduct: (
    productId: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onImportJson: (
    jsonText: string
  ) => Promise<{ ok: boolean; count: number; error?: string }>;
  onSaveStorefrontConfig: (
    config: StorefrontConfig
  ) => Promise<{ ok: boolean; error?: string }>;
  onOpenProductStudio?: () => void;
}

type AdminSubTab = 'ORDERS' | 'CATALOG' | 'STOREFRONT';

const ALL_ORDER_STATUSES: OrderStatus[] = [
  'NEW',
  'CONFIRMED',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
];

const ALL_PAYMENT_STATUSES: PaymentStatus[] = [
  'UNPAID',
  'PREPAID_PARTIAL',
  'PAID',
];

type AdminOrderFilter = 'ALL' | 'UNPAID' | 'REPEAT' | 'NON_PICKUP';

const HIDEABLE_NAV_KEYS: Array<{ key: NavTabId; label: string }> = [
  { key: 'AR_STUDIO', label: 'AR Примерка (AR_STUDIO)' },
  { key: 'CATALOG', label: 'Каталог (CATALOG)' },
  { key: 'FAVORITES', label: 'Избранное (FAVORITES)' },
  { key: 'BAG', label: 'Корзина (BAG)' },
];

export const OrdersAndAdminScreen: React.FC<OrdersAndAdminScreenProps> = ({
  lang,
  authState,
  authBusy,
  authError,
  orders,
  products,
  storefrontConfig,
  initialLookupOrder,
  initialLookupCode,
  onClearInitialDeepLink,
  onSignIn,
  onSignOut,
  onUpdateOrderStatus,
  onUpdateOrderMeta,
  onSaveProduct,
  onDeleteProduct,
  onImportJson,
  onSaveStorefrontConfig,
  onOpenProductStudio,
}) => {
  const [adminMode, setAdminMode] = useState(false);
  const [adminTab, setAdminTab] = useState<AdminSubTab>('ORDERS');
  const [orderFilter, setOrderFilter] = useState<AdminOrderFilter>('ALL');
  const [orderQuery, setOrderQuery] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [showGoogleSignInBox, setShowGoogleSignInBox] = useState(false);
  const [pendingProtectedAction, setPendingProtectedAction] = useState<
    null | 'STUDIO' | 'ADMIN_PANEL'
  >(null);
  const [checkingPanelSession, setCheckingPanelSession] = useState(false);

  // Never allow non-admin users (including managers or customers) to enter full adminMode
  useEffect(() => {
    if (!authState?.isAdmin) {
      setAdminMode(false);
    }
    if (!authState || (authState.role !== 'admin' && authState.role !== 'manager')) {
      setPendingProtectedAction(null);
    }
  }, [authState?.isAdmin, authState?.role]);

  const requestProtectedAccess = async (action: 'STUDIO' | 'ADMIN_PANEL') => {
    if (!authState) return;
    if (action === 'ADMIN_PANEL' && !authState.isAdmin) return;
    if (
      action === 'STUDIO' &&
      authState.role !== 'admin' &&
      authState.role !== 'manager'
    ) {
      return;
    }

    setCheckingPanelSession(true);
    const hasValidSession = await verifyStoredPanelSessionOnServer(authState.uid);
    setCheckingPanelSession(false);

    if (hasValidSession) {
      if (action === 'STUDIO') {
        onOpenProductStudio?.();
      } else {
        setAdminMode(true);
      }
      return;
    }

    setPendingProtectedAction(action);
  };

  // Агрегируем историю клиента по телефону / userId для меток «Повторный клиент» и «Был невыкуп»
  const customerHistoryMap = useMemo(() => {
    const stats = new Map<
      string,
      { totalOrders: number; nonPickupCount: number }
    >();
    const getKey = (o: OrderDoc) => {
      const phoneKey = normalizePhoneDigits(o.phone);
      if (phoneKey.length >= 7) return `tel:${phoneKey}`;
      if (o.userId) return `uid:${o.userId}`;
      return `mail:${(o.customerEmail || o.id).toLowerCase()}`;
    };
    for (const o of orders) {
      const key = getKey(o);
      const prev = stats.get(key) ?? { totalOrders: 0, nonPickupCount: 0 };
      prev.totalOrders += 1;
      if (o.isNonPickup) prev.nonPickupCount += 1;
      stats.set(key, prev);
    }
    return { stats, getKey };
  }, [orders]);

  // Admin Catalog CRUD state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [collectionName, setCollectionName] = useState('Xuping');
  const [category, setCategory] = useState<ProductCategory>('RINGS');
  const [priceUah, setPriceUah] = useState('450');
  const [oldPriceUah, setOldPriceUah] = useState('');
  const [defaultMetal, setDefaultMetal] =
    useState<MetalType>('YELLOW_GOLD_585');
  const [gemstone, setGemstone] = useState<GemstoneType>('DIAMOND');
  const [weightGrams, setWeightGrams] = useState('2.5');
  const [sizesText, setSizesText] = useState('16,5, 17, 17,5');
  const [lengthCm, setLengthCm] = useState('0');
  const [stockCount, setStockCount] = useState('5');
  const [photoUrl, setPhotoUrl] = useState('');
  const [arPrimaryUrl, setArPrimaryUrl] = useState('');
  const [description, setDescription] = useState('');
  const [published, setPublished] = useState(true);
  const [newArrival, setNewArrival] = useState(false);
  const [bestseller, setBestseller] = useState(false);

  // JSON Import
  const [jsonInput, setJsonInput] = useState('');

  // Storefront config draft
  const [sfDraft, setSfDraft] = useState<StorefrontConfig>(storefrontConfig);
  const [newGroupTitle, setNewGroupTitle] = useState('');
  const [newBtnLabel, setNewBtnLabel] = useState('');
  const [newBtnTarget, setNewBtnTarget] = useState('');

  useEffect(() => {
    setSfDraft(storefrontConfig);
  }, [storefrontConfig]);

  const currentDomain =
    typeof window !== 'undefined' ? window.location.hostname : '';

  if (!authState) {
    return (
      <div className="max-w-2xl mx-auto space-y-6 pb-8">
        {/* Вход через Google для сохранения истории покупок и накопительной скидки */}
        <div className="rounded-[24px] bg-white dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444]/80 p-4 space-y-3 shadow-sm dark:shadow-none">
          <button
            type="button"
            onClick={() => setShowGoogleSignInBox((v) => !v)}
            className="w-full flex items-center justify-between gap-3 text-left group transition-colors"
          >
            <span className="flex items-start gap-2.5 min-w-0 flex-1">
              <LogIn className="w-4 h-4 mt-0.5 text-[#9A7426] dark:text-[#D9B77A] shrink-0" />
              <span className="min-w-0 flex flex-col gap-0.5">
                <span className="text-xs sm:text-[13px] font-semibold leading-snug text-[#18161B] dark:text-[#F6F1E9] group-hover:text-[#8F6A20] dark:group-hover:text-[#D9B77A] transition-colors">
                  {t(lang, 'guestOrdersGoogleToggle')}
                </span>
                <span className="text-[11px] leading-snug text-[#5D5863] dark:text-[#B5AEB8] break-words">
                  {t(lang, 'guestOrdersGoogleToggleSubtitle')}
                </span>
              </span>
            </span>
            {showGoogleSignInBox ? (
              <ChevronUp className="w-4 h-4 text-[#5D5863] dark:text-[#B5AEB8] shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[#5D5863] dark:text-[#B5AEB8] shrink-0" />
            )}
          </button>

          {(showGoogleSignInBox || Boolean(authError)) && (
            <div className="space-y-3 pt-2 border-t border-[#E5DDD0] dark:border-[#2B2734]">
              <p className="text-xs text-[#5D5863] dark:text-[#B5AEB8] leading-relaxed">
                {t(lang, 'ordersSignInSubtitle')}
              </p>

              <button
                type="button"
                disabled={authBusy}
                onClick={() => void onSignIn()}
                className="w-full inline-flex items-center justify-center gap-2.5 min-h-[44px] px-6 rounded-full bg-[#F6ECD5] dark:bg-[#2B2734] border border-[#C9A353] dark:border-[#D9B77A]/60 text-[#6E4F12] dark:text-[#F8E3BA] text-xs font-semibold hover:bg-[#EFE0BC] dark:hover:bg-[#3D3018] disabled:opacity-50 transition-colors"
              >
                <LogIn className="w-4 h-4" />
                <span>{t(lang, 'signInGoogle')}</span>
              </button>

              {authError && (
                <div className="rounded-2xl bg-[#FCECE9] dark:bg-[#3E2922] border border-[#E0A194] dark:border-[#D99E89]/60 p-4 text-left text-xs text-[#A6382E] dark:text-[#FBE0D6] space-y-2">
                  <p className="font-semibold">
                    {authError.code === 'auth/unauthorized-domain'
                      ? 'Домен не добавлен в Firebase Authorized domains'
                      : 'Ошибка входа через Google'}
                  </p>
                  <p className="text-[#8E2D24] dark:text-[#F2B8B5]">{authError.message}</p>
                  {currentDomain && (
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(currentDomain);
                        setCopiedDomain(true);
                        setTimeout(() => setCopiedDomain(false), 2000);
                      }}
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-white dark:bg-[#211E28] text-[#18161B] dark:text-[#F6F1E9] border border-[#E5DDD0] dark:border-[#393444]"
                    >
                      {copiedDomain ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-[#167A5B] dark:text-[#77C9B2]" />
                          <span>Скопировано</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{currentDomain}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Гостевой просмотр статуса заказов и истории покупок без регистрации */}
        <GuestOrdersPanel
          lang={lang}
          initialOrderNumber={initialLookupOrder}
          initialAccessCode={initialLookupCode}
          onClearInitialDeepLink={onClearInitialDeepLink}
        />
      </div>
    );
  }

  const myOrders = orders.filter((o) => o.userId === authState.uid);
  const displayedOrders =
    authState.isAdmin && adminMode ? orders : myOrders;

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback((cur) => (cur === msg ? null : cur)), 3500);
  };

  const resetProductForm = () => {
    setEditingId(null);
    setName('');
    setCollectionName('Xuping');
    setCategory('RINGS');
    setPriceUah('450');
    setOldPriceUah('');
    setDefaultMetal('YELLOW_GOLD_585');
    setGemstone('DIAMOND');
    setWeightGrams('2.5');
    setSizesText('16,5, 17, 17,5');
    setLengthCm('0');
    setStockCount('5');
    setPhotoUrl('');
    setArPrimaryUrl('');
    setDescription('');
    setPublished(true);
    setNewArrival(false);
    setBestseller(false);
  };

  const loadProductToForm = (p: CatalogProduct) => {
    setEditingId(p.id);
    setName(p.name);
    setCollectionName(p.collection);
    setCategory(p.category);
    setPriceUah(String(p.priceUah));
    setOldPriceUah(p.oldPriceUah ? String(p.oldPriceUah) : '');
    setDefaultMetal(p.defaultMetal);
    setGemstone(p.gemstone);
    setWeightGrams(String(p.weightGrams));
    setSizesText(p.sizes.join(', '));
    setLengthCm(String(p.lengthCm));
    setStockCount(String(p.stockCount));
    setPhotoUrl(p.photoUrl);
    setArPrimaryUrl(p.arContract?.layers?.primary ?? '');
    setDescription(p.description);
    setPublished(p.published);
    setNewArrival(p.newArrival);
    setBestseller(p.bestseller);
  };

  const handleSaveProductSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const existing = editingId
      ? products.find((p) => p.id === editingId)
      : undefined;
    const baseContract = existing?.arContract
      ? createDefaultArContract(category, {
          ...existing.arContract,
          layers: {
            ...existing.arContract.layers,
            primary: arPrimaryUrl.trim(),
          },
        })
      : createDefaultArContract(category, {
          layers: {
            primary: arPrimaryUrl.trim(),
            secondary: '',
            back: '',
            specularMask: '',
          },
        });

    const parsedSizes = sizesText
      .split(/[,;]\s+(?=\d)|;\s*/)
      .map((s) => s.trim())
      .filter(Boolean);

    const stockNum = Math.max(0, Math.round(Number(stockCount) || 0));
    const product: CatalogProduct = {
      id: editingId ?? `prod_${Date.now().toString(36)}`,
      name: name.trim(),
      collection: collectionName.trim(),
      category,
      priceUah: Math.max(0, Math.round(Number(priceUah) || 0)),
      oldPriceUah:
        oldPriceUah.trim() && Number(oldPriceUah) > 0
          ? Math.round(Number(oldPriceUah))
          : undefined,
      defaultMetal,
      availableMetals: [defaultMetal],
      gemstone,
      weightGrams: Number(weightGrams) || 0,
      sizes: parsedSizes,
      lengthCm: Number(lengthCm) || 0,
      widthMm: existing?.widthMm ?? 0,
      heightMm: existing?.heightMm ?? 0,
      description: description.trim(),
      silhouette: existing?.silhouette ?? '',
      newArrival,
      bestseller,
      published,
      inStock: stockNum > 0,
      stockCount: stockNum,
      photoUrl: photoUrl.trim(),
      rating: existing?.rating ?? 5,
      reviewsCount: existing?.reviewsCount ?? 0,
      groupIds: existing?.groupIds ?? [],
      contractVersion: 2,
      arContract: baseContract,
    };

    const res = await onSaveProduct(product);
    setBusy(false);
    if (res.ok) {
      notify(editingId ? 'Товар обновлён в catalog' : 'Товар создан в catalog');
      resetProductForm();
    } else {
      notify(res.error ?? 'Ошибка сохранения');
    }
  };

  const handleJsonImportSubmit = async () => {
    if (!jsonInput.trim()) return;
    setBusy(true);
    const res = await onImportJson(jsonInput);
    setBusy(false);
    if (res.ok) {
      setJsonInput('');
      notify(`Импортировано ${res.count} товаров в catalog.`);
    } else {
      notify(res.error ?? 'Ошибка импорта JSON');
    }
  };

  const handleJsonFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setJsonInput(reader.result);
    };
    reader.readAsText(file);
  };

  const moveGroup = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= sfDraft.groups.length) return;
    const copy = [...sfDraft.groups];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, moved);
    setSfDraft({
      ...sfDraft,
      groups: copy.map((g, i) => ({ ...g, sortOrder: i })),
    });
  };

  const toggleGroupVisible = (id: string) => {
    setSfDraft({
      ...sfDraft,
      groups: sfDraft.groups.map((g) =>
        g.id === id ? { ...g, visible: !g.visible } : g
      ),
    });
  };

  const addCustomGroup = () => {
    if (!newGroupTitle.trim()) return;
    const id = `custom_${Date.now().toString(36)}`;
    setSfDraft({
      ...sfDraft,
      groups: [
        ...sfDraft.groups,
        {
          id,
          title: newGroupTitle.trim(),
          builtInCategory: null,
          visible: true,
          isBuiltIn: false,
          sortOrder: sfDraft.groups.length,
        },
      ],
    });
    setNewGroupTitle('');
  };

  const toggleHiddenButtonKey = (key: string) => {
    const exists = sfDraft.hiddenButtonKeys.includes(key);
    setSfDraft({
      ...sfDraft,
      hiddenButtonKeys: exists
        ? sfDraft.hiddenButtonKeys.filter((k) => k !== key)
        : [...sfDraft.hiddenButtonKeys, key],
    });
  };

  const addCustomButton = () => {
    if (!newBtnLabel.trim()) return;
    const btn: CustomButton = {
      id: `btn_${Date.now().toString(36)}`,
      label: newBtnLabel.trim(),
      placement: 'HERO',
      actionType: 'OPEN_GROUP',
      targetValue: newBtnTarget.trim(),
      visible: true,
    };
    setSfDraft({
      ...sfDraft,
      customButtons: [...sfDraft.customButtons, btn],
    });
    setNewBtnLabel('');
    setNewBtnTarget('');
  };

  const handleSaveStorefront = async () => {
    setBusy(true);
    const res = await onSaveStorefrontConfig(sfDraft);
    setBusy(false);
    notify(
      res.ok
        ? 'Настройки storefrontConfig/main сохранены'
        : res.error ?? 'Ошибка сохранения витрины'
    );
  };

  return (
    <div className="space-y-5 pb-8">
      {/* Account Header Bar */}
      <div className="rounded-[24px] bg-white dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 shadow-sm dark:shadow-none">
        <div className="flex items-center gap-3 min-w-0">
          {authState.photoURL ? (
            <img
              src={authState.photoURL}
              alt={authState.displayName}
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-full object-cover border border-[#C9A353]/70 dark:border-[#D9B77A]/60 shrink-0"
            />
          ) : (
            <div className="w-11 h-11 rounded-full bg-[#F6ECD5] dark:bg-[#3D3018] text-[#6E4F12] dark:text-[#F8E3BA] flex items-center justify-center font-serif text-lg shrink-0">
              {(authState.displayName || authState.email || 'A')[0].toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#18161B] dark:text-[#F6F1E9] truncate">
              {authState.displayName || authState.email}
            </p>
            <p className="text-xs text-[#5D5863] dark:text-[#B5AEB8] truncate">{authState.email}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenProductStudio &&
            (authState.role === 'admin' || authState.role === 'manager') && (
              <button
                type="button"
                disabled={checkingPanelSession}
                onClick={() => void requestProtectedAccess('STUDIO')}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full text-xs font-semibold border transition-colors bg-[#D9B77A] text-[#1F1708] border-[#C9A353] dark:border-[#D9B77A] hover:bg-[#E4C78F] disabled:opacity-60"
              >
                <Package className="w-4 h-4" />
                <span>
                  {authState.role === 'admin'
                    ? t(lang, 'manageStoreStudio')
                    : t(lang, 'manageProductsStudio')}
                </span>
              </button>
            )}

          {authState.isAdmin && (
            <button
              type="button"
              disabled={checkingPanelSession}
              onClick={() => {
                if (adminMode) {
                  setAdminMode(false);
                } else {
                  void requestProtectedAccess('ADMIN_PANEL');
                }
              }}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-full text-xs font-semibold border transition-colors disabled:opacity-60 ${
                adminMode
                  ? 'bg-[#D9B77A] text-[#1F1708] border-[#C9A353] dark:border-[#D9B77A]'
                  : 'bg-[#F6ECD5] dark:bg-[#3D3018] text-[#6E4F12] dark:text-[#F8E3BA] border-[#C9A353]/70 dark:border-[#D9B77A]/60'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{t(lang, 'adminPanel')}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              clearPanelSessionToken();
              setAdminMode(false);
              void onSignOut();
            }}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] border border-[#E2D9CB] dark:border-[#393444] text-xs font-medium text-[#18161B] dark:text-[#F6F1E9] hover:border-[#D46A5E] dark:hover:border-[#F2B8B5]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t(lang, 'signOut')}</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div className="rounded-2xl bg-[#E6F5EF] dark:bg-[#17362E] border border-[#167A5B]/40 dark:border-[#77C9B2] px-4 py-2.5 text-xs text-[#115E46] dark:text-[#C5F4E6] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Admin Sub-Navigation */}
      {authState.isAdmin && adminMode && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              ['ORDERS', `${t(lang, 'allOrders')} (${orders.length})`],
              ['CATALOG', `Каталог (${products.length})`],
              ['STOREFRONT', 'Витрина (storefrontConfig)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setAdminTab(id)}
              className={`min-h-[38px] px-4 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap ${
                adminTab === id
                  ? 'bg-[#D9B77A] text-[#1F1708] border-[#C9A353] dark:border-[#D9B77A]'
                  : 'bg-white dark:bg-[#2B2734] text-[#18161B] dark:text-[#F6F1E9] border-[#E5DDD0] dark:border-[#393444]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* ORDERS LIST (Customer or Admin) */}
      {(!adminMode || adminTab === 'ORDERS') && (() => {
        const isAdminOrdersView = Boolean(authState.isAdmin && adminMode);
        const q = orderQuery.trim().toLowerCase();
        const filteredOrders = displayedOrders.filter((ord) => {
          if (isAdminOrdersView) {
            const custKey = customerHistoryMap.getKey(ord);
            const stats = customerHistoryMap.stats.get(custKey);
            if (
              orderFilter === 'UNPAID' &&
              (ord.paymentStatus ?? 'UNPAID') === 'PAID'
            ) {
              return false;
            }
            if (orderFilter === 'NON_PICKUP' && !ord.isNonPickup && (stats?.nonPickupCount ?? 0) === 0) {
              return false;
            }
            if (orderFilter === 'REPEAT' && (stats?.totalOrders ?? 0) < 2) {
              return false;
            }
            if (q) {
              const hay = `${ord.orderNumber} ${ord.fullName} ${ord.phone} ${ord.city}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
          }
          return true;
        });

        return (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-serif text-2xl font-semibold text-[#18161B] dark:text-[#F6F1E9]">
                {isAdminOrdersView ? t(lang, 'allOrders') : t(lang, 'myOrders')}
              </h2>
            </div>

            {isAdminOrdersView && displayedOrders.length > 0 && (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#6B6572] dark:text-[#B5AEB8] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={orderQuery}
                    onChange={(e) => setOrderQuery(e.target.value)}
                    placeholder={t(lang, 'ordersSearchPlaceholder')}
                    className="w-full min-h-[38px] pl-9 pr-3.5 rounded-2xl bg-white dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9] placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/60 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
                  />
                </div>
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                  {(
                    [
                      ['ALL', t(lang, 'ordersFilterAll')],
                      ['UNPAID', t(lang, 'ordersFilterUnpaid')],
                      ['REPEAT', t(lang, 'ordersFilterRepeat')],
                      ['NON_PICKUP', t(lang, 'ordersFilterNonPickup')],
                    ] as const
                  ).map(([fid, label]) => (
                    <button
                      key={fid}
                      type="button"
                      onClick={() => setOrderFilter(fid)}
                      className={`min-h-[32px] px-3 rounded-full text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                        orderFilter === fid
                          ? 'bg-[#D9B77A] text-[#1F1708] border-[#C9A353] dark:border-[#D9B77A]'
                          : 'bg-white dark:bg-[#16141B] text-[#5D5863] dark:text-[#C8C3BC] border-[#E5DDD0] dark:border-[#393444] hover:border-[#C9A353] dark:hover:border-[#D9B77A]/50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredOrders.length === 0 ? (
              <div className="rounded-[24px] bg-white dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] p-10 text-center shadow-sm dark:shadow-none">
                <Package className="w-8 h-8 text-[#9A7426] dark:text-[#D9B77A] stroke-[1.3] mx-auto" />
                <p className="font-serif text-lg text-[#18161B] dark:text-[#F6F1E9] mt-2">
                  {t(lang, 'ordersEmpty')}
                </p>
              </div>
            ) : (
              filteredOrders.map((ord) => {
                const custKey = customerHistoryMap.getKey(ord);
                const custStats = customerHistoryMap.stats.get(custKey) ?? {
                  totalOrders: 1,
                  nonPickupCount: ord.isNonPickup ? 1 : 0,
                };
                const payStatus: PaymentStatus = ord.paymentStatus ?? 'UNPAID';
                const payMethod =
                  ord.paymentMethod ??
                  (ord.deliveryMethod === 'SELF_PICKUP'
                    ? 'PICKUP_PAY'
                    : 'COD_PREPAY');

                return (
                  <div
                    key={ord.id}
                    className={`rounded-[24px] bg-white dark:bg-[#211E28] border p-4 sm:p-5 space-y-3 shadow-sm dark:shadow-none ${
                      ord.isNonPickup || (isAdminOrdersView && custStats.nonPickupCount > 0)
                        ? 'border-[#E0A194] dark:border-[#D99E89]/65'
                        : 'border-[#E5DDD0] dark:border-[#393444]'
                    }`}
                  >
                    {/* Предупреждение для админа, если у клиента в истории был невыкуп */}
                    {isAdminOrdersView && custStats.nonPickupCount > 0 && (
                      <div className="rounded-xl bg-[#FCECE9] dark:bg-[#3E2220] border border-[#E0A194] dark:border-[#D99E89]/60 px-3 py-2 flex items-center gap-2 text-[11px] text-[#A6382E] dark:text-[#FFD8D3]">
                        <AlertTriangle className="w-3.5 h-3.5 text-[#B44236] dark:text-[#F2B8B5] shrink-0" />
                        <span className="font-medium leading-snug">
                          {t(lang, 'orderNonPickupWarning')} (
                          {custStats.nonPickupCount})
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-sm font-semibold text-[#18161B] dark:text-[#F6F1E9] tabular-nums">
                            #{ord.orderNumber}
                          </p>
                          {isAdminOrdersView && (
                            <>
                              {custStats.totalOrders >= 2 ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#E6F5EF] dark:bg-[#17362E] border border-[#167A5B]/30 dark:border-[#77C9B2]/40 text-[10px] font-semibold text-[#167A5B] dark:text-[#77C9B2]">
                                  <Repeat className="w-2.5 h-2.5" />
                                  <span>
                                    {t(lang, 'orderRepeatCustomerBadge')} ·{' '}
                                    {custStats.totalOrders}{' '}
                                    {t(lang, 'ordersCountShort')}
                                  </span>
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] text-[10px] font-medium text-[#5D5863] dark:text-[#B5AEB8]">
                                  {t(lang, 'orderFirstTimeCustomerBadge')}
                                </span>
                              )}
                              {ord.isNonPickup && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FCECE9] dark:bg-[#4A201E] border border-[#E0A194] dark:border-[#F2B8B5]/50 text-[10px] font-semibold text-[#A6382E] dark:text-[#F2B8B5]">
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  <span>{t(lang, 'orderNonPickupBadge')}</span>
                                </span>
                              )}
                            </>
                          )}
                        </div>

                        <p className="text-xs text-[#5D5863] dark:text-[#B5AEB8]">
                          {ord.fullName} · {ord.phone} ·{' '}
                          {new Date(ord.createdAt).toLocaleDateString(
                            t(lang, 'orderDateLocale')
                          )}
                        </p>

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] text-[#2D2A33] dark:text-[#E6E0EC]">
                            <Truck className="w-3 h-3 text-[#9A7426] dark:text-[#D9B77A] shrink-0" />
                            <span className="truncate max-w-[320px]">
                              {ord.deliveryMethod === 'SELF_PICKUP'
                                ? ord.branchOrAddress ||
                                  PICKUP_NAMES[lang][ord.pickupLocation] ||
                                  t(lang, 'selfPickup')
                                : `${CARRIER_NAMES[lang][ord.carrier]} · ${ord.city}, ${ord.branchOrAddress}`}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] text-[#2D2A33] dark:text-[#E6E0EC]">
                            <CreditCard className="w-3 h-3 text-[#9A7426] dark:text-[#D9B77A] shrink-0" />
                            <span>{PAYMENT_METHOD_NAMES[lang][payMethod]}</span>
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-semibold ${
                              payStatus === 'PAID'
                                ? 'bg-[#E6F5EF] dark:bg-[#17362E] text-[#167A5B] dark:text-[#77C9B2]'
                                : payStatus === 'PREPAID_PARTIAL'
                                  ? 'bg-[#F6ECD5] dark:bg-[#3D3018] text-[#6E4F12] dark:text-[#F8E3BA]'
                                  : 'bg-[#FCECE9] dark:bg-[#3E2922] text-[#A6382E] dark:text-[#F2B8B5]'
                            }`}
                          >
                            {t(lang, 'orderPaymentStatusLabel')}{' '}
                            {PAYMENT_STATUS_NAMES[lang][payStatus]}
                          </span>
                          {ord.preferredMessenger && (
                            <a
                              href={buildMessengerOrderLink({
                                messenger: ord.preferredMessenger,
                                orderNumber: ord.orderNumber,
                                accessCode: ord.guestAccessCode,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold border transition-colors ${
                                ord.preferredMessenger === 'TELEGRAM'
                                  ? 'bg-[#E8F6FD] dark:bg-[#132938] border-[#29ADEB]/60 dark:border-[#29ADEB]/50 text-[#0E5E86] dark:text-[#8CE0FF]'
                                  : 'bg-[#EFEAFF] dark:bg-[#231B3B] border-[#7D6BE8]/60 dark:border-[#9282FF]/50 text-[#4B39A8] dark:text-[#D0C7FF]'
                              }`}
                            >
                              {ord.preferredMessenger === 'TELEGRAM' ? (
                                <Send className="w-2.5 h-2.5 shrink-0" />
                              ) : (
                                <MessageCircle className="w-2.5 h-2.5 shrink-0" />
                              )}
                              <span>
                                {MESSENGER_NAMES[lang][ord.preferredMessenger]}
                                {ord.messengerContact
                                  ? ` · ${ord.messengerContact}`
                                  : ''}
                              </span>
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="font-serif text-lg font-semibold text-[#8F6A20] dark:text-[#D9B77A] tabular-nums">
                          {formatUah(ord.totalUah)}
                        </span>

                        {!isAdminOrdersView && (
                          <span
                            className={`px-3 py-1 rounded-full text-xs font-semibold ${
                              ord.status === 'CANCELLED'
                                ? 'bg-[#FCECE9] dark:bg-[#3E2922] text-[#A6382E] dark:text-[#F2B8B5]'
                                : ord.status === 'DELIVERED'
                                  ? 'bg-[#E6F5EF] dark:bg-[#17362E] text-[#167A5B] dark:text-[#C5F4E6]'
                                  : 'bg-[#F6ECD5] dark:bg-[#3D3018] text-[#6E4F12] dark:text-[#F8E3BA]'
                            }`}
                          >
                            {ORDER_STATUS_NAMES[lang][ord.status]}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Удобная панель управления заказом для админа: статус заказа, статус оплаты, отметка невыкупа */}
                    {isAdminOrdersView && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E5DDD0] dark:border-[#393444]/60">
                        <select
                          aria-label="Order status"
                          value={ord.status}
                          onChange={async (e) => {
                            const res = await onUpdateOrderStatus(
                              ord.id,
                              e.target.value as OrderStatus
                            );
                            notify(
                              res.ok
                                ? `${t(lang, 'orderStatusUpdated')} (#${ord.orderNumber})`
                                : res.error ?? 'Error'
                            );
                          }}
                          className="min-h-[34px] px-3 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-xs font-medium text-[#18161B] dark:text-[#F6F1E9]"
                        >
                          {ALL_ORDER_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {ORDER_STATUS_NAMES[lang][st]}
                            </option>
                          ))}
                        </select>

                        {onUpdateOrderMeta && (
                          <>
                            <select
                              aria-label="Payment status"
                              value={payStatus}
                              onChange={async (e) => {
                                const nextPay = e.target.value as PaymentStatus;
                                const res = await onUpdateOrderMeta(ord.id, {
                                  paymentStatus: nextPay,
                                });
                                notify(
                                  res.ok
                                    ? `${t(lang, 'orderPaymentUpdated')} (#${ord.orderNumber})`
                                    : res.error ?? 'Error'
                                );
                              }}
                              className="min-h-[34px] px-3 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#C9A353]/55 dark:border-[#D9B77A]/40 text-xs font-medium text-[#6E4F12] dark:text-[#F8E3BA]"
                            >
                              {ALL_PAYMENT_STATUSES.map((ps) => (
                                <option key={ps} value={ps}>
                                  {PAYMENT_STATUS_NAMES[lang][ps]}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={async () => {
                                const res = await onUpdateOrderMeta(ord.id, {
                                  isNonPickup: !ord.isNonPickup,
                                });
                                notify(
                                  res.ok
                                    ? `${t(lang, 'orderNonPickupUpdated')} (#${ord.orderNumber})`
                                    : res.error ?? 'Error'
                                );
                              }}
                              className={`min-h-[34px] px-3 rounded-full text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
                                ord.isNonPickup
                                  ? 'bg-[#FCECE9] dark:bg-[#4A201E] border-[#E0A194] dark:border-[#F2B8B5]/60 text-[#A6382E] dark:text-[#FFD8D3]'
                                  : 'bg-[#FAF7F2] dark:bg-[#16141B] border-[#E2D9CB] dark:border-[#393444] text-[#5D5863] dark:text-[#C8C3BC] hover:border-[#E0A194] dark:hover:border-[#D99E89]/60 hover:text-[#A6382E] dark:hover:text-[#F2B8B5]'
                              }`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>
                                {ord.isNonPickup
                                  ? t(lang, 'orderUnmarkNonPickup')
                                  : t(lang, 'orderMarkNonPickup')}
                              </span>
                            </button>
                          </>
                        )}
                      </div>
                    )}

                    <ul className="pt-2.5 border-t border-[#E5DDD0] dark:border-[#393444]/70 space-y-1 text-xs text-[#18161B] dark:text-[#F6F1E9]">
                      {ord.items.map((line, i) => (
                        <li key={`${ord.id}-${i}`}>{line}</li>
                      ))}
                    </ul>

                    {ord.comment && (
                      <p className="text-xs text-[#5D5863] dark:text-[#B5AEB8]">
                        {t(lang, 'orderCommentPrefix')} {ord.comment}
                      </p>
                    )}

                    {!adminMode && ord.status === 'NEW' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await onUpdateOrderStatus(
                            ord.id,
                            'CANCELLED'
                          );
                          notify(
                            res.ok
                              ? t(lang, 'orderCancelledNotice')
                              : res.error ?? 'Error'
                          );
                        }}
                        className="min-h-[36px] px-4 rounded-full bg-[#FCECE9] dark:bg-[#3E2922] border border-[#E0A194] dark:border-[#D99E89]/60 text-xs font-medium text-[#A6382E] dark:text-[#F2B8B5]"
                      >
                        {t(lang, 'cancelOrder')}
                      </button>
                    )}
                  </div>
                );
              })
            )}

            {/* Показываем также заказы Supabase, оформленные с этого устройства или по ссылке */}
            {!isAdminOrdersView &&
              (Boolean(initialLookupOrder) || loadLocalGuestOrders().length > 0) && (
                <div className="pt-4 border-t border-[#E5DDD0] dark:border-[#393444]/60">
                  <GuestOrdersPanel
                    lang={lang}
                    initialOrderNumber={initialLookupOrder}
                    initialAccessCode={initialLookupCode}
                    onClearInitialDeepLink={onClearInitialDeepLink}
                  />
                </div>
              )}
          </div>
        );
      })()}

      {/* ADMIN: CATALOG CRUD & JSON IMPORT */}
      {authState.isAdmin && adminMode && adminTab === 'CATALOG' && (
        <div className="space-y-5">
          {/* Product Editor Form */}
          <form
            onSubmit={handleSaveProductSubmit}
            className="rounded-[24px] bg-white dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] p-5 space-y-3.5 shadow-sm dark:shadow-none"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-xl font-semibold text-[#18161B] dark:text-[#F6F1E9]">
                {editingId ? 'Редактировать товар' : 'Новый товар в catalog'}
              </h3>
              {editingId && (
                <button
                  type="button"
                  onClick={resetProductForm}
                  className="text-xs text-[#8F6A20] dark:text-[#D9B77A] hover:underline"
                >
                  Создать новый
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Название товара"
                className="min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9]"
              />
              <input
                type="text"
                value={collectionName}
                onChange={(e) => setCollectionName(e.target.value)}
                placeholder="Коллекция / Производитель (Xuping, Fallon...)"
                className="min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9]"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ProductCategory)}
                className="min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9]"
              >
                {(
                  [
                    'EARRINGS',
                    'RINGS',
                    'BRACELETS',
                    'CHAINS',
                    'PENDANTS',
                  ] as ProductCategory[]
                ).map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_NAMES[lang][c]} ({c})
                  </option>
                ))}
              </select>

              <select
                value={defaultMetal}
                onChange={(e) => setDefaultMetal(e.target.value as MetalType)}
                className="min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9]"
              >
                {(
                  [
                    'YELLOW_GOLD_585',
                    'ROSE_GOLD_585',
                    'WHITE_GOLD_750',
                    'SILVER_925',
                    'PLATINUM_950',
                  ] as MetalType[]
                ).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>

              <input
                type="number"
                required
                min={0}
                value={priceUah}
                onChange={(e) => setPriceUah(e.target.value)}
                placeholder="Цена (грн)"
                className="min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9] tabular-nums"
              />
              <input
                type="number"
                min={0}
                value={oldPriceUah}
                onChange={(e) => setOldPriceUah(e.target.value)}
                placeholder="Старая цена (грн, опц.)"
                className="min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9] tabular-nums"
              />

              <select
                value={gemstone}
                onChange={(e) => setGemstone(e.target.value as GemstoneType)}
                className="min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9]"
              >
                {(
                  [
                    'DIAMOND',
                    'EMERALD',
                    'SAPPHIRE',
                    'RUBY',
                    'PEARL',
                    'CITRINE',
                    'NONE',
                  ] as GemstoneType[]
                ).map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>

              <input
                type="text"
                value={sizesText}
                onChange={(e) => setSizesText(e.target.value)}
                placeholder="Размеры (напр. 16,5; 17; 17,5)"
                className="min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9]"
              />

              <input
                type="number"
                step="0.1"
                value={weightGrams}
                onChange={(e) => setWeightGrams(e.target.value)}
                placeholder="Вес (г)"
                className="min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9]"
              />
              <input
                type="number"
                value={stockCount}
                onChange={(e) => setStockCount(e.target.value)}
                placeholder="Остаток (шт)"
                className="min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9]"
              />
            </div>

            <input
              type="url"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              placeholder="photoUrl — фото для карточки каталога"
              className="w-full min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9]"
            />

            <input
              type="url"
              value={arPrimaryUrl}
              onChange={(e) => setArPrimaryUrl(e.target.value)}
              placeholder="arContract.layers.primary — прозрачный PNG для AR (отдельно от photoUrl)"
              className="w-full min-h-[40px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9]"
            />

            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Описание товара"
              className="w-full p-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9]"
            />

            <div className="flex flex-wrap gap-4 text-xs text-[#18161B] dark:text-[#F6F1E9]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={published}
                  onChange={(e) => setPublished(e.target.checked)}
                  className="accent-[#D9B77A]"
                />
                <span>Опубликован</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newArrival}
                  onChange={(e) => setNewArrival(e.target.checked)}
                  className="accent-[#D9B77A]"
                />
                <span>Новинка</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bestseller}
                  onChange={(e) => setBestseller(e.target.checked)}
                  className="accent-[#D9B77A]"
                />
                <span>Хит</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-2 min-h-[42px] px-5 rounded-full bg-[#D9B77A] text-[#1F1708] text-xs font-semibold disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              <span>{editingId ? 'Сохранить изменения' : 'Добавить в catalog'}</span>
            </button>
          </form>

          {/* JSON Importer (with NEEDS_CHECK safety enforcement) */}
          <div className="rounded-[24px] bg-white dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] p-5 space-y-3 shadow-sm dark:shadow-none">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileJson className="w-4 h-4 text-[#9A7426] dark:text-[#D9B77A]" />
                <h3 className="font-serif text-lg font-semibold text-[#18161B] dark:text-[#F6F1E9]">
                  Импорт каталога из JSON
                </h3>
              </div>
              <label className="min-h-[34px] px-3.5 rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9] inline-flex items-center cursor-pointer hover:border-[#C9A353] dark:hover:border-[#D9B77A]">
                <span>Загрузить .json</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleJsonFileUpload}
                  className="hidden"
                />
              </label>
            </div>
            <p className="text-[11px] text-[#5D5863] dark:text-[#B5AEB8]">
              Для BRACELETS, CHAINS и PENDANTS со статусом NEEDS_CHECK
              автоматически отключаются WRIST_WRAP и маятниковая физика (RIGID).
            </p>
            <textarea
              rows={4}
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              placeholder='[{"id": "...", "name": "...", "category": "RINGS", "priceUah": 450, ...}]'
              className="w-full p-3 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] font-mono text-xs text-[#18161B] dark:text-[#F6F1E9]"
            />
            <button
              type="button"
              disabled={busy || !jsonInput.trim()}
              onClick={handleJsonImportSubmit}
              className="min-h-[40px] px-5 rounded-full bg-[#F6ECD5] dark:bg-[#3D3018] border border-[#C9A353] dark:border-[#D9B77A] text-[#6E4F12] dark:text-[#F8E3BA] text-xs font-semibold disabled:opacity-40"
            >
              Импортировать в Firestore
            </button>
          </div>

          {/* Existing Catalog List */}
          <div className="rounded-[24px] bg-white dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] divide-y divide-[#EAE3D7] dark:divide-[#393444]/60 shadow-sm dark:shadow-none">
            {products.map((p) => (
              <div
                key={p.id}
                className="p-3.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#18161B] dark:text-[#F6F1E9] truncate">
                    {p.name}
                  </p>
                  <p className="text-[#5D5863] dark:text-[#B5AEB8] tabular-nums">
                    {p.category} · {formatUah(p.priceUah)} · ост. {p.stockCount}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => loadProductToForm(p)}
                    aria-label="Edit"
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] text-[#8F6A20] dark:text-[#D9B77A]"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await onDeleteProduct(p.id);
                      notify(
                        res.ok ? 'Товар удалён' : res.error ?? 'Ошибка удаления'
                      );
                    }}
                    aria-label="Delete"
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-full bg-[#FCECE9] dark:bg-[#3E2922] text-[#A6382E] dark:text-[#F2B8B5]"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ADMIN: STOREFRONT CONFIG (storefrontConfig/main) */}
      {authState.isAdmin && adminMode && adminTab === 'STOREFRONT' && (
        <div className="rounded-[24px] bg-white dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] p-5 space-y-5 shadow-sm dark:shadow-none">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[#9A7426] dark:text-[#D9B77A]" />
            <h3 className="font-serif text-xl font-semibold text-[#18161B] dark:text-[#F6F1E9]">
              Управление storefrontConfig/main
            </h3>
          </div>

          {/* Groups Order & Visibility */}
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[#5D5863] dark:text-[#B5AEB8]">
              Группы категорий (порядок и видимость)
            </p>
            {sfDraft.groups.map((g, idx) => (
              <div
                key={g.id}
                className="rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <span className="font-medium text-[#18161B] dark:text-[#F6F1E9] truncate">
                  {g.title}{' '}
                  <span className="text-[#5D5863] dark:text-[#B5AEB8]">
                    ({g.builtInCategory ?? 'custom'})
                  </span>
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => moveGroup(idx, -1)}
                    className="p-1.5 rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] text-[#18161B] dark:text-[#F6F1E9]"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveGroup(idx, 1)}
                    className="p-1.5 rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] text-[#18161B] dark:text-[#F6F1E9]"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleGroupVisible(g.id)}
                    className={`p-1.5 rounded-full ${
                      g.visible
                        ? 'bg-[#E6F5EF] dark:bg-[#17362E] text-[#167A5B] dark:text-[#77C9B2]'
                        : 'bg-[#FCECE9] dark:bg-[#3E2922] text-[#A6382E] dark:text-[#F2B8B5]'
                    }`}
                  >
                    {g.visible ? (
                      <Eye className="w-3.5 h-3.5" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            ))}

            <div className="flex gap-2">
              <input
                type="text"
                value={newGroupTitle}
                onChange={(e) => setNewGroupTitle(e.target.value)}
                placeholder="Новая группа (напр. Брошки)"
                className="flex-1 min-h-[38px] px-3.5 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9]"
              />
              <button
                type="button"
                onClick={addCustomGroup}
                className="min-h-[38px] px-4 rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9]"
              >
                + Группа
              </button>
            </div>
          </div>

          {/* Hidden Bottom Nav Keys (ORDERS always visible) */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#5D5863] dark:text-[#B5AEB8]">
              Скрытие вкладок навигации (hiddenButtonKeys — «Заказы» всегда
              доступны)
            </p>
            <div className="flex flex-wrap gap-2">
              {HIDEABLE_NAV_KEYS.map((item) => {
                const hidden = sfDraft.hiddenButtonKeys.includes(item.key);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggleHiddenButtonKey(item.key)}
                    className={`min-h-[36px] px-3.5 rounded-full text-xs border ${
                      hidden
                        ? 'bg-[#FCECE9] dark:bg-[#3E2922] border-[#E0A194] dark:border-[#D99E89] text-[#A6382E] dark:text-[#F2B8B5]'
                        : 'bg-[#FAF7F2] dark:bg-[#16141B] border-[#E5DDD0] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9]'
                    }`}
                  >
                    {hidden ? `Скрыто: ${item.label}` : item.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Buttons */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#5D5863] dark:text-[#B5AEB8]">
              Кастомные кнопки (customButtons)
            </p>
            {sfDraft.customButtons.map((b) => (
              <div
                key={b.id}
                className="rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] px-3.5 py-2 flex items-center justify-between text-xs"
              >
                <span className="text-[#18161B] dark:text-[#F6F1E9]">
                  {b.label} → {b.targetValue || 'AR_STUDIO'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSfDraft({
                      ...sfDraft,
                      customButtons: sfDraft.customButtons.filter(
                        (x) => x.id !== b.id
                      ),
                    })
                  }
                  className="text-[#B44236] dark:text-[#F2B8B5]"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={newBtnLabel}
                onChange={(e) => setNewBtnLabel(e.target.value)}
                placeholder="Текст кнопки"
                className="min-h-[38px] px-3.5 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9]"
              />
              <input
                type="text"
                value={newBtnTarget}
                onChange={(e) => setNewBtnTarget(e.target.value)}
                placeholder="ID группы или URL"
                className="min-h-[38px] px-3.5 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9]"
              />
              <button
                type="button"
                onClick={addCustomButton}
                className="min-h-[38px] px-4 rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9]"
              >
                + Кнопка
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleSaveStorefront}
            className="min-h-[44px] px-6 rounded-full bg-[#D9B77A] text-[#1F1708] text-xs font-semibold disabled:opacity-50"
          >
            Сохранить storefrontConfig/main
          </button>
        </div>
      )}

      {(authState.role === 'admin' || authState.role === 'manager') && (
        <StaffPasswordModal
          open={Boolean(pendingProtectedAction)}
          lang={lang}
          uid={authState.uid}
          targetTitle={
            pendingProtectedAction === 'ADMIN_PANEL'
              ? t(lang, 'adminPanel')
              : authState.role === 'admin'
                ? t(lang, 'manageStoreStudio')
                : t(lang, 'manageProductsStudio')
          }
          onClose={() => setPendingProtectedAction(null)}
          onSuccess={() => {
            const nextAction = pendingProtectedAction;
            setPendingProtectedAction(null);
            if (nextAction === 'STUDIO') {
              onOpenProductStudio?.();
            } else if (nextAction === 'ADMIN_PANEL' && authState.isAdmin) {
              setAdminMode(true);
            }
          }}
        />
      )}
    </div>
  );
};
