import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CreditCard,
  MapPin,
  MessageCircle,
  Package,
  RefreshCw,
  Repeat,
  Search,
  Send,
  Truck,
} from 'lucide-react';
import {
  formatUah,
  MESSENGER_NAMES,
  ORDER_STATUS_NAMES,
  PAYMENT_METHOD_NAMES,
  PAYMENT_STATUS_NAMES,
  PICKUP_NAMES,
  t,
} from '../lib/i18n';
import {
  fetchSupabaseOrders,
  normalizePhoneDigits,
  saveSupabaseOrderAdminMeta,
  SupabaseOrderRecord,
} from '../services/checkout';
import {
  AppLanguage,
  OrderStatus,
  PaymentStatus,
  PickupLocation,
} from '../types/jewelry';
import { allowedOrderStatuses } from '../lib/adminOrderState';
import { buildMessengerOrderLink } from '../utils/messengerLinks';

interface AdminOrdersTabProps {
  lang?: AppLanguage;
}

const ALL_PAYMENT_STATUSES: PaymentStatus[] = [
  'UNPAID',
  'PREPAID_PARTIAL',
  'PAID',
];

type OrdersFilter = 'ALL' | 'UNPAID' | 'REPEAT' | 'NON_PICKUP';

function formatDeliveryType(
  deliveryType: 'pickup' | 'nova_poshta' | 'ukrposhta',
  lang: AppLanguage
): string {
  if (deliveryType === 'pickup') return t(lang, 'selfPickup');
  if (deliveryType === 'ukrposhta') {
    return lang === 'UA' ? 'Укрпошта' : lang === 'EN' ? 'Ukrposhta' : 'Укрпочта';
  }
  return lang === 'UA'
    ? 'Нова Пошта'
    : lang === 'EN'
      ? 'Nova Poshta'
      : 'Новая Почта';
}

function formatDeliveryAddressDisplay(
  deliveryType: 'pickup' | 'nova_poshta' | 'ukrposhta',
  address: string,
  lang: AppLanguage
): string {
  const trimmed = String(address || '').trim();
  if (!trimmed) return '';
  if (deliveryType === 'pickup') {
    const legacy = PICKUP_NAMES[lang][trimmed as PickupLocation];
    if (legacy) return legacy;
  }
  return trimmed;
}

