//! Versioned UI preferences store (`custos.prefs.v2`, T3.12).
//! Centralizes client-only UI settings out of ad-hoc `localStorage` keys.
//! Never store server/domain entities (like Research Studies) in this store.

export interface StudioPrefsV2 {
  version: 2;
  uiScale?: number;
  inspectorOpen?: boolean;
  splitPercent?: number;
  rightSidebarWidth?: number;
  workspaceMode?: 'copilot' | 'engineering' | 'research' | 'quant';
  usageViewMode?: string;
  tasksViewMode?: string;
  selectedModel?: string;
  selectedReasoningEffort?: string;
}

const PREFS_KEY = 'custos.prefs.v2';

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readStudioPrefs(): StudioPrefsV2 {
  const storage = safeStorage();
  if (!storage) return { version: 2 };
  try {
    const raw = storage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudioPrefsV2>;
      if (parsed && parsed.version === 2) {
        return { ...parsed, version: 2 };
      }
    }
  } catch {
    // Fall through to legacy migration
  }
  const migrated: StudioPrefsV2 = { version: 2 };
  try {
    const scale = Number(storage.getItem('custos_ui_scale'));
    if (Number.isFinite(scale) && scale > 0) migrated.uiScale = scale;
    const insp = storage.getItem('custos.inspector-open');
    if (insp === 'true' || insp === 'false') migrated.inspectorOpen = insp === 'true';
    const split = Number(storage.getItem('custos_split_pct'));
    if (Number.isFinite(split) && split >= 20 && split <= 80) migrated.splitPercent = split;
    const rw = Number(storage.getItem('custos.right-sidebar-width'));
    if (Number.isFinite(rw) && rw >= 240 && rw <= 900) migrated.rightSidebarWidth = rw;
    const model = storage.getItem('custos_selected_model');
    if (model) migrated.selectedModel = model;
    const effort = storage.getItem('custos_selected_reasoning_effort');
    if (effort) migrated.selectedReasoningEffort = effort;
    const usageMode = storage.getItem('custos_usage_view_mode');
    if (usageMode) migrated.usageViewMode = usageMode;
    const tasksMode = storage.getItem('custos.tasks_view_mode');
    if (tasksMode) migrated.tasksViewMode = tasksMode;
  } catch {
    // Ignore storage read failures
  }
  return migrated;
}

export function updateStudioPrefs(patch: Partial<Omit<StudioPrefsV2, 'version'>>): StudioPrefsV2 {
  const next: StudioPrefsV2 = { ...readStudioPrefs(), ...patch, version: 2 };
  const storage = safeStorage();
  if (storage) {
    try {
      storage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore quota errors
    }
  }
  return next;
}
