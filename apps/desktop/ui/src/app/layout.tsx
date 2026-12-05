import React, { useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { useAppContext } from '@/context/AppContext';
import { Toast, ActivityRail, AppTopBar, AppStatusBar } from '@/components/shell';
import { ContextMenuHost } from '@/components/common/context-menu/ContextMenuHost';
import { DownSidebar, DownSidebarProvider, useDownSidebar } from '@/components/shell/DownSidebar';
import {
  SettingsModal,
  NewSessionModal,
  OpenProjectModal,
  PluginsModal,
  SkillsModal,
  HelpModal,
  GitHubAuthModal,
  WorkbenchLibraryModal,
} from '@/components/modals';

/** Global OS-level shortcuts active across all 3 spatial rooms (/studio, /bots, /dashboard). */
const GlobalShellShortcuts: React.FC = () => {
  const { setIsInspectorOpen } = useAppContext();
  const { toggle: toggleDownSidebar } = useDownSidebar();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.querySelector('[aria-modal="true"]')) return;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        toggleDownSidebar();
      } else if (e.altKey && !e.metaKey && !e.ctrlKey && (e.code === 'KeyI' || e.key.toLowerCase() === 'i')) {
        const target = e.target as HTMLElement | null;
        const isEditable = Boolean(
          target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable || target.closest('.xterm'))
        );
        if (isEditable) return;
        e.preventDefault();
        setIsInspectorOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setIsInspectorOpen, toggleDownSidebar]);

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
    handleCreateNewSession,
    handleCreateChatSession,
    isResizingColumn,
  } = useAppContext();

  const managementOpen = isSettingsOpen;

  return (
    <DownSidebarProvider>
      <GlobalShellShortcuts />
      <div className={`bg-surface-0 text-editor-fg font-sans antialiased app-viewport overflow-hidden flex flex-col h-screen w-screen ${isResizingColumn ? 'select-none cursor-col-resize' : 'select-none'}`}>
      {/* ── 1. Sovereign Fixed Top Bar Across Top ── */}
      <AppTopBar />

      {/* ── Active Dragging Overlay to prevent iframes/canvases/editors from stealing mouse events ── */}
      {isResizingColumn && (
        <div
          className="fixed inset-0 z-[99999] cursor-col-resize select-none bg-transparent"
          style={{ pointerEvents: 'auto' }}
        />
      )}

      {/* ── 2. Body: Left Activity Rail + Main Paper Sheet ── */}
      <div className="flex-1 flex flex-row overflow-hidden min-h-0 w-full relative bg-surface-0 pr-1.5 pb-1">
        {/* Seamless Left Activity Rail */}
        <ActivityRail />

        {/* Main work area sits one level above app chrome; its shadow follows the active theme. */}
        <main className="flex-1 flex flex-col overflow-hidden min-w-0 min-h-0 relative bg-canvas rounded-lg border border-border-subtle shadow-[var(--shadow-soft)]">
          {/* Dynamic Route Content */}
          <div hidden={managementOpen} style={{ display: managementOpen ? 'none' : undefined }} className="flex-1 flex flex-col overflow-hidden min-w-0 min-h-0 relative bg-transparent">
            <Outlet />
          </div>
          <DownSidebar />
          {isSettingsOpen && <SettingsModal embedded isOpen initialTab={settingsTab} onClose={() => setIsSettingsOpen(false)} onShowToast={showToast} />}
        </main>
      </div>

      {/* ── 3. Sovereign Status Bar (RAM, System Used, Quotas, Runs, Status) ── */}
      <AppStatusBar />
      <ContextMenuHost />

      {/* ── Global Modals (Preserves session context without full-page navigation) ── */}
      <NewSessionModal
        isOpen={isNewSessionOpen}
        onClose={() => setIsNewSessionOpen(false)}
        onCreateSession={handleCreateNewSession}
        onCreateChat={async (pack) => { await handleCreateChatSession(pack); }}
        activeWorkbench={activeWorkbench}
      />

      <OpenProjectModal
        isOpen={isOpenProjectOpen}
        onClose={() => setIsOpenProjectOpen(false)}
        onProjectOpened={handleProjectOpened}
        onShowToast={showToast}
      />

      <PluginsModal
        isOpen={isPluginsOpen}
        onClose={() => setIsPluginsOpen(false)}
      />

      <SkillsModal
        isOpen={isSkillsOpen}
        onClose={() => setIsSkillsOpen(false)}
      />

      <HelpModal
        isOpen={isHelpOpen}
        onClose={() => setIsHelpOpen(false)}
      />

      <GitHubAuthModal
        isOpen={isGitHubAuthOpen}
        onClose={() => setIsGitHubAuthOpen(false)}
      />

      <WorkbenchLibraryModal />

      {/* Floating System Toast */}
      <Toast message={toastMessage} />
      </div>
    </DownSidebarProvider>
  );
};

export default RootLayout;
