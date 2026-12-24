import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ExternalLink, PanelBottomClose, RefreshCw, X } from 'lucide-react';
import { TRANSITION_COLLAPSE } from '@/lib/motion';
import { daemonClient } from '@/api/daemon_client';
import type { RunWaterfallView, SupervisionLogCursor, SupervisionLogEntry } from '@/types/workflow_telemetry';
import { StructuredLogStream } from '@/components/workbenches/shared/run-inspector/StructuredLogStream';
import {
  DOWN_SIDEBAR_DEFAULT,
  DOWN_SIDEBAR_MAX,
  DOWN_SIDEBAR_MIN,
  useResizableHeight,
} from '@/hooks/useSpatialLayout';

export interface RunLogsTarget {
  runId: string;
  workspaceId?: string;
  title?: string;
  sessionId?: string;
  taskId?: string;
  status?: RunWaterfallView['run']['status'];
}

interface DownSidebarContextValue {
  isOpen: boolean;
  target: RunLogsTarget | null;
  selectRun: (target: RunLogsTarget) => void;
  openLogs: (target: RunLogsTarget) => void;
  toggle: () => void;
  close: () => void;
  updateStatus: (runId: string, status: RunWaterfallView['run']['status']) => void;
}

const DownSidebarContext = createContext<DownSidebarContextValue | null>(null);

const mergeLogEntries = (...groups: SupervisionLogEntry[][]): SupervisionLogEntry[] => {
  const unique = new Map<string, SupervisionLogEntry>();
  for (const entry of groups.flat()) unique.set(entry.id, entry);
  return [...unique.values()].sort((left, right) => {
    if (left.timestamp_ms !== right.timestamp_ms) return right.timestamp_ms - left.timestamp_ms;
    return left.id === right.id ? 0 : left.id < right.id ? 1 : -1;
  });
};

export const DownSidebarProvider: React.FC<PropsWithChildren> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [target, setTarget] = useState<RunLogsTarget | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const deepLinkWasActive = useRef(false);
  // Explicit log selections stay pinned while inspectors change their selection.
  const selectRun = useCallback((next: RunLogsTarget) => {
    if (!deepLinkWasActive.current) setTarget(next);
  }, []);
  const openLogs = useCallback((next: RunLogsTarget) => {
    deepLinkWasActive.current = true;
    setTarget(next);
    setIsOpen(true);
    const params = new URLSearchParams(location.search);
    params.set('runLogs', '1');
    params.set('logRunId', next.runId);
    if (next.workspaceId) params.set('logWorkspaceId', next.workspaceId);
    else params.delete('logWorkspaceId');
    if (next.sessionId) params.set('logSessionId', next.sessionId);
    else params.delete('logSessionId');
    if (next.taskId) params.set('logTaskId', next.taskId);
    else params.delete('logTaskId');
    navigate({ pathname: location.pathname, search: `?${params.toString()}`, hash: location.hash }, { replace: true });
  }, [location.hash, location.pathname, location.search, navigate]);
  const close = useCallback(() => {
    setIsOpen(false);
    deepLinkWasActive.current = false;
    const params = new URLSearchParams(location.search);
    if (!params.has('runLogs')) return;
    for (const key of ['runLogs', 'logRunId', 'logWorkspaceId', 'logSessionId', 'logTaskId']) {
      params.delete(key);
    }
    const search = params.toString();
    navigate({ pathname: location.pathname, search: search ? `?${search}` : '', hash: location.hash }, { replace: true });
  }, [location.hash, location.pathname, location.search, navigate]);
  const toggle = useCallback(() => {
    if (isOpen) close();
    else if (target) openLogs(target);
    else setIsOpen(true);
  }, [close, isOpen, openLogs, target]);
  const updateStatus = useCallback((runId: string, status: RunWaterfallView['run']['status']) => {
    setTarget((current) => current?.runId === runId ? { ...current, status } : current);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('runLogs') !== '1') {
      if (deepLinkWasActive.current) {
        deepLinkWasActive.current = false;
        setIsOpen(false);
      }
      return;
    }
    const legacy = !params.has('logRunId');
    const runId = params.get(legacy ? 'runId' : 'logRunId')?.trim();
    if (!runId) {
      deepLinkWasActive.current = false;
      setIsOpen(false);
      return;
    }
    const workspaceId = params.get(legacy ? 'workspaceId' : 'logWorkspaceId') || undefined;
    deepLinkWasActive.current = true;
    setTarget((current) => ({
      ...(current?.runId === runId && current.workspaceId === workspaceId ? current : {}),
      runId,
      workspaceId,
      sessionId: params.get(legacy ? 'sessionId' : 'logSessionId') || undefined,
      taskId: params.get(legacy ? 'taskId' : 'logTaskId') || undefined,
    }));
    setIsOpen(true);
  }, [location.search]);

  const value = useMemo(
    () => ({ isOpen, target, selectRun, openLogs, toggle, close, updateStatus }),
    [isOpen, target, selectRun, openLogs, toggle, close, updateStatus],
  );
  return <DownSidebarContext.Provider value={value}>{children}</DownSidebarContext.Provider>;
};

