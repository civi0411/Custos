import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Clock, Globe, List, Search } from 'lucide-react';
import { getProductDocs } from '../data/productDocsCatalog';
import { ACCENT_TOKENS } from '../data/topicCatalog';
import { useI18n } from '../i18n/context';
import { MarkdownRenderer } from '../components/docs/MarkdownRenderer';

interface DocsPageProps {
  activeSlug?: string;
  onSelectSlug: (slug: string) => void;
}

export const DocsPage: React.FC<DocsPageProps> = ({ activeSlug, onSelectSlug }) => {
  const { t, locale } = useI18n();
  const { chapters, guides } = useMemo(() => getProductDocs(locale), [locale]);

  const [query, setQuery] = useState('');
  const [activeHeading, setActiveHeading] = useState<string>('');

  const currentIndex = useMemo(() => {
    if (!guides.length || !activeSlug) return 0;
    const idx = guides.findIndex((g) => g.slug === activeSlug);
    return idx >= 0 ? idx : 0;
  }, [activeSlug, guides]);

  const guide = guides[currentIndex] ?? guides[0];
  const prevGuide = currentIndex > 0 ? guides[currentIndex - 1] : null;
  const nextGuide =
    currentIndex < guides.length - 1 ? guides[currentIndex + 1] : null;

  const filteredChapters = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chapters;
    return chapters
      .map((chapter) => ({
        ...chapter,
        items: chapter.items.filter((item) => {
          const full = guides.find((g) => g.slug === item.slug);
          return (
            item.title.toLowerCase().includes(q) ||
            chapter.title.toLowerCase().includes(q) ||
            (full?.summary.toLowerCase().includes(q) ?? false) ||
            (full?.markdown.toLowerCase().includes(q) ?? false)
          );
        }),
      }))
      .filter((chapter) => chapter.items.length > 0);
  }, [chapters, guides, query]);

  useEffect(() => {
    if (!guide?.toc.length) {
      setActiveHeading('');
      return undefined;
    }
    setActiveHeading(guide.toc[0].id);

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveHeading(entry.target.id);
            break;
          }
        }
      },
      { rootMargin: '-90px 0px -65% 0px', threshold: 0.1 }
    );

    for (const item of guide.toc) {
      const el = document.getElementById(item.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [guide]);

  if (guides.length === 0 || !guide) {
    return (
      <div className="custos-page-enter py-20">
        <div className="mx-auto max-w-lg px-4 text-center">
          <div className="custos-mascot-well mx-auto grid size-20 place-items-center rounded-3xl p-2.5 shadow-2xs">
            <img
              src="/mascots/custos-owl.png"
              alt="Custos Owl"
              width={64}
              height={64}
              className="h-full w-full object-contain"
            />
          </div>
          <h1 className="mt-4 text-xl font-extrabold text-[var(--c-ink)]">
            {t.nav.docs}
          </h1>
        </div>
      </div>
    );
  }

  const tokens = ACCENT_TOKENS[guide.accent];
  const showFallbackNote =
    (locale === 'de' || locale === 'zh') && Boolean(t.docsUi.englishFallbackNote);

  return (
    <div className="custos-page-enter py-8 sm:py-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        {/* Mobile Chapter & TOC Selectors */}
        <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:hidden">
          <label className="block">
            <span className="mb-1 block text-[11px] font-bold text-[var(--c-muted)]">
              {t.docsUi.selectGuideLabel}
            </span>
            <select
              value={guide.slug}
              onChange={(e) => onSelectSlug(e.target.value)}
              className="w-full rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] px-3.5 py-2.5 text-xs font-semibold text-[var(--c-ink)] shadow-2xs outline-none focus:border-[var(--accent-sky-text)]"
            >
              {chapters.map((ch) => (
                <optgroup key={ch.id} label={ch.title}>
                  {ch.items.map((it) => (
                    <option key={it.slug} value={it.slug}>
                      {it.title}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>

          {guide.toc.length > 0 && (
            <label className="block">
              <span className="mb-1 flex items-center gap-1 text-[11px] font-bold text-[var(--c-muted)]">
                <List className="size-3" aria-hidden="true" />
                <span>{t.docsUi.onThisPage}</span>
              </span>
              <select
                value={activeHeading}
                onChange={(e) => {
                  const targetId = e.target.value;
                  setActiveHeading(targetId);
                  document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="w-full rounded-2xl border border-[var(--c-border)] bg-[var(--c-card)] px-3.5 py-2.5 text-xs font-semibold text-[var(--c-ink)] shadow-2xs outline-none focus:border-[var(--accent-sky-text)]"
              >
                {guide.toc.map((tItem) => (
                  <option key={tItem.id} value={tItem.id}>
                    {tItem.level === 3 ? `  — ${tItem.text}` : tItem.text}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {/* 3-Column Symmetric Reading Layout */}
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left Sidebar: Search + Chapters */}
          <aside className="hidden lg:col-span-3 lg:block">
            <div className="lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:pr-2">
              <div className="relative mb-4">
                <Search
                  className="pointer-events-none absolute top-2 left-3 size-3.5 text-[var(--c-muted)]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label={t.docsUi.searchPlaceholder}
                  placeholder={t.docsUi.searchPlaceholder}
                  className="h-8 w-full rounded-full border border-[var(--c-border)] bg-[var(--c-card)] pr-3 pl-8.5 text-xs text-[var(--c-ink)] placeholder-[var(--c-muted)] shadow-2xs outline-none focus:border-[var(--accent-sky-text)]"
                />
              </div>

              <nav className="space-y-5" aria-label={t.nav.docs}>
                {filteredChapters.map((chapter) => (
                  <div key={chapter.id}>
                    <div className="mb-1.5 px-2 text-[10px] font-extrabold tracking-wide text-[var(--c-muted)] uppercase">
                      {chapter.title}
                    </div>
                    <ul className="space-y-0.5">
                      {chapter.items.map((item) => {
                        const selected = item.slug === guide.slug;
                        return (
                          <li key={item.slug}>
                            <button
                              type="button"
                              onClick={() => onSelectSlug(item.slug)}
                              className={`flex w-full cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-left text-xs transition ${
                                selected
                                  ? 'border border-[var(--c-border)] bg-[var(--c-card)] font-bold text-[var(--c-ink)] shadow-2xs'
                                  : 'border border-transparent font-medium text-[var(--c-body)] hover:bg-[var(--c-surface)] hover:text-[var(--c-ink)]'
                              }`}
                            >
                              <span className="custos-mascot-well grid size-5 shrink-0 place-items-center rounded-md p-0.5">
                                <img
                                  src={item.mascot}
                                  alt=""
                                  width={14}
                                  height={14}
                                  className="h-full w-full object-contain"
                                />
                              </span>
                              <span className="leading-snug">{item.title}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </nav>
            </div>
          </aside>

          {/* Center Reading Card */}
          <article className="min-w-0 lg:col-span-6 xl:col-span-7">
            {showFallbackNote && (
              <div className="mb-4 flex items-center gap-2.5 rounded-2xl border border-[var(--accent-sky-border)] bg-[var(--accent-sky-bg)] px-4 py-2.5 text-xs font-medium text-[var(--accent-sky-text)]">
                <Globe className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{t.docsUi.englishFallbackNote}</span>
              </div>
            )}

            <div className="custos-card rounded-2xl p-5 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--c-border)] pb-4">
                <div className="flex items-center gap-2.5">
                  <div className="custos-mascot-well grid size-9 shrink-0 place-items-center rounded-xl p-1 shadow-2xs">
                    <img
                      src={guide.mascot}
                      alt=""
                      width={28}
                      height={28}
                      className="h-full w-full object-contain"
                    />
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${tokens.pill}`}
                  >
                    <BookOpen className="size-3" aria-hidden="true" />
                    <span>{guide.chapterTitle}</span>
                  </span>
                </div>

                <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--c-border)] bg-[var(--c-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--c-muted)]">
                  <Clock className="size-3" aria-hidden="true" />
                  <span>
                    {guide.readMinutes} {t.docsUi.readMinutesSuffix}
                  </span>
                </span>
              </div>

              <h1 className="mt-5 text-2xl leading-tight font-extrabold tracking-tight text-[var(--c-ink)] sm:text-3xl">
                {guide.title}
              </h1>
              <p className="mt-2.5 text-sm leading-relaxed text-[var(--c-body)]">
                {guide.summary}
              </p>

              <div className="mt-6 border-t border-[var(--c-border)] pt-5">
                <MarkdownRenderer content={guide.markdown} onSelectSlug={onSelectSlug} />
              </div>

              <div className="mt-10 grid items-stretch gap-2.5 border-t border-[var(--c-border)] pt-5 sm:grid-cols-2">
                {prevGuide ? (
                  <button
                    type="button"
                    onClick={() => onSelectSlug(prevGuide.slug)}
                    className="flex h-full cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] p-2.5 text-left transition hover:bg-[var(--c-surface)]"
                  >
                    <span className="custos-mascot-well grid size-7.5 shrink-0 place-items-center rounded-lg p-1">
                      <img
                        src={prevGuide.mascot}
                        alt=""
                        width={22}
                        height={22}
                        className="h-full w-full object-contain"
                      />
                    </span>
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--c-muted)]">
                        <ArrowLeft className="size-3" aria-hidden="true" />
                        <span>{t.docsUi.prevLabel}</span>
                      </span>
                      <div className="mt-0.5 truncate text-xs font-bold text-[var(--c-ink)]">
                        {prevGuide.title}
                      </div>
                    </div>
                  </button>
                ) : (
                  <div />
                )}

                {nextGuide && (
                  <button
                    type="button"
                    onClick={() => onSelectSlug(nextGuide.slug)}
                    className="flex h-full cursor-pointer items-center justify-end gap-2.5 rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] p-2.5 text-right transition hover:bg-[var(--c-surface)]"
                  >
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--c-muted)]">
                        <span>{t.docsUi.nextLabel}</span>
                        <ArrowRight className="size-3" aria-hidden="true" />
                      </span>
                      <div className="mt-0.5 truncate text-xs font-bold text-[var(--c-ink)]">
                        {nextGuide.title}
                      </div>
                    </div>
                    <span className="custos-mascot-well grid size-7.5 shrink-0 place-items-center rounded-lg p-1">
                      <img
                        src={nextGuide.mascot}
                        alt=""
                        width={22}
                        height={22}
                        className="h-full w-full object-contain"
                      />
                    </span>
                  </button>
                )}
              </div>
            </div>
          </article>

          {/* Right Sidebar: Outline */}
          <aside className="hidden lg:col-span-3 xl:col-span-2 lg:block">
            {guide.toc.length > 0 && (
              <div className="sticky top-24">
                <div className="mb-3 text-[11px] font-extrabold tracking-wide text-[var(--c-muted)] uppercase">
                  {t.docsUi.onThisPage}
                </div>
                <ul className="space-y-2 border-l border-[var(--c-border)] pl-3 text-xs">
                  {guide.toc.map((item) => {
                    const active = activeHeading === item.id;
                    return (
                      <li key={item.id} className={item.level === 3 ? 'pl-2.5' : ''}>
                        <a
                          href={`#/docs/${guide.slug}`}
                          onClick={(e) => {
                            e.preventDefault();
                            document.getElementById(item.id)?.scrollIntoView({
                              behavior: 'smooth',
                            });
                            setActiveHeading(item.id);
                          }}
                          className={`block leading-snug transition ${
                            active
                              ? 'font-bold text-[var(--c-ink)]'
                              : 'text-[var(--c-muted)] hover:text-[var(--c-ink)]'
                          }`}
                        >
                          {item.text}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
};
