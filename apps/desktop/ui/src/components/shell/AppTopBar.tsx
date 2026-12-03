import { getCurrentWindow } from '@tauri-apps/api/window';
import React, { useState, useEffect, useCallback } from 'react';
import {
  PanelLeft,
  PanelLeftClose,
  PanelRight,
  PanelBottom,
  Search,
  Minus,
  Square,
  Copy,
  X,
  Plus,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { isMacOS, formatKeyCombo } from '@/lib/utils';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { useAppContext } from '@/context/AppContext';
import { ActionIcon } from '@/components/common/ActionIcon';
import { useDownSidebar } from '@/components/shell/DownSidebar';
import { getActiveContributions, BUILTIN_CONTRIBUTIONS } from '@/components/workbenches/registry';
import { NotificationInbox } from '@/components/shell/NotificationInbox';

export const AppTopBar: React.FC = () => {
  const isMac = isMacOS();

  const {
    isSidebarCollapsed,
    toggleSidebar,
    isInspectorOpen,
    toggleInspector,
    activeWorkbench,
    setActiveWorkbench,
    installedWorkbenches,
    setIsWorkbenchLibraryOpen,
    currentProject,
    activeWorkspace,
    setIsOpenProjectOpen: _setIsOpenProjectOpen,
    setIsSettingsOpen,
    setIsAiSetupOpen,
    resourceTabs,
  } = useAppContext();

  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const [routeHistory, setRouteHistory] = useState(() => ({ keys: [location.key], index: 0 }));
  const { isOpen: isDownSidebarOpen, toggle: toggleDownSidebar } = useDownSidebar();
  const isStudioRoute = location.pathname === '/' || location.pathname.startsWith('/studio');

  useEffect(() => {
    setRouteHistory((current) => {
      if (current.keys[current.index] === location.key) return current;

      if (navigationType === 'POP') {
        const index = current.keys.indexOf(location.key);
        return index >= 0 ? { ...current, index } : { keys: [location.key], index: 0 };
      }

      if (navigationType === 'REPLACE') {
        const keys = [...current.keys];
        keys[current.index] = location.key;
        return { keys, index: current.index };
      }

      const keys = current.keys.slice(0, current.index + 1);
      keys.push(location.key);
      return { keys, index: keys.length - 1 };
    });
  }, [location.key, navigationType]);

  const canGoBack = routeHistory.index > 0;
  const canGoForward = routeHistory.index < routeHistory.keys.length - 1;
  const activeResourceTab = resourceTabs.tabs.find((tab) => tab.id === resourceTabs.activeTabId);

  // Titlebar controls drive Studio state; from Dashboard/History/Settings they must return to Studio first.
  const ensureStudio = useCallback((): boolean => {
    setIsSettingsOpen(false);
    setIsAiSetupOpen(false);
    if (!isStudioRoute) {
      navigate('/studio');
      return false;
    }
    return true;
  }, [isStudioRoute, navigate, setIsSettingsOpen, setIsAiSetupOpen]);

  const workbenchModes = getActiveContributions(installedWorkbenches);
  const hasMoreWorkbenchesToInstall = workbenchModes.length < BUILTIN_CONTRIBUTIONS.length;

  const [isWindowMaximized, setIsWindowMaximized] = useState(false);

  useEffect(() => {
    if (isMac) return;

    let unlisten: (() => void) | undefined;
    const initTauriWindow = async () => {
      try {
        const appWindow = getCurrentWindow();
        setIsWindowMaximized(await appWindow.isMaximized());
        unlisten = await appWindow.onResized(async () => {
          setIsWindowMaximized(await appWindow.isMaximized());
        });
      } catch { }
    };

    void initTauriWindow();
    return () => {
      unlisten?.();
    };
  }, [isMac]);

  const handleMinimize = async () => {
    try {
      await getCurrentWindow().minimize();
    } catch { }
  };

  const handleToggleMaximize = async () => {
    try {
      await getCurrentWindow().toggleMaximize();
    } catch { }
  };

  const handleClose = async () => {
    try {
      await getCurrentWindow().close();
    } catch { }
  };

  const handleOpenGlobalSearch = () => {
    // Command palette listener lives in the Studio shell; mount it first when called elsewhere.
    if (ensureStudio()) {
      window.dispatchEvent(new CustomEvent('custos:open-command-palette'));
    } else {
      window.setTimeout(() => window.dispatchEvent(new CustomEvent('custos:open-command-palette')), 250);
    }
  };

  return (
    <header
      className="relative flex h-9 w-full shrink-0 items-center justify-between bg-surface-0 text-fg-muted select-none z-50"
      aria-label="Custos Titlebar"
    >
      {/* ── LEFT: Window controls spacer, sidebar toggle and workbench modes ── */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-1.5 shrink-0 h-full z-30 pl-2.5 pr-2"
      >
        {/* macOS Traffic Lights Reserved Space or Windows Brand Name */}
        {isMac ? (
          <div
            data-tauri-drag-region
            className="w-18 shrink-0 h-full cursor-default select-none"
            title="Window Drag Region"
          />
        ) : (
          <div className="flex items-center gap-1.5 pl-1 pr-2 shrink-0 select-none" data-tauri-drag-region>
            <span className="font-mono text-[11px] font-bold text-workbench-accent tracking-wider">
              Custos
            </span>
          </div>
        )}

        <div className="flex items-center gap-0.5 shrink-0" role="group" aria-label="Page history">
          <ActionIcon
            icon={ChevronLeft}
            tooltip="Back"
            ariaLabel="Back"
            size="sm"
            disabled={!canGoBack}
            onClick={(event) => {
              event.stopPropagation();
              if (canGoBack) navigate(-1);
            }}
          />
          <ActionIcon
            icon={ChevronRight}
            tooltip="Forward"
            ariaLabel="Forward"
            size="sm"
            disabled={!canGoForward}
            onClick={(event) => {
              event.stopPropagation();
              if (canGoForward) navigate(1);
            }}
          />
        </div>

        {/* Compact Workbench Modes Switcher (Icon-only, sleek 3-button segmented control) */}
        <div
          className="flex items-center gap-0.5 rounded-lg border border-border-subtle bg-surface-2 p-0.5 shrink-0 shadow-xs"
          role="group"
          aria-label="Switch Workbench"
        >
          {workbenchModes.map((m) => {
            const Icon = m.icon;
            const isActive = activeWorkbench === m.id || activeWorkbench === m.canonicalId;
            return (
              <button
                key={m.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  ensureStudio();
                  setActiveWorkbench(m.id as any);
                }}
                className={`flex items-center justify-center size-6 rounded-md transition cursor-pointer select-none ${isActive
                    ? 'bg-surface-0 text-fg-editor shadow-xs border border-border-subtle'
                    : 'text-fg-muted hover:text-fg-editor/85 hover:bg-surface-1 border border-transparent'
                  }`}
                title={`${m.label} Workbench (${m.shortcut})`}
                aria-label={`${m.label} Workbench`}
                aria-pressed={isActive}
              >
                <Icon className={`size-3.5 shrink-0 ${isActive ? 'text-workbench-accent' : ''}`} />
              </button>
            );
          })}
          {hasMoreWorkbenchesToInstall && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIsWorkbenchLibraryOpen(true);
              }}
              className="flex items-center gap-1 h-6 px-2 rounded-md text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer select-none text-[11px] font-medium"
              title="Install or enable specialized Workbenches (Coding, Research, Quant)"
              aria-label="Workbench Library"
            >
              <Plus className="size-3 shrink-0" />
              <span className="hidden sm:inline">Workbenches</span>
            </button>
          )}
        </div>

      </div>

      {/* ── CENTER: Command Center Pill + Draggable titlebar space ── */}
      <div
        data-tauri-drag-region
        className="flex-1 min-w-0 h-full flex items-center justify-center px-3"
      >
        <div data-tauri-drag-region className="flex-1 h-full min-w-2" />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleOpenGlobalSearch();
          }}
          className="group flex h-7 w-full max-w-[360px] items-center justify-between gap-2 rounded-lg border border-border-subtle bg-surface-1/80 px-2.5 text-[11px] text-fg-muted transition hover:border-border-default hover:bg-surface-2 hover:text-fg-editor cursor-pointer shadow-2xs"
          title={`Command Palette (${formatKeyCombo({ ctrlOrCmd: true, key: 'K' })})`}
          aria-label="Open Command Center"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Search className="size-3 shrink-0 text-fg-subtle group-hover:text-fg-muted" />
            <span className="truncate font-medium text-fg-editor">
              {currentProject || 'Custos'}
            </span>
            {(activeWorkspace?.name || activeResourceTab?.title) && (
              <>
                <span className="text-fg-subtle">/</span>
                <span className="truncate text-fg-muted">
                  {activeWorkspace?.name || activeResourceTab?.title}
                </span>
              </>
            )}
          </span>
          <kbd className="shrink-0 rounded border border-border-subtle bg-surface-2 px-1.5 py-0.2 font-mono text-[9.5px] text-fg-subtle">
            {formatKeyCombo({ ctrlOrCmd: true, key: 'K' })}
          </kbd>
        </button>
        <div data-tauri-drag-region className="flex-1 h-full min-w-2" />
      </div>

      {/* ── RIGHT: Right Sidebar, notifications and native window controls ── */}
      <div
        data-tauri-drag-region
        className="flex items-center justify-end gap-1.5 shrink-0 h-full pl-2 pr-2.5 ml-auto"
      >

        <ActionIcon
          icon={isSidebarCollapsed ? PanelLeft : PanelLeftClose}
          tooltip={`${isSidebarCollapsed ? 'Open' : 'Close'} left sidebar (${formatKeyCombo({ ctrlOrCmd: true, key: 'B' })})`}
          ariaLabel={isSidebarCollapsed ? 'Open left sidebar' : 'Close left sidebar'}
          active={!isSidebarCollapsed}
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            ensureStudio();
            toggleSidebar();
          }}
        />

        <ActionIcon
          icon={PanelBottom}
          tooltip={`${isDownSidebarOpen ? 'Close' : 'Open'} Down Sidebar`}
          ariaLabel={`${isDownSidebarOpen ? 'Close' : 'Open'} Down Sidebar`}
          ariaPressed={isDownSidebarOpen}
          active={isDownSidebarOpen}
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            toggleDownSidebar();
          }}
        />

        {/* Right Sidebar Toggle (PanelRight) */}
        <ActionIcon
          icon={PanelRight}
          tooltip={`Toggle Right Sidebar (${formatKeyCombo({ alt: true, key: 'I' })})`}
          ariaLabel="Toggle Right Sidebar"
          ariaPressed={isInspectorOpen}
          active={isInspectorOpen}
          size="sm"
          onClick={(e) => {
            e.stopPropagation();
            ensureStudio();
            toggleInspector();
          }}
        />

        <NotificationInbox onOpen={() => {
          setIsSettingsOpen(false);
          setIsAiSetupOpen(false);
        }} />

        {/* Windows / Linux Native Window Controls */}
        {!isMac && (
          <div className="flex items-center ml-1 border-l border-border-subtle pl-1">
            <button
              type="button"
              onClick={handleMinimize}
              className="flex size-7 items-center justify-center text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition-colors cursor-pointer"
              title="Minimize"
              aria-label="Minimize Window"
            >
              <Minus className="size-3" />
            </button>
            <button
              type="button"
              onClick={handleToggleMaximize}
              className="flex size-7 items-center justify-center text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition-colors cursor-pointer"
              title={isWindowMaximized ? 'Restore' : 'Maximize'}
              aria-label={isWindowMaximized ? 'Restore Window' : 'Maximize Window'}
            >
              {isWindowMaximized ? <Copy className="size-3" /> : <Square className="size-3" />}
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="flex size-7 items-center justify-center text-fg-muted hover:bg-task-failed hover:text-fg-editor transition-colors cursor-pointer"
              title="Close"
              aria-label="Close Window"
            >
              <X className="size-3" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};

