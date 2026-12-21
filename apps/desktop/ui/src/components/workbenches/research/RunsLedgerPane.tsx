import React, { useState, useEffect } from 'react';
import {
  Activity,
  FlaskConical,
  Search,
  Check,
  RotateCcw,
  ChevronDown,
  ChevronRight,
  Cpu,
  Package,
  FileCode2,
  FileOutput,
  Copy,
  Terminal,
  Database,
  BarChart3,
  ShieldCheck,
  GitBranch,
  BookmarkCheck,
} from 'lucide-react';
import { ResearchExperimentRun } from '@/types/research';
import { daemonClient } from '@/api/daemon_client';
import { JobActionButton } from '@/components/common';
import { ExperimentTreeCanvas } from './ExperimentTreeCanvas';
import { HumanAgentGuide, useAgentSurfaceSync } from '@/components/common/HumanAgentGuide';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { RunWaterfallInspector } from '../shared/run-inspector/RunWaterfallInspector';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';

interface RunsLedgerPaneProps {
  sessionId?: string;
  workspaceId?: string;
  toolbarNavigation?: React.ReactNode;
  toolbarExtra?: React.ReactNode;
  onSwitchToNotebook?: () => void;
  onAskAgent?: (draft: string) => void;
  onShowToast?: (msg: string) => void;
  onOpenTab?: (tabId: OrcaTabId) => void;
}

