import React, { useEffect, useState } from 'react';
import { AlertTriangle, FolderMinus, Loader2, Trash2, X } from 'lucide-react';
import { daemonClient } from '@/api/daemon_client';
import type { DirtyManifest } from '@/types/domain';

export type LifecycleModalTarget =
  | {
      mode: 'remove-project';
      name: string;
      workspaceIds: string[];
      paths?: string[];
    }
  | {
      mode: 'delete-worktree';
      id: string;
      name: string;
      branch?: string;
      path: string;
      repoPath?: string;
      isMain?: boolean;
    };

export interface WorkspaceLifecycleModalProps {
  target: LifecycleModalTarget | null;
  onClose: () => void;
  onConfirmRemoveProject: (workspaceIds: string[], name: string, paths?: string[]) => Promise<void>;
  onConfirmDeleteWorktree: (id: string, name: string, force: boolean, wtPath?: string, repoPath?: string) => Promise<void>;
}

export const WorkspaceLifecycleModal: React.FC<WorkspaceLifecycleModalProps> = ({
  target,
  onClose,
  onConfirmRemoveProject,
  onConfirmDeleteWorktree,
}) => {
  const [dirty, setDirty] = useState<DirtyManifest | null>(null);
  const [dirtyCheckFailed, setDirtyCheckFailed] = useState(false);
  const [checkingDirty, setCheckingDirty] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setDirty(null);
    setDirtyCheckFailed(false);
    setSubmitting(false);
    if (!target || target.mode !== 'delete-worktree' || target.isMain || target.id.startsWith('wt_')) {
      setCheckingDirty(false);
      if (target?.mode === 'delete-worktree' && !target.isMain && target.id.startsWith('wt_')) {
        setDirtyCheckFailed(true);
      }
      return;
    }
    let active = true;
    setCheckingDirty(true);
    daemonClient
      .inspectWorkspaceDirty(target.id)
      .then((res) => {
        if (active) setDirty(res);
      })
      .catch(() => {
        if (active) {
          setDirty(null);
          setDirtyCheckFailed(true);
        }
      })
      .finally(() => {
        if (active) setCheckingDirty(false);
      });
    return () => {
      active = false;
    };
  }, [target]);

  if (!target) return null;

  const isDelete = target.mode === 'delete-worktree';
  const modifiedCount =
    (dirty?.modified_files?.length ?? 0) +
    (dirty?.untracked_files?.length ?? 0) +
    (dirty?.deleted_files?.length ?? 0);
  const hasDirty = Boolean(dirty?.is_dirty || dirty?.isDirty || modifiedCount > 0);

  const runAction = async (force = false) => {
    setSubmitting(true);
    setError(null);
    try {
      if (target.mode === 'remove-project') {
        await onConfirmRemoveProject(target.workspaceIds, target.name, target.paths);
      } else {
        await onConfirmDeleteWorktree(target.id, target.name, force, target.path, target.repoPath);
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-overlay-backdrop p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={isDelete ? 'Delete Worktree' : 'Remove Project'}
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-border-default bg-canvas p-5 text-fg-editor shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`flex size-9 shrink-0 items-center justify-center rounded-xl border ${
                isDelete
                  ? 'border-task-failed/30 bg-task-failed/10 text-task-failed'
                  : 'border-border-subtle bg-surface-2 text-fg-editor'
              }`}
            >
              {isDelete ? <Trash2 className="size-4" /> : <FolderMinus className="size-4" />}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold truncate">
                {isDelete ? `Delete worktree “${target.branch || target.name}”?` : `Remove “${target.name}” from Custos?`}
              </h3>
              <p className="text-[11px] text-fg-muted">
                {isDelete
                  ? 'Removes the git worktree checkout from disk and closes its live sessions.'
                  : 'Only removes this project from Custos. Your files on disk remain untouched.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1 rounded-lg text-fg-muted hover:text-fg-editor hover:bg-surface-2 transition cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="size-4" />
          </button>
        </div>

        {isDelete && (
          <div className="rounded-xl border border-border-subtle bg-surface-1/80 p-3 text-xs space-y-1.5">
            <div className="font-mono text-[10.5px] text-fg-subtle truncate" title={target.path}>
              {target.path}
            </div>
            {checkingDirty ? (
              <div className="flex items-center gap-1.5 text-[11px] text-fg-muted">
                <Loader2 className="size-3 animate-spin" />
                <span>Checking uncommitted changes…</span>
              </div>
            ) : hasDirty ? (
              <div className="flex items-start gap-2 rounded-lg border border-task-blocked/30 bg-task-blocked/10 p-2 text-[11px] text-task-blocked">
                <AlertTriangle className="size-3.5 shrink-0 mt-0.5" />
                <span>
                  {modifiedCount > 0
                    ? `${modifiedCount} uncommitted or untracked file(s) detected in this worktree.`
                    : 'Uncommitted changes detected in this worktree.'}
                </span>
              </div>
            ) : dirtyCheckFailed || !dirty ? (
              <div className="text-[11px] text-fg-muted">Could not verify uncommitted changes. Review carefully before deleting.</div>
            ) : (
              <div className="text-[11px] text-task-active">Working tree is clean.</div>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-task-failed/30 bg-task-failed/10 p-2.5 text-[11px] text-task-failed">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-border-subtle bg-surface-1 hover:bg-surface-2 text-xs text-fg-muted hover:text-fg-editor transition cursor-pointer"
          >
            Cancel
          </button>

          {isDelete && error ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void runAction(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-task-failed text-canvas text-xs font-medium hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
            >
              {submitting && <Loader2 className="size-3 animate-spin" />}
              <span>Force Delete</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || (isDelete && checkingDirty)}
              onClick={() => void runAction(isDelete && hasDirty)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium disabled:opacity-50 transition cursor-pointer ${
                isDelete
                  ? 'bg-task-failed text-canvas hover:opacity-90'
                  : 'bg-surface-2 hover:bg-surface-3 text-fg-editor border border-border-default'
              }`}
            >
              {submitting && <Loader2 className="size-3 animate-spin" />}
              <span>
                {isDelete
                  ? hasDirty
                    ? 'Force Delete Worktree'
                    : 'Delete Worktree'
                  : 'Remove from Custos'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
