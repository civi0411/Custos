import React, { useCallback, useRef } from 'react';
import { RotateCcw, Sparkles } from 'lucide-react';
import { getPresetDefaultHue, resolveCustomAccentHex, type AppearancePreferences } from '@/lib/appearance';

interface ThemeColorSpectrumControlProps {
  appearance: AppearancePreferences;
  resolvedTheme: 'light' | 'dark';
  updateAppearance: (next: Partial<AppearancePreferences>) => void;
}

const QUICK_HUES = [
  { label: 'Jade', hue: 168 },
  { label: 'Cobalt', hue: 217 },
  { label: 'Emerald', hue: 148 },
  { label: 'Amber', hue: 36 },
  { label: 'Indigo', hue: 243 },
  { label: 'Crimson', hue: 348 },
] as const;

const HUE_GRADIENT =
  'linear-gradient(to right, #ef4444 0%, #f59e0b 14%, #eab308 24%, #22c55e 38%, #06b6d4 52%, #3b82f6 66%, #8b5cf6 78%, #ec4899 90%, #ef4444 100%)';

export const ThemeColorSpectrumControl: React.FC<ThemeColorSpectrumControlProps> = ({
  appearance,
  resolvedTheme,
  updateAppearance,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const presetHue = getPresetDefaultHue(appearance.preset);
  const activeHue = appearance.accentHue ?? presetHue;
  const isCustom = appearance.accentHue !== null;
  const { accent, onAccent } = resolveCustomAccentHex(activeHue, resolvedTheme);
  const tintPct = Math.round((Math.max(0, Math.min(100, appearance.surfaceTint)) / 100) * 14);
  const previewCanvas = isCustom
    ? `color-mix(in srgb, ${accent} ${tintPct}%, ${resolvedTheme === 'dark' ? '#141414' : '#faf9f6'})`
    : 'var(--bg-canvas)';
  const previewSurface = isCustom
    ? `color-mix(in srgb, ${accent} ${Math.max(2, Math.round(tintPct * 0.75))}%, ${resolvedTheme === 'dark' ? '#252523' : '#ebe8e1'})`
    : 'var(--surface-2)';

  const commitClientX = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      updateAppearance({ accentHue: Math.round(ratio * 360) });
    },
    [updateAppearance],
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 15 : 3;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      updateAppearance({ accentHue: (activeHue + step) % 361 });
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      updateAppearance({ accentHue: (activeHue - step + 360) % 360 });
    } else if (e.key === 'Home') {
      e.preventDefault();
      updateAppearance({ accentHue: 0 });
    } else if (e.key === 'End') {
      e.preventDefault();
      updateAppearance({ accentHue: 360 });
    }
  };

  return (
    <div className="pt-3 border-t border-border-subtle space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="size-3.5 text-accent shrink-0" />
          <span className="text-xs font-medium text-fg-editor">Theme Color Slider</span>
          <span className="text-[11px] text-fg-muted hidden sm:inline">
            · Tune active theme palette across 360°
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span
            aria-hidden="true"
            className="inline-flex h-4 w-10 overflow-hidden rounded border border-border-default shadow-2xs"
            title="Live theme swatch (Canvas · Surface · Accent)"
          >
            <span className="flex-1" style={{ backgroundColor: previewCanvas }} />
            <span className="flex-1" style={{ backgroundColor: previewSurface }} />
            <span className="flex-1" style={{ backgroundColor: accent }} />
          </span>
          <span
            className="inline-flex items-center rounded-full px-2 py-0.5 font-mono text-[11px] font-medium"
            style={{ backgroundColor: accent, color: onAccent }}
          >
            {isCustom ? `${activeHue}°` : 'Preset'}
          </span>
          {isCustom && (
            <button
              type="button"
              onClick={() => updateAppearance({ accentHue: null, surfaceTint: 16 })}
              className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2 py-0.5 text-[11px] text-fg-muted hover:text-fg-editor transition cursor-pointer"
              title="Revert to active preset's native theme colors"
            >
              <RotateCcw className="size-3" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* 360° Interactive Spectrum Slider */}
      <div className="space-y-2">
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label="Theme accent hue spectrum"
          aria-valuemin={0}
          aria-valuemax={360}
          aria-valuenow={activeHue}
          aria-valuetext={`${activeHue} degrees`}
          onKeyDown={handleKeyDown}
          onPointerDown={(e) => {
            draggingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            commitClientX(e.clientX);
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return;
            commitClientX(e.clientX);
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
          className="relative h-5 w-full rounded-full border border-border-default shadow-inner cursor-ew-resize select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-1"
          style={{ background: HUE_GRADIENT }}
        >
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 size-6 rounded-full border-2 border-white shadow-md transition-transform duration-100 ${
              isCustom ? 'scale-100' : 'scale-90 opacity-85'
            }`}
            style={{
              left: `${(activeHue / 360) * 100}%`,
              backgroundColor: accent,
              boxShadow: '0 0 0 1px rgb(0 0 0 / 0.35), 0 3px 10px rgb(0 0 0 / 0.35)',
            }}
          />
        </div>

        {/* Quick-jump swatches + Atmosphere Tint */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick accent stops">
            {QUICK_HUES.map((stop) => {
              const stopColor = resolveCustomAccentHex(stop.hue, resolvedTheme).accent;
              const selected = isCustom && Math.abs(activeHue - stop.hue) <= 4;
              return (
                <button
                  key={stop.label}
                  type="button"
                  onClick={() => updateAppearance({ accentHue: stop.hue })}
                  title={`${stop.label} (${stop.hue}°)`}
                  aria-label={`${stop.label} accent`}
                  aria-pressed={selected}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition cursor-pointer ${
                    selected
                      ? 'border-accent bg-accent-subtle text-fg-editor font-medium'
                      : 'border-border-subtle bg-canvas text-fg-muted hover:text-fg-editor hover:bg-surface-2'
                  }`}
                >
                  <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: stopColor }} />
                  <span>{stop.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="custos-surface-tint" className="text-[11px] text-fg-muted whitespace-nowrap">
              Atmosphere tint
            </label>
            <input
              id="custos-surface-tint"
              type="range"
              min={0}
              max={100}
              step={4}
              value={appearance.surfaceTint}
              onChange={(e) =>
                updateAppearance({
                  accentHue: activeHue,
                  surfaceTint: Number(e.target.value),
                })
              }
              className="w-24 accent-[var(--color-accent)] cursor-pointer"
            />
            <span className="w-8 text-right font-mono text-[11px] text-fg-muted tabular-nums">
              {appearance.surfaceTint}%
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
