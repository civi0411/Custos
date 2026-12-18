import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import React, { useState, useEffect } from 'react';
import {
  Search,
  Minus,
  Square,
  Copy,
  X,
} from 'lucide-react';
import {
  PanelLeftClosedIcon as PanelLeft,
  PanelLeftOpenIcon as PanelLeftClose,
  PanelBottomClosedIcon,
  PanelBottomOpenIcon,
  PanelRightClosedIcon,
  PanelRightOpenIcon,
} from '@/components/common/ChromeIcons';
import { isMacOS, formatKeyCombo } from '@/lib/utils';
import { useLocation } from 'react-router-dom';
import { useAppContext } from '@/context/AppContext';
import { useDownSidebar } from '@/components/shell/DownSidebar';
import { ActionIcon } from '@/components/common/ActionIcon';
import { getActiveContributions, BUILTIN_CONTRIBUTIONS } from '@/components/workbenches/registry';
import { NotificationInbox } from '@/components/shell/NotificationInbox';
import { useGovernance } from '@/context/GovernanceContext';
import { useResearchStudySelection } from '@/components/shell/useWorkbenchBoundSelection';
import { useQuantSelection } from '@/components/workbenches/quant/quantSelectionStore';
import { emitAppEvent } from '@/lib/appEvents';

