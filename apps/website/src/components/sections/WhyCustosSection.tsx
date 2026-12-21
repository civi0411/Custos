import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  Cpu,
  Feather,
  GitBranch,
  HardDrive,
  QrCode,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { pickLocale, type LocalizedText } from '../../i18n/types';
import { ACCENT_TOKENS } from '../../data/topicCatalog';
import { handleCardSpotlight } from '../../theme/ThemeContext';
import { Reveal } from '../ui/Reveal';
import type { WebsiteRoute } from './Navbar';

interface WhyCustosSectionProps {
  onNavigate?: (route: WebsiteRoute, sub?: string) => void;
}

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

const METRIC_ICONS = [
  <HardDrive className="size-3.5" aria-hidden="true" />,
  <ShieldCheck className="size-3.5" aria-hidden="true" />,
  <Feather className="size-3.5" aria-hidden="true" />,
];

interface BoxChip {
  icon: React.ReactNode;
  label: LocalizedText;
  route: WebsiteRoute;
  sub?: string;
}

const IN_THE_BOX: BoxChip[] = [
  {
    icon: <GitBranch className="size-3.5 text-[var(--accent-mint-text)]" aria-hidden="true" />,
    label: L('Nhánh Git tách biệt', 'Isolated Git Worktrees', 'Isolierte Git-Worktrees', '独立 Git 沙盒分支'),
    route: 'workbenches',
    sub: 'coding',
  },
  {
    icon: <HardDrive className="size-3.5 text-[var(--accent-sky-text)]" aria-hidden="true" />,
    label: L('Ollama 100% ngoại tuyến', '100% Offline Ollama', '100 % Offline-Ollama', '100% 离线 Ollama'),
    route: 'download',
    sub: 'conn-local-ai',
  },
  {
    icon: <QrCode className="size-3.5 text-[var(--accent-amber-text)]" aria-hidden="true" />,
    label: L('Ghép QR 5 giây', '5-Second Mobile QR', '5-Sek.-Mobile-QR', '5 秒手机扫码直连'),
    route: 'bots',
  },
  {
    icon: <Cpu className="size-3.5 text-[var(--accent-mint-text)]" aria-hidden="true" />,
    label: L('Ngủ đông 0% CPU', '0% CPU Hibernation', '0-%-CPU-Ruhezustand', '关闭即 0% CPU 休眠'),
    route: 'docs',
    sub: 'quiet-and-battery-friendly',
  },
  {
    icon: <ShieldCheck className="size-3.5 text-[var(--accent-peach-text)]" aria-hidden="true" />,
    label: L('Duyệt trước khi chạy', 'Approve Before Run', 'Freigabe vor Ausführung', '敏感操作先批后行'),
    route: 'docs',
    sub: 'approvals-and-privacy',
  },
  {
    icon: <Users className="size-3.5 text-[var(--accent-lavender-text)]" aria-hidden="true" />,
    label: L('Phòng họp @mention 3 lượt', 'Bounded 3-Hop Rooms', 'Begrenzte 3-Zug-Räume', '受控 3 轮协作室'),
    route: 'docs',
    sub: 'group-rooms-and-shared-board',
  },
];

const BOX_LABEL: LocalizedText = L(
  'Có sẵn trong Custos — bấm để xem chi tiết',
  'Also in the box — click to explore',
  'Ebenfalls enthalten — zum Entdecken klicken',
  '开箱即用能力 — 点击直达详情'
);

