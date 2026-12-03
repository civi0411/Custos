import { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Play, RefreshCw, Square } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { useTerminalSession } from '@/hooks/useTerminalSession';
import { XTerminalView } from '@/components/common/XTerminalView';
import { WorkbenchPane, WorkbenchEmptyState, WorkbenchError } from '@/components/common/WorkbenchPane';
import type { TerminalSession } from '@/types/domain';
import type { OrcaTabId } from '../OrcaTabbedContainer';

export interface TerminalWorkbenchPaneProps {
  tabId?: string;
  initialWorkspaceId?: string;
  activeWorkspaceId?: string;
  onSelectWorkspace?: (id: string) => void;
  initialCommand?: string;
  isActive?: boolean;
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string, pane?: 'primary' | 'split', workspaceId?: string) => void;
}

export function TerminalWorkbenchPane({ tabId = 'terminal', initialWorkspaceId, activeWorkspaceId, initialCommand, isActive = true }: TerminalWorkbenchPaneProps) {
  const { workspaces } = useAppContext();
  const workspaceId = initialWorkspaceId || activeWorkspaceId || '';
  const workspace = workspaces.find(item => item.id === workspaceId);
  const terminal = useTerminalSession(tabId, workspaceId, initialCommand);
  const [sessions, setSessions] = useState<TerminalSession[]>([]);
  const [listError, setListError] = useState<string | null>(null);
  const [clearToken, setClearToken] = useState(0);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const sessionsRequest = useRef(0);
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
  const running = terminal.session?.status.type === 'active';
  const start = async () => { await terminal.start(); await refreshSessions(); };
  const stop = async () => { await terminal.stop(); await refreshSessions(); };
  return <WorkbenchPane toolbar={<>
    <span className="wb-scope" title={workspace?.path}>{workspace?.name || 'No workspace'}</span>
    {terminal.busy || running ? <span className="wb-meta" role="status">{terminal.busy ? 'Connecting…' : 'Running'}</span> : null}
    {(sessionsLoading || !!sessions.length) && <select aria-label="Attach or select terminal session" className="wb-inline-select min-w-0 max-w-[min(36vw,20rem)] truncate" style={{ flexShrink: 1 }} value={terminal.session?.id || ''} disabled={terminal.busy || sessionsLoading} onChange={event => { if (event.target.value) void terminal.attach(event.target.value); }}>
      <option value="">{sessionsLoading ? 'Loading sessions…' : 'Attach existing session…'}</option>
      {sessions.map(item => <option key={item.id} value={item.id}>{item.command} · {item.id.slice(-8)} · {item.status.type}</option>)}
    </select>}
    <div className="wb-toolbar-spacer" />
    {terminal.session && <button className="wb-icon-button" type="button" aria-label="Clear terminal display" title="Clear display" onClick={() => setClearToken(value => value + 1)}><Eraser size={14} /></button>}
    {running && <button type="button" className="wb-icon-button" aria-label="Stop terminal" title="Stop terminal" disabled={terminal.busy} onClick={() => void stop()}><Square size={13} /></button>}
    {terminal.session && <button className="wb-icon-button" type="button" aria-label="Refresh terminal" title="Reconnect" onClick={() => { void terminal.refresh(); void refreshSessions(); }} disabled={terminal.busy}><RefreshCw size={14} /></button>}
  </>}>
    <WorkbenchError message={terminal.error || listError} onRetry={() => { void terminal.refresh(); void refreshSessions(); }} />
    {terminal.session ? <div className="min-h-0 flex-1 overflow-hidden">
      <XTerminalView sessionId={terminal.session.id} visible={isActive} clearToken={clearToken} onSessionTerminated={terminal.refresh} />
    </div> : <WorkbenchEmptyState title={terminal.busy ? 'Connecting to terminal…' : 'A shell for this workspace'} busy={terminal.busy}
      description={workspace ? <>Run commands in <code>{workspace.path}</code>. Start a shell or attach to an existing session above.</> : 'Select a workspace and open Terminal from that workspace.'}
      action={workspace && !terminal.busy ? <button type="button" className="canvas-open-button" onClick={() => void start()}><Play size={13} />{terminal.error ? 'Retry start' : 'Start shell'}</button> : undefined} />}
  </WorkbenchPane>;
}
