import { AppLanguage, ContactMessenger } from '../types/jewelry';

const DEFAULT_TELEGRAM_BOT = 'LoveLookJewelryBot';
const DEFAULT_VIBER_PHONE = '380955021170';

function getTelegramBotUsername(): string {
  const raw = String(import.meta.env.VITE_TELEGRAM_BOT_USERNAME || '').trim();
  const cleaned = raw.replace(/^@+/, '').replace(/[^a-zA-Z0-9_]/g, '');
  return cleaned || DEFAULT_TELEGRAM_BOT;
}

function getViberPublicUri(): string {
  const raw = String(import.meta.env.VITE_VIBER_PUBLIC_URI || '').trim();
  return raw.replace(/[^a-zA-Z0-9._-]/g, '');
}

function getViberPhoneDigits(): string {
  const raw = String(import.meta.env.VITE_VIBER_PHONE || '').trim();
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 ? digits : DEFAULT_VIBER_PHONE;
}

/**
 * Generates an easy-to-type 6-character tracking code for guest order access.
 * Uses crypto.getRandomValues and avoids ambiguous characters (0/O, 1/I/L).
 */
export function generateGuestAccessCode(): string {
  const alphabet = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

/**
 * Sanitizes an order number / code for Telegram deep-link `start` parameter
 * (Telegram Bot API allows A-Z, a-z, 0-9, _ and -, max 64 characters).
 */
export function sanitizeTelegramStartParam(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

/**
 * Builds an https://t.me/<bot>?start=order_<num>_<code> link for Telegram bot handoff.
 */
export function buildTelegramOrderLink(params: {
  orderNumber: string;
  accessCode?: string;
}): string {
  const bot = getTelegramBotUsername();
  const cleanOrder = params.orderNumber.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 28);
  const cleanCode = (params.accessCode || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 12);
  const startParam = sanitizeTelegramStartParam(
    cleanCode ? `order_${cleanOrder}_${cleanCode}` : `order_${cleanOrder}`
  );
  return `https://t.me/${bot}?start=${encodeURIComponent(startParam)}`;
}

/**
 * Builds a safe Viber deep link (public account with order context or direct chat by store number).
 */
export function buildViberOrderLink(params: {
  orderNumber: string;
  accessCode?: string;
}): string {
  const publicUri = getViberPublicUri();
  const cleanOrder = params.orderNumber.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 28);
  const cleanCode = (params.accessCode || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 12);

  if (publicUri) {
    const context = cleanCode ? `order_${cleanOrder}_${cleanCode}` : `order_${cleanOrder}`;
    return `viber://pa?chatURI=${encodeURIComponent(publicUri)}&context=${encodeURIComponent(context)}`;
  }

  const digits = getViberPhoneDigits();
  return `viber://chat?number=%2B${digits}`;
}

export function buildMessengerOrderLink(params: {
  messenger: ContactMessenger;
  orderNumber: string;
  accessCode?: string;
}): string {
  return params.messenger === 'VIBER'
    ? buildViberOrderLink(params)
    : buildTelegramOrderLink(params);
}

/**
 * Builds a prefilled message that guests can copy into Viber/Telegram if needed.
 */
export function buildMessengerOrderSummaryText(params: {
  lang: AppLanguage;
  orderNumber: string;
  accessCode?: string;
  customerName?: string;
}): string {
  const codePart = params.accessCode ? ` (${params.accessCode})` : '';
  if (params.lang === 'UA') {
    return `Вітаю! Замовлення LoveLook №${params.orderNumber}${codePart}${params.customerName ? `, ${params.customerName}` : ''}. Підкажіть, будь ласка, статус та реквізити.`;
  }
  if (params.lang === 'EN') {
    return `Hello! LoveLook order #${params.orderNumber}${codePart}${params.customerName ? `, ${params.customerName}` : ''}. Please share order status and payment details.`;
  }
  return `Здравствуйте! Заказ LoveLook №${params.orderNumber}${codePart}${params.customerName ? `, ${params.customerName}` : ''}. Подскажите, пожалуйста, статус и реквизиты.`;
}

/**
 * Builds a direct shareable guest tracking URL: /?order=<orderNumber>&code=<accessCode>
 */
export function buildGuestOrderShareUrl(params: {
  orderNumber: string;
  accessCode?: string;
}): string {
  const origin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : '';
  const search = new URLSearchParams();
  search.set('order', params.orderNumber.trim());
  if (params.accessCode) {
    search.set('code', params.accessCode.trim().toUpperCase());
  }
  return `${origin}/?${search.toString()}`;
}

/**
 * Parses a pasted order link or query string to extract { orderNumber, accessCode }.
 */
export function parseGuestOrderLinkInput(
  raw: string
): { orderNumber: string; accessCode: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    if (/^https?:\/\//i.test(trimmed) || trimmed.includes('?')) {
      const url = new URL(
        /^https?:\/\//i.test(trimmed) ? trimmed : `https://lovelook.local/${trimmed.replace(/^\/+/, '')}`
      );
      const order = (
        url.searchParams.get('order') ||
        url.searchParams.get('order_number') ||
        ''
      ).trim();
      const code = (
        url.searchParams.get('code') ||
        url.searchParams.get('token') ||
        ''
      )
        .trim()
        .toUpperCase();
      if (order) {
        return { orderNumber: order, accessCode: code };
      }
    }
  } catch {
    // fall through
  }
  return null;
}
