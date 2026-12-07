import { FlaskConical, FolderGit2, Sparkles, TrendingUp } from 'lucide-react';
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
  researchCount?: number;
  tasks: any[];
  projectGroups: ProjectGroupItem[];
}): WorkbenchSidebarConfig {
  const { activeWorkbench, researchPath, researchCount, tasks, projectGroups } = params;

  switch (activeWorkbench) {
    case 'research': {
      const studiesCount = researchCount ?? (researchPath ? 1 : 0);
      return {
        title: 'Research',
        icon: FlaskConical,
        iconColor: 'text-workbench-accent',
        searchPlaceholder: 'Search studies & claims…',
        allLabel: 'All Studies',
        allCount: studiesCount,
        activeLabel: 'Active',
        activeCount: studiesCount,
      };
    }
    case 'copilot':
      return {
        title: 'Copilot',
        icon: Sparkles,
        iconColor: 'text-workbench-accent',
        searchPlaceholder: 'Search chats & tasks…',
        allLabel: 'All Tasks',
        allCount: tasks.length,
        activeLabel: 'Needs Attention',
        activeCount: tasks.filter(
          (t) =>
            String(t.status).toLowerCase() === 'blocked' ||
            t.metadata?.approval_required === 'true'
        ).length,
      };
    case 'quant': {
      const quantTasks = tasks.filter(
        (t) =>
          t.contract?.pack_id === 'quant' ||
          t.metadata?.pack_id === 'quant' ||
          t.metadata?.pack === 'quant' ||
          t.pack === 'quant'
      );
      const liveQuant = quantTasks.filter((t) => {
        const s = String(t.status).toLowerCase();
        return s === 'running' || s === 'active';
      }).length;
      return {
        title: 'Quant',
        icon: TrendingUp,
        iconColor: 'text-workbench-accent',
        searchPlaceholder: 'Search strategies & alphas…',
        allLabel: 'All',
        allCount: quantTasks.length,
        activeLabel: 'Live',
        activeCount: liveQuant,
      };
    }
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
        title: 'Coding',
        icon: FolderGit2,
        iconColor: 'text-workbench-accent',
        searchPlaceholder: 'Search workspaces…',
        allLabel: 'All',
        allCount: totalWorktrees,
        activeLabel: 'Active',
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
