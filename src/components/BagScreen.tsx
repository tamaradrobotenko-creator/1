import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  MessageCircle,
  Minus,
  Package,
  Phone,
  Plus,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  CARRIER_NAMES,
  formatProductName,
  formatUah,
  localizeVariantSize,
  MESSENGER_NAMES,
  METAL_NAMES,
  PAYMENT_METHOD_NAMES,
  PAYMENT_STATUS_NAMES,
  t,
} from '../lib/i18n';
import {
  AppLanguage,
  AuthState,
  CarrierType,
  CartDocItem,
  CatalogProduct,
  ContactMessenger,
  DeliveryMethod,
  PaymentMethod,
  PaymentStatus,
  PickupLocation,
  UserProfileDoc,
} from '../types/jewelry';
import { findMatchingVariant } from '../services/checkout';
import {
  fetchActivePickupPoints,
  getLocalizedPickupPoint,
  PickupPointRecord,
} from '../services/pickupPoints';
import {
  buildGuestOrderShareUrl,
  buildMessengerOrderLink,
  buildMessengerOrderSummaryText,
} from '../utils/messengerLinks';
import { CatalogImage } from './CatalogImage';

const CHECKOUT_DRAFT_KEY = 'aurelia_ar_checkout_draft';
const GUEST_CONTACT_KEY = 'lovelook_guest_contact_v1';

type NovaPoshtaPointType = 'BRANCH' | 'POSTOMAT';

interface CheckoutDraft {
  deliveryMethod?: DeliveryMethod;
  carrier?: CarrierType;
  novaPoshtaPointType?: NovaPoshtaPointType;
  postalIndex?: string;
  pickupLocation?: PickupLocation;
  pickupPointId?: string;
  paymentMethod?: PaymentMethod;
  preferredMessenger?: ContactMessenger;
  messengerContact?: string;
  fullName?: string;
  phone?: string;
  city?: string;
  branchOrAddress?: string;
  comment?: string;
}

interface PlacedOrderSummary {
  orderNumber: string;
  accessCode?: string;
  items: Array<{
    name: string;
    size?: string;
    quantity: number;
    lineTotalUah: number;
  }>;
  totalUah: number;
  deliveryLabel: string;
  deliveryAddress: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  preferredMessenger: ContactMessenger;
  messengerContact?: string;
  fullName: string;
  phone: string;
}

function loadCheckoutDraft(): CheckoutDraft {
  try {
    const sessionRaw = sessionStorage.getItem(CHECKOUT_DRAFT_KEY);
    if (sessionRaw) return JSON.parse(sessionRaw) as CheckoutDraft;
  } catch {
    // ignore
  }
  try {
    const savedContact = localStorage.getItem(GUEST_CONTACT_KEY);
    if (savedContact) return JSON.parse(savedContact) as CheckoutDraft;
  } catch {
    // ignore
  }
  return {};
}

interface BagScreenProps {
  lang: AppLanguage;
  authState: AuthState | null;
  authBusy: boolean;
  authError: { code?: string; message: string } | null;
  cartItems: CartDocItem[];
  productsById: Map<string, CatalogProduct>;
  userProfile: UserProfileDoc | null;
  onRequestSignIn: () => Promise<void>;
  onUpdateQty: (item: CartDocItem, nextQty: number) => void;
  onRemoveItem: (cartItemId: string) => void;
  onPlaceOrder: (form: {
    deliveryMethod: DeliveryMethod;
    carrier: CarrierType;
    pickupLocation: PickupLocation;
    pickupPointId?: string;
    pickupPointLabel?: string;
    paymentMethod: PaymentMethod;
    preferredMessenger: ContactMessenger;
    messengerContact: string;
    termsAccepted: boolean;
    fullName: string;
    phone: string;
    city: string;
    branchOrAddress: string;
    comment: string;
  }) => Promise<{
    ok: boolean;
    orderNumber?: string;
    accessCode?: string;
    error?: string;
  }>;
  onGoToCatalog: () => void;
  onGoToOrders: () => void;
}

