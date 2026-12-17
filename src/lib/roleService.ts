import { buildStaffAuthHeaders } from './adminSession';
import { auth } from './firebase';
import { ADMIN_EMAIL } from './firestoreService';
import { UserRole } from '../types/jewelry';

export interface StaffRoleRecord {
  id: string;
  userId: string | null;
  email: string;
  role: UserRole;
  displayName: string;
  createdAt: string;
  updatedAt: string;
}

const VALID_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeRoleEmail(email: string | null | undefined): string {
  return String(email || '').trim().toLowerCase();
}

export function isValidRoleEmail(email: string): boolean {
  const normalized = normalizeRoleEmail(email);
  return (
    normalized.length >= 5 &&
    normalized.length <= 254 &&
    VALID_EMAIL_REGEX.test(normalized)
  );
}

export function parseUserRole(raw: unknown): UserRole {
  const value = String(raw || '').trim().toLowerCase();
  if (value === 'admin') return 'admin';
  if (value === 'manager') return 'manager';
  return 'customer';
}

/**
 * Resolves the effective RBAC role ('admin' | 'manager' | 'customer') via
 * the backend `/api/auth/role` endpoint using a verified Firebase ID Token.
 * Never queries `supabase.from('user_roles')` directly under the browser `anon` role.
 */
export async function resolveUserRole(params: {
  email: string | null | undefined;
  emailVerified: boolean;
  isFirestoreAdmin: boolean;
}): Promise<UserRole> {
  if (params.isFirestoreAdmin) {
    return 'admin';
  }

  const normalizedEmail = normalizeRoleEmail(params.email);
  if (!normalizedEmail || !params.emailVerified) {
    return 'customer';
  }

  try {
    const currentUser = auth.currentUser;
    if (!currentUser) return 'customer';
    const idToken = await currentUser.getIdToken();
    if (!idToken) return 'customer';

    const resp = await fetch('/api/auth/role', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    if (!resp.ok) {
      return 'customer';
    }

    const payload = (await resp.json()) as {
      ok?: boolean;
      role?: unknown;
    };
    if (payload?.ok && payload.role) {
      return parseUserRole(payload.role);
    }
  } catch {
    // Offline or transient network error — fail closed to least privilege
  }

  return 'customer';
}

export async function fetchStaffRoles(): Promise<{
  roles: StaffRoleRecord[];
  tableMissing: boolean;
  missingServiceRoleKey?: boolean;
  error?: string;
}> {
  try {
    const headers = await buildStaffAuthHeaders();
    const resp = await fetch('/api/admin/roles', {
      method: 'GET',
      headers,
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      roles?: StaffRoleRecord[];
      tableMissing?: boolean;
      missingServiceRoleKey?: boolean;
      error?: string;
    };

    if (!resp.ok || !payload.ok) {
      return {
        roles: [],
        tableMissing: Boolean(payload.tableMissing),
        missingServiceRoleKey: Boolean(payload.missingServiceRoleKey),
        error:
          payload.error ||
          `Не удалось загрузить список ролей (HTTP ${resp.status}).`,
      };
    }

    return {
      roles: Array.isArray(payload.roles) ? payload.roles : [],
      tableMissing: Boolean(payload.tableMissing),
      missingServiceRoleKey: false,
    };
  } catch {
    return {
      roles: [],
      tableMissing: false,
      error: 'Не удалось связаться с сервером для загрузки списка ролей.',
    };
  }
}

export async function upsertStaffRole(params: {
  email: string;
  role: 'manager' | 'admin';
  displayName?: string;
}): Promise<{ ok: boolean; missingServiceRoleKey?: boolean; error?: string }> {
  const normalizedEmail = normalizeRoleEmail(params.email);
  if (!isValidRoleEmail(normalizedEmail)) {
    return {
      ok: false,
      error: 'Укажите корректный email (например, manager@gmail.com).',
    };
  }

  const safeRole: 'manager' | 'admin' =
    params.role === 'admin' ? 'admin' : 'manager';
  const safeDisplayName = String(params.displayName || '').trim().slice(0, 80);

  if (normalizedEmail === ADMIN_EMAIL.toLowerCase() && safeRole !== 'admin') {
    return {
      ok: false,
      error: 'Нельзя понизить роль основного владельца магазина.',
    };
  }

  try {
    const headers = await buildStaffAuthHeaders();
    const resp = await fetch('/api/admin/roles', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        email: normalizedEmail,
        role: safeRole,
        displayName: safeDisplayName,
      }),
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      missingServiceRoleKey?: boolean;
      error?: string;
    };

    if (!resp.ok || !payload.ok) {
      return {
        ok: false,
        missingServiceRoleKey: Boolean(payload.missingServiceRoleKey),
        error: payload.error || `Не удалось сохранить роль (HTTP ${resp.status}).`,
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Не удалось связаться с сервером для сохранения роли.',
    };
  }
}

export async function removeStaffRole(params: {
  email: string;
  currentAdminEmail?: string | null;
}): Promise<{ ok: boolean; missingServiceRoleKey?: boolean; error?: string }> {
  const normalizedEmail = normalizeRoleEmail(params.email);
  const currentAdmin = normalizeRoleEmail(params.currentAdminEmail);

  if (!normalizedEmail) {
    return { ok: false, error: 'Не указан email.' };
  }
  if (normalizedEmail === ADMIN_EMAIL.toLowerCase()) {
    return { ok: false, error: 'Нельзя удалить доступ основного владельца.' };
  }
  if (currentAdmin && normalizedEmail === currentAdmin) {
    return {
      ok: false,
      error: 'Нельзя удалить собственный аккаунт администратора.',
    };
  }

  try {
    const headers = await buildStaffAuthHeaders();
    const resp = await fetch('/api/admin/roles', {
      method: 'DELETE',
      headers,
      body: JSON.stringify({ email: normalizedEmail }),
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      missingServiceRoleKey?: boolean;
      error?: string;
    };

    if (!resp.ok || !payload.ok) {
      return {
        ok: false,
        missingServiceRoleKey: Boolean(payload.missingServiceRoleKey),
        error: payload.error || `Не удалось удалить роль (HTTP ${resp.status}).`,
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'Не удалось связаться с сервером для удаления роли.',
    };
  }
}
