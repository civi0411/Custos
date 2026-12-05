import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, PanelBottomClose, RefreshCw, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { RunWaterfallView, SupervisionLogEntry } from '@/types/workflow_telemetry';
import { StructuredLogStream } from '@/components/workbenches/shared/run-inspector/StructuredLogStream';
import {
  DOWN_SIDEBAR_DEFAULT,
  DOWN_SIDEBAR_MAX,
  DOWN_SIDEBAR_MIN,
  useResizableHeight,
} from '@/hooks/useSpatialLayout';

export interface RunLogsTarget {
  runId: string;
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
  const { target, isOpen, close, updateStatus } = useDownSidebar();
  const { height, startResize, resetHeight } = useResizableHeight(
    'custos.down-sidebar-height',
    DOWN_SIDEBAR_DEFAULT,
    DOWN_SIDEBAR_MIN,
    DOWN_SIDEBAR_MAX,
  );
  const sectionRef = useRef<HTMLElement>(null);
  const [logs, setLogs] = useState<SupervisionLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const activeRunId = useRef<string | undefined>(undefined);
  const requestSequence = useRef(0);
  activeRunId.current = target?.runId;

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
      setLogs(result.logs.filter((entry) => entry.run_id === target.runId));
      if (waterfall?.run.status && waterfall.run.status !== target.status) updateStatus(target.runId, waterfall.run.status);
    } catch (cause) {
      if (requestId !== requestSequence.current || activeRunId.current !== target.runId) return;
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (requestId === requestSequence.current) setLoading(false);
    }
  }, [isOpen, target?.runId, target?.status, updateStatus]);

  useEffect(() => {
    setLogs([]);
    setError('');
    void refresh();
    if (!isOpen || target?.status !== 'running') return;
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => {
      requestSequence.current += 1;
      window.clearInterval(timer);
    };
  }, [isOpen, refresh, target?.status]);

  if (!isOpen) return null;

  return (
    <section
      ref={sectionRef}
      style={{ height: `min(${height}px, 42vh)` }}
      aria-label="Down Sidebar: Run Logs"
      className="relative flex min-h-36 shrink-0 flex-col border-t border-border-default bg-surface-0 text-fg-editor"
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize Run Logs"
        className="absolute inset-x-0 top-0 z-20 h-1 cursor-row-resize hover:bg-workbench-accent/70"
        onDoubleClick={resetHeight}
        onPointerDown={(e) => startResize(e, sectionRef.current)}
      />
      <header className="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-border-subtle px-3">
        <div className="flex min-w-0 items-center gap-2">
          <PanelBottomClose className="size-3.5 shrink-0 text-fg-muted" />
          <h2 className="text-[11px] font-semibold">Run Logs</h2>
          {target ? (
            <>
              <span className="truncate font-mono text-[10px] text-fg-muted" title={target.runId}>{target.runId}</span>
              {target.taskId && <span className="shrink-0 text-[10px] text-fg-subtle">Task {target.taskId}</span>}
              <span className="shrink-0 text-[10px] text-fg-subtle">{target.status || 'Status unavailable'}</span>
            </>
          ) : (
            <span className="text-[10px] text-fg-muted">No run selected</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={() => void refresh()} disabled={!target || loading} className="flex size-6 items-center justify-center rounded text-fg-muted hover:bg-surface-2 hover:text-fg-editor disabled:opacity-40" aria-label="Refresh run logs" title="Refresh logs">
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
              className="inline-flex h-6 items-center gap-1 rounded px-2 text-[10px] text-fg-muted hover:bg-surface-2 hover:text-fg-editor"
              title="Open this run in Supervision"
            >
              Supervision <ExternalLink className="size-3" />
            </button>
          )}
          <button type="button" onClick={close} className="flex size-6 items-center justify-center rounded text-fg-muted hover:bg-surface-2 hover:text-fg-editor" aria-label="Close Down Sidebar" title="Close Down Sidebar"><X className="size-3.5" /></button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {!target ? <div role="status" className="p-3 text-xs text-fg-muted">Select a run in a Run Waterfall Inspector, then open its logs here.</div>
          : error ? <div role="alert" className="p-2 text-xs text-task-failed">Could not load run logs: {error}</div>
          : loading && logs.length === 0 ? <div role="status" className="p-2 text-xs text-fg-muted">Loading run logs…</div>
          : logs.length === 0 ? <div className="p-3 text-xs text-fg-muted">No telemetry logs were recorded for this run.</div>
          : <StructuredLogStream logs={logs} />}
      </div>
    </section>
  );
};