export const AdminOrdersTab: React.FC<AdminOrdersTabProps> = ({
  lang = 'RU',
}) => {
  const [orders, setOrders] = useState<SupabaseOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<OrdersFilter>('ALL');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const [saveError, setSaveError] = useState<string|null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchSupabaseOrders();
      setOrders(list);
    } catch (err: unknown) {
      setOrders([]);
      setError(
        err instanceof Error ? err.message : 'Ошибка загрузки заказов Supabase'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const phoneHistory = useMemo(() => {
    const map = new Map<string, { totalOrders: number; nonPickupCount: number }>();
    for (const o of orders) {
      const key = normalizePhoneDigits(o.customerPhone) || o.id;
      const prev = map.get(key) ?? { totalOrders: 0, nonPickupCount: 0 };
      prev.totalOrders += 1;
      if (o.isNonPickup) prev.nonPickupCount += 1;
      map.set(key, prev);
    }
    return map;
  }, [orders]);

  const updateOrderLocal = async (
    order: SupabaseOrderRecord,
    patch: {
      orderStatus?: OrderStatus;
      paymentStatus?: PaymentStatus;
      isNonPickup?: boolean;
    }
  ) => {
    if (saveLock.current || order.adminRevision === undefined || order.adminArchived) return;
    if (patch.orderStatus === 'CANCELLED' && patch.orderStatus !== order.orderStatus &&
      !window.confirm(lang==='UA'?'Скасувати замовлення? Резерв буде звільнено.':'Отменить заказ? Резерв будет снят.')) return;
    saveLock.current=true; setSaving(true); setSaveError(null);
    try {
      await saveSupabaseOrderAdminMeta(order.id, order.adminRevision, patch);
      await loadOrders();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Не удалось сохранить заказ');
      await loadOrders(); // read back authoritative state; do not keep optimistic edits
    } finally {
      saveLock.current=false; setSaving(false);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      const phoneKey = normalizePhoneDigits(o.customerPhone) || o.id;
      const stats = phoneHistory.get(phoneKey);
      if (filter === 'UNPAID' && o.paymentStatus === 'PAID') return false;
      if (
        filter === 'NON_PICKUP' &&
        !o.isNonPickup &&
        (stats?.nonPickupCount ?? 0) === 0
      ) {
        return false;
      }
      if (filter === 'REPEAT' && (stats?.totalOrders ?? 0) < 2) return false;
      if (q) {
        const hay = `${o.orderNumber} ${o.customerName} ${o.customerPhone} ${o.deliveryAddress}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, phoneHistory, filter, query]);

  return (
    <div className="space-y-4">
      <div className="rounded-[24px] bg-[#16161C] border border-[#2B2A34] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-serif text-lg font-semibold text-[#F5F2EC]">
              {t(lang, 'allOrders')} ({orders.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => { setFilter('ALL'); setQuery(''); setSaveError(null); void loadOrders(); }}
            disabled={loading || saving}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-[#1F1F27] border border-[#2E2D38] text-xs text-[#E5C158] hover:border-[#E5C158]/60 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{lang === 'UA' ? 'Оновити всі' : 'Обновить все'}</span>
          </button>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(lang, 'ordersSearchPlaceholder')}
            className="w-full min-h-[38px] pl-9 pr-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] placeholder:text-neutral-500 focus:outline-none focus:border-[#E5C158]"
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
              onClick={() => setFilter(fid)}
              className={`min-h-[32px] px-3 rounded-full text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                filter === fid
                  ? 'bg-[#E5C158] text-[#14120E] border-[#E5C158]'
                  : 'bg-[#0F0F14] text-neutral-300 border-[#2E2D38] hover:border-[#E5C158]/50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {saveError && (<div role="alert" className="rounded-2xl bg-rose-950/50 border border-rose-500/40 px-4 py-3 text-xs text-rose-200">{saveError}</div>)}
      {error && (
        <div className="rounded-2xl bg-rose-950/50 border border-rose-500/40 px-4 py-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {!loading && !error && filtered.length === 0 ? (
        <div className="rounded-[24px] bg-[#16161C] border border-[#2B2A34] p-10 text-center">
          <Package className="w-8 h-8 text-[#E5C158] stroke-[1.3] mx-auto" />
          <p className="font-serif text-base text-[#F5F2EC] mt-2">
            {t(lang, 'ordersEmpty')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((ord) => {
            const phoneKey = normalizePhoneDigits(ord.customerPhone) || ord.id;
            const stats = phoneHistory.get(phoneKey) ?? {
              totalOrders: 1,
              nonPickupCount: ord.isNonPickup ? 1 : 0,
            };

            const readOnly = ord.adminArchived || ord.adminRevision === undefined;
            const statuses = allowedOrderStatuses(ord.orderStatus, ord.deliveryType);
            return (
              <div
                key={ord.id}
                className={`rounded-[22px] bg-[#16161C] border p-4 space-y-3 ${
                  ord.isNonPickup || stats.nonPickupCount > 0
                    ? 'border-rose-400/55'
                    : 'border-[#2B2A34]'
                }`}
              >
                {stats.nonPickupCount > 0 && (
                  <div className="rounded-xl bg-rose-950/60 border border-rose-400/45 px-3 py-2 flex items-center gap-2 text-[11px] text-rose-200">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                    <span className="font-medium leading-snug">
                      {t(lang, 'orderNonPickupWarning')} ({stats.nonPickupCount})
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-[#F5F2EC] tabular-nums">
                        #{ord.orderNumber}
                      </span>
                      {stats.totalOrders >= 2 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-950/70 border border-emerald-400/40 text-[10px] font-semibold text-emerald-300">
                          <Repeat className="w-2.5 h-2.5" />
                          <span>
                            {t(lang, 'orderRepeatCustomerBadge')} ·{' '}
                            {stats.totalOrders} {t(lang, 'ordersCountShort')}
                          </span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-[#24242E] text-[10px] text-neutral-400">
                          {t(lang, 'orderFirstTimeCustomerBadge')}
                        </span>
                      )}
                      {ord.isNonPickup && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-950/80 border border-rose-400/50 text-[10px] font-semibold text-rose-200">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          <span>{t(lang, 'orderNonPickupBadge')}</span>
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-neutral-400">
                      {ord.customerName} · {ord.customerPhone} ·{' '}
                      {new Date(ord.createdAt).toLocaleDateString(
                        t(lang, 'orderDateLocale')
                      )}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                      {(() => {
                        const resolvedAddr = formatDeliveryAddressDisplay(
                          ord.deliveryType,
                          ord.deliveryAddress,
                          lang
                        );
                        const fullDeliveryText = `${formatDeliveryType(
                          ord.deliveryType,
                          lang
                        )}${resolvedAddr ? ` · ${resolvedAddr}` : ''}`;
                        return (
                          <span
                            title={fullDeliveryText}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0F0F14] border border-[#2E2D38] text-neutral-200 max-w-full"
                          >
                            {ord.deliveryType === 'pickup' ? (
                              <MapPin className="w-3 h-3 text-[#E5C158] shrink-0" />
                            ) : (
                              <Truck className="w-3 h-3 text-[#E5C158] shrink-0" />
                            )}
                            <span className="break-words sm:truncate sm:max-w-[420px]">
                              {fullDeliveryText}
                            </span>
                          </span>
                        );
                      })()}
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#0F0F14] border border-[#2E2D38] text-neutral-200">
                        <CreditCard className="w-3 h-3 text-[#E5C158] shrink-0" />
                        <span>{PAYMENT_METHOD_NAMES[lang][ord.paymentMethod]}</span>
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full font-semibold ${
                          ord.paymentStatus === 'PAID'
                            ? 'bg-emerald-950/75 text-emerald-300'
                            : ord.paymentStatus === 'PREPAID_PARTIAL'
                              ? 'bg-amber-950/75 text-amber-200'
                              : 'bg-rose-950/75 text-rose-200'
                        }`}
                      >
                        {t(lang, 'orderPaymentStatusLabel')}{' '}
                        {PAYMENT_STATUS_NAMES[lang][ord.paymentStatus]}
                      </span>
                      <a
                        href={buildMessengerOrderLink({
                          messenger: ord.preferredMessenger,
                          orderNumber: ord.orderNumber,
                          accessCode: ord.guestAccessCode || undefined,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold border transition-colors ${
                          ord.preferredMessenger === 'TELEGRAM'
                            ? 'bg-[#122634] border-[#29ADEB]/45 text-[#7DD3FC] hover:border-[#29ADEB]'
                            : 'bg-[#211838] border-[#9282FF]/45 text-[#C4B5FD] hover:border-[#9282FF]'
                        }`}
                      >
                        {ord.preferredMessenger === 'TELEGRAM' ? (
                          <Send className="w-2.5 h-2.5 shrink-0" />
                        ) : (
                          <MessageCircle className="w-2.5 h-2.5 shrink-0" />
                        )}
                        <span>
                          {MESSENGER_NAMES[lang][ord.preferredMessenger]}
                          {ord.messengerContact ? ` · ${ord.messengerContact}` : ''}
                        </span>
                      </a>
                      {ord.guestAccessCode && (
                        <span className="px-2 py-0.5 rounded-full bg-[#0F0F14] border border-[#2E2D38] font-mono text-[10px] text-neutral-400">
                          {t(lang, 'orderTrackingCodeShort')} {ord.guestAccessCode}
                        </span>
                      )}
                    </div>
                  </div>

                  <span className="font-serif text-lg font-semibold text-[#E5C158] tabular-nums shrink-0">
                    {formatUah(ord.totalAmount)}
                  </span>
                </div>

                {readOnly && <p className="text-xs text-neutral-400">{lang==='UA'?'Архів або старе замовлення без пов’язаної квитанції: лише перегляд.':'Архив или старый заказ без связанной квитанции: только просмотр.'}</p>}
                {/* Admin quick selectors */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#2B2A34]">
                  <select
                    aria-label="Order status"
                    disabled={readOnly || loading || saving || statuses.length===1}
                    value={ord.orderStatus}
                    onChange={(e) =>
                      updateOrderLocal(ord, {
                        orderStatus: e.target.value as OrderStatus,
                      })
                    }
                    className="min-h-[32px] px-3 rounded-full bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC]"
                  >
                    {statuses.map((st) => (
                      <option key={st} value={st}>
                        {ORDER_STATUS_NAMES[lang][st]}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Payment status"
                    disabled={readOnly || loading || saving}
                    value={ord.paymentStatus}
                    onChange={(e) =>
                      updateOrderLocal(ord, {
                        paymentStatus: e.target.value as PaymentStatus,
                      })
                    }
                    className="min-h-[32px] px-3 rounded-full bg-[#0F0F14] border border-[#E5C158]/40 text-xs text-[#F8E3BA]"
                  >
                    {ALL_PAYMENT_STATUSES.map((ps) => (
                      <option key={ps} value={ps}>
                        {PAYMENT_STATUS_NAMES[lang][ps]}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={readOnly || loading || saving}
                    onClick={() =>
                      updateOrderLocal(ord, {
                        isNonPickup: !ord.isNonPickup,
                      })
                    }
                    className={`min-h-[32px] px-3 rounded-full text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
                      ord.isNonPickup
                        ? 'bg-rose-950/80 border-rose-400/60 text-rose-200'
                        : 'bg-[#0F0F14] border-[#2E2D38] text-neutral-300 hover:border-rose-400/50 hover:text-rose-200'
                    }`}
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>
                      {ord.isNonPickup
                        ? t(lang, 'orderUnmarkNonPickup')
                        : t(lang, 'orderMarkNonPickup')}
                    </span>
                  </button>
                </div>

                {ord.items.length > 0 && (
                  <ul className="pt-2 border-t border-[#2B2A34] space-y-1 text-xs text-neutral-200">
                    {ord.items.map((it) => (
                      <li
                        key={it.id}
                        className="flex items-center justify-between gap-2"
                      >
                        <span className="truncate">
                          {it.productName}
                          {it.size ? ` (${it.size})` : ''}{' '}
                          {it.sku ? (
                            <span className="text-neutral-500 font-mono text-[10px]">
                              [{it.sku}]
                            </span>
                          ) : null}{' '}
                          × {it.qty}
                        </span>
                        <span className="text-[#E5C158] tabular-nums shrink-0">
                          {formatUah(it.unitPrice * it.qty)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
