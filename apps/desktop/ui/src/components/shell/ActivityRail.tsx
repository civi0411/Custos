import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FolderTree, Activity, Settings, UserRound, Crown, Compass } from 'lucide-react';
import { buildBossRoomRoute } from '@/architecture/bossNavigation';
import { formatKeyCombo, isEditableOrTerminalTarget } from '@/lib/utils';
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
    app.setIsAccountOpen(false);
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
      if (document.querySelector('[aria-modal="true"]') || isEditableOrTerminalTarget(e.target)) {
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
  }, [navigate, app.setIsSettingsOpen, app.setIsAiSetupOpen, app.setIsAccountOpen]);

  const managementOpen = app.isSettingsOpen || app.isAiSetupOpen || app.isAccountOpen;
  const activeBossTab = location.pathname.startsWith('/bots') && !managementOpen;

  const button = (label: string, Icon: React.ElementType, action: () => void, active = false, hasDot = false) => (
    <button
      key={label}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={action}
      style={
        hasDot
          ? {
              WebkitMaskImage:
                'radial-gradient(circle at calc(100% - 6px) 6px, transparent 5.5px, #000 6px)',
              maskImage:
                'radial-gradient(circle at calc(100% - 6px) 6px, transparent 5.5px, #000 6px)',
            }
          : undefined
      }
      className={`flex size-9 items-center justify-center rounded-xl transition cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-border-focus)] ${
        active
          ? 'bg-surface-2/90 text-fg-editor shadow-xs ring-1 ring-inset ring-border-subtle/80'
          : 'text-fg-muted [&>svg]:opacity-75 hover:[&>svg]:opacity-100 hover:bg-surface-2/55 hover:text-fg-editor'
      }`}
    >
      <Icon size={17} strokeWidth={1.8} />
    </button>
  );

  return (
    <aside
      aria-label="Application navigation"
      className="flex w-12 shrink-0 flex-col items-center justify-between border-r border-border-subtle/80 bg-surface-0 py-3 z-30 select-none"
    >
      <nav aria-label="Work" className="flex flex-col items-center gap-1.5">
        {button(`Workspaces (${formatKeyCombo({ ctrl: true, key: '1' })})`, FolderTree, handleOpenExplorer, studio && !managementOpen && !app.isSidebarCollapsed)}
        <div className="relative">
          {button(`Team (${formatKeyCombo({ ctrl: true, key: '2' })})`, Crown, handleOpenBoss, activeBossTab, botEscalations.length > 0)}
          {botEscalations.length > 0 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-1 top-1 size-2 rounded-full bg-task-blocked"
            />
          )}
        </div>
        {button(`Activity (${formatKeyCombo({ ctrl: true, key: '3' })})`, Activity, handleOpenSupervision, location.pathname.startsWith('/dashboard') && !managementOpen)}
      </nav>
      <nav aria-label="Application preferences and account" className="flex flex-col items-center gap-1.5">
        {button(
          `Setup (${formatKeyCombo({ ctrlOrCmd: true, shift: true, key: ',' })})`,
          Compass,
          () => (app.isSetupOpen ? app.setIsAiSetupOpen(false) : app.openSetup('overview')),
          app.isSetupOpen
        )}
        {button(
          `Settings (${formatKeyCombo({ ctrlOrCmd: true, key: ',' })})`,
          Settings,
          () => (app.isSettingsOpen ? app.setIsSettingsOpen(false) : app.openSettings('general')),
          app.isSettingsOpen
        )}
        <div className="relative">
          {button(
            'Account',
            UserRound,
            () => setAccountOpen((prev) => !prev),
            accountOpen || app.isAccountOpen,
            Boolean(app.userProfile?.isAuthenticated)
          )}
          {app.userProfile?.isAuthenticated && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-1 top-1 size-2 rounded-full bg-task-active"
            />
          )}
        </div>
      </nav>
      <UserProfileMenu isOpen={accountOpen} onClose={() => setAccountOpen(false)} />
    </aside>
  );
};