export const AppTopBar: React.FC = () => {
  const isMac = isMacOS();
  const researchStudy = useResearchStudySelection();
  const quantSelection = useQuantSelection();

  const {
    isSidebarCollapsed,
    toggleSidebar,
    isInspectorOpen,
    toggleInspector,
    activeWorkbench,
    installedWorkbenches,
    workbenchStates,
    currentProject,
    workspaces,
    activeWorkspace,
    activeDetection,
    isSettingsOpen,
    setIsSettingsOpen,
    isAiSetupOpen,
    setIsAiSetupOpen,
    isAccountOpen,
    setIsAccountOpen,
    resourceTabs,
    tasks,
    activeSession,
  } = useAppContext();
  const activeTask = tasks?.find((t) => t.id === activeSession?.taskId) ?? null;

  const location = useLocation();
  const { pendingCount } = useGovernance();
  const { isOpen: isDownSidebarOpen, toggle: toggleDownSidebar } = useDownSidebar();
  const isStudioRoute = location.pathname === '/' || location.pathname.startsWith('/studio');
  const isManagementOpen = isSettingsOpen || isAiSetupOpen || isAccountOpen;
  const isStudioView = isStudioRoute && !isManagementOpen;
  const isBotsView = location.pathname.startsWith('/bots') && !isManagementOpen;
  const isSupervisionView = location.pathname.startsWith('/dashboard') && !isManagementOpen;
  const hasRightInspector = isStudioView || isBotsView;
  const inTauri = isTauri();
  const [isWindowMaximized, setIsWindowMaximized] = useState(false);
  const [isWindowFullscreen, setIsWindowFullscreen] = useState(false);
  const showMacTrafficInset = isMac && inTauri && !isWindowFullscreen;
  const showNativeWindowControls = !isMac && inTauri;
  const activeResourceTab = resourceTabs.tabs.find((tab) => tab.id === resourceTabs.activeTabId);

  const workbenchModes = getActiveContributions(installedWorkbenches);
  const activeCanonicalIds = new Set(workbenchModes.map((m) => m.canonicalId));

  useEffect(() => {
    if (!inTauri) return;

    let unlisten: (() => void) | undefined;
    const initTauriWindow = async () => {
      try {
        const appWindow = getCurrentWindow();
        if (isMac) {
          setIsWindowFullscreen(await appWindow.isFullscreen());
          unlisten = await appWindow.onResized(async () => {
            setIsWindowFullscreen(await appWindow.isFullscreen());
          });
        } else {
          setIsWindowMaximized(await appWindow.isMaximized());
          unlisten = await appWindow.onResized(async () => {
            setIsWindowMaximized(await appWindow.isMaximized());
          });
        }
      } catch { }
    };

    void initTauriWindow();
    return () => {
      unlisten?.();
    };
  }, [isMac, inTauri]);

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
    emitAppEvent('custos:open-command-palette');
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
          />
        ) : (
          <div
            className="flex items-center pl-1 pr-1.5 shrink-0 select-none"
            data-tauri-drag-region
            title="Custos"
          >
            <img
              src="/assets/custos-owl.png"
              alt="Custos"
              draggable={false}
              className="size-5 object-contain shrink-0"
            />
          </div>
        )}

        {isStudioView ? (
          <div
            className="flex items-center gap-0.5 rounded-full border border-border-subtle/70 bg-surface-1/85 p-0.5 shrink-0"
            role="group"
            aria-label="Switch Workbench"
          >
            {BUILTIN_CONTRIBUTIONS.map((m) => {
              const Icon = m.icon;
              const isActive = activeWorkbench === m.id || activeWorkbench === m.canonicalId;
              const isInstalled = activeCanonicalIds.has(m.canonicalId);
              const state = workbenchStates?.[m.canonicalId] ?? 'not_installed';
              const statusSuffix = isInstalled
                ? ` (${formatKeyCombo({ alt: true, key: m.shortcut.replace(/\D/g, '') || '1' })})`
                : state === 'disabled'
                  ? ' (Turned Off — click to enable)'
                  : state === 'bundled_ready'
                    ? ' (Ready — click to enable)'
                    : ' (Not downloaded — click to download)';
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    emitAppEvent('custos:switch-workbench', { mode: m.id });
                  }}
                  style={{ '--wb-pill-accent': m.color } as React.CSSProperties}
                  className={`workbench-switcher-pill flex items-center justify-center h-6 rounded-full text-[11px] whitespace-nowrap cursor-pointer select-none ${
                    isActive ? 'is-active px-2.5 gap-1.5' : 'w-6 px-0'
                  } ${!isInstalled && !isActive ? 'opacity-45 hover:opacity-90' : ''}`}
                  title={`${m.label} Workbench${statusSuffix}`}
                  aria-label={`${m.label} Workbench`}
                  aria-pressed={isActive}
                >
                  <Icon className="workbench-switcher-pill__icon size-3.5 shrink-0" />
                  {isActive && <span className="hidden min-[900px]:inline">{m.label}</span>}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* ── CENTER: Calm pill Command Center ── */}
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
          className="group flex h-[26px] w-[clamp(190px,26vw,340px)] items-center justify-between gap-2 rounded-full border border-border-subtle/80 bg-surface-1/80 px-3 text-[11px] text-fg-muted transition hover:border-border-default hover:bg-surface-2 hover:text-fg-editor cursor-pointer"
          title={`Command Palette (${formatKeyCombo({ ctrlOrCmd: true, key: 'K' })})`}
          aria-label="Open Command Center"
        >
          <span className="flex min-w-0 items-center gap-1.5">
            <Search className="size-3 shrink-0 text-fg-subtle group-hover:text-fg-muted" />
            <span className="truncate font-medium text-fg-editor">
              {isManagementOpen
                ? (isAccountOpen ? 'Account & Profile' : isSettingsOpen ? 'Settings' : 'Setup & Environment')
                : isBotsView
                  ? 'Boss & Bots'
                  : isSupervisionView
                    ? 'Dashboard'
                    : activeWorkbench === 'engineering'
                      ? (activeWorkspace?.name || activeDetection?.name || (workspaces.length > 0 && currentProject !== 'Workspace' ? currentProject : 'Coding'))
                      : activeWorkbench === 'research'
                        ? (researchStudy.name || 'Research')
                        : activeWorkbench === 'quant'
                          ? (quantSelection.strategyId ? `${quantSelection.symbol || 'Quant'} · ${quantSelection.strategyId}` : 'Quant')
                          : (activeTask?.title || 'Personal')}
            </span>
            {isStudioView && (() => {
              const hasOpenRepo = Boolean(activeWorkspace || activeDetection || workspaces.length > 0);
              const primaryLabel = activeWorkbench === 'engineering'
                ? (activeWorkspace?.name || activeDetection?.name || '').trim()
                : activeWorkbench === 'research'
                  ? (researchStudy.name || 'Research')
                  : activeWorkbench === 'quant'
                    ? (quantSelection.strategyId ? `${quantSelection.symbol || 'Quant'} · ${quantSelection.strategyId}` : 'Quant')
                    : (activeTask?.title || 'Personal');
              const subLabel =
                activeWorkbench === 'engineering' && !hasOpenRepo
                  ? 'Open Folder…'
                  : activeWorkbench === 'engineering'
                    ? (activeWorkspace?.active_branch || activeWorkspace?.branch || activeResourceTab?.title || '')
                    : (activeResourceTab?.title || '');
              return subLabel && subLabel.toLowerCase() !== primaryLabel.toLowerCase() ? (
                <>
                  <span className="text-fg-subtle">/</span>
                  <span className="truncate text-fg-muted">{subLabel}</span>
                </>
              ) : null;
            })()}
          </span>
          <kbd className="hidden sm:inline-block shrink-0 rounded-full bg-surface-2/90 px-1.5 py-0.5 font-mono text-[9.5px] text-fg-subtle">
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
              icon={isSidebarCollapsed ? PanelLeft : PanelLeftClose}
              tooltip={`${isSidebarCollapsed ? 'Open' : 'Close'} Left Sidebar (${formatKeyCombo({ ctrlOrCmd: true, key: 'B' })})`}
              ariaLabel={isSidebarCollapsed ? 'Open Left Sidebar' : 'Close Left Sidebar'}
              ariaPressed={!isSidebarCollapsed}
              active={!isSidebarCollapsed}
              preventFocusSteal
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                toggleSidebar();
              }}
            />
          )}

          <ActionIcon
            icon={isDownSidebarOpen ? PanelBottomOpenIcon : PanelBottomClosedIcon}
            tooltip={`${isDownSidebarOpen ? 'Close' : 'Open'} Run Logs (${formatKeyCombo({ ctrlOrCmd: true, key: 'J' })})`}
            ariaLabel={isDownSidebarOpen ? 'Close Down Sidebar' : 'Open Down Sidebar'}
            ariaPressed={isDownSidebarOpen}
            active={isDownSidebarOpen}
            preventFocusSteal
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              toggleDownSidebar();
            }}
          />

          {hasRightInspector && (() => {
            const showInboxBadge = (isBotsView || activeWorkbench === 'copilot') && pendingCount > 0;
            return (
            <ActionIcon
              icon={isInspectorOpen ? PanelRightOpenIcon : PanelRightClosedIcon}
              tooltip={`Toggle Right Sidebar (${formatKeyCombo({ alt: true, key: 'I' })})${showInboxBadge ? ` · ${pendingCount} awaiting review` : ''}`}
              ariaLabel="Toggle Right Sidebar"
              ariaPressed={isInspectorOpen}
              active={isInspectorOpen}
              preventFocusSteal
              badge={!isInspectorOpen && showInboxBadge ? (pendingCount > 99 ? '99+' : pendingCount) : undefined}
              badgeColor="bg-task-blocked text-canvas"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                toggleInspector();
              }}
            />
            );
          })()}
        </div>

        <NotificationInbox onOpen={() => {
          setIsSettingsOpen(false);
          setIsAiSetupOpen(false);
          setIsAccountOpen(false);
        }} />

        {/* Windows 11 / Linux Native Window Controls (Tauri native only, 46x36 Win11 geometry) */}
        {showNativeWindowControls && (
          <div className="flex items-center h-full ml-1">
            <button
              type="button"
              onClick={handleMinimize}
              className="flex h-9 w-[46px] items-center justify-center text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition-colors cursor-pointer"
              title="Minimize"
              aria-label="Minimize Window"
            >
              <Minus className="size-3.5" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={handleToggleMaximize}
              className="flex h-9 w-[46px] items-center justify-center text-fg-muted hover:bg-surface-2 hover:text-fg-editor transition-colors cursor-pointer"
              title={isWindowMaximized ? 'Restore' : 'Maximize'}
              aria-label={isWindowMaximized ? 'Restore Window' : 'Maximize Window'}
            >
              {isWindowMaximized ? <Copy className="size-3" strokeWidth={1.5} /> : <Square className="size-3" strokeWidth={1.5} />}
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="flex h-9 w-[46px] items-center justify-center text-fg-muted hover:bg-[#C42B1C] hover:text-white transition-colors cursor-pointer"
              title="Close"
              aria-label="Close Window"
            >
              <X className="size-3.5" strokeWidth={1.5} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};

