import React, { useEffect, useState } from 'react';
import type {
  MobileSessionSummary,
  MobileWorkbenchId,
  MobileWorkspace,
} from '@mobile-core/index';
import { MobileCoreProvider, useMobileCore } from './providers/MobileCoreProvider';
import { PairingSheet } from './components/PairingSheet';
import {
  ChatIcon,
  CrownIcon,
  FeedIcon,
  MoonIcon,
  SlidersIcon,
  SunIcon,
  WorkIcon,
} from './components/MobileIcons';
import { FeedScreen } from './screens/FeedScreen';
import { TeamScreen } from './screens/TeamScreen';
import { SessionsScreen } from './screens/SessionsScreen';
import { WorkspacesScreen } from './screens/WorkspacesScreen';
import { OpsScreen } from './screens/OpsScreen';
import { WorkspaceSessionStage } from './screens/workspace-stage/WorkspaceSessionStage';

type HomeTab = 'feed' | 'team' | 'sessions' | 'work' | 'ops';

interface ActiveStageState {
  workspace: MobileWorkspace | null;
  session?: MobileSessionSummary | null;
  workbench: MobileWorkbenchId;
}

const MobileShell: React.FC = () => {
  const { core, activeHost, connectionState, booting, theme, toggleTheme, toast, liveTick } =
    useMobileCore();

  const [tab, setTab] = useState<HomeTab>('feed');
  // Keep-Alive Tabs: mount on first visit and preserve scroll & drafts
  const [visited, setVisited] = useState<ReadonlySet<HomeTab>>(() => new Set(['feed']));
  const [urgentCount, setUrgentCount] = useState(0);
  const [pairingOpen, setPairingOpen] = useState(false);

  const [allWorkspaces, setAllWorkspaces] = useState<MobileWorkspace[]>([]);
  const [activeStage, setActiveStage] = useState<ActiveStageState | null>(null);

  useEffect(() => {
    if (!activeHost || activeStage || (typeof document !== 'undefined' && document.hidden)) return;
    void core.work.listWorkspaces().then(setAllWorkspaces).catch(() => {});
  }, [activeHost, activeStage, core.work, liveTick]);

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

  // Full-Screen Spatial Workspace Session Stage ([N] Card-Shrink Drawer + Terminal + Git)
  if (activeHost && activeStage) {
    return (
      <div className="mob-shell">
        <WorkspaceSessionStage
          workspace={activeStage.workspace}
          initialSession={activeStage.session}
          initialWorkbench={activeStage.workbench}
          allWorkspaces={allWorkspaces}
          onSwitchWorkspace={(ws) =>
            setActiveStage({ workspace: ws, session: null, workbench: 'coding' })
          }
          onExit={() => setActiveStage(null)}
        />
        {toast && (
          <div
            role="status"
            style={{
              position: 'fixed',
              bottom: 72,
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 80,
              background: 'var(--surface-3)',
              border: '1px solid var(--border-strong)',
              color: 'var(--fg-editor)',
              padding: '8px 14px',
              borderRadius: 999,
              fontSize: 12.5,
              fontWeight: 500,
              boxShadow: '0 6px 20px rgba(0,0,0,0.35)',
            }}
          >
            {toast}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mob-shell">
      {/* Top Bar: Custos Snowy Owl icon only (zero duplicate wordmark), Host Switcher pill, Theme toggle */}
      <header className="mob-topbar">
        <button
          type="button"
          aria-label="Home"
          onClick={() => selectTab('feed')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: 0,
            background: 'transparent',
            padding: 2,
            cursor: 'pointer',
          }}
        >
          <img
            src="/assets/custos-owl.png"
            alt=""
            draggable={false}
            style={{ width: 28, height: 28, objectFit: 'contain' }}
          />
        </button>

        <button
          type="button"
          aria-label="Switch or pair computer"
          onClick={() => setPairingOpen(true)}
          className="mob-pill"
          style={{
            maxWidth: 215,
            background: 'var(--surface-1)',
            borderColor: 'var(--border-default)',
            color: 'var(--fg-editor)',
            padding: '5px 11px',
          }}
        >
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: 999,
              background: statusColor,
              flexShrink: 0,
            }}
          />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {activeHost ? activeHost.name : 'Connect Computer'}
          </span>
        </button>

        <button
          type="button"
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          onClick={toggleTheme}
          className="mob-btn"
          style={{ minHeight: 34, width: 34, padding: 0, borderRadius: 10 }}
        >
          {theme === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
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
        <PairingSheet open fullScreen />
      ) : (
        <main style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
          {visited.has('feed') && (
            <div data-tab-panel="feed" hidden={tab !== 'feed'} style={{ display: tab === 'feed' ? 'block' : 'none', height: '100%' }}>
              <FeedScreen
                isActive={tab === 'feed'}
                onOpenWorkspace={(ws) =>
                  setActiveStage({ workspace: ws, session: null, workbench: 'coding' })
                }
                onOpenSession={(s) =>
                  setActiveStage({
                    workspace: allWorkspaces.find((w) => w.id === s.workspaceId) ?? allWorkspaces[0] ?? null,
                    session: s,
                    workbench: s.workbench,
                  })
                }
                onLaunchNewSession={(wb) =>
                  setActiveStage({
                    workspace: wb === 'coding' ? allWorkspaces[0] ?? null : null,
                    session: null,
                    workbench: wb,
                  })
                }
                onJumpTab={selectTab}
                onUrgentCountChange={setUrgentCount}
              />
            </div>
          )}

          {visited.has('team') && (
            <div data-tab-panel="team" hidden={tab !== 'team'} style={{ display: tab === 'team' ? 'block' : 'none', height: '100%' }}>
              <TeamScreen isActive={tab === 'team'} />
            </div>
          )}

          {visited.has('sessions') && (
            <div data-tab-panel="sessions" hidden={tab !== 'sessions'} style={{ display: tab === 'sessions' ? 'block' : 'none', height: '100%' }}>
              <SessionsScreen
                isActive={tab === 'sessions'}
                onOpenSession={(s) =>
                  setActiveStage({
                    workspace: allWorkspaces.find((w) => w.id === s.workspaceId) ?? allWorkspaces[0] ?? null,
                    session: s,
                    workbench: s.workbench,
                  })
                }
                onLaunchNewSession={(wb) =>
                  setActiveStage({
                    workspace: wb === 'coding' ? allWorkspaces[0] ?? null : null,
                    session: null,
                    workbench: wb,
                  })
                }
              />
            </div>
          )}

          {visited.has('work') && (
            <div data-tab-panel="work" hidden={tab !== 'work'} style={{ display: tab === 'work' ? 'block' : 'none', height: '100%' }}>
              <WorkspacesScreen
                isActive={tab === 'work'}
                onOpenWorkspace={(ws) =>
                  setActiveStage({ workspace: ws, session: null, workbench: 'coding' })
                }
                onStartTaskSession={(s) =>
                  setActiveStage({
                    workspace: allWorkspaces.find((w) => w.id === s.workspaceId) ?? allWorkspaces[0] ?? null,
                    session: s,
                    workbench: s.workbench,
                  })
                }
              />
            </div>
          )}

          {visited.has('ops') && (
            <div data-tab-panel="ops" hidden={tab !== 'ops'} style={{ display: tab === 'ops' ? 'block' : 'none', height: '100%' }}>
              <OpsScreen isActive={tab === 'ops'} />
            </div>
          )}
        </main>
      )}

      {/* 5-Tab Cross-Host Command Bar */}
      {activeHost && (
        <nav className="mob-tabbar" aria-label="Primary navigation">
          <button
            type="button"
            className="mob-tab-btn"
            data-active={tab === 'feed'}
            onClick={() => selectTab('feed')}
          >
            <FeedIcon size={18} />
            <span>Feed</span>
          </button>

          <button
            type="button"
            className="mob-tab-btn"
            data-active={tab === 'team'}
            onClick={() => selectTab('team')}
          >
            <CrownIcon size={18} />
            <span>Team</span>
          </button>

          <button
            type="button"
            className="mob-tab-btn"
            data-active={tab === 'sessions'}
            onClick={() => selectTab('sessions')}
          >
            <ChatIcon size={18} />
            <span>Sessions</span>
          </button>

          <button
            type="button"
            className="mob-tab-btn"
            data-active={tab === 'work'}
            onClick={() => selectTab('work')}
          >
            <WorkIcon size={18} />
            <span>Work</span>
          </button>

          <button
            type="button"
            className="mob-tab-btn"
            data-active={tab === 'ops'}
            onClick={() => selectTab('ops')}
          >
            <SlidersIcon size={18} />
            <span>Ops</span>
            {urgentCount > 0 && (
              <span
                style={{
                  position: 'absolute',
                  top: 3,
                  right: '20%',
                  minWidth: 15,
                  height: 15,
                  padding: '0 4px',
                  borderRadius: 999,
                  background: 'var(--task-blocked)',
                  color: '#141413',
                  fontSize: 9.5,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {urgentCount > 9 ? '9+' : urgentCount}
              </span>
            )}
          </button>
        </nav>
      )}

      {toast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: 74,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 70,
            background: 'var(--surface-3)',
            border: '1px solid var(--border-strong)',
            color: 'var(--fg-editor)',
            padding: '8px 14px',
            borderRadius: 999,
            fontSize: 12.5,
            fontWeight: 500,
            boxShadow: '0 6px 20px rgba(0,0,0,0.35)',
          }}
        >
          {toast}
        </div>
      )}

      <PairingSheet open={pairingOpen} onClose={() => setPairingOpen(false)} />
    </div>
  );
};

export const App: React.FC = () => (
  <MobileCoreProvider>
    <MobileShell />
  </MobileCoreProvider>
);

export default App;
