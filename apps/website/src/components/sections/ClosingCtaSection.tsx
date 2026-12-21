import React from 'react';
import { BookOpen, Download } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import type { WebsiteRoute } from './Navbar';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';
import { Reveal } from '../ui/Reveal';

interface ClosingCtaSectionProps {
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
}

interface GatheringOwl {
  id: string;
  src: string;
  alt: string;
  isCenter?: boolean;
  delayMs: number;
}

const GATHERED_OWLS: GatheringOwl[] = [
  { id: 'copilot', src: '/mascots/owl-copilot.png', alt: 'Copilot Owl', delayMs: 0 },
  { id: 'coding', src: '/mascots/owl-coding.png', alt: 'Coding Owl', delayMs: 180 },
  { id: 'custos', src: '/mascots/custos-owl.png', alt: 'Custos Snowy Owl', isCenter: true, delayMs: 360 },
  { id: 'research', src: '/mascots/owl-research.png', alt: 'Research Owl', delayMs: 540 },
  { id: 'quant', src: '/mascots/owl-quant.png', alt: 'Quant Owl', delayMs: 720 },
];

export const ClosingCtaSection: React.FC<ClosingCtaSectionProps> = ({ onNavigate }) => {
  const { t } = useI18n();

  return (
    <section className="pb-12 sm:pb-14">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <Reveal>
          <div className="custos-card relative overflow-hidden rounded-3xl border-[var(--accent-amber-border)] px-5 py-8 text-center sm:px-10 sm:py-10">
            <AmbientBackdrop variant="banner" />

            <div className="relative z-10 mx-auto flex max-w-2xl flex-col items-center">
              <span className="custos-eyebrow mb-4">
                <span className="custos-live-dot size-1.5 rounded-full bg-[var(--c-honey)]" aria-hidden="true" />
                <span>{t.closing.pill}</span>
              </span>

              <div className="flex items-end justify-center gap-2 sm:gap-3">
                {GATHERED_OWLS.map((owl) => (
                  <div
                    key={owl.id}
                    style={{ animationDelay: `${owl.delayMs}ms` }}
                    className={`custos-mascot-well custos-mascot-float group grid shrink-0 place-items-center rounded-full ${
                      owl.isCenter
                        ? 'size-16 p-2 ring-2 ring-[var(--accent-amber-border)] sm:size-18'
                        : 'size-11 p-1.5 opacity-95 sm:size-12'
                    }`}
                  >
                    <img
                      src={owl.src}
                      alt={owl.alt}
                      width={owl.isCenter ? 76 : 52}
                      height={owl.isCenter ? 76 : 52}
                      className="custos-mascot-wiggle h-full w-full object-contain"
                    />
                  </div>
                ))}
              </div>

              <h2 className="custos-text-balance mt-5 text-2xl leading-tight font-extrabold tracking-tight text-[var(--c-ink)] sm:text-3xl">
                {t.closing.heading}
              </h2>

              <p className="custos-text-balance mt-2.5 max-w-lg text-xs leading-relaxed text-[var(--c-body)] sm:text-sm">
                {t.closing.subheading}
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('download')}
                  className="custos-btn-primary"
                >
                  <Download className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.closing.ctaPrimary}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onNavigate('docs', 'what-is-custos')}
                  className="custos-btn-secondary"
                >
                  <BookOpen className="size-3.5 shrink-0 text-[var(--c-body)]" aria-hidden="true" />
                  <span>{t.closing.ctaSecondary}</span>
                </button>
              </div>
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
};
