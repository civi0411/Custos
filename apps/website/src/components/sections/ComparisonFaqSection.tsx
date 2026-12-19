import React, { useState } from 'react';
import { ChevronDown, Cpu, Download, QrCode } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { ACCENT_TOKENS } from '../../data/topicCatalog';
import type { MascotAccent } from '../../data/productDocsTypes';
import { Reveal } from '../ui/Reveal';

const STEP_META: { accent: MascotAccent; icon: React.ReactNode }[] = [
  { accent: 'sky', icon: <Download className="size-3.5" aria-hidden="true" /> },
  { accent: 'amber', icon: <Cpu className="size-3.5" aria-hidden="true" /> },
  { accent: 'mint', icon: <QrCode className="size-3.5" aria-hidden="true" /> },
];

export const ComparisonFaqSection: React.FC = () => {
  const { t } = useI18n();
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <section className="py-12 sm:py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="custos-divider mb-12" aria-hidden="true" />

        {/* Compact 3-Step Onboarding Strip */}
        <Reveal>
          <div className="mb-5 text-center">
            <span className="accent-pill-mint inline-flex items-center rounded-full px-3 py-0.5 text-[11px] font-semibold">
              {t.overviewSections.stepsKicker}
            </span>
            <h2 className="custos-text-balance mt-2.5 text-xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-2xl">
              {t.overviewSections.stepsHeading}
            </h2>
          </div>

          <div className="custos-card grid grid-cols-1 divide-y divide-[var(--c-border)] rounded-2xl md:grid-cols-3 md:divide-x md:divide-y-0">
            {t.overviewSections.steps.map((item, idx) => {
              const meta = STEP_META[idx % STEP_META.length];
              const tokens = ACCENT_TOKENS[meta.accent];
              return (
                <div key={item.num} className="flex items-start gap-3 p-5">
                  <span
                    className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border ${tokens.pill}`}
                  >
                    {meta.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className={`font-mono-soft text-[11px] font-bold ${tokens.text}`}>
                        {item.num}
                      </span>
                      <h3 className="text-xs font-extrabold text-[var(--c-ink)] sm:text-[13px]">
                        {item.title}
                      </h3>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--c-body)]">
                      {item.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </Reveal>

        {/* Concise Accordion FAQs */}
        <Reveal delay={70} className="mx-auto mt-12 max-w-3xl">
          <div className="text-center">
            <span className="accent-pill-amber inline-flex items-center rounded-full px-3 py-0.5 text-[11px] font-semibold">
              {t.faq.kicker}
            </span>
            <h2 className="custos-text-balance mt-2.5 text-xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-2xl">
              {t.faq.heading}
            </h2>
          </div>

          <div className="custos-card mt-5 divide-y divide-[var(--c-border)] overflow-hidden rounded-2xl">
            {t.faq.items.map((item, idx) => {
              const expanded = openIndex === idx;
              return (
                <div
                  key={idx}
                  className={expanded ? 'border-l-2 border-l-[var(--c-honey)] bg-[var(--c-surface)]/45' : ''}
                >
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setOpenIndex(expanded ? null : idx)}
                    className="flex w-full cursor-pointer items-center justify-between gap-4 px-4 py-3.5 text-left transition hover:bg-[var(--c-surface)]/60"
                  >
                    <span className="text-xs font-bold text-[var(--c-ink)] sm:text-sm">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`size-4 shrink-0 text-[var(--c-muted)] transition-transform duration-150 ${
                        expanded ? 'rotate-180 text-[var(--c-honey)]' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {expanded && (
                    <div className="border-t border-[var(--c-border)]/70 bg-[var(--c-stage)]/80 px-4 py-3 text-xs leading-relaxed text-[var(--c-body)] sm:text-[13px]">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Reveal>
      </div>
    </section>
  );
};