export const WhyCustosSection: React.FC<WhyCustosSectionProps> = ({ onNavigate }) => {
  const { t, locale } = useI18n();
  const [mode, setMode] = useState<'after' | 'before'>('after');

  const isAfter = mode === 'after';
  const points = isAfter ? t.whyCustos.afterPoints : t.whyCustos.beforePoints;

  return (
    <section
      id="why-custos"
      className="scroll-mt-20 py-12 sm:py-16"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="custos-divider mb-12" aria-hidden="true" />
        <Reveal className="mx-auto max-w-2xl text-center">
          <span className="accent-pill-amber inline-flex items-center rounded-full px-3 py-0.5 text-[11px] font-semibold">
            {t.whyCustos.kicker}
          </span>
          <h2 className="custos-text-balance mt-2.5 text-2xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-3xl">
            {t.whyCustos.heading}
          </h2>
          <p className="custos-text-balance mt-2 text-xs leading-relaxed text-[var(--c-body)] sm:text-sm">
            {t.whyCustos.subheading}
          </p>
        </Reveal>

        {/* Single Sleek 3-Column Guarantee Strip */}
        <Reveal delay={50} className="mt-7">
          <div className="custos-card grid grid-cols-1 divide-y divide-[var(--c-border)] rounded-2xl md:grid-cols-3 md:divide-x md:divide-y-0">
            {t.whyCustos.metrics.map((m, idx) => {
              const tokens = ACCENT_TOKENS[m.accent] ?? ACCENT_TOKENS.sky;
              return (
                <div
                  key={`${m.value}-${idx}`}
                  className="flex items-center gap-3 px-4 py-3.5"
                >
                  <span
                    className={`grid size-8 shrink-0 place-items-center rounded-xl border ${tokens.pill}`}
                  >
                    {METRIC_ICONS[idx % METRIC_ICONS.length]}
                  </span>
                  <div className="min-w-0">
                    <div className={`font-mono-soft text-sm font-extrabold ${tokens.text}`}>
                      {m.value}
                    </div>
                    <p className="text-xs leading-snug text-[var(--c-body)]">{m.label}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </Reveal>

        {/* Interactive Focused Contrast Toggle (1 Clean Card Instead of 2 Text Walls) */}
        <Reveal delay={90} className="mt-4">
          <div
            onMouseMove={handleCardSpotlight}
            className={`custos-interactive-card rounded-2xl border p-4 transition sm:p-5 ${
              isAfter
                ? 'custos-card border-[var(--accent-amber-ring)] ring-1 ring-[var(--accent-amber-bg)]'
                : 'border-[var(--c-border)] bg-[var(--c-surface)]/75'
            }`}
          >
            <div className="flex flex-col justify-between gap-3 border-b border-[var(--c-border)] pb-3.5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                {isAfter ? (
                  <div className="custos-mascot-well grid size-9 shrink-0 place-items-center rounded-full p-1">
                    <img
                      src="/mascots/custos-owl.png"
                      alt="Custos Snowy Owl"
                      width={26}
                      height={26}
                      className="custos-mascot-wiggle h-full w-full object-contain"
                    />
                  </div>
                ) : (
                  <div className="grid size-9 shrink-0 place-items-center rounded-full border border-[var(--c-border-dashed)] bg-[var(--c-stage)] text-[var(--c-muted)]">
                    <X className="size-3.5" aria-hidden="true" />
                  </div>
                )}
                <h3 className="text-sm font-extrabold text-[var(--c-ink)] sm:text-base">
                  {isAfter ? t.whyCustos.afterTitle : t.whyCustos.beforeTitle}
                </h3>
              </div>

              <div
                role="tablist"
                aria-label={t.whyCustos.kicker}
                className="inline-flex w-fit items-center gap-1 rounded-full border border-[var(--c-border)] bg-[var(--c-bg)] p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isAfter}
                  onClick={() => setMode('after')}
                  className={`h-7 cursor-pointer rounded-full px-3 text-[11px] font-bold transition ${
                    isAfter
                      ? 'bg-[var(--c-btn-bg)] text-[var(--c-btn-fg)] shadow-2xs'
                      : 'text-[var(--c-muted)] hover:text-[var(--c-ink)]'
                  }`}
                >
                  Custos
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isAfter}
                  onClick={() => setMode('before')}
                  className={`h-7 cursor-pointer rounded-full px-3 text-[11px] font-bold transition ${
                    !isAfter
                      ? 'bg-[var(--c-card)] text-[var(--c-ink)] shadow-2xs'
                      : 'text-[var(--c-muted)] hover:text-[var(--c-ink)]'
                  }`}
                >
                  {t.whyCustos.beforeTitle}
                </button>
              </div>
            </div>

            <ul className="mt-3.5 grid grid-cols-1 gap-2.5 md:grid-cols-3">
              {points.map((point, idx) => (
                <li
                  key={`${mode}-${idx}`}
                  className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${
                    isAfter
                      ? 'border-[var(--accent-mint-border)]/70 bg-[var(--accent-mint-soft)] font-medium text-[var(--c-ink)]'
                      : 'border-[var(--c-border)] bg-[var(--c-bg)]/80 text-[var(--c-body)]'
                  }`}
                >
                  {isAfter ? (
                    <Check
                      className="mt-0.5 size-3.5 shrink-0 text-[var(--accent-mint-text)]"
                      aria-hidden="true"
                    />
                  ) : (
                    <X
                      className="mt-0.5 size-3.5 shrink-0 text-[var(--c-muted)]"
                      aria-hidden="true"
                    />
                  )}
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>

        {/* Orca-Inspired "Also in the Box" Interactive Quick-Jump Strip */}
        <Reveal delay={130} className="mt-6">
          <div className="mb-3 text-center text-[11px] font-semibold tracking-wide text-[var(--c-muted)] uppercase">
            {pickLocale(locale, BOX_LABEL)}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {IN_THE_BOX.map((chip, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onNavigate?.(chip.route, chip.sub)}
                className="group inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--c-border)] bg-[var(--c-card)] px-3.5 text-xs font-semibold text-[var(--c-ink)] shadow-2xs transition hover:-translate-y-0.5 hover:border-[var(--c-border-frame)] hover:bg-[var(--c-surface)]"
              >
                {chip.icon}
                <span>{pickLocale(locale, chip.label)}</span>
                <ArrowRight
                  className="size-3 text-[var(--c-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--c-ink)]"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
};
