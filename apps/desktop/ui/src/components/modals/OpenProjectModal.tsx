import React, { useState, useEffect, useCallback, useRef } from 'react';
import { confirmDialog } from '@/components/common/ConfirmModal';
import { emitAppEvent } from '@/lib/appEvents';
import {
  FolderGit2,
  Folder,
  FolderOpen,
  GitBranch,
  X,
  AlertCircle,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import { useAppContext } from '@/context/AppContext';
import {
  addRemovedProjectPaths,
  clearRemovedProjectPath,
  readRecentProjects,
  removeRecentProject,
} from '@/context/app/workspaces';
import type { WorkspaceDetectionResult } from '@/types/domain';
import { GitHubReposBrowser } from './setup/GitHubReposBrowser';

interface OpenProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onProjectOpened: (project: { name: string; path: string; isGit: boolean; branch?: string }) => void;
  onShowToast?: (msg: string) => void;
}

export const OpenProjectModal: React.FC<OpenProjectModalProps> = ({
  isOpen,
  onClose,
  onProjectOpened,
  onShowToast,
}) => {
  const { refreshWorkspaces, setActiveWorkspaceId } = useAppContext();
  const [folderPath, setFolderPath] = useState('');
  const [isDetecting, setIsDetecting] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [detection, setDetection] = useState<WorkspaceDetectionResult | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [recentWorkspaces, setRecentWorkspaces] = useState<{ id: string; label: string; path: string }[]>([]);
  const [sourceTab, setSourceTab] = useState<'local' | 'github'>('local');
  const [defaultCloneDir, setDefaultCloneDir] = useState('~/Projects');

  useEffect(() => {
    if (!isOpen) {
      setFolderPath('');
      setDetection(null);
      setDetectError(null);
      setSourceTab('local');
      return;
    }
    daemonClient
      .getSettings()
      .then((s) => setDefaultCloneDir(s?.['general.default_clone_dir'] || '~/Projects'))
      .catch(() => {});
    daemonClient
      .listWorkspaces()
      .then((list) => {
        const deduped = new Map<string, { id: string; label: string; path: string }>();
        for (const rec of readRecentProjects()) {
          const norm = rec.path.replace(/\/+$/, '');
          if (norm && !deduped.has(norm)) {
            deduped.set(norm, { id: '', label: rec.name, path: norm });
          }
        }
        for (const w of list) {
          if (!w.path || w.status === 'archived') continue;
          const norm = w.path.replace(/\/+$/, '');
          const existing = deduped.get(norm);
          deduped.set(norm, {
            id: w.id,
            label: existing?.label || w.name || norm.split('/').pop() || 'Project',
            path: norm,
          });
        }
        setRecentWorkspaces(Array.from(deduped.values()).slice(0, 12));
      })
      .catch(() => {
        setRecentWorkspaces(
          readRecentProjects()
            .slice(0, 12)
            .map((r) => ({ id: '', label: r.name, path: r.path }))
        );
      });
  }, [isOpen]);

  const runDetection = useCallback(async (path: string) => {
    const trimmed = path.trim();
    if (!trimmed) {
      setDetection(null);
      setDetectError(null);
      return;
    }

    try {
      setIsDetecting(true);
      setDetectError(null);
      const res = await daemonClient.detectWorkspace(trimmed);
      setDetection(res);
    } catch (err: any) {
      setDetection(null);
      setDetectError(err?.message || 'Failed to analyze path');
    } finally {
      setIsDetecting(false);
    }
  }, []);

  const detectDebounceRef = useRef<number | null>(null);
  const handlePathChange = (val: string) => {
    setFolderPath(val);
    if (detectDebounceRef.current !== null) window.clearTimeout(detectDebounceRef.current);
    if (val.trim().length > 2) {
      detectDebounceRef.current = window.setTimeout(() => {
        detectDebounceRef.current = null;
        void runDetection(val);
      }, 250);
    } else {
      setDetection(null);
      setDetectError(null);
    }
  };

  const registerAndActivatePath = async (rawPath: string, det: WorkspaceDetectionResult | null) => {
    const targetPath = (det?.root_path || rawPath).trim();
    clearRemovedProjectPath(targetPath);
    const name = det?.name || targetPath.split('/').filter(Boolean).pop() || 'Project';
    if (det?.sub_repositories && det.sub_repositories.length > 0) {
      let firstId: string | null = null;
      for (const sub of det.sub_repositories) {
        clearRemovedProjectPath(sub.path);
        const ws = await daemonClient.createWorkspace({
          name: sub.name,
          path: sub.path,
          kind: { type: 'git', repo_path: sub.path, branch: sub.branch || 'main' },
        }).catch(() => null);
        if (!firstId && ws?.id) firstId = ws.id;
      }
      onProjectOpened({ name, path: targetPath, isGit: false });
      await refreshWorkspaces();
      if (firstId) setActiveWorkspaceId(firstId);
      onShowToast?.(`Opened project "${name}" (${det.sub_repositories.length} repos)`);
      onClose();
      return;
    }

    const isGit = det?.is_git ?? false;
    const branch = det?.branch || 'main';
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
    onShowToast?.(`Opened ${isGit ? 'Git repository' : 'folder'}: ${name}`);
    onClose();
  };

  const handleBrowseFolder = async () => {
    try {
      setIsDetecting(true);
      const chosen = await daemonClient.pickFolder();
      if (chosen) {
        setFolderPath(chosen);
        const res = await daemonClient.detectWorkspace(chosen);
        setDetection(res);
        await registerAndActivatePath(chosen, res);
        return;
      }
    } catch (err: any) {
      onShowToast?.(`Folder picker error: ${err?.message || err}`);
    } finally {
      setIsDetecting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetPath = (detection?.root_path || folderPath).trim();
    if (!targetPath) return;

    try {
      setIsSubmitting(true);
      await registerAndActivatePath(targetPath, detection);
    } catch (err: any) {
      onShowToast?.(`Failed to open project: ${err?.message || err}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Open Project or Repository"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      className="fixed inset-0 bg-overlay-backdrop backdrop-blur-sm z-[80] flex items-center justify-center p-3 select-none"
    >
      <div className={`w-full ${sourceTab === 'github' ? 'max-w-2xl' : 'max-w-lg'} bg-surface-1 border border-border-default rounded-2xl shadow-2xl flex flex-col overflow-hidden max-h-[90vh] duration-150`}>
        {/* Header */}
        <div className="h-12 border-b border-border-muted px-5 flex items-center justify-between shrink-0 bg-surface-1">
          <div className="flex items-center gap-2">
            <FolderGit2 className="w-4 h-4 text-workbench-accent" />
            <span className="text-sm font-semibold text-fg-editor">Open Project or Repository</span>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="p-1 hover:bg-surface-2 rounded-md text-fg-muted hover:text-fg-editor transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source Switcher */}
        <div className="flex items-center gap-1 border-b border-border-muted bg-surface-0/40 px-5 pt-2">
          <button
            type="button"
            onClick={() => setSourceTab('local')}
            className={`px-3 py-1.5 text-xs font-medium border-b-2 transition cursor-pointer ${
              sourceTab === 'local'
                ? 'border-workbench-accent text-fg-editor'
                : 'border-transparent text-fg-muted hover:text-fg-editor'
            }`}
          >
            Local Folder
          </button>
          <button
            type="button"
            onClick={() => setSourceTab('github')}
            className={`px-3 py-1.5 text-xs font-medium border-b-2 transition cursor-pointer ${
              sourceTab === 'github'
                ? 'border-workbench-accent text-fg-editor'
                : 'border-transparent text-fg-muted hover:text-fg-editor'
            }`}
          >
            Clone from GitHub
          </button>
        </div>

        {sourceTab === 'github' ? (
          <div className="p-5 overflow-y-auto">
            <GitHubReposBrowser
              compact
              defaultCloneDir={defaultCloneDir}
              onShowToast={onShowToast}
              onCloned={(res) => {
                onProjectOpened({
                  name: res.workspace?.name || res.repo.split('/').pop() || res.repo,
                  path: res.path,
                  isGit: true,
                });
                onClose();
              }}
            />
          </div>
        ) : (
        /* Form Body */
        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="p-5 space-y-4 text-xs overflow-y-auto">
            <p className="text-fg-muted text-[12px] leading-relaxed">
              Select a project directory or Git repository on your machine. Custos will automatically detect the repository root, active branch, dirty status, and runtime environment.
            </p>

            {/* Path Input & Browse Button */}
            <div className="space-y-1.5">
              <label className="font-medium text-fg-editor flex items-center justify-between">
                <span>Directory Path on Disk</span>
              </label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={folderPath}
                    onChange={(e) => handlePathChange(e.target.value)}
                    placeholder="/Users/username/Project/my-repo"
                    className="w-full bg-surface-0 border border-border-default rounded-lg pl-3 pr-8 py-2 text-fg-editor font-mono text-[11.5px] placeholder-fg-subtle focus:outline-none focus:border-border-emphasis"
                    autoFocus
                  />
                  {isDetecting && (
                    <Loader2 className="w-3.5 h-3.5 absolute right-2.5 top-2.5 animate-spin text-fg-muted" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleBrowseFolder}
                  className="px-3 py-2 bg-surface-2 hover:bg-surface-3 border border-border-default rounded-lg text-fg-editor font-medium transition flex items-center gap-1.5 shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Browse...</span>
                </button>
              </div>
            </div>

            {/* Recent Workspaces */}
            {recentWorkspaces.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] text-fg-subtle font-medium">Recent Workspaces:</div>
                <div className="flex flex-wrap gap-1.5">
                  {recentWorkspaces.map((ws) => (
                    <span
                      key={ws.path}
                      className={`inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-md text-[11px] font-mono transition border ${
                        folderPath === ws.path
                          ? 'bg-accent text-fg-on-emphasis border-accent'
                          : 'bg-surface-2 hover:bg-surface-3 text-fg-muted hover:text-fg-editor border-border-muted'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setFolderPath(ws.path);
                          void runDetection(ws.path);
                        }}
                        onDoubleClick={async () => {
                          setFolderPath(ws.path);
                          const det = await daemonClient.detectWorkspace(ws.path).catch(() => null);
                          await registerAndActivatePath(ws.path, det);
                        }}
                        title="Click to preview · double-click to open immediately"
                        className="cursor-pointer"
                      >
                        {ws.label}
                      </button>
                      <button
                        type="button"
                        title={`Remove ${ws.label} from Custos (keeps files on disk)`}
                        aria-label={`Remove ${ws.label} from Custos`}
                        onClick={async (e) => {
                          e.stopPropagation();
                          const confirmed = await confirmDialog({
                            title: 'Remove Workspace from Custos',
                            message: `Remove "${ws.label}" from Custos? Files on disk will not be deleted.`,
                            confirmLabel: 'Remove',
                            danger: true,
                          });
                          if (!confirmed) return;
                          removeRecentProject(ws.path);
                          addRemovedProjectPaths([ws.path]);
                          setRecentWorkspaces((prev) => prev.filter((item) => item.path !== ws.path));
                          if (ws.id) {
                            emitAppEvent('custos:projects-removed', { workspaceIds: [ws.id], paths: [ws.path] });
                            void daemonClient.deleteWorkspace(ws.id, false, false).then(() => refreshWorkspaces()).catch(() => {});
                          }
                        }}
                        className="p-0.5 rounded hover:bg-black/20 opacity-65 hover:opacity-100 cursor-pointer"
                      >
                        <X className="size-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Detection Card */}
            {detection && (
              <div className="rounded-xl border border-border-default bg-surface-0 p-3.5 space-y-2.5 duration-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {detection.is_git ? (
                      <FolderGit2 className="w-4 h-4 text-task-active" />
                    ) : (
                      <Folder className="w-4 h-4 text-task-done" />
                    )}
                    <span className="font-semibold text-fg-editor text-[13px]">{detection.name}</span>
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-surface-2 border border-border-muted text-fg-muted font-medium">
                      {detection.project_type}
                    </span>
                  </div>

                  <span
                    className={`flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full font-medium ${
                      detection.is_dirty
                        ? 'bg-task-blocked/10 text-task-blocked border border-task-blocked/20'
                        : 'bg-task-active/10 text-task-active border border-task-active/20'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        detection.is_dirty ? 'bg-task-blocked' : 'bg-task-active'
                      }`}
                    />
                    {detection.is_dirty ? `${detection.dirty_count} changed files` : 'Clean tree'}
                  </span>
                </div>

                <div className="space-y-1 text-[11px] text-fg-muted font-mono pt-1 border-t border-border-subtle">
                  <div className="truncate">
                    <span className="text-fg-subtle">Root:</span> {detection.root_path}
                  </div>
                  {detection.is_git && (
                    <div className="flex items-center gap-3">
                      <span className="flex items-center gap-1 text-fg-editor">
                        <GitBranch className="w-3 h-3 text-task-active" />
                        <span>{detection.branch || 'HEAD'}</span>
                      </span>
                      {detection.is_worktree && (
                        <span className="text-task-blocked bg-task-blocked/10 px-1 rounded text-[10px]">
                          Linked worktree
                        </span>
                      )}
                      {detection.remote_url && (
                        <span className="truncate text-fg-subtle max-w-[220px]">
                          {detection.remote_url}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Detect Error */}
            {detectError && (
              <div className="rounded-xl border border-task-failed/20 bg-task-failed/10 p-3 text-task-failed text-[11.5px] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{detectError}</span>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="h-12 border-t border-border-muted px-5 flex items-center justify-end gap-2 shrink-0 bg-surface-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={(!folderPath.trim() && !detection) || isSubmitting}
              className="px-4 py-1.5 rounded-lg bg-task-active hover:bg-task-active disabled:opacity-40 text-on-accent transition text-xs font-medium flex items-center gap-1.5 shadow-md shadow-task-active/20"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Opening...</span>
                </>
              ) : (
                <>
                  <span>Open Project</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
};