export const RunsLedgerPane: React.FC<RunsLedgerPaneProps> = ({
  sessionId,
  workspaceId,
  toolbarNavigation,
  toolbarExtra,
  onSwitchToNotebook,
  onAskAgent,
  onShowToast,
  onOpenTab,
}) => {
  const [runs, setRuns] = useState<ResearchExperimentRun[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ok' | 'failed'>('all');
  const [viewMode, setViewMode] = useState<'ledger' | 'tree'>('ledger');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [inspectingRunId, setInspectingRunId] = useState<string | null>(null);
  const [syncNonce, setSyncNonce] = useState(0);
  useAgentSurfaceSync(() => setSyncNonce((v) => v + 1));

  useEffect(() => {
    let active = true;
    setLoadError(null);
    daemonClient
      .listResearchRuns()
      .then((loaded) => {
        if (!active) return;
        const scoped = sessionId ? loaded.filter(run => run.sessionId === sessionId) : [];
        const effective = scoped.length > 0 ? scoped : loaded;
        setRuns(effective);
        setExpandedId((prev) => prev ?? effective[0]?.runId ?? null);
      })
      .catch((err) => { if (active) setLoadError(String(err)); });
    return () => { active = false; };
  }, [sessionId, syncNonce]);

  const filteredRuns = runs.filter((r) => {
    const matchesSearch =
      r.command.toLowerCase().includes(search.toLowerCase()) ||
      r.runId.toLowerCase().includes(search.toLowerCase());
    const matchesStatus =
      statusFilter === 'all' || (statusFilter === 'ok' ? r.status === 'ok' : r.status === 'failed');
    return matchesSearch && matchesStatus;
  });

  const handleCopyCommand = (run: ResearchExperimentRun) => {
    navigator.clipboard.writeText(run.command);
    setCopiedId(run.runId);
    setTimeout(() => setCopiedId(null), 1500);
  };


  if (loadError && runs.length === 0) {
    return (
      <div className="flex h-full items-center justify-center bg-[var(--color-canvas)] p-6 text-xs text-[var(--color-fg-muted)]">
        Experiment ledger unavailable: {loadError}
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full bg-canvas text-fg-editor overflow-hidden select-none font-sans relative">
      {/* Single 36px Pane Header */}
      <div className="pane-bar flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-canvas-subtle px-3 z-10 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {toolbarNavigation}
          <FlaskConical className="w-3.5 h-3.5 text-workbench-accent shrink-0" />
          <span className="text-[11px] text-fg-muted font-mono shrink-0">
            {runs.length} {runs.length === 1 ? 'run' : 'runs'}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {toolbarExtra}
          <JobActionButton
            jobId="research__dataset_audit"
            label="Audit Dataset"
            icon={Database}
            getInputs={() => {
              if (!runs[0]?.outputFiles?.[0]?.path) return null;
              return {
                dataset_path: runs[0].outputFiles[0].path,
                schema_spec: 'eval',
                benchmark_split: 'eval',
              };
            }}
            sessionId={sessionId}
            notReadyTooltip="No experiment runs or dataset artifacts available to audit"
            readyTooltip="Audit training/eval dataset distributions and lineage invariants"
            onShowToast={onShowToast}
            variant="toolbar"
            size="sm"
          />
        </div>
      </div>

      {/* View Switcher & Filter Bar (Tree stays reachable even when legacy runs ledger is empty) */}
      <div className="px-3 py-2 border-b border-border-subtle bg-canvas flex flex-wrap items-center gap-2 text-xs z-10">
        <div className="flex items-center rounded-lg border border-[var(--color-border-muted)] bg-[var(--color-surface-0)] p-0.5 text-[11px] shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('ledger')}
            className={`px-2 py-0.5 rounded-md transition cursor-pointer ${viewMode === 'ledger' ? 'bg-surface-2 text-fg-editor font-medium' : 'text-fg-muted'}`}
          >
            Ledger
          </button>
          <button
            type="button"
            onClick={() => setViewMode('tree')}
            className={`px-2 py-0.5 rounded-md transition cursor-pointer ${viewMode === 'tree' ? 'bg-surface-2 text-fg-editor font-medium' : 'text-fg-muted'}`}
          >
            Tree
          </button>
        </div>
        {runs.length > 0 && (
        <>
        {/* Search */}
        <div className="relative min-w-[240px] flex-1">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--color-fg-subtle)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search commands, run IDs..."
            className="w-full bg-[var(--color-surface-0)] border border-[var(--color-border-default)] rounded-lg py-1.5 pl-8 pr-3 text-xs text-[var(--color-editor-fg)] placeholder-[var(--color-fg-subtle)] outline-none focus:border-[var(--workbench-accent)] transition shadow-xs"
          />
        </div>

        {/* Facet Chips */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setStatusFilter(statusFilter === 'ok' ? 'all' : 'ok')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition ${
              statusFilter === 'ok'
                ? 'bg-surface-2 border-border-subtle text-fg-editor'
                : 'bg-[var(--color-surface-0)] border-[var(--color-border-muted)] text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)]'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusFilter === 'ok' ? 'bg-task-active' : 'bg-[var(--color-fg-subtle)]'}`} />
            <span>Success</span>
          </button>

          <button
            onClick={() => setStatusFilter(statusFilter === 'failed' ? 'all' : 'failed')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition ${
              statusFilter === 'failed'
                ? 'bg-surface-2 border-border-subtle text-fg-editor'
                : 'bg-[var(--color-surface-0)] border-[var(--color-border-muted)] text-[var(--color-fg-muted)] hover:bg-[var(--color-surface-2)]'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusFilter === 'failed' ? 'bg-task-failed' : 'bg-[var(--color-fg-subtle)]'}`} />
            <span>Failed</span>
          </button>
        </div>
        </>
        )}
      </div>

      {/* Runs List Scroll Area */}
      {viewMode === 'tree' ? (
        <div className="flex-1 overflow-y-auto">
          <ExperimentTreeCanvas onShowToast={onShowToast} />
        </div>
      ) : (
      <div className="flex-1 overflow-y-auto p-4 space-y-3 select-text max-w-5xl mx-auto w-full">
        {runs.length === 0 ? (
          <HumanAgentGuide
            stage="Research · Experiment Ledger"
            title="No Experiment Runs Recorded Yet"
            summary="Tracks every Python/shell experiment execution with environment lockfile hashes, wall time, and Merkle output digests."
            humanRole="Execute Python cells in Notebook (or run reproducibility jobs), then expand any run here to inspect outputs or trigger 'Analyze Results'."
            agentRole="Every experiment executed by the Research Agent or Notebook kernel is logged here automatically with full environment provenance."
            askAgentLabel="Ask Agent to Run Experiment"
            askAgentPrompt="Design and run a reproducible baseline experiment in the workspace, logging metrics and output artifacts."
            onAskAgent={onAskAgent}
            primaryAction={
              onSwitchToNotebook ? (
                <button type="button" onClick={onSwitchToNotebook} className="canvas-open-button">
                  <FlaskConical size={13} />
                  <span>Open Notebook</span>
                </button>
              ) : undefined
            }
          />
        ) : filteredRuns.map((run) => {
          const isExpanded = expandedId === run.runId;
          const isOk = run.status === 'ok';
          const openRunMenu = (x: number, y: number, focusTarget: HTMLElement | null) => {
            contextMenuService.open(x, y, [
              { id: 'toggle-run-details', label: isExpanded ? 'Collapse Run' : 'Inspect Run', execute: () => setExpandedId(isExpanded ? null : run.runId) },
              { id: 'copy-run-id', label: 'Copy Run ID', separatorBefore: true, execute: async () => {
                if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                await navigator.clipboard.writeText(run.runId);
              } },
            ], run, focusTarget);
          };

          return (
            <div
              key={run.runId}
              onContextMenu={event => {
                event.preventDefault(); event.stopPropagation();
                openRunMenu(event.clientX, event.clientY, event.currentTarget.querySelector<HTMLElement>('[data-run-header]'));
              }}
              className={`rounded-xl border transition overflow-hidden ${
                isExpanded
                  ? 'bg-[var(--color-surface-1)] border-[var(--color-border-default)] shadow-xs'
                  : 'bg-[var(--color-surface-0)] border-[var(--color-border-muted)] hover:border-[var(--color-border-default)] hover:bg-[var(--color-surface-1)]/60'
              }`}
            >
              {/* Row Header Button */}
              <div
                data-run-header
                role="button"
                tabIndex={0}
                aria-expanded={isExpanded}
                onClick={() => setExpandedId(isExpanded ? null : run.runId)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setExpandedId(isExpanded ? null : run.runId);
                  } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
                    event.preventDefault();
                    const rect = event.currentTarget.getBoundingClientRect();
                    openRunMenu(rect.left, rect.bottom, event.currentTarget);
                  }
                }}
                className="p-3.5 flex items-center justify-between gap-4 cursor-pointer transition select-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-border-focus)]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-1 rounded text-[var(--color-fg-muted)]">
                    {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </div>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isOk ? 'bg-task-active' : 'bg-task-failed'
                    }`}
                  />
                  <span className="font-mono text-xs text-[var(--color-editor-fg)] font-medium truncate">
                    {run.command}
                  </span>
                </div>

                <div className="flex items-center gap-3 shrink-0 text-[11px] text-[var(--color-fg-muted)] font-mono">
                  {run.surface && (
                    <span className="px-2 py-0.5 rounded bg-[var(--color-surface-2)] border border-[var(--color-border-muted)] uppercase text-[10px] text-[var(--color-fg-subtle)]">
                      {run.surface}
                    </span>
                  )}
                  <span className="bg-[var(--color-surface-2)] px-2 py-0.5 rounded border border-[var(--color-border-muted)]">
                    {(run.wallMs / 1000).toFixed(1)}s
                  </span>
                  <span className="text-[var(--color-fg-subtle)]">
                    {new Date(run.ts < 1e12 ? run.ts * 1000 : run.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </div>

              {/* Expanded Details Pane */}
              {isExpanded && (
                <div className="border-t border-[var(--color-border-muted)] p-5 bg-[var(--color-surface-1)] space-y-5">
                  {/* Action Bar */}
                  <div className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <JobActionButton
                        jobId="research__reproduce"
                        label="Reproduce"
                        icon={RotateCcw}
                        getInputs={() =>
                          run.sourceDigest && run.envReceipt
                            ? {
                                run_id: run.runId,
                                command: run.command,
                                source_digest: run.sourceDigest,
                                lockfile_digest: run.envReceipt.lockfile_digest,
                              }
                            : null
                        }
                        notReadyTooltip="This run has no recorded source digest and lockfile receipt. Capture a pinned commit and env receipt before reproducing."
                        sessionId={sessionId}
                        sourceTabId="runs"
                        onNavigate={onOpenTab}
                        readyTooltip={`Execute autonomous reproduction for run ${run.runId}`}
                        onShowToast={onShowToast}
                        variant="toolbar"
                        size="sm"
                      />
                      <JobActionButton
                        jobId="research__result_analysis"
                        label="Analyze Results"
                        icon={BarChart3}
                        getInputs={() => ({
                          run_logs: `Run ID: ${run.runId}\nCommand: ${run.command}\nStatus: ${run.status}\nWallMs: ${run.wallMs}\nMerkle: ${run.outputMerkleRoot}`,
                          baseline_run_id: run.runId,
                        })}
                        sessionId={sessionId}
                        sourceTabId="runs"
                        navigateOnSuccess="artifacts"
                        onNavigate={onOpenTab}
                        readyTooltip={`Perform deep analysis of telemetry and outputs for ${run.runId}`}
                        onShowToast={onShowToast}
                        variant="toolbar"
                        size="sm"
                      />

                      <button
                        onClick={() => handleCopyCommand(run)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--color-border-subtle)] bg-[var(--color-surface-2)] text-[var(--color-fg-muted)] hover:text-[var(--color-editor-fg)] transition text-xs font-medium"
                      >
                        {copiedId === run.runId ? (
                          <Check size={12} className="text-fg-editor" />
                        ) : (
                          <Copy size={12} />
                        )}
                        <span>Copy Command</span>
                      </button>
                    </div>

                    <div className="font-mono text-[10px] text-[var(--color-fg-subtle)] bg-[var(--color-surface-2)] px-2.5 py-1 rounded border border-[var(--color-border-muted)]">
                      Merkle Hash: <span className="text-[var(--color-editor-fg)] ml-1 font-semibold">{run.outputMerkleRoot}</span>
                    </div>
                  </div>

                  {/* Hardware & Env Chips */}
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                    <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--color-surface-2)] text-[var(--color-editor-fg)] border border-[var(--color-border-muted)]">
                      <Cpu size={12} className="text-[var(--color-fg-muted)]" />
                      <span className="font-medium">{run.envSnapshot.hardware}</span>
                    </span>

                    <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--color-surface-2)] text-[var(--color-editor-fg)] border border-[var(--color-border-muted)]">
                      <Package size={12} className="text-[var(--color-fg-muted)]" />
                      <span className="font-medium">Python {run.envSnapshot.pythonVersion}</span>
                      <span className="text-[var(--color-fg-subtle)]">({run.envSnapshot.packageCount} pkgs)</span>
                    </span>

                    <span className="px-2.5 py-1 rounded-lg bg-[var(--color-surface-2)] text-[var(--color-fg-muted)] border border-[var(--color-border-muted)] font-medium">
                      Lockfile: {run.envSnapshot.lockfileHash.slice(0, 16)}...
                    </span>
                  </div>

                  {/* Checkpoint Relay & Durability Milestones */}
                  {run.checkpointRelay && (
                    <div className="p-3.5 rounded-xl bg-[var(--color-surface-0)] border border-[var(--color-border-muted)] space-y-2.5">
                      <div className="flex items-center justify-between text-[10px] text-[var(--color-fg-subtle)] font-semibold uppercase tracking-wider">
                        <div className="flex items-center gap-1.5">
                          <ShieldCheck size={12} className="text-task-active" />
                          <span>Durable Checkpoint Relay</span>
                        </div>
                        {run.checkpointRelay.resumabilityLevel && (
                          <span className="px-2 py-0.5 rounded bg-[var(--color-surface-2)] text-[var(--color-editor-fg)] border border-[var(--color-border-muted)] font-mono text-[10px] normal-case">
                            {run.checkpointRelay.resumabilityLevel === 'validated_resume'
                              ? 'Validated Parity'
                              : run.checkpointRelay.resumabilityLevel === 'training_state_resume'
                              ? 'Training-State Resume'
                              : run.checkpointRelay.resumabilityLevel === 'warm_start'
                              ? 'Warm Start'
                              : 'Export Only'}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2 font-mono text-xs">
                        <div className="p-2 rounded-lg bg-[var(--color-surface-1)] border border-[var(--color-border-muted)] flex flex-col">
                          <span className="text-[10px] text-[var(--color-fg-muted)]">Observed Step</span>
                          <span className="font-semibold text-[var(--color-editor-fg)]">
                            {run.checkpointRelay.latestObservedStep ?? '—'}
                          </span>
                        </div>

                        <div className="p-2 rounded-lg bg-[var(--color-surface-1)] border border-[var(--color-border-muted)] flex flex-col">
                          <span className="text-[10px] text-[var(--color-fg-muted)]">Local Staged</span>
                          <span className="font-semibold text-task-done">
                            {run.checkpointRelay.latestLocalCheckpointStep ?? '—'}
                          </span>
                        </div>

                        <div className="p-2 rounded-lg border border-task-active/30 bg-task-active/5 flex flex-col">
                          <span className="text-[10px] text-task-active font-medium flex items-center gap-1">
                            <BookmarkCheck size={10} /> Protected Step
                          </span>
                          <span className="font-semibold text-task-active">
                            {run.checkpointRelay.latestProtectedCheckpointStep ?? '—'}
                          </span>
                        </div>
                      </div>

                      {(run.checkpointRelay.resumedFromCheckpointId || run.checkpointRelay.outputNamespace) && (
                        <div className="flex items-center gap-3 text-[11px] font-mono text-[var(--color-fg-subtle)] pt-1 border-t border-[var(--color-border-muted)]">
                          {run.checkpointRelay.resumedFromCheckpointId && (
                            <span className="flex items-center gap-1 text-[var(--color-fg-muted)]">
                              <GitBranch size={11} /> Resumed from: <span className="text-[var(--color-editor-fg)] font-medium">{run.checkpointRelay.resumedFromCheckpointId}</span>
                            </span>
                          )}
                          {run.checkpointRelay.outputNamespace && (
                            <span className="text-[var(--color-fg-subtle)]">
                              Namespace: <span className="text-[var(--color-editor-fg)]">{run.checkpointRelay.outputNamespace}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Input Code & Outputs */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                    {run.codeFiles && (
                      <div className="p-3.5 rounded-xl bg-[var(--color-surface-0)] border border-[var(--color-border-muted)] space-y-2.5">
                        <div className="text-[10px] text-[var(--color-fg-subtle)] font-semibold uppercase tracking-wider flex items-center gap-1.5">
                          <FileCode2 size={12} /> 
                          Code Inputs
                        </div>
                        <div className="space-y-1.5">
                          {run.codeFiles.map((f) => (
                            <div key={f.path} className="font-mono text-xs flex justify-between items-center bg-[var(--color-surface-1)] p-2 rounded-lg border border-[var(--color-border-muted)]">
                              <span className="truncate text-[var(--color-editor-fg)]">{f.path}</span>
                              <span className="text-[var(--color-fg-subtle)] text-[10px] ml-2 shrink-0">{f.hash}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {run.outputFiles && (
                      <div className="p-3.5 rounded-xl bg-[var(--color-surface-0)] border border-[var(--color-border-muted)] space-y-2.5">
                        <div className="text-[10px] text-[var(--color-fg-subtle)] font-semibold uppercase tracking-wider flex items-center gap-1.5">
                          <FileOutput size={12} /> 
                          Captured Outputs
                        </div>
                        <div className="space-y-1.5">
                          {run.outputFiles.map((f) => (
                            <div key={f.path} className="font-mono text-xs flex justify-between items-center bg-[var(--color-surface-1)] p-2 rounded-lg border border-[var(--color-border-muted)]">
                              <span className="truncate text-[var(--color-editor-fg)]">{f.path}</span>
                              <span className="text-fg-editor font-medium bg-surface-2/60 border border-border-subtle px-1.5 py-0.5 rounded text-[10px] ml-2 shrink-0">
                                {(f.size / 1024).toFixed(1)} KB
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Execution Waterfall Inspection Button */}
                  <div className="flex items-center justify-between pt-1">
                    <button
                      type="button"
                      onClick={() => setInspectingRunId(inspectingRunId === run.runId ? null : run.runId)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-2 px-3 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-3 hover:text-fg-editor transition"
                    >
                      <Activity size={13} className="text-task-done" />
                      <span>{inspectingRunId === run.runId ? 'Hide Waterfall & Watchdogs' : 'Inspect Execution Waterfall & Watchdogs'}</span>
                    </button>
                  </div>

                  {/* Embedded Execution Waterfall */}
                  {inspectingRunId === run.runId && (
                    <div className="h-96 rounded-xl border border-border-subtle overflow-hidden">
                      <RunWaterfallInspector runId={run.runId} sessionId={sessionId} workspaceId={workspaceId} embedded />
                    </div>
                  )}

                  {/* Stdout / Stderr Log */}
                  {run.logText && (
                    <div className="rounded-xl bg-[var(--color-canvas-inset)] border border-[var(--color-border-muted)] overflow-hidden">
                      <div className="bg-[var(--color-surface-2)] px-3.5 py-1.5 border-b border-[var(--color-border-muted)] text-[10px] text-[var(--color-fg-muted)] font-semibold uppercase tracking-wider flex items-center gap-1.5">
                        <Terminal size={12} /> 
                        Execution Trace
                      </div>
                      <div className="p-3.5 font-mono text-xs leading-relaxed text-[var(--color-editor-fg)] overflow-x-auto">
                        <pre className="whitespace-pre-wrap">
                          {run.logText.split('\n').map((line, i) => {
                            let colorClass = 'text-[var(--color-fg-muted)]';
                            if (line.includes('[FATAL]') || line.includes('Violation')) colorClass = 'text-task-failed font-semibold';
                            else if (line.includes('[Result]') || line.includes('verified')) colorClass = 'text-fg-editor font-medium';
                            else if (line.includes('[SADE]')) colorClass = 'text-[var(--workbench-accent)]';
                            
                            return (
                              <div key={i} className={colorClass}>{line}</div>
                            );
                          })}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {filteredRuns.length === 0 && (
          <div className="flex flex-col items-center justify-center p-8 text-center text-xs text-[var(--color-fg-muted)]">
            <FlaskConical className="h-6 w-6 text-[var(--color-fg-subtle)] mb-1.5" />
            <span>No experiment runs recorded</span>
          </div>
        )}
      </div>
      )}
    </div>
  );
};
