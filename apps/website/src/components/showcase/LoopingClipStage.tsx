import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Maximize2, Pause, Play, RotateCcw } from 'lucide-react';
import { useI18n } from '../../i18n/context';
import { pickLocale, type LocalizedText } from '../../i18n/types';
import type { MascotAccent } from '../../data/productDocsTypes';
import { ACCENT_TOKENS } from '../../data/topicCatalog';
import { getShowcaseClip, type ShowcaseSlotId } from '../../data/showcaseClips';

interface LoopingClipStageProps {
  slotId: ShowcaseSlotId;
  compact?: boolean;
  /** When true, advances after completing full video loop(s) instead of cutting mid-clip. */
  autoAdvance?: boolean;
  onCycleComplete?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}

const MEDALLION_RING: Record<MascotAccent, string> = {
  sky: 'border-[var(--accent-sky-border)] ring-4 ring-[var(--accent-sky-bg)]',
  mint: 'border-[var(--accent-mint-border)] ring-4 ring-[var(--accent-mint-bg)]',
  lavender: 'border-[var(--accent-lavender-border)] ring-4 ring-[var(--accent-lavender-bg)]',
  amber: 'border-[var(--accent-amber-border)] ring-4 ring-[var(--accent-amber-bg)]',
  peach: 'border-[var(--accent-peach-border)] ring-4 ring-[var(--accent-peach-bg)]',
};

const REEL_DESKTOP_LABEL: LocalizedText = {
  vi: 'Video thực tế sản phẩm',
  en: 'Product walkthrough reel',
  de: 'Produkt-Rundgang',
  zh: '产品实景演示',
};

const REEL_MOBILE_LABEL: LocalizedText = {
  vi: 'Video thực tế',
  en: 'Product reel',
  de: 'Produkt-Clip',
  zh: '实景演示',
};

