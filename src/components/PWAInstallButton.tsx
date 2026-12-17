import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { t } from '../lib/i18n';
import { AppLanguage } from '../types/jewelry';

interface PWAInstallButtonProps {
  lang: AppLanguage;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ lang }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-full bg-[#D9B77A] text-[#1F1708] text-xs font-semibold hover:bg-[#E4C78F] transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{isIOS ? t(lang, 'installIos') : t(lang, 'installPwa')}</span>
      </button>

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
                <p className="text-xs text-[#6B6572] dark:text-[#B5AEB8]">LoveLook · PWA</p>
                <h3 className="font-serif text-2xl font-semibold mt-1">
                  {isIOS ? t(lang, 'installIos') : t(lang, 'installPwa')}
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
              onClick={() => setShowGuide(false)}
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
