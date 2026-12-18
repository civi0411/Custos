export type ThemePreference = 'light' | 'dark' | 'system';

export type ThemePresetId =
  | 'graphite'
  | 'nordic-slate'
  | 'sage-editorial'
  | 'amber-ledger'
  | 'tokyo-dusk'
  | 'rose-carbon';

export interface ThemePresetMeta {
  id: ThemePresetId;
  label: string;
  subtitle: string;
  defaultHue: number;
  lightSwatch: readonly [string, string, string];
  darkSwatch: readonly [string, string, string];
}

export const THEME_PRESETS: readonly ThemePresetMeta[] = [
  {
    id: 'graphite',
    label: 'Graphite Paper',
    subtitle: 'Warm stone paper & obsidian jade',
    defaultHue: 168,
    lightSwatch: ['#faf9f6', '#ffffff', '#0f766e'],
    darkSwatch: ['#171716', '#252422', '#47d7a8'],
  },
  {
    id: 'nordic-slate',
    label: 'Nordic Slate',
    subtitle: 'Cool mist & frost cobalt',
    defaultHue: 217,
    lightSwatch: ['#f6f8fb', '#ffffff', '#1d4ed8'],
    darkSwatch: ['#131922', '#212c3b', '#60a5fa'],
  },
  {
    id: 'sage-editorial',
    label: 'Sage Editorial',
    subtitle: 'Kyoto cream & botanical moss',
    defaultHue: 148,
    lightSwatch: ['#f7f9f4', '#fcfdf9', '#2f6f4e'],
    darkSwatch: ['#141915', '#232c24', '#6ee7b7'],
  },
  {
    id: 'amber-ledger',
    label: 'Amber Ledger',
    subtitle: 'Archival parchment & espresso gold',
    defaultHue: 36,
    lightSwatch: ['#fbf8f1', '#fffdf8', '#9a4d09'],
    darkSwatch: ['#191613', '#2c251f', '#f59e0b'],
  },
  {
    id: 'tokyo-dusk',
    label: 'Tokyo Dusk',
    subtitle: 'Lavender frost & midnight indigo',
    defaultHue: 243,
    lightSwatch: ['#f6f7fb', '#ffffff', '#4f46e5'],
    darkSwatch: ['#151724', '#24283d', '#818cf8'],
  },
  {
    id: 'rose-carbon',
    label: 'Rose Carbon',
    subtitle: 'True monochrome & crimson signal',
    defaultHue: 348,
    lightSwatch: ['#fafaf9', '#ffffff', '#be123c'],
    darkSwatch: ['#141415', '#252528', '#fb7185'],
  },
] as const;

export function getPresetDefaultHue(presetId: ThemePresetId): number {
  return THEME_PRESETS.find((p) => p.id === presetId)?.defaultHue ?? 168;
}

const PRESET_SET = new Set<string>(THEME_PRESETS.map((p) => p.id));

export interface AppearancePreferences {
  theme: ThemePreference;
  preset: ThemePresetId;
  density: 'comfortable' | 'compact';
  reduceMotion: boolean;
  accentHue: number | null;
  surfaceTint: number;
}

export const APPEARANCE_KEY = 'custos.appearance.preferences';

export function readAppearance(): AppearancePreferences {
  let saved: Partial<AppearancePreferences> = {};
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') saved = parsed;
  } catch { /* Unavailable or malformed preferences use device defaults. */ }
  const preset = typeof saved.preset === 'string' && PRESET_SET.has(saved.preset)
    ? (saved.preset as ThemePresetId)
    : 'graphite';
  const accentHue =
    typeof saved.accentHue === 'number' && Number.isFinite(saved.accentHue)
      ? Math.max(0, Math.min(360, Math.round(saved.accentHue)))
      : null;
  const surfaceTint =
    typeof saved.surfaceTint === 'number' && Number.isFinite(saved.surfaceTint)
      ? Math.max(0, Math.min(100, Math.round(saved.surfaceTint)))
      : 16;
  return {
    theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : 'system',
    preset,
    density: saved.density === 'compact' ? 'compact' : 'comfortable',
    reduceMotion: saved.reduceMotion === true,
    accentHue,
    surfaceTint,
  };
}

