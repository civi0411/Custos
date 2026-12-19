import React, { createContext, useContext, useEffect, useState } from 'react';

export type CustosTheme = 'day' | 'studio';

const THEME_STORAGE_KEY = 'custos_website_theme';

export function normalizeCustosTheme(raw: string | null | undefined): CustosTheme {
  if (raw === 'day' || raw === 'light') return 'day';
  return 'studio';
}

function detectInitialTheme(): CustosTheme {
  if (typeof window === 'undefined') return 'studio';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    const normalized = normalizeCustosTheme(saved);
    if (saved && saved !== normalized) {
      window.localStorage.setItem(THEME_STORAGE_KEY, normalized);
    }
    return normalized;
  } catch {
    return 'studio';
  }
}

type ViewTransitionDoc = Document & {
  startViewTransition?: (callback: () => void) => void;
};

interface ThemeContextValue {
  theme: CustosTheme;
  setTheme: (next: CustosTheme) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<CustosTheme>(detectInitialTheme);

  const setTheme = (next: CustosTheme) => {
    const resolved = normalizeCustosTheme(next);
    if (resolved === theme) return;

    const applyTheme = () => {
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-theme', resolved);
      }
      setThemeState(resolved);
    };

    const canAnimate =
      typeof window !== 'undefined' &&
      typeof document !== 'undefined' &&
      typeof (document as ViewTransitionDoc).startViewTransition === 'function' &&
      !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (canAnimate) {
      try {
        (document as ViewTransitionDoc).startViewTransition?.(() => {
          applyTheme();
        });
      } catch {
        applyTheme();
      }
    } else {
      applyTheme();
    }

    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, resolved);
      } catch {
        // Ignore storage write errors in restricted privacy modes
      }
    }
  };

  const toggleTheme = () => {
    setTheme(theme === 'day' ? 'studio' : 'day');
  };

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx) return ctx;
  const current =
    typeof document !== 'undefined'
      ? normalizeCustosTheme(document.documentElement.getAttribute('data-theme'))
      : 'day';
  return {
    theme: current,
    setTheme: (next: CustosTheme) => {
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-theme', normalizeCustosTheme(next));
      }
    },
    toggleTheme: () => {},
  };
}

/** Cursor-aware radial spotlight updater for `.custos-interactive-card` */
export function handleCardSpotlight(e: React.MouseEvent<HTMLElement>): void {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
  el.style.setProperty('--my', `${e.clientY - rect.top}px`);
}
