import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { ThemeMode } from '../hooks/useTheme';
import { AppLanguage } from '../types/jewelry';

interface ThemeToggleButtonProps {
  theme: ThemeMode;
  onToggle: () => void;
  lang: AppLanguage;
  variant?: 'header' | 'arGlass';
  className?: string;
}

export const ThemeToggleButton: React.FC<ThemeToggleButtonProps> = ({
  theme,
  onToggle,
  lang,
  variant = 'header',
  className = '',
}) => {
  const isDark = theme === 'dark';

  const label = isDark
    ? lang === 'UA'
      ? 'Увімкнути світлу тему'
      : lang === 'EN'
        ? 'Switch to light theme'
        : 'Включить светлую тему'
    : lang === 'UA'
      ? 'Увімкнути темну тему'
      : lang === 'EN'
        ? 'Switch to dark theme'
        : 'Включить тёмную тему';

  if (variant === 'arGlass') {
    return (
      <button
        type="button"
        onClick={onToggle}
        aria-label={label}
        title={label}
        className={`inline-flex items-center justify-center w-6 h-6 rounded-full bg-black/55 backdrop-blur-md border border-white/18 text-[#E5C57B] hover:border-[#E5C57B] hover:bg-black/75 active:scale-95 transition-all shrink-0 ${className}`}
      >
        {isDark ? (
          <Sun className="w-3 h-3" aria-hidden="true" />
        ) : (
          <Moon className="w-3 h-3" aria-hidden="true" />
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      title={label}
      className={`inline-flex items-center justify-center min-h-[34px] min-w-[34px] rounded-full bg-[#EFEAE0] dark:bg-[#111116] border border-[#DDD4C4] dark:border-[#282730] text-[#8F6A20] dark:text-[#E5C57B] hover:border-[#B99242] dark:hover:border-[#E5C57B] hover:bg-[#E7DFCF] dark:hover:bg-[#1A1922] active:scale-95 transition-all shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C49A45] ${className}`}
    >
      {isDark ? (
        <Sun className="w-4 h-4" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4" aria-hidden="true" />
      )}
    </button>
  );
};
