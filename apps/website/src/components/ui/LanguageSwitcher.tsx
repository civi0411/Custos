import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import type { Locale } from '../../i18n/types';

const LOCALES: { code: Locale; label: string; title: string }[] = [
  { code: 'vi', label: 'VI', title: 'Tiếng Việt' },
  { code: 'en', label: 'EN', title: 'English' },
  { code: 'de', label: 'DE', title: 'Deutsch' },
  { code: 'zh', label: 'ZH', title: '中文' },
];

interface LanguageSwitcherProps {
  fullWidth?: boolean;
}

export const LanguageSwitcher: React.FC<LanguageSwitcherProps> = ({ fullWidth = false }) => {
  const { locale, setLocale } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const activeIdx = Math.max(
    0,
    LOCALES.findIndex((item) => item.code === locale)
  );
  const current = LOCALES[activeIdx] ?? LOCALES[0];

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (fullWidth) {
    return (
      <div
        role="radiogroup"
        aria-label="Language: VI · EN · DE · ZH"
        className="custos-ctl-pill relative grid w-full grid-cols-4 items-center p-0.5 shadow-2xs"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc((100%-0.25rem)/4)] rounded-full border border-[var(--c-border)] bg-[var(--c-card)] shadow-2xs transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: `translateX(${activeIdx * 100}%)` }}
        />
        {LOCALES.map((item) => {
          const active = locale === item.code;
          return (
            <button
              key={item.code}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={item.title}
              title={item.title}
              onClick={() => setLocale(item.code)}
              className={`font-mono-soft relative z-10 inline-flex h-full cursor-pointer items-center justify-center rounded-full text-[11px] font-bold transition ${
                active
                  ? 'text-[var(--c-ink)]'
                  : 'text-[var(--c-muted)] hover:text-[var(--c-ink)]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Language: ${current.title} (${current.label})`}
        title={current.title}
        className="custos-ctl-pill inline-flex cursor-pointer items-center justify-center gap-1 bg-[var(--c-card)] px-2 text-[11px] font-bold text-[var(--c-ink)] shadow-2xs transition hover:bg-[var(--c-surface)]"
      >
        <Globe className="size-3 shrink-0 text-[var(--c-muted)]" aria-hidden="true" />
        <span className="font-mono-soft">{current.label}</span>
        <ChevronDown
          className={`size-3 shrink-0 text-[var(--c-muted)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Language"
          className="custos-page-enter absolute right-0 z-50 mt-1.5 w-36 overflow-hidden rounded-xl border border-[var(--c-border)] bg-[var(--c-card)] p-1 shadow-lg"
        >
          {LOCALES.map((item) => {
            const active = locale === item.code;
            return (
              <button
                key={item.code}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  setLocale(item.code);
                  setOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                  active
                    ? 'bg-[var(--c-surface)] font-bold text-[var(--c-ink)]'
                    : 'font-medium text-[var(--c-body)] hover:bg-[var(--c-bg)] hover:text-[var(--c-ink)]'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <span className="font-mono-soft w-5 text-[10px] font-bold text-[var(--c-muted)]">
                    {item.label}
                  </span>
                  <span>{item.title}</span>
                </span>
                {active && (
                  <Check className="size-3 shrink-0 text-[var(--accent-mint-text)]" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
