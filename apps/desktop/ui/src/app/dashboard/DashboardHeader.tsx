import React from 'react';
import { Activity, ArrowLeft, RefreshCw, Search } from 'lucide-react';
import { NativeSelect } from '@/components/common/NativeSelect';
import { DashboardKpiStrip } from './DashboardKpiStrip';
import type { Bucket } from './types';
import type { SupervisionOverview } from '@/types/workflow_telemetry';

export interface DashboardHeaderProps {
  currentProject: string;
  scope: 'project' | 'all';
  workbenchFilter: string;
  bucket: Bucket;
  search: string;
  loading: boolean;
  overview: SupervisionOverview | null;
  counts: { attention: number; running: number; review: number; history: number };
  totalRuns: number;
  successRate: number | null;
  openFindingsCount: number;
  criticalFindingsCount: number;
  updatedAt: number | null;
  onBack: () => void;
  onScopeChange: (nextScope: 'project' | 'all') => void;
  onWorkbenchFilterChange: (next: string) => void;
  onRefresh: () => void;
  onBucketChange: (next: Bucket) => void;
  onSearchChange: (next: string) => void;
}

export const DashboardHeader: React.FC<DashboardHeaderProps> = ({
  currentProject,
  scope,
  workbenchFilter,
  bucket,
  search,
  loading,
  overview,
  counts,
  totalRuns,
  successRate,
  openFindingsCount,
  criticalFindingsCount,
  updatedAt,
  onBack,
  onScopeChange,
  onWorkbenchFilterChange,
  onRefresh,
  onBucketChange,
  onSearchChange,
}) => (
  <>
    {/* 1. Header Toolbar */}
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-surface-1 px-4 py-2.5">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to workspace"
          className="rounded-lg border border-border-subtle bg-surface-2 p-1.5 text-fg-muted hover:bg-surface-3 hover:text-fg-editor transition"
        >
          <ArrowLeft size={16} />
        </button>
        <div className="flex items-center gap-2">
          <Activity size={18} className="text-task-done" />
          <h1 className="text-xs font-semibold tracking-wide text-fg-editor">Activity</h1>
        </div>
      </div>

      {/* Global Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <NativeSelect
          size="sm"
          aria-label="Supervision scope"
          value={scope}
          onChange={(e) => onScopeChange(e.target.value as 'project' | 'all')}
        >
          <option value="project">Project: {currentProject}</option>
          <option value="all">All Projects</option>
        </NativeSelect>

        <NativeSelect
          size="sm"
          aria-label="Filter workbench"
          value={workbenchFilter}
          onChange={(e) => onWorkbenchFilterChange(e.target.value)}
        >
          <option value="all">All Workbenches</option>
          <option value="coding">Coding</option>
          <option value="research">Research</option>
          <option value="copilot">Copilot / Assistant</option>
          <option value="quant">Quant</option>
        </NativeSelect>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-2 px-2.5 py-1 text-xs text-fg-editor hover:bg-surface-3 hover:text-fg-editor transition disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>
    </header>

    {/* 2. Top KPI Metric Strip */}
    <DashboardKpiStrip
      overview={scope === 'all' ? overview : null}
      counts={counts}
      totalRuns={totalRuns}
      successRate={successRate}
      openFindingsCount={openFindingsCount}
      criticalFindingsCount={criticalFindingsCount}
      updatedAt={updatedAt}
    />

    {/* 3. Filter Buckets & Search Strip */}
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-canvas-subtle px-4 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ['attention', 'Needs you', counts.attention],
            ['running', 'Running', counts.running],
            ['review', 'Results to review', counts.review],
            ['history', 'History', counts.history],
          ] as const
        ).map(([id, label, count]) => (
          <button
            key={id}
            type="button"
            aria-pressed={bucket === id}
            onClick={() => onBucketChange(id)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              bucket === id
                ? 'border-accent bg-accent-subtle text-fg-editor shadow-xs'
                : 'border-border-subtle bg-surface-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor'
            }`}
          >
            <span>{label}</span>
            {count > 0 && (
              <span className="ml-1.5 rounded-full bg-surface-2 px-1.5 py-0.5 font-mono text-[10px] text-fg-editor">
                {count}
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="relative min-w-[180px] flex-1 max-w-xs">
        <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-subtle" />
        <input
          aria-label="Search supervised work"
          placeholder="Filter runs, tasks, models…"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="w-full rounded-lg border border-border-subtle bg-surface-0 py-1.5 pl-8 pr-3 text-xs text-fg-editor placeholder-fg-subtle focus-visible:outline-2 focus-visible:outline-focus-ring focus:border-border-focus"
        />
      </div>
    </div>
  </>
);
