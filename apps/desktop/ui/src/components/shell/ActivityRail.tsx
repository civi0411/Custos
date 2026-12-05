import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FolderTree, Activity, Plug, Settings, UserRound, Crown } from 'lucide-react';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { useAppContext } from '@/context/AppContext';
import { useGovernance } from '@/context/GovernanceContext';
import { UserProfileMenu } from './UserProfileMenu';

/** Shared application navigation; drives primary sidebar and core studio workspace. */
export const ActivityRail: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const app = useAppContext();
  const { botEscalations } = useGovernance();
  const [accountOpen, setAccountOpen] = useState(false);
  const studio = location.pathname === '/' || location.pathname === '/studio' || location.pathname.startsWith('/studio/');
  const lastWorkingRoute = useRef('/studio');

  useEffect(() => {
    if (studio) lastWorkingRoute.current = `${location.pathname === '/' ? '/studio' : location.pathname}${location.search}`;
  }, [studio, location.pathname, location.search]);

  const closeManagement = () => {
    app.setIsSettingsOpen(false);
    app.setIsAiSetupOpen(false);
    app.setIsPluginsOpen(false);
    app.setIsSkillsOpen(false);
    app.setIsHelpOpen(false);
    setAccountOpen(false);
  };

  const handleOpenExplorer = () => {
    const alreadyFocused = studio && !managementOpen;
    closeManagement();
    if (!studio) {
      navigate(lastWorkingRoute.current);
    }
    app.setIsRecentActivityOpen(false);
    if (alreadyFocused) {
      app.toggleSidebar();
    } else if (app.isSidebarCollapsed) {
      app.setIsSidebarCollapsed(false);
    }
  };

  const handleOpenSupervision = () => {
    closeManagement();
    navigate('/dashboard');
  };

  const handleOpenBoss = () => {
    closeManagement();
    navigate(buildBossRoomRoute({ personaId: 'boss' }));
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Use Ctrl+1/2/3 for Room switching so Cmd+1..9 remains dedicated to Studio canvas tabs.
      if (!e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === '1') {
        e.preventDefault();
        closeManagement();
        navigate('/studio');
      } else if (e.key === '2') {
        e.preventDefault();
        closeManagement();
        navigate(buildBossRoomRoute({ personaId: 'boss' }));
      } else if (e.key === '3') {
        e.preventDefault();
        closeManagement();
        navigate('/dashboard');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, app.setIsSettingsOpen, app.setIsAiSetupOpen]);

  const managementOpen = app.isSettingsOpen || app.isAiSetupOpen;
  const connectionsOpen = app.isSettingsOpen && ['cloud', 'connections', 'providers', 'local', 'runtime', 'tools', 'plugins', 'skills'].includes(app.settingsTab);
  const activeBossTab = location.pathname.startsWith('/bots') && !managementOpen;

  const button = (label: string, Icon: React.ElementType, action: () => void, active = false) => (
    <button
      key={label}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={action}
      className={`flex size-9 items-center justify-center rounded-lg transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-border-focus)] ${
        active
          ? 'bg-surface-2/75 text-fg-editor backdrop-blur-sm ring-1 ring-inset ring-border-subtle/70'
          : 'text-fg-muted hover:bg-surface-2/50 hover:text-fg-editor'
      }`}
    >
      <Icon size={18} strokeWidth={1.8} />
    </button>
  );

  return (
    <aside
      aria-label="Application navigation"
      className="flex w-12 shrink-0 flex-col items-center justify-between bg-surface-0 py-3 z-30 select-none"
    >
      <nav aria-label="Work" className="flex flex-col items-center gap-2">
        {button('Workspaces (⌃1)', FolderTree, handleOpenExplorer, studio && !managementOpen && !app.isSidebarCollapsed)}
        <div className="relative">
          {button('Team (⌃2)', Crown, handleOpenBoss, activeBossTab)}
          {botEscalations.length > 0 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-1 top-1 size-2 rounded-full bg-task-blocked ring-2 ring-surface-0"
            />
          )}
        </div>
        {button('Supervision (⌃3)', Activity, handleOpenSupervision, location.pathname.startsWith('/dashboard') && !managementOpen)}
      </nav>
      <nav aria-label="Application preferences and account" className="flex flex-col items-center gap-2">
        {button('Connections & Tools', Plug, () => app.openAiSetup('cloud'), connectionsOpen)}
        {button('Settings', Settings, () => app.openSettings('general'), app.isSettingsOpen && !connectionsOpen)}
        {button('Account', UserRound, () => setAccountOpen((prev) => !prev), accountOpen)}
      </nav>
      <UserProfileMenu isOpen={accountOpen} onClose={() => setAccountOpen(false)} />
    </aside>
  );
};
