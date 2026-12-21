import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, ChevronDown, Download, Sparkles } from 'lucide-react';
import { useI18n } from '../i18n/context';
import { pickLocale, type ChangelogCategory } from '../i18n/types';
import { CHANGELOG_RELEASES } from '../data/changelogEntries';
import { ACCENT_TOKENS } from '../data/topicCatalog';
import type { MascotAccent } from '../data/productDocsTypes';
import { handleCardSpotlight } from '../theme/ThemeContext';
import type { WebsiteRoute } from '../components/sections/Navbar';

interface ChangelogPageProps {
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
}

const CATEGORY_ACCENT: Record<ChangelogCategory, MascotAccent> = {
  workbenches: 'mint',
  bots: 'peach',
  mobile: 'sky',
  performance: 'amber',
};

export const ChangelogPage: React.FC<ChangelogPageProps> = ({ onNavigate }) => {
  const { t, locale } = useI18n();
  const [filter, setFilter] = useState<'all' | ChangelogCategory>('all');
  const [openVersion, setOpenVersion] = useState<string | null>(
    CHANGELOG_RELEASES[0]?.version ?? null
  );

  const filterLabels: Record<ChangelogCategory, string> = {
    workbenches: t.changelogUi.filters.workbenches,
    bots: t.changelogUi.filters.bots,
    mobile: t.changelogUi.filters.mobile,
    performance: t.changelogUi.filters.performance,
  };

  const filterTabs: { id: 'all' | ChangelogCategory; label: string }[] = [
    { id: 'all', label: t.changelogUi.allFilter },
    { id: 'workbenches', label: filterLabels.workbenches },
    { id: 'bots', label: filterLabels.bots },
    { id: 'mobile', label: filterLabels.mobile },
    { id: 'performance', label: filterLabels.performance },
  ];

  const visibleReleases = useMemo(() => {
    if (filter === 'all') return CHANGELOG_RELEASES;
    return CHANGELOG_RELEASES.map((rel) => ({
      ...rel,
      items: rel.items.filter((it) => it.category === filter),
    })).filter((rel) => rel.items.length > 0);
  }, [filter]);

  return (
    <div className="custos-page-enter py-7 sm:py-9">
      <div className="mx-auto max-w-4xl space-y-7 px-4 sm:px-6">
        {/* Compact Header + Filter Pills */}
        <div className="mx-auto max-w-2xl text-center">
          <span className="accent-pill-amber inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
            <Sparkles className="size-3" aria-hidden="true" />
            <span>{t.changelogUi.kicker}</span>
          </span>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-3xl">
            {t.changelogUi.heading}
          </h1>

          <div
            className="mt-4 flex flex-wrap items-center justify-center gap-1.5"
            role="tablist"
            aria-label={t.changelogUi.kicker}
          >
            {filterTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(tab.id)}
                  className={
                    active
                      ? 'custos-btn-primary custos-btn-sm'
                      : 'custos-btn-secondary custos-btn-sm'
                  }
                >
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Scannable Expandable Release Timeline */}
        <div className="space-y-3">
          {visibleReleases.map((release) => {
            const relTokens = ACCENT_TOKENS[release.accent];
            const expanded = filter !== 'all' || openVersion === release.version;
            return (
              <article
                key={release.version}
                id={`release-${release.version}`}
                onMouseMove={handleCardSpotlight}
                className="custos-card custos-interactive-card overflow-hidden rounded-2xl"
              >
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() =>
                    setOpenVersion((prev) =>
                      prev === release.version ? null : release.version
                    )
                  }
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[var(--c-surface)]/55 sm:px-5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="custos-mascot-well grid size-9 shrink-0 place-items-center rounded-xl p-1 shadow-2xs">
                      <img
                        src={release.mascot}
                        alt={release.version}
                        width={28}
                        height={28}
                        className="h-full w-full object-contain"
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-mono-soft rounded-full border px-2 py-0 text-[11px] font-extrabold ${relTokens.pill}`}
                        >
                          v{release.version.replace(/^v/, '')}
                        </span>
                        <span className="truncate text-sm font-extrabold text-[var(--c-ink)] sm:text-[15px]">
                          {pickLocale(locale, release.title)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--c-muted)]">
                        <span className="inline-flex items-center gap-1 font-mono-soft">
                          <Calendar className="size-3" aria-hidden="true" />
                          {release.date}
                        </span>
                        <span>·</span>
                        <span className="truncate">{pickLocale(locale, release.tag)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono-soft rounded-full border border-[var(--c-border)] bg-[var(--c-bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--c-muted)]">
                      {release.items.length}
                    </span>
                    <ChevronDown
                      className={`size-4 text-[var(--c-muted)] transition-transform duration-150 ${
                        expanded ? 'rotate-180 text-[var(--c-ink)]' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {expanded && (
                  <ul className="divide-y divide-[var(--c-border)]/70 border-t border-[var(--c-border)] bg-[var(--c-bg)]/45 px-4 py-1 sm:px-5">
                    {release.items.map((item, idx) => {
                      const catAccent = CATEGORY_ACCENT[item.category];
                      const catTokens = ACCENT_TOKENS[catAccent];
                      return (
                        <li
                          key={`${release.version}-${idx}`}
                          className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-start sm:gap-3"
                        >
                          <span
                            className={`inline-flex w-fit shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${catTokens.pill}`}
                          >
                            <CheckCircle2 className="size-3 shrink-0" aria-hidden="true" />
                            <span>{filterLabels[item.category]}</span>
                          </span>
                          <p className="text-xs leading-relaxed text-[var(--c-ink)] sm:text-[13px]">
                            {pickLocale(locale, item.text)}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </article>
            );
          })}
        </div>

        {/* Compact Download CTA Strip */}
        <div className="custos-card flex flex-col items-center justify-between gap-3 rounded-2xl p-4 text-center sm:flex-row sm:px-5 sm:text-left">
          <p className="text-xs font-semibold text-[var(--c-body)]">
            {t.changelogUi.howToUpdateHint}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('download')}
            className="custos-btn-primary custos-btn-sm shrink-0"
          >
            <Download className="size-3.5" aria-hidden="true" />
            <span>{t.nav.download}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
