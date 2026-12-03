import React from 'react';
import { AlertCircle, AlertTriangle, Info, CheckCircle2 } from 'lucide-react';
import type { SupervisionFinding } from '@/types/workflow_telemetry';
import { resolveWorkbenchStrategy } from './workbenchWatchdogStrategy';

interface FindingsFeedProps {
  findings: SupervisionFinding[];
  workbenchId?: string | null;
}

export const FindingsFeed: React.FC<FindingsFeedProps> = ({ findings, workbenchId }) => {
  const strategy = resolveWorkbenchStrategy(workbenchId);

  if (findings.length === 0) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-task-active/20 bg-task-active/5 p-3 text-xs text-task-active">
        <CheckCircle2 size={16} className="shrink-0 text-task-active" />
        <span>Watchdog: No anomalies detected across this run.</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {findings.map((f) => {
        const isCrit = f.severity === 'critical';
        const isWarn = f.severity === 'warning';
        const borderClass = isCrit
          ? 'border-task-failed/40 bg-task-failed/10 text-task-failed'
          : isWarn
          ? 'border-task-blocked/40 bg-task-blocked/10 text-task-blocked'
          : 'border-task-done/40 bg-task-done/10 text-task-done';
        const hint = strategy.remedyHints[f.kind];

        return (
          <div
            key={f.id}
            className={`rounded-lg border p-3 text-xs transition duration-150 ${borderClass}`}
          >
            <div className="flex items-start gap-2.5">
              {isCrit ? (
                <AlertCircle size={16} className="mt-0.5 shrink-0 text-task-failed" />
              ) : isWarn ? (
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-task-blocked" />
              ) : (
                <Info size={16} className="mt-0.5 shrink-0 text-task-done" />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold uppercase tracking-wider text-[10px]">
                    {f.kind.replace(/_/g, ' ')}
                  </span>
                  <span className="font-mono text-[9px] text-fg-muted">
                    {new Date(f.created_at_ms).toLocaleTimeString()}
                  </span>
                </div>
                <p className="leading-relaxed text-[11px] text-fg-editor">{f.message}</p>
                {hint && (
                  <p className="mt-1 text-[10px] text-fg-muted italic">
                    Remedy hint ({strategy.name}): {hint}
                  </p>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};

