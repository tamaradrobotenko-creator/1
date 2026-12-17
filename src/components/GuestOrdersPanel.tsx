import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CreditCard,
  ExternalLink,
  Link2,
  MessageCircle,
  Package,
  Phone,
  RefreshCw,
  Search,
  Send,
  Truck,
  X,
} from 'lucide-react';
import {
  formatUah,
  localizeVariantSize,
  MESSENGER_NAMES,
  ORDER_STATUS_NAMES,
  PAYMENT_METHOD_NAMES,
  PAYMENT_STATUS_NAMES,
  PICKUP_NAMES,
  t,
} from '../lib/i18n';
import {
  loadLocalGuestOrders,
  lookupGuestOrderByLink,
  lookupGuestOrdersByPhoneAndCode,
  SupabaseOrderRecord,
  syncLocalGuestOrdersWithSupabase,
} from '../services/checkout';
import { AppLanguage, OrderStatus, PickupLocation } from '../types/jewelry';
import {
  buildGuestOrderShareUrl,
  buildMessengerOrderLink,
  parseGuestOrderLinkInput,
} from '../utils/messengerLinks';

interface GuestOrdersPanelProps {
  lang: AppLanguage;
  initialOrderNumber?: string;
  initialAccessCode?: string;
  onClearInitialDeepLink?: () => void;
}

type LookupMode = 'PHONE' | 'LINK';

const STATUS_STEPS: OrderStatus[] = [
  'NEW',
  'CONFIRMED',
  'SHIPPED',
  'DELIVERED',
];

function formatDeliveryLabel(
  deliveryType: 'pickup' | 'nova_poshta' | 'ukrposhta',
  address: string,
  lang: AppLanguage
): string {
  if (deliveryType === 'pickup') {
    const pickupMap = PICKUP_NAMES[lang];
    const maybeLoc = address as PickupLocation;
    if (maybeLoc && pickupMap[maybeLoc]) {
      return `${t(lang, 'selfPickup')} · ${pickupMap[maybeLoc]}`;
    }
    return address ? `${t(lang, 'selfPickup')} · ${address}` : t(lang, 'selfPickup');
  }
  const carrierName =
    deliveryType === 'ukrposhta'
      ? lang === 'UA'
        ? 'Укрпошта'
        : lang === 'EN'
          ? 'Ukrposhta'
          : 'Укрпочта'
      : lang === 'UA'
        ? 'Нова Пошта'
        : lang === 'EN'
          ? 'Nova Poshta'
          : 'Новая Почта';
  return address ? `${carrierName} · ${address}` : carrierName;
}

