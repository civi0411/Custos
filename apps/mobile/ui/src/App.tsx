import React, { useCallback, useEffect, useState } from 'react';
import type {
  MobileGroupRoom,
  MobilePersona,
  MobileSessionSummary,
  MobileWorkbenchId,
  MobileWorkspace,
} from '@mobile-core/index';
import { MobileCoreProvider, useMobileCore } from './providers/MobileCoreProvider';
import { PairingSheet } from './components/PairingSheet';
import { MobileAccountSheet } from './components/MobileAccountSheet';
import { NewWorkspaceSheet } from './components/NewWorkspaceSheet';
import {
  ChatIcon,
  ChevronDownIcon,
  CrownIcon,
  FeedIcon,
  MonitorIcon,
  PlusIcon,
  SlidersIcon,
  UserIcon,
} from './components/MobileIcons';
import { FeedScreen } from './screens/FeedScreen';
import { TeamChatStage, TeamScreen, type TeamSelectedTarget } from './screens/TeamScreen';
import { SessionsScreen } from './screens/SessionsScreen';
import { WorkspacesScreen } from './screens/WorkspacesScreen';
import { OpsScreen } from './screens/OpsScreen';
import { WorkspaceSessionStage } from './screens/workspace-stage/WorkspaceSessionStage';

type HomeTab = 'feed' | 'work' | 'sessions' | 'team' | 'ops';

interface ActiveStageState {
  workspace: MobileWorkspace | null;
  session?: MobileSessionSummary | null;
  workbench: MobileWorkbenchId;
  seedPrompt?: string | null;
}

