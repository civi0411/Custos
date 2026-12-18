import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode,
  Loader2,
  PauseCircle,
  Sparkles,
  Terminal,
} from 'lucide-react';
import {
  chatIntelligenceRegistry,
  type IntelligenceCallbacks,
  type IntelligenceItem,
} from '@/architecture/chatIntelligenceRegistry';
import type { AgentActivity } from '@/components/chat/AgentActionCard';
import type { PairedToolTrace, TurnTimelineModel } from './buildTurnTimelineModel';

interface TurnPreExecutionRailProps {
  model: TurnTimelineModel;
  activities: AgentActivity[];
  callbacks: IntelligenceCallbacks;
}

const TOOL_CHIP_MAP: Record<string, { tab: any; label: string; urlKey?: string; urlPrefix?: string }> = {
  run_backtest: { tab: 'tearsheet', label: 'Tearsheet', urlKey: 'strategy_id', urlPrefix: 'custos://resource/tearsheet?strategy=' },
  quant_strategy_sweep: { tab: 'alpha', label: 'Sweep Matrix' },
  research_verify_claim: { tab: 'findings', label: 'Findings' },
  research_propose_claim: { tab: 'findings', label: 'Findings' },
  notebook_upsert_cell: { tab: 'lab', label: 'Notebook' },
  research_save_source: { tab: 'literature', label: 'Literature' },
  research_save_synthesis_proposal: { tab: 'synthesis', label: 'Synthesis' },
  publish_artifact: { tab: 'artifacts', label: 'Artifact', urlKey: 'artifact_id', urlPrefix: 'custos://resource/artifacts?artifact=' },
  save_draft: { tab: 'drafts', label: 'Draft' },
  queue_outbox: { tab: 'outbox', label: 'Outbox' },
};

const ToolStatusIcon: React.FC<{ status: PairedToolTrace['status'] }> = ({ status }) => {
  if (status === 'running') return <Loader2 className="size-3 animate-spin text-state-info shrink-0" />;
  if (status === 'failed') return <AlertCircle className="size-3 text-task-failed shrink-0" />;
  if (status === 'interrupted') return <PauseCircle className="size-3 text-task-blocked shrink-0" />;
  return <CheckCircle2 className="size-3 text-task-active shrink-0" />;
};

export const TurnPreExecutionRail: React.FC<TurnPreExecutionRailProps> = ({
  model,
  activities,
  callbacks,
}) => {
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const { isRunning, thoughtSteps, pairedTools, otherTraceSteps, proofs, delegations, touchedFiles, hasReasoning, toolCount, totalTraceCount, lastSummary } = model;
  const expanded = userExpanded ?? isRunning;

  const delivChips = useMemo(() => {
    return activities
      .filter((act) => act.kind === 'tool_output')
      .map((act) => {
        const p = act.payload || {};
        const tool = String(p.name || p.tool || '').toLowerCase();
        const spec = TOOL_CHIP_MAP[tool];
        if (!spec) return null;
        const out = (typeof p.output === 'object' && p.output ? p.output : p.result) || {};
        const label = tool === 'publish_artifact' && out.title ? String(out.title) : spec.label;
        const url = spec.urlKey && spec.urlPrefix && out[spec.urlKey]
          ? `${spec.urlPrefix}${encodeURIComponent(String(out[spec.urlKey]))}`
          : undefined;
        return { tab: spec.tab, label, url };
      })
      .filter((x): x is { tab: any; label: string; url: string | undefined } => Boolean(x))
      .filter((chip, idx, arr) => arr.findIndex((c) => c.tab === chip.tab && c.label === chip.label) === idx)
      .slice(0, 3);
  }, [activities]);

  const renderItem = (item: IntelligenceItem) => (
    <React.Fragment key={item.id}>
      {chatIntelligenceRegistry.resolve(item)?.render({ item, callbacks })}
    </React.Fragment>
  );

  const summaryLabel = isRunning
    ? lastSummary || (hasReasoning ? 'Thinking…' : 'Working…')
    : [hasReasoning ? 'Thought' : null, toolCount > 0 ? `${toolCount} tool${toolCount === 1 ? '' : 's'}` : null]
        .filter(Boolean)
        .join(' · ') || `${totalTraceCount} step${totalTraceCount === 1 ? '' : 's'}`;

  if (totalTraceCount === 0 && proofs.length === 0 && delegations.length === 0) return null;

  return (
    <div className="space-y-2 my-1">
      {totalTraceCount > 0 && (
        <div className="rounded-xl border border-border-subtle/70 bg-surface-1/50 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
            <button
              type="button"
              onClick={() => setUserExpanded(!(userExpanded ?? isRunning))}
              className="flex items-center gap-2 text-[11.5px] text-fg-muted hover:text-fg-editor transition cursor-pointer min-w-0"
            >
              {isRunning ? (
                <Loader2 className="size-3.5 animate-spin text-state-info shrink-0" />
              ) : hasReasoning ? (
                <Sparkles className="size-3.5 text-fg-subtle shrink-0" />
              ) : (
                <Terminal className="size-3.5 text-fg-subtle shrink-0" />
              )}
              <span className="truncate font-medium text-fg-editor">{summaryLabel}</span>
              <span className="font-mono text-[10px] text-fg-subtle tabular-nums">({totalTraceCount})</span>
              {expanded ? (
                <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
              ) : (
                <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />
              )}
            </button>

            {callbacks.onOpenTab && (touchedFiles.length > 0 || delivChips.length > 0) && (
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
            )}
          </div>

          {expanded && (
            <div className="border-t border-border-subtle/60 px-3 py-2 space-y-2">
              {thoughtSteps.length > 0 && (
                <div className="space-y-1.5 border-l-2 border-border-subtle/70 pl-3">
                  {thoughtSteps.map(renderItem)}
                </div>
              )}
              {pairedTools.length > 0 && (
                <div className="space-y-1 border-l-2 border-border-subtle/70 pl-3">
                  {pairedTools.map((pt) => (
                    <div key={pt.id} className="flex items-center justify-between gap-2 rounded-md bg-surface-2/40 px-2 py-1 text-[11px]">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <ToolStatusIcon status={pt.status} />
                        <span className="font-mono font-medium text-fg-editor truncate">{pt.toolName}</span>
                        {pt.summary && <span className="truncate text-fg-subtle">{pt.summary}</span>}
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] text-fg-subtle tabular-nums">
                        {pt.durationMs != null && <span>{pt.durationMs}ms</span>}
                        <span className="uppercase">{pt.status}</span>
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {otherTraceSteps.length > 0 && (
                <div className="space-y-1.5 border-l-2 border-border-subtle/70 pl-3">
                  {otherTraceSteps.map(renderItem)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {proofs.length > 0 && <div className="space-y-1.5">{proofs.map(renderItem)}</div>}
      {delegations.length > 0 && <div className="space-y-1.5">{delegations.map(renderItem)}</div>}
    </div>
  );
};
