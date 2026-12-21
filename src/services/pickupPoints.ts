import { buildStaffAuthHeaders } from '../lib/adminSession';
import { supabase } from '../lib/supabase';
import { AppLanguage } from '../types/jewelry';

export interface PickupPointRecord {
  id: string;
  name_ua: string;
  name_ru: string;
  city_ua: string;
  city_ru: string;
  address_ua: string;
  address_ru: string;
  schedule_ua: string | null;
  schedule_ru: string | null;
  phone: string | null;
  is_active: boolean;
  sort_order: number;
  created_at: string;
}

export interface PickupPointInput {
  name_ua: string;
  name_ru: string;
  city_ua: string;
  city_ru: string;
  address_ua: string;
  address_ru: string;
  schedule_ua?: string | null;
  schedule_ru?: string | null;
  phone?: string | null;
  is_active: boolean;
  sort_order?: number;
}

function normalizePickupRow(row: Record<string, unknown>): PickupPointRecord {
  return {
    id: String(row.id ?? ''),
    name_ua: String(row.name_ua ?? '').trim(),
    name_ru: String(row.name_ru ?? '').trim(),
    city_ua: String(row.city_ua ?? '').trim(),
    city_ru: String(row.city_ru ?? '').trim(),
    address_ua: String(row.address_ua ?? '').trim(),
    address_ru: String(row.address_ru ?? '').trim(),
    schedule_ua: row.schedule_ua ? String(row.schedule_ua).trim() : null,
    schedule_ru: row.schedule_ru ? String(row.schedule_ru).trim() : null,
    phone: row.phone ? String(row.phone).trim() : null,
    is_active: row.is_active !== false,
    sort_order: Number.isFinite(Number(row.sort_order))
      ? Math.round(Number(row.sort_order))
      : 0,
    created_at: String(row.created_at ?? ''),
  };
}

export function getLocalizedPickupPoint(
  point: PickupPointRecord,
  lang: AppLanguage
): {
  name: string;
  city: string;
  address: string;
  schedule: string;
  phone: string;
  summary: string;
} {
  const isUa = lang === 'UA';
  const name = (isUa ? point.name_ua || point.name_ru : point.name_ru || point.name_ua).trim();
  const city = (isUa ? point.city_ua || point.city_ru : point.city_ru || point.city_ua).trim();
  const address = (
    isUa ? point.address_ua || point.address_ru : point.address_ru || point.address_ua
  ).trim();
  const schedule = (
    isUa
      ? point.schedule_ua || point.schedule_ru || ''
      : point.schedule_ru || point.schedule_ua || ''
  ).trim();
  const phone = (point.phone || '').trim();
  const locationPart = [city, address].filter(Boolean).join(', ');
  const summary = name && locationPart ? `${name} — ${locationPart}` : name || locationPart;
  return { name, city, address, schedule, phone, summary };
}

function isMissingTableErr(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '').toUpperCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

/**
 * Public storefront query: fetches ONLY active pickup points (enforced by RLS).
 */
export async function fetchActivePickupPoints(): Promise<PickupPointRecord[]> {
  try {
    const { data, error } = await supabase
      .from('pickup_points')
      .select(
        'id, name_ua, name_ru, city_ua, city_ru, address_ua, address_ru, schedule_ua, schedule_ru, phone, is_active, sort_order, created_at'
      )
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (error || !Array.isArray(data)) {
      return [];
    }
    return data.map((row) => normalizePickupRow(row as Record<string, unknown>));
  } catch {
    return [];
  }
}

export async function fetchAdminPickupPoints(): Promise<{
  points: PickupPointRecord[];
  tableMissing: boolean;
  missingServiceRoleKey?: boolean;
  error?: string;
}> {
  try {
    const headers = await buildStaffAuthHeaders();
    const resp = await fetch('/api/admin/pickup-points', {
      method: 'GET',
      headers,
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      points?: Array<Record<string, unknown>>;
      tableMissing?: boolean;
      missingServiceRoleKey?: boolean;
      error?: string;
    };

    if (payload.missingServiceRoleKey) {
      // Fallback only if browser has an authenticated Supabase session (RLS enforces admin)
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        const { data, error } = await supabase
          .from('pickup_points')
          .select(
            'id, name_ua, name_ru, city_ua, city_ru, address_ua, address_ru, schedule_ua, schedule_ru, phone, is_active, sort_order, created_at'
          )
          .order('sort_order', { ascending: true })
          .order('created_at', { ascending: true });

        if (!error) {
          return {
            points: (data || []).map((row) =>
              normalizePickupRow(row as Record<string, unknown>)
            ),
            tableMissing: false,
            missingServiceRoleKey: false,
          };
        }
        if (isMissingTableErr(error)) {
          return { points: [], tableMissing: true, missingServiceRoleKey: false };
        }
      }
      return {
        points: [],
        tableMissing: false,
        missingServiceRoleKey: true,
        error: payload.error,
      };
    }

    if (!resp.ok || !payload.ok) {
      return {
        points: [],
        tableMissing: Boolean(payload.tableMissing),
        error: payload.error || `HTTP ${resp.status}`,
      };
    }

    return {
      points: Array.isArray(payload.points)
        ? payload.points.map(normalizePickupRow)
        : [],
      tableMissing: Boolean(payload.tableMissing),
    };
  } catch {
    return {
      points: [],
      tableMissing: false,
      error: 'Не удалось связаться с сервером для загрузки точек самовывоза.',
    };
  }
}

