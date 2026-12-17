export type StagePlacement = 'dock' | 'canvas' | 'zen';

export interface StagePlacementInput {
  viewportWidth: number;
  availableCenterWidth?: number;
  leftSidebarOpen?: boolean;
  splitOpen: boolean;
  canvasGroupCount: number;
  activeStageTabInCanvas?: boolean;
}

/**
 * Computes optimal placement for Sovereign Stage without ever adding a 5th shell column:
 * - Only falls back to Zen when viewportWidth < 1024 (or center < 820 even with sidebar collapsed)
 * - Default Desktop/Wide (including 1280px MacBooks) -> Center split Canvas tab
 */
export function resolveStagePlacement(input: StagePlacementInput): StagePlacement {
  const { viewportWidth, availableCenterWidth, leftSidebarOpen } = input;
  if (viewportWidth < 1024) {
    return 'zen';
  }
  if (availableCenterWidth !== undefined && availableCenterWidth < 820 && !leftSidebarOpen) {
    return 'zen';
  }
  return 'canvas';
}

export function shouldAutoCollapseSidebarForStageSplit(availableCenterWidth: number): boolean {
  return availableCenterWidth > 0 && availableCenterWidth < 960;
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
