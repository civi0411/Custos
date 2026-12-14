import React, { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAppContext } from '@/context/AppContext';
import { type ActiveWorkbench, Toast, ActivityRail, AppTopBar, AppStatusBar, CommandPalette } from '@/components/shell';
import { ContextMenuHost } from '@/components/common/context-menu/ContextMenuHost';
import { DownSidebar, DownSidebarProvider, useDownSidebar } from '@/components/shell/DownSidebar';
import { StageProvider, useStage } from '@/components/stage/StageContext';
import { StageZenOverlay } from '@/components/stage/StageZenOverlay';
import { registerStagePods } from '@/components/workbenches/registerStagePods';
import { isPrimaryMod, isTerminalTarget } from '@/lib/utils';
const SettingsModal = React.lazy(() =>
  import('@/components/modals/settings/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);
const SetupHubModal = React.lazy(() =>
  import('@/components/modals/setup/SetupHubModal').then((m) => ({ default: m.SetupHubModal })),
);
const AccountHubModal = React.lazy(() =>
  import('@/components/modals/account/AccountHubModal').then((m) => ({ default: m.AccountHubModal })),
);
const NewSessionModal = React.lazy(() =>
  import('@/components/modals/NewSessionModal').then((m) => ({ default: m.NewSessionModal })),
);
const OpenProjectModal = React.lazy(() =>
  import('@/components/modals/OpenProjectModal').then((m) => ({ default: m.OpenProjectModal })),
);
const PluginsModal = React.lazy(() =>
  import('@/components/modals/PluginsModal').then((m) => ({ default: m.PluginsModal })),
);
const SkillsModal = React.lazy(() =>
  import('@/components/modals/SkillsModal').then((m) => ({ default: m.SkillsModal })),
);
const HelpModal = React.lazy(() =>
  import('@/components/modals/HelpModal').then((m) => ({ default: m.HelpModal })),
);
const GitHubAuthModal = React.lazy(() =>
  import('@/components/modals/providers/GitHubAuthModal').then((m) => ({ default: m.GitHubAuthModal })),
);

/** Global OS-level shortcuts active across all 3 spatial rooms (/studio, /bots, /dashboard). */
const GlobalShellShortcuts: React.FC<{ onTogglePalette: () => void }> = ({ onTogglePalette }) => {
  const {
    setIsInspectorOpen,
    toggleSidebar,
    setIsOpenProjectOpen,
    setActiveWorkbench,
  } = useAppContext();
  const { isOpen: isDownSidebarOpen, toggle: toggleDownSidebar, close: closeDownSidebar } = useDownSidebar();
  const { toggleZen } = useStage();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]') || isTerminalTarget(e.target)) return;
      if (e.key === 'Escape' && isDownSidebarOpen && !e.defaultPrevented) {
        e.preventDefault();
        closeDownSidebar();
        return;
      }
      const key = e.key.toLowerCase();
      if (isPrimaryMod(e) && e.shiftKey && !e.altKey && (e.code === 'KeyM' || key === 'm')) {
        e.preventDefault();
        toggleZen();
        return;
      }
      if (isPrimaryMod(e) && !e.shiftKey && !e.altKey) {
        if (key === 'k' || key === 'p') {
          e.preventDefault();
          onTogglePalette();
        } else if (key === 'b') {
          e.preventDefault();
          toggleSidebar();
        } else if (key === 'j') {
          e.preventDefault();
          toggleDownSidebar();
        } else if (key === 'o') {
          e.preventDefault();
          setIsOpenProjectOpen(true);
        }
        return;
      }
      if (isPrimaryMod(e) && e.altKey && !e.shiftKey && (e.code === 'KeyB' || key === 'b')) {
        e.preventDefault();
        setIsInspectorOpen((prev) => !prev);
        return;
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey && !isTerminalTarget(e.target)) {
        if (e.code === 'KeyI' || key === 'i') {
          e.preventDefault();
          setIsInspectorOpen((prev) => !prev);
          return;
        }
        const wbByDigit: Record<string, ActiveWorkbench> = {
          Digit1: 'copilot',
          '1': 'copilot',
          Digit2: 'engineering',
          '2': 'engineering',
          Digit3: 'research',
          '3': 'research',
          Digit4: 'quant',
          '4': 'quant',
        };
        const targetWb = wbByDigit[e.code] || wbByDigit[e.key];
        if (targetWb) {
          e.preventDefault();
          if (location.pathname === '/' || location.pathname.startsWith('/studio')) {
            window.dispatchEvent(new CustomEvent('custos:switch-workbench', { detail: { mode: targetWb } }));
          } else {
            setActiveWorkbench(targetWb);
            navigate('/studio');
          }
        }
      }
    };
    const onOpenPalette = () => onTogglePalette();
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('custos:open-command-palette', onOpenPalette);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('custos:open-command-palette', onOpenPalette);
    };
  }, [
    setIsInspectorOpen,
    setIsOpenProjectOpen,
    setActiveWorkbench,
    isDownSidebarOpen,
    toggleDownSidebar,
    closeDownSidebar,
    toggleZen,
    onTogglePalette,
    navigate,
    location.pathname,
  ]);

  return null;
};

