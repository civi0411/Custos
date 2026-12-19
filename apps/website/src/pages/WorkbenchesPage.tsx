import React, { useEffect, useState } from 'react';
import { BookOpen, Download } from 'lucide-react';
import { useI18n } from '../i18n/context';
import { pickLocale, type LocalizedText } from '../i18n/types';
import { DEEP_WORKBENCHES } from '../data/workbenchesDeepData';
import { ACCENT_TOKENS, type WorkbenchTopicId } from '../data/topicCatalog';
import { handleCardSpotlight } from '../theme/ThemeContext';
import { LoopingClipStage } from '../components/showcase/LoopingClipStage';
import { CustosIcon } from '../components/ui/CustosIcon';
import { Reveal } from '../components/ui/Reveal';
import type { WebsiteRoute } from '../components/sections/Navbar';

interface WorkbenchesPageProps {
  initialTopic?: WorkbenchTopicId;
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
}

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

const UI = {
  bestForLabel: L('Dành cho:', 'Best for:', 'Ideal für:', '适用人群：'),
  readGuideCta: L('Đọc hướng dẫn', 'Read Guide', 'Handbuch lesen', '阅读指南'),
  downloadAddonCta: L('Xem trong Tải về', 'Get in Download', 'Im Download-Bereich', '前往下载页启用'),
  capKicker: L('6 năng lực chuyên sâu', '6 core capabilities', '6 Kernfunktionen', '6 大核心工作能力'),
  capHeading: L('Công cụ bên trong', 'Built inside', 'Werkzeuge in', '内置核心工具：'),
};

