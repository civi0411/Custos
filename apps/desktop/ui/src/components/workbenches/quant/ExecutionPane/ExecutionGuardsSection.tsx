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

export const ExecutionGuardsSection: React.FC<{ breakers?: CircuitBreakerRule[] }> = ({
  breakers = EXECUTION_CIRCUIT_BREAKERS,
}) => (
  <div className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-1)] p-4 space-y-2">
    <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-fg-muted)] uppercase tracking-wider">
      <Shield size={14} className="text-task-blocked" />
      <span>Active Circuit Breakers &amp; Guard Thresholds</span>
    </div>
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
