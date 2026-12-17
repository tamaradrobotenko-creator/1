import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Loader2,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { ADMIN_EMAIL } from '../lib/firestoreService';
import { RBAC_SQL_MIGRATION } from '../lib/rbacSqlScript';
import {
  fetchStaffRoles,
  removeStaffRole,
  StaffRoleRecord,
  upsertStaffRole,
} from '../lib/roleService';
import { AppLanguage } from '../types/jewelry';

interface AdminRolesPanelProps {
  currentAdminEmail: string;
  lang: AppLanguage;
}

export const AdminRolesPanel: React.FC<AdminRolesPanelProps> = ({
  currentAdminEmail,
  lang,
}) => {
  const isUa = lang === 'UA';
  const [roles, setRoles] = useState<StaffRoleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [missingServiceKey, setMissingServiceKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [roleInput, setRoleInput] = useState<'manager' | 'admin'>('manager');
  const [saving, setSaving] = useState(false);
  const [removingEmail, setRemovingEmail] = useState<string | null>(null);

  const [showSql, setShowSql] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const loadRoles = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchStaffRoles();
    setRoles(res.roles);
    setTableMissing(res.tableMissing);
    setMissingServiceKey(Boolean(res.missingServiceRoleKey));
    if (res.error && !res.missingServiceRoleKey) setError(res.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const handleAddOrUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);

    const res = await upsertStaffRole({
      email: emailInput,
      role: roleInput,
      displayName: nameInput,
    });

    setSaving(false);
    if (!res.ok) {
      if (res.missingServiceRoleKey) {
        setMissingServiceKey(true);
      } else {
        setError(res.error || 'Не удалось сохранить роль.');
      }
      return;
    }

    setEmailInput('');
    setNameInput('');
    setRoleInput('manager');
    setFeedback(
      isUa
        ? 'Доступ збережено. Користувач отримає права після входу через Google.'
        : 'Доступ сохранён. Пользователь получит права сразу после входа через Google.'
    );
    await loadRoles();
  };

  const handleRemove = async (email: string) => {
    setRemovingEmail(email);
    setError(null);
    setFeedback(null);

    const res = await removeStaffRole({
      email,
      currentAdminEmail,
    });

    setRemovingEmail(null);
    if (!res.ok) {
      if (res.missingServiceRoleKey) {
        setMissingServiceKey(true);
      } else {
        setError(res.error || 'Не удалось удалить роль.');
      }
      return;
    }

    setFeedback(
      isUa ? `Доступ для ${email} скасовано.` : `Доступ для ${email} удалён.`
    );
    await loadRoles();
  };

  const handleCopySql = async () => {
    try {
      await navigator.clipboard.writeText(RBAC_SQL_MIGRATION);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2500);
    } catch {
      setError('Не удалось скопировать SQL. Выделите текст вручную.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Role Matrix Explanation */}
      <div className="rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 sm:p-5 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-[#F5F2EC] flex items-center gap-2">
              <Users className="w-4 h-4 text-[#E5C158]" />
              <span>
                {isUa
                  ? 'Співробітники та права доступу'
                  : 'Сотрудники и права доступа'}
              </span>
            </h2>
            <p className="text-xs text-neutral-400 leading-relaxed max-w-2xl">
              {isUa
                ? 'Додайте email контент-менеджера (manager), щоб він міг завантажувати й редагувати товари, ціни, переклади RU/UA, AI-імпорт і спрайти — без доступу до замовлень, контактів клієнтів, видалення та налаштувань.'
                : 'Добавьте email контент-менеджера (manager), чтобы он мог загружать и редактировать товары, цены, переводы RU/UA, AI-импорт и спрайты — без доступа к заказам, контактам клиентов, удалению и настройкам.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadRoles()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-xl bg-[#1E1E26] border border-[#2E2D38] text-xs text-neutral-200 hover:border-[#E5C158]/60 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{isUa ? 'Оновити' : 'Обновить'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-xl bg-[#111116] border border-[#272631] p-3 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[#E5C158]">
              <Shield className="w-3.5 h-3.5" />
              <span>manager · Контент-менеджер</span>
            </div>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              {isUa
                ? 'Товари (створення/редагування), ціни, RU/UA переклади, AI-імпорт, масовий імпорт і підготовка спрайтів. Без видалення, замовлень і налаштувань.'
                : 'Товары (создание/редактирование), цены, RU/UA переводы, AI-импорт, массовый импорт и подготовка спрайтов. Без удаления, заказов и настроек.'}
            </p>
          </div>
          <div className="rounded-xl bg-[#111116] border border-[#272631] p-3 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>admin · {isUa ? 'Власник' : 'Владелец'}</span>
            </div>
            <p className="text-[11px] text-neutral-400 leading-relaxed">
              {isUa
                ? 'Повний доступ: каталог + видалення, замовлення, контакти клієнтів, каса (залишки), налаштування вітрини та управління ролями.'
                : 'Полный доступ: каталог + удаление, заказы, контакты клиентов, касса (остатки), настройки витрины и управление ролями.'}
            </p>
          </div>
        </div>
      </div>

      {/* Missing Server Service Role Key Notice */}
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
                ? 'Вхід через Google виконується через Firebase Auth, тому браузер не має прямого доступу до захищеної таблиці user_roles у Supabase. Додайте секрет SUPABASE_SERVICE_ROLE_KEY (із Supabase Dashboard → Project Settings → API → service_role, без префікса VITE_) у налаштуваннях Secrets сервера — після цього сервер перевірятиме Firebase-токен і безпечно працюватиме з user_roles.'
                : 'Вход через Google выполняется через Firebase Auth, поэтому браузер не обращается напрямую к защищённой таблице user_roles в Supabase. Добавьте секрет SUPABASE_SERVICE_ROLE_KEY (из Supabase Dashboard → Project Settings → API → service_role, без префикса VITE_) в Settings → Secrets сервера — после этого сервер будет проверять Firebase-токен и безопасно работать с user_roles.'}
            </p>
          </div>
        </div>
      )}

      {/* Table Missing Warning */}
      {tableMissing && (
        <div className="rounded-2xl bg-amber-950/35 border border-amber-500/40 p-4 text-xs text-amber-200 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">
              {isUa
                ? 'Таблиця user_roles у Supabase ще не створена'
                : 'Таблица user_roles в Supabase ещё не создана'}
            </p>
            <p className="text-amber-200/80 leading-relaxed">
              {isUa
                ? 'Скопіюйте готовий SQL-скрипт нижче та виконайте його в Supabase Dashboard → SQL Editor, щоб активувати ролі та політики RLS.'
                : 'Скопируйте готовый SQL-скрипт ниже и выполните его в Supabase Dashboard → SQL Editor, чтобы активировать роли и политики RLS.'}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl bg-rose-950/40 border border-rose-500/40 px-4 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}

      {feedback && (
        <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/40 px-4 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Add / Update Staff Role Form */}
      <form
        onSubmit={handleAddOrUpdate}
        className="rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-3"
      >
        <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F2EC]">
          <UserPlus className="w-4 h-4 text-[#E5C158]" />
          <span>
            {isUa ? 'Призначити роль співробітнику' : 'Назначить роль сотруднику'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="email"
            required
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="manager@gmail.com"
            className="min-h-[42px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
          />
          <input
            type="text"
            maxLength={80}
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder={isUa ? 'Ім’я (необов’язково)' : 'Имя (необязательно)'}
            className="min-h-[42px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
          />
          <select
            value={roleInput}
            onChange={(e) =>
              setRoleInput(e.target.value === 'admin' ? 'admin' : 'manager')
            }
            className="min-h-[42px] px-3.5 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-xs text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
          >
            <option value="manager">
              manager — {isUa ? 'Контент-менеджер' : 'Контент-менеджер'}
            </option>
            <option value="admin">
              admin — {isUa ? 'Адміністратор' : 'Администратор'}
            </option>
          </select>
        </div>

        <button
          type="submit"
          disabled={saving || !emailInput.trim()}
          className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-xs font-semibold disabled:opacity-50 transition-colors"
        >
          {saving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <UserPlus className="w-4 h-4" />
          )}
          <span>{isUa ? 'Зберегти роль' : 'Сохранить роль'}</span>
        </button>
      </form>

      {/* Current Staff List */}
      <div className="rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-3">
        <div className="text-xs font-semibold text-[#F5F2EC]">
          {isUa ? 'Активні ролі в Supabase' : 'Активные роли в Supabase'} (
          {roles.length})
        </div>

        {loading ? (
          <div className="py-6 flex items-center justify-center gap-2 text-xs text-neutral-400">
            <Loader2 className="w-4 h-4 animate-spin text-[#E5C158]" />
            <span>{isUa ? 'Завантаження…' : 'Загрузка…'}</span>
          </div>
        ) : roles.length === 0 ? (
          <p className="text-xs text-neutral-400 py-2">
            {isUa
              ? 'Записів у user_roles поки немає. Основний власник завжди має доступ admin.'
              : 'Записей в user_roles пока нет. Основной владелец всегда сохраняет доступ admin.'}
          </p>
        ) : (
          <div className="divide-y divide-[#25242E]">
            {roles.map((item) => {
              const isOwner = item.email === ADMIN_EMAIL.toLowerCase();
              const isSelf =
                currentAdminEmail &&
                item.email === currentAdminEmail.trim().toLowerCase();
              return (
                <div
                  key={item.id || item.email}
                  className="py-2.5 flex items-center justify-between gap-3 flex-wrap"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-semibold text-[#F5F2EC] break-all">
                        {item.email}
                      </span>
                      <span
                        className={`text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-md border ${
                          item.role === 'admin'
                            ? 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40'
                            : item.role === 'manager'
                              ? 'bg-[#2B2212] text-[#E5C158] border-[#E5C158]/40'
                              : 'bg-neutral-800 text-neutral-300 border-neutral-700'
                        }`}
                      >
                        {item.role}
                      </span>
                    </div>
                    {item.displayName && (
                      <p className="text-[11px] text-neutral-400 mt-0.5">
                        {item.displayName}
                      </p>
                    )}
                  </div>

                  {!isOwner && !isSelf && (
                    <button
                      type="button"
                      disabled={removingEmail === item.email}
                      onClick={() => void handleRemove(item.email)}
                      className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-[#24161A] border border-rose-500/35 text-[11px] text-rose-300 hover:bg-rose-950/60 disabled:opacity-50"
                    >
                      {removingEmail === item.email ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                      <span>{isUa ? 'Видалити' : 'Удалить'}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Ready-to-run SQL / RLS Migration Block */}
      <div className="rounded-2xl bg-[#16161C] border border-[#2B2A34] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F2EC]">
            <Code2 className="w-4 h-4 text-[#E5C158]" />
            <span>
              {isUa
                ? 'SQL-скрипт таблиці ролей та RLS для Supabase'
                : 'SQL-скрипт таблицы ролей и RLS для Supabase'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowSql((v) => !v)}
              className="min-h-[34px] px-3 rounded-xl bg-[#1E1E26] border border-[#2E2D38] text-xs text-neutral-200 hover:border-[#E5C158]/60"
            >
              {showSql
                ? isUa
                  ? 'Сховати SQL'
                  : 'Скрыть SQL'
                : isUa
                  ? 'Показати SQL'
                  : 'Показать SQL'}
            </button>
            <button
              type="button"
              onClick={() => void handleCopySql()}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3.5 rounded-xl bg-[#2B2212] border border-[#E5C158]/50 text-xs font-semibold text-[#F8E3BA] hover:bg-[#3A2E17]"
            >
              {copiedSql ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{isUa ? 'Скопійовано' : 'Скопировано'}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>{isUa ? 'Копіювати SQL' : 'Копировать SQL'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <p className="text-[11px] text-neutral-400 leading-relaxed">
          {isUa
            ? 'Файл також збережено у проєкті: supabase/migrations/20261217_rbac_roles_and_rls.sql. Вставте його в Supabase SQL Editor для налаштування таблиці user_roles і RLS-політик для products, product_variants, orders, customers і Storage jewelry-media.'
            : 'Файл также сохранён в проекте: supabase/migrations/20261217_rbac_roles_and_rls.sql. Вставьте его в Supabase SQL Editor для создания таблицы user_roles и RLS-политик для products, product_variants, orders, customers и Storage jewelry-media.'}
        </p>

        {showSql && (
          <pre className="max-h-80 overflow-auto rounded-xl bg-[#0B0B0F] border border-[#272631] p-3 text-[11px] font-mono text-neutral-300 leading-relaxed whitespace-pre">
            {RBAC_SQL_MIGRATION}
          </pre>
        )}
      </div>
    </div>
  );
};
