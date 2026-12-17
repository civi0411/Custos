import React from 'react';
import { Cpu } from 'lucide-react';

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
