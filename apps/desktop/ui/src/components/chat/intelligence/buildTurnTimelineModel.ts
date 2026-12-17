import {
  chatIntelligenceRegistry,
  extractToolName,
  type IntelligenceItem,
  type UiSurfaceEnvelope,
} from '@/architecture/chatIntelligenceRegistry';
import type { AgentActivity } from '@/components/chat/AgentActionCard';
import { ensureDefaultChatIntelligenceRenderers } from './defaultRenderers';

export interface PairedToolTrace {
  id: string;
  toolName: string;
  callId?: string;
  status: 'running' | 'completed' | 'failed' | 'interrupted';
  durationMs?: number;
  summary: string;
  inputItem?: IntelligenceItem;
  outputItem?: IntelligenceItem;
}

export interface TurnTimelineModel {
  isRunning: boolean;
  gates: IntelligenceItem[];
  surfaces: IntelligenceItem[];
  delegations: IntelligenceItem[];
  proofs: IntelligenceItem[];
  thoughtSteps: IntelligenceItem[];
  pairedTools: PairedToolTrace[];
  otherTraceSteps: IntelligenceItem[];
  touchedFiles: string[];
  hasReasoning: boolean;
  toolCount: number;
  totalTraceCount: number;
  lastSummary: string | null;
}

export function buildTurnTimelineModel(
  activities: AgentActivity[] = [],
  uiSurfaces: UiSurfaceEnvelope[] = [],
  runId?: string,
  runStatus?: string,
): TurnTimelineModel {
  ensureDefaultChatIntelligenceRenderers();
  const isRunning = Boolean(
    runStatus && !['completed', 'failed', 'cancelled', 'interrupted'].includes(runStatus),
  );

  const items: IntelligenceItem[] = activities.map((act, idx) => ({
    id: `${runId || 'turn'}-act-${idx}`,
    kind: act.kind,
    payload: act.payload || {},
  }));
  uiSurfaces.forEach((surface, idx) => {
    items.push({
      id: surface.id || `${runId || 'turn'}-surf-${idx}`,
      kind: 'ui_surface',
      payload: surface as unknown as Record<string, any>,
      surface,
    });
  });

  const gates: IntelligenceItem[] = [];
  const surfaces: IntelligenceItem[] = [];
  const delegations: IntelligenceItem[] = [];
  const proofs: IntelligenceItem[] = [];
  const thoughtSteps: IntelligenceItem[] = [];
  const otherTraceSteps: IntelligenceItem[] = [];
  const pairedTools: PairedToolTrace[] = [];

  const pendingByCallId = new Map<string, PairedToolTrace>();
  const pendingByName = new Map<string, PairedToolTrace[]>();
  let lastSummary: string | null = null;

  for (const item of items) {
    const cat = chatIntelligenceRegistry.classify(item);
    if (cat === 'gate') {
      gates.push(item);
      continue;
    }
    if (cat === 'surface') {
      surfaces.push(item);
      continue;
    }
    if (cat === 'delegation') {
      delegations.push(item);
      continue;
    }
    if (cat === 'proof') {
      proofs.push(item);
      continue;
    }

    lastSummary = chatIntelligenceRegistry.summarize(item);
    if (item.kind === 'reasoning_summary' || item.kind === 'thinking') {
      thoughtSteps.push(item);
    } else if (item.kind === 'tool_input') {
      const toolName = extractToolName(item.payload) || 'tool';
      const callId = item.payload?.tool_call_id ? String(item.payload.tool_call_id) : undefined;
      const entry: PairedToolTrace = {
        id: item.id,
        toolName,
        callId,
        status: isRunning ? 'running' : 'interrupted',
        summary: chatIntelligenceRegistry.summarize(item),
        inputItem: item,
      };
      pairedTools.push(entry);
      if (callId) {
        pendingByCallId.set(callId, entry);
      } else {
        const q = pendingByName.get(toolName) ?? [];
        q.push(entry);
        pendingByName.set(toolName, q);
      }
    } else if (item.kind === 'tool_output') {
      const toolName = extractToolName(item.payload) || 'tool';
      const callId = item.payload?.tool_call_id ? String(item.payload.tool_call_id) : undefined;
      const matched = callId
        ? pendingByCallId.get(callId)
        : pendingByName.get(toolName)?.shift();
      if (callId && matched) pendingByCallId.delete(callId);
      const isErr = Boolean(item.payload?.is_error || item.payload?.error);
      const durationMs = typeof item.payload?.duration_ms === 'number' ? item.payload.duration_ms : undefined;
      if (matched) {
        matched.outputItem = item;
        matched.status = isErr ? 'failed' : 'completed';
        matched.durationMs = durationMs;
      } else {
        pairedTools.push({
          id: item.id,
          toolName,
          callId,
          status: isErr ? 'failed' : 'completed',
          durationMs,
          summary: chatIntelligenceRegistry.summarize(item),
          outputItem: item,
        });
      }
    } else {
      otherTraceSteps.push(item);
    }
  }

  return {
    isRunning,
    gates,
    surfaces,
    delegations,
    proofs,
    thoughtSteps,
    pairedTools,
    otherTraceSteps,
    touchedFiles: chatIntelligenceRegistry.extractFiles(items),
    hasReasoning: thoughtSteps.length > 0,
    toolCount: pairedTools.length,
    totalTraceCount: thoughtSteps.length + pairedTools.length + otherTraceSteps.length,
    lastSummary,
  };
}
