import { Bot, FlaskConical, FolderGit2, TrendingUp } from 'lucide-react';
import type { ProjectGroupItem } from './types';

export interface WorkbenchSidebarConfig {
  title: string;
  icon: React.ElementType;
  iconColor: string;
  searchPlaceholder: string;
  allLabel: string;
  allCount: number;
  activeLabel: string;
  activeCount: number;
}

export function buildWorkbenchSidebarConfig(params: {
  activeWorkbench: string;
  researchPath: string | null;
  tasks: any[];
  projectGroups: ProjectGroupItem[];
}): WorkbenchSidebarConfig {
  const { activeWorkbench, researchPath, tasks, projectGroups } = params;

  switch (activeWorkbench) {
    case 'research': {
      const studiesCount = researchPath ? 1 : 0;
      return {
        title: 'Research Study',
        icon: FlaskConical,
        iconColor: 'text-task-blocked',
        searchPlaceholder: 'Search studies, findings, claims...',
        allLabel: 'All Studies',
        allCount: studiesCount,
        activeLabel: 'Active',
        activeCount: studiesCount,
      };
    }
    case 'copilot':
      return {
        title: 'Autonomous Tasks',
        icon: Bot,
        iconColor: 'text-task-active',
        searchPlaceholder: 'Search tasks, operations...',
        allLabel: 'All Tasks',
        allCount: tasks.length,
        activeLabel: 'Action Needed',
        activeCount: tasks.filter(
          (t) =>
            String(t.status).toLowerCase() === 'blocked' ||
            t.metadata?.approval_required === 'true'
        ).length,
      };
    case 'quant':
      return {
        title: 'Quant Strategies',
        icon: TrendingUp,
        iconColor: 'text-workbench-accent',
        searchPlaceholder: 'Search alphas, backtests, risk audits...',
        allLabel: 'All Strategies',
        allCount: 0,
        activeLabel: 'Live Alphas',
        activeCount: 0,
      };
    case 'engineering':
    default: {
      const totalWorktrees = projectGroups.reduce(
        (acc, g) => acc + g.workspaces.reduce((wAcc, ws) => wAcc + ws.worktrees.length, 0),
        0
      );
      const activeWorktrees = projectGroups.reduce(
        (acc, g) =>
          acc +
          g.workspaces.reduce(
            (wAcc, ws) => wAcc + ws.worktrees.filter((wt) => wt.isDirty || wt.isRunning || wt.isBlocked).length,
            0
          ),
        0
      );
      return {
        title: 'Project Workspaces',
        icon: FolderGit2,
        iconColor: 'text-fg-muted',
        searchPlaceholder: 'Search workspaces, branches...',
        allLabel: 'All Worktrees',
        allCount: totalWorktrees,
        activeLabel: 'Active Worktrees',
        activeCount: activeWorktrees,
      };
    }
  }
}

export function hasActiveRecentActivity(allSessions: any[], tasks: any[]): boolean {
  return (
    allSessions.some(
      (s) =>
        s.taskStatus === 'running' ||
        s.taskStatus === 'blocked' ||
        s.messages?.some((m: any) => m.runStatus === 'running' || m.runStatus === 'blocked')
    ) ||
    tasks.some(
      (t) =>
        t.status === 'running' ||
        t.status === 'Active' ||
        t.status === 'Blocked' ||
        String(t.status).toLowerCase() === 'running' ||
        String(t.status).toLowerCase() === 'blocked' ||
        t.metadata?.approval_required === 'true'
    )
  );
}
