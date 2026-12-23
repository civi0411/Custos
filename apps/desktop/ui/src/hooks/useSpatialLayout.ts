import { useCallback, useEffect, useRef, useState } from 'react';
import { workbenchRegistry } from '@/architecture/workbenchRegistry';

export type ViewportTier = 'compact' | 'laptop' | 'desktop' | 'wide';

export const LEFT_SIDEBAR_DEFAULT = 244;
export const LEFT_SIDEBAR_MIN = 208;
export const LEFT_SIDEBAR_MAX = 320;

export const DOWN_SIDEBAR_DEFAULT = 200;
export const DOWN_SIDEBAR_MIN = 140;
export const DOWN_SIDEBAR_MAX = 360;

export const MIN_SPLIT_PANE_PX = 380;

export function getViewportTier(width: number): ViewportTier {
  if (width < 1120) return 'compact';
  if (width < 1400) return 'laptop';
  if (width < 1680) return 'desktop';
  return 'wide';
}

export function canSplitCenterWidth(centerWidthPx: number, currentGroupCount: number, axis: 'horizontal' | 'vertical'): boolean {
  if (axis === 'vertical') return true;
  if (centerWidthPx <= 0) return true;
  // Estimate horizontal columns cleanly: never produce a pane below MIN_SPLIT_PANE_PX.
  return centerWidthPx >= MIN_SPLIT_PANE_PX * 2 && (centerWidthPx / (currentGroupCount + 1)) >= 320;
}

export function useSpatialLayout(options?: {
  isSidebarCollapsed: boolean;
  setIsSidebarCollapsed: (v: boolean) => void;
  isInspectorOpen: boolean;
  setIsInspectorOpen: (v: boolean) => void;
  activeTabType?: string;
}) {
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440
  );
  const tier = getViewportTier(viewportWidth);
  const lastTierRef = useRef<ViewportTier>(tier);
  const lastTabTypeRef = useRef<string | undefined>(options?.activeTabType);
  const autoCollapsedInspectorRef = useRef(false);

  useEffect(() => {
    const onResize = () => {
      const nextW = window.innerWidth;
      setViewportWidth(nextW);
      const nextTier = getViewportTier(nextW);
      if (nextTier !== lastTierRef.current) {
        lastTierRef.current = nextTier;
        if (nextTier === 'compact') {
          options?.setIsSidebarCollapsed(true);
          if (options?.isInspectorOpen) {
            autoCollapsedInspectorRef.current = true;
            options.setIsInspectorOpen(false);
          }
        }
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [options?.isInspectorOpen, options?.setIsSidebarCollapsed, options?.setIsInspectorOpen]);

  // Single-List Spatial Budget: when entering a master-detail pane on compact/laptop viewports,
  // auto-collapse the Right Sidebar so the stage is never pinched between 2 sidebars + 1 inner list.
  useEffect(() => {
    const nextTab = options?.activeTabType;
    if (nextTab === lastTabTypeRef.current) return;
    lastTabTypeRef.current = nextTab;
    const needsWideStage = nextTab === 'tasks' || nextTab === 'task';
    if ((tier === 'compact' || tier === 'laptop' || (needsWideStage && tier === 'desktop')) && workbenchRegistry.hasMasterList(nextTab) && options?.isInspectorOpen) {
      autoCollapsedInspectorRef.current = true;
      options.setIsInspectorOpen(false);
    } else if (autoCollapsedInspectorRef.current && !workbenchRegistry.hasMasterList(nextTab) && tier !== 'compact' && !options?.isInspectorOpen) {
      autoCollapsedInspectorRef.current = false;
      options?.setIsInspectorOpen(true);
    }
  }, [options?.activeTabType, options?.isInspectorOpen, options?.setIsInspectorOpen, tier]);

  const shouldAutoCollapseRightOnSplit = tier === 'compact' || tier === 'laptop' || tier === 'desktop';

  const ensureRoomForSplit = useCallback((centerWidthPx: number, currentGroupCount: number, axis: 'horizontal' | 'vertical'): boolean => {
    if (axis === 'horizontal' && shouldAutoCollapseRightOnSplit && options?.isInspectorOpen) {
      options.setIsInspectorOpen(false);
      // Center gains ~300px right away when Right Dock closes.
      return canSplitCenterWidth(centerWidthPx + 300, currentGroupCount, axis);
    }
    return canSplitCenterWidth(centerWidthPx, currentGroupCount, axis);
  }, [shouldAutoCollapseRightOnSplit, options?.isInspectorOpen, options?.setIsInspectorOpen]);

  return {
    viewportWidth,
    tier,
    isCompact: tier === 'compact',
    shouldAutoCollapseRightOnSplit,
    ensureRoomForSplit,
  };
}

/**
 * Shared Single-List visibility hook for Master-Detail panes (Notes, Drafts, Outbox).
 * Automatically hides the inner master list when Right Sidebar is open on non-wide viewports,
 * while letting the user toggle it back on at any time.
 */
export function useMasterListVisibility(isInspectorOpen: boolean) {
  const [override, setOverride] = useState<boolean | null>(null);
  const [isWide, setIsWide] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1680 : false
  );
  useEffect(() => {
    const onResize = () => setIsWide(window.innerWidth >= 1680);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const autoHidden = isInspectorOpen && !isWide;
  const showList = override !== null ? override : !autoHidden;
  const toggleList = useCallback(() => setOverride((prev) => !(prev !== null ? prev : !autoHidden)), [autoHidden]);
  return { showList, autoHidden, toggleList };
}

export function useResizableWidth(
  storageKey: string,
  defaultWidth: number,
  minWidth: number,
  maxWidth: number,
  edge: 'right' | 'left' = 'right',
) {
  const [width, setWidth] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey));
      return saved >= minWidth && saved <= maxWidth ? saved : defaultWidth;
    } catch { return defaultWidth; }
  });
  const widthRef = useRef(width);
  const draggingRef = useRef(false);
  const originEdgeRef = useRef(0);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (!draggingRef.current) return;
      const raw = edge === 'left' ? originEdgeRef.current - event.clientX : event.clientX - originEdgeRef.current;
      const next = Math.max(minWidth, Math.min(maxWidth, Math.round(raw)));
      widthRef.current = next;
      setWidth(next);
    };
    const onUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      try { localStorage.setItem(storageKey, String(widthRef.current)); } catch {}
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [storageKey, minWidth, maxWidth, edge]);

  const startResize = useCallback((event: React.PointerEvent, asideEl: HTMLElement | null) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const rect = asideEl?.getBoundingClientRect();
    originEdgeRef.current = edge === 'left' ? (rect?.right ?? window.innerWidth) : (rect?.left ?? 0);
    draggingRef.current = true;
  }, [edge]);

  const resetWidth = useCallback(() => {
    widthRef.current = defaultWidth;
    setWidth(defaultWidth);
    try { localStorage.setItem(storageKey, String(defaultWidth)); } catch {}
  }, [storageKey, defaultWidth]);

  return { width, startResize, resetWidth };
}

