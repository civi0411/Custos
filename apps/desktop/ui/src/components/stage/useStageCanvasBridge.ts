import { useEffect, useRef } from 'react';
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
  handleOpenTab: (id: OrcaTabId, url?: string, title?: string, targetPane?: 'primary' | 'split', workspaceId?: string, splitRatio?: number) => void;
}) {
  const { registerScopeBridge } = useStage();
  const handleOpenTabRef = useRef(opts.handleOpenTab);
  handleOpenTabRef.current = opts.handleOpenTab;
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
        handleOpenTabRef.current(
          tab as OrcaTabId,
          tabOpts?.url,
          tabOpts?.title,
          'split',
          tabOpts?.workspaceId ?? opts.workspaceId,
        );
      },
      openStageCanvasTab: (artifact) => {
        handleOpenTabRef.current(
          'stage',
          `custos://stage?artifact=${encodeURIComponent(artifact.artifactId)}&version=${artifact.version}`,
          artifact.title || 'Sovereign Stage',
          'split',
          artifact.workspaceId ?? opts.workspaceId,
          38,
        );
      },
    });
  }, [
    opts.activeStageTabInCanvas,
    opts.canvasGroupCount,
    opts.sessionId,
    opts.splitOpen,
    opts.taskId,
    opts.workbenchId,
    opts.workspaceId,
    registerScopeBridge,
  ]);
}