export const LoopingClipStage: React.FC<LoopingClipStageProps> = ({
  slotId,
  compact = false,
  autoAdvance = false,
  onCycleComplete,
  onPrev,
  onNext,
}) => {
  const { locale } = useI18n();
  const clip = getShowcaseClip(slotId);
  const tokens = ACCENT_TOKENS[clip.accent];
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const targetLoopsRef = useRef(1);
  const loopsCompletedRef = useRef(0);
  const onCycleCompleteRef = useRef(onCycleComplete);
  onCycleCompleteRef.current = onCycleComplete;

  const [videoFailed, setVideoFailed] = useState(false);
  const [inView, setInView] = useState(true);
  const [isPlaying, setIsPlaying] = useState<boolean>(() =>
    typeof window === 'undefined' || !window.matchMedia
      ? true
      : !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(() => {
    setVideoFailed(false);
    targetLoopsRef.current = 1;
    loopsCompletedRef.current = 0;
  }, [slotId]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(
      (entries) => setInView(entries.some((entry) => entry.isIntersecting)),
      { threshold: 0.25 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [slotId]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => { if (e.matches) setIsPlaying(false); };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => () => { if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current); }, []);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || videoFailed) return;
    vid.muted = true;
    if (isPlaying && inView) void vid.play().catch(() => {});
    else vid.pause();
  }, [isPlaying, inView, videoFailed, slotId]);

  const handleEnded = (e: React.SyntheticEvent<HTMLVideoElement>) => {
    const vid = e.currentTarget;
    if (!autoAdvance) {
      vid.currentTime = 0;
      if (isPlaying && inView) void vid.play().catch(() => {});
      return;
    }
    loopsCompletedRef.current += 1;
    if (loopsCompletedRef.current >= targetLoopsRef.current) {
      loopsCompletedRef.current = 0;
      onCycleCompleteRef.current?.();
    } else {
      vid.currentTime = 0;
      if (isPlaying && inView) void vid.play().catch(() => {});
    }
  };

  const handleReplay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    loopsCompletedRef.current = 0;
    vid.currentTime = 0;
    setIsPlaying(true);
    void vid.play().catch(() => {});
  };

  const handleFullscreen = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.requestFullscreen) void vid.requestFullscreen().catch(() => {});
  };

  const handleTiltMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const el = e.currentTarget;
    const { clientX, clientY } = e;
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    rafRef.current = window.requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const nx = Math.max(-0.5, Math.min(0.5, (clientX - rect.left) / rect.width - 0.5));
      const ny = Math.max(-0.5, Math.min(0.5, (clientY - rect.top) / rect.height - 0.5));
      el.style.setProperty('--rx', `${(-ny * 3.0).toFixed(2)}deg`);
      el.style.setProperty('--ry', `${(nx * 3.0).toFixed(2)}deg`);
      el.style.setProperty('--gx', `${((nx + 0.5) * 100).toFixed(1)}%`);
      el.style.setProperty('--gy', `${((ny + 0.5) * 100).toFixed(1)}%`);
      el.style.setProperty('--glare-opacity', '1');
      rafRef.current = null;
    });
  };

  const handleTiltLeave = (e: React.PointerEvent<HTMLDivElement>) => {
    if (rafRef.current !== null) { window.cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    e.currentTarget.style.setProperty('--rx', '0deg');
    e.currentTarget.style.setProperty('--ry', '0deg');
    e.currentTarget.style.setProperty('--glare-opacity', '0');
  };

  const title = pickLocale(locale, clip.title);
  const moment = pickLocale(locale, clip.moment);
  const pillarTag = pickLocale(locale, clip.tag);
  const reelLabel = pickLocale(locale, REEL_DESKTOP_LABEL);
  const mobileReelLabel = pickLocale(locale, REEL_MOBILE_LABEL);

  if (clip.frameKind === 'mobile') {
    return (
      <div
        ref={containerRef}
        key={clip.slotId}
        data-clip-slot={clip.slotId}
        className="custos-stage-swap flex w-full flex-col items-center justify-center"
      >
        <div
          onPointerMove={handleTiltMove}
          onPointerLeave={handleTiltLeave}
          className={`custos-phone-bezel custos-tilt-stage w-full overflow-hidden ${compact ? 'max-w-[238px]' : 'max-w-[264px]'}`}
        >
          <span aria-hidden="true" className="custos-bezel-sheen" />

          <div className="mb-2 flex items-center justify-between px-2 pt-0.5">
            <span className="size-2 rounded-full bg-[var(--c-bezel-dot)]" aria-hidden="true" />
            <span className="h-1 w-9 rounded-full bg-[var(--c-bezel-border)]" aria-hidden="true" />
            <span className="rounded-full border border-[var(--c-bezel-border)] bg-[var(--c-bezel-surface)] px-2 py-0.5 text-[9px] font-bold text-[var(--c-bezel-ink)]">
              {pillarTag}
            </span>
          </div>

          <div className="custos-aspect-mobile relative w-full overflow-hidden rounded-[22px] bg-[#111318]">
            <div aria-hidden="true" className="custos-stage-glare" />
            {!videoFailed ? (
              <video
                key={clip.slotId}
                ref={videoRef}
                src={clip.mp4Path}
                autoPlay={isPlaying && inView}
                loop={!autoAdvance}
                muted
                playsInline
                preload="auto"
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration || 0;
                  targetLoopsRef.current = d > 0 && d < 4.5 ? 2 : 1;
                }}
                onEnded={handleEnded}
                onError={() => setVideoFailed(true)}
                onClick={() => setIsPlaying((prev) => !prev)}
                className="absolute inset-0 h-full w-full cursor-pointer object-cover"
              />
            ) : (
              <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-3.5 text-center">
                <div className={`relative grid size-12 place-items-center rounded-full border bg-[var(--c-card)] shadow-xs ${MEDALLION_RING[clip.accent]}`}>
                  <Play className={`size-4 translate-x-0.5 fill-current ${tokens.text}`} aria-hidden="true" />
                </div>
                <p className="mt-3.5 text-xs leading-snug font-extrabold text-[var(--c-ink)]">{title}</p>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--c-body)]">{moment}</p>
                <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--c-border)] bg-[var(--c-card)]/92 px-2.5 py-0.5 text-[10px] font-semibold text-[var(--c-muted)]">
                  <span>{mobileReelLabel}</span>
                </span>
              </div>
            )}
          </div>

          {!videoFailed && (
            <div className="mt-2 flex items-center justify-center gap-2 px-1.5">
              <button
                type="button"
                onClick={() => setIsPlaying((prev) => !prev)}
                aria-pressed={!isPlaying}
                aria-label={isPlaying ? `Pause ${title}` : `Play ${title}`}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full border border-[var(--c-bezel-border)] bg-[var(--c-bezel-surface)] text-[var(--c-bezel-ink)] transition hover:brightness-110"
              >
                {isPlaying ? <Pause className="size-2.5" /> : <Play className="size-2.5" />}
              </button>
              <button
                type="button"
                onClick={handleReplay}
                aria-label={`Replay ${title}`}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full border border-[var(--c-bezel-border)] bg-[var(--c-bezel-surface)] text-[var(--c-bezel-muted)] transition hover:text-[var(--c-bezel-ink)]"
              >
                <RotateCcw className="size-2.5" />
              </button>
              <button
                type="button"
                onClick={handleFullscreen}
                aria-label={`Fullscreen ${title}`}
                className="inline-flex size-6 cursor-pointer items-center justify-center rounded-full border border-[var(--c-bezel-border)] bg-[var(--c-bezel-surface)] text-[var(--c-bezel-muted)] transition hover:text-[var(--c-bezel-ink)]"
              >
                <Maximize2 className="size-2.5" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      key={clip.slotId}
      data-clip-slot={clip.slotId}
      onPointerMove={handleTiltMove}
      onPointerLeave={handleTiltLeave}
      className="custos-window-bezel custos-tilt-stage custos-stage-swap overflow-hidden rounded-2xl"
    >
      <span aria-hidden="true" className="custos-bezel-sheen" />

      <div className="flex items-center justify-between gap-3 border-b border-[var(--c-bezel-border)] bg-[var(--c-bezel-bg)] px-4 py-2">
        <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
          <span className="size-2.5 rounded-full bg-[var(--c-bezel-dot)]" />
          <span className="size-2.5 rounded-full bg-[var(--c-bezel-dot)]" />
          <span className="size-2.5 rounded-full bg-[var(--c-bezel-dot)]" />
        </div>

        <div className="group flex min-w-0 items-center justify-center gap-2">
          <span className="custos-mascot-well grid size-5.5 shrink-0 place-items-center rounded-lg p-0.5">
            <img
              src={clip.mascot}
              alt=""
              width={16}
              height={16}
              className="custos-mascot-wiggle h-full w-full object-contain"
            />
          </span>
          <span className="truncate text-xs font-semibold text-[var(--c-bezel-ink)]">
            {`Custos — ${title}`}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onPrev && onNext && (
            <div className="hidden items-center gap-0.5 sm:flex">
              <button
                type="button"
                onClick={onPrev}
                aria-label="Previous clip"
                className="inline-flex size-5.5 cursor-pointer items-center justify-center rounded-full border border-[var(--c-bezel-border)] bg-[var(--c-bezel-surface)] text-[var(--c-bezel-muted)] transition hover:text-[var(--c-bezel-ink)]"
              >
                <ChevronLeft className="size-3" />
              </button>
              <button
                type="button"
                onClick={onNext}
                aria-label="Next clip"
                className="inline-flex size-5.5 cursor-pointer items-center justify-center rounded-full border border-[var(--c-bezel-border)] bg-[var(--c-bezel-surface)] text-[var(--c-bezel-muted)] transition hover:text-[var(--c-bezel-ink)]"
              >
                <ChevronRight className="size-3" />
              </button>
            </div>
          )}
          <span className="shrink-0 rounded-full border border-[var(--c-bezel-border)] bg-[var(--c-bezel-surface)] px-2 py-0.5 text-[10px] font-bold text-[var(--c-bezel-ink)] sm:text-[11px]">
            {pillarTag}
          </span>
        </div>
      </div>

      <div className="custos-aspect-desktop relative w-full overflow-hidden bg-[#111318]">
        <div aria-hidden="true" className="custos-stage-glare" />

        {!videoFailed ? (
          <>
            <video
              key={clip.slotId}
              ref={videoRef}
              src={clip.mp4Path}
              autoPlay={isPlaying && inView}
              loop={!autoAdvance}
              muted
              playsInline
              preload="auto"
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration || 0;
                targetLoopsRef.current = d > 0 && d < 4.5 ? 2 : 1;
              }}
              onEnded={handleEnded}
              onError={() => setVideoFailed(true)}
              onClick={() => setIsPlaying((prev) => !prev)}
              className="absolute inset-0 h-full w-full cursor-pointer object-contain bg-[#111318]"
            />
            {!isPlaying && (
              <button
                type="button"
                onClick={() => setIsPlaying(true)}
                aria-label={`Play ${title}`}
                className="absolute top-1/2 left-1/2 z-10 grid size-12 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-white/20 bg-black/65 text-white shadow-lg backdrop-blur-sm transition hover:scale-105"
              >
                <Play className="size-5 translate-x-0.5 fill-current" />
              </button>
            )}
          </>
        ) : (
          <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-5 text-center sm:px-8">
            <div className={`relative grid size-14 place-items-center rounded-full border bg-[var(--c-card)] shadow-xs ${MEDALLION_RING[clip.accent]}`}>
              <Play className={`size-5 translate-x-0.5 fill-current ${tokens.text}`} aria-hidden="true" />
            </div>
            <p className="mt-4 text-sm font-extrabold tracking-tight text-[var(--c-ink)] sm:text-base">
              {title}
            </p>
            <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--c-body)] sm:text-[13px]">
              {moment}
            </p>
            <span className="mt-3.5 inline-flex items-center gap-1.5 rounded-full border border-[var(--c-border)] bg-[var(--c-card)]/92 px-3 py-1 text-[11px] font-semibold text-[var(--c-muted)]">
              <span>{reelLabel}</span>
            </span>
          </div>
        )}
      </div>

      {!videoFailed && (
        <div className="flex items-center justify-between gap-3 border-t border-[var(--c-bezel-border)] bg-[var(--c-bezel-bg)] px-3.5 py-2">
          <p className="min-w-0 truncate text-[11px] font-medium text-[var(--c-bezel-body)]">
            {moment}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsPlaying((prev) => !prev)}
              aria-pressed={!isPlaying}
              aria-label={isPlaying ? `Pause ${title}` : `Play ${title}`}
              className="inline-flex size-6.5 cursor-pointer items-center justify-center rounded-full border border-[var(--c-bezel-border)] bg-[var(--c-bezel-surface)] text-[var(--c-bezel-ink)] transition hover:brightness-110"
            >
              {isPlaying ? <Pause className="size-3" /> : <Play className="size-3" />}
            </button>
            <button
              type="button"
              onClick={handleReplay}
              aria-label={`Replay ${title}`}
              className="inline-flex size-6.5 cursor-pointer items-center justify-center rounded-full border border-[var(--c-bezel-border)] bg-[var(--c-bezel-surface)] text-[var(--c-bezel-muted)] transition hover:text-[var(--c-bezel-ink)]"
            >
              <RotateCcw className="size-3" />
            </button>
            <button
              type="button"
              onClick={handleFullscreen}
              aria-label={`Fullscreen ${title}`}
              className="inline-flex size-6.5 cursor-pointer items-center justify-center rounded-full border border-[var(--c-bezel-border)] bg-[var(--c-bezel-surface)] text-[var(--c-bezel-muted)] transition hover:text-[var(--c-bezel-ink)]"
            >
              <Maximize2 className="size-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
