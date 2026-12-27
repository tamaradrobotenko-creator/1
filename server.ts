import { normalizeContacts, channels } from './src/lib/storeContacts.ts';
import 'dotenv/config';
import { validateOrderPatch } from './src/lib/adminOrderState.ts';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  checkV9SchemaReady,
  computeAvailableQty,
  isV9MigrationMissingError,
  parseExplicitPublicationStatus,
  sanitizeDurableHttpUrl,
  serverComputeArApprovalHash,
  toFiniteNumOrNull,
  type TrustedStorageDownloader,
  V9_STUDIO_CATEGORIES,
  validateStrictPublishPayload,
  verifyApprovedArAssetsOnServer,
} from './src/lib/smartStudioPersistence.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_CATEGORIES = [
  'earrings',
  'chain',
  'pendant',
  'ring',
  'bracelet',
  'brooch',
  'cross',
  'set',
  'cuff',
  'anklet',
] as const;

const ALLOWED_PHOTO_ROLES = [
  'front_isolated',
  'front_on_model',
  'back_clasp',
  'detail',
] as const;

type PhotoRole = (typeof ALLOWED_PHOTO_ROLES)[number];

const ALLOWED_BRACELET_SHAPES = [
  'arc_curved',
  'straight',
  'closed_circle',
] as const;

type BraceletShape = (typeof ALLOWED_BRACELET_SHAPES)[number];

const ALLOWED_AR_SUITABILITY = [
  'ideal',
  'needs_tilt_fix',
  'poor',
] as const;

type ArSuitability = (typeof ALLOWED_AR_SUITABILITY)[number];

const ALLOWED_METAL_TONES = [
  'yellow_gold',
  'rose_gold',
  'silver',
  'mixed',
] as const;

type MetalTone = (typeof ALLOWED_METAL_TONES)[number];

interface IncomingImage {
  mimeType: string;
  data: string;
  fileName?: string;
}

interface ParseProductRequestBody {
  supplierName?: string;
  supplierUrl?: string;
  rawText?: string;
  images?: IncomingImage[];
  useFallbackModel?: boolean;
  clientManagedRetry?: boolean;
}

const PRIMARY_PARSE_MODEL = 'gemini-4-hydrogen';
const FALLBACK_PARSE_MODELS = [
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
] as const;

const PRIMARY_SPRITE_MODEL = 'gemini-2.5-flash-image';

const FRIENDLY_OVERLOAD_ERROR =
  'Серверы AI сейчас перегружены. Подождите 15–30 секунд и нажмите «Распознать» ещё раз, или заполните поля вручную ниже.';

interface ParsedGeminiError {
  status: number;
  retryable: boolean;
  quotaExceeded: boolean;
  notFound: boolean;
  authError: boolean;
  friendlyMessage: string;
}

function inspectGeminiError(err: unknown): ParsedGeminiError {
  const errObj =
    err && typeof err === 'object'
      ? (err as { status?: unknown; code?: unknown; message?: unknown })
      : null;

  let statusNum = Number(errObj?.status ?? errObj?.code ?? 0);
  let rawMessage =
    typeof errObj?.message === 'string'
      ? errObj.message
      : err instanceof Error
        ? err.message
        : String(err ?? '');

  // Unwrap nested JSON error payloads such as {"error":{"code":503,"status":"UNAVAILABLE",...}}
  if (rawMessage.includes('{')) {
    try {
      const jsonStart = rawMessage.indexOf('{');
      const parsed = JSON.parse(rawMessage.slice(jsonStart)) as {
        error?: { code?: number; status?: string; message?: string };
      };
      if (parsed?.error) {
        if (!statusNum && parsed.error.code) {
          statusNum = Number(parsed.error.code);
        }
        rawMessage = `${parsed.error.status ?? ''} ${parsed.error.message ?? rawMessage}`;
      }
    } catch {
      // keep rawMessage for pattern matching below
    }
  }

  const combined = `${statusNum} ${rawMessage}`;
  const isQuotaExceeded =
    statusNum === 429 ||
    /RESOURCE_EXHAUSTED|quota|limit:\s*0|billing|free.?tier/i.test(combined);
  const isAuth =
    statusNum === 401 ||
    statusNum === 403 ||
    /API_KEY_INVALID|PERMISSION_DENIED/i.test(combined);
  const isNotFound =
    statusNum === 404 ||
    /NOT_FOUND|is not found for API version|model.*not found/i.test(combined);
  const isOverloaded =
    isQuotaExceeded ||
    statusNum === 503 ||
    statusNum === 500 ||
    statusNum === 502 ||
    statusNum === 504 ||
    /UNAVAILABLE|OVERLOADED|high demand|temporarily unavailable|rate limit|deadline exceeded|ETIMEDOUT|ECONNRESET|fetch failed/i.test(
      combined
    );

  if (isOverloaded) {
    return {
      status: isQuotaExceeded ? 429 : 503,
      retryable: !isQuotaExceeded,
      quotaExceeded: isQuotaExceeded,
      notFound: false,
      authError: false,
      friendlyMessage: isQuotaExceeded
        ? 'Квота модели генерации изображений временно исчерпана или требует платного тарифа.'
        : FRIENDLY_OVERLOAD_ERROR,
    };
  }

  if (isAuth) {
    return {
      status: 403,
      retryable: false,
      quotaExceeded: false,
      notFound: false,
      authError: true,
      friendlyMessage:
        'Ошибка доступа к Gemini API. Проверьте ключ API в Settings > Secrets.',
    };
  }

  if (isNotFound) {
    return {
      status: 404,
      retryable: false,
      quotaExceeded: false,
      notFound: true,
      authError: false,
      friendlyMessage:
        'Выбранная модель AI временно недоступна. Попробуйте повторить запрос.',
    };
  }

  return {
    status: 500,
    retryable: false,
    quotaExceeded: false,
    notFound: false,
    authError: false,
    friendlyMessage:
      'Не удалось распознать товар через AI. Попробуйте ещё раз или заполните поля вручную ниже.',
  };
}

function serverSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGeminiWithRetry<T>(
  invokeModel: (model: string) => Promise<T>,
  options: {
    primaryModel: string;
    fallbackModels: readonly string[];
    useFallbackDirectly?: boolean;
    retryDelaysMs?: readonly number[];
    label?: string;
  }
): Promise<{ result: T; modelUsed: string; attempts: number }> {
  const {
    primaryModel,
    fallbackModels,
    useFallbackDirectly = false,
    retryDelaysMs = [1500, 2000],
    label = 'Gemini',
  } = options;

  const modelQueue: string[] = useFallbackDirectly
    ? [...fallbackModels]
    : [primaryModel, ...fallbackModels.filter((m) => m !== primaryModel)];

  let lastErr: unknown = null;
  let totalAttempts = 0;

  for (let mIdx = 0; mIdx < modelQueue.length; mIdx++) {
    const modelName = modelQueue[mIdx];
    // Primary model gets full 2-3 attempts (initial + retryDelaysMs);
    // first stable fallback gets 1 retry (1.6s); subsequent fallbacks get 1 quick try.
    const delaysForModel =
      mIdx === 0
        ? retryDelaysMs
        : mIdx === 1
          ? [1600]
          : [];

    for (let attempt = 0; attempt <= delaysForModel.length; attempt++) {
      totalAttempts++;
      try {
        const result = await invokeModel(modelName);
        return { result, modelUsed: modelName, attempts: totalAttempts };
      } catch (err) {
        lastErr = err;
        const info = inspectGeminiError(err);

        if (info.authError) {
          throw err;
        }

        if (info.notFound) {
          console.warn(
            `[${label}] Model ${modelName} returned 404 NOT_FOUND, switching to fallback...`
          );
          break;
        }

        if (info.retryable) {
          if (attempt < delaysForModel.length) {
            const waitMs = delaysForModel[attempt] + Math.floor(Math.random() * 250);
            console.warn(
              `[${label}] Model ${modelName} overloaded (${info.status}), retry ${attempt + 1}/${delaysForModel.length} in ${waitMs}ms...`
            );
            await serverSleep(waitMs);
            continue;
          }
          console.warn(
            `[${label}] Model ${modelName} still unavailable (${info.status}), switching to next fallback model...`
          );
          break;
        }

        // For non-retryable format/400 errors on one model, still try next fallback model
        console.warn(
          `[${label}] Model ${modelName} failed (${info.status}), trying next fallback model...`
        );
        break;
      }
    }
  }

  throw lastErr ?? new Error(FRIENDLY_OVERLOAD_ERROR);
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY не задан на сервере. Проверьте Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function stripHtmlNoise(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  if (!/<[a-z][\s\S]*>/i.test(trimmed)) {
    return trimmed.slice(0, 32000);
  }
  return trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 32000);
}

const PANEL_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const PASSWORD_RATE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
const PASSWORD_MAX_FAILED_ATTEMPTS = 5;
const PANEL_SESSION_BOOT_SALT = crypto.randomBytes(32);

const failedPasswordAttempts = new Map<
  string,
  { count: number; resetAt: number }
>();

function getServerAdminPanelPassword(): string {
  return String(process.env.ADMIN_PANEL_PASSWORD || '').trim();
}

function getPanelSigningKey(): Buffer {
  const pwd = getServerAdminPanelPassword();
  return crypto
    .createHash('sha256')
    .update(PANEL_SESSION_BOOT_SALT)
    .update(':')
    .update(pwd)
    .digest();
}

function constantTimeCompareStrings(aStr: string, bStr: string): boolean {
  const hashA = crypto.createHash('sha256').update(aStr, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(bStr, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function issuePanelSessionToken(
  uid: string,
  role: 'admin' | 'manager'
): { token: string; expiresAt: number } {
  const expiresAt = Date.now() + PANEL_SESSION_TTL_MS;
  const payloadB64 = Buffer.from(
    JSON.stringify({ uid, role, exp: expiresAt }),
    'utf8'
  ).toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getPanelSigningKey())
    .update(payloadB64)
    .digest('base64url');
  return { token: `${payloadB64}.${sigB64}`, expiresAt };
}

function verifyPanelSessionToken(
  rawToken: string,
  expectedUid: string
): { valid: boolean; role?: 'admin' | 'manager'; expiresAt?: number } {
  const token = String(rawToken || '').trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx >= token.length - 1) return { valid: false };
  if (!getServerAdminPanelPassword()) return { valid: false };

  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  const expectedSigB64 = crypto
    .createHmac('sha256', getPanelSigningKey())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return { valid: false };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as { uid?: string; role?: string; exp?: number };
    if (
      !parsed ||
      parsed.uid !== expectedUid ||
      (parsed.role !== 'admin' && parsed.role !== 'manager') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return { valid: false };
    }
    return { valid: true, role: parsed.role, expiresAt: parsed.exp };
  } catch {
    return { valid: false };
  }
}

function checkPasswordRateLimit(key: string): {
  allowed: boolean;
  retryAfterSec: number;
} {
  const now = Date.now();
  const entry = failedPasswordAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    if (entry) failedPasswordAttempts.delete(key);
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= PASSWORD_MAX_FAILED_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailedPasswordAttempt(key: string): void {
  const now = Date.now();
  const entry = failedPasswordAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    failedPasswordAttempts.set(key, {
      count: 1,
      resetAt: now + PASSWORD_RATE_WINDOW_MS,
    });
  } else {
    entry.count += 1;
  }
}

function clearFailedPasswordAttempts(key: string): void {
  failedPasswordAttempts.delete(key);
}

// ---------- Server-Side Firebase ID Token Verification & Supabase RBAC ----------

const FIREBASE_PROJECT_ID = String(
  process.env.FIREBASE_PROJECT_ID || 'gen-lang-client-0652187820'
).trim();
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const OWNER_ADMIN_EMAIL = 'tamaradrobotenko@gmail.com';
const DEFAULT_SERVER_SUPABASE_URL = 'https://ncyzgmbaezrappouonym.supabase.co';
const SERVER_VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type ServerUserRole = 'customer' | 'manager' | 'admin';

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

let cachedFirebaseCerts: Record<string, string> | null = null;
let cachedFirebaseCertsExpiresAt = 0;

function normalizeServerEmail(raw: unknown): string {
  return String(raw || '').trim().toLowerCase();
}

function parseServerRole(raw: unknown): ServerUserRole {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'admin') return 'admin';
  if (val === 'manager') return 'manager';
  return 'customer';
}

function isSupabaseMissingTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { code?: unknown; message?: unknown; details?: unknown };
  const code = String(obj.code || '');
  const msg = `${String(obj.message || '')} ${String(obj.details || '')}`.toLowerCase();
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('schema cache')
  );
}

function getServerSupabaseUrl(): string {
  const raw = String(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
  ).trim();
  if (!raw || /^https?:\/\/(www\.)?supabase\.co\/?$/i.test(raw)) {
    return DEFAULT_SERVER_SUPABASE_URL;
  }
  return raw;
}

function resolveSupabaseAdminClient():
  | { ok: true; client: SupabaseClient }
  | { ok: false; missingServiceRoleKey?: boolean; error: string } {
  const serviceKey = String(
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || ''
  ).trim();
  if (!serviceKey) {
    return {
      ok: false,
      missingServiceRoleKey: true,
      error:
        'На сервере не задан ключ SUPABASE_SERVICE_ROLE_KEY. Добавьте его в Settings → Secrets (без префикса VITE_), чтобы управлять таблицей user_roles.',
    };
  }

  // Detect common misconfiguration: publishable or anon key pasted instead of secret/service_role key
  if (serviceKey.startsWith('sb_publishable_')) {
    return {
      ok: false,
      error:
        'В SUPABASE_SERVICE_ROLE_KEY вставлен публичный ключ (sb_publishable_...). Замените его на секретный ключ (sb_secret_... или legacy service_role) из Supabase Dashboard → Project Settings → API Keys.',
    };
  }
  if (serviceKey.startsWith('eyJ')) {
    const parts = serviceKey.split('.');
    if (parts.length === 3) {
      const payload = decodeBase64UrlJson<{ role?: string }>(parts[1]);
      if (payload?.role && payload.role !== 'service_role') {
        return {
          ok: false,
          error: `В SUPABASE_SERVICE_ROLE_KEY вставлен ключ роли "${payload.role}", а нужен секретный ключ "service_role" из Supabase Dashboard → Project Settings → API Keys.`,
        };
      }
    }
  }

  return {
    ok: true,
    client: createClient(getServerSupabaseUrl(), serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
}

function getSupabaseAdminClient(): SupabaseClient | null {
  const res = resolveSupabaseAdminClient();
  return res.ok ? res.client : null;
}

function formatSupabaseRolesError(
  error: { code?: unknown; message?: unknown } | null | undefined,
  fallback: string
): string {
  const msg = String(error?.message || '').trim();
  const code = String(error?.code || '').trim();
  if (code === '42501' || /permission denied/i.test(msg)) {
    return 'Нет прав service_role на таблицу user_roles. Выполните в Supabase SQL Editor: GRANT USAGE ON SCHEMA public TO service_role; GRANT ALL ON TABLE public.user_roles TO service_role; (и убедитесь, что в Secrets вставлен именно secret / service_role ключ, а не publishable/anon).';
  }
  return msg || fallback;
}

async function fetchFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedFirebaseCerts && now < cachedFirebaseCertsExpiresAt) {
    return cachedFirebaseCerts;
  }
  const resp = await fetch(FIREBASE_CERTS_URL, {
    method: 'GET',
    signal: AbortSignal.timeout(8000),
  });
  if (!resp.ok) {
    throw new Error(`Failed to fetch Firebase public keys (HTTP ${resp.status})`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedFirebaseCerts = certs;
  cachedFirebaseCertsExpiresAt = now + maxAgeSec * 1000;
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const jsonStr = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(jsonStr) as T;
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(rawToken: string): Promise<VerifiedFirebaseUser | null> {
  const token = rawToken.trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  const payload = decodeBase64UrlJson<{
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
  }>(payloadB64);

  if (!header || !payload) return null;
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
  if (payload.aud !== FIREBASE_PROJECT_ID) return null;
  if (payload.iss !== expectedIssuer) return null;
  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
    return null;
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) return null;
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

  try {
    let certs = await fetchFirebasePublicCerts(false);
    let certPem = certs[header.kid];
    if (!certPem) {
      certs = await fetchFirebasePublicCerts(true);
      certPem = certs[header.kid];
    }
    if (!certPem) return null;

    const signatureBuf = Buffer.from(sigB64, 'base64url');
    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    if (!verifier.verify(certPem, signatureBuf)) {
      return null;
    }

    return {
      uid: payload.sub,
      email: normalizeServerEmail(payload.email),
      emailVerified: payload.email_verified === true,
    };
  } catch (err) {
    console.warn('[verifyFirebaseIdToken] verification failed:', err);
    return null;
  }
}

async function verifyFirebaseIdTokenFromRequest(
  req: Request
): Promise<VerifiedFirebaseUser | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  return verifyFirebaseIdToken(token);
}

async function resolveServerUserRole(
  user: VerifiedFirebaseUser
): Promise<ServerUserRole> {
  if (!user.email || !user.emailVerified) {
    return 'customer';
  }
  if (user.email === OWNER_ADMIN_EMAIL) {
    return 'admin';
  }

  const sb = getSupabaseAdminClient();
  if (!sb) {
    return 'customer';
  }

  try {
    const byEmail = await sb
      .from('user_roles')
      .select('role')
      .eq('email', user.email)
      .maybeSingle();

    if (!byEmail.error && byEmail.data?.role) {
      return parseServerRole(byEmail.data.role);
    }

    if (byEmail.error && isSupabaseMissingTableError(byEmail.error)) {
      const profByEmail = await sb
        .from('profiles')
        .select('role')
        .eq('email', user.email)
        .maybeSingle();
      if (!profByEmail.error && profByEmail.data?.role) {
        return parseServerRole(profByEmail.data.role);
      }
    }
  } catch (err) {
    console.warn('[resolveServerUserRole] lookup failed:', err);
  }

  return 'customer';
}

async function verifyStaffCaller(
  req: Request,
  requireAdmin = false
): Promise<
  | { ok: true; uid: string; email: string; role: 'admin' | 'manager' }
  | { ok: false; status: number; error: string; sessionRequired?: boolean }
> {
  const tokenUser = await verifyFirebaseIdTokenFromRequest(req);
  if (!tokenUser) {
    return {
      ok: false,
      status: 401,
      error: 'Требуется авторизация.',
    };
  }

  const role = await resolveServerUserRole(tokenUser);
  if (role !== 'admin' && role !== 'manager') {
    return {
      ok: false,
      status: 403,
      error: 'Недостаточно прав.',
    };
  }
  if (requireAdmin && role !== 'admin') {
    return {
      ok: false,
      status: 403,
      error: 'Недостаточно прав: доступ только для владельца (admin).',
    };
  }

  const panelToken = String(req.headers['x-panel-session'] || '').trim();
  const sessionCheck = verifyPanelSessionToken(panelToken, tokenUser.uid);
  if (!sessionCheck.valid) {
    return {
      ok: false,
      status: 401,
      sessionRequired: true,
      error: 'Требуется подтверждение пароля панели управления.',
    };
  }

  return {
    ok: true,
    uid: tokenUser.uid,
    email: tokenUser.email,
    role,
  };
}

async function verifyAdminCaller(
  req: Request
): Promise<
  | { ok: true; email: string }
  | { ok: false; status: number; error: string }
> {
  const res = await verifyStaffCaller(req, true);
  if (!res.ok) return res;
  return { ok: true, email: res.email };
}

const FETCH_BROWSER_HEADERS: Record<string, string> = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept:
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'ru-RU,ru;q=0.9,uk-UA;q=0.8,uk;q=0.7,en;q=0.6',
};

function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(normalized.slice(7));
  }
  const version = net.isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (normalized === '::1' || normalized === '::') return true;
    if (
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('fe8') ||
      normalized.startsWith('fe9') ||
      normalized.startsWith('fea') ||
      normalized.startsWith('feb') ||
      normalized.startsWith('ff')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error('Некорректная ссылка.');
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Разрешены только http/https ссылки.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Учётные данные в URL запрещены.');
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('Нестандартные порты запрещены.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new Error('Локальные адреса запрещены.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Частные IP-адреса запрещены.');
    }
    return parsed;
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Домен не найден.');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Целевой адрес относится к внутренней сети.');
    }
  }
  return parsed;
}

function sanitizeChallengeCookie(rawCookie: unknown): string {
  const str = String(rawCookie || '').trim();
  if (!str || str.length > 200) return '';
  return /^[a-zA-Z0-9_.-]+=[a-zA-Z0-9_.-]+$/.test(str) ? str : '';
}

async function readResponseBufferWithLimit(
  response: globalThis.Response,
  maxBytes: number
): Promise<Buffer> {
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error('Превышен максимальный размер ответа.');
  }
  if (!response.body) {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new Error('Превышен максимальный размер ответа.');
    }
    return Buffer.from(ab);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('Превышен максимальный размер ответа.');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

async function safePublicFetch(
  targetUrl: string,
  extraHeaders: Record<string, string>,
  maxBytes: number
): Promise<{
  status: number;
  finalUrl: string;
  contentType: string;
  buffer: Buffer;
}> {
  let currentUrl = (await validatePublicHttpUrl(targetUrl)).toString();
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        ...FETCH_BROWSER_HEADERS,
        ...extraHeaders,
      },
      signal: AbortSignal.timeout(12000),
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) {
        return {
          status: res.status,
          finalUrl: currentUrl,
          contentType: res.headers.get('content-type') || '',
          buffer: Buffer.alloc(0),
        };
      }
      const nextUrl = new URL(loc, currentUrl).toString();
      currentUrl = (await validatePublicHttpUrl(nextUrl)).toString();
      continue;
    }

    const buffer = await readResponseBufferWithLimit(res, maxBytes);
    return {
      status: res.status,
      finalUrl: currentUrl,
      contentType: res.headers.get('content-type') || '',
      buffer,
    };
  }
  throw new Error('Слишком много перенаправлений.');
}