export const GuestOrdersPanel: React.FC<GuestOrdersPanelProps> = ({
  lang,
  initialOrderNumber,
  initialAccessCode,
  onClearInitialDeepLink,
}) => {
  const [localOrders, setLocalOrders] = useState<SupabaseOrderRecord[]>(() =>
    loadLocalGuestOrders()
  );
  const [syncing, setSyncing] = useState(false);

  const [lookupMode, setLookupMode] = useState<LookupMode>(
    initialOrderNumber ? 'LINK' : 'PHONE'
  );
  const [phoneInput, setPhoneInput] = useState('');
  const [proofInput, setProofInput] = useState('');
  const [linkOrOrderInput, setLinkOrOrderInput] = useState(
    initialOrderNumber || ''
  );
  const [codeOnlyInput, setCodeOnlyInput] = useState(initialAccessCode || '');

  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [lookupResults, setLookupResults] = useState<SupabaseOrderRecord[] | null>(
    null
  );
  const [lookupBannerType, setLookupBannerType] = useState<
    'PHONE' | 'LINK' | null
  >(null);
  const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);

  const refreshLocalOrders = useCallback(async () => {
    setSyncing(true);
    try {
      const updated = await syncLocalGuestOrdersWithSupabase();
      setLocalOrders(updated);
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void refreshLocalOrders();
  }, [refreshLocalOrders]);

  // Auto-open order if guest followed a direct link /?order=...&code=...
  useEffect(() => {
    if (!initialOrderNumber) return;
    let cancelled = false;
    setLookupMode('LINK');
    setLinkOrOrderInput(initialOrderNumber);
    setCodeOnlyInput(initialAccessCode || '');

    if (!initialAccessCode) {
      return;
    }

    setSearching(true);
    setSearchError(null);
    void lookupGuestOrderByLink(initialOrderNumber, initialAccessCode).then(
      (found) => {
        if (cancelled) return;
        setSearching(false);
        if (found) {
          setLookupResults([found]);
          setLookupBannerType('LINK');
          setLocalOrders(loadLocalGuestOrders());
        } else {
          setLookupResults(null);
          setLookupBannerType(null);
          setSearchError(t(lang, 'guestOrdersNotFound'));
        }
      }
    );

    return () => {
      cancelled = true;
    };
  }, [initialOrderNumber, initialAccessCode, lang]);

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearchError(null);
    setSearching(true);

    try {
      if (lookupMode === 'PHONE') {
        const foundList = await lookupGuestOrdersByPhoneAndCode(
          phoneInput,
          proofInput
        );
        if (foundList.length > 0) {
          setLookupResults(foundList);
          setLookupBannerType('PHONE');
          setLocalOrders(loadLocalGuestOrders());
        } else {
          setLookupResults(null);
          setLookupBannerType(null);
          setSearchError(t(lang, 'guestOrdersNotFound'));
        }
      } else {
        const parsed = parseGuestOrderLinkInput(linkOrOrderInput);
        const orderNum = parsed?.orderNumber || linkOrOrderInput.trim();
        const codeVal = parsed?.accessCode || codeOnlyInput.trim();
        if (parsed?.orderNumber) {
          setLinkOrOrderInput(parsed.orderNumber);
        }
        if (parsed?.accessCode && !codeOnlyInput.trim()) {
          setCodeOnlyInput(parsed.accessCode);
        }
        const found = await lookupGuestOrderByLink(orderNum, codeVal);
        if (found) {
          setLookupResults([found]);
          setLookupBannerType('LINK');
          setLocalOrders(loadLocalGuestOrders());
        } else {
          setLookupResults(null);
          setLookupBannerType(null);
          setSearchError(t(lang, 'guestOrdersNotFound'));
        }
      }
    } finally {
      setSearching(false);
    }
  };

  const displayedOrders =
    lookupResults !== null ? lookupResults : localOrders;

  const renderStatusTimeline = (status: OrderStatus) => {
    if (status === 'CANCELLED') {
      return (
        <div className="rounded-xl bg-[#FCECE9] dark:bg-[#3E2922]/80 border border-[#E0A194] dark:border-[#D99E89]/50 px-3 py-2 text-[11px] font-semibold text-[#A6382E] dark:text-[#F2B8B5]">
          {ORDER_STATUS_NAMES[lang].CANCELLED}
        </div>
      );
    }
    const activeIdx = Math.max(0, STATUS_STEPS.indexOf(status));
    const labels: Record<OrderStatus, string> = {
      NEW: t(lang, 'orderStepNew'),
      CONFIRMED: t(lang, 'orderStepConfirmed'),
      SHIPPED: t(lang, 'orderStepShipped'),
      DELIVERED: t(lang, 'orderStepDelivered'),
      CANCELLED: ORDER_STATUS_NAMES[lang].CANCELLED,
    };

    return (
      <div className="grid grid-cols-4 gap-1.5 pt-1">
        {STATUS_STEPS.map((st, idx) => {
          const completed = idx <= activeIdx;
          const isCurrent = idx === activeIdx;
          return (
            <div key={st} className="space-y-1">
              <div
                className={`h-1.5 rounded-full transition-colors ${
                  completed ? 'bg-[#C9A353] dark:bg-[#D9B77A]' : 'bg-[#EAE3D7] dark:bg-[#2E2A38]'
                }`}
              />
              <p
                className={`text-[10px] leading-tight truncate ${
                  isCurrent
                    ? 'text-[#6E4F12] dark:text-[#F8E3BA] font-semibold'
                    : completed
                      ? 'text-[#8F6A20] dark:text-[#D9B77A]'
                      : 'text-[#8E8894] dark:text-[#8E8A94]'
                }`}
              >
                {labels[st]}
              </p>
            </div>
          );
        })}
      </div>
    );
  };

  const renderOrderCard = (ord: SupabaseOrderRecord) => {
    const messengerHref = buildMessengerOrderLink({
      messenger: ord.preferredMessenger,
      orderNumber: ord.orderNumber,
      accessCode: ord.guestAccessCode || undefined,
    });
    const shareUrl = buildGuestOrderShareUrl({
      orderNumber: ord.orderNumber,
      accessCode: ord.guestAccessCode || undefined,
    });

    return (
      <div
        key={`${ord.id}-${ord.orderNumber}`}
        className="rounded-[24px] bg-white dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] p-4 sm:p-5 space-y-3.5 shadow-sm dark:shadow-none"
      >
        {/* Top Row */}
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-[#18161B] dark:text-[#F6F1E9] tabular-nums">
                #{ord.orderNumber}
              </p>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                  ord.orderStatus === 'CANCELLED'
                    ? 'bg-[#FCECE9] dark:bg-[#3E2922] text-[#A6382E] dark:text-[#F2B8B5]'
                    : ord.orderStatus === 'DELIVERED'
                      ? 'bg-[#E6F5EF] dark:bg-[#17362E] text-[#167A5B] dark:text-[#77C9B2]'
                      : 'bg-[#F6ECD5] dark:bg-[#3D3018] text-[#6E4F12] dark:text-[#F8E3BA]'
                }`}
              >
                {ORDER_STATUS_NAMES[lang][ord.orderStatus]}
              </span>
              {ord.guestAccessCode && (
                <span className="px-2 py-0.5 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] font-mono text-[10px] text-[#8F6A20] dark:text-[#D9B77A]">
                  {t(lang, 'orderTrackingCodeShort')} {ord.guestAccessCode}
                </span>
              )}
            </div>
            <p className="text-xs text-[#5D5863] dark:text-[#B5AEB8]">
              {ord.customerName} · {ord.customerPhone} ·{' '}
              {new Date(ord.createdAt).toLocaleDateString(
                t(lang, 'orderDateLocale')
              )}
            </p>
          </div>

          <span className="font-serif text-lg font-semibold text-[#8F6A20] dark:text-[#D9B77A] tabular-nums shrink-0">
            {formatUah(ord.totalAmount)}
          </span>
        </div>

        {/* Visual Status Progress */}
        {renderStatusTimeline(ord.orderStatus)}

        {/* Delivery & Payment badges */}
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] text-[#2D2A33] dark:text-[#E6E0EC]">
            <Truck className="w-3 h-3 text-[#9A7426] dark:text-[#D9B77A] shrink-0" />
            <span className="truncate max-w-[280px]">
              {formatDeliveryLabel(ord.deliveryType, ord.deliveryAddress, lang)}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] text-[#2D2A33] dark:text-[#E6E0EC]">
            <CreditCard className="w-3 h-3 text-[#9A7426] dark:text-[#D9B77A] shrink-0" />
            <span>{PAYMENT_METHOD_NAMES[lang][ord.paymentMethod]}</span>
          </span>
          <span
            className={`px-2.5 py-1 rounded-full font-semibold ${
              ord.paymentStatus === 'PAID'
                ? 'bg-[#E6F5EF] dark:bg-[#17362E] text-[#167A5B] dark:text-[#77C9B2]'
                : ord.paymentStatus === 'PREPAID_PARTIAL'
                  ? 'bg-[#F6ECD5] dark:bg-[#3D3018] text-[#6E4F12] dark:text-[#F8E3BA]'
                  : 'bg-[#FCECE9] dark:bg-[#3E2922] text-[#A6382E] dark:text-[#F2B8B5]'
            }`}
          >
            {t(lang, 'orderPaymentStatusLabel')}{' '}
            {PAYMENT_STATUS_NAMES[lang][ord.paymentStatus]}
          </span>
        </div>

        {/* Items with selected sizes/lengths */}
        {ord.items.length > 0 && (
          <ul className="pt-2.5 border-t border-[#E5DDD0] dark:border-[#393444]/70 space-y-1.5 text-xs text-[#18161B] dark:text-[#F6F1E9]">
            {ord.items.map((it) => {
              const sizeText = localizeVariantSize(it.size, lang);
              return (
                <li
                  key={it.id}
                  className="flex items-start justify-between gap-2"
                >
                  <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                    <span>{it.productName}</span>
                    {sizeText && (
                      <span className="px-1.5 py-0.5 rounded bg-[#F6ECD5] dark:bg-[#3D3018]/80 border border-[#C9A353]/45 dark:border-[#D9B77A]/35 text-[10.5px] text-[#6E4F12] dark:text-[#F8E3BA] font-medium">
                        {sizeText}
                      </span>
                    )}
                    <span className="text-[#5D5863] dark:text-[#B5AEB8]">× {it.qty}</span>
                  </div>
                  <span className="text-[#8F6A20] dark:text-[#D9B77A] tabular-nums shrink-0 font-medium">
                    {formatUah(it.unitPrice * it.qty)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {/* Messenger CTA + Share Tracking Link */}
        <div className="pt-2.5 border-t border-[#E5DDD0] dark:border-[#393444]/70 flex flex-wrap items-center gap-2">
          <a
            href={messengerHref}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-colors ${
              ord.preferredMessenger === 'TELEGRAM'
                ? 'bg-[#E8F6FD] dark:bg-[#132938] border border-[#29ADEB]/70 dark:border-[#29ADEB]/60 text-[#0E5E86] dark:text-[#8CE0FF] hover:bg-[#D5EEFB] dark:hover:bg-[#19384D]'
                : 'bg-[#EFEAFF] dark:bg-[#231B3B] border border-[#7D6BE8]/65 dark:border-[#9282FF]/60 text-[#4B39A8] dark:text-[#D0C7FF] hover:bg-[#E4DCFF] dark:hover:bg-[#2F2450]'
            }`}
          >
            {ord.preferredMessenger === 'TELEGRAM' ? (
              <Send className="w-3.5 h-3.5" />
            ) : (
              <MessageCircle className="w-3.5 h-3.5" />
            )}
            <span>
              {ord.preferredMessenger === 'TELEGRAM'
                ? t(lang, 'openTelegramBotCta')
                : t(lang, 'openViberChatCta')}
            </span>
            <ExternalLink className="w-3 h-3 opacity-75" />
          </a>

          <button
            type="button"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(shareUrl);
                setCopiedOrderId(ord.id);
                setTimeout(
                  () =>
                    setCopiedOrderId((cur) => (cur === ord.id ? null : cur)),
                  2200
                );
              } catch {
                // ignore clipboard failure
              }
            }}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] text-xs font-medium text-[#18161B] dark:text-[#E6E0EC] hover:border-[#C9A353] dark:hover:border-[#D9B77A] transition-colors"
          >
            {copiedOrderId === ord.id ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#167A5B] dark:text-[#77C9B2]" />
                <span className="text-[#167A5B] dark:text-[#77C9B2]">
                  {t(lang, 'orderLinkCopied')}
                </span>
              </>
            ) : (
              <>
                <Link2 className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#D9B77A]" />
                <span>{t(lang, 'copyOrderLinkCta')}</span>
              </>
            )}
          </button>

          <span className="ml-auto text-[11px] text-[#5D5863] dark:text-[#B5AEB8]">
            {t(lang, 'orderMessengerLabel')}{' '}
            <strong className="text-[#18161B] dark:text-[#F6F1E9]">
              {MESSENGER_NAMES[lang][ord.preferredMessenger]}
            </strong>
            {ord.messengerContact ? ` (${ord.messengerContact})` : ''}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-serif text-2xl font-semibold text-[#18161B] dark:text-[#F6F1E9]">
            {t(lang, 'guestOrdersTitle')}
          </h1>
          <p className="text-xs sm:text-sm text-[#5D5863] dark:text-[#B5AEB8] leading-relaxed">
            {t(lang, 'guestOrdersSubtitle')}
          </p>
        </div>

        {localOrders.length > 0 && (
          <button
            type="button"
            disabled={syncing}
            onClick={() => void refreshLocalOrders()}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full bg-white dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] text-xs font-medium text-[#8F6A20] dark:text-[#D9B77A] hover:border-[#C9A353] dark:hover:border-[#D9B77A]/70 disabled:opacity-50 transition-colors"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`}
            />
            <span>{t(lang, 'guestOrdersSyncBtn')}</span>
          </button>
        )}
      </div>

      {/* Lookup Card: Phone+Code OR Direct Order Link */}
      <form
        onSubmit={handleLookupSubmit}
        className="rounded-[26px] bg-white dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] p-4 sm:p-5 space-y-3.5 shadow-sm dark:shadow-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[#18161B] dark:text-[#F6F1E9] flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#D9B77A]" />
            <span>{t(lang, 'guestOrdersLookupTitle')}</span>
          </p>

          <div className="inline-flex p-0.5 rounded-full bg-[#F2EDE4] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444]">
            {(
              [
                ['PHONE', t(lang, 'guestOrdersLookupTabPhone')],
                ['LINK', t(lang, 'guestOrdersLookupTabLink')],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setLookupMode(mode);
                  setSearchError(null);
                }}
                className={`min-h-[30px] px-3 rounded-full text-[11px] font-semibold transition-colors ${
                  lookupMode === mode
                    ? 'bg-[#D9B77A] text-[#1F1708]'
                    : 'text-[#5D5863] dark:text-[#B5AEB8] hover:text-[#18161B] dark:hover:text-[#F6F1E9]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {lookupMode === 'PHONE' ? (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="relative">
                <Phone className="w-3.5 h-3.5 text-[#6B6572] dark:text-[#9A95A2] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => setPhoneInput(e.target.value)}
                  placeholder={t(lang, 'guestOrdersPhonePlaceholder')}
                  className="w-full min-h-[42px] pl-9 pr-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] tabular-nums placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/55 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
                />
              </div>
              <input
                type="text"
                required
                value={proofInput}
                onChange={(e) => setProofInput(e.target.value)}
                placeholder={t(lang, 'guestOrdersProofPlaceholder')}
                className="w-full min-h-[42px] px-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/55 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
              />
            </div>
            <p className="text-[11px] text-[#6B6572] dark:text-[#9A95A2] leading-relaxed">
              {t(lang, 'guestOrdersPhoneHint')}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                required
                value={linkOrOrderInput}
                onChange={(e) => {
                  const val = e.target.value;
                  setLinkOrOrderInput(val);
                  const parsed = parseGuestOrderLinkInput(val);
                  if (parsed?.accessCode) {
                    setCodeOnlyInput(parsed.accessCode);
                  }
                }}
                placeholder={t(lang, 'guestOrdersLinkInputPlaceholder')}
                className="sm:col-span-2 min-h-[42px] px-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm text-[#18161B] dark:text-[#F6F1E9] placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/55 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
              />
              <input
                type="text"
                value={codeOnlyInput}
                onChange={(e) => setCodeOnlyInput(e.target.value.toUpperCase())}
                placeholder={t(lang, 'guestOrdersCodeOnlyPlaceholder')}
                className="min-h-[42px] px-4 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141B] border border-[#E2D9CB] dark:border-[#393444] text-sm font-mono uppercase text-[#18161B] dark:text-[#F6F1E9] placeholder:font-sans placeholder:normal-case placeholder:text-[#8E8894] dark:placeholder:text-[#B5AEB8]/55 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#D9B77A]"
              />
            </div>
            <p className="text-[11px] text-[#6B6572] dark:text-[#9A95A2] leading-relaxed">
              {t(lang, 'guestOrdersLinkHint')}
            </p>
          </div>
        )}

        {searchError && (
          <div className="rounded-xl bg-[#FCECE9] dark:bg-[#3E2922]/90 border border-[#E0A194] dark:border-[#D99E89]/60 px-3.5 py-2.5 text-xs text-[#A6382E] dark:text-[#FBE0D6]">
            {searchError}
          </div>
        )}

        <button
          type="submit"
          disabled={searching}
          className="w-full sm:w-auto min-h-[42px] px-6 rounded-full bg-[#D9B77A] text-[#1F1708] text-xs font-semibold hover:bg-[#E4C78F] disabled:opacity-50 transition-colors"
        >
          {searching
            ? t(lang, 'guestOrdersSearching')
            : t(lang, 'guestOrdersFindBtn')}
        </button>
      </form>

      {/* Active Lookup Banner */}
      {lookupResults !== null && lookupBannerType && (
        <div className="rounded-2xl bg-[#E6F5EF] dark:bg-[#17362E]/85 border border-[#167A5B]/35 dark:border-[#77C9B2]/50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#115E46] dark:text-[#C5F4E6]">
          <span>
            {lookupBannerType === 'LINK'
              ? t(lang, 'guestOrdersLinkBanner')
              : t(lang, 'guestOrdersUnlockedBanner')}
          </span>
          <button
            type="button"
            onClick={() => {
              setLookupResults(null);
              setLookupBannerType(null);
              setSearchError(null);
              onClearInitialDeepLink?.();
            }}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6E4F12] dark:text-[#F8E3BA] hover:underline"
          >
            <X className="w-3.5 h-3.5" />
            <span>{t(lang, 'guestOrdersClearLookup')}</span>
          </button>
        </div>
      )}

      {/* Orders List */}
      <div className="space-y-3">
        {lookupResults === null && localOrders.length > 0 && (
          <p className="text-xs font-semibold uppercase tracking-wider text-[#5D5863] dark:text-[#B5AEB8]">
            {t(lang, 'guestOrdersDeviceTitle')} ({localOrders.length})
          </p>
        )}

        {displayedOrders.length === 0 ? (
          <div className="rounded-[24px] bg-white dark:bg-[#16141B] border border-[#E5DDD0] dark:border-[#393444] p-8 text-center space-y-2 shadow-sm dark:shadow-none">
            <Package className="w-8 h-8 text-[#9A7426] dark:text-[#D9B77A] stroke-[1.3] mx-auto" />
            <p className="font-serif text-lg text-[#18161B] dark:text-[#F6F1E9]">
              {t(lang, 'ordersEmpty')}
            </p>
          </div>
        ) : (
          displayedOrders.map(renderOrderCard)
        )}
      </div>
    </div>
  );
};
