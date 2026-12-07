import type React from 'react';
import type { ActiveWorkbench } from '@/types/workbench';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';

export type IntelligenceCategory =
  | 'gate'
  | 'surface'
  | 'delegation'
  | 'proof'
  | 'trace'
  | 'fallback';

export type SurfaceSource =
  | 'tool_deterministic'
  | 'model_widget'
  | 'acp_agent'
  | 'mcp_app';

export type SurfaceTaint = 'trusted_system' | 'untrusted_data';

export interface MetricItem {
  label: string;
  value: string;
  delta?: string;
  tone?: 'positive' | 'negative' | 'neutral' | 'warning';
}

export interface ChecklistItem {
  id: string;
  label: string;
  checked?: boolean;
  detail?: string;
}

export interface ChartSeries {
  name: string;
  values: number[];
  color?: string;
}

export type UiSurfacePayload =
  | {
      surface_type: 'data_table';
      title: string;
      columns: string[];
      rows: unknown[][];
    }
  | {
      surface_type: 'metric_grid';
      title?: string;
      items: MetricItem[];
    }
  | {
      surface_type: 'checklist';
      title: string;
      items: ChecklistItem[];
      action_label?: string;
    }
  | {
      surface_type: 'chart';
      title: string;
      chart_kind: 'bar' | 'line' | 'area';
      labels: string[];
      series: ChartSeries[];
    }
  | {
      surface_type: 'code_diff';
      path: string;
      unified_diff: string;
      additions?: number;
      deletions?: number;
    }
  | {
      surface_type: 'json_tree';
      title: string;
      data: unknown;
    }
  | {
      surface_type: 'mcp_app';
      server_id: string;
      resource_uri: string;
      title: string;
      tool_input?: Record<string, unknown>;
      tool_result?: unknown;
    }
  | {
      surface_type: 'artifact_ref';
      artifact_id: string;
      mime: string;
      title: string;
      preview?: string;
    }
  | {
      surface_type: 'artifact';
      artifact_id: string;
      title: string;
      kind: string;
      content: string;
      language?: string;
      updated_at?: string;
    };

export interface UiSurfaceEnvelope {
  id: string;
  source: SurfaceSource;
  title: string;
  workspace_id?: string | null;
  taint: SurfaceTaint;
  payload: UiSurfacePayload;
}

export interface IntelligenceItem {
  id: string;
  kind: string;
  payload: Record<string, any>;
  surface?: UiSurfaceEnvelope;
}

export interface IntelligenceCallbacks {
  mode: ActiveWorkbench;
  onOpenTab?: (id: OrcaTabId, customUrl?: string, customTitle?: string) => void;
  onOpenWorkspace?: (workspaceId?: string) => void;
  onOpenLogs?: (runId?: string, taskId?: string) => void;
  onJumpToBot?: (personaId: string) => void;
  onApproveAction?: (item: IntelligenceItem, actionId: string) => Promise<void> | void;
  onRejectAction?: (item: IntelligenceItem, actionId: string) => Promise<void> | void;
  onHandoffToCoding?: (claimId: string, statement: string) => void;
  onSendAnswer?: (answer: string) => void;
}

export interface IntelligenceRenderProps {
  item: IntelligenceItem;
  callbacks: IntelligenceCallbacks;
}

export interface ChatIntelligenceRenderer {
  readonly id: string;
  readonly priority: number;
  readonly category: IntelligenceCategory;
  matches(item: IntelligenceItem): boolean;
  extractFiles?(item: IntelligenceItem): string[];
  summarize?(item: IntelligenceItem): string;
  render(props: IntelligenceRenderProps): React.ReactNode;
}

/**
 * Pure OOP Singleton Registry for Chat Intelligence UI (mirrors WorkbenchRegistry).
 * Single source of truth for classifying, summarizing, extracting files, and rendering
 * all agent activities, gates, and declarative UiSurfaces across Room 1 and Room 2.
 */
export class ChatIntelligenceRegistry {
  private readonly renderers = new Map<string, ChatIntelligenceRenderer>();
  private sortedCache: ChatIntelligenceRenderer[] = [];

  register(renderer: ChatIntelligenceRenderer): this {
    this.renderers.set(renderer.id, renderer);
    this.sortedCache = Array.from(this.renderers.values()).sort(
      (a, b) => a.priority - b.priority,
    );
    return this;
  }

  resolve(item: IntelligenceItem): ChatIntelligenceRenderer | undefined {
    return this.sortedCache.find((renderer) => renderer.matches(item));
  }

  classify(item: IntelligenceItem): IntelligenceCategory {
    return this.resolve(item)?.category ?? 'fallback';
  }

  summarize(item: IntelligenceItem): string {
    const renderer = this.resolve(item);
    if (renderer?.summarize) return renderer.summarize(item);
    const tool = item.payload?.name || item.payload?.tool || item.kind;
    return String(tool);
  }

  extractFiles(items: IntelligenceItem[]): string[] {
    const seen = new Set<string>();
    for (const item of items) {
      const renderer = this.resolve(item);
      const files = renderer?.extractFiles?.(item) ?? [];
      for (const path of files) {
        const trimmed = path.trim();
        if (trimmed && !trimmed.includes('\n')) seen.add(trimmed);
        if (seen.size >= 4) return Array.from(seen);
      }
    }
    return Array.from(seen);
  }

  listAll(): ChatIntelligenceRenderer[] {
    return [...this.sortedCache];
  }
}

export function normalizeToolParams(payload: Record<string, any> | undefined): Record<string, any> {
  const base = payload && typeof payload === 'object' ? payload : {};
  const inputObj = typeof base.input === 'object' && base.input !== null ? base.input : {};
  return { ...base, ...inputObj };
}

export function extractToolName(payload: Record<string, any> | undefined): string {
  const params = normalizeToolParams(payload);
  return String(params.name || params.tool || params.tool_name || params.command || '').toLowerCase();
}

export const chatIntelligenceRegistry = new ChatIntelligenceRegistry();
