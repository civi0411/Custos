export type StagePlacement = 'dock' | 'canvas' | 'zen';

export interface StagePlacementInput {
  viewportWidth: number;
  splitOpen: boolean;
  canvasGroupCount: number;
  activeStageTabInCanvas?: boolean;
}

/**
 * Computes optimal placement for Sovereign Stage without ever adding a 5th shell column:
 * - Compact/tight split viewports -> Zen fullscreen overlay
 * - Split canvas (>= 2 groups) or explicit Canvas Stage tab -> Canvas tab
 * - Default single-pane Desktop/Wide -> Right Dock 'stage' tab
 */
export function resolveStagePlacement(input: StagePlacementInput): StagePlacement {
  const { viewportWidth, splitOpen, canvasGroupCount, activeStageTabInCanvas } = input;
  if (viewportWidth < 1120 || (viewportWidth < 1400 && splitOpen)) {
    return 'zen';
  }
  if (activeStageTabInCanvas || canvasGroupCount >= 2) {
    return 'canvas';
  }
  return 'dock';
}

export function pickStageCanvasGroupId<T extends { id: string; tabs: Array<{ id?: string; type: string }>; activeTabId?: string }>(
  groups: T[],
  activeGroupId?: string,
): string | undefined {
  if (groups.length === 0) return undefined;
  const nonChat = groups.find((g) => {
    const active = g.tabs.find((t) => t.id === (g as any).activeTabId);
    const activeType = active?.type;
    return activeType !== 'conversation' && activeType !== 'chat';
  });
  if (nonChat) return nonChat.id;
  const sibling = groups.find((g) => g.id !== activeGroupId);
  return sibling?.id ?? groups[0].id;
}
