import { useEffect } from 'react';

export interface AppEventMap {
  'custos:workspace-mutated': { workspaceId?: string } | undefined;
  'custos:projects-removed': { paths?: string[]; projects?: string[]; workspaceIds?: string[] } | undefined;
  'custos:project-opened': { path?: string; name?: string; isGit?: boolean; branch?: string } | undefined;
  'custos:open-resource-tab': { id: string; title?: string; url?: string; targetPane?: string; placement?: 'primary' | 'split'; workspaceId?: string };
  'custos:switch-workbench': { mode?: string; workbench?: string };
  'custos:usage-display-mode': 'remaining' | 'used' | { mode?: 'remaining' | 'used' };
  'custos:sleep-workspace': { workspaceId: string };
  'custos:open-command-palette': undefined;
  'custos:hf-download-updated': undefined;
  'custos:session-deleted': { sessionId: string };
  'custos:research-study-changed': { path?: string | null; name?: string | null };
  'custos:studio-handoff': Record<string, unknown>;
  'custos:composer-updated': { key?: string } | undefined;
  'custos:agent-surface-sync': Record<string, unknown> | undefined;
  'custos:bot-avatar-updated': { personaId?: string; botId?: string } | undefined;
  'custos:notebook-cells-change': { notebookId?: string; key?: string; cells?: unknown[] } | undefined;
  'custos:open-continuity-handoff': { sessionId?: string } | undefined;
  'custos:open-continuity-resume': { fileName?: string; bundleBytesBase64?: string } | undefined;
}

export function emitAppEvent<K extends keyof AppEventMap>(
  name: K,
  ...args: AppEventMap[K] extends undefined ? [] : [detail?: AppEventMap[K]]
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(name, { detail: args[0] }));
}

export function useAppEvent<K extends keyof AppEventMap>(
  name: K,
  handler: (detail: AppEventMap[K]) => void,
): void {
  useEffect(() => {
    const listener = (e: Event) => {
      handler((e as CustomEvent<AppEventMap[K]>).detail);
    };
    window.addEventListener(name, listener);
    return () => window.removeEventListener(name, listener);
  }, [name, handler]);
}