export async function createAdminPickupPoint(input: PickupPointInput): Promise<{
  ok: boolean;
  point?: PickupPointRecord;
  tableMissing?: boolean;
  missingServiceRoleKey?: boolean;
  error?: string;
}> {
  try {
    const headers = await buildStaffAuthHeaders();
    const resp = await fetch('/api/admin/pickup-points', {
      method: 'POST',
      headers,
      body: JSON.stringify(input),
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      point?: Record<string, unknown>;
      tableMissing?: boolean;
      missingServiceRoleKey?: boolean;
      error?: string;
    };

    if (payload.missingServiceRoleKey) {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        const { data, error } = await supabase
          .from('pickup_points')
          .insert({
            name_ua: input.name_ua.trim(),
            name_ru: input.name_ru.trim(),
            city_ua: input.city_ua.trim(),
            city_ru: input.city_ru.trim(),
            address_ua: input.address_ua.trim(),
            address_ru: input.address_ru.trim(),
            schedule_ua: input.schedule_ua?.trim() || null,
            schedule_ru: input.schedule_ru?.trim() || null,
            phone: input.phone?.trim() || null,
            is_active: Boolean(input.is_active),
            sort_order: Number.isFinite(Number(input.sort_order))
              ? Math.round(Number(input.sort_order))
              : 0,
          })
          .select('*')
          .single();

        if (!error && data) {
          return { ok: true, point: normalizePickupRow(data as Record<string, unknown>) };
        }
        return {
          ok: false,
          tableMissing: isMissingTableErr(error),
          error: error?.message || 'Ошибка сохранения точки самовывоза.',
        };
      }
      return { ok: false, missingServiceRoleKey: true, error: payload.error };
    }

    if (!resp.ok || !payload.ok) {
      return {
        ok: false,
        tableMissing: Boolean(payload.tableMissing),
        error: payload.error || `HTTP ${resp.status}`,
      };
    }

    return {
      ok: true,
      point: payload.point ? normalizePickupRow(payload.point) : undefined,
    };
  } catch {
    return { ok: false, error: 'Ошибка сети при создании точки самовывоза.' };
  }
}

export async function updateAdminPickupPoint(
  id: string,
  patch: Partial<PickupPointInput>
): Promise<{
  ok: boolean;
  point?: PickupPointRecord;
  missingServiceRoleKey?: boolean;
  error?: string;
}> {
  try {
    const headers = await buildStaffAuthHeaders();
    const resp = await fetch(`/api/admin/pickup-points/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(patch),
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      point?: Record<string, unknown>;
      missingServiceRoleKey?: boolean;
      error?: string;
    };

    if (payload.missingServiceRoleKey) {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        const dbPatch: Record<string, unknown> = {};
        if (patch.name_ua !== undefined) dbPatch.name_ua = patch.name_ua.trim();
        if (patch.name_ru !== undefined) dbPatch.name_ru = patch.name_ru.trim();
        if (patch.city_ua !== undefined) dbPatch.city_ua = patch.city_ua.trim();
        if (patch.city_ru !== undefined) dbPatch.city_ru = patch.city_ru.trim();
        if (patch.address_ua !== undefined) dbPatch.address_ua = patch.address_ua.trim();
        if (patch.address_ru !== undefined) dbPatch.address_ru = patch.address_ru.trim();
        if (patch.schedule_ua !== undefined) dbPatch.schedule_ua = patch.schedule_ua?.trim() || null;
        if (patch.schedule_ru !== undefined) dbPatch.schedule_ru = patch.schedule_ru?.trim() || null;
        if (patch.phone !== undefined) dbPatch.phone = patch.phone?.trim() || null;
        if (patch.is_active !== undefined) dbPatch.is_active = Boolean(patch.is_active);
        if (patch.sort_order !== undefined) {
          dbPatch.sort_order = Number.isFinite(Number(patch.sort_order))
            ? Math.round(Number(patch.sort_order))
            : 0;
        }
        const { data, error } = await supabase
          .from('pickup_points')
          .update(dbPatch)
          .eq('id', id)
          .select('*')
          .single();

        if (!error && data) {
          return { ok: true, point: normalizePickupRow(data as Record<string, unknown>) };
        }
        return { ok: false, error: error?.message || 'Ошибка обновления.' };
      }
      return { ok: false, missingServiceRoleKey: true, error: payload.error };
    }

    if (!resp.ok || !payload.ok) {
      return {
        ok: false,
        error: payload.error || `HTTP ${resp.status}`,
      };
    }

    return {
      ok: true,
      point: payload.point ? normalizePickupRow(payload.point) : undefined,
    };
  } catch {
    return { ok: false, error: 'Ошибка сети при обновлении точки самовывоза.' };
  }
}

export async function deleteAdminPickupPoint(id: string): Promise<{
  ok: boolean;
  missingServiceRoleKey?: boolean;
  error?: string;
}> {
  try {
    const headers = await buildStaffAuthHeaders();
    const resp = await fetch(`/api/admin/pickup-points/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers,
    });
    const payload = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      missingServiceRoleKey?: boolean;
      error?: string;
    };

    if (payload.missingServiceRoleKey) {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        const { error } = await supabase.from('pickup_points').delete().eq('id', id);
        if (!error) return { ok: true };
        return { ok: false, error: error.message };
      }
      return { ok: false, missingServiceRoleKey: true, error: payload.error };
    }

    if (!resp.ok || !payload.ok) {
      return {
        ok: false,
        error: payload.error || `HTTP ${resp.status}`,
      };
    }

    return { ok: true };
  } catch {
    return { ok: false, error: 'Ошибка сети при удалении точки самовывоза.' };
  }
}
