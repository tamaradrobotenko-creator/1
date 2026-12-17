import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, X } from 'lucide-react';
import { verifyAdminPasswordOnServer } from '../lib/adminSession';
import { t } from '../lib/i18n';
import { AppLanguage } from '../types/jewelry';

interface StaffPasswordModalProps {
  open: boolean;
  lang: AppLanguage;
  uid: string;
  targetTitle?: string;
  onSuccess: () => void;
  onClose: () => void;
}

export const StaffPasswordModal: React.FC<StaffPasswordModalProps> = ({
  open,
  lang,
  uid,
  targetTitle,
  onSuccess,
  onClose,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPassword('');
      setShowPassword(false);
      setErrorText(null);
      setSubmitting(false);
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;

    setSubmitting(true);
    setErrorText(null);

    const result = await verifyAdminPasswordOnServer(password, uid);
    setSubmitting(false);

    if (result.ok) {
      setPassword('');
      setErrorText(null);
      onSuccess();
      return;
    }

    setPassword('');
    if (result.notConfigured) {
      setErrorText(t(lang, 'panelPasswordNotConfigured'));
    } else if (result.rateLimited) {
      setErrorText(t(lang, 'panelPasswordRateLimited'));
    } else if (result.networkError) {
      setErrorText(t(lang, 'panelPasswordNetworkError'));
    } else {
      setErrorText(t(lang, 'panelPasswordInvalid'));
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="staff-password-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-sm rounded-[28px] bg-white dark:bg-[#16161C] border border-[#E5DDD0] dark:border-[#2B2A34] p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#F6ECD5] dark:bg-[#2B2212] border border-[#C9A353]/60 dark:border-[#E5C158]/50 flex items-center justify-center text-[#8B6418] dark:text-[#E5C158] shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="staff-password-modal-title"
                className="font-serif text-lg font-semibold text-[#18161B] dark:text-[#F5F2EC] truncate"
              >
                {targetTitle || t(lang, 'panelPasswordTitle')}
              </h2>
              <p className="text-[11px] text-[#5D5863] dark:text-neutral-400 leading-snug">
                {t(lang, 'panelPasswordSubtitle')}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label={t(lang, 'closeAction')}
            className="w-8 h-8 rounded-full bg-[#F2EDE4] dark:bg-[#23222C] border border-[#E5DDD0] dark:border-[#32303D] flex items-center justify-center text-[#5D5863] dark:text-neutral-300 hover:text-[#18161B] dark:hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="relative">
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              autoFocus
              disabled={submitting}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorText) setErrorText(null);
              }}
              placeholder={t(lang, 'panelPasswordPlaceholder')}
              className="w-full min-h-[46px] pl-4 pr-11 rounded-xl bg-[#FAF7F2] dark:bg-[#0F0F14] border border-[#DDD4C6] dark:border-[#2E2D38] text-sm text-[#18161B] dark:text-[#F5F2EC] placeholder:text-[#8E8795] dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#C9A353] dark:focus:border-[#E5C158]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={
                showPassword
                  ? t(lang, 'panelPasswordHideAria')
                  : t(lang, 'panelPasswordShowAria')
              }
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-[#5D5863] dark:text-neutral-400 hover:text-[#8B6418] dark:hover:text-[#E5C158] transition-colors"
            >
              {showPassword ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
            </button>
          </div>

          {errorText && (
            <p className="text-xs text-[#A6382E] dark:text-rose-400 leading-snug">
              {errorText}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="flex-1 min-h-[44px] rounded-xl bg-[#F2EDE4] dark:bg-[#23222C] border border-[#E5DDD0] dark:border-[#32303D] text-[#18161B] dark:text-neutral-200 text-xs font-semibold hover:bg-[#E8E0D3] dark:hover:bg-[#2D2C38] disabled:opacity-50 transition-colors"
            >
              {t(lang, 'panelPasswordCancel')}
            </button>
            <button
              type="submit"
              disabled={!password.trim() || submitting}
              className="flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] rounded-xl bg-[#D9B77A] hover:bg-[#E4C78F] dark:bg-[#E5C158] dark:hover:bg-[#EED072] text-[#14120E] text-xs font-semibold disabled:opacity-45 transition-colors"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>
                {submitting
                  ? t(lang, 'panelPasswordChecking')
                  : t(lang, 'panelPasswordSubmit')}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