function detectSimpleCookieChallenge(html: string): string | null {
  if (!html || html.length > 8000) return null;
  if (!/document\.cookie/i.test(html)) return null;

  // Pattern 1: const defaultHash = "..."; document.cookie = "challenge_passed=" + defaultHash + ...
  const hashVarMatch = html.match(
    /(?:const|let|var)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*["']([a-zA-Z0-9_.-]{8,128})["']/i
  );
  const cookieConcatMatch = html.match(
    /document\.cookie\s*=\s*["']([a-zA-Z0-9_.-]+)=["']\s*\+\s*([a-zA-Z_$][a-zA-Z0-9_$]*)/i
  );
  if (
    hashVarMatch &&
    cookieConcatMatch &&
    hashVarMatch[1] === cookieConcatMatch[2]
  ) {
    return sanitizeChallengeCookie(`${cookieConcatMatch[1]}=${hashVarMatch[2]}`);
  }

  // Pattern 2: document.cookie = "name=value; ..."
  const directCookieMatch = html.match(
    /document\.cookie\s*=\s*["']([a-zA-Z0-9_.-]+=[a-zA-Z0-9_.-]+)(?:;|["'])/i
  );
  if (directCookieMatch) {
    return sanitizeChallengeCookie(directCookieMatch[1]);
  }

  return null;
}

function resolveCandidateImageUrl(raw: string, baseUrl: string): string | null {
  const trimmed = raw.trim().replace(/&amp;/gi, '&');
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    const lowerPath = resolved.pathname.toLowerCase();
    const lowerSearch = resolved.search.toLowerCase();
    if (
      lowerPath.endsWith('.svg') ||
      lowerPath.endsWith('.ico') ||
      lowerPath.endsWith('.gif') ||
      /logo|favicon|sprite|banner|placeholder|avatar|icon|payment|visa|mastercard|badge|watermark|delivery|loader|spinner/i.test(
        lowerPath
      )
    ) {
      return null;
    }

    // Reject obvious thumbnail directories or filename suffixes
    if (
      /\/(?:thumb|thumbs|thumbnail|thumbnails|mini|small|preview|previews)\//i.test(
        lowerPath
      ) ||
      /(?:[_-](?:thumb|thumbnail|small|mini|xs|preview)|[_-]s)\.(?:jpe?g|png|webp|avif)$/i.test(
        lowerPath
      )
    ) {
      return null;
    }

    // Skip small resized images in path like /50x46/, /200x200/, -150x150.jpg, _w200_h200_
    const dimMatches = [
      ...lowerPath.matchAll(/(?:\/|[_-])(\d{2,4})x(\d{2,4})(?:\/|[_.-]|$)/g),
    ];
    for (const dm of dimMatches) {
      const w = Number(dm[1]);
      const h = Number(dm[2]);
      if (Number.isFinite(w) && Number.isFinite(h) && (w < 300 || h < 300)) {
        return null;
      }
    }
    const whMatch = lowerPath.match(/_w(\d{2,4})_h(\d{2,4})/i);
    if (whMatch) {
      const w = Number(whMatch[1]);
      const h = Number(whMatch[2]);
      if (Number.isFinite(w) && Number.isFinite(h) && (w < 300 || h < 300)) {
        return null;
      }
    }

    // Skip small thumbnails specified via query parameters (?w=150, ?width=200, ?size=small)
    for (const key of ['w', 'width', 'h', 'height', 'maxwidth', 'maxheight']) {
      const val = resolved.searchParams.get(key);
      if (val && /^\d{1,4}$/.test(val.trim())) {
        const px = Number(val.trim());
        if (px > 0 && px < 300) return null;
      }
    }
    const sizeParam = (resolved.searchParams.get('size') || '').toLowerCase();
    if (
      sizeParam &&
      /^(?:xs|s|sm|small|thumb|thumbnail|mini|tiny|icon|micro)$/.test(sizeParam)
    ) {
      return null;
    }
    if (/[?&](?:thumb|thumbnail|mini)=1/i.test(lowerSearch)) {
      return null;
    }

    return resolved.toString();
  } catch {
    return null;
  }
}

function extractBestSrcsetUrl(srcset: string, baseUrl: string): string | null {
  if (!srcset || !srcset.trim()) return null;
  const entries: Array<{ url: string; score: number }> = [];

  for (const part of srcset.split(',')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const rawUrl = tokens[0];
    const descriptor = (tokens[1] || '').toLowerCase();

    let score = 400;
    const wMatch = descriptor.match(/^(\d+)w$/);
    const xMatch = descriptor.match(/^(\d+(?:\.\d+)?)x$/);
    if (wMatch) {
      const w = Number(wMatch[1]);
      if (w < 300) continue; // discard small srcset variants
      score = w;
    } else if (xMatch) {
      score = Math.round(Number(xMatch[1]) * 600);
    }

    const resolved = resolveCandidateImageUrl(rawUrl, baseUrl);
    if (resolved) {
      entries.push({ url: resolved, score });
    }
  }

  if (entries.length === 0) return null;
  entries.sort((a, b) => b.score - a.score);
  return entries[0].url;
}

function extractProductTextAndImages(
  html: string,
  pageUrl: string
): { text: string; imageUrls: string[] } {
  const imageSet = new Set<string>();
  const addImg = (candidate: string | undefined | null) => {
    if (!candidate) return;
    const resolved = resolveCandidateImageUrl(candidate, pageUrl);
    if (resolved && imageSet.size < 10) {
      imageSet.add(resolved);
    }
  };

  const structuredSnippets: string[] = [];

  // 1. Parse JSON-LD Product blocks (extract structured text + collect full-res images)
  const jsonLdImages: string[] = [];
  for (const m of html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  )) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const items = Array.isArray(parsed)
        ? parsed
        : parsed?.['@graph'] && Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const t = String(item['@type'] || '');
        if (!/Product/i.test(t)) continue;
        if (item.name) structuredSnippets.push(`Название: ${String(item.name)}`);
        if (item.sku) structuredSnippets.push(`Артикул: ${String(item.sku)}`);
        if (item.description) {
          structuredSnippets.push(`Описание: ${String(item.description)}`);
        }
        const offers = Array.isArray(item.offers) ? item.offers[0] : item.offers;
        if (offers && typeof offers === 'object' && offers.price) {
          structuredSnippets.push(
            `Цена: ${String(offers.price)} ${String(offers.priceCurrency || 'UAH')}`
          );
        }
        const ldImgs = Array.isArray(item.image)
          ? item.image
          : typeof item.image === 'string'
            ? [item.image]
            : [];
        for (const img of ldImgs) {
          if (typeof img === 'string') jsonLdImages.push(img);
          else if (img && typeof img === 'object' && typeof img.url === 'string') {
            jsonLdImages.push(img.url);
          }
        }
      }
    } catch {
      // ignore malformed JSON-LD
    }
  }

  // 2. Highest priority: explicit full-size zoom / original image attributes & gallery zoom links
  for (const m of html.matchAll(
    /(?:data-zoom-image|data-large-image|data-large|data-original|data-full-image|data-full|data-big|data-highres|data-src-big)=["']([^"']+)["']/gi
  )) {
    addImg(m[1]);
  }
  for (const m of html.matchAll(
    /class=["'][^"']*gallery__link[^"']*["'][^>]*href=["']([^"']+)["']/gi
  )) {
    addImg(m[1]);
  }
  for (const m of html.matchAll(
    /href=["']([^"']+)["'][^>]*class=["'][^"']*gallery__link[^"']*["']/gi
  )) {
    addImg(m[1]);
  }

  // 3. Best high-resolution candidate from data-srcset / srcset attributes
  for (const m of html.matchAll(
    /(?:data-srcset|srcset)=["']([^"']+)["']/gi
  )) {
    const bestFromSrcset = extractBestSrcsetUrl(m[1], pageUrl);
    if (bestFromSrcset) addImg(bestFromSrcset);
  }

  // 4. JSON-LD Product images
  for (const ldImg of jsonLdImages) {
    addImg(ldImg);
  }

  // 5. Gallery data-src / src and full-size Prom.ua images
  for (const m of html.matchAll(
    /gallery__photo-img[\s\S]{0,260}?(?:data-zoom-image|data-src|src)=["']([^"']+)["']/gi
  )) {
    addImg(m[1]);
  }
  for (const m of html.matchAll(
    /https?:\/\/images\.prom\.ua\/[^"'\s<>]+?\.(?:jpg|jpeg|png|webp)/gi
  )) {
    addImg(m[0]);
  }

  // 6. OpenGraph / Twitter product image
  const ogImg =
    html.match(
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
    )?.[1] ||
    html.match(
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i
    )?.[1];
  addImg(ogImg);

  // 7. Fallback: lazy data-src / src product images (small thumbnails already rejected)
  if (imageSet.size < 5) {
    for (const m of html.matchAll(
      /(?:data-src|src)=["']([^"']+?\.(?:jpg|jpeg|png|webp|avif)(?:\?[^"']*)?)["']/gi
    )) {
      addImg(m[1]);
      if (imageSet.size >= 8) break;
    }
  }

  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.trim();
  const metaDesc =
    html.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i
    )?.[1] ||
    html.match(
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i
    )?.[1];

  // Focus on <main> or product container when huge header/nav exists
  const mainMatch = html.match(/<main[\s\S]*?<\/main>/i);
  const bodyText = stripHtmlNoise(mainMatch ? mainMatch[0] : html);

  const combinedParts = [
    title ? `Заголовок: ${title}` : '',
    metaDesc ? `Мета-описание: ${metaDesc}` : '',
    ...structuredSnippets,
    bodyText,
  ].filter(Boolean);

  return {
    text: combinedParts.join('\n\n').slice(0, 26000).trim(),
    imageUrls: Array.from(imageSet).slice(0, 5),
  };
}

const SERVER_RU_TO_UA_TERMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/цирконий\s*\(\s*фианит\s*\)/gi, 'цирконій (фіаніт)'],
  [/кубический\s+цирконий/gi, 'кубічний цирконій'],
  [/медицинский\s+сплав/gi, 'медичний сплав'],
  [/медицинское\s+золото/gi, 'медичне золото'],
  [/ювелирный\s+сплав/gi, 'ювелірний сплав'],
  [/гипоаллергенный\s+сплав/gi, 'гіпоалергенний сплав'],
  [/бижутерный\s+сплав/gi, 'біжутерний сплав'],
  [/ювелирная\s+сталь/gi, 'ювелірна сталь'],
  [/медицинская\s+сталь/gi, 'медична сталь'],
  [/нержавеющая\s+сталь/gi, 'нержавіюча сталь'],
  [/родиевое\s+покрытие/gi, 'родієве покриття'],
  [/белое\s+золото/gi, 'біле золото'],
  [/красное\s+золото/gi, 'червоне золото'],
  [/розовое\s+золото/gi, 'рожеве золото'],
  [/ж[её]лтое\s+золото/gi, 'жовте золото'],
  [/искусственный\s+жемчуг/gi, 'штучні перли'],
  [/натуральный\s+жемчуг/gi, 'натуральні перли'],
  [/без\s+камней/gi, 'без каменів'],
  [/без\s+вставок/gi, 'без вставок'],
  [/без\s+вставки/gi, 'без вставки'],
  [/английский\s+замок/gi, 'англійська застібка'],
  [/позолота\s+18\s*[кk]/gi, 'позолота 18K'],
  [/покрытие/gi, 'покриття'],
  [/родий/gi, 'родій'],
  [/серебро/gi, 'срібло'],
  [/цирконий/gi, 'цирконій'],
  [/фианиты/gi, 'фіаніти'],
  [/фианит/gi, 'фіаніт'],
  [/кристаллы/gi, 'кристали'],
  [/кристалл/gi, 'кристал'],
  [/жемчуг/gi, 'перли'],
  [/изумруд/gi, 'смарагд'],
  [/рубин/gi, 'рубін'],
  [/сапфир/gi, 'сапфір'],
  [/оникс/gi, 'онікс'],
  [/бирюза/gi, 'бірюза'],
  [/янтарь/gi, 'бурштин'],
  [/эмаль/gi, 'емаль'],
  [/керамика/gi, 'кераміка'],
  [/стекло/gi, 'скло'],
  [/универсальный/gi, 'універсальний'],
  [/регулируемый/gi, 'регульований'],
  [/белые/gi, 'білі'],
  [/белый/gi, 'білий'],
  [/ч[её]рный/gi, 'чорний'],
  [/красный/gi, 'червоний'],
  [/синий/gi, 'синій'],
  [/зел[её]ный/gi, 'зелений'],
  [/розовый/gi, 'рожевий'],
  [/безразмерный/gi, 'безрозмірний'],
];

const SERVER_IMMUTABLE_TOKENS =
  /\b[A-Za-z]{2,4}-[A-Za-z0-9]{2,6}(?:-[A-Za-z0-9._]{1,12}){1,3}\b|\d+(?:[.,]\d+)?\s*(?:грн\.?|uah|₴|\$|€)|\d+(?:[.,]\d+)?(?:\s*[-–—×xх]\s*\d+(?:[.,]\d+)?)?\s*(?:мм|см|г|mm|cm|g)(?![А-Яа-яЁёІіЇїЄєҐґA-Za-z])/gi;

function translateJewelryTermToUa(raw: string): string {
  let out = raw.trim();
  if (!out) return '';

  // Protect SKU codes, prices, and numeric dimensions from regex translation
  const protectedTokens: string[] = [];
  out = out.replace(SERVER_IMMUTABLE_TOKENS, (token) => {
    const idx = protectedTokens.push(token) - 1;
    return `\uE000${idx}\uE001`;
  });

  for (const [pattern, replacement] of SERVER_RU_TO_UA_TERMS) {
    out = out.replace(pattern, (match) => {
      const first = match[0];
      if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
        return replacement[0].toUpperCase() + replacement.slice(1);
      }
      return replacement;
    });
  }

  if (protectedTokens.length > 0) {
    out = out.replace(/\uE000(\d+)\uE001/g, (_m, idxStr) => {
      const idx = Number(idxStr);
      return protectedTokens[idx] ?? '';
    });
  }

  return out;
}

function sanitizeServerVariantSize(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';
  // Pure numeric size ("16,5" -> "16.5", "17.0" -> "17")
  const pureNum = trimmed.match(/^(\d+)[,.](\d+)$/);
  if (pureNum) {
    const frac = pureNum[2].replace(/0+$/, '');
    return frac ? `${pureNum[1]}.${frac}` : pureNum[1];
  }
  // Number + cm/mm unit ("50см" -> "50 см", "18,5 cm" -> "18.5 см")
  const numUnit = trimmed.match(/^(\d+(?:[.,]\d+)?)\s*(см|мм|cm|mm)$/i);
  if (numUnit) {
    const val = numUnit[1].replace(',', '.');
    const u = numUnit[2].toLowerCase();
    return `${val} ${u === 'cm' ? 'см' : u === 'mm' ? 'мм' : u}`;
  }
  return trimmed;
}

const SERVER_CATEGORY_SKU_LETTER: Record<string, string> = {
  ring: 'K',
  rings: 'K',
  earrings: 'S',
  earring: 'S',
  cuff: 'S',
  chain: 'C',
  chains: 'C',
  bracelet: 'B',
  bracelets: 'B',
  anklet: 'B',
  pendant: 'P',
  pendants: 'P',
  cross: 'P',
  set: 'P',
  brooch: 'R',
};

const SERVER_SIZED_CATEGORY_LETTERS = new Set(['K', 'C', 'B']);

function buildServerCompactSku(params: {
  category: string;
  coating: string;
  supplierSku: string;
  firstSize?: string;
}): string {
  const catLetter =
    SERVER_CATEGORY_SKU_LETTER[(params.category || '').toLowerCase()] || 'S';
  const coat = (params.coating || '').toLowerCase();
  const coatLetter = /биколор|біколор|комбин|комбін|bicolor|mix/i.test(coat)
    ? 'M'
    : /родий|родій|бел|біл|серебр|сріб|сталь|rhod|silver|steel/i.test(coat)
      ? 'W'
      : 'G';

  const digitRuns = params.supplierSku.match(/\d{3,8}/g);
  let modelToken = '';
  if (digitRuns && digitRuns.length > 0) {
    const preferred =
      digitRuns.find((d) => d.length >= 4 && d.length <= 6) ?? digitRuns[0];
    modelToken = preferred.length > 6 ? preferred.slice(-6) : preferred;
  } else {
    const cleanAlpha = params.supplierSku
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
    modelToken =
      cleanAlpha.length >= 3
        ? cleanAlpha
        : String(1000 + (Math.floor(Math.random() * 9000) % 9000));
  }

  let sizeToken = '';
  if (SERVER_SIZED_CATEGORY_LETTERS.has(catLetter) && params.firstSize) {
    const s = params.firstSize.trim().toLowerCase();
    if (s && !/универс|універс|регулир|регульов|безразм|безрозмір|one\s*size/i.test(s)) {
      const m = s.match(/(\d+(?:[.,]\d+)?)/);
      if (m) {
        const parts = m[1].replace(',', '.').split('.');
        const intPart = parts[0];
        const fracPart = (parts[1] || '').replace(/0+$/, '');
        sizeToken = fracPart ? `${intPart}${fracPart}` : intPart;
      }
    }
  }

  return sizeToken
    ? `${catLetter}${coatLetter}-${modelToken}-${sizeToken}`
    : `${catLetter}${coatLetter}-${modelToken}`;
}

