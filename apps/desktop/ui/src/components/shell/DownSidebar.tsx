import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, ExternalLink, PanelBottomClose, RefreshCw, X } from 'lucide-react';
import { TRANSITION_COLLAPSE } from '@/lib/motion';
import { daemonClient } from '@/api/daemon_client';
import type { RunWaterfallView, SupervisionLogEntry, SupervisionRunRecord } from '@/types/workflow_telemetry';
import { StructuredLogStream } from '@/components/workbenches/shared/run-inspector/StructuredLogStream';
import {
  DOWN_SIDEBAR_DEFAULT,
  DOWN_SIDEBAR_MAX,
  DOWN_SIDEBAR_MIN,
  useResizableHeight,
} from '@/hooks/useSpatialLayout';

export interface RunLogsTarget {
  runId: string;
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

export const DownSidebarProvider: React.FC<PropsWithChildren> = ({ children }) => {
  const [target, setTarget] = useState<RunLogsTarget | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const selectRun = useCallback((next: RunLogsTarget) => setTarget(next), []);
  const openLogs = useCallback((next: RunLogsTarget) => {
    setTarget(next);
    setIsOpen(true);
  }, []);
  const toggle = useCallback(() => setIsOpen((current) => !current), []);
  const close = useCallback(() => setIsOpen(false), []);
  const updateStatus = useCallback((runId: string, status: RunWaterfallView['run']['status']) => {
    setTarget((current) => current?.runId === runId ? { ...current, status } : current);
  }, []);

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
  const { target, isOpen, selectRun, close, updateStatus } = useDownSidebar();
  const { height, startResize, resetHeight } = useResizableHeight(
    'custos.down-sidebar-height',
    DOWN_SIDEBAR_DEFAULT,
    DOWN_SIDEBAR_MIN,
    DOWN_SIDEBAR_MAX,
  );
  const sectionRef = useRef<HTMLElement>(null);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [rawLogs, setRawLogs] = useState<SupervisionLogEntry[]>([]);
  const [recentRuns, setRecentRuns] = useState<SupervisionRunRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const activeRunId = useRef<string | undefined>(undefined);
  const requestSequence = useRef(0);
  activeRunId.current = target?.runId;

  const refreshRecentRuns = useCallback(async () => {
    if (!isOpen) return;
    try {
      const res = await daemonClient.listSupervisionRuns({ limit: 16 });
      const loadedRuns = Array.isArray(res?.runs) ? res.runs : [];
      setRecentRuns(loadedRuns);
      if (!activeRunId.current && loadedRuns.length > 0) {
        const preferred = loadedRuns.find((r) => r.status === 'running') || loadedRuns[0];
        selectRun({
          runId: preferred.run_id,
          title: `${preferred.agent} · ${preferred.run_id.slice(0, 8)}`,
          status: preferred.status,
        });
      }
    } catch {}
  }, [isOpen, selectRun]);

  const refresh = useCallback(async () => {
    if (!isOpen || !target?.runId) return;
    const requestId = ++requestSequence.current;
    setLoading(true);
    setError('');
    try {
      const [result, waterfall] = await Promise.all([
        daemonClient.listSupervisionLogs({ run_id: target.runId, limit: 300 }),
        target.status === 'running' ? daemonClient.getRunWaterfall(target.runId) : Promise.resolve(null),
      ]);
      if (requestId !== requestSequence.current || activeRunId.current !== target.runId) return;
      setRawLogs(result.logs.filter((entry) => entry.run_id === target.runId));
      if (waterfall?.run.status && waterfall.run.status !== target.status) updateStatus(target.runId, waterfall.run.status);
    } catch (cause) {
      if (requestId !== requestSequence.current || activeRunId.current !== target.runId) return;
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [isOpen, target?.runId, target?.status, updateStatus]);

  useEffect(() => {
    if (!isOpen) return;
    void refreshRecentRuns();
  }, [isOpen, refreshRecentRuns]);

  useEffect(() => {
    setRawLogs([]);
    setError('');
    void refresh();
    if (!isOpen || target?.status !== 'running') return;
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if ((ev.type === 'run_updated' || ev.type === 'domain_data_updated' || ev.type === 'lagged') && !document.hidden) {
        void refresh();
      }
    });
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 30_000);
    return () => {
      requestSequence.current += 1;
      unsub();
      window.clearInterval(timer);
    };
  }, [isOpen, refresh, target?.status]);

  const errorCount = useMemo(
    () => rawLogs.filter((l) => l.level === 'error' || l.level === 'warn').length,
    [rawLogs]
  );

  const logs = useMemo(
    () => (errorsOnly ? rawLogs.filter((l) => l.level === 'error' || l.level === 'warn') : rawLogs),
    [rawLogs, errorsOnly]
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
          aria-label="Down Sidebar: Run Logs"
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
        onDoubleClick={resetHeight}
        onPointerDown={(e) => startResize(e, sectionRef.current)}
      />

      {/* Flush 36px Header matching Center & Right Sidebars */}
      <header className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border-subtle bg-canvas-subtle px-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-fg-editor shrink-0">
            <PanelBottomClose className="size-3.5 shrink-0 text-fg-muted" />
            <span>Run Logs</span>
          </span>

          {recentRuns.length > 0 ? (
            <select
              aria-label="Select run to inspect logs"
              value={target?.runId || ''}
              onChange={(e) => {
                const chosen = recentRuns.find((r) => r.run_id === e.target.value);
                if (chosen) {
                  selectRun({
                    runId: chosen.run_id,
                    title: `${chosen.agent} · ${chosen.run_id.slice(0, 8)}`,
                    status: chosen.status,
                  });
                }
              }}
              className="max-w-[220px] truncate rounded-md border border-border-subtle bg-surface-1 px-2 py-0.5 font-mono text-[10.5px] text-fg-editor outline-none focus:border-border-emphasis focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              {!target && <option value="">Select run…</option>}
              {target && !recentRuns.some((r) => r.run_id === target.runId) && (
                <option value={target.runId}>
                  {target.title || target.runId.slice(0, 10)} ({target.status || 'active'})
                </option>
              )}
              {recentRuns.map((r) => (
                <option key={r.run_id} value={r.run_id}>
                  {r.agent} · {r.run_id.slice(0, 8)} ({r.status})
                </option>
              ))}
            </select>
          ) : target ? (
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
          {rawLogs.length > 0 && (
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
            onClick={() => {
              void refreshRecentRuns();
              void refresh();
            }}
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
            Choose any run in Activity or start an agent turn to view its live output logs here.
          </div>
        ) : error ? (
          <div role="alert" className="p-2 text-xs text-task-failed">Could not load run logs: {error}</div>
        ) : loading && rawLogs.length === 0 ? (
          <div role="status" className="p-2 text-xs text-fg-muted">Loading run logs…</div>
        ) : rawLogs.length === 0 ? (
          <div className="p-3 text-xs text-fg-muted">No log entries recorded for this run.</div>
        ) : logs.length === 0 ? (
          <div className="p-3 text-xs text-fg-muted">No warning or error entries in this run.</div>
        ) : (
          <StructuredLogStream logs={logs} />
        )}
      </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
};
