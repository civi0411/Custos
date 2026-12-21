import React, { useEffect, useState } from 'react';
import { Menu, Search, X } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { LanguageSwitcher } from '../ui/LanguageSwitcher';
import { ThemeToggle } from '../ui/ThemeToggle';

export type WebsiteRoute =
  | 'home'
  | 'workbenches'
  | 'bots'
  | 'docs'
  | 'changelog'
  | 'download';

interface NavbarProps {
  route: WebsiteRoute;
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
  onOpenPalette: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({ route, onNavigate, onOpenPalette }) => {
  const { t } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [route]);

  useEffect(() => {
    if (!mobileMenuOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  const navItems: { id: WebsiteRoute; label: string; href: string }[] = [
    { id: 'home', label: t.nav.overview, href: '#/' },
    { id: 'workbenches', label: t.nav.workbenches, href: '#/workbenches' },
    { id: 'bots', label: t.nav.bots, href: '#/bots' },
    { id: 'docs', label: t.nav.docs, href: '#/docs' },
    { id: 'changelog', label: t.nav.changelog, href: '#/changelog' },
    { id: 'download', label: t.nav.download, href: '#/download' },
  ];

  const handleSelect = (target: WebsiteRoute) => {
    setMobileMenuOpen(false);
    onNavigate(target);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--c-border)] bg-[var(--c-header-bg)] backdrop-blur-md">
      <div className="mx-auto flex h-13.5 max-w-7xl items-center justify-between gap-2.5 px-4 sm:px-6">
        {/* Left Zone: Brand Mascot + Wordmark */}
        <a
          href="#/"
          onClick={(e) => {
            e.preventDefault();
            handleSelect('home');
          }}
          className="group flex shrink-0 items-center gap-2.5 text-[15px] font-extrabold tracking-tight text-[var(--c-ink)]"
        >
          <span className="custos-mascot-well grid size-8 place-items-center overflow-hidden rounded-full p-1">
            <img
              src="/mascots/custos-owl.png"
              alt="Custos Owl"
              width={26}
              height={26}
              className="custos-mascot-wiggle h-full w-full object-contain"
            />
          </span>
          <span>Custos</span>
        </a>

        {/* Center Zone: Compact Symmetric 6-Tab Navigation Dock */}
        <nav
          className="hidden items-center gap-0.5 rounded-full border border-[var(--c-border-frame)] bg-[var(--c-card)]/75 p-1 shadow-2xs backdrop-blur-md lg:flex"
          aria-label="Primary"
        >
          {navItems.map((item) => {
            const active = route === item.id;
            return (
              <a
                key={item.id}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  handleSelect(item.id);
                }}
                className={`inline-flex h-7 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap transition ${
                  active
                    ? 'border border-[var(--c-border-frame)] bg-[var(--c-surface)] text-[var(--c-ink)] shadow-2xs'
                    : 'border border-transparent text-[var(--c-body)] hover:text-[var(--c-ink)]'
                }`}
              >
                {active && (
                  <span
                    className="size-1.5 rounded-full bg-[var(--c-honey)]"
                    aria-hidden="true"
                  />
                )}
                {item.label}
              </a>
            );
          })}
        </nav>

        {/* Right Zone: Uniform 30px Micro-Controls */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label={`${t.nav.quickSearch} (Cmd+K)`}
            title={`${t.nav.quickSearch} (⌘K)`}
            className="custos-ctl-pill inline-flex cursor-pointer items-center justify-center gap-1 bg-[var(--c-card)] px-2 text-[11px] font-semibold text-[var(--c-body)] shadow-2xs transition hover:bg-[var(--c-surface)] hover:text-[var(--c-ink)]"
          >
            <Search className="size-3.5 shrink-0 text-[var(--c-muted)]" aria-hidden="true" />
            <kbd className="font-mono-soft hidden text-[10px] font-bold text-[var(--c-muted)] sm:inline">
              ⌘K
            </kbd>
          </button>

          <div className="hidden sm:block">
            <LanguageSwitcher />
          </div>

          <ThemeToggle />

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="custos-mobile-nav-drawer"
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            className="custos-ctl-pill inline-flex w-[30px] cursor-pointer items-center justify-center bg-[var(--c-card)] text-[var(--c-ink)] shadow-2xs transition hover:bg-[var(--c-surface)] lg:hidden"
          >
            {mobileMenuOpen ? <X className="size-3.5" /> : <Menu className="size-3.5" />}
          </button>
        </div>
      </div>

      {/* Responsive Mobile & Tablet Drawer (< lg) */}
      {mobileMenuOpen && (
        <div
          id="custos-mobile-nav-drawer"
          className="border-t border-[var(--c-border)] bg-[var(--c-bg)] px-4 pt-3 pb-4 lg:hidden"
        >
          <nav className="grid grid-cols-2 gap-1.5" aria-label="Mobile Primary">
            {navItems.map((item) => {
              const active = route === item.id;
              return (
                <a
                  key={item.id}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    handleSelect(item.id);
                  }}
                  className={`flex h-8.5 items-center justify-center rounded-xl px-2.5 text-center text-xs font-semibold transition ${
                    active
                      ? 'border border-[var(--c-border)] bg-[var(--c-card)] text-[var(--c-ink)] shadow-2xs'
                      : 'border border-[var(--c-border)]/60 bg-[var(--c-surface)]/55 text-[var(--c-body)] hover:bg-[var(--c-card)] hover:text-[var(--c-ink)]'
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                </a>
              );
            })}
          </nav>

          <div className="mt-3 grid gap-2 border-t border-[var(--c-border)] pt-3 sm:grid-cols-2">
            <LanguageSwitcher fullWidth />
            <ThemeToggle fullWidth />
          </div>
        </div>
      )}
    </header>
  );
};
