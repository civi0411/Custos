import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import React, { useState, useEffect, useCallback } from 'react';
import {
  PanelLeft,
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
import { useGovernance } from '@/context/GovernanceContext';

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
    isSettingsOpen,
    setIsSettingsOpen,
    isAiSetupOpen,
    setIsAiSetupOpen,
    resourceTabs,
  } = useAppContext();

  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const [routeHistory, setRouteHistory] = useState(() => ({ keys: [location.key], index: 0 }));
  const { isOpen: isDownSidebarOpen, toggle: toggleDownSidebar } = useDownSidebar();
  const { pendingCount } = useGovernance();
  const isStudioRoute = location.pathname === '/' || location.pathname.startsWith('/studio');
  const isManagementOpen = isSettingsOpen || isAiSetupOpen;
  const isStudioView = isStudioRoute && !isManagementOpen;
  const isBotsView = location.pathname.startsWith('/bots') && !isManagementOpen;
  const isSupervisionView = location.pathname.startsWith('/dashboard') && !isManagementOpen;
  const hasRightInspector = isStudioView || isBotsView;
  const inTauri = isTauri();
  const showMacTrafficInset = isMac && inTauri;
  const showNativeWindowControls = !isMac && inTauri;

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
      className="relative grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] h-9 w-full shrink-0 items-center gap-2 bg-surface-0 text-fg-muted select-none z-50"
      aria-label="Custos Titlebar"
    >
      {/* ── LEFT: Equal-width OS inset/brand (~70px), Back/Forward, and compact active-expanding Workbench Switcher ── */}
      <div
        data-tauri-drag-region
        className="flex items-center gap-1.5 min-w-0 h-full z-30 pl-2.5 pr-1 justify-self-start"
      >
        {showMacTrafficInset ? (
          <div
            data-tauri-drag-region
            className="w-[70px] shrink-0 h-full cursor-default select-none"
            title="Window Drag Region"
          />
        ) : (
          <div
            className="flex items-center gap-1.5 pl-1 pr-1.5 shrink-0 select-none"
            data-tauri-drag-region
          >
            <img
              src="/assets/custos-owl.png"
              alt=""
              aria-hidden="true"
              draggable={false}
              className="size-[18px] object-contain shrink-0"
            />
            <span className="font-mono text-[11.5px] font-semibold text-fg-editor tracking-tight">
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

        {isStudioView ? (
          <>
            <span className="h-3.5 w-px bg-border-subtle/80 shrink-0" aria-hidden="true" />
            {/* Standardized Copilot · Coding · Research · Quant switcher: icons stay signature-tinted, active expands with label */}
            <div
              className="flex items-center gap-0.5 rounded-lg border border-border-subtle/65 bg-surface-1/80 p-0.5 shrink-0"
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
                      setActiveWorkbench(m.id as any);
                    }}
                    style={{ '--wb-pill-accent': m.color } as React.CSSProperties}
                    className={`workbench-switcher-pill flex items-center justify-center h-6 rounded-md text-[11px] whitespace-nowrap cursor-pointer select-none ${
                      isActive ? 'is-active px-2 gap-1.5' : 'w-6 px-0'
                    }`}
                    title={`${m.label} Workbench (${m.shortcut})`}
                    aria-label={`${m.label} Workbench`}
                    aria-pressed={isActive}
                  >
                    <Icon className="workbench-switcher-pill__icon size-3.5 shrink-0" />
                    {isActive && <span className="hidden min-[900px]:inline">{m.label}</span>}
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
                  className="flex items-center justify-center size-6 rounded-md text-fg-muted hover:text-fg-editor hover:bg-surface-2/80 transition cursor-pointer select-none"
                  title="Install or enable specialized Workbenches (Coding, Research, Quant)"
                  aria-label="Workbench Library"
                >
                  <Plus className="size-3 shrink-0" />
                </button>
              )}
            </div>
          </>
        ) : null}
      </div>

      {/* ── CENTER: Classic true-centered Command Center Pill (identical on macOS & Windows) ── */}
      <div
        data-tauri-drag-region
        className="min-w-0 h-full flex items-center justify-center px-1 justify-self-center"
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleOpenGlobalSearch();
          }}
          className="group flex h-[26px] w-[clamp(200px,28vw,380px)] items-center justify-between gap-2 rounded-lg border border-border-subtle/80 bg-surface-1/75 px-2.5 text-[11px] text-fg-muted transition hover:border-border-default hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          title={`Command Palette (${formatKeyCombo({ ctrlOrCmd: true, key: 'K' })})`}
          aria-label="Open Command Center"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Search className="size-3 shrink-0 text-fg-subtle group-hover:text-fg-muted" />
            <span className="truncate font-medium text-fg-editor">
              {isManagementOpen
                ? 'Settings'
                : isBotsView
                  ? 'Team'
                  : isSupervisionView
                    ? 'Supervision'
                    : (currentProject || 'Custos')}
            </span>
            {isStudioView && (activeWorkspace?.name || activeResourceTab?.title) && (
              <>
                <span className="text-fg-subtle">/</span>
                <span className="truncate text-fg-muted">
                  {activeWorkspace?.name || activeResourceTab?.title}
                </span>
              </>
            )}
          </span>
          <kbd className="hidden sm:inline-block shrink-0 rounded border border-border-subtle bg-surface-2/80 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-subtle">
            {formatKeyCombo({ ctrlOrCmd: true, key: 'K' })}
          </kbd>
        </button>
      </div>

      {/* ── RIGHT: Layout toggles, notifications and native Windows/Linux controls ── */}
      <div
        data-tauri-drag-region
        className={`flex items-center justify-end gap-1.5 shrink-0 h-full pl-1 justify-self-end ${
          showNativeWindowControls ? 'pr-0' : 'pr-2.5'
        }`}
      >

        {/* Unified Layout Panel Toggles (Left · Bottom · Right) grouped together on the right */}
        <div className="flex items-center gap-0.5" role="group" aria-label="Toggle layout panels">
          {hasRightInspector && (
            <ActionIcon
              icon={PanelLeft}
              tooltip={`${isSidebarCollapsed ? 'Open' : 'Close'} Left Sidebar (${formatKeyCombo({ ctrlOrCmd: true, key: 'B' })})`}
              ariaLabel={isSidebarCollapsed ? 'Open Left Sidebar' : 'Close Left Sidebar'}
              ariaPressed={!isSidebarCollapsed}
              active={!isSidebarCollapsed}
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                toggleSidebar();
              }}
            />
          )}

          <ActionIcon
            icon={PanelBottom}
            tooltip={`${isDownSidebarOpen ? 'Close' : 'Open'} Run Logs (${formatKeyCombo({ ctrlOrCmd: true, key: 'J' })})`}
            ariaLabel={`${isDownSidebarOpen ? 'Close' : 'Open'} Down Sidebar`}
            ariaPressed={isDownSidebarOpen}
            active={isDownSidebarOpen}
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              toggleDownSidebar();
            }}
          />

          {hasRightInspector && (
            <div className="relative inline-flex items-center">
              <ActionIcon
                icon={PanelRight}
                tooltip={`Toggle Right Sidebar (${formatKeyCombo({ alt: true, key: 'I' })})${pendingCount > 0 ? ` · ${pendingCount} awaiting review` : ''}`}
                ariaLabel="Toggle Right Sidebar"
                ariaPressed={isInspectorOpen}
                active={isInspectorOpen}
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleInspector();
                }}
              />
              {!isInspectorOpen && pendingCount > 0 && (
                <span
                  className="pointer-events-none -ml-2 -mt-3 inline-flex min-w-4 h-4 items-center justify-center rounded-full bg-task-blocked px-1 font-mono text-[9px] font-semibold text-canvas shadow-xs"
                  aria-hidden="true"
                >
                  {pendingCount > 99 ? '99+' : pendingCount}
                </span>
              )}
            </div>
          )}
        </div>

        <NotificationInbox onOpen={() => {
          setIsSettingsOpen(false);
          setIsAiSetupOpen(false);
        }} />

        {/* Windows / Linux Native Window Controls (Tauri native only) */}
        {showNativeWindowControls && (
          <div className="flex items-center h-full ml-1 border-l border-border-subtle/80">
            <button
              type="button"
              onClick={handleMinimize}
              className="flex h-9 w-9 items-center justify-center text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition-colors cursor-pointer"
              title="Minimize"
              aria-label="Minimize Window"
            >
              <Minus className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={handleToggleMaximize}
              className="flex h-9 w-9 items-center justify-center text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition-colors cursor-pointer"
              title={isWindowMaximized ? 'Restore' : 'Maximize'}
              aria-label={isWindowMaximized ? 'Restore Window' : 'Maximize Window'}
            >
              {isWindowMaximized ? <Copy className="size-3" /> : <Square className="size-3" />}
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="flex h-9 w-9 items-center justify-center text-fg-muted hover:bg-task-failed hover:text-white transition-colors cursor-pointer"
              title="Close"
              aria-label="Close Window"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};

