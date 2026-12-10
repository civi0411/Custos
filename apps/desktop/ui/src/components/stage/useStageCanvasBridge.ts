import { useEffect } from 'react';
import { useStage } from './StageContext';
import type { OrcaTabId } from '@/components/workbenches/workbenchResources';

/**
 * Registers the active /studio canvas/split layout state with Sovereign Stage so
 * `open()` places Stage in a split/canvas tab when >=2 groups or split is open.
 */
export function useStageCanvasBridge(opts: {
  workbenchId: string;
  workspaceId?: string;
  taskId?: string;
  sessionId?: string;
  canvasGroupCount: number;
  splitOpen: boolean;
  activeStageTabInCanvas: boolean;
  handleOpenTab: (id: OrcaTabId, url?: string, title?: string, targetPane?: 'primary' | 'split', workspaceId?: string) => void;
}) {
  const { registerScopeBridge } = useStage();
  useEffect(() => {
    return registerScopeBridge({
      workbenchId: opts.workbenchId,
      workspaceId: opts.workspaceId,
      taskId: opts.taskId,
      sessionId: opts.sessionId,
      canvasGroupCount: opts.canvasGroupCount,
      splitOpen: opts.splitOpen,
      activeStageTabInCanvas: opts.activeStageTabInCanvas,
      openWorkbenchTab: (_wb, tab, tabOpts) => {
        opts.handleOpenTab(
          tab as OrcaTabId,
          tabOpts?.url,
          tabOpts?.title,
          'split',
          tabOpts?.workspaceId ?? opts.workspaceId,
        );
      },
      openStageCanvasTab: (artifact) => {
        opts.handleOpenTab(
          'stage',
          `custos://stage?artifact=${encodeURIComponent(artifact.artifactId)}`,
          artifact.title || 'Sovereign Stage',
          opts.splitOpen ? 'split' : 'primary',
          artifact.workspaceId ?? opts.workspaceId,
        );
      },
    });
  }, [
    opts.activeStageTabInCanvas,
    opts.canvasGroupCount,
    opts.handleOpenTab,
    opts.sessionId,
    opts.splitOpen,
    opts.taskId,
    opts.workbenchId,
    opts.workspaceId,
    registerScopeBridge,
  ]);
}