export const WorkbenchesPage: React.FC<WorkbenchesPageProps> = ({
  initialTopic,
  onNavigate,
}) => {
  const { t, locale } = useI18n();
  const [selectedId, setSelectedId] = useState<WorkbenchTopicId>(
    initialTopic ?? 'copilot'
  );
  const [slideIdx, setSlideIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (initialTopic) {
      setSelectedId(initialTopic);
      setSlideIdx(0);
    }
  }, [initialTopic]);

  const selectWorkbench = (id: WorkbenchTopicId) => {
    setSelectedId(id);
    setSlideIdx(0);
    if (typeof window !== 'undefined') {
      const targetHash = `#/workbenches/${id}`;
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
    }
  };

  const current =
    DEEP_WORKBENCHES.find((wb) => wb.id === selectedId) ?? DEEP_WORKBENCHES[0];
  const tokens = ACCENT_TOKENS[current.accent];
  const activeSlide = current.slides[slideIdx] ?? current.slides[0];

  return (
    <div className="custos-page-enter py-7 sm:py-9">
      <div className="mx-auto max-w-7xl space-y-8 px-4 sm:px-6">
        {/* Compact Page Header */}
        <div className="mx-auto max-w-2xl text-center">
          <span className="accent-pill-mint inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
            {t.overviewSections.wbTeaserKicker}
          </span>
          <h1 className="custos-text-balance mt-2.5 text-2xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-3xl">
            {t.overviewSections.wbTeaserHeading}
          </h1>
          <p className="custos-text-balance mt-2 text-xs leading-relaxed text-[var(--c-body)] sm:text-sm">
            {t.overviewSections.wbTeaserSubheading}
          </p>
        </div>

        {/* Symmetric 4-Owl Topic Selector + Accordion 3-Slide Stage Deck */}
        <section aria-label={pickLocale(locale, current.name)}>
          <div
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocusCapture={() => setPaused(true)}
            onBlurCapture={() => setPaused(false)}
            className="custos-card overflow-hidden rounded-2xl"
          >
            {/* Top Symmetric 4-Owl Selector Bar */}
            <div
              className="grid grid-cols-2 items-stretch border-b border-[var(--c-border)] bg-[var(--c-surface)]/75 lg:grid-cols-4"
              role="tablist"
              aria-label={t.nav.workbenches}
            >
              {DEEP_WORKBENCHES.map((topic, idx) => {
                const active = topic.id === current.id;
                const topicTokens = ACCENT_TOKENS[topic.accent];
                return (
                  <button
                    key={topic.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onMouseMove={handleCardSpotlight}
                    onClick={() => selectWorkbench(topic.id)}
                    className={`custos-interactive-card group relative flex h-full cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-left transition ${
                      idx > 0 ? 'lg:border-l lg:border-[var(--c-border)]' : ''
                    } ${
                      active
                        ? 'bg-[var(--c-card)] text-[var(--c-ink)]'
                        : 'text-[var(--c-body)] hover:bg-[var(--c-card)]/65 hover:text-[var(--c-ink)]'
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className={`absolute inset-x-0 top-0 h-1 ${topicTokens.bar}`}
                      />
                    )}
                    <div className="custos-mascot-well grid size-8.5 shrink-0 place-items-center rounded-full p-1">
                      <img
                        src={topic.mascot}
                        alt={pickLocale(locale, topic.name)}
                        width={28}
                        height={28}
                        className="custos-mascot-wiggle h-full w-full object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-extrabold text-[var(--c-ink)] sm:text-sm">
                          {pickLocale(locale, topic.name)}
                        </span>
                        <span
                          className={`hidden shrink-0 rounded-full border px-2 py-0 text-[10px] font-bold sm:inline-block ${
                            topic.isDefault
                              ? 'accent-pill-mint'
                              : 'border-[var(--c-border)] bg-[var(--c-bg)] text-[var(--c-muted)]'
                          }`}
                        >
                          {topic.isDefault
                            ? t.downloadUi.defaultBadge
                            : t.downloadUi.onDemandBadge}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Wide 16:10 Stage + Accordion 3-Slide Controls */}
            <div className="grid grid-cols-1 items-center gap-5 p-4 sm:p-5 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <LoopingClipStage
                  slotId={activeSlide.slotId}
                  autoAdvance={!paused}
                  onCycleComplete={() => setSlideIdx((prev) => (prev + 1) % current.slides.length)}
                  onPrev={() => setSlideIdx((prev) => (prev - 1 + current.slides.length) % current.slides.length)}
                  onNext={() => setSlideIdx((prev) => (prev + 1) % current.slides.length)}
                />
              </div>

              <div
                className={`flex h-full flex-col justify-between rounded-2xl border p-4 lg:col-span-4 ${tokens.softCard}`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${tokens.pill}`}
                    >
                      {pickLocale(locale, current.statusBadge)}
                    </span>
                    <span className="font-mono-soft text-[11px] font-semibold text-[var(--c-muted)]">
                      0{slideIdx + 1}/0{current.slides.length}
                    </span>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed font-medium text-[var(--c-body)]">
                    {pickLocale(locale, current.tagline)}
                  </p>

                  <div className="mt-3 space-y-1.5" role="tablist">
                    {current.slides.map((slide, idx) => {
                      const isSlideActive = idx === slideIdx;
                      return (
                        <button
                          key={slide.slotId}
                          type="button"
                          role="tab"
                          aria-selected={isSlideActive}
                          onClick={() => setSlideIdx(idx)}
                          className={`relative w-full cursor-pointer overflow-hidden rounded-xl border px-3 py-2.5 text-left transition ${
                            isSlideActive
                              ? 'border-[var(--c-border-frame)] bg-[var(--c-card)] shadow-2xs'
                              : 'border-transparent bg-[var(--c-card)]/55 hover:border-[var(--c-border)] hover:bg-[var(--c-card)]/90'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`grid size-7 shrink-0 place-items-center rounded-lg border ${
                                isSlideActive
                                  ? tokens.pill
                                  : 'border-[var(--c-border)] bg-[var(--c-bg)] text-[var(--c-muted)]'
                              }`}
                            >
                              <CustosIcon iconKey={slide.iconKey} className="size-3.5" />
                            </span>
                            <span className="truncate text-xs font-bold text-[var(--c-ink)] sm:text-[13px]">
                              {pickLocale(locale, slide.title)}
                            </span>
                          </div>

                          {isSlideActive && (
                            <p className="mt-2 text-xs leading-relaxed text-[var(--c-body)]">
                              {pickLocale(locale, slide.summary)}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-[var(--c-border)]/75 pt-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('docs', current.docSlug)}
                    className="custos-btn-secondary custos-btn-sm"
                  >
                    <BookOpen className="size-3.5 text-[var(--c-body)]" aria-hidden="true" />
                    <span>{pickLocale(locale, UI.readGuideCta)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate('download', `workbench-${current.id}`)}
                    className="custos-btn-primary custos-btn-sm"
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    <span>{pickLocale(locale, UI.downloadAddonCta)}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Single-Line Best For Strip */}
            <div className="border-t border-[var(--c-border)] bg-[var(--c-surface)]/55 px-4 py-2.5 text-center text-xs text-[var(--c-body)] sm:px-5 sm:text-left">
              <strong className="font-extrabold text-[var(--c-ink)]">
                {pickLocale(locale, UI.bestForLabel)}{' '}
              </strong>
              <span>{pickLocale(locale, current.bestFor)}</span>
            </div>
          </div>
        </section>

        {/* Complete 6-Capability Feature Matrix (all details visible + click jumps to matching demo clip) */}
        <section className="pt-4">
          <div className="custos-divider mb-8" aria-hidden="true" />
          <Reveal className="flex flex-col items-center justify-between gap-2 text-center sm:flex-row sm:text-left">
            <h2 className="text-lg font-extrabold tracking-tight text-[var(--c-ink)] sm:text-xl">
              {`${pickLocale(locale, UI.capHeading)} ${pickLocale(locale, current.name)}`}
            </h2>
            <span
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${tokens.pill}`}
            >
              {pickLocale(locale, UI.capKicker)}
            </span>
          </Reveal>

          <div className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {current.capabilities.map((cap, idx) => {
              const linkedSlideIdx = idx % current.slides.length;
              const isPlayingLinked = linkedSlideIdx === slideIdx;
              return (
                <button
                  key={`${current.id}-cap-${idx}`}
                  type="button"
                  onMouseMove={handleCardSpotlight}
                  onClick={() => setSlideIdx(linkedSlideIdx)}
                  className={`custos-card custos-interactive-card custos-card-lift relative flex h-full cursor-pointer flex-col items-start overflow-hidden rounded-2xl p-4.5 text-left transition ${
                    isPlayingLinked ? tokens.activeRing : ''
                  }`}
                >
                  {isPlayingLinked && (
                    <span
                      className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] ${tokens.bar}`}
                      aria-hidden="true"
                    />
                  )}
                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={`grid size-8 shrink-0 place-items-center rounded-full border ${
                        isPlayingLinked
                          ? tokens.pill
                          : 'border-[var(--c-border)] bg-[var(--c-stage)] text-[var(--c-muted)]'
                      }`}
                    >
                      <CustosIcon iconKey={cap.iconKey} className="size-3.5" />
                    </span>
                    <span className="font-mono-soft text-[10px] font-bold text-[var(--c-muted)]">
                      {`0${idx + 1} · Clip 0${linkedSlideIdx + 1}`}
                    </span>
                  </div>
                  <h3 className="mt-3 text-xs font-extrabold text-[var(--c-ink)] sm:text-sm">
                    {pickLocale(locale, cap.title)}
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--c-body)]">
                    {pickLocale(locale, cap.desc)}
                  </p>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
