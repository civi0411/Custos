import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Square } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { LiveRunSnapshot } from '@/types/domain';
import type { OrcaTabId } from '@/components/workbenches/OrcaTabbedContainer';
import { RunWaterfallInspector } from '../shared/run-inspector/RunWaterfallInspector';
import { contextMenuService } from '@/components/common/context-menu/ContextMenuService';
import { SplitListPane } from '@/components/common/WorkbenchPane';
import { useAppContext } from '@/context/AppContext';
import { useMasterListVisibility } from '@/hooks/useSpatialLayout';

type SessionRun = { run_id: string; model?: string; status: string; journal_occurred_at?: string };

export interface ActivityPaneProps {
  sessionId?: string;
  initialRunId?: string;
  canCancel?: boolean;
  onShowToast?: (msg: string) => void;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: OrcaTabId) => void;
}

const activeStatus = (status: string) => ['queued', 'pending', 'active', 'running'].includes(status.toLowerCase());
const eventText = (value: unknown) => {
  if (typeof value === 'string') return value;
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
};

export const ActivityPane: React.FC<ActivityPaneProps> = ({ sessionId, initialRunId, canCancel = false, onShowToast, onOpenTab: _onOpenTab }) => {
  const { isInspectorOpen } = useAppContext();
  const { showList, toggleList } = useMasterListVisibility(isInspectorOpen);
  const generation = useRef(0);
  const [runs, setRuns] = useState<SessionRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState('');
  const [snapshot, setSnapshot] = useState<LiveRunSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [stopping, setStopping] = useState(false);
  const [cancelRequested, setCancelRequested] = useState(false);
  const [viewMode, setViewMode] = useState<'waterfall' | 'events'>('waterfall');

  useEffect(() => { setCancelRequested(false); }, [sessionId, selectedRunId]);

  const refresh = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    setError('');
    try {
      const result = sessionId ? await daemonClient.listSessionRuns(sessionId) : [];
      if (request !== generation.current) return;
      const effective = result;
      setRuns(effective);
      setSelectedRunId((previous) =>
        (initialRunId && effective.some(run => run.run_id === initialRunId)) ? initialRunId : previous && effective.some((run) => run.run_id === previous)
          ? previous
          : effective.find((run) => activeStatus(run.status))?.run_id ?? effective[0]?.run_id ?? ''
      );
    } catch (cause) {
      if (request !== generation.current) return;
      setError(cause instanceof Error ? cause.message : String(cause));
      setRuns([]);
      setSelectedRunId('');
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [sessionId, initialRunId]);

  useEffect(() => { setRuns([]); setSelectedRunId(''); setSnapshot(null); void refresh(); return () => { generation.current++; }; }, [refresh]);

  useEffect(() => {
    if (!selectedRunId || !sessionId || viewMode !== 'events') { return; }
    const controller = new AbortController();
    setSnapshot(null);
    daemonClient.watchRun(sessionId, selectedRunId, value => { if (!controller.signal.aborted && value.session_id === sessionId && value.run_id === selectedRunId) setSnapshot(value); }, controller.signal)
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      });
    return () => controller.abort();
  }, [sessionId, selectedRunId, viewMode]);

  const selectedRun = runs.find((run) => run.run_id === selectedRunId);
  const isActive = selectedRun ? activeStatus(snapshot?.status || selectedRun.status) : false;
  const activities = useMemo(() => snapshot?.activities ?? [], [snapshot]);

  const stop = async () => {
    if (!selectedRunId || !canCancel) return;
    setStopping(true);
    try {
      await daemonClient.cancelRun({ run_id: selectedRunId, reason: 'Stopped by user from Activity' });
      setCancelRequested(true);
      onShowToast?.('Cancellation requested; waiting for runtime confirmation.');
      await refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      setError(message);
    } finally { setStopping(false); }
  };

  return (
    <SplitListPane
      showList={showList}
      onToggleList={toggleList}
      listLabel="session runs"
      error={error ? `Could not load live activity: ${error}` : null}
      onRetry={() => void refresh()}
      header={{
        leading: (
          <>
            <span className="wb-meta">{runs.length} {runs.length === 1 ? 'run' : 'runs'}</span>
            {selectedRun && (
              <span className={`truncate font-mono text-[11px] ${isActive ? 'text-task-active font-medium' : 'text-fg-muted'}`}>
                · {snapshot?.status ?? selectedRun.status}
              </span>
            )}
          </>
        ),
        controls: selectedRunId ? (
          <div className="wb-segmented" role="group" aria-label="Activity view mode">
            <button type="button" aria-pressed={viewMode === 'waterfall'} onClick={() => setViewMode('waterfall')}>Waterfall</button>
            <button type="button" aria-pressed={viewMode === 'events'} onClick={() => setViewMode('events')}>Raw Stream</button>
          </div>
        ) : undefined,
        actions: (
          <>
            <button type="button" onClick={() => void refresh()} disabled={loading} aria-label="Refresh run activity" title="Refresh run activity" className="wb-icon-button disabled:opacity-50"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /></button>
            {isActive && canCancel && <button type="button" onClick={() => void stop()} disabled={stopping || cancelRequested} className="flex items-center gap-1 rounded bg-surface-2 hover:bg-surface-3 px-2 py-1 text-[11px] font-medium text-fg-editor border border-border-subtle disabled:opacity-50"><Square className="h-3 w-3 fill-current" />{stopping ? 'Stopping…' : cancelRequested ? 'Requested' : 'Cancel'}</button>}
          </>
        ),
      }}
      master={
        <nav aria-label="Session runs" className="flex-1 space-y-1 overflow-y-auto p-2">
          {runs.length === 0 && !loading && !error && <p className="p-3 text-xs text-fg-subtle">{sessionId ? 'No runs recorded for this session.' : 'Select a session.'}</p>}
          {runs.map((run) => <button key={run.run_id} type="button" onClick={() => setSelectedRunId(run.run_id)} aria-current={selectedRunId === run.run_id ? 'true' : undefined} onContextMenu={event => {
            event.preventDefault(); event.stopPropagation();
            contextMenuService.open(event.clientX, event.clientY, [
              { id: 'inspect-run', label: 'Inspect Run', execute: () => setSelectedRunId(run.run_id) },
              { id: 'copy-run-id', label: 'Copy Run ID', separatorBefore: true, execute: async () => {
                if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                await navigator.clipboard.writeText(run.run_id);
              } },
            ], run, event.currentTarget);
          }} onKeyDown={event => {
            if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
            event.preventDefault(); const rect = event.currentTarget.getBoundingClientRect();
            contextMenuService.open(rect.left, rect.bottom, [
              { id: 'inspect-run', label: 'Inspect Run', execute: () => setSelectedRunId(run.run_id) },
              { id: 'copy-run-id', label: 'Copy Run ID', separatorBefore: true, execute: async () => {
                if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable');
                await navigator.clipboard.writeText(run.run_id);
              } },
            ], run, event.currentTarget);
          }} className={`w-full rounded-lg border p-2.5 text-left transition ${selectedRunId === run.run_id ? 'border-border-focus bg-surface-2' : 'border-border-subtle bg-surface-1 hover:bg-surface-2'}`}>
            <span className="block truncate font-mono text-[10.5px] text-fg-editor">{run.run_id}</span>
            <span className="mt-1 block truncate text-[10.5px] text-fg-muted">{run.model || 'Runtime not reported'} · {run.status}</span>
          </button>)}
        </nav>
      }
      detail={
        <>
          {snapshot?.reconnecting && <p role="status" className="border-b border-border-muted px-4 py-1.5 text-xs text-fg-muted">Reconnecting…</p>}
          {selectedRunId && viewMode === 'waterfall' ? (
            <RunWaterfallInspector
              runId={selectedRunId}
              sessionId={sessionId}
              onCancelRun={canCancel ? stop : undefined}
              embedded
            />
          ) : (
            <div className="h-full space-y-3 overflow-y-auto p-3">
              {snapshot?.text && <section className="rounded-lg border border-border-subtle bg-surface-1 p-3"><h2 className="mb-2 text-[11px] font-semibold">Run output</h2><pre className="whitespace-pre-wrap break-words text-xs leading-relaxed">{snapshot.text}</pre></section>}
              {activities.map((event, index) => <section key={`${snapshot?.run_id}-${index}`} className="rounded-lg border border-border-subtle bg-surface-1 p-3">
                <div className="mb-1 flex items-center justify-between gap-2"><span className="text-[11px] font-medium">{event.kind.replace(/_/g, ' ')}</span><span className="font-mono text-[10px] text-fg-subtle">#{Math.max(0, (snapshot?.cursor ?? 0) - activities.length + index + 1)}</span></div>
                <pre className="whitespace-pre-wrap break-words text-[10.5px] leading-relaxed text-fg-muted">{eventText(event.payload)}</pre>
              </section>)}
              {selectedRun && activities.length === 0 && !snapshot?.text && <p role="status" className="p-4 text-xs text-fg-subtle">{snapshot?.reconnecting ? 'Reconnecting to run event stream…' : snapshot ? `No activity events recorded. Run status: ${snapshot.status}.` : 'Loading persisted run events…'}</p>}
            </div>
          )}
        </>
      }
    />
  );
};
