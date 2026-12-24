import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Clock,
  ExternalLink,
  RefreshCw,
  Square,
  X,
  PanelBottom,
  FolderGit2,
  GitBranch,
} from 'lucide-react';
import { useDownSidebar } from '@/components/shell/DownSidebar';
import { daemonClient } from '@/api/daemon_client';
import type { RunWaterfallView, RunStepSpan } from '@/types/workflow_telemetry';
import { RunWaterfallTimeline } from './RunWaterfallTimeline';
import { FindingsFeed } from './FindingsFeed';
import { ErrorGroupsTable } from './ErrorGroupsTable';
import { resolveWorkbenchStrategy } from './workbenchWatchdogStrategy';

export interface RunWaterfallInspectorProps {
  runId: string;
  title?: string;
  sessionId?: string;
  taskId?: string;
  workspaceId?: string;
  projectName?: string;
  workspaceName?: string;
  worktreeBranch?: string;
  onRevealSession?: (sessionId: string, taskId?: string) => void;
  onCancelRun?: (runId: string) => Promise<void>;
  onClose?: () => void;
  /** When embedded inside ActivityPane, hides the redundant top header (status/refresh/cancel already live in ActivityPane's PaneHeader). */
  embedded?: boolean;
}

export const RunWaterfallInspector: React.FC<RunWaterfallInspectorProps> = ({
  runId,
  title,
  sessionId,
  taskId,
  workspaceId,
  projectName,
  workspaceName,
  worktreeBranch,
  onRevealSession,
  onCancelRun,
  onClose,
  embedded = false,
}) => {
  const [loadedDetail, setDetail] = useState<RunWaterfallView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<'timeline' | 'findings' | 'errors'>('timeline');
  const [selectedSpan, setSelectedSpan] = useState<RunStepSpan | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const { selectRun, openLogs } = useDownSidebar();
  const detail = loadedDetail?.run.run_id === runId
    && (!workspaceId || loadedDetail.run.workspace_id === workspaceId)
    ? loadedDetail
    : null;
  const activeScope = useRef(JSON.stringify([runId, workspaceId]));
  const waterfallRequest = useRef(0);
  const waterfallAbort = useRef<AbortController | null>(null);
  activeScope.current = JSON.stringify([runId, workspaceId]);

  const fetchWaterfall = async (silent = false) => {
    const scope = JSON.stringify([runId, workspaceId]);
    if (!runId || activeScope.current !== scope) return;
    const requestId = ++waterfallRequest.current;
    waterfallAbort.current?.abort();
    const controller = new AbortController();
    waterfallAbort.current = controller;
    if (!silent) setLoading(true);
    setError('');
    try {
      const data = await daemonClient.getRunWaterfall(runId, workspaceId, controller.signal);
      if (requestId === waterfallRequest.current && activeScope.current === scope) setDetail(data);
    } catch (err: any) {
      if (!controller.signal.aborted && !silent && requestId === waterfallRequest.current && activeScope.current === scope) setError(err?.message || String(err));
    } finally {
      if (requestId === waterfallRequest.current && activeScope.current === scope) setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedSpan(null);
    void fetchWaterfall();
    return () => {
      waterfallRequest.current += 1;
      waterfallAbort.current?.abort();
      waterfallAbort.current = null;
    };
  }, [runId, workspaceId]);

  useEffect(() => {
    if (detail?.run.status !== 'running') return;
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if ((ev.type === 'run_updated' || ev.type === 'domain_data_updated' || ev.type === 'lagged') && !document.hidden) {
        void fetchWaterfall(true);
      }
    });
    const timer = window.setInterval(() => {
      if (!document.hidden) void fetchWaterfall(true);
    }, 30_000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, [runId, detail?.run.status]);

  useEffect(() => {
    selectRun({ runId, sessionId, taskId, workspaceId: workspaceId ?? detail?.run.workspace_id ?? undefined, status: detail?.run.status });
  }, [runId, sessionId, taskId, workspaceId, detail?.run.workspace_id, detail?.run.status, selectRun]);

  const handleCancel = async () => {
    if (!runId || cancelling) return;
    setCancelling(true);
    try {
      if (onCancelRun) {
        await onCancelRun(runId);
      } else {
        await daemonClient.cancelRun({ run_id: runId, reason: 'User requested cancellation from Inspector' });
      }
      await fetchWaterfall();
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setCancelling(false);
    }
  };

  const strategy = resolveWorkbenchStrategy(detail?.run.workbench_id);

  // Latency breakdown calculation
  const latency = useMemo(() => {
    if (!detail?.spans) return { llm: 0, tool: 0, harness: 0, other: 0, total: 1 };
    let llm = 0;
    let tool = 0;
    let harness = 0;
    let other = 0;
    for (const s of detail.spans) {
      const d = s.duration_ms ?? 0;
      if (s.kind === 'llm') llm += d;
      else if (s.kind === 'tool') tool += d;
      else if (s.kind === 'harness') harness += d;
      else other += d;
    }
    const total = Math.max(1, llm + tool + harness + other);
    return { llm, tool, harness, other, total };
  }, [detail?.spans]);

  const llmPct = Math.round((latency.llm / latency.total) * 100);
  const toolPct = Math.round((latency.tool / latency.total) * 100);
  const harnessPct = Math.round((latency.harness / latency.total) * 100);
  const otherPct = Math.max(0, 100 - llmPct - toolPct - harnessPct);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-canvas text-fg-editor">
      {/* Top Header (hidden when embedded in ActivityPane to avoid double chrome) */}
      {!embedded && (
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border-subtle bg-surface-1 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Activity size={18} className="shrink-0 text-task-done" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-fg-editor truncate" title={runId}>
                {title || detail?.run.agent || 'Agent run'}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[9px] uppercase font-semibold border ${
                  ['running', 'active', 'queued', 'pending'].includes((detail?.run.status ?? '').toLowerCase())
                    ? 'border-task-blocked/30 bg-task-blocked/15 text-task-blocked animate-pulse'
                    : ['success', 'succeeded', 'completed'].includes((detail?.run.status ?? '').toLowerCase())
                    ? 'border-task-active/30 bg-task-active/15 text-task-active'
                    : 'border-task-failed/30 bg-task-failed/15 text-task-failed'
                }`}
              >
                {detail?.run.status ?? 'unknown'}
              </span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase border ${strategy.badgeClass}`}
              >
                {strategy.name}
              </span>
            </div>
            {/* 3-Tier Lineage Chip */}
            <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px] text-fg-muted">
              {projectName && <span className="inline-flex items-center gap-1"><FolderGit2 className="size-3" aria-hidden="true" />{projectName}</span>}
              {workspaceName && <span>/ {workspaceName}</span>}
              {worktreeBranch && (
                <span className="rounded bg-surface-2 border border-border-subtle px-1 text-fg-editor">
                  <GitBranch className="mr-1 inline size-3" aria-hidden="true" />{worktreeBranch}
                </span>
              )}
              {detail?.run.agent && <span>· {detail.run.agent}</span>}
            </div>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openLogs({ runId, sessionId, taskId, workspaceId: workspaceId ?? detail?.run.workspace_id ?? undefined, status: detail?.run.status })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-3"
            aria-label="View run logs below"
            title="View this run's telemetry logs in the Down Sidebar"
          >
            <PanelBottom size={13} />
            <span>View logs</span>
          </button>
          {sessionId && onRevealSession && (
            <button
              type="button"
              onClick={() => onRevealSession(sessionId, taskId)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-2 px-2.5 py-1.5 text-xs font-medium text-fg-editor hover:bg-surface-3 hover:text-fg-editor transition"
            >
              <span>Open in Conversation</span>
              <ExternalLink size={13} />
            </button>
          )}

          {detail?.run.status === 'running' && (
            <button
              type="button"
              onClick={() => void handleCancel()}
              disabled={cancelling}
              className="inline-flex items-center gap-1.5 rounded-lg border border-task-failed/30 bg-task-failed/10 px-2.5 py-1.5 text-xs font-medium text-task-failed hover:bg-task-failed/20 transition disabled:opacity-50"
            >
              <Square size={13} className="fill-current" />
              <span>{cancelling ? 'Cancelling…' : 'Cancel Run'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void fetchWaterfall()}
            disabled={loading}
            aria-label="Refresh run"
            className="rounded p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="rounded p-1.5 text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </header>
      )}

      {/* Latency Breakdown Bar (only shown in standalone mode or when duration/spans exist) */}
      {(!embedded || (detail?.spans.length ?? 0) > 0) && (
      <div className="flex shrink-0 items-center justify-between border-b border-border-subtle bg-surface-1/70 px-4 py-1.5 text-[10px] font-mono">
        <div className="flex items-center gap-3">
          <Clock size={13} className="text-fg-subtle" />
          <span className="text-fg-muted">
            Duration:{' '}
            <strong className="text-fg-editor">
              {detail?.run.duration_ms
                ? `${(detail.run.duration_ms / 1000).toFixed(2)}s`
                : 'Active'}
            </strong>
          </span>
          <span className="text-fg-subtle">|</span>
          <span className="text-research">LLM: {llmPct}%</span>
          <span className="text-task-done">Tool: {toolPct}%</span>
          <span className="text-fg-muted">Setup: {harnessPct}%</span>
          {otherPct > 0 && <span className="text-fg-subtle">Other: {otherPct}%</span>}
        </div>

        {/* Progress track */}
        <div className="flex h-1.5 w-32 overflow-hidden rounded-full bg-surface-2">
          <div style={{ width: `${llmPct}%` }} className="bg-research" title={`LLM: ${llmPct}%`} />
          <div style={{ width: `${toolPct}%` }} className="bg-task-done" title={`Tool: ${toolPct}%`} />
          <div style={{ width: `${harnessPct}%` }} className="bg-task-unknown" title={`Setup: ${harnessPct}%`} />
          <div style={{ width: `${otherPct}%` }} className="bg-surface-2" title={`Other: ${otherPct}%`} />
        </div>
      </div>
      )}

      {/* Tab Selector */}
      <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle bg-canvas px-3 py-1.5 text-xs">
        <button
          type="button"
          aria-pressed={activeTab === 'timeline'}
          onClick={() => setActiveTab('timeline')}
          className={`rounded-md px-2.5 py-1 font-medium transition ${
            activeTab === 'timeline'
              ? 'bg-surface-3 text-fg-editor shadow-xs'
              : 'text-fg-muted hover:text-fg-editor'
          }`}
        >
          Timeline ({detail?.spans.length ?? 0})
        </button>
        <button
          type="button"
          aria-pressed={activeTab === 'findings'}
          onClick={() => setActiveTab('findings')}
          className={`rounded-md px-2.5 py-1 font-medium transition ${
            activeTab === 'findings'
              ? 'bg-surface-3 text-fg-editor shadow-xs'
              : 'text-fg-muted hover:text-fg-editor'
          }`}
        >
          Alerts ({detail?.findings.length ?? 0})
        </button>
        <button
          type="button"
          aria-pressed={activeTab === 'errors'}
          onClick={() => setActiveTab('errors')}
          className={`rounded-md px-2.5 py-1 font-medium transition ${
            activeTab === 'errors'
              ? 'bg-surface-3 text-fg-editor shadow-xs'
              : 'text-fg-muted hover:text-fg-editor'
          }`}
        >
          Errors ({detail?.errors.length ?? 0})
        </button>
        {embedded && (
          <button
            type="button"
            onClick={() => openLogs({ runId, sessionId, taskId, workspaceId: workspaceId ?? detail?.run.workspace_id ?? undefined, status: detail?.run.status })}
            className="ml-auto inline-flex items-center gap-1 rounded border border-border-subtle bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-fg-muted hover:bg-surface-3 hover:text-fg-editor"
            aria-label="View run logs below"
            title="View live run logs below"
          >
            <PanelBottom size={12} />
            <span>Logs</span>
          </button>
        )}
      </div>

      {/* Error state */}
      {error && (
        <div className="border-b border-task-failed/20 bg-task-failed/10 px-4 py-2 text-xs text-task-failed">
          {error}
        </div>
      )}

      {/* Main Content Area */}
      <div className="min-h-0 flex-1 p-3">
        {loading && !detail ? (
          <div className="flex h-full items-center justify-center text-xs text-fg-subtle">
            <RefreshCw size={16} className="mr-2 animate-spin" />
            Loading run timeline…
          </div>
        ) : !detail ? (
          <div className="flex h-full items-center justify-center text-xs text-fg-subtle">
            No timeline steps recorded for this run.
          </div>
        ) : (
          <div className="grid h-full min-h-0 grid-cols-1 gap-3 @3xl:grid-cols-3">
            {/* Left 2 Cols: Main Active View */}
            <div className={`h-full min-h-0 ${selectedSpan ? '@3xl:col-span-2' : '@3xl:col-span-3'}`}>
              {activeTab === 'timeline' && (
                <RunWaterfallTimeline
                  spans={detail.spans}
                  onSelectSpan={setSelectedSpan}
                  selectedSpanId={selectedSpan?.id}
                />
              )}
              {activeTab === 'findings' && (
                <div className="h-full overflow-y-auto pr-1">
                  <FindingsFeed findings={detail.findings} workbenchId={detail.run.workbench_id} />
                </div>
              )}
              {activeTab === 'errors' && (
                <div className="h-full overflow-y-auto pr-1">
                  <ErrorGroupsTable groups={detail.error_groups} />
                </div>
              )}
            </div>

            {/* Right Col: Selected Step Span Inspector (when open) */}
            {selectedSpan && (
              <div className="flex h-full min-h-0 flex-col rounded-lg border border-border-subtle bg-surface-1 p-3 text-xs space-y-3 overflow-y-auto">
                <div className="flex items-center justify-between border-b border-border-subtle pb-2">
                  <span className="font-semibold text-fg-editor truncate" title={selectedSpan.id}>{selectedSpan.name || 'Step Details'}</span>
                  <button
                    type="button"
                    onClick={() => setSelectedSpan(null)}
                    aria-label="Close step details"
                    className="rounded p-1 text-fg-muted hover:bg-surface-2 hover:text-fg-editor"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="space-y-1.5 font-mono text-[11px]">
                  <div className="flex justify-between text-fg-muted">
                    <span>Type:</span>
                    <span className="uppercase text-task-done">{selectedSpan.kind === 'harness' ? 'setup' : selectedSpan.kind}</span>
                  </div>
                  <div className="flex justify-between text-fg-muted">
                    <span>Status:</span>
                    <span
                      className={
                        selectedSpan.status === 'error' ? 'text-task-failed' : 'text-task-active'
                      }
                    >
                      {selectedSpan.status}
                    </span>
                  </div>
                  <div className="flex justify-between text-fg-muted">
                    <span>Duration:</span>
                    <span className="text-fg-editor">{selectedSpan.duration_ms ?? 0}ms</span>
                  </div>
                </div>

                {/* Metadata / Input / Output payload */}
                {selectedSpan.metadata && Object.keys(selectedSpan.metadata).length > 0 && (
                  <div className="space-y-1">
                    <span className="font-mono text-[10px] uppercase font-semibold text-fg-muted">
                      Step Payload
                    </span>
                    <pre className="max-h-60 overflow-y-auto rounded bg-canvas-inset p-2 font-mono text-[10px] leading-relaxed text-fg-editor border border-border-subtle">
                      {JSON.stringify(selectedSpan.metadata, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
