import React, { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Download,
  Lock,
  QrCode,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useI18n } from '../i18n/context';
import { pickLocale, type LocalizedText } from '../i18n/types';
import {
  DEEP_BOT_PERSONAS,
  DEEP_TEAM_PILLARS,
  DEEP_TEAM_SLIDES,
} from '../data/botsDeepData';
import { ACCENT_TOKENS } from '../data/topicCatalog';
import { handleCardSpotlight } from '../theme/ThemeContext';
import { LoopingClipStage } from '../components/showcase/LoopingClipStage';
import { CustosIcon } from '../components/ui/CustosIcon';
import { Reveal } from '../components/ui/Reveal';
import type { WebsiteRoute } from '../components/sections/Navbar';

interface BotsPageProps {
  onNavigate: (route: WebsiteRoute, sub?: string) => void;
}

const L = (vi: string, en: string, de: string, zh: string): LocalizedText => ({
  vi,
  en,
  de,
  zh,
});

const CONSTELLATION_X = [60, 180, 300, 420, 540, 660];

const UI = {
  boundaryLabel: L('Ranh giới an toàn:', 'Safety boundary:', 'Sicherheitsgrenze:', '安全权限边界：'),
  fixedBossBadge: L(
    'Boss cố định · 1 điều phối chung',
    'Fixed Boss · 1 Chief of Staff',
    'Fester Boss · 1 Koordinator',
    '固定 Boss · 唯一总协调官'
  ),
  customBotsNote: L(
    '6 mẫu khởi đầu tiêu biểu · Tạo thêm Bot không giới hạn theo nhu cầu (16 mascot, Workbench & quyền hạn riêng)',
    '6 starter examples · Create unlimited custom Bots on demand (16 mascots, custom workbenches & scoped permissions)',
    '6 Start-Beispiele · Erstellen Sie beliebig viele eigene Bots (16 Maskottchen, Workbenches & eigene Rechte)',
    '以下为 6 款常用起步示例 · 可随时按需创建无限专属 Bot（16 款吉祥物、自定义工作台与权限）'
  ),
  stageKicker: L(
    'Chu trình 6 bước: Boss, Bots, Giám sát Agent & Mobile',
    '6-step loop: Boss, Bots, Agent Supervision & Mobile',
    '6-Schritte-Ablauf: Boss, Bots, Agenten-Aufsicht & Mobile',
    '六步闭环：Boss、专业 Bot、智能体督导与手机端'
  ),
  stageHeading: L(
    'Điều phối Boss & Bots, giám sát chạy thực tế và duyệt 1 chạm',
    'Orchestrate Boss & Bots, supervise live agent runs, and approve in 1 tap',
    'Boss & Bots steuern, Live-Läufe überwachen und per Tipp freigeben',
    '统筹调度 Boss 与专业 Bot，实时监控智能体运行并一键签批'
  ),
  qrTitle: L('Ghép đôi QR trong 5 giây', '5-second direct QR pairing', 'QR-Kopplung in 5 Sekunden', '5 秒直接扫码配对'),
  qrDesc: L(
    'Mở mã QR trên Custos máy tính, đưa điện thoại iOS hoặc Android lên quét để xem tiến độ và duyệt việc từ bất cứ đâu.',
    'Reveal your desktop QR code, scan once on iOS or Android, and approve waiting steps away from your desk.',
    'Desktop-QR einblenden, mit iOS oder Android scannen und wartende Schritte bequem unterwegs freigeben.',
    '打开桌面端二维码，用 iOS 或 Android 手机扫一扫，离开书桌也能随时查看进度并批准任务。'
  ),
  qrBullets: [
    L('Quét mã QR trực tiếp trên màn hình', 'Live desktop screen QR scan', 'Direkter QR-Scan vom Bildschirm', '电脑屏幕动态二维码直扫'),
    L('Mã hóa đầu cuối riêng tư (E2EE)', 'End-to-end encrypted device link', 'Ende-zu-Ende-verschlüsselte Verbindung', '设备间端到端加密直连'),
    L('Duyệt hoặc tạm dừng tức thì 1 chạm', '1-tap approve or instant pause', 'Sofort freigeben oder pausieren per Tipp', '一键批准放行或立即暂停'),
  ],
  pillarsKicker: L(
    '6 nguyên tắc điều phối an toàn',
    '6 team governance pillars',
    '6 Säulen sicherer Team-Steuerung',
    '6 大安全协同治理机制'
  ),
  pillarsHeading: L(
    'Trật tự, minh bạch và luôn nằm trong tầm tay bạn',
    'Orderly, transparent, and always under your command',
    'Geordnet, transparent und jederzeit unter Ihrer Kontrolle',
    '井然有序、全程透明，决定权始终在您手中'
  ),
  teamDocsCta: L('Đọc sổ tay Boss & Bots', 'Read Boss & Bots Guide', 'Boss-&-Bots-Handbuch', '阅读团队协作指南'),
  mobileDocsCta: L('Cách ghép đôi điện thoại', 'Phone Pairing Guide', 'Smartphone-Kopplung', '查看手机配对教程'),
  downloadCta: L('Tải Custos miễn phí', 'Download Custos Free', 'Custos kostenlos laden', '免费下载 Custos'),
};