const MobileShell: React.FC = () => {
  const {
    core,
    activeHost,
    connectionState,
    booting,
    toast,
    showToast,
    isWorkbenchEnabled,
    liveTick,
    bumpLiveTick,
  } = useMobileCore();

  const [tab, setTab] = useState<HomeTab>('feed');
  const [visited, setVisited] = useState<ReadonlySet<HomeTab>>(() => new Set(['feed']));
  const [urgentCount, setUrgentCount] = useState(0);
  const [pairingOpen, setPairingOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountInitialTab, setAccountInitialTab] = useState<'account' | 'preferences' | 'usage'>(
    'account',
  );
  const [launcherState, setLauncherState] = useState<{
    open: boolean;
    mode: 'host' | 'github' | 'quick';
  }>({ open: false, mode: 'host' });
  const [githubAvatar, setGithubAvatar] = useState<string | null>(null);

  const [allWorkspaces, setAllWorkspaces] = useState<MobileWorkspace[]>([]);
  const [activeStage, setActiveStage] = useState<ActiveStageState | null>(null);
  const [activeTeamTarget, setActiveTeamTarget] = useState<TeamSelectedTarget | null>(null);

  const loadShellWorkspaces = useCallback(() => {
    if (!activeHost) return;
    void core.work.listWorkspaces().then(setAllWorkspaces).catch(() => {});
  }, [activeHost, core.work]);

  useEffect(() => {
    if (!activeHost || activeStage || (typeof document !== 'undefined' && document.hidden)) return;
    loadShellWorkspaces();
  }, [activeHost, activeStage, loadShellWorkspaces, liveTick]);

  useEffect(() => {
    if (!activeHost) {
      setGithubAvatar(null);
      return;
    }
    void core.setupSettings
      .getGitHubOverview()
      .then((ov) => setGithubAvatar(ov.authenticated ? ov.viewer?.avatar_url || null : null))
      .catch(() => {});
  }, [activeHost, core.setupSettings]);

  // Keep mobile Back gesture inside the app when leaving full-screen stages or sheets
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      if (accountOpen) {
        setAccountOpen(false);
      } else if (launcherState.open) {
        setLauncherState((s) => ({ ...s, open: false }));
      } else if (pairingOpen) {
        setPairingOpen(false);
      } else if (activeStage) {
        setActiveStage(null);
      } else if (activeTeamTarget) {
        setActiveTeamTarget(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [accountOpen, activeStage, activeTeamTarget, launcherState.open, pairingOpen]);

  const pushLayerHistory = () => {
    if (typeof window !== 'undefined') {
      try {
        window.history.pushState({ custosMobileLayer: true }, '');
      } catch {
        // Ignore history restrictions in sandboxed environments
      }
    }
  };

  const openStage = (next: ActiveStageState) => {
    pushLayerHistory();
    setActiveTeamTarget(null);
    if (!isWorkbenchEnabled(next.workbench)) {
      if (next.session) {
        showToast(`${next.workbench} is inactive on host — opening preserved session in Copilot.`);
        setActiveStage({ ...next, workbench: 'copilot' });
        return;
      }
      showToast(
        `${next.workbench} is not installed or enabled on your Desktop host — opening in Copilot.`,
      );
      setActiveStage({ ...next, workbench: 'copilot' });
      return;
    }
    setActiveStage(next);
  };

  const openTeamTarget = (target: TeamSelectedTarget) => {
    pushLayerHistory();
    setActiveStage(null);
    setActiveTeamTarget(target);
  };

  const openAccountHub = (section: 'account' | 'preferences' | 'usage' = 'account') => {
    pushLayerHistory();
    setAccountInitialTab(section);
    setAccountOpen(true);
  };

  const openLauncher = (mode: 'host' | 'github' | 'quick' = 'host') => {
    pushLayerHistory();
    setLauncherState({ open: true, mode });
  };

  const selectTab = (next: HomeTab) => {
    setTab(next);
    setVisited((prev) => (prev.has(next) ? prev : new Set([...prev, next])));
  };

  const statusColor =
    connectionState === 'connected'
      ? 'var(--task-active)'
      : connectionState === 'connecting'
        ? 'var(--task-blocked)'
        : 'var(--fg-muted)';

  // Full-Screen Spatial Workspace Session Stage
  if (activeHost && activeStage) {
    return (
      <div className="mob-shell">
        <WorkspaceSessionStage
          workspace={activeStage.workspace}
          initialSession={activeStage.session}
          initialWorkbench={activeStage.workbench}
          initialSeedPrompt={activeStage.seedPrompt}
          allWorkspaces={allWorkspaces}
          onSwitchWorkspace={(ws) =>
            openStage({ workspace: ws, session: null, workbench: 'coding', seedPrompt: null })
          }
          onExit={() => setActiveStage(null)}
        />
        {toast && (
          <div role="status" className="mob-toast">
            {toast}
          </div>
        )}
      </div>
    );
  }

  // Full-Screen Team Bot / Group Room Chat Stage (eliminates double headers & tabbar keyboard occlusion)
  if (activeHost && activeTeamTarget) {
    return (
      <div className="mob-shell">
        <TeamChatStage
          target={activeTeamTarget}
          onUpdateTarget={setActiveTeamTarget}
          onExit={() => setActiveTeamTarget(null)}
        />
        {toast && (
          <div role="status" className="mob-toast">
            {toast}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mob-shell">
      {/* Seamless Borderless Native Root Header (No Website Navbar Box) */}
      <header className="mob-root-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, flex: 1 }}>
          {tab === 'work' && activeHost ? (
            <button
              type="button"
              aria-label="Switch or pair computer"
              onClick={() => {
                pushLayerHistory();
                setPairingOpen(true);
              }}
              style={{
                border: 0,
                background: 'transparent',
                padding: '2px 0',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                minWidth: 0,
                cursor: 'pointer',
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 999,
                  background: statusColor,
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: 24,
                  fontWeight: 750,
                  letterSpacing: -0.5,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {activeHost.name}
              </span>
              <ChevronDownIcon size={17} color="var(--fg-muted)" />
            </button>
          ) : (
            <>
              {tab === 'feed' && (
                <img
                  src="/assets/custos-owl.png"
                  alt=""
                  draggable={false}
                  style={{ width: 26, height: 26, objectFit: 'contain', flexShrink: 0 }}
                />
              )}
              <span
                style={{
                  fontSize: 24,
                  fontWeight: 750,
                  letterSpacing: -0.5,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {!activeHost
                  ? 'Connect'
                  : tab === 'feed'
                    ? 'Home'
                    : tab === 'sessions'
                      ? 'Sessions'
                      : tab === 'team'
                        ? 'Team'
                        : 'Ops'}
              </span>
            </>
          )}
        </div>

        <button
          type="button"
          aria-label="Account and Settings"
          onClick={() => openAccountHub('account')}
          className="mob-icon-btn"
        >
          {githubAvatar ? (
            <img
              src={githubAvatar}
              alt="Account"
              style={{
                width: 30,
                height: 30,
                borderRadius: 999,
                objectFit: 'cover',
                border: '0.5px solid var(--border-default)',
              }}
            />
          ) : (
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: 999,
                background: 'var(--surface-2)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <UserIcon size={16} color="var(--fg-editor)" />
            </span>
          )}
        </button>
      </header>

      {/* Keep-Alive Tab Views */}
      {booting ? (
        <div
          className="mob-content"
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10 }}
        >
          <img src="/assets/custos-owl.png" alt="" style={{ width: 54, height: 54, objectFit: 'contain' }} />
          <div style={{ fontSize: 13, color: 'var(--fg-muted)' }}>Connecting…</div>
        </div>
      ) : !activeHost ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <PairingSheet open fullScreen />
        </div>
      ) : (
        <main style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {visited.has('feed') && (
            <div
              data-tab-panel="feed"
              hidden={tab !== 'feed'}
              style={{ display: tab === 'feed' ? 'flex' : 'none', flexDirection: 'column', height: '100%', minHeight: 0 }}
            >
              <FeedScreen
                isActive={tab === 'feed'}
                onOpenWorkspace={(ws, wb, seedPrompt) =>
                  openStage({ workspace: ws, session: null, workbench: wb ?? 'coding', seedPrompt })
                }
                onOpenSession={(s) =>
                  openStage({
                    workspace: allWorkspaces.find((w) => w.id === s.workspaceId) ?? allWorkspaces[0] ?? null,
                    session: s,
                    workbench: s.workbench,
                  })
                }
                onOpenPersona={(persona: MobilePersona) => openTeamTarget({ kind: 'persona', persona })}
                onOpenLauncher={openLauncher}
                onJumpTab={selectTab}
                onUrgentCountChange={setUrgentCount}
              />
            </div>
          )}

          {visited.has('work') && (
            <div
              data-tab-panel="work"
              hidden={tab !== 'work'}
              style={{ display: tab === 'work' ? 'flex' : 'none', flexDirection: 'column', height: '100%', minHeight: 0 }}
            >
              <WorkspacesScreen
                isActive={tab === 'work'}
                onOpenWorkspace={(ws, wb, seedPrompt) =>
                  openStage({ workspace: ws, session: null, workbench: wb ?? 'coding', seedPrompt })
                }
                onStartTaskSession={(s) =>
                  openStage({
                    workspace: allWorkspaces.find((w) => w.id === s.workspaceId) ?? allWorkspaces[0] ?? null,
                    session: s,
                    workbench: s.workbench,
                  })
                }
                onOpenLauncher={openLauncher}
                onOpenAccount={() => openAccountHub('account')}
              />
            </div>
          )}

          {visited.has('sessions') && (
            <div
              data-tab-panel="sessions"
              hidden={tab !== 'sessions'}
              style={{ display: tab === 'sessions' ? 'flex' : 'none', flexDirection: 'column', height: '100%', minHeight: 0 }}
            >
              <SessionsScreen
                isActive={tab === 'sessions'}
                workspaces={allWorkspaces}
                onOpenSession={(s) =>
                  openStage({
                    workspace: allWorkspaces.find((w) => w.id === s.workspaceId) ?? allWorkspaces[0] ?? null,
                    session: s,
                    workbench: s.workbench,
                  })
                }
                onOpenLauncher={() => openLauncher('quick')}
              />
            </div>
          )}

          {visited.has('team') && (
            <div
              data-tab-panel="team"
              hidden={tab !== 'team'}
              style={{ display: tab === 'team' ? 'flex' : 'none', flexDirection: 'column', height: '100%', minHeight: 0 }}
            >
              <TeamScreen
                isActive={tab === 'team'}
                onSelectPersona={(persona: MobilePersona) => openTeamTarget({ kind: 'persona', persona })}
                onSelectRoom={(room: MobileGroupRoom) => openTeamTarget({ kind: 'room', room })}
              />
            </div>
          )}

          {visited.has('ops') && (
            <div
              data-tab-panel="ops"
              hidden={tab !== 'ops'}
              style={{ display: tab === 'ops' ? 'flex' : 'none', flexDirection: 'column', height: '100%', minHeight: 0 }}
            >
              <OpsScreen isActive={tab === 'ops'} />
            </div>
          )}

          {/* Thumb-Zone Circular FAB on Home */}
          {tab === 'feed' && (
            <button
              type="button"
              aria-label="Open workspace or clone GitHub"
              onClick={() => openLauncher('host')}
              className="mob-fab"
            >
              <PlusIcon size={24} />
            </button>
          )}
        </main>
      )}

      {/* Native Hairline 5-Tab Bar: Home | Host | Sessions | Team | Ops */}
      {activeHost && (
        <nav className="mob-tabbar" aria-label="Primary navigation">
          <button type="button" className="mob-tab-btn" data-active={tab === 'feed'} onClick={() => selectTab('feed')}>
            <span className="mob-tab-icon"><FeedIcon size={21} /></span>
            <span>Home</span>
          </button>

          <button type="button" className="mob-tab-btn" data-active={tab === 'work'} onClick={() => selectTab('work')}>
            <span className="mob-tab-icon"><MonitorIcon size={21} /></span>
            <span>Host</span>
          </button>

          <button type="button" className="mob-tab-btn" data-active={tab === 'sessions'} onClick={() => selectTab('sessions')}>
            <span className="mob-tab-icon"><ChatIcon size={21} /></span>
            <span>Sessions</span>
          </button>

          <button type="button" className="mob-tab-btn" data-active={tab === 'team'} onClick={() => selectTab('team')}>
            <span className="mob-tab-icon"><CrownIcon size={21} /></span>
            <span>Team</span>
          </button>

          <button type="button" className="mob-tab-btn" data-active={tab === 'ops'} onClick={() => selectTab('ops')}>
            <span className="mob-tab-icon">
              <SlidersIcon size={21} />
              {urgentCount > 0 && (
                <span className="mob-tab-badge">{urgentCount > 9 ? '9+' : urgentCount}</span>
              )}
            </span>
            <span>Ops</span>
          </button>
        </nav>
      )}

      {toast && (
        <div role="status" className="mob-toast">
          {toast}
        </div>
      )}

      <PairingSheet open={pairingOpen} onClose={() => setPairingOpen(false)} />

      <MobileAccountSheet
        open={accountOpen}
        initialTab={accountInitialTab}
        onClose={() => setAccountOpen(false)}
        onOpenPairing={() => setPairingOpen(true)}
      />

      <NewWorkspaceSheet
        open={launcherState.open}
        initialMode={launcherState.mode}
        workspaces={allWorkspaces}
        onClose={() => setLauncherState((s) => ({ ...s, open: false }))}
        onOpenWorkspace={(ws, wb, seedPrompt) =>
          openStage({ workspace: ws, session: null, workbench: wb ?? 'coding', seedPrompt })
        }
        onLaunchStandalone={(wb) =>
          openStage({
            workspace: wb === 'coding' ? allWorkspaces[0] ?? null : null,
            session: null,
            workbench: wb,
          })
        }
        onWorkspacesChanged={() => {
          loadShellWorkspaces();
          bumpLiveTick();
        }}
      />
    </div>
  );
};

export const App: React.FC = () => (
  <MobileCoreProvider>
    <MobileShell />
  </MobileCoreProvider>
);

export default App;
