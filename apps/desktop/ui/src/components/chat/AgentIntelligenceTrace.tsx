import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileCode,
  Loader2,
  Sparkles,
  Terminal,
} from 'lucide-react';
import type { ActiveWorkbench } from '@/types/workbench';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { AgentActionCard, type AgentActivity } from './AgentActionCard';

export interface AgentIntelligenceTraceProps {
  activities: AgentActivity[];
  runId?: string;
  runStatus?: string;
  mode: ActiveWorkbench;
  onOpenTab?: (id: OrcaTabId, customUrl?: string, customTitle?: string) => void;
  onApproveAction?: (actionId: string) => Promise<void> | void;
  onRejectAction?: (actionId: string) => Promise<void> | void;
  onHandoffToCoding?: (claimId: string, statement: string) => void;
  onSendAnswer?: (answer: string) => void;
}

function isInteractiveGate(activity: AgentActivity): boolean {
  const { kind, payload } = activity;
  const inputObj = typeof payload?.input === 'object' && payload?.input !== null ? payload.input : {};
  const params = { ...(payload || {}), ...inputObj };
  const toolName = String(params.name || params.tool || params.command || '').toLowerCase();
  if (kind === 'approval_request' || kind === 'waiting_approval' || Boolean(params.approval_id)) return true;
  if (kind === 'handoff_proposal' || kind === 'claim' || Boolean(params.claim_id)) return true;
  if (
    toolName === 'askuserquestion' ||
    toolName === 'ask_user_question' ||
    kind === 'question' ||
    Boolean(params.questions) ||
    Boolean(params.question && params.options)
  ) {
    return true;
  }
  return false;
}

function extractTouchedFiles(activities: AgentActivity[]): string[] {
  const seen = new Set<string>();
  for (const act of activities) {
    const p = act.payload || {};
    const inp = typeof p.input === 'object' && p.input !== null ? p.input : {};
    const candidate = p.path || p.file_path || inp.path || inp.file_path || inp.TargetFile;
    if (typeof candidate === 'string' && candidate.trim() && !candidate.includes('\n')) {
      seen.add(candidate.trim());
    }
    if (seen.size >= 4) break;
  }
  return Array.from(seen);
}

/**
 * Claude/Antigravity-style Intelligence UI for Chat:
 * - Always surfaces interactive Approval / Question / Handoff gates prominently.
 * - Collapses reasoning & tool-call steps into one scannable summary pill with clickable file chips.
 * - Expands into a clean vertical inspection timeline of full AgentActionCards on click.
 */
export const AgentIntelligenceTrace: React.FC<AgentIntelligenceTraceProps> = ({
  activities,
  runId,
  runStatus,
  mode,
  onOpenTab,
  onApproveAction,
  onRejectAction,
  onHandoffToCoding,
  onSendAnswer,
}) => {
  const isRunning = Boolean(
    runStatus && !['completed', 'failed', 'cancelled', 'interrupted'].includes(runStatus),
  );
  const [expanded, setExpanded] = useState(false);

  const { gates, traceSteps, touchedFiles, toolCount, hasReasoning } = useMemo(() => {
    const gateList: AgentActivity[] = [];
    const stepList: AgentActivity[] = [];
    let tools = 0;
    let reasoning = false;
    for (const act of activities) {
      if (isInteractiveGate(act)) {
        gateList.push(act);
      } else {
        stepList.push(act);
        if (act.kind === 'reasoning_summary' || act.kind === 'thinking') reasoning = true;
        else if (act.kind === 'tool_input' || act.kind === 'tool_output' || act.kind.includes('tool')) tools += 1;
      }
    }
    return {
      gates: gateList,
      traceSteps: stepList,
      touchedFiles: extractTouchedFiles(stepList),
      toolCount: tools,
      hasReasoning: reasoning,
    };
  }, [activities]);

  if (activities.length === 0) return null;

  const lastStep = traceSteps[traceSteps.length - 1];
  const lastToolName =
    lastStep?.payload?.name ||
    lastStep?.payload?.tool ||
    (lastStep?.kind === 'reasoning_summary' || lastStep?.kind === 'thinking' ? 'Thinking' : null);

  const summaryLabel = isRunning
    ? lastToolName
      ? `${lastToolName}…`
      : 'Working…'
    : hasReasoning && toolCount > 0
      ? `Thought & ran ${toolCount} ${toolCount === 1 ? 'tool' : 'tools'}`
      : toolCount > 0
        ? `Used ${toolCount} ${toolCount === 1 ? 'tool' : 'tools'}`
        : hasReasoning
          ? 'Thought process'
          : `${traceSteps.length} ${traceSteps.length === 1 ? 'step' : 'steps'}`;

  return (
    <div className="space-y-2">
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
              <span className="font-mono text-[10px] text-fg-subtle tabular-nums">
                ({traceSteps.length})
              </span>
              {expanded ? (
                <ChevronDown className="size-3.5 shrink-0 text-fg-subtle" />
              ) : (
                <ChevronRight className="size-3.5 shrink-0 text-fg-subtle" />
              )}
            </button>

            {touchedFiles.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {touchedFiles.map((filePath) => {
                  const base = filePath.split('/').pop() || filePath;
                  return (
                    <button
                      key={filePath}
                      type="button"
                      onClick={() =>
                        onOpenTab?.('files', `custos://file?path=${encodeURIComponent(filePath)}`, base)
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
            <div className="border-t border-border-subtle/60 px-3 py-2">
              <div className="space-y-1.5 border-l-2 border-border-subtle/70 pl-3">
                {traceSteps.map((activity, idx) => (
                  <AgentActionCard
                    key={`${runId || 'trace'}-step-${idx}`}
                    activity={activity}
                    mode={mode}
                    onOpenTab={onOpenTab}
                    onApproveAction={onApproveAction}
                    onRejectAction={onRejectAction}
                    onHandoffToCoding={onHandoffToCoding}
                    onSendAnswer={onSendAnswer}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {gates.length > 0 && (
        <div className="space-y-2">
          {gates.map((activity, idx) => (
            <AgentActionCard
              key={`${runId || 'gate'}-gate-${idx}`}
              activity={activity}
              mode={mode}
              onOpenTab={onOpenTab}
              onApproveAction={onApproveAction}
              onRejectAction={onRejectAction}
              onHandoffToCoding={onHandoffToCoding}
              onSendAnswer={onSendAnswer}
            />
          ))}
        </div>
      )}
    </div>
  );
};

/** Quiet shimmer indicator when the model is thinking before its first token arrives. */
export const AgentThinkingPulse: React.FC<{ runStatus?: string }> = ({ runStatus }) => (
  <div role="status" className="inline-flex items-center gap-2 rounded-full border border-border-subtle/70 bg-surface-1/70 px-3 py-1 text-[12px] text-fg-muted">
    <Cpu className="size-3.5 animate-pulse text-workbench-accent" />
    <span>
      {runStatus === 'thinking'
        ? 'Thinking…'
        : runStatus === 'suspended'
          ? 'Waiting for your approval…'
          : 'Working…'}
    </span>
  </div>
);