function buildServerFallbackProductParse(params: {
  supplierName: string;
  supplierUrl: string;
  rawText: string;
  cleanedText: string;
  images: IncomingImage[];
  warning: string;
}) {
  const { supplierUrl, cleanedText, images, warning } = params;
  const combined = `${supplierUrl}\n${cleanedText}`;
  const head = `${supplierUrl}\n${cleanedText.slice(0, 1400)}`;

  // 1. Category detection
  let category: (typeof ALLOWED_CATEGORIES)[number] = 'earrings';
  if (/цепоч|ланцюж|chain|lantsiuzh|tsep/i.test(head)) category = 'chain';
  else if (/кольц|каблуч|перстен|ring|kabluch/i.test(head)) category = 'ring';
  else if (/браслет\s+на\s+ногу|анклет|anklet/i.test(head)) category = 'anklet';
  else if (/браслет|bracelet|braslet/i.test(head)) category = 'bracelet';
  else if (/крест|хрест|cross|khrest/i.test(head)) category = 'cross';
  else if (/кулон|подвеск|підвіск|pendant|kulon/i.test(head)) category = 'pendant';
  else if (/брош|brooch/i.test(head)) category = 'brooch';
  else if (/кафф|каф|cuff/i.test(head)) category = 'cuff';
  else if (/комплект|набор|набір|\bset\b/i.test(head)) category = 'set';
  else if (/серьг|сереж|гвоздик|пусет|earring|serezh/i.test(head)) category = 'earrings';

  // 2. Title extraction (strip store/ad boilerplate)
  const rawTitleLine =
    cleanedText.match(/(?:^|\n)\s*Название:\s*(.+)/i)?.[1] ||
    cleanedText.match(/(?:^|\n)\s*Заголовок:\s*(.+)/i)?.[1] ||
    cleanedText
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length >= 6 && l.length <= 160 && !/^Мета-описание:/i.test(l)) ||
    '';

  const cleanTitleBase = rawTitleLine
    .replace(/\bкупить\b[\s\S]*$/i, '')
    .replace(/\bкупити\b[\s\S]*$/i, '')
    .replace(/\s*[|–—]\s*(?:Pozolotka|Prom\.ua|Интернет-магазин|Інтернет-магазин).*$/i, '')
    .replace(/[\u2728\u2B50\u2705\uD83D\uDC4D\u3010\u3011]/g, ' ')
    .replace(/\b(?:xuping|кьюпинг)\b/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  let fallbackName = cleanTitleBase;
  if (!fallbackName && supplierUrl) {
    try {
      const slug = decodeURIComponent(new URL(supplierUrl).pathname)
        .split('/')
        .filter(Boolean)
        .pop() || '';
      fallbackName = slug
        .replace(/\.html?$/i, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\b(?:xuping)\b/gi, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
    } catch {
      // ignore
    }
  }
  const safeNameRu = fallbackName || 'Украшение LoveLook';
  const safeNameUa = translateJewelryTermToUa(safeNameRu);

  // 3. Supplier SKU / model code extraction
  const skuLabelMatch = cleanedText.match(
    /(?:артикул|код\s*товар[ау]?|код|модель|sku)\s*[:#№\-]?\s*([A-Za-zА-Яа-яЁёІіЇї0-9_.-]{3,24})/i
  );
  const urlPromId = supplierUrl.match(/\/p(\d{5,12})-/i)?.[1];
  const urlModelNum = supplierUrl.match(/(?:^|[-_/])(\d{4,7})(?:[-_/.]|$)/)?.[1];
  const titleModelNum = rawTitleLine.match(/(?:^|\s|_)(\d{4,7})(?:\s|[-_.,]|$)/)?.[1];
  const supplierSku = (
    skuLabelMatch?.[1] ||
    titleModelNum ||
    urlModelNum ||
    urlPromId ||
    ''
  ).trim();

  // 4. Coating & metal tone (white gold / rhodium takes precedence over generic "позолота")
  const isBicolor = /биколор|біколор|комбин|комбін|bicolor|bikolor/i.test(head);
  const isWhiteOrRhodium =
    /род[иій]|родіюв|родиров|бел\w*\s*золот|біл\w*\s*золот|бел\w*\s*позолот|біл\w*\s*позолот|rhod|rod[iyj]|white[-_\s]*gold|b[ei]l[oeay]*[-_\s]*zolot|bel[-_\s]*zolot/i.test(
      head
    );
  const isRoseGold =
    /ро\s*585|р\.?\s*о\.?\s*585|\b585\b|розов\w*\s*золот|рожев\w*\s*золот|rose[-_\s]*gold|po[-_\s]*585/i.test(
      head
    );
  const isSteel = /сталь|steel/i.test(head) && !/позолот|золот/i.test(head);

  let coating = 'Позолота 18К';
  let coatingUa = 'Позолота 18K';
  let metalTone: MetalTone = 'yellow_gold';
  if (isBicolor) {
    coating = 'Биколор';
    coatingUa = 'Біколор';
    metalTone = 'mixed';
  } else if (isWhiteOrRhodium) {
    coating = 'Родий';
    coatingUa = 'Родій';
    metalTone = 'silver';
  } else if (isRoseGold) {
    coating = 'Позолота РО 585';
    coatingUa = 'Позолота РО 585';
    metalTone = 'rose_gold';
  } else if (isSteel) {
    coating = 'Сталь';
    coatingUa = 'Сталь';
    metalTone = 'silver';
  }

  // 5. Material & stones
  const material = /сталь|steel/i.test(head) ? 'Ювелирная сталь' : 'Медицинский сплав';
  const materialUa = translateJewelryTermToUa(material);

  let insertStone = 'Без камней';
  let hasStones = false;
  if (/фианит|фіаніт|циркон|zircon|кристал|страз/i.test(combined)) {
    insertStone = 'Цирконий (фианит)';
    hasStones = true;
  } else if (/жемчуг|перл|pearl/i.test(combined)) {
    insertStone = 'Жемчуг';
    hasStones = true;
  } else if (/эмал|емал|enamel/i.test(combined)) {
    insertStone = 'Эмаль';
    hasStones = true;
  }
  const insertStoneUa = translateJewelryTermToUa(insertStone);

  // 6. Purchase price extraction
  let purchasePrice = 0;
  const priceMatch =
    cleanedText.match(/(?:цена|ціна|ціною)\s*[:\-–—]?\s*(\d+(?:[.,]\d{1,2})?)\s*(?:грн|uah|₴)/i) ||
    cleanedText.match(/\b(\d{2,5}(?:[.,]\d{1,2})?)\s*(?:грн\.?|uah|₴)\b/i);
  if (priceMatch) {
    const n = Number(priceMatch[1].replace(',', '.'));
    if (Number.isFinite(n) && n > 0 && n < 100000) {
      purchasePrice = Math.round(n * 100) / 100;
    }
  }

  // 7. Physical dimensions & weight
  const parseDimMm = (re: RegExp): number | null => {
    const m = combined.match(re);
    if (!m) return null;
    const val = Number(m[1].replace(',', '.'));
    if (!Number.isFinite(val) || val <= 0) return null;
    const unit = (m[2] || 'мм').toLowerCase();
    return unit === 'см' || unit === 'cm' ? Math.round(val * 10 * 10) / 10 : val;
  };
  const widthMm = parseDimMm(/ширин[аы]?\s*[:\-–]?\s*(\d+(?:[.,]\d+)?)\s*(мм|см|mm|cm)/i);
  const heightMm = parseDimMm(/(?:высот[аы]?|висот[аи]?|діаметр|диаметр)\s*[:\-–]?\s*(\d+(?:[.,]\d+)?)\s*(мм|см|mm|cm)/i);
  const weightMatch = combined.match(/(?:вес|вага)\s*[:\-–]?\s*(\d+(?:[.,]\d+)?)\s*(?:г|гр|g)\b/i);
  const weightG = weightMatch ? Number(weightMatch[1].replace(',', '.')) || null : null;

  // 8. Variants / sizes
  const foundSizes: string[] = [];
  if (category === 'chain') {
    for (const m of combined.matchAll(/\b(35|38|40|42|45|50|55|60|65|70|75|80)\s*(?:см|cm)\b/gi)) {
      foundSizes.push(`${m[1]} см`);
    }
  } else if (category === 'bracelet' || category === 'anklet') {
    for (const m of combined.matchAll(/\b(15|16|17|17\.5|18|18\.5|19|19\.5|20|21|22|23|24|25)\s*(?:см|cm)\b/gi)) {
      foundSizes.push(`${m[1]} см`);
    }
  } else if (category === 'ring') {
    for (const m of combined.matchAll(/(?:размер|розмір|р\.)\s*[:\-–]?\s*(1[4-9](?:[.,]5)?|2[0-3](?:[.,]5)?)\b/gi)) {
      foundSizes.push(sanitizeServerVariantSize(m[1]));
    }
  }
  const variants =
    foundSizes.length > 0 ? Array.from(new Set(foundSizes)) : ['Универсальный'];

  const anchorMap: Record<string, { x: number; y: number }> = {
    chain: { x: 0.5, y: 0.14 },
    earrings: { x: 0.5, y: 0.14 },
    pendant: { x: 0.5, y: 0.1 },
    cross: { x: 0.5, y: 0.1 },
    ring: { x: 0.5, y: 0.5 },
    bracelet: { x: 0.5, y: 0.5 },
    anklet: { x: 0.5, y: 0.5 },
    brooch: { x: 0.5, y: 0.5 },
    cuff: { x: 0.5, y: 0.32 },
    set: { x: 0.5, y: 0.5 },
  };
  const anchor = anchorMap[category] ?? { x: 0.5, y: 0.15 };

  const photoRoles: Array<{ index: number; role: PhotoRole }> = images.map(
    (_img, idx) => ({
      index: idx,
      role: idx === 0 ? 'front_isolated' : 'detail',
    })
  );

  const suggestedOurSku = buildServerCompactSku({
    category,
    coating,
    supplierSku,
    firstSize: variants[0],
  });

  return {
    supplier_sku: supplierSku,
    our_sku: suggestedOurSku,
    category,
    name_ru: safeNameRu,
    name_ua: safeNameUa,
    description_ru: '',
    description_ua: '',
    coating,
    coating_ua: coatingUa,
    material,
    material_ua: materialUa,
    insert_stone: insertStone,
    insert_stone_ua: insertStoneUa,
    purchase_price: purchasePrice,
    width_mm: widthMm,
    height_mm: heightMm,
    weight_g: weightG,
    variants,
    photo_roles: photoRoles,
    has_front_and_back: false,
    front_photo_index: 0,
    back_photo_index: null,
    best_catalog_photo_index: 0,
    best_sprite_photo_index: 0,
    anchor_x: anchor.x,
    anchor_y: anchor.y,
    bracelet_shape: category === 'bracelet' ? ('arc_curved' as BraceletShape) : null,
    base_angle_deg: 0,
    ar_suitability: 'ideal' as ArSuitability,
    metal_tone: metalTone,
    has_stones: hasStones,
    model_used: 'local-html-fallback',
    fallback_mode: true,
    warning,
  };
}

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '25mb' }));
  const lookupLimits=new Map<string,{until:number,count:number}>();
  app.post('/api/shop/guest-lookup',async(req:Request,res:Response)=>{
    res.set('Cache-Control','private, no-store');
    const now=Date.now();
    const ip=req.ip || 'unknown';
    for(const [key,val] of lookupLimits) if(val.until<=now) lookupLimits.delete(key);
    const limit=lookupLimits.get(ip) ?? {until:now+60000,count:0};
    if(++limit.count>60 || lookupLimits.size>=10000) return res.sendStatus(429);
    lookupLimits.set(ip,limit);
    const {number,phone,code}=req.body??{};
    const valid=(pattern:RegExp,x:unknown)=>typeof x==='string' && pattern.test(x);
    if(!valid(/^[A-Z0-9]{6}$/,code) ||
      !((valid(/^[0-9]{1,10}$/,number)&&phone==null)||(valid(/^[0-9]{10}$/,phone)&&number==null)))
      return res.sendStatus(400);
    try {
      const db=getSupabaseAdminClient();
      if(!db) return res.sendStatus(503);
      const {data,error}=await db.rpc('ll_guest_lookup_v1',{p_number:number??null,p_phone:phone??null,p_code:code});
      if(error) return res.sendStatus(503);
      return res.json({order:data??null});
    }catch{return res.sendStatus(503);}
  });
  // Historical receipts only. Never call the checkout or inventory APIs here.
  app.post(['/api/shop/checkout','/api/shop/guest-checkout'], async (req: Request,res: Response) => {
    res.set('Cache-Control','private, no-store');
    try {
      const guest=req.path==='/api/shop/guest-checkout';
      const user=guest?null:await verifyFirebaseIdTokenFromRequest(req);
      if (!guest && !user) return res.sendStatus(401);
      const {requestId,items,customer_name,customer_phone,delivery_type,delivery_address,
        payment_method,preferred_messenger,messenger_contact,guest_access_code}=req.body ?? {};
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId) ||
          !Array.isArray(items) || !items.length || items.length>100 ||
          items.some(i=>!Number.isInteger(i?.qty)||i.qty<1||i.qty>999||!Number.isFinite(i.unit_price)) ||
          !['pickup','ukrposhta','nova_poshta'].includes(delivery_type) ||
          !['FULL_PREPAY','COD_PREPAY','PICKUP_PAY'].includes(payment_method) ||
          !['TELEGRAM','VIBER'].includes(preferred_messenger) ||
          typeof guest_access_code!=='string'||!/^[A-Z0-9]{6}$/.test(guest_access_code) ||
          ![customer_name,customer_phone].every(v=>typeof v==='string'&&v.trim()&&v.length<256))
        return res.sendStatus(400);
      const clean=(v:unknown)=>String(v??'').replace(/[\[\]|]/g,' ').trim().slice(0,1000);
      const contact=clean(messenger_contact);
      const address=clean(delivery_address);
      const encoded=[address,'[PAY:'+payment_method+']','[PSTAT:UNPAID]','[MSG:'+preferred_messenger+']',
        contact?'[MCON:'+contact+']':'','[TOK:'+guest_access_code+']'].filter(Boolean).join(' | ');
      const db=getSupabaseAdminClient();
      if(!db) return res.sendStatus(503);
      const {data,error}=await db.rpc(guest?'ll_guest_checkout_v1':'ll_checkout_v1',{...(user?{p_uid:user.uid}:{}),p_request:requestId,p_items:items,
        p_data:{fullName:customer_name,phone:customer_phone,customerEmail:user?.email,deliveryType:delivery_type,
          deliveryMethod:delivery_type==='pickup'?'SELF_PICKUP':'CARRIER',branchOrAddress:address,
          carrier:delivery_type==='ukrposhta'?'UKRPOSHTA':'NOVA_POSHTA',paymentMethod:payment_method,
          preferredMessenger:preferred_messenger,messengerContact:contact,guestAccessCode:guest_access_code,encoded}});
      if(error) return res.sendStatus(409);
      return res.json(data);
    } catch {return res.sendStatus(503);}
  });
  app.get('/api/admin/orders', async (req: Request,res: Response) => {
    res.set('Cache-Control','private, no-store');
    try {
      const staff=await verifyStaffCaller(req,true);
      if (staff.ok===false) return res.sendStatus(staff.status);
      const db=getSupabaseAdminClient();
      if (!db) return res.sendStatus(503);
      const {data,error}=await db.rpc('ll_admin_orders_v1');
      if (error || !Array.isArray(data)) return res.sendStatus(503);
      return res.json({orders:data});
    } catch { return res.sendStatus(503); }
  });

  // Authoritative write through the same receipt trigger used by Telegram.
  // Old orders without linked receipts and archived snapshots remain visible/read-only.
  app.patch('/api/admin/orders/:id', async (req: Request,res: Response) => {
    res.set('Cache-Control','private, no-store');
    try {
      const staff=await verifyStaffCaller(req,true);
      if (staff.ok===false) return res.sendStatus(staff.status);
      const id=String(req.params.id);
      const {revision,patch}=req.body ?? {};
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
           !Number.isSafeInteger(revision) || revision<0 || revision>=2147483647) return res.sendStatus(400);
      const db=getSupabaseAdminClient();
      if(!db) return res.sendStatus(503);
      const {data:order,error:orderError}=await db.from('orders').select('id,delivery_type,status').eq('id',id).maybeSingle();
      if(orderError) return res.sendStatus(503);
      if(!order) return res.sendStatus(409);
      const {data:receipt,error:receiptError}=await db.from('ll_order_history').select('id,revision,snapshot').eq('order_id',id).maybeSingle();
      if(receiptError) return res.sendStatus(503);
      if(!receipt || receipt.revision!==revision || !receipt.snapshot || typeof receipt.snapshot!=='object') return res.sendStatus(409);
      const snapshot=receipt.snapshot as Record<string,unknown>;
      const underlyingStatus=snapshot.status==='DELIVERED'?'completed':snapshot.status==='SHIPPED'?'confirmed':String(snapshot.status).toLowerCase();
      if(underlyingStatus!==order.status) return res.sendStatus(409);
      const validation=validateOrderPatch(patch,snapshot.status,order.delivery_type);
      if(validation.ok===false) return res.sendStatus(validation.code);
      const changes=validation.changes;
      if(Object.keys(changes).every(k=>changes[k]===snapshot[k])) return res.json({ok:true,revision});
      const saved=await db.from('ll_order_history').update({
        snapshot:{...snapshot,...changes,updatedAt:Date.now()}, revision:revision+1
      }).eq('id',receipt.id).eq('order_id',id).eq('revision',revision).select('id').maybeSingle();
      if(saved.error) {
        // The database trigger enforces stock/reservation consistency and final order rules.
        return res.sendStatus(['P0001','23514','40001','40P01'].includes(saved.error.code)?409:503);
      }
      if(!saved.data) return res.sendStatus(409);
      return res.json({ok:true,revision:revision+1});
    } catch {return res.sendStatus(503);}
  });

  app.all('/api/shop/history', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const user = await verifyFirebaseIdTokenFromRequest(req);
      if (!user) return res.sendStatus(401);
      const staff = req.headers['x-panel-session'] ? await verifyStaffCaller(req, true) : null;
      const admin = staff?.ok === true && staff.uid === user.uid;
      const db = getSupabaseAdminClient();
      if (!db) return res.sendStatus(503);
      const history = () => db.from('ll_order_history');
      if (req.method === 'GET') {
        const query = history().select('id,snapshot');
        const result = await (admin ? query : query.eq('owner_uid', user.uid));
        if (result.error) return res.sendStatus(503);
        return res.json({orders: result.data});
      }
      if (req.method !== 'PATCH') return res.sendStatus(405);
      const {id, status, paymentStatus, isNonPickup} = req.body ?? {};
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return res.sendStatus(400);
      if (!admin && (status !== 'CANCELLED' || paymentStatus !== undefined || isNonPickup !== undefined))
        return res.sendStatus(403);
      const changes: Record<string,unknown> = {};
      if (status !== undefined) {
        if (!['NEW','CONFIRMED','SHIPPED','DELIVERED','CANCELLED'].includes(status)) return res.sendStatus(400);
        changes.status = status;
      }
      if (paymentStatus !== undefined) {
        if (!['UNPAID','PREPAID_PARTIAL','PAID'].includes(paymentStatus)) return res.sendStatus(400);
        changes.paymentStatus = paymentStatus;
      }
      if (typeof isNonPickup === 'boolean') changes.isNonPickup = isNonPickup;
      if (!Object.keys(changes).length) return res.sendStatus(400);
      const read = history().select('revision,snapshot').eq('id',id);
      if (!admin) read.eq('owner_uid',user.uid);
      const {data: row,error} = await read.maybeSingle();
      if (error) return res.sendStatus(503);
      if (!row) return res.sendStatus(404);
      if (!admin && row.snapshot.status !== 'NEW') return res.sendStatus(409);
      const write = history().update({
        snapshot: {...row.snapshot,...changes,updatedAt:Date.now()}, revision:row.revision+1,
      }).eq('id',id).eq('revision',row.revision);
      if (!admin) write.eq('owner_uid',user.uid);
      const saved = await write.select('id').maybeSingle();
      if (saved.error) return res.sendStatus(503);
      if (!saved.data) return res.sendStatus(409);
      return res.json({ok:true});
    } catch { return res.sendStatus(503); }
  });
  // Supabase state is server-only. Never accept a caller-supplied owner.
  app.all('/api/customer/state', async (req: Request, res: Response) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const user = await verifyFirebaseIdTokenFromRequest(req);
      if (!user) return res.sendStatus(401);
      const db = getSupabaseAdminClient();
      if (!db) return res.sendStatus(503);
      const table = () => db.from('ll_customer_state');
      if (req.method === 'GET') {
        const {data,error} = await table().select('profile,cart,revision').eq('uid',user.uid).maybeSingle();
        if (error) return res.sendStatus(503);
        return res.json({state:data});
      }
      if (req.method !== 'PUT') return res.sendStatus(405);
      const {profile,cart,revision} = req.body ?? {};
      if (!Number.isSafeInteger(revision) || revision < 0 || profile?.userId !== user.uid ||
          !Array.isArray(profile.favoriteIds) || !profile.favoriteIds.every((v:unknown)=>typeof v==='string') ||
          !Array.isArray(cart) || cart.length>500 || JSON.stringify(req.body).length>300000 ||
          cart.some(i=>!i || i.userId!==user.uid || typeof i.id!=='string' || typeof i.productId!=='string' ||
            typeof i.selectedSize!=='string' || !Number.isSafeInteger(i.quantity) || i.quantity<1) ||
          new Set(cart.map(i=>i.id)).size!==cart.length) return res.sendStatus(400);
      const values = {profile:{...profile,email:user.email},cart,revision:revision+1,updated_at:new Date().toISOString()};
      const query = revision===0 ? table().insert({...values,uid:user.uid}) :
        table().update(values).eq('uid',user.uid).eq('revision',revision);
      const {data,error} = await query.select('revision').maybeSingle();
      if (error && error.code!=='23505') return res.sendStatus(503);
      if (!data) return res.sendStatus(409);
      return res.json(data);
    } catch { return res.sendStatus(503); }
  });

  app.get('/api/shop/contacts',async (_req:Request,res:Response)=>{
    res.set('Cache-Control','no-store');
    try{
      const db=getSupabaseAdminClient();
      if(!db)return res.sendStatus(503);
      const {data,error}=await db.from('ll_store_contacts').select('settings').eq('id','main').single();
      if(error)return res.sendStatus(503);
      const contacts=normalizeContacts(data.settings);
      for(const key of channels)if(!contacts[key].enabled)contacts[key].value='';
      return res.json({contacts});
    }catch{return res.sendStatus(503);}
  });
  app.all('/api/admin/contacts',async (req:Request,res:Response)=>{
    res.set('Cache-Control','private, no-store');
    try{
      const staff=await verifyStaffCaller(req,true);
      if(staff.ok===false)return res.sendStatus(staff.status);
      const db=getSupabaseAdminClient();
      if(!db)return res.sendStatus(503);
      const table=db.from('ll_store_contacts');
      if(req.method==='GET'){
        const {data,error}=await table.select('settings,revision').eq('id','main').single();
        return error?res.sendStatus(503):res.json(data);
      }
      if(req.method!=='PUT')return res.sendStatus(405);
      const revision=req.body?.revision;
      if(!Number.isSafeInteger(revision))return res.sendStatus(400);
      let settings;
      try{settings=normalizeContacts(req.body.settings);}catch{return res.sendStatus(400);}
      const {data,error}=await table.update({settings,revision:revision+1}).eq('id','main')
        .eq('revision',revision).select('settings,revision').maybeSingle();
      if(error)return res.sendStatus(503);
      return data?res.json(data):res.sendStatus(409);
    }catch{return res.sendStatus(503);}
  });
  app.all('/api/shop/storefront', async (req: Request,res: Response) => {
    res.set('Cache-Control','no-store');
    try {
      if(req.method==='PUT'){
        const staff=await verifyStaffCaller(req,true);
        if(staff.ok===false) return res.sendStatus(staff.status);
      }
      const db = getSupabaseAdminClient();
      if (!db) return res.sendStatus(503);
      if (req.method==='GET') {
        const {data,error}=await db.from('ll_storefront').select('config').eq('id','main').maybeSingle();
        if (error) return res.sendStatus(503);
        return res.json({config:data?.config ?? null});
      }
      if (req.method!=='PUT') return res.sendStatus(405);
      const {groups,customButtons,hiddenButtonKeys}=req.body ?? {};
      if (![groups,customButtons,hiddenButtonKeys].every(Array.isArray) ||
          JSON.stringify(req.body).length>150000) return res.sendStatus(400);
      const config={groups,customButtons,hiddenButtonKeys,updatedAt:Date.now()};
      const {error}=await db.from('ll_storefront').upsert({id:'main',config,updated_at:new Date().toISOString()});
      if(error) return res.sendStatus(503);
      return res.json({config});
    } catch { return res.sendStatus(503); }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  // Resolve current user's RBAC role via verified Firebase ID token (never exposes anon query to user_roles)
  app.get('/api/auth/role', async (req: Request, res: Response) => {
    try {
      const tokenUser = await verifyFirebaseIdTokenFromRequest(req);
      if (!tokenUser) {
        res.status(401).json({
          ok: false,
          role: 'customer',
          error: 'Invalid or missing Firebase ID token.',
        });
        return;
      }

      const role = await resolveServerUserRole(tokenUser);
      res.json({
        ok: true,
        role,
        email: tokenUser.email,
        serviceKeyConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
      });
    } catch (err) {
      console.error('[GET /api/auth/role]', err);
      res.status(500).json({ ok: false, role: 'customer', error: 'Role lookup failed.' });
    }
  });

  // Verify server-side ADMIN_PANEL_PASSWORD for authorized admin/manager accounts
  app.post('/api/admin/verify-password', async (req: Request, res: Response) => {
    try {
      const tokenUser = await verifyFirebaseIdTokenFromRequest(req);
      if (!tokenUser) {
        res.status(401).json({ ok: false, unauthorized: true });
        return;
      }

      const role = await resolveServerUserRole(tokenUser);
      if (role !== 'admin' && role !== 'manager') {
        res.status(403).json({ ok: false, forbidden: true });
        return;
      }

      const expectedPassword = getServerAdminPanelPassword();
      if (!expectedPassword) {
        res.status(503).json({ ok: false, notConfigured: true });
        return;
      }

      const rateKey = `${tokenUser.uid}:${req.ip || 'unknown'}`;
      const limitCheck = checkPasswordRateLimit(rateKey);
      if (!limitCheck.allowed) {
        res.status(429).json({
          ok: false,
          rateLimited: true,
          retryAfterSec: limitCheck.retryAfterSec,
        });
        return;
      }

      const provided = String(
        ((req.body || {}) as { password?: unknown }).password ?? ''
      ).trim();

      if (!provided || !constantTimeCompareStrings(provided, expectedPassword)) {
        recordFailedPasswordAttempt(rateKey);
        res.status(401).json({ ok: false, invalidPassword: true });
        return;
      }

      clearFailedPasswordAttempts(rateKey);
      const { token, expiresAt } = issuePanelSessionToken(tokenUser.uid, role);
      res.json({
        ok: true,
        sessionToken: token,
        expiresAt,
        role,
      });
    } catch (err) {
      console.error('[POST /api/admin/verify-password]', err);
      res.status(500).json({ ok: false });
    }
  });

  // Verify whether an existing tab sessionToken is still valid for the signed-in staff user
  app.get('/api/admin/verify-session', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.json({ ok: true, valid: false });
        return;
      }
      res.json({ ok: true, valid: true, role: authCheck.role });
    } catch {
      res.json({ ok: true, valid: false });
    }
  });

  // Admin-only staff role management backed by server-side SUPABASE_SERVICE_ROLE_KEY
  app.get('/api/admin/roles', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          roles: [],
          error: adminSb.error,
        });
        return;
      }

      const { data, error } = await adminSb.client
        .from('user_roles')
        .select('id, user_id, email, role, display_name, created_at, updated_at')
        .order('role', { ascending: true })
        .order('created_at', { ascending: false });

      if (error) {
        if (isSupabaseMissingTableError(error)) {
          res.json({ ok: true, roles: [], tableMissing: true });
          return;
        }
        res.status(500).json({
          ok: false,
          roles: [],
          error: formatSupabaseRolesError(
            error,
            'Не удалось загрузить роли из Supabase.'
          ),
        });
        return;
      }

      const roles = (data || []).map((row) => ({
        id: String(row.id ?? ''),
        userId: row.user_id ? String(row.user_id) : null,
        email: normalizeServerEmail(row.email),
        role: parseServerRole(row.role),
        displayName: String(row.display_name ?? '').trim(),
        createdAt: String(row.created_at ?? ''),
        updatedAt: String(row.updated_at ?? ''),
      }));

      res.json({ ok: true, roles, tableMissing: false });
    } catch (err) {
      console.error('[GET /api/admin/roles]', err);
      res.status(500).json({ ok: false, roles: [], error: 'Ошибка сервера при загрузке ролей.' });
    }
  });

  app.post('/api/admin/roles', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          error: adminSb.error,
        });
        return;
      }

      const body = (req.body || {}) as {
        email?: unknown;
        role?: unknown;
        displayName?: unknown;
      };
      const normalizedEmail = normalizeServerEmail(body.email);
      if (
        normalizedEmail.length < 5 ||
        normalizedEmail.length > 254 ||
        !SERVER_VALID_EMAIL_REGEX.test(normalizedEmail)
      ) {
        res.status(400).json({
          ok: false,
          error: 'Укажите корректный email (например, manager@gmail.com).',
        });
        return;
      }

      const safeRole: 'manager' | 'admin' =
        String(body.role || '').trim().toLowerCase() === 'admin' ? 'admin' : 'manager';
      const safeDisplayName = String(body.displayName || '').trim().slice(0, 80);

      if (normalizedEmail === OWNER_ADMIN_EMAIL && safeRole !== 'admin') {
        res.status(400).json({
          ok: false,
          error: 'Нельзя понизить роль основного владельца магазина.',
        });
        return;
      }

      const { error } = await adminSb.client.from('user_roles').upsert(
        {
          email: normalizedEmail,
          role: safeRole,
          display_name: safeDisplayName || null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'email' }
      );

      if (error) {
        res.status(500).json({
          ok: false,
          error: isSupabaseMissingTableError(error)
            ? 'Таблица user_roles ещё не создана. Выполните SQL-миграцию в Supabase.'
            : formatSupabaseRolesError(error, 'Не удалось сохранить роль.'),
        });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('[POST /api/admin/roles]', err);
      res.status(500).json({ ok: false, error: 'Ошибка сервера при сохранении роли.' });
    }
  });

  app.delete('/api/admin/roles', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          error: adminSb.error,
        });
        return;
      }

      const body = (req.body || {}) as { email?: unknown };
      const normalizedEmail = normalizeServerEmail(body.email || req.query.email);
      if (!normalizedEmail) {
        res.status(400).json({ ok: false, error: 'Не указан email.' });
        return;
      }
      if (normalizedEmail === OWNER_ADMIN_EMAIL) {
        res.status(400).json({
          ok: false,
          error: 'Нельзя удалить доступ основного владельца.',
        });
        return;
      }
      if (authCheck.email && normalizedEmail === authCheck.email) {
        res.status(400).json({
          ok: false,
          error: 'Нельзя удалить собственный аккаунт администратора.',
        });
        return;
      }

      const { error } = await adminSb.client
        .from('user_roles')
        .delete()
        .eq('email', normalizedEmail);

      if (error) {
        res.status(500).json({
          ok: false,
          error: formatSupabaseRolesError(error, 'Не удалось удалить роль.'),
        });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('[DELETE /api/admin/roles]', err);
      res.status(500).json({ ok: false, error: 'Ошибка сервера при удалении роли.' });
    }
  });

  // Admin-only self-pickup locations CRUD backed by server-side SUPABASE_SERVICE_ROLE_KEY
  const PICKUP_UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const PICKUP_POINT_COLUMNS =
    'id, name_ua, name_ru, city_ua, city_ru, address_ua, address_ru, schedule_ua, schedule_ru, phone, is_active, sort_order, created_at';

  const sanitizePickupText = (value: unknown, maxLen: number): string =>
    String(value ?? '').trim().slice(0, maxLen);

  app.get('/api/admin/pickup-points', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          points: [],
          error: adminSb.error,
        });
        return;
      }

      const { data, error } = await adminSb.client
        .from('pickup_points')
        .select(PICKUP_POINT_COLUMNS)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });

      if (error) {
        if (isSupabaseMissingTableError(error)) {
          res.json({ ok: true, points: [], tableMissing: true });
          return;
        }
        res.status(500).json({
          ok: false,
          points: [],
          error: formatSupabaseRolesError(
            error,
            'Не удалось загрузить точки самовывоза из Supabase.'
          ),
        });
        return;
      }

      res.json({ ok: true, points: data ?? [], tableMissing: false });
    } catch (err) {
      console.error('[GET /api/admin/pickup-points]', err);
      res.status(500).json({
        ok: false,
        points: [],
        error: 'Ошибка сервера при загрузке точек самовывоза.',
      });
    }
  });

  app.post('/api/admin/pickup-points', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          error: adminSb.error,
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const nameUa = sanitizePickupText(body.name_ua, 140);
      const nameRu = sanitizePickupText(body.name_ru, 140) || nameUa;
      const cityUa = sanitizePickupText(body.city_ua, 100);
      const cityRu = sanitizePickupText(body.city_ru, 100) || cityUa;
      const addressUa = sanitizePickupText(body.address_ua, 240);
      const addressRu = sanitizePickupText(body.address_ru, 240) || addressUa;
      const scheduleUa = sanitizePickupText(body.schedule_ua, 180) || null;
      const scheduleRu = sanitizePickupText(body.schedule_ru, 180) || null;
      const phone = sanitizePickupText(body.phone, 120) || null;
      const isActive = body.is_active !== false;
      const parsedSort = Number(body.sort_order ?? 0);
      const sortOrder = Number.isFinite(parsedSort)
        ? Math.max(-9999, Math.min(9999, Math.round(parsedSort)))
        : 0;

      if ((!nameUa && !nameRu) || (!cityUa && !cityRu) || (!addressUa && !addressRu)) {
        res.status(400).json({
          ok: false,
          error: 'Заполните название, город и улицу/адрес точки самовывоза.',
        });
        return;
      }

      const { data, error } = await adminSb.client
        .from('pickup_points')
        .insert({
          name_ua: nameUa || nameRu,
          name_ru: nameRu || nameUa,
          city_ua: cityUa || cityRu,
          city_ru: cityRu || cityUa,
          address_ua: addressUa || addressRu,
          address_ru: addressRu || addressUa,
          schedule_ua: scheduleUa,
          schedule_ru: scheduleRu,
          phone,
          is_active: isActive,
          sort_order: sortOrder,
        })
        .select(PICKUP_POINT_COLUMNS)
        .single();

      if (error) {
        const missing = isSupabaseMissingTableError(error);
        res.status(missing ? 400 : 500).json({
          ok: false,
          tableMissing: missing,
          error: missing
            ? 'Таблица pickup_points ещё не создана. Выполните SQL-миграцию в Supabase.'
            : formatSupabaseRolesError(error, 'Не удалось добавить точку самовывоза.'),
        });
        return;
      }

      res.json({ ok: true, point: data });
    } catch (err) {
      console.error('[POST /api/admin/pickup-points]', err);
      res.status(500).json({
        ok: false,
        error: 'Ошибка сервера при создании точки самовывоза.',
      });
    }
  });

  app.patch('/api/admin/pickup-points/:id', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }

      const pointId = String(req.params.id || '').trim();
      if (!PICKUP_UUID_REGEX.test(pointId)) {
        res.status(400).json({ ok: false, error: 'Некорректный ID точки самовывоза.' });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          error: adminSb.error,
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const patch: Record<string, unknown> = {};

      if (body.name_ua !== undefined) {
        const val = sanitizePickupText(body.name_ua, 140);
        if (!val) {
          res.status(400).json({ ok: false, error: 'Название (UA) не может быть пустым.' });
          return;
        }
        patch.name_ua = val;
      }
      if (body.name_ru !== undefined) {
        const val = sanitizePickupText(body.name_ru, 140);
        if (!val) {
          res.status(400).json({ ok: false, error: 'Название (RU) не может быть пустым.' });
          return;
        }
        patch.name_ru = val;
      }
      if (body.city_ua !== undefined) {
        const val = sanitizePickupText(body.city_ua, 100);
        if (!val) {
          res.status(400).json({ ok: false, error: 'Город (UA) не может быть пустым.' });
          return;
        }
        patch.city_ua = val;
      }
      if (body.city_ru !== undefined) {
        const val = sanitizePickupText(body.city_ru, 100);
        if (!val) {
          res.status(400).json({ ok: false, error: 'Город (RU) не может быть пустым.' });
          return;
        }
        patch.city_ru = val;
      }
      if (body.address_ua !== undefined) {
        const val = sanitizePickupText(body.address_ua, 240);
        if (!val) {
          res.status(400).json({ ok: false, error: 'Адрес (UA) не может быть пустым.' });
          return;
        }
        patch.address_ua = val;
      }
      if (body.address_ru !== undefined) {
        const val = sanitizePickupText(body.address_ru, 240);
        if (!val) {
          res.status(400).json({ ok: false, error: 'Адрес (RU) не может быть пустым.' });
          return;
        }
        patch.address_ru = val;
      }
      if (body.schedule_ua !== undefined) {
        patch.schedule_ua = sanitizePickupText(body.schedule_ua, 180) || null;
      }
      if (body.schedule_ru !== undefined) {
        patch.schedule_ru = sanitizePickupText(body.schedule_ru, 180) || null;
      }
      if (body.phone !== undefined) {
        patch.phone = sanitizePickupText(body.phone, 120) || null;
      }
      if (body.is_active !== undefined) {
        patch.is_active = Boolean(body.is_active);
      }
      if (body.sort_order !== undefined) {
        const parsedSort = Number(body.sort_order);
        patch.sort_order = Number.isFinite(parsedSort)
          ? Math.max(-9999, Math.min(9999, Math.round(parsedSort)))
          : 0;
      }

      if (Object.keys(patch).length === 0) {
        res.status(400).json({ ok: false, error: 'Нет полей для обновления.' });
        return;
      }

      const { data, error } = await adminSb.client
        .from('pickup_points')
        .update(patch)
        .eq('id', pointId)
        .select(PICKUP_POINT_COLUMNS)
        .single();

      if (error) {
        res.status(500).json({
          ok: false,
          error: formatSupabaseRolesError(error, 'Не удалось обновить точку самовывоза.'),
        });
        return;
      }

      res.json({ ok: true, point: data });
    } catch (err) {
      console.error('[PATCH /api/admin/pickup-points/:id]', err);
      res.status(500).json({
        ok: false,
        error: 'Ошибка сервера при обновлении точки самовывоза.',
      });
    }
  });

  app.delete('/api/admin/pickup-points/:id', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }

      const pointId = String(req.params.id || '').trim();
      if (!PICKUP_UUID_REGEX.test(pointId)) {
        res.status(400).json({ ok: false, error: 'Некорректный ID точки самовывоза.' });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          error: adminSb.error,
        });
        return;
      }

      const { error } = await adminSb.client
        .from('pickup_points')
        .delete()
        .eq('id', pointId);

      if (error) {
        res.status(500).json({
          ok: false,
          error: formatSupabaseRolesError(error, 'Не удалось удалить точку самовывоза.'),
        });
        return;
      }

      res.json({ ok: true });
    } catch (err) {
      console.error('[DELETE /api/admin/pickup-points/:id]', err);
      res.status(500).json({
        ok: false,
        error: 'Ошибка сервера при удалении точки самовывоза.',
      });
    }
  });

  // ---------------------------------------------------------------------------
  // Admin Taxonomy CRUD (Categories, Sub-groups, Stone Colors)
  // ---------------------------------------------------------------------------
  const TAXONOMY_SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{0,63}$/;
  const TAXONOMY_HEX_REGEX = /^#[0-9a-fA-F]{6}$/;
  const ALLOWED_AR_CATEGORIES = new Set([
    'EARRINGS',
    'RINGS',
    'BRACELETS',
    'CHAINS',
    'PENDANTS',
  ]);

  const sanitizeTaxonomyText = (val: unknown, maxLen = 120): string =>
    String(val ?? '').trim().slice(0, maxLen);

  const sanitizeTaxonomySlug = (val: unknown): string =>
    String(val ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);

  app.get('/api/admin/taxonomy', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          error: adminSb.error,
        });
        return;
      }

      const [catsRes, subsRes, colorsRes] = await Promise.all([
        adminSb.client
          .from('catalog_categories')
          .select('id, slug, name_ua, name_ru, ar_category, visible, sort_order, created_at')
          .order('sort_order', { ascending: true }),
        adminSb.client
          .from('product_subgroups')
          .select('id, category, slug, name_ua, name_ru, created_at')
          .order('category', { ascending: true }),
        adminSb.client
          .from('stone_colors')
          .select('id, slug, name_ua, name_ru, hex_color, is_no_stone, sort_order, created_at')
          .order('sort_order', { ascending: true }),
      ]);

      const missingTables =
        (catsRes.error && isSupabaseMissingTableError(catsRes.error)) ||
        (colorsRes.error && isSupabaseMissingTableError(colorsRes.error));

      res.json({
        ok: true,
        missingTables: Boolean(missingTables),
        categories: Array.isArray(catsRes.data) ? catsRes.data : [],
        subgroups: Array.isArray(subsRes.data) ? subsRes.data : [],
        stoneColors: Array.isArray(colorsRes.data) ? colorsRes.data : [],
      });
    } catch (err) {
      console.error('[GET /api/admin/taxonomy]', err);
      res.status(500).json({ ok: false, error: 'Ошибка загрузки справочников.' });
    }
  });

  app.post('/api/admin/taxonomy/categories', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const slug = sanitizeTaxonomySlug(body.slug);
      const name_ua = sanitizeTaxonomyText(body.name_ua, 100);
      const name_ru = sanitizeTaxonomyText(body.name_ru, 100) || name_ua;
      const rawAr = String(body.ar_category ?? '').trim().toUpperCase();
      const ar_category = ALLOWED_AR_CATEGORIES.has(rawAr) ? rawAr : null;
      const visible = body.visible !== false;
      const sort_order = Number.isFinite(Number(body.sort_order))
        ? Math.max(-9999, Math.min(99999, Math.round(Number(body.sort_order))))
        : 0;

      if (!TAXONOMY_SLUG_REGEX.test(slug) || !name_ua) {
        res.status(400).json({ ok: false, error: 'Некорректные данные категории.' });
        return;
      }

      const { data, error } = await adminSb.client
        .from('catalog_categories')
        .upsert({ slug, name_ua, name_ru, ar_category, visible, sort_order }, { onConflict: 'slug' })
        .select('id, slug, name_ua, name_ru, ar_category, visible, sort_order, created_at')
        .single();

      if (error) {
        res.status(500).json({ ok: false, error: formatSupabaseRolesError(error, 'Не удалось сохранить категорию.') });
        return;
      }
      res.json({ ok: true, item: data });
    } catch (err) {
      console.error('[POST /api/admin/taxonomy/categories]', err);
      res.status(500).json({ ok: false, error: 'Ошибка сохранения категории.' });
    }
  });

  app.patch('/api/admin/taxonomy/categories/:id', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const id = String(req.params.id || '').trim();
      if (!PICKUP_UUID_REGEX.test(id)) {
        res.status(400).json({ ok: false, error: 'Некорректный ID категории.' });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (typeof body.slug === 'string') {
        const slug = sanitizeTaxonomySlug(body.slug);
        if (!TAXONOMY_SLUG_REGEX.test(slug)) {
          res.status(400).json({ ok: false, error: 'Некорректный slug категории.' });
          return;
        }
        patch.slug = slug;
      }
      if (typeof body.name_ua === 'string' && body.name_ua.trim()) {
        patch.name_ua = sanitizeTaxonomyText(body.name_ua, 100);
      }
      if (typeof body.name_ru === 'string' && body.name_ru.trim()) {
        patch.name_ru = sanitizeTaxonomyText(body.name_ru, 100);
      }
      if ('ar_category' in body) {
        const rawAr = String(body.ar_category ?? '').trim().toUpperCase();
        patch.ar_category = ALLOWED_AR_CATEGORIES.has(rawAr) ? rawAr : null;
      }
      if (typeof body.visible === 'boolean') {
        patch.visible = body.visible;
      }
      if (body.sort_order !== undefined && Number.isFinite(Number(body.sort_order))) {
        patch.sort_order = Math.max(-9999, Math.min(99999, Math.round(Number(body.sort_order))));
      }

      const { data, error } = await adminSb.client
        .from('catalog_categories')
        .update(patch)
        .eq('id', id)
        .select('id, slug, name_ua, name_ru, ar_category, visible, sort_order, created_at')
        .single();

      if (error) {
        res.status(500).json({ ok: false, error: formatSupabaseRolesError(error, 'Не удалось обновить категорию.') });
        return;
      }
      res.json({ ok: true, item: data });
    } catch (err) {
      console.error('[PATCH /api/admin/taxonomy/categories/:id]', err);
      res.status(500).json({ ok: false, error: 'Ошибка обновления категории.' });
    }
  });

  app.delete('/api/admin/taxonomy/categories/:id', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const idOrSlug = String(req.params.id || '').trim();
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const query = PICKUP_UUID_REGEX.test(idOrSlug)
        ? adminSb.client.from('catalog_categories').delete().eq('id', idOrSlug)
        : TAXONOMY_SLUG_REGEX.test(idOrSlug)
          ? adminSb.client.from('catalog_categories').delete().eq('slug', idOrSlug)
          : null;
      if (!query) {
        res.status(400).json({ ok: false, error: 'Некорректный идентификатор категории.' });
        return;
      }
      const { error } = await query;
      if (error) {
        res.status(500).json({ ok: false, error: formatSupabaseRolesError(error, 'Не удалось удалить категорию.') });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('[DELETE /api/admin/taxonomy/categories/:id]', err);
      res.status(500).json({ ok: false, error: 'Ошибка удаления категории.' });
    }
  });

  app.post('/api/admin/taxonomy/subgroups', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const category = sanitizeTaxonomySlug(body.category);
      const slug = sanitizeTaxonomySlug(body.slug);
      const name_ua = sanitizeTaxonomyText(body.name_ua, 100);
      const name_ru = sanitizeTaxonomyText(body.name_ru, 100) || name_ua;

      if (!TAXONOMY_SLUG_REGEX.test(category) || !TAXONOMY_SLUG_REGEX.test(slug) || !name_ua) {
        res.status(400).json({ ok: false, error: 'Некорректные данные подгруппы.' });
        return;
      }

      const { data, error } = await adminSb.client
        .from('product_subgroups')
        .upsert({ category, slug, name_ua, name_ru }, { onConflict: 'category,slug' })
        .select('id, category, slug, name_ua, name_ru')
        .single();

      if (error) {
        res.status(500).json({ ok: false, error: formatSupabaseRolesError(error, 'Не удалось сохранить подгруппу.') });
        return;
      }
      res.json({ ok: true, item: data });
    } catch (err) {
      console.error('[POST /api/admin/taxonomy/subgroups]', err);
      res.status(500).json({ ok: false, error: 'Ошибка сохранения подгруппы.' });
    }
  });

  app.patch('/api/admin/taxonomy/subgroups/:id', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const id = String(req.params.id || '').trim();
      if (!PICKUP_UUID_REGEX.test(id)) {
        res.status(400).json({ ok: false, error: 'Некорректный ID подгруппы.' });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (typeof body.category === 'string') {
        const cat = sanitizeTaxonomySlug(body.category);
        if (TAXONOMY_SLUG_REGEX.test(cat)) patch.category = cat;
      }
      if (typeof body.slug === 'string') {
        const slug = sanitizeTaxonomySlug(body.slug);
        if (TAXONOMY_SLUG_REGEX.test(slug)) patch.slug = slug;
      }
      if (typeof body.name_ua === 'string' && body.name_ua.trim()) {
        patch.name_ua = sanitizeTaxonomyText(body.name_ua, 100);
      }
      if (typeof body.name_ru === 'string' && body.name_ru.trim()) {
        patch.name_ru = sanitizeTaxonomyText(body.name_ru, 100);
      }

      const { data, error } = await adminSb.client
        .from('product_subgroups')
        .update(patch)
        .eq('id', id)
        .select('id, category, slug, name_ua, name_ru')
        .single();

      if (error) {
        res.status(500).json({ ok: false, error: formatSupabaseRolesError(error, 'Не удалось обновить подгруппу.') });
        return;
      }
      res.json({ ok: true, item: data });
    } catch (err) {
      console.error('[PATCH /api/admin/taxonomy/subgroups/:id]', err);
      res.status(500).json({ ok: false, error: 'Ошибка обновления подгруппы.' });
    }
  });

  app.delete('/api/admin/taxonomy/subgroups/:id', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const rawId = String(req.params.id || '').trim();
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      let query;
      if (PICKUP_UUID_REGEX.test(rawId)) {
        query = adminSb.client.from('product_subgroups').delete().eq('id', rawId);
      } else if (rawId.includes('__')) {
        const [cat, slug] = rawId.split('__');
        if (!TAXONOMY_SLUG_REGEX.test(cat) || !TAXONOMY_SLUG_REGEX.test(slug)) {
          res.status(400).json({ ok: false, error: 'Некорректный идентификатор подгруппы.' });
          return;
        }
        query = adminSb.client
          .from('product_subgroups')
          .delete()
          .eq('category', cat)
          .eq('slug', slug);
      } else {
        res.status(400).json({ ok: false, error: 'Некорректный идентификатор подгруппы.' });
        return;
      }
      const { error } = await query;
      if (error) {
        res.status(500).json({ ok: false, error: formatSupabaseRolesError(error, 'Не удалось удалить подгруппу.') });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('[DELETE /api/admin/taxonomy/subgroups/:id]', err);
      res.status(500).json({ ok: false, error: 'Ошибка удаления подгруппы.' });
    }
  });

  app.post('/api/admin/taxonomy/stone-colors', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const is_no_stone = Boolean(body.is_no_stone) || String(body.slug || '') === 'no-stone';
      const slug = is_no_stone ? 'no-stone' : sanitizeTaxonomySlug(body.slug);
      const name_ua = sanitizeTaxonomyText(body.name_ua, 80);
      const name_ru = sanitizeTaxonomyText(body.name_ru, 80) || name_ua;
      const rawHex = String(body.hex_color ?? '').trim();
      const hex_color = !is_no_stone && TAXONOMY_HEX_REGEX.test(rawHex) ? rawHex : null;
      const sort_order = Number.isFinite(Number(body.sort_order))
        ? Math.max(-9999, Math.min(99999, Math.round(Number(body.sort_order))))
        : 50;

      if (!TAXONOMY_SLUG_REGEX.test(slug) || !name_ua) {
        res.status(400).json({ ok: false, error: 'Некорректные данные цвета камня.' });
        return;
      }

      const { data, error } = await adminSb.client
        .from('stone_colors')
        .upsert({ slug, name_ua, name_ru, hex_color, is_no_stone, sort_order }, { onConflict: 'slug' })
        .select('id, slug, name_ua, name_ru, hex_color, is_no_stone, sort_order, created_at')
        .single();

      if (error) {
        res.status(500).json({ ok: false, error: formatSupabaseRolesError(error, 'Не удалось сохранить цвет камня.') });
        return;
      }
      res.json({ ok: true, item: data });
    } catch (err) {
      console.error('[POST /api/admin/taxonomy/stone-colors]', err);
      res.status(500).json({ ok: false, error: 'Ошибка сохранения цвета камня.' });
    }
  });

  app.patch('/api/admin/taxonomy/stone-colors/:id', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const id = String(req.params.id || '').trim();
      if (!PICKUP_UUID_REGEX.test(id)) {
        res.status(400).json({ ok: false, error: 'Некорректный ID цвета камня.' });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const body = (req.body ?? {}) as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      if (typeof body.name_ua === 'string' && body.name_ua.trim()) {
        patch.name_ua = sanitizeTaxonomyText(body.name_ua, 80);
      }
      if (typeof body.name_ru === 'string' && body.name_ru.trim()) {
        patch.name_ru = sanitizeTaxonomyText(body.name_ru, 80);
      }
      if ('hex_color' in body) {
        const rawHex = String(body.hex_color ?? '').trim();
        patch.hex_color = TAXONOMY_HEX_REGEX.test(rawHex) ? rawHex : null;
      }
      if (body.sort_order !== undefined && Number.isFinite(Number(body.sort_order))) {
        patch.sort_order = Math.max(-9999, Math.min(99999, Math.round(Number(body.sort_order))));
      }

      const { data, error } = await adminSb.client
        .from('stone_colors')
        .update(patch)
        .eq('id', id)
        .select('id, slug, name_ua, name_ru, hex_color, is_no_stone, sort_order, created_at')
        .single();

      if (error) {
        res.status(500).json({ ok: false, error: formatSupabaseRolesError(error, 'Не удалось обновить цвет камня.') });
        return;
      }
      res.json({ ok: true, item: data });
    } catch (err) {
      console.error('[PATCH /api/admin/taxonomy/stone-colors/:id]', err);
      res.status(500).json({ ok: false, error: 'Ошибка обновления цвета камня.' });
    }
  });

  app.delete('/api/admin/taxonomy/stone-colors/:id', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyAdminCaller(req);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const idOrSlug = String(req.params.id || '').trim();
      if (idOrSlug === 'no-stone') {
        res.status(400).json({ ok: false, error: 'Нельзя удалить базовый вариант «Без камня».' });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const query = PICKUP_UUID_REGEX.test(idOrSlug)
        ? adminSb.client.from('stone_colors').delete().eq('id', idOrSlug).eq('is_no_stone', false)
        : TAXONOMY_SLUG_REGEX.test(idOrSlug)
          ? adminSb.client.from('stone_colors').delete().eq('slug', idOrSlug).eq('is_no_stone', false)
          : null;
      if (!query) {
        res.status(400).json({ ok: false, error: 'Некорректный идентификатор цвета камня.' });
        return;
      }
      const { error } = await query;
      if (error) {
        res.status(500).json({ ok: false, error: formatSupabaseRolesError(error, 'Не удалось удалить цвет камня.') });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('[DELETE /api/admin/taxonomy/stone-colors/:id]', err);
      res.status(500).json({ ok: false, error: 'Ошибка удаления цвета камня.' });
    }
  });

  // Safe CORS-enabled raster image proxy so client-side single-earring splitting never fails on external URLs
  app.get('/api/sprite-proxy', async (req: Request, res: Response) => {
    try {
      const targetUrl = String(req.query.url || '').trim();
      if (!targetUrl) {
        res.status(400).json({ error: 'Missing url parameter' });
        return;
      }
      const fetched = await safePublicFetch(
        targetUrl,
        { Accept: 'image/png,image/webp,image/jpeg,image/*,*/*;q=0.8' },
        8 * 1024 * 1024
      );
      if (fetched.status < 200 || fetched.status >= 300 || fetched.buffer.length === 0) {
        res.status(502).json({ error: `Upstream HTTP ${fetched.status}` });
        return;
      }
      const rawMime = fetched.contentType.split(';')[0].trim().toLowerCase();
      if (!rawMime.startsWith('image/') || rawMime === 'image/svg+xml') {
        res.status(415).json({ error: 'Not a raster image' });
        return;
      }
      res.setHeader('Content-Type', rawMime);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.send(fetched.buffer);
    } catch (err: unknown) {
      console.error('[GET /api/sprite-proxy]', err);
      res.status(400).json({ error: 'Failed to proxy sprite image' });
    }
  });

  app.post('/api/admin/parse-product', async (req: Request, res: Response) => {
    try {
      const staffCheck = await verifyStaffCaller(req, false);
      if (!staffCheck.ok) {
        res.status(staffCheck.status).json({ error: staffCheck.error });
        return;
      }

      const body = (req.body || {}) as ParseProductRequestBody;
      const supplierName = String(body.supplierName || '').trim();
      const supplierUrl = String(body.supplierUrl || '').trim();
      const cleanedText = stripHtmlNoise(String(body.rawText || ''));
      const images = Array.isArray(body.images) ? body.images.slice(0, 5) : [];

      if (!cleanedText && images.length === 0) {
        res.status(400).json({
          error:
            'Вставьте текст/HTML со страницы поставщика или загрузите хотя бы 1 фото товара.',
        });
        return;
      }

      let ai: GoogleGenAI | null = null;
      try {
        ai = getGeminiClient();
      } catch {
        ai = null;
      }

      if (!ai) {
        res.json(
          buildServerFallbackProductParse({
            supplierName,
            supplierUrl,
            rawText: String(body.rawText || ''),
            cleanedText,
            images,
            warning:
              'AI временно недоступен (не задан GEMINI_API_KEY) — карточка базово заполнена из текста/URL, её можно сразу сохранить.',
          })
        );
        return;
      }

      const imageMetaLines = images.map(
        (img, idx) =>
          `Фото #${idx}: ${img.fileName || `photo_${idx}.jpg`} (${img.mimeType || 'image/jpeg'})`
      );

      const promptText = [
        'Проанализируй карточку ювелирного украшения / бижутерии (Xuping, Fallon, медзолото и др.) и приложенные фотографии.',
        `Поставщик: ${supplierName || 'не указан'}`,
        `Ссылка на товар (supplier_url): ${supplierUrl || 'не указана'}`,
        images.length > 0
          ? `Передано фотографий: ${images.length} (индексы от 0 до ${images.length - 1}):\n${imageMetaLines.join('\n')}`
          : 'Фотографии не переданы (используй индексы 0).',
        '',
        'Правила извлечения:',
        '1. supplier_sku: ТОЧНЫЙ код/артикул товара со страницы или из ID в URL (например, p3281247158 -> 3281247158). НИКОГДА не переводи, не сокращай и не изменяй буквы/цифры артикула.',
        `2. category: строго одно из значений: ${ALLOWED_CATEGORIES.join(', ')}.`,
        '3. name_ru и name_ua: чистые, аккуратные названия без рекламного мусора, слов "купить", "оптом", "хит", слова "Xuping", артикулов и цен. Если текст только на одном языке — качественно переведи на второй, сохраняя все числа, пробы (18K, 585) и размеры 1-в-1 без искажений.',
        '4. description_ru и description_ua: краткое элегантное описание изделия (1–2 предложения) на обоих языках (русский и грамотный украинский). Все числа и габариты в RU и UA обязаны точно совпадать.',
        '5. coating и coating_ua: нормализованное покрытие на русском ("Позолота 18К", "Позолота РО 585", "Родий", "Сталь", "Биколор") И точный перевод на украинский в coating_ua ("Позолота 18K", "Позолота РО 585", "Родій", "Сталь", "Біколор"). ВАЖНО: если в названии, URL или описании есть "біле золото", "белое золото", "позолота белое золото", "родий", "родій" или "rhodium" — ВСЕГДА ставь coating: "Родий", coating_ua: "Родій", metal_tone: "silver" (НЕ "Позолота 18К"!).',
        '6. material и material_ua: материал основы на русском (например, "Медицинский сплав", "Ювелирный сплав", "Ювелирная сталь") И обязательно точный перевод на украинский в material_ua ("Медичний сплав", "Ювелірний сплав", "Ювелірна сталь").',
        '7. insert_stone и insert_stone_ua: камень/вставка на русском (например, "Цирконий (фианит)", "Жемчуг", "Без камней") И обязательно точный перевод на украинский в insert_stone_ua ("Цирконій (фіаніт)", "Перли", "Без каменів"). Никаких русских слов в _ua полях!',
        '8. purchase_price: ТОЧНАЯ актуальная закупочная цена числом в грн (не округляй и не конвертируй валюту). Если указана старая зачёркнутая и скидочная цена — бери текущую цену покупки. Если цены нет — верни 0.',
        '9. width_mm, height_mm, weight_g: извлекай ТОЧНЫЕ физические размеры САМОГО украшения в миллиметрах (например, 2.5 см -> 25, 1.8 см -> 18) БЕЗ учёта упаковки, коробочки, подложки, бирки или пакетика. Вес указывай в граммах. Если параметр не указан — null.',
        '10. variants: массив ТОЧНЫХ доступных размеров/длин со страницы (например, ["50 см", "60 см"] или ["16.5", "17", "18.5"]). Не теряй половинные размеры (.5) и не искажай числа. Если размер один или не указан — ["Универсальный"].',
        `11. photo_roles: проанализируй КАЖДОЕ загруженное фото (от 0 до ${Math.max(0, images.length - 1)}) и верни массив объектов { index, role }, где role строго одно из: "front_isolated" (лицевая декоративная сторона на ровном фоне), "front_on_model" (лицевая декоративная сторона на руке/ухе/шее модели), "back_clasp" (задняя сторона, застёжка, замочек, цепочка-удлинитель), "detail" (крупный фрагмент/коробка/бирка).`,
        `12. has_front_and_back, front_photo_index, back_photo_index: используй в основном для браслетов (bracelet), где одно фото показывает лицевую декоративную часть, а другое — застёжку. Для свёрнутых цепочек (chain) ставь has_front_and_back: false.`,
        `13. best_catalog_photo_index (0..${Math.max(0, images.length - 1)}): индекс лучшего презентационного фото лицевой стороны для карточки витрины.`,
        `14. ЖЁСТКОЕ ПРАВИЛО ДЛЯ best_sprite_photo_index (0..${Math.max(0, images.length - 1)}): для AR-примерки ВСЕГДА выбирай фото с ЛИЦЕВОЙ (декоративной) стороной — сначала ищи "front_isolated", а если его нет, выбирай "front_on_model" (даже если украшение снято на руке/ухе). НИКОГДА не выбирай фото с застёжкой или задней стороной ("back_clasp") в качестве best_sprite_photo_index, даже если оно кажется более ровным или однотонным!`,
        '15. anchor_x и anchor_y (числа от 0.00 до 1.00): предполагаемая точка крепления украшения на обрезанном по контуру изображении (для earrings — верх швензы/застёжки ~0.50, 0.14; для pendant/cross — центр ушка бейла ~0.50, 0.08; для ring — центр шинки ~0.50, 0.50; для chain — центр шеи ~0.50, 0.15; для bracelet/brooch — ~0.50, 0.50).',
        '16. bracelet_shape (для category === "bracelet", для остальных категорий — null): определи форму браслета на выбранном фото best_sprite_photo_index строго как одно из: "arc_curved" (уже изогнут дугой по руке/запястью), "straight" (лежит ровной прямой полоской/линией) или "closed_circle" (снят сверху/сбоку в виде замкнутого кольца или овала на подушке/фоне).',
        '17. base_angle_deg (число от -180 до 180): угол наклона главной оси украшения на выбранном фото best_sprite_photo_index в градусах (по часовой стрелке от горизонтали), чтобы при повороте на -base_angle_deg браслет (или украшение) стал строго горизонтальным слева направо (0°). Например, если браслет идёт сверху-слева вниз-вправо под +45°, верни 45; если снизу-слева вверх-вправо под -35°, верни -35; если уже горизонтальный — 0.',
        '18. ar_suitability: оцени пригодность выбранного фото best_sprite_photo_index для AR-примерки строго как одно из: "ideal" (ровный прямой/фронтальный ракурс на чистом фоне, чёткие контуры, украшение целиком), "needs_tilt_fix" (украшение чёткое и пригодное, но снято под небольшим наклоном/перспективой и желательно слегка выправить угол X/Y) или "poor" (сильный боковой ракурс, часть украшения обрезана или перекрыта пальцами/коробкой/волосами, сильное размытие).',
        '19. metal_tone: определи оттенок металлической поверхности украшения строго как одно из: "yellow_gold" (жёлтая позолота 18К / лимонное золото), "rose_gold" (розовая позолота РО 585 / тёплый красный оттенок), "silver" (родий, серебро, белое золото, сталь) или "mixed" (комбинированный/биколор).',
        '20. has_stones: boolean — true, если на украшении есть фианиты, цирконий, кристаллы, стразы, жемчуг или иные вставки; false, если это гладкий металл без камней.',
        '',
        'ТЕКСТ СО СТРАНИЦЫ ТОВАРА:',
        cleanedText || '(текст не передан — определи характеристики по фотографиям)',
      ].join('\n');

      const interactionInput: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      for (const img of images) {
        if (img.data && typeof img.data === 'string') {
          interactionInput.push({
            type: 'image',
            mime_type: img.mimeType || 'image/jpeg',
            data: img.data,
          });
        }
      }
      interactionInput.push({ type: 'text', text: promptText });

      const parseResponseSchema = {
        type: 'object',
        properties: {
          supplier_sku: {
            type: 'string',
            description: 'Артикул или код товара у поставщика',
          },
          category: {
            type: 'string',
            enum: [...ALLOWED_CATEGORIES],
            description: 'Категория украшения',
          },
          name_ru: {
            type: 'string',
            description: 'Чистое название на русском',
          },
          name_ua: {
            type: 'string',
            description: 'Чистое название на украинском',
          },
          description_ru: {
            type: 'string',
            description: 'Краткое описание украшения на русском',
          },
          description_ua: {
            type: 'string',
            description: 'Короткий опис прикраси українською мовою',
          },
          coating: {
            type: 'string',
            description: 'Покрытие на русском (Позолота 18К, Позолота РО 585, Родий, Сталь)',
          },
          coating_ua: {
            type: 'string',
            description: 'Покриття українською (Позолота 18K, Позолота РО 585, Родій, Сталь)',
          },
          material: {
            type: 'string',
            description: 'Материал основы на русском',
          },
          material_ua: {
            type: 'string',
            description: 'Матеріал основи українською (напр. Медичний сплав, Ювелірний сплав)',
          },
          insert_stone: {
            type: 'string',
            description: 'Вставка / камни на русском',
          },
          insert_stone_ua: {
            type: 'string',
            description: 'Вставка / камені українською (напр. Цирконій (фіаніт), Без каменів)',
          },
          purchase_price: {
            type: 'number',
            description: 'Актуальная закупочная цена в грн',
          },
          width_mm: {
            type: ['number', 'null'],
            description: 'Ширина в миллиметрах',
          },
          height_mm: {
            type: ['number', 'null'],
            description: 'Высота/длина украшения в миллиметрах',
          },
          weight_g: {
            type: ['number', 'null'],
            description: 'Вес в граммах',
          },
          variants: {
            type: 'array',
            items: { type: 'string' },
            description: 'Список размеров или длин товара',
          },
          photo_roles: {
            type: 'array',
            description: 'Роль каждого загруженного фото по индексу',
            items: {
              type: 'object',
              properties: {
                index: {
                  type: 'integer',
                  description: 'Индекс фото (0..N-1)',
                },
                role: {
                  type: 'string',
                  enum: [...ALLOWED_PHOTO_ROLES],
                  description: 'Ракурс/роль фото',
                },
              },
              required: ['index', 'role'],
            },
          },
          has_front_and_back: {
            type: 'boolean',
            description:
              'true, если среди фото есть и лицевая декоративная сторона, и задняя сторона с застёжкой',
          },
          front_photo_index: {
            type: 'integer',
            description: 'Индекс фото лицевой декоративной стороны',
          },
          back_photo_index: {
            type: ['integer', 'null'],
            description:
              'Индекс фото задней стороны/застёжки (или null, если такого фото нет)',
          },
          best_catalog_photo_index: {
            type: 'integer',
            description: 'Индекс лучшего фото для витрины',
          },
          best_sprite_photo_index: {
            type: 'integer',
            description:
              'Индекс фото лицевой стороны для AR-примерки (НИКОГДА не back_clasp)',
          },
          anchor_x: {
            type: 'number',
            description: 'Точка крепления X от 0.00 до 1.00',
          },
          anchor_y: {
            type: 'number',
            description: 'Точка крепления Y от 0.00 до 1.00',
          },
          bracelet_shape: {
            type: ['string', 'null'],
            enum: [...ALLOWED_BRACELET_SHAPES, null],
            description:
              'Форма браслета на фото best_sprite_photo_index: arc_curved, straight или closed_circle (null для не-браслетов)',
          },
          base_angle_deg: {
            type: 'number',
            description:
              'Угол наклона украшения на фото (-180..180), чтобы при повороте на -base_angle_deg оно стало строго горизонтальным',
          },
          ar_suitability: {
            type: 'string',
            enum: [...ALLOWED_AR_SUITABILITY],
            description:
              'Пригодность фото best_sprite_photo_index для AR: ideal, needs_tilt_fix или poor',
          },
          metal_tone: {
            type: 'string',
            enum: [...ALLOWED_METAL_TONES],
            description:
              'Оттенок металла: yellow_gold, rose_gold, silver или mixed',
          },
          has_stones: {
            type: 'boolean',
            description:
              'true, если на украшении есть камни/фианиты/кристаллы/жемчуг',
          },
        },
        required: [
          'supplier_sku',
          'category',
          'name_ru',
          'name_ua',
          'description_ru',
          'description_ua',
          'coating',
          'coating_ua',
          'material',
          'material_ua',
          'insert_stone',
          'insert_stone_ua',
          'purchase_price',
          'variants',
          'photo_roles',
          'has_front_and_back',
          'front_photo_index',
          'best_catalog_photo_index',
          'best_sprite_photo_index',
          'anchor_x',
          'anchor_y',
          'base_angle_deg',
          'ar_suitability',
          'metal_tone',
          'has_stones',
        ],
      };

      const systemInstruction =
        'Ты точный эксперт-товаровед ювелирного магазина бижутерии и медзолота. Всегда возвращай строго валидный JSON по заданной схеме без markdown-обёрток.';

      let rawJson = '';
      let modelUsed = 'local-html-fallback';
      try {
        const { result: interaction, modelUsed: resolvedModel } =
          await callGeminiWithRetry(
            (modelName) =>
              ai!.interactions.create({
                model: modelName,
                input: interactionInput,
                system_instruction: systemInstruction,
                response_format: {
                  type: 'text',
                  mime_type: 'application/json',
                  schema: parseResponseSchema,
                },
                store: false,
              }),
            {
              primaryModel: PRIMARY_PARSE_MODEL,
              fallbackModels: FALLBACK_PARSE_MODELS,
              useFallbackDirectly: Boolean(body.useFallbackModel),
              retryDelaysMs: [1500, 2000],
              label: 'POST /api/admin/parse-product',
            }
          );
        modelUsed = resolvedModel;
        rawJson = (interaction.output_text ?? '')
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/```$/i, '')
          .trim();
      } catch (aiErr: unknown) {
        const info = inspectGeminiError(aiErr);
        console.warn(
          `[POST /api/admin/parse-product] All AI attempts failed (${info.status}), returning local HTML/URL fallback.`
        );
        res.json(
          buildServerFallbackProductParse({
            supplierName,
            supplierUrl,
            rawText: String(body.rawText || ''),
            cleanedText,
            images,
            warning: info.retryable
              ? 'Серверы Gemini временно перегружены (503/429) — карточка базово распарсена из HTML/URL (название, цена, покрытие, модель и SKU). Можно сразу сохранять!'
              : `${info.friendlyMessage} Карточка базово заполнена из текста/URL — проверьте поля и сохраняйте.`,
          })
        );
        return;
      }

      if (!rawJson) {
        res.json(
          buildServerFallbackProductParse({
            supplierName,
            supplierUrl,
            rawText: String(body.rawText || ''),
            cleanedText,
            images,
            warning:
              'Gemini вернул пустой ответ — применена базовая разборка страницы из HTML/URL. Проверьте поля и сохраните товар.',
          })
        );
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawJson) as Record<string, unknown>;
      } catch {
        res.json(
          buildServerFallbackProductParse({
            supplierName,
            supplierUrl,
            rawText: String(body.rawText || ''),
            cleanedText,
            images,
            warning:
              'Ответ AI оказался неполным — применена базовая разборка страницы из HTML/URL. Проверьте поля и сохраните товар.',
          })
        );
        return;
      }
      const maxImgIdx = Math.max(0, images.length - 1);
      const clampIdx = (val: unknown) => {
        const n = Number(val);
        if (!Number.isFinite(n)) return 0;
        return Math.max(0, Math.min(maxImgIdx, Math.round(n)));
      };
      const clamp01 = (val: unknown, fallback: number) => {
        const n = Number(val);
        if (!Number.isFinite(n)) return fallback;
        return Number(Math.max(0, Math.min(1, n)).toFixed(3));
      };

      const rawCategory = String(parsed.category || 'earrings').trim();
      const safeCategory = (ALLOWED_CATEGORIES as readonly string[]).includes(
        rawCategory
      )
        ? rawCategory
        : 'earrings';

      const rawVariants = Array.isArray(parsed.variants)
        ? Array.from(
            new Set(
              parsed.variants
                .map((v) => sanitizeServerVariantSize(String(v || '')))
                .filter((v) => v.length > 0)
            )
          )
        : [];

      const rawRoles = Array.isArray(parsed.photo_roles)
        ? parsed.photo_roles
        : [];
      const roleMap = new Map<number, PhotoRole>();
      for (const entry of rawRoles) {
        if (!entry || typeof entry !== 'object') continue;
        const obj = entry as { index?: unknown; role?: unknown };
        const idx = clampIdx(obj.index);
        const roleStr = String(obj.role || '').trim();
        if (
          images.length > 0 &&
          (ALLOWED_PHOTO_ROLES as readonly string[]).includes(roleStr)
        ) {
          roleMap.set(idx, roleStr as PhotoRole);
        }
      }

      const photoRoles: Array<{ index: number; role: PhotoRole }> = [];
      for (let i = 0; i < images.length; i++) {
        photoRoles.push({
          index: i,
          role: roleMap.get(i) ?? (i === 0 ? 'front_on_model' : 'detail'),
        });
      }

      const firstFrontIsolated =
        photoRoles.find((r) => r.role === 'front_isolated')?.index ?? null;
      const firstFrontOnModel =
        photoRoles.find((r) => r.role === 'front_on_model')?.index ?? null;
      const firstBackClasp =
        photoRoles.find((r) => r.role === 'back_clasp')?.index ?? null;
      const firstNonBack =
        photoRoles.find((r) => r.role !== 'back_clasp')?.index ?? 0;

      const parsedFrontIdx =
        parsed.front_photo_index !== undefined &&
        parsed.front_photo_index !== null
          ? clampIdx(parsed.front_photo_index)
          : null;
      const frontPhotoIndex =
        parsedFrontIdx !== null && roleMap.get(parsedFrontIdx) !== 'back_clasp'
          ? parsedFrontIdx
          : firstFrontIsolated ?? firstFrontOnModel ?? firstNonBack;

      const parsedBackIdx =
        parsed.back_photo_index !== undefined &&
        parsed.back_photo_index !== null
          ? clampIdx(parsed.back_photo_index)
          : null;
      const backPhotoIndex =
        parsedBackIdx !== null && parsedBackIdx !== frontPhotoIndex
          ? parsedBackIdx
          : firstBackClasp !== null && firstBackClasp !== frontPhotoIndex
            ? firstBackClasp
            : null;

      const hasFrontAndBack =
        images.length >= 2 &&
        (Boolean(parsed.has_front_and_back) || backPhotoIndex !== null) &&
        backPhotoIndex !== null;

      // HARD RULE: best_sprite_photo_index MUST prefer front_isolated, then front_on_model,
      // and NEVER choose back_clasp when any front/non-back photo exists.
      const rawSpriteIdx = clampIdx(parsed.best_sprite_photo_index);
      let safeSpriteIdx = rawSpriteIdx;
      if (firstFrontIsolated !== null) {
        safeSpriteIdx =
          roleMap.get(rawSpriteIdx) === 'front_isolated'
            ? rawSpriteIdx
            : firstFrontIsolated;
      } else if (firstFrontOnModel !== null) {
        safeSpriteIdx =
          roleMap.get(rawSpriteIdx) === 'front_on_model'
            ? rawSpriteIdx
            : firstFrontOnModel;
      } else if (roleMap.get(rawSpriteIdx) === 'back_clasp') {
        safeSpriteIdx = frontPhotoIndex;
      }

      // Catalog photo should also avoid back_clasp when a front photo exists
      const rawCatalogIdx = clampIdx(parsed.best_catalog_photo_index);
      const safeCatalogIdx =
        roleMap.get(rawCatalogIdx) === 'back_clasp'
          ? frontPhotoIndex
          : rawCatalogIdx;

      const rawShape = String(parsed.bracelet_shape || '').trim();
      const safeBraceletShape: BraceletShape | null =
        safeCategory === 'bracelet'
          ? (ALLOWED_BRACELET_SHAPES as readonly string[]).includes(rawShape)
            ? (rawShape as BraceletShape)
            : 'arc_curved'
          : null;

      const rawAngle = Number(parsed.base_angle_deg);
      const safeBaseAngleDeg = Number.isFinite(rawAngle)
        ? Math.max(-180, Math.min(180, Math.round(rawAngle)))
        : 0;

      const rawArSuitability = String(parsed.ar_suitability || '').trim();
      const safeArSuitability: ArSuitability = (
        ALLOWED_AR_SUITABILITY as readonly string[]
      ).includes(rawArSuitability)
        ? (rawArSuitability as ArSuitability)
        : Math.abs(safeBaseAngleDeg) > 10
          ? 'needs_tilt_fix'
          : 'ideal';

      const safeNameRu = String(parsed.name_ru || '').trim();
      const safeNameUa = translateJewelryTermToUa(
        String(parsed.name_ua || '').trim() || safeNameRu
      );

      // Post-process coating with White Gold / Rhodium priority over generic "позолота"
      // (suppliers often write "позолота Біле Золото" or URL "...bile-zoloto...")
      const coatingContext = [
        safeNameRu,
        safeNameUa,
        supplierUrl,
        cleanedText.slice(0, 1000),
      ]
        .filter(Boolean)
        .join(' ');
      const rawCoating = String(parsed.coating || '').trim();
      const isWhiteGoldOrRhodium =
        /род[иій]|родіюв|родиров|бел\w*\s*золот|біл\w*\s*золот|бел\w*\s*позолот|біл\w*\s*позолот|rhod|rod[iyj]|white[-_\s]*gold|b[ei]l[oeay]*[-_\s]*zolot|bel[-_\s]*zolot/i;
      const isBicolor = /биколор|біколор|комбин|комбін|bicolor|bikolor/i;
      const isRoseGold =
        /ро\s*585|р\.?\s*о\.?\s*585|\b585\b|розов\w*\s*золот|рожев\w*\s*золот|rose[-_\s]*gold|po[-_\s]*585/i;

      let safeCoating = rawCoating || 'Позолота 18К';
      let safeCoatingUa = translateJewelryTermToUa(
        String(parsed.coating_ua || '').trim() || safeCoating
      );
      let forcedMetalTone: MetalTone | null = null;

      if (!isBicolor.test(rawCoating) && !isBicolor.test(coatingContext)) {
        if (isWhiteGoldOrRhodium.test(rawCoating) || isWhiteGoldOrRhodium.test(coatingContext)) {
          safeCoating = 'Родий';
          safeCoatingUa = 'Родій';
          forcedMetalTone = 'silver';
        } else if (
          (!rawCoating || /18\s*[кk]|позолот/i.test(rawCoating)) &&
          isRoseGold.test(coatingContext)
        ) {
          safeCoating = 'Позолота РО 585';
          safeCoatingUa = 'Позолота РО 585';
          forcedMetalTone = 'rose_gold';
        }
      }

      const safeMaterial = String(parsed.material || 'Медицинский сплав').trim();
      const safeMaterialUa = translateJewelryTermToUa(
        String(parsed.material_ua || '').trim() || safeMaterial
      );
      const safeInsertStone = String(
        parsed.insert_stone || 'Без камней'
      ).trim();
      const safeInsertStoneUa = translateJewelryTermToUa(
        String(parsed.insert_stone_ua || '').trim() || safeInsertStone
      );
      const safeDescriptionRu = String(parsed.description_ru || '').trim();
      const safeDescriptionUa = translateJewelryTermToUa(
        String(parsed.description_ua || '').trim() || safeDescriptionRu
      );

      const inferMetalTone = (): MetalTone => {
        const c = safeCoating.toLowerCase();
        if (/ро\s*585|розов|rose|медн/i.test(c)) return 'rose_gold';
        if (/родий|родій|серебр|сталь|бел|біл/i.test(c)) return 'silver';
        if (/биколор|біколор|комбин|mixed/i.test(c)) return 'mixed';
        return 'yellow_gold';
      };

      const rawMetalTone = String(parsed.metal_tone || '').trim();
      const safeMetalTone: MetalTone =
        forcedMetalTone ??
        ((ALLOWED_METAL_TONES as readonly string[]).includes(rawMetalTone)
          ? (rawMetalTone as MetalTone)
          : inferMetalTone());

      const safeHasStones =
        typeof parsed.has_stones === 'boolean'
          ? parsed.has_stones
          : !/без\s*(камн|встав)|нет|none/i.test(safeInsertStone);

      const safeSupplierSku = String(parsed.supplier_sku || '').trim();
      const safeVariants = rawVariants.length > 0 ? rawVariants : ['Универсальный'];
      const safeResult = {
        supplier_sku: safeSupplierSku,
        our_sku: buildServerCompactSku({
          category: safeCategory,
          coating: safeCoating,
          supplierSku: safeSupplierSku,
          firstSize: safeVariants[0],
        }),
        category: safeCategory,
        name_ru: safeNameRu,
        name_ua: safeNameUa,
        description_ru: safeDescriptionRu,
        description_ua: safeDescriptionUa,
        coating: safeCoating,
        coating_ua: safeCoatingUa,
        material: safeMaterial,
        material_ua: safeMaterialUa,
        insert_stone: safeInsertStone,
        insert_stone_ua: safeInsertStoneUa,
        purchase_price: Number.isFinite(Number(parsed.purchase_price))
          ? Math.max(0, Math.round(Number(parsed.purchase_price) * 100) / 100)
          : 0,
        width_mm:
          parsed.width_mm === null || parsed.width_mm === undefined
            ? null
            : Number.isFinite(Number(parsed.width_mm))
              ? Number(parsed.width_mm)
              : null,
        height_mm:
          parsed.height_mm === null || parsed.height_mm === undefined
            ? null
            : Number.isFinite(Number(parsed.height_mm))
              ? Number(parsed.height_mm)
              : null,
        weight_g:
          parsed.weight_g === null || parsed.weight_g === undefined
            ? null
            : Number.isFinite(Number(parsed.weight_g))
              ? Number(parsed.weight_g)
              : null,
        variants: safeVariants,
        photo_roles: photoRoles,
        has_front_and_back: hasFrontAndBack,
        front_photo_index: frontPhotoIndex,
        back_photo_index: backPhotoIndex,
        best_catalog_photo_index: safeCatalogIdx,
        best_sprite_photo_index: safeSpriteIdx,
        anchor_x: clamp01(parsed.anchor_x, 0.5),
        anchor_y: clamp01(parsed.anchor_y, 0.15),
        bracelet_shape: safeBraceletShape,
        base_angle_deg: safeBaseAngleDeg,
        ar_suitability: safeArSuitability,
        metal_tone: safeMetalTone,
        has_stones: safeHasStones,
        model_used: modelUsed,
        fallback_mode: false,
      };

      res.json(safeResult);
    } catch (err: unknown) {
      console.error('[POST /api/admin/parse-product]', err);
      const body = (req.body || {}) as ParseProductRequestBody;
      const supplierName = String(body.supplierName || '').trim();
      const supplierUrl = String(body.supplierUrl || '').trim();
      const cleanedText = stripHtmlNoise(String(body.rawText || ''));
      const images = Array.isArray(body.images) ? body.images.slice(0, 5) : [];
      const info = inspectGeminiError(err);

      res.json(
        buildServerFallbackProductParse({
          supplierName,
          supplierUrl,
          rawText: String(body.rawText || ''),
          cleanedText,
          images,
          warning: info.retryable
            ? 'Серверы AI временно перегружены — карточка базово распарсена из HTML/URL, можно сразу сохранять.'
            : `${info.friendlyMessage} Карточка базово заполнена из текста/URL.`,
        })
      );
    }
  });

  app.post('/api/admin/fetch-product-url', async (req: Request, res: Response) => {
    try {
      const staffCheck = await verifyStaffCaller(req, false);
      if (!staffCheck.ok) {
        res.status(staffCheck.status).json({ ok: false, error: staffCheck.error });
        return;
      }

      const body = (req.body || {}) as {
        action?: string;
        url?: string;
        imageUrl?: string;
        cookie?: string;
      };
      const action = String(body.action || 'fetch_page').trim();

      if (action === 'proxy_image') {
        const imageUrl = String(body.imageUrl || '').trim();
        const refererUrl = String(body.url || '').trim();
        if (!imageUrl) {
          res.status(400).json({ ok: false, error: 'Не указан URL изображения.' });
          return;
        }
        const safeCookie = sanitizeChallengeCookie(body.cookie);
        const extraHeaders: Record<string, string> = {
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        };
        if (safeCookie) extraHeaders.Cookie = safeCookie;
        if (refererUrl) {
          try {
            const parsedRef = new URL(refererUrl);
            if (parsedRef.protocol === 'http:' || parsedRef.protocol === 'https:') {
              extraHeaders.Referer = parsedRef.toString();
            }
          } catch {
            // ignore invalid referer
          }
        }

        const fetched = await safePublicFetch(imageUrl, extraHeaders, 8 * 1024 * 1024);
        if (fetched.status < 200 || fetched.status >= 300 || fetched.buffer.length === 0) {
          res.json({ ok: false, error: `HTTP ${fetched.status}` });
          return;
        }
        const rawMime = fetched.contentType.split(';')[0].trim().toLowerCase();
        if (!rawMime.startsWith('image/') || rawMime === 'image/svg+xml') {
          res.json({ ok: false, error: 'Ответ не является растровым изображением.' });
          return;
        }
        res.json({
          ok: true,
          base64: fetched.buffer.toString('base64'),
          mimeType: rawMime,
        });
        return;
      }

      const targetUrl = String(body.url || '').trim();
      if (!targetUrl) {
        res.status(400).json({ ok: false, blocked: false, error: 'Не указана ссылка на товар.' });
        return;
      }

      let fetched = await safePublicFetch(targetUrl, {}, 4 * 1024 * 1024);
      let html = fetched.buffer.toString('utf8');
      let solvedCookie = '';

      // Automatically solve lightweight JS cookie-reload gates (e.g., pozolotka.ua challenge_passed)
      const challengeCookie = detectSimpleCookieChallenge(html);
      if (challengeCookie) {
        solvedCookie = challengeCookie;
        fetched = await safePublicFetch(
          fetched.finalUrl,
          { Cookie: challengeCookie },
          4 * 1024 * 1024
        );
        html = fetched.buffer.toString('utf8');
      }

      const looksBlocked =
        fetched.status === 403 ||
        fetched.status === 429 ||
        fetched.status === 503 ||
        /cf-browser-verification|challenges\.cloudflare\.com|just a moment|attention required|ddos-guard/i.test(
          html.slice(0, 4000)
        );

      if (looksBlocked || fetched.status < 200 || fetched.status >= 400) {
        res.json({ ok: false, blocked: true, text: '', imageUrls: [] });
        return;
      }

      const extracted = extractProductTextAndImages(html, fetched.finalUrl);
      if (!extracted.text && extracted.imageUrls.length === 0) {
        res.json({ ok: false, blocked: true, text: '', imageUrls: [] });
        return;
      }

      res.json({
        ok: true,
        blocked: false,
        text: extracted.text,
        imageUrls: extracted.imageUrls,
        ...(solvedCookie ? { cookie: solvedCookie } : {}),
      });
    } catch (err: unknown) {
      console.error('[POST /api/admin/fetch-product-url]', err);
      res.json({
        ok: false,
        blocked: true,
        text: '',
        imageUrls: [],
      });
    }
  });

  const DEFAULT_SPRITE_PROMPT_TEMPLATES: Record<string, string> = {
    ring:
      'Изолированный студийный AR-спрайт кольца на чистом сплошном белом фоне (#FFFFFF): фронтальный вид лицевой дуги строго горизонтально (0°), полностью удалить пальцы, руку, кожу, коробку, тени и любые элементы интерфейса; точно сохранить форму, камни и оттенок металла.',
    bracelet:
      'Изолированный студийный AR-спрайт браслета на чистом сплошном белом фоне (#FFFFFF): фронтальный вид лицевой декоративной дуги строго горизонтально (0°), полностью удалить руку, запястье, пальцы, застёжку спереди, тени и фон; точно сохранить звенья, вставки и цвет металла.',
    anklet:
      'Изолированный студийный AR-спрайт браслета на ногу на чистом сплошном белом фоне (#FFFFFF): фронтальный вид лицевой дуги строго горизонтально (0°), без ноги, кожи, застёжки спереди и теней.',
    earrings:
      'Изолированный студийный AR-спрайт ОДНОЙ серьги на чистом сплошном белом фоне (#FFFFFF): одна серьга строго вертикально (0°), застёжка/гвоздик строго сверху по центру, подвеска строго вниз, полностью без уха, кожи, волос, второй серьги и теней.',
    cuff:
      'Изолированный студийный AR-спрайт одного каффа на чистом сплошном белом фоне (#FFFFFF): строго вертикально (0°), крепление сверху/сбоку без ушной раковины, кожи и теней.',
    chain:
      'Изолированный студийный AR-спрайт цепочки на чистом сплошном белом фоне (#FFFFFF): симметричная плавная U-образная дуга сверху вниз (как на шее), застёжка сзади не видна, без шеи, кожи, узлов, петель и теней; точно сохранить тип плетения и цвет металла.',
    pendant:
      'Изолированный студийный AR-спрайт кулона на чистом сплошном белом фоне (#FFFFFF): симметричная U-образная дуга сверху вниз (если на цепи, застёжка сзади не видна) либо отдельный кулон строго вертикально (0°) с ушком строго сверху по центру, без шеи, кожи, подставки и теней.',
    cross:
      'Изолированный студийный AR-спрайт крестика на чистом сплошном белом фоне (#FFFFFF): строго вертикально (0°) по центру, ушко/бейл строго сверху, застёжка сзади не видна, без кожи, подставки и теней.',
    brooch:
      'Изолированный студийный AR-спрайт броши на чистом сплошном белом фоне (#FFFFFF): строгий анфас (0°) ровно по центру, булавка скрыта сзади, полностью без ткани, одежды, подставки, рук и теней.',
    set:
      'Изолированный студийный AR-спрайт главного украшения на чистом сплошном белом фоне (#FFFFFF): строгий фронтальный ракурс по центру, без кожи, упаковки, рук и теней.',
  };

  const DEFAULT_ANCHOR_BY_CATEGORY: Record<string, { x: number; y: number }> = {
    chain: { x: 0.5, y: 0.14 },
    ring: { x: 0.5, y: 0.5 },
    earrings: { x: 0.5, y: 0.14 },
    pendant: { x: 0.5, y: 0.1 },
    cross: { x: 0.5, y: 0.1 },
    bracelet: { x: 0.5, y: 0.5 },
    anklet: { x: 0.5, y: 0.5 },
    brooch: { x: 0.5, y: 0.5 },
    cuff: { x: 0.5, y: 0.32 },
    set: { x: 0.5, y: 0.5 },
  };

  function detectAttachmentGuidance(category: string, contextText: string): {
    ru: string;
    en: string;
  } {
    const lower = contextText.toLowerCase();
    if (category === 'earrings' || category === 'cuff') {
      if (/пусет|гвозд|stud/i.test(lower)) {
        return {
          ru: 'тип крепления: гвоздик/пусета строго сверху по центру, декоративная часть строго вниз',
          en: 'Attachment: stud post centered at the very top, decorative drop hanging straight down vertically (0 deg).',
        };
      }
      if (/конго|кольц|хуп|hoop/i.test(lower)) {
        return {
          ru: 'тип крепления: замок-конго строго сверху по центру, кольцо строго вертикально (0°)',
          en: 'Attachment: hinged hoop clasp centered at the very top, hoop oriented strictly vertical (0 deg).',
        };
      }
      if (/английск|англійськ|швенз|leverback/i.test(lower)) {
        return {
          ru: 'тип крепления: английский замок/швенза строго сверху по центру, подвеска строго вниз (0°)',
          en: 'Attachment: English clasp/earwire centered at the very top, hanging drop strictly vertical (0 deg).',
        };
      }
      if (/протяж|висяч|подвеск|підвіск|люстр|drop|dangle/i.test(lower)) {
        return {
          ru: 'тип крепления: верхняя петля/гвоздик строго сверху по центру, длинная подвеска свисает строго вниз (0°)',
          en: 'Attachment: top post/hook centered at the very top, dangling drop hanging straight down vertically (0 deg).',
        };
      }
      return {
        ru: 'тип крепления: застёжка/гвоздик строго сверху по центру, подвеска строго вниз (0°)',
        en: 'Attachment: clasp/stud centered at the very top, drop hanging straight down vertically (0 deg).',
      };
    }
    if (category === 'ring') {
      return {
        ru: 'геометрия: фронтальный вид лицевой дуги кольца строго горизонтально (0°), без пальцев, руки и кожи',
        en: 'Geometry: strict front-facing view of the ring front arch oriented strictly horizontal (0 deg); remove all fingers, hand, skin, and UI completely.',
      };
    }
    if (category === 'bracelet' || category === 'anklet') {
      return {
        ru: 'геометрия: фронтальный вид лицевой декоративной дуги строго горизонтально (0°), без руки, запястья и застёжки спереди',
        en: 'Geometry: strict front-facing view of the bracelet front arch oriented strictly horizontal (0 deg); remove hand, wrist, skin, and front clasp completely.',
      };
    }
    if (category === 'chain') {
      return {
        ru: 'геометрия: одна симметричная U-образная дуга сверху вниз, застёжка сзади не видна',
        en: 'Geometry: single symmetrical U-shaped chain arc draping from top-left down to center and up to top-right; rear clasp completely hidden (not visible in front).',
      };
    }
    if (category === 'pendant' || category === 'cross') {
      if (/цепочк|цеп|ланцюж|кольє|колье|necklace/i.test(lower)) {
        return {
          ru: 'геометрия: симметричная U-образная дуга сверху вниз с кулоном строго по центру внизу, застёжка сзади не видна',
          en: 'Geometry: symmetrical U-shaped chain arc from top down to the centered pendant at the bottom; rear clasp completely hidden.',
        };
      }
      return {
        ru: 'геометрия: строгий анфас вертикально (0°), ушко/бейл строго сверху по центру (для посадки на U-дугу), застёжка сзади не видна',
        en: 'Geometry: strict front-facing vertical pendant (0 deg) centered with bail loop at the very top, no chain clasp visible, no skin or stand.',
      };
    }
    if (category === 'brooch') {
      return {
        ru: 'геометрия: строгий анфас (0°) ровно по центру, булавка скрыта сзади, без ткани и подставки',
        en: 'Geometry: strict flat front-facing view (0 deg) centered, pin mechanism hidden behind, zero fabric, clothing, stand, or box.',
      };
    }
    return {
      ru: 'геометрия: строгий фронтальный ракурс по центру на чистом белом фоне (#FFFFFF)',
      en: 'Geometry: strict centered front-facing studio view on pure #FFFFFF background.',
    };
  }

  app.get('/api/admin/sprite-prompt-templates', async (req: Request, res: Response) => {
    const staffCheck = await verifyStaffCaller(req, false);
    if (!staffCheck.ok) {
      res.status(staffCheck.status).json({ error: staffCheck.error });
      return;
    }
    res.json({
      ok: true,
      templates: DEFAULT_SPRITE_PROMPT_TEMPLATES,
      defaultAnchors: DEFAULT_ANCHOR_BY_CATEGORY,
    });
  });

  app.post('/api/admin/generate-sprite', async (req: Request, res: Response) => {
    try {
      const staffCheck = await verifyStaffCaller(req, false);
      if (!staffCheck.ok) {
        res.status(staffCheck.status).json({ error: staffCheck.error });
        return;
      }

      const body = (req.body || {}) as {
        image?: IncomingImage;
        category?: string;
        coating?: string;
        metalTone?: string;
        insertStone?: string;
        nameRu?: string;
        descriptionRu?: string;
        widthMm?: number | null;
        customPrompt?: string;
      };

      const rawCategory = String(body.category || 'chain').trim().toLowerCase();
      if (
        rawCategory === 'bracelet' ||
        rawCategory === 'anklet' ||
        rawCategory === 'cuff'
      ) {
        res.status(422).json({
          ok: false,
          blockedByFidelityPolicy: true,
          error:
            'Для браслетов AI-перерисовка отключена ради 100% сохранения оригинального дизайна украшения. Используйте неразрушающее удаление фона с оригинального фото.',
        });
        return;
      }
      const category = (ALLOWED_CATEGORIES as readonly string[]).includes(rawCategory)
        ? rawCategory
        : 'chain';
      const coating = String(body.coating || '').trim();
      const insertStone = String(body.insertStone || '').trim();
      const nameRu = String(body.nameRu || '').trim();
      const descriptionRu = String(body.descriptionRu || '').trim();
      const customPrompt = String(body.customPrompt || '').trim();

      const attachmentGuide = detectAttachmentGuidance(
        category,
        `${nameRu} ${descriptionRu}`
      );
      const baseTemplate =
        customPrompt ||
        DEFAULT_SPRITE_PROMPT_TEMPLATES[category] ||
        DEFAULT_SPRITE_PROMPT_TEMPLATES.chain;

      const resolvedPrompt = [
        baseTemplate,
        !customPrompt ? `${attachmentGuide.ru}.` : '',
        coating ? `Покрытие: ${coating}.` : '',
        insertStone ? `Вставки: ${insertStone}.` : '',
        nameRu ? `Модель: ${nameRu}.` : '',
      ]
        .filter(Boolean)
        .join(' ');

      const incomingImg = body.image;
      if (!incomingImg?.data || typeof incomingImg.data !== 'string') {
        res.status(400).json({
          ok: false,
          error: 'Выберите фотографию товара перед генерацией AR-спрайта.',
        });
        return;
      }

      const safeMime =
        typeof incomingImg.mimeType === 'string' &&
        incomingImg.mimeType.startsWith('image/')
          ? incomingImg.mimeType
          : 'image/jpeg';

      let ai: GoogleGenAI | null = null;
      try {
        ai = getGeminiClient();
      } catch {
        ai = null;
      }

      if (!ai) {
        res.status(503).json({
          ok: false,
          aiUnavailable: true,
          quotaExceeded: false,
          error:
            'AI-изоляция временно недоступна (не задан GEMINI_API_KEY). Исходное фото не подменялось — загрузите готовый PNG без фона или фото украшения на чистом белом фоне вручную.',
        });
        return;
      }

      const imageEditPrompt = [
        'Edit and isolate ONLY the jewelry item from the attached source photo into a clean e-commerce 2D AR try-on product sprite.',
        'MANDATORY RULES:',
        '1. Completely REMOVE all human body parts (fingers, hands, wrists, ears, neck, skin, hair), clothing, fabric, jewelry boxes, stands, tags, watermarks, phone screenshots, and UI elements.',
        '2. Place ONLY the single isolated jewelry piece centered on a 100% pure flat solid white background (#FFFFFF) with ZERO drop shadow, ZERO reflection, ZERO gradient, ZERO checkerboard pattern.',
        '3. Preserve the exact real jewelry design, metal color, stone arrangement, texture, and proportions from the attached photo.',
        `4. Category: ${category}. ${attachmentGuide.en}`,
        `5. Detailed instruction: ${resolvedPrompt}`,
      ].join('\n');

      let generatedImageData: string | null = null;
      let generatedImageMime = 'image/png';
      let lastErr: unknown = null;

      // Primary path: Interactions API with gemini-2.5-flash-image
      try {
        const interaction = await ai.interactions.create({
          model: PRIMARY_SPRITE_MODEL,
          input: [
            {
              type: 'image',
              data: incomingImg.data,
              mime_type: safeMime,
            },
            {
              type: 'text',
              text: imageEditPrompt,
            },
          ],
          response_format: {
            type: 'image',
            aspect_ratio: '1:1',
          },
          store: false,
        });

        const outImg = interaction.output_image;
        if (outImg?.data) {
          generatedImageData = outImg.data;
          generatedImageMime = outImg.mime_type || 'image/png';
        } else {
          for (const step of interaction.steps ?? []) {
            if (step.type === 'model_output') {
              for (const block of step.content ?? []) {
                if (block.type === 'image' && block.data) {
                  generatedImageData = block.data;
                  generatedImageMime = block.mime_type || 'image/png';
                  break;
                }
              }
            }
            if (generatedImageData) break;
          }
        }
      } catch (err: unknown) {
        lastErr = err;
        const info = inspectGeminiError(err);

        // If Interactions API rejects gemini-2.5-flash-image format/version (400/404), try v1beta generateContent transport for the same model
        if (!info.quotaExceeded && !info.authError) {
          try {
            const betaAi = new GoogleGenAI({
              apiKey: process.env.GEMINI_API_KEY,
              apiVersion: 'v1beta',
              httpOptions: {
                headers: { 'User-Agent': 'aistudio-build' },
              },
            });
            const genRes = await betaAi.models.generateContent({
              model: PRIMARY_SPRITE_MODEL,
              contents: [
                {
                  role: 'user',
                  parts: [
                    {
                      inlineData: {
                        mimeType: safeMime,
                        data: incomingImg.data,
                      },
                    },
                    {
                      text: imageEditPrompt,
                    },
                  ],
                },
              ],
              config: {
                responseModalities: ['IMAGE'],
              },
            });

            const parts = genRes.candidates?.[0]?.content?.parts ?? [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                generatedImageData = part.inlineData.data;
                generatedImageMime = part.inlineData.mimeType || 'image/png';
                lastErr = null;
                break;
              }
            }
          } catch (betaErr: unknown) {
            lastErr = betaErr;
          }
        }
      }

      if (!generatedImageData) {
        const info = lastErr ? inspectGeminiError(lastErr) : null;
        const statusCode = info?.quotaExceeded
          ? 429
          : info?.authError
            ? 403
            : 503;
        const friendlyUnavailable = info?.quotaExceeded
          ? 'AI-изоляция временно недоступна: исчерпана квота модели генерации изображений (gemini-2.5-flash-image). Исходное фото не подменялось — загрузите готовый PNG без фона или фото на чистом белом фоне вручную.'
          : info?.authError
            ? 'AI-изоляция недоступна: проверьте API-ключ в Settings > Secrets или загрузите готовый PNG / фото на чистом белом фоне вручную.'
            : 'AI-изоляция временно недоступна (модель генерации изображений не вернула изолированный спрайт). Исходное фото не подменялось — загрузите готовый PNG без фона или фото на чистом белом фоне вручную.';

        res.status(statusCode).json({
          ok: false,
          aiUnavailable: true,
          quotaExceeded: Boolean(info?.quotaExceeded),
          retryable: Boolean(info?.retryable),
          modelUsed: PRIMARY_SPRITE_MODEL,
          error: friendlyUnavailable,
        });
        return;
      }

      const suggestedAnchor = DEFAULT_ANCHOR_BY_CATEGORY[category] ?? {
        x: 0.5,
        y: 0.5,
      };

      res.json({
        ok: true,
        mode: 'gemini-image',
        modelUsed: PRIMARY_SPRITE_MODEL,
        category,
        promptUsed: resolvedPrompt,
        spriteBase64: generatedImageData,
        mimeType: generatedImageMime,
        generatedImage: {
          mimeType: generatedImageMime,
          data: generatedImageData,
        },
        suggestedAnchor,
      });
    } catch (err: unknown) {
      console.error('[POST /api/admin/generate-sprite]', err);
      const info = inspectGeminiError(err);
      res.status(info.status >= 400 ? info.status : 500).json({
        ok: false,
        aiUnavailable: true,
        quotaExceeded: info.quotaExceeded,
        retryable: info.retryable,
        error:
          'AI-изоляция временно недоступна. Загрузите готовый PNG без фона или фото украшения на чистом белом фоне вручную.',
      });
    }
  });

  // ── Smart Product Studio V9.1 API routes ───────────────────────────────────
  const V9_DICT_KINDS = new Set([
    'construction',
    'material',
    'coating',
    'stone',
    'color',
    'clasp',
    'fastening',
  ]);

  const sanitizeSafeHttpUrl = (raw: unknown): string | null => {
    const val = String(raw || '').trim();
    if (!val) return null;
    if (val.startsWith('/') && !val.startsWith('//')) return val.slice(0, 1024);
    return sanitizeDurableHttpUrl(val);
  };

  app.get('/api/admin/dictionaries', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          error: adminSb.error,
        });
        return;
      }
      const kind = String(req.query.kind || '').trim();
      let query = adminSb.client
        .from('product_dictionaries')
        .select('*')
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (kind && V9_DICT_KINDS.has(kind)) {
        query = query.eq('dict_kind', kind);
      }
      const { data, error } = await query;
      if (error) {
        if (isSupabaseMissingTableError(error)) {
          res.json({ ok: true, missingTable: true, items: [] });
          return;
        }
        res.status(500).json({ ok: false, error: error.message });
        return;
      }
      res.json({ ok: true, missingTable: false, items: Array.isArray(data) ? data : [] });
    } catch (err) {
      console.error('[GET /api/admin/dictionaries]', err);
      res.status(500).json({ ok: false, error: 'Ошибка загрузки справочника.' });
    }
  });

  app.post('/api/admin/dictionaries', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const dictKind = String(body.dict_kind || body.dictKind || body.kind || '').trim();
      const nameUa = String(body.name_ua || body.nameUa || '').trim().slice(0, 140);
      const nameRu = String(body.name_ru || body.nameRu || '').trim().slice(0, 140);
      if (!V9_DICT_KINDS.has(dictKind)) {
        res.status(400).json({ ok: false, error: 'Недопустимый тип справочника.' });
        return;
      }
      if (!nameUa || !nameRu) {
        res.status(400).json({ ok: false, error: 'Заполните название на UA и RU.' });
        return;
      }

      const rawCode = String(body.internal_code || body.internalCode || body.slug || `${dictKind}_${nameUa}`)
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 64);
      const internalCode = rawCode || `${dictKind}_${Date.now().toString(36)}`;
      const rawCats = Array.isArray(body.categories)
        ? body.categories
        : Array.isArray(body.categorySlugs)
          ? body.categorySlugs
          : [];
      const categories = rawCats
        .map((s) => String(s || '').trim().toLowerCase())
        .filter((s) => V9_STUDIO_CATEGORIES.has(s));

      const existing = await adminSb.client
        .from('product_dictionaries')
        .select('id, internal_code, name_ua, name_ru, status')
        .eq('dict_kind', dictKind);
      if (existing.error) {
        if (isSupabaseMissingTableError(existing.error)) {
          res.status(503).json({
            ok: false,
            missingTable: true,
            error: 'Таблица product_dictionaries ещё не создана. Выполните SQL-миграцию.',
          });
          return;
        }
        res.status(500).json({ ok: false, error: existing.error.message });
        return;
      }
      const dup = (existing.data || []).find(
        (d: { internal_code?: string; name_ua?: string; name_ru?: string; status?: string }) =>
          d.status !== 'archived' &&
          (String(d.internal_code || '').toLowerCase() === internalCode ||
            String(d.name_ua || '').trim().toLowerCase() === nameUa.toLowerCase() ||
            String(d.name_ru || '').trim().toLowerCase() === nameRu.toLowerCase())
      );
      if (dup) {
        res.status(409).json({ ok: false, error: 'Такая запись уже существует в справочнике.' });
        return;
      }

      const row = {
        dict_kind: dictKind,
        internal_code: internalCode,
        name_ua: nameUa,
        name_ru: nameRu,
        desc_ua: String(body.desc_ua ?? body.descUa ?? '').trim().slice(0, 500) || null,
        desc_ru: String(body.desc_ru ?? body.descRu ?? '').trim().slice(0, 500) || null,
        reference_image_url: sanitizeSafeHttpUrl(body.reference_image_url ?? body.referenceImageUrl),
        hex_color: typeof (body.hex_color ?? body.hexColor) === 'string'
          ? String(body.hex_color ?? body.hexColor).trim().slice(0, 20)
          : null,
        categories,
        status: body.status === 'archived' ? 'archived' : 'active',
        sort_order: Number.isFinite(Number(body.sort_order ?? body.sortOrder))
          ? Number(body.sort_order ?? body.sortOrder)
          : 100,
      };

      const { data, error } = await adminSb.client
        .from('product_dictionaries')
        .insert(row)
        .select('*')
        .single();
      if (error) {
        res.status(error.code === '23505' ? 409 : 500).json({ ok: false, error: error.message });
        return;
      }
      res.status(201).json({ ok: true, item: data });
    } catch (err) {
      console.error('[POST /api/admin/dictionaries]', err);
      res.status(500).json({ ok: false, error: 'Ошибка сохранения справочника.' });
    }
  });

  app.patch('/api/admin/dictionaries/:id', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const id = String(req.params.id || '').trim();
      if (!id) {
        res.status(400).json({ ok: false, error: 'Не указан ID.' });
        return;
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      const nameUa = body.name_ua ?? body.nameUa;
      const nameRu = body.name_ru ?? body.nameRu;
      const descUa = body.desc_ua ?? body.descUa;
      const descRu = body.desc_ru ?? body.descRu;
      if (typeof nameUa === 'string' && nameUa.trim()) patch.name_ua = nameUa.trim().slice(0, 140);
      if (typeof nameRu === 'string' && nameRu.trim()) patch.name_ru = nameRu.trim().slice(0, 140);
      if (typeof descUa === 'string') patch.desc_ua = descUa.trim().slice(0, 500) || null;
      if (typeof descRu === 'string') patch.desc_ru = descRu.trim().slice(0, 500) || null;
      if ('reference_image_url' in body || 'referenceImageUrl' in body) {
        patch.reference_image_url = sanitizeSafeHttpUrl(body.reference_image_url ?? body.referenceImageUrl);
      }
      if ('hex_color' in body || 'hexColor' in body) {
        const hx = String(body.hex_color ?? body.hexColor ?? '').trim().slice(0, 20);
        patch.hex_color = hx || null;
      }
      if (Array.isArray(body.categories)) {
        patch.categories = body.categories
          .map((s) => String(s || '').trim().toLowerCase())
          .filter((s) => V9_STUDIO_CATEGORIES.has(s));
      }
      if (body.status === 'active' || body.status === 'archived') {
        patch.status = body.status;
      }

      const { data, error } = await adminSb.client
        .from('product_dictionaries')
        .update(patch)
        .eq('id', id)
        .select('*')
        .single();
      if (error) {
        if (isSupabaseMissingTableError(error)) {
          res.status(503).json({ ok: false, missingTable: true, error: 'Выполните SQL-миграцию product_dictionaries.' });
          return;
        }
        res.status(500).json({ ok: false, error: error.message });
        return;
      }
      res.json({ ok: true, item: data });
    } catch (err) {
      console.error('[PATCH /api/admin/dictionaries/:id]', err);
      res.status(500).json({ ok: false, error: 'Ошибка обновления записи.' });
    }
  });

  app.post('/api/admin/dictionaries/:id/archive', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }
      const id = String(req.params.id || '').trim();
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { status?: unknown; archived?: unknown };
      const nextStatus =
        body.status === 'active' || body.archived === false ? 'active' : 'archived';
      const { data, error } = await adminSb.client
        .from('product_dictionaries')
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select('*')
        .single();
      if (error) {
        res.status(isSupabaseMissingTableError(error) ? 503 : 500).json({ ok: false, error: error.message });
        return;
      }
      res.json({ ok: true, item: data });
    } catch (err) {
      console.error('[POST /api/admin/dictionaries/:id/archive]', err);
      res.status(500).json({ ok: false, error: 'Ошибка архивации записи.' });
    }
  });

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const getAllowedArStorageBuckets = (): string[] => {
    const envBucket = String(process.env.SUPABASE_MEDIA_BUCKET || '').trim();
    return Array.from(new Set(['jewelry-media', ...(envBucket ? [envBucket] : [])]));
  };

  const createTrustedStorageDownloader = (
    client: SupabaseClient
  ): TrustedStorageDownloader => {
    return async (bucket: string, objectPath: string) => {
      try {
        const { data, error } = await client.storage.from(bucket).download(objectPath);
        if (error || !data) {
          return { ok: false, error: error?.message || 'Storage object not found' };
        }
        const buf = await data.arrayBuffer();
        return { ok: true, bytes: new Uint8Array(buf) };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Storage download failed',
        };
      }
    };
  };

  app.post('/api/admin/products/validate-publish', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          error: adminSb.error,
          issues: [],
          computedArHash: serverComputeArApprovalHash(body),
        });
        return;
      }

      // Authoritatively look up legacy_ar_exempt from DB (NEVER accept from client payload)
      let isServerLegacyArExempt = false;
      const pid = String(body.productId || '').trim();
      if (pid && UUID_RE.test(pid)) {
        const legacyLookup = await adminSb.client
          .from('products')
          .select('legacy_ar_exempt')
          .eq('id', pid)
          .maybeSingle();
        if (!legacyLookup.error && legacyLookup.data) {
          isServerLegacyArExempt = Boolean((legacyLookup.data as Record<string, unknown>).legacy_ar_exempt === true);
        }
      }

      const attemptingApprovedAr = String(body.arApprovalStatus || '').trim() === 'approved';
      const allowLegacyArExempt = isServerLegacyArExempt && !attemptingApprovedAr;

      const baseValidation = validateStrictPublishPayload(body, { allowLegacyArExempt });
      if (!baseValidation.ok) {
        res.json({
          ...baseValidation,
          legacyArExempt: isServerLegacyArExempt,
        });
        return;
      }

      if (allowLegacyArExempt) {
        res.json({
          ok: true,
          issues: [],
          computedArHash: baseValidation.computedArHash,
          legacyArExempt: true,
        });
        return;
      }

      const arVerify = await verifyApprovedArAssetsOnServer({
        payload: body,
        expectedSupabaseUrl: getServerSupabaseUrl(),
        allowedBuckets: getAllowedArStorageBuckets(),
        downloadObject: createTrustedStorageDownloader(adminSb.client),
      });

      res.json({
        ok: arVerify.ok,
        issues: arVerify.issues,
        computedArHash: arVerify.computedArHash,
        verifiedHashes: arVerify.verifiedHashes,
        legacyArExempt: isServerLegacyArExempt,
      });
    } catch (err) {
      console.error('[POST /api/admin/products/validate-publish]', err);
      res.status(500).json({ ok: false, error: 'Ошибка проверки готовности публикации.' });
    }
  });

  // Staff-only authoritative catalog list (replaces direct browser SELECT * on products/product_variants,
  // preserving full compatibility with V9 column-level privacy grants on purchase_price/supplier_*)
  app.get('/api/admin/products/catalog', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          error: adminSb.error,
        });
        return;
      }

      const prodRes = await adminSb.client
        .from('products')
        .select('*, product_variants(*)')
        .order('our_sku', { ascending: true });

      if (prodRes.error) {
        res.status(500).json({ ok: false, error: prodRes.error.message });
        return;
      }

      const schemaCheck = await checkV9SchemaReady(adminSb.client);
      const revByProductId = new Map<string, { revisionVersion: number; updatedAt: string | null }>();
      const privateByProductId = new Map<string, Record<string, unknown>>();

      if (schemaCheck.ready) {
        const [revRes, privRes] = await Promise.all([
          adminSb.client
            .from('product_draft_revisions')
            .select('product_id, revision_version, updated_at'),
          adminSb.client
            .from('product_studio_private')
            .select('product_id, purchase_price'),
        ]);
        if (!revRes.error && Array.isArray(revRes.data)) {
          for (const r of revRes.data as Array<Record<string, unknown>>) {
            const pid = String(r.product_id || '');
            if (pid) {
              revByProductId.set(pid, {
                revisionVersion: Number(r.revision_version) || 1,
                updatedAt: typeof r.updated_at === 'string' ? r.updated_at : null,
              });
            }
          }
        }
        if (!privRes.error && Array.isArray(privRes.data)) {
          for (const pr of privRes.data as Array<Record<string, unknown>>) {
            const pid = String(pr.product_id || '');
            if (pid) privateByProductId.set(pid, pr);
          }
        }
      }

      const rows = (Array.isArray(prodRes.data) ? prodRes.data : []).map((raw) => {
        const rec = raw as Record<string, unknown>;
        const pid = String(rec.id || '');
        const rev = revByProductId.get(pid);
        const priv = privateByProductId.get(pid);
        const rawVars = Array.isArray(rec.product_variants)
          ? (rec.product_variants as Array<Record<string, unknown>>)
          : [];
        const normalizedVariants = rawVars.map((v) => {
          const stockQty = Number.isFinite(Number(v.stock_qty))
            ? Math.max(0, Math.round(Number(v.stock_qty)))
            : 0;
          const reservedQty = Number.isFinite(Number(v.reserved_qty))
            ? Math.max(0, Math.round(Number(v.reserved_qty)))
            : 0;
          return {
            ...v,
            stock_qty: stockQty,
            reserved_qty: reservedQty,
            available_qty: computeAvailableQty(stockQty, reservedQty),
            is_archived: Boolean(v.is_archived),
          };
        });
        return {
          ...rec,
          legacy_ar_exempt: Boolean(rec.legacy_ar_exempt === true),
          purchase_price:
            priv?.purchase_price !== undefined && priv?.purchase_price !== null
              ? priv.purchase_price
              : rec.purchase_price ?? null,
          product_variants: normalizedVariants,
          has_pending_revision: Boolean(rev),
          revision_version: rev?.revisionVersion ?? null,
          revision_updated_at: rev?.updatedAt ?? null,
        };
      });

      const existingSkus = rows
        .map((r) => String((r as Record<string, unknown>).our_sku || '').trim())
        .filter(Boolean);

      res.json({
        ok: true,
        migrationRequired: !schemaCheck.ready,
        products: rows,
        existingSkus,
      });
    } catch (err) {
      console.error('[GET /api/admin/products/catalog]', err);
      res.status(500).json({ ok: false, error: 'Ошибка загрузки каталога товаров.' });
    }
  });

  // Admin-only safe product deletion (blocks deletion if any variant is referenced in order_items)
  app.delete('/api/admin/products/:id', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, true);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const productId = String(req.params.id || '').trim();
      if (!UUID_RE.test(productId)) {
        res.status(400).json({ ok: false, error: 'Некорректный идентификатор товара.' });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }

      const varRes = await adminSb.client
        .from('product_variants')
        .select('id, reserved_qty')
        .eq('product_id', productId);
      if (varRes.error) {
        res.status(500).json({ ok: false, error: varRes.error.message });
        return;
      }

      const variants = (Array.isArray(varRes.data) ? varRes.data : []) as Array<{
        id: string;
        reserved_qty?: number | null;
      }>;
      const variantIds = variants.map((v) => v.id).filter(Boolean);
      const hasReserved = variants.some((v) => Number(v.reserved_qty || 0) > 0);
      if (hasReserved) {
        res.status(409).json({
          ok: false,
          code: 'product_has_reservations',
          error: 'Невозможно удалить товар: по его вариантам есть активные резервы в заказах.',
        });
        return;
      }

      if (variantIds.length > 0) {
        const orderItemsCheck = await adminSb.client
          .from('order_items')
          .select('id')
          .in('variant_id', variantIds)
          .limit(1);
        if (!orderItemsCheck.error && Array.isArray(orderItemsCheck.data) && orderItemsCheck.data.length > 0) {
          res.status(409).json({
            ok: false,
            code: 'product_has_orders',
            error: 'Невозможно удалить товар: он участвует в исторических заказах. Архивируйте варианты вместо удаления.',
          });
          return;
        }
      }

      const delVars = await adminSb.client
        .from('product_variants')
        .delete()
        .eq('product_id', productId);
      if (delVars.error) {
        res.status(409).json({
          ok: false,
          error: delVars.error.message || 'Не удалось удалить варианты товара.',
        });
        return;
      }

      const delProd = await adminSb.client
        .from('products')
        .delete()
        .eq('id', productId);
      if (delProd.error) {
        res.status(500).json({ ok: false, error: delProd.error.message });
        return;
      }

      res.json({ ok: true, productId });
    } catch (err) {
      console.error('[DELETE /api/admin/products/:id]', err);
      res.status(500).json({ ok: false, error: 'Ошибка удаления товара.' });
    }
  });

  // Authoritative staff-only product + inventory + private cost + pending revision fetch
  app.get('/api/admin/products/:id/studio', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const productId = String(req.params.id || '').trim();
      if (!UUID_RE.test(productId)) {
        res.status(400).json({ ok: false, error: 'Некорректный идентификатор товара.' });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          error: adminSb.error,
        });
        return;
      }

      const prodRes = await adminSb.client
        .from('products')
        .select('*')
        .eq('id', productId)
        .maybeSingle();

      if (prodRes.error) {
        res.status(500).json({ ok: false, error: prodRes.error.message });
        return;
      }
      if (!prodRes.data) {
        res.status(404).json({ ok: false, error: 'Товар не найден.' });
        return;
      }

      const varRes = await adminSb.client
        .from('product_variants')
        .select('*')
        .eq('product_id', productId)
        .order('variant_size', { ascending: true });

      if (varRes.error) {
        res.status(500).json({ ok: false, error: varRes.error.message });
        return;
      }

      const authoritativeVariants = (Array.isArray(varRes.data) ? varRes.data : []).map((v) => {
        const rec = v as Record<string, unknown>;
        const stockQty = Number.isFinite(Number(rec.stock_qty))
          ? Math.max(0, Math.round(Number(rec.stock_qty)))
          : 0;
        const reservedQty = Number.isFinite(Number(rec.reserved_qty))
          ? Math.max(0, Math.round(Number(rec.reserved_qty)))
          : 0;
        return {
          id: String(rec.id || ''),
          product_id: String(rec.product_id || productId),
          variant_size: String(rec.variant_size || ''),
          variant_sku: String(rec.variant_sku || ''),
          retail_price: Number(rec.retail_price ?? 0) || 0,
          purchase_price:
            rec.purchase_price !== null && rec.purchase_price !== undefined
              ? Number(rec.purchase_price)
              : null,
          stock_qty: stockQty,
          reserved_qty: reservedQty,
          available_qty: computeAvailableQty(stockQty, reservedQty),
          is_archived: Boolean(rec.is_archived),
          length_mode: String(rec.length_mode || 'fixed'),
          base_length_cm: rec.base_length_cm ?? null,
          extender_cm: rec.extender_cm ?? null,
        };
      });

      const schemaCheck = await checkV9SchemaReady(adminSb.client);
      let privateRow: Record<string, unknown> | null = null;
      let pendingRevision: {
        baseUpdatedAt: string | null;
        baseVersion: number | null;
        revisionVersion: number;
        updatedAt: string | null;
        updatedBy: string | null;
        payload: Record<string, unknown>;
      } | null = null;

      if (schemaCheck.ready) {
        const [privRes, revRes] = await Promise.all([
          adminSb.client
            .from('product_studio_private')
            .select('*')
            .eq('product_id', productId)
            .maybeSingle(),
          adminSb.client
            .from('product_draft_revisions')
            .select('*')
            .eq('product_id', productId)
            .maybeSingle(),
        ]);

        if (!privRes.error && privRes.data) {
          privateRow = privRes.data as Record<string, unknown>;
        }
        if (!revRes.error && revRes.data) {
          const r = revRes.data as Record<string, unknown>;
          pendingRevision = {
            baseUpdatedAt: typeof r.base_updated_at === 'string' ? r.base_updated_at : null,
            baseVersion: Number.isInteger(Number(r.base_version)) ? Number(r.base_version) : null,
            revisionVersion: Number.isInteger(Number(r.revision_version)) && Number(r.revision_version) > 0
              ? Number(r.revision_version)
              : 1,
            updatedAt: typeof r.updated_at === 'string' ? r.updated_at : null,
            updatedBy: typeof r.updated_by === 'string' ? r.updated_by : null,
            payload:
              r.revision_payload && typeof r.revision_payload === 'object'
                ? (r.revision_payload as Record<string, unknown>)
                : {},
          };
        }
      }

      const prod = prodRes.data as Record<string, unknown>;
      const isPublished =
        prod.publication_status !== undefined && prod.publication_status !== null
          ? String(prod.publication_status) === 'published'
          : true;
      const productVersion =
        Number.isInteger(Number(prod.version)) && Number(prod.version) > 0
          ? Number(prod.version)
          : 1;

      res.json({
        ok: true,
        migrationRequired: !schemaCheck.ready,
        product: prod,
        variants: authoritativeVariants,
        private: privateRow,
        pendingRevision,
        isPublished,
        legacyArExempt: Boolean(prod.legacy_ar_exempt === true),
        productVersion,
        arApprovalStatus: typeof prod.ar_approval_status === 'string' ? prod.ar_approval_status : null,
        baseUpdatedAt: typeof prod.updated_at === 'string' ? prod.updated_at : null,
      });
    } catch (err) {
      console.error('[GET /api/admin/products/:id/studio]', err);
      res.status(500).json({ ok: false, error: 'Ошибка загрузки данных товара.' });
    }
  });

  // Discard a pending draft revision of a published product without affecting the live product
  app.delete('/api/admin/products/:id/revision', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const productId = String(req.params.id || '').trim();
      if (!UUID_RE.test(productId)) {
        res.status(400).json({ ok: false, error: 'Некорректный идентификатор товара.' });
        return;
      }

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }

      const schemaCheck = await checkV9SchemaReady(adminSb.client);
      if (!schemaCheck.ready) {
        res.status(503).json({
          ok: false,
          migrationRequired: true,
          error: 'Требуется выполнить SQL-миграцию Smart Product Studio V9 в Supabase.',
        });
        return;
      }

      const { error } = await adminSb.client
        .from('product_draft_revisions')
        .delete()
        .eq('product_id', productId);

      if (error) {
        res.status(500).json({ ok: false, error: error.message });
        return;
      }

      res.json({ ok: true, productId });
    } catch (err) {
      console.error('[DELETE /api/admin/products/:id/revision]', err);
      res.status(500).json({ ok: false, error: 'Ошибка удаления черновика изменений.' });
    }
  });

  app.get('/api/admin/products/drafts', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({ ok: false, error: adminSb.error });
        return;
      }

      const schemaCheck = await checkV9SchemaReady(adminSb.client);
      if (!schemaCheck.ready) {
        res.status(503).json({
          ok: false,
          migrationRequired: true,
          missingItems: schemaCheck.missingItems,
          drafts: [],
          error:
            'Миграция базы данных Smart Product Studio V9 ещё не выполнена в Supabase. Серверные черновики станут доступны после применения миграции (локальные черновики в браузере работают).',
        });
        return;
      }

      const [draftsRes, revisionsRes] = await Promise.all([
        adminSb.client
          .from('products')
          .select('*, product_variants(*), product_studio_private(*)')
          .eq('publication_status', 'draft')
          .order('updated_at', { ascending: false })
          .limit(100),
        adminSb.client
          .from('product_draft_revisions')
          .select('product_id, base_updated_at, base_version, revision_version, revision_payload, updated_by, updated_at')
          .order('updated_at', { ascending: false })
          .limit(100),
      ]);

      if (draftsRes.error) {
        if (isV9MigrationMissingError(draftsRes.error)) {
          res.status(503).json({
            ok: false,
            migrationRequired: true,
            drafts: [],
            error: 'Требуется выполнить SQL-миграцию Smart Product Studio V9 в Supabase.',
          });
          return;
        }
        res.status(500).json({ ok: false, error: draftsRes.error.message });
        return;
      }

      const combined: Array<Record<string, unknown>> = (Array.isArray(draftsRes.data)
        ? draftsRes.data
        : []
      ).map((d) => ({
        ...(d as Record<string, unknown>),
        _recordKind: 'draft',
      }));

      if (!revisionsRes.error && Array.isArray(revisionsRes.data) && revisionsRes.data.length > 0) {
        const revRows = revisionsRes.data as Array<Record<string, unknown>>;
        const revProductIds = revRows
          .map((r) => String(r.product_id || '').trim())
          .filter((id) => UUID_RE.test(id));
        if (revProductIds.length > 0) {
          const parentRes = await adminSb.client
            .from('products')
            .select('*, product_variants(*), product_studio_private(*)')
            .in('id', revProductIds);
          if (!parentRes.error && Array.isArray(parentRes.data)) {
            const byId = new Map<string, Record<string, unknown>>();
            for (const p of parentRes.data as Array<Record<string, unknown>>) {
              byId.set(String(p.id || ''), p);
            }
            for (const rev of revRows) {
              const pid = String(rev.product_id || '');
              const parent = byId.get(pid);
              if (!parent) continue;
              combined.push({
                ...parent,
                _recordKind: 'revision',
                base_updated_at: rev.base_updated_at ?? parent.updated_at ?? null,
                base_version: rev.base_version ?? parent.version ?? 1,
                revision_version: rev.revision_version ?? 1,
                revision_updated_at: rev.updated_at ?? parent.updated_at ?? null,
                revision_updated_by: rev.updated_by ?? null,
                revision_payload: rev.revision_payload ?? {},
              });
            }
          }
        }
      }

      combined.sort((a, b) => {
        const ta = String(a.revision_updated_at || a.updated_at || a.created_at || '');
        const tb = String(b.revision_updated_at || b.updated_at || b.created_at || '');
        return tb.localeCompare(ta);
      });

      res.json({
        ok: true,
        migrationRequired: false,
        drafts: combined,
      });
    } catch (err) {
      console.error('[GET /api/admin/products/drafts]', err);
      res.status(500).json({ ok: false, error: 'Ошибка загрузки черновиков.' });
    }
  });

  app.post('/api/admin/products/save', async (req: Request, res: Response) => {
    try {
      const authCheck = await verifyStaffCaller(req, false);
      if (!authCheck.ok) {
        res.status(authCheck.status).json({ ok: false, error: authCheck.error });
        return;
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

      // 1. Strict explicit publicationStatus parsing (missing defaults to 'draft', NEVER auto-publishes)
      const parsedStatus = parseExplicitPublicationStatus(body);
      if (!parsedStatus.ok) {
        res.status(400).json({ ok: false, error: parsedStatus.error });
        return;
      }
      const publicationStatus = parsedStatus.status;

      const adminSb = resolveSupabaseAdminClient();
      if (!adminSb.ok) {
        res.status(503).json({
          ok: false,
          missingServiceRoleKey: Boolean(adminSb.missingServiceRoleKey),
          error: adminSb.error,
        });
        return;
      }

      // 2. Safe pre-migration behavior: NEVER strip V9 columns
      const schemaCheck = await checkV9SchemaReady(adminSb.client);
      if (!schemaCheck.ready) {
        res.status(503).json({
          ok: false,
          migrationRequired: true,
          missingItems: schemaCheck.missingItems,
          error:
            publicationStatus === 'published'
              ? 'Публикация заблокирована: SQL-миграция Smart Product Studio V9 ещё не применена в Supabase. Выполните миграцию 20261220_smart_product_studio_v9.sql (черновик сохранён локально).'
              : 'Серверное сохранение черновика недоступно до выполнения SQL-миграции Smart Product Studio V9 в Supabase. Черновик безопасно сохранён локально в браузере.',
        });
        return;
      }

      const existingProductId = String(body.productId || '').trim() || null;
      if (existingProductId && !UUID_RE.test(existingProductId)) {
        res.status(400).json({ ok: false, error: 'Некорректный идентификатор товара.' });
        return;
      }

      const rawOurSku = String(body.ourSku || '').trim().toUpperCase().slice(0, 40);
      const isPendingSku =
        body.skuPending === true ||
        !rawOurSku ||
        rawOurSku.startsWith('DRAFT-') ||
        rawOurSku.startsWith('TEMP-');
      if (isPendingSku && publicationStatus === 'published') {
        res.status(400).json({
          ok: false,
          code: 'sku_not_finalized',
          error:
            'Невозможно опубликовать товар без подтверждённого артикула. Обновите список артикулов каталога и повторите попытку.',
        });
        return;
      }
      const ourSku =
        rawOurSku ||
        `DRAFT-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

      let existingRow: {
        id: string;
        publication_status?: string;
        updated_at?: string | null;
        version?: number | null;
        legacy_ar_exempt?: boolean | null;
        ar_approval_status?: string | null;
      } | null = null;
      if (existingProductId) {
        const lookup = await adminSb.client
          .from('products')
          .select('id, publication_status, updated_at, version, legacy_ar_exempt, ar_approval_status')
          .eq('id', existingProductId)
          .maybeSingle();
        if (lookup.error) {
          res.status(500).json({ ok: false, error: lookup.error.message });
          return;
        }
        if (!lookup.data) {
          res.status(404).json({ ok: false, error: 'Редактируемый товар не найден в базе.' });
          return;
        }
        existingRow = lookup.data as {
          id: string;
          publication_status?: string;
          updated_at?: string | null;
          version?: number | null;
          legacy_ar_exempt?: boolean | null;
          ar_approval_status?: string | null;
        };
      }

      // Server-authoritative legacy exemption flag (NEVER read from client payload)
      const isServerLegacyArExempt = Boolean(existingRow && existingRow.legacy_ar_exempt === true);

      const expectedVersion =
        existingProductId &&
        body.productVersion !== undefined &&
        body.productVersion !== null &&
        Number.isInteger(Number(body.productVersion)) &&
        Number(body.productVersion) > 0
          ? Number(body.productVersion)
          : null;

      const expectedRevisionVersion =
        body.revisionVersion !== undefined &&
        body.revisionVersion !== null &&
        Number.isInteger(Number(body.revisionVersion)) &&
        Number(body.revisionVersion) > 0
          ? Number(body.revisionVersion)
          : null;

      // 3. SAFE PUBLISHED-PRODUCT DRAFT REVISION PATH (ATOMIC VERSION-LOCKED RPC):
      //    If the existing product is ALREADY published and staff clicks Save Draft,
      //    store pending edits ONLY in public.product_draft_revisions via
      //    save_product_draft_revision_v9 (checking BOTH base_version and revision_version).
      if (existingRow && existingRow.publication_status === 'published' && publicationStatus === 'draft') {
        const revisionPayload =
          body.draftMeta && typeof body.draftMeta === 'object'
            ? (body.draftMeta as Record<string, unknown>)
            : body;

        const revRpc = await adminSb.client.rpc('save_product_draft_revision_v9', {
          p_product_id: existingRow.id,
          p_base_version: expectedVersion,
          p_expected_revision_version: expectedRevisionVersion,
          p_revision_payload: {
            ...revisionPayload,
            productId: existingRow.id,
            isPublishedProduct: true,
            hasPendingRevision: true,
          },
          p_updated_by: authCheck.email,
        });

        if (revRpc.error || !revRpc.data) {
          if (revRpc.error && isV9MigrationMissingError(revRpc.error)) {
            res.status(503).json({
              ok: false,
              migrationRequired: true,
              error:
                'Функция save_product_draft_revision_v9 отсутствует в БД. Выполните обновлённую SQL-миграцию 20261220_smart_product_studio_v9.sql в Supabase.',
            });
            return;
          }
          const pgCode = String((revRpc.error as { code?: unknown } | null)?.code || '');
          const rawMsg = String(revRpc.error?.message || '');
          if (pgCode === '40001' || rawMsg.toLowerCase().includes('conflict')) {
            const isRevConflict = rawMsg.toLowerCase().includes('revision_conflict');
            res.status(409).json({
              ok: false,
              conflict: true,
              code: isRevConflict ? 'revision_conflict' : 'edit_conflict',
              error: isRevConflict
                ? 'Конфликт сохранения черновика: черновик изменений этого товара уже был обновлён в другой сессии. Обновите данные перед повторным сохранением.'
                : 'Конфликт сохранения: опубликованный товар был изменён в другой сессии. Обновите данные товара перед сохранением.',
            });
            return;
          }
          res.status(500).json({ ok: false, error: rawMsg || 'Ошибка сохранения черновика изменений.' });
          return;
        }

        const revData = revRpc.data as {
          base_version?: number;
          base_updated_at?: string | null;
          revision_version?: number;
          updated_at?: string | null;
        };

        res.json({
          ok: true,
          productId: existingRow.id,
          publicationStatus: 'published',
          legacyArExempt: isServerLegacyArExempt,
          savedAsRevision: true,
          productVersion: revData.base_version ?? existingRow.version ?? 1,
          revisionVersion: revData.revision_version ?? 1,
          baseUpdatedAt: revData.base_updated_at ?? existingRow.updated_at ?? null,
          revisionUpdatedAt: revData.updated_at ?? new Date().toISOString(),
          migrationRequired: false,
        });
        return;
      }

      // 4. Strict server-side publish validation + independent Supabase Storage AR byte verification
      //    Existing legacy_ar_exempt products may publish non-AR edits without AR approval;
      //    submitting approved AR runs full verification and permanently clears legacy_ar_exempt in DB.
      const attemptingApprovedAr = String(body.arApprovalStatus || '').trim() === 'approved';
      const skipArValidationForLegacy =
        publicationStatus === 'published' && isServerLegacyArExempt && !attemptingApprovedAr;

      let computedArHash = serverComputeArApprovalHash(body);
      if (publicationStatus === 'published') {
        const validation = validateStrictPublishPayload(body, {
          allowLegacyArExempt: skipArValidationForLegacy,
        });
        if (!validation.ok) {
          res.status(422).json({
            ok: false,
            error: 'Публикация отклонена: не выполнены обязательные требования.',
            issues: validation.issues,
            computedArHash: validation.computedArHash,
          });
          return;
        }

        if (!skipArValidationForLegacy) {
          const arVerify = await verifyApprovedArAssetsOnServer({
            payload: body,
            expectedSupabaseUrl: getServerSupabaseUrl(),
            allowedBuckets: getAllowedArStorageBuckets(),
            downloadObject: createTrustedStorageDownloader(adminSb.client),
          });
          if (!arVerify.ok) {
            res.status(422).json({
              ok: false,
              error: 'Публикация отклонена: AR-файлы не прошли серверную проверку подлинности и целостности.',
              issues: arVerify.issues,
              computedArHash: arVerify.computedArHash,
            });
            return;
          }
          computedArHash = arVerify.computedArHash;
        }
      }

      if (!existingProductId) {
        const dupSku = await adminSb.client
          .from('products')
          .select('id, our_sku')
          .eq('our_sku', ourSku)
          .limit(1);
        if (!dupSku.error && Array.isArray(dupSku.data) && dupSku.data.length > 0) {
          res.status(409).json({
            ok: false,
            error: `Товар с артикулом ${ourSku} уже существует.`,
          });
          return;
        }
      }

      // 5. Build durable media & strict product / private / variant payloads for atomic RPC
      const galleryUrls = Array.isArray(body.galleryImages)
        ? body.galleryImages
            .map((u) => sanitizeDurableHttpUrl(u))
            .filter((u): u is string => Boolean(u))
            .slice(0, 5)
        : [];
      const catalogImageUrl = sanitizeDurableHttpUrl(body.catalogImageUrl) || galleryUrls[0] || null;
      const sanitizedTryonPrimary = sanitizeDurableHttpUrl(body.tryonSpriteUrl);
      const sanitizedTryonLeft = sanitizeDurableHttpUrl(body.tryonSpriteLeftUrl);
      const sanitizedTryonRight = sanitizeDurableHttpUrl(body.tryonSpriteRightUrl);
      const hasAnyDurableArSprite = Boolean(
        sanitizedTryonPrimary || sanitizedTryonLeft || sanitizedTryonRight
      );

      const arStatusNormalized =
        publicationStatus === 'published'
          ? skipArValidationForLegacy
            ? hasAnyDurableArSprite
              ? 'draft'
              : 'unapproved'
            : 'approved'
          : body.arApprovalStatus === 'approved' && String(body.arApprovedHash || '').trim() === computedArHash
            ? 'approved'
            : body.arApprovalStatus === 'draft'
              ? 'draft'
              : 'unapproved';

      const productJson: Record<string, unknown> = {
        id: existingProductId,
        our_sku: ourSku,
        category: String(body.category || 'bracelet').trim().toLowerCase(),
        subgroup_slug: String(body.subgroupSlug || '').trim() || null,
        name_ua: String(body.nameUa || '').trim() || (publicationStatus === 'draft' ? ourSku : ''),
        name_ru: String(body.nameRu || '').trim() || (publicationStatus === 'draft' ? ourSku : ''),
        material_id: String(body.materialId || '').trim() || null,
        material: String(body.materialRu || '').trim() || null,
        material_ua: String(body.materialUa || '').trim() || null,
        coating_id: String(body.coatingId || '').trim() || null,
        coating: String(body.coatingRu || '').trim() || null,
        coating_ua: String(body.coatingUa || '').trim() || null,
        insert_stone_id: String(body.insertStoneId || '').trim() || null,
        insert_stone: String(body.insertStoneRu || '').trim() || null,
        insert_stone_ua: String(body.insertStoneUa || '').trim() || null,
        stone_colors: Array.isArray(body.stoneColors)
          ? body.stoneColors.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean)
          : [],
        description_ru: String(body.descriptionRu || '').trim() || null,
        description_ua: String(body.descriptionUa || '').trim() || null,
        description_ua_manual: Boolean(body.descriptionUaManual),
        description_ru_manual: Boolean(body.descriptionRuManual),
        clasp_type_id: String(body.claspTypeId || '').trim() || null,
        clasp_type: String(body.claspType || '').trim() || null,
        width_mm: toFiniteNumOrNull(body.widthMm),
        height_mm: toFiniteNumOrNull(body.heightMm),
        base_length_cm: toFiniteNumOrNull(body.baseLengthCm),
        weight_g: toFiniteNumOrNull(body.weightGrams),
        catalog_image_url: catalogImageUrl,
        gallery_images: galleryUrls,
        tryon_sprite_url: sanitizeDurableHttpUrl(body.tryonSpriteUrl),
        tryon_sprite_left_url: sanitizeDurableHttpUrl(body.tryonSpriteLeftUrl),
        tryon_sprite_right_url: sanitizeDurableHttpUrl(body.tryonSpriteRightUrl),
        ar_mirrored_confirmed: Boolean(body.arMirroredConfirmed),
        ar_calibration: body.arCalibration && typeof body.arCalibration === 'object' ? body.arCalibration : {},
        anchor_x: toFiniteNumOrNull(body.anchorX) ?? 0.5,
        anchor_y: toFiniteNumOrNull(body.anchorY) ?? 0.5,
        default_scale: toFiniteNumOrNull(body.defaultScale) ?? 1,
        base_angle_deg: toFiniteNumOrNull(body.baseAngleDeg) ?? 0,
        fit_offset_x: toFiniteNumOrNull(body.fitOffsetX) ?? 0,
        fit_offset_y: toFiniteNumOrNull(body.fitOffsetY) ?? 0,
        publication_status: publicationStatus,
        construction_type_id: String(body.constructionTypeId || '').trim() || null,
        construction_type_ua: String(body.constructionTypeUa || '').trim() || null,
        construction_type_ru: String(body.constructionTypeRu || '').trim() || null,
        fastening_type_id: String(body.fasteningTypeId || '').trim() || null,
        fastening_type_ua: String(body.fasteningTypeUa || '').trim() || null,
        fastening_type_ru: String(body.fasteningTypeRu || '').trim() || null,
        pair_config: String(body.pairConfig || '').trim() || null,
        attachment_type: String(body.attachmentType || '').trim() || null,
        pendant_includes_chain:
          typeof body.pendantIncludesChain === 'boolean' ? body.pendantIncludesChain : null,
        ring_size_mode: String(body.ringSizeMode || '').trim() || null,
        ring_sizing_standard:
          body.ringSizingStandard === 'supplier_table'
            ? 'supplier_table'
            : body.ringSizingStandard === 'standard_diameter'
              ? 'standard_diameter'
              : null,
        ring_min_diameter_mm: toFiniteNumOrNull(body.ringMinDiameterMm),
        ring_max_diameter_mm: toFiniteNumOrNull(body.ringMaxDiameterMm),
        length_adjust_mode: String(body.lengthAdjustMode || '').trim() || null,
        min_length_cm: toFiniteNumOrNull(body.minLengthCm),
        max_length_cm: toFiniteNumOrNull(body.maxLengthCm),
        fastening_positions_cm: Array.isArray(body.fasteningPositionsCm)
          ? body.fasteningPositionsCm.map(Number).filter(Number.isFinite)
          : null,
        ar_source_mode: String(body.arSourceMode || 'storefront').trim(),
        ar_approval_status: arStatusNormalized,
        ar_approved_at: arStatusNormalized === 'approved' ? new Date().toISOString() : null,
        ar_approved_hash: arStatusNormalized === 'approved' ? computedArHash : null,
      };

      const parsedPurchasePrice = toFiniteNumOrNull(body.purchasePrice);
      const validPurchasePrice =
        parsedPurchasePrice !== null && parsedPurchasePrice > 0 ? parsedPurchasePrice : null;
      const shouldUpdatePurchasePrice = !existingProductId || body.purchasePriceDirty === true;

      const privateJson: Record<string, unknown> = {
        ...(shouldUpdatePurchasePrice ? { purchase_price: validPurchasePrice } : {}),
        technical_ar_photo_url: sanitizeDurableHttpUrl(body.technicalArPhotoUrl),
        ar_approved_by: arStatusNormalized === 'approved' ? authCheck.email : null,
        ar_approval_checklist:
          body.arQualityChecklist && typeof body.arQualityChecklist === 'object'
            ? body.arQualityChecklist
            : {},
        draft_meta: body.draftMeta && typeof body.draftMeta === 'object' ? body.draftMeta : {},
      };

      const rawVariants = Array.isArray(body.variants)
        ? (body.variants as Array<Record<string, unknown>>)
        : [];
      const variantsJson = rawVariants.map((v, idx) => {
        const existingVarId =
          typeof v.dbId === 'string' && v.dbId.trim()
            ? v.dbId.trim()
            : typeof v.id === 'string' && v.id.trim()
              ? v.id.trim()
              : null;
        // Preserve authoritative DB stock_qty when editing an existing variant whose stock was NOT modified
        const stockExplicitlyUnchanged = Boolean(existingVarId) && v.stockDirty === false;
        const rawStock = stockExplicitlyUnchanged
          ? null
          : v.stockQty !== undefined
            ? v.stockQty
            : v.stock_qty;
        const parsedStock =
          rawStock !== undefined && rawStock !== null && rawStock !== '' && Number.isFinite(Number(rawStock))
            ? Math.round(Number(rawStock))
            : null;
        return {
          id: existingVarId,
          variant_size: String(v.variantSize || v.sizeValue || v.variant_size || 'Універсальний')
            .trim()
            .slice(0, 64),
          variant_sku: String(v.variantSku || v.variant_sku || `${ourSku}-${idx + 1}`)
            .trim()
            .slice(0, 64),
          retail_price: Math.max(0, Number(v.retailPrice ?? v.retail_price ?? 0) || 0),
          // Never send client reserved_qty; null stock_qty preserves authoritative DB physical stock on existing variants
          stock_qty: parsedStock,
          is_archived: Boolean(v.isArchived ?? v.is_archived),
          length_mode:
            v.lengthMode === 'extension' ||
            v.lengthMode === 'adjustable' ||
            v.length_mode === 'adjustable'
              ? 'adjustable'
              : 'fixed',
          base_length_cm: toFiniteNumOrNull(v.baseLengthCm ?? v.base_length_cm),
          extender_cm: toFiniteNumOrNull(v.extenderCm ?? v.extender_cm),
        };
      });

      // 6. Execute single atomic PostgreSQL transaction via save_product_with_variants_v9 RPC
      //    Uses EXACT integer p_expected_version (ZERO timestamp tolerance).
      const rpcRes = await adminSb.client.rpc('save_product_with_variants_v9', {
        p_product: productJson,
        p_variants: variantsJson,
        p_private: privateJson,
        p_allow_delete_variants: false,
        p_expected_version: expectedVersion,
      });

      if (rpcRes.error || !rpcRes.data) {
        if (rpcRes.error && isV9MigrationMissingError(rpcRes.error)) {
          res.status(503).json({
            ok: false,
            migrationRequired: true,
            error:
              'Функция транзакционного сохранения save_product_with_variants_v9 отсутствует в БД. Выполните обновлённую SQL-миграцию 20261220_smart_product_studio_v9.sql в Supabase.',
          });
          return;
        }
        const pgCode = String((rpcRes.error as { code?: unknown } | null)?.code || '');
        const rawMsg = String(rpcRes.error?.message || '');

        if (pgCode === '40001' || rawMsg.toLowerCase().includes('conflict:')) {
          res.status(409).json({
            ok: false,
            conflict: true,
            code: 'edit_conflict',
            error:
              'Конфликт сохранения: товар был изменён в другой сессии. Обновите данные товара перед повторным сохранением.',
          });
          return;
        }
        if (rawMsg.includes('stock_below_reserved')) {
          res.status(422).json({
            ok: false,
            code: 'stock_below_reserved',
            error:
              'Нельзя уменьшить общий остаток ниже зарезервированного количества в активных заказах. Увеличьте остаток или проверьте резервы.',
            details: rawMsg,
          });
          return;
        }

        const status =
          pgCode === '23505'
            ? 409
            : pgCode === '22023' || pgCode === '23514' || pgCode === '22P02'
              ? 422
              : 500;
        res.status(status).json({
          ok: false,
          error: rawMsg || 'Транзакция сохранения товара и вариантов отклонена БД.',
        });
        return;
      }

      const rpcPayload = rpcRes.data as {
        product_id?: string;
        publication_status?: 'draft' | 'published';
        legacy_ar_exempt?: boolean;
        version?: number;
        updated_at?: string | null;
        variants?: Array<Record<string, unknown>>;
        archived_variant_ids?: string[];
        protected_variant_ids?: string[];
      };

      res.json({
        ok: true,
        productId: String(rpcPayload.product_id || existingProductId || ''),
        publicationStatus: rpcPayload.publication_status || publicationStatus,
        legacyArExempt: Boolean(rpcPayload.legacy_ar_exempt === true),
        arApprovalStatus: arStatusNormalized,
        savedAsRevision: false,
        productVersion: Number(rpcPayload.version) || 1,
        revisionVersion: null,
        updatedAt: rpcPayload.updated_at || null,
        computedArHash,
        variants: Array.isArray(rpcPayload.variants) ? rpcPayload.variants : [],
        archivedVariantIds: Array.isArray(rpcPayload.archived_variant_ids)
          ? rpcPayload.archived_variant_ids
          : [],
        migrationRequired: false,
      });
    } catch (err) {
      console.error('[POST /api/admin/products/save]', err);
      res.status(500).json({ ok: false, error: 'Ошибка сохранения товара.' });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found. Run npm run build.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`LoveLook server running on http://0.0.0.0:${port}`);
  });
}

void startServer();
