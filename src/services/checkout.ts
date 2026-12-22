import { auth } from '../lib/firebase';
import { supabase } from '../lib/supabase';
import {
  ContactMessenger,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
} from '../types/jewelry';
import { generateGuestAccessCode } from '../utils/messengerLinks';

export interface CartItemInput {
  cart_id?: string;
  cart_product_id?: string;
  cart_size?: string;
  variant_id: string;
  qty: number;
  unit_price: number;
}

export interface OrderItemSnapshotInput {
  productName: string;
  size: string;
  qty: number;
  unitPrice: number;
  sku?: string;
}

export interface OrderPayload {
  customer_name: string;
  customer_phone: string;
  delivery_type: 'pickup' | 'nova_poshta' | 'ukrposhta';
  delivery_address?: string;
  payment_method?: PaymentMethod;
  payment_status?: PaymentStatus;
  preferred_messenger?: ContactMessenger;
  messenger_contact?: string;
  guest_access_code?: string;
  set_discount_amount?: number;
  items: CartItemInput[];
  item_snapshots?: OrderItemSnapshotInput[];
}

export interface SupabaseOrderItemView {
  id: string;
  qty: number;
  unitPrice: number;
  productName: string;
  size: string;
  sku: string;
}

export interface SupabaseOrderRecord {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  deliveryType: 'pickup' | 'nova_poshta' | 'ukrposhta';
  deliveryAddress: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  preferredMessenger: ContactMessenger;
  messengerContact: string;
  guestAccessCode: string;
  isNonPickup: boolean;
  totalAmount: number;
  setDiscountAmount: number;
  createdAt: string;
  items: SupabaseOrderItemView[];
}

interface AdminOrderMetaOverride {
  orderStatus?: OrderStatus;
  paymentStatus?: PaymentStatus;
  isNonPickup?: boolean;
}

const ADMIN_ORDER_META_KEY = 'lovelook_supabase_order_meta_v1';
const GUEST_ORDERS_STORAGE_KEY = 'lovelook_guest_orders_v1';

const PAYMENT_TAG_REGEX = /\s*\|\s*\[PAY:(FULL_PREPAY|COD_PREPAY|PICKUP_PAY)\]/gi;
const PAYMENT_STATUS_TAG_REGEX = /\s*\|\s*\[PSTAT:(UNPAID|PREPAID_PARTIAL|PAID)\]/gi;
const MESSENGER_TAG_REGEX = /\s*\|\s*\[MSG:(TELEGRAM|VIBER)\]/gi;
const MESSENGER_CONTACT_TAG_REGEX = /\s*\|\s*\[MCON:([^\]]+)\]/gi;
const ACCESS_CODE_TAG_REGEX = /\s*\|\s*\[TOK:([A-Z0-9]{4,16})\]/gi;
const ALL_META_TAGS_REGEX =
  /\s*(?:\|\s*)?\[(?:PAY|PSTAT|MSG|MCON|TOK):[^\]]+\]/gi;

function sanitizeMetaValue(raw: string | undefined): string {
  return String(raw || '')
    .replace(/[\[\]|]/g, '')
    .trim()
    .slice(0, 64);
}

export function encodeDeliveryWithPayment(
  address: string | undefined,
  paymentMethod?: PaymentMethod,
  extra?: {
    paymentStatus?: PaymentStatus;
    preferredMessenger?: ContactMessenger;
    messengerContact?: string;
    guestAccessCode?: string;
  }
): string | null {
  const clean = (address || '').replace(ALL_META_TAGS_REGEX, '').trim();
  const tags: string[] = [];

  if (paymentMethod) {
    tags.push(`[PAY:${paymentMethod}]`);
  }
  if (extra?.paymentStatus) {
    tags.push(`[PSTAT:${extra.paymentStatus}]`);
  }
  if (extra?.preferredMessenger) {
    tags.push(`[MSG:${extra.preferredMessenger}]`);
  }
  const safeContact = sanitizeMetaValue(extra?.messengerContact);
  if (safeContact) {
    tags.push(`[MCON:${safeContact}]`);
  }
  const safeCode = String(extra?.guestAccessCode || '')
    .replace(/[^A-Z0-9]/gi, '')
    .toUpperCase()
    .slice(0, 12);
  if (safeCode) {
    tags.push(`[TOK:${safeCode}]`);
  }

  if (tags.length === 0) return clean || null;
  const suffix = tags.join(' | ');
  return clean ? `${clean} | ${suffix}` : suffix;
}

export function decodeDeliveryWithPayment(
  rawAddress: string | null | undefined,
  deliveryType: string
): {
  cleanAddress: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  preferredMessenger: ContactMessenger;
  messengerContact: string;
  guestAccessCode: string;
} {
  const raw = (rawAddress || '').trim();
  const payMatch = new RegExp(PAYMENT_TAG_REGEX.source, 'i').exec(raw);
  const payStatusMatch = new RegExp(PAYMENT_STATUS_TAG_REGEX.source, 'i').exec(raw);
  const msgMatch = new RegExp(MESSENGER_TAG_REGEX.source, 'i').exec(raw);
  const mconMatch = new RegExp(MESSENGER_CONTACT_TAG_REGEX.source, 'i').exec(raw);
  const tokMatch = new RegExp(ACCESS_CODE_TAG_REGEX.source, 'i').exec(raw);

  const cleanAddress = raw
    .replace(ALL_META_TAGS_REGEX, '')
    .replace(/^\s*\|\s*|\s*\|\s*$/g, '')
    .trim();

  const extractedPay = payMatch?.[1]?.toUpperCase();
  const paymentMethod: PaymentMethod =
    extractedPay === 'FULL_PREPAY' ||
    extractedPay === 'COD_PREPAY' ||
    extractedPay === 'PICKUP_PAY'
      ? extractedPay
      : deliveryType === 'pickup'
        ? 'PICKUP_PAY'
        : 'COD_PREPAY';

  const extractedPayStatus = payStatusMatch?.[1]?.toUpperCase();
  const paymentStatus: PaymentStatus =
    extractedPayStatus === 'PAID' || extractedPayStatus === 'PREPAID_PARTIAL'
      ? extractedPayStatus
      : 'UNPAID';

  const extractedMsg = msgMatch?.[1]?.toUpperCase();
  const preferredMessenger: ContactMessenger =
    extractedMsg === 'VIBER' ? 'VIBER' : 'TELEGRAM';

  const messengerContact = (mconMatch?.[1] || '').trim();
  const guestAccessCode = (tokMatch?.[1] || '').trim().toUpperCase();

  return {
    cleanAddress,
    paymentMethod,
    paymentStatus,
    preferredMessenger,
    messengerContact,
    guestAccessCode,
  };
}