export function useResizableHeight(storageKey: string, defaultHeight: number, minHeight: number, maxHeight: number) {
  const [height, setHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(storageKey));
      return saved >= minHeight && saved <= maxHeight ? saved : defaultHeight;
    } catch { return defaultHeight; }
  });
  const heightRef = useRef(height);
  const draggingRef = useRef(false);
  const sectionBottomRef = useRef(0);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (!draggingRef.current) return;
      const next = Math.max(minHeight, Math.min(maxHeight, Math.round(sectionBottomRef.current - event.clientY)));
      heightRef.current = next;
      setHeight(next);
    };
    const onUp = () => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      try { localStorage.setItem(storageKey, String(heightRef.current)); } catch {}
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [storageKey, minHeight, maxHeight]);

  const startResize = useCallback((event: React.PointerEvent, sectionEl: HTMLElement | null) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    sectionBottomRef.current = sectionEl?.getBoundingClientRect().bottom ?? window.innerHeight;
    draggingRef.current = true;
  }, []);

  const resetHeight = useCallback(() => {
    heightRef.current = defaultHeight;
    setHeight(defaultHeight);
    try { localStorage.setItem(storageKey, String(defaultHeight)); } catch {}
  }, [storageKey, defaultHeight]);

  const resizeBy = useCallback((delta: number) => {
    const next = Math.max(minHeight, Math.min(maxHeight, heightRef.current + delta));
    heightRef.current = next;
    setHeight(next);
    try { localStorage.setItem(storageKey, String(next)); } catch {}
  }, [storageKey, minHeight, maxHeight]);

  return { height, startResize, resetHeight, resizeBy };
}
