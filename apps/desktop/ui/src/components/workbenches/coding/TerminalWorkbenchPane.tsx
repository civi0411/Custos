import { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Play, RefreshCw, Sparkles, Square } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { useTerminalSession } from '@/hooks/useTerminalSession';
import { XTerminalView } from '@/components/common/XTerminalView';
import { ImmersivePane, WorkbenchPane, WorkbenchEmptyState, WorkbenchError } from '@/components/common/WorkbenchPane';
import { NativeSelect } from '@/components/common/NativeSelect';
import type { TerminalSession } from '@/types/domain';
import type { OrcaTabId } from '../OrcaTabbedContainer';

export interface TerminalWorkbenchPaneProps {
  tabId?: string;
  initialWorkspaceId?: string;
  activeWorkspaceId?: string;
  onSelectWorkspace?: (id: string) => void;
  initialCommand?: string;
  isActive?: boolean;
  onAskAgent?: (draft: string) => void;
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string, pane?: 'primary' | 'split', workspaceId?: string) => void;
}

export function TerminalWorkbenchPane({ tabId = 'terminal', initialWorkspaceId, activeWorkspaceId, initialCommand, isActive = true, onAskAgent }: TerminalWorkbenchPaneProps) {
  const { workspaces } = useAppContext();
  const workspaceId = initialWorkspaceId || activeWorkspaceId || '';
  const workspace = workspaces.find(item => item.id === workspaceId);
  const terminal = useTerminalSession(tabId, workspaceId, initialCommand);
  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [clearToken, setClearToken] = useState(0);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const sessionsRequest = useRef(0);
  const autoStartedWsRef = useRef<string>('');
  const refreshSessions = useCallback(async () => {
    if (!workspaceId) return;
    const requestId = ++sessionsRequest.current;
    setSessionsLoading(true);
    try {
      const result = await daemonClient.listTerminals(workspaceId);
      if (requestId === sessionsRequest.current) { setSessions(result); setListError(null); }
    } catch (reason) {
      if (requestId === sessionsRequest.current) setListError(String(reason));
    } finally {
      if (requestId === sessionsRequest.current) setSessionsLoading(false);
    }
  }, [workspaceId]);
  useEffect(() => {
    setSessions([]);
    setListError(null);
  }, [workspaceId]);
  useEffect(() => { if (isActive) void refreshSessions(); }, [refreshSessions, isActive, terminal.session?.id]);
  useEffect(() => {
    if (
      isActive &&
      workspaceId &&
      workspace &&
      autoStartedWsRef.current !== workspaceId &&
      !terminal.session &&
      !terminal.busy &&
      !terminal.error
    ) {
      autoStartedWsRef.current = workspaceId;
      void terminal.start().then(() => refreshSessions()).catch(() => {});
    }
  }, [isActive, workspaceId, workspace, terminal.session, terminal.busy, terminal.error, terminal.start, refreshSessions]);
  const running = terminal.session?.status.type === 'active';
  const start = async () => { await terminal.start(); await refreshSessions(); };
  const stop = async () => { await terminal.stop(); await refreshSessions(); };
  const activeError = terminal.error || listError;

  if (terminal.session) {
    return (
      <ImmersivePane
        error={activeError}
        onRetry={() => { void terminal.refresh(); void refreshSessions(); }}
        overlayHeader={{
          overlayDimmed: running,
          leading: (
            <span
              role="status"
              title={terminal.busy ? 'Connecting…' : running ? 'Running' : 'Stopped'}
              className={`mx-1 size-1.5 rounded-full shrink-0 ${running ? 'bg-task-active' : terminal.busy ? 'bg-task-blocked animate-pulse' : 'bg-fg-subtle'}`}
            />
          ),
          controls: sessions.length > 1 ? (
            <NativeSelect
              size="sm"
              aria-label="Attach or select terminal session"
              className="max-w-40"
              value={terminal.session.id}
              disabled={terminal.busy || sessionsLoading}
              onChange={event => { if (event.target.value) void terminal.attach(event.target.value); }}
            >
              {sessions.map(item => <option key={item.id} value={item.id}>{item.command} · {item.id.slice(-6)}</option>)}
            </NativeSelect>
          ) : undefined,
          actions: (
            <>
              {!running && workspace && (
                <button type="button" className="wb-icon-button text-task-active" aria-label="Restart terminal" title="Restart shell" disabled={terminal.busy} onClick={() => void start()}><Play size={12} /></button>
              )}
              {onAskAgent && (
                <button
                  type="button"
                  className="wb-icon-button text-workbench-accent"
                  aria-label="Ask Agent about terminal command"
                  title="Ask Agent to inspect or diagnose terminal command"
                  onClick={() =>
                    onAskAgent(
                      `Inspect workspace "${workspace?.name || workspaceId}" terminal session ${terminal.session?.id || ''} (command: \`${terminal.session?.command || 'shell'}\`). Summarize any build/test failures or suggest the next diagnostic step.`
                    )
                  }
                >
                  <Sparkles size={12} />
                </button>
              )}
              <button className="wb-icon-button" type="button" aria-label="Clear terminal display" title="Clear display" onClick={() => setClearToken(value => value + 1)}><Eraser size={12} /></button>
              {running && <button type="button" className="wb-icon-button text-task-failed" aria-label="Stop terminal" title="Stop shell" disabled={terminal.busy} onClick={() => void stop()}><Square size={11} /></button>}
              <button className="wb-icon-button" type="button" aria-label="Refresh terminal" title="Reconnect" onClick={() => { void terminal.refresh(); void refreshSessions(); }} disabled={terminal.busy}><RefreshCw size={12} /></button>
            </>
          ),
        }}
      >
        <div className="min-h-0 flex-1 overflow-hidden">
          <XTerminalView sessionId={terminal.session.id} visible={isActive} clearToken={clearToken} onSessionTerminated={terminal.refresh} />
        </div>
      </ImmersivePane>
    );
  }

  return <WorkbenchPane>
    <WorkbenchError message={activeError} onRetry={() => { void terminal.refresh(); void refreshSessions(); }} />
    <WorkbenchEmptyState title={terminal.busy ? 'Connecting to terminal…' : 'A shell for this workspace'} busy={terminal.busy}
      description={workspace ? <>Run commands in <code>{workspace.path}</code>.</> : 'Select a workspace and open Terminal from that workspace.'}
      action={workspace && !terminal.busy ? (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button type="button" className="canvas-open-button" onClick={() => void start()}><Play size={13} />{terminal.error ? 'Retry start' : 'Start shell'}</button>
          {sessions.length > 0 && (
            <NativeSelect size="sm" aria-label="Attach or select terminal session" className="max-w-[200px]" value="" disabled={terminal.busy || sessionsLoading} onChange={event => { if (event.target.value) void terminal.attach(event.target.value); }}>
              <option value="">Attach existing session…</option>
              {sessions.map(item => <option key={item.id} value={item.id}>{item.command} · {item.id.slice(-8)} · {item.status.type}</option>)}
            </NativeSelect>
          )}
        </div>
      ) : undefined} />
  </WorkbenchPane>;
}