/**
 * RootLayout
 * Unified sovereign application shell with fixed left Activity Rail, adaptive workspace, and sovereign titlebar.
 */
export const RootLayout: React.FC = () => {
  const {
    isSettingsOpen,
    setIsSettingsOpen,
    settingsTab,
    isSetupOpen,
    setIsSetupOpen,
    setupTab,
    isAccountOpen,
    setIsAccountOpen,
    accountTab,
    isNewSessionOpen,
    setIsNewSessionOpen,
    isOpenProjectOpen,
    setIsOpenProjectOpen,
    handleProjectOpened,
    isPluginsOpen,
    setIsPluginsOpen,
    isSkillsOpen,
    setIsSkillsOpen,
    isHelpOpen,
    setIsHelpOpen,
    isGitHubAuthOpen,
    setIsGitHubAuthOpen,
    toastMessage,
    showToast,
    activeWorkbench,
    setActiveWorkbench,
    installedWorkbenches,
    setIsSidebarCollapsed,
    openSettings,
    handleCreateNewSession,
    handleCreateChatSession,
  } = useAppContext();
  const navigate = useNavigate();
  const location = useLocation();
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);

  useEffect(() => {
    void registerStagePods(installedWorkbenches);
  }, [installedWorkbenches]);

  const managementOpen = isSettingsOpen || isSetupOpen || isAccountOpen;
  const isStudioRoute = location.pathname === '/' || location.pathname.startsWith('/studio');
  const [helpMounted, setHelpMounted] = useState(false);
  useEffect(() => {
    if (isHelpOpen) setHelpMounted(true);
  }, [isHelpOpen]);

  return (
    <DownSidebarProvider>
      <StageProvider>
        <GlobalShellShortcuts onTogglePalette={() => setIsPaletteOpen((v) => !v)} />
      <div className="bg-surface-0 text-editor-fg font-sans antialiased app-viewport overflow-hidden flex flex-col select-none">
      {/* ── 1. Sovereign Fixed Top Bar Across Top ── */}
      <AppTopBar />

      {/* ── 2. Body: Left Activity Rail + Main Paper Sheet ── */}
      <div className="flex-1 flex flex-row overflow-hidden min-h-0 w-full relative bg-surface-0 pr-1.5 pb-1">
        {/* Seamless Left Activity Rail */}
        <ActivityRail />

        {/* Main work area sits one level above app chrome; its shadow follows the active theme. */}
        <main className="flex-1 flex flex-col overflow-hidden min-w-0 min-h-0 relative bg-canvas rounded-xl border border-border-subtle shadow-[var(--shadow-soft)]">
          {/* Dynamic Route Content */}
          <div hidden={managementOpen} style={{ display: managementOpen ? 'none' : undefined }} className="flex-1 flex flex-col overflow-hidden min-w-0 min-h-0 relative bg-transparent">
            <Outlet />
          </div>
          {!isStudioRoute && <DownSidebar />}
          {isSettingsOpen && (
            <React.Suspense fallback={null}>
              <SettingsModal embedded isOpen initialTab={settingsTab} onClose={() => setIsSettingsOpen(false)} onShowToast={showToast} />
            </React.Suspense>
          )}
          {isSetupOpen && (
            <React.Suspense fallback={null}>
              <SetupHubModal embedded isOpen initialTab={setupTab} onClose={() => setIsSetupOpen(false)} onShowToast={showToast} />
            </React.Suspense>
          )}
          {isAccountOpen && (
            <React.Suspense fallback={null}>
              <AccountHubModal embedded isOpen initialTab={accountTab} onClose={() => setIsAccountOpen(false)} onShowToast={showToast} />
            </React.Suspense>
          )}
        </main>
      </div>

      {/* ── 3. Sovereign Status Bar (RAM, System Used, Quotas, Runs, Status) ── */}
      <AppStatusBar />
      <ContextMenuHost />
      <CommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
        currentMode={activeWorkbench}
        onSwitchMode={(wb) => {
          setActiveWorkbench(wb);
          if (location.pathname !== '/' && !location.pathname.startsWith('/studio')) navigate('/studio');
        }}
        onOpenTab={(id, title, url) => {
          if (location.pathname !== '/' && !location.pathname.startsWith('/studio')) navigate('/studio');
          window.dispatchEvent(new CustomEvent('custos:open-resource-tab', { detail: { id, title, url } }));
        }}
        onNewSession={() => setIsNewSessionOpen(true)}
        onOpenSettings={() => openSettings('general')}
        onOpenWorktrees={() => {
          setActiveWorkbench('engineering');
          setIsSidebarCollapsed(false);
          if (location.pathname !== '/' && !location.pathname.startsWith('/studio')) navigate('/studio');
        }}
      />

      {/* ── Global Modals (Lazy-mounted on demand, preserving session context) ── */}
      {isNewSessionOpen && (
        <React.Suspense fallback={null}>
          <NewSessionModal
            isOpen={true}
            onClose={() => setIsNewSessionOpen(false)}
            onCreateSession={handleCreateNewSession}
            onCreateChat={async (pack) => { await handleCreateChatSession(pack); }}
            activeWorkbench={activeWorkbench}
          />
        </React.Suspense>
      )}

      {isOpenProjectOpen && (
        <React.Suspense fallback={null}>
          <OpenProjectModal
            isOpen={true}
            onClose={() => setIsOpenProjectOpen(false)}
            onProjectOpened={handleProjectOpened}
            onShowToast={showToast}
          />
        </React.Suspense>
      )}

      {isPluginsOpen && (
        <React.Suspense fallback={null}>
          <PluginsModal isOpen={true} onClose={() => setIsPluginsOpen(false)} />
        </React.Suspense>
      )}

      {isSkillsOpen && (
        <React.Suspense fallback={null}>
          <SkillsModal isOpen={true} onClose={() => setIsSkillsOpen(false)} />
        </React.Suspense>
      )}

      {helpMounted && (
        <React.Suspense fallback={null}>
          <HelpModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
        </React.Suspense>
      )}

      {isGitHubAuthOpen && (
        <React.Suspense fallback={null}>
          <GitHubAuthModal isOpen={true} onClose={() => setIsGitHubAuthOpen(false)} />
        </React.Suspense>
      )}

        {/* Floating System Toast */}
        <Toast message={toastMessage} />
        <StageZenOverlay />
        </div>
      </StageProvider>
    </DownSidebarProvider>
  );
};

export default RootLayout;