export const BagScreen: React.FC<BagScreenProps> = ({
  lang,
  authState,
  authBusy,
  authError,
  cartItems,
  productsById,
  userProfile,
  onRequestSignIn,
  onUpdateQty,
  onRemoveItem,
  onPlaceOrder,
  onGoToCatalog,
  onGoToOrders,
}) => {
  const initialDraft = loadCheckoutDraft();

  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>(
    initialDraft.deliveryMethod ?? userProfile?.deliveryMethod ?? 'CARRIER'
  );
  const [carrier, setCarrier] = useState<CarrierType>(
    initialDraft.carrier === 'UKRPOSHTA'
      ? 'UKRPOSHTA'
      : userProfile?.carrier === 'UKRPOSHTA'
        ? 'UKRPOSHTA'
        : 'NOVA_POSHTA'
  );
  const [novaPoshtaPointType, setNovaPoshtaPointType] =
    useState<NovaPoshtaPointType>(
      initialDraft.novaPoshtaPointType ?? 'BRANCH'
    );
  const [postalIndex, setPostalIndex] = useState(
    initialDraft.postalIndex ?? ''
  );
  const [pickupLocation, setPickupLocation] = useState<PickupLocation>(
    initialDraft.pickupLocation ?? userProfile?.pickupLocation ?? 'KYIV_CENTER'
  );
  const [pickupPoints, setPickupPoints] = useState<PickupPointRecord[]>([]);
  const [pickupPointsLoading, setPickupPointsLoading] = useState(true);
  const [selectedPickupPointId, setSelectedPickupPointId] = useState<string>(
    initialDraft.pickupPointId ?? ''
  );
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() => {
    if (
      initialDraft.paymentMethod === 'FULL_PREPAY' ||
      initialDraft.paymentMethod === 'COD_PREPAY' ||
      initialDraft.paymentMethod === 'PICKUP_PAY'
    ) {
      return initialDraft.paymentMethod;
    }
    return (initialDraft.deliveryMethod ?? userProfile?.deliveryMethod) ===
      'SELF_PICKUP'
      ? 'PICKUP_PAY'
      : 'FULL_PREPAY';
  });
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsExpanded, setTermsExpanded] = useState(false);
  const [preferredMessenger, setPreferredMessenger] = useState<ContactMessenger>(
    initialDraft.preferredMessenger === 'VIBER' ||
      userProfile?.preferredMessenger === 'VIBER'
      ? 'VIBER'
      : 'TELEGRAM'
  );
  const [messengerContact, setMessengerContact] = useState(
    initialDraft.messengerContact ?? userProfile?.messengerContact ?? ''
  );
  const [fullName, setFullName] = useState(
    initialDraft.fullName ?? userProfile?.fullName ?? ''
  );
  const [phone, setPhone] = useState(
    initialDraft.phone ?? userProfile?.phone ?? ''
  );
  const [city, setCity] = useState(
    initialDraft.city ?? userProfile?.city ?? ''
  );
  const [branchOrAddress, setBranchOrAddress] = useState(
    initialDraft.branchOrAddress ?? userProfile?.branchOrAddress ?? ''
  );
  const [comment, setComment] = useState(initialDraft.comment ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placedOrderSummary, setPlacedOrderSummary] =
    useState<PlacedOrderSummary | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);

  useEffect(() => {
    try {
      const draft: CheckoutDraft = {
        deliveryMethod,
        carrier,
        novaPoshtaPointType,
        postalIndex,
        pickupLocation,
        pickupPointId: selectedPickupPointId || undefined,
        paymentMethod,
        preferredMessenger,
        messengerContact,
        fullName,
        phone,
        city,
        branchOrAddress,
        comment,
      };
      sessionStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore storage failure
    }
  }, [
    deliveryMethod,
    carrier,
    novaPoshtaPointType,
    postalIndex,
    pickupLocation,
    selectedPickupPointId,
    paymentMethod,
    preferredMessenger,
    messengerContact,
    fullName,
    phone,
    city,
    branchOrAddress,
    comment,
  ]);

  // Dynamically load active self-pickup locations from Supabase
  useEffect(() => {
    let cancelled = false;
    setPickupPointsLoading(true);
    void fetchActivePickupPoints().then((activeList) => {
      if (cancelled) return;
      setPickupPoints(activeList);
      setPickupPointsLoading(false);
      if (activeList.length === 0) {
        setDeliveryMethod((prev) => (prev === 'SELF_PICKUP' ? 'CARRIER' : prev));
        setPaymentMethod((prev) => (prev === 'PICKUP_PAY' ? 'FULL_PREPAY' : prev));
        setSelectedPickupPointId('');
      } else {
        setSelectedPickupPointId((prev) =>
          activeList.some((p) => p.id === prev) ? prev : activeList[0].id
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!userProfile) return;
    if (!initialDraft.deliveryMethod) {
      setDeliveryMethod(userProfile.deliveryMethod);
    }
    if (!initialDraft.carrier && userProfile.carrier !== 'MEEST') {
      setCarrier(userProfile.carrier);
    }
    if (!initialDraft.pickupLocation) {
      setPickupLocation(userProfile.pickupLocation);
    }
    if (!initialDraft.preferredMessenger && userProfile.preferredMessenger) {
      setPreferredMessenger(userProfile.preferredMessenger);
    }
    if (!messengerContact && userProfile.messengerContact) {
      setMessengerContact(userProfile.messengerContact);
    }
    if (!fullName && userProfile.fullName) setFullName(userProfile.fullName);
    if (!phone && userProfile.phone) setPhone(userProfile.phone);
    if (!city && userProfile.city) setCity(userProfile.city);
    if (!branchOrAddress && userProfile.branchOrAddress) {
      setBranchOrAddress(userProfile.branchOrAddress);
    }
  }, [userProfile]);

  const resolved = cartItems
    .map((ci) => {
      const product = productsById.get(ci.productId);
      if (!product) return null;
      const matchedVariant =
        findMatchingVariant(product.variants, ci.selectedSize) ??
        product.variants?.[0] ??
        null;
      const unitPriceUah = matchedVariant
        ? Math.round(matchedVariant.retail_price)
        : product.priceUah;
      return {
        item: ci,
        product,
        variant: matchedVariant,
        unitPriceUah,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const totalUah = resolved.reduce(
    (sum, r) => sum + r.unitPriceUah * r.item.quantity,
    0
  );
  const totalUnits = resolved.reduce((sum, r) => sum + r.item.quantity, 0);

  // Гостевое оформление заказа активно по умолчанию без регистрации и пароля
  const canSubmitDirectly = true;
  void authState;
  void authBusy;
  void authError;
  void onRequestSignIn;

  // Удобный выбор способа доставки в 1 нажатие: Новая Почта | Укрпошта | Самовывоз
  const activeDeliveryChoice: 'NOVA_POSHTA' | 'UKRPOSHTA' | 'SELF_PICKUP' =
    deliveryMethod === 'SELF_PICKUP'
      ? 'SELF_PICKUP'
      : carrier === 'UKRPOSHTA'
        ? 'UKRPOSHTA'
        : 'NOVA_POSHTA';

  const selectDeliveryChoice = (
    choice: 'NOVA_POSHTA' | 'UKRPOSHTA' | 'SELF_PICKUP'
  ) => {
    setError(null);
    if (choice === 'SELF_PICKUP') {
      setDeliveryMethod('SELF_PICKUP');
      if (paymentMethod === 'COD_PREPAY') {
        setPaymentMethod('PICKUP_PAY');
      }
    } else {
      setDeliveryMethod('CARRIER');
      setCarrier(choice);
      if (paymentMethod === 'PICKUP_PAY') {
        setPaymentMethod('FULL_PREPAY');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!canSubmitDirectly) {
      await onRequestSignIn();
      return;
    }

    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();
    const phoneDigits = trimmedPhone.replace(/\D/g, '');

    if (trimmedName.length < 3) {
      setError(
        lang === 'UA'
          ? 'Вкажіть ПІБ отримувача (мінімум 3 символи).'
          : 'Укажите ФИО получателя (минимум 3 символа).'
      );
      return;
    }
    if (phoneDigits.length < 10) {
      setError(
        lang === 'UA'
          ? 'Вкажіть коректний номер телефону, наприклад +380 67 123 45 67.'
          : 'Укажите корректный номер телефона, например +380 67 123 45 67.'
      );
      return;
    }

    const trimmedCity = city.trim();
    const trimmedBranch = branchOrAddress.trim();
    const cleanIndex = postalIndex.replace(/\D/g, '').slice(0, 5);

    if (deliveryMethod === 'CARRIER') {
      if (!trimmedCity) {
        setError(
          lang === 'UA'
            ? 'Вкажіть місто або населений пункт доставки.'
            : 'Укажите город или населённый пункт доставки.'
        );
        return;
      }
      if (carrier === 'UKRPOSHTA' && cleanIndex.length > 0 && cleanIndex.length < 5) {
        setError(
          lang === 'UA'
            ? 'Поштовий індекс Укрпошти складається з 5 цифр (наприклад, 01001).'
            : 'Почтовый индекс Укрпошты состоит из 5 цифр (например, 01001).'
        );
        return;
      }
      if (!trimmedBranch && !(carrier === 'UKRPOSHTA' && cleanIndex.length === 5)) {
        setError(
          carrier === 'NOVA_POSHTA'
            ? lang === 'UA'
              ? 'Вкажіть номер відділення або поштомата Нової Пошти.'
              : 'Укажите номер отделения или почтомата Новой Почты.'
            : lang === 'UA'
              ? 'Вкажіть індекс (5 цифр) або номер відділення Укрпошти.'
              : 'Укажите почтовый индекс (5 цифр) или отделение Укрпошты.'
        );
        return;
      }
    }

    const selectedPickupPoint =
      pickupPoints.find((p) => p.id === selectedPickupPointId) ??
      pickupPoints[0] ??
      null;

    if (deliveryMethod === 'SELF_PICKUP' && !selectedPickupPoint) {
      setError(
        lang === 'UA'
          ? 'Наразі немає доступних точок самовивозу. Оберіть доставку Новою Поштою або Укрпоштою.'
          : 'Сейчас нет доступных точек самовывоза. Выберите доставку Новой Почтой или Укрпоштой.'
      );
      return;
    }

    if (!termsAccepted) {
      setError(t(lang, 'checkoutTermsError'));
      return;
    }

    const effectivePaymentMethod: PaymentMethod =
      deliveryMethod === 'SELF_PICKUP' && paymentMethod === 'COD_PREPAY'
        ? 'PICKUP_PAY'
        : deliveryMethod === 'CARRIER' && paymentMethod === 'PICKUP_PAY'
          ? 'FULL_PREPAY'
          : paymentMethod;

    // Формируем структурированный адрес для сохранения в Supabase / Firestore без изменения схемы БД
    let formattedBranch = trimmedBranch;
    if (deliveryMethod === 'CARRIER' && carrier === 'NOVA_POSHTA') {
      const pointPrefix =
        novaPoshtaPointType === 'POSTOMAT'
          ? lang === 'UA'
            ? 'Поштомат'
            : 'Почтомат'
          : lang === 'UA'
            ? 'Відділення'
            : 'Отделение';
      const alreadyHasKeyword = /отделен|відділен|почтомат|поштомат/i.test(
        trimmedBranch
      );
      formattedBranch = alreadyHasKeyword
        ? trimmedBranch
        : `${pointPrefix} ${trimmedBranch}`;
    } else if (deliveryMethod === 'CARRIER' && carrier === 'UKRPOSHTA') {
      const parts = [
        cleanIndex ? `${lang === 'UA' ? 'Індекс' : 'Индекс'} ${cleanIndex}` : '',
        trimmedBranch,
      ].filter(Boolean);
      formattedBranch = parts.join(', ');
    }

    const pickupPointSummary = selectedPickupPoint
      ? getLocalizedPickupPoint(selectedPickupPoint, lang).summary
      : '';

    // Сохраняем снимок состава заказа до очистки корзины для экрана подтверждения
    const snapshotItems = resolved.map((r) => ({
      name: formatProductName(r.product, lang),
      size: localizeVariantSize(r.item.selectedSize, lang),
      quantity: r.item.quantity,
      lineTotalUah: r.unitPriceUah * r.item.quantity,
    }));
    const deliveryLabel =
      deliveryMethod === 'SELF_PICKUP'
        ? t(lang, 'selfPickup')
        : CARRIER_NAMES[lang][carrier];
    const deliveryAddress =
      deliveryMethod === 'SELF_PICKUP'
        ? pickupPointSummary
        : [trimmedCity, formattedBranch].filter(Boolean).join(', ');

    setSubmitting(true);
    const res = await onPlaceOrder({
      deliveryMethod,
      carrier,
      pickupLocation,
      pickupPointId:
        deliveryMethod === 'SELF_PICKUP' ? selectedPickupPoint?.id : undefined,
      pickupPointLabel:
        deliveryMethod === 'SELF_PICKUP' ? pickupPointSummary : undefined,
      paymentMethod: effectivePaymentMethod,
      preferredMessenger,
      messengerContact: messengerContact.trim(),
      termsAccepted,
      fullName: trimmedName,
      phone: trimmedPhone,
      city: trimmedCity,
      branchOrAddress: formattedBranch,
      comment: comment.trim(),
    });
    setSubmitting(false);

    if (res.ok && res.orderNumber) {
      setPlacedOrderSummary({
        orderNumber: res.orderNumber,
        accessCode: res.accessCode,
        items: snapshotItems,
        totalUah,
        deliveryLabel,
        deliveryAddress,
        paymentMethod: effectivePaymentMethod,
        paymentStatus: 'UNPAID',
        preferredMessenger,
        messengerContact: messengerContact.trim() || undefined,
        fullName: trimmedName,
        phone: trimmedPhone,
      });
      setComment('');
      setTermsAccepted(false);
      try {
        sessionStorage.removeItem(CHECKOUT_DRAFT_KEY);
        localStorage.setItem(
          GUEST_CONTACT_KEY,
          JSON.stringify({
            deliveryMethod,
            carrier,
            novaPoshtaPointType,
            postalIndex,
            pickupLocation,
            pickupPointId: selectedPickupPointId || undefined,
            paymentMethod: effectivePaymentMethod,
            preferredMessenger,
            messengerContact: messengerContact.trim(),
            fullName: trimmedName,
            phone: trimmedPhone,
            city: trimmedCity,
            branchOrAddress: trimmedBranch,
          } satisfies CheckoutDraft)
        );
      } catch {
        // ignore
      }
    } else {
      setError(
        res.error ??
          (lang === 'UA'
            ? 'Не вдалося оформити замовлення.'
            : 'Не удалось оформить заказ.')
      );
    }
  };

  // Подробный экран подтверждения заказа с номером, кодом отслеживания, составом и ссылкой на мессенджер
  if (placedOrderSummary) {
    const messengerHref = buildMessengerOrderLink({
      messenger: placedOrderSummary.preferredMessenger,
      orderNumber: placedOrderSummary.orderNumber,
      accessCode: placedOrderSummary.accessCode,
    });
    const shareUrl = buildGuestOrderShareUrl({
      orderNumber: placedOrderSummary.orderNumber,
      accessCode: placedOrderSummary.accessCode,
    });
    const chatMessage = buildMessengerOrderSummaryText({
      lang,
      orderNumber: placedOrderSummary.orderNumber,
      accessCode: placedOrderSummary.accessCode,
      customerName: placedOrderSummary.fullName,
    });

    return (
      <div className="max-w-lg mx-auto rounded-[32px] bg-white dark:bg-[#211E28] border border-[#C9A353]/55 dark:border-[#D9B77A]/40 p-6 sm:p-7 space-y-5 shadow-xl dark:shadow-2xl">
        <div className="text-center space-y-2.5">
          <div className="w-14 h-14 mx-auto rounded-full bg-[#E6F5EF] dark:bg-[#17362E] text-[#167A5B] dark:text-[#77C9B2] flex items-center justify-center border border-[#167A5B]/25 dark:border-[#77C9B2]/30">
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <h2 className="font-serif text-2xl font-semibold text-[#18161B] dark:text-[#F6F1E9]">
            {t(lang, 'orderPlaced')}
          </h2>
          <p className="text-sm text-[#5D5863] dark:text-[#B5AEB8]">
            {lang === 'UA' ? 'Номер замовлення:' : 'Номер заказа:'}{' '}
            <strong className="text-[#8F6A20] dark:text-[#D9B77A] tabular-nums">
              #{placedOrderSummary.orderNumber}
            </strong>
          </p>
          {placedOrderSummary.accessCode && (
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#C9A353]/55 dark:border-[#D9B77A]/40 text-xs">
              <span className="text-[#5D5863] dark:text-[#B5AEB8]">
                {t(lang, 'orderConfirmAccessCodeLabel')}:
              </span>
              <span className="font-mono font-bold tracking-wider text-[#6E4F12] dark:text-[#F8E3BA]">
                {placedOrderSummary.accessCode}
              </span>
            </div>
          )}
        </div>

        {/* Состав заказа с выбранными размерами */}
        <div className="rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] p-4 space-y-2.5 text-xs">
          <p className="text-[11px] uppercase tracking-wider text-[#5D5863] dark:text-[#B5AEB8] font-semibold">
            {lang === 'UA' ? 'Склад замовлення' : 'Состав заказа'}
          </p>
          <div className="space-y-1.5">
            {placedOrderSummary.items.map((it, idx) => (
              <div
                key={`${it.name}-${idx}`}
                className="flex items-start justify-between gap-2 text-[#18161B] dark:text-[#F6F1E9]"
              >
                <span className="min-w-0">
                  {it.name}
                  {it.size ? ` (${it.size})` : ''}{' '}
                  <span className="text-[#5D5863] dark:text-[#B5AEB8]">× {it.quantity}</span>
                </span>
                <span className="text-[#8F6A20] dark:text-[#D9B77A] font-medium tabular-nums shrink-0">
                  {formatUah(it.lineTotalUah)}
                </span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-[#E5DDD0] dark:border-[#2B2734] flex items-center justify-between">
            <span className="text-[#5D5863] dark:text-[#B5AEB8] font-medium">
              {t(lang, 'total')}
            </span>
            <span className="font-serif text-lg font-semibold text-[#8F6A20] dark:text-[#D9B77A] tabular-nums">
              {formatUah(placedOrderSummary.totalUah)}
            </span>
          </div>
        </div>

        {/* Доставка, оплата и выбранный мессенджер */}
        <div className="rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] p-4 space-y-1.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#5D5863] dark:text-[#B5AEB8]">{t(lang, 'delivery')}:</span>
            <span className="text-[#18161B] dark:text-[#F6F1E9] font-medium text-right">
              {placedOrderSummary.deliveryLabel}
            </span>
          </div>
          <div className="flex items-start justify-between gap-2">
            <span className="text-[#5D5863] dark:text-[#B5AEB8] shrink-0">
              {lang === 'UA' ? 'Адреса:' : 'Адрес:'}
            </span>
            <span className="text-[#18161B] dark:text-[#F6F1E9] text-right">
              {placedOrderSummary.deliveryAddress}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#5D5863] dark:text-[#B5AEB8]">
              {t(lang, 'orderConfirmPaymentLabel')}:
            </span>
            <span className="text-[#8F6A20] dark:text-[#D9B77A] font-medium text-right">
              {PAYMENT_METHOD_NAMES[lang][placedOrderSummary.paymentMethod]}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#5D5863] dark:text-[#B5AEB8]">
              {t(lang, 'orderPaymentStatusLabel')}
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#FCECE9] dark:bg-[#3E2922] text-[#A6382E] dark:text-[#F2B8B5] text-[11px] font-semibold">
              {PAYMENT_STATUS_NAMES[lang][placedOrderSummary.paymentStatus]}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#5D5863] dark:text-[#B5AEB8]">
              {t(lang, 'orderConfirmMessengerLabel')}:
            </span>
            <span className="text-[#167A5B] dark:text-[#77C9B2] font-semibold text-right">
              {MESSENGER_NAMES[lang][placedOrderSummary.preferredMessenger]}
              {placedOrderSummary.messengerContact
                ? ` · ${placedOrderSummary.messengerContact}`
                : ''}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#5D5863] dark:text-[#B5AEB8]">
              {lang === 'UA' ? 'Отримувач:' : 'Получатель:'}
            </span>
            <span className="text-[#18161B] dark:text-[#F6F1E9] text-right">
              {placedOrderSummary.fullName} · {placedOrderSummary.phone}
            </span>
          </div>
        </div>

        <p className="text-center text-xs text-[#167A5B] dark:text-[#77C9B2] leading-relaxed">
          {placedOrderSummary.paymentMethod === 'FULL_PREPAY'
            ? t(lang, 'orderConfirmNextStepFull')
            : placedOrderSummary.paymentMethod === 'COD_PREPAY'
              ? t(lang, 'orderConfirmNextStepCod')
              : t(lang, 'orderConfirmNextStepPickup')}
        </p>

        {/* Кнопка открытия выбранного мессенджера (Telegram-бот с параметром заказа или Viber-чат) */}
        <div className="space-y-2">
          <a
            href={messengerHref}
            target="_blank"
            rel="noopener noreferrer"
            className={`w-full min-h-[46px] px-5 rounded-full text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
              placedOrderSummary.preferredMessenger === 'TELEGRAM'
                ? 'bg-[#229ED9] text-white hover:bg-[#29ADEB]'
                : 'bg-[#7360F2] text-white hover:bg-[#8270FF]'
            }`}
          >
            {placedOrderSummary.preferredMessenger === 'TELEGRAM' ? (
              <Send className="w-4 h-4" />
            ) : (
              <MessageCircle className="w-4 h-4" />
            )}
            <span>
              {placedOrderSummary.preferredMessenger === 'TELEGRAM'
                ? t(lang, 'openTelegramBotCta')
                : t(lang, 'openViberChatCta')}
            </span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80" />
          </a>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(shareUrl);
                  setCopiedLink(true);
                  setTimeout(() => setCopiedLink(false), 2200);
                } catch {
                  // ignore clipboard failure
                }
              }}
              className="min-h-[40px] px-3.5 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] text-[11px] font-medium text-[#18161B] dark:text-[#F6F1E9] hover:border-[#C9A353] dark:hover:border-[#D9B77A] inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#167A5B] dark:text-[#77C9B2]" />
                  <span className="text-[#167A5B] dark:text-[#77C9B2]">
                    {t(lang, 'orderLinkCopied')}
                  </span>
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5 text-[#8F6A20] dark:text-[#D9B77A]" />
                  <span>{t(lang, 'copyOrderLinkCta')}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(chatMessage);
                  setCopiedMsg(true);
                  setTimeout(() => setCopiedMsg(false), 2200);
                } catch {
                  // ignore clipboard failure
                }
              }}
              className="min-h-[40px] px-3.5 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] text-[11px] font-medium text-[#18161B] dark:text-[#F6F1E9] hover:border-[#C9A353] dark:hover:border-[#D9B77A] inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              {copiedMsg ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#167A5B] dark:text-[#77C9B2]" />
                  <span className="text-[#167A5B] dark:text-[#77C9B2]">
                    {t(lang, 'orderMessageCopied')}
                  </span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#8F6A20] dark:text-[#D9B77A]" />
                  <span>{t(lang, 'copyOrderMessageCta')}</span>
                </>
              )}
            </button>
          </div>

          <p className="text-[11px] text-center text-[#5D5863] dark:text-[#B5AEB8] leading-relaxed">
            {t(lang, 'orderConfirmAccessCodeHint')}
          </p>
        </div>

        <div className="pt-1 flex flex-col sm:flex-row gap-2.5 justify-center">
          <button
            type="button"
            onClick={() => {
              setPlacedOrderSummary(null);
              onGoToOrders();
            }}
            className="min-h-[44px] px-6 rounded-full bg-[#D9B77A] text-[#1F1708] text-xs font-semibold hover:bg-[#E4C78F] transition-colors"
          >
            {t(lang, 'myOrders')}
          </button>
          <button
            type="button"
            onClick={() => {
              setPlacedOrderSummary(null);
              onGoToCatalog();
            }}
            className="min-h-[44px] px-6 rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] border border-[#E2D9CB] dark:border-[#393444] text-[#18161B] dark:text-[#F6F1E9] text-xs font-medium hover:border-[#C9A353] dark:hover:border-[#D9B77A] transition-colors"
          >
            {t(lang, 'navCatalog')}
          </button>
        </div>
      </div>
    );
  }

  if (resolved.length === 0) {
    return (
      <div className="max-w-lg mx-auto rounded-[32px] bg-white dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] p-10 text-center space-y-3 shadow-sm dark:shadow-none">
        <ShoppingBag className="w-10 h-10 text-[#9A7426] dark:text-[#D9B77A] stroke-[1.3] mx-auto" />
        <h2 className="font-serif text-2xl font-semibold text-[#18161B] dark:text-[#F6F1E9]">
          {t(lang, 'bagEmpty')}
        </h2>
        <p className="text-xs text-[#5D5863] dark:text-[#B5AEB8]">{t(lang, 'bagEmptyHint')}</p>
        <button
          type="button"
          onClick={onGoToCatalog}
          className="mt-2 min-h-[44px] px-6 rounded-full bg-[#D9B77A] text-[#1F1708] text-xs font-semibold hover:bg-[#E4C78F] transition-colors"
        >
          {t(lang, 'navCatalog')}
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 pb-8">
      {/* Cart Items List */}
      <div className="lg:col-span-7 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-serif text-2xl font-semibold text-[#18161B] dark:text-[#F6F1E9]">
            {t(lang, 'navBag')}
          </h1>
          {totalUnits >= 2 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F6ECD5] dark:bg-[#3D3018]/80 border border-[#C9A353]/55 dark:border-[#D9B77A]/45 text-[11px] font-semibold text-[#6E4F12] dark:text-[#F8E3BA]">
              <Sparkles className="w-3 h-3 text-[#9A7426] dark:text-[#D9B77A]" />
              <span>
                {lang === 'UA'
                  ? `Комплект · ${totalUnits} прикраси`
                  : `Комплект · ${totalUnits} украш.`}
              </span>
            </span>
          )}
        </div>

        {resolved.map(({ item, product, unitPriceUah }) => {
          const itemTitle = formatProductName(product, lang);
          const itemSize = localizeVariantSize(item.selectedSize, lang);
          return (
          <div
            key={item.id}
            className="rounded-[24px] bg-white dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] p-3.5 sm:p-4 flex gap-3.5 items-center shadow-sm dark:shadow-none"
          >
            <CatalogImage
              src={product.photoUrl}
              alt={itemTitle}
              className="w-20 h-20 rounded-2xl object-cover bg-[#F2EDE4] dark:bg-[#16141B] shrink-0"
            />

            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-[#18161B] dark:text-[#F6F1E9] truncate">
                  {itemTitle}
                </p>
                <button
                  type="button"
                  onClick={() => onRemoveItem(item.id)}
                  aria-label="Remove"
                  className="p-1.5 text-[#6B6572] dark:text-[#B5AEB8] hover:text-[#B44236] dark:hover:text-[#F2B8B5]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-[#5D5863] dark:text-[#B5AEB8] truncate">
                {METAL_NAMES[lang][item.selectedMetal]}
                {itemSize ? ` · ${itemSize}` : ''}
              </p>

              <div className="pt-1.5 flex items-center justify-between gap-3">
                <div className="inline-flex items-center rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] border border-[#E2D9CB] dark:border-[#393444]">
                  <button
                    type="button"
                    onClick={() => onUpdateQty(item, item.quantity - 1)}
                    aria-label="Decrease"
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center text-[#18161B] dark:text-[#F6F1E9]"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2.5 text-xs font-semibold tabular-nums text-[#18161B] dark:text-[#F6F1E9]">
                    {item.quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => onUpdateQty(item, item.quantity + 1)}
                    aria-label="Increase"
                    className="min-h-[34px] min-w-[34px] flex items-center justify-center text-[#18161B] dark:text-[#F6F1E9]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <span className="font-serif text-base font-semibold text-[#8F6A20] dark:text-[#D9B77A] tabular-nums">
                  {formatUah(unitPriceUah * item.quantity)}
                </span>
              </div>
            </div>
          </div>
          );
        })}
      </div>

      {/* Checkout Form — Оформление заказа по Украине */}
      <form
        onSubmit={handleSubmit}
        className="lg:col-span-5 rounded-[32px] bg-white dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] p-5 sm:p-6 space-y-4 h-fit shadow-sm dark:shadow-none"
      >
        {/* Пометка гостевого оформления без регистрации и пароля */}
        <div className="rounded-2xl bg-[#EEF8F4] dark:bg-[#16141B] border border-[#167A5B]/25 dark:border-[#77C9B2]/30 px-3.5 py-2.5 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#167A5B] dark:text-[#77C9B2]">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>{t(lang, 'guestCheckoutBadge')}</span>
          </div>
          <p className="text-[11px] leading-relaxed text-[#4C5855] dark:text-[#B5AEB8]">
            {t(lang, 'guestCheckoutNote')}
          </p>
        </div>

        {/* Итоговый расчёт заказа */}
        <div className="space-y-1.5 border-b border-[#E5DDD0] dark:border-[#393444] pb-3.5">
          <div className="flex items-center justify-between text-xs text-[#5D5863] dark:text-[#B5AEB8]">
            <span>
              {lang === 'UA' ? 'Товари' : 'Товары'} ({totalUnits})
            </span>
            <span className="tabular-nums text-[#18161B] dark:text-[#F6F1E9]">
              {formatUah(totalUah)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs text-[#5D5863] dark:text-[#B5AEB8]">
            <span>{t(lang, 'delivery')}</span>
            <span className="text-[#167A5B] dark:text-[#77C9B2]">
              {deliveryMethod === 'SELF_PICKUP'
                ? lang === 'UA'
                  ? 'Безкоштовно'
                  : 'Бесплатно'
                : lang === 'UA'
                  ? 'За тарифами перевізника'
                  : 'По тарифам перевозчика'}
            </span>
          </div>
          <div className="flex items-baseline justify-between pt-1.5">
            <span className="text-sm font-medium text-[#18161B] dark:text-[#F6F1E9]">
              {t(lang, 'total')}
            </span>
            <span className="font-serif text-2xl font-semibold text-[#8F6A20] dark:text-[#D9B77A] tabular-nums">
              {formatUah(totalUah)}
            </span>
          </div>
        </div>

        {/* 3 понятных способа доставки по Украине в 1 клик */}
        <div className="space-y-2">
          <p className="text-xs font-medium text-[#5D5863] dark:text-[#B5AEB8]">
            {lang === 'UA'
              ? 'Спосіб доставки по Україні'
              : 'Способ доставки по Украине'}
          </p>
          <div
            className={`grid gap-1.5 ${
              pickupPoints.length > 0 ? 'grid-cols-3' : 'grid-cols-2'
            }`}
          >
            {(
              [
                {
                  id: 'NOVA_POSHTA' as const,
                  label: CARRIER_NAMES[lang].NOVA_POSHTA,
                  icon: Truck,
                },
                {
                  id: 'UKRPOSHTA' as const,
                  label: CARRIER_NAMES[lang].UKRPOSHTA,
                  icon: Package,
                },
                ...(pickupPoints.length > 0
                  ? [
                      {
                        id: 'SELF_PICKUP' as const,
                        label: t(lang, 'selfPickup'),
                        icon: Store,
                      },
                    ]
                  : []),
              ]
            ).map(({ id, label, icon: Icon }) => {
              const active = activeDeliveryChoice === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectDeliveryChoice(id)}
                  className={`min-h-[54px] px-2 py-2 rounded-2xl border text-[11px] font-semibold flex flex-col items-center justify-center gap-1 text-center transition-colors ${
                    active
                      ? 'bg-[#D9B77A] text-[#1F1708] border-[#C9A353] dark:border-[#D9B77A]'
                      : 'bg-[#FAF7F2] dark:bg-[#16141B] text-[#18161B] dark:text-[#F6F1E9] border-[#E5DDD0] dark:border-[#393444] hover:border-[#C9A353] dark:hover:border-[#D9B77A]/60'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="leading-tight">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Поля адреса для Новой Почты */}
        {activeDeliveryChoice === 'NOVA_POSHTA' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['BRANCH', lang === 'UA' ? 'Відділення' : 'Отделение'],
                  ['POSTOMAT', lang === 'UA' ? 'Поштомат' : 'Почтомат'],
                ] as const
              ).map(([pt, label]) => (
                <button
                  key={pt}
                  type="button"
                  onClick={() => setNovaPoshtaPointType(pt)}
                  className={`min-h-[34px] rounded-full text-xs font-medium border transition-colors ${
                    novaPoshtaPointType === pt
                      ? 'bg-[#F6ECD5] dark:bg-[#3D3018] text-[#6E4F12] dark:text-[#F8E3BA] border-[#C9A353] dark:border-[#D9B77A]'
                      : 'bg-[#FAF7F2] dark:bg-[#16141B] text-[#5D5863] dark:text-[#B5AEB8] border-[#E5DDD0] dark:border-[#393444]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={
                lang === 'UA'
                  ? 'Місто / населений пункт (напр. Київ)'
                  : 'Город / населённый пункт (напр. Киев)'
              }
              className="w-full min-h-[42px] px-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/60 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
            />
            <input
              type="text"
              required
              value={branchOrAddress}
              onChange={(e) => setBranchOrAddress(e.target.value)}
              placeholder={
                novaPoshtaPointType === 'POSTOMAT'
                  ? lang === 'UA'
                    ? '№ поштомата (напр. №4501)'
                    : '№ почтомата (напр. №4501)'
                  : lang === 'UA'
                    ? '№ відділення Нової Пошти (напр. №12)'
                    : '№ отделения Новой Почты (напр. №12)'
              }
              className="w-full min-h-[42px] px-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/60 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
            />
          </div>
        )}

        {/* Поля адреса для Укрпошты (город + 5-значный индекс + отделение) */}
        {activeDeliveryChoice === 'UKRPOSHTA' && (
          <div className="space-y-2.5">
            <input
              type="text"
              required
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={
                lang === 'UA'
                  ? 'Місто / село (напр. Львів)'
                  : 'Город / населённый пункт (напр. Львов)'
              }
              className="w-full min-h-[42px] px-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/60 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
            />
            <div className="grid grid-cols-5 gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={5}
                value={postalIndex}
                onChange={(e) =>
                  setPostalIndex(e.target.value.replace(/\D/g, '').slice(0, 5))
                }
                placeholder={lang === 'UA' ? 'Індекс' : 'Индекс'}
                className="col-span-2 min-h-[42px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] tabular-nums placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/60 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
              />
              <input
                type="text"
                value={branchOrAddress}
                onChange={(e) => setBranchOrAddress(e.target.value)}
                placeholder={
                  lang === 'UA' ? '№ відділення / адреса' : '№ отделения / адрес'
                }
                className="col-span-3 min-h-[42px] px-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/60 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
              />
            </div>
          </div>
        )}

        {/* Выбор активной точки Самовывоза из Supabase */}
        {activeDeliveryChoice === 'SELF_PICKUP' && (
          <div className="space-y-2">
            {pickupPointsLoading ? (
              <div className="min-h-[52px] px-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] flex items-center gap-2 text-xs text-[#6B6572] dark:text-[#B5AEB8]">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9A7426] dark:text-[#D9B77A]" />
                <span>
                  {lang === 'UA'
                    ? 'Завантаження точок самовивозу...'
                    : 'Загрузка точек самовывоза...'}
                </span>
              </div>
            ) : pickupPoints.length === 0 ? (
              <div className="p-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] text-xs text-[#6B6572] dark:text-[#B5AEB8]">
                {lang === 'UA'
                  ? 'Наразі немає активних точок самовивозу. Оберіть доставку Новою Поштою або Укрпоштою.'
                  : 'Сейчас нет активных точек самовывоза. Выберите доставку Новой Почтой или Укрпоштой.'}
              </div>
            ) : (
              pickupPoints.map((point) => {
                const loc = getLocalizedPickupPoint(point, lang);
                const selected = selectedPickupPointId === point.id;
                return (
                  <button
                    key={point.id}
                    type="button"
                    onClick={() => setSelectedPickupPointId(point.id)}
                    className={`w-full text-left p-3.5 rounded-2xl text-xs border flex items-start justify-between gap-2.5 transition-colors ${
                      selected
                        ? 'bg-[#F6ECD5] dark:bg-[#3D3018] text-[#6E4F12] dark:text-[#F8E3BA] border-[#C9A353] dark:border-[#D9B77A]'
                        : 'bg-[#FAF7F2] dark:bg-[#16141B] text-[#18161B] dark:text-[#F6F1E9] border-[#E5DDD0] dark:border-[#393444] hover:border-[#C9A353]/70'
                    }`}
                  >
                    <span className="inline-flex items-start gap-2 min-w-0">
                      <MapPin className="w-3.5 h-3.5 mt-0.5 text-[#9A7426] dark:text-[#D9B77A] shrink-0" />
                      <span className="min-w-0 space-y-0.5">
                        <span className="block font-semibold leading-snug">
                          {loc.name}
                        </span>
                        <span className="block text-[11px] opacity-85 leading-snug">
                          {[loc.city, loc.address].filter(Boolean).join(', ')}
                        </span>
                        {(loc.schedule || loc.phone) && (
                          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-0.5 text-[10.5px] opacity-75">
                            {loc.schedule && (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-2.5 h-2.5 shrink-0" />
                                <span>{loc.schedule}</span>
                              </span>
                            )}
                            {loc.phone && (
                              <span className="inline-flex items-center gap-1">
                                <Phone className="w-2.5 h-2.5 shrink-0" />
                                <span>{loc.phone}</span>
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="text-[10px] font-medium text-[#167A5B] dark:text-[#77C9B2] shrink-0">
                      {lang === 'UA' ? 'Безкоштовно' : 'Бесплатно'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}

        {/* Контактные данные получателя */}
        <div className="space-y-2.5 pt-1">
          <p className="text-xs font-medium text-[#5D5863] dark:text-[#B5AEB8]">
            {lang === 'UA' ? 'Дані отримувача' : 'Данные получателя'}
          </p>
          <input
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder={
              lang === 'UA'
                ? 'Прізвище та імʼя отримувача'
                : 'Фамилия и имя получателя'
            }
            className="w-full min-h-[42px] px-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/60 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
          />

          <input
            type="tel"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+380 (__) ___-__-__"
            className="w-full min-h-[42px] px-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] tabular-nums placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/60 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
          />

          <textarea
            rows={2}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={t(lang, 'comment')}
            className="w-full p-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/60 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
          />
        </div>

        {/* Выбор предпочитаемого мессенджера (Telegram / Viber) для связи и уведомлений */}
        <div className="space-y-2 pt-1">
          <div className="space-y-0.5">
            <p className="text-xs font-medium text-[#5D5863] dark:text-[#B5AEB8] flex items-center gap-1.5">
              <MessageCircle className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#D9B77A]" />
              <span>{t(lang, 'messengerSectionTitle')}</span>
            </p>
            <p className="text-[11px] leading-relaxed text-[#6B6572] dark:text-[#9A95A2]">
              {t(lang, 'messengerSectionHint')}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {(
              [
                {
                  id: 'TELEGRAM' as ContactMessenger,
                  name: 'Telegram',
                  sub: t(lang, 'messengerTelegramSubtitle'),
                  icon: Send,
                  activeClass:
                    'bg-[#E8F6FD] dark:bg-[#132938] border-[#29ADEB] text-[#0E5E86] dark:text-[#E6F7FF]',
                  iconColor: 'text-[#1B8BC2] dark:text-[#29ADEB]',
                },
                {
                  id: 'VIBER' as ContactMessenger,
                  name: 'Viber',
                  sub: t(lang, 'messengerViberSubtitle'),
                  icon: MessageCircle,
                  activeClass:
                    'bg-[#EFEAFF] dark:bg-[#231B3B] border-[#7D6BE8] dark:border-[#9282FF] text-[#4B39A8] dark:text-[#F2EEFF]',
                  iconColor: 'text-[#6D5AE6] dark:text-[#A294FF]',
                },
              ] as const
            ).map(({ id, name, sub, icon: Icon, activeClass, iconColor }) => {
              const selected = preferredMessenger === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPreferredMessenger(id)}
                  className={`min-h-[58px] p-3 rounded-2xl border text-left flex items-start gap-2.5 transition-colors ${
                    selected
                      ? activeClass
                      : 'bg-[#FAF7F2] dark:bg-[#16141B] border-[#E5DDD0] dark:border-[#393444] text-[#3A3640] dark:text-[#D8D3DD] hover:border-[#C9A353] dark:hover:border-[#D9B77A]/50'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      selected ? iconColor : 'text-[#6B6572] dark:text-[#9A95A2]'
                    }`}
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold leading-tight">
                      {name}
                    </span>
                    <span className="block text-[10.5px] opacity-80 leading-snug mt-0.5">
                      {sub}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <input
            type="text"
            value={messengerContact}
            onChange={(e) => setMessengerContact(e.target.value)}
            placeholder={
              preferredMessenger === 'TELEGRAM'
                ? t(lang, 'messengerTelegramHandlePlaceholder')
                : t(lang, 'messengerViberHandlePlaceholder')
            }
            className="w-full min-h-[40px] px-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-xs text-[#18161B] dark:text-[#F6F1E9] placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/60 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
          />
        </div>

        {/* Выбор способа оплаты с понятными условиями */}
        <div className="space-y-2 pt-1">
          <p className="text-xs font-medium text-[#5D5863] dark:text-[#B5AEB8] flex items-center gap-1.5">
            <CreditCard className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#D9B77A]" />
            <span>{t(lang, 'paymentMethodTitle')}</span>
          </p>
          <div className="space-y-2">
            {(deliveryMethod === 'SELF_PICKUP'
              ? ([
                  {
                    id: 'PICKUP_PAY' as PaymentMethod,
                    title: t(lang, 'paymentPickupPayTitle'),
                    badge: t(lang, 'paymentPickupPayBadge'),
                    desc: t(lang, 'paymentPickupPayDesc'),
                  },
                  {
                    id: 'FULL_PREPAY' as PaymentMethod,
                    title: t(lang, 'paymentFullPrepayTitle'),
                    badge: t(lang, 'paymentFullPrepayBadge'),
                    desc: t(lang, 'paymentFullPrepayDesc'),
                  },
                ] as const)
              : ([
                  {
                    id: 'FULL_PREPAY' as PaymentMethod,
                    title: t(lang, 'paymentFullPrepayTitle'),
                    badge: t(lang, 'paymentFullPrepayBadge'),
                    desc: t(lang, 'paymentFullPrepayDesc'),
                  },
                  {
                    id: 'COD_PREPAY' as PaymentMethod,
                    title: t(lang, 'paymentCodPrepayTitle'),
                    badge: t(lang, 'paymentCodPrepayBadge'),
                    desc: t(lang, 'paymentCodPrepayDesc'),
                  },
                ] as const)
            ).map((opt) => {
              const selected = paymentMethod === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPaymentMethod(opt.id);
                    setError(null);
                  }}
                  className={`w-full text-left rounded-2xl border p-3 transition-colors space-y-1.5 ${
                    selected
                      ? 'bg-[#FCF6E8] dark:bg-[#2C2418]/85 border-[#C9A353] dark:border-[#D9B77A] text-[#18161B] dark:text-[#F6F1E9]'
                      : 'bg-[#FAF7F2] dark:bg-[#16141B] border-[#E5DDD0] dark:border-[#393444] text-[#3A3640] dark:text-[#D8D3DD] hover:border-[#C9A353] dark:hover:border-[#D9B77A]/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                          selected
                            ? 'border-[#9A7426] dark:border-[#D9B77A] bg-[#D9B77A]/20'
                            : 'border-[#B8B0C0] dark:border-[#5A5468]'
                        }`}
                      >
                        {selected && (
                          <span className="w-2 h-2 rounded-full bg-[#9A7426] dark:bg-[#D9B77A]" />
                        )}
                      </span>
                      <span className="text-xs font-semibold leading-snug">
                        {opt.title}
                      </span>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${
                        opt.id === 'FULL_PREPAY'
                          ? 'bg-[#E6F5EF] dark:bg-[#17362E] text-[#167A5B] dark:text-[#77C9B2]'
                          : 'bg-[#F6ECD5] dark:bg-[#3D3018] text-[#6E4F12] dark:text-[#F8E3BA]'
                      }`}
                    >
                      {opt.badge}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#5D5863] dark:text-[#B5AEB8] pl-6">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Краткая сводка позиций с выбранным размером/длиной перед отправкой */}
        <div className="rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] p-3.5 space-y-2">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-[#8F6A20] dark:text-[#D9B77A]">
            {t(lang, 'checkoutSummaryTitle')}
          </p>
          <div className="space-y-2">
            {resolved.map(({ item, product, unitPriceUah }) => {
              const sizeLabel = localizeVariantSize(item.selectedSize, lang);
              return (
                <div
                  key={`summary-${item.id}`}
                  className="flex items-start justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-[#18161B] dark:text-[#F6F1E9] font-medium leading-snug line-clamp-1">
                      {formatProductName(product, lang)}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#5D5863] dark:text-[#B5AEB8]">
                      {sizeLabel && (
                        <span className="px-2 py-0.5 rounded-md bg-[#F6ECD5] dark:bg-[#3D3018]/80 border border-[#C9A353]/50 dark:border-[#D9B77A]/40 text-[#6E4F12] dark:text-[#F8E3BA] font-semibold">
                          {t(lang, 'checkoutSizeLabel')}: {sizeLabel}
                        </span>
                      )}
                      <span>× {item.quantity}</span>
                    </div>
                  </div>
                  <span className="text-[#8F6A20] dark:text-[#D9B77A] font-semibold tabular-nums shrink-0">
                    {formatUah(unitPriceUah * item.quantity)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Обязательное согласие с условиями доставки и возврата */}
        <div className="rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] p-3.5 space-y-2.5">
          <label className="flex items-start gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => {
                setTermsAccepted(e.target.checked);
                if (e.target.checked && error === t(lang, 'checkoutTermsError')) {
                  setError(null);
                }
              }}
              className="mt-0.5 w-4 h-4 rounded accent-[#D9B77A] shrink-0 cursor-pointer"
            />
            <span className="text-xs leading-relaxed text-[#2D2A33] dark:text-[#E7E2EA]">
              {t(lang, 'checkoutTermsLabel')}
            </span>
          </label>

          <button
            type="button"
            onClick={() => setTermsExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8F6A20] dark:text-[#D9B77A] hover:underline pl-6"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>
              {termsExpanded
                ? t(lang, 'checkoutTermsHide')
                : t(lang, 'checkoutTermsShow')}
            </span>
            {termsExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {termsExpanded && (
            <ul className="pl-6 space-y-1.5 text-[11px] leading-relaxed text-[#5D5863] dark:text-[#B5AEB8] list-disc">
              <li>{t(lang, 'checkoutTermsRule1')}</li>
              <li>{t(lang, 'checkoutTermsRule2')}</li>
              <li>{t(lang, 'checkoutTermsRule3')}</li>
            </ul>
          )}
        </div>

        {error && (
          <div className="rounded-2xl bg-[#FCECE9] dark:bg-[#3E2922]/90 border border-[#E0A194] dark:border-[#D99E89]/60 px-3.5 py-2.5 text-xs text-[#A6382E] dark:text-[#FBE0D6]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[48px] rounded-full bg-[#D9B77A] text-[#1F1708] text-sm font-semibold hover:bg-[#E4C78F] disabled:opacity-50 transition-colors"
        >
          {submitting
            ? '...'
            : `${t(lang, 'placeOrder')} · ${formatUah(totalUah)}`}
        </button>
      </form>
    </div>
  );
};

