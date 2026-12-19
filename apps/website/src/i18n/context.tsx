import React, { createContext, useContext, useEffect, useState } from 'react';
import type { Locale, TranslationDictionary } from './types';
import { vi } from './locales/vi';
import { en } from './locales/en';
import { de } from './locales/de';
import { zh } from './locales/zh';

const STORAGE_KEY = 'custos_website_locale';

const DICTIONARIES: Record<Locale, TranslationDictionary> = {
  vi,
  en,
  de,
  zh,
};

function normalizeLocale(raw: string | null | undefined): Locale | null {
  if (raw === 'vi' || raw === 'en' || raw === 'de' || raw === 'zh') {
    return raw;
  }
  return null;
}

function detectInitialLocale(): Locale {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = normalizeLocale(window.localStorage.getItem(STORAGE_KEY));
    if (saved) return saved;
  } catch {
    // ignore storage errors
  }
  const nav = (window.navigator.language || '').toLowerCase();
  if (nav.startsWith('vi')) return 'vi';
  if (nav.startsWith('de')) return 'de';
  if (nav.startsWith('zh')) return 'zh';
  return 'en';
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: TranslationDictionary;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);

  const setLocale = (next: Locale) => {
    const normalized = normalizeLocale(next) ?? 'en';
    setLocaleState(normalized);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, normalized);
      } catch {
        // Ignore storage write failures in private browsing modes.
      }
    }
  };

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const dict = DICTIONARIES[locale] ?? vi;

  return (
    <I18nContext.Provider value={{ locale, setLocale, t: dict }}>
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (ctx) return ctx;
  return { locale: 'vi', setLocale: () => {}, t: vi };
}
