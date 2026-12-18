import React from 'react';
import { Check, Monitor, Moon, Palette, RotateCcw, Sun } from 'lucide-react';
import { NativeSelect } from '@/components/common/NativeSelect';
import { THEME_PRESETS, type AppearancePreferences } from '@/lib/appearance';
import { SettingRow } from './SettingsGeneralPrivacyPanes';
import { ThemeColorSpectrumControl } from './ThemeColorSpectrumControl';

export interface AppearanceSettingsSectionProps {
  appearance: AppearancePreferences;
  resolvedTheme: 'light' | 'dark';
  uiScale: number;
  updateAppearance: (next: Partial<AppearancePreferences>) => void;
  handleSetUiScale: (scale: number) => void;
  onShowToast: (msg: string) => void;
}

export const AppearanceSettingsSection: React.FC<AppearanceSettingsSectionProps> = ({
  appearance,
  resolvedTheme,
  uiScale,
  updateAppearance,
  handleSetUiScale,
  onShowToast,
}) => {
  const isCustom =
    appearance.theme !== 'system' ||
    appearance.preset !== 'graphite' ||
    appearance.density !== 'comfortable' ||
    appearance.reduceMotion ||
    appearance.accentHue !== null ||
    uiScale !== 100;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[var(--color-editor-fg)]">Appearance</h2>
          <p className="mt-1 text-[11px] text-[var(--color-fg-muted)]">
            Choose your base mode, studio color theme, interface scaling and motion preferences for this device.
          </p>
        </div>
        {isCustom && (
          <button
            type="button"
            onClick={() => {
              updateAppearance({
                theme: 'system',
                preset: 'graphite',
                density: 'comfortable',
                reduceMotion: false,
                accentHue: null,
                surfaceTint: 16,
              });
              handleSetUiScale(100);
              onShowToast('Reset appearance to defaults');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-muted bg-surface-1 px-2.5 py-1 text-[11px] font-medium text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition cursor-pointer"
          >
            <RotateCcw className="size-3" />
            Reset defaults
          </button>
        )}
      </div>

      <div className="space-y-3">
        <SettingRow
          title="Color mode"
          description={`System follows your operating system. Currently using ${resolvedTheme} appearance.`}
        >
          <fieldset className="flex flex-wrap gap-2" aria-label="Color mode">
            {([
              { value: 'light', label: 'Light', icon: Sun },
              { value: 'dark', label: 'Dark', icon: Moon },
              { value: 'system', label: 'System', icon: Monitor },
            ] as const).map(({ value, label, icon: Icon }) => (
              <label
                key={value}
                className={`flex w-20 cursor-pointer flex-col items-center gap-2 rounded-lg border px-3 py-3 transition ${
                  appearance.theme === value
                    ? 'border-accent bg-accent-subtle font-medium text-fg-editor'
                    : 'border-[var(--color-border-default)] hover:bg-[var(--color-surface-2)]'
                }`}
              >
                <input
                  className="sr-only"
                  type="radio"
                  name="appearance-theme"
                  aria-label={`${label} theme`}
                  value={value}
                  checked={appearance.theme === value}
                  onChange={() => updateAppearance({ theme: value })}
                />
                <Icon className="h-4 w-4" />
                <span className="text-xs">{label}</span>
              </label>
            ))}
          </fieldset>
        </SettingRow>

        <div className="rounded-xl border border-[var(--color-border-muted)] bg-[var(--color-surface-1)] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-editor-fg)]">
                <Palette className="size-3.5 text-workbench-accent shrink-0" />
                <span>Studio theme palette</span>
              </div>
              <div className="mt-0.5 text-[11px] text-[var(--color-fg-muted)]">
                Each palette ships matched Light and Dark tokens for editors, terminals, charts, and panels.
              </div>
            </div>
            <span className="rounded bg-surface-2 px-2 py-0.5 font-mono text-[10px] text-fg-muted capitalize">
              {resolvedTheme} preview
            </span>
          </div>
          <div
            role="radiogroup"
            aria-label="Studio theme palette"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5"
          >
            {THEME_PRESETS.map((preset) => {
              const isActive = appearance.preset === preset.id;
              const [bgHex, surfaceHex, accentHex] =
                resolvedTheme === 'dark' ? preset.darkSwatch : preset.lightSwatch;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={isActive}
                  onClick={() => updateAppearance({ preset: preset.id, accentHue: null })}
                  className={`flex flex-col gap-2 rounded-lg border p-3 text-left transition cursor-pointer ${
                    isActive
                      ? 'border-accent bg-accent-subtle shadow-xs'
                      : 'border-[var(--color-border-muted)] bg-[var(--color-canvas)] hover:bg-[var(--color-surface-2)]/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className="inline-flex h-4 w-9 overflow-hidden rounded border border-border-default shadow-2xs"
                      >
                        <span className="flex-1" style={{ backgroundColor: bgHex }} />
                        <span className="flex-1" style={{ backgroundColor: surfaceHex }} />
                        <span className="flex-1" style={{ backgroundColor: accentHex }} />
                      </span>
                      <span className="text-xs font-semibold text-fg-editor">{preset.label}</span>
                    </div>
                    {isActive && <Check className="size-3.5 text-workbench-accent shrink-0" />}
                  </div>
                  <span className="text-[10.5px] leading-snug text-fg-muted">
                    {preset.subtitle}
                  </span>
                </button>
              );
            })}
          </div>

          <ThemeColorSpectrumControl
            appearance={appearance}
            resolvedTheme={resolvedTheme}
            updateAppearance={updateAppearance}
          />
        </div>

        <SettingRow title="Interface scale" description="Saved locally for this device display.">
          <div className="flex items-center gap-2">
            <input
              aria-label="Interface scale"
              type="range"
              min="70"
              max="160"
              step="10"
              value={uiScale}
              onChange={(event) => handleSetUiScale(Number(event.target.value))}
              className="w-32 accent-[var(--color-accent)] cursor-pointer"
            />
            <span className="w-10 text-right font-mono text-[11px] text-[var(--color-editor-fg)]">
              {uiScale}%
            </span>
          </div>
        </SettingRow>

        <SettingRow
          title="Density"
          description="Changes spacing while preserving the same information architecture."
        >
          <NativeSelect
            aria-label="Interface density"
            className="min-w-[148px]"
            value={appearance.density}
            onChange={(event) =>
              updateAppearance({
                density: event.target.value as 'comfortable' | 'compact',
              })
            }
          >
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </NativeSelect>
        </SettingRow>

        <SettingRow
          title="Reduce motion"
          description="Disables nonessential transitions and attention animations."
        >
          <input
            aria-label="Reduce motion"
            type="checkbox"
            checked={appearance.reduceMotion}
            onChange={(event) =>
              updateAppearance({ reduceMotion: event.target.checked })
            }
            className="size-4 accent-[var(--color-accent)] cursor-pointer"
          />
        </SettingRow>
      </div>
    </div>
  );
};
