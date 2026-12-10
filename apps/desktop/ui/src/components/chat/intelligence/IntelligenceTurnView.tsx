import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode,
  Loader2,
  Sparkles,
  Terminal,
} from 'lucide-react';
import {
  chatIntelligenceRegistry,
  type IntelligenceCallbacks,
  type IntelligenceItem,
  type UiSurfaceEnvelope,
} from '@/architecture/chatIntelligenceRegistry';
import type { AgentActivity } from '@/components/chat/AgentActionCard';
import { ensureDefaultChatIntelligenceRenderers } from './defaultRenderers';

export interface IntelligenceTurnViewProps {
  activities?: AgentActivity[];
  uiSurfaces?: UiSurfaceEnvelope[];
  runId?: string;
  runStatus?: string;
  callbacks: IntelligenceCallbacks;
}

/**
 * Single unified Turn Intelligence Presenter shared across Room 1 (Workspaces)
 * and Room 2 (Boss & Bots). Driven 100% by ChatIntelligenceRegistry with zero
 * duplicated if/else classifiers.
 */
export const IntelligenceTurnView: React.FC<IntelligenceTurnViewProps> = ({
  activities = [],
  uiSurfaces = [],
  runId,
  runStatus,
  callbacks,
}) => {
  ensureDefaultChatIntelligenceRenderers();

  const isRunning = Boolean(
    runStatus && !['completed', 'failed', 'cancelled', 'interrupted'].includes(runStatus),
  );
  const [expanded, setExpanded] = useState(false);

  const items = useMemo<IntelligenceItem[]>(() => {
    const out: IntelligenceItem[] = activities.map((act, idx) => ({
      id: `${runId || 'turn'}-act-${idx}`,
      kind: act.kind,
      payload: act.payload || {},
    }));
    uiSurfaces.forEach((surface, idx) => {
      out.push({
        id: surface.id || `${runId || 'turn'}-surf-${idx}`,
        kind: 'ui_surface',
        payload: surface as unknown as Record<string, any>,
        surface,
      });
    });
    return out;
  }, [activities, uiSurfaces, runId]);

  const { gates, surfaces, delegations, proofs, traceSteps, touchedFiles, hasReasoning, toolCount } = useMemo(() => {
    const g: IntelligenceItem[] = [];
    const s: IntelligenceItem[] = [];
    const d: IntelligenceItem[] = [];
    const p: IntelligenceItem[] = [];
    const t: IntelligenceItem[] = [];
    let reasoning = false;
    let tools = 0;

    for (const item of items) {
      const cat = chatIntelligenceRegistry.classify(item);
      if (cat === 'gate') g.push(item);
      else if (cat === 'surface') s.push(item);
      else if (cat === 'delegation') d.push(item);
      else if (cat === 'proof') p.push(item);
      else {
        t.push(item);
        if (item.kind === 'reasoning_summary' || item.kind === 'thinking') reasoning = true;
        else if (item.kind === 'tool_input' || item.kind === 'tool_output') tools += 1;
      }
    }

    return {
      gates: g,
      surfaces: s,
      delegations: d,
      proofs: p,
      traceSteps: t,
      touchedFiles: chatIntelligenceRegistry.extractFiles(items),
      hasReasoning: reasoning,
      toolCount: tools,
    };
  }, [items]);

  if (items.length === 0) return null;

  const lastTrace = traceSteps[traceSteps.length - 1];
  const lastSummary = lastTrace ? chatIntelligenceRegistry.summarize(lastTrace) : null;
  const summaryLabel = isRunning
    ? lastSummary
      ? `${lastSummary}…`
      : 'Working…'
    : hasReasoning && toolCount > 0
      ? `Thought & ran ${toolCount} ${toolCount === 1 ? 'tool' : 'tools'}`
      : toolCount > 0
        ? `Used ${toolCount} ${toolCount === 1 ? 'tool' : 'tools'}`
        : hasReasoning
          ? 'Thought process'
          : `${traceSteps.length} ${traceSteps.length === 1 ? 'step' : 'steps'}`;

  const renderItem = (item: IntelligenceItem) => {
    const renderer = chatIntelligenceRegistry.resolve(item);
    if (!renderer) return null;
    return <React.Fragment key={item.id}>{renderer.render({ item, callbacks })}</React.Fragment>;
  };

  return (
    <div className="space-y-2">
      {/* 1. Collapsible Reasoning & Tool Trace Strip with Clickable File Chips */}
      {traceSteps.length > 0 && (
        <div className="rounded-xl border border-border-subtle/80 bg-surface-1/60 transition">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="inline-flex min-w-0 items-center gap-2 text-left text-[12px] text-fg-muted hover:text-fg-editor transition cursor-pointer"
            >
              {isRunning ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin text-workbench-accent" />
              ) : hasReasoning ? (
                <Sparkles className="size-3.5 shrink-0 text-workbench-accent" />
              ) : toolCount > 0 ? (
                <Terminal className="size-3.5 shrink-0 text-fg-muted" />
              ) : (
                <CheckCircle2 className="size-3.5 shrink-0 text-task-active" />
              )}
              <span className="truncate font-medium text-fg-editor">{summaryLabel}</span>
              <span className="font-mono text-[10px] text-fg-subtle tabular-nums">({traceSteps.length})</span>
              {expanded ? (
                <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
              ) : (
                <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />
              )}
            </button>

            {(() => {
              const delivChips = activities
                .filter((act) => act.kind === 'tool_output')
                .map((act) => {
                  const p = act.payload || {};
                  const tool = String(p.name || p.tool || '').toLowerCase();
                  const out = (typeof p.output === 'object' && p.output ? p.output : p.result) || {};
                  if (tool === 'run_backtest') return { tab: 'tearsheet' as const, label: 'Tearsheet', url: out.strategy_id ? `custos://resource/tearsheet?strategy=${encodeURIComponent(String(out.strategy_id))}` : undefined };
                  if (tool === 'quant_strategy_sweep') return { tab: 'alpha' as const, label: 'Sweep Matrix' };
                  if (tool === 'research_verify_claim' || tool === 'research_propose_claim') return { tab: 'findings' as const, label: 'Findings' };
                  if (tool === 'notebook_upsert_cell') return { tab: 'lab' as const, label: 'Notebook' };
                  if (tool === 'research_save_source') return { tab: 'literature' as const, label: 'Literature' };
                  if (tool === 'research_save_synthesis_proposal') return { tab: 'synthesis' as const, label: 'Synthesis' };
                  if (tool === 'publish_artifact') return { tab: 'artifacts' as const, label: String(out.title || 'Artifact'), url: out.artifact_id ? `custos://resource/artifacts?artifact=${encodeURIComponent(String(out.artifact_id))}` : undefined };
                  if (tool === 'save_draft') return { tab: 'drafts' as const, label: 'Draft' };
                  if (tool === 'queue_outbox') return { tab: 'outbox' as const, label: 'Outbox' };
                  return null;
                })
                .filter((x): x is { tab: any; label: string; url?: string } => Boolean(x))
                .filter((chip, idx, arr) => arr.findIndex((c) => c.tab === chip.tab && c.label === chip.label) === idx)
                .slice(0, 3);
              if (!callbacks.onOpenTab || (touchedFiles.length === 0 && delivChips.length === 0)) return null;
              return (
                <div className="flex flex-wrap items-center gap-1">
                  {delivChips.map((chip, idx) => (
                    <button
                      key={`${chip.tab}-${idx}`}
                      type="button"
                      onClick={() => callbacks.onOpenTab?.(chip.tab, chip.url, chip.label)}
                      className="inline-flex items-center gap-1 rounded-md border border-workbench-accent/40 bg-workbench-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-workbench-accent hover:bg-workbench-accent/20 transition cursor-pointer"
                    >
                      <span>{chip.label}</span>
                    </button>
                  ))}
                  {touchedFiles.map((filePath) => {
                    const base = filePath.split('/').pop() || filePath;
                    return (
                      <button
                        key={filePath}
                        type="button"
                        onClick={() =>
                          callbacks.onOpenTab?.('files', `custos://file?path=${encodeURIComponent(filePath)}`, base)
                        }
                        title={`Open ${filePath}`}
                        className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2/70 px-1.5 py-0.5 font-mono text-[10px] text-fg-muted hover:border-workbench-accent/50 hover:text-fg-editor transition cursor-pointer"
                      >
                        <FileCode className="size-2.5 shrink-0 text-state-info" />
                        <span className="max-w-[120px] truncate">{base}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })()}
          </div>

          {expanded && (
            <div className="border-t border-border-subtle/60 px-3 py-2">
              <div className="space-y-1.5 border-l-2 border-border-subtle/70 pl-3">
                {traceSteps.map(renderItem)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Proofs & Boss Delegations */}
      {proofs.length > 0 && <div className="space-y-1.5">{proofs.map(renderItem)}</div>}
      {delegations.length > 0 && <div className="space-y-1.5">{delegations.map(renderItem)}</div>}

      {/* 3. Rich Declarative UiSurfaces & Sandboxed MCP Apps */}
      {surfaces.length > 0 && <div className="space-y-2">{surfaces.map(renderItem)}</div>}

      {/* 4. Locked Interactive Gates (Approvals, Questions, Handoffs) */}
      {gates.length > 0 && <div className="space-y-2">{gates.map(renderItem)}</div>}
    </div>
  );
};