function loadAdminOrderMetaMap(): Record<string, AdminOrderMetaOverride> {
  try {
    const raw = localStorage.getItem(ADMIN_ORDER_META_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveAdminOrderMetaMap(map: Record<string, AdminOrderMetaOverride>): void {
  try {
    localStorage.setItem(ADMIN_ORDER_META_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function normalizePhoneDigits(phone: string | null | undefined): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

export function loadLocalGuestOrders(): SupabaseOrderRecord[] {
  try {
    const raw = localStorage.getItem(GUEST_ORDERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as SupabaseOrderRecord[])
      .filter((r) => r && typeof r.orderNumber === 'string')
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  } catch {
    return [];
  }
}

export function saveLocalGuestOrder(record: SupabaseOrderRecord): void {
  try {
    const existing = loadLocalGuestOrders();
    const filtered = existing.filter(
      (r) => r.orderNumber.toLowerCase() !== record.orderNumber.toLowerCase()
    );
    const next = [record, ...filtered].slice(0, 40);
    localStorage.setItem(GUEST_ORDERS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function isMissingColumnOrTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown; details?: unknown };
  const code = String(obj.code || '');
  const msg = `${String(obj.message || '')} ${String(obj.details || '')}`.toLowerCase();
  return (
    code === '42703' ||
    code === '42P01' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('column') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

function isRlsOrPermissionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown; details?: unknown };
  const code = String(obj.code || '');
  const msg = `${String(obj.message || '')} ${String(obj.details || '')}`.toLowerCase();
  return (
    code === '42501' ||
    msg.includes('row-level security') ||
    msg.includes('permission denied') ||
    msg.includes('violates row-level security')
  );
}

export interface SupabaseErrorInfo {
  code: string;
  message: string;
  details: string;
  hint: string;
  summary: string;
}

export function extractSupabaseErrorDetails(err: unknown): SupabaseErrorInfo {
  if (err instanceof Error) {
    const anyErr = err as Error & {
      code?: unknown;
      details?: unknown;
      hint?: unknown;
    };
    const code = String(anyErr.code || '').trim();
    const message = String(err.message || '').trim();
    const details = String(anyErr.details || '').trim();
    const hint = String(anyErr.hint || '').trim();
    const parts = [
      code ? `[${code}]` : '',
      message,
      details && !message.includes(details) ? `(${details})` : '',
      hint && !message.includes(hint) ? `Подсказка: ${hint}` : '',
    ].filter(Boolean);
    return {
      code,
      message,
      details,
      hint,
      summary: parts.join(' ').trim() || 'Неизвестная ошибка',
    };
  }

  if (err && typeof err === 'object') {
    const obj = err as {
      code?: unknown;
      message?: unknown;
      details?: unknown;
      hint?: unknown;
      error?: unknown;
    };
    const code = String(obj.code || '').trim();
    const message = String(obj.message || obj.error || '').trim();
    const details = String(obj.details || '').trim();
    const hint = String(obj.hint || '').trim();
    const parts = [
      code ? `[${code}]` : '',
      message,
      details && !message.includes(details) ? `(${details})` : '',
      hint && !message.includes(hint) ? `Подсказка: ${hint}` : '',
    ].filter(Boolean);
    return {
      code,
      message,
      details,
      hint,
      summary: parts.join(' ').trim() || JSON.stringify(obj),
    };
  }

  const text = String(err || '').trim();
  return {
    code: '',
    message: text,
    details: '',
    hint: '',
    summary: text || 'Неизвестная ошибка',
  };
}

export function isInsufficientStockError(err: unknown): boolean {
  const info = extractSupabaseErrorDetails(err);
  if (
    info.code === '42501' ||
    info.code === '42703' ||
    info.code === '42P01' ||
    info.code === '42883' ||
    info.code === 'PGRST202' ||
    info.code === 'PGRST204' ||
    info.code === 'PGRST205'
  ) {
    return false;
  }
  const combined = `${info.message} ${info.details} ${info.hint}`.toLowerCase();
  if (
    combined.includes('row-level security') ||
    combined.includes('permission denied') ||
    combined.includes('does not exist') ||
    combined.includes('schema cache')
  ) {
    return false;
  }
  return (
    combined.includes('out of stock') ||
    combined.includes('insufficient') ||
    combined.includes('not enough') ||
    combined.includes('недостат') ||
    combined.includes('закінчив') ||
    combined.includes('закончил') ||
    combined.includes('немає в наявності') ||
    combined.includes('нет в наличии') ||
    combined.includes('available_qty') ||
    combined.includes('stock_qty')
  );
}

export function extractCheckoutErrorMessage(
  err: unknown,
  lang: 'UA' | 'RU' | 'EN' = 'UA'
): string {
  const info = extractSupabaseErrorDetails(err);
  if (isInsufficientStockError(err)) {
    if (info.message) return info.message;
    return lang === 'UA'
      ? 'Товар закінчився під час оформлення'
      : lang === 'EN'
        ? 'Item went out of stock during checkout'
        : 'Товар закончился во время оформления';
  }
  if (info.summary && info.summary !== 'Неизвестная ошибка') {
    return info.summary;
  }
  return lang === 'UA'
    ? 'Помилка оформлення замовлення. Перевірте консоль браузера.'
    : lang === 'EN'
      ? 'Checkout error. Please check the browser console.'
      : 'Ошибка оформления заказа. Проверьте консоль браузера.';
}

function normalizeSizeTokenForMatch(raw: string | null | undefined): {
  exact: string;
  semantic: string;
  numeric: string | null;
} {
  const trimmed = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  if (!trimmed) {
    return { exact: '', semantic: '', numeric: null };
  }
  if (
    /^(універсал|универсал|universal|one\s*size|б\/р|без\s*розм|без\s*разм|std)/i.test(
      trimmed
    )
  ) {
    return { exact: trimmed, semantic: '__universal__', numeric: null };
  }
  if (/^(регульов|регулир|adjustable)/i.test(trimmed)) {
    return { exact: trimmed, semantic: '__adjustable__', numeric: null };
  }
  const adjMatch = trimmed.match(
    /^(\d+(?:[.,]\d+)?)\s*\+\s*(\d+(?:[.,]\d+)?)\s*(?:см|cm)?$/i
  );
  if (adjMatch) {
    const baseNum = String(Number(adjMatch[1].replace(',', '.')));
    const extNum = String(Number(adjMatch[2].replace(',', '.')));
    return {
      exact: trimmed,
      semantic: `adj:${baseNum}+${extNum}`,
      numeric: null,
    };
  }
  const numMatch = trimmed.match(
    /^(\d+(?:[.,]\d+)?)(?:\s*(?:см|мм|cm|mm))?$/i
  );
  if (numMatch) {
    const normalizedNum = String(Number(numMatch[1].replace(',', '.')));
    return {
      exact: trimmed,
      semantic: `num:${normalizedNum}`,
      numeric: normalizedNum,
    };
  }
  return { exact: trimmed, semantic: trimmed, numeric: null };
}

/**
 * Matches a cart item's selectedSize against product variants robustly across
 * UA/RU translations ("Універсальний" <-> "Универсальный") and numeric units
 * ("55" <-> "55 см"). Never silently picks a wrong size on multi-size products.
 */
export function findMatchingVariant<
  T extends { variant_size?: string | null; available_qty?: number },
>(variants: T[] | undefined, selectedSize?: string | null): T | null {
  if (!variants || variants.length === 0) return null;

  const target = normalizeSizeTokenForMatch(selectedSize);
  if (!target.exact) {
    return variants.find((v) => Number(v.available_qty ?? 0) > 0) ?? variants[0];
  }

  const pickBest = (candidates: T[]): T | null => {
    if (candidates.length === 0) return null;
    return (
      candidates.find((v) => Number(v.available_qty ?? 0) > 0) ?? candidates[0]
    );
  };

  // 1. Exact trimmed/case-insensitive match
  const exactMatches = variants.filter(
    (v) => normalizeSizeTokenForMatch(v.variant_size).exact === target.exact
  );
  if (exactMatches.length > 0) return pickBest(exactMatches);

  // 2. Semantic match (Universal RU<->UA, Adjustable RU<->UA, or numeric "55" <-> "55 см")
  const semanticMatches = variants.filter((v) => {
    const cand = normalizeSizeTokenForMatch(v.variant_size);
    if (cand.semantic && cand.semantic === target.semantic) return true;
    if (target.numeric && cand.numeric && cand.numeric === target.numeric) {
      return true;
    }
    return false;
  });
  if (semanticMatches.length > 0) return pickBest(semanticMatches);

  // 3. Single-variant product (e.g. earrings with 1 size row)
  if (variants.length === 1) {
    return variants[0];
  }

  console.warn('[LoveLook Checkout] Variant size mismatch:', {
    selectedSize,
    availableSizes: variants.map((v) => ({
      size: v.variant_size,
      available_qty: v.available_qty,
    })),
  });
  return null;
}

function generateClientUuid(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function normalizeOrderStatus(raw: unknown): OrderStatus {
  const st = String(raw ?? 'NEW').toUpperCase();
  if (
    st === 'CONFIRMED' ||
    st === 'SHIPPED' ||
    st === 'DELIVERED' ||
    st === 'CANCELLED'
  ) {
    return st;
  }
  return 'NEW';
}

function normalizePaymentStatus(raw: unknown): PaymentStatus | null {
  const ps = String(raw ?? '').toUpperCase();
  if (ps === 'PAID' || ps === 'PREPAID_PARTIAL' || ps === 'UNPAID') {
    return ps;
  }
  return null;
}

function normalizePaymentMethod(raw: unknown): PaymentMethod | null {
  const pm = String(raw ?? '').toUpperCase();
  if (pm === 'FULL_PREPAY' || pm === 'COD_PREPAY' || pm === 'PICKUP_PAY') {
    return pm;
  }
  return null;
}

function normalizeMessenger(raw: unknown): ContactMessenger | null {
  const m = String(raw ?? '').toUpperCase();
  if (m === 'TELEGRAM' || m === 'VIBER') return m;
  return null;
}

function mapSupabaseOrderRow(
  row: Record<string, unknown>,
  localMeta: Record<string, AdminOrderMetaOverride>,
  localReceiptsByNumber?: Map<string, SupabaseOrderRecord>
): SupabaseOrderRecord {
  const id = String(row.id ?? '');
  const orderNumber = String(row.order_number ?? id.slice(0, 8));
  const deliveryTypeRaw = String(row.delivery_type ?? 'nova_poshta');
  const deliveryType: 'pickup' | 'nova_poshta' | 'ukrposhta' =
    deliveryTypeRaw === 'pickup' || deliveryTypeRaw === 'ukrposhta'
      ? deliveryTypeRaw
      : 'nova_poshta';

  const decoded = decodeDeliveryWithPayment(
    row.delivery_address as string | null,
    deliveryType
  );

  const override = localMeta[id] || {};
  const receiptFallback = localReceiptsByNumber?.get(orderNumber.toLowerCase());

  const rawItems = Array.isArray(row.order_items) ? row.order_items : [];
  let items: SupabaseOrderItemView[] = rawItems.map(
    (it: Record<string, unknown>, idx: number) => {
      const pv = (it.product_variants || {}) as Record<string, unknown>;
      const prod = (pv.products || {}) as Record<string, unknown>;
      const snapItem = receiptFallback?.items?.[idx];
      const resolvedName =
        String(prod.name_ua ?? '').trim() ||
        String(prod.name_ru ?? '').trim() ||
        String(prod.name ?? '').trim() ||
        String(prod.our_sku ?? '').trim() ||
        String(snapItem?.productName ?? '').trim() ||
        'Прикраса';
      const resolvedSize =
        String(pv.variant_size ?? '').trim() ||
        String(pv.size ?? '').trim() ||
        String(snapItem?.size ?? '').trim() ||
        '';
      const resolvedSku =
        String(pv.variant_sku ?? '').trim() ||
        String(pv.sku ?? '').trim() ||
        String(prod.our_sku ?? '').trim() ||
        String(snapItem?.sku ?? '').trim() ||
        '';
      return {
        id: String(it.id ?? `${id}-${idx}`),
        qty: Math.max(1, Number(it.qty ?? 1)),
        unitPrice: Math.round(Number(it.unit_price ?? 0)),
        productName: resolvedName,
        size: resolvedSize,
        sku: resolvedSku,
      };
    }
  );
  if (items.length === 0 && receiptFallback && receiptFallback.items.length > 0) {
    items = receiptFallback.items;
  }

  const colPayMethod = normalizePaymentMethod(row.payment_method);
  const colPayStatus = normalizePaymentStatus(row.payment_status);
  const colMessenger = normalizeMessenger(row.preferred_messenger);
  const colOrderStatus =
    row.order_status !== undefined && row.order_status !== null
      ? normalizeOrderStatus(row.order_status)
      : row.status !== undefined && row.status !== null
        ? normalizeOrderStatus(row.status)
        : null;

  const colAccessCode = String(row.guest_access_code ?? '')
    .trim()
    .toUpperCase();
  const colMessengerContact = String(row.messenger_contact ?? '').trim();

  return {
    id,
    orderNumber,
    customerName: String(row.customer_name ?? ''),
    customerPhone: String(row.customer_phone ?? ''),
    deliveryType,
    deliveryAddress: decoded.cleanAddress,
    paymentMethod: colPayMethod ?? decoded.paymentMethod,
    paymentStatus:
      override.paymentStatus ?? colPayStatus ?? decoded.paymentStatus ?? 'UNPAID',
    orderStatus: override.orderStatus ?? colOrderStatus ?? 'NEW',
    preferredMessenger:
      colMessenger ??
      decoded.preferredMessenger ??
      receiptFallback?.preferredMessenger ??
      'TELEGRAM',
    messengerContact:
      colMessengerContact ||
      decoded.messengerContact ||
      receiptFallback?.messengerContact ||
      '',
    guestAccessCode:
      colAccessCode ||
      decoded.guestAccessCode ||
      receiptFallback?.guestAccessCode ||
      '',
    isNonPickup:
      override.isNonPickup !== undefined
        ? Boolean(override.isNonPickup)
        : Boolean(row.is_non_pickup),
    totalAmount: Math.round(Number(row.total_amount ?? 0)),
    setDiscountAmount: Math.round(Number(row.set_discount_amount ?? 0)),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    items,
  };
}

/**
 * Best-effort upsert of customer card into Supabase `customers` table with
 * preferred messenger & contact details. Silently degrades if the table or
 * optional columns do not exist yet so guest checkout is never blocked.
 */
export async function upsertSupabaseCustomerCard(params: {
  fullName: string;
  phone: string;
  preferredMessenger: ContactMessenger;
  messengerContact?: string;
  lastOrderNumber?: string;
}): Promise<void> {
  const phoneNormalized = normalizePhoneDigits(params.phone);
  if (phoneNormalized.length < 7) return;

  const nowIso = new Date().toISOString();
  const richPayload = {
    phone: params.phone.trim(),
    phone_normalized: phoneNormalized,
    full_name: params.fullName.trim(),
    preferred_messenger: params.preferredMessenger,
    messenger_contact: params.messengerContact?.trim() || null,
    last_order_number: params.lastOrderNumber || null,
    updated_at: nowIso,
  };

  try {
    const { error } = await supabase
      .from('customers')
      .upsert(richPayload, { onConflict: 'phone_normalized' });
    if (!error) return;

    if (isMissingColumnOrTableError(error)) {
      // Try simpler schema (phone, name/full_name, preferred_messenger)
      const fallbackByPhone = await supabase
        .from('customers')
        .select('id')
        .eq('phone', params.phone.trim())
        .maybeSingle();

      if (fallbackByPhone.error && isMissingColumnOrTableError(fallbackByPhone.error)) {
        return;
      }

      if (fallbackByPhone.data?.id) {
        await supabase
          .from('customers')
          .update({
            full_name: params.fullName.trim(),
            preferred_messenger: params.preferredMessenger,
            messenger_contact: params.messengerContact?.trim() || null,
            updated_at: nowIso,
          })
          .eq('id', fallbackByPhone.data.id);
      } else {
        await supabase.from('customers').insert({
          phone: params.phone.trim(),
          full_name: params.fullName.trim(),
          preferred_messenger: params.preferredMessenger,
          messenger_contact: params.messengerContact?.trim() || null,
        });
      }
    }
  } catch {
    // Non-fatal: messenger preference is also stored on the order itself
  }
}

let retryCheckout: {key:string;requestId:string;code:string}|undefined;
export async function submitOrderWithReserve(payload: OrderPayload, ownerUid?:string): Promise<{
  id: string;
  order_number: string;
  guest_access_code: string;
  record?: SupabaseOrderRecord;
}> {
  const accessCode = (
    payload.guest_access_code || generateGuestAccessCode()
  )
    .trim()
    .toUpperCase();
  const preferredMessenger: ContactMessenger =
    payload.preferred_messenger === 'VIBER' ? 'VIBER' : 'TELEGRAM';
  const paymentMethod: PaymentMethod =
    payload.payment_method ??
    (payload.delivery_type === 'pickup' ? 'PICKUP_PAY' : 'FULL_PREPAY');
  const paymentStatus: PaymentStatus = payload.payment_status ?? 'UNPAID';
  const messengerContact = (payload.messenger_contact || '').trim();

  if (ownerUid) {
    const current=auth.currentUser;
    if (current?.uid!==ownerUid) throw Error('Повторіть вхід / Повторите вход');
    const key=JSON.stringify([ownerUid,{...payload,guest_access_code:undefined}]);
    if (retryCheckout?.key!==key) retryCheckout={key,requestId:crypto.randomUUID(),code:accessCode};
    const attempt=retryCheckout;
    const token=await current.getIdToken();
    const response=await fetch('/api/shop/checkout',{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({...payload,requestId:attempt.requestId,guest_access_code:attempt.code,
        payment_method:paymentMethod,preferred_messenger:preferredMessenger})
    });
    if(!response.ok) throw Error('Перевірте замовлення та наявність товарів / Проверьте заказы и наличие товаров');
    const result=await response.json();
    if(result.id!==attempt.requestId || !result.order_number) throw Error('Invalid receipt');
    retryCheckout=undefined;
    window.dispatchEvent(new Event('lovelook-history'));
    return {id:result.id,order_number:String(result.order_number),guest_access_code:attempt.code};
  }

  // 0. Проверяем реальные остатки в public.product_variants до списания (для точной диагностики)
  if (payload.items.length > 0) {
    const variantIds = Array.from(
      new Set(payload.items.map((i) => i.variant_id).filter(Boolean))
    );
    let precheckRows: Record<string, unknown>[] | null = null;
    const precheckRes = await supabase
      .from('product_variants')
      .select('id, variant_size, variant_sku, stock_qty, reserved_qty, available_qty')
      .in('id', variantIds);

    if (!precheckRes.error) {
      precheckRows = (precheckRes.data || []) as Record<string, unknown>[];
    } else if (isMissingColumnOrTableError(precheckRes.error)) {
      const fallbackRes = await supabase
        .from('product_variants')
        .select('*')
        .in('id', variantIds);
      if (!fallbackRes.error) {
        precheckRows = (fallbackRes.data || []) as Record<string, unknown>[];
      } else {
        console.warn('[LoveLook Checkout] Stock pre-check warning:', fallbackRes.error);
      }
    } else {
      console.warn('[LoveLook Checkout] Stock pre-check error:', precheckRes.error);
    }

    if (precheckRows) {
      const byId = new Map(precheckRows.map((r) => [String(r.id), r]));
      const debugSnapshot = payload.items.map((item, idx) => {
        const row = byId.get(item.variant_id);
        const stockQty = Number(row?.stock_qty ?? 0);
        const reservedQty = Number(row?.reserved_qty ?? 0);
        const availableQty =
          row && row.available_qty !== undefined && row.available_qty !== null
            ? Number(row.available_qty)
            : Math.max(0, stockQty - reservedQty);
        return {
          variant_id: item.variant_id,
          requested_qty: item.qty,
          found: Boolean(row),
          db_size: row?.variant_size ?? null,
          stock_qty: row ? stockQty : null,
          reserved_qty: row ? reservedQty : null,
          available_qty: row ? availableQty : null,
          label: payload.item_snapshots?.[idx]?.productName || item.variant_id,
          chosen_size: payload.item_snapshots?.[idx]?.size || '',
        };
      });
      console.info('[LoveLook Checkout] Stock pre-check:', debugSnapshot);

      const missingOrEmpty = debugSnapshot.find(
        (d) => !d.found || (d.available_qty ?? 0) < d.requested_qty
      );
      if (missingOrEmpty) {
        const sizeNote = missingOrEmpty.chosen_size
          ? ` (${missingOrEmpty.chosen_size})`
          : '';
        if (!missingOrEmpty.found) {
          throw new Error(
            `Варіант товару «${missingOrEmpty.label}»${sizeNote} не знайдено в таблиці product_variants (id: ${missingOrEmpty.variant_id}).`
          );
        }
        throw new Error(
          `Недостатньо залишку для «${missingOrEmpty.label}»${sizeNote}: доступно ${missingOrEmpty.available_qty} шт. (на складі: ${missingOrEmpty.stock_qty}, у резерві: ${missingOrEmpty.reserved_qty}, запитано: ${missingOrEmpty.requested_qty}).`
        );
      }
    }
  }

  // 1. Атомарно резервируем остатки на складе (если есть Supabase-варианты)
  if (payload.items.length > 0) {
    const reservePayload = payload.items.map((i) => ({
      variant_id: i.variant_id,
      qty: i.qty,
    }));

    const { error: reserveError } = await supabase.rpc('reserve_order_items', {
      p_items: reservePayload,
    });

    if (reserveError) {
      const info = extractSupabaseErrorDetails(reserveError);
      console.error('[LoveLook Checkout] RPC reserve_order_items failed:', {
        error: reserveError,
        info,
        reservePayload,
      });
      if (isInsufficientStockError(reserveError)) {
        throw new Error(
          info.message || 'Товар закінчився під час оформлення'
        );
      }
      throw new Error(
        `Помилка резервування залишків (RPC reserve_order_items): ${info.summary}`
      );
    }
  }

  // 2. Считаем итоговую сумму заказа
  const subtotal =
    payload.items.length > 0
      ? payload.items.reduce((sum, i) => sum + i.unit_price * i.qty, 0)
      : (payload.item_snapshots || []).reduce(
          (sum, i) => sum + i.unitPrice * i.qty,
          0
        );
  const totalAmount = Math.max(subtotal - (payload.set_discount_amount || 0), 0);

  // 3. Создаём шапку заказа: пишем расширенные поля + кодируем в delivery_address для 100% совместимости со схемой БД
  const encodedAddress = encodeDeliveryWithPayment(
    payload.delivery_address,
    paymentMethod,
    {
      paymentStatus,
      preferredMessenger,
      messengerContact,
      guestAccessCode: accessCode,
    }
  );

  const baseOrderRow = {
    customer_name: payload.customer_name,
    customer_phone: payload.customer_phone,
    delivery_type: payload.delivery_type,
    delivery_address: encodedAddress,
    total_amount: totalAmount,
    set_discount_amount: payload.set_discount_amount || 0,
  };

  const extendedOrderRow = {
    ...baseOrderRow,
    payment_method: paymentMethod,
    payment_status: paymentStatus,
    order_status: 'NEW',
    preferred_messenger: preferredMessenger,
    messenger_contact: messengerContact || null,
    guest_access_code: accessCode,
  };

  let order: {
    id: string;
    order_number?: string | null;
    created_at?: string | null;
  } | null = null;
  let orderError: unknown = null;

  const firstInsert = await supabase
    .from('orders')
    .insert(extendedOrderRow)
    .select('id, order_number, created_at')
    .single();
  order = firstInsert.data;
  orderError = firstInsert.error;

  if (orderError && isMissingColumnOrTableError(orderError)) {
    const retryBase = await supabase
      .from('orders')
      .insert(baseOrderRow)
      .select('id, order_number, created_at')
      .single();
    order = retryBase.data;
    orderError = retryBase.error;
  }

  // ВАЖНО: для гостя/покупателя RLS-политика orders_admin_select запрещает SELECT из orders,
  // поэтому INSERT ... RETURNING (.select()) возвращает 42501 даже при разрешённом INSERT!
  // Повторяем INSERT с клиентским UUID и БЕЗ .select() (Prefer: return=minimal).
  if (orderError && isRlsOrPermissionError(orderError)) {
    console.warn(
      '[LoveLook Checkout] orders.insert().select() blocked by SELECT RLS; retrying insert without RETURNING:',
      orderError
    );
    const clientOrderId = generateClientUuid();
    const nowIso = new Date().toISOString();

    let minimalErr: unknown = (
      await supabase
        .from('orders')
        .insert({ id: clientOrderId, ...extendedOrderRow })
    ).error;

    if (minimalErr && isMissingColumnOrTableError(minimalErr)) {
      minimalErr = (
        await supabase
          .from('orders')
          .insert({ id: clientOrderId, ...baseOrderRow })
      ).error;
    }

    if (!minimalErr) {
      order = {
        id: clientOrderId,
        order_number: `LL-${clientOrderId.slice(0, 6).toUpperCase()}`,
        created_at: nowIso,
      };
      orderError = null;
    } else {
      orderError = minimalErr;
    }
  }

  if (orderError || !order) {
    const info = extractSupabaseErrorDetails(orderError);
    console.error('[LoveLook Checkout] orders.insert failed:', {
      error: orderError,
      info,
    });
    throw new Error(`Помилка створення замовлення (orders): ${info.summary}`);
  }

  // 4. Записываем позиции набора (для Supabase-вариантов)
  if (payload.items.length > 0) {
    const { error: itemsError } = await supabase.from('order_items').insert(
      payload.items.map((item) => ({
        order_id: order.id,
        variant_id: item.variant_id,
        qty: item.qty,
        unit_price: item.unit_price,
      }))
    );

    if (itemsError) {
      const info = extractSupabaseErrorDetails(itemsError);
      console.error('[LoveLook Checkout] order_items.insert failed:', {
        error: itemsError,
        info,
        orderId: order.id,
      });
      throw new Error(
        `Помилка збереження позицій замовлення (order_items): ${info.summary}`
      );
    }
  }

  const orderNumber = String(order.order_number ?? order.id);

  // 5. Сохраняем/обновляем карточку клиента в Supabase (best-effort)
  void upsertSupabaseCustomerCard({
    fullName: payload.customer_name,
    phone: payload.customer_phone,
    preferredMessenger,
    messengerContact,
    lastOrderNumber: orderNumber,
  });

  // 6. Сохраняем локальную гостевую квитанцию для мгновенного доступа в «Мои заказы» без регистрации
  const decodedClean = decodeDeliveryWithPayment(
    encodedAddress,
    payload.delivery_type
  );
  const localRecord: SupabaseOrderRecord = {
    id: String(order.id),
    orderNumber,
    customerName: payload.customer_name,
    customerPhone: payload.customer_phone,
    deliveryType: payload.delivery_type,
    deliveryAddress: decodedClean.cleanAddress,
    paymentMethod,
    paymentStatus,
    orderStatus: 'NEW',
    preferredMessenger,
    messengerContact,
    guestAccessCode: accessCode,
    isNonPickup: false,
    totalAmount: Math.round(totalAmount),
    setDiscountAmount: Math.round(payload.set_discount_amount || 0),
    createdAt: String(order.created_at ?? new Date().toISOString()),
    items: (payload.item_snapshots || []).map((snap, idx) => ({
      id: `${order.id}-snap-${idx}`,
      qty: Math.max(1, snap.qty),
      unitPrice: Math.round(snap.unitPrice),
      productName: snap.productName,
      size: snap.size,
      sku: snap.sku || '',
    })),
  };

  saveLocalGuestOrder(localRecord);

  return {
    id: String(order.id),
    order_number: orderNumber,
    guest_access_code: accessCode,
    record: localRecord,
  };
}

const ORDER_ITEMS_SELECT_FRAGMENT = `
  order_items (
    id,
    qty,
    unit_price,
    variant_id,
    product_variants (
      variant_size,
      variant_sku,
      products (
        name_ua,
        name_ru,
        our_sku
      )
    )
  )
`;

const ORDER_ITEMS_MINIMAL_FRAGMENT = `
  order_items (
    id,
    qty,
    unit_price,
    variant_id
  )
`;

async function queryOrdersSafe(
  buildQuery: (
    selectClause: string
  ) => PromiseLike<{
    data: unknown;
    error: { code?: string; message?: string; details?: string } | null;
  }>
): Promise<Record<string, unknown>[]> {
  const buildExtended = (itemsFragment: string) => `
    id,
    order_number,
    customer_name,
    customer_phone,
    delivery_type,
    delivery_address,
    total_amount,
    set_discount_amount,
    created_at,
    payment_method,
    payment_status,
    order_status,
    preferred_messenger,
    messenger_contact,
    guest_access_code,
    is_non_pickup,
    ${itemsFragment}
  `;

  const buildBase = (itemsFragment: string) => `
    id,
    order_number,
    customer_name,
    customer_phone,
    delivery_type,
    delivery_address,
    total_amount,
    set_discount_amount,
    created_at,
    ${itemsFragment}
  `;

  const candidates = [
    buildExtended(ORDER_ITEMS_SELECT_FRAGMENT),
    buildBase(ORDER_ITEMS_SELECT_FRAGMENT),
    buildExtended(ORDER_ITEMS_MINIMAL_FRAGMENT),
    buildBase(ORDER_ITEMS_MINIMAL_FRAGMENT),
  ];

  let lastError: { code?: string; message?: string; details?: string } | null =
    null;

  for (const selectClause of candidates) {
    const res = await buildQuery(selectClause);
    if (!res.error) {
      return (res.data || []) as Record<string, unknown>[];
    }
    lastError = res.error;
    if (!isMissingColumnOrTableError(res.error)) {
      break;
    }
  }

  throw new Error(
    lastError?.message || 'Не удалось загрузить заказы из Supabase'
  );
}

export async function fetchSupabaseOrders(): Promise<SupabaseOrderRecord[]> {
  const rows = await queryOrdersSafe((sel) =>
    supabase
      .from('orders')
      .select(sel)
      .order('created_at', { ascending: false })
      .limit(150)
  );

  const localMeta = loadAdminOrderMetaMap();
  const localMap = new Map(
    loadLocalGuestOrders().map((r) => [r.orderNumber.toLowerCase(), r])
  );

  return rows.map((row) => mapSupabaseOrderRow(row, localMeta, localMap));
}

function matchesGuestCode(order: SupabaseOrderRecord, inputCode: string): boolean {
  const clean = inputCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!clean) return false;

  if (order.guestAccessCode && order.guestAccessCode.toUpperCase() === clean) {
    return true;
  }

  // Fallback for legacy orders without a generated access code: accept last 4 phone digits
  const phoneDigits = normalizePhoneDigits(order.customerPhone);
  if (!order.guestAccessCode && phoneDigits.length >= 4) {
    return phoneDigits.slice(-4) === clean.replace(/\D/g, '');
  }

  return false;
}

/**
 * Looks up a single guest order via direct link (?order=<num>&code=<code>)
 * or order number + access code. Requires code match before returning details.
 */
export async function lookupGuestOrderByLink(
  rawOrderNumber: string,
  rawAccessCode: string
): Promise<SupabaseOrderRecord | null> {
  const orderNumber = rawOrderNumber.trim().replace(/^#+/, '');
  const accessCode = rawAccessCode.trim().toUpperCase();
  if (!orderNumber || !accessCode) return null;

  const localMeta = loadAdminOrderMetaMap();
  const localOrders = loadLocalGuestOrders();
  const localMap = new Map(
    localOrders.map((r) => [r.orderNumber.toLowerCase(), r])
  );

  try {
    const rows = await queryOrdersSafe((sel) =>
      supabase
        .from('orders')
        .select(sel)
        .eq('order_number', orderNumber)
        .limit(5)
    );

    for (const row of rows) {
      const mapped = mapSupabaseOrderRow(row, localMeta, localMap);
      if (matchesGuestCode(mapped, accessCode)) {
        saveLocalGuestOrder(mapped);
        return mapped;
      }
    }
  } catch {
    // Fallback to local guest receipts when offline
  }

  const localMatch = localOrders.find(
    (r) =>
      r.orderNumber.replace(/^#+/, '').toLowerCase() === orderNumber.toLowerCase() &&
      matchesGuestCode(r, accessCode)
  );
  return localMatch ?? null;
}

/**
 * Looks up a guest's full purchase history using phone number + verification proof
 * (either any order number belonging to that phone OR any 6-char access code).
 * Requiring both phone AND an order number/code prevents blind phone enumeration.
 */
export async function lookupGuestOrdersByPhoneAndCode(
  rawPhone: string,
  rawOrderNumberOrCode: string
): Promise<SupabaseOrderRecord[]> {
  const targetPhone = normalizePhoneDigits(rawPhone);
  const proof = rawOrderNumberOrCode.trim().replace(/^#+/, '').toUpperCase();
  if (targetPhone.length < 10 || proof.length < 3) {
    return [];
  }

  const localMeta = loadAdminOrderMetaMap();
  const localOrders = loadLocalGuestOrders();
  const localMap = new Map(
    localOrders.map((r) => [r.orderNumber.toLowerCase(), r])
  );

  const candidatesByNumber = new Map<string, SupabaseOrderRecord>();

  // 1. Add matching local orders first (works offline)
  for (const ord of localOrders) {
    if (normalizePhoneDigits(ord.customerPhone) === targetPhone) {
      candidatesByNumber.set(ord.orderNumber.toLowerCase(), ord);
    }
  }

  // 2. Query Supabase by last 7 phone digits (parameterized ILIKE) and filter exact 10-digit match
  const phoneTail = targetPhone.slice(-7);
  try {
    const rows = await queryOrdersSafe((sel) =>
      supabase
        .from('orders')
        .select(sel)
        .ilike('customer_phone', `%${phoneTail}%`)
        .order('created_at', { ascending: false })
        .limit(80)
    );

    for (const row of rows) {
      const mapped = mapSupabaseOrderRow(row, localMeta, localMap);
      if (normalizePhoneDigits(mapped.customerPhone) === targetPhone) {
        candidatesByNumber.set(mapped.orderNumber.toLowerCase(), mapped);
      }
    }
  } catch {
    // Keep local matches if offline
  }

  const allForPhone = Array.from(candidatesByNumber.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  // 3. Verify that the caller knows either an order number OR access code belonging to this phone
  const verified = allForPhone.some((ord) => {
    const normNum = ord.orderNumber.replace(/^#+/, '').toUpperCase();
    return normNum === proof || matchesGuestCode(ord, proof);
  });

  if (!verified) {
    return [];
  }

  for (const ord of allForPhone) {
    saveLocalGuestOrder(ord);
  }

  return allForPhone;
}

/**
 * Refreshes locally stored guest orders with latest statuses from Supabase.
 */
export async function syncLocalGuestOrdersWithSupabase(): Promise<
  SupabaseOrderRecord[]
> {
  const localOrders = loadLocalGuestOrders();
  if (localOrders.length === 0) return [];

  const orderNumbers = Array.from(
    new Set(localOrders.map((o) => o.orderNumber).filter(Boolean))
  ).slice(0, 30);

  if (orderNumbers.length === 0) return localOrders;

  const localMeta = loadAdminOrderMetaMap();
  const localMap = new Map(
    localOrders.map((r) => [r.orderNumber.toLowerCase(), r])
  );

  try {
    const rows = await queryOrdersSafe((sel) =>
      supabase
        .from('orders')
        .select(sel)
        .in('order_number', orderNumbers)
        .order('created_at', { ascending: false })
    );

    const merged = new Map<string, SupabaseOrderRecord>();
    for (const loc of localOrders) {
      merged.set(loc.orderNumber.toLowerCase(), loc);
    }

    for (const row of rows) {
      const remote = mapSupabaseOrderRow(row, localMeta, localMap);
      const localMatch = localMap.get(remote.orderNumber.toLowerCase());
      // Only overwrite local order if phone or access code matches
      if (
        localMatch &&
        (normalizePhoneDigits(localMatch.customerPhone) ===
          normalizePhoneDigits(remote.customerPhone) ||
          (localMatch.guestAccessCode &&
            remote.guestAccessCode &&
            localMatch.guestAccessCode.toUpperCase() ===
              remote.guestAccessCode.toUpperCase()))
      ) {
        merged.set(remote.orderNumber.toLowerCase(), remote);
        saveLocalGuestOrder(remote);
      }
    }

    return Array.from(merged.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  } catch {
    return localOrders;
  }
}

export function saveSupabaseOrderAdminMeta(
  orderId: string,
  patch: AdminOrderMetaOverride
): void {
  const current = loadAdminOrderMetaMap();
  current[orderId] = {
    ...(current[orderId] || {}),
    ...patch,
  };
  saveAdminOrderMetaMap(current);

  // Best-effort sync to Supabase `orders` if extended status columns exist
  const dbPatch: Record<string, unknown> = {};
  if (patch.orderStatus !== undefined) dbPatch.order_status = patch.orderStatus;
  if (patch.paymentStatus !== undefined) dbPatch.payment_status = patch.paymentStatus;
  if (patch.isNonPickup !== undefined) dbPatch.is_non_pickup = patch.isNonPickup;

  if (Object.keys(dbPatch).length > 0) {
    void supabase
      .from('orders')
      .update(dbPatch)
      .eq('id', orderId)
      .then(() => {
        // ignore missing-column errors silently
      });
  }
}
