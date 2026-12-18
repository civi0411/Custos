import { useCallback, useEffect, useRef, useState } from 'react';
import { Columns2, Eraser, MessageSquare, Play, Plus, RefreshCw, Square, Terminal } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import { useTerminalSession } from '@/hooks/useTerminalSession';
import { getAgentBrandIcon } from '@/components/common/AgentIcons';
import { XTerminalView } from '@/components/common/XTerminalView';
import { MarkdownViewer } from '@/components/viewer/MarkdownViewer';
import { ImmersivePane, WorkbenchEmptyState, WorkbenchError } from '@/components/common/WorkbenchPane';
import { NativeSelect } from '@/components/common/NativeSelect';
import type { HarnessDescriptor, LiveRunSnapshot, RunHandle } from '@/types/domain';
import type { OrcaTabId } from '../OrcaTabbedContainer';

export interface AgentsWorkbenchPaneProps {
  sessionId?: string;
  runId?: string;
  tabId?: string;
  initialHarnessId?: string;
  initialWorkspaceId?: string;
  activeWorkspaceId?: string;
  isActive?: boolean;
  onSelectWorkspace?: (id: string) => void;
  onShowToast?: (message: string) => void;
  onRunStarted?: (sessionId: string, run: RunHandle) => void;
  onOpenTab?: (id: OrcaTabId, url?: string, title?: string, pane?: 'primary' | 'split', workspaceId?: string) => void;
}

const terminalRunStatuses = new Set(['completed', 'failed', 'cancelled', 'interrupted', 'suspended']);

