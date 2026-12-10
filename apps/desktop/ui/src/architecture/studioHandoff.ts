import type { ActiveWorkbench } from '@/types/workbench';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';

export interface StudioHandoffTarget {
  workbench: ActiveWorkbench;
  tab: OrcaTabId;
  url?: string;
  title?: string;
  resourceId?: string;
  placement?: 'primary' | 'split';
  workspaceId?: string;
  taskId?: string;
  askDraft?: string;
  directSteer?: boolean;
}

export const STUDIO_HANDOFF_EVENT = 'custos:studio-handoff';
let pendingHandoffQueue: StudioHandoffTarget[] = [];

export const studioHandoffRouter = {
  dispatch(target: StudioHandoffTarget): void {
    pendingHandoffQueue.push(target);
    if (pendingHandoffQueue.length > 8) {
      pendingHandoffQueue = pendingHandoffQueue.slice(-8);
    }
    window.dispatchEvent(new CustomEvent<StudioHandoffTarget>(STUDIO_HANDOFF_EVENT, { detail: target }));
  },

  drainPending(): StudioHandoffTarget[] {
    if (pendingHandoffQueue.length === 0) return [];
    const copy = [...pendingHandoffQueue];
    pendingHandoffQueue = [];
    return copy;
  },

  subscribe(handler: (target: StudioHandoffTarget) => void): () => void {
    const listener = (ev: Event) => {
      const detail = (ev as CustomEvent<StudioHandoffTarget>).detail;
      if (!detail) return;
      // Drain queue to avoid double execution when already mounted.
      pendingHandoffQueue = pendingHandoffQueue.filter((item) => item !== detail);
      handler(detail);
    };
    window.addEventListener(STUDIO_HANDOFF_EVENT, listener);
    return () => window.removeEventListener(STUDIO_HANDOFF_EVENT, listener);
  },
};
