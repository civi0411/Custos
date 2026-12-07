import React from 'react';
import { ArrowRight, Bot, Coins, Layers, Play, Sparkles, X } from 'lucide-react';

export interface PlanPreviewData {
  goal: string;
  chosen_topology?: string;
  chosen_harness_id?: string;
  estimated_tokens?: number;
  estimated_cost_usd?: number;
  reasoning?: string;
  obligations?: string[];
  compiled_nodes_preview?: string[];
  persona_id?: string;
}

interface PlanPreviewCardProps {
  plan: PlanPreviewData;
  onExecute: (goal: string, personaId?: string) => void;
  onOpenWorkbench?: (lens: 'engineering' | 'research' | 'quant') => void;
  onDismiss: () => void;
}

const TOPOLOGY_LABELS: Record<string, string> = {
  T1SingleWorker: 'Direct Run',
  T2PlannerWorkers: 'Planned Steps',
  T3LeadReviewers: 'Reviewed Workflow',
  T4SwarmConsensus: 'Team Review',
};

export const PlanPreviewCard: React.FC<PlanPreviewCardProps> = ({
  plan,
  onExecute,
  onOpenWorkbench,
  onDismiss,
}) => {
  const topologyLabel = plan.chosen_topology ? TOPOLOGY_LABELS[plan.chosen_topology] || plan.chosen_topology : '';
  return (
    <div className="my-3 rounded-xl border border-workbench-accent/40 bg-surface-1 p-3.5 text-xs shadow-md space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="size-4 text-workbench-accent shrink-0" />
          <div className="min-w-0">
            <div className="font-semibold text-fg-editor text-[12px] truncate">
              Plan Preview{plan.persona_id ? ` · @${plan.persona_id}` : ''}
            </div>
            <div className="text-[11px] text-fg-muted truncate">{plan.goal}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss plan preview"
          className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
        >
          <X className="size-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono text-fg-muted">
        {topologyLabel && (
          <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-2 py-0.5 text-fg-editor">
            <Layers className="size-3" /> {topologyLabel}
          </span>
        )}
        {plan.chosen_harness_id && (
          <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-2 py-0.5">
            <Bot className="size-3" /> {plan.chosen_harness_id}
          </span>
        )}
        {typeof plan.estimated_tokens === 'number' && (
          <span className="inline-flex items-center gap-1 rounded bg-surface-2 px-2 py-0.5">
            ~{plan.estimated_tokens.toLocaleString()} tok
            {typeof plan.estimated_cost_usd === 'number' ? ` · $${plan.estimated_cost_usd.toFixed(4)}` : ''}
          </span>
        )}
      </div>

      {plan.reasoning && <p className="text-[11px] text-fg-muted leading-relaxed">{plan.reasoning}</p>}

      {Array.isArray(plan.compiled_nodes_preview) && plan.compiled_nodes_preview.length > 0 && (
        <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-fg-editor bg-canvas/70 rounded-lg border border-border-subtle px-2.5 py-2">
          {plan.compiled_nodes_preview.map((step, idx) => (
            <li key={idx} className="truncate">{step}</li>
          ))}
        </ol>
      )}

      {Array.isArray(plan.obligations) && plan.obligations.length > 0 && (
        <div className="flex items-center gap-1.5 text-[10.5px] text-task-blocked">
          <Coins className="size-3 shrink-0" />
          <span>Checks: {plan.obligations.join(' · ')}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <button
          type="button"
          onClick={() => onExecute(plan.goal, plan.persona_id)}
          className="inline-flex items-center gap-1.5 rounded-md bg-task-done px-3 py-1 text-[11px] font-medium text-on-accent hover:opacity-90 cursor-pointer"
        >
          <Play className="size-3" /> Execute Plan
        </button>
        {onOpenWorkbench && (
          <button
            type="button"
            onClick={() => onOpenWorkbench('engineering')}
            className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-2 px-2.5 py-1 text-[11px] text-fg-editor hover:bg-surface-3 cursor-pointer"
          >
            Open Coding <ArrowRight className="size-3" />
          </button>
        )}
      </div>
    </div>
  );
};
