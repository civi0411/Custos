import React from 'react';
import { Shield } from 'lucide-react';

export interface CircuitBreakerRule {
  rule: string;
  threshold: string;
  action: string;
}

export const EXECUTION_CIRCUIT_BREAKERS: CircuitBreakerRule[] = [
  { rule: 'Max Single Order Notional', threshold: '$50,000', action: 'Enforced by PreTradeDecisionGate' },
  { rule: 'Max Daily Executed Notional', threshold: '$250,000', action: 'Summed from persisted paper/live fills' },
  { rule: 'Task Max Drawdown Stop', threshold: '20.0%', action: 'Reject new entries when breached' },
];

export const ExecutionGuardsSection: React.FC<{
  breakers?: CircuitBreakerRule[];
  gatePassed?: boolean | null;
  gateReason?: string | null;
}> = ({
  breakers = EXECUTION_CIRCUIT_BREAKERS,
  gatePassed = null,
  gateReason = null,
}) => (
  <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[var(--color-fg-muted)] uppercase tracking-wider">
      <span className="inline-flex items-center gap-1.5">
        <Shield size={14} className="text-task-blocked" />
        <span>Active Circuit Breakers &amp; Guard Thresholds</span>
      </span>
      <span
        className={`rounded px-2 py-0.5 font-mono text-[10px] ${
          gatePassed === true
            ? 'bg-task-active/15 text-task-active'
            : gatePassed === false
              ? 'bg-task-failed/15 text-task-failed'
              : 'bg-surface-2 text-fg-subtle'
        }`}
      >
        {gatePassed === true ? 'GATE PASSED' : gatePassed === false ? 'GATE BLOCKED' : 'GATE UNVERIFIED'}
      </span>
    </div>
    {gateReason && <p className="text-[11px] text-fg-muted">{gateReason}</p>}
    <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 pt-1">
      {breakers.map((cb, idx) => (
        <div key={idx} className="p-3 rounded border border-[var(--color-border-subtle)] bg-[var(--color-surface-2)]">
          <div className="text-xs font-semibold text-[var(--color-fg)]">{cb.rule}</div>
          <div className="mt-1 text-[11px] text-task-blocked font-mono">Limit: {cb.threshold}</div>
          <div className="mt-0.5 text-[10px] text-[var(--color-fg-muted)]">{cb.action}</div>
        </div>
      ))}
    </div>
  </div>
);
