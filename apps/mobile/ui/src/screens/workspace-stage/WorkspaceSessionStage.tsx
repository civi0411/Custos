import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  MobileFileEntry,
  MobilePersona,
  MobileSessionSummary,
  MobileTerminalSession,
  MobileWorkbenchId,
  MobileWorkspace,
  PermissionPrompt,
  SessionRunStep,
  ThreadMessage,
} from '@mobile-core/index';
import { useMobileCore } from '../../providers/MobileCoreProvider';
import { WorkbenchOwlImage } from '../../components/MobileBotAvatar';
import { RichMessageBubble, RunStepsDisclosure } from '../../components/RichMessageView';
import { PowerComposer } from '../../components/PowerComposer';
import { MobileSourceControlDrawer } from './MobileSourceControlDrawer';
import { MobileFileExplorerDrawer, MobileTerminalPane } from './MobileTerminalAndFilesDrawer';
import { StageSpatialSidebar, type StageTab } from './StageSpatialSidebar';
import {
  ArrowDownIcon,
  BackIcon,
  CheckIcon,
  GitBranchIcon,
  TerminalIcon,
} from '../../components/MobileIcons';

export const WorkspaceSessionStage: React.FC<{
  workspace: MobileWorkspace | null;
  initialSession?: MobileSessionSummary | null;
  initialWorkbench?: MobileWorkbenchId;
  initialSeedPrompt?: string | null;
  allWorkspaces: MobileWorkspace[];
  onSwitchWorkspace: (ws: MobileWorkspace) => void;
  onExit: () => void;
}> = ({
  workspace,
  initialSession,
  initialWorkbench = 'coding',
  initialSeedPrompt,
  allWorkspaces,
  onSwitchWorkspace,
  onExit,
}) => {
  const { core, palette, liveTick, showToast } = useMobileCore();
  const [tabs, setTabs] = useState<StageTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [runs, setRuns] = useState<SessionRunStep[]>([]);
  const [permissions, setPermissions] = useState<PermissionPrompt[]>([]);
  const [diffCounts, setDiffCounts] = useState<{ add: number; del: number; dirty: number } | null>(null);
  const [personas, setPersonas] = useState<MobilePersona[]>([]);
  const [filesIndex, setFilesIndex] = useState<MobileFileEntry[]>([]);

  const [scOpen, setScOpen] = useState(false);
  const [scInitialTab, setScInitialTab] = useState<'changes' | 'commits' | 'github'>('changes');
  const [filesOpen, setFilesOpen] = useState(false);
  const [insertQuote, setInsertQuote] = useState<string | null>(initialSeedPrompt ?? null);
  const [atTail, setAtTail] = useState(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const headerTouchRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (initialSeedPrompt) setInsertQuote(initialSeedPrompt);
  }, [initialSeedPrompt]);

  const openSourceControl = (initialTab: 'changes' | 'commits' | 'github' = 'changes') => {
    setSidebarOpen(false);
    setScInitialTab(initialTab);
    setScOpen(true);
  };

  // Bootstrap initial tab for this workspace/session
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const wb = initialSession?.workbench ?? initialWorkbench;
      let sid = initialSession?.id ?? '';
      let title = initialSession?.title ?? `${palette.workbenches[wb].label} Chat`;
      if (!sid) {
        const list = await core.sessions.listSessions().catch(() => []);
        const match = workspace
          ? list.find((s) => s.workspaceId === workspace.id) ?? list.find((s) => s.workbench === wb)
          : list.find((s) => s.workbench === wb);
        if (match) {
          sid = match.id;
          title = match.title;
        } else {
          sid = await core.sessions.createSession(wb);
        }
      }
      if (cancelled) return;
      const chatTab: StageTab = {
        kind: 'chat',
        id: `chat-${sid}`,
        sessionId: sid,
        title,
        workbench: wb,
        taskId: initialSession?.taskId,
      };
      const existingTerms: MobileTerminalSession[] = workspace
        ? await core.ops.listTerminals(workspace.id).catch(() => [])
        : [];
      const aliveTerms = existingTerms.filter((t) => t.alive);
      const termTabs: StageTab[] = aliveTerms.map((t, idx) => ({
        kind: 'terminal',
        id: `term-${t.id}`,
        terminalId: t.id,
        title:
          !t.title || t.title === 'Terminal'
            ? aliveTerms.length > 1
              ? `Terminal ${idx + 1}`
              : 'Terminal 1'
            : t.title,
      }));
      setTabs([chatTab, ...termTabs]);
      setActiveTabId(chatTab.id);
    })();
    return () => {
      cancelled = true;
    };
  }, [core.ops, core.sessions, initialSession, initialWorkbench, palette.workbenches, workspace]);

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  // Hydrate messages, runs, inline permissions & git counts
  const refreshActive = useCallback(async () => {
    if (!activeTab) return;
    if (activeTab.kind === 'chat') {
      const [msgs, runList, triage, botList] = await Promise.all([
        core.sessions.loadMessages(activeTab.sessionId).catch(() => []),
        core.sessions.listSessionRuns(activeTab.sessionId).catch(() => []),
        core.triage.loadSnapshot().catch(() => null),
        core.team.listPersonas().catch(() => []),
      ]);
      setMessages(msgs);
      setRuns(runList);
      setPersonas(botList);
      if (triage) setPermissions(triage.permissions);
    }
    if (workspace) {
      void core.sourceControl
        .loadSourceControl(workspace.id)
        .then((s) =>
          setDiffCounts({
            add: s.totalAdditions,
            del: s.totalDeletions,
            dirty: s.staged.length + s.unstaged.length,
          }),
        )
        .catch(() => {});
      void core.sourceControl
        .listFiles(workspace.id)
        .then(setFilesIndex)
        .catch(() => {});
    }
  }, [activeTab, core.sessions, core.sourceControl, core.team, core.triage, workspace]);

  useEffect(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    void refreshActive();
  }, [refreshActive, liveTick]);

  useEffect(() => {
    if (atTail && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, atTail]);

  const spawnNewChatTab = async (wb: MobileWorkbenchId) => {
    try {
      const sid = await core.sessions.createSession(wb);
      const next: StageTab = {
        kind: 'chat',
        id: `chat-${sid}`,
        sessionId: sid,
        title: `New ${palette.workbenches[wb].label} Chat`,
        workbench: wb,
      };
      setTabs((prev) => [next, ...prev]);
      setActiveTabId(next.id);
      setSidebarOpen(false);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  };

  const spawnNewTerminalTab = async () => {
    if (!workspace) {
      showToast('Select a git workspace to spawn a terminal');
      return;
    }
    try {
      const term = await core.ops.spawnTerminal(workspace.id, workspace.path);
      setTabs((prev) => {
        const nextNum = prev.filter((t) => t.kind === 'terminal').length + 1;
        const label =
          !term.title || term.title === 'Terminal' ? `Terminal ${nextNum}` : term.title;
        const next: StageTab = {
          kind: 'terminal',
          id: `term-${term.id}`,
          terminalId: term.id,
          title: label,
        };
        setActiveTabId(next.id);
        return [...prev, next];
      });
      setSidebarOpen(false);
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  };

  const switchWorkbenchInStage = async (wb: MobileWorkbenchId) => {
    const active = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
    if (active && active.kind === 'chat') {
      const lens = wb === 'copilot' ? 'assistant' : wb;
      await core.transport
        .call('v1.sessions.open_in_lens', { session_id: active.sessionId, lens })
        .catch(() => {});
      setTabs((prev) =>
        prev.map((t) => (t.id === active.id && t.kind === 'chat' ? { ...t, workbench: wb } : t)),
      );
      setSidebarOpen(false);
      return;
    }
    const existingChat = tabs.find(
      (t): t is Extract<StageTab, { kind: 'chat' }> => t.kind === 'chat' && t.workbench === wb,
    );
    if (existingChat) {
      setActiveTabId(existingChat.id);
      setSidebarOpen(false);
      return;
    }
    await spawnNewChatTab(wb);
  };

  const activeRun = runs.find((r) => r.status === 'active' || r.status === 'running');
  const currentWb: MobileWorkbenchId =
    activeTab?.kind === 'chat' ? activeTab.workbench : initialWorkbench;
  const wbTheme = palette.workbenches[currentWb];
  const siblingWorkspaces = allWorkspaces.filter((w) => w.id !== workspace?.id).slice(0, 3);

  return (
    <div className="mob-stage-root" data-sidebar={sidebarOpen ? 'open' : 'closed'}>
      <StageSpatialSidebar
        workspace={workspace}
        workbenchLabel={wbTheme.label}
        currentWorkbench={currentWb}
        diffCounts={diffCounts}
        filesCount={filesIndex.length}
        tabs={tabs}
        activeTabId={activeTab?.id ?? ''}
        siblingWorkspaces={siblingWorkspaces}
        onSelectTab={(id) => {
          setActiveTabId(id);
          setSidebarOpen(false);
        }}
        onCloseTab={(t) => {
          if (t.kind === 'terminal') void core.ops.terminateTerminal(t.terminalId);
          const remaining = tabs.filter((x) => x.id !== t.id);
          setTabs(remaining);
          if (t.id === activeTab?.id && remaining[0]) setActiveTabId(remaining[0].id);
        }}
        onSpawnChat={(wb) => void spawnNewChatTab(wb)}
        onSwitchWorkbench={(wb) => void switchWorkbenchInStage(wb)}
        onSpawnTerminal={() => void spawnNewTerminalTab()}
        onOpenSourceControl={() => openSourceControl('changes')}
        onOpenFiles={() => {
          setSidebarOpen(false);
          setFilesOpen(true);
        }}
        onOpenGitHub={() => openSourceControl('github')}
        onSwitchWorkspace={(ws) => {
          setSidebarOpen(false);
          onSwitchWorkspace(ws);
        }}
      />

      {/* Main Session Card */}
      <section className="mob-stage-card">
        {sidebarOpen && (
          <div
            className="mob-stage-peek-shield"
            aria-label="Return to session"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* 52pt Swipeable Session Header with [N] Tab Counter */}
        <header
          className="mob-topbar"
          onTouchStart={(e) => {
            const touch = e.touches[0];
            if (touch) headerTouchRef.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={(e) => {
            const start = headerTouchRef.current;
            headerTouchRef.current = null;
            const touch = e.changedTouches[0];
            if (!start || !touch) return;
            const dx = touch.clientX - start.x;
            if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(touch.clientY - start.y) * 1.4) {
              setSidebarOpen(dx < 0);
            }
          }}
        >
          <button type="button" aria-label="Leave workspace" onClick={onExit} className="mob-icon-btn">
            <BackIcon size={20} />
          </button>

          <div style={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'center', gap: 7 }}>
            {activeTab?.kind === 'terminal' ? <TerminalIcon size={18} color="var(--accent)" /> : <WorkbenchOwlImage workbench={currentWb} size={24} />}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 13.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {activeTab?.title || 'Session'}
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--fg-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {workspace ? `${workspace.name} · ${workspace.branch}` : `${wbTheme.label} Workbench`}
              </div>
            </div>
          </div>

          {workspace && diffCounts && diffCounts.dirty > 0 && (
            <button type="button" aria-label="Open Source Control" onClick={() => openSourceControl('changes')} className="mob-pill" style={{ minHeight: 30, padding: '0 8px' }}>
              <GitBranchIcon size={12} color="var(--accent)" />
              <span className="mob-mono" style={{ fontSize: 11, color: 'var(--task-done)' }}>{diffCounts.dirty}</span>
            </button>
          )}

          {/* [N] Boxed Tab Switcher Button */}
          <button
            type="button"
            aria-label={`Workspace tabs (${tabs.length})`}
            onClick={() => setSidebarOpen((v) => !v)}
            style={{
              position: 'relative', minWidth: 34, height: 34, padding: '0 7px', borderRadius: 9,
              border: '1.8px solid var(--fg-subtle)', background: 'transparent', color: 'var(--fg-editor)',
              fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
            }}
          >
            {tabs.length}
            {permissions.length > 0 && (
              <span style={{ position: 'absolute', top: -5, right: -5, width: 9, height: 9, borderRadius: 999, background: 'var(--task-blocked)' }} />
            )}
          </button>
        </header>

        {/* Active Surface Body */}
        {activeTab?.kind === 'terminal' ? (
          <MobileTerminalPane
            terminalId={activeTab.terminalId}
            workspaceName={workspace?.name || 'Workspace'}
            isActive={!scOpen && !filesOpen && !sidebarOpen}
            onAskAgent={(snippet) => {
              setInsertQuote(snippet);
              const firstChat = tabs.find((t) => t.kind === 'chat');
              if (firstChat) setActiveTabId(firstChat.id);
              else void spawnNewChatTab(currentWb);
            }}
          />
        ) : (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex', flexDirection: 'column' }}>
              <div
                ref={scrollRef}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  setAtTail(el.scrollHeight - el.scrollTop - el.clientHeight < 70);
                }}
                style={{
                  flex: 1,
                  minHeight: 0,
                  overflowY: 'auto',
                  padding: '14px 14px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                }}
              >
                <RunStepsDisclosure runs={runs} />

                {messages.length === 0 ? (
                  <div
                    className="mob-card"
                    style={{ margin: 'auto 0', padding: '26px 16px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}
                  >
                    <WorkbenchOwlImage workbench={currentWb} size={60} />
                    <div style={{ fontSize: 16, fontWeight: 650 }}>
                      {workspace ? `Ready in ${workspace.name}` : `Ready in ${wbTheme.label}`}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--fg-muted)', maxWidth: 260 }}>
                      Ask a question, review diffs, check PRs, or open a terminal.
                    </div>
                  </div>
                ) : (
                  messages.map((m) => (
                    <RichMessageBubble
                      key={m.id}
                      message={m}
                      accentColor={wbTheme.accent}
                      softBg={wbTheme.softBg}
                      onCopied={() => showToast('Copied')}
                    />
                  ))
                )}
              </div>

              {!atTail && (
                <button
                  type="button"
                  aria-label="Scroll to latest"
                  onClick={() => {
                    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
                    setAtTail(true);
                  }}
                  className="mob-btn"
                  style={{
                    position: 'absolute',
                    right: 14,
                    bottom: 12,
                    width: 42,
                    minHeight: 42,
                    borderRadius: 999,
                    padding: 0,
                    boxShadow: '0 6px 18px rgba(0,0,0,0.35)',
                  }}
                >
                  <ArrowDownIcon size={17} />
                </button>
              )}
            </div>

            {/* Inline Docked Permission Prompt Card right above Composer */}
            {permissions.slice(0, 1).map((perm) => (
              <div
                key={perm.requestId}
                style={{
                  margin: '0 10px 6px',
                  padding: '10px 12px',
                  borderRadius: 14,
                  background: 'var(--surface-2)',
                  border: '1px solid var(--task-blocked)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 650, color: 'var(--task-blocked)' }}>
                  Allow {perm.toolName}?
                </div>
                {perm.commandPreview && (
                  <pre className="mob-pre mob-mono" style={{ maxHeight: 80 }}>
                    {perm.commandPreview}
                  </pre>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <button
                    type="button"
                    onClick={async () => {
                      await core.triage.resolvePermission(perm.requestId, true);
                      showToast('Allowed');
                      await refreshActive();
                    }}
                    className="mob-btn mob-btn-primary"
                    style={{ minHeight: 40 }}
                  >
                    <CheckIcon size={14} /> Allow
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await core.triage.resolvePermission(perm.requestId, false);
                      showToast('Denied');
                      await refreshActive();
                    }}
                    className="mob-btn mob-btn-danger"
                    style={{ minHeight: 40 }}
                  >
                    Deny
                  </button>
                </div>
              </div>
            ))}

            {/* Power Thumb-Zone Composer */}
            {activeTab?.kind === 'chat' && (
              <div style={{ padding: '4px 10px calc(8px + env(safe-area-inset-bottom, 0px))', background: 'var(--bg-canvas)' }}>
                <PowerComposer
                  draftKey={`session:${activeTab.sessionId}`}
                  placeholder={`Ask ${wbTheme.label}…`}
                  isRunning={Boolean(activeRun)}
                  canStop={Boolean(activeRun)}
                  onStop={
                    activeRun
                      ? () => {
                          void core.sessions.cancelRun(activeRun.runId).then(() => {
                            showToast('Stopped run');
                            void refreshActive();
                          });
                        }
                      : undefined
                  }
                  mentionBots={personas}
                  mentionFiles={filesIndex}
                  externalInsertText={insertQuote}
                  onConsumedExternalInsert={() => setInsertQuote(null)}
                  onSend={async (payload) => {
                    setMessages((prev) => [
                      ...prev,
                      { id: `local-${Date.now()}`, role: 'user', author: 'You', text: payload.text },
                    ]);
                    if (payload.steer && activeRun) {
                      await core.sessions.steerActiveSession(
                        activeTab.sessionId,
                        activeTab.taskId,
                        payload.text,
                      );
                    } else {
                      await core.sessions.sendMessage({
                        sessionId: activeTab.sessionId,
                        prompt: payload.text,
                        workbench: activeTab.workbench,
                        workspaceId: workspace?.id,
                        taskId: activeTab.taskId,
                        model: payload.model,
                        reasoningEffort: payload.effort,
                        planFirst: payload.planFirst,
                      });
                    }
                    await refreshActive();
                  }}
                />
              </div>
            )}
          </div>
        )}
      </section>

      {scOpen && workspace && (
        <MobileSourceControlDrawer
          workspaceId={workspace.id}
          workspaceName={workspace.name}
          initialTab={scInitialTab}
          onClose={() => setScOpen(false)}
          onAskAgentAboutDiff={(snippet) => setInsertQuote(snippet)}
        />
      )}

      {filesOpen && workspace && (
        <MobileFileExplorerDrawer
          workspaceId={workspace.id}
          workspaceName={workspace.name}
          onClose={() => setFilesOpen(false)}
          onMentionFileInChat={(token) => setInsertQuote(token)}
        />
      )}
    </div>
  );
};