export function resolveCustomAccentHex(hue: number, theme: 'light' | 'dark'): {
  accent: string;
  onAccent: string;
} {
  const h = ((Math.round(hue) % 360) + 360) % 360;
  if (theme === 'dark') {
    return {
      accent: `hsl(${h} 82% 66%)`,
      onAccent: `hsl(${h} 45% 10%)`,
    };
  }
  return {
    accent: `hsl(${h} 74% 36%)`,
    onAccent: '#ffffff',
  };
}

export function applyAppearance(preferences: AppearancePreferences, theme: 'light' | 'dark') {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.themePreset = preferences.preset;
  root.classList.toggle('dark', theme === 'dark');
  root.style.colorScheme = theme;
  root.dataset.density = preferences.density;
  root.dataset.reduceMotion = String(preferences.reduceMotion);

  if (preferences.accentHue !== null) {
    const { accent, onAccent } = resolveCustomAccentHex(preferences.accentHue, theme);
    const tintPct = Math.round((Math.max(0, Math.min(100, preferences.surfaceTint)) / 100) * 14);
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--focus-ring', accent);
    root.style.setProperty('--on-accent', onAccent);
    root.style.setProperty('--fg-on-emphasis', onAccent);
    root.style.setProperty('--accent-subtle', `color-mix(in srgb, ${accent} 13%, transparent)`);
    if (tintPct > 0) {
      const baseCanvas = theme === 'dark' ? '#141414' : '#faf9f6';
      const baseSubtle = theme === 'dark' ? '#1a1a19' : '#f3f1ec';
      const baseInset = theme === 'dark' ? '#0f0f0f' : '#eae7e0';
      const baseSurface1 = theme === 'dark' ? '#1d1d1c' : '#ffffff';
      const baseSurface2 = theme === 'dark' ? '#252523' : '#ebe8e1';
      const baseSurface3 = theme === 'dark' ? '#2f2f2c' : '#e1ddd4';
      const surfaceMix = Math.max(2, Math.round(tintPct * 0.75));
      root.style.setProperty('--bg-canvas', `color-mix(in srgb, ${accent} ${tintPct}%, ${baseCanvas})`);
      root.style.setProperty('--bg-canvas-subtle', `color-mix(in srgb, ${accent} ${tintPct}%, ${baseSubtle})`);
      root.style.setProperty('--bg-canvas-inset', `color-mix(in srgb, ${accent} ${tintPct}%, ${baseInset})`);
      root.style.setProperty('--surface-0', `color-mix(in srgb, ${accent} ${tintPct}%, ${baseSubtle})`);
      root.style.setProperty('--surface-1', `color-mix(in srgb, ${accent} ${surfaceMix}%, ${baseSurface1})`);
      root.style.setProperty('--surface-2', `color-mix(in srgb, ${accent} ${surfaceMix}%, ${baseSurface2})`);
      root.style.setProperty('--surface-3', `color-mix(in srgb, ${accent} ${surfaceMix}%, ${baseSurface3})`);
      root.style.setProperty('--surface-overlay', `color-mix(in srgb, ${accent} ${surfaceMix}%, ${baseSurface1})`);
      root.style.setProperty('--statusbar-bg', `color-mix(in srgb, ${accent} ${tintPct}%, ${baseInset})`);
    } else {
      for (const prop of [
        '--bg-canvas', '--bg-canvas-subtle', '--bg-canvas-inset',
        '--surface-0', '--surface-1', '--surface-2', '--surface-3', '--surface-overlay', '--statusbar-bg',
      ]) {
        root.style.removeProperty(prop);
      }
    }
  } else {
    for (const prop of [
      '--accent', '--focus-ring', '--on-accent', '--fg-on-emphasis', '--accent-subtle',
      '--bg-canvas', '--bg-canvas-subtle', '--bg-canvas-inset',
      '--surface-0', '--surface-1', '--surface-2', '--surface-3', '--surface-overlay', '--statusbar-bg',
    ]) {
      root.style.removeProperty(prop);
    }
  }
}
