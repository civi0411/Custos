import { canvasReducer, reconcileCanvas, type CanvasState } from '@/types/canvas';
import type { CockpitPresetDescriptor } from '@/architecture/workbenchRegistry';
import type { ActiveWorkbench } from '@/types/workbench';
import {
  DEFAULT_RESOURCES,
  canonicalTabType,
  findScopedResourceTab,
  urlFor,
  type OrcaTab,
  type OrcaTabId,
} from './workbenchResources';

export function buildCockpitPresetLayout(params: {
  preset: CockpitPresetDescriptor;
  tabs: OrcaTab[];
  activeWorkspaceId?: string;
  sessionId?: string;
  taskId?: string;
  baseCanvas: CanvasState;
}): { nextTabs: OrcaTab[]; nextCanvas: CanvasState; focusTabId: string } {
  const scopeRef = {
    workspaceId: params.activeWorkspaceId,
    sessionId: params.sessionId,
    taskId: params.taskId,
  };
  const nextTabs = [...params.tabs];
  const selected = params.preset.tabs.map((kind) => {
    const existing = findScopedResourceTab(nextTabs, kind, scopeRef);
    if (existing) return existing.id;
    const resource = DEFAULT_RESOURCES.find((item) => item.id === kind);
    const tab: OrcaTab = {
      ...scopeRef,
      id: `${kind}-${crypto.randomUUID()}`,
      type: kind,
      title: resource?.title || kind,
      url: urlFor(kind),
    };
    nextTabs.push(tab);
    return tab.id;
  });
  const reconciled = reconcileCanvas(params.baseCanvas, nextTabs.map((t) => t.id));
  const nextCanvas = canvasReducer(reconciled, {
    type: 'arrange',
    tabIds: selected,
    layout: params.preset.layout,
  });
  return { nextTabs, nextCanvas, focusTabId: selected[0] };
}

export function resolvePresentSurfaceRoute(ev: {
  workbench_id: string;
  tab: string;
  resource_id?: string | null;
  url?: string | null;
  title?: string | null;
}): {
  owner: ActiveWorkbench;
  tabId: OrcaTabId;
  url?: string;
  title?: string;
} {
  const wb = ev.workbench_id === 'assistant' ? 'copilot' : ev.workbench_id === 'coding' ? 'engineering' : ev.workbench_id;
  const owner = (['quant', 'research', 'engineering', 'copilot'].includes(wb) ? wb : 'copilot') as ActiveWorkbench;
  const rawTab = canonicalTabType((ev.tab || 'conversation') as OrcaTabId);
  let url = ev.url || undefined;
  if (!url && ev.resource_id) {
    if (rawTab === 'tearsheet' || rawTab === 'alpha' || rawTab === 'execution' || rawTab === 'risk_audit') {
      url = `custos://resource/${rawTab}?strategy=${encodeURIComponent(ev.resource_id)}`;
    } else if (rawTab === 'literature') {
      url = `custos://resource/literature?source=${encodeURIComponent(ev.resource_id)}`;
    } else if (rawTab === 'findings') {
      url = `custos://resource/findings?claim=${encodeURIComponent(ev.resource_id)}`;
    } else if (rawTab === 'lab') {
      url = `custos://resource/lab?cell=${encodeURIComponent(ev.resource_id)}`;
    } else if (rawTab === 'drafts') {
      url = `custos://resource/drafts?draft=${encodeURIComponent(ev.resource_id)}`;
    } else if (rawTab === 'artifacts') {
      url = `custos://resource/artifacts?artifact=${encodeURIComponent(ev.resource_id)}`;
    } else if (rawTab === 'files') {
      url = `custos://file?path=${encodeURIComponent(ev.resource_id)}`;
    }
  }
  return {
    owner,
    tabId: rawTab,
    url,
    title: ev.title || undefined,
  };
}

export interface CanvasPaneRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function computeCanvasLayoutRects(
  root: import('@/types/canvas').CanvasNode,
  zoomedGroupId: string | null,
) {
  const groups = [] as import('@/types/canvas').CanvasGroup[];
  const leaves: { group: import('@/types/canvas').CanvasGroup; rect: CanvasPaneRect }[] = [];
  const separators: { node: Extract<import('@/types/canvas').CanvasNode, { kind: 'split' }>; rect: CanvasPaneRect }[] = [];
  const collectGroups = (node: import('@/types/canvas').CanvasNode) => {
    if (node.kind === 'group') groups.push(node);
    else { collectGroups(node.first); collectGroups(node.second); }
  };
  const walk = (node: import('@/types/canvas').CanvasNode, rect: CanvasPaneRect) => {
    if (node.kind === 'group') { leaves.push({ group: node, rect }); return; }
    separators.push({ node, rect });
    const ratio = node.ratio / 100;
    walk(node.first, node.axis === 'horizontal' ? { ...rect, w: rect.w * ratio } : { ...rect, h: rect.h * ratio });
    walk(node.second, node.axis === 'horizontal' ? { ...rect, x: rect.x + rect.w * ratio, w: rect.w * (1 - ratio) } : { ...rect, y: rect.y + rect.h * ratio, h: rect.h * (1 - ratio) });
  };
  collectGroups(root);
  walk(root, { x: 0, y: 0, w: 100, h: 100 });
  if (zoomedGroupId) {
    const displayed = groups.find((group) => group.id === zoomedGroupId) || groups[0];
    leaves.length = 0;
    separators.length = 0;
    walk(displayed, { x: 0, y: 0, w: 100, h: 100 });
  }
  return { groups, leaves, separators };
}
