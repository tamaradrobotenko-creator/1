import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { t } from '../lib/i18n';
import { AppLanguage } from '../types/jewelry';

interface OfflineIndicatorProps {
  lang?: AppLanguage;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  lang = 'RU',
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-5 left-4 z-40 flex items-center gap-2 rounded-full bg-[#FFFFFF] dark:bg-[#211E28] text-[#7A5915] dark:text-[#F8E3BA] border border-[#D9B77A]/70 dark:border-[#D9B77A]/50 px-4 py-2 text-xs font-medium shadow-xl"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#9A7426] dark:text-[#D9B77A] shrink-0" />
      <span>{t(lang, 'offlineCacheNotice')}</span>
    </div>
  );
};
