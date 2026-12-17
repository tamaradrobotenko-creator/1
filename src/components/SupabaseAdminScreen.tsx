import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Database,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  Package,
  Receipt,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import {
  clearPanelSessionToken,
  verifyAdminPasswordOnServer,
  verifyStoredPanelSessionOnServer,
} from '../lib/adminSession';
import { t } from '../lib/i18n';
import { SUPABASE_MEDIA_BUCKET } from '../lib/supabase';
import { AppLanguage, AuthState } from '../types/jewelry';
import { AdminBatchImporter } from './AdminBatchImporter';
import { AdminCatalogEditor } from './AdminCatalogEditor';
import { AdminOrdersTab } from './AdminOrdersTab';
import { AdminRolesPanel } from './AdminRolesPanel';
import { AdminSmartAiImporter } from './AdminSmartAiImporter';
import { StorePosDeduction } from './StorePosDeduction';

interface SupabaseAdminScreenProps {
  onBack: () => void;
  authState: AuthState | null;
  lang: AppLanguage;
  onSignIn?: () => Promise<void>;
  authBusy?: boolean;
}

type AdminSection =
  | 'CATALOG'
  | 'ORDERS'
  | 'SMART_AI'
  | 'IMPORT'
  | 'POS'
  | 'ROLES';

const MANAGER_ALLOWED_SECTIONS: ReadonlyArray<AdminSection> = [
  'CATALOG',
  'SMART_AI',
  'IMPORT',
];