export const BotsPage: React.FC<BotsPageProps> = ({ onNavigate }) => {
  const { t, locale } = useI18n();
  const [selectedBotIdx, setSelectedBotIdx] = useState(0);
  const [slideIdx, setSlideIdx] = useState(0);
  const [paused, setPaused] = useState(false);

  if (!DEEP_BOT_PERSONAS.length || !DEEP_TEAM_SLIDES.length) {
    return (
      <div className="custos-page-enter py-20 text-center text-sm text-[var(--c-muted)]">
        {t.nav.bots}
      </div>
    );
  }

  const personas = DEEP_BOT_PERSONAS;
  const slides = DEEP_TEAM_SLIDES;
  const pillars = DEEP_TEAM_PILLARS;

  const activeBot = personas[selectedBotIdx] ?? personas[0];
  const botTokens = ACCENT_TOKENS[activeBot.accent];
  const activeSlide = slides[slideIdx] ?? slides[0];
  const activeX = CONSTELLATION_X[selectedBotIdx] ?? 60;
  const activePathD = `M 360 2 C 360 22, ${activeX} 18, ${activeX} 38`;
  const stepSlide = (delta: number) => {
    setSlideIdx((prev) => (prev + delta + slides.length) % slides.length);
  };

  return (
    <div className="custos-page-enter py-7 sm:py-9">
      <div className="mx-auto max-w-7xl space-y-8 px-4 sm:px-6">
        {/* Compact Page Header */}
        <div className="mx-auto max-w-2xl text-center">
          <span className="accent-pill-peach inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
            {t.overviewSections.botsTeaserKicker}
          </span>
          <h1 className="custos-text-balance mt-2.5 text-2xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-3xl">
            {t.overviewSections.botsTeaserHeading}
          </h1>
          <p className="custos-text-balance mt-2 text-xs leading-relaxed text-[var(--c-body)] sm:text-sm">
            {t.overviewSections.botsTeaserSubheading}
          </p>
        </div>

        {/* Section 1: Interactive Delegation Constellation */}
        <section className="custos-card rounded-2xl p-4 sm:p-6">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--accent-amber-border)] bg-[var(--accent-amber-soft)] p-3.5 sm:p-4 lg:flex-row lg:items-center">
            <div className="group flex items-start gap-3 sm:items-center">
              <div className="custos-mascot-well grid size-12 shrink-0 place-items-center rounded-full p-1.5">
                <img
                  src="/mascots/custos-owl.png"
                  alt="Snowy Owl Boss"
                  width={40}
                  height={40}
                  className="custos-mascot-wiggle h-full w-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="accent-pill-amber inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold">
                    <span
                      aria-hidden="true"
                      className="custos-live-dot size-1.5 rounded-full bg-[var(--c-honey)]"
                    />
                    <span>Snowy Owl Boss</span>
                  </span>
                  <span className="rounded-full border border-[var(--accent-amber-border)] bg-[var(--c-card)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent-amber-text)]">
                    {pickLocale(locale, UI.fixedBossBadge)}
                  </span>
                  <ArrowRight className="size-3.5 text-[var(--c-muted)]" aria-hidden="true" />
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${botTokens.pill}`}>
                    {pickLocale(locale, activeBot.name)}
                  </span>
                  <span className="rounded-full border border-[var(--c-border)] bg-[var(--c-card)] px-2 py-0.5 text-[10px] font-bold text-[var(--c-ink)]">
                    {activeBot.workbench}
                  </span>
                </div>

                <p className="mt-1.5 text-xs font-bold text-[var(--c-ink)] sm:text-[13px]">
                  {pickLocale(locale, activeBot.specialty)}
                </p>

                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--c-body)]">
                  <ShieldCheck className="size-3.5 shrink-0 text-[var(--accent-mint-text)]" aria-hidden="true" />
                  <strong className="font-bold text-[var(--c-ink)]">
                    {pickLocale(locale, UI.boundaryLabel)}
                  </strong>
                  <span>{pickLocale(locale, activeBot.safetyBoundary)}</span>
                </p>
              </div>
            </div>
          </div>

          {/* Animated Golden Comet SVG Bezier Paths */}
          <div className="hidden px-3 lg:block" aria-hidden="true">
            <svg viewBox="0 0 720 44" className="h-11 w-full overflow-visible">
              {CONSTELLATION_X.map((tx, idx) => (
                <g key={tx}>
                  <path
                    d={`M 360 2 C 360 22, ${tx} 18, ${tx} 38`}
                    fill="none"
                    stroke="var(--c-border-dashed)"
                    strokeWidth={1.25}
                    strokeDasharray="3 4"
                    opacity={idx === selectedBotIdx ? 0.35 : 0.85}
                  />
                  {idx !== selectedBotIdx && (
                    <circle cx={tx} cy={38} r={2.3} fill="var(--c-border-dashed)" />
                  )}
                </g>
              ))}
              <g key={activeX}>
                <path d={activePathD} fill="none" stroke="var(--c-honey)" strokeOpacity={0.22} strokeWidth={5.5} strokeLinecap="round" />
                <path d={activePathD} fill="none" stroke="var(--c-honey)" strokeOpacity={0.55} strokeWidth={1.8} strokeLinecap="round" />
                <path d={activePathD} fill="none" stroke="var(--c-honey)" strokeWidth={3} strokeLinecap="round" pathLength={160} strokeDasharray="22 138" className="custos-comet-path" />
                <circle cx={activeX} cy={38} r={6.5} fill="none" stroke="var(--c-honey)" strokeWidth={1.5} className="custos-node-pulse" />
                <circle cx={activeX} cy={38} r={4} fill="var(--c-honey)" />
              </g>
              <circle cx={360} cy={3} r={6} fill="none" stroke="var(--c-honey)" strokeWidth={1.4} className="custos-node-pulse" />
              <circle cx={360} cy={3} r={4} fill="var(--c-honey)" />
            </svg>
          </div>

          {/* Clarifying Starter Examples vs Unlimited Custom Bots */}
          <p className="mt-2 mb-2.5 text-center text-[11px] font-semibold text-[var(--c-muted)]">
            {pickLocale(locale, UI.customBotsNote)}
          </p>

          {/* 6 Clickable Equal-Height Starter Example Bot Cards */}
          <div
            className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6"
            role="tablist"
            aria-label={t.nav.bots}
          >
            {personas.slice(0, 6).map((bot, idx) => {
              const selected = idx === selectedBotIdx;
              const tokens = ACCENT_TOKENS[bot.accent];
              return (
                <button
                  key={bot.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onMouseMove={handleCardSpotlight}
                  onClick={() => setSelectedBotIdx(idx)}
                  className={`custos-interactive-card custos-card-lift group flex h-full cursor-pointer flex-col items-center justify-between rounded-2xl border p-3.5 text-center transition ${
                    selected
                      ? `${tokens.activeRing} text-[var(--c-ink)]`
                      : 'border-[var(--c-border)] bg-[var(--c-bg)] text-[var(--c-body)] hover:bg-[var(--c-surface)]'
                  }`}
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
                    <span className="mt-0.5 text-[11px] leading-snug font-medium text-[var(--c-muted)]">
                      {pickLocale(locale, bot.role)}
                    </span>
                  </div>

                  <span className={`mt-2.5 rounded-full border px-2 py-0 text-[10px] font-bold ${tokens.pill}`}>
                    {bot.workbench}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 2: Accordion 4-Slide Team & Mobile Orchestration Stage */}
        <section className="pt-2">
          <div className="custos-divider mb-8" aria-hidden="true" />
          <Reveal className="mx-auto max-w-2xl text-center">
            <span className="accent-pill-sky inline-flex items-center rounded-full px-3 py-0.5 text-[11px] font-semibold">
              {pickLocale(locale, UI.stageKicker)}
            </span>
            <h2 className="custos-text-balance mt-2.5 text-xl font-extrabold tracking-tight text-[var(--c-ink)] sm:text-2xl">
              {pickLocale(locale, UI.stageHeading)}
            </h2>
          </Reveal>

          <div
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocusCapture={() => setPaused(true)}
            onBlurCapture={() => setPaused(false)}
            className="mt-6 grid grid-cols-1 items-center gap-5 lg:grid-cols-12"
          >
            <div className="lg:col-span-8">
              {activeSlide.slotId === 'mobile-qr-remote' ? (
                <div className="custos-card rounded-2xl p-4 sm:p-5">
                  <div className="grid items-center gap-5 sm:grid-cols-12">
                    <div className="sm:col-span-6">
                      <LoopingClipStage
                        slotId="mobile-qr-remote"
                        compact
                        autoAdvance={!paused}
                        onCycleComplete={() => stepSlide(1)}
                      />
                    </div>
                    <div className="space-y-3 sm:col-span-6">
                      <div className="group flex items-center gap-2.5">
                        <span className="custos-mascot-well grid size-10 shrink-0 place-items-center rounded-xl p-1">
                          <img
                            src="/mascots/blossom-owl.webp"
                            alt="Blossom Owl Mobile Bridge"
                            width={30}
                            height={30}
                            className="custos-mascot-wiggle h-full w-full object-contain"
                          />
                        </span>
                        <div>
                          <span className="accent-pill-sky inline-block rounded-full px-2 py-0 text-[10px] font-bold">
                            Custos Mobile
                          </span>
                          <h3 className="mt-0.5 text-sm font-extrabold text-[var(--c-ink)] sm:text-base">
                            {pickLocale(locale, UI.qrTitle)}
                          </h3>
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center gap-2 rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] px-3 py-2 text-xs font-semibold text-[var(--c-ink)]">
                          <QrCode className="size-3.5 shrink-0 text-[var(--accent-sky-text)]" aria-hidden="true" />
                          <span>{pickLocale(locale, UI.qrBullets[0])}</span>
                        </div>
                        <div className="flex items-center gap-2 rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] px-3 py-2 text-xs font-semibold text-[var(--c-ink)]">
                          <Lock className="size-3.5 shrink-0 text-[var(--accent-mint-text)]" aria-hidden="true" />
                          <span>{pickLocale(locale, UI.qrBullets[1])}</span>
                        </div>
                        <div className="flex items-center gap-2 rounded-xl border border-[var(--c-border)] bg-[var(--c-bg)] px-3 py-2 text-xs font-semibold text-[var(--c-ink)]">
                          <Smartphone className="size-3.5 shrink-0 text-[var(--accent-amber-text)]" aria-hidden="true" />
                          <span>{pickLocale(locale, UI.qrBullets[2])}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <LoopingClipStage
                  slotId={activeSlide.slotId}
                  autoAdvance={!paused}
                  onCycleComplete={() => stepSlide(1)}
                  onPrev={() => stepSlide(-1)}
                  onNext={() => stepSlide(1)}
                />
              )}
            </div>

            <div className="space-y-1.5 lg:col-span-4" role="tablist">
              {slides.map((slide, idx) => {
                const active = idx === slideIdx;
                const tokens = ACCENT_TOKENS[slide.accent];
                return (
                  <button
                    key={slide.slotId}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onMouseMove={handleCardSpotlight}
                    onClick={() => setSlideIdx(idx)}
                    className={`custos-interactive-card w-full cursor-pointer rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? 'border-[var(--c-border-frame)] bg-[var(--c-card)] shadow-2xs'
                        : 'border-[var(--c-border)] bg-[var(--c-card)]/70 hover:bg-[var(--c-surface)]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`grid size-7 shrink-0 place-items-center rounded-lg border ${
                          active
                            ? tokens.pill
                            : 'border-[var(--c-border)] bg-[var(--c-bg)] text-[var(--c-muted)]'
                        }`}
                      >
                        <CustosIcon iconKey={slide.iconKey} className="size-3.5" />
                      </span>
                      <span className="truncate text-xs font-bold text-[var(--c-ink)] sm:text-[13px]">
                        <span className="font-mono-soft mr-1.5 text-[11px] text-[var(--c-muted)]">
                          0{idx + 1}
                        </span>
                        {pickLocale(locale, slide.title)}
                      </span>
                    </div>

                    {active && (
                      <p className="mt-2 text-xs leading-relaxed text-[var(--c-body)]">
                        {pickLocale(locale, slide.summary)}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 3: Complete 6-Pillar Agent Governance & Supervision Grid */}
        {pillars.length > 0 && (
          <section className="border-t border-[var(--c-border)] pt-8">
            <Reveal className="flex flex-col items-center justify-between gap-2 text-center sm:flex-row sm:text-left">
              <h2 className="text-lg font-extrabold tracking-tight text-[var(--c-ink)] sm:text-xl">
                {pickLocale(locale, UI.pillarsHeading)}
              </h2>
              <span className="accent-pill-mint inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold">
                {pickLocale(locale, UI.pillarsKicker)}
              </span>
            </Reveal>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {pillars.map((pillar, idx) => {
                const linkedIdx = idx % slides.length;
                const isLinkedActive = linkedIdx === slideIdx;
                const tokens = ACCENT_TOKENS[pillar.accent];
                return (
                  <button
                    key={`pillar-${idx}`}
                    type="button"
                    onMouseMove={handleCardSpotlight}
                    onClick={() => setSlideIdx(linkedIdx)}
                    className={`custos-card custos-interactive-card custos-card-lift flex h-full cursor-pointer flex-col items-start rounded-2xl p-4 text-left transition ${
                      isLinkedActive ? tokens.activeRing : ''
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className={`grid size-8 shrink-0 place-items-center rounded-xl border ${
                          isLinkedActive
                            ? tokens.pill
                            : 'border-[var(--c-border)] bg-[var(--c-bg)] text-[var(--c-muted)]'
                        }`}
                      >
                        <CustosIcon iconKey={pillar.iconKey} className="size-3.5" />
                      </span>
                      <span className="font-mono-soft text-[10px] font-bold text-[var(--c-muted)]">
                        {`0${idx + 1} · Clip 0${linkedIdx + 1}`}
                      </span>
                    </div>
                    <h3 className="mt-3 text-xs font-extrabold text-[var(--c-ink)] sm:text-sm">
                      {pickLocale(locale, pillar.title)}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--c-body)]">
                      {pickLocale(locale, pillar.desc)}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('docs', 'boss-and-specialist-bots')}
                className="custos-btn-secondary custos-btn-sm"
              >
                <BookOpen className="size-3.5 text-[var(--c-body)]" aria-hidden="true" />
                <span>{pickLocale(locale, UI.teamDocsCta)}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('docs', 'pair-your-phone')}
                className="custos-btn-secondary custos-btn-sm"
              >
                <QrCode className="size-3.5 text-[var(--c-body)]" aria-hidden="true" />
                <span>{pickLocale(locale, UI.mobileDocsCta)}</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('download')}
                className="custos-btn-primary custos-btn-sm"
              >
                <Download className="size-3.5" aria-hidden="true" />
                <span>{pickLocale(locale, UI.downloadCta)}</span>
              </button>
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
