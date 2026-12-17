import { Code2, FlaskConical, Sparkles, TrendingUp } from 'lucide-react';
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
        searchPlaceholder: 'Search studies…',
        allLabel: 'All Studies',
        allCount: studiesCount,
        activeLabel: 'Active',
        activeCount: tasks.filter(
          (t) =>
            (t.contract?.pack_id === 'research' || t.metadata?.pack_id === 'research' || t.pack === 'research') &&
            ['running', 'active'].includes(String(t.status).toLowerCase())
        ).length,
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
      return {
        title: 'Quant',
        icon: TrendingUp,
        iconColor: 'text-workbench-accent',
        searchPlaceholder: 'Search strategies & alphas…',
        allLabel: 'All',
        allCount: quantTasks.length,
        activeLabel: 'Live',
        activeCount: quantTasks.filter((t) =>
          ['running', 'active'].includes(String(t.status).toLowerCase())
        ).length,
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
        icon: Code2,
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
