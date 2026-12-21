import React from 'react';
import { Compass, Download, HardDrive } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import type { WebsiteRoute } from './Navbar';
import { LoopingClipStage } from '../showcase/LoopingClipStage';
import { AmbientBackdrop } from '../ui/AmbientBackdrop';

interface HeroBeamWindowProps {
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
}

interface ProviderChip {
  id: string;
  label: string;
  logo: string;
  ringVar: string;
  glowVar: string;
  delayMs: number;
}

const PROVIDER_CHIPS: ProviderChip[] = [
  {
    id: 'anthropic',
    label: 'Claude',
    logo: '/providers/anthropic.jpg',
    ringVar: 'var(--accent-amber-ring)',
    glowVar: 'var(--accent-amber-border)',
    delayMs: 0,
  },
  {
    id: 'openai',
    label: 'OpenAI / Codex',
    logo: '/providers/openai.jpg',
    ringVar: 'var(--accent-mint-ring)',
    glowVar: 'var(--accent-mint-border)',
    delayMs: 220,
  },
  {
    id: 'gemini',
    label: 'Gemini',
    logo: '/providers/gemini.jpg',
    ringVar: 'var(--accent-sky-ring)',
    glowVar: 'var(--accent-sky-border)',
    delayMs: 440,
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    logo: '/providers/deepseek.jpg',
    ringVar: 'var(--accent-sky-ring)',
    glowVar: 'var(--accent-sky-border)',
    delayMs: 660,
  },
  {
    id: 'copilot',
    label: 'GitHub Copilot',
    logo: '/providers/github-copilot.jpg',
    ringVar: 'var(--accent-lavender-ring)',
    glowVar: 'var(--accent-lavender-border)',
    delayMs: 880,
  },
];

export const HeroBeamWindow: React.FC<HeroBeamWindowProps> = ({ onNavigate }) => {
  const { t } = useI18n();

  return (
    <section id="hero" className="relative overflow-hidden pt-7 pb-12 sm:pt-10 sm:pb-16">
      <AmbientBackdrop variant="hero" />

      <div className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6">
        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          {/* Sculpted Owl Medallion + Editorial Kicker */}
          <div className="group relative mb-4 flex flex-col items-center gap-2.5">
            <div
              className="pointer-events-none absolute -top-3 size-28 rounded-full bg-[var(--c-hero-glow)] blur-2xl"
              aria-hidden="true"
            />
            <div className="custos-mascot-well custos-mascot-float relative grid size-20 place-items-center rounded-full p-2 ring-1 ring-[var(--c-border-frame)] sm:size-22">
              <img
                src="/mascots/custos-owl.png"
                alt="Custos Snowy Owl"
                width={84}
                height={84}
                className="custos-mascot-wiggle h-full w-full object-contain drop-shadow-xs"
              />
            </div>
            <span className="custos-eyebrow">
              <span className="custos-live-dot size-1.5 rounded-full bg-[var(--c-honey)]" aria-hidden="true" />
              <span>{t.hero.greetingPill}</span>
            </span>
          </div>

          <h1 className="custos-text-balance max-w-3xl text-3xl leading-[1.1] font-extrabold tracking-[-0.026em] text-[var(--c-ink)] sm:text-[3.1rem]">
            {t.hero.title}
          </h1>

          <p className="custos-text-balance mt-3.5 max-w-xl text-sm leading-relaxed text-[var(--c-body)] sm:text-[15px]">
            {t.hero.subtitle}
          </p>

          {/* 2 Compact Action Buttons */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('download')}
              className="custos-btn-primary"
            >
              <Download className="size-3.5 shrink-0" aria-hidden="true" />
              <span>{t.hero.ctaPrimary}</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('workbenches')}
              className="custos-btn-secondary"
            >
              <Compass className="size-3.5 shrink-0 text-[var(--c-body)]" aria-hidden="true" />
              <span>{t.hero.ctaSecondary}</span>
            </button>
          </div>

          <p className="mt-3 text-[11px] font-medium text-[var(--c-muted)]">
            {t.hero.metaLine}
          </p>
        </div>

        {/* Main 16:10 Hero Showcase Stage */}
        <div className="mx-auto mt-7 max-w-5xl sm:mt-9">
          <LoopingClipStage slotId="hero-overview" />

          {/* Compact 6-Pill AI Provider Compatibility Ribbon */}
          <div className="mt-5 flex flex-col items-center gap-2.5">
            <p className="text-[10px] font-semibold tracking-[0.1em] text-[var(--c-muted)] uppercase">
              {t.hero.worksWithLabel}
            </p>
            <div className="grid w-full max-w-4xl grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {PROVIDER_CHIPS.map((provider) => (
                <span
                  key={provider.id}
                  style={
                    {
                      '--pill-delay': `${provider.delayMs}ms`,
                      '--pill-ring': provider.ringVar,
                      '--pill-glow': provider.glowVar,
                    } as React.CSSProperties
                  }
                  className="custos-provider-pill group inline-flex h-8 cursor-default items-center justify-center gap-1.5 rounded-full border border-[var(--c-border)] bg-[var(--c-card)] px-2.5 text-[11px] font-semibold text-[var(--c-ink)]"
                >
                  <span className="grid size-4 shrink-0 place-items-center overflow-hidden rounded-full border border-[var(--c-border)] bg-white transition-transform duration-200 group-hover:scale-110">
                    <img
                      src={provider.logo}
                      alt={provider.label}
                      width={16}
                      height={16}
                      className="h-full w-full object-cover"
                    />
                  </span>
                  <span className="truncate">{provider.label}</span>
                </span>
              ))}

              <span
                style={
                  {
                    '--pill-delay': '1100ms',
                    '--pill-ring': 'var(--accent-mint-ring)',
                    '--pill-glow': 'var(--accent-mint-border)',
                  } as React.CSSProperties
                }
                className="custos-provider-pill inline-flex h-8 cursor-default items-center justify-center gap-1 rounded-full border border-[var(--accent-mint-border)] bg-[var(--accent-mint-bg)] px-2.5 text-[11px] font-semibold text-[var(--accent-mint-text)]"
              >
                <HardDrive className="size-3 shrink-0" aria-hidden="true" />
                <span className="truncate">Ollama</span>
                <span className="shrink-0 rounded-full border border-[var(--accent-mint-border)] bg-[var(--c-card)] px-1.5 py-0 text-[9px] font-bold text-[var(--accent-mint-text)]">
                  {t.hero.offlineBadge}
                </span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
