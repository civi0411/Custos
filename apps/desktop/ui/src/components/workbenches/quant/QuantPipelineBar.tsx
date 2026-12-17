import React, { useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import type { OrcaTabId } from '../OrcaTabbedContainer';
import { runQuantRiskAudit } from '@/api/audit_client';

export type QuantPipelineStage = 'alpha' | 'tearsheet' | 'risk_audit' | 'execution';

const STAGES: Array<{ id: QuantPipelineStage; label: string; step: number }> = [
  { id: 'alpha', label: 'Model & Sweep', step: 1 },
  { id: 'tearsheet', label: 'Tearsheet', step: 2 },
  { id: 'risk_audit', label: 'Risk Audit', step: 3 },
  { id: 'execution', label: 'Execution', step: 4 },
];

export const QuantPipelineBar: React.FC<{
  activeStage: QuantPipelineStage;
  onOpenTab?: (id: OrcaTabId) => void;
}> = ({ activeStage, onOpenTab }) => {
  const [auditing, setAuditing] = useState(false);

  const handleQuickAudit = async () => {
    setAuditing(true);
    try {
      await runQuantRiskAudit({ profile: 'alpha' });
    } catch {
      // Fallback: still navigate to risk_audit tab
    } finally {
      setAuditing(false);
      onOpenTab?.('risk_audit');
    }
  };

  return (
  <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--color-border-subtle)] bg-[var(--color-surface-1)]/60 px-3 py-1.5 text-[11px]">
    <div className="flex items-center gap-1 overflow-x-auto">
      {STAGES.map((stage, idx) => {
        const isActive = stage.id === activeStage;
        return (
          <React.Fragment key={stage.id}>
            {idx > 0 && <ArrowRight className="h-3 w-3 shrink-0 text-[var(--color-fg-subtle)]" />}
            <button
              type="button"
              onClick={() => onOpenTab?.(stage.id)}
              disabled={!onOpenTab}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition cursor-pointer disabled:cursor-default ${
                isActive
                  ? 'bg-workbench-accent/15 text-fg-editor border border-workbench-accent/40'
                  : 'text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)] hover:text-fg-editor'
              }`}
            >
              <span className="font-mono text-[9.5px] opacity-70">{stage.step}</span>
              <span>{stage.label}</span>
            </button>
          </React.Fragment>
        );
      })}
    </div>
    <button
      type="button"
      disabled={auditing}
      onClick={() => void handleQuickAudit()}
      className="hidden sm:inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--color-border-subtle)] bg-[var(--color-surface-2)] px-2 py-0.5 text-[10px] font-mono text-[var(--color-fg-muted)] hover:text-fg-editor cursor-pointer disabled:opacity-50"
      title="Run Quant Risk Audit (v1.quant.risk_audit)"
    >
      <ShieldCheck className="h-3 w-3 text-task-active" />
      <span>{auditing ? 'Auditing…' : 'Profile: alpha · Audit'}</span>
    </button>
  </div>
  );
};
