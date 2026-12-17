/** Canonical keyboard shortcut registry for Custos Desktop (SSOT). */
export interface ShortcutDef {
  id: string;
  label: string;
  category: 'Navigation' | 'Layout' | 'Conversation' | 'Workbench';
  combo: { ctrlOrCmd?: boolean; ctrl?: boolean; shift?: boolean; alt?: boolean; key: string };
}

export const CUSTOS_SHORTCUTS: ShortcutDef[] = [
  { id: 'command-palette', label: 'Command Palette', category: 'Navigation', combo: { ctrlOrCmd: true, key: 'K' } },
  { id: 'open-project', label: 'Open Project Folder', category: 'Navigation', combo: { ctrlOrCmd: true, key: 'O' } },
  { id: 'new-session', label: 'New Conversation or Task', category: 'Conversation', combo: { ctrlOrCmd: true, key: 'N' } },
  { id: 'toggle-left-sidebar', label: 'Toggle Left Sidebar', category: 'Layout', combo: { ctrlOrCmd: true, key: 'B' } },
  { id: 'toggle-stage-zen', label: 'Toggle Sovereign Stage Zen', category: 'Layout', combo: { ctrlOrCmd: true, shift: true, key: 'M' } },
  { id: 'toggle-focus-pane', label: 'Focus Mode (Hide Sidebars)', category: 'Layout', combo: { ctrlOrCmd: true, shift: true, key: 'E' } },
  { id: 'toggle-right-dock', label: 'Toggle Right Inspector', category: 'Layout', combo: { alt: true, key: 'I' } },
  { id: 'toggle-down-logs', label: 'Toggle Run Logs Drawer', category: 'Layout', combo: { ctrlOrCmd: true, key: 'J' } },
  { id: 'new-tab', label: 'New Resource Tab', category: 'Layout', combo: { ctrlOrCmd: true, key: 'T' } },
  { id: 'close-tab', label: 'Close Active Tab', category: 'Layout', combo: { ctrlOrCmd: true, key: 'W' } },
  { id: 'split-right', label: 'Split Pane Right', category: 'Layout', combo: { ctrlOrCmd: true, key: '\\' } },
  { id: 'split-down', label: 'Split Pane Down', category: 'Layout', combo: { ctrlOrCmd: true, shift: true, key: '\\' } },
  { id: 'open-tasks', label: 'Open Tasks & Timeline', category: 'Navigation', combo: { ctrlOrCmd: true, shift: true, key: 'K' } },
  { id: 'lens-copilot', label: 'Copilot Workspace', category: 'Workbench', combo: { alt: true, key: '1' } },
  { id: 'lens-engineering', label: 'Coding Workbench', category: 'Workbench', combo: { alt: true, key: '2' } },
  { id: 'lens-research', label: 'Research Workbench', category: 'Workbench', combo: { alt: true, key: '3' } },
  { id: 'lens-quant', label: 'Quant Workbench', category: 'Workbench', combo: { alt: true, key: '4' } },
  { id: 'room-workspaces', label: 'Workspaces View', category: 'Navigation', combo: { ctrl: true, key: '1' } },
  { id: 'room-team', label: 'Team (Boss & Bots)', category: 'Navigation', combo: { ctrl: true, key: '2' } },
  { id: 'room-activity', label: 'Activity Overview', category: 'Navigation', combo: { ctrl: true, key: '3' } },
  { id: 'open-setup', label: 'Open Setup & Environment', category: 'Navigation', combo: { ctrlOrCmd: true, shift: true, key: ',' } },
  { id: 'open-settings', label: 'Open Settings', category: 'Navigation', combo: { ctrlOrCmd: true, key: ',' } },
];
