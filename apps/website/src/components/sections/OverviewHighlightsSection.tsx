import React from 'react';
import { ArrowRight, QrCode, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { pickLocale, type LocalizedText } from '../../i18n/types';
import { DEEP_WORKBENCHES } from '../../data/workbenchesDeepData';
import { DEEP_BOT_PERSONAS } from '../../data/botsDeepData';
import { ACCENT_TOKENS } from '../../data/topicCatalog';
import { handleCardSpotlight } from '../../theme/ThemeContext';
import { CustosIcon } from '../ui/CustosIcon';
import { Reveal } from '../ui/Reveal';
import type { WebsiteRoute } from './Navbar';

interface OverviewHighlightsSectionProps {
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
}

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

const MOBILE_QR_PILL: LocalizedText = L(
  'Ghép đôi QR điện thoại mã hóa đầu cuối trong 5 giây',
  '5-second E2EE mobile QR pairing for remote 1-tap approvals',
  'Ende-zu-Ende-verschlüsselte Smartphone-QR-Kopplung in 5 Sekunden',
  '5 秒端到端加密扫码连接手机，随时随地一键审批'
);

const BOSS_ROLE_LABEL: LocalizedText = L(
  'Điều phối mục tiêu & giữ ranh giới an toàn theo từng chủ đề',
  'Orchestrates goals & enforces topic-scoped safety boundaries',
  'Koordiniert Ziele & wahrt klare Sicherheitsgrenzen pro Thema',
  '统筹拆解任务目标，严格守护各主题权限边界'
);

export const OverviewHighlightsSection: React.FC<OverviewHighlightsSectionProps> = ({
  onNavigate,
}) => {
  const { t, locale } = useI18n();

  return (
    <section
      id="highlights"
      className="scroll-mt-20 py-12 sm:py-16"
    >
      <div className="mx-auto max-w-7xl space-y-12 px-4 sm:px-6">
        <div className="custos-divider" aria-hidden="true" />

        {/* Part A: Visual 4-Column Owl Workbenches Bento */}
        <div>
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="accent-pill-mint inline-flex items-center rounded-full px-3 py-0.5 text-[11px] font-semibold">
              {t.overviewSections.wbTeaserKicker}
            </span>
            <h2 className="custos-text-balance mt-2.5 text-2xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-3xl">
              {t.overviewSections.wbTeaserHeading}
            </h2>
            <p className="custos-text-balance mt-2 text-xs leading-relaxed text-[var(--c-body)] sm:text-sm">
              {t.overviewSections.wbTeaserSubheading}
            </p>
          </Reveal>

          <div className="mt-7 grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {DEEP_WORKBENCHES.map((wb, idx) => {
              const tokens = ACCENT_TOKENS[wb.accent];
              const topCaps = wb.capabilities.slice(0, 3);
              const badgeLabel = wb.isDefault ? t.downloadUi.defaultBadge : t.downloadUi.onDemandBadge;
              return (
                <Reveal key={wb.id} delay={idx * 45} className="h-full">
                  <button
                    type="button"
                    onMouseMove={handleCardSpotlight}
                    onClick={() => onNavigate('workbenches', wb.id)}
                    className="custos-card custos-interactive-card custos-card-lift group relative flex h-full w-full cursor-pointer flex-col justify-between overflow-hidden rounded-2xl p-4.5 pt-5 text-left"
                  >
                    <span
                      className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] opacity-80 ${tokens.bar}`}
                      aria-hidden="true"
                    />
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="custos-mascot-well grid size-11 shrink-0 place-items-center rounded-full p-1.5">
                          <img
                            src={wb.mascot}
                            alt={pickLocale(locale, wb.name)}
                            width={34}
                            height={34}
                            className="custos-mascot-wiggle h-full w-full object-contain"
                          />
                        </div>
                        <span
                          className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${
                            wb.isDefault
                              ? 'accent-pill-mint'
                              : 'border-[var(--c-border-frame)] bg-[var(--c-surface)] text-[var(--c-body)]'
                          }`}
                        >
                          {badgeLabel}
                        </span>
                      </div>

                      <div className="mt-3.5 flex items-center justify-between gap-2">
                        <h3 className="text-base font-extrabold text-[var(--c-ink)]">
                          {pickLocale(locale, wb.name)}
                        </h3>
                        <ArrowRight
                          className="size-3.5 shrink-0 text-[var(--c-muted)] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[var(--c-ink)]"
                          aria-hidden="true"
                        />
                      </div>

                      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--c-body)]">
                        {pickLocale(locale, wb.tagline)}
                      </p>
                    </div>

                    <div className="mt-3.5 space-y-1.5 border-t border-[var(--c-border)] pt-3">
                      {topCaps.map((cap, cIdx) => (
                        <div
                          key={cIdx}
                          className="flex items-center gap-2 text-[11px] font-semibold text-[var(--c-body)] group-hover:text-[var(--c-ink)]"
                        >
                          <span className={`shrink-0 ${tokens.text}`}>
                            <CustosIcon iconKey={cap.iconKey} className="size-3.5" />
                          </span>
                          <span className="truncate">{pickLocale(locale, cap.title)}</span>
                        </div>
                      ))}
                    </div>
                  </button>
                </Reveal>
              );
            })}
          </div>

          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={() => onNavigate('workbenches')}
              className="custos-btn-secondary custos-btn-sm"
            >
              <span>{t.overviewSections.wbExploreCta}</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Part B: Visual Boss & Bots + Mobile QR Strip */}
        <Reveal delay={80}>
          <div className="custos-card overflow-hidden rounded-2xl p-5 sm:p-6">
            <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
              {/* Left 5-col: Concise Boss + QR + Explore CTA */}
              <div className="flex h-full flex-col justify-between lg:col-span-5">
                <div>
                  <span className="accent-pill-peach inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                    {t.overviewSections.botsTeaserKicker}
                  </span>
                  <h2 className="mt-2 text-xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-2xl">
                    {t.overviewSections.botsTeaserHeading}
                  </h2>

                  {/* Snowy Owl Boss Pill */}
                  <div className="mt-4 flex items-center gap-3 rounded-xl border border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] p-3.5">
                    <div className="custos-mascot-well grid size-11 shrink-0 place-items-center rounded-full p-1.5">
                      <img
                        src="/mascots/custos-owl.png"
                        alt="Snowy Owl Boss"
                        width={32}
                        height={32}
                        className="custos-mascot-wiggle h-full w-full object-contain"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-extrabold text-[var(--c-ink)] sm:text-[13px]">
                          Snowy Owl Boss
                        </span>
                        <span className="accent-pill-mint inline-flex items-center gap-1 rounded-full px-1.5 py-0 text-[10px] font-bold">
                          <ShieldCheck className="size-3" aria-hidden="true" />
                          <span>Guard</span>
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--c-body)]">
                        {pickLocale(locale, BOSS_ROLE_LABEL)}
                      </p>
                    </div>
                  </div>

                  <p className="mt-3 text-xs leading-relaxed text-[var(--c-body)]">
                    {t.overviewSections.botsTeaserSubheading}
                  </p>
                </div>

                <div className="mt-5 space-y-3 border-t border-[var(--c-border)] pt-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[var(--c-body)]">
                    <QrCode className="size-3.5 shrink-0 text-[var(--accent-sky-text)]" aria-hidden="true" />
                    <span>{pickLocale(locale, MOBILE_QR_PILL)}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate('bots')}
                    className="custos-btn-primary custos-btn-sm w-fit"
                  >
                    <span>{t.overviewSections.botsExploreCta}</span>
                    <ArrowRight className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Right 7-col: Symmetric 3x2 Equal-Height Specialist Bots Grid */}
              <div className="grid grid-cols-2 items-stretch gap-3 sm:grid-cols-3 lg:col-span-7">
                {DEEP_BOT_PERSONAS.slice(0, 6).map((bot) => {
                  const tokens = ACCENT_TOKENS[bot.accent];
                  return (
                    <button
                      key={bot.id}
                      type="button"
                      onMouseMove={handleCardSpotlight}
                      onClick={() => onNavigate('bots')}
                      className="custos-interactive-card custos-card-lift group flex h-full cursor-pointer flex-col items-center justify-between rounded-xl border border-[var(--c-border)] bg-[var(--c-stage)] p-3.5 text-center transition hover:bg-[var(--c-surface)]"
                    >
                      <div className="flex flex-col items-center">
                        <div className="custos-mascot-well grid size-11 place-items-center rounded-full p-1.5">
                          <img
                            src={bot.mascot}
                            alt={pickLocale(locale, bot.name)}
                            width={34}
                            height={34}
                            className="custos-mascot-wiggle h-full w-full object-contain"
                          />
                        </div>
                        <span className="mt-2 text-xs font-extrabold text-[var(--c-ink)]">
                          {pickLocale(locale, bot.name)}
                        </span>
                        <span className="mt-0.5 text-[11px] leading-snug text-[var(--c-body)]">
                          {pickLocale(locale, bot.role)}
                        </span>
                      </div>

                      <span
                        className={`mt-2 inline-flex items-center rounded-full border px-2 py-0 text-[10px] font-bold ${tokens.pill}`}
                      >
                        {bot.workbench}
                      </span>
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
