import { useAppContext } from '@/context/AppContext';
import type { AppWorkspaceShellProps } from './AppWorkspaceShell';

/**
 * Consolidates optional shell prop overrides with AppContext defaults so AppWorkspaceShell
 * remains a thin, flat layout frame without 40+ lines of fallback boilerplate.
 */
export function useShellState(props: AppWorkspaceShellProps) {
  const ctx = useAppContext();

  const workspaces = props.workspaces ?? ctx.workspaces;
  const activeWorkspaceId = props.activeWorkspaceId ?? ctx.activeWorkspaceId;
  const setActiveWorkspaceId = props.onSelectWorkspace ?? props.setActiveWorkspaceId ?? ctx.setActiveWorkspaceId;
  const activeWorkspace = props.activeWorkspace ?? ctx.activeWorkspace;
  const refreshWorkspaces = props.refreshWorkspaces ?? ctx.refreshWorkspaces;
  const tasks = props.tasks ?? ctx.tasks;
  const currentProject = props.currentProject ?? ctx.currentProject;
  const projectNames =
    props.projectNames ??
    Array.from(new Set([ctx.currentProject, 'AgentHub', ...Object.keys(ctx.projectData)].filter(Boolean)));
  const onSelectProject = props.onSelectProject ?? ctx.setCurrentProject;
  const isSidebarCollapsed = props.isSidebarCollapsed ?? ctx.isSidebarCollapsed;
  const onShowToast = props.onShowToast ?? ctx.showToast;
  const isWebTabOpen = props.isWebTabOpen ?? ctx.isWebTabOpen;
  const isWebTabExpanded = props.isWebTabExpanded ?? ctx.isWebTabExpanded;
  const resourceTabs = props.resourceTabs ?? ctx.resourceTabs;
  const onToggleWebTab = props.onToggleWebTab ?? (() => ctx.setIsWebTabOpen((prev) => !prev));
  const onToggleExpandWebTab = props.onToggleExpandWebTab ?? (() => ctx.setIsWebTabExpanded(!isWebTabExpanded));

  return {
    ctx,
    workspaces,
    activeWorkspaceId,
    setActiveWorkspaceId,
    activeWorkspace,
    refreshWorkspaces,
    tasks,
    currentProject,
    projectNames,
    onSelectProject,
    isSidebarCollapsed,
    onShowToast,
    isWebTabOpen,
    isWebTabExpanded,
    resourceTabs,
    onToggleWebTab,
    onToggleExpandWebTab,
  };
}
