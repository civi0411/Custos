import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Layers,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import type { SupervisionOverview } from '@/types/workflow_telemetry';

export interface DashboardKpiStripProps {
  overview: SupervisionOverview | null;
  counts: { attention: number; running: number; review: number; history: number };
  totalRuns: number;
  successRate: number | null;
  openFindingsCount: number;
  criticalFindingsCount: number;
  updatedAt: number | null;
}

export const DashboardKpiStrip: React.FC<DashboardKpiStripProps> = ({
  overview,
  counts,
  totalRuns,
  successRate,
  openFindingsCount,
  criticalFindingsCount,
  updatedAt,
}) => {
  return (
    <section
      aria-label="Execution metrics overview"
      className="grid shrink-0 grid-cols-2 gap-2 border-b border-border-subtle bg-surface-0 px-4 py-2.5 sm:grid-cols-3 md:grid-cols-6"
    >
      <div className="rounded-lg border border-border-subtle bg-surface-1/60 p-2">
        <div className="flex items-center justify-between text-[10px] text-fg-muted">
          <span>Active Runs</span>
          <Zap size={12} className={overview?.active_runs ? 'text-task-blocked animate-pulse' : 'text-fg-subtle'} />
        </div>
        <div className="mt-1 flex items-baseline gap-1.5">
          <span className="font-mono text-base font-semibold text-fg-editor">
            {counts.running}
          </span>
          {overview?.active_runs ? (
            <span className="h-1.5 w-1.5 rounded-full bg-task-blocked animate-ping" />
          ) : null}
        </div>
      </div>

      <div className="rounded-lg border border-border-subtle bg-surface-1/60 p-2">
        <div className="flex items-center justify-between text-[10px] text-fg-muted">
          <span>Needs Attention</span>
          <AlertTriangle
            size={12}
            className={counts.attention > 0 ? 'text-task-failed' : 'text-fg-subtle'}
          />
        </div>
        <div className="mt-1 font-mono text-base font-semibold text-fg-editor">
          <span className={counts.attention > 0 ? 'text-task-failed' : 'text-fg-editor'}>
            {counts.attention}
          </span>
        </div>
      </div>

      <div className="rounded-lg border border-border-subtle bg-surface-1/60 p-2">
        <div className="flex items-center justify-between text-[10px] text-fg-muted">
          <span title="Loaded completed, failed and cancelled runs; active and unknown runs excluded.">Success Rate</span>
          <CheckCircle2 size={12} className="text-task-active" />
        </div>
        <div className="mt-1 font-mono text-base font-semibold text-task-active">
          {successRate === null ? '—' : `${successRate}%`}
        </div>
      </div>

      <div className="rounded-lg border border-border-subtle bg-surface-1/60 p-2">
        <div className="flex items-center justify-between text-[10px] text-fg-muted">
          <span>Loaded Executions</span>
          <Layers size={12} className="text-fg-subtle" />
        </div>
        <div className="mt-1 font-mono text-base font-semibold text-fg-editor">{totalRuns}</div>
      </div>

      <div className="rounded-lg border border-border-subtle bg-surface-1/60 p-2">
        <div className="flex items-center justify-between text-[10px] text-fg-muted">
          <span>Fleet Findings</span>
          <ShieldAlert
            size={12}
            className={criticalFindingsCount > 0 ? 'text-task-failed' : 'text-fg-subtle'}
          />
        </div>
        <div className="mt-1 font-mono text-base font-semibold">
          <span className={criticalFindingsCount > 0 ? 'text-task-failed' : 'text-fg-editor'}>
            {openFindingsCount}
          </span>
          {criticalFindingsCount > 0 && (
            <span className="ml-1 text-[10px] text-task-failed">({criticalFindingsCount} crit)</span>
          )}
        </div>
      </div>

      <div className="rounded-lg border border-border-subtle bg-surface-1/60 p-2">
        <div className="flex items-center justify-between text-[10px] text-fg-muted">
          <span>Supervision Sync</span>
          <Clock size={12} className="text-fg-subtle" />
        </div>
        <div className="mt-1 font-mono text-[11px] text-fg-editor">
          {updatedAt ? new Date(updatedAt).toLocaleTimeString() : 'Connecting…'}
        </div>
      </div>
    </section>
  );
};