export const useDownSidebar = (): DownSidebarContextValue => {
  const context = useContext(DownSidebarContext);
  if (!context) throw new Error('useDownSidebar must be used within DownSidebarProvider');
  return context;
};

export const DownSidebar: React.FC = () => {
  const navigate = useNavigate();
  const { target, isOpen, close, updateStatus } = useDownSidebar();
  const { height, startResize, resetHeight, resizeBy } = useResizableHeight(
    'custos.down-sidebar-height',
    DOWN_SIDEBAR_DEFAULT,
    DOWN_SIDEBAR_MIN,
    DOWN_SIDEBAR_MAX,
  );
  const sectionRef = useRef<HTMLElement>(null);
  const [paused, setPaused] = useState(false);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [rawLogs, setRawLogs] = useState<SupervisionLogEntry[]>([]);
  const [hasMoreLogs, setHasMoreLogs] = useState(false);
  const [loadingOlderLogs, setLoadingOlderLogs] = useState(false);
  const [logsScope, setLogsScope] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [hasLogGap, setHasLogGap] = useState(false);
  const [contextReceipt, setContextReceipt] = useState<{ delivery_state?: string; compiler_version?: string; token_estimate?: number; included_source_refs?: string[] } | null>(null);
  const [olderError, setOlderError] = useState('');
  const activeScope = useRef('');
  const scope = JSON.stringify([isOpen, target?.workspaceId, target?.runId]);
  const requestSequence = useRef(0);
  const activeRequest = useRef<AbortController | null>(null);
  const refreshPending = useRef(false);
  const latestLogId = useRef<string | undefined>(undefined);
  const targetStatus = useRef(target?.status);
  targetStatus.current = target?.status;
  const olderRequestSequence = useRef(0);
  const olderRequest = useRef<AbortController | null>(null);
  const hasLoadedOlderPage = useRef(false);
  activeScope.current = scope;

  const refresh = useCallback(async () => {
    if (!isOpen || !target?.runId || activeScope.current !== scope) return;
    if (activeRequest.current) {
      refreshPending.current = true;
      return;
    }
    const requestId = ++requestSequence.current;
    const controller = new AbortController();
    activeRequest.current = controller;
    setLoading(true);
    setError('');
    try {
      const [result, waterfall] = await Promise.all([
        daemonClient.listSupervisionLogs({ run_id: target.runId, workspace_id: target.workspaceId, limit: 300 }, controller.signal),
        daemonClient.getRunWaterfall(target.runId, target.workspaceId, controller.signal).catch(() => null),
      ]);
      if (controller.signal.aborted || requestId !== requestSequence.current || activeScope.current !== scope) return;
      setLogsScope(scope);
      const latestLogs = result.logs.filter((entry) => entry.run_id === target.runId);
      const previousHead = latestLogId.current;
      let next = result;
      // Read at most two extra pages per refresh after a burst or reconnect.
      for (let page = 0; page < 2 && previousHead && next.has_more; page += 1) {
        if (latestLogs.some((entry) => entry.id === previousHead)) break;
        const oldest = next.logs[next.logs.length - 1];
        if (!oldest || oldest.run_id !== target.runId) break;
        next = await daemonClient.listSupervisionLogs({
          run_id: target.runId,
          workspace_id: target.workspaceId,
          limit: 300,
          before: { timestamp_ms: oldest.timestamp_ms, id: oldest.id },
        }, controller.signal);
        if (controller.signal.aborted || requestId !== requestSequence.current || activeScope.current !== scope) return;
        latestLogs.push(...next.logs.filter((entry) => entry.run_id === target.runId));
      }
      if (previousHead && next.has_more && !latestLogs.some((entry) => entry.id === previousHead)) {
        setHasLogGap(true);
      }
      latestLogId.current = latestLogs[0]?.id ?? previousHead;
      setRawLogs((current) => mergeLogEntries(current, latestLogs));
      if (!hasLoadedOlderPage.current) setHasMoreLogs(result.has_more);
      const runObj = waterfall?.run as { context_receipt?: { delivery_state?: string; compiler_version?: string; token_estimate?: number; included_source_refs?: string[] }; metadata?: { context_receipt?: { delivery_state?: string; compiler_version?: string; token_estimate?: number; included_source_refs?: string[] } } } | undefined;
      const rcpt = runObj?.context_receipt ?? runObj?.metadata?.context_receipt ?? null;
      setContextReceipt(rcpt);
      if (waterfall?.run.status && waterfall.run.status !== targetStatus.current) updateStatus(target.runId, waterfall.run.status);
    } catch (cause) {
      if (controller.signal.aborted || requestId !== requestSequence.current || activeScope.current !== scope) return;
      setLogsScope(scope);
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (requestId === requestSequence.current && activeScope.current === scope) {
        activeRequest.current = null;
        setLoading(false);
        if (refreshPending.current) {
          refreshPending.current = false;
          void refresh();
        }
      }
    }
  }, [isOpen, scope, target?.runId, target?.workspaceId, updateStatus]);

  const loadOlderLogs = useCallback(async () => {
    if (!isOpen || !target?.runId || logsScope !== scope || !hasMoreLogs || olderRequest.current || rawLogs.length === 0) return;
    const oldest = rawLogs[rawLogs.length - 1];
    const before: SupervisionLogCursor = { timestamp_ms: oldest.timestamp_ms, id: oldest.id };
    const requestId = ++olderRequestSequence.current;
    const controller = new AbortController();
    olderRequest.current = controller;
    setLoadingOlderLogs(true);
    try {
      const result = await daemonClient.listSupervisionLogs(
        { run_id: target.runId, workspace_id: target.workspaceId, limit: 300, before },
        controller.signal,
      );
      if (controller.signal.aborted || requestId !== olderRequestSequence.current || activeScope.current !== scope) return;
      const olderLogs = result.logs.filter((entry) => entry.run_id === target.runId);
      setRawLogs((current) => mergeLogEntries(current, olderLogs));
      hasLoadedOlderPage.current = true;
      setHasMoreLogs(result.has_more);
      setOlderError('');
    } catch (cause) {
      if (controller.signal.aborted || requestId !== olderRequestSequence.current || activeScope.current !== scope) return;
      setOlderError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (requestId === olderRequestSequence.current && activeScope.current === scope) {
        olderRequest.current = null;
        setLoadingOlderLogs(false);
      }
    }
  }, [hasMoreLogs, isOpen, logsScope, rawLogs, scope, target?.runId, target?.workspaceId]);

  useEffect(() => {
    if (!isOpen) return;
    const onVisibilityChange = () => {
      if (document.hidden) return;
      if (!paused) void refresh();
    };
    const unsubscribe = daemonClient.subscribeGlobalEvents((event) => {
      if ((event.type === 'run_updated' || event.type === 'lagged') && !document.hidden) {
        if (!paused && (event.type === 'lagged' || event.run_id === target?.runId)) void refresh();
      }
    });
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isOpen, paused, refresh, target?.runId]);

  useEffect(() => {
    hasLoadedOlderPage.current = false;
    latestLogId.current = undefined;
    setHasLogGap(false);
    olderRequestSequence.current += 1;
    olderRequest.current?.abort();
    olderRequest.current = null;
    setHasMoreLogs(false);
    setLoadingOlderLogs(false);
    setRawLogs([]);
    setError('');
    setOlderError('');
    setLoading(false);
    void refresh();
    return () => {
      requestSequence.current += 1;
      activeRequest.current?.abort();
      activeRequest.current = null;
      refreshPending.current = false;
      olderRequestSequence.current += 1;
      olderRequest.current?.abort();
      olderRequest.current = null;
    };
  }, [refresh]);

  useEffect(() => {
    if (!isOpen || paused || !target?.runId || (target.status && target.status !== 'running')) return;
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [isOpen, paused, refresh, target?.runId, target?.status]);

  // A response can remain in state for one render before the next request starts.
  const scopedLogs = logsScope === scope ? rawLogs : [];
  const errorCount = useMemo(
    () => scopedLogs.filter((l) => l.level === 'error' || l.level === 'warn' || l.level === 'fatal').length,
    [scopedLogs]
  );

  const logs = useMemo(
    () => (errorsOnly ? scopedLogs.filter((l) => l.level === 'error' || l.level === 'warn' || l.level === 'fatal') : scopedLogs),
    [scopedLogs, errorsOnly]
  );

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.section
          ref={sectionRef}
          tabIndex={-1}
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: `min(${height}px, 42vh)`, transition: TRANSITION_COLLAPSE }}
          exit={{ opacity: 0, height: 0, transition: TRANSITION_COLLAPSE }}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } }}
          aria-label="Run Logs panel"
          className="relative flex shrink-0 flex-col overflow-hidden border-t border-border-subtle bg-canvas text-fg-editor outline-none"
        >
      <div
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label="Resize Run Logs"
        aria-valuemin={DOWN_SIDEBAR_MIN}
        aria-valuemax={DOWN_SIDEBAR_MAX}
        aria-valuenow={height}
        className="absolute inset-x-0 top-0 z-20 h-1 cursor-row-resize hover:bg-workbench-accent/70 focus-visible:bg-workbench-accent"
        title="Resize Run Logs: drag or use Up/Down Arrow; Home/End for limits; double-click to reset"
        onDoubleClick={resetHeight}
        onPointerDown={(e) => startResize(e, sectionRef.current)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp') { event.preventDefault(); resizeBy(16); }
          else if (event.key === 'ArrowDown') { event.preventDefault(); resizeBy(-16); }
          else if (event.key === 'Home') { event.preventDefault(); resizeBy(DOWN_SIDEBAR_MIN - height); }
          else if (event.key === 'End') { event.preventDefault(); resizeBy(DOWN_SIDEBAR_MAX - height); }
        }}
      />

      {/* Flush 36px Header matching Center & Right Sidebars */}
      <header className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-canvas-subtle px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-fg-editor shrink-0">
            <PanelBottomClose className="size-3.5 shrink-0 text-fg-muted" />
            <span>Run Logs</span>
          </span>

          {target ? (
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[11px] text-fg-muted" title={target.title || 'Selected run'}>
                {target.title || 'Selected run'}
              </span>
              <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[10px] capitalize text-fg-subtle">
                {target.status || 'active'}
              </span>
            </div>
          ) : (
            <span className="text-[10.5px] text-fg-subtle">No run selected</span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {target && (
            <button
              type="button"
              className="h-6 rounded px-2 text-[10.5px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor"
              aria-label="Pause automatic log refresh"
              aria-pressed={paused}
              onClick={() => {
                setPaused(!paused);
                if (paused) void refresh();
              }}
            >
              {paused ? 'Resume' : 'Pause'}
            </button>
          )}
          {scopedLogs.length > 0 && (
            <button
              type="button"
              onClick={() => setErrorsOnly((v) => !v)}
              aria-pressed={errorsOnly}
              className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] transition cursor-pointer ${
                errorsOnly
                  ? 'border-task-failed/35 bg-task-failed/10 font-medium text-task-failed'
                  : 'border-border-subtle bg-surface-1 text-fg-muted hover:text-fg-editor'
              }`}
              title="Filter to warnings and errors only"
            >
              <AlertTriangle className="size-3" />
              <span>Errors{errorCount > 0 ? ` (${errorCount})` : ''}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => { void refresh(); }}
            disabled={loading}
            className="flex size-6 items-center justify-center rounded text-fg-muted hover:bg-surface-2 hover:text-fg-editor disabled:opacity-40 cursor-pointer"
            aria-label="Refresh run logs"
            title="Refresh logs"
          >
            <RefreshCw className={`size-3 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {target && (
            <button
              type="button"
              onClick={() => {
                const status = (target.status || '').toLowerCase();
                const bucket = ['blocked', 'suspended'].includes(status)
                  ? 'attention'
                  : status === 'completed'
                    ? 'review'
                    : ['failed', 'error', 'cancelled', 'canceled', 'interrupted'].includes(status)
                      ? 'history'
                      : 'running';
                navigate(`/dashboard?bucket=${bucket}&runId=${encodeURIComponent(target.runId)}${target.sessionId ? `&sessionId=${encodeURIComponent(target.sessionId)}` : ''}`);
              }}
              className="inline-flex h-6 items-center gap-1 rounded px-2 text-[10.5px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
              title="Open this run in Activity"
            >
              Activity <ExternalLink className="size-3" />
            </button>
          )}

          <button
            type="button"
            onClick={close}
            className="flex size-6 items-center justify-center rounded text-fg-muted hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
            aria-label="Close Down Sidebar"
            title="Close logs (⌘/Ctrl+J)"
          >
            <X className="size-3.5" />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto p-2">
        {!target ? (
          <div role="status" className="p-3 text-xs text-fg-muted">
            Select a run from its inspector or open Run Logs from Activity to view technical logs here.
          </div>
        ) : logsScope === scope && error && scopedLogs.length === 0 ? (
          <div role="alert" className="p-2 text-xs text-task-failed">Could not load run logs: {error}</div>
        ) : (loading || logsScope !== scope) && scopedLogs.length === 0 ? (
          <div role="status" className="p-2 text-xs text-fg-muted">Loading run logs…</div>
        ) : scopedLogs.length === 0 ? (
          <div className="p-3 text-xs text-fg-muted">No log entries recorded for this run.</div>
        ) : (
          <div className="flex h-full min-h-0 flex-col gap-2">
            {hasLogGap && <div role="status" className="shrink-0 text-[10.5px] text-fg-muted">Some logs may be missing. Reopen Run Logs to browse from the newest entry.</div>}
            {error && <div role="alert" className="shrink-0 text-[10.5px] text-task-failed">Could not refresh logs: {error}</div>}
            {olderError && <div role="alert" className="shrink-0 text-[10.5px] text-task-failed">Could not load older logs: {olderError}</div>}
            {contextReceipt && (
              <div className="shrink-0 flex flex-wrap items-center gap-x-2 rounded border border-border-subtle bg-surface-1/70 px-2 py-1 font-mono text-[10px] text-fg-muted">
                <span>context_receipt: <strong className="text-fg-editor">{contextReceipt.delivery_state || 'prepared'}</strong></span>
                {contextReceipt.compiler_version && <span>{contextReceipt.compiler_version}</span>}
                {typeof contextReceipt.token_estimate === 'number' && <span>~{contextReceipt.token_estimate} tok</span>}
                {Array.isArray(contextReceipt.included_source_refs) && contextReceipt.included_source_refs.length > 0 && (
                  <span>sources: {contextReceipt.included_source_refs.join(', ')}</span>
                )}
              </div>
            )}
            <div className="min-h-0 flex-1"><StructuredLogStream key={scope} logs={logs} /></div>
            {hasMoreLogs && (
              <button
                type="button"
                onClick={() => { void loadOlderLogs(); }}
                disabled={loadingOlderLogs}
                className="mx-auto inline-flex h-7 shrink-0 items-center rounded-md border border-border-subtle bg-surface-1 px-3 text-[10.5px] text-fg-muted hover:text-fg-editor disabled:opacity-50"
              >
                {loadingOlderLogs ? 'Loading older logs…' : 'Load older logs'}
              </button>
            )}
          </div>
        )}
      </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
};
