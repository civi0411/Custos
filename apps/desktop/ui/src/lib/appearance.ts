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
  lightSwatch: readonly [string, string, string];
  darkSwatch: readonly [string, string, string];
}

export const THEME_PRESETS: readonly ThemePresetMeta[] = [
  {
    id: 'graphite',
    label: 'Graphite Paper',
    subtitle: 'Warm stone paper & obsidian jade',
    lightSwatch: ['#faf9f6', '#ffffff', '#0f766e'],
    darkSwatch: ['#171716', '#252422', '#47d7a8'],
  },
  {
    id: 'nordic-slate',
    label: 'Nordic Slate',
    subtitle: 'Cool mist & frost cobalt',
    lightSwatch: ['#f6f8fb', '#ffffff', '#1d4ed8'],
    darkSwatch: ['#131922', '#212c3b', '#60a5fa'],
  },
  {
    id: 'sage-editorial',
    label: 'Sage Editorial',
    subtitle: 'Kyoto cream & botanical moss',
    lightSwatch: ['#f7f9f4', '#fcfdf9', '#2f6f4e'],
    darkSwatch: ['#141915', '#232c24', '#6ee7b7'],
  },
  {
    id: 'amber-ledger',
    label: 'Amber Ledger',
    subtitle: 'Archival parchment & espresso gold',
    lightSwatch: ['#fbf8f1', '#fffdf8', '#9a4d09'],
    darkSwatch: ['#191613', '#2c251f', '#f59e0b'],
  },
  {
    id: 'tokyo-dusk',
    label: 'Tokyo Dusk',
    subtitle: 'Lavender frost & midnight indigo',
    lightSwatch: ['#f6f7fb', '#ffffff', '#4f46e5'],
    darkSwatch: ['#151724', '#24283d', '#818cf8'],
  },
  {
    id: 'rose-carbon',
    label: 'Rose Carbon',
    subtitle: 'True monochrome & crimson signal',
    lightSwatch: ['#fafaf9', '#ffffff', '#be123c'],
    darkSwatch: ['#141415', '#252528', '#fb7185'],
  },
] as const;

const PRESET_SET = new Set<string>(THEME_PRESETS.map((p) => p.id));

export interface AppearancePreferences {
  theme: ThemePreference;
  preset: ThemePresetId;
  density: 'comfortable' | 'compact';
  reduceMotion: boolean;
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
  return {
    theme: saved.theme === 'light' || saved.theme === 'dark' ? saved.theme : 'system',
    preset,
    density: saved.density === 'compact' ? 'compact' : 'comfortable',
    reduceMotion: saved.reduceMotion === true,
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
}
