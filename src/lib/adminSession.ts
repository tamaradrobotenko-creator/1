import { auth } from './firebase';

const PANEL_SESSION_STORAGE_KEY = 'lovelook_staff_panel_session_v2';

interface StoredPanelSession {
  uid: string;
  token: string;
  expiresAt: number;
}

export function clearPanelSessionToken(): void {
  try {
    sessionStorage.removeItem(PANEL_SESSION_STORAGE_KEY);
    // Clean up legacy PIN flag if present
    sessionStorage.removeItem('lovelook_admin_pin_unlocked');
  } catch {
    // ignore storage errors
  }
}

export function savePanelSessionToken(
  uid: string,
  token: string,
  expiresAt: number
): void {
  if (!uid || !token) return;
  try {
    const payload: StoredPanelSession = { uid, token, expiresAt };
    sessionStorage.setItem(PANEL_SESSION_STORAGE_KEY, JSON.stringify(payload));
    window.dispatchEvent(new Event('lovelook-history'));
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredPanelSessionToken(
  uid: string | null | undefined
): string | null {
  if (!uid) return null;
  try {
    const raw = sessionStorage.getItem(PANEL_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPanelSession>;
    if (
      !parsed ||
      parsed.uid !== uid ||
      typeof parsed.token !== 'string' ||
      !parsed.token ||
      typeof parsed.expiresAt !== 'number' ||
      parsed.expiresAt <= Date.now()
    ) {
      clearPanelSessionToken();
      return null;
    }
    return parsed.token;
  } catch {
    clearPanelSessionToken();
    return null;
  }
}

export async function buildStaffAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  try {
    const currentUser = auth.currentUser;
    if (currentUser) {
      const idToken = await currentUser.getIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }
      const panelToken = getStoredPanelSessionToken(currentUser.uid);
      if (panelToken) {
        headers['x-panel-session'] = panelToken;
      }
    }
  } catch {
    // ignore token retrieval error
  }

  return headers;
}

export interface VerifyPasswordResult {
  ok: boolean;
  invalidPassword?: boolean;
  rateLimited?: boolean;
  retryAfterSec?: number;
  notConfigured?: boolean;
  forbidden?: boolean;
  networkError?: boolean;
}

export async function verifyAdminPasswordOnServer(
  password: string,
  uid: string
): Promise<VerifyPasswordResult> {
  const trimmed = password.trim();
  if (!trimmed) {
    return { ok: false, invalidPassword: true };
  }

  try {
    const currentUser = auth.currentUser;
    if (!currentUser || currentUser.uid !== uid) {
      return { ok: false, forbidden: true };
    }

    const idToken = await currentUser.getIdToken();
    const resp = await fetch('/api/admin/verify-password', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ password: trimmed }),
    });

    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      sessionToken?: string;
      expiresAt?: number;
      invalidPassword?: boolean;
      rateLimited?: boolean;
      retryAfterSec?: number;
      notConfigured?: boolean;
      forbidden?: boolean;
    };

    if (resp.ok && data.ok && data.sessionToken && data.expiresAt) {
      savePanelSessionToken(uid, data.sessionToken, data.expiresAt);
      return { ok: true };
    }

    if (data.notConfigured || resp.status === 503) {
      return { ok: false, notConfigured: true };
    }
    if (data.rateLimited || resp.status === 429) {
      return {
        ok: false,
        rateLimited: true,
        retryAfterSec: data.retryAfterSec,
      };
    }
    if (data.forbidden || resp.status === 403) {
      return { ok: false, forbidden: true };
    }

    return { ok: false, invalidPassword: true };
  } catch {
    return { ok: false, networkError: true };
  }
}

export async function verifyStoredPanelSessionOnServer(
  uid: string | null | undefined
): Promise<boolean> {
  if (!uid) return false;
  const stored = getStoredPanelSessionToken(uid);
  if (!stored) return false;

  try {
    const headers = await buildStaffAuthHeaders();
    if (!headers.Authorization || !headers['x-panel-session']) {
      return false;
    }
    const resp = await fetch('/api/admin/verify-session', {
      method: 'GET',
      headers,
    });
    if (!resp.ok) {
      clearPanelSessionToken();
      return false;
    }
    const data = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      valid?: boolean;
    };
    if (!data.valid) {
      clearPanelSessionToken();
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
