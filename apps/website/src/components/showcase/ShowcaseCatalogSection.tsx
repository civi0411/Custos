import React, { useMemo, useState } from 'react';
import { ArrowUpRight, Film } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { pickLocale, type LocalizedText } from '../../i18n/types';
import { ACCENT_TOKENS } from '../../data/topicCatalog';
import { SHOWCASE_CLIPS, type ShowcaseClipSpec } from '../../data/showcaseClips';
import type { WebsiteRoute } from '../sections/Navbar';
import { LoopingClipStage } from './LoopingClipStage';
import { Reveal } from '../ui/Reveal';

interface ShowcaseCatalogSectionProps {
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
}

type FilterId = 'all' | 'rooms' | 'copilot' | 'coding' | 'research' | 'quant' | 'team';

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

const FILTERS: { id: FilterId; label: LocalizedText; match: (c: ShowcaseClipSpec) => boolean }[] = [
  { id: 'all', label: L('Tất cả', 'All', 'Alle', '全部'), match: () => true },
  {
    id: 'rooms',
    label: L('Quản lý & Phòng', 'Rooms & Ops', 'Räume & Ops', '空间与总控'),
    match: (c) => c.groupId === 'overview-rooms',
  },
  { id: 'copilot', label: L('Copilot', 'Copilot', 'Copilot', 'Copilot'), match: (c) => c.targetSub === 'copilot' },
  { id: 'coding', label: L('Coding', 'Coding', 'Coding', 'Coding'), match: (c) => c.targetSub === 'coding' },
  { id: 'research', label: L('Research', 'Research', 'Research', 'Research'), match: (c) => c.targetSub === 'research' },
  { id: 'quant', label: L('Quant', 'Quant', 'Quant', 'Quant'), match: (c) => c.targetSub === 'quant' },
  {
    id: 'team',
    label: L('Boss, Bots & Mobile', 'Boss, Bots & Mobile', 'Boss, Bots & Mobile', 'Boss、Bot 与手机'),
    match: (c) => c.groupId === 'team-mobile',
  },
];

const COPY = {
  kicker: L(
    'Thư viện hoạt động thực tế · Đủ mọi Workbench & Agent',
    'Complete feature reel · Every Workbench & Agent flow',
    'Vollständige Funktions-Galerie · Alle Workbenches & Agenten',
    '全功能实景演示库 · 覆盖全部工作台与智能体管理'
  ),
  heading: L(
    'Xem trực tiếp từng tính năng và quy trình điều hành Agent',
    'Watch every workbench capability and agent control loop live',
    'Erleben Sie jede Workbench-Funktion und Agenten-Steuerung live',
    '直观浏览每一项工作台能力与完整的智能体协同监控流程'
  ),
  subheading: L(
    'Chọn nhóm bên dưới để lướt lần lượt toàn bộ các clip lặp thực tế — rê chuột vào khung để xem kỹ từng thao tác.',
    'Filter by workbench or agent management domain to inspect every looping walkthrough clip in full.',
    'Filtern Sie nach Workbench oder Agenten-Steuerung, um jeden Produkt-Clip vollständig anzusehen.',
    '按工作台或智能体管理分类筛选，逐一完整观看所有实景循环演示。'
  ),
  openPage: L('Mở trang chi tiết', 'Open deep dive', 'Details öffnen', '查看深度页面'),
};

