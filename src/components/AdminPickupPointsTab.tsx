import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Code2,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import { PICKUP_POINTS_SQL_MIGRATION } from '../lib/pickupPointsSqlScript';
import {
  createAdminPickupPoint,
  deleteAdminPickupPoint,
  fetchAdminPickupPoints,
  PickupPointRecord,
  updateAdminPickupPoint,
} from '../services/pickupPoints';
import { AppLanguage } from '../types/jewelry';

interface AdminPickupPointsTabProps {
  lang: AppLanguage;
}

interface PickupFormState {
  nameUa: string;
  nameRu: string;
  cityUa: string;
  cityRu: string;
  addressUa: string;
  addressRu: string;
  scheduleUa: string;
  scheduleRu: string;
  phone: string;
  isActive: boolean;
  sortOrder: string;
}

const EMPTY_FORM: PickupFormState = {
  nameUa: '',
  nameRu: '',
  cityUa: '',
  cityRu: '',
  addressUa: '',
  addressRu: '',
  scheduleUa: '',
  scheduleRu: '',
  phone: '',
  isActive: true,
  sortOrder: '0',
};

export const AdminPickupPointsTab: React.FC<AdminPickupPointsTabProps> = ({
  lang,
}) => {
  const isUa = lang === 'UA';
  const [points, setPoints] = useState<PickupPointRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [missingServiceKey, setMissingServiceKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<PickupFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const loadPoints = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchAdminPickupPoints();
    setPoints(res.points);
    setTableMissing(res.tableMissing);
    setMissingServiceKey(Boolean(res.missingServiceRoleKey));
    if (res.error && !res.missingServiceRoleKey) {
      setError(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadPoints();
  }, [loadPoints]);

  const startCreate = () => {
    setEditingId(null);
    setForm({
      ...EMPTY_FORM,
      sortOrder: String(points.length * 10),
    });
    setFormOpen(true);
    setError(null);
    setFeedback(null);
  };

  const startEdit = (point: PickupPointRecord) => {
    setEditingId(point.id);
    setForm({
      nameUa: point.name_ua,
      nameRu: point.name_ru,
      cityUa: point.city_ua,
      cityRu: point.city_ru,
      addressUa: point.address_ua,
      addressRu: point.address_ru,
      scheduleUa: point.schedule_ua ?? '',
      scheduleRu: point.schedule_ru ?? '',
      phone: point.phone ?? '',
      isActive: point.is_active,
      sortOrder: String(point.sort_order ?? 0),
    });
    setFormOpen(true);
    setConfirmDeleteId(null);
    setError(null);
    setFeedback(null);
  };

  const cancelForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    const nameUa = form.nameUa.trim() || form.nameRu.trim();
    const nameRu = form.nameRu.trim() || form.nameUa.trim();
    const cityUa = form.cityUa.trim() || form.cityRu.trim();
    const cityRu = form.cityRu.trim() || form.cityUa.trim();
    const addressUa = form.addressUa.trim() || form.addressRu.trim();
    const addressRu = form.addressRu.trim() || form.addressUa.trim();

    if (!nameUa || !cityUa || !addressUa) {
      setError(
        isUa
          ? 'Заповніть назву, місто та точну адресу точки самовивозу.'
          : 'Заполните название, город и точный адрес точки самовывоза.'
      );
      return;
    }

    const parsedSort = Number(form.sortOrder);
    const sortOrder = Number.isFinite(parsedSort) ? Math.round(parsedSort) : 0;

    setSaving(true);
    const payload = {
      name_ua: nameUa,
      name_ru: nameRu,
      city_ua: cityUa,
      city_ru: cityRu,
      address_ua: addressUa,
      address_ru: addressRu,
      schedule_ua: form.scheduleUa.trim() || null,
      schedule_ru: form.scheduleRu.trim() || null,
      phone: form.phone.trim() || null,
      is_active: form.isActive,
      sort_order: sortOrder,
    };

    const res = editingId
      ? await updateAdminPickupPoint(editingId, payload)
      : await createAdminPickupPoint(payload);

    setSaving(false);

    if (!res.ok) {
      if (res.missingServiceRoleKey) {
        setMissingServiceKey(true);
      } else {
        if ('tableMissing' in res && res.tableMissing) setTableMissing(true);
        setError(
          res.error ||
            (isUa
              ? 'Не вдалося зберегти точку самовивозу.'
              : 'Не удалось сохранить точку самовывоза.')
        );
      }
      return;
    }

    setFeedback(
      editingId
        ? isUa
          ? 'Точку самовивозу оновлено.'
          : 'Точка самовывоза обновлена.'
        : isUa
          ? 'Нову точку самовивозу додано.'
          : 'Новая точка самовывоза добавлена.'
    );
    cancelForm();
    await loadPoints();
  };

  const handleToggleActive = async (point: PickupPointRecord) => {
    setTogglingId(point.id);
    setError(null);
    setFeedback(null);
    const nextActive = !point.is_active;
    const res = await updateAdminPickupPoint(point.id, { is_active: nextActive });
    setTogglingId(null);

    if (!res.ok) {
      if (res.missingServiceRoleKey) {
        setMissingServiceKey(true);
      } else {
        setError(
          res.error ||
            (isUa
              ? 'Не вдалося змінити статус точки.'
              : 'Не удалось изменить статус точки.')
        );
      }
      return;
    }

    setPoints((prev) =>
      prev.map((p) => (p.id === point.id ? { ...p, is_active: nextActive } : p))
    );
    setFeedback(
      nextActive
        ? isUa
          ? 'Точку активовано та показано покупцям.'
          : 'Точка активирована и показана покупателям.'
        : isUa
          ? 'Точку приховано з оформлення замовлення.'
          : 'Точка скрыта из оформления заказа.'
    );
  };

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    setError(null);
    setFeedback(null);
    const res = await deleteAdminPickupPoint(id);
    setDeletingId(null);
    setConfirmDeleteId(null);

    if (!res.ok) {
      if (res.missingServiceRoleKey) {
        setMissingServiceKey(true);
      } else {
        setError(
          res.error ||
            (isUa
              ? 'Не вдалося видалити точку самовивозу.'
              : 'Не удалось удалить точку самовывоза.')
        );
      }
      return;
    }

    if (editingId === id) {
      cancelForm();
    }
    setPoints((prev) => prev.filter((p) => p.id !== id));
    setFeedback(
      isUa ? 'Точку самовивозу видалено.' : 'Точка самовывоза удалена.'
    );
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(PICKUP_POINTS_SQL_MIGRATION);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      setError(
        isUa
          ? 'Не вдалося скопіювати SQL. Виділіть текст вручну.'
          : 'Не удалось скопировать SQL. Выделите текст вручную.'
      );
    }
  };

  const activeCount = points.filter((p) => p.is_active).length;
  const hiddenCount = points.length - activeCount;

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div className="rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 sm:p-5 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#F5F2EC] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#E5C158]" />
              <span>
                {isUa ? 'Точки самовивозу' : 'Точки самовывоза'}
              </span>
            </h2>
            <p className="text-xs text-neutral-400 leading-relaxed max-w-2xl">
              {isUa
                ? 'Керуйте офлайн-бутиками та пунктами видачі. Покупці під час оформлення замовлення бачать лише активні точки.'
                : 'Управляйте офлайн-бутиками и пунктами выдачи. Покупатели при оформлении заказа видят только активные точки.'}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void loadPoints()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-[#1E1E26] border border-[#2E2D38] text-xs text-neutral-200 hover:border-[#E5C158]/60 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{isUa ? 'Оновити' : 'Обновить'}</span>
            </button>

            <button
              type="button"
              onClick={startCreate}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isUa ? 'Додати точку' : 'Добавить точку'}</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="px-2.5 py-1 rounded-full bg-[#111116] border border-[#272631] text-neutral-300 tabular-nums">
            {isUa ? 'Усього:' : 'Всего:'} <strong className="text-white">{points.length}</strong>
          </span>
          <span className="px-2.5 py-1 rounded-full bg-emerald-950/50 border border-emerald-500/35 text-emerald-300 tabular-nums">
            {isUa ? 'Активні:' : 'Активные:'} <strong>{activeCount}</strong>
          </span>
          <span className="px-2.5 py-1 rounded-full bg-neutral-900 border border-[#2E2D38] text-neutral-400 tabular-nums">
            {isUa ? 'Приховані:' : 'Скрытые:'} <strong>{hiddenCount}</strong>
          </span>
        </div>
      </div>

      {/* Missing Service Key Banner */}
      {missingServiceKey && (
        <div className="rounded-2xl bg-amber-950/35 border border-amber-500/40 p-4 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">
              {isUa
                ? 'Потрібно додати серверний ключ SUPABASE_SERVICE_ROLE_KEY'
                : 'Нужно добавить серверный ключ SUPABASE_SERVICE_ROLE_KEY'}
            </p>
            <p className="text-amber-200/85 leading-relaxed">
              {isUa
                ? 'Додайте секрет SUPABASE_SERVICE_ROLE_KEY у Settings → Secrets сервера, щоб адмін-панель могла безпечно керувати таблицею pickup_points у Supabase.'
                : 'Добавьте секрет SUPABASE_SERVICE_ROLE_KEY в Settings → Secrets сервера, чтобы админ-панель могла безопасно управлять таблицей pickup_points в Supabase.'}
            </p>
          </div>
        </div>
      )}

      {/* Missing Table Warning + One-Click SQL Copy */}
      {tableMissing && (
        <div className="rounded-2xl bg-amber-950/35 border border-amber-500/40 p-4 text-xs text-amber-200 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">
                {isUa
                  ? 'Таблиця pickup_points у Supabase ще не створена'
                  : 'Таблица pickup_points в Supabase ещё не создана'}
              </p>
              <p className="text-amber-200/80 leading-relaxed">
                {isUa
                  ? 'Скопіюйте SQL-міграцію нижче та виконайте її у Supabase Dashboard → SQL Editor.'
                  : 'Скопируйте SQL-миграцию ниже и выполните её в Supabase Dashboard → SQL Editor.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopySql()}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#E5C158] text-[#14120E] text-xs font-semibold"
            >
              {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>
                {copiedSql
                  ? isUa
                    ? 'Скопійовано'
                    : 'Скопировано'
                  : isUa
                    ? 'Копіювати SQL'
                    : 'Копировать SQL'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowSql((v) => !v)}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#1E1E26] border border-[#2E2D38] text-xs text-neutral-200"
            >
              <Code2 className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>
                {showSql
                  ? isUa
                    ? 'Сховати SQL'
                    : 'Скрыть SQL'
                  : isUa
                    ? 'Показати SQL'
                    : 'Показать SQL'}
              </span>
            </button>
          </div>
          {showSql && (
            <pre className="p-3 rounded-xl bg-[#0D0D11] border border-[#2B2A34] text-[11px] text-neutral-300 overflow-x-auto max-h-64">
              {PICKUP_POINTS_SQL_MIGRATION}
            </pre>
          )}
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-950/45 border border-rose-500/45 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {feedback && (
        <div className="rounded-xl bg-emerald-950/45 border border-emerald-500/45 px-4 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Add / Edit Form */}
      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-[#16161C] border border-[#E5C158]/40 p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#F5F2EC]">
              {editingId
                ? isUa
                  ? 'Редагувати точку самовивозу'
                  : 'Редактировать точку самовывоза'
                : isUa
                  ? 'Нова точка самовивозу'
                  : 'Новая точка самовывоза'}
            </h3>
            <button
              type="button"
              onClick={cancelForm}
              className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-white hover:bg-white/5"
              aria-label={isUa ? 'Закрити' : 'Закрыть'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-[11px] text-neutral-300">
                {isUa ? 'Назва (UA) *' : 'Название (UA) *'}
              </span>
              <input
                type="text"
                required={!form.nameRu.trim()}
                value={form.nameUa}
                onChange={(e) => setForm((f) => ({ ...f, nameUa: e.target.value }))}
                placeholder={isUa ? 'Бутік LoveLook Центр' : 'Бутік LoveLook Центр'}
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-neutral-300">
                {isUa ? 'Назва (RU) *' : 'Название (RU) *'}
              </span>
              <input
                type="text"
                required={!form.nameUa.trim()}
                value={form.nameRu}
                onChange={(e) => setForm((f) => ({ ...f, nameRu: e.target.value }))}
                placeholder="Бутик LoveLook Центр"
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-neutral-300">
                {isUa ? 'Місто (UA) *' : 'Город (UA) *'}
              </span>
              <input
                type="text"
                required={!form.cityRu.trim()}
                value={form.cityUa}
                onChange={(e) => setForm((f) => ({ ...f, cityUa: e.target.value }))}
                placeholder="Київ"
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-neutral-300">
                {isUa ? 'Місто (RU) *' : 'Город (RU) *'}
              </span>
              <input
                type="text"
                required={!form.cityUa.trim()}
                value={form.cityRu}
                onChange={(e) => setForm((f) => ({ ...f, cityRu: e.target.value }))}
                placeholder="Киев"
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-neutral-300">
                {isUa ? 'Точна адреса / вулиця (UA) *' : 'Точный адрес / улица (UA) *'}
              </span>
              <input
                type="text"
                required={!form.addressRu.trim()}
                value={form.addressUa}
                onChange={(e) => setForm((f) => ({ ...f, addressUa: e.target.value }))}
                placeholder="вул. Хрещатик, 15, ТЦ «Центр»"
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-neutral-300">
                {isUa ? 'Точна адреса / вулиця (RU) *' : 'Точный адрес / улица (RU) *'}
              </span>
              <input
                type="text"
                required={!form.addressUa.trim()}
                value={form.addressRu}
                onChange={(e) => setForm((f) => ({ ...f, addressRu: e.target.value }))}
                placeholder="ул. Крещатик, 15, ТЦ «Центр»"
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-neutral-300">
                {isUa ? 'Графік роботи (UA, необовʼязково)' : 'График работы (UA, необязательно)'}
              </span>
              <input
                type="text"
                value={form.scheduleUa}
                onChange={(e) => setForm((f) => ({ ...f, scheduleUa: e.target.value }))}
                placeholder="Пн–Нд: 10:00–20:00"
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-neutral-300">
                {isUa ? 'Графік роботи (RU, необовʼязково)' : 'График работы (RU, необязательно)'}
              </span>
              <input
                type="text"
                value={form.scheduleRu}
                onChange={(e) => setForm((f) => ({ ...f, scheduleRu: e.target.value }))}
                placeholder="Пн–Вс: 10:00–20:00"
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-neutral-300">
                {isUa
                  ? 'Телефон або примітка для звʼязку (необовʼязково)'
                  : 'Телефон или заметка для связи (необязательно)'}
              </span>
              <input
                type="text"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+380 67 123 45 67"
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-[11px] text-neutral-300">
                {isUa ? 'Порядок сортування (необовʼязково)' : 'Порядок сортировки (необязательно)'}
              </span>
              <input
                type="number"
                value={form.sortOrder}
                onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))}
                className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] tabular-nums focus:outline-none focus:border-[#E5C158]"
              />
            </label>
          </div>

          <label className="inline-flex items-center gap-2.5 cursor-pointer select-none pt-1">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
              className="w-4 h-4 accent-[#E5C158] rounded"
            />
            <span className="text-xs text-[#F5F2EC]">
              {isUa
                ? 'Активна точка (показувати покупцям при оформленні замовлення)'
                : 'Активная точка (показывать покупателям при оформлении заказа)'}
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#2B2A34]">
            <button
              type="button"
              onClick={cancelForm}
              className="min-h-[38px] px-4 rounded-xl bg-[#1E1E26] border border-[#2E2D38] text-xs text-neutral-300 hover:text-white"
            >
              {isUa ? 'Скасувати' : 'Отмена'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs font-semibold disabled:opacity-50"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>
                {saving
                  ? isUa
                    ? 'Збереження...'
                    : 'Сохранение...'
                  : editingId
                    ? isUa
                      ? 'Зберегти зміни'
                      : 'Сохранить изменения'
                    : isUa
                      ? 'Додати точку'
                      : 'Добавить точку'}
              </span>
            </button>
          </div>
        </form>
      )}

      {/* List of Pickup Points */}
      {loading ? (
        <div className="rounded-2xl bg-[#16161C] border border-[#2B2A34] p-8 flex items-center justify-center gap-2 text-xs text-neutral-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#E5C158]" />
          <span>{isUa ? 'Завантаження точок...' : 'Загрузка точек...'}</span>
        </div>
      ) : points.length === 0 ? (
        <div className="rounded-2xl bg-[#16161C] border border-[#2B2A34] p-10 text-center space-y-3">
          <MapPin className="w-8 h-8 text-[#E5C158] stroke-[1.4] mx-auto" />
          <div className="space-y-1">
            <p className="font-serif text-base text-[#F5F2EC]">
              {isUa
                ? 'Точок самовивозу ще немає'
                : 'Точек самовывоза пока нет'}
            </p>
            <p className="text-xs text-neutral-400 max-w-md mx-auto">
              {isUa
                ? 'Поки немає жодної активної точки, опція самовивозу автоматично прихована у кошику.'
                : 'Пока нет ни одной активной точки, опция самовывоза автоматически скрыта в корзине.'}
            </p>
          </div>
          {!tableMissing && (
            <button
              type="button"
              onClick={startCreate}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isUa ? 'Додати першу точку' : 'Добавить первую точку'}</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2.5">
          {points.map((point) => {
            const isToggling = togglingId === point.id;
            const isConfirmingDelete = confirmDeleteId === point.id;
            const isDeleting = deletingId === point.id;
            const primaryName = isUa
              ? point.name_ua || point.name_ru
              : point.name_ru || point.name_ua;
            const secondaryName = isUa ? point.name_ru : point.name_ua;
            const primaryAddress = isUa
              ? `${point.city_ua}, ${point.address_ua}`
              : `${point.city_ru}, ${point.address_ru}`;
            const secondaryAddress = isUa
              ? `${point.city_ru}, ${point.address_ru}`
              : `${point.city_ua}, ${point.address_ua}`;
            const scheduleText = isUa
              ? point.schedule_ua || point.schedule_ru
              : point.schedule_ru || point.schedule_ua;

            return (
              <div
                key={point.id}
                className={`rounded-2xl bg-[#16161C] border p-4 space-y-3 transition-colors ${
                  point.is_active
                    ? 'border-[#2B2A34]'
                    : 'border-[#26252E] opacity-75'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#F5F2EC]">
                        {primaryName}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                          point.is_active
                            ? 'bg-emerald-950/70 border border-emerald-500/40 text-emerald-300'
                            : 'bg-neutral-900 border border-[#343340] text-neutral-400'
                        }`}
                      >
                        {point.is_active
                          ? isUa
                            ? 'Активна'
                            : 'Активна'
                          : isUa
                            ? 'Прихована'
                            : 'Скрыта'}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#0F0F14] border border-[#2B2A34] text-[10px] text-neutral-400 tabular-nums">
                        #{point.sort_order}
                      </span>
                    </div>

                    {secondaryName && secondaryName !== primaryName && (
                      <p className="text-[11px] text-neutral-500">
                        {isUa ? 'RU:' : 'UA:'} {secondaryName}
                      </p>
                    )}

                    <p className="text-xs text-neutral-200 flex items-start gap-1.5 pt-0.5">
                      <MapPin className="w-3.5 h-3.5 text-[#E5C158] shrink-0 mt-0.5" />
                      <span>{primaryAddress}</span>
                    </p>
                    {secondaryAddress && secondaryAddress !== primaryAddress && (
                      <p className="text-[11px] text-neutral-500 pl-5">
                        {isUa ? 'RU:' : 'UA:'} {secondaryAddress}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-neutral-400">
                      {scheduleText && (
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3 h-3 text-[#E5C158]/80 shrink-0" />
                          <span>{scheduleText}</span>
                        </span>
                      )}
                      {point.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3 h-3 text-[#E5C158]/80 shrink-0" />
                          <span>{point.phone}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isToggling}
                      onClick={() => void handleToggleActive(point)}
                      className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl text-xs font-medium border transition-colors disabled:opacity-50 ${
                        point.is_active
                          ? 'bg-[#1D1D25] border-[#2E2D38] text-neutral-200 hover:border-amber-400/50 hover:text-amber-200'
                          : 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300 hover:bg-emerald-950/80'
                      }`}
                    >
                      {isToggling ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : point.is_active ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {point.is_active
                          ? isUa
                            ? 'Приховати'
                            : 'Скрыть'
                          : isUa
                            ? 'Активувати'
                            : 'Активировать'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => startEdit(point)}
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#1D1D25] border border-[#2E2D38] text-xs text-neutral-200 hover:border-[#E5C158]/60 hover:text-[#E5C158] transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{isUa ? 'Редагувати' : 'Редактировать'}</span>
                    </button>

                    {!isConfirmingDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(point.id)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-xl bg-[#1D1D25] border border-[#2E2D38] text-xs text-rose-300 hover:border-rose-400/60 hover:bg-rose-950/40 transition-colors"
                        aria-label={isUa ? 'Видалити' : 'Удалить'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 pl-2 pr-1.5 py-1 rounded-xl bg-rose-950/60 border border-rose-400/50">
                        <span className="text-[11px] text-rose-200 font-medium">
                          {isUa ? 'Видалити?' : 'Удалить?'}
                        </span>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleConfirmDelete(point.id)}
                          className="min-h-[26px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold disabled:opacity-50"
                        >
                          {isDeleting
                            ? '...'
                            : isUa
                              ? 'Так'
                              : 'Да'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[26px] px-2 rounded-lg bg-[#1F1F27] text-neutral-300 text-[11px]"
                        >
                          {isUa ? 'Ні' : 'Нет'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