export const SupabaseAdminScreen: React.FC<SupabaseAdminScreenProps> = ({
  onBack,
  authState,
  lang,
  onSignIn,
  authBusy = false,
}) => {
  const [sessionChecking, setSessionChecking] = useState(true);
  const [sessionVerified, setSessionVerified] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [verifyingPassword, setVerifyingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [section, setSection] = useState<AdminSection>('CATALOG');

  const staffRole: 'admin' | 'manager' | null =
    authState?.role === 'admin'
      ? 'admin'
      : authState?.role === 'manager'
        ? 'manager'
        : null;

  // Verify stored tab session token against server whenever auth user changes
  useEffect(() => {
    let cancelled = false;

    if (!authState || !staffRole) {
      setSessionVerified(false);
      setSessionChecking(false);
      if (authState?.role === 'customer') {
        clearPanelSessionToken();
      }
      return;
    }

    setSessionChecking(true);
    void verifyStoredPanelSessionOnServer(authState.uid).then((valid) => {
      if (cancelled) return;
      setSessionVerified(valid);
      setSessionChecking(false);
    });

    return () => {
      cancelled = true;
    };
  }, [authState?.uid, staffRole]);

  const isAdmin = staffRole === 'admin';
  const isManager = staffRole === 'manager';

  // Enforce allowed sections whenever role changes
  useEffect(() => {
    if (isManager && !MANAGER_ALLOWED_SECTIONS.includes(section)) {
      setSection('CATALOG');
    }
  }, [isManager, section]);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authState || !staffRole || !passwordInput.trim() || verifyingPassword) {
      return;
    }

    setVerifyingPassword(true);
    setPasswordError(null);

    const res = await verifyAdminPasswordOnServer(passwordInput, authState.uid);
    setVerifyingPassword(false);

    if (res.ok) {
      setPasswordInput('');
      setPasswordError(null);
      setSessionVerified(true);
      return;
    }

    setPasswordInput('');
    if (res.notConfigured) {
      setPasswordError(t(lang, 'panelPasswordNotConfigured'));
    } else if (res.rateLimited) {
      setPasswordError(t(lang, 'panelPasswordRateLimited'));
    } else if (res.networkError) {
      setPasswordError(t(lang, 'panelPasswordNetworkError'));
    } else {
      setPasswordError(t(lang, 'panelPasswordInvalid'));
    }
  };

  const handleLock = () => {
    clearPanelSessionToken();
    setSessionVerified(false);
    setPasswordInput('');
    setPasswordError(null);
    onBack();
  };

  const isUa = lang === 'UA';

  // 1. Unauthenticated or unauthorized (customer)
  if (!staffRole) {
    const isSignedInCustomer = Boolean(authState && authState.role === 'customer');

    return (
      <div className="min-h-screen bg-[#0D0D10] text-neutral-100 px-4 py-8 flex flex-col items-center justify-center">
        <div className="w-full max-w-sm rounded-[28px] bg-[#16161C] border border-[#2B2A34] p-6 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-[#1F1F27] border border-[#2E2D38] text-xs text-neutral-200 hover:border-[#E5C158]/60"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>{t(lang, 'studioBackToShop')}</span>
            </button>
            <span className="text-[11px] font-mono text-neutral-400">
              LoveLook Studio
            </span>
          </div>

          {isSignedInCustomer ? (
            <div className="text-center space-y-3 pt-1">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-950/50 border border-rose-500/40 flex items-center justify-center text-rose-300">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <h1 className="font-serif text-xl font-semibold text-[#F5F2EC]">
                {t(lang, 'studioAccessRestrictedTitle')}
              </h1>
              <p className="text-xs text-neutral-400 leading-relaxed">
                {t(lang, 'studioAccessRestrictedHint')}
              </p>
              {authState?.email && (
                <p className="text-[11px] font-mono text-neutral-500 break-all">
                  {authState.email}
                </p>
              )}
              <button
                type="button"
                onClick={onBack}
                className="w-full min-h-[44px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-sm font-semibold transition-colors"
              >
                {t(lang, 'studioBackToShop')}
              </button>
            </div>
          ) : (
            <div className="text-center space-y-4 pt-1">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#2B2212] border border-[#E5C158]/50 flex items-center justify-center text-[#E5C158]">
                <KeyRound className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h1 className="font-serif text-xl font-semibold text-[#F5F2EC]">
                  {isUa ? 'Вхід у робочий кабінет' : 'Вход в рабочий кабинет'}
                </h1>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {isUa
                    ? 'Увійдіть через Google-акаунт із призначеною роллю, щоб підтвердити доступ паролем.'
                    : 'Войдите через Google-аккаунт с назначенной ролью, чтобы подтвердить доступ паролем.'}
                </p>
              </div>
              {onSignIn && (
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void onSignIn()}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-sm font-semibold disabled:opacity-50 transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{t(lang, 'signInGoogle')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 2. Authorized staff (admin or manager) — checking or requiring server-verified password
  if (sessionChecking || !sessionVerified) {
    return (
      <div className="min-h-screen bg-[#0D0D10] text-neutral-100 px-4 py-8 flex flex-col items-center justify-center">
        <div className="w-full max-w-sm rounded-[28px] bg-[#16161C] border border-[#2B2A34] p-6 space-y-5 shadow-2xl">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-full bg-[#1F1F27] border border-[#2E2D38] text-xs text-neutral-200 hover:border-[#E5C158]/60"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>{t(lang, 'studioBackToShop')}</span>
            </button>
            <span className="text-[11px] font-medium text-[#E5C158]">
              {isAdmin ? t(lang, 'roleAdminBadge') : t(lang, 'roleManagerBadge')}
            </span>
          </div>

          {sessionChecking ? (
            <div className="py-8 flex flex-col items-center justify-center gap-3 text-xs text-neutral-400">
              <Loader2 className="w-6 h-6 animate-spin text-[#E5C158]" />
              <span>{t(lang, 'panelPasswordChecking')}</span>
            </div>
          ) : (
            <>
              <div className="text-center space-y-2 pt-1">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-[#2B2212] border border-[#E5C158]/50 flex items-center justify-center text-[#E5C158]">
                  <KeyRound className="w-6 h-6" />
                </div>
                <h1 className="font-serif text-xl font-semibold text-[#F5F2EC]">
                  {isAdmin
                    ? t(lang, 'manageStoreStudio')
                    : t(lang, 'manageProductsStudio')}
                </h1>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {t(lang, 'panelPasswordSubtitle')}
                </p>
              </div>

              <form onSubmit={handlePasswordSubmit} className="space-y-3">
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    autoFocus
                    disabled={verifyingPassword}
                    value={passwordInput}
                    onChange={(e) => {
                      setPasswordInput(e.target.value);
                      if (passwordError) setPasswordError(null);
                    }}
                    placeholder={t(lang, 'panelPasswordPlaceholder')}
                    className="w-full min-h-[46px] pl-4 pr-11 rounded-xl bg-[#0F0F14] border border-[#2E2D38] text-sm text-[#F5F2EC] focus:outline-none focus:border-[#E5C158]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword
                        ? t(lang, 'panelPasswordHideAria')
                        : t(lang, 'panelPasswordShowAria')
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-neutral-400 hover:text-[#E5C158] transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                {passwordError && (
                  <p className="text-xs text-rose-400 text-center leading-snug">
                    {passwordError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={!passwordInput.trim() || verifyingPassword}
                  className="w-full inline-flex items-center justify-center gap-2 min-h-[46px] rounded-xl bg-[#E5C158] hover:bg-[#EED072] text-[#14120E] text-sm font-semibold disabled:opacity-45 transition-colors"
                >
                  {verifyingPassword && (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  )}
                  <span>
                    {verifyingPassword
                      ? t(lang, 'panelPasswordChecking')
                      : t(lang, 'panelPasswordSubmit')}
                  </span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    );
  }

  // 3. Verified staff workspace
  return (
    <div className="min-h-screen bg-[#0D0D10] text-neutral-100 px-3.5 sm:px-4 py-4 sm:py-6">
      <div
        className={`mx-auto space-y-4 transition-all ${
          section === 'SMART_AI'
            ? 'max-w-6xl'
            : section === 'CATALOG' || section === 'ORDERS' || section === 'ROLES'
              ? 'max-w-5xl'
              : 'max-w-2xl'
        }`}
      >
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 min-h-[38px] px-3.5 rounded-full bg-[#191920] border border-[#2B2A34] text-xs font-medium text-[#F5F2EC] hover:border-[#E5C158]/60 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-[#E5C158]" />
            <span>{t(lang, 'studioBackToShop')}</span>
          </button>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Role Badge */}
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-medium ${
                isAdmin
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#2B2212] border-[#E5C158]/45 text-[#F8E3BA]'
              }`}
            >
              {isAdmin ? (
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <Shield className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {isAdmin ? t(lang, 'roleAdminBadge') : t(lang, 'roleManagerBadge')}
              </span>
              {authState?.email && (
                <span className="hidden md:inline text-neutral-400 font-normal">
                  · {authState.email}
                </span>
              )}
            </div>

            <div className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#191920] border border-[#2B2A34] text-[11px] text-[#C8C3BC]">
              <Database className="w-3.5 h-3.5 text-[#E5C158]" />
              <span>Supabase · {SUPABASE_MEDIA_BUCKET}</span>
            </div>

            <button
              type="button"
              onClick={handleLock}
              title={isUa ? 'Заблокувати панель' : 'Заблокировать панель'}
              className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-full bg-[#191920] border border-[#2B2A34] text-[11px] text-neutral-300 hover:border-rose-400/60 hover:text-rose-300 transition-colors"
            >
              <Lock className="w-3 h-3" />
              <span className="hidden sm:inline">{t(lang, 'signOut')}</span>
            </button>
          </div>
        </div>

        {/* Role-Filtered Main Tabs */}
        <div
          className={`grid gap-2 p-1 rounded-2xl bg-[#16161C] border border-[#2B2A34] ${
            isAdmin ? 'grid-cols-2 sm:grid-cols-6' : 'grid-cols-3'
          }`}
        >
          <button
            type="button"
            onClick={() => setSection('CATALOG')}
            className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
              section === 'CATALOG'
                ? 'bg-[#E5C158] text-[#14120E]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Edit3 className="w-4 h-4 shrink-0" />
            <span className="truncate">{isUa ? 'Товари' : 'Товары'}</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSection('ORDERS')}
              className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
                section === 'ORDERS'
                  ? 'bg-[#E5C158] text-[#14120E]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Package className="w-4 h-4 shrink-0" />
              <span className="truncate">{isUa ? 'Замовлення' : 'Заказы'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSection('SMART_AI')}
            className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
              section === 'SMART_AI'
                ? 'bg-[#E5C158] text-[#14120E]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {isUa ? 'Розумний імпорт AI' : 'Умный импорт AI'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSection('IMPORT')}
            className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
              section === 'IMPORT'
                ? 'bg-[#E5C158] text-[#14120E]'
                : 'text-neutral-300 hover:text-white'
            }`}
          >
            <Upload className="w-4 h-4 shrink-0" />
            <span className="truncate">
              {isUa ? 'Масовий імпорт' : 'Массовый импорт'}
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSection('POS')}
              className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
                section === 'POS'
                  ? 'bg-[#E5C158] text-[#14120E]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Receipt className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {isUa ? 'Каса (Залишки)' : 'Касса (Остатки)'}
              </span>
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => setSection('ROLES')}
              className={`min-h-[42px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs sm:text-sm font-semibold transition-colors ${
                section === 'ROLES'
                  ? 'bg-[#E5C158] text-[#14120E]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span className="truncate">{t(lang, 'staffRolesTab')}</span>
            </button>
          )}
        </div>

        {/* Strictly Role-Gated Section Render */}
        {section === 'CATALOG' ? (
          <AdminCatalogEditor canDelete={isAdmin} />
        ) : section === 'ORDERS' && isAdmin ? (
          <AdminOrdersTab />
        ) : section === 'IMPORT' ? (
          <AdminBatchImporter embedded />
        ) : section === 'POS' && isAdmin ? (
          <StorePosDeduction />
        ) : section === 'ROLES' && isAdmin ? (
          <AdminRolesPanel
            currentAdminEmail={authState?.email ?? ''}
            lang={lang}
          />
        ) : (
          <AdminSmartAiImporter />
        )}
      </div>
    </div>
  );
};
