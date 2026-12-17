import React, { useEffect, useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { t } from '../lib/i18n';
import { AppLanguage } from '../types/jewelry';

const DISMISS_STORAGE_KEY = 'lovelook_pwa_banner_dismissed_v1';
const DISMISS_TTL_MS = 3 * 24 * 60 * 60 * 1000; // 3 days

function isDismissedRecently(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

interface PWAInstallBannerProps {
  lang: AppLanguage;
  hidden?: boolean;
}

export const PWAInstallBanner: React.FC<PWAInstallBannerProps> = ({
  lang,
  hidden = false,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [visible, setVisible] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (isInstalled || isDismissedRecently()) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setVisible(true);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [isInstalled]);

  // If browser fires beforeinstallprompt after mount and user hasn't dismissed, ensure banner is visible
  useEffect(() => {
    if (isInstallable && !isInstalled && !isDismissedRecently()) {
      setVisible(true);
    }
  }, [isInstallable, isInstalled]);

  if (isInstalled || hidden || (!visible && !showGuide)) {
    return null;
  }

  const handleDismiss = () => {
    setVisible(false);
    setShowGuide(false);
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()));
    } catch {
      // ignore storage errors
    }
  };

  const handleInstallClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) {
        setVisible(false);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {visible && !showGuide && (
        <div
          role="region"
          aria-label={t(lang, 'pwaBannerInstallCta')}
          className="fixed bottom-[64px] inset-x-3 md:inset-x-auto md:right-5 md:bottom-5 md:w-[390px] z-40 rounded-2xl bg-[#FFFFFF]/96 dark:bg-[#16151C]/96 backdrop-blur-lg border border-[#DFC68E] dark:border-[#D9B77A]/40 shadow-2xl p-3 flex items-center gap-3 transition-all"
        >
          {/* Real LoveLook home-screen app icon preview */}
          <img
            src="/pwa-192x192.png"
            alt="LoveLook"
            className="w-12 h-12 rounded-2xl border border-[#D9B77A]/45 shadow-md shrink-0 object-cover bg-[#121316]"
          />

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="font-serif text-sm font-semibold text-[#18161B] dark:text-[#F6F1E9] truncate">
                LoveLook
              </span>
              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-[#F6ECD5] dark:bg-[#D9B77A]/18 text-[#7A5915] dark:text-[#E5C57B] shrink-0">
                {t(lang, 'pwaBannerBadge')}
              </span>
            </div>
            <p className="text-[11px] leading-snug text-[#5D5863] dark:text-[#B5AEB8] mt-0.5 line-clamp-2">
              {t(lang, 'pwaBannerSubtitle')}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-[#D9B77A] hover:bg-[#E4C78F] text-[#1F1708] text-xs font-semibold shadow-sm transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>{t(lang, 'pwaBannerInstallCta')}</span>
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label={t(lang, 'closeAction')}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[#6B6572] dark:text-[#9A94A3] hover:bg-[#F2EDE4] dark:hover:bg-white/10 hover:text-[#18161B] dark:hover:text-[#F6F1E9] transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 dark:bg-black/75 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-[#FFFFFF] dark:bg-[#211E28] border border-[#E5DDD0] dark:border-[#393444] p-6 shadow-2xl text-[#18161B] dark:text-[#F6F1E9]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs text-[#6B6572] dark:text-[#B5AEB8]">
                  LoveLook · PWA
                </p>
                <h3 className="font-serif text-2xl font-semibold mt-1">
                  {isIOS ? t(lang, 'installIos') : t(lang, 'pwaBannerInstallCta')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label={t(lang, 'closeAction')}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full bg-[#F2EDE4] dark:bg-[#2B2734] text-[#5D5863] dark:text-[#B5AEB8] hover:text-[#18161B] dark:hover:text-[#F6F1E9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Home screen icon preview */}
            <div className="mt-4 flex items-center gap-3.5 rounded-2xl bg-[#FAF7F2] dark:bg-[#16141C] border border-[#E5DDD0] dark:border-[#2E2A38] p-3">
              <div className="flex flex-col items-center gap-1 shrink-0">
                <img
                  src="/pwa-192x192.png"
                  alt="LoveLook"
                  className="w-14 h-14 rounded-2xl border border-[#D9B77A]/50 shadow-md bg-[#121316]"
                />
                <span className="text-[10px] font-medium text-[#18161B] dark:text-[#F6F1E9]">
                  LoveLook
                </span>
              </div>
              <p className="text-xs text-[#5D5863] dark:text-[#B5AEB8] leading-relaxed">
                {t(lang, 'pwaIconPreviewHint')}
              </p>
            </div>

            {isIOS ? (
              <ol className="mt-5 space-y-3 text-sm text-[#5D5863] dark:text-[#B5AEB8] leading-relaxed">
                <li className="flex items-start gap-3">
                  <span className="font-semibold text-[#9A7426] dark:text-[#D9B77A] tabular-nums">
                    01.
                  </span>
                  <span>
                    {t(lang, 'pwaIosStep1Prefix')}{' '}
                    <strong className="inline-flex items-center gap-1 text-[#18161B] dark:text-[#F6F1E9]">
                      <Share className="w-3.5 h-3.5" />{' '}
                      {t(lang, 'pwaIosShareLabel')}
                    </strong>{' '}
                    {t(lang, 'pwaIosStep1Suffix')}
                  </span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="font-semibold text-[#9A7426] dark:text-[#D9B77A] tabular-nums">
                    02.
                  </span>
                  <span>
                    {t(lang, 'pwaIosStep2Prefix')}{' '}
                    <strong className="text-[#18161B] dark:text-[#F6F1E9]">
                      {t(lang, 'pwaIosHomeLabel')}
                    </strong>{' '}
                    {t(lang, 'pwaIosStep2Suffix')}
                  </span>
                </li>
              </ol>
            ) : (
              <p className="mt-5 text-sm text-[#5D5863] dark:text-[#B5AEB8] leading-relaxed flex items-start gap-3">
                <Smartphone className="w-4 h-4 text-[#9A7426] dark:text-[#D9B77A] shrink-0 mt-1" />
                <span>
                  {t(lang, 'pwaAndroidGuidePrefix')}{' '}
                  <strong className="text-[#18161B] dark:text-[#F6F1E9]">
                    {t(lang, 'pwaAndroidInstallLabel')}
                  </strong>{' '}
                  {t(lang, 'pwaAndroidOrLabel')}{' '}
                  <strong className="text-[#18161B] dark:text-[#F6F1E9]">
                    {t(lang, 'pwaAndroidAddHomeLabel')}
                  </strong>
                  .
                </span>
              </p>
            )}

            <button
              type="button"
              onClick={handleDismiss}
              className="mt-6 w-full min-h-[44px] rounded-full bg-[#D9B77A] text-[#1F1708] text-sm font-semibold hover:bg-[#E4C78F] transition-colors"
            >
              OK
            </button>
          </div>
        </div>
      )}
    </>
  );
};