export function AgentsWorkbenchPane({ sessionId, runId, tabId = 'agents', initialHarnessId, initialWorkspaceId, activeWorkspaceId, isActive = true, onRunStarted, onOpenTab }: AgentsWorkbenchPaneProps) {
  const { workspaces, startNativeConversation, openSetup, setIsOpenProjectOpen } = useAppContext();
  const workspaceId = initialWorkspaceId || activeWorkspaceId || '';
  const workspace = workspaces.find(item => item.id === workspaceId);
  const [harnesses, setHarnesses] = useState<HarnessDescriptor[]>([]);
  const [harnessId, setHarnessId] = useState(initialHarnessId || '');
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'terminal' | 'run'>(runId ? 'run' : 'terminal');
  const [instruction, setInstruction] = useState('');
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [cancelling, setCancelling] = useState(false);
  const [run, setRun] = useState<{ handle: RunHandle; sessionId: string } | null>(null);
  const [snapshot, setSnapshot] = useState<LiveRunSnapshot | null>(null);
  const [clearToken, setClearToken] = useState(0);
  const [oscAgentStatus, setOscAgentStatus] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    daemonClient.listHarnesses().then(records => {
      if (cancelled) return;
      setHarnesses(records);
      setHarnessId(previous => records.some(item => item.id === previous) ? previous : records.find(item => item.is_available)?.id || records[0]?.id || '');
      setError(null);
    }).catch(reason => { if (!cancelled) setError(String(reason)); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [loadAttempt]);
  useEffect(() => {
    const unsub = daemonClient.subscribeGlobalEvents((ev) => {
      if (ev.type === 'harness_registry_updated') {
        setLoadAttempt(value => value + 1);
      }
    });
    return unsub;
  }, []);
  useEffect(() => { if (initialHarnessId) setHarnessId(initialHarnessId); }, [initialHarnessId]);
  const harness = harnesses.find(item => item.id === harnessId);
  const isAcpNative = Boolean(harness?.binary_path?.startsWith('acp://'));
  const terminal = useTerminalSession(tabId, workspaceId, isAcpNative ? undefined : (harness?.launch_cmd || harness?.binary_path));
  const terminalRunning = terminal.session?.status.type === 'active';
  useEffect(() => {
    if (isAcpNative && mode === 'terminal') {
      setMode('run');
    }
  }, [isAcpNative, mode]);
  useEffect(() => {
    if (mode === 'terminal' && !isAcpNative && isActive && workspaceId && harness?.is_available && !loading && !terminal.session && !terminal.busy && !terminal.error) {
      void terminal.start();
    }
  }, [mode, isAcpNative, isActive, workspaceId, harness?.is_available, loading, terminal.session, terminal.busy, terminal.error, terminal.start]);
  const runSessionId = run?.sessionId || sessionId;
  const currentRunId = run?.handle.run_id || runId;
  const runActive = starting || (!!currentRunId && (!snapshot || !terminalRunStatuses.has(snapshot.status)));

  useEffect(() => {
    if (!runSessionId || !currentRunId) return;
    const controller = new AbortController();
    setSnapshot(null);
    void daemonClient.watchRun(runSessionId, currentRunId, setSnapshot, controller.signal)
      .catch(reason => { if (!controller.signal.aborted) setError(String(reason)); });
    return () => controller.abort();
  }, [runSessionId, currentRunId]);

  const launchRun = async () => {
    if (!instruction.trim() || !harness?.is_available || !workspace || startingRef.current || runActive) return;
    startingRef.current = true;
    setStarting(true); setError(null);
    try {
      const result = await startNativeConversation(instruction.trim(), harness.id, workspace.id);
      onRunStarted?.(result.sessionId, result.run);
      if (mounted.current) { setRun({ handle: result.run, sessionId: result.sessionId }); setInstruction(''); }
    } catch (reason) { if (mounted.current) setError(String(reason)); }
    finally { startingRef.current = false; if (mounted.current) setStarting(false); }
  };
  const cancelRun = async () => {
    if (!currentRunId || cancelling) return;
    setCancelling(true);
    try { await daemonClient.cancelRun({ run_id: currentRunId, reason: 'Stopped from agent workbench' }); }
    catch (reason) { setError(String(reason)); }
    finally { if (mounted.current) setCancelling(false); }
  };
  const onExit = useCallback(() => { void terminal.refresh(); }, [terminal.refresh]);
  const unavailable = !workspace ? 'Select a workspace and reopen this agent there.' : !harness?.is_available ? 'This CLI is not available on the execution host. Configure it in Setup → AI & Runtimes, then refresh.' : null;

  const activeError = error || (mode === 'terminal' ? terminal.error : null);
  const canSwitchHarness = !loading && !terminalRunning && !runActive && harnesses.length > 1;
  const overflowItems = [
    {
      id: 'refresh',
      label: 'Reconnect / Refresh',
      icon: <RefreshCw size={12} />,
      onClick: () => { setLoadAttempt(v => v + 1); void terminal.refresh(); },
    },
    ...(onOpenTab ? [{
      id: 'new-tab',
      label: 'New agent tab',
      icon: <Plus size={12} />,
      onClick: () => onOpenTab('agents', undefined, 'Agents', 'primary', workspaceId),
    }] : []),
  ];

  const overflowHeader = (
    <div className="flex items-center gap-1.5">
      {harness && getAgentBrandIcon(harness.id, 12, 'shrink-0')}
      <span className="truncate font-medium text-fg-editor">{harness?.name || 'Agent'}</span>
      <span className="ml-auto font-mono text-[10px]">
        {mode === 'terminal' ? (oscAgentStatus || terminal.session?.agent_status || terminal.session?.status.type || 'idle') : (snapshot?.status || (runActive ? 'running' : 'chat'))}
      </span>
    </div>
  );

  const overflowCustomContent = harnesses.length > 1 ? (
    <div className="px-1.5 py-1 space-y-1">
      {canSwitchHarness ? (
        <NativeSelect size="sm" className="w-full" aria-label="Coding agent" value={harnessId} onChange={event => setHarnessId(event.target.value)}>
          {harnesses.map(item => <option key={item.id} value={item.id}>{item.name}{item.is_available ? '' : ' · unavailable'}</option>)}
        </NativeSelect>
      ) : (
        <p className="text-[11px] text-fg-muted px-1 py-0.5">
          {harness?.name || 'Agent'} locked while session is active
        </p>
      )}
    </div>
  ) : undefined;

  const composerForm = (
    <form className="wb-agent-composer w-full" onSubmit={event => { event.preventDefault(); void launchRun(); }}>
      <label className="sr-only" htmlFor={'agent-instruction-' + tabId}>Task instruction</label>
      <textarea id={'agent-instruction-' + tabId} value={instruction} onChange={event => setInstruction(event.target.value)} placeholder={`Ask ${harness?.name || 'agent'} to work in ${workspace?.name || 'this workspace'}…`} rows={3} disabled={runActive}
        onKeyDown={event => { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); void launchRun(); } }} />
      <div className="flex flex-wrap items-center gap-2">
        <span className="wb-meta min-w-0 flex-1 truncate" title={currentRunId}>{currentRunId ? 'Run ' + currentRunId.slice(-12) : '⌘ / Ctrl + Enter to start'}</span>
        {runActive ? <button type="button" className="canvas-open-button" disabled={starting || cancelling || !harness?.profile.supports_cancel} onClick={() => void cancelRun()}><Square size={12} />{cancelling ? 'Stopping…' : 'Stop run'}</button>
          : <button type="submit" className="inline-flex items-center gap-1.5 rounded-md bg-workbench-accent text-on-accent px-3 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed transition" disabled={!!unavailable || !instruction.trim() || loading}><Play size={12} />Start task</button>}
      </div>
    </form>
  );

  const hasChatStream = Boolean(snapshot?.text || snapshot?.activities?.length || snapshot?.error || runActive);

  return (
    <ImmersivePane
      error={activeError}
      onRetry={() => { setLoadAttempt(value => value + 1); void terminal.refresh(); }}
      overlayHeader={{
        overlayDimmed: mode === 'terminal' ? terminalRunning : !runActive,
        leading: (
          <span
            role="status"
            title={`${harness?.name || 'Agent'} · ${mode === 'terminal' ? (terminal.busy ? 'Connecting…' : oscAgentStatus || terminal.session?.agent_status || terminal.session?.status.type || 'idle') : (snapshot?.status || (runActive ? 'running' : 'ready'))}`}
            className="inline-flex items-center gap-1.5 pl-1 pr-0.5 text-[11px] font-medium text-fg-editor"
          >
            <span
              className={`size-1.5 rounded-full shrink-0 ${
                mode === 'terminal' && (oscAgentStatus === 'waiting_approval' || terminal.session?.agent_status === 'waiting_approval')
                  ? 'bg-task-blocked animate-pulse'
                  : mode === 'terminal' && (oscAgentStatus === 'error' || terminal.session?.agent_status === 'error')
                    ? 'bg-task-failed'
                    : mode === 'terminal' && (oscAgentStatus === 'working' || terminal.session?.agent_status === 'working')
                      ? 'bg-task-active animate-pulse'
                      : (mode === 'terminal' ? terminalRunning : runActive)
                        ? 'bg-task-active'
                        : (terminal.busy || starting || snapshot?.reconnecting)
                          ? 'bg-task-blocked animate-pulse'
                          : 'bg-fg-subtle'
              }`}
            />
            {harness && getAgentBrandIcon(harness.id, 12, 'shrink-0')}
            <span className="max-w-24 truncate">{harness?.name || 'Agent'}</span>
            {!unavailable && isAcpNative && (
              <span className="rounded bg-workbench-accent/15 px-1 py-0.5 text-[10px] font-mono text-workbench-accent">ACP Live</span>
            )}
            {unavailable && (
              <span className="rounded bg-task-blocked/15 px-1 py-0.5 text-[10px] font-mono text-task-blocked">Offline</span>
            )}
          </span>
        ),
        actions: mode === 'terminal' ? (
          <>
            <button type="button" className="wb-icon-button" title="Switch to Chat UI" aria-label="Switch to Chat UI" onClick={() => setMode('run')}>
              <MessageSquare size={12} />
            </button>
            {terminal.session && (
              <button type="button" className="wb-icon-button" aria-label="Clear agent terminal display" title="Clear display" onClick={() => setClearToken(value => value + 1)}>
                <Eraser size={12} />
              </button>
            )}
            {onOpenTab && (
              <button type="button" className="wb-icon-button" aria-label="Open shell beside agent" title="Split shell beside agent" onClick={() => onOpenTab('terminal', undefined, 'Terminal', 'split', workspaceId)}>
                <Columns2 size={12} />
              </button>
            )}
            {terminalRunning ? (
              <button type="button" className="wb-icon-button text-task-failed" aria-label="Stop agent" title="Stop agent" disabled={terminal.busy} onClick={() => void terminal.stop()}>
                <Square size={11} />
              </button>
            ) : (
              <button type="button" className="wb-icon-button text-task-active" aria-label="Start agent" title="Start agent" disabled={!!unavailable || loading || terminal.busy} onClick={() => void terminal.start()}>
                <Play size={11} />
              </button>
            )}
          </>
        ) : isAcpNative ? null : (
          <button type="button" className="wb-icon-button" title="Switch to Raw PTY" aria-label="Switch to Raw PTY" onClick={() => setMode('terminal')}>
            <Terminal size={12} />
          </button>
        ),
        overflowHeader,
        overflowCustomContent,
        overflow: overflowItems,
      }}
    >
      {mode === 'terminal' ? (
        terminal.session ? (
          <div className="min-h-0 flex-1 overflow-hidden">
            <XTerminalView sessionId={terminal.session.id} visible={isActive} clearToken={clearToken} onSessionTerminated={onExit} onAgentStatusChange={setOscAgentStatus} />
          </div>
        ) : (
          <WorkbenchEmptyState
            title={loading ? 'Finding installed agents…' : terminal.busy ? 'Connecting to agent…' : harness?.name || 'Choose a coding agent'}
            busy={loading || terminal.busy}
            description={unavailable || <>Start an interactive session in <code>{workspace?.path}</code>.</>}
            action={
              !workspace ? (
                <button type="button" className="canvas-open-button" onClick={() => setIsOpenProjectOpen(true)}>
                  Open Project Folder
                </button>
              ) : !harness?.is_available && !loading ? (
                <button type="button" className="canvas-open-button" onClick={() => openSetup('runtimes')}>
                  Open AI &amp; Runtimes Setup
                </button>
              ) : !unavailable && !terminal.busy && !loading ? (
                <button type="button" className="canvas-open-button" onClick={() => void terminal.start()}>
                  <Play size={13} />Start {harness?.name}
                </button>
              ) : undefined
            }
          />
        )
      ) : hasChatStream ? (
        <>
          <div className="wb-agent-output">
            {snapshot?.text ? <MarkdownViewer content={snapshot.text} /> : <WorkbenchEmptyState title="Agent is working…" busy={runActive} description={unavailable || 'Custos records the conversation, Task and Run in the selected workspace.'} />}
            {!!snapshot?.activities.length && <details className="wb-disclosure">
              <summary>{snapshot.activities.length} recorded activities</summary>
              {snapshot.activities.map((activity, index) => <pre key={index} className="wb-code-block">{activity.kind}{'\n'}{JSON.stringify(activity.payload, null, 2)}</pre>)}
            </details>}
            {snapshot?.error && <WorkbenchError message={snapshot.error} />}
            {snapshot?.status === 'completed' && onOpenTab && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border-subtle pt-3">
                <span className="text-[11px] font-medium text-fg-muted">Next step:</span>
                <button
                  type="button"
                  onClick={() => onOpenTab('files', undefined, 'Files & Changes', 'split', workspaceId)}
                  className="rounded-md border border-border-default bg-surface-1 px-2.5 py-1 text-[11px] font-medium text-fg-editor hover:bg-surface-2 transition cursor-pointer"
                >
                  Inspect Diffs &amp; Ship
                </button>
                <button
                  type="button"
                  onClick={() => onOpenTab('evidence', undefined, 'Evidence', 'split', workspaceId)}
                  className="rounded-md border border-border-subtle bg-surface-2 px-2.5 py-1 text-[11px] text-fg-muted hover:text-fg-editor transition cursor-pointer"
                >
                  Open Evidence Ledger
                </button>
              </div>
            )}
          </div>
          {composerForm}
        </>
      ) : (
        <div className="flex flex-1 min-h-0 flex-col items-center justify-center overflow-y-auto p-6">
          <div className="flex w-full max-w-2xl flex-col items-center gap-4">
            <div className="flex items-center gap-2 text-sm font-medium text-fg-editor">
              {harness && getAgentBrandIcon(harness.id, 16, 'shrink-0')}
              <span>{harness?.name || 'Coding Agent'}</span>
            </div>
            <p className="text-center text-xs text-fg-muted max-w-md">
              {unavailable || 'Describe the outcome. Custos records the conversation, Task and Run in the selected workspace.'}
            </p>
            {composerForm}
          </div>
        </div>
      )}
    </ImmersivePane>
  );
}
