import React from 'react';
import { GitBranch, ArrowRight } from 'lucide-react';

export interface ExperimentNodeItem {
  id: string;
  experiment_id: string;
  recipe_id: string;
  backend: string;
  exec_state: string;
  resource_state: string;
  parent_checkpoint_id?: string | null;
  generation: number;
  source_digest?: string | null;
  env_receipt?: { lockfile_digest?: string; lockfile_kind?: string } | null;
}

interface CompareToParentChartProps {
  node: ExperimentNodeItem;
  parentNode: ExperimentNodeItem | null;
}

export const CompareToParentChart: React.FC<CompareToParentChartProps> = ({ node, parentNode }) => {
  return (
    <div className="rounded-lg border border-border-subtle bg-surface-1 p-3 text-xs space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-fg-editor">
          <GitBranch className="h-3.5 w-3.5 text-workbench-accent" />
          Compare to Parent
        </span>
        <span className="font-mono text-[10px] text-fg-muted">gen {node.generation}</span>
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded bg-surface-2 px-2.5 py-2 text-[11px]">
        <div className="min-w-0">
          <div className="text-[10px] text-fg-subtle">Parent</div>
          <div className="truncate font-mono text-fg-editor">
            {parentNode ? parentNode.id.slice(0, 14) : 'Baseline (root)'}
          </div>
          {parentNode && <div className="text-[10px] text-fg-muted">{parentNode.exec_state}</div>}
        </div>
        <ArrowRight className="h-3.5 w-3.5 text-fg-muted shrink-0" />
        <div className="min-w-0">
          <div className="text-[10px] text-fg-subtle">Selected Branch</div>
          <div className="truncate font-mono text-fg-editor">{node.id.slice(0, 14)}</div>
          <div className="text-[10px] text-fg-muted">{node.exec_state} · {node.backend}</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-[10px] font-mono text-fg-muted">
        <span>source:{node.source_digest ? node.source_digest.slice(0, 16) : 'unsealed'}</span>
        <span>
          env:{node.env_receipt?.lockfile_digest ? node.env_receipt.lockfile_digest.slice(0, 16) : 'missing'}
        </span>
      </div>
    </div>
  );
};