export const ShowcaseCatalogSection: React.FC<ShowcaseCatalogSectionProps> = ({ onNavigate }) => {
  const { locale } = useI18n();
  const [filterId, setFilterId] = useState<FilterId>('all');
  const [activeIdx, setActiveIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  const filteredClips = useMemo(() => {
    const def = FILTERS.find((f) => f.id === filterId) ?? FILTERS[0];
    return SHOWCASE_CLIPS.filter(def.match);
  }, [filterId]);

  const safeIdx = activeIdx < filteredClips.length ? activeIdx : 0;
  const current = filteredClips[safeIdx] ?? SHOWCASE_CLIPS[0];

  const selectFilter = (next: FilterId) => {
    setFilterId(next);
    setActiveIdx(0);
  };

  const stepClip = (delta: number) => {
    setActiveIdx((prev) => (prev + delta + filteredClips.length) % filteredClips.length);
  };

  const canDeepLink = current.targetRoute === 'workbenches' || current.targetRoute === 'bots';

  return (
    <section
      id="showcase-reel"
      className="scroll-mt-20 py-12 sm:py-16"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="custos-divider mb-12" aria-hidden="true" />
        <Reveal className="mx-auto max-w-3xl text-center">
          <span className="accent-pill-lavender inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-[11px] font-semibold">
            <Film className="size-3" aria-hidden="true" />
            <span>{pickLocale(locale, COPY.kicker)}</span>
          </span>
          <h2 className="custos-text-balance mt-2.5 text-2xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-3xl">
            {pickLocale(locale, COPY.heading)}
          </h2>
          <p className="custos-text-balance mt-2 text-xs leading-relaxed text-[var(--c-body)] sm:text-sm">
            {pickLocale(locale, COPY.subheading)}
          </p>
        </Reveal>

        {/* Domain Filter Pills with Live Clip Counts */}
        <Reveal delay={60}>
          <div
            className="mt-5 flex flex-wrap items-center justify-center gap-1.5"
            role="tablist"
            aria-label={pickLocale(locale, COPY.kicker)}
          >
            {FILTERS.map((f) => {
              const count = SHOWCASE_CLIPS.filter(f.match).length;
              const selected = f.id === filterId;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => selectFilter(f.id)}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition ${
                    selected
                      ? 'border-[var(--c-border-frame)] bg-[var(--c-btn-bg)] text-[var(--c-btn-fg)] shadow-2xs'
                      : 'border-[var(--c-border)] bg-[var(--c-card)] text-[var(--c-body)] hover:bg-[var(--c-surface)] hover:text-[var(--c-ink)]'
                  }`}
                >
                  <span>{pickLocale(locale, f.label)}</span>
                  <span
                    className={`font-mono-soft rounded-full px-1.5 py-0 text-[10px] ${
                      selected
                        ? 'bg-white/15 text-current'
                        : 'bg-[var(--c-surface)] text-[var(--c-muted)]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </Reveal>

        {/* Main Theater Stage + Full Scrollable Feature Playlist */}
        <Reveal delay={100}>
          <div
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocusCapture={() => setPaused(true)}
            onBlurCapture={() => setPaused(false)}
            className="custos-card mt-6 grid grid-cols-1 items-stretch gap-5 rounded-2xl p-4 sm:p-5 lg:grid-cols-12"
          >
            <div className="flex flex-col justify-center lg:col-span-7">
              {current.frameKind === 'mobile' ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--c-border)] bg-[var(--c-surface)]/55 px-4 py-5">
                  <LoopingClipStage
                    slotId={current.slotId}
                    compact
                    autoAdvance={!paused}
                    onCycleComplete={() => stepClip(1)}
                  />
                  <p className="mt-3 max-w-sm text-center text-xs leading-relaxed text-[var(--c-body)]">
                    {pickLocale(locale, current.moment)}
                  </p>
                </div>
              ) : (
                <LoopingClipStage
                  slotId={current.slotId}
                  autoAdvance={!paused}
                  onCycleComplete={() => stepClip(1)}
                  onPrev={() => stepClip(-1)}
                  onNext={() => stepClip(1)}
                />
              )}
            </div>

            <div className="flex flex-col justify-between lg:col-span-5">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="font-mono-soft text-[11px] font-bold text-[var(--c-muted)]">
                  {`${String(safeIdx + 1).padStart(2, '0')} / ${String(filteredClips.length).padStart(2, '0')}`}
                </span>
                {canDeepLink && (
                  <button
                    type="button"
                    onClick={() => onNavigate(current.targetRoute, current.targetSub)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--c-border)] bg-[var(--c-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--c-ink)] transition hover:border-[var(--c-border-dashed)]"
                  >
                    <span>{pickLocale(locale, COPY.openPage)}</span>
                    <ArrowUpRight className="size-3" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="custos-scroll flex max-h-[452px] flex-col gap-2 overflow-y-auto pr-1.5">
                {filteredClips.map((clip, idx) => {
                  const active = idx === safeIdx;
                  const tokens = ACCENT_TOKENS[clip.accent];
                  return (
                    <button
                      key={clip.slotId}
                      type="button"
                      onClick={() => setActiveIdx(idx)}
                      className={`group relative flex w-full shrink-0 cursor-pointer items-start gap-2.5 overflow-hidden rounded-xl border p-2.5 pl-3 text-left transition ${
                        active
                          ? 'border-[var(--c-border-frame)] bg-[var(--c-surface)] shadow-2xs'
                          : 'border-[var(--c-border)]/70 bg-[var(--c-stage)]/70 hover:border-[var(--c-border-frame)] hover:bg-[var(--c-surface)]/70'
                      }`}
                    >
                      {active && (
                        <span
                          className={`absolute inset-y-2 left-0.5 w-1 rounded-full ${tokens.bar}`}
                          aria-hidden="true"
                        />
                      )}
                      <span className="custos-mascot-well mt-0.5 grid size-7.5 shrink-0 place-items-center rounded-full p-1">
                        <img
                          src={clip.mascot}
                          alt=""
                          width={20}
                          height={20}
                          className="h-full w-full object-contain"
                        />
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-bold text-[var(--c-ink)]">
                            <span className="font-mono-soft mr-1.5 text-[10px] text-[var(--c-muted)]">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {pickLocale(locale, clip.title)}
                          </span>
                          <span
                            className={`hidden shrink-0 rounded-full border px-1.5 py-0 text-[9px] font-bold sm:inline-block ${tokens.pill}`}
                          >
                            {pickLocale(locale, clip.tag)}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-[var(--c-body)]">
                          {pickLocale(locale, clip.moment)}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
};
