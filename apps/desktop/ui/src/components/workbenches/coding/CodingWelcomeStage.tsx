import React, { useEffect, useState } from 'react';
import { FolderGit2, FolderOpen, GitBranch, Loader2, X } from 'lucide-react';
import { CodingOwlIcon } from '@/components/workbenches/WorkbenchMascotIcon';
import { daemonClient } from '@/api/daemon_client';
import {
  clearRemovedProjectPath,
  readRecentProjects,
  recordRecentProject,
  removeRecentProject,
  type RecentProjectEntry,
} from '@/context/app/workspaces';
import { formatKeyCombo } from '@/lib/utils';

export interface CodingWelcomeStageProps {
  onOpenFolderDirect: () => void | Promise<void>;
  onOpenProjectModal: () => void;
  onProjectOpened: (project: { name: string; path: string; isGit: boolean; branch?: string }) => void;
  refreshWorkspaces: () => Promise<any>;
  setActiveWorkspaceId: (id: string) => void;
  onShowToast?: (msg: string) => void;
}

export const CodingWelcomeStage: React.FC<CodingWelcomeStageProps> = ({
  onOpenFolderDirect,
  onOpenProjectModal,
  onProjectOpened,
  refreshWorkspaces,
  setActiveWorkspaceId,
  onShowToast,
}) => {
  const [recentProjects, setRecentProjects] = useState<RecentProjectEntry[]>(() => readRecentProjects());
  const [openingPath, setOpeningPath] = useState<string | null>(null);

  useEffect(() => {
    const sync = () => setRecentProjects(readRecentProjects());
    window.addEventListener('custos:project-opened', sync);
    window.addEventListener('custos:projects-removed', sync);
    return () => {
      window.removeEventListener('custos:project-opened', sync);
      window.removeEventListener('custos:projects-removed', sync);
    };
  }, []);

  const handleOpenRecent = async (item: RecentProjectEntry) => {
    if (openingPath) return;
    setOpeningPath(item.path);
    try {
      clearRemovedProjectPath(item.path);
      const det = await daemonClient.detectWorkspace(item.path);
      const targetPath = (det?.root_path || item.path).trim();
      clearRemovedProjectPath(targetPath);
      const name = det?.name || item.name || targetPath.split('/').filter(Boolean).pop() || 'Project';

      if (det?.sub_repositories && det.sub_repositories.length > 0) {
        let firstId: string | null = null;
        for (const sub of det.sub_repositories) {
          clearRemovedProjectPath(sub.path);
          const ws = await daemonClient
            .createWorkspace({
              name: sub.name,
              path: sub.path,
              kind: { type: 'git', repo_path: sub.path, branch: sub.branch || 'main' },
            })
            .catch(() => null);
          if (!firstId && ws?.id) firstId = ws.id;
        }
        onProjectOpened({ name, path: targetPath, isGit: false });
        await refreshWorkspaces();
        if (firstId) setActiveWorkspaceId(firstId);
        onShowToast?.(`Opened project "${name}" (${det.sub_repositories.length} repos)`);
        return;
      }

      const isGit = det?.is_git ?? Boolean(item.isGit);
      const branch = det?.branch || item.branch || 'main';
      recordRecentProject({ name, path: targetPath, isGit, branch });
      const ws = await daemonClient.createWorkspace({
        name,
        path: targetPath,
        kind: isGit
          ? { type: 'git', repo_path: targetPath, branch }
          : { type: 'folder', path: targetPath },
      });
      onProjectOpened({ name, path: targetPath, isGit, branch: isGit ? branch : undefined });
      await refreshWorkspaces();
      if (ws?.id) setActiveWorkspaceId(ws.id);
      onShowToast?.(`Opened ${name}`);
    } catch (err: any) {
      onShowToast?.(`Could not open "${item.name}": ${err?.message || err}`);
    } finally {
      setOpeningPath(null);
    }
  };

  return (
    <div className="h-full w-full flex flex-col items-center justify-center p-6 bg-canvas text-fg-editor select-none overflow-y-auto">
      <div className="w-full max-w-md space-y-6">
        {/* Emblem + Title */}
        <div className="flex flex-col items-center text-center space-y-2">
          <div className="size-12 rounded-2xl bg-surface-1 border border-border-subtle flex items-center justify-center shadow-xs">
            <CodingOwlIcon className="size-7" />
          </div>
          <h2 className="text-sm font-semibold tracking-tight text-fg-editor">
            No Project Open
          </h2>
          <p className="text-xs text-fg-muted max-w-xs leading-relaxed">
            Open a local folder or Git repository to launch isolated worktrees, coding agents, terminals, and file diffs.
          </p>
        </div>

        {/* Primary Actions */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void onOpenFolderDirect()}
            className="flex items-center justify-center gap-2 rounded-xl bg-surface-2 hover:bg-surface-3 border border-border-default px-3.5 py-2.5 text-xs font-medium text-fg-editor transition cursor-pointer"
          >
            <FolderOpen className="size-3.5 text-workbench-accent shrink-0" />
            <span>Open Folder…</span>
          </button>
          <button
            type="button"
            onClick={onOpenProjectModal}
            className="flex items-center justify-center gap-2 rounded-xl bg-surface-1 hover:bg-surface-2 border border-border-subtle px-3.5 py-2.5 text-xs font-medium text-fg-muted hover:text-fg-editor transition cursor-pointer"
          >
            <FolderGit2 className="size-3.5 text-fg-muted shrink-0" />
            <span>Clone or Path…</span>
          </button>
        </div>

        {/* Recent Folders */}
        {recentProjects.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between px-1">
              <span className="text-[10.5px] font-medium uppercase tracking-wider text-fg-subtle">
                Recent
              </span>
            </div>
            <div className="rounded-xl border border-border-subtle bg-surface-1/50 divide-y divide-border-subtle/60 overflow-hidden">
              {recentProjects.slice(0, 5).map((item) => {
                const isOpening = openingPath === item.path;
                return (
                  <div
                    key={item.path}
                    className="group flex items-center justify-between gap-2 px-3 py-2 hover:bg-surface-2/70 transition"
                  >
                    <button
                      type="button"
                      disabled={Boolean(openingPath)}
                      onClick={() => void handleOpenRecent(item)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer disabled:opacity-50"
                    >
                      {isOpening ? (
                        <Loader2 className="size-3.5 animate-spin text-workbench-accent shrink-0" />
                      ) : (
                        <FolderGit2 className="size-3.5 text-fg-muted group-hover:text-fg-editor shrink-0" />
                      )}
                      <span className="text-xs font-medium text-fg-editor truncate shrink-0">
                        {item.name}
                      </span>
                      {item.branch && (
                        <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-fg-subtle shrink-0">
                          <GitBranch className="size-2.5" />
                          {item.branch}
                        </span>
                      )}
                      <span className="font-mono text-[10.5px] text-fg-subtle truncate">
                        {item.path}
                      </span>
                    </button>
                    <button
                      type="button"
                      title={`Remove ${item.name} from Recent`}
                      aria-label={`Remove ${item.name} from Recent`}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeRecentProject(item.path);
                        setRecentProjects((prev) => prev.filter((r) => r.path !== item.path));
                      }}
                      className="p-1 rounded text-fg-subtle opacity-0 group-hover:opacity-100 hover:text-fg-editor hover:bg-surface-3 transition cursor-pointer shrink-0"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Calm Shortcut Footer */}
        <div className="flex items-center justify-center gap-4 pt-1 text-[10.5px] text-fg-subtle">
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded bg-surface-1 border border-border-subtle px-1.5 py-0.5 font-mono text-[9.5px]">
              {formatKeyCombo({ ctrlOrCmd: true, key: 'O' })}
            </kbd>
            <span>Open</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded bg-surface-1 border border-border-subtle px-1.5 py-0.5 font-mono text-[9.5px]">
              {formatKeyCombo({ ctrlOrCmd: true, key: 'K' })}
            </kbd>
            <span>Commands</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="rounded bg-surface-1 border border-border-subtle px-1.5 py-0.5 font-mono text-[9.5px]">
              {formatKeyCombo({ alt: true, key: '1–4' })}
            </kbd>
            <span>Workbenches</span>
          </span>
        </div>
      </div>
    </div>
  );
};
