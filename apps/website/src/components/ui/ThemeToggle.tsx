import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { useTheme, type CustosTheme } from '../../theme/ThemeContext';

interface ThemeToggleProps {
  fullWidth?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ fullWidth = false }) => {
  const { theme, setTheme } = useTheme();
  const { t } = useI18n();

  const options: { id: CustosTheme; label: string; icon: React.ReactNode }[] = [
    {
      id: 'day',
      label: t.nav.themeDay || 'Day',
      icon: <Sun className="size-3.5 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'studio',
      label: t.nav.themeStudio || 'Studio',
      icon: <Moon className="size-3.5 shrink-0" aria-hidden="true" />,
    },
  ];

  const activeIdx = theme === 'studio' ? 1 : 0;

  return (
    <div
      role="radiogroup"
      aria-label={`${options[0].label} / ${options[1].label}`}
      className={`custos-ctl-pill relative grid grid-cols-2 items-center p-0.5 shadow-2xs ${
        fullWidth ? 'w-full' : 'w-[58px] shrink-0'
      }`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-0.25rem)/2)] rounded-full border border-[var(--c-border)] bg-[var(--c-card)] shadow-2xs transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ transform: `translateX(${activeIdx * 100}%)` }}
      />

      {options.map((opt) => {
        const active = opt.id === theme;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={opt.label}
            title={opt.label}
            onClick={() => setTheme(opt.id)}
            className={`relative z-10 inline-flex h-full cursor-pointer items-center justify-center gap-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition ${
              fullWidth ? 'px-2.5' : 'px-0'
            } ${
              active
                ? 'text-[var(--c-ink)]'
                : 'text-[var(--c-muted)] hover:text-[var(--c-ink)]'
            }`}
          >
            <span className={active ? 'text-[var(--c-honey)]' : ''}>{opt.icon}</span>
            {fullWidth && <span>{opt.label}</span>}
          </button>
        );
      })}
    </div>
  );
};
