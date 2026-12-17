import { useMemo } from 'react';
import type { Session } from '@/types';
import type { ExecutionWorkspace, WorkspaceDetectionResult } from '@/types/domain';
import {
  normPath,
  matchWorkspacePath,
  type ProjectGroupItem,
  type WorkspaceItem,
  type WorktreeItem,
} from './types';

export interface UseProjectGroupsParams {
  currentProject: string;
  effectiveDetection: WorkspaceDetectionResult | null | undefined;
  currentProjectPath: string;
  workspaces: ExecutionWorkspace[];
  activeWorkspaceId?: string;
  activeWorkspace?: ExecutionWorkspace | null;
  allSessions: Session[];
  filterQuery: string;
  filterActiveOnly: boolean;
  removedPaths?: Set<string>;
  getAgentActivity: (wsId: string, wsPath: string) => WorktreeItem['agentActivity'];
}

export function useProjectGroups({
  currentProject,
  effectiveDetection,
  currentProjectPath,
  workspaces,
  activeWorkspaceId,
  activeWorkspace,
  allSessions,
  filterQuery,
  filterActiveOnly,
  removedPaths,
  getAgentActivity,
}: UseProjectGroupsParams): ProjectGroupItem[] {
  return useMemo<ProjectGroupItem[]>(() => {
    const isRemoved = (rawPath?: string | null): boolean => {
      if (!removedPaths || removedPaths.size === 0 || !rawPath) return false;
      const clean = normPath(rawPath);
      if (!clean) return false;
      if (removedPaths.has(clean)) return true;
      for (const rem of removedPaths) {
        if (rem && clean.startsWith(`${rem}/`)) return true;
      }
      return false;
    };

    if (!effectiveDetection && !activeWorkspace && workspaces.length === 0) return [];
    const projectName = effectiveDetection?.name || activeWorkspace?.name || currentProject || 'Project';
    const projectPath = currentProjectPath;
    const isMultiRepo = Boolean(
      effectiveDetection?.sub_repositories && effectiveDetection.sub_repositories.length > 0
    );

    const projectWorkspaces: WorkspaceItem[] = [];
    const otherWorkspaces: WorkspaceItem[] = [];

    const wsByPath = new Map<string, ExecutionWorkspace>();
    workspaces.forEach((ws) => {
      if (ws.status !== 'archived') {
        if (ws.path && !isRemoved(ws.path)) wsByPath.set(normPath(ws.path), ws);
        else if (ws.kind?.type === 'folder' && ws.kind.path && !isRemoved(ws.kind.path)) wsByPath.set(normPath(ws.kind.path), ws);
        else if (ws.kind?.type === 'git' && ws.kind.repo_path && !isRemoved(ws.kind.repo_path)) wsByPath.set(normPath(ws.kind.repo_path), ws);
      }
    });

    if (effectiveDetection?.sub_repositories && effectiveDetection.sub_repositories.length > 0) {
      const seenRepositoryPaths = new Set<string>();
      effectiveDetection.sub_repositories.forEach((sub: any) => {
        const subNorm = normPath(sub.path);
        if (!subNorm || seenRepositoryPaths.has(subNorm) || isRemoved(subNorm)) return;
        seenRepositoryPaths.add(subNorm);
        const matchedWs =
          wsByPath.get(subNorm) ||
          workspaces.find((w) => w.status !== 'archived' && !isRemoved(w.path) && matchWorkspacePath(w, subNorm));
        const wsId = matchedWs?.id || `sub_${sub.name}`;
        const mainBranch = sub.branch || matchedWs?.active_branch || 'main';
        const daemonDirtyCount = matchedWs?.dirty_manifest?.modified_files?.length ?? 0;
        const dirtyCount = Math.max(sub.dirty_count ?? 0, daemonDirtyCount);
        const isDirty = sub.is_dirty || Boolean(matchedWs?.dirty_manifest?.is_dirty) || dirtyCount > 0;

        const worktrees: WorktreeItem[] = [];
        const seenWorktreePaths = new Set<string>([subNorm]);

        const primarySessions = allSessions.filter(
          (s) => s.workspaceId === wsId || (matchedWs && s.workspaceId === matchedWs.id) || s.workspaceId === sub.path
        );
        worktrees.push({
          id: wsId,
          name: mainBranch,
          branch: mainBranch,
          path: sub.path,
          isMain: true,
          isDirty,
          dirtyCount,
          isRunning: primarySessions.some((s) => s.taskStatus === 'running'),
          isBlocked: primarySessions.some((s) => s.taskStatus === 'blocked'),
          sessionCount: primarySessions.length,
          agentActivity: getAgentActivity(wsId, sub.path),
        });

        if (sub.worktrees) {
          sub.worktrees.forEach((wt: any) => {
            if (!wt.is_main) {
              const wtNorm = normPath(wt.path);
              if (!wtNorm || seenWorktreePaths.has(wtNorm) || isRemoved(wtNorm)) return;
              const matchedWtWs =
                wsByPath.get(wtNorm) ||
                workspaces.find((w) => w.status !== 'archived' && !isRemoved(w.path) && matchWorkspacePath(w, wtNorm));
              const wtId = matchedWtWs?.id || `wt_${wt.path}`;
              seenWorktreePaths.add(wtNorm);
              const wtBranch = wt.branch || matchedWtWs?.active_branch || 'worktree';
              const wtDirtyCount = matchedWtWs?.dirty_manifest?.modified_files?.length ?? 0;
              const wtSessions = allSessions.filter(
                (s) => s.workspaceId === wtId || (matchedWtWs && s.workspaceId === matchedWtWs.id) || s.workspaceId === wt.path
              );
              worktrees.push({
                id: wtId,
                name: wtBranch,
                branch: wtBranch,
                path: wt.path,
                isMain: false,
                isDirty: wt.is_dirty || wtDirtyCount > 0,
                dirtyCount: Math.max(wt.dirty_count ?? 0, wtDirtyCount),
                isRunning: wtSessions.some((s) => s.taskStatus === 'running'),
                isBlocked: wtSessions.some((s) => s.taskStatus === 'blocked'),
                sessionCount: wtSessions.length,
                agentActivity: getAgentActivity(wtId, wt.path),
              });
            }
          });
        }

        projectWorkspaces.push({
          id: wsId,
          name: sub.name,
          path: sub.path,
          kind: 'git',
          worktrees,
        });
      });
    } else if ((effectiveDetection || activeWorkspace) && currentProjectPath && !isRemoved(currentProjectPath)) {
      const activeBranch = effectiveDetection?.branch || activeWorkspace?.active_branch || 'main';
      const daemonDirtyCount = activeWorkspace?.dirty_manifest?.modified_files?.length ?? 0;
      const dirtyCount = Math.max(effectiveDetection?.dirty_count ?? 0, daemonDirtyCount);
      const isDirty = (effectiveDetection?.is_dirty ?? false) || Boolean(activeWorkspace?.dirty_manifest?.is_dirty) || dirtyCount > 0;

      const worktrees: WorktreeItem[] = [];
      const primarySessions = allSessions.filter(
        (s) => s.workspaceId === activeWorkspaceId || s.workspaceId === currentProjectPath
      );
      worktrees.push({
        id: activeWorkspaceId || 'ws_root',
        name: activeBranch,
        branch: activeBranch,
        path: currentProjectPath,
        isMain: true,
        isDirty,
        dirtyCount,
        isRunning: primarySessions.some((s) => s.taskStatus === 'running'),
        isBlocked: primarySessions.some((s) => s.taskStatus === 'blocked'),
        sessionCount: primarySessions.length,
        agentActivity: getAgentActivity(activeWorkspaceId || 'ws_root', currentProjectPath),
      });

      if (effectiveDetection?.worktrees) {
        effectiveDetection.worktrees.forEach((wt: any) => {
          if (!wt.is_main) {
            const existingWs = wsByPath.get(normPath(wt.path));
            const resolvedWtId = existingWs?.id || `wt_${wt.path}`;
            const wtSessions = allSessions.filter((s) => s.workspaceId === resolvedWtId || s.workspaceId === wt.path);
            const branchName = wt.branch || 'worktree';
            worktrees.push({
              id: resolvedWtId,
              name: branchName,
              branch: branchName,
              path: wt.path,
              isMain: false,
              isDirty: Boolean(wt.is_dirty),
              dirtyCount: wt.dirty_count ?? 0,
              isRunning: wtSessions.some((s) => s.taskStatus === 'running'),
              isBlocked: wtSessions.some((s) => s.taskStatus === 'blocked'),
              sessionCount: wtSessions.length,
              agentActivity: getAgentActivity(resolvedWtId, wt.path),
            });
          }
        });
      }

      projectWorkspaces.push({
        id: activeWorkspaceId || 'proj_root',
        name: effectiveDetection?.name || projectName,
        path: currentProjectPath,
        kind: effectiveDetection?.is_git ? 'git' : 'folder',
        worktrees,
      });
    }

    const coveredPaths = new Set<string>();
    const coveredIds = new Set<string>();
    projectWorkspaces.forEach((ws) => {
      coveredIds.add(ws.id);
      if (ws.path) coveredPaths.add(normPath(ws.path));
      ws.worktrees.forEach((wt) => {
        coveredIds.add(wt.id);
        if (wt.path) coveredPaths.add(normPath(wt.path));
      });
    });

    workspaces.forEach((ws) => {
      if (ws.status === 'archived') return;
      if ((ws as { metadata?: { pack?: string } }).metadata?.pack === 'research') return;
      const wsPath = ws.path || (ws.kind?.type === 'folder' ? ws.kind.path : ws.kind?.type === 'git' ? ws.kind.repo_path : '') || '';
      const wsNorm = normPath(wsPath);
      const repoNorm = ws.kind?.type === 'git' && ws.kind.repo_path ? normPath(ws.kind.repo_path) : '';
      if (isRemoved(wsNorm) || (repoNorm && isRemoved(repoNorm))) return;
      if (coveredIds.has(ws.id) || (wsNorm && coveredPaths.has(wsNorm))) return;
      if (wsNorm) coveredPaths.add(wsNorm);
      const isSecondaryWorktree = Boolean(repoNorm && wsNorm && repoNorm !== wsNorm);
      const isGitWs = ws.kind?.type === 'git';
      const wsBranch = isGitWs
        ? ws.active_branch || (ws.kind?.type === 'git' ? ws.kind.branch : '') || 'main'
        : '';
      const dirtyCount = ws.dirty_manifest?.modified_files?.length ?? 0;
      const wsSessions = allSessions.filter((s) => s.workspaceId === ws.id || (wsPath && s.workspaceId === wsPath));
      const wtItem: WorktreeItem = {
        id: ws.id,
        name: wsBranch || ws.name || 'folder',
        branch: wsBranch,
        path: wsPath,
        isMain: !isSecondaryWorktree,
        isDirty: Boolean(ws.dirty_manifest?.is_dirty) || dirtyCount > 0,
        dirtyCount,
        isRunning: wsSessions.some((s) => s.taskStatus === 'running'),
        isBlocked: wsSessions.some((s) => s.taskStatus === 'blocked'),
        sessionCount: wsSessions.length,
        agentActivity: getAgentActivity(ws.id, wsPath),
      };

      if (isSecondaryWorktree) {
        const parentRepo =
          projectWorkspaces.find((p) => normPath(p.path) === repoNorm) ||
          otherWorkspaces.find((p) => normPath(p.path) === repoNorm);
        if (parentRepo) {
          parentRepo.worktrees.push(wtItem);
          return;
        }
      }

      otherWorkspaces.push({
        id: ws.id,
        name: ws.name || wsPath.split('/').pop() || ws.id,
        path: wsPath,
        kind: ws.kind?.type === 'git' ? 'git' : 'folder',
        worktrees: [wtItem],
      });
    });

    const groups: ProjectGroupItem[] = [];
    if (projectWorkspaces.length > 0) {
      groups.push({
        id: 'proj_agenthub',
        name: projectName,
        path: projectPath,
        isMultiRepo,
        workspaces: projectWorkspaces,
      });
    }
    if (otherWorkspaces.length > 0) {
      groups.push({
        id: 'proj_other',
        name: 'Other Workspaces',
        path: '',
        isMultiRepo: false,
        workspaces: otherWorkspaces,
      });
    }

    if (!filterQuery.trim() && !filterActiveOnly) {
      return groups;
    }

    const query = filterQuery.toLowerCase().trim();
    return groups
      .map((g) => ({
        ...g,
        workspaces: g.workspaces
          .map((ws) => ({
            ...ws,
            worktrees: ws.worktrees.filter((wt) => {
              if (filterActiveOnly && !wt.isRunning && !wt.isBlocked && !wt.isDirty) return false;
              if (query && !wt.name.toLowerCase().includes(query) && !wt.path.toLowerCase().includes(query)) return false;
              return true;
            }),
          }))
          .filter((ws) => ws.worktrees.length > 0 || (query && ws.name.toLowerCase().includes(query))),
      }))
      .filter((g) => g.workspaces.length > 0);
  }, [
    currentProject,
    effectiveDetection,
    currentProjectPath,
    workspaces,
    activeWorkspaceId,
    activeWorkspace,
    allSessions,
    filterQuery,
    filterActiveOnly,
    removedPaths,
    getAgentActivity,
  ]);
}
