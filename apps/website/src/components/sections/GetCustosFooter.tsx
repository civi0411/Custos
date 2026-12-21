import React from 'react';
import { useI18n } from '../../i18n/context';
import type { WebsiteRoute } from './Navbar';

interface GetCustosFooterProps {
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
}

export const GetCustosFooter: React.FC<GetCustosFooterProps> = ({ onNavigate }) => {
  const { t } = useI18n();

  const links: { route: WebsiteRoute; label: string; href: string }[] = [
    { route: 'home', label: t.nav.overview, href: '#/' },
    { route: 'workbenches', label: t.nav.workbenches, href: '#/workbenches' },
    { route: 'bots', label: t.nav.bots, href: '#/bots' },
    { route: 'docs', label: t.nav.docs, href: '#/docs' },
    { route: 'changelog', label: t.nav.changelog, href: '#/changelog' },
    { route: 'download', label: t.nav.download, href: '#/download' },
  ];

  return (
    <footer className="relative bg-[var(--c-surface)]/55 py-11">
      <div className="custos-divider absolute inset-x-0 top-0" aria-hidden="true" />
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="group flex items-center gap-3.5">
            <div className="custos-mascot-well grid size-11 shrink-0 place-items-center rounded-full p-1.5">
              <img
                src="/mascots/custos-owl.png"
                alt="Custos Snowy Owl"
                width={36}
                height={36}
                className="custos-mascot-wiggle h-full w-full object-contain"
              />
            </div>
            <div className="max-w-md">
              <div className="text-base font-extrabold text-[var(--c-ink)]">Custos</div>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--c-body)]">
                {t.footer.tagline}
              </p>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1" aria-label="Footer">
            {links.map((link) => (
              <a
                key={link.route}
                href={link.href}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(link.route);
                }}
                className="inline-flex h-7 items-center justify-center rounded-full border border-transparent px-2.5 text-xs font-semibold whitespace-nowrap text-[var(--c-body)] transition hover:border-[var(--c-border)] hover:bg-[var(--c-card)] hover:text-[var(--c-ink)]"
              >
                {link.label}
              </a>
            ))}
          </nav>
        </div>

        <div className="mt-6 flex flex-col justify-between gap-2 border-t border-[var(--c-border)] pt-5 text-xs text-[var(--c-muted)] sm:flex-row">
          <span>{t.footer.note}</span>
          <span>{t.footer.copyright}</span>
        </div>
      </div>
    </footer>
  );
};
