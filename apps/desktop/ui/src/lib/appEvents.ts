import { useEffect } from 'react';

export interface AppEventMap {
  'custos:workspace-mutated': { workspaceId?: string } | undefined;
  'custos:projects-removed': { paths?: string[]; projects?: string[] };
  'custos:open-resource-tab': { id: string; title?: string; url?: string };
  'custos:switch-workbench': { mode?: string; workbench?: string };
  'custos:project-opened': { path?: string };
  'custos:usage-display-mode': 'remaining' | 'used';
  'custos:sleep-workspace': { workspaceId: string };
  'custos:open-command-palette': undefined;
  'custos:hf-download-updated': undefined;
  'custos:session-deleted': { sessionId: string };
  'custos:right-sidebar-resized': { width: number };
}

export function emitAppEvent<K extends keyof AppEventMap>(
  name: K,
  ...args: AppEventMap[K] extends undefined ? [] : [detail: AppEventMap[K]]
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
